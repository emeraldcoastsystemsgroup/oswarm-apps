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
const HTML_PATH = path.resolve(__dirname, '../tools/video.html');
const ORIGIN = 'http://127.0.0.1:42404';

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

for (const [label, viewport, isMobile] of [
  ['phone 412x915', { width: 412, height: 915 }, true],
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
]) {
  test(`${label}: Video Studio phone inputs and selects meet >= 44px with zero horizontal overflow`, async () => {
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await context.route(`${ORIGIN}/**`, (route) => {
      const p = new URL(route.request().url()).pathname;
      if (p === '/api/video/app') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fs.readFileSync(HTML_PATH, 'utf8') });
      if (p === '/cockpit/js/app-handoff.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: 'export function receiveHandoff(){}' });
      if (p === '/cockpit/js/app-workflows.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: 'export function mountConnectedActions(){}' });
      if (p.endsWith('.css')) return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
      if (p.endsWith('.js') || p.endsWith('.mjs')) return route.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ configured: true, series: [], videos: [] }) });
    });
    try {
      await page.goto(`${ORIGIN}/api/video/app`, { waitUntil: 'load' });
      const metrics = await page.evaluate(() => {
        const ids = ['style', 'tone', 'aspect', 'voice', 'music', 'seriesStyle', 'seriesCount', 'seriesScenes'];
        const boxes = {};
        for (const id of ids) {
          const el = document.getElementById(id);
          if (!el) continue;
          const r = el.getBoundingClientRect();
          if (r.height > 0) boxes[id] = { h: Math.round(r.height), fontSize: parseFloat(getComputedStyle(el).fontSize) };
        }
        return { overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1, boxes };
      });
      assert.deepEqual(errors, [], `zero page errors: ${errors.join('; ')}`);
      assert.equal(metrics.overflowX, false, `zero horizontal overflow at ${label}`);
      if (isMobile) {
        assert.ok(Object.keys(metrics.boxes).length >= 5, 'step 1 inputs and selects measured');
        for (const [id, box] of Object.entries(metrics.boxes)) {
          assert.ok(box.h >= 44, `${id} phone height >= 44px: ${JSON.stringify(box)}`);
          assert.ok(box.fontSize >= 16, `${id} phone fontSize >= 16px: ${JSON.stringify(box)}`);
        }
      }
    } finally {
      await context.close();
    }
  });
}
