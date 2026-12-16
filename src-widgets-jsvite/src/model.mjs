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
                    !Object.hasOwn(NAMES, e.type) ||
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
            .map(e => ({ type: e.type, date: e.date, title: String(e.title || NAMES[e.type]) }));
        return {
            entries: entries.sort((a, b) => order.indexOf(NAMES[a.type]) - order.indexOf(NAMES[b.type])),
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
