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
const ORIGIN = 'http://127.0.0.1:42206';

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
  test(`${label}: Blade Studio inline link and header buttons meet >= 44px on phone with zero overflow`, async () => {
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await context.route(`${ORIGIN}/**`, (route) => {
      const p = new URL(route.request().url()).pathname;
      if (p === '/api/ocean-lab/blade-studio') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fs.readFileSync(path.join(TOOLS_DIR, 'blade-studio.html'), 'utf8') });
      if (p.endsWith('.css')) return route.fulfill({ status: 200, contentType: 'text/css; charset=utf-8', body: readToolAsset(p) });
      if (p.endsWith('.js') || p.endsWith('.mjs')) return route.fulfill({ status: 200, contentType: 'application/javascript', body: readToolAsset(p) });
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    });
    try {
      await page.goto(`${ORIGIN}/api/ocean-lab/blade-studio`, { waitUntil: 'load' });
      const metrics = await page.evaluate(() => {
        const inlineBtn = document.querySelector('button.link.inline');
        const btnH = (id) => Math.round(document.getElementById(id).getBoundingClientRect().height);
        return {
          overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
          inlineH: inlineBtn ? Math.round(inlineBtn.getBoundingClientRect().height) : 0,
          exportH: btnH('export-open'),
          briefH: btnH('brief-open'),
          helpH: btnH('help-open'),
        };
      });
      assert.deepEqual(errors, [], `zero page errors: ${errors.join('; ')}`);
      assert.equal(metrics.overflowX, false, `zero horizontal overflow at ${label}`);
      if (isMobile) {
        assert.ok(metrics.inlineH >= 44, `button.link.inline height >= 44px (got ${metrics.inlineH}px)`);
        assert.ok(metrics.exportH >= 44 && metrics.briefH >= 44 && metrics.helpH >= 44, `header buttons >= 44px: ${JSON.stringify(metrics)}`);
      }
    } finally {
      await context.close();
    }
  });
}
