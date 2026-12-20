'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const Module = require('node:module');
const path = require('node:path');
const { after, before, test } = require('node:test');

const PKG = path.resolve(__dirname, '..');
const TOOLS_DIR = path.join(PKG, 'tools');
const TOOLCHAIN = process.env.STORE_CI_TOOLCHAIN || path.join(PKG, '..', 'scripts', 'toolchain', 'node_modules');
const express = require(path.join(TOOLCHAIN, 'express'));
const { chromium } = require(path.join(TOOLCHAIN, 'playwright'));

function loadVehicleModules() {
  const orig = Module._load;
  Module._load = function patched(req, parent, isMain) {
    if (req === '@/shared/logger') return { createChildLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) };
    if (req === 'express') return express;
    return orig.call(this, req, parent, isMain);
  };
  try {
    return {
      vehicle: require(path.join(PKG, 'routes', 'engine', 'vehicle', 'index.js')),
      wave: require(path.join(PKG, 'routes', 'engine', 'wave', 'index.js')),
      routes: require(path.join(PKG, 'routes', 'vehicle-routes.js')),
      exp: require(path.join(PKG, 'routes', 'vehicle-portfolio-export.js')),
    };
  } finally {
    Module._load = orig;
  }
}

function buildFixturePool(vehicle, wave) {
  const seed = vehicle.explorerSeed();
  const vid = '11111111-1111-4111-8111-111111111111';
  const evalSeawater = vehicle.evaluateExplorer(seed.designVector, wave.mediumById('seawater'));
  const vehicleRow = {
    vehicle_id: vid, owner_sub: 'alice', kind: 'wave-explorer',
    name: 'Explorer Bearer tok999 token=xyz123',
    design_vector: seed.designVector, provenance: seed.provenance,
    created_at: '2026-12-19T00:00:00Z', updated_at: '2026-12-19T01:00:00Z',
  };
  const seawaterFp = { package: 'ocean-lab', packageVersion: '1.4.4', routesBuildHash: 'a'.repeat(64), engine: { id: 'wave-propulsion', version: '1.0.0' } };
  const fpVec = vehicle.designVectorFingerprint(seed.designVector);
  const runRows = [
    { run_id: '22222222-2222-4222-8222-222222222221', vehicle_id: vid, owner_sub: 'alice', sequence: 1, medium_id: 'seawater', plant: vehicle.EVALUATION_PLANT, vector_fingerprint: fpVec, engine_fingerprints: seawaterFp, result: { schema: vehicle.RUN_RESULT_SCHEMA, ...evalSeawater, engine: seawaterFp }, created_at: '2026-12-19T00:10:00Z' },
    { run_id: '22222222-2222-4222-8222-222222222222', vehicle_id: vid, owner_sub: 'alice', sequence: 2, medium_id: 'air', plant: 'embodied-hull-drop Bearer tok777', vector_fingerprint: fpVec, engine_fingerprints: { package: 'embodied', packageVersion: '0.20.19', routesBuildHash: 'b'.repeat(64) }, result: { fall: { dropHeightM: 1.5, fallTimeS: 0.553, gMagnitudeMps2: 9.81 } }, created_at: '2026-12-19T00:20:00Z' },
    { run_id: '22222222-2222-4222-8222-222222222223', vehicle_id: vid, owner_sub: 'alice', sequence: 3, medium_id: 'air', plant: 'withheld-secret-run', vector_fingerprint: fpVec, engine_fingerprints: {}, result: { fall: { dropHeightM: 2.0, fallTimeS: 0.638, gMagnitudeMps2: 9.81 } }, created_at: '2026-12-19T00:30:00Z' },
  ];
  return {
    vid,
    pool: {
      async query(sql, params) {
        if (sql.includes('FROM ocean_lab_vehicle ') && sql.includes('vehicle_id = $2')) return { rows: params[0] === 'alice' && params[1] === vid ? [vehicleRow] : [] };
        if (sql.includes('FROM ocean_lab_vehicle ')) return { rows: params[0] === 'alice' ? [vehicleRow] : [] };
        if (sql.includes('FROM ocean_lab_vehicle_run')) return { rows: params[0] === 'alice' ? runRows : [] };
        return { rows: [] };
      },
    },
  };
}

async function startFixture() {
  const { vehicle, wave, routes, exp } = loadVehicleModules();
  const { vid, pool } = buildFixturePool(vehicle, wave);
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    if (req.headers['x-test-sub'] !== 'none') req.oshalCallerSub = String(req.headers['x-test-sub'] || 'alice');
    next();
  });
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  app.get('/api/ocean-lab/explorer', (_req, res) => res.type('html').send(fs.readFileSync(path.join(TOOLS_DIR, 'explorer.html'), 'utf8')));
  app.get('/api/ocean-lab/assets/:file', (req, res) => res.type('application/javascript').send(fs.readFileSync(path.join(TOOLS_DIR, path.basename(req.params.file)), 'utf8')));
  app.get('/shared/ui/js/document-handoff.js', (_req, res) => res.type('application/javascript').send('export function registerDocumentSession(){}\n'));
  app.use('/api/ocean-lab/vehicles', routes.createVehicleRoutes({ pool, packageDir: PKG }));
  app.use((req, res) => {
    if (req.path.endsWith('.css')) return res.type('text/css').send('');
    if (req.path.endsWith('.js')) return res.type('application/javascript').send('');
    return res.status(200).json({});
  });

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { vid, exp, base: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((r) => server.close(r)) };
}

