'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { createRequire } = require('node:module');

const PKG = path.resolve(__dirname, '..');
const rawTc = process.env.STORE_CI_TOOLCHAIN || path.resolve(PKG, '../scripts/toolchain/node_modules');
const TOOLCHAIN = fs.existsSync(path.join(rawTc, 'node_modules', 'express')) ? path.join(rawTc, 'node_modules') : rawTc;
const reqTc = createRequire(path.join(TOOLCHAIN, 'index.js'));
const express = reqTc('express');
const { chromium } = reqTc('playwright');
const histMod = require(path.join(PKG, 'routes', 'history-export.js'));

test('history-export unit: strict filters, secret/PAN redaction, and allowlisted JSON payload', () => {
  assert.equal(histMod.parseStrictHistoryFilters({ owner: 'bob' }).ok, false);
  assert.deepEqual(histMod.parseStrictHistoryFilters({ provider: 'stripe', mode: 'live', status: 'paid', q: 'inv' }), {
    ok: true, filters: { provider: 'stripe', mode: 'live', status: 'paid', q: 'inv' },
  });

  const synthKey = 'rk_' + 'live_' + 'replaceWithFixtureVal123';
  const scrubbed = histMod.scrubPaymentNote(`Key ${synthKey} card 4242 4242 4242 4242 cnon:card-nonce-ok Bearer tok999`);
  assert.equal(scrubbed.includes(synthKey), false);
  assert.equal(scrubbed.includes('4242 4242'), false);
  assert.equal(scrubbed.includes('cnon:card-nonce-ok'), false);
  assert.equal(scrubbed.includes('tok999'), false);

  const charges = [
    { charge_id: 'ch_1', provider: 'stripe', amount_cents: 5000, currency: 'usd', note: `Paid with ${synthKey}`, status: 'paid', test_mode: false, user_sub: 'alice-secret', created_at: '2026-12-19T18:00:00Z' },
    { charge_id: 'ch_2', provider: 'square', amount_cents: 1200, currency: 'usd', note: 'Sandbox test', status: 'completed', test_mode: true, user_sub: 'alice-secret', created_at: '2026-12-19T17:00:00Z' },
  ];
  const json = histMod.buildPaymentHistoryJson(charges, [charges[0]], { provider: 'all', mode: 'live', status: 'all', q: '' }, '2026-12-19T19:00:00Z');
  assert.equal(JSON.stringify(json).includes('alice-secret'), false);
  assert.equal(JSON.stringify(json).includes(synthKey), false);
  assert.equal(json.summary.liveCompletedCents, 5000);
  assert.equal(json.charges[0].amountFormatted, '50.00');
});

