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
const ORIGIN = 'http://127.0.0.1:42405';

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

for (const [label, viewport, isMobile] of [
  ['phone 412x915', { width: 412, height: 915 }, true],
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
]) {
  test(`${label}: Calendar honors [hidden] on #briefsBar and #briefPanel with zero overflow`, async () => {
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await context.route(`${ORIGIN}/**`, (route) => {
      const p = new URL(route.request().url()).pathname;
      if (p === '/api/calendar/review') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fs.readFileSync(HTML_PATH, 'utf8') });
      if (p === '/cockpit/js/app-handoff.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: 'export function receiveHandoff(){}' });
      if (p === '/cockpit/js/app-workflows.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: 'export async function mountConnectedActions(){ return { count: 0 }; }' });
      if (p === '/api/calendar/review/calendar-workspace.mjs') return route.fulfill({ status: 200, contentType: 'application/javascript', body: 'export function createCalendarWorkspace(){ return { refresh(){} }; } export function mountPersonalCalendar(){} export async function confirmInPage(){ return false; }' });
      if (p.endsWith('.css')) return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
      if (p.endsWith('.js') || p.endsWith('.mjs')) return route.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ metrics: [], items: [], briefs: [], events: [] }) });
    });
    try {
      await page.goto(`${ORIGIN}/api/calendar/review`, { waitUntil: 'load' });
      const metrics = await page.evaluate(() => ({
        overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
        briefsBarDisplay: getComputedStyle(document.getElementById('briefsBar')).display,
        briefPanelDisplay: getComputedStyle(document.getElementById('briefPanel')).display,
        brokenHidden: [...document.querySelectorAll('[hidden]')].filter((el) => getComputedStyle(el).display !== 'none').map((el) => el.id || el.tagName),
      }));
      assert.deepEqual(errors, [], `zero page errors: ${errors.join('; ')}`);
      assert.equal(metrics.overflowX, false, `zero horizontal overflow at ${label}`);
      assert.equal(metrics.briefsBarDisplay, 'none', '#briefsBar[hidden] must be display:none');
      assert.equal(metrics.briefPanelDisplay, 'none', '#briefPanel[hidden] must be display:none');
      assert.deepEqual(metrics.brokenHidden, [], `zero broken [hidden] elements: ${metrics.brokenHidden.join(', ')}`);
    } finally {
      await context.close();
    }
  });
}
