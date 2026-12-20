/**
 * -----------------------------------------------------------------------------
 * @module watchlist-export-browser.test
 */
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const harness = require('./movies-routes-harness.cjs');

const PKG = path.resolve(__dirname, '..');

function loadToolchain(name) {
  const roots = [
    process.env.STORE_CI_TOOLCHAIN,
    process.env.OSHAL_CORE_ROOT && path.join(process.env.OSHAL_CORE_ROOT, 'node_modules'),
    path.resolve(PKG, '../scripts/toolchain/node_modules'),
  ].filter(Boolean);
  for (const root of roots) {
    const candidate = path.join(root, name);
    if (fs.existsSync(candidate)) return require(candidate);
  }
  return require(name);
}

function makeSeedWatchlist() {
  return [
    {
      row_id: 'row-e2e-1',
      user_sub: 'browser-viewer',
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
      row_id: 'row-e2e-2',
      user_sub: 'browser-viewer',
      item_key: 'tv:95396',
      media_type: 'tv',
      tmdb_id: 95396,
      title: '=Severance',
      year: '2022',
      poster_url: null,
      tmdb_url: 'https://www.themoviedb.org/tv/95396',
      status: 'watched',
      created_at: '2026-12-17T12:00:00.000Z',
    },
  ];
}

let browser;
let server;
let origin;
let pool;

before(async () => {
  const express = loadToolchain('express');
  const { chromium } = loadToolchain('playwright');
  pool = harness.fakePool({ watchlist: makeSeedWatchlist() });
  const { router } = harness.loadRoutes({
    express,
    pool,
    trending: [],
  });
  const app = express();
  app.use(express.json());
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  app.get('/cockpit/js/app-handoff.js', (_req, res) => res.type('application/javascript').send('export function receiveHandoff() {}'));
  app.get('/cockpit/js/app-workflows.js', (_req, res) => res.type('application/javascript').send('export async function mountConnectedActions() {}'));
  app.get('/shared/ui/css/:file', (_req, res) => res.type('text/css').send(''));
  app.get('/shared/ui/js/jarvis-chat-frame.js', (_req, res) => res.type('application/javascript').send('export function mountJarvisChat() { return { focus() {} }; }'));
  app.get('/shared/ui/js/:file', (_req, res) => res.type('application/javascript').send(''));
  app.use('/api/movies', (req, _res, next) => {
    req.oidc = { isAuthenticated: () => true, user: { sub: 'browser-viewer' } };
    next();
  }, router);
  server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true });
});

after(async () => {
  await browser?.close();
  if (server) await new Promise((resolve) => server.close(resolve));
});

