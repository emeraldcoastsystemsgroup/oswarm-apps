/**
 * -----------------------------------------------------------------------------
 * @module watchlist-export.test
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { fakePool, loadRoutes, authed, call } = require('./movies-routes-harness.cjs');

const PKG = path.resolve(__dirname, '..');
const {
  parseWatchlistFilters,
  filterAndSortWatchlist,
  summarizeWatchlist,
  csvCell,
  watchlistToCsv,
  sanitizeWatchlistItemForExport,
  watchlistToExportPayload,
} = require(path.join(PKG, 'routes', 'watchlist-export.js'));

const SEED_WATCHLIST = [
  {
    row_id: 'row-1',
    user_sub: 'viewer-a',
    item_key: 'movie:603',
    media_type: 'movie',
    tmdb_id: 603,
    title: 'The Matrix',
    year: '1999',
    poster_url: null,
    tmdb_url: 'https://www.themoviedb.org/movie/603',
    status: 'want',
    created_at: '2026-12-18T12:00:00.000Z',
  },
  {
    row_id: 'row-2',
    user_sub: 'viewer-a',
    item_key: 'tv:95396',
    media_type: 'tv',
    tmdb_id: 95396,
    title: '=Severance, "Season 1"',
    year: '2022',
    poster_url: null,
    tmdb_url: 'https://www.themoviedb.org/tv/95396',
    status: 'watched',
    created_at: '2026-12-17T12:00:00.000Z',
  },
  {
    row_id: 'row-3',
    user_sub: 'viewer-a',
    item_key: 'movie:329865',
    media_type: 'movie',
    tmdb_id: 329865,
    title: 'Arrival',
    year: '2016',
    poster_url: null,
    tmdb_url: 'https://www.themoviedb.org/movie/329865',
    status: 'want',
    created_at: '2026-12-16T12:00:00.000Z',
  },
  {
    row_id: 'row-other',
    user_sub: 'viewer-b',
    item_key: 'movie:550',
    media_type: 'movie',
    tmdb_id: 550,
    title: 'Viewer B Secret Pick',
    year: '1999',
    poster_url: null,
    tmdb_url: 'https://www.themoviedb.org/movie/550',
    status: 'want',
    created_at: '2026-12-18T13:00:00.000Z',
  },
];

test('parseWatchlistFilters validates type, status, sort, and search fail-closed', () => {
  assert.deepEqual(parseWatchlistFilters({}), { type: 'all', status: 'all', sort: 'newest', q: '' });
  assert.deepEqual(parseWatchlistFilters({ type: 'tv', status: 'watched', sort: 'year_desc', q: '  Sev  ' }), {
    type: 'tv', status: 'watched', sort: 'year_desc', q: 'Sev',
  });
  assert.throws(() => parseWatchlistFilters({ type: 'podcast' }), /invalid_type/);
  assert.throws(() => parseWatchlistFilters({ type: ['tv'] }), /invalid_type/);
  assert.throws(() => parseWatchlistFilters({ status: 'archived' }), /invalid_status/);
  assert.throws(() => parseWatchlistFilters({ status: ['want'] }), /invalid_status/);
  assert.throws(() => parseWatchlistFilters({ sort: 'random' }), /invalid_sort/);
  assert.throws(() => parseWatchlistFilters({ q: ['Matrix'] }), /invalid_q/);
});

test('summarizeWatchlist and filterAndSortWatchlist compute accurate stats and deterministic sort orders', () => {
  const viewerA = SEED_WATCHLIST.filter((r) => r.user_sub === 'viewer-a');
  assert.deepEqual(summarizeWatchlist([]), {
    totalCount: 0, wantCount: 0, watchedCount: 0, movieCount: 0, tvCount: 0, completionPct: null,
  });
  assert.deepEqual(summarizeWatchlist(viewerA), {
    totalCount: 3, wantCount: 2, watchedCount: 1, movieCount: 2, tvCount: 1, completionPct: 33.3,
  });
  const byTitle = filterAndSortWatchlist(viewerA, { type: 'movie', status: 'want', sort: 'title', q: '' });
  assert.deepEqual(byTitle.map((r) => r.title), ['Arrival', 'The Matrix']);
  const byYearDesc = filterAndSortWatchlist(viewerA, { type: 'all', status: 'all', sort: 'year_desc', q: '' });
  assert.deepEqual(byYearDesc.map((r) => r.year), ['2022', '2016', '1999']);
  const byYearAsc = filterAndSortWatchlist(viewerA, { type: 'all', status: 'all', sort: 'year_asc', q: '' });
  assert.deepEqual(byYearAsc.map((r) => r.year), ['1999', '2016', '2022']);
});

test('watchlistToCsv neutralizes spreadsheet formula prefixes and formats RFC-4180 cells', () => {
  assert.equal(csvCell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
  assert.equal(csvCell('+cmd'), "'+cmd");
  assert.equal(csvCell('-10'), "'-10");
  assert.equal(csvCell('@evil'), "'@evil");
  assert.equal(csvCell('\tTAB'), "'\tTAB");
  const csv = watchlistToCsv([SEED_WATCHLIST[1]]);
  assert.equal(
    csv,
    'title,media_type,year,status,tmdb_id,tmdb_url,added_at\r\n'
      + '"\'=Severance, ""Season 1""",tv,2022,watched,95396,https://www.themoviedb.org/tv/95396,2026-12-17T12:00:00.000Z\r\n',
  );
});

test('compiled PATCH /watchlist/:rowId, GET /watchlist/summary, /export.csv, /export.json, and POST /profile enforce auth, IDOR, redaction, and security headers', async () => {
  const pool = fakePool({ watchlist: SEED_WATCHLIST.map((r) => ({ ...r })) });
  const { handlers } = loadRoutes({ pool });

  for (const [method, route] of [['get', '/watchlist/summary'], ['get', '/watchlist/export.csv'], ['get', '/watchlist/export.json'], ['patch', '/watchlist/:rowId']]) {
    const unauth = await call(handlers, method, route, { query: {}, body: { status: 'watched' }, params: { rowId: 'row-1' } });
    assert.equal(unauth.statusCode, 401, `${method.toUpperCase()} ${route} rejects unauthenticated callers`);
  }

  const badStatus = await call(handlers, 'patch', '/watchlist/:rowId', authed('viewer-a', { params: { rowId: 'row-1' }, body: { status: 'dropped' } }));
  assert.equal(badStatus.statusCode, 400);

  const foreignPatch = await call(handlers, 'patch', '/watchlist/:rowId', authed('viewer-a', { params: { rowId: 'row-other' }, body: { status: 'watched' } }));
  assert.equal(foreignPatch.statusCode, 404, 'cannot update another viewer row');

  const okPatch = await call(handlers, 'patch', '/watchlist/:rowId', authed('viewer-a', { params: { rowId: 'row-1' }, body: { status: 'watched' } }));
  assert.equal(okPatch.statusCode, 200);
  const updatedRow = okPatch.body.items.find((r) => r.row_id === 'row-1');
  assert.equal(updatedRow.status, 'watched');

  const sumA = await call(handlers, 'get', '/watchlist/summary', authed('viewer-a', { query: { status: 'watched', sort: 'title' } }));
  assert.equal(sumA.statusCode, 200);
  assert.equal(sumA.headers['cache-control'], 'private, no-store');
  assert.equal(sumA.headers['x-content-type-options'], 'nosniff');
  assert.equal(sumA.body.summary.watchedCount, 2);
  assert.equal(sumA.body.summary.wantCount, 1);
  assert.equal(sumA.body.items.length, 2);
  assert.doesNotMatch(JSON.stringify(sumA.body), /Viewer B Secret Pick/);

  const csvA = await call(handlers, 'get', '/watchlist/export.csv', authed('viewer-a', { query: { status: 'watched', type: 'tv' } }));
  assert.equal(csvA.statusCode, 200);
  assert.equal(csvA.headers['cache-control'], 'private, no-store');
  assert.equal(csvA.headers['x-content-type-options'], 'nosniff');
  assert.match(csvA.headers['content-type'] || '', /^text\/csv/i);
  assert.equal(csvA.headers['content-disposition'], 'attachment; filename="movies-watchlist.csv"');
  assert.match(csvA.body, /"'=Severance, ""Season 1"""/);
  assert.doesNotMatch(csvA.body, /The Matrix/);
  assert.doesNotMatch(csvA.body, /Viewer B Secret Pick/);

  const jsonA = await call(handlers, 'get', '/watchlist/export.json', authed('viewer-a', { query: { status: 'watched', type: 'tv' } }));
  assert.equal(jsonA.statusCode, 200);
  assert.equal(jsonA.headers['cache-control'], 'private, no-store');
  assert.equal(jsonA.headers['x-content-type-options'], 'nosniff');
  assert.match(jsonA.headers['content-type'] || '', /^application\/json/i);
  assert.equal(jsonA.headers['content-disposition'], 'attachment; filename="movies-watchlist.json"');
  assert.doesNotMatch(jsonA.body, /viewer-a|viewer-b|Viewer B Secret Pick/);
  const parsed = JSON.parse(jsonA.body);
  assert.equal(parsed.filteredSummary.totalCount, 1);
  assert.equal(parsed.items[0].tmdbId, 95396);
  assert.deepEqual(Object.keys(sanitizeWatchlistItemForExport(SEED_WATCHLIST[0])).sort(), ['addedAt', 'itemKey', 'mediaType', 'rowId', 'status', 'title', 'tmdbId', 'tmdbUrl', 'year']);
  assert.equal(watchlistToExportPayload(SEED_WATCHLIST.slice(0, 1), SEED_WATCHLIST.slice(0, 1), { type: 'all', status: 'all', sort: 'newest', q: '' }, '2026-12-19T00:00:00.000Z').exportedAt, '2026-12-19T00:00:00.000Z');

  const firstProfile = await call(handlers, 'post', '/profile', authed('viewer-a', { body: { services: ['Netflix', 'Apple TV+'] } }));
  assert.equal(firstProfile.statusCode, 200);
  assert.deepEqual(firstProfile.body.profile.services, ['Netflix', 'Apple TV+']);
  assert.deepEqual(firstProfile.body.profile.favorite_genres, []);

  const secondProfile = await call(handlers, 'post', '/profile', authed('viewer-a', { body: { favoriteGenres: ['Sci-Fi'] } }));
  assert.equal(secondProfile.statusCode, 200);
  assert.deepEqual(secondProfile.body.profile.services, ['Netflix', 'Apple TV+']);
  assert.deepEqual(secondProfile.body.profile.favorite_genres, ['Sci-Fi']);
});
