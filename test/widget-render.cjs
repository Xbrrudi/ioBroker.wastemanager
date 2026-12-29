'use strict';
// Standalone Chromium rendering test of the actual widget source with a minimal VIS host.
// A real VIS-2 instance is covered separately by test:widget-browser.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const { buildSync } = require('esbuild');
const { chromium } = require('playwright');
const widgetRequire = createRequire(path.resolve(__dirname, '../src-widgets-jsvite/package.json'));
const compiled = buildSync({ entryPoints: [path.resolve(__dirname, '../src-widgets-jsvite/src/WasteBinWidget.jsx')], bundle: true, format: 'cjs', platform: 'node', external: ['react'], loader: { '.png': 'dataurl', '.svg': 'dataurl' }, write: false, logLevel: 'silent' }).outputFiles[0].text;
class Base {
    constructor(props) {
        this.props = props;
        this.state = { rxData: Object.fromEntries(this.constructor.getWidgetInfo().visAttrs.flatMap(group => group.fields).map(field => [field.name, field.default])) };
    }
    renderWidgetBody() {}
}
const context = { require: widgetRequire, module: { exports: {} }, window: { visRxWidget: Base }, console };
context.exports = context.module.exports;
vm.runInNewContext(compiled, context);
const Widget = context.module.exports.default;
const item = new Widget({ context: { lang: 'en' }, editMode: false });
item.state.rxData = { ...item.state.rxData, showText: true, showBinName: false, language: 'de', showShadow: false, textColor: '#f5f5f5' };
const date = offset => {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
item.state.collections = [
    { type: 'residual', name: 'Residual waste', date: date(3), color: '#4a4a4a' },
    { type: 'yellow', name: 'Recyclables', date: date(6), color: '#e8d122' },
    { type: 'organic', name: 'Organic waste', date: date(15), color: '#81552e' },
    { type: 'paper', name: 'Paper', date: date(24), color: '#2269ae' },
];
(async () => {
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, headless: true });
    try {
        const page = await browser.newPage({ viewport: { width: 840, height: 360 } });
        const errors = [];
        page.on('pageerror', e => errors.push(e.message));
        const show = async () => {
            const html = widgetRequire('react-dom/server').renderToStaticMarkup(item.renderWidgetBody({}));
            await page.setContent('<style>body{background:#24292f;margin:20px;font:16px Arial}.wastemanager-widget{width:800px;height:320px}</style>' + html);
            await page.locator('.wastemanager-bin').first().waitFor();
            return page.screenshot();
        };
        const brown = await show();
        const rect = await page.locator('[data-type="organic"] image').boundingBox();
        assert.ok(rect);
        item.state.collections[2].color = '#178c31';
        const green = await show();
        // Sample actual screenshot pixels, not just the presence of the filter attribute.
        const greenPixels = async image => page.evaluate(async ({ data, rect }) => {
            const img = new Image();
            img.src = `data:image/png;base64,${data}`;
            await img.decode();
            const canvas = document.createElement('canvas');
            canvas.width = img.width;
            canvas.height = img.height;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0);
            const pixels = ctx.getImageData(Math.round(rect.x + rect.width * 0.2), Math.round(rect.y + rect.height * 0.10), Math.round(rect.width * 0.65), Math.round(rect.height * 0.19)).data;
            let count = 0;
            for (let i = 0; i < pixels.length; i += 4) {
                if (pixels[i + 1] > pixels[i] + 20 && pixels[i + 1] > pixels[i + 2] + 20) count++;
            }
            return count;
        }, { data: image.toString('base64'), rect });
        const before = await greenPixels(brown), after = await greenPixels(green);
        assert.ok(after > before + 100, `Green lid pixel count: ${before} -> ${after}`);
        const labels = await page.locator('.wastemanager-bin text').allTextContents();
        assert.equal(labels.length, 4);
        for (const [index, days] of [3, 6, 15, 24].entries()) {
            assert.equal(labels[index], `${date(days).split('-').reverse().join('.')}In ${days} Tagen`);
        }
        assert.deepEqual(errors, []);
        if (process.env.TEST_OUTPUT_DIR) {
            fs.mkdirSync(process.env.TEST_OUTPUT_DIR, { recursive: true });
            fs.writeFileSync(path.join(process.env.TEST_OUTPUT_DIR, 'widget-color-green.png'), green);
        }
        console.log(`Four independently dated bins, German labels, green lid pixels: ${before} -> ${after}; no page errors.`);
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
