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
const ORIGIN = 'http://127.0.0.1:42204';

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
  test(`${label}: AI Office phone command ribbons and title inputs meet >= 44px with zero page overflow`, async () => {
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await context.route(`${ORIGIN}/**`, (route) => {
      const p = new URL(route.request().url()).pathname;
      if (p === '/api/presentations/sections/ui') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fs.readFileSync(path.join(TOOLS_DIR, 'presentations.html'), 'utf8') });
      if (p.endsWith('.css')) return route.fulfill({ status: 200, contentType: 'text/css; charset=utf-8', body: readToolAsset(p) });
      if (p === '/cockpit/js/app-workflows.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: 'export function mountConnectedActions(){} export async function requestHandoff(){}' });
      if (p === '/cockpit/js/app-handoff.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: 'export function receiveHandoff(){}' });
      if (p.endsWith('.js') || p.endsWith('.mjs')) return route.fulfill({ status: 200, contentType: 'application/javascript', body: readToolAsset(p) });
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    });
    try {
      await page.goto(`${ORIGIN}/api/presentations/sections/ui`, { waitUntil: 'load' });
      const metrics = await page.evaluate(() => {
        const ids = ['officeFormat', 'officeSetup', 'openBtn', 'officePartner', 'wzReopen', 'genBtn', 'emailBtn', 'slackBtn', 'recapMeetingLink', 'destChip', 'title', 'subtitleInput'];
        const boxes = {};
        for (const id of ids) {
          const el = document.getElementById(id);
          if (!el) continue;
          boxes[id] = Math.round(el.getBoundingClientRect().height);
        }
        return {
          overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
          boxes,
        };
      });
      assert.deepEqual(errors, [], `zero page errors: ${errors.join('; ')}`);
      assert.equal(metrics.overflowX, false, `zero horizontal overflow at ${label}`);
      if (isMobile) {
        for (const [id, h] of Object.entries(metrics.boxes)) {
          assert.ok(h >= 44, `${id} phone height >= 44px (got ${h}px)`);
        }
      }
    } finally {
      await context.close();
    }
  });
}
