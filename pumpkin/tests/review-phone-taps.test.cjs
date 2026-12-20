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
const HTML_PATH = path.resolve(__dirname, '../tools/review.html');
const ORIGIN = 'http://127.0.0.1:42604';

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

for (const [label, viewport, isMobile] of [
  ['phone 412x915', { width: 412, height: 915 }, true],
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
]) {
  test(`${label}: Pumpkin Review #openPumpkinControl meets >= 44px on phone with zero overflow`, async () => {
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await context.route(`${ORIGIN}/**`, (route) => {
      const p = new URL(route.request().url()).pathname;
      if (p === '/api/pumpkin/review') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fs.readFileSync(HTML_PATH, 'utf8') });
      if (p === '/cockpit/js/app-handoff.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: 'export function receiveHandoff(){}' });
      if (p === '/cockpit/js/app-workflows.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: 'export async function mountConnectedActions(){ return { count: 0 }; }' });
      if (p.endsWith('.css')) return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
      if (p.endsWith('.js') || p.endsWith('.mjs')) return route.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ metrics: [], items: [] }) });
    });
    try {
      await page.goto(`${ORIGIN}/api/pumpkin/review`, { waitUntil: 'load' });
      const metrics = await page.evaluate(() => ({
        overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
        openH: Math.round(document.getElementById('openPumpkinControl').getBoundingClientRect().height),
      }));
      assert.deepEqual(errors, [], `zero page errors: ${errors.join('; ')}`);
      assert.equal(metrics.overflowX, false, `zero horizontal overflow at ${label}`);
      if (isMobile) assert.ok(metrics.openH >= 44, `#openPumpkinControl phone height >= 44px (got ${metrics.openH}px)`);
    } finally {
      await context.close();
    }
  });
}