for (const [label, viewport, isMobile] of [
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
  ['phone 412x915', { width: 412, height: 915 }, true],
]) {
  test(`${label}: Movies watchlist toggles status, filters/sorts, exports formula-safe CSV, and meets >= 44px controls`, async () => {
    pool.tables.watchlist = makeSeedWatchlist();
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    const page = await context.newPage();
    const pageErrors = [];
    const consoleErrors = [];
    page.on('pageerror', (e) => pageErrors.push(String(e)));
    page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
    try {
      await page.goto(`${origin}/api/movies/app`, { waitUntil: 'load' });
      await page.locator('#tabs button[data-view="watchlist"]').click();
      await page.locator('#wlStats .wl-stat').first().waitFor({ state: 'visible', timeout: 10000 });
      assert.match(await page.locator('#wlStats').innerText(), /50%/);

      await page.locator('#watchlist .wl-status-btn').first().click();
      await page.waitForFunction(() => (document.querySelector('#wlStats')?.textContent || '').includes('100%'));

      await page.locator('#wlStatusFilter').selectOption('watched');
      await page.locator('#wlSort').selectOption('title');
      await page.waitForFunction(() => document.querySelectorAll('#watchlist .card').length === 2);

      const csvHref = await page.locator('#exportWatchlistCsv').getAttribute('href');
      assert.equal(csvHref, '/api/movies/watchlist/export.csv?status=watched&sort=title');
      const jsonHref = await page.locator('#exportWatchlistJson').getAttribute('href');
      assert.equal(jsonHref, '/api/movies/watchlist/export.json?status=watched&sort=title');

      const csvResp = await context.request.get(`${origin}${csvHref}`);
      assert.equal(csvResp.status(), 200);
      assert.equal(csvResp.headers()['cache-control'], 'private, no-store');
      assert.equal(csvResp.headers()['x-content-type-options'], 'nosniff');
      assert.equal(csvResp.headers()['content-disposition'], 'attachment; filename="movies-watchlist.csv"');
      const csvBody = await csvResp.text();
      assert.match(csvBody, /^title,media_type,year,status,tmdb_id,tmdb_url,added_at\r\n/);
      assert.match(csvBody, /'=Severance,tv,2022,watched,95396/);
      assert.match(csvBody, /The Matrix,movie,1999,watched,603/);

      const jsonResp = await context.request.get(`${origin}${jsonHref}`);
      assert.equal(jsonResp.status(), 200);
      assert.equal(jsonResp.headers()['cache-control'], 'private, no-store');
      assert.equal(jsonResp.headers()['x-content-type-options'], 'nosniff');
      assert.equal(jsonResp.headers()['content-disposition'], 'attachment; filename="movies-watchlist.json"');
      const jsonBody = await jsonResp.text();
      assert.doesNotMatch(jsonBody, /browser-viewer/);
      assert.equal(JSON.parse(jsonBody).items.length, 2);

      const headJson = await context.request.head(`${origin}${jsonHref}`);
      assert.equal(headJson.status(), 200);
      assert.equal(headJson.headers()['cache-control'], 'private, no-store');

      let releaseProfileGet;
      const holdProfileGet = new Promise((resolve) => { releaseProfileGet = resolve; });
      await page.route('**/api/movies/profile', async (route) => {
        if (route.request().method() === 'GET') await holdProfileGet;
        await route.continue();
      });
      await page.locator('#tastePrefsBox summary').click();
      await page.locator('#editServices').fill('Netflix, Apple TV+');
      await page.locator('#editGenres').fill('Sci-Fi, Thriller');
      releaseProfileGet();
      await page.waitForTimeout(50);
      assert.equal(await page.locator('#editServices').inputValue(), 'Netflix, Apple TV+');
      await page.locator('#saveTasteBtn').click();
      await page.waitForFunction(() => (document.querySelector('#tastePrefsSummary')?.textContent || '').includes('Netflix, Apple TV+'));
      assert.equal(await page.locator('#editServices').inputValue(), 'Netflix, Apple TV+');
      assert.equal(await page.locator('#editGenres').inputValue(), 'Sci-Fi, Thriller');

      const metrics = await page.evaluate(() => {
        const selectors = ['#wlStatusFilter', '#wlSort', '#wlSearch', '#exportWatchlistCsv', '#exportWatchlistJson', '#saveTasteBtn', '#watchlist .wl-status-btn'];
        const heights = {};
        for (const sel of selectors) {
          const r = document.querySelector(sel).getBoundingClientRect();
          heights[sel] = Math.round(r.height);
        }
        return {
          overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
          heights,
        };
      });
      assert.equal(metrics.overflowX, false, `zero horizontal overflow at ${label}`);
      for (const [sel, h] of Object.entries(metrics.heights)) {
        assert.ok(h >= 44, `${label} ${sel} height >= 44px (got ${h})`);
      }
      assert.deepEqual(pageErrors, [], `zero page errors: ${pageErrors.join('; ')}`);
      assert.deepEqual(consoleErrors, [], `zero console errors: ${consoleErrors.join('; ')}`);
    } finally {
      await context.close();
    }
  });
}
