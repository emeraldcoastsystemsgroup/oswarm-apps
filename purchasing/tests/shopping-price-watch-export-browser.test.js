'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { fakePool, fakeProvider, loadRoutes } = require('./shopping-routes-harness');
const { testPriceSource, loadCompiled } = require('./price-watch-test-source');

const TOOLCHAIN = path.join(process.env.STORE_CI_TOOLCHAIN || path.resolve(__dirname, '..', '..', 'scripts', 'toolchain'), 'node_modules');
const express = require(path.join(TOOLCHAIN, 'express'));
const { chromium } = require(path.join(TOOLCHAIN, 'playwright'));

function watchPool(seed) {
  const rows = seed.map((r) => ({ ...r }));
  const out = (list) => ({ rows: list.map((r) => ({ ...r })), rowCount: list.length });
  return {
    async query(text, params = []) {
      const s = String(text).trim();
      const mine = rows.filter((r) => r.user_sub === params[0]);
      if (/^SELECT watch_id[\s\S]*WHERE user_sub = \$1 AND status = 'active'/.test(s)) return out(mine.filter((r) => r.status === 'active'));
      if (/^SELECT watch_id[\s\S]*WHERE user_sub = \$1\s+ORDER BY status ASC/.test(s)) return out(mine.slice().sort((a, b) => String(a.status).localeCompare(String(b.status))));
      if (/^SELECT MAX\(last_checked_at\)/.test(s)) return out([{ at: mine.map((r) => r.last_checked_at).filter(Boolean).sort().pop() ?? null }]);
      if (/^UPDATE shop_price_watches SET status = 'stopped'/.test(s)) {
        return out(rows.filter((r) => r.watch_id === params[0] && r.user_sub === params[1])
          .map((r) => Object.assign(r, { status: 'stopped', stopped_at: '2026-12-19T12:00:00.000Z' })));
      }
      return out([]);
    },
  };
}

function nativeRail() {
  const refused = () => { throw Object.assign(new Error('Walmart is not connected'), { status: 503 }); };
  return fakeProvider({ status: () => ({ mode: 'not_connected' }), search: refused, cart: refused, deals: refused });
}

async function serve(user) {
  const seedWatches = [
    {
      watch_id: '00000000-0000-4000-8000-000000000101', user_sub: user, retailer: 'walmart',
      product_id: 'p-101', variant: '12oz', title: '=CMD|calc Espresso', seller: 'Walmart',
      target_cents: 1200, location: null, status: 'active', created_at: '2026-12-01T00:00:00Z',
      stopped_at: null, last_checked_at: '2026-12-19T08:00:00Z', last_verified_at: '2026-12-19T08:00:00Z',
      last_amount_cents: 999, last_currency: 'USD', last_availability: 'in_stock', last_url: 'https://www.walmart.com/ip/p-101',
    },
    {
      watch_id: '00000000-0000-4000-8000-000000000102', user_sub: user, retailer: 'walmart',
      product_id: 'p-102', variant: '64oz', title: 'Organic Oat Milk', seller: 'Walmart',
      target_cents: 400, location: null, status: 'active', created_at: '2026-12-02T00:00:00Z',
      stopped_at: null, last_checked_at: '2026-12-19T08:00:00Z', last_verified_at: '2026-12-19T08:00:00Z',
      last_amount_cents: 525, last_currency: 'USD', last_availability: 'in_stock', last_url: 'https://www.walmart.com/ip/p-102',
    },
  ];
  const { router: mainRouter } = loadRoutes({ express, pool: fakePool(), provider: nativeRail() });
  const watchMod = loadCompiled('price-watches', { express });
  const watchRouter = watchMod.createPriceWatchRoutes({ pool: watchPool(seedWatches), priceSource: testPriceSource({}) });

  const app = express();
  app.use(express.json());
  app.get('/shared/ui/:kind/:file', (req, res) => res.type(req.params.kind === 'css' ? 'css' : 'js').send(''));
  app.get('/cockpit/js/app-handoff.js', (_req, res) => res.type('js').send('export function receiveHandoff() {}'));
  const auth = (req, _res, next) => { req.oidc = { user: { sub: req.headers['x-test-user'] || user }, isAuthenticated: () => true }; next(); };
  app.use('/api/purchasing/price-watches', auth, watchRouter);
  app.use('/api/purchasing', auth, mainRouter);
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  return { base: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((r) => server.close(r)) };
}

