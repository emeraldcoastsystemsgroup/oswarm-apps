/**
 * -----------------------------------------------------------------------------
 * @module travel-searches-browser.test
 */
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const harness = require('./travel-routes-harness.js');

const PKG = path.resolve(__dirname, '..');
const XSS_CITY = '<img src=x onerror="window.__xss=1"> Austin';

function loadToolchain(name) {
  const roots = [
    process.env.STORE_CI_TOOLCHAIN,
    process.env.OSHAL_CORE_ROOT && path.join(process.env.OSHAL_CORE_ROOT, 'node_modules'),
    path.resolve(PKG, '../scripts/toolchain/node_modules'),
  ].filter(Boolean);
  for (const root of roots) {
    const candidate = path.join(root, name);
    if (fs.existsSync(candidate)) return require(candidate);
  }
  return require(name);
}

const SEED_SEARCHES = [
  {
    search_id: 's-e2e-1',
    user_sub: 'browser-traveller',
    kind: 'flight',
    route_key: 'flight:TPA-DCA',
    query: { origin: 'TPA', destination: 'DCA', departDate: '2027-01-15', returnDate: '2027-01-19', cabin: 'business' },
    best_price: '215.00',
    currency: 'USD',
    created_at: '2026-12-19T09:00:00.000Z',
  },
  {
    search_id: 's-e2e-2',
    user_sub: 'browser-traveller',
    kind: 'hotel',
    route_key: 'hotel:AUSTIN',
    query: { city: XSS_CITY, checkIn: '2027-02-10', checkOut: '2027-02-12' },
    best_price: '189.00',
    currency: 'USD',
    created_at: '2026-12-18T09:00:00.000Z',
  },
];

let browser;
let server;
let origin;

before(async () => {
  const express = loadToolchain('express');
  const { chromium } = loadToolchain('playwright');
  const pool = harness.fakePool({ searches: SEED_SEARCHES });
  const { router } = harness.loadRoutes({ express, pool, offers: [harness.offer(1, 215)] });
  const app = express();
  app.use(express.json());
  app.get('/cockpit/js/app-handoff.js', (_req, res) => res.type('application/javascript').send('export function receiveHandoff() {}'));
  app.get('/cockpit/js/app-workflows.js', (_req, res) => res.type('application/javascript').send('export async function mountConnectedActions() {}'));
  app.get('/shared/ui/css/:file', (_req, res) => res.type('text/css').send(''));
  app.get('/shared/ui/js/jarvis-chat-frame.js', (_req, res) => res.type('application/javascript').send('export function mountJarvisChat() { return { focus() {}, setHelp() {} }; }'));
  app.get('/shared/ui/js/:file', (_req, res) => res.type('application/javascript').send(''));
  app.use('/api/travel', (req, _res, next) => {
    req.oidc = { isAuthenticated: () => true, user: { sub: 'browser-traveller' } };
    next();
  }, router);
  server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true });
});

after(async () => {
  await browser?.close();
  if (server) await new Promise((resolve) => server.close(resolve));
});

async function assertRecentSearchesFlow(page, context, label) {
  await page.goto(`${origin}/api/travel/app`, { waitUntil: 'load' });
  await page.locator('#recentSearchList .watch-filtered-row').first().waitFor({ state: 'visible' });
  assert.equal(await page.evaluate(() => window.__xss), undefined, `${label}: hostile city stayed inert`);
  assert.equal(await page.locator('#recentSearches img').count(), 0, `${label}: zero injected img tags`);
  assert.equal(await page.locator('#recentSearchList .watch-filtered-row').count(), 2);

  await page.fill('#recentSearchFilter', 'DCA');
  assert.equal(await page.locator('#recentSearchList .watch-filtered-row').count(), 1);
  const csvHref = await page.getAttribute('#exportSearchesCsv', 'href');
  assert.equal(csvHref, '/api/travel/searches/export.csv?q=DCA');

  const csvRes = await context.request.get(`${origin}${csvHref}`);
  assert.equal(csvRes.status(), 200);
  assert.equal(csvRes.headers()['content-disposition'], 'attachment; filename="travel-searches.csv"');
  assert.equal(csvRes.headers()['x-content-type-options'], 'nosniff');
  assert.match(await csvRes.text(), /s-e2e-1,flight,TPA -> DCA,2027-01-15,2027-01-19,Business,215\.00,USD/);

  await page.click('#recentSearchList .watch-filtered-row button');
  assert.equal(await page.inputValue('#f_origin'), 'TPA');
  assert.equal(await page.inputValue('#f_dest'), 'DCA');
  assert.equal(await page.inputValue('#f_depart'), '2027-01-15');
  assert.equal(await page.inputValue('#f_cabin'), 'business');

  const layout = await page.evaluate(() => ({
    overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    controls: ['#recentSearchFilter', '#exportSearchesCsv', '#recentSearchList button']
      .map((sel) => ({ sel, h: Math.round(document.querySelector(sel).getBoundingClientRect().height) })),
  }));
  assert.equal(layout.overflowX, false, `${label}: zero horizontal overflow`);
  for (const ctrl of layout.controls) assert.ok(ctrl.h >= 44, `${label}: ${ctrl.sel} height ${ctrl.h}px < 44px`);
}

for (const [label, viewport, isMobile] of [
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
  ['phone 412x915', { width: 412, height: 915 }, true],
]) {
  test(`${label}: Travel recent searches filter, Fill form replay, and CSV download work with >= 44px controls`, async () => {
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err}`));
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`); });
    try {
      await assertRecentSearchesFlow(page, context, label);
      assert.deepEqual(errors, [], `${label}: zero console/page errors: ${errors.join('; ')}`);
    } finally {
      await context.close();
    }
  });
}
