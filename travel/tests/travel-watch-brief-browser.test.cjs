'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { createRequire } = require('node:module');
const { fakePool, loadRoutes } = require('./travel-routes-harness.js');

const PKG = path.resolve(__dirname, '..');
const REPO = path.resolve(PKG, '..');
const exp = require(path.join(PKG, 'routes', 'travel-export.js'));

function loadTool(name) {
  const roots = [
    process.env.STORE_CI_TOOLCHAIN && path.join(process.env.STORE_CI_TOOLCHAIN, 'node_modules'),
    process.env.STORE_CI_TOOLCHAIN,
    path.join(REPO, 'scripts', 'toolchain', 'node_modules'),
  ].filter(Boolean);
  for (const root of roots) {
    if (fs.existsSync(path.join(root, name))) return createRequire(path.join(root, 'index.js'))(name);
  }
  throw new Error(`Toolchain dependency ${name} not found`);
}

const express = loadTool('express');
const { chromium } = loadTool('playwright');

const SYNTH_DUFFEL = 'duffel_' + 'test_' + 'replaceWithFixtureVal123';
const OVERRIDE_HEADERS = [
  'x-oshal-owner', 'x-owner', 'x-user-sub', 'x-caller-sub',
  'x-actor-sub', 'x-forwarded-user', 'x-impersonate-user',
];

const SAMPLE_WATCHES = [
  {
    watch_id: 'w-flight-1', user_sub: 'traveller-a', kind: 'flight', route_key: 'flight:TPA-DCA',
    status: 'tripped', last_price: '185.50', target_price: '210.00', currency: 'USD',
    query: { origin: 'TPA', destination: 'DCA', departDate: '2027-01-15', returnDate: '2027-01-19', cabin: 'premium_economy', pax: 2 },
    created_at: '2026-12-01T12:00:00.000Z',
  },
  {
    watch_id: 'w-hotel-1', user_sub: 'traveller-a', kind: 'hotel', route_key: `hotel:Denver ${SYNTH_DUFFEL}`,
    status: 'active', last_price: '240.00', target_price: '200.00', currency: 'USD',
    query: { city: `Denver Bearer tok999 booking_token=bk123`, checkIn: '2027-02-10', checkOut: '2027-02-12' },
    created_at: '2026-12-02T12:00:00.000Z',
  },
  {
    watch_id: 'w-other-user', user_sub: 'traveller-b', kind: 'flight', route_key: 'flight:LAX-JFK',
    status: 'active', last_price: '310.00', target_price: '290.00', currency: 'USD',
    query: { origin: 'LAX', destination: 'JFK', departDate: '2027-03-01', cabin: 'business' },
    created_at: '2026-12-03T12:00:00.000Z',
  },
];

