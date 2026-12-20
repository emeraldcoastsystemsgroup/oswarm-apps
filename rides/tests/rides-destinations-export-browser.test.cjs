/**
 * -----------------------------------------------------------------------------
 * @module rides-destinations-export-browser.test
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
    pickup: '10 Harbor Way',
    dropoff: '=CMD Airport Terminal',
    ride_type: 'comfort',
    est_fare_low: '24.00',
    est_fare_high: '32.00',
    deep_link: 'https://m.uber.com/ul/?trip=secret-1',
    created_at: '2026-12-18T14:30:00.000Z',
  },
  {
    user_sub: 'rider-a',
    pickup: 'my location',
    dropoff: '=CMD Airport Terminal',
    ride_type: 'comfort',
    est_fare_low: '28.00',
    est_fare_high: '36.00',
    deep_link: 'https://m.uber.com/ul/?trip=secret-2',
    created_at: '2026-12-19T09:15:00.000Z',
  },
  {
    user_sub: 'rider-a',
    pickup: '10 Harbor Way',
    dropoff: '+North Market, Suite B',
    ride_type: 'uberx',
    est_fare_low: null,
    est_fare_high: null,
    deep_link: 'https://m.uber.com/ul/?trip=secret-3',
    created_at: '2026-12-17T11:00:00.000Z',
  },
  {
    user_sub: 'rider-b',
    pickup: 'Private Lane',
    dropoff: 'Other Rider Secret Destination',
    ride_type: 'black',
    est_fare_low: '50.00',
    est_fare_high: '65.00',
    deep_link: 'https://m.uber.com/ul/?trip=secret-other',
    created_at: '2026-12-19T10:00:00.000Z',
  },
];

const SAMPLE_PROFILE = {
  home_address: '999 Private Home Street',
  work_address: '777 Private Office Plaza',
  default_ride_type: 'comfort',
};

test('rides-export 1.6.1 unit: destinations summary, formula-safe CSV, address-free summary, full override headers', () => {
  for (const header of ['x-user-id', 'x-user-sub', 'x-tenant-id', 'x-forwarded-user', 'x-remote-user', 'x-auth-user']) {
    const err = exportLib.rejectClientOverrideHeaders({ headers: { [header]: 'spoofed' } }, undefined);
    assert.ok(err, `expected ${header} to be rejected`);
    assert.equal(err.error, 'identity_override_rejected');
  }
  assert.equal(exportLib.rejectClientOverrideHeaders({ headers: { 'x-forwarded-user': 'trusted' } }, 'service-sub'), null);

  const riderA = SAMPLE_TRIPS.filter((t) => t.user_sub === 'rider-a');
  const destinations = exportLib.summarizeDestinations(riderA);
  assert.equal(destinations.length, 2);
  assert.deepEqual(destinations[0], {
    dropoff: '=CMD Airport Terminal',
    tripCount: 2,
    mostUsedRideType: 'comfort',
    lastPlannedAt: '2026-12-19T09:15:00.000Z',
    pricedTrips: 2,
    avgEstFareLow: 26,
    avgEstFareHigh: 34,
  });
  assert.deepEqual(destinations[1], {
    dropoff: '+North Market, Suite B',
    tripCount: 1,
    mostUsedRideType: 'uberx',
    lastPlannedAt: '2026-12-17T11:00:00.000Z',
    pricedTrips: 0,
    avgEstFareLow: null,
    avgEstFareHigh: null,
  });

  const csv = exportLib.destinationsToCsv(destinations);
  const lines = csv.trimEnd().split('\r\n');
  assert.equal(lines[0], 'Destination,Trip Count,Most Used Ride Type,Last Planned At,Priced Trips,Avg Est Fare Low USD,Avg Est Fare High USD');
  assert.equal(lines[1], "'=CMD Airport Terminal,2,comfort,2026-12-19T09:15:00.000Z,2,26.00,34.00");
  assert.equal(lines[2], `"'${'+North Market, Suite B'}",1,uberx,2026-12-17T11:00:00.000Z,0,,`);

  const destJson = exportLib.buildDestinationsJsonExport(riderA, { q: '', rideType: '', limit: 100 }, '2026-12-19T12:00:00.000Z');
  assert.equal(destJson.schema, 'rides-destinations-export.v1');
  assert.equal(destJson.destinationCount, 2);
  assert.equal(JSON.stringify(destJson).includes('m.uber.com'), false);
  assert.equal(JSON.stringify(destJson).includes('rider-a'), false);

  const summary = exportLib.buildTripsSummaryPayload(riderA, { q: '', rideType: '', limit: 100 }, SAMPLE_PROFILE, '2026-12-19T12:00:00.000Z');
  assert.equal(summary.schema, 'rides-trips-summary.v1');
  assert.equal(summary.destinationCount, 2);
  assert.deepEqual(summary.savedPlaces, { hasHome: true, hasWork: true, defaultRideType: 'comfort' });
  const summaryText = JSON.stringify(summary);
  assert.equal(summaryText.includes('999 Private Home Street'), false);
  assert.equal(summaryText.includes('777 Private Office Plaza'), false);
  assert.equal(summaryText.includes('m.uber.com'), false);
});

test('compiled Rides 1.6.1 routes enforce auth, override headers, GET/HEAD headers, and owner isolation', async () => {
  const pool = fakePool(SAMPLE_PROFILE);
  pool.tables.requests.push(...SAMPLE_TRIPS);
  const { handlers } = loadRoutes({ pool });

  for (const route of ['/history/summary', '/destinations/export.csv', '/destinations/export.json']) {
    const anonRes = await call(handlers, 'get', route, anon({ headers: {} }));
    assert.equal(anonRes.statusCode, 401, `${route} must require auth`);

    for (const badHeader of ['x-forwarded-user', 'x-remote-user', 'x-auth-user']) {
      const spoof = await call(handlers, 'get', route, authed('rider-a', { headers: { [badHeader]: 'rider-b' } }));
      assert.equal(spoof.statusCode, 400, `${route} must reject ${badHeader}`);
      assert.equal(spoof.body.error, 'identity_override_rejected');
    }

    const badParam = await call(handlers, 'get', route, authed('rider-a', { query: { userSub: 'rider-b' }, headers: {} }));
    assert.equal(badParam.statusCode, 400);
    assert.equal(badParam.body.error, 'invalid_trips_filter');
  }

  const summaryGet = await call(handlers, 'get', '/history/summary', authed('rider-a', { query: {}, headers: {} }));
  assert.equal(summaryGet.statusCode, 200);
  assert.equal(summaryGet.headers['cache-control'], 'private, no-store');
  assert.equal(summaryGet.headers['x-content-type-options'], 'nosniff');
  assert.equal(Number(summaryGet.headers['content-length']), Buffer.byteLength(summaryGet.body, 'utf8'));
  const summaryParsed = JSON.parse(summaryGet.body);
  assert.equal(summaryParsed.schema, 'rides-trips-summary.v1');
  assert.equal(summaryParsed.destinationCount, 2);
  assert.deepEqual(summaryParsed.savedPlaces, { hasHome: true, hasWork: true, defaultRideType: 'comfort' });
  assert.equal(summaryGet.body.includes('Other Rider Secret Destination'), false);
  assert.equal(summaryGet.body.includes('999 Private Home Street'), false);

  const summaryHead = await call(handlers, 'head', '/history/summary', authed('rider-a', { query: {}, headers: {} }));
  assert.equal(summaryHead.statusCode, 200);
  assert.equal(summaryHead.headers['cache-control'], 'private, no-store');
  assert.equal(summaryHead.headers['x-content-type-options'], 'nosniff');
  assert.equal(summaryHead.body, undefined);
  assert.ok(Number(summaryHead.headers['content-length']) > 0);

  const destCsv = await call(handlers, 'get', '/destinations/export.csv', authed('rider-a', { query: { rideType: 'comfort' }, headers: {} }));
  assert.equal(destCsv.statusCode, 200);
  assert.equal(destCsv.headers['content-type'], 'text/csv; charset=utf-8');
  assert.equal(destCsv.headers['content-disposition'], 'attachment; filename="rides-destinations.csv"');
  assert.equal(destCsv.headers['cache-control'], 'private, no-store');
  assert.equal(destCsv.headers['x-content-type-options'], 'nosniff');
  assert.equal(Number(destCsv.headers['content-length']), Buffer.byteLength(destCsv.body, 'utf8'));
  assert.match(destCsv.body, /'=CMD Airport Terminal,2,comfort,2026-12-19T09:15:00\.000Z,2,26\.00,34\.00/);
  assert.doesNotMatch(destCsv.body, /North Market/);
  assert.doesNotMatch(destCsv.body, /Other Rider Secret Destination/);

  const destCsvHead = await call(handlers, 'head', '/destinations/export.csv', authed('rider-a', { query: { rideType: 'comfort' }, headers: {} }));
  assert.equal(destCsvHead.statusCode, 200);
  assert.equal(destCsvHead.headers['content-disposition'], 'attachment; filename="rides-destinations.csv"');
  assert.equal(destCsvHead.headers['content-length'], destCsv.headers['content-length']);
  assert.equal(destCsvHead.body, undefined);

  const destJson = await call(handlers, 'get', '/destinations/export.json', authed('rider-a', { query: {}, headers: {} }));
  assert.equal(destJson.statusCode, 200);
  assert.equal(destJson.headers['content-disposition'], 'attachment; filename="rides-destinations.json"');
  assert.equal(destJson.headers['cache-control'], 'private, no-store');
  assert.equal(Number(destJson.headers['content-length']), Buffer.byteLength(destJson.body, 'utf8'));
  const destJsonParsed = JSON.parse(destJson.body);
  assert.equal(destJsonParsed.schema, 'rides-destinations-export.v1');
  assert.equal(destJsonParsed.destinationCount, 2);
  assert.equal(destJson.body.includes('Other Rider Secret Destination'), false);
  assert.equal(destJson.body.includes('m.uber.com'), false);

  const histCsvHead = await call(handlers, 'head', '/history/export.csv', authed('rider-a', { query: {}, headers: {} }));
  assert.equal(histCsvHead.statusCode, 200);
  assert.equal(histCsvHead.headers['cache-control'], 'private, no-store');
  assert.equal(histCsvHead.body, undefined);
});

/** Start an in-process Express server mounting the real compiled Rides router. */
async function startRidesServer(express) {
  const pool = fakePool(SAMPLE_PROFILE);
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
  test(`${vp.name}: Rides frequent destination chips and native Destinations CSV/JSON exports work cleanly`, async (t) => {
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
    await page.route('https://*.tile.openstreetmap.org/**', (route) => route.fulfill({ status: 200, contentType: 'image/png', body: Buffer.alloc(0) }));
    const errors = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`); });

    await page.goto(`${baseUrl}/api/rides/app?view=history`, { waitUntil: 'networkidle' });
    await page.waitForSelector('#tripsDestinations .trips-dest-chip');

    const chips = page.locator('#tripsDestinations .trips-dest-chip');
    assert.equal(await chips.count(), 2);
    assert.equal(await chips.nth(0).innerText(), '=CMD Airport Terminal (2)');
    assert.equal(await chips.nth(1).innerText(), '+North Market, Suite B (1)');

    // Click first chip -> filters list and syncs native Destinations export links.
    await chips.nth(0).click();
    assert.equal(await chips.nth(0).getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('#tripList .trip-row').count(), 2);

    const destCsvHref = await page.getAttribute('#tripsDestinationsCsv', 'href');
    const destJsonHref = await page.getAttribute('#tripsDestinationsJson', 'href');
    assert.equal(destCsvHref, '/api/rides/destinations/export.csv?q=%3DCMD+Airport+Terminal');
    assert.equal(destJsonHref, '/api/rides/destinations/export.json?q=%3DCMD+Airport+Terminal');

    const csvResp = await context.request.get(`${baseUrl}${destCsvHref}`);
    assert.equal(csvResp.status(), 200);
    assert.equal(csvResp.headers()['content-disposition'], 'attachment; filename="rides-destinations.csv"');
    assert.equal(csvResp.headers()['cache-control'], 'private, no-store');
    assert.equal(csvResp.headers()['x-content-type-options'], 'nosniff');
    const csvText = await csvResp.text();
    assert.equal(Number(csvResp.headers()['content-length']), Buffer.byteLength(csvText, 'utf8'));
    assert.match(csvText, /'=CMD Airport Terminal,2,comfort,2026-12-19T09:15:00\.000Z,2,26\.00,34\.00/);
    assert.doesNotMatch(csvText, /North Market/);

    const csvHeadResp = await context.request.head(`${baseUrl}${destCsvHref}`);
    assert.equal(csvHeadResp.status(), 200);
    assert.equal(csvHeadResp.headers()['content-length'], csvResp.headers()['content-length']);
    assert.equal(await csvHeadResp.text(), '');

    const jsonResp = await context.request.get(`${baseUrl}${destJsonHref}`);
    assert.equal(jsonResp.status(), 200);
    assert.equal(jsonResp.headers()['content-disposition'], 'attachment; filename="rides-destinations.json"');
    assert.equal(jsonResp.headers()['cache-control'], 'private, no-store');
    const jsonData = JSON.parse(await jsonResp.text());
    assert.equal(jsonData.destinationCount, 1);
    assert.equal(jsonData.destinations[0].tripCount, 2);

    const summaryResp = await context.request.get(`${baseUrl}/api/rides/history/summary`);
    assert.equal(summaryResp.status(), 200);
    assert.equal(summaryResp.headers()['cache-control'], 'private, no-store');
    const summaryText = await summaryResp.text();
    assert.equal(summaryText.includes('999 Private Home Street'), false);

    // Click active chip again -> toggles off and restores all 3 rows.
    await chips.nth(0).click();
    assert.equal(await chips.nth(0).getAttribute('aria-pressed'), 'false');
    assert.equal(await page.locator('#tripList .trip-row').count(), 3);

    const metrics = await page.evaluate(() => {
      const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
      const nodes = [
        ...document.querySelectorAll('#tripsSearch, #tripsTypeFilter, #tripsExportCsv, #tripsExportJson, #tripsDestinationsCsv, #tripsDestinationsJson, #tripsDestinations .trips-dest-chip, #tripList .trip-row .btn'),
      ];
      const boxes = nodes.map((el) => {
        const rect = el.getBoundingClientRect();
        return { id: el.id || el.className, width: Math.round(rect.width), height: Math.round(rect.height) };
      });
      return { overflow, boxes };
    });
    assert.ok(metrics.overflow <= 1, `${vp.name}: unexpected horizontal overflow ${metrics.overflow}px`);
    for (const box of metrics.boxes) {
      assert.ok(box.height >= 44, `${vp.name}: ${box.id} height ${box.height}px < 44px`);
      assert.ok(box.width >= 44, `${vp.name}: ${box.id} width ${box.width}px < 44px`);
    }
    assert.deepEqual(errors, [], `${vp.name}: unexpected browser errors: ${errors.join('; ')}`);
  });
}
