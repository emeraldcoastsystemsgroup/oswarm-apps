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
const TOOLS = path.resolve(__dirname, '../tools');
const ORIGIN = 'http://business-ledger-taps.test';

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

for (const [label, viewport, isMobile] of [
  ['phone 412x915', { width: 412, height: 915 }, true],
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
]) {
  test(`${label}: Business Ledger honors [hidden] on #controls/#tabs and keeps all controls >= 44px with zero overflow`, async () => {
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await context.route(`${ORIGIN}/**`, (route) => {
      const p = new URL(route.request().url()).pathname;
      if (p === '/api/business-ledger/app') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fs.readFileSync(path.join(TOOLS, 'ledger.html'), 'utf8') });
      if (p === '/api/business-ledger/ui/ledger.css') return route.fulfill({ status: 200, contentType: 'text/css', body: fs.readFileSync(path.join(TOOLS, 'ledger.css'), 'utf8') });
      if (p.endsWith('.css')) return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
      if (p.endsWith('.js')) return route.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    });
    try {
      await page.goto(`${ORIGIN}/api/business-ledger/app`, { waitUntil: 'load' });
      const beforeSetup = await page.evaluate(() => {
        const rect = (id) => { const r = document.getElementById(id).getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; };
        return { controls: rect('controls'), tabs: rect('tabs'), overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1 };
      });
      assert.deepEqual(errors, [], `zero page errors: ${errors.join('; ')}`);
      assert.equal(beforeSetup.overflowX, false, `zero horizontal overflow before setup at ${label}`);
      assert.deepEqual(beforeSetup.controls, { w: 0, h: 0 }, '#controls stays hidden when [hidden] is set');
      assert.deepEqual(beforeSetup.tabs, { w: 0, h: 0 }, '#tabs stays hidden when [hidden] is set');

      const active = await page.evaluate(() => {
        for (const id of ['controls', 'tabs', 'setup']) document.getElementById(id).hidden = false;
        const vis = (el) => { const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return r.width > 1 && r.height > 1 && cs.display !== 'none' && cs.visibility !== 'hidden'; };
        const small = [...document.querySelectorAll('button, a.btn, input:not([type="hidden"]):not([type="checkbox"]), select')]
          .filter(vis)
          .map((el) => { const r = el.getBoundingClientRect(); return { id: el.id || '', cls: String(el.className || ''), h: Math.round(r.height) }; })
          .filter((c) => c.h < 44);
        return { overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1, small };
      });
      assert.equal(active.overflowX, false, `zero horizontal overflow when active at ${label}`);
      assert.deepEqual(active.small, [], `zero sub-44px controls when active at ${label}: ${JSON.stringify(active.small)}`);
    } finally {
      await context.close();
    }
  });
}
