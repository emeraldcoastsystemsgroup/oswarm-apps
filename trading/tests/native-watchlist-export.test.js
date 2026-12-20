'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  parseWatchlistFilters,
  csvSafeCell,
  formatWatchlistCsv,
  registerTradingWatchlistExportRoutes,
} = require('../routes/trading-watchlist-export');
const WatchlistToolbar = require('../tools/ui/watchlist-toolbar');

const ROOT = path.resolve(__dirname, '..');

function mockRouter() {
  const routes = new Map();
  return {
    routes,
    get(p, fn) { routes.set(`GET ${p}`, fn); },
    head(p, fn) { routes.set(`HEAD ${p}`, fn); },
  };
}

function mockRes() {
  const headers = {};
  const state = { status: 200, headers, body: null, ended: false };
  const res = {
    setHeader(k, v) { headers[k.toLowerCase()] = String(v); },
    status(code) { state.status = code; return res; },
    json(obj) { state.body = obj; state.ended = true; return res; },
    send(payload) { state.body = payload; state.ended = true; return res; },
    end() { state.ended = true; return res; },
  };
  return { res, state };
}

function ownerPool(byUser) {
  return {
    async query(sql, params) {
      assert.match(sql, /WHERE user_sub = \$1/i);
      const sub = String(params[0] || '');
      return { rows: (byUser[sub] || []).slice() };
    },
  };
}

test('watchlist export routes leave frozen orderAuthority v1 (29 files) and v2 (34 files) untouched', () => {
  const authority = require('./support/order-authority');
  const versions = authority.preservedLegacy(ROOT);
  for (const [ver, sources] of Object.entries(versions)) {
    const files = authority.closure(ROOT, sources);
    assert.equal(files.has('routes/trading-watchlist-export.js'), false, `export route outside v${ver}`);
    assert.equal(files.has('routes/trading-routes.js'), false, `router mount outside v${ver}`);
  }
  assert.equal(authority.closure(ROOT, versions['2']).size, 34);
});

test('csvSafeCell neutralizes spreadsheet formula prefixes and quotes RFC-4180 specials', () => {
  assert.equal(csvSafeCell('=CMD|\' /C calc\'!A0'), "'=CMD|' /C calc'!A0");
  assert.equal(csvSafeCell('  =1+1'), "'  =1+1");
  assert.equal(csvSafeCell('+SUM(A1:A2)'), "'+SUM(A1:A2)");
  assert.equal(csvSafeCell('-1+2'), "'-1+2");
  assert.equal(csvSafeCell('@SUM(1)'), "'@SUM(1)");
  assert.equal(csvSafeCell('note, with "quotes"\nline2'), '"note, with ""quotes""\nline2"');
  assert.equal(csvSafeCell('NVDA'), 'NVDA');
});

test('GET and HEAD /watchlist/summary enforce auth, owner isolation, filtering, sorting, and error logging', async () => {
  const router = mockRouter();
  const pool = ownerPool({
    'alice-sub': [
      { symbol: 'NVDA', note: 'AI chips', added_at: '2026-12-18T15:00:00.000Z', user_sub: 'alice-sub' },
      { symbol: 'AAPL', note: null, added_at: '2026-12-17T12:00:00.000Z', user_sub: 'alice-sub' },
      { symbol: 'MSFT', note: 'Cloud leader', added_at: '2026-12-19T09:00:00.000Z', user_sub: 'alice-sub' },
    ],
    'bob-sub': [
      { symbol: 'SECRET', note: 'Bob private note', added_at: '2026-12-19T10:00:00.000Z', user_sub: 'bob-sub' },
    ],
  });
  registerTradingWatchlistExportRoutes(router, { pool });

  const unauth = mockRes();
  await router.routes.get('GET /watchlist/summary')({ query: {} }, unauth.res);
  assert.equal(unauth.state.status, 401);
  assert.equal(unauth.state.headers['cache-control'], 'private, no-store');
  assert.equal(unauth.state.headers['x-content-type-options'], 'nosniff');

  const alice = mockRes();
  await router.routes.get('GET /watchlist/summary')(
    { oidc: { user: { sub: 'alice-sub' } }, query: { hasNote: 'with', sort: 'symbol_asc' } },
    alice.res,
  );
  assert.equal(alice.state.status, 200);
  const body = JSON.parse(alice.state.body);
  assert.equal(body.ok, true);
  assert.equal(body.readOnly, true);
  assert.equal(body.totalCount, 3);
  assert.equal(body.matchedCount, 2);
  assert.equal(body.withNotesCount, 2);
  assert.equal(body.withoutNotesCount, 1);
  assert.equal(body.latestAddedAt, '2026-12-19T09:00:00.000Z');
  assert.deepEqual(body.items.map((x) => x.symbol), ['MSFT', 'NVDA']);
  assert.equal(JSON.stringify(body).includes('SECRET'), false);
  assert.equal(JSON.stringify(body).includes('alice-sub'), false);

  const head = mockRes();
  await router.routes.get('HEAD /watchlist/summary')({ oidc: { user: { sub: 'alice-sub' } }, query: {} }, head.res);
  assert.equal(head.state.status, 200);
  assert.equal(head.state.body, null);
  assert.equal(head.state.headers['cache-control'], 'private, no-store');

  const bad = mockRes();
  await router.routes.get('GET /watchlist/summary')({ oidc: { user: { sub: 'alice-sub' } }, query: { sort: 'drop_table' } }, bad.res);
  assert.equal(bad.state.status, 400);
  assert.equal(bad.state.body.error, 'invalid_filter');
});

