/**
 * -----------------------------------------------------------------------------
 * @module rides-trips-export-browser.test
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const { createRequire } = require('node:module');

const PKG = path.resolve(__dirname, '..');
const { fakePool, loadRoutes, authed, anon, call } = require('./rides-routes-harness.js');
const exportLib = require('../routes/rides-export.js');

/** Resolve toolchain packages from STORE_CI_TOOLCHAIN (either root or node_modules dir) or repo toolchain. */
function loadToolchain() {
  const candidates = [];
  if (process.env.STORE_CI_TOOLCHAIN) {
    const raw = path.resolve(process.env.STORE_CI_TOOLCHAIN);
    candidates.push(path.join(raw, 'node_modules'), raw);
  }
  candidates.push(path.join(PKG, '..', 'scripts', 'toolchain', 'node_modules'));
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'express')) && fs.existsSync(path.join(dir, 'playwright'))) {
      const req = createRequire(path.join(dir, 'index.js'));
      return { express: req('express'), playwright: req('playwright') };
    }
  }
  return null;
}

const SAMPLE_TRIPS = [
  {
    user_sub: 'rider-a',
    pickup: '=CMD Home',
    dropoff: 'Synthetic Airport',
    ride_type: 'comfort',
    est_fare_low: '23.00',
    est_fare_high: '30.00',
    deep_link: 'https://m.uber.com/ul/?secret=booking-1',
    created_at: '2026-12-18T14:30:00.000Z',
  },
  {
    user_sub: 'rider-a',
    pickup: '12 Oak St, Suite 2',
    dropoff: 'Synthetic Grocery',
    ride_type: 'uberx',
    est_fare_low: '9.00',
    est_fare_high: '12.00',
    deep_link: 'https://m.uber.com/ul/?secret=booking-2',
    created_at: '2026-12-17T11:15:00.000Z',
  },
  {
    user_sub: 'rider-a',
    pickup: 'my location',
    dropoff: 'Synthetic Airport',
    ride_type: 'comfort',
    est_fare_low: null,
    est_fare_high: null,
    deep_link: 'https://m.uber.com/ul/?secret=booking-3',
    created_at: '2026-12-16T09:00:00.000Z',
  },
  {
    user_sub: 'rider-b',
    pickup: 'Private Street',
    dropoff: 'Other Rider Place',
    ride_type: 'black',
    est_fare_low: '45.00',
    est_fare_high: '55.00',
    deep_link: 'https://m.uber.com/ul/?secret=booking-other',
    created_at: '2026-12-19T08:00:00.000Z',
  },
];

