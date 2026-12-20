'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { testPriceSource, loadCompiled } = require('./price-watch-test-source');
const { fakePool, admittedPool, callAdmitted, loadRoutes, authed, anon } = require('./shopping-routes-harness');
const exp = require('../routes/price-watch-export');

function makeWatchPool(seed = []) {
  const rows = seed.map((r) => ({ ...r }));
  let n = rows.length;
  const out = (list) => ({ rows: list.map((r) => ({ ...r })), rowCount: list.length });
  const mine = (p) => rows.filter((r) => r.user_sub === p[0]);
  return {
    rows,
    async query(text, params = []) {
      const s = String(text).trim();
      if (/^SELECT watch_id[\s\S]*WHERE user_sub = \$1 AND status = 'active'/.test(s)) {
        return out(mine(params).filter((r) => r.status === 'active').slice(0, 32));
      }
      if (/^SELECT watch_id[\s\S]*WHERE user_sub = \$1\s+ORDER BY status ASC/.test(s)) {
        return out(mine(params).slice().sort((a, b) => String(a.status).localeCompare(String(b.status))).slice(0, 100));
      }
      if (/^SELECT MAX\(last_checked_at\)/.test(s)) {
        return out([{ at: mine(params).map((r) => r.last_checked_at).filter(Boolean).sort().pop() ?? null }]);
      }
      if (/^UPDATE shop_price_watches SET status = 'stopped'/.test(s)) {
        return out(rows.filter((r) => r.watch_id === params[0] && r.user_sub === params[1])
          .map((r) => Object.assign(r, { status: 'stopped', stopped_at: r.stopped_at || '2026-12-19T12:00:00.000Z' })));
      }
      throw new Error(`unexpected SQL in watch pool: ${s.slice(0, 90)}`);
    },
  };
}

function mountWatches(seed) {
  const handlers = { get: new Map(), head: new Map(), post: new Map() };
  const router = {
    get(p, h) { handlers.get.set(p, h); return this; },
    head(p, h) { handlers.head.set(p, h); return this; },
    post(p, h) { handlers.post.set(p, h); return this; },
  };
  const pool = admittedPool(makeWatchPool(seed));
  const mod = loadCompiled('price-watches', { express: { Router: () => router } });
  mod.createPriceWatchRoutes({ pool, priceSource: testPriceSource({}) });
  async function invoke(sub, method, route, query = {}) {
    const res = {
      statusCode: 200, headers: {}, body: undefined, ended: false,
      setHeader(k, v) { this.headers[String(k).toLowerCase()] = v; },
      status(c) { this.statusCode = c; return this; },
      json(b) { this.body = b; return this; },
      send(b) { this.body = b; return this; },
      end() { this.ended = true; return this; },
    };
    const handler = handlers[method].get(route);
    assert.ok(handler, `${method.toUpperCase()} ${route} mounted`);
    const req = {
      method: method.toUpperCase(),
      oidc: sub ? { isAuthenticated: () => true, user: { sub } } : undefined,
      query, body: {}, params: {}, path: route,
    };
    pool.mode = (method === 'get' || method === 'head') ? 'read' : 'write';
    try { await handler(req, res); } finally { pool.mode = 'write'; }
    return res;
  }
  return { invoke, pool };
}

test('parseWatchExportFilters rejects invalid values and scope-spoof parameters', () => {
  assert.equal(exp.parseWatchExportFilters({ user_sub: 'other' }).error, 'scope_override_forbidden');
  assert.equal(exp.parseWatchExportFilters({ tenantId: 't-1' }).error, 'scope_override_forbidden');
  assert.equal(exp.parseWatchExportFilters({ owner: 'bob' }).error, 'scope_override_forbidden');
  assert.equal(exp.parseWatchExportFilters({ status: 'paused' }).error, 'invalid_status');
  assert.equal(exp.parseWatchExportFilters({ belowTarget: 'maybe' }).error, 'invalid_below_target');
  const ok = exp.parseWatchExportFilters({ status: 'all', q: '  coffee  ', belowTarget: 'true' });
  assert.deepEqual(ok, { ok: true, filters: { status: 'all', q: 'coffee', belowTargetOnly: true } });
});

