/**
 *
 * Dependency-free `node --test` suite (the store-CI contract: plain node, no install).
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { testPriceSource, loadCompiled } = require('./price-watch-test-source');
const { fakeProvider, PURCHASING_NO_RAIL_TEXT } = (() => {
  const harness = require('./shopping-routes-harness');
  return { fakeProvider: harness.fakeProvider, PURCHASING_NO_RAIL_TEXT: /has no Walmart rail/ };
})();

/** An in-memory shop_price_watches answering exactly the statements price-watch-store.js sends. */
function watchPool() {
  const rows = [];
  let n = 0;
  const out = (list) => ({ rows: list.map((r) => ({ ...r })), rowCount: list.length });
  const mine = (p) => rows.filter((r) => r.user_sub === p[0]);
  const handlers = [
    [/^SELECT watch_id[\s\S]*WHERE user_sub = \$1 AND status = 'active'/, (p) => out(mine(p).filter((r) => r.status === 'active')
      .sort((a, b) => (a.last_checked_at ? Date.parse(a.last_checked_at) : -1) - (b.last_checked_at ? Date.parse(b.last_checked_at) : -1)).slice(0, 32))],
    [/^SELECT MAX\(last_checked_at\)/, (p) => out([{ at: mine(p).map((r) => r.last_checked_at).filter(Boolean).sort().pop() ?? null }])],
    [/^SELECT watch_id[\s\S]*AND retailer = \$2 AND product_id = \$3 AND variant = \$4/, (p) => out(mine(p).filter((r) => r.retailer === p[1] && r.product_id === p[2] && r.variant === p[3]))],
    [/^SELECT COUNT\(\*\)::int AS n/, (p) => out([{ n: mine(p).filter((r) => r.status === 'active').length }])],
    [/^INSERT INTO shop_price_watches/, (p) => {
      let r = rows.find((x) => x.user_sub === p[0] && x.retailer === p[1] && x.product_id === p[2] && x.variant === p[3]);
      if (!r) { r = { watch_id: `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`, user_sub: p[0], retailer: p[1], product_id: p[2], variant: p[3], created_at: new Date().toISOString() }; rows.push(r); }
      Object.assign(r, { title: p[4], seller: p[5], target_cents: p[6], location: p[7], status: 'active', stopped_at: null });
      return out([r]);
    }],
    [/^UPDATE shop_price_watches SET last_checked_at = \$3, last_verified_at = \$3/, (p) => out(rows.filter((r) => r.watch_id === p[0] && r.user_sub === p[1] && r.status === 'active')
      .map((r) => Object.assign(r, { last_checked_at: p[2], last_verified_at: p[2], last_amount_cents: p[3], last_currency: p[4], last_availability: p[5], last_url: p[6], seller: p[7] ?? r.seller })))],
    [/^UPDATE shop_price_watches SET last_checked_at = \$3, updated_at/, (p) => out(rows.filter((r) => r.watch_id === p[0] && r.user_sub === p[1] && r.status === 'active')
      .map((r) => Object.assign(r, { last_checked_at: p[2] })))],
    [/^UPDATE shop_price_watches SET status = 'stopped'/, (p) => out(rows.filter((r) => r.watch_id === p[0] && r.user_sub === p[1])
      .map((r) => Object.assign(r, { status: 'stopped', stopped_at: r.stopped_at || new Date().toISOString() })))],
  ];
  return {
    rows,
    async query(text, params = []) {
      const s = String(text).trim();
      const hit = handlers.find(([re]) => re.test(s));
      if (!hit) throw new Error(`watch pool cannot answer: ${s.slice(0, 90)}`);
      return hit[1](params);
    },
  };
}

/** Mount the compiled router over a recording Router double and return a caller. */
function mount(options = {}) {
  const handlers = { get: new Map(), post: new Map() };
  const router = { get(p, h) { handlers.get.set(p, h); return this; }, post(p, h) { handlers.post.set(p, h); return this; } };
  const pool = options.pool || watchPool();
  const source = 'source' in options ? options.source : testPriceSource({ '10450115': { title: 'Great Value 2% Reduced Fat Milk, 1 Gallon', amountCents: 278, availability: 'in_stock', seller: 'Walmart.com', url: 'https://www.walmart.com/ip/10450115' } });
  const mod = loadCompiled('price-watches', { express: { Router: () => router }, provider: options.provider });
  mod.createPriceWatchRoutes({ pool, ...(source ? { priceSource: source } : {}) });
  async function as(sub, method, route, body = {}) {
    const res = { statusCode: 200, body: undefined, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } };
    const [pattern, params] = route.startsWith('/') && route.endsWith('/stop') ? ['/:watchId/stop', { watchId: route.split('/')[1] }] : [route, {}];
    const handler = handlers[method].get(pattern);
    assert.ok(handler, `${method.toUpperCase()} ${pattern} is mounted`);
    await handler({ oidc: sub ? { isAuthenticated: () => true, user: { sub } } : undefined, body, params, query: {}, path: route }, res);
    return { status: res.statusCode, body: res.body };
  }
  return { as, pool, source, mod };
}