async function verifyWatchFlow(page, base, user, width, mobile) {
  await page.goto(`${base}/api/purchasing/dashboard?view=lists`, { waitUntil: 'networkidle' });
  await page.click('#price-watches summary');
  await page.waitForFunction(() => document.querySelectorAll('#watch-list .watch-row').length === 2, undefined, { timeout: 10000 });
  assert.match(await page.locator('#watch-summary').textContent(), /Active: 2/);
  assert.match(await page.locator('#watch-summary').textContent(), /At target: 1/);

  await page.click('#watch-target-chip');
  await page.waitForFunction(() => document.querySelectorAll('#watch-list .watch-row').length === 1, undefined, { timeout: 10000 });
  const csvHref = await page.locator('#export-watches-csv').getAttribute('href');
  const jsonHref = await page.locator('#export-watches-json').getAttribute('href');
  assert.match(csvHref, /belowTarget=true/);
  assert.match(jsonHref, /belowTarget=true/);

  const csvRes = await fetch(`${base}${csvHref}`, { headers: { 'x-test-user': user } });
  assert.equal(csvRes.status, 200);
  assert.equal(csvRes.headers.get('cache-control'), 'private, no-store');
  assert.equal(csvRes.headers.get('x-content-type-options'), 'nosniff');
  assert.match(csvRes.headers.get('content-disposition') || '', /attachment; filename="shopping-price-watches\.csv"/);
  assert.match(await csvRes.text(), /'=CMD\|calc Espresso/);

  const headJson = await fetch(`${base}${jsonHref}`, { method: 'HEAD', headers: { 'x-test-user': user } });
  assert.equal(headJson.status, 200);
  assert.equal(headJson.headers.get('cache-control'), 'private, no-store');

  await page.click('#watch-list .watch-row button');
  await page.waitForFunction(() => (document.getElementById('watch-list')?.textContent || '').includes('No price watches match'), undefined, { timeout: 10000 });

  await page.click('#watch-target-chip');
  await page.click('#watch-status-filter button[data-watch-status="stopped"]');
  await page.waitForFunction(() => document.querySelectorAll('#watch-list .watch-row').length === 1, undefined, { timeout: 10000 });

  await page.click('#budget-history summary');
  const snapHref = await page.locator('#export-snapshot-json').getAttribute('href');
  const snapRes = await fetch(`${base}${snapHref}`, { headers: { 'x-test-user': user } });
  assert.equal(snapRes.status, 200);
  assert.equal(snapRes.headers.get('cache-control'), 'private, no-store');
  assert.equal((await snapRes.json()).format, 'shopping-snapshot-v1');

  if (mobile) {
    const small = await page.evaluate(() => {
      const vis = (el) => { const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return r.width > 1 && r.height > 1 && cs.display !== 'none' && cs.visibility !== 'hidden'; };
      return [...document.querySelectorAll('#price-watches summary, #watch-filter, #watch-status-filter .chip, #watch-target-chip, #export-watches-csv, #export-watches-json, #export-snapshot-json')]
        .filter(vis).map((el) => ({ id: el.id || el.textContent.trim(), h: Math.round(el.getBoundingClientRect().height) })).filter((x) => x.h < 44);
    });
    assert.deepEqual(small, [], `all phone controls >= 44px: ${JSON.stringify(small)}`);
  }
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 1, `zero horizontal overflow at ${width}px (delta=${overflow})`);
}

test('desktop 1440x900 & phone 412x915: Price watches panel, filters, CSV/JSON/snapshot exports, and Stop action pass', { timeout: 90000 }, async (t) => {
  const browser = await chromium.launch({ headless: true });
  t.after(async () => { await browser.close(); });

  for (const [width, height, mobile] of [[1440, 900, false], [412, 915, true]]) {
    const user = `shop-watch-${width}`;
    const srv = await serve(user);
    const ctx = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, extraHTTPHeaders: { 'x-test-user': user } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    try {
      await verifyWatchFlow(page, srv.base, user, width, mobile);
      assert.deepEqual(errors, [], `zero pageerrors at ${width}px: ${errors.join('; ')}`);
    } finally {
      await ctx.close();
      await srv.close();
    }
  }
});
