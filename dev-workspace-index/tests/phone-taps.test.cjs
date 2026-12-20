'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createDevWorkspaceIndexRoutes } = require('../routes/dev-workspace');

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
const ORIGIN = 'http://dev-workspace-taps.test';

async function renderAppHtml() {
  const handler = createDevWorkspaceIndexRoutes({ appPackageDir: path.resolve(__dirname, '..') });
  let html = '';
  const res = {
    statusCode: 200,
    setHeader() { return this; },
    status(c) { this.statusCode = c; return this; },
    type() { return this; },
    send(body) { html = String(body || ''); return this; },
    end(body) { html = String(body || ''); return this; },
  };
  await handler({ method: 'GET', url: '/app', path: '/app', headers: {} }, res, () => {});
  return html;
}

let browser;
let appHtml;
before(async () => {
  appHtml = await renderAppHtml();
  browser = await chromium.launch({ headless: true });
});
after(async () => { await browser?.close(); });

for (const [label, viewport, isMobile] of [
  ['phone 412x915', { width: 412, height: 915 }, true],
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
]) {
  test(`${label}: Developer Workspace Index controls (#on, #off, #q, #go) meet >= 44px with zero overflow`, async () => {
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await context.route(`${ORIGIN}/**`, (route) => {
      const p = new URL(route.request().url()).pathname;
      if (p === '/api/dev-workspace-index/app') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: appHtml });
      if (p === '/api/dev-workspace-index/dev-mode') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ superAdmin: true, devConsoleEnabled: true, packageEnabled: true, devMode: { enabled: false } }) });
      if (p.endsWith('.css')) return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
      if (p.endsWith('.js')) return route.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    });
    try {
      await page.goto(`${ORIGIN}/api/dev-workspace-index/app`, { waitUntil: 'load' });
      const metrics = await page.evaluate(() => {
        const box = (id) => { const r = document.getElementById(id).getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; };
        return {
          overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
          on: box('on'),
          off: box('off'),
          q: box('q'),
          go: box('go'),
        };
      });
      assert.deepEqual(errors, [], `zero page errors: ${errors.join('; ')}`);
      assert.equal(metrics.overflowX, false, `zero horizontal overflow at ${label}`);
      for (const id of ['on', 'off', 'q', 'go']) {
        assert.ok(metrics[id].h >= 44, `#${id} height >= 44px: ${JSON.stringify(metrics[id])}`);
      }
    } finally {
      await context.close();
    }
  });
}
