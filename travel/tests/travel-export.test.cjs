/**
 * -----------------------------------------------------------------------------
 * @module travel-export.test
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { fakePool, loadRoutes, authed, call } = require('./travel-routes-harness.js');

const PKG = path.resolve(__dirname, '..');
const {
  parseWatchFilters,
  normalizeWatch,
  filterWatches,
  summarizeWatches,
  csvCell,
  watchesToCsv,
  watchesToIcs,
} = require(path.join(PKG, 'routes', 'travel-export.js'));

const SAMPLE_WATCHES = [
  {
    watch_id: 'w-flight-1',
    user_sub: 'traveller-a',
    kind: 'flight',
    route_key: 'flight:TPA-DCA',
    status: 'tripped',
    last_price: '185.50',
    target_price: '210.00',
    currency: 'USD',
    query: { origin: 'TPA', destination: 'DCA', departDate: '2027-01-15', returnDate: '2027-01-19', cabin: 'premium_economy', pax: 2 },
    created_at: '2026-12-01T12:00:00.000Z',
  },
  {
    watch_id: 'w-hotel-1',
    user_sub: 'traveller-a',
    kind: 'hotel',
    route_key: 'hotel:DENVER',
    status: 'active',
    last_price: '240.00',
    target_price: '200.00',
    currency: 'USD',
    query: JSON.stringify({ city: '=Denver, CO; Downtown', checkIn: '2027-02-10', checkOut: '2027-02-12' }),
    created_at: '2026-12-02T12:00:00.000Z',
  },
  {
    watch_id: 'w-car-past',
    user_sub: 'traveller-a',
    kind: 'car',
    route_key: 'car:MIAMI',
    status: 'active',
    last_price: null,
    target_price: null,
    currency: 'USD',
    query: { city: 'Miami', pickupDate: '2026-01-05', dropoffDate: '2026-01-08', carClass: 'suv' },
    created_at: '2025-12-20T12:00:00.000Z',
  },
  {
    watch_id: 'w-other-user',
    user_sub: 'traveller-b',
    kind: 'flight',
    route_key: 'flight:LAX-JFK',
    status: 'active',
    last_price: '310.00',
    target_price: '290.00',
    currency: 'USD',
    query: { origin: 'LAX', destination: 'JFK', departDate: '2027-03-01', cabin: 'business' },
    created_at: '2026-12-03T12:00:00.000Z',
  },
];

test('parseWatchFilters validates kind and status fail-closed', () => {
  assert.deepEqual(parseWatchFilters({}), { kind: 'all', status: 'all', q: '' });
  assert.deepEqual(parseWatchFilters({ kind: 'hotel', status: 'tripped', q: '  Denver  ' }), {
    kind: 'hotel', status: 'tripped', q: 'Denver',
  });
  assert.throws(() => parseWatchFilters({ kind: 'train' }), /invalid_kind/);
  assert.throws(() => parseWatchFilters({ status: 'paused' }), /invalid_status/);
});

test('summarizeWatches computes exact integer-cent totals, under-target savings, and next upcoming trip without inventing null prices', () => {
  const normalized = SAMPLE_WATCHES.filter((w) => w.user_sub === 'traveller-a').map(normalizeWatch);
  const summary = summarizeWatches(normalized, '2026-12-19');
  assert.deepEqual(summary, {
    totalWatches: 3,
    activeCount: 2,
    trippedCount: 1,
    upcomingCount: 2,
    pastCount: 1,
    underTargetCount: 1,
    totalTargetCents: 41000,
    totalLastSeenCents: 42550,
    savingsVsTargetCents: 2450,
    nextTripDate: '2027-01-15',
    nextTripLabel: 'TPA -> DCA',
    byKind: { flight: 1, hotel: 1, car: 1 },
  });
  const nullPriceCar = normalized.find((w) => w.watchId === 'w-car-past');
  assert.equal(nullPriceCar.lastPriceCents, null);
  assert.equal(nullPriceCar.targetPriceCents, null);
});

test('watchesToCsv neutralizes spreadsheet formula prefixes and formats exact dollars', () => {
  assert.equal(csvCell('=cmd()'), "'=cmd()");
  assert.equal(csvCell('+123'), "'+123");
  assert.equal(csvCell('-456'), "'-456");
  assert.equal(csvCell('@SUM'), "'@SUM");
  assert.equal(csvCell('\tTAB'), "'\tTAB");
  const rows = filterWatches(SAMPLE_WATCHES.filter((w) => w.user_sub === 'traveller-a'), { kind: 'all', status: 'all', q: '' });
  const csv = watchesToCsv(rows);
  assert.match(csv, /^watch_id,kind,status,route,start_date,end_date,cabin,pax,last_price,target_price,currency,created_at\r\n/);
  assert.match(csv, /w-flight-1,flight,tripped,TPA -> DCA,2027-01-15,2027-01-19,Premium economy,2,185\.50,210\.00,USD/);
  assert.match(csv, /"Hotel in =Denver, CO; Downtown"/);
  const formulaWatch = normalizeWatch({
    watch_id: 'w-formula',
    kind: 'hotel',
    route_key: '=HYPERLINK("http://x")',
    query: {},
    status: 'active',
  });
  const formulaCsv = watchesToCsv([formulaWatch]);
  assert.match(formulaCsv, /"'=HYPERLINK\(""http:\/\/x""\)"/);
});

test('watchesToIcs emits valid RFC-5545 VCALENDAR with exclusive DTEND, CRLF line endings, and escaped characters', () => {
  const rows = [
    ...SAMPLE_WATCHES.filter((w) => w.user_sub === 'traveller-a'),
    { watch_id: 'w-no-date', kind: 'flight', route_key: 'flight:TPA-ORD', status: 'active', query: { origin: 'TPA', destination: 'ORD' } },
  ].map(normalizeWatch);
  const ics = watchesToIcs(rows, '2026-12-19T15:00:00.000Z');
  assert.ok(ics.includes('\r\n'), 'uses CRLF line endings');
  assert.match(ics, /^BEGIN:VCALENDAR\r\nVERSION:2\.0\r\nPRODID:-\/\/OSHAL\/\/Travel Fare Watches\/\/EN\r\nCALSCALE:GREGORIAN\r\n/);
  assert.match(ics, /UID:travel-watch-w-flight-1@oshal\.local\r\nDTSTAMP:20261219T150000Z\r\nDTSTART;VALUE=DATE:20270115\r\nDTEND;VALUE=DATE:20270120\r\n/);
  assert.match(ics, /SUMMARY:Travel watch: Hotel in =Denver\\, CO\\; Downtown\r\n/);
  assert.doesNotMatch(ics, /w-no-date/, 'undated watches are omitted cleanly');
  assert.match(ics, /END:VCALENDAR\r\n$/);
});

test('compiled GET /watches/summary, /watches/export.csv, and /watches/export.ics enforce auth, owner isolation, filters, and attachment headers', async () => {
  const pool = fakePool({ watches: SAMPLE_WATCHES });
  const { handlers } = loadRoutes({ pool });

  for (const route of ['/watches/summary', '/watches/export.csv', '/watches/export.ics']) {
    const unauth = await call(handlers, 'get', route, { query: {}, body: {}, params: {} });
    assert.equal(unauth.statusCode, 401, `${route} rejects unauthenticated callers`);
  }

  const bad = await call(handlers, 'get', '/watches/summary', authed('traveller-a', { query: { kind: 'spacecraft' } }));
  assert.equal(bad.statusCode, 400);

  const sumA = await call(handlers, 'get', '/watches/summary', authed('traveller-a', { query: { kind: 'all', status: 'all' } }));
  assert.equal(sumA.statusCode, 200);
  assert.equal(sumA.headers['cache-control'], 'no-store');
  assert.equal(sumA.body.summary.totalWatches, 3);
  assert.equal(sumA.body.summary.totalTargetCents, 41000);
  assert.doesNotMatch(JSON.stringify(sumA.body), /LAX-JFK/);

  const csvA = await call(handlers, 'get', '/watches/export.csv', authed('traveller-a', { query: { status: 'tripped' } }));
  assert.equal(csvA.statusCode, 200);
  assert.equal(csvA.headers['x-content-type-options'], 'nosniff');
  assert.equal(csvA.headers['content-disposition'], 'attachment; filename="travel-watches.csv"');
  assert.match(csvA.body, /w-flight-1/);
  assert.doesNotMatch(csvA.body, /w-hotel-1/);
  assert.doesNotMatch(csvA.body, /w-other-user/);

  const icsA = await call(handlers, 'get', '/watches/export.ics', authed('traveller-a', { query: { kind: 'hotel' } }));
  assert.equal(icsA.statusCode, 200);
  assert.equal(icsA.headers['x-content-type-options'], 'nosniff');
  assert.match(icsA.headers['content-type'] || '', /^text\/calendar/i);
  assert.equal(icsA.headers['content-disposition'], 'attachment; filename="travel-trips.ics"');
  assert.match(icsA.body, /w-hotel-1/);
  assert.doesNotMatch(icsA.body, /w-flight-1/);
  assert.doesNotMatch(icsA.body, /w-other-user/);
});
