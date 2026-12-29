export const TYPES = ['residual', 'yellow', 'organic', 'paper'];
export const NAMES = {
    residual: 'Residual waste',
    yellow: 'Recyclables',
    organic: 'Organic waste',
    paper: 'Paper',
    rest: 'Residual waste',
    gelb: 'Recyclables',
    bio: 'Organic waste',
    papier: 'Paper',
};
const order = Object.values(NAMES);
const DEFAULT_COLORS = { residual: '#4a4a4a', yellow: '#e8d122', organic: '#81552e', paper: '#2269ae' };
const ALIASES = { rest: 'residual', gelb: 'yellow', bio: 'organic', papier: 'paper' };
/** Accept only CSS hex colors from instance configuration. */
export function hexColor(value) {
    const color = String(value || '').toLowerCase();
    if (/^#[0-9a-f]{6}$/.test(color)) return color;
    if (/^#[0-9a-f]{3}$/.test(color)) return '#' + [...color.slice(1)].map(c => c + c).join('');
    return '';
}
/** Use the original shaded PNG at its default color; custom gray/unknown bins use the brown lid as a tint source. */
export function binAppearance(type, color) {
    const canonical = ALIASES[type] || type;
    const configured = hexColor(color);
    if (Object.hasOwn(DEFAULT_COLORS, canonical) && (!configured || configured === DEFAULT_COLORS[canonical])) {
        return { imageType: canonical, matrix: '' };
    }
    const imageType = ['yellow', 'organic', 'paper'].includes(canonical) ? canonical : 'organic';
    const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
    const source = rgb(DEFAULT_COLORS[imageType]);
    const target = rgb(configured || DEFAULT_COLORS.residual);
    const high = source.indexOf(Math.max(...source));
    const low = source.indexOf(Math.min(...source));
    // Change the chromatic lid, not the neutral body. A difference of color channels
    // is zero for neutral pixels, leaving the black wheels and gray shading intact.
    const matrix = target.flatMap((channel, index) => {
        const row = [0, 0, 0, 0, 0];
        row[index] = 1;
        const delta = (channel - source[index]) / (source[high] - source[low]);
        row[high] += delta;
        row[low] -= delta;
        return row;
    });
    return { imageType, matrix: [...matrix, 0, 0, 0, 1, 0].map(n => n.toFixed(5)).join(' ') };
}
/** Keep known bin order (including old IDs); append configured custom bins. */
function typeOrder(type) {
    const index = order.indexOf(NAMES[type]);
    return index < 0 ? order.length : index;
}
/** Normalize the active language, with a manual override available in the widget. */
export function resolveLanguage(...languages) {
    for (const language of languages) {
        if (typeof language !== 'string') continue;
        const code = language.toLowerCase().replace('_', '-').split('-')[0];
        if (code === 'zh') return 'zh-cn';
        if (['en', 'de', 'ru', 'pt', 'nl', 'fr', 'it', 'es', 'pl', 'uk'].includes(code)) return code;
    }
    return 'en';
}
/** Select the saved display mode; all is the intended default. */
export function displayRows(rows, mode) {
    if (mode !== 'next' || !rows.length) return rows;
    const next = rows.reduce((first, e) => e.date < first ? e.date : first, rows[0].date);
    return rows.filter(e => e.date === next);
}
/** Format a date-only value without shifting its calendar day. */
export function formatDate(date, language) {
    return new Intl.DateTimeFormat(language, { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));
}
/** Normalize the selected instance. */
export function instanceId(value) {
    const id = String(value || 'wastemanager.0').replace(/^system\.adapter\./, '');
    return /^wastemanager\.\d+$/.test(id) ? id : 'wastemanager.0';
}
/** Validate widget data before rendering. */
export function readDisplay(value) {
    if (value === null || value === undefined || value === '') {
        return { entries: [], error: '' };
    }
    try {
        const rows = typeof value === 'string' ? JSON.parse(value) : value;
        if (!Array.isArray(rows)) {
            throw Error();
        }
        const seen = new Set();
        const entries = rows
            .filter(e => {
                if (
                    !e ||
                    (!Object.hasOwn(NAMES, e.type) && !(/^[a-z][a-z0-9_-]*$/.test(e.type) && typeof e.name === 'string' && hexColor(e.color))) ||
                    typeof e.date !== 'string' ||
                    !/^\d{4}-\d{2}-\d{2}$/.test(e.date) ||
                    seen.has(e.type)
                ) {
                    return false;
                }
                const [y, m, d] = e.date.split('-').map(Number);
                const date = new Date(y, m - 1, d);
                if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) {
                    return false;
                }
                seen.add(e.type);
                return true;
            })
            .map(e => ({ type: e.type, date: e.date, title: String(e.title || e.name || NAMES[e.type]), name: typeof e.name === 'string' ? e.name : '', color: hexColor(e.color) }));
        return {
            entries: entries.sort((a, b) => typeOrder(a.type) - typeOrder(b.type)),
            error: '',
        };
    } catch {
        return { entries: [], error: 'Invalid collection data' };
    }
}
/** Count calendar days until pickup. */
export function daysLeft(date, now = new Date()) {
    const [y, m, d] = date.split('-').map(Number);
    return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
}
/** Clamp a numeric setting. */
export function bounded(value, defaultValue, min, max) {
    const num = Number(value ?? defaultValue);
    return Number.isFinite(num) ? Math.max(min, Math.min(max, num)) : defaultValue;
}
/** Compute relative SVG dimensions. */
export function layout(data, count) {
    const width = bounded(data.binWidth, 120, 20, 1000),
        height = bounded(data.binHeight, 185, 30, 1500),
        gap = bounded(data.binGap, 12, 0, 200);
    return {
        width,
        height,
        gap,
        totalWidth: Math.max(1, count) * width + Math.max(0, count - 1) * gap,
        fontSize: bounded(data.textSize, 14, 8, 100),
        shadow: bounded(data.shadowStrength, 35, 0, 100) / 100,
    };
}
