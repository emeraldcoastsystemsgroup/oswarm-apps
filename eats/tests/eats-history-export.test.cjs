/**
 * -----------------------------------------------------------------------------
 * @module eats-history-export.test
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { fakePool, loadRoutes, authed, anon, call } = require('./eats-routes-harness.js');

const PKG = path.resolve(__dirname, '..');
const {
  parseEatsHistoryFilters,
  summarizeEatsHistory,
  filterEatsHistory,
  csvCell,
  ordersToCsv,
  sanitizeOrderForExport,
  ordersToExportPayload,
} = require(path.join(PKG, 'routes', 'eats-history-export.js'));

const ORDERS = [
  {
    user_sub: 'diner-a',
    store_id: 'ChIJ-taco-1',
    store_name: 'Taco Mahal',
    total: null,
    handoff_url: 'https://www.ubereats.com/search?q=Taco%20Mahal',
    created_at: '2026-12-18T18:10:00.000Z',
  },
  {
    user_sub: 'diner-a',
    store_id: 'ChIJ-taco-1',
    store_name: 'Taco Mahal',
    total: null,
    handoff_url: 'https://www.ubereats.com/search?q=Taco%20Mahal',
    created_at: '2026-12-15T19:00:00.000Z',
  },
  {
    user_sub: 'diner-a',
    store_id: 'ChIJ-thai-2',
    store_name: '=Thai, "Garden" +Spicy',
    total: null,
    handoff_url: 'https://www.ubereats.com/search?q=Thai%20Garden',
    created_at: '2026-11-01T17:30:00.000Z',
  },
  {
    user_sub: 'diner-b',
    store_id: 'ChIJ-sushi-9',
    store_name: 'Private Sushi Bar',
    total: null,
    handoff_url: 'https://www.ubereats.com/search?q=Private%20Sushi',
    created_at: '2026-12-18T20:00:00.000Z',
  },
];

test('parseEatsHistoryFilters validates days, repeatOnly, and q fail-closed', () => {
  assert.deepEqual(parseEatsHistoryFilters({}), { days: null, q: '', repeatOnly: false });
  assert.deepEqual(parseEatsHistoryFilters({ days: '30', q: '  Taco  ', repeatOnly: 'true' }), {
    days: 30, q: 'Taco', repeatOnly: true,
  });
  assert.throws(() => parseEatsHistoryFilters({ days: '0' }), /invalid_days/);
  assert.throws(() => parseEatsHistoryFilters({ days: '400' }), /invalid_days/);
  assert.throws(() => parseEatsHistoryFilters({ days: ['7'] }), /invalid_days/);
  assert.throws(() => parseEatsHistoryFilters({ q: ['Taco'] }), /invalid_q/);
  assert.throws(() => parseEatsHistoryFilters({ repeatOnly: 'maybe' }), /invalid_repeatOnly/);
  assert.throws(() => parseEatsHistoryFilters({ repeatOnly: ['true'] }), /invalid_repeatOnly/);
});

test('summarizeEatsHistory and filterEatsHistory compute truthful repeat-spot counts and window filters', () => {
  const dinerA = ORDERS.filter((o) => o.user_sub === 'diner-a');
  const summary = summarizeEatsHistory(dinerA);
  assert.equal(summary.totalOpened, 3);
  assert.equal(summary.uniqueRestaurants, 2);
  assert.equal(summary.repeatRestaurants, 1);
  assert.deepEqual(summary.topRestaurant, { storeName: 'Taco Mahal', count: 2 });
  assert.equal(summary.mostRecentAt, '2026-12-18T18:10:00.000Z');

  const nowMs = Date.parse('2026-12-19T12:00:00.000Z');
  const recent = filterEatsHistory(dinerA, { days: 14, q: '', repeatOnly: false }, nowMs);
  assert.equal(recent.length, 2);
  const repeats = filterEatsHistory(dinerA, { days: null, q: '', repeatOnly: true }, nowMs);
  assert.equal(repeats.length, 2);
  assert.ok(repeats.every((o) => o.store_name === 'Taco Mahal'));
});

test('ordersToCsv neutralizes spreadsheet formula prefixes and quotes RFC-4180 fields', () => {
  assert.equal(csvCell('=SUM(A1)'), "'=SUM(A1)");
  assert.equal(csvCell('+cmd'), "'+cmd");
  assert.equal(csvCell('-5'), "'-5");
  assert.equal(csvCell('@eval'), "'@eval");
  assert.equal(csvCell('\tTAB'), "'\tTAB");
  const csv = ordersToCsv([ORDERS[2]]);
  assert.equal(
    csv,
    'opened_at,restaurant,place_id,handoff_url\r\n'
      + '2026-11-01T17:30:00.000Z,"\'=Thai, ""Garden"" +Spicy",ChIJ-thai-2,https://www.ubereats.com/search?q=Thai%20Garden\r\n',
  );
});

test('compiled GET /orders/summary, /orders/export.csv, and /orders/export.json enforce auth, owner scoping, redaction, and security headers', async () => {
  const pool = fakePool({ orders: ORDERS });
  const { handlers } = loadRoutes({ pool });

  for (const route of ['/orders/summary', '/orders/export.csv', '/orders/export.json']) {
    const res = await call(handlers, 'get', route, anon());
    assert.equal(res.statusCode, 401, `${route} rejects unauthenticated callers`);
  }

  const bad = await call(handlers, 'get', '/orders/summary', authed('diner-a', { query: { days: '999' } }));
  assert.equal(bad.statusCode, 400);

  const sumA = await call(handlers, 'get', '/orders/summary', authed('diner-a', { query: { repeatOnly: 'true' } }));
  assert.equal(sumA.statusCode, 200);
  assert.equal(sumA.headers['cache-control'], 'private, no-store');
  assert.equal(sumA.headers['x-content-type-options'], 'nosniff');
  assert.equal(sumA.body.summary.totalOpened, 2);
  assert.equal(sumA.body.allSummary.totalOpened, 3);
  assert.deepEqual(sumA.body.summary.topRestaurant, { storeName: 'Taco Mahal', count: 2 });
  assert.doesNotMatch(JSON.stringify(sumA.body), /Private Sushi Bar/);

  const csvA = await call(handlers, 'get', '/orders/export.csv', authed('diner-a', { query: { q: 'Thai' } }));
  assert.equal(csvA.statusCode, 200);
  assert.equal(csvA.headers['cache-control'], 'private, no-store');
  assert.equal(csvA.headers['x-content-type-options'], 'nosniff');
  assert.match(csvA.headers['content-type'] || '', /^text\/csv/i);
  assert.equal(csvA.headers['content-disposition'], 'attachment; filename="eats-opened-history.csv"');
  assert.match(csvA.body, /"'=Thai, ""Garden"" \+Spicy"/);
  assert.doesNotMatch(csvA.body, /Taco Mahal/);
  assert.doesNotMatch(csvA.body, /Private Sushi Bar/);

  const jsonA = await call(handlers, 'get', '/orders/export.json', authed('diner-a', { query: { repeatOnly: 'true' } }));
  assert.equal(jsonA.statusCode, 200);
  assert.equal(jsonA.headers['cache-control'], 'private, no-store');
  assert.equal(jsonA.headers['x-content-type-options'], 'nosniff');
  assert.match(jsonA.headers['content-type'] || '', /^application\/json/i);
  assert.equal(jsonA.headers['content-disposition'], 'attachment; filename="eats-opened-history.json"');
  assert.doesNotMatch(jsonA.body, /diner-a|diner-b|Private Sushi Bar/);
  const parsed = JSON.parse(jsonA.body);
  assert.equal(parsed.summary.totalOpened, 2);
  assert.equal(parsed.orders.length, 2);
  assert.deepEqual(Object.keys(sanitizeOrderForExport(ORDERS[0])).sort(), ['handoffUrl', 'openedAt', 'placeId', 'restaurant']);
  assert.equal(ordersToExportPayload([ORDERS[0]], { days: null, q: '', repeatOnly: false }, '2026-12-19T00:00:00.000Z').exportedAt, '2026-12-19T00:00:00.000Z');
});
