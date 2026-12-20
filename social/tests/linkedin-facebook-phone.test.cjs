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
const ORIGIN = 'http://127.0.0.1:42602';

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

for (const [label, viewport, isMobile] of [
  ['phone 412x915', { width: 412, height: 915 }, true],
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
]) {
  test(`${label}: LinkedIn Queue hidden/input cascade and Facebook Stream phone links meet >= 44px`, async () => {
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await context.route(`${ORIGIN}/**`, (route) => {
      const p = new URL(route.request().url()).pathname;
      if (p === '/li') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fs.readFileSync(path.join(TOOLS_DIR, 'linkedin-queue.html'), 'utf8') });
      if (p === '/fb') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fs.readFileSync(path.join(TOOLS_DIR, 'facebook-stream.html'), 'utf8') });
      if (p.endsWith('.css')) return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
      if (p.endsWith('.js')) return route.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ requests: [], accounts: [], pages: [] }) });
    });
    try {
      await page.goto(`${ORIGIN}/li`, { waitUntil: 'load' });
      const li = await page.evaluate(() => {
        const inp = document.querySelector('input[name="topic"]');
        return {
          overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
          accountLabelDisplay: getComputedStyle(document.getElementById('account-label')).display,
          inputH: Math.round(inp.getBoundingClientRect().height),
          inputFs: parseFloat(getComputedStyle(inp).fontSize),
        };
      });
      assert.equal(li.overflowX, false, `linkedin zero overflow at ${label}`);
      assert.equal(li.accountLabelDisplay, 'none', '#account-label[hidden] must be display:none');
      assert.ok(li.inputH >= 44, `topic input height >= 44px (got ${li.inputH}px)`);
      if (isMobile) assert.ok(li.inputFs >= 16, `topic input phone fontSize >= 16px (got ${li.inputFs}px)`);

      await page.goto(`${ORIGIN}/fb`, { waitUntil: 'load' });
      await page.waitForTimeout(150);
      const fb = await page.evaluate(() => ({
        overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
        links: [...document.querySelectorAll('.empty a')].map((a) => Math.round(a.getBoundingClientRect().height)),
      }));
      assert.equal(fb.overflowX, false, `facebook zero overflow at ${label}`);
      if (isMobile && fb.links.length) {
        for (const h of fb.links) assert.ok(h >= 44, `facebook empty link phone height >= 44px (got ${h}px)`);
      }
      assert.deepEqual(errors, [], `zero page errors: ${errors.join('; ')}`);
    } finally {
      await context.close();
    }
  });
}
