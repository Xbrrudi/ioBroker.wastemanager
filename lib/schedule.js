'use strict';
const { configuredType } = require('./bin-ids');

// ICS date-only and local date-time are interpreted as local collection dates.
// No UTC conversion: a pickup belongs to its stated calendar day.
/**
 * Read individual calendar events without shifting local dates.
 *
 * @param input Source data to parse.
 */
function parseIcs(input) {
    const lines = String(input || '')
        .replace(/\r\n?/g, '\n')
        .split('\n');
    const unfolded = [];
    for (const line of lines) {
        if (/^[ \t]/.test(line) && unfolded.length) {
            unfolded[unfolded.length - 1] += line.slice(1);
        } else {
            unfolded.push(line);
        }
    }
    const entries = [];
    const warnings = [];
    let event = null;
    for (const line of unfolded) {
        if (line === 'BEGIN:VEVENT') {
            event = { DTSTART: '', SUMMARY: '', UID: '', RRULE: '' };
            continue;
        }
        if (line === 'END:VEVENT') {
            if (event) {
                const date = dateFromIcs(event.DTSTART);
                if (date && event.SUMMARY) {
                    entries.push({
                        date,
                        title: event.SUMMARY,
                        uid: event.UID || '',
                        source: 'ics',
                        type: event['X-ABFALLMANAGER-TYPE'] || '',
                    });
                } else {
                    warnings.push('Invalid DTSTART or SUMMARY');
                }
                if (event.RRULE) {
                    warnings.push(`Unsupported RRULE: ${event.UID || event.SUMMARY || 'event'}`);
                }
            }
            event = null;
            continue;
        }
        if (!event) {
            continue;
        }
        const colon = line.indexOf(':');
        if (colon < 0) {
            continue;
        }
        const key = line.slice(0, colon).split(';')[0].toUpperCase();
        const val = line
            .slice(colon + 1)
            .replace(/\\,/g, ',')
            .replace(/\\n/gi, ' ')
            .replace(/\\;/g, ';')
            .replace(/\\\\/g, '\\');
        if (['DTSTART', 'SUMMARY', 'UID', 'RRULE', 'X-ABFALLMANAGER-TYPE'].includes(key)) {
            event[key] = val;
        }
    }
    return { entries, warnings };
}
function dateFromIcs(raw) {
    const m = /^(\d{4})(\d{2})(\d{2})/.exec(String(raw || ''));
    if (!m) {
        return null;
    }
    const y = Number(m[1]),
        mo = Number(m[2]),
        d = Number(m[3]);
    const x = new Date(y, mo - 1, d);
    if (x.getFullYear() !== y || x.getMonth() !== mo - 1 || x.getDate() !== d) {
        return null;
    }
    return `${m[1]}-${m[2]}-${m[3]}`;
}
/**
 * Validate a local ISO date.
 *
 * @param s Date to validate.
 */
function validDate(s) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s))) {
        return false;
    }
    return dateFromIcs(String(s).replace(/-/g, '')) === s;
}
/**
 * Parse additions and corrections.
 *
 * @param input Source data to parse.
 */
function parseManual(input) {
    const value = typeof input === 'string' ? JSON.parse(input || '[]') : (input ?? []);
    if (!Array.isArray(value)) {
        throw Error('Expected a JSON array');
    }
    return value.map((item, index) => {
        const action = String(item?.action || 'add');
        if (
            !['add', 'cancel', 'move'].includes(action) ||
            !validDate(item?.date) ||
            !String(item?.type || '').trim() ||
            (action === 'move' && !validDate(item?.originalDate))
        ) {
            throw Error(`Invalid entry at position ${index + 1}`);
        }
        return {
            date: item.date,
            type: String(item.type),
            title: String(item.title || item.type),
            action,
            originalDate: action === 'move' ? item.originalDate : '',
            source: 'manual',
        };
    });
}
/**
 * Apply explicit IDs, keyword matching and manual corrections.
 *
 * @param entries Parsed calendar and manual records.
 * @param bins Configured waste types.
 */
