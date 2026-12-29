import React from 'react';
import { ConfigGeneric } from '@iobroker/json-config';
import model from './model.mjs';
const { previewImport, commitImport, list, mutate } = model;
const css = `.abfall-panel *{box-sizing:border-box;min-width:0;max-width:100%;overflow-wrap:anywhere}.abfall-panel{min-width:0;width:100%;line-height:1.5}.abfall-panel button,.abfall-panel input,.abfall-panel select{font:inherit;padding:8px;margin:4px 0;border:1px solid #888;border-radius:4px;color:inherit;background:transparent}.abfall-panel button{cursor:pointer}.abfall-panel button:disabled{opacity:.5;cursor:default}.abfall-panel table{width:100%;border-collapse:collapse;table-layout:fixed}.abfall-panel td,.abfall-panel th{padding:8px;border-bottom:1px solid #9996;text-align:left;overflow-wrap:anywhere}.abfall-panel .notice{padding:10px;border:1px solid #888;border-radius:4px;margin:8px 0}.abfall-panel .error{color:#d32f2f}.abfall-panel .fields{display:flex;flex-wrap:wrap;align-items:end;gap:8px}.abfall-panel label{display:inline-flex;flex-direction:column}.abfall-panel h3{margin-bottom:8px}@media(max-width:600px){.abfall-panel td,.abfall-panel th{padding:3px}.abfall-panel button,.abfall-panel select{padding:4px;white-space:normal}.abfall-panel .fields label{width:100%}}`;
const dictionaries = import.meta.glob('../../admin/i18n/*.json', { eager: true, import: 'default' });
class Base extends ConfigGeneric {
    t(key) {
        return dictionaries[`../../admin/i18n/${this.lang}.json`]?.[`wm_${key}`] ?? key;
    }
    errorText(error) {
        const message = String(error.message);
        const keys = Object.keys(dictionaries['../../admin/i18n/en.json']).map(key=>key.slice(3));
        const key = keys.find(k => message === k || message.startsWith(`${k}: `) || message.startsWith(`${k} `));
        return key ? this.t(key) + message.slice(key.length) : this.t('Cannot read data');
    }
    constructor(props) {
        super(props);
        this.state = { ...this.state, error: '', message: '' };
    }
    stage(result) {
        const data = { ...this.props.data, icsText: result.icsText, manualEntries: result.manualEntries };
        // The Admin owns persistence and its existing authenticated connection. No direct writes here.
        this.props.onChange(data);
        this.setState({ error: '', message: this.t('Draft updated. Select Save to keep the changes.') });
    }
    guard(fn) {
        try {
            fn();
        } catch (e) {
            this.setState({ error: this.errorText(e) });
        }
    }
    shell(children) {
        return (
            <section className="abfall-panel">
                <style>{css}</style>
                {this.state.error && (
                    <p
                        role="alert"
                        className="error"
                    >
                        {this.state.error}
                    </p>
                )}
                {this.state.message && (
                    <p
                        role="status"
                        className="notice"
                    >
                        {this.state.message}
                    </p>
                )}
                {children}
            </section>
        );
    }
}
export class ImportPanel extends Base {
    constructor(props) {
        super(props);
        this.state = { ...this.state, preview: null, text: '', decisions: {}, all: false, busy: false };
    }
    async file(file) {
        if (!file) {
            return;
        }
        this.setState({ busy: true, error: '', message: '', preview: null });
        try {
            if (file.size > 5000000) {
                throw Error('Invalid ICS file or over 5 MB');
            }
            const text = await file.text();
            const preview = previewImport(this.props.data, text, file.name);
            this.setState({ text, preview, decisions: {}, all: false });
        } catch (e) {
            this.setState({ error: this.errorText(e) });
        } finally {
            this.setState({ busy: false });
        }
    }
    decide(index, value) {
        const decisions = { ...this.state.decisions };
        if (this.state.all) {
            this.state.preview.entries.filter(e => e.status === 'conflict').forEach(e => (decisions[e.index] = value));
        } else {
            decisions[index] = value;
        }
        this.setState({ decisions });
    }
    renderItem(error, disabled) {
        if (this.props.data.icsSource === 'url') {
            return this.shell(<p>{this.t('File import is retained but inactive while using a subscription.')}</p>);
        }
        const p = this.state.preview;
        const pending = p?.entries.some(e => e.status === 'conflict' && !this.state.decisions[e.index]);
        return this.shell(
            <>
                <h3>{this.t('Import ICS file')}</h3>
                <p>{this.t('Preview each file and add it to the draft. Select Save when finished.')}</p>
                <input
                    aria-label={this.t('ICS file')}
                    type="file"
                    accept=".ics,text/calendar"
                    disabled={disabled || this.state.busy || !!p}
                    onChange={e => {
                        void this.file(e.target.files[0]);
                        e.target.value = '';
                    }}
                />
                {p && (
                    <>
                        <h3>{p.filename}</h3>
                        <p>
                            {p.counts.new} {this.t('new dates')} · {p.counts.duplicates} {this.t('duplicates')} ·{' '}
                            {p.counts.conflicts} {this.t('conflicts')}
                        </p>
                        <label style={{ flexDirection: 'row' }}>
                            <input
                                type="checkbox"
                                checked={this.state.all}
                                onChange={e => this.setState({ all: e.target.checked })}
                            />
                            {this.t('Apply next choice to all conflicts')}
                        </label>
                        <table>
                            <thead>
                                <tr>
                                    <th>{this.t('Date')}</th>
                                    <th>{this.t('Bin / Collection')}</th>
                                    <th>{this.t('Status / Decision')}</th>
                                </tr>
                            </thead>
                            <tbody>
                                {p.entries.map(e => (
                                    <tr key={e.index}>
                                        <td>{e.date}</td>
                                        <td>
                                            {e.type || this.t('Unassigned')}
                                            <br />
                                            {e.title}
                                            {e.existing.length > 0 && (
                                                <small style={{ display: 'block' }}>
                                                    {this.t('Existing')}: {e.existing.map(x => x.title).join(', ')}
                                                </small>
                                            )}
                                        </td>
                                        <td>
                                            {e.status === 'duplicate' ? (
                                                this.t('Duplicate – skipped')
                                            ) : e.status === 'new' ? (
                                                this.t('New')
                                            ) : (
                                                <select
                                                    aria-label={`${this.t('Conflict')} ${e.index + 1}`}
                                                    value={this.state.decisions[e.index] || ''}
                                                    onChange={x => this.decide(e.index, x.target.value)}
                                                >
                                                    <option
                                                        value=""
                                                        disabled
                                                    >
                                                        {this.t('Choose action')}
                                                    </option>
                                                    <option value="replace">{this.t('Replace')}</option>
                                                    <option value="skip">{this.t('Skip')}</option>
                                                    <option value="add">{this.t('Add')}</option>
                                                </select>
                                            )}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                        <button
                            disabled={disabled || pending}
                            onClick={() =>
                                this.guard(() => {
                                    this.stage(
                                        commitImport(this.props.data, {
                                            text: this.state.text,
                                            token: p.token,
                                            filename: p.filename,
                                            decisions: this.state.decisions,
                                        }),
                                    );
                                    this.setState({ preview: null, text: '' });
                                })
                            }
                        >
                            {this.t('Confirm import and add to draft')}
                        </button>
                        <button onClick={() => this.setState({ preview: null, text: '', error: '' })}>
                            {this.t('Discard import')}
                        </button>
                    </>
                )}
            </>,
        );
    }
}
export class CalendarPanel extends Base {
    constructor(props) {
        super(props);
        this.state = { ...this.state, editor: null, deleteKey: null, page: 0, feedText: '', feedUrl: '', feedStatus: '', feedFailed: false };
    }
    // Fetch the adapter's last validated cache through Admin's authenticated socket.
    // Do not download the subscription in the browser or write it into native settings.
    async readFeed() {
        const url = this.props.data.icsUrl;
        this.setState({ feedText: '', feedUrl: '', feedStatus: '', feedFailed: false, error: '', editor: null, deleteKey: null, page: 0 });
        try {
            const { socket, adapterName, instance } = this.props.oContext;
            const response = await socket.sendTo(`${adapterName}.${instance}`, 'getFeed', {});
            if (!response?.ok || this.props.data.icsUrl !== url || this.props.data.icsSource !== 'url') {
                throw Error('Collection data unavailable');
            }
            const result = response.result;
            this.setState({ feedText: result.text || '', feedUrl: url, feedStatus: result.lastSuccess || '', feedFailed: !!result.error });
        } catch (e) {
            this.setState({ error: this.errorText(e) });
        }
    }
    currentFeed() {
        return this.props.data.icsSource === 'url' && this.state.feedUrl === this.props.data.icsUrl ? this.state.feedText : '';
    }
    apply(req) {
        this.guard(() => {
            this.stage(mutate(this.props.data, req, this.currentFeed()));
            this.setState({ editor: null, deleteKey: null });
        });
    }
    renderItem(error, disabled) {
        let data;
        try {
            data = list(this.props.data, this.currentFeed());
        } catch (e) {
            return this.shell(<p role="alert">{this.errorText(e)}</p>);
        }
        const edit = this.state.editor;
        const remote = this.props.data.icsSource === 'url';
        const savedSource = this.props.originalData?.icsSource === 'url' && this.props.originalData?.icsUrl === this.props.data.icsUrl;
        const page = Math.min(this.state.page, Math.max(0, Math.ceil(data.entries.length / 25) - 1));
        const bins = this.props.data.bins || [];
        const field = (name, value) => this.setState({ editor: { ...edit, [name]: value } });
        return this.shell(
            <>
                <h3>
                    {this.t('All dates / Corrections')} ({data.entries.length})
                </h3>
                <p>
                    {this.t(
                        'Sorted by date, including disabled bins and cancellations. Use Edit / Move to change a date.',
                    )}
                </p>
                {remote && (
                    <div className="notice">
                        <p>{this.t('Subscribed dates are changed through manual corrections. Save the URL before loading the dates.')}</p>
                        <button disabled={disabled || !savedSource || !this.props.alive || !!edit} onClick={() => void this.readFeed()}>
                            {this.t('Load subscribed dates')}
                        </button>
                        {this.state.feedUrl === this.props.data.icsUrl && this.state.feedFailed && <p role="alert">{this.t('Subscription update failed; last valid dates are retained.')}</p>}
                        {this.state.feedUrl === this.props.data.icsUrl && this.state.feedStatus && <p>{this.t('Last successful update')}: {new Date(this.state.feedStatus).toLocaleString(this.lang)}</p>}
                    </div>
                )}
                <button
                    disabled={disabled || !!edit}
                    onClick={() =>
                        this.setState({
                            editor: { action: 'add', date: '', type: bins[0]?.id || '', title: '', token: data.token },
                        })
                    }
                >
                    {this.t('Add collection')}
                </button>
                {edit && (
                    <form
                        onSubmit={e => {
                            e.preventDefault();
                            this.apply(edit);
                        }}
                    >
                        <div className="fields">
                            <label>
                                {this.t('Date')}
                                <input
                                    required
                                    aria-label={this.t('Date')}
                                    type="date"
                                    value={edit.date}
                                    onChange={e => field('date', e.target.value)}
                                />
                            </label>
                            <label>
                                {this.t('Bin')}
                                <select
                                    aria-label={this.t('Bin')}
                                    required
                                    value={edit.type}
                                    onChange={e => field('type', e.target.value)}
                                >
                                    <option value="">{this.t('Select')}</option>
                                    {bins.map(b => (
                                        <option
                                            key={b.id}
                                            value={b.id}
                                        >
                                            {b.name}
                                        </option>
                                    ))}
                                </select>
                            </label>
                            <label>
                                {this.t('Description')}
                                <input
                                    aria-label={this.t('Description')}
                                    required
                                    value={edit.title}
                                    onChange={e => field('title', e.target.value)}
                                />
                            </label>
                            <button
                                type="submit"
                                disabled={disabled}
                            >
                                {this.t('Confirm change')}
                            </button>
                            <button
                                type="button"
                                onClick={() => this.setState({ editor: null })}
                            >
                                {this.t('Cancel')}
                            </button>
                        </div>
                    </form>
                )}
                <table>
                    <thead>
                        <tr>
                            <th>{this.t('Date')}</th>
                            <th>{this.t('Bin / Description')}</th>
                            <th>{this.t('Source / Action')}</th>
                            <th>{this.t('Edit')}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {data.entries.slice(page * 25, page * 25 + 25).map(e => (
                            <tr key={e.key}>
                                <td>{e.date}</td>
                                <td>
                                    {bins.find(b => b.id === e.type)?.name || e.type || this.t('Unassigned')}
                                    <br />
                                    {e.title}
                                </td>
                                <td>
                                    {e.source === 'Manual' ? this.t('Manual') : e.source === 'Subscription' ? this.t('Subscription') : e.source}
                                    {e.action === 'cancel'
                                        ? ` / ${this.t('cancelled')}`
                                        : e.action === 'move'
                                          ? ` / ${this.t('moved from')} ${e.originalDate}`
                                          : ''}
                                </td>
                                <td>
                                    <button
                                        disabled={disabled || !!edit || (e.source === 'Subscription' && !e.type)}
                                        onClick={() =>
                                            this.setState({ editor: { ...e, action: 'edit', token: data.token } })
                                        }
                                    >
                                        {this.t('Edit / Move')}
                                    </button>
                                    <button
                                        disabled={disabled || !!edit || (e.source === 'Subscription' && !e.type)}
                                        onClick={() => this.setState({ deleteKey: e.key })}
                                    >
                                        {this.t('Delete')}
                                    </button>
                                    {this.state.deleteKey === e.key && (
                                        <span>
                                            {this.t('Delete collection?')}
                                            <button
                                                onClick={() =>
                                                    this.apply({ action: 'delete', key: e.key, token: data.token })
                                                }
                                            >
                                                {this.t('Confirm deletion')}
                                            </button>
                                            <button onClick={() => this.setState({ deleteKey: null })}>
                                                {this.t('Cancel')}
                                            </button>
                                        </span>
                                    )}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
                {data.entries.length === 0 && <p>{this.t('No dates available.')}</p>}
                {data.entries.length > 25 && (
                    <div>
                        <button
                            disabled={page === 0}
                            onClick={() => this.setState({ page: page - 1 })}
                        >
                            {this.t('Back')}
                        </button>
                        {this.t('Page')} {page + 1} {this.t('of')} {Math.ceil(data.entries.length / 25)}
                        <button
                            disabled={(page + 1) * 25 >= data.entries.length}
                            onClick={() => this.setState({ page: page + 1 })}
                        >
                            {this.t('Next')}
                        </button>
                    </div>
                )}
            </>,
        );
    }
}
export default { ImportPanel, CalendarPanel };
