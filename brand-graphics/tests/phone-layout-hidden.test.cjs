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
const ORIGIN = 'http://127.0.0.1:41998';

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

for (const [label, viewport, isMobile] of [
  ['phone 412x915', { width: 412, height: 915 }, true],
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
]) {
  test(`${label}: Brand Graphics honors [hidden] on #sourceUrl/#mode, >= 44px controls, and zero overflow`, async () => {
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await context.route(`${ORIGIN}/**`, (route) => {
      const p = new URL(route.request().url()).pathname;
      if (p === '/api/brand-graphics/review') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fs.readFileSync(HTML_PATH, 'utf8') });
      if (p === '/cockpit/js/app-handoff.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: 'export function receiveHandoff() {}' });
      if (p === '/cockpit/js/app-workflows.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: 'export async function requestHandoff() {}' });
      if (p.endsWith('.css')) return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
      if (p.endsWith('.js') || p.endsWith('.mjs')) return route.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    });
    try {
      await page.goto(`${ORIGIN}/api/brand-graphics/review`, { waitUntil: 'load' });
      const metrics = await page.evaluate(() => {
        const rect = (id) => { const r = document.getElementById(id).getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; };
        const vis = (el) => { const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return r.width > 1 && r.height > 1 && cs.display !== 'none' && cs.visibility !== 'hidden'; };
        const small = [...document.querySelectorAll('button, input:not([type="hidden"]), select')]
          .filter(vis)
          .map((el) => { const r = el.getBoundingClientRect(); return { id: el.id || '', tag: el.tagName.toLowerCase(), h: Math.round(r.height) }; })
          .filter((c) => c.h < 44);
        return {
          overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
          sourceUrl: rect('sourceUrl'),
          mode: rect('mode'),
          brandStyle: rect('brandStyle'),
          music: rect('music'),
          small,
        };
      });
      assert.deepEqual(errors, [], `zero page errors: ${errors.join('; ')}`);
      assert.equal(metrics.overflowX, false, `zero horizontal overflow at ${label}`);
      assert.deepEqual(metrics.sourceUrl, { w: 0, h: 0 }, '#sourceUrl stays hidden');
      assert.deepEqual(metrics.mode, { w: 0, h: 0 }, '#mode stays hidden');
      assert.ok(metrics.brandStyle.h >= 44 && metrics.music.h >= 44, `selects >= 44px: ${JSON.stringify(metrics)}`);
      assert.deepEqual(metrics.small, [], `zero sub-44px controls at ${label}: ${JSON.stringify(metrics.small)}`);
    } finally {
      await context.close();
    }
  });
}