test('filterAndSummarizeWatches, watchesToCsv, and JSON snapshot enforce integer cents, formula safety, and URL hygiene', () => {
  const views = [
    {
      watchId: 'w-1', retailer: 'walmart', productId: 'p-1', variant: '12oz',
      title: '=CMD|calc Roast', seller: '+Direct', targetCents: 1200, location: '@Store1', status: 'active',
      createdAt: '2026-12-01T00:00:00Z', stoppedAt: null, checkedAt: '2026-12-19T08:00:00Z',
      lastVerified: { amountCents: 999, currency: 'USD', availability: 'in_stock', url: 'https://www.walmart.com/ip/p-1', checkedAt: '2026-12-19T08:00:00Z' },
    },
    {
      watchId: 'w-2', retailer: 'walmart', productId: 'p-2', variant: '',
      title: '-Tea Box', seller: 'Walmart', targetCents: 500, location: null, status: 'active',
      createdAt: '2026-12-02T00:00:00Z', stoppedAt: null, checkedAt: '2026-12-19T08:00:00Z',
      lastVerified: { amountCents: 750, currency: 'USD', availability: 'in_stock', url: 'javascript:alert(1)', checkedAt: '2026-12-19T08:00:00Z' },
    },
    {
      watchId: 'w-3', retailer: 'walmart', productId: 'p-3', variant: '',
      title: 'Stopped Item', seller: null, targetCents: null, location: null, status: 'stopped',
      createdAt: '2026-12-03T00:00:00Z', stoppedAt: '2026-12-10T00:00:00Z', checkedAt: null, lastVerified: null,
    },
  ];
  const all = exp.filterAndSummarizeWatches(views, { status: 'all', q: '', belowTargetOnly: false });
  assert.equal(all.summary.totalWatches, 3);
  assert.equal(all.summary.activeCount, 2);
  assert.equal(all.summary.stoppedCount, 1);
  assert.equal(all.summary.atOrBelowTargetCount, 1);
  assert.equal(all.summary.unquotedCount, 1);
  assert.equal(all.summary.totalCurrentCents, 1749);
  assert.equal(all.summary.potentialSavingsCents, 250);
  assert.equal(all.watches[1].url, null, 'non-http(s) URLs are stripped');

  const csv = exp.watchesToCsv(all.watches);
  assert.match(csv, /'=CMD\|calc Roast/);
  assert.match(csv, /'\+Direct/);
  assert.match(csv, /'@Store1/);
  assert.match(csv, /'-Tea Box/);
  assert.doesNotMatch(csv, /javascript:/);

  const snap = exp.buildWatchExportSnapshot(all.watches, all.summary, { status: 'all', q: '', belowTargetOnly: false }, '2026-12-19T12:00:00Z');
  assert.equal(snap.format, 'shopping-price-watches-v1');
  assert.equal('user_sub' in snap.watches[0], false);
});

test('price-watch /summary, GET/HEAD /export.csv, and GET/HEAD /export.json enforce auth, owner isolation, headers, and read-only SQL', async () => {
  const { invoke, pool } = mountWatches([
    {
      watch_id: '00000000-0000-4000-8000-000000000001', user_sub: 'alice', retailer: 'walmart',
      product_id: 'p-10', variant: '1lb', title: '=HYPERLINK("x") Coffee', seller: 'Walmart',
      target_cents: 1000, location: null, status: 'active', created_at: '2026-12-01T00:00:00Z',
      stopped_at: null, last_checked_at: '2026-12-19T08:00:00Z', last_verified_at: '2026-12-19T08:00:00Z',
      last_amount_cents: 899, last_currency: 'USD', last_availability: 'in_stock', last_url: 'https://www.walmart.com/ip/p-10',
    },
    {
      watch_id: '00000000-0000-4000-8000-000000000002', user_sub: 'bob', retailer: 'walmart',
      product_id: 'p-secret', variant: '', title: 'Bob Secret Watch', seller: 'Walmart',
      target_cents: 500, location: null, status: 'active', created_at: '2026-12-01T00:00:00Z',
      stopped_at: null, last_checked_at: '2026-12-19T08:00:00Z', last_verified_at: '2026-12-19T08:00:00Z',
      last_amount_cents: 450, last_currency: 'USD', last_availability: 'in_stock', last_url: null,
    },
  ]);

  assert.equal((await invoke(null, 'get', '/summary')).statusCode, 401);
  assert.equal((await invoke('alice', 'get', '/summary', { user_sub: 'bob' })).statusCode, 400);
  assert.equal((await invoke('alice', 'get', '/export.csv', { status: 'bad' })).statusCode, 400);

  const summary = await invoke('alice', 'get', '/summary', { status: 'all' });
  assert.equal(summary.statusCode, 200);
  assert.equal(summary.headers['cache-control'], 'private, no-store');
  assert.equal(summary.headers['x-content-type-options'], 'nosniff');
  assert.equal(summary.body.watches.length, 1);
  assert.equal(summary.body.summary.atOrBelowTargetCount, 1);

  const csvGet = await invoke('alice', 'get', '/export.csv', { status: 'active', belowTarget: 'true' });
  assert.equal(csvGet.statusCode, 200);
  assert.equal(csvGet.headers['cache-control'], 'private, no-store');
  assert.equal(csvGet.headers['x-content-type-options'], 'nosniff');
  assert.match(csvGet.headers['content-disposition'], /attachment; filename="shopping-price-watches\.csv"/);
  assert.match(csvGet.body, /"'=HYPERLINK\(""x""\) Coffee"/);
  assert.doesNotMatch(csvGet.body, /Bob Secret Watch/);

  const csvHead = await invoke('alice', 'head', '/export.csv', { status: 'active' });
  assert.equal(csvHead.statusCode, 200);
  assert.equal(csvHead.ended, true);
  assert.equal(csvHead.body, undefined);
  assert.ok(Number(csvHead.headers['content-length']) > 0);

  const jsonGet = await invoke('alice', 'get', '/export.json', { status: 'all' });
  assert.equal(jsonGet.statusCode, 200);
  assert.equal(jsonGet.headers['cache-control'], 'private, no-store');
  assert.match(jsonGet.headers['content-disposition'], /attachment; filename="shopping-price-watches\.json"/);
  const parsed = JSON.parse(jsonGet.body);
  assert.equal(parsed.format, 'shopping-price-watches-v1');
  assert.equal(parsed.watches.length, 1);
  assert.equal(JSON.stringify(parsed).includes('Bob Secret Watch'), false);
  assert.deepEqual(pool.refused, [], 'zero SQL writes on GET/HEAD');
});

test('Shopping GET/HEAD /export/snapshot.json and HEAD CSV routes enforce security headers, owner isolation, and scope-spoof rejection', async () => {
  const pool = admittedPool(fakePool({
    lists: [
      { list_id: 'l-a', user_sub: 'shopper-a', name: 'Groceries', status: 'active' },
      { list_id: 'l-b', user_sub: 'shopper-b', name: 'Other', status: 'active' },
    ],
    items: [
      { item_id: 'i-1', list_id: 'l-a', user_sub: 'shopper-a', title: 'Oat Milk', quantity: 2, unit_price: '4.50', status: 'pending', retailer: 'walmart' },
      { item_id: 'i-2', list_id: 'l-b', user_sub: 'shopper-b', title: 'Private Item', quantity: 1, unit_price: '10.00', status: 'pending', retailer: 'walmart' },
    ],
    profiles: [{ user_sub: 'shopper-a', budget_monthly: 100 }],
    history: [{ user_sub: 'shopper-a', retailer: 'walmart', order_ref: 'o-1', items: [{ title: 'Milk' }], total: '15.00', created_at: '2026-12-04T00:00:00Z' }],
  }));
  const { handlers } = loadRoutes({ pool });

  assert.equal((await callAdmitted(handlers, pool, 'get', '/export/snapshot.json', anon())).statusCode, 401);
  assert.equal((await callAdmitted(handlers, pool, 'get', '/export/snapshot.json', authed('shopper-a', { query: { tenantId: 'evil' } }))).statusCode, 400);
  assert.equal((await callAdmitted(handlers, pool, 'get', '/budget', authed('shopper-a', { query: { user_sub: 'shopper-b' } }))).statusCode, 400);

  const snapRes = await callAdmitted(handlers, pool, 'get', '/export/snapshot.json', authed('shopper-a', { query: { month: '2026-12' } }));
  assert.equal(snapRes.statusCode, 200);
  assert.equal(snapRes.headers['cache-control'], 'private, no-store');
  assert.equal(snapRes.headers['x-content-type-options'], 'nosniff');
  assert.match(snapRes.headers['content-disposition'], /attachment; filename="shopping-snapshot\.json"/);
  const snap = JSON.parse(snapRes.body);
  assert.equal(snap.format, 'shopping-snapshot-v1');
  assert.equal(snap.budget.pendingPricedCents, 900);
  assert.equal(snap.items.length, 1);
  assert.equal(JSON.stringify(snap).includes('Private Item'), false);
  assert.equal(JSON.stringify(snap).includes('shopper-a'), false, 'snapshot omits user_sub');

  const headList = await callAdmitted(handlers, pool, 'head', '/export/list.csv', authed('shopper-a', { method: 'HEAD' }));
  assert.equal(headList.statusCode, 200);
  assert.equal(headList.headers['cache-control'], 'private, no-store');
  assert.equal(headList.ended, true);
  assert.deepEqual(pool.refused, [], 'read-only admission preserved');
});
