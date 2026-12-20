'use strict';

const assert = require('node:assert/strict');
const http = require('node:http');
const Module = require('node:module');
const path = require('node:path');
const test = require('node:test');

const PKG = path.resolve(__dirname, '..');
const TOOLCHAIN = process.env.STORE_CI_TOOLCHAIN || path.join(PKG, '..', 'scripts', 'toolchain', 'node_modules');
const express = require(path.join(TOOLCHAIN, 'express'));

function loadVehicleLib() {
  const orig = Module._load;
  Module._load = function patched(req, parent, isMain) {
    if (req === '@/shared/logger') return { createChildLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) };
    if (req === 'express') return express;
    return orig.call(this, req, parent, isMain);
  };
  try {
    return {
      vehicle: require(path.join(PKG, 'routes/engine/vehicle/index.js')),
      wave: require(path.join(PKG, 'routes/engine/wave/index.js')),
      routes: require(path.join(PKG, 'routes/vehicle-routes.js')),
    };
  } finally {
    Module._load = orig;
  }
}

const EXAMPLE_MASS_G = {
  'solar-panel': 180, 'electronics-enclosure': 140, gnss: 45, 'satellite-modem': 110, 'nav-light': 35,
  umbilical: 120, 'potted-termination': 25, 'wing-hinge': 15, 'rudder-actuator': 60,
  'spindle-generator': 160, battery: 420, 'flight-computer': 85, imu: 18, 'depth-sensor': 32, consumables: 55,
};
const EXAMPLE_CARRIER = {
  battery: 'float', 'flight-computer': 'float', imu: 'sub', 'depth-sensor': 'sub', consumables: 'float',
};

test('evaluateMeasuredDisplacement validates overrides fail-closed, never mutates committed catalog, and computes green/red seawater budgets', () => {
  const { vehicle, wave } = loadVehicleLib();
  const seed = vehicle.explorerSeed().designVector;
  const evalSeawater = vehicle.evaluateExplorer(seed, wave.mediumById('seawater'));
  const sizedRun = {
    sequence: 1,
    mediumId: 'seawater',
    plant: vehicle.EVALUATION_PLANT,
    vectorFingerprint: vehicle.designVectorFingerprint(seed),
    result: { figures: evalSeawater.figures },
  };

  // Empty overrides keep budget open and committed catalog untouched
  const openRes = vehicle.evaluateMeasuredDisplacement(seed, sizedRun, {});
  assert.equal(openRes.budget.status, 'open');
  assert.equal(openRes.measuredAppliedCount, 0);
  assert.equal(openRes.remainingUnknownMassIds.length, 15);
  assert.equal(openRes.remainingUnplacedIds.length, 5);
  assert.equal(openRes.publishedCatalogUnchanged, true);

  // Refusals: unknown id, derived ballast, reassigning published carrier, negative mass
  assert.throws(() => vehicle.parseDisplacementOverrides({ measuredMassG: { bogus: 100 } }), /unknown bought part id/);
  assert.throws(() => vehicle.parseDisplacementOverrides({ measuredMassG: { ballast: 500 } }), /derived by the displacement budget/);
  assert.throws(() => vehicle.parseDisplacementOverrides({ carriedBy: { 'solar-panel': 'sub' } }), /already has a published/);
  assert.throws(() => vehicle.parseDisplacementOverrides({ measuredMassG: { battery: -10 } }), /must be > 0/);

  // Realistic weighed set closes green with derived lead ballast > 0 and reserve buoyancy > 0
  const greenRes = vehicle.evaluateMeasuredDisplacement(seed, sizedRun, {
    measuredMassG: EXAMPLE_MASS_G,
    carriedBy: EXAMPLE_CARRIER,
  });
  assert.equal(greenRes.budget.status, 'green', greenRes.budget.why);
  assert.equal(greenRes.measuredAppliedCount, 15);
  assert.equal(greenRes.placedAppliedCount, 5);
  assert.deepEqual(greenRes.remainingUnknownMassIds, []);
  assert.deepEqual(greenRes.remainingUnplacedIds, []);
  assert.ok(greenRes.budget.sub.ballastKg > 0 && greenRes.budget.sub.ballastKg < 5);
  assert.ok(greenRes.budget.float.reserveL > 0);
  assert.ok(greenRes.budget.sizing.recomputedKmPerYear >= greenRes.budget.sizing.sizedKmPerYear);

  // Overloaded float sinks -> red
  const sinkRes = vehicle.evaluateMeasuredDisplacement(seed, sizedRun, {
    measuredMassG: { ...EXAMPLE_MASS_G, battery: 35000 },
    carriedBy: EXAMPLE_CARRIER,
  });
  assert.equal(sinkRes.budget.status, 'red');
  assert.match(sinkRes.budget.why, /it sinks/i);

  // Overloaded sub cannot be trimmed -> red
  const heavySub = vehicle.evaluateMeasuredDisplacement(seed, sizedRun, {
    measuredMassG: { ...EXAMPLE_MASS_G, 'spindle-generator': 5000 },
    carriedBy: EXAMPLE_CARRIER,
  });
  assert.equal(heavySub.budget.status, 'red');
  assert.match(heavySub.budget.why, /no ballast can lighten it/i);

  // Committed catalog remains untouched (still null masses)
  assert.ok(vehicle.explorerBoughtCatalog().rows.every((r) => r.massG === null));
});

