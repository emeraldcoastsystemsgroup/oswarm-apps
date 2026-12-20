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
    };
  } finally {
    Module._load = orig;
  }
}

async function startFixture() {
  const { vehicle, wave, routes } = loadVehicleModules();
  const seed = vehicle.explorerSeed();
  const vid = '11111111-1111-4111-8111-111111111111';
  const evalSeawater = vehicle.evaluateExplorer(seed.designVector, wave.mediumById('seawater'));
  const vehicleRow = {
    vehicle_id: vid, owner_sub: 'alice', kind: 'wave-explorer',
    name: '=Explorer <img src=x onerror=window.__xss=1>',
    design_vector: seed.designVector, provenance: seed.provenance,
    created_at: '2026-12-19T00:00:00Z', updated_at: '2026-12-19T01:00:00Z',
  };
  const seawaterFp = {
    package: 'ocean-lab', packageVersion: '1.4.3', routesBuildHash: 'a'.repeat(64),
    engine: { id: 'wave-propulsion', version: '1.0.0' },
  };
  const runRows = [
    {
      run_id: '22222222-2222-4222-8222-222222222221', vehicle_id: vid, owner_sub: 'alice',
      sequence: 1, medium_id: 'seawater', plant: vehicle.EVALUATION_PLANT,
      vector_fingerprint: vehicle.designVectorFingerprint(seed.designVector),
      engine_fingerprints: seawaterFp,
      result: { schema: vehicle.RUN_RESULT_SCHEMA, ...evalSeawater, engine: seawaterFp },
      created_at: '2026-12-19T00:10:00Z',
    },
    {
      run_id: '22222222-2222-4222-8222-222222222222', vehicle_id: vid, owner_sub: 'alice',
      sequence: 2, medium_id: 'air', plant: '+embodied-hull-drop',
      vector_fingerprint: vehicle.designVectorFingerprint(seed.designVector),
      engine_fingerprints: { package: 'embodied', packageVersion: '0.20.19', routesBuildHash: 'b'.repeat(64) },
      result: { fall: { dropHeightM: 1.5, fallTimeS: 0.553, gMagnitudeMps2: 9.81 } },
      created_at: '2026-12-19T00:20:00Z',
    },
    {
      run_id: '22222222-2222-4222-8222-222222222223', vehicle_id: vid, owner_sub: 'alice',
      sequence: 3, medium_id: 'air', plant: 'unfingerprinted-withheld',
      vector_fingerprint: vehicle.designVectorFingerprint(seed.designVector),
      engine_fingerprints: {},
      result: { fall: { dropHeightM: 2.0, fallTimeS: 0.638, gMagnitudeMps2: 9.81 } },
      created_at: '2026-12-19T00:30:00Z',
    },
  ];
  const pool = {
    async query(sql, params) {
      if (sql.includes('FROM ocean_lab_vehicle ') && sql.includes('vehicle_id = $2')) {
        return { rows: params[0] === 'alice' && params[1] === vid ? [vehicleRow] : [] };
      }
      if (sql.includes('FROM ocean_lab_vehicle ')) return { rows: params[0] === 'alice' ? [vehicleRow] : [] };
      if (sql.includes('FROM ocean_lab_vehicle_run')) return { rows: params[0] === 'alice' ? runRows : [] };
      if (sql.includes('FROM ocean_lab_vehicle_limit')) return { rows: [] };
      return { rows: [] };
    },
  };

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.oshalCallerSub = 'alice'; next(); });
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
  return {
    vid,
    base: `http://127.0.0.1:${server.address().port}`,
    close: async () => { await new Promise((resolve) => server.close(resolve)); },
  };
}

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

for (const [label, viewport, isMobile] of [
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
  ['phone 412x915', { width: 412, height: 915 }, true],
]) {
  test(`${label}: Explorer runs filter, summary, and native CSV exports work with zero errors`, { timeout: 60000 }, async (t) => {
    const fixture = await startFixture();
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    t.after(async () => { await context.close(); await fixture.close(); });

    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

    await page.goto(`${fixture.base}/api/ocean-lab/explorer`, { waitUntil: 'load' });
    await page.locator('#oceanRunsExportBar').waitFor({ state: 'visible' });

    assert.equal(await page.evaluate(() => Boolean(window.__xss)), false, 'XSS payload must stay inert');
    assert.match(await page.locator('#oceanRunsSummary').textContent(), /2 displayable runs · 1 seawater · 1 air · 1 withheld/);
    assert.equal(await page.locator('#runs tbody tr[data-run]:visible').count(), 2);

    await page.selectOption('#oceanRunsMediumFilter', 'air');
    assert.equal(await page.locator('#runs tbody tr[data-run]:visible').count(), 1);
    assert.match(await page.locator('#oceanRunsSummary').textContent(), /Showing 1 of 2 displayable runs/);

    await page.fill('#oceanRunsSearch', 'embodied');
    const runsHref = await page.locator('#oceanExportRunsCsv').getAttribute('href');
    assert.equal(runsHref, `/api/ocean-lab/vehicles/${fixture.vid}/runs/export.csv?medium=air&q=embodied`);

    const runsCsvResp = await page.request.get(`${fixture.base}${runsHref}`);
    assert.equal(runsCsvResp.status(), 200);
    assert.equal(runsCsvResp.headers()['content-disposition'], 'attachment; filename="ocean-lab-runs.csv"');
    assert.equal(runsCsvResp.headers()['x-ocean-lab-withheld-runs'], '1');
    const runsCsv = await runsCsvResp.text();
    assert.equal(runsCsv.trim().split('\r\n').length, 2);
    assert.match(runsCsv, /,'\+embodied-hull-drop,/);
    assert.doesNotMatch(runsCsv, /unfingerprinted-withheld/);

    const portfolioHref = await page.locator('#oceanExportVehiclesCsv').getAttribute('href');
    assert.equal(portfolioHref, '/api/ocean-lab/vehicles/export.csv');
    const portfolioResp = await page.request.get(`${fixture.base}${portfolioHref}`);
    assert.equal(portfolioResp.status(), 200);
    assert.equal(portfolioResp.headers()['content-disposition'], 'attachment; filename="ocean-lab-vehicles.csv"');
    assert.match(await portfolioResp.text(), /,'=Explorer <img src=x onerror=window\.__xss=1>,wave-explorer,sized,/);

    const metrics = await page.evaluate((checkMobile) => {
      const overflow = document.documentElement.scrollWidth - window.innerWidth;
      const bar = document.getElementById('oceanRunsExportBar');
      const controls = Array.from(bar.querySelectorAll('input, select, a'));
      const tooSmall = checkMobile
        ? controls.filter((c) => c.getBoundingClientRect().height < 43.5).map((c) => c.id)
        : [];
      const tinyFont = checkMobile
        ? Array.from(bar.querySelectorAll('input, select')).filter((c) => parseFloat(getComputedStyle(c).fontSize) < 16).map((c) => c.id)
        : [];
      return { overflow, tooSmall, tinyFont };
    }, isMobile);

    assert.ok(metrics.overflow <= 1, `${label}: horizontal overflow ${metrics.overflow}px`);
    assert.deepEqual(metrics.tooSmall, [], `${label}: phone controls below 44px`);
    assert.deepEqual(metrics.tinyFont, [], `${label}: mobile input font < 16px`);
    assert.deepEqual(errors, [], `${label}: unexpected console/page errors`);
  });
}
