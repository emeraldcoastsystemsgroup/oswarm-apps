'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

function loadPlaywright() {
  const roots = [
    process.env.STORE_CI_TOOLCHAIN,
    process.env.OSHAL_CORE_ROOT && path.join(process.env.OSHAL_CORE_ROOT, 'node_modules'),
    path.resolve(__dirname, '../../scripts/toolchain/node_modules'),
  ].filter(Boolean);
  for (const root of roots) {
    const candidate = path.join(root, 'playwright');
    if (fs.existsSync(candidate)) return require(candidate);
  }
  return require('playwright');
}

const { chromium } = loadPlaywright();
const HTML_PATH = path.resolve(__dirname, '../tools/cad-studio.html');
const ORIGIN = 'http://cad-phone-header.test';

async function openCad(browser, viewport, isMobile) {
  const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await context.route(`${ORIGIN}/**`, (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === '/api/cad-studio/app') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fs.readFileSync(HTML_PATH, 'utf8') });
    if (p.endsWith('.css')) return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
    if (p.endsWith('.js') || p.endsWith('.mjs')) return route.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });
  await page.goto(`${ORIGIN}/api/cad-studio/app`, { waitUntil: 'load' });
  return { context, page, errors };
}

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

for (const [label, viewport, isMobile] of [
  ['phone 412x915', { width: 412, height: 915 }, true],
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
]) {
  test(`${label}: [hidden] hides header buttons and open-part Export stays inside viewport with zero overflow`, async () => {
    const { context, page, errors } = await openCad(browser, viewport, isMobile);
    try {
      const initial = await page.evaluate(() => {
        const rect = (id) => { const r = document.getElementById(id).getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; };
        return {
          overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
          cancelRebuild: rect('cancel-rebuild'),
          exportModel: rect('export-model'),
        };
      });
      assert.deepEqual(errors, [], `zero page errors: ${errors.join('; ')}`);
      assert.equal(initial.overflowX, false, `initial zero overflow at ${label}`);
      assert.deepEqual(initial.cancelRebuild, { w: 0, h: 0 }, '#cancel-rebuild stays hidden when [hidden] is set');
      assert.deepEqual(initial.exportModel, { w: 0, h: 0 }, '#export-model stays hidden when [hidden] is set');

      const opened = await page.evaluate(() => {
        document.getElementById('header-title').textContent = 'Precision Aluminum Mounting Bracket Rev 4';
        document.getElementById('engine-pill').textContent = 'engine ready';
        const exp = document.getElementById('export-model');
        exp.hidden = false;
        const r = exp.getBoundingClientRect();
        return {
          clientWidth: document.documentElement.clientWidth,
          scrollWidth: document.documentElement.scrollWidth,
          exportBox: { left: Math.round(r.left), right: Math.round(r.right), w: Math.round(r.width), h: Math.round(r.height) },
        };
      });
      assert.ok(opened.scrollWidth <= opened.clientWidth + 1, `open part zero horizontal overflow (${opened.scrollWidth} <= ${opened.clientWidth})`);
      assert.ok(opened.exportBox.h >= 44, `Export height >= 44px: ${JSON.stringify(opened.exportBox)}`);
      assert.ok(opened.exportBox.right <= opened.clientWidth + 1, `Export stays inside viewport (${opened.exportBox.right} <= ${opened.clientWidth})`);
    } finally {
      await context.close();
    }
  });
}
