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
const ORIGIN = 'http://127.0.0.1:42401';

const PAGES = [
  ['compose', 'switchboard-compose.html', ['#wsel']],
  ['stage', 'switchboard-stage.html', ['#wsel']],
  ['inbox', 'switchboard-inbox.html', ['#wsnote a']],
  ['streams', 'switchboard-streams.html', ['#refreshBtn', '#newBtn', '#qbox', '#wsfilter']],
  ['workspaces', 'switchboard-workspaces.html', ['.btn.sm', '.noacct a']],
];

function stubJson(pathname) {
  if (pathname.endsWith('/workspaces')) return JSON.stringify({ workspaces: [] });
  if (pathname.endsWith('/accounts')) return JSON.stringify({ accounts: [] });
  return JSON.stringify({});
}

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

for (const [label, viewport, isMobile] of [
  ['phone 412x915', { width: 412, height: 915 }, true],
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
]) {
  test(`${label}: Switchboard compose/stage/inbox/streams/workspaces controls meet phone >= 44px with zero overflow`, async () => {
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    const page = await context.newPage();
    try {
      for (const [slug, file, selectors] of PAGES) {
        const errors = [];
        page.removeAllListeners('pageerror');
        page.on('pageerror', (e) => errors.push(String(e)));
        await page.unrouteAll();
        await page.route(`${ORIGIN}/**`, (route) => {
          const p = new URL(route.request().url()).pathname;
          if (p === `/__sb/${slug}`) return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fs.readFileSync(path.join(TOOLS_DIR, file), 'utf8') });
          if (p === '/cockpit/js/app-handoff.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: 'export function receiveHandoff(){}' });
          if (p === '/cockpit/js/app-workflows.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: 'export function mountConnectedActions(){} export async function requestHandoff(){}' });
          if (p.endsWith('.css')) return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
          if (p.endsWith('.js') || p.endsWith('.mjs')) return route.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
          return route.fulfill({ status: 200, contentType: 'application/json', body: stubJson(p) });
        });
        await page.goto(`${ORIGIN}/__sb/${slug}`, { waitUntil: 'load' });
        await page.waitForTimeout(150);
        const metrics = await page.evaluate((sels) => {
          const out = {};
          for (const sel of sels) {
            const el = document.querySelector(sel);
            if (!el) continue;
            const r = el.getBoundingClientRect();
            if (r.width > 0 && r.height > 0) out[sel] = Math.round(r.height);
          }
          return { overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1, out };
        }, selectors);
        assert.deepEqual(errors, [], `${slug} zero page errors: ${errors.join('; ')}`);
        assert.equal(metrics.overflowX, false, `${slug} zero horizontal overflow at ${label}`);
        if (isMobile) {
          for (const [sel, h] of Object.entries(metrics.out)) {
            assert.ok(h >= 44, `${slug} ${sel} phone height >= 44px (got ${h}px)`);
          }
        }
      }
    } finally {
      await context.close();
    }
  });
}
