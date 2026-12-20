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
const ORIGIN = 'http://daily-trade-recap-taps.test';
const EMPTY_SUMMARY = {
  metrics: [{ id: 'trading-sessions', label: 'Trading sessions', value: '0' }],
  items: [],
};

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

for (const [label, viewport, isMobile] of [
  ['phone 412x915', { width: 412, height: 915 }, true],
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
]) {
  test(`${label}: Daily Trade Recap empty-state Open Trading link and Refresh button meet >= 44px with zero overflow`, async () => {
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await context.route(`${ORIGIN}/**`, (route) => {
      const p = new URL(route.request().url()).pathname;
      if (p === '/api/daily-trade-recap/review') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fs.readFileSync(HTML_PATH, 'utf8') });
      if (p === '/api/daily-trade-recap/home-summary') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(EMPTY_SUMMARY) });
      if (p === '/cockpit/js/app-handoff.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: 'export function receiveHandoff() {}' });
      if (p === '/cockpit/js/app-workflows.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: 'export async function mountConnectedActions() {}' });
      if (p.endsWith('.css')) return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
      if (p.endsWith('.js')) return route.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    });
    try {
      await page.goto(`${ORIGIN}/api/daily-trade-recap/review`, { waitUntil: 'load' });
      await page.waitForSelector('.empty a', { state: 'visible', timeout: 10000 });
      const metrics = await page.evaluate(() => {
        const box = (sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; };
        return {
          overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
          openTrading: box('.empty a'),
          refresh: box('#refresh'),
        };
      });
      assert.deepEqual(errors, [], `zero page errors: ${errors.join('; ')}`);
      assert.equal(metrics.overflowX, false, `zero horizontal overflow at ${label}`);
      assert.ok(metrics.openTrading.h >= 44, `Open Trading link height >= 44px: ${JSON.stringify(metrics.openTrading)}`);
      assert.ok(metrics.refresh.h >= 44, `Refresh button height >= 44px: ${JSON.stringify(metrics.refresh)}`);
    } finally {
      await context.close();
    }
  });
}
