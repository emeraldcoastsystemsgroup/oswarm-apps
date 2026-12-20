'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const Module = require('node:module');
const path = require('node:path');

const PKG = path.resolve(__dirname, '..');
const TOOLCHAIN = process.env.STORE_CI_TOOLCHAIN || path.join(PKG, '..', 'scripts', 'toolchain', 'node_modules');
const express = require(path.join(TOOLCHAIN, 'express'));
const mod = require(path.join(PKG, 'routes', 'vehicle-portfolio-export.js'));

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

test('parseVehicleExportFilters and parseRunExportFilters validate inputs strictly', () => {
  assert.deepEqual(mod.parseVehicleExportFilters({ stage: 'SIZED', q: ' Explorer ' }), {
    ok: true, filters: { stage: 'sized', q: 'Explorer' },
  });
  assert.equal(mod.parseVehicleExportFilters({ stage: 'bogus' }).ok, false);
  assert.equal(mod.parseVehicleExportFilters({ q: 'x'.repeat(121) }).ok, false);

  assert.deepEqual(mod.parseRunExportFilters({ medium: 'Air', q: 'embodied' }), {
    ok: true, filters: { medium: 'air', q: 'embodied' },
  });
  assert.equal(mod.parseRunExportFilters({ medium: 'mercury' }).ok, false);
  assert.equal(mod.parseRunExportFilters({ q: 'y'.repeat(121) }).ok, false);
});

