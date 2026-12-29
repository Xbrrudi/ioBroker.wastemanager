'use strict';
const { createHash } = require('node:crypto');
const { parseIcs } = require('./schedule');

const MAX_BYTES = 5_000_000;

/**
 * Normalize a subscription URL, accepting webcal links as HTTPS only.
 * Never include the URL (which may contain an access token) in error messages.
 *
 * @param value Configured URL.
 */
function subscriptionUrl(value) {
    let url;
    try {
        url = new URL(
            String(value || '')
                .trim()
                .replace(/^webcal:/i, 'https:'),
        );
    } catch {
        throw Error('Invalid calendar URL');
    }
    if (url.protocol !== 'https:' || url.username || url.password) {
        throw Error('Calendar URL must use HTTPS without embedded credentials');
    }
    return url;
}

/**
 * Check a complete calendar before replacing the previous snapshot, including empty calendars.
 *
 * @param text Downloaded calendar.
 */
function validateCalendar(text) {
    const lines = text
        .replace(/^\uFEFF/, '')
        .replace(/\r\n?/g, '\n')
        .trim()
        .split('\n');
    if (lines[0] !== 'BEGIN:VCALENDAR' || lines.at(-1) !== 'END:VCALENDAR') {
        throw Error('Invalid ICS calendar');
    }
    let inside = false;
    let events = 0;
    for (const line of lines) {
        if (line === 'BEGIN:VEVENT') {
            if (inside) {
                throw Error('Incomplete ICS event');
            }
            inside = true;
        } else if (line === 'END:VEVENT') {
            if (!inside) {
                throw Error('Incomplete ICS event');
            }
            inside = false;
            events++;
        }
    }
    const parsed = parseIcs(lines.join('\n'));
    if (inside || parsed.warnings.length || parsed.entries.length !== events) {
        // RRULE expansion is not supported by the existing file importer either.
        throw Error('Invalid or unsupported ICS events (recurrences must be individual events)');
    }
    return lines.join('\n');
}

/**
 * Download a bounded HTTPS calendar with one shared timeout across redirects.
 * Abort and discard incomplete responses; no URL or response body is logged.
 *
 * @param value Configured subscription URL.
 * @param signal Abort signal for adapter shutdown and timeout.
 * @param fetcher Injectable HTTP client for regression tests.
 */
async function downloadCalendar(value, signal, fetcher = fetch) {
    let url = subscriptionUrl(value);
    for (let count = 0; count <= 5; count++) {
        let response;
        try {
            response = await fetcher(url, {
                signal,
                redirect: 'manual',
                headers: { accept: 'text/calendar, */*;q=0.1' },
            });
        } catch {
            throw Error('Calendar request failed or timed out');
        }
        if ([301, 302, 303, 307, 308].includes(response.status)) {
            await response.body?.cancel();
            const location = response.headers.get('location');
            if (!location || count === 5) {
                throw Error('Invalid calendar redirect or too many redirects');
            }
            try {
                url = subscriptionUrl(new URL(location, url).href);
            } catch {
                throw Error('Invalid calendar redirect');
            }
            continue;
        }
        if (!response.ok || !response.body) {
            await response.body?.cancel();
            throw Error(`Calendar HTTP status ${response.status}`);
        }
        if (Number(response.headers.get('content-length')) > MAX_BYTES) {
            await response.body.cancel();
            throw Error('Calendar exceeds 5 MB');
        }
        const reader = response.body.getReader();
        const chunks = [];
        let size = 0;
        try {
            for (;;) {
                const { done, value: chunk } = await reader.read();
                if (done) {
                    break;
                }
                size += chunk.byteLength;
                if (size > MAX_BYTES) {
                    throw Error('Calendar exceeds 5 MB');
                }
                chunks.push(Buffer.from(chunk));
            }
        } finally {
            await reader.cancel().catch(() => {});
            reader.releaseLock();
        }
        return validateCalendar(Buffer.concat(chunks).toString('utf8'));
    }
    throw Error('Too many calendar redirects');
}

/**
 * Select one calendar source without changing the saved file or manual corrections.
 *
 * @param config Instance configuration.
 * @param text Last validated remote calendar.
 */
function activeCalendar(config, text) {
    return config.icsSource === 'url' ? text : config.icsText;
}

