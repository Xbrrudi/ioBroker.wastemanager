'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Subscription, activeCalendar, subscriptionUrl, validateCalendar, downloadCalendar } = require('../lib/subscription');
const { parseIcs, parseManual, resolve } = require('../lib/schedule');
const { list, mutate } = require('../lib/entries');
const { wrap } = require('../lib/ics-blocks');
const event = (date, title = 'Restabfall') => `BEGIN:VEVENT\nDTSTART;VALUE=DATE:${date.replace(/-/g, '')}\nSUMMARY:${title}\nEND:VEVENT`;
const first = wrap([event('2027-01-03'), event('2027-01-18', 'Bioabfall')]);
const second = wrap([event('2027-01-05'), event('2027-01-22', 'Bioabfall')]);
const config = () => ({ ...structuredClone(require('../io-package.json').native), icsSource: 'url', icsUrl: 'webcal://example.test/events?secret=private-token', icsRefreshMinutes: 15, icsText: wrap([event('2027-01-01')]) });

function fakeAdapter(states = new Map()) {
    const logs = [];
    return { states, logs, log: { warn: m => logs.push(m) }, define: async () => {}, getStateAsync: async id => ({ val: states.get(id) }), state: async (id, value) => states.set(id, value) };
}

test('HTTPS and webcal only; redirect cannot downgrade to HTTP or expose URL tokens', async () => {
    assert.equal(subscriptionUrl('webcal://example.test/a').href, 'https://example.test/a');
    for (const bad of ['http://example.test', 'file:///etc/passwd', 'https://user:pass@example.test', 'invalid']) assert.throws(() => subscriptionUrl(bad));
    const requested = [];
    const text = await downloadCalendar(config().icsUrl, AbortSignal.timeout(1000), async url => {
        requested.push(url.href);
        return requested.length === 1 ? new Response(null, { status: 302, headers: { location: '/updated.ics' } }) : new Response(first);
    });
    assert.equal(text, first);
    assert.equal(requested[1], 'https://example.test/updated.ics');
    await assert.rejects(downloadCalendar(config().icsUrl, AbortSignal.timeout(1000), async () => new Response(null, { status: 302, headers: { location: 'http://example.test/insecure' } })), /Invalid calendar redirect/);
    await assert.rejects(downloadCalendar(config().icsUrl, AbortSignal.timeout(1000), async () => { throw Error('private-token'); }), e => !e.message.includes('private-token') && /request failed/.test(e.message));
});

test('Download rejects oversized, malformed, incomplete or unsupported calendars and accepts a valid empty one', async () => {
    const signal = AbortSignal.timeout(1000);
    const download = (body, options) => downloadCalendar(config().icsUrl, signal, async () => new Response(body, options));
    await assert.rejects(download('not-calendar'), /Invalid ICS/);
    await assert.rejects(download(first.replace('END:VEVENT', '')), /Incomplete ICS/);
    await assert.rejects(download(first.replace('SUMMARY:Restabfall', 'RRULE:FREQ=DAILY\nSUMMARY:Restabfall')), /unsupported ICS/);
    await assert.rejects(download(first, { headers: { 'content-length': '5000001' } }), /exceeds 5 MB/);
    await assert.rejects(download('x'.repeat(5000001)), /exceeds 5 MB/);
    await assert.rejects(download('unavailable', { status: 503 }), /HTTP status 503/);
    assert.equal(await download(wrap([])), wrap([]));
    assert.equal(validateCalendar('\uFEFF' + first.replaceAll('\n', '\r\n')), first);
});

test('Subscription refresh replaces its snapshot, keeps local file/manual rows, and retains last valid data after failure or restart', async () => {
    const cfg = config();
    cfg.manualEntries = [{ date: '2027-01-08', type: 'yellow', title: 'Manually added' }, { date: '2027-01-05', type: 'rest', action: 'cancel' }];
    const original = structuredClone(cfg);
    const adapter = fakeAdapter();
    let next = first, calls = 0;
    const sub = new Subscription(adapter, async () => { calls++; if (next instanceof Error) throw next; return next; });
    await sub.initialize(cfg);
    assert.equal(sub.textFor(cfg), first);
    assert.equal(await sub.refresh(cfg), false); assert.equal(calls, 1);
    sub.lastAttempt -= 15 * 60000;
    next = second;
    assert.equal(await sub.refresh(cfg), true);
    assert.equal(sub.textFor(cfg), second);
    const scheduled = resolve([...parseIcs(activeCalendar(cfg, sub.textFor(cfg))).entries, ...parseManual(cfg.manualEntries)], cfg.bins);
    assert.ok(scheduled.some(e => e.date === '2027-01-08' && e.source === 'manual'));
    assert.ok(!scheduled.some(e => ['2027-01-01', '2027-01-03', '2027-01-05'].includes(e.date)));
    next = new Error('network error with private-token');
    assert.equal(await sub.refresh(cfg, true), false);
    assert.equal(sub.textFor(cfg), second);
    assert.ok(adapter.states.get('feed.lastSuccess'));
    assert.equal(adapter.states.get('feed.error'), 'Calendar refresh failed');
    assert.ok(!JSON.stringify([...adapter.states]).includes('private-token'));
    const restarted = new Subscription(adapter, async () => { throw Error('offline'); });
    await restarted.initialize(cfg);
    assert.equal(restarted.textFor(cfg), second);
    assert.equal(restarted.textFor({ ...cfg, icsUrl: 'https://other.example.test/ics' }), '');
    assert.equal(activeCalendar({ ...cfg, icsSource: 'file' }, second), cfg.icsText);
    assert.deepEqual(cfg, original);
    next = wrap([]);
    assert.equal(await sub.refresh(cfg, true), true);
    assert.equal(sub.textFor(cfg), next);
    assert.equal(adapter.states.get('feed.error'), '');
});

test('Unloading aborts an outstanding refresh and avoids publishing its response', async () => {
    const adapter = fakeAdapter(); const cfg = config();
    let signal, release;
    const pending = new Promise(r => release = r);
    const sub = new Subscription(adapter, async (_url, s) => { signal = s; return pending; });
    const start = sub.initialize(cfg);
    while (!signal) await new Promise(r => setImmediate(r));
    sub.stop(); assert.equal(signal.aborted, true);
    release(first); await start;
    assert.equal(adapter.states.has('feed.cache'), false);
});

test('Subscribed event edits create manual cancellations and moves and never overwrite the imported file', () => {
    let cfg = config();
    const initial = cfg.icsText;
    let rows = list(cfg, first);
    assert.equal(rows.entries[0].source, 'Subscription');
    assert.throws(() => mutate(cfg, { action: 'delete', key: 'feed:0', token: rows.token }, second), /Reload/);
    cfg = { ...cfg, ...mutate(cfg, { action: 'edit', key: 'feed:0', token: rows.token, date: '2027-01-04', type: 'residual', title: 'Moved' }, first) };
    rows = list(cfg, first);
    cfg = { ...cfg, ...mutate(cfg, { action: 'delete', key: 'feed:1', token: rows.token }, first) };
    assert.equal(cfg.icsText, initial);
    const resolved = resolve([...parseIcs(first).entries, ...parseManual(cfg.manualEntries)], cfg.bins);
    assert.deepEqual(resolved.map(e => [e.date, e.type]), [['2027-01-04', 'residual']]);
    assert.equal(cfg.manualEntries.length, 2);
});
