'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { fakePool, fakeProvider, loadRoutes } = require('./shopping-routes-harness');

const TOOLCHAIN = path.join(process.env.STORE_CI_TOOLCHAIN || path.resolve(__dirname, '..', '..', 'scripts', 'toolchain'), 'node_modules');
const express = require(path.join(TOOLCHAIN, 'express'));
const { chromium } = require(path.join(TOOLCHAIN, 'playwright'));

function nativeRail() {
  const refused = () => { throw Object.assign(new Error('Walmart is not connected'), { status: 503 }); };
  return fakeProvider({ status: () => ({ mode: 'not_connected' }), search: refused, cart: refused, deals: refused });
}

async function serve() {
  const pool = fakePool(), provider = nativeRail();
  const { router } = loadRoutes({ express, pool, provider });
  const app = express();
  app.use(express.json());
  app.get('/shared/ui/:kind/:file', (req, res) => res.type(req.params.kind === 'css' ? 'css' : 'js').send(''));
  app.get('/cockpit/js/app-handoff.js', (_req, res) => res.type('js').send('export function receiveHandoff() {}'));
  app.use('/api/purchasing', (req, res, next) => {
    const sub = req.headers['x-test-user'] || 'shopper-e2e';
    req.oidc = { user: { sub }, isAuthenticated: () => true };
    router(req, res, next);
  });
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  return { base: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((r) => server.close(r)) };
}

async function addItem(page, title) {
  await page.fill('#add-title', title);
  await page.press('#add-title', 'Enter');
  await page.waitForFunction((t) => [...document.querySelectorAll('#list-items .lr-title')].some((n) => n.textContent === t), title, { timeout: 10000 });
}

async function verifyShoppingFlow(page, base, user, width, mobile) {
  await page.goto(`${base}/api/purchasing/dashboard?view=lists`, { waitUntil: 'networkidle' });
  await addItem(page, '=SUM(1,2) Apples');
  await addItem(page, 'Whole Milk');
  await addItem(page, 'Sourdough Bread');

  await page.locator('.list-row', { hasText: 'Whole Milk' }).locator('input[type=checkbox]').check();
  await page.waitForFunction(() => (document.getElementById('list-counts')?.textContent || '').includes('2 to buy · 1 got'), undefined, { timeout: 10000 });

  await page.fill('#list-filter', 'apples');
  assert.deepEqual(await page.locator('#list-items .lr-title').allTextContents(), ['=SUM(1,2) Apples']);
  await page.fill('#list-filter', '');

  await page.click('#list-status-filter button[data-status="done"]');
  assert.deepEqual(await page.locator('#list-items .lr-title').allTextContents(), ['Whole Milk']);
  await page.click('#list-status-filter button[data-status="pending"]');
  assert.deepEqual(await page.locator('#list-items .lr-title').allTextContents(), ['=SUM(1,2) Apples', 'Sourdough Bread']);

  const listHref = await page.locator('#export-list-csv').getAttribute('href');
  assert.equal(listHref, '/api/purchasing/export/list.csv?status=pending');
  const listRes = await fetch(`${base}${listHref}`, { headers: { 'x-test-user': user } });
  assert.equal(listRes.status, 200);
  const listCsv = await listRes.text();
  assert.match(listCsv, /"'=SUM\(1,2\) Apples"/);
  assert.doesNotMatch(listCsv, /Whole Milk/);

  await page.click('#prefs summary');
  await page.fill('#pref-budget', '50');
  await page.locator('#pref-budget').dispatchEvent('change');
  await page.waitForFunction(() => (document.getElementById('pref-saved')?.textContent || '').includes('Saved'), undefined, { timeout: 10000 });

  await page.click('#order');
  await page.waitForFunction(() => document.querySelectorAll('#order-result .order-row').length === 2, undefined, { timeout: 10000 });

  await page.click('#budget-history summary');
  await page.waitForFunction(() => (document.getElementById('budget-summary')?.textContent || '').includes('Monthly budget: $50.00'), undefined, { timeout: 10000 });
  assert.match(await page.locator('#budget-summary').textContent(), /Month handoffs \(1\)/);
  assert.match(await page.locator('#handoff-history').textContent(), /2 items/);

  const histHref = await page.locator('#export-history-csv').getAttribute('href');
  const histRes = await fetch(`${base}${histHref}`, { headers: { 'x-test-user': user } });
  assert.equal(histRes.status, 200);
  assert.match(await histRes.text(), /order-test-uuid,walmart,2,0\.00/);

  if (mobile) {
    const small = await page.evaluate(() => {
      const vis = (el) => { const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return r.width > 1 && r.height > 1 && cs.display !== 'none' && cs.visibility !== 'hidden'; };
      return [...document.querySelectorAll('#list-filter, #list-status-filter .chip, #export-list-csv, #order, #export-history-csv, #budget-history summary')]
        .filter(vis).map((el) => ({ id: el.id || el.textContent.trim(), h: Math.round(el.getBoundingClientRect().height) })).filter((x) => x.h < 44);
    });
    assert.deepEqual(small, [], `all phone controls >= 44px: ${JSON.stringify(small)}`);
  }
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 1, `zero horizontal overflow at ${width}px (delta=${overflow})`);
}

test('desktop 1440x900 & phone 412x915: Shopping list filtering, budget/handoff history, and formula-safe CSV exports pass', { timeout: 90000 }, async (t) => {
  const srv = await serve();
  const browser = await chromium.launch({ headless: true });
  t.after(async () => { await browser.close(); await srv.close(); });

  for (const [width, height, mobile] of [[1440, 900, false], [412, 915, true]]) {
    const user = `shop-export-${width}`;
    const ctx = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, extraHTTPHeaders: { 'x-test-user': user } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await verifyShoppingFlow(page, srv.base, user, width, mobile);
    assert.deepEqual(errors, [], `zero pageerrors at ${width}px: ${errors.join('; ')}`);
    await ctx.close();
  }
});