/** Persistent, source-specific cache; only the adapter downloads calendars. */
class Subscription {
    /**
     * Set up an inactive subscription.
     *
     * @param adapter Owning adapter instance.
     * @param download Injectable calendar downloader.
     */
    constructor(adapter, download = downloadCalendar) {
        this.adapter = adapter;
        this.download = download;
        this.key = '';
        this.text = '';
        this.lastSuccess = '';
        this.error = '';
        this.lastAttempt = null;
        this.controller = null;
        this.stopped = false;
    }
    /** Abort pending requests when ioBroker unloads the adapter. */
    stop() {
        this.stopped = true;
        this.controller?.abort();
    }
    /**
     * Identify the cache with a hash instead of exposing the subscription URL in states.
     *
     * @param config Current settings.
     */
    sourceKey(config) {
        return config.icsSource === 'url'
            ? createHash('sha256').update(subscriptionUrl(config.icsUrl).href).digest('hex')
            : '';
    }
    /**
     * Return a snapshot only for the selected source; other URLs never inherit old dates.
     *
     * @param config Current settings.
     */
    textFor(config) {
        try {
            return this.key && this.key === this.sourceKey(config) ? this.text : '';
        } catch {
            return '';
        }
    }
    /**
     * Restore the last valid snapshot on startup, then attempt the first refresh.
     *
     * @param config Current settings.
     */
    async initialize(config) {
        if (config.icsSource !== 'url') {
            return;
        }
        await this.adapter.define('feed', 'channel', { name: 'ICS subscription' });
        try {
            const key = this.sourceKey(config);
            const cached = JSON.parse(String((await this.adapter.getStateAsync('feed.cache'))?.val || 'null'));
            if (cached?.key === key && typeof cached.text === 'string' && cached.text.length <= MAX_BYTES) {
                this.text = validateCalendar(cached.text);
                this.key = key;
                this.lastSuccess = String(cached.lastSuccess || '');
            }
        } catch {
            // Corrupt, missing or unrelated cache is never used.
        }
        await this.refresh(config, true);
    }
    /**
     * Refresh at the configured interval; failures retain the last successful snapshot.
     * Returns true only when the effective calendar changes.
     *
     * @param config Current settings.
     * @param force Ignore refresh interval on startup.
     */
    async refresh(config, force = false) {
        if (this.stopped || config.icsSource !== 'url' || this.controller) {
            return false;
        }
        const interval = Math.max(15, Math.min(10080, Number(config.icsRefreshMinutes) || 1440));
        const now = Date.now();
        if (!force && this.lastAttempt !== null && now - this.lastAttempt < interval * 60000) {
            return false;
        }
        this.lastAttempt = now;
        let changed = false;
        this.controller = new AbortController();
        try {
            const key = this.sourceKey(config);
            if (this.key !== key) {
                changed = !!this.text;
                this.key = key;
                this.text = '';
                this.lastSuccess = '';
            }
            const text = await this.download(
                config.icsUrl,
                AbortSignal.any([this.controller.signal, AbortSignal.timeout(15000)]),
            );
            if (this.stopped) {
                return false;
            }
            const lastSuccess = new Date().toISOString();
            // Persist first so an interrupted restart cannot discard the last known good calendar.
            await this.adapter.state('feed.cache', JSON.stringify({ key, text, lastSuccess }), 'string', 'json');
            if (this.stopped) {
                return false;
            }
            changed ||= text !== this.text;
            this.text = text;
            this.lastSuccess = lastSuccess;
            this.error = '';
        } catch (error) {
            if (this.stopped) {
                return false;
            }
            // The downloader uses fixed diagnostics; never disclose a token-bearing URL in logs or states.
            this.error =
                error instanceof Error &&
                /^(Invalid calendar URL|Calendar URL must use HTTPS without embedded credentials|Invalid ICS calendar|Incomplete ICS event|Invalid or unsupported ICS events \(recurrences must be individual events\)|Calendar request failed or timed out|Invalid calendar redirect(?: or too many redirects)?|Calendar HTTP status \d{3}|Calendar exceeds 5 MB|Too many calendar redirects)$/.test(
                    error.message,
                )
                    ? error.message
                    : 'Calendar refresh failed';
            this.adapter.log.warn(this.error);
        } finally {
            this.controller = null;
        }
        if (!this.stopped) {
            await this.adapter.state('feed.lastAttempt', new Date(now).toISOString(), 'string', 'text');
            await this.adapter.state('feed.lastSuccess', this.lastSuccess, 'string', 'text');
            await this.adapter.state('feed.error', this.error, 'string', 'text');
        }
        return changed;
    }
}
module.exports = { Subscription, activeCalendar, subscriptionUrl, validateCalendar, downloadCalendar };