function resolve(entries, bins) {
    const typed = entries
        .map(e => {
            let type = configuredType(e.type, bins);
            if (!type) {
                const name = String(e.title || '')
                    .normalize('NFC')
                    .toLowerCase();
                const match = bins.find(b =>
                    String(b.keywords || '')
                        .split(',')
                        .some(k => k.trim() && name.includes(k.trim().normalize('NFC').toLowerCase())),
                );
                type = match && match.id;
            }
            return { ...e, type };
        })
        .filter(e => e.type && bins.some(b => b.id === e.type));
    const map = new Map();
    for (const e of typed.filter(e => e.source !== 'manual')) {
        map.set(`${e.date}|${e.type}|${e.title}`, e);
    }
    // Manual corrections take precedence over imported ICS dates, independent of source order.
    for (const e of typed.filter(e => e.source === 'manual')) {
        if (e.action === 'cancel') {
            for (const k of map.keys()) {
                if (k.startsWith(`${e.date}|${e.type}|`)) {
                    map.delete(k);
                }
            }
        } else if (e.action === 'move') {
            for (const k of map.keys()) {
                if (k.startsWith(`${e.originalDate}|${e.type}|`)) {
                    map.delete(k);
                }
            }
            map.set(`${e.date}|${e.type}|${e.title}`, e);
        } else {
            map.set(`${e.date}|${e.type}|manual`, e);
        }
    }
    return [...map.values()]
        .map(e => ({ date: e.date, type: e.type, title: e.title, source: e.source }))
        .sort((a, b) => a.date.localeCompare(b.date) || a.type.localeCompare(b.type));
}
/**
 * Compare calendar days independent of daylight saving.
 *
 * @param date ISO pickup date.
 * @param now Local reference time.
 */
function dayDiff(date, now) {
    const [y, m, d] = date.split('-').map(Number);
    return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
}
/**
 * Calculate the next global pickup and the next eligible pickup per active bin.
 *
 * @param schedule Resolved pickup list.
 * @param bins Configured waste types.
 * @param daysBefore Advance display window in days.
 * @param hideHour Local cutoff hour.
 * @param now Local reference time.
 */
function calculate(schedule, bins, daysBefore, hideHour, now = new Date()) {
    const active = new Set(bins.filter(b => b.enabled).map(b => b.id));
    const upcoming = schedule.filter(
        e =>
            active.has(e.type) &&
            (dayDiff(e.date, now) > 0 || (dayDiff(e.date, now) === 0 && now.getHours() < hideHour)),
    );
    const nextDate = upcoming.length ? upcoming[0].date : '';
    const next = upcoming.filter(e => e.date === nextDate);
    // A bin is displayed once, with its own earliest eligible date. The global
    // next-date states above remain independent of the configured display window.
    const nextByBin = new Map();
    for (const entry of upcoming) {
        if (!nextByBin.has(entry.type)) {
            nextByBin.set(entry.type, entry);
        }
    }
    const visible = [...nextByBin.values()].filter(e => dayDiff(e.date, now) <= daysBefore);
    return {
        today: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`,
        nextDate,
        next,
        visible,
        nextByBin,
        daysLeft: nextDate ? dayDiff(nextDate, now) : -1,
    };
}
// Remove expired VEVENT blocks while retaining the original calendar metadata.
/**
 * Remove expired events while retaining calendar metadata.
 *
 * @param input Source data to parse.
 * @param now Local reference time.
 * @param retentionDays Number of days to retain expired dates.
 */
function pruneIcs(input, now = new Date(), retentionDays = 1) {
    const source = String(input || '');
    if (!source.trim()) {
        return { text: source, removed: 0 };
    }
    const lines = source.replace(/\r\n?/g, '\n').split('\n');
    const output = [];
    let block = null;
    let removed = 0;
    for (const line of lines) {
        if (line === 'BEGIN:VEVENT') {
            block = [line];
            continue;
        }
        if (block) {
            block.push(line);
            if (line === 'END:VEVENT') {
                const start = block.find(l => /^DTSTART(?:;[^:]*)?:/.test(l));
                const date = start && dateFromIcs(start.slice(start.indexOf(':') + 1));
                if (date && dayDiff(date, now) <= -retentionDays) {
                    removed++;
                } else {
                    output.push(...block);
                }
                block = null;
            }
        } else {
            output.push(line);
        }
    }
    if (block) {
        output.push(...block);
    }
    return { text: output.join('\n'), removed };
}
/**
 * Remove expired manual rows.
 *
 * @param input Source data to parse.
 * @param now Local reference time.
 * @param retentionDays Number of days to retain expired dates.
 */
function pruneManual(input, now = new Date(), retentionDays = 1) {
    const rows = typeof input === 'string' ? JSON.parse(input || '[]') : input || [];
    if (!Array.isArray(rows)) {
        throw Error('Expected a JSON array');
    }
    const entries = rows.filter(row => !validDate(row.date) || dayDiff(row.date, now) > -retentionDays);
    return { entries, removed: rows.length - entries.length };
}
module.exports = { parseIcs, parseManual, resolve, calculate, validDate, dayDiff, pruneIcs, pruneManual };