test('rides-export unit: formula neutralization, filter validation, honest summary, CSV & JSON exports', () => {
  assert.equal(exportLib.csvCell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
  assert.equal(exportLib.csvCell('=SUM(A1)'), "'=SUM(A1)");
  assert.equal(exportLib.csvCell('+Office'), "'+Office");
  assert.equal(exportLib.csvCell('12 Oak St, Suite 2'), '"12 Oak St, Suite 2"');

  assert.deepEqual(exportLib.parseTripsFilter({ q: 'airport', rideType: 'Comfort', limit: '50' }), {
    ok: true, q: 'airport', rideType: 'comfort', limit: 50,
  });
  assert.equal(exportLib.parseTripsFilter({ userSub: 'rider-b' }).ok, false);
  assert.equal(exportLib.parseTripsFilter({ limit: '0' }).ok, false);
  assert.equal(exportLib.parseTripsFilter({ limit: '201' }).ok, false);
  assert.equal(exportLib.parseTripsFilter({ q: 'x'.repeat(121) }).ok, false);

  const riderA = SAMPLE_TRIPS.filter((t) => t.user_sub === 'rider-a');
  const summary = exportLib.summarizeTrips(riderA);
  assert.equal(summary.totalTrips, 3);
  assert.equal(summary.pricedTrips, 2);
  assert.equal(summary.unpricedTrips, 1);
  assert.equal(summary.estTotalLow, 32);
  assert.equal(summary.estTotalHigh, 42);
  assert.deepEqual(summary.rideTypes, ['comfort', 'uberx']);
  assert.deepEqual(summary.topDestinations[0], { dropoff: 'Synthetic Airport', count: 2 });

  const csv = exportLib.tripsToCsv(riderA);
  const lines = csv.trimEnd().split('\r\n');
  assert.equal(lines[0], 'Planned At,Pickup,Dropoff,Ride Type,Est Fare Low USD,Est Fare High USD');
  assert.equal(lines[1], "2026-12-18T14:30:00.000Z,'=CMD Home,Synthetic Airport,comfort,23.00,30.00");
  assert.equal(lines[2], '2026-12-17T11:15:00.000Z,"12 Oak St, Suite 2",Synthetic Grocery,uberx,9.00,12.00');
  assert.equal(lines[3], '2026-12-16T09:00:00.000Z,my location,Synthetic Airport,comfort,,');

  const json = exportLib.buildTripsJsonExport(riderA, { q: '', rideType: '', limit: 100 }, '2026-12-19T12:00:00.000Z');
  const text = JSON.stringify(json);
  assert.equal(text.includes('rider-a'), false);
  assert.equal(text.includes('m.uber.com'), false);
  assert.equal(json.trips[2].estFareLow, null);
  assert.equal(json.trips[2].estFareHigh, null);
});

test('compiled Rides routes enforce auth, override-header rejection, per-rider isolation, and native exports', async () => {
  const pool = fakePool();
  pool.tables.requests.push(...SAMPLE_TRIPS);
  const { handlers } = loadRoutes({ pool });

  const anonCsv = await call(handlers, 'get', '/history/export.csv', anon({ headers: {} }));
  assert.equal(anonCsv.statusCode, 401);

  const overrideJson = await call(handlers, 'get', '/history/export.json', authed('rider-a', { headers: { 'x-user-sub': 'rider-b' } }));
  assert.equal(overrideJson.statusCode, 400);
  assert.equal(overrideJson.body.error, 'identity_override_rejected');

  const badQuery = await call(handlers, 'get', '/history/export.csv', authed('rider-a', { query: { tenantId: 'other' }, headers: {} }));
  assert.equal(badQuery.statusCode, 400);
  assert.equal(badQuery.body.error, 'invalid_trips_filter');

  const okCsv = await call(handlers, 'get', '/history/export.csv', authed('rider-a', { query: { q: 'airport', rideType: 'comfort' }, headers: {} }));
  assert.equal(okCsv.statusCode, 200);
  assert.equal(okCsv.headers['content-type'], 'text/csv; charset=utf-8');
  assert.equal(okCsv.headers['content-disposition'], 'attachment; filename="rides-trips.csv"');
  assert.equal(okCsv.headers['x-content-type-options'], 'nosniff');
  assert.equal(okCsv.headers['cache-control'], 'private, no-store');
  assert.equal(Number(okCsv.headers['content-length']), Buffer.byteLength(okCsv.body, 'utf8'));
  assert.match(okCsv.body, /'=CMD Home,Synthetic Airport,comfort,23\.00,30\.00/);
  assert.doesNotMatch(okCsv.body, /Synthetic Grocery/);
  assert.doesNotMatch(okCsv.body, /Other Rider Place/);

  const okJson = await call(handlers, 'get', '/history/export.json', authed('rider-a', { query: {}, headers: {} }));
  assert.equal(okJson.statusCode, 200);
  assert.equal(okJson.headers['content-disposition'], 'attachment; filename="rides-trips.json"');
  const parsed = JSON.parse(okJson.body);
  assert.equal(parsed.summary.totalTrips, 3);
  assert.equal(parsed.summary.pricedTrips, 2);
  assert.equal(parsed.summary.unpricedTrips, 1);
  assert.equal(okJson.body.includes('Other Rider Place'), false);
  assert.equal(okJson.body.includes('m.uber.com'), false);

  const filteredHistory = await call(handlers, 'get', '/history', authed('rider-a', { query: { rideType: 'uberx' }, headers: {} }));
  assert.equal(filteredHistory.statusCode, 200);
  assert.equal(filteredHistory.body.trips.length, 1);
  assert.equal(filteredHistory.body.trips[0].dropoff, 'Synthetic Grocery');
});

/** Start an in-process Express server mounting the real compiled Rides router. */
async function startRidesServer(express) {
  const pool = fakePool();
  pool.tables.requests.push(...SAMPLE_TRIPS);
  const { router } = loadRoutes({ express, pool });
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.oidc = { isAuthenticated: () => true, user: { sub: 'rider-a' } };
    next();
  });
  app.get('/shared/ui/css/surface-themes.css', (_req, res) => res.type('text/css').send(''));
  app.get('/shared/ui/css/surface-glass.css', (_req, res) => res.type('text/css').send(''));
  app.get('/shared/ui/css/app-view.css', (_req, res) => res.type('text/css').send(''));
  app.get('/shared/ui/js/surface-theme.js', (_req, res) => res.type('application/javascript').send(''));
  app.get('/shared/ui/js/app-view.js', (_req, res) => res.type('application/javascript').send('window.AppView={boot(){},active(){return null;}};'));
  app.get('/shared/ui/js/surface-bridge-client.js', (_req, res) => res.type('application/javascript').send('export function createSurfaceBridgeClient(){return {attach(){},publishContext(){},propose(){}};}'));
  app.get('/shared/ui/js/surface-bridge-producer.js', (_req, res) => res.type('application/javascript').send('export function createSurfaceProducer(){return {};}'));
  app.get('/shared/ui/js/jarvis-chat-frame.js', (_req, res) => res.type('application/javascript').send('export function mountJarvisChat(host){host.textContent="Concierge ready";return {focus(){}};}'));
  app.get('/cockpit/js/app-handoff.js', (_req, res) => res.type('application/javascript').send('export function receiveHandoff(){}'));
  app.get('/cockpit/js/app-workflows.js', (_req, res) => res.type('application/javascript').send('export async function mountConnectedActions(){}'));
  app.use('/api/rides', router);
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, baseUrl: `http://127.0.0.1:${server.address().port}` };
}

