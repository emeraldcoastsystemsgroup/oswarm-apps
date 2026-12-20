/**
 * -----------------------------------------------------------------------------
 * @module travel-export-browser.test
 */
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const harness = require('./travel-routes-harness.js');

const PKG = path.resolve(__dirname, '..');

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

const SEED_WATCHES = [
  {
    watch_id: 'w-e2e-1',
    user_sub: 'browser-traveller',
    kind: 'flight',
    route_key: 'flight:TPA-DCA',
    status: 'tripped',
    last_price: '180.00',
    target_price: '210.00',
    currency: 'USD',
    query: { origin: 'TPA', destination: 'DCA', departDate: '2027-01-15', returnDate: '2027-01-19', cabin: 'economy', pax: 1 },
    created_at: '2026-12-01T12:00:00.000Z',
  },
  {
    watch_id: 'w-e2e-2',
    user_sub: 'browser-traveller',
    kind: 'hotel',
    route_key: 'hotel:DENVER',
    status: 'active',
    last_price: '250.00',
    target_price: '220.00',
    currency: 'USD',
    query: { city: 'Denver', checkIn: '2027-02-10', checkOut: '2027-02-12' },
    created_at: '2026-12-02T12:00:00.000Z',
  },
];

let browser;
let server;
let origin;

before(async () => {
  const express = loadToolchain('express');
  const { chromium } = loadToolchain('playwright');
  const pool = harness.fakePool({ watches: SEED_WATCHES });
  const { router } = harness.loadRoutes({ express, pool, offers: [harness.offer(1, 180)] });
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

for (const [label, viewport, isMobile] of [
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
  ['phone 412x915', { width: 412, height: 915 }, true],
]) {
  test(`${label}: Travel watch summary, filters, and direct CSV/.ics downloads work cleanly with >= 44px controls`, async () => {
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    const page = await context.newPage();
    const pageErrors = [];
    const consoleErrors = [];
    page.on('pageerror', (e) => pageErrors.push(String(e)));
    page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
    try {
      await page.goto(`${origin}/api/travel/app`, { waitUntil: 'load' });
      await page.locator('#watchSummary .watch-stat').first().waitFor({ state: 'visible', timeout: 10000 });
      const summaryText = await page.locator('#watchSummary').innerText();
      assert.match(summaryText, /\$430\.00/);
      assert.match(summaryText, /2027-01-15/);

      await page.locator('#watchKindFilter').selectOption('hotel');
      await page.locator('#watchSearch').fill('Denver');
      await page.waitForFunction(() => document.querySelectorAll('#watchFilteredList .watch-filtered-row').length === 1);

      const csvHref = await page.locator('#exportWatchesCsv').getAttribute('href');
      const icsHref = await page.locator('#exportWatchesIcs').getAttribute('href');
      assert.match(csvHref, /\/api\/travel\/watches\/export\.csv\?kind=hotel&q=Denver$/);
      assert.match(icsHref, /\/api\/travel\/watches\/export\.ics\?kind=hotel&q=Denver$/);

      const csvResp = await context.request.get(`${origin}${csvHref}`);
      assert.equal(csvResp.status(), 200);
      assert.equal(csvResp.headers()['x-content-type-options'], 'nosniff');
      assert.equal(csvResp.headers()['content-disposition'], 'attachment; filename="travel-watches.csv"');
      const csvBody = await csvResp.text();
      assert.match(csvBody, /w-e2e-2,hotel,active,Hotel in Denver,2027-02-10,2027-02-12/);
      assert.doesNotMatch(csvBody, /w-e2e-1/);

      const icsResp = await context.request.get(`${origin}${icsHref}`);
      assert.equal(icsResp.status(), 200);
      assert.equal(icsResp.headers()['x-content-type-options'], 'nosniff');
      assert.equal(icsResp.headers()['content-disposition'], 'attachment; filename="travel-trips.ics"');
      const icsBody = await icsResp.text();
      assert.match(icsBody, /^BEGIN:VCALENDAR\r\n/);
      assert.match(icsBody, /DTSTART;VALUE=DATE:20270210\r\nDTEND;VALUE=DATE:20270213\r\n/);
      assert.match(icsBody, /SUMMARY:Travel watch: Hotel in Denver\r\n/);

      const metrics = await page.evaluate(() => {
        const selectors = ['#watchKindFilter', '#watchStatusFilter', '#watchSearch', '#exportWatchesCsv', '#exportWatchesIcs'];
        const heights = {};
        for (const sel of selectors) {
          const r = document.querySelector(sel).getBoundingClientRect();
          heights[sel] = Math.round(r.height);
        }
        return {
          overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
          heights,
        };
      });
      assert.equal(metrics.overflowX, false, `zero horizontal overflow at ${label}`);
      for (const [sel, h] of Object.entries(metrics.heights)) {
        assert.ok(h >= 44, `${label} ${sel} height >= 44px (got ${h})`);
      }
      assert.deepEqual(pageErrors, [], `zero page errors: ${pageErrors.join('; ')}`);
      assert.deepEqual(consoleErrors, [], `zero console errors: ${consoleErrors.join('; ')}`);
    } finally {
      await context.close();
    }
  });
}
