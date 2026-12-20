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
const HTML_PATH = path.resolve(__dirname, '../tools/shopping-chat.html');
const ORIGIN = 'http://127.0.0.1:42407';

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

for (const [label, viewport, isMobile] of [
  ['phone 412x915', { width: 412, height: 915 }, true],
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
]) {
  test(`${label}: Shopping Concierge phone inputs, buttons, and chips meet >= 44px with zero overflow`, async () => {
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await context.route(`${ORIGIN}/**`, (route) => {
      const p = new URL(route.request().url()).pathname;
      if (p === '/api/purchasing/chat-ui') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fs.readFileSync(HTML_PATH, 'utf8') });
      if (p === '/cockpit/js/app-handoff.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: 'export function receiveHandoff(){}' });
      if (p === '/cockpit/js/app-workflows.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: 'export async function mountConnectedActions(){ return { count: 0 }; } export async function requestHandoff(){}' });
      if (p.endsWith('.css')) return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
      if (p.endsWith('.js') || p.endsWith('.mjs')) return route.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ configured: false, items: [], lists: [], cart: [] }) });
    });
    try {
      await page.goto(`${ORIGIN}/api/purchasing/chat-ui`, { waitUntil: 'load' });
      const metrics = await page.evaluate(() => {
        const inputs = ['#shipAddress', '#query'].map((s) => {
          const el = document.querySelector(s);
          return el ? { s, h: Math.round(el.getBoundingClientRect().height), fs: parseFloat(getComputedStyle(el).fontSize) } : null;
        }).filter(Boolean);
        const btns = [...document.querySelectorAll('#locBtn, #searchBtn, .chip')].map((el) => ({
          id: el.id || el.textContent.trim().slice(0, 18),
          h: Math.round(el.getBoundingClientRect().height),
        })).filter((x) => x.h > 0);
        return { overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1, inputs, btns };
      });
      assert.deepEqual(errors, [], `zero page errors: ${errors.join('; ')}`);
      assert.equal(metrics.overflowX, false, `zero horizontal overflow at ${label}`);
      if (isMobile) {
        assert.ok(metrics.inputs.length === 2, 'both search and address inputs rendered');
        for (const inp of metrics.inputs) {
          assert.ok(inp.h >= 44, `${inp.s} phone height >= 44px: ${JSON.stringify(inp)}`);
          assert.ok(inp.fs >= 16, `${inp.s} phone fontSize >= 16px: ${JSON.stringify(inp)}`);
        }
        assert.ok(metrics.btns.length >= 4, 'action buttons and category chips rendered');
        for (const b of metrics.btns) {
          assert.ok(b.h >= 44, `${b.id} phone height >= 44px (got ${b.h}px)`);
        }
      }
    } finally {
      await context.close();
    }
  });
}
