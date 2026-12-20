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
const TOOLS_DIR = path.resolve(__dirname, '../tools');
const ORIGIN = 'http://127.0.0.1:42601';

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

for (const [label, viewport, isMobile] of [
  ['phone 412x915', { width: 412, height: 915 }, true],
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
]) {
  test(`${label}: Meeting Recap honors [hidden] on result grids and action buttons with zero overflow`, async () => {
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await context.route(`${ORIGIN}/**`, (route) => {
      const p = new URL(route.request().url()).pathname;
      if (p === '/api/presentations/recap/app') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fs.readFileSync(path.join(TOOLS_DIR, 'meeting-recap.html'), 'utf8') });
      if (p.endsWith('meeting-recap.css')) return route.fulfill({ status: 200, contentType: 'text/css; charset=utf-8', body: fs.readFileSync(path.join(TOOLS_DIR, 'meeting-recap.css'), 'utf8') });
      if (p.endsWith('.css')) return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
      if (p.endsWith('.js') || p.endsWith('.mjs')) return route.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    });
    try {
      await page.goto(`${ORIGIN}/api/presentations/recap/app`, { waitUntil: 'load' });
      const metrics = await page.evaluate(() => ({
        overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
        brokenHidden: [...document.querySelectorAll('[hidden]')].filter((el) => getComputedStyle(el).display !== 'none').map((el) => el.id || el.tagName),
        ids: ['mr-save-files-btn', 'mr-open-office-link', 'mr-artifacts', 'mr-results-grid'].map((id) => ({ id, display: getComputedStyle(document.getElementById(id)).display })),
      }));
      assert.deepEqual(errors, [], `zero page errors: ${errors.join('; ')}`);
      assert.equal(metrics.overflowX, false, `zero horizontal overflow at ${label}`);
      assert.deepEqual(metrics.brokenHidden, [], `zero broken [hidden]: ${metrics.brokenHidden.join(', ')}`);
      for (const item of metrics.ids) assert.equal(item.display, 'none', `#${item.id}[hidden] must be display:none`);
    } finally {
      await context.close();
    }
  });
}
