'use strict';
const utils = require('@iobroker/adapter-core');
const { parseIcs, parseManual, resolve, calculate, pruneIcs, pruneManual } = require('./lib/schedule');
const { previewImport, commitImport } = require('./lib/importer');
const { list, mutate } = require('./lib/entries');
const { stateIds } = require('./lib/bin-ids');
const { Subscription, activeCalendar } = require('./lib/subscription');
/** Publish local collection dates. */
class Wastemanager extends utils.Adapter {
    /**
     * Register lifecycle handlers.
     *
     * @param options Adapter constructor options.
     */
    constructor(options = {}) {
        super({ ...options, name: 'wastemanager' });
        this.bins = require('./lib/default-bins.json');
        this.schedule = resolve([], this.bins);
        this.definitions = new Set();
        this.subscription = new Subscription(this);
        this.ticking = false;
        this.on('ready', () => this.onReady());
        this.on('stateChange', (id, state) => this.onStateChange(id, state));
        this.on('message', obj => this.onMessage(obj));
        this.on('unload', callback => {
            this.subscription.stop();
            if (this.timer !== undefined) {
                this.clearInterval(this.timer);
                this.timer = undefined;
            }
            callback();
        });
    }
    /**
     * Process calendar commands.
     *
     * @param obj Incoming adapter message.
     */
    async onMessage(obj) {
        if (
            !obj ||
            !obj.callback ||
            !['previewImport', 'commitImport', 'listEntries', 'mutateEntry', 'getFeed'].includes(obj.command)
        ) {
            return;
        }
        try {
            const instance = await this.getForeignObjectAsync(`system.adapter.${this.namespace}`);
            if (!instance) {
                throw Error('Instance not found');
            }
            const payload = obj.message || {};
            let result;
            const feedText = this.subscription.textFor(instance.native);
            if (obj.command === 'getFeed') {
                result = { text: feedText, lastSuccess: this.subscription.lastSuccess, error: this.subscription.error };
            } else if (obj.command === 'listEntries') {
                result = list(instance.native, feedText);
            } else if (obj.command === 'mutateEntry') {
                result = mutate(instance.native, payload, feedText);
                instance.native.icsText = result.icsText;
                instance.native.manualEntries = result.manualEntries;
                instance.native.importedEntries = resolve(
                    parseIcs(result.icsText).entries,
                    instance.native.bins || require('./lib/default-bins.json'),
                ).map(e => ({ date: e.date, type: e.type, title: e.title }));
                await this.setForeignObjectAsync(instance._id, instance);
                this.config.icsText = result.icsText;
                this.config.manualEntries = result.manualEntries;
                await this.loadSchedule();
                await this.update();
                result = list(instance.native, feedText);
            } else if (obj.command === 'previewImport') {
                result = previewImport(instance.native, payload.text, payload.filename);
            } else {
                result = commitImport(instance.native, payload);
                instance.native.icsText = result.icsText;
                instance.native.manualEntries = result.manualEntries;
                instance.native.importedEntries = resolve(
                    parseIcs(result.icsText).entries,
                    instance.native.bins || require('./lib/default-bins.json'),
                ).map(e => ({ date: e.date, type: e.type, title: e.title }));
                await this.setForeignObjectAsync(instance._id, instance);
                this.config.icsText = result.icsText;
                this.config.manualEntries = result.manualEntries;
                await this.loadSchedule();
                await this.update();
                result = { added: result.added, replaced: result.replaced, skipped: result.skipped };
            }
            this.sendTo(obj.from, obj.command, { ok: true, result }, obj.callback);
        } catch (e) {
            this.sendTo(
                obj.from,
                obj.command,
                { ok: false, error: e instanceof Error ? e.message : String(e) },
                obj.callback,
            );
        }
    }
    /**
     * Repair owned fields once per start, preserving custom settings.
     *
     * @param id Relative object or bin identifier.
     * @param type Requested type identifier.
     * @param common Managed common attributes.
     */
    async define(id, type, common) {
        if (this.definitions.has(id)) {
            return;
        }
        const old = await this.getObjectAsync(id);
        if (!old || old.type !== type || Object.entries(common).some(([key, value]) => old.common[key] !== value)) {
            await this.extendObjectAsync(id, { type, common, native: {} });
        }
        this.definitions.add(id);
    }
    /**
     * Publish an acknowledged value.
     *
     * @param id Relative object or bin identifier.
     * @param val Value to publish.
     * @param type Requested type identifier.
     * @param role ioBroker state role.
     * @param unit Display unit.
     */
    async state(id, val, type = 'string', role = 'value', unit = '') {
        await this.define(id, 'state', { name: id.split('.').pop(), type, role, read: true, write: false, unit });
        await this.setStateAsync(id, { val, ack: true });
    }
    /**
     * Handle explicit cleanup requests.
     *
     * @param id Relative object or bin identifier.
     * @param state Received state update.
     */
    async onStateChange(id, state) {
        if (id !== `${this.namespace}.cleanup.trigger` || !state || state.ack || state.val !== true) {
            return;
        }
        try {
            await this.cleanup(true);
            await this.loadSchedule();
            await this.update();
        } catch (e) {
            this.log.error(`Cleanup failed: ${e instanceof Error ? e.message : String(e)}`);
        } finally {
            await this.setStateAsync('cleanup.trigger', { val: false, ack: true });
        }
    }
    /**
     * Prune expired dates while retaining unrelated native settings.
     *
     * @param force Run even when automatic cleanup is disabled.
     */
    async cleanup(force = false) {
        if (!force && this.config.autoCleanup === false) {
            return;
        }
        const instance = await this.getForeignObjectAsync(`system.adapter.${this.namespace}`);
        if (!instance) {
            throw Error('Instance configuration not found');
        }
        Object.assign(this.config, instance.native);
        const days = Math.max(0, Math.min(365, Number(this.config.retentionDays ?? 1)));
        const ics =
            this.config.icsSource === 'url'
                ? { text: this.config.icsText, removed: 0 }
                : pruneIcs(this.config.icsText, new Date(), days);
        const manual = pruneManual(this.config.manualEntries, new Date(), days);
        const removed = ics.removed + manual.removed;
        if (removed) {
            instance.native.icsText = ics.text;
            instance.native.manualEntries = manual.entries;
            instance.native.importedEntries = resolve(
                parseIcs(ics.text).entries,
                instance.native.bins || require('./lib/default-bins.json'),
            ).map(e => ({ date: e.date, type: e.type, title: e.title }));
            await this.setForeignObjectAsync(instance._id, instance);
            this.config.icsText = ics.text;
            this.config.manualEntries = manual.entries;
            this.log.info(`${removed} expired collections permanently removed`);
        }
        await this.state('cleanup.lastRemoved', removed, 'number');
        await this.state('cleanup.lastRun', new Date().toISOString(), 'string', 'text');
    }
    /** Resolve calendar and manual corrections. */
    async loadSchedule() {
        const cfg = this.config;
        const bins = Array.isArray(cfg.bins) && cfg.bins.length ? cfg.bins : require('./lib/default-bins.json');
        const imported = parseIcs(activeCalendar(cfg, this.subscription.textFor(cfg)));
        const manual = parseManual(cfg.manualEntries);
        this.schedule = resolve([...imported.entries, ...manual], bins);
        this.bins = bins;
        for (const bin of bins) {
            if (!/^[a-z][a-z0-9_-]*$/.test(String(bin.id || ''))) {
                this.log.warn(`Skipping invalid bin ID: ${JSON.stringify(bin.id)}`);
            }
        }
        this.daysBefore = Math.max(0, Math.min(30, Number(cfg.daysBefore) || 0));
        this.hideHour = Math.max(0, Math.min(24, Number(cfg.hideHour) || 0));
        for (const warning of imported.warnings) {
            this.log.warn(warning);
        }
        await this.state('schedule.json', JSON.stringify(this.schedule), 'string', 'json');
        await this.state('status.imported', imported.entries.length, 'number');
        await this.state('status.manual', manual.length, 'number');
        await this.state('status.warnings', imported.warnings.join(' | '), 'string', 'text');
    }
    /** Initialize channels before publishing values. */
    async onReady() {
        try {
            await this.define('bins', 'folder', { name: 'Waste bins' });
            for (const id of ['cleanup', 'status', 'display', 'schedule', 'next']) {
                await this.define(id, 'channel', { name: id });
            }
            await this.define('cleanup.trigger', 'state', {
                name: 'Remove expired collections',
                type: 'boolean',
                role: 'button',
                read: false,
                write: true,
            });
            await this.state('status.error', '', 'string', 'text');
            await this.setStateAsync('cleanup.trigger', { val: false, ack: true });
            await this.subscribeStatesAsync('cleanup.trigger');
            await this.cleanup();
            await this.subscription.initialize(this.config);
            if (this.subscription.stopped) {
                return;
            }
            await this.loadSchedule();
            await this.update();
            this.lastCleanupDay = new Date().toDateString();
            this.timer = this.setInterval(async () => {
                // Network fetches and state updates must not overlap consecutive minute ticks.
                if (this.ticking) {
                    return;
                }
                this.ticking = true;
                try {
                    const today = new Date().toDateString();
                    if (today !== this.lastCleanupDay) {
                        this.lastCleanupDay = today;
                        await this.cleanup();
                        await this.loadSchedule();
                    }
                    const refreshed = await this.subscription.refresh(this.config);
                    if (this.subscription.stopped) {
                        return;
                    }
                    if (refreshed) {
                        await this.loadSchedule();
                    }
                    await this.update();
                } catch (e) {
                    this.log.error(String(e));
                } finally {
                    this.ticking = false;
                }
            }, 60000);
            this.log.info(
                `Waste Manager started: ${this.schedule.length} collections, ${this.bins.filter(b => b.enabled).length} active bins`,
            );
        } catch (e) {
            this.log.error(`Invalid configuration: ${(e && (e instanceof Error ? e.message : String(e))) || e}`);
            await this.state(
                'status.error',
                String((e && (e instanceof Error ? e.message : String(e))) || e),
                'string',
                'text',
            );
        }
    }
    /** Update visibility and per-bin values. */
    async update() {
        const result = calculate(this.schedule, this.bins, this.daysBefore, this.hideHour, new Date());
        await this.state('next.date', result.nextDate, 'string', 'text');
        await this.state('next.daysLeft', result.daysLeft, 'number');
        await this.state('next.types', JSON.stringify(result.next.map(e => e.type)), 'string', 'json');
        await this.state('display.visible', result.visible.length > 0, 'boolean', 'indicator');
        await this.state('display.types', JSON.stringify(result.visible.map(e => e.type)), 'string', 'json');
        const displayed = result.visible.map(e => {
            const bin = this.bins.find(b => b.id === e.type);
            return {
                ...e,
                name: bin?.name || '',
                color: bin?.color || '',
                image: `/adapter/wastemanager/${e.type}.png`,
            };
        });
        await this.state('display.json', JSON.stringify(displayed), 'string', 'json');
        await this.state('display.count', displayed.length, 'number');
        // Stable per-bin datapoints for individual VIS widgets. Create states even if inactive.
        for (const bin of this.bins) {
            const id = String(bin.id || '');
            if (!/^[a-z][a-z0-9_-]*$/.test(id)) {
                continue;
            }
            const item = displayed.find(e => e.type === id);
            const next = bin.enabled
                ? result.nextByBin.get(id)
                : this.schedule.find(e => e.type === id && e.date >= result.today);
            for (const path of stateIds(id, this.bins)) {
                await this.define(`bins.${path}`, 'channel', { name: `Waste bin ${path}` });
                await this.state(`bins.${path}.visible`, Boolean(item), 'boolean', 'indicator');
                await this.state(`bins.${path}.date`, next ? next.date : '', 'string', 'text');
                await this.state(`bins.${path}.image`, `/adapter/wastemanager/${path}.png`, 'string', 'text');
                await this.state(`bins.${path}.color`, bin.color || '', 'string', 'text');
            }
        }
    }
}
if (require.main === module) {
    new Wastemanager();
}
module.exports = Wastemanager;