const MILK = { productId: '10450115', variant: '1 Gallon', title: 'Great Value 2% Reduced Fat Milk, 1 Gallon', targetPrice: 2.5 };

test('a watch is kept for a confirmed item with its quote and the daily offer, and a repeat returns it', async () => {
  const { as, pool } = mount();
  const first = await as('alice', 'post', '/', MILK);
  assert.equal(first.status, 200);
  assert.equal(first.body.created, true);
  assert.deepEqual([first.body.watch.productId, first.body.watch.variant, first.body.watch.targetCents, first.body.watch.seller], ['10450115', '1 Gallon', 250, 'Walmart.com']);
  assert.deepEqual([first.body.quote.amountCents, first.body.quote.availability, first.body.quote.url], [278, 'in_stock', 'https://www.walmart.com/ip/10450115']);
  assert.equal(first.body.watch.lastVerified.amountCents, 278);
  assert.equal(first.body.schedule.id, 'purchasing-price-watch-daily');
  assert.equal(first.body.schedule.offer, 'Check my watched product prices once each morning');
  assert.match(first.body.schedule.note, /08:00 in your time zone/);
  const again = await as('alice', 'post', '/', MILK);
  assert.deepEqual([again.status, again.body.created, again.body.watch.watchId], [200, false, first.body.watch.watchId]);
  assert.equal(pool.rows.length, 1, 'one watch is kept');
});

test('an unconfirmed item, a location the source cannot price, an unavailable source and a 33rd watch keep nothing', async () => {
  const table = { gone: 'not_found', down: 'unavailable' };
  for (let i = 0; i < 32; i += 1) table[`item-${i}`] = { amountCents: 100 + i };
  const { as, pool } = mount({ source: testPriceSource(table) });
  assert.deepEqual([(await as('alice', 'post', '/', { productId: 'gone' })).status, pool.rows.length], [404, 0]);
  const down = await as('alice', 'post', '/', { productId: 'down' });
  assert.deepEqual([down.status, down.body.error, pool.rows.length], [503, 'price_source_unavailable', 0]);
  const located = await as('alice', 'post', '/', { productId: 'item-0', location: '32501' });
  assert.deepEqual([located.status, located.body.error, pool.rows.length], [400, 'location_unsupported', 0]);
  assert.equal((await as('alice', 'post', '/', { productId: 'bad id!' })).status, 400);
  const subCent = await as('alice', 'post', '/', { productId: 'item-0', targetPrice: 0.004 });
  assert.deepEqual([subCent.status, subCent.body.message, pool.rows.length], [400, 'targetPrice is a price in dollars of at least one cent.', 0]);
  assert.equal((await as(null, 'post', '/', { productId: 'item-0' })).status, 401);
  for (let i = 0; i < 32; i += 1) assert.equal((await as('alice', 'post', '/', { productId: `item-${i}` })).status, 200);
  table.extra = { amountCents: 1 };
  const full = await as('alice', 'post', '/', { productId: 'extra' });
  assert.deepEqual([full.status, full.body.error, pool.rows.length], [409, 'too_many_watches', 32]);
});