test('GET and HEAD /watchlist/export emit formula-safe CSV and credential-free JSON attachments', async () => {
  const router = mockRouter();
  const pool = ownerPool({
    'trader-1': [
      { symbol: 'NVDA', note: '=HYPERLINK("https://example.invalid","x")', added_at: '2026-12-19T08:00:00.000Z', user_sub: 'trader-1' },
      { symbol: 'AAPL', note: 'Core, "long"', added_at: '2026-12-18T08:00:00.000Z', user_sub: 'trader-1' },
    ],
  });
  registerTradingWatchlistExportRoutes(router, { pool });

  const csvRes = mockRes();
  await router.routes.get('GET /watchlist/export')(
    { oidc: { user: { sub: 'trader-1' } }, query: { format: 'csv', sort: 'symbol_asc' } },
    csvRes.res,
  );
  assert.equal(csvRes.state.status, 200);
  assert.equal(csvRes.state.headers['content-type'], 'text/csv; charset=utf-8');
  assert.equal(csvRes.state.headers['content-disposition'], 'attachment; filename="intelligent-trades-watchlist.csv"');
  assert.equal(csvRes.state.headers['cache-control'], 'private, no-store');
  assert.equal(csvRes.state.headers['x-content-type-options'], 'nosniff');
  assert.match(csvRes.state.body, /^symbol,note,added_at\r\n/);
  assert.match(csvRes.state.body, /AAPL,"Core, ""long""",2026-12-18T08:00:00\.000Z\r\n/);
  assert.match(csvRes.state.body, /NVDA,"'=HYPERLINK\(""https:\/\/example\.invalid"",""x""\)"/);
  assert.equal(csvRes.state.body.includes('trader-1'), false);

  const jsonRes = mockRes();
  await router.routes.get('GET /watchlist/export')(
    { oidc: { user: { sub: 'trader-1' } }, query: { format: 'json', q: 'aapl' } },
    jsonRes.res,
  );
  assert.equal(jsonRes.state.status, 200);
  assert.equal(jsonRes.state.headers['content-type'], 'application/json; charset=utf-8');
  assert.equal(jsonRes.state.headers['content-disposition'], 'attachment; filename="intelligent-trades-watchlist.json"');
  const parsed = JSON.parse(jsonRes.state.body);
  assert.equal(parsed.readOnly, true);
  assert.equal(parsed.count, 1);
  assert.deepEqual(parsed.items, [{ symbol: 'AAPL', note: 'Core, "long"', addedAt: '2026-12-18T08:00:00.000Z' }]);

  const headJson = mockRes();
  await router.routes.get('HEAD /watchlist/export')(
    { oidc: { user: { sub: 'trader-1' } }, query: { format: 'json' } },
    headJson.res,
  );
  assert.equal(headJson.state.status, 200);
  assert.equal(headJson.state.body, null);
  assert.equal(headJson.state.headers['content-disposition'], 'attachment; filename="intelligent-trades-watchlist.json"');

  const badFmt = mockRes();
  await router.routes.get('GET /watchlist/export')(
    { oidc: { user: { sub: 'trader-1' } }, query: { format: 'xml' } },
    badFmt.res,
  );
  assert.equal(badFmt.state.status, 400);
  assert.equal(badFmt.state.body.error, 'invalid_format');
});

test('DB errors are logged at ERROR and return 503 fail-closed', async () => {
  const router = mockRouter();
  const logged = [];
  registerTradingWatchlistExportRoutes(
    router,
    { pool: { query: async () => { throw new Error('watchlist db offline'); } } },
    { error: (meta, msg) => logged.push({ meta, msg }) },
  );
  const out = mockRes();
  await router.routes.get('GET /watchlist/export')({ oidc: { user: { sub: 'trader-err' } }, query: { format: 'csv' } }, out.res);
  assert.equal(out.state.status, 503);
  assert.equal(logged.length, 1);
  assert.equal(logged[0].msg, 'trading watchlist export query failed');
});

test('watchlist-toolbar.js is pure DOM with zero innerHTML, zero object URLs, and clean audience isolation', () => {
  const src = fs.readFileSync(path.join(ROOT, 'tools', 'ui', 'watchlist-toolbar.js'), 'utf8');
  assert.doesNotMatch(src, /\binnerHTML\b/);
  assert.doesNotMatch(src, /\bcreateObjectURL\b/);
  assert.equal(WatchlistToolbar.isAudienceRestricted('?audience=family'), true);
  assert.equal(WatchlistToolbar.isAudienceRestricted('?audience=guest'), true);
  assert.equal(WatchlistToolbar.isAudienceRestricted('?view=research'), false);
  assert.equal(
    WatchlistToolbar.buildExportUrl('csv', { q: 'nv', hasNote: 'with', sort: 'symbol_asc' }),
    '/api/trading/watchlist/export?format=csv&q=nv&hasNote=with&sort=symbol_asc',
  );
  assert.equal(formatWatchlistCsv([]), 'symbol,note,added_at\r\n');
  assert.equal(parseWatchlistFilters({ q: 'x'.repeat(65) }).ok, false);
});
