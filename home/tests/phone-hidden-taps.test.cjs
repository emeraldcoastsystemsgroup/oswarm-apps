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
const ORIGIN = 'http://127.0.0.1:42201';

function readToolAsset(pathname) {
  const base = path.basename(pathname);
  const full = path.join(TOOLS_DIR, base);
  return fs.existsSync(full) && fs.statSync(full).isFile() ? fs.readFileSync(full, 'utf8') : '';
}

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

for (const [label, viewport, isMobile] of [
  ['phone 412x915', { width: 412, height: 915 }, true],
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
]) {
  test(`${label}: Smart Home honors [hidden] on .crow/#schedConfirm and .dim/#fridgeGroceryEarlier with zero overflow`, async () => {
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await context.route(`${ORIGIN}/**`, (route) => {
      const p = new URL(route.request().url()).pathname;
      if (p === '/api/home/ui') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fs.readFileSync(path.join(TOOLS_DIR, 'home.html'), 'utf8') });
      if (p.endsWith('.css')) return route.fulfill({ status: 200, contentType: 'text/css; charset=utf-8', body: readToolAsset(p) });
      if (p.endsWith('.js') || p.endsWith('.mjs')) return route.fulfill({ status: 200, contentType: 'application/javascript', body: readToolAsset(p) });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ devices: [], scenes: [], schedules: [], hubs: [] }) });
    });
    try {
      await page.goto(`${ORIGIN}/api/home/ui`, { waitUntil: 'load' });
      const metrics = await page.evaluate(() => ({
        overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
        fridgeHiddenDisplay: getComputedStyle(document.getElementById('fridgeGroceryEarlier')).display,
        schedHiddenDisplay: getComputedStyle(document.getElementById('schedConfirm')).display,
        brokenHidden: [...document.querySelectorAll('[hidden]')].filter((el) => getComputedStyle(el).display !== 'none').map((el) => el.id || el.tagName),
      }));
      assert.deepEqual(errors, [], `zero page errors: ${errors.join('; ')}`);
      assert.equal(metrics.overflowX, false, `zero horizontal overflow at ${label}`);
      assert.equal(metrics.fridgeHiddenDisplay, 'none', '#fridgeGroceryEarlier hidden must be display:none');
      assert.equal(metrics.schedHiddenDisplay, 'none', '#schedConfirm hidden must be display:none');
      assert.deepEqual(metrics.brokenHidden, [], `zero broken [hidden] elements: ${metrics.brokenHidden.join(', ')}`);
    } finally {
      await context.close();
    }
  });
}
