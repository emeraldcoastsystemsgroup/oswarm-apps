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
const ORIGIN = 'http://127.0.0.1:42203';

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
  test(`${label}: Drone Relay phone inputs/selects/buttons meet >= 44px with zero horizontal overflow`, async () => {
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await context.route(`${ORIGIN}/**`, (route) => {
      const p = new URL(route.request().url()).pathname;
      if (p === '/api/drone-relay/app') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fs.readFileSync(path.join(TOOLS_DIR, 'drone-relay.html'), 'utf8') });
      if (p.endsWith('.css')) return route.fulfill({ status: 200, contentType: 'text/css; charset=utf-8', body: readToolAsset(p) });
      if (p.endsWith('.js') || p.endsWith('.mjs')) return route.fulfill({ status: 200, contentType: 'application/javascript', body: readToolAsset(p) });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ plans: [] }) });
    });
    try {
      await page.goto(`${ORIGIN}/api/drone-relay/app`, { waitUntil: 'load' });
      const metrics = await page.evaluate(() => {
        const ids = ['new-plan', 'f-title', 'f-length', 'f-transport', 'f-spacing', 'f-exponent', 'f-margin', 'f-degraded'];
        const boxes = {};
        for (const id of ids) {
          const el = document.getElementById(id);
          if (!el) continue;
          const r = el.getBoundingClientRect();
          boxes[id] = { h: Math.round(r.height), fontSize: parseFloat(getComputedStyle(el).fontSize) };
        }
        return {
          overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
          boxes,
        };
      });
      assert.deepEqual(errors, [], `zero page errors: ${errors.join('; ')}`);
      assert.equal(metrics.overflowX, false, `zero horizontal overflow at ${label}`);
      if (isMobile) {
        for (const [id, box] of Object.entries(metrics.boxes)) {
          assert.ok(box.h >= 44, `${id} phone height >= 44px: ${JSON.stringify(box)}`);
          if (id !== 'new-plan') assert.ok(box.fontSize >= 16, `${id} phone fontSize >= 16px: ${JSON.stringify(box)}`);
        }
      }
    } finally {
      await context.close();
    }
  });
}
