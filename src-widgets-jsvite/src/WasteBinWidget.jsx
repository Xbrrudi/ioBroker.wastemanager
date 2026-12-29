import translations from './translations.js';
import React from 'react';
import rest from './assets/rest.png';
import gelb from './assets/gelb.png';
import bio from './assets/bio.png';
import papier from './assets/papier.png';
import icon from './assets/wastemanager.svg';
import { TYPES, NAMES, instanceId, readDisplay, daysLeft, layout, binAppearance, resolveLanguage, displayRows, formatDate } from './model.mjs';
const IMAGES = { residual: rest, yellow: gelb, organic: bio, paper: papier, rest, gelb, bio, papier };
let widgetSequence = 0;
export default class WasteBinWidget extends window.visRxWidget {
    static getI18nPrefix() {
        return 'wastemanager_';
    }
    static getWidgetInfo() {
        return {
            id: 'tplWastemanagerBin',
            visSet: 'wastemanager',
            visSetLabel: 'Waste Manager',
            visSetColor: '#65873b',
            visSetIcon: icon,
            visName: 'Waste bins',
            visPrev: gelb,
            visDefaultStyle: {
                left: '0%',
                top: '0%',
                width: '60%',
                height: '35%',
                position: 'absolute',
                background: 'transparent',
            },
            visAttrs: [
                {
                    name: 'source',
                    label: 'Data source',
                    fields: [
                        {
                            name: 'instance',
                            label: 'Waste Manager instance',
                            type: 'instance',
                            adapter: 'wastemanager',
                            default: 'wastemanager.0',
                        },
                    ],
                },
                {
                    name: 'appearance',
                    label: 'Waste bins',
                    fields: [
                        {
                            name: 'binWidth',
                            label: 'Bin width (ratio)',
                            type: 'number',
                            min: 20,
                            max: 1000,
                            default: 120,
                        },
                        {
                            name: 'binHeight',
                            label: 'Bin height (ratio)',
                            type: 'number',
                            min: 30,
                            max: 1500,
                            default: 185,
                        },
                        {
                            name: 'displayMode', label: 'Display mode', type: 'select', default: 'all',
                            options: [{ value: 'all', label: 'All bins in period' }, { value: 'next', label: 'Next collection day only' }],
                        },
                        { name: 'binGap', label: 'Gap (ratio)', type: 'number', min: 0, max: 200, default: 12 },
                        { name: 'showShadow', label: 'Show shadow', type: 'checkbox', default: true },
                        {
                            name: 'shadowStrength',
                            label: 'Shadow strength (%)',
                            type: 'slider',
                            min: 0,
                            max: 100,
                            default: 35,
                        },
                    ],
                },
                {
                    name: 'text',
                    label: 'Labels',
                    fields: [
                        { name: 'showText', label: 'Show text', type: 'checkbox', default: false },
                        { name: 'showBinName', label: 'Show bin name', type: 'checkbox', default: true },
                        { name: 'showDate', label: 'Show collection date', type: 'checkbox', default: true },
                        { name: 'showRemaining', label: 'Show remaining days', type: 'checkbox', default: true },
                        {
                            name: 'language', label: 'Language', type: 'select', default: 'auto',
                            options: [
                                { value: 'auto', label: 'Automatic' }, { value: 'de', label: 'Deutsch' },
                                { value: 'en', label: 'English' }, { value: 'ru', label: 'Русский' },
                                { value: 'pt', label: 'Português' }, { value: 'nl', label: 'Nederlands' },
                                { value: 'fr', label: 'Français' }, { value: 'it', label: 'Italiano' },
                                { value: 'es', label: 'Español' }, { value: 'pl', label: 'Polski' },
                                { value: 'uk', label: 'Українська' }, { value: 'zh-cn', label: '简体中文' },
                            ],
                        },
                        { name: 'textSize', label: 'Text size (px)', type: 'number', min: 8, max: 100, default: 14 },
                        { name: 'textColor', label: 'Text color', type: 'color', default: '#ffffff' },
                        {
                            name: 'emptyMode',
                            label: 'When no collection is due',
                            type: 'select',
                            default: 'hide',
                            options: [
                                { value: 'hide', label: 'Hidden' },
                                { value: 'message', label: 'Message' },
                                { value: 'bins', label: 'Placeholder bins' },
                            ],
                        },
                        { name: 'emptyText', label: 'Empty message', default: '' },
                    ],
                },
            ],
        };
    }
    getWidgetInfo() {
        return WasteBinWidget.getWidgetInfo();
    }
    constructor(props) {
        super(props);
        this.state = { ...this.state, collections: [], collectionError: '', collectionLoaded: false };
        this.subscriptionGeneration = 0;
        this.filterPrefix = `wastemanager-bin-color-${++widgetSequence}`;
        this.mounted = false;
    }
    componentDidMount() {
        this.mounted = true;
        super.componentDidMount();
        this.attach();
        this.clock = setInterval(() => {
            if (this.mounted) {
                this.setState({ collectionClock: Date.now() });
            }
        }, 60000);
    }
    onRxDataChanged() {
        if (this.mounted) {
            this.attach();
        }
    }
    componentWillUnmount() {
        this.mounted = false;
        clearInterval(this.clock);
        this.detach();
        super.componentWillUnmount();
    }
    detach() {
        this.subscriptionGeneration++;
        if (this.subscription) {
            const { socket, id, callback } = this.subscription;
            socket.unsubscribeState(id, callback);
            this.subscription = null;
        }
    }
    attach() {
        const socket = this.props.context.socket;
        const id = `${instanceId(this.state.rxData.instance)}.display.json`;
        if (this.subscription?.id === id && this.subscription.socket === socket) {
            return;
        }
        this.detach();
        const generation = this.subscriptionGeneration;
        this.setState({ collections: [], collectionError: '', collectionLoaded: false });
        let liveReceived = false;
        const accept = state => {
            if (!this.mounted || generation !== this.subscriptionGeneration) {
                return;
            }
            const parsed = readDisplay(state?.val);
            this.setState({ collections: parsed.entries, collectionError: parsed.error, collectionLoaded: true });
        };
        const callback = (_id, state) => {
            liveReceived = true;
            accept(state);
        };
        this.subscription = { socket, id, callback };
        Promise.resolve(socket.subscribeState(id, callback))
            .then(() => {
                if (!this.mounted || generation !== this.subscriptionGeneration) {
                    socket.unsubscribeState(id, callback);
                    return;
                }
                return socket.getState(id).then(state => {
                    if (!liveReceived) {
                        accept(state);
                    }
                });
            })
            .catch(() => {
                if (this.mounted && generation === this.subscriptionGeneration) {
                    this.setState({ collectionError: 'Collection data unavailable', collectionLoaded: true });
                }
            });
    }
    renderWidgetBody(props) {
        super.renderWidgetBody(props);
        const data = this.state.rxData;
        const lang = resolveLanguage(data.language, this.props.context.lang, WasteBinWidget.getLanguage?.(), window.document?.documentElement.lang, window.navigator?.language);
        const t = key => translations[lang]?.[key] ?? key;
        const binName = e => e.name && e.name !== NAMES[e.type] ? e.name : t(NAMES[e.type] || e.title || e.type);
        const edit = !!this.props.editMode;
        const preview = !this.state.collections.length && (edit || data.emptyMode === 'bins');
        const rows = preview ? TYPES.map(type => ({ type, date: '', title: NAMES[type] })) : displayRows(this.state.collections, data.displayMode);
        const geometry = layout(data, rows.length);
        const color = data.textColor || '#ffffff';
        if (!rows.length) {
            if (data.emptyMode === 'message') {
                return (
                    <div
                        className="vis-widget-body wastemanager-empty"
                        role="status"
                        style={{ background: 'transparent', color, fontSize: geometry.fontSize }}
                    >
                        {data.emptyText || t('No collections in this period')}
                    </div>
                );
            }
            return null;
        }
        const lineCount = data.showText ? [data.showBinName, data.showDate, data.showRemaining].filter(v => v !== false).length : 0;
        const textHeight = lineCount ? geometry.fontSize * (lineCount * 1.3 + 0.6) : 0;
        const canvasWidth = geometry.totalWidth + 12;
        const canvasHeight = geometry.height + textHeight + 12;
        // VIS owns the outer position and size. The SVG uses the complete widget body as its
        // viewport and scales its internal coordinates uniformly, keeping the bins bottom-left.
        // Existing bin dimensions are retained as relative proportions for saved projects.
        return (
            <div
                className="vis-widget-body wastemanager-widget"
                data-instance={instanceId(data.instance)}
                data-preview={preview ? 'true' : 'false'}
                style={{ position: 'relative', background: 'transparent', overflow: 'hidden', pointerEvents: 'none' }}
            >
                <svg
                    xmlns="http://www.w3.org/2000/svg"
                    width="100%"
                    height="100%"
                    viewBox={`0 0 ${canvasWidth} ${canvasHeight}`}
                    preserveAspectRatio="xMinYMax meet"
                    style={{
                        position: 'absolute',
                        inset: 0,
                        display: 'block',
                        width: '100%',
                        height: '100%',
                        overflow: 'hidden',
                        background: 'transparent',
                        fontFamily: 'inherit',
                    }}
                    role="img"
                    aria-label={preview ? t('Bin preview') : rows.map(binName).join(', ')}
                >
                    {rows.map((e, index) => {
                        const x = index * (geometry.width + geometry.gap);
                        const left = e.date ? daysLeft(e.date) : null;
                        const appearance = binAppearance(e.type, e.color);
                        const filterId = `${this.filterPrefix}-${index}`;
                        const filters = [appearance.matrix && `url(#${filterId})`, data.showShadow !== false && `drop-shadow(2px 5px 3px rgba(0,0,0,${geometry.shadow}))`].filter(Boolean).join(' ') || 'none';
                        const lines = [];
                        if (data.showBinName !== false) lines.push(binName(e));
                        if (data.showDate !== false) lines.push(e.date ? formatDate(e.date, lang) : t('Preview'));
                        if (data.showRemaining !== false) lines.push(left === null ? '' : left === 0 ? t('Today') : left === 1 ? t('Tomorrow') : left > 0 ? t('In %s days').replace('%s', left) : t('%s days ago').replace('%s', Math.abs(left)));
                        return (
                            <g
                                key={e.type}
                                className="wastemanager-bin"
                                data-type={e.type}
                                data-date={e.date}
                            >
                                <image
                                    href={IMAGES[appearance.imageType]}
                                    x={x}
                                    y="0"
                                    width={geometry.width}
                                    height={geometry.height}
                                    preserveAspectRatio="xMidYMid meet"
                                    style={{
                                        filter: filters,
                                    }}
                                />
                                {appearance.matrix && (
                                    <defs><filter id={filterId} colorInterpolationFilters="sRGB"><feColorMatrix type="matrix" values={appearance.matrix}/></filter></defs>
                                )}
                                <title>{binName(e) + (e.date ? ` – ${formatDate(e.date, lang)}` : '')}</title>
                                {lineCount > 0 && (
                                    <text x={x + geometry.width / 2} y={geometry.height + geometry.fontSize + 4}
                                        textAnchor="middle" fill={color} fontSize={geometry.fontSize}>
                                        {lines.map((line, lineIndex) => <tspan key={lineIndex} x={x + geometry.width / 2} dy={lineIndex ? '1.3em' : '0'}>{line}</tspan>)}
                                    </text>
                                )}
                            </g>
                        );
                    })}
                </svg>
                {edit && (preview || this.state.collectionError) && (
                    <span
                        className="wastemanager-editor-hint"
                        style={{
                            position: 'absolute',
                            top: 0,
                            left: 0,
                            fontSize: 11,
                            color: '#666',
                            pointerEvents: 'none',
                        }}
                    >
                        {(this.state.collectionError && t(this.state.collectionError)) ||
                            t('Preview – no collections due')}
                    </span>
                )}
            </div>
        );
    }
}