test('travel-export 1.3.13 unit: strict query allowlist, override guard, secret scrubbing, and JSON/Markdown builders', () => {
  assert.throws(() => exp.parseWatchFilters({ owner: 'bob' }), /unsupported_query_param/);
  assert.throws(() => exp.parseSearchFilters({ userSub: 'bob' }), /unsupported_query_param/);
  for (const h of OVERRIDE_HEADERS) {
    assert.equal(exp.hasOverrideHeader({ headers: { [h]: 'bob' } }), true, `reject ${h}`);
  }
  const clean = exp.scrubTravelText(`Trip ${SYNTH_DUFFEL} Bearer tok999 booking_token=bk123`);
  assert.equal(clean.includes(SYNTH_DUFFEL), false);
  assert.equal(clean.includes('tok999'), false);
  assert.equal(clean.includes('bk123'), false);

  const items = exp.filterWatches(SAMPLE_WATCHES.filter((w) => w.user_sub === 'traveller-a'), { kind: 'all', status: 'all', q: '' });
  const json = exp.buildWatchesJsonExport(items, { kind: 'all', status: 'all', q: '' }, '2026-12-19T20:00:00Z');
  assert.equal(json.summary.totalWatches, 2);
  assert.equal(JSON.stringify(json).includes(SYNTH_DUFFEL), false);
  assert.equal(JSON.stringify(json).includes('tok999'), false);
  assert.equal(JSON.stringify(json).includes('bk123'), false);

  const md = exp.watchesToMarkdown(items, { kind: 'all', status: 'all', q: '' }, '2026-12-19T20:00:00Z');
  assert.match(md, /^# Travel — Saved Fare Watches Brief/);
  assert.equal(md.includes('tok999'), false);
  assert.equal(md.includes('bk123'), false);
});

async function startTravelServer() {
  const pool = fakePool({ watches: SAMPLE_WATCHES });
  const { router } = loadRoutes({ express, pool });
  const app = express();
  app.use(express.json());
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  app.get('/cockpit/js/app-handoff.js', (_req, res) => res.type('application/javascript').send('export function receiveHandoff() {}'));
  app.get('/cockpit/js/app-workflows.js', (_req, res) => res.type('application/javascript').send('export async function mountConnectedActions() {}'));
  app.get('/shared/ui/css/:file', (_req, res) => res.type('text/css').send(''));
  app.get('/shared/ui/js/jarvis-chat-frame.js', (_req, res) => res.type('application/javascript').send('export function mountJarvisChat() { return { focus() {}, setHelp() {} }; }'));
  app.get('/shared/ui/js/:file', (_req, res) => res.type('application/javascript').send(''));
  app.use('/api/travel', (req, _res, next) => {
    if (req.headers['x-test-sub'] !== 'none') {
      req.oidc = { isAuthenticated: () => true, user: { sub: String(req.headers['x-test-sub'] || 'traveller-a') } };
    }
    next();
  }, router);
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { base: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((r) => server.close(r)) };
}

test('compiled GET and HEAD /watches/export.{json,md} enforce auth, all 7 override headers, scoping, and scrubbing', async (t) => {
  const srv = await startTravelServer();
  t.after(() => srv.close());

  assert.equal((await fetch(`${srv.base}/api/travel/watches/export.json`, { headers: { 'x-test-sub': 'none' } })).status, 401);
  assert.equal((await fetch(`${srv.base}/api/travel/watches/export.md`, { headers: { 'x-test-sub': 'none' } })).status, 401);
  assert.equal((await fetch(`${srv.base}/api/travel/watches/export.json?owner=traveller-b`)).status, 400);
  for (const h of OVERRIDE_HEADERS) {
    assert.equal((await fetch(`${srv.base}/api/travel/watches/export.json`, { headers: { [h]: 'traveller-b' } })).status, 400, h);
  }

  for (const [p, filename] of [['/watches/export.json', 'travel-watches.json'], ['/watches/export.md', 'travel-watches.md']]) {
    const h = await fetch(`${srv.base}/api/travel${p}`, { method: 'HEAD' });
    assert.equal(h.status, 200);
    assert.equal(h.headers.get('content-disposition'), `attachment; filename="${filename}"`);
    assert.equal(h.headers.get('cache-control'), 'private, no-store');
    assert.equal(h.headers.get('x-content-type-options'), 'nosniff');
  }

  const jsonBody = await (await fetch(`${srv.base}/api/travel/watches/export.json?kind=hotel`)).json();
  assert.equal(jsonBody.watches.length, 1);
  assert.equal(JSON.stringify(jsonBody).includes('LAX-JFK'), false);
  assert.equal(JSON.stringify(jsonBody).includes(SYNTH_DUFFEL), false);
  assert.equal(JSON.stringify(jsonBody).includes('tok999'), false);

  const mdText = await (await fetch(`${srv.base}/api/travel/watches/export.md?kind=flight`)).text();
  assert.match(mdText, /TPA -> DCA/);
  assert.equal(mdText.includes('Denver'), false);
});

async function verifyTravelViewport(browser, srv, viewport, isMobile, label) {
  const ctx = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

  await page.goto(`${srv.base}/api/travel/app`, { waitUntil: 'networkidle' });
  await page.locator('#watchKindChips button').first().waitFor({ state: 'visible' });

  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('skip-link')), true, `${label}: skip-link focus`);

  await page.click('#watchKindChips button[data-watch-kind="flight"]');
  assert.equal(await page.locator('#watchKindFilter').inputValue(), 'flight');
  assert.equal(await page.getAttribute('#exportWatchesJson', 'href'), '/api/travel/watches/export.json?kind=flight');
  assert.equal(await page.getAttribute('#exportWatchesMd', 'href'), '/api/travel/watches/export.md?kind=flight');

  const dl = await ctx.request.get(`${srv.base}/api/travel/watches/export.md?kind=flight`);
  assert.equal(dl.status(), 200);
  assert.match(await dl.text(), /TPA -> DCA/);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 1, `${label}: overflow ${overflow}px`);
  for (const sel of ['#watchKindChips button[data-watch-kind="flight"]', '#exportWatchesJson', '#exportWatchesMd']) {
    const box = await page.locator(sel).boundingBox();
    assert.ok(box && box.height >= 44, `${label}: ${sel} height ${box?.height} < 44px`);
  }
  assert.deepEqual(errors, [], `${label}: errors: ${errors.join('; ')}`);
  await ctx.close();
}

test('1440x900 and 412x915: watch kind chips, JSON/Brief links, and skip-link work cleanly', async (t) => {
  const srv = await startTravelServer();
  const browser = await chromium.launch({ headless: true });
  t.after(async () => { await browser.close(); await srv.close(); });
  await verifyTravelViewport(browser, srv, { width: 1440, height: 900 }, false, 'desktop');
  await verifyTravelViewport(browser, srv, { width: 412, height: 915 }, true, 'phone');
});
