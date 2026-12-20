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
const ORIGIN = 'http://127.0.0.1:42603';

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

for (const [label, viewport, isMobile] of [
  ['phone 412x915', { width: 412, height: 915 }, true],
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
]) {
  test(`${label}: Spaces capture buttons and live-capture link meet >= 44px with zero overflow`, async () => {
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await context.route(`${ORIGIN}/**`, (route) => {
      const p = new URL(route.request().url()).pathname;
      if (p === '/cap') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fs.readFileSync(path.join(TOOLS_DIR, 'spaces-capture.html'), 'utf8') });
      if (p === '/sp') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fs.readFileSync(path.join(TOOLS_DIR, 'spaces.html'), 'utf8') });
      if (p === '/cockpit/js/app-handoff.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: 'export function receiveHandoff(){}' });
      if (p === '/cockpit/js/app-workflows.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: 'export async function mountConnectedActions(){ return { count: 0 }; }' });
      if (p.endsWith('.css')) return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
      if (p.endsWith('.js') || p.endsWith('.mjs')) return route.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ spaces: [], jobs: [], capabilities: {} }) });
    });
    try {
      await page.goto(`${ORIGIN}/cap`, { waitUntil: 'load' });
      const cap = await page.evaluate(() => ({
        overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
        prevH: Math.round(document.getElementById('prev').getBoundingClientRect().height),
        nextH: Math.round(document.getElementById('next').getBoundingClientRect().height),
      }));
      assert.equal(cap.overflowX, false, `capture zero overflow at ${label}`);
      assert.ok(cap.prevH >= 44 && cap.nextH >= 44, `capture #prev/#next >= 44px: ${JSON.stringify(cap)}`);

      await page.goto(`${ORIGIN}/sp`, { waitUntil: 'load' });
      const sp = await page.evaluate(() => ({
        overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
        liveH: Math.round(document.getElementById('live-capture').getBoundingClientRect().height),
      }));
      assert.equal(sp.overflowX, false, `spaces zero overflow at ${label}`);
      if (isMobile) assert.ok(sp.liveH >= 44, `#live-capture phone height >= 44px (got ${sp.liveH}px)`);
      assert.deepEqual(errors, [], `zero page errors: ${errors.join('; ')}`);
    } finally {
      await context.close();
    }
  });
}