test('POST /api/ocean-lab/vehicles/:id/displacement-check enforces auth, owner scoping, 400 validation, and green closure over HTTP', async (t) => {
  const { vehicle, wave, routes } = loadVehicleLib();
  const seed = vehicle.explorerSeed();
  const vid = '11111111-1111-4111-8111-111111111111';
  const evalSeawater = vehicle.evaluateExplorer(seed.designVector, wave.mediumById('seawater'));
  const vehicleRow = {
    vehicle_id: vid, owner_sub: 'alice', kind: 'wave-explorer', name: seed.name,
    design_vector: seed.designVector, provenance: seed.provenance,
    created_at: '2026-12-19T00:00:00Z', updated_at: '2026-12-19T00:00:00Z',
  };
  const runRow = {
    run_id: '22222222-2222-4222-8222-222222222222', vehicle_id: vid, owner_sub: 'alice',
    sequence: 1, medium_id: 'seawater', plant: vehicle.EVALUATION_PLANT,
    vector_fingerprint: vehicle.designVectorFingerprint(seed.designVector),
    engine_fingerprints: { package: 'ocean-lab', packageVersion: '1.4.2', routesBuildHash: 'a'.repeat(64), engine: { id: 'wave-propulsion', version: '1.0.0' } },
    result: { figures: evalSeawater.figures },
    created_at: '2026-12-19T00:00:00Z',
  };
  const pool = {
    async query(sql, params) {
      if (sql.includes('FROM ocean_lab_vehicle ') && sql.includes('vehicle_id = $2')) {
        return { rows: params[0] === 'alice' && params[1] === vid ? [vehicleRow] : [] };
      }
      if (sql.includes('FROM ocean_lab_vehicle_run')) {
        return { rows: params[0] === 'alice' && params[1] === vid ? [runRow] : [] };
      }
      if (sql.includes('FROM ocean_lab_vehicle_limit')) return { rows: [] };
      return { rows: [] };
    },
  };

  let caller = 'alice';
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { if (caller) req.oshalCallerSub = caller; next(); });
  app.use('/api/ocean-lab/vehicles', routes.createVehicleRoutes({ pool, packageDir: PKG }));
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise((resolve) => server.close(resolve)); });
  const base = `http://127.0.0.1:${server.address().port}/api/ocean-lab/vehicles`;

  const ok = await fetch(`${base}/${vid}/displacement-check`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ measuredMassG: EXAMPLE_MASS_G, carriedBy: EXAMPLE_CARRIER }),
  });
  assert.equal(ok.status, 200);
  const body = await ok.json();
  assert.equal(body.budget.status, 'green');
  assert.equal(body.publishedCatalogUnchanged, true);

  const bad = await fetch(`${base}/${vid}/displacement-check`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ measuredMassG: { ballast: 200 } }),
  });
  assert.equal(bad.status, 400);

  caller = 'bob';
  const foreign = await fetch(`${base}/${vid}/displacement-check`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}',
  });
  assert.equal(foreign.status, 404);

  caller = null;
  const unauth = await fetch(`${base}/${vid}/displacement-check`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}',
  });
  assert.equal(unauth.status, 401);
});
