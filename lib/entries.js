'use strict';
const { configuredType } = require('./bin-ids');
const { parseIcs, parseManual, resolve, validDate } = require('./schedule');
const { blocks, wrap } = require('./ics-blocks');
function token(cfg, feedText = '') {
    return JSON.stringify([
        cfg.icsText || '',
        cfg.manualEntries || [],
        cfg.bins || [],
        cfg.icsSource || 'file',
        cfg.icsSource === 'url' ? feedText : '',
    ]);
}
function manualRows(cfg) {
    return typeof cfg.manualEntries === 'string' ? JSON.parse(cfg.manualEntries || '[]') : cfg.manualEntries || [];
}
/**
 * List editable dates and a snapshot token.
 *
 * @param cfg Current native settings.
 * @param feedText Validated subscribed calendar (separate from saved file).
 */
function list(cfg, feedText = '') {
    const bins = cfg.bins || require('./default-bins.json');
    const remote = cfg.icsSource === 'url';
    const ics = blocks(remote ? feedText : cfg.icsText)
        .map((block, index) => {
            const e = parseIcs(wrap([block])).entries[0];
            const r = e && resolve([e], bins)[0];
            return e
                ? {
                      key: `${remote ? 'feed' : 'ics'}:${index}`,
                      date: e.date,
                      type: r?.type || '',
                      title: e.title,
                      source: remote ? 'Subscription' : 'ICS',
                      action: 'add',
                  }
                : null;
        })
        .filter(Boolean);
    const manual = manualRows(cfg).map((row, index) => {
        const e = parseManual([row])[0];
        return { ...e, type: configuredType(e.type, bins), key: `manual:${index}`, source: 'Manual' };
    });
    return {
        token: token(cfg, feedText),
        entries: [...ics, ...manual].sort((a, b) => a.date.localeCompare(b.date) || a.type.localeCompare(b.type)),
    };
}
/**
 * Apply an edit only to the matching snapshot.
 *
 * @param cfg Current native settings.
 * @param req Requested edit and snapshot token.
 * @param feedText Validated subscribed calendar.
 */
function mutate(cfg, req, feedText = '') {
    if (req.token !== token(cfg, feedText)) {
        throw Error('Dates changed. Reload.');
    }
    let ics = blocks(cfg.icsText),
        manual = manualRows(cfg).map(e => ({ ...e }));
    if (req.action === 'add') {
        const entry = { date: req.date, type: req.type, title: req.title, action: 'add' };
        parseManual([entry]);
        manual.push(entry);
    } else {
        const [kind, number] = String(req.key || '').split(':');
        const index = Number(number);
        if (!Number.isInteger(index) || index < 0) {
            throw Error('Invalid entry ID');
        }
        if (!['delete', 'edit'].includes(req.action)) {
            throw Error('Invalid action');
        }
        if (kind === 'feed' && cfg.icsSource === 'url') {
            // Subscription events are owned by the provider. Persist edits as manual
            // overrides instead of altering the downloaded calendar or local ICS file.
            const event = list(cfg, feedText).entries.find(e => e.key === req.key);
            if (!event || !event.type) {
                throw Error('Entry not found');
            }
            const cancellation = { date: event.date, type: event.type, title: event.title, action: 'cancel' };
            if (req.action === 'delete') {
                manual.push(cancellation);
            } else {
                const replacement = { date: req.date, type: req.type, title: req.title, action: 'add' };
                parseManual([replacement]);
                // A move with a changed bin type is expressed as cancellation plus addition.
                if (event.type === req.type) {
                    manual.push({ ...replacement, action: 'move', originalDate: event.date });
                } else {
                    manual.push(cancellation, replacement);
                }
            }
        } else if (kind === 'ics' && cfg.icsSource !== 'url' && index < ics.length) {
            if (req.action === 'delete') {
                ics.splice(index, 1);
            } else {
                if (!validDate(req.date)) {
                    throw Error('Invalid date');
                }
                const title = String(req.title || '').trim();
                if (!title) {
                    throw Error('Missing description');
                }
                const bins = cfg.bins || require('./default-bins.json');
                if (!bins.some(b => b.id === req.type)) {
                    throw Error('Missing bin');
                }
                // Preserve UID and other event properties; normalize edited pickups to all-day events.
                let lines = ics[index]
                    .split('\n')
                    .filter(l => !/^(DTSTART|DTEND|DURATION|SUMMARY|X-ABFALLMANAGER-TYPE)(?:;[^:]*)?:/.test(l));
                lines.splice(
                    1,
                    0,
                    `DTSTART;VALUE=DATE:${req.date.replace(/-/g, '')}`,
                    `SUMMARY:${title
                        .replace(/\\/g, '\\\\')
                        .replace(/\n/g, '\\n')
                        .replace(/,/g, '\\,')
                        .replace(/;/g, '\\;')}`,
                    `X-ABFALLMANAGER-TYPE:${req.type}`,
                );
                ics[index] = lines.join('\n');
            }
        } else if (kind === 'manual' && index < manual.length) {
            if (req.action === 'delete') {
                manual.splice(index, 1);
            } else {
                manual[index] = { ...manual[index], date: req.date, type: req.type, title: req.title };
                parseManual([manual[index]]);
            }
        } else {
            throw Error('Entry not found');
        }
    }
    return { icsText: cfg.icsSource === 'url' ? cfg.icsText : wrap(ics, cfg.icsText), manualEntries: manual };
}
module.exports = { list, mutate };