async function startPaymentsServer() {
  const byOwner = {
    alice: [
      { charge_id: 'ch_live_1', provider: 'stripe', amount_cents: 7500, currency: 'usd', note: 'Consulting card 4242 4242 4242 4242', status: 'paid', test_mode: false, created_at: '2026-12-19T18:00:00Z' },
      { charge_id: 'ch_test_2', provider: 'square', amount_cents: 2500, currency: 'usd', note: 'Sandbox verification', status: 'completed', test_mode: true, created_at: '2026-12-19T17:00:00Z' },
    ],
    bob: [
      { charge_id: 'ch_bob_9', provider: 'stripe', amount_cents: 9900, currency: 'usd', note: 'Bob confidential order', status: 'paid', test_mode: false, created_at: '2026-12-19T18:30:00Z' },
    ],
  };
  let activeSub = 'alice';
  const router = express.Router();
  router.get('/', (_req, res) => res.sendFile(path.join(PKG, 'tools', 'payments.html')));
  router.get('/providers', (_req, res) => res.json({ providers: [{ provider: 'stripe', connected: false, mode: 'not_connected' }] }));
  router.get('/history', (_req, res) => res.json({ charges: byOwner[activeSub] || [] }));
  histMod.registerPaymentHistoryExportRoutes(
    router,
    { pool: { async query(_sql, [sub]) { return { rows: byOwner[sub] || [] }; } } },
    { callerSub: (req) => (req.headers['x-test-sub'] === 'none' ? null : (req.headers['x-test-sub'] || activeSub)), ensurePaymentsSchema: async () => undefined },
  );

  const app = express();
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  app.get('/fonts/codicon.css', (_req, res) => res.type('css').send(''));
  app.get(/^\/shared\/.*\.css$/, (_req, res) => res.type('css').send(''));
  app.get(/^\/shared\/.*\.js$/, (_req, res) => res.type('js').send(''));
  app.get('/cockpit/js/app-workflows.js', (_req, res) => res.type('js').send('export async function mountConnectedActions(){return false;}'));
  app.use('/api/payments', router);

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    base: `http://127.0.0.1:${server.address().port}`,
    setSub(s) { activeSub = s; },
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

test('compiled GET and HEAD /history/export.json enforce auth, override guards, owner isolation, and redaction', async (t) => {
  const srv = await startPaymentsServer();
  t.after(() => srv.close());

  assert.equal((await fetch(`${srv.base}/api/payments/history/export.json`, { headers: { 'x-test-sub': 'none' } })).status, 401);
  assert.equal((await fetch(`${srv.base}/api/payments/history/export.json`, { headers: { 'x-oshal-owner': 'bob' } })).status, 400);
  assert.equal((await fetch(`${srv.base}/api/payments/history/export.json?owner=bob`)).status, 400);

  const headRes = await fetch(`${srv.base}/api/payments/history/export.json?mode=live`, { method: 'HEAD' });
  assert.equal(headRes.status, 200);
  assert.equal(headRes.headers.get('content-disposition'), 'attachment; filename="payments-history.json"');
  assert.equal(headRes.headers.get('cache-control'), 'private, no-store');
  assert.equal(headRes.headers.get('x-content-type-options'), 'nosniff');

  const jsonRes = await fetch(`${srv.base}/api/payments/history/export.json?mode=live`);
  const body = await jsonRes.json();
  assert.equal(body.summary.totalCharges, 2);
  assert.equal(body.summary.matchedCharges, 1);
  assert.equal(body.charges[0].chargeId, 'ch_live_1');
  assert.equal(JSON.stringify(body).includes('Bob confidential'), false);
  assert.equal(JSON.stringify(body).includes('4242 4242'), false);
});

async function verifyPaymentsViewport(browser, srv, viewport, isMobile) {
  const ctx = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
  const page = await ctx.newPage();
  const pageErrors = [], consoleErrors = [], failed404 = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('response', (r) => { if (r.status() === 404) failed404.push(r.url()); });

  await page.goto(`${srv.base}/api/payments`, { waitUntil: 'networkidle' });
  await page.waitForSelector('#histModePills button');

  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('skip-link')), true);

  await page.click('#histModePills button[data-ledger-mode="live"]');
  assert.equal(await page.locator('#histMode').inputValue(), 'live');
  assert.equal(await page.locator('#hist tbody tr:not([hidden])').count(), 1);

  const href = await page.locator('#histExportJson').getAttribute('href');
  assert.equal(href, '/api/payments/history/export.json?mode=live');
  const dl = await fetch(`${srv.base}${href}`);
  assert.equal(dl.status, 200);
  const parsed = await dl.json();
  assert.equal(parsed.charges.length, 1);
  assert.equal(parsed.charges[0].chargeId, 'ch_live_1');

  for (const sel of ['#histExportCsv', '#histExportJson', '#histModePills button[data-ledger-mode="live"]']) {
    const box = await page.locator(sel).boundingBox();
    assert.ok(box && box.width >= 44 && box.height >= 44, `${sel} target too small: ${JSON.stringify(box)}`);
  }
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 1, `horizontal overflow ${overflow}px at ${viewport.width}x${viewport.height}`);
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(consoleErrors, []);
  assert.deepEqual(failed404, []);
  await ctx.close();
}

for (const [viewport, isMobile] of [[{ width: 1440, height: 900 }, false], [{ width: 412, height: 915 }, true]]) {
  test(`${viewport.width}x${viewport.height}: mode pills, Export JSON, skip-link, and >= 44px targets work cleanly`, async (t) => {
    const srv = await startPaymentsServer();
    const browser = await chromium.launch({ headless: true });
    t.after(async () => { await browser.close(); await srv.close(); });
    await verifyPaymentsViewport(browser, srv, viewport, isMobile);
  });
}