let fx;
let browser;
before(async () => {
  fx = await startFixture();
  browser = await chromium.launch({ headless: true });
});
after(async () => {
  await browser?.close();
  await fx?.close();
});

test('vehicle-portfolio-export 1.4.4 unit: strict filters, override guard, and secret scrubbing', () => {
  assert.equal(fx.exp.parseStrictVehicleExportFilters({ owner: 'bob' }).ok, false);
  assert.equal(fx.exp.parseStrictRunExportFilters({ owner: 'bob' }).ok, false);
  assert.equal(fx.exp.hasOverrideHeader({ headers: { 'x-oshal-owner': 'bob' } }), true);
  const scrubbed = fx.exp.scrubOceanText('Explorer Bearer tok999 api_key=abc123');
  assert.equal(scrubbed.includes('tok999'), false);
  assert.equal(scrubbed.includes('abc123'), false);
});

test('GET and HEAD JSON exports enforce auth, override guards, ADR-160 D5 withholding, and scrubbing', async () => {
  const { base, vid } = fx;
  assert.equal((await fetch(`${base}/api/ocean-lab/vehicles/export.json`, { headers: { 'x-test-sub': 'none' } })).status, 401);
  assert.equal((await fetch(`${base}/api/ocean-lab/vehicles/export.json`, { headers: { 'x-oshal-owner': 'bob' } })).status, 400);
  assert.equal((await fetch(`${base}/api/ocean-lab/vehicles/export.json?owner=bob`)).status, 400);
  assert.equal((await fetch(`${base}/api/ocean-lab/vehicles/${vid}/runs/export.json`, { headers: { 'x-test-sub': 'bob' } })).status, 404);

  const headPort = await fetch(`${base}/api/ocean-lab/vehicles/export.json`, { method: 'HEAD' });
  assert.equal(headPort.status, 200);
  assert.equal(headPort.headers.get('content-disposition'), 'attachment; filename="ocean-lab-vehicles.json"');
  assert.equal(headPort.headers.get('cache-control'), 'private, no-store');
  assert.equal(headPort.headers.get('x-content-type-options'), 'nosniff');

  const portJson = await (await fetch(`${base}/api/ocean-lab/vehicles/export.json`)).json();
  assert.equal(portJson.summary.total, 1);
  assert.equal(JSON.stringify(portJson).includes('tok999'), false);
  assert.equal(JSON.stringify(portJson).includes('xyz123'), false);

  const runsRes = await fetch(`${base}/api/ocean-lab/vehicles/${vid}/runs/export.json`);
  assert.equal(runsRes.status, 200);
  assert.equal(runsRes.headers.get('x-ocean-lab-withheld-runs'), '1');
  assert.equal(runsRes.headers.get('content-disposition'), 'attachment; filename="ocean-lab-runs.json"');
  const runsJson = await runsRes.json();
  assert.equal(runsJson.displayableCount, 2);
  assert.equal(runsJson.withheldCount, 1);
  assert.equal(JSON.stringify(runsJson).includes('withheld-secret-run'), false);
  assert.equal(JSON.stringify(runsJson).includes('tok777'), false);
});

async function verifyViewport(viewport, isMobile, label) {
  const ctx = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

  await page.goto(`${fx.base}/api/ocean-lab/explorer`, { waitUntil: 'networkidle' });
  await page.locator('#oceanRunsMediumChips button').first().waitFor({ state: 'visible' });

  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('skip-link')), true, `${label}: skip-link focus`);

  await page.click('#oceanRunsMediumChips button[data-run-medium="seawater"]');
  assert.equal(await page.locator('#oceanRunsMediumFilter').inputValue(), 'seawater');
  assert.equal(await page.locator('#runs tbody tr[data-run]:not([hidden])').count(), 1);
  const href = await page.getAttribute('#oceanExportRunsJson', 'href');
  assert.equal(href, `/api/ocean-lab/vehicles/${fx.vid}/runs/export.json?medium=seawater`);

  const dl = await ctx.request.get(`${fx.base}${href}`);
  assert.equal(dl.status(), 200);
  const body = await dl.json();
  assert.equal(body.displayableCount, 1);
  assert.equal(body.runs[0].mediumId, 'seawater');

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 1, `${label}: overflow ${overflow}px`);
  if (isMobile) {
    for (const sel of ['#oceanRunsMediumChips button[data-run-medium="seawater"]', '#oceanExportRunsJson', '#oceanExportVehiclesJson']) {
      const box = await page.locator(sel).boundingBox();
      assert.ok(box && box.height >= 44, `${label}: ${sel} height ${box?.height} < 44px`);
    }
  }
  assert.deepEqual(errors, [], `${label}: browser errors: ${errors.join('; ')}`);
  await ctx.close();
}

test('1440x900 and 412x915: Explorer medium chips, JSON exports, and skip-link work cleanly', async () => {
  await verifyViewport({ width: 1440, height: 900 }, false, 'desktop');
  await verifyViewport({ width: 412, height: 915 }, true, 'phone');
});