test('another person neither lists, stops nor is reported a watch, and a stopped watch leaves the report', async () => {
  const { as } = mount();
  const kept = (await as('alice', 'post', '/', MILK)).body.watch;
  assert.deepEqual((await as('bob', 'get', '/')).body.watches, []);
  assert.equal((await as('bob', 'post', `/${kept.watchId}/stop`)).status, 404);
  assert.deepEqual((await as('bob', 'post', '/check')).body, { checked: 0, report: [] });
  const report = (await as('alice', 'post', '/check')).body.report;
  assert.equal(report.length, 1);
  assert.deepEqual([report[0].watchId, report[0].status, report[0].amountCents, report[0].currency, report[0].availability, report[0].seller, report[0].url, report[0].atOrBelowTarget],
    [kept.watchId, 'current', 278, 'USD', 'in_stock', 'Walmart.com', 'https://www.walmart.com/ip/10450115', false]);
  assert.ok(!JSON.stringify(report).toLowerCase().includes('key'), 'no field the kernel would strip');
  const stopped = await as('alice', 'post', `/${kept.watchId}/stop`);
  const repeat = await as('alice', 'post', `/${kept.watchId}/stop`);
  assert.deepEqual([stopped.status, stopped.body.watch.status, repeat.body.watch.stoppedAt], [200, 'stopped', stopped.body.watch.stoppedAt]);
  assert.deepEqual((await as('alice', 'post', '/check')).body, { checked: 0, report: [] });
  assert.deepEqual((await as('alice', 'get', '/')).body.watches, []);
});

test('a refusal reports the current quote unavailable and dates the last verified one', async () => {
  const { as, source } = mount();
  await as('alice', 'post', '/', MILK);
  const verifiedAt = (await as('alice', 'get', '/')).body.watches[0].lastVerified.checkedAt;
  source.table['10450115'] = 'unavailable';
  const [line] = (await as('alice', 'post', '/check')).body.report;
  assert.deepEqual([line.status, line.amountCents, line.lastVerified.amountCents, line.lastVerified.checkedAt], ['unavailable', null, 278, verifiedAt]);
  assert.equal(line.note, `The current quote is unavailable: The test source did not answer. The last verified quote is from ${verifiedAt}.`);
  const listed = (await as('alice', 'get', '/')).body;
  assert.equal(listed.watches[0].lastVerified.checkedAt, verifiedAt, 'a refusal keeps the last verified quote');
  assert.ok(listed.schedule.lastCheckedAt >= verifiedAt);
});

test('the Walmart source answers unavailable with no rail and for a demo answer, and quotes an exact row in cents', async () => {
  const { walmartPriceSource, NOT_CONFIRMED, DEMO_ONLY } = loadCompiled('price-watch-sources', { express: {} });
  const item = { productId: '10450115', variant: '1 Gallon', title: 'milk', location: null };
  const now = new Date('2026-12-02T14:00:00Z');
  const noRail = await walmartPriceSource(async (args) => (args[0] === 'status' ? { mode: 'not_connected' } : assert.fail('only status'))).quote(item, now);
  assert.deepEqual([noRail.ok, noRail.reason], [false, 'unavailable']);
  assert.match(noRail.message, PURCHASING_NO_RAIL_TEXT);
  const demo = fakeProvider({ status: () => ({ mode: 'demo' }), search: () => ({ source: 'demo', items: [{ productId: '10450115', title: 'milk', price: 2.78 }] }) });
  assert.deepEqual(await walmartPriceSource(demo.run).quote(item, now), { ok: false, reason: 'unavailable', message: DEMO_ONLY });
  const live = fakeProvider({ status: () => ({ mode: 'live' }) });
  const once = walmartPriceSource(live.run);
  const quoted = await once.quote(item, now);
  await once.quote({ ...item, productId: '44390948', title: 'bananas' }, now);
  assert.equal(live.calls.filter((c) => c[0] === 'status').length, 1, 'one status question per source, however many items');
  assert.deepEqual(quoted, { ok: true, quote: { productId: '10450115', title: 'Great Value 2% Reduced Fat Milk, 1 Gallon', variant: '1 Gallon', seller: null,
    amountCents: 278, currency: 'USD', availability: 'unknown', location: null, url: 'https://www.walmart.com/ip/10450115', checkedAt: '2026-12-02T14:00:00.000Z' } });
  assert.deepEqual(await walmartPriceSource(live.run).quote({ ...item, productId: '99999999', title: 'nothing like it' }, now), { ok: false, reason: 'not_found', message: NOT_CONFIRMED });
});

test('with no price source given, the routes quote through the Walmart provider, which has no rail here', async () => {
  const { as, pool } = mount({ source: null, provider: { run: async (args) => (args[0] === 'status' ? { mode: 'not_connected' } : assert.fail('only status')) } });
  const res = await as('alice', 'post', '/', MILK);
  assert.deepEqual([res.status, res.body.error, pool.rows.length], [503, 'price_source_unavailable', 0]);
  assert.match(res.body.message, PURCHASING_NO_RAIL_TEXT);
  assert.equal((await as('alice', 'get', '/')).body.source, 'walmart');
});
