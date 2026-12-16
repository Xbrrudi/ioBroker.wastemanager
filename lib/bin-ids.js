'use strict';
const legacy = new Map([
    ['rest', 'residual'],
    ['gelb', 'yellow'],
    ['bio', 'organic'],
    ['papier', 'paper'],
]);

// Exact configured IDs always win, including installations with both IDs.
/**
 * Resolve aliases only when the exact ID is absent.
 *
 * @param type Requested type identifier.
 * @param bins Configured waste types.
 */
function configuredType(type, bins) {
    if (bins.some(bin => bin.id === type)) {
        return type;
    }
    for (const [old, current] of legacy) {
        const alternative = type === old ? current : type === current ? old : undefined;
        if (alternative && bins.some(bin => bin.id === alternative)) {
            return alternative;
        }
    }
    return type;
}

// Keep legacy settings and JSON consumers intact. Add canonical state paths
// without writing to the instance or merging two independently configured bins.
/**
 * Return non-conflicting state paths.
 *
 * @param id Relative object or bin identifier.
 * @param bins Configured waste types.
 */
function stateIds(id, bins) {
    const current = legacy.get(id);
    return current && !bins.some(bin => bin.id === current) ? [current, id] : [id];
}
module.exports = { configuredType, stateIds };
