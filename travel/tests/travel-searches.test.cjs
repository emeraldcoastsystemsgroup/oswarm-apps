/**
 * -----------------------------------------------------------------------------
 * @module travel-searches.test
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { fakePool, loadRoutes, authed, call } = require('./travel-routes-harness.js');

const PKG = path.resolve(__dirname, '..');
const {
  parseSearchFilters,
  normalizeSearch,
  filterSearches,
  summarizeSearches,
  searchesToCsv,
} = require(path.join(PKG, 'routes', 'travel-export.js'));

const SAMPLE_SEARCHES = [
  {
    search_id: 's-flight-1',
    user_sub: 'traveller-a',
    kind: 'flight',
    route_key: 'flight:TPA-DCA',
    query: { origin: 'TPA', destination: 'DCA', departDate: '2027-01-15', returnDate: '2027-01-19', cabin: 'business' },
    best_price: '245.50',
    currency: 'USD',
    created_at: '2026-12-18T10:00:00.000Z',
  },
  {
    search_id: 's-flight-2',
    user_sub: 'traveller-a',
    kind: 'flight',
    route_key: 'flight:TPA-DCA',
    query: { origin: 'TPA', destination: 'DCA', departDate: '2027-01-15', cabin: 'economy' },
    best_price: '175.00',
    currency: 'USD',
    created_at: '2026-12-19T09:00:00.000Z',
  },
  {
    search_id: 's-hotel-formula',
    user_sub: 'traveller-a',
    kind: 'hotel',
    route_key: '=HYPERLINK("http://x")',
    query: {},
    best_price: null,
    currency: 'USD',
    created_at: '2026-12-17T08:00:00.000Z',
  },
  {
    search_id: 's-other-user',
    user_sub: 'traveller-b',
    kind: 'flight',
    route_key: 'flight:LAX-JFK',
    query: { origin: 'LAX', destination: 'JFK', departDate: '2027-03-01', cabin: 'first' },
    best_price: '620.00',
    currency: 'USD',
    created_at: '2026-12-19T11:00:00.000Z',
  },
];

test('parseSearchFilters validates kind and limit fail-closed', () => {
  assert.deepEqual(parseSearchFilters({}), { kind: 'all', q: '', limit: 20 });
  assert.deepEqual(parseSearchFilters({ kind: 'flight', q: '  DCA ', limit: '10' }), { kind: 'flight', q: 'DCA', limit: 10 });
  assert.throws(() => parseSearchFilters({ kind: 'ferry' }), /invalid_kind/);
  assert.throws(() => parseSearchFilters({ limit: '0' }), /invalid_limit/);
  assert.throws(() => parseSearchFilters({ limit: '101' }), /invalid_limit/);
});

test('summarizeSearches computes integer-cent lowest/average prices and unique routes without inventing nulls', () => {
  const mine = SAMPLE_SEARCHES.filter((s) => s.user_sub === 'traveller-a').map(normalizeSearch);
  const summary = summarizeSearches(mine);
  assert.deepEqual(summary, {
    totalSearches: 3,
    uniqueRoutes: 2,
    lowestPriceCents: 17500,
    averagePriceCents: 21025,
    latestSearchAt: '2026-12-19T09:00:00.000Z',
    byKind: { flight: 2, hotel: 1, car: 0 },
  });
  assert.equal(mine.find((s) => s.searchId === 's-hotel-formula').bestPriceCents, null);
});

test('searchesToCsv neutralizes leading spreadsheet formula prefixes and emits CRLF RFC-4180 CSV', () => {
  const rows = filterSearches(SAMPLE_SEARCHES.filter((s) => s.user_sub === 'traveller-a'), { kind: 'all', q: '', limit: 20 });
  const csv = searchesToCsv(rows);
  assert.match(csv, /^search_id,kind,route,start_date,end_date,cabin,best_price,currency,created_at\r\n/);
  assert.match(csv, /s-flight-1,flight,TPA -> DCA,2027-01-15,2027-01-19,Business,245\.50,USD/);
  assert.match(csv, /s-hotel-formula,hotel,"'=HYPERLINK\(""http:\/\/x""\)",,,,,USD/);
});

test('compiled GET /searches and /searches/export.csv enforce auth, strict user_sub isolation, filters, and headers', async () => {
  const pool = fakePool({ searches: SAMPLE_SEARCHES });
  const { handlers } = loadRoutes({ pool });

  for (const route of ['/searches', '/searches/export.csv']) {
    const unauth = await call(handlers, 'get', route, { query: {}, body: {}, params: {} });
    assert.equal(unauth.statusCode, 401, `${route} rejects unauthenticated callers`);
  }

  assert.equal((await call(handlers, 'get', '/searches', authed('traveller-a', { query: { kind: 'rocket' } }))).statusCode, 400);
  assert.equal((await call(handlers, 'get', '/searches', authed('traveller-a', { query: { limit: '999' } }))).statusCode, 400);

  const listA = await call(handlers, 'get', '/searches', authed('traveller-a', { query: { kind: 'flight', q: 'DCA' } }));
  assert.equal(listA.statusCode, 200);
  assert.equal(listA.headers['cache-control'], 'private, no-store');
  assert.equal(listA.headers['x-content-type-options'], 'nosniff');
  assert.equal(listA.body.summary.totalSearches, 2);
  assert.equal(listA.body.summary.lowestPriceCents, 17500);
  assert.doesNotMatch(JSON.stringify(listA.body), /LAX-JFK|traveller-b/);

  const csvA = await call(handlers, 'get', '/searches/export.csv', authed('traveller-a', { query: { q: 'HYPERLINK' } }));
  assert.equal(csvA.statusCode, 200);
  assert.equal(csvA.headers['cache-control'], 'private, no-store');
  assert.equal(csvA.headers['x-content-type-options'], 'nosniff');
  assert.equal(csvA.headers['content-disposition'], 'attachment; filename="travel-searches.csv"');
  assert.match(csvA.body, /"'=HYPERLINK\(""http:\/\/x""\)"/);
  assert.doesNotMatch(csvA.body, /LAX-JFK|s-other-user/);
});