test('csvCell, vehiclePortfolioToCsv, and vehicleRunsToCsv neutralize formula prefixes and format RFC-4180 CSV', () => {
  assert.equal(mod.csvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(mod.csvCell('  +CMD()'), "'  +CMD()");
  assert.equal(mod.csvCell('-1+2'), "'-1+2");
  assert.equal(mod.csvCell('@evil'), "'@evil");
  assert.equal(mod.csvCell('a,"b"\nc'), '"a,""b"" c"');

  const portfolioCsv = mod.vehiclePortfolioToCsv([
    {
      vehicleId: 'v-1', name: '=Formula Explorer', kind: 'wave-explorer', stage: 'sized',
      stopAngleDeg: 20, tetherLengthM: 2, displayableRuns: 2, withheldRuns: 1,
      openLimits: 4, openBlockingLimits: 2, createdAt: '2026-12-19T00:00:00Z', updatedAt: '2026-12-19T01:00:00Z',
    },
  ]);
  const pLines = portfolioCsv.trim().split('\r\n');
  assert.equal(pLines.length, 2);
  assert.match(pLines[0], /^vehicle_id,name,kind,stage,stop_angle_deg,tether_length_m,displayable_runs,withheld_runs,open_limits,created_at,updated_at$/);
  assert.match(pLines[1], /^v-1,'=Formula Explorer,wave-explorer,sized,20\.0,2\.000,2,1,4,/);

  const runsCsv = mod.vehicleRunsToCsv([
    {
      sequence: 1, runId: 'r-1', mediumId: 'seawater', plant: '+wave-plant',
      vectorFingerprint: 'abc123', enginePackage: 'ocean-lab', engineVersion: '1.4.3',
      routesBuildHash: 'f'.repeat(64), resultSummary: '1420 km/year, 0.31 kn', createdAt: '2026-12-19T00:00:00Z',
    },
  ]);
  const rLines = runsCsv.trim().split('\r\n');
  assert.equal(rLines.length, 2);
  assert.match(rLines[1], /^1,r-1,seawater,'\+wave-plant,abc123,ocean-lab,1\.4\.3,/);
});

test('formatRunResultSummary formats wave evaluation and hull drop summaries', () => {
  assert.equal(mod.formatRunResultSummary({ figures: { kmPerYear: 1420.4, meanKnots: 0.312 } }), '1420 km/year, 0.31 kn');
  assert.equal(mod.formatRunResultSummary({ fall: { dropHeightM: 1.25, fallTimeS: 0.505, gMagnitudeMps2: 9.81 } }), 'fell 1.25 m in 0.505 s at 9.81 m/s^2');
  assert.equal(mod.formatRunResultSummary({}), 'recorded');
});

test('compiled vehicle routes enforce auth, owner isolation, ADR-160 D5 run withholding, HEAD parity, and CSV exports', async () => {
  const { vehicle, wave, routes } = loadVehicleModules();
  const seed = vehicle.explorerSeed();
  const vSized = '11111111-1111-4111-8111-111111111111';
  const vConcept = '33333333-3333-4333-8333-333333333333';
  const evalSeawater = vehicle.evaluateExplorer(seed.designVector, wave.mediumById('seawater'));

  const vehicles = [
    {
      vehicle_id: vSized, owner_sub: 'alice', kind: 'wave-explorer', name: '=Explorer Alpha',
      design_vector: seed.designVector, provenance: seed.provenance,
      created_at: '2026-12-19T00:00:00Z', updated_at: '2026-12-19T01:00:00Z',
    },
    {
      vehicle_id: vConcept, owner_sub: 'alice', kind: 'wave-explorer', name: 'Draft Hull',
      design_vector: seed.designVector, provenance: seed.provenance,
      created_at: '2026-12-19T00:00:00Z', updated_at: '2026-12-19T00:30:00Z',
    },
  ];
  const runsByVehicle = {
    [vSized]: [
      {
        run_id: '22222222-2222-4222-8222-222222222221', vehicle_id: vSized, owner_sub: 'alice',
        sequence: 1, medium_id: 'seawater', plant: vehicle.EVALUATION_PLANT,
        vector_fingerprint: vehicle.designVectorFingerprint(seed.designVector),
        engine_fingerprints: { package: 'ocean-lab', packageVersion: '1.4.3', routesBuildHash: 'a'.repeat(64) },
        result: { figures: evalSeawater.figures },
        created_at: '2026-12-19T00:10:00Z',
      },
      {
        run_id: '22222222-2222-4222-8222-222222222222', vehicle_id: vSized, owner_sub: 'alice',
        sequence: 2, medium_id: 'air', plant: 'embodied-hull-drop',
        vector_fingerprint: vehicle.designVectorFingerprint(seed.designVector),
        engine_fingerprints: { package: 'embodied', packageVersion: '0.20.19', routesBuildHash: 'b'.repeat(64) },
        result: { fall: { dropHeightM: 1.5, fallTimeS: 0.553, gMagnitudeMps2: 9.81 } },
        created_at: '2026-12-19T00:20:00Z',
      },
      {
        run_id: '22222222-2222-4222-8222-222222222223', vehicle_id: vSized, owner_sub: 'alice',
        sequence: 3, medium_id: 'air', plant: 'unfingerprinted-test',
        vector_fingerprint: vehicle.designVectorFingerprint(seed.designVector),
        engine_fingerprints: {},
        result: { fall: { dropHeightM: 2.0, fallTimeS: 0.638, gMagnitudeMps2: 9.81 } },
        created_at: '2026-12-19T00:30:00Z',
      },
    ],
    [vConcept]: [],
  };

  const pool = {
    async query(sql, params) {
      if (sql.includes('FROM ocean_lab_vehicle ') && sql.includes('vehicle_id = $2')) {
        return { rows: vehicles.filter((v) => v.owner_sub === params[0] && v.vehicle_id === params[1]) };
      }
      if (sql.includes('FROM ocean_lab_vehicle ')) {
        return { rows: vehicles.filter((v) => v.owner_sub === params[0]) };
      }
      if (sql.includes('FROM ocean_lab_vehicle_run')) {
        return { rows: (runsByVehicle[params[1]] || []).filter((r) => r.owner_sub === params[0]) };
      }
      if (sql.includes('FROM ocean_lab_vehicle_limit')) return { rows: [] };
      return { rows: [] };
    },
  };

  const app = express();
  app.use((req, _res, next) => {
    if (req.headers['x-test-sub']) req.oshalCallerSub = String(req.headers['x-test-sub']);
    next();
  });
  app.use('/api/ocean-lab/vehicles', routes.createVehicleRoutes({ pool, packageDir: PKG }));
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;

  try {
    // Unauthenticated callers fail closed with 401
    assert.equal((await fetch(`${base}/api/ocean-lab/vehicles/summary`)).status, 401);
    assert.equal((await fetch(`${base}/api/ocean-lab/vehicles/export.csv`)).status, 401);
    assert.equal((await fetch(`${base}/api/ocean-lab/vehicles/${vSized}/runs/export.csv`)).status, 401);

    // UI module serves cleanly
    const modResp = await fetch(`${base}/api/ocean-lab/vehicles/portfolio-export.mjs`);
    assert.equal(modResp.status, 200);
    assert.equal(modResp.headers.get('cache-control'), 'no-store');
    assert.equal(modResp.headers.get('x-content-type-options'), 'nosniff');
    assert.match(await modResp.text(), /export function mountExplorerPortfolioExport/);

    // Invalid filter returns 400
    const badStage = await fetch(`${base}/api/ocean-lab/vehicles/summary?stage=invalid`, { headers: { 'x-test-sub': 'alice' } });
    assert.equal(badStage.status, 400);

    // Alice portfolio summary & HEAD parity
    const sumResp = await fetch(`${base}/api/ocean-lab/vehicles/summary`, { headers: { 'x-test-sub': 'alice' } });
    assert.equal(sumResp.status, 200);
    assert.equal(sumResp.headers.get('cache-control'), 'no-store');
    const summary = await sumResp.json();
    assert.equal(summary.total, 2);
    assert.equal(summary.sizedCount, 1);
    assert.equal(summary.byStage.sized, 1);
    assert.equal(summary.byStage.concept, 1);
    assert.equal(summary.totalDisplayableRuns, 2);

    const headSum = await fetch(`${base}/api/ocean-lab/vehicles/summary`, { method: 'HEAD', headers: { 'x-test-sub': 'alice' } });
    assert.equal(headSum.status, 200);

    // Portfolio CSV with stage filter and formula neutralization
    const csvResp = await fetch(`${base}/api/ocean-lab/vehicles/export.csv?stage=sized`, { headers: { 'x-test-sub': 'alice' } });
    assert.equal(csvResp.status, 200);
    assert.equal(csvResp.headers.get('content-disposition'), 'attachment; filename="ocean-lab-vehicles.csv"');
    assert.equal(csvResp.headers.get('cache-control'), 'no-store');
    assert.equal(csvResp.headers.get('x-content-type-options'), 'nosniff');
    const csvText = await csvResp.text();
    const lines = csvText.trim().split('\r\n');
    assert.equal(lines.length, 2);
    assert.match(lines[1], /,'=Explorer Alpha,wave-explorer,sized,/);
    assert.match(lines[1], /,2,1,/); // 2 displayable, 1 withheld

    // Runs CSV enforces ADR-160 D5 (withheld run #3 excluded, counted in header)
    const runsResp = await fetch(`${base}/api/ocean-lab/vehicles/${vSized}/runs/export.csv`, { headers: { 'x-test-sub': 'alice' } });
    assert.equal(runsResp.status, 200);
    assert.equal(runsResp.headers.get('content-disposition'), 'attachment; filename="ocean-lab-runs.csv"');
    assert.equal(runsResp.headers.get('x-ocean-lab-withheld-runs'), '1');
    const runsText = await runsResp.text();
    assert.equal(runsText.trim().split('\r\n').length, 3);
    assert.doesNotMatch(runsText, /unfingerprinted-test/);

    // Runs CSV medium filter & HEAD parity
    const airResp = await fetch(`${base}/api/ocean-lab/vehicles/${vSized}/runs/export.csv?medium=air`, { headers: { 'x-test-sub': 'alice' } });
    assert.equal(airResp.status, 200);
    const airText = await airResp.text();
    assert.equal(airText.trim().split('\r\n').length, 2);
    assert.match(airText, /2,22222222-2222-4222-8222-222222222222,air,embodied-hull-drop/);

    const headRuns = await fetch(`${base}/api/ocean-lab/vehicles/${vSized}/runs/export.csv?medium=air`, { method: 'HEAD', headers: { 'x-test-sub': 'alice' } });
    assert.equal(headRuns.status, 200);
    assert.equal(headRuns.headers.get('content-disposition'), 'attachment; filename="ocean-lab-runs.csv"');

    // Cross-tenant isolation: Bob sees zero vehicles and 404 on Alice's vehicle runs
    const bobSum = await (await fetch(`${base}/api/ocean-lab/vehicles/summary`, { headers: { 'x-test-sub': 'bob' } })).json();
    assert.equal(bobSum.total, 0);
    const bobRuns = await fetch(`${base}/api/ocean-lab/vehicles/${vSized}/runs/export.csv`, { headers: { 'x-test-sub': 'bob' } });
    assert.equal(bobRuns.status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
