/**
 * -----------------------------------------------------------------------------
 * @module eats-history-export-browser.test
 */
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const harness = require('./eats-routes-harness.js');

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

const SEED_ORDERS = [
  {
    user_sub: 'browser-diner',
    store_id: 'ChIJ-taco-mahal',
    store_name: 'Taco Mahal',
    total: null,
    handoff_url: 'https://www.ubereats.com/search?q=Taco%20Mahal',
    created_at: '2026-12-18T18:10:00.000Z',
  },
  {
    user_sub: 'browser-diner',
    store_id: 'ChIJ-taco-mahal',
    store_name: 'Taco Mahal',
    total: null,
    handoff_url: 'https://www.ubereats.com/search?q=Taco%20Mahal',
    created_at: '2026-12-16T18:10:00.000Z',
  },
  {
    user_sub: 'browser-diner',
    store_id: 'ChIJ-thai-garden',
    store_name: '=Thai Garden',
    total: null,
    handoff_url: 'https://www.ubereats.com/search?q=Thai%20Garden',
    created_at: '2026-12-14T18:10:00.000Z',
  },
];

let browser;
let server;
let origin;

before(async () => {
  const express = loadToolchain('express');
  const { chromium } = loadToolchain('playwright');
  const pool = harness.fakePool({
    profiles: { 'browser-diner': { user_sub: 'browser-diner', default_address: '1 Synthetic Way, Pensacola, FL', dietary: [], favorite_cuisines: ['Mexican'], onboarded: true } },
    orders: SEED_ORDERS,
  });
  const { router } = harness.loadRoutes({ express, pool });
  const app = express();
  app.use(express.json());
  app.get('/cockpit/js/app-handoff.js', (_req, res) => res.type('application/javascript').send('export function receiveHandoff() {}'));
  app.get('/cockpit/js/app-workflows.js', (_req, res) => res.type('application/javascript').send('export async function mountConnectedActions() {}'));
  app.get('/shared/ui/css/:file', (_req, res) => res.type('text/css').send(''));
  app.get('/shared/ui/js/jarvis-chat-frame.js', (_req, res) => res.type('application/javascript').send('export function mountJarvisChat() { return { focus() {} }; }'));
  app.get('/shared/ui/js/surface-bridge-client.js', (_req, res) => res.type('application/javascript').send('export function createSurfaceBridgeClient() { return { attach() {}, emitContext() {} }; }'));
  app.get('/shared/ui/js/surface-bridge-producer.js', (_req, res) => res.type('application/javascript').send('export function createSurfaceProducer() { return { emitOps() {} }; }'));
  app.get('/shared/ui/js/:file', (_req, res) => res.type('application/javascript').send(''));
  app.use('/api/eats', (req, _res, next) => {
    req.oidc = { isAuthenticated: () => true, user: { sub: 'browser-diner' } };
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
  test(`${label}: Eats handoff history stats, repeat filter, search, and direct CSV download meet >= 44px with zero overflow`, async () => {
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    const page = await context.newPage();
    const pageErrors = [];
    const consoleErrors = [];
    page.on('pageerror', (e) => pageErrors.push(String(e)));
    page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
    try {
      await page.goto(`${origin}/api/eats/app`, { waitUntil: 'load' });
      await page.locator('#handoffStats .handoff-stat').first().waitFor({ state: 'visible', timeout: 10000 });
      const statsText = await page.locator('#handoffStats').innerText();
      assert.match(statsText, /Taco Mahal \(2x\)/);

      await page.locator('#handoffRepeatBtn').click();
      await page.waitForFunction(() => document.querySelectorAll('#handoffList .handoff-row').length === 2);
      const repeatHref = await page.locator('#exportEatsCsv').getAttribute('href');
      assert.equal(repeatHref, '/api/eats/orders/export.csv?repeatOnly=true');
      const jsonHref = await page.locator('#exportEatsJson').getAttribute('href');
      assert.equal(jsonHref, '/api/eats/orders/export.json?repeatOnly=true');

      const csvRepeat = await context.request.get(`${origin}${repeatHref}`);
      assert.equal(csvRepeat.status(), 200);
      assert.equal(csvRepeat.headers()['cache-control'], 'private, no-store');
      assert.equal(csvRepeat.headers()['x-content-type-options'], 'nosniff');
      assert.equal(csvRepeat.headers()['content-disposition'], 'attachment; filename="eats-opened-history.csv"');
      const repeatBody = await csvRepeat.text();
      assert.match(repeatBody, /Taco Mahal/);
      assert.doesNotMatch(repeatBody, /Thai Garden/);

      const jsonRepeat = await context.request.get(`${origin}${jsonHref}`);
      assert.equal(jsonRepeat.status(), 200);
      assert.equal(jsonRepeat.headers()['cache-control'], 'private, no-store');
      assert.equal(jsonRepeat.headers()['x-content-type-options'], 'nosniff');
      assert.equal(jsonRepeat.headers()['content-disposition'], 'attachment; filename="eats-opened-history.json"');
      const jsonText = await jsonRepeat.text();
      assert.doesNotMatch(jsonText, /browser-diner/);
      assert.equal(JSON.parse(jsonText).orders.length, 2);

      const headJson = await context.request.head(`${origin}${jsonHref}`);
      assert.equal(headJson.status(), 200);
      assert.equal(headJson.headers()['cache-control'], 'private, no-store');

      await page.locator('#handoffRepeatBtn').click();
      await page.locator('#handoffDays').selectOption('30');
      await page.locator('#handoffSearch').fill('Thai');
      await page.waitForFunction(() => document.querySelectorAll('#handoffList .handoff-row').length === 1);
      const searchHref = await page.locator('#exportEatsCsv').getAttribute('href');
      assert.equal(searchHref, '/api/eats/orders/export.csv?days=30&q=Thai');
      const csvThai = await context.request.get(`${origin}${searchHref}`);
      assert.match(await csvThai.text(), /'=Thai Garden/);

      const metrics = await page.evaluate(() => {
        const selectors = ['#handoffSearch', '#handoffDays', '#handoffRepeatBtn', '#exportEatsCsv', '#exportEatsJson', '#handoffList .handoff-row a'];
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

      await page.locator('#eatsSettingsBtn').click();
      await page.locator('#profileEditBox summary').click();
      await page.locator('#editCuisines').fill('Thai, Ramen');
      await page.locator('#editDietary').fill('peanut allergy');
      await page.locator('#editBudget').fill('40');
      await page.locator('#saveProfilePrefsBtn').click();
      await page.waitForFunction(() => (document.querySelector('#prefCuisine')?.textContent || '').includes('Thai, Ramen'));
      assert.match(await page.locator('#prefDiet').innerText(), /peanut allergy/);
      assert.equal(await page.locator('#prefBudget').innerText(), '$40');
      const dlgH = await page.evaluate(() => Math.round(document.querySelector('#saveProfilePrefsBtn').getBoundingClientRect().height));
      assert.ok(dlgH >= 44, `${label} #saveProfilePrefsBtn height >= 44px (got ${dlgH})`);
      await page.locator('#eatsSettingsClose').click();

      assert.deepEqual(pageErrors, [], `zero page errors: ${pageErrors.join('; ')}`);
      assert.deepEqual(consoleErrors, [], `zero console errors: ${consoleErrors.join('; ')}`);
    } finally {
      await context.close();
    }
  });
}