for (const vp of [
  { name: '1440x900', width: 1440, height: 900, hasTouch: false },
  { name: '412x915', width: 412, height: 915, hasTouch: true },
]) {
  test(`${vp.name}: Rides Trips search, ride-type filter, honest summary, and native CSV/JSON exports work cleanly`, async (t) => {
    const tc = loadToolchain();
    if (!tc) {
      t.skip('Playwright/Express toolchain not installed in this environment');
      return;
    }
    const { server, baseUrl } = await startRidesServer(tc.express);
    const browser = await tc.playwright.chromium.launch({ headless: true });
    t.after(async () => {
      await browser.close().catch(() => {});
      server.closeAllConnections?.();
      await new Promise((r) => server.close(r));
    });

    const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, hasTouch: vp.hasTouch });
    const page = await context.newPage();
    // Avoid live OSM tile fetches during offline headless verification.
    await page.route('https://*.tile.openstreetmap.org/**', (route) => route.fulfill({ status: 200, contentType: 'image/png', body: Buffer.alloc(0) }));
    const errors = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`); });

    await page.goto(`${baseUrl}/api/rides/app?view=history`, { waitUntil: 'networkidle' });
    await page.waitForSelector('#tripsToolsMount');
    await page.waitForSelector('#tripList .trip-row');

    assert.equal(await page.locator('#tripList .trip-row').count(), 3);
    const initialSummary = await page.locator('#tripsSummary').innerText();
    assert.match(initialSummary, /3 saved trips/);
    assert.match(initialSummary, /2 priced \(\$32–\$42 est\. total\)/);
    assert.match(initialSummary, /1 without estimate/);

    // Filter by keyword + ride type and verify native attachment links follow the filter.
    await page.fill('#tripsSearch', 'airport');
    await page.selectOption('#tripsTypeFilter', 'comfort');
    assert.equal(await page.locator('#tripList .trip-row').count(), 2);
    assert.match(await page.locator('#tripsSummary').innerText(), /Showing 2 of 3 saved trips/);

    const csvHref = await page.getAttribute('#tripsExportCsv', 'href');
    const jsonHref = await page.getAttribute('#tripsExportJson', 'href');
    assert.equal(csvHref, '/api/rides/history/export.csv?q=airport&rideType=comfort');
    assert.equal(jsonHref, '/api/rides/history/export.json?q=airport&rideType=comfort');

    const csvResp = await context.request.get(`${baseUrl}${csvHref}`);
    assert.equal(csvResp.status(), 200);
    assert.equal(csvResp.headers()['content-disposition'], 'attachment; filename="rides-trips.csv"');
    const csvText = await csvResp.text();
    assert.match(csvText, /'=CMD Home,Synthetic Airport,comfort,23\.00,30\.00/);
    assert.doesNotMatch(csvText, /Synthetic Grocery/);

    const jsonResp = await context.request.get(`${baseUrl}${jsonHref}`);
    assert.equal(jsonResp.status(), 200);
    assert.equal(jsonResp.headers()['content-disposition'], 'attachment; filename="rides-trips.json"');
    const jsonData = JSON.parse(await jsonResp.text());
    assert.equal(jsonData.summary.totalTrips, 2);
    assert.equal(jsonData.summary.pricedTrips, 1);
    assert.equal(jsonData.summary.unpricedTrips, 1);

    // Clear restores all 3 rows, and layout/touch targets meet >= 44px with zero overflow.
    await page.click('#tripsClearBtn');
    assert.equal(await page.locator('#tripList .trip-row').count(), 3);

    const metrics = await page.evaluate(() => {
      const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
      const sels = ['#tripsSearch', '#tripsTypeFilter', '#tripsExportCsv', '#tripsExportJson', '#tripList .trip-row .btn'];
      const boxes = sels.map((sel) => {
        const rect = document.querySelector(sel).getBoundingClientRect();
        return { sel, width: Math.round(rect.width), height: Math.round(rect.height) };
      });
      return { overflow, boxes };
    });
    assert.ok(metrics.overflow <= 1, `${vp.name}: unexpected horizontal overflow ${metrics.overflow}px`);
    for (const box of metrics.boxes) {
      assert.ok(box.height >= 44, `${vp.name}: ${box.sel} height ${box.height}px < 44px`);
      assert.ok(box.width >= 44, `${vp.name}: ${box.sel} width ${box.width}px < 44px`);
    }

    // Ride again switches back to the planner with the saved trip filled in.
    await page.locator('#tripList [data-ride-again]').first().click();
    assert.equal(await page.$eval('#tripsView', (el) => el.hidden), true);
    assert.equal(await page.inputValue('#dropoff'), 'Synthetic Airport');
    assert.deepEqual(errors, [], `${vp.name}: unexpected browser errors: ${errors.join('; ')}`);
  });
}
