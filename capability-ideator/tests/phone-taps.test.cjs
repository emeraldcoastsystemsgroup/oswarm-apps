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
const ORIGIN = 'http://capability-ideator-taps.test';

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

for (const [label, viewport, isMobile] of [
  ['phone 412x915', { width: 412, height: 915 }, true],
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
]) {
  test(`${label}: Capability Ideator inputs (#title, #sourceUrl) and controls meet >= 44px with zero overflow`, async () => {
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await context.route(`${ORIGIN}/**`, (route) => {
      const p = new URL(route.request().url()).pathname;
      if (p === '/api/capability-ideator/review') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fs.readFileSync(HTML_PATH, 'utf8') });
      if (p === '/cockpit/js/app-handoff.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: 'export function receiveHandoff() {}' });
      if (p === '/cockpit/js/app-workflows.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: 'export async function mountConnectedActions() {}' });
      if (p.endsWith('.css')) return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
      if (p.endsWith('.js')) return route.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ metrics: [], items: [], applications: [] }) });
    });
    try {
      await page.goto(`${ORIGIN}/api/capability-ideator/review`, { waitUntil: 'load' });
      await page.waitForSelector('#title', { state: 'visible' });
      const metrics = await page.evaluate(() => {
        const box = (id) => { const r = document.getElementById(id).getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; };
        const vis = (el) => { const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return r.width > 1 && r.height > 1 && cs.display !== 'none' && cs.visibility !== 'hidden'; };
        const small = [...document.querySelectorAll('button, input:not([type="hidden"]), select')]
          .filter(vis)
          .map((el) => { const r = el.getBoundingClientRect(); return { id: el.id || '', tag: el.tagName.toLowerCase(), h: Math.round(r.height) }; })
          .filter((c) => c.h < 44);
        return {
          overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
          title: box('title'),
          sourceUrl: box('sourceUrl'),
          small,
        };
      });
      assert.deepEqual(errors, [], `zero page errors: ${errors.join('; ')}`);
      assert.equal(metrics.overflowX, false, `zero horizontal overflow at ${label}`);
      assert.ok(metrics.title.h >= 44, `#title height >= 44px: ${JSON.stringify(metrics.title)}`);
      assert.ok(metrics.sourceUrl.h >= 44, `#sourceUrl height >= 44px: ${JSON.stringify(metrics.sourceUrl)}`);
      assert.deepEqual(metrics.small, [], `zero sub-44px controls at ${label}: ${JSON.stringify(metrics.small)}`);
    } finally {
      await context.close();
    }
  });
}
