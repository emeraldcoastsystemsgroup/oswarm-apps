'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

const PKG = path.resolve(__dirname, '..');
const STORE_ROOT = path.resolve(PKG, '..');

function loadCompiled(relPath) {
  const routerFactory = () => {
    const stack = [];
    const r = {
      stack,
      use: () => r,
      param: () => r,
    };
    for (const m of ['get', 'post', 'put', 'patch', 'delete']) {
      r[m] = (p, ...fns) => { stack.push({ method: m.toUpperCase(), path: p, fns }); return r; };
    }
    return r;
  };
  const origLoad = Module._load;
  Module._load = function patched(request, parent, isMain) {
    if (request === 'express') return { Router: routerFactory };
    if (request === '@/shared/logger') return { createChildLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) };
    return origLoad.call(this, request, parent, isMain);
  };
  try {
    const abs = path.join(PKG, relPath);
    delete require.cache[abs];
    return require(abs);
  } finally {
    Module._load = origLoad;
  }
}

async function callRoute(router, method, routePath, { sub = 'alice', params = {}, body = {} } = {}) {
  const layer = router.stack.find((l) => l.method === method && l.path === routePath);
  assert.ok(layer, `route ${method} ${routePath} registered`);
  return new Promise((resolve) => {
    const req = { method, path: routePath, params, body, query: {}, headers: {}, ...(sub ? { oidc: { user: { sub } } } : {}) };
    const res = {
      statusCode: 200,
      payload: null,
      headersSent: false,
      status(c) { this.statusCode = c; return this; },
      json(p) { this.payload = p; this.headersSent = true; resolve({ statusCode: this.statusCode, payload: p }); return this; },
      send(p) { this.payload = p; this.headersSent = true; resolve({ statusCode: this.statusCode, payload: p }); return this; },
    };
    layer.fns[layer.fns.length - 1](req, res, () => {});
  });
}

function makeMemoryVehiclePool() {
  const vehicles = new Map();
  const evaluations = [];
  return {
    vehicles,
    evaluations,
    async query(sql, params = []) {
      if (/INSERT INTO aero_lab_vehicle\s*\(/i.test(sql)) {
        const row = {
          vehicle_id: crypto.randomUUID(),
          owner_sub: params[0],
          kind: params[1],
          name: params[2],
          design_vector: JSON.parse(params[3]),
          provenance: JSON.parse(params[4]),
          created_at: '2026-12-19T00:00:00Z',
          updated_at: '2026-12-19T00:00:00Z',
        };
        vehicles.set(row.vehicle_id, row);
        return { rows: [row], rowCount: 1 };
      }
      if (/SELECT .* FROM aero_lab_vehicle WHERE owner_sub = \$1 AND kind = \$2 AND name = \$3/i.test(sql)) {
        const hit = [...vehicles.values()].find((v) => v.owner_sub === params[0] && v.kind === params[1] && v.name === params[2]);
        return { rows: hit ? [hit] : [], rowCount: hit ? 1 : 0 };
      }
      if (/SELECT .* FROM aero_lab_vehicle WHERE owner_sub = \$1 AND vehicle_id = \$2/i.test(sql)) {
        const hit = vehicles.get(params[1]);
        return { rows: hit && hit.owner_sub === params[0] ? [hit] : [], rowCount: hit && hit.owner_sub === params[0] ? 1 : 0 };
      }
      if (/INSERT INTO aero_lab_vehicle_evaluation.*SELECT \$1, \$2, COALESCE\(MAX\(sequence\), 0\) \+ 1/is.test(sql)) {
        const maxSeq = evaluations.filter((e) => e.vehicle_id === params[0]).reduce((m, e) => Math.max(m, e.sequence), 0);
        const row = {
          evaluation_id: crypto.randomUUID(),
          vehicle_id: params[0],
          owner_sub: params[1],
          sequence: maxSeq + 1,
          medium_id: params[2],
          vector_fingerprint: params[3],
          engine_fingerprints: JSON.parse(params[4]),
          result: JSON.parse(params[5]),
          created_at: '2026-12-19T00:05:00Z',
        };
        evaluations.push(row);
        return { rows: [row], rowCount: 1 };
      }
      if (/INSERT INTO aero_lab_vehicle_evaluation/i.test(sql)) {
        const row = {
          evaluation_id: crypto.randomUUID(),
          vehicle_id: params[0],
          owner_sub: params[1],
          sequence: params[2],
          medium_id: params[3],
          vector_fingerprint: params[4],
          engine_fingerprints: JSON.parse(params[5]),
          result: JSON.parse(params[6]),
          created_at: '2026-12-19T00:00:00Z',
        };
        evaluations.push(row);
        return { rows: [row], rowCount: 1 };
      }
      if (/SELECT .* FROM aero_lab_vehicle_evaluation WHERE owner_sub = \$1 AND vehicle_id = \$2/i.test(sql)) {
        const rows = evaluations.filter((e) => e.owner_sub === params[0] && e.vehicle_id === params[1]).sort((a, b) => a.sequence - b.sequence);
        return { rows, rowCount: rows.length };
      }
      throw new Error(`unexpected SQL in test pool: ${sql}`);
    },
  };
}

test('BACKLOG F: hashExportArtifacts hashes generated files on disk, reads snapshot/validators, and ignores traversal names', () => {
  const { hashExportArtifacts } = loadCompiled('routes/floater-record.js');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aero-export-hash-'));
  try {
    const wingBytes = Buffer.from('solid wing\nendsolid wing\n');
    const snapshotObj = { performance: { trim_V_ms: 9.2, load_W: 25, P_prop_W: 41, cap_Wh: 79.6, min_soc: 0.25, harvest_Wh: 610, CL: 0.72, CD: 0.032, Re_wing: 185000 } };
    const verifyObj = { ok: true, valid: true };
    fs.writeFileSync(path.join(tmp, 'wing.stl'), wingBytes);
    fs.writeFileSync(path.join(tmp, 'design_snapshot.json'), JSON.stringify(snapshotObj));
    fs.writeFileSync(path.join(tmp, 'verify_mesh.json'), JSON.stringify(verifyObj));

    const manifest = hashExportArtifacts(tmp, ['wing.stl', 'design_snapshot.json', 'verify_mesh.json', '../escape.txt', '.hidden']);
    assert.equal(manifest.artifacts.length, 3);
    const wing = manifest.artifacts.find((a) => a.name === 'wing.stl');
    assert.equal(wing.bytes, wingBytes.length);
    assert.equal(wing.sha256, crypto.createHash('sha256').update(wingBytes).digest('hex'));
    assert.deepEqual(manifest.snapshot, snapshotObj);
    assert.deepEqual(manifest.validators, { 'verify_mesh.json': verifyObj });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('BACKLOG F: POST /export returns hashed artifacts and POST /vehicles/:id/evaluations records evaluation N with ADR-160 D5 fingerprints', async () => {
  const { createAeroLabRoutes } = loadCompiled('routes/aero-lab-routes.js');
  const { createAeroVehicleRoutes } = loadCompiled('routes/vehicle-routes.js');
  const tmpWork = fs.mkdtempSync(path.join(os.tmpdir(), 'aero-export-work-'));
  try {
    const exportId = 'exp-live-42';
    const exportDir = path.join(tmpWork, 'exports', exportId);
    fs.mkdirSync(exportDir, { recursive: true });
    const stlPayload = Buffer.from('binary-stl-payload-42');
    const bomPayload = Buffer.from('item,mass_g\nwing,420\n');
    const snapPayload = JSON.stringify({
      performance: { trim_V_ms: 8.8, load_W: 22, P_prop_W: 36, cap_Wh: 82, min_soc: 0.31, harvest_Wh: 590, CL: 0.75, CD: 0.031, Re_wing: 178000 },
    });
    fs.writeFileSync(path.join(exportDir, 'wing.stl'), stlPayload);
    fs.writeFileSync(path.join(exportDir, 'BOM.csv'), bomPayload);
    fs.writeFileSync(path.join(exportDir, 'design_snapshot.json'), snapPayload);

    const fakeAdapter = {
      workDir: tmpWork,
      cachedCapabilities: () => null,
      async capabilities() { return { capabilities: { export: true, hybrid: true } }; },
      async request(cmd) {
        if (cmd === 'export') return { exportId, files: ['wing.stl', 'BOM.csv', 'design_snapshot.json'] };
        throw new Error(`unexpected cmd ${cmd}`);
      },
    };
    const aeroRouter = createAeroLabRoutes({ adapter: fakeAdapter, appPackageDir: PKG });
    const expRes = await callRoute(aeroRouter, 'POST', '/export', { body: { design: {} } });
    assert.equal(expRes.statusCode, 200);
    assert.equal(expRes.payload.exportId, exportId);
    assert.equal(expRes.payload.artifacts.length, 3);
    assert.equal(expRes.payload.artifacts[0].sha256, crypto.createHash('sha256').update(stlPayload).digest('hex'));

    const pool = makeMemoryVehiclePool();
    const vehicleRouter = createAeroVehicleRoutes({ pool, appPackageDir: PKG });
    const seeded = await callRoute(vehicleRouter, 'POST', '/floater/seed', { sub: 'alice' });
    assert.equal(seeded.statusCode, 201);
    const vehicleId = seeded.payload.vehicle.vehicleId;

    const unauth = await callRoute(vehicleRouter, 'POST', '/:id/evaluations', { sub: null, params: { id: vehicleId }, body: {} });
    assert.equal(unauth.statusCode, 401);

    const foreign = await callRoute(vehicleRouter, 'POST', '/:id/evaluations', {
      sub: 'bob',
      params: { id: vehicleId },
      body: { exportId, artifacts: expRes.payload.artifacts },
    });
    assert.equal(foreign.statusCode, 404);

    const badHash = await callRoute(vehicleRouter, 'POST', '/:id/evaluations', {
      sub: 'alice',
      params: { id: vehicleId },
      body: { exportId, artifacts: [{ name: 'wing.stl', bytes: 10, sha256: 'not-a-sha256' }] },
    });
    assert.equal(badHash.statusCode, 400);
    assert.match(badHash.payload.error, /sha256/);

    const recorded = await callRoute(vehicleRouter, 'POST', '/:id/evaluations', {
      sub: 'alice',
      params: { id: vehicleId },
      body: {
        exportId,
        designVector: seeded.payload.vehicle.designVector,
        artifacts: expRes.payload.artifacts,
        snapshot: expRes.payload.snapshot,
        validators: expRes.payload.validators,
      },
    });
    assert.equal(recorded.statusCode, 201);
    assert.equal(recorded.payload.evaluation.sequence, 2);
    assert.equal(recorded.payload.evaluation.mediumId, 'air');
    const manifestVer = fs.readFileSync(path.join(PKG, 'oshal-app.yaml'), 'utf8').match(/^version:\s*(\S+)/m)[1];
    assert.equal(recorded.payload.evaluation.engineFingerprints.packageVersion, manifestVer);
    assert.match(recorded.payload.evaluation.engineFingerprints.engineBuildHash, /^[0-9a-f]{64}$/);
    assert.equal(recorded.payload.evaluation.result.exportId, exportId);
    assert.equal(recorded.payload.evaluation.result.artifacts.length, 3);
    assert.equal(recorded.payload.evaluations.length, 2);
    assert.equal(recorded.payload.withheld.length, 0);

    const emptyPkg = fs.mkdtempSync(path.join(os.tmpdir(), 'aero-unfingerprinted-'));
    try {
      const brokenRouter = createAeroVehicleRoutes({ pool, appPackageDir: emptyPkg });
      const refused = await callRoute(brokenRouter, 'POST', '/:id/evaluations', {
        sub: 'alice',
        params: { id: vehicleId },
        body: { exportId, artifacts: expRes.payload.artifacts },
      });
      assert.equal(refused.statusCode, 503);
      assert.equal(refused.payload.error, 'run_unfingerprinted');
    } finally {
      fs.rmSync(emptyPkg, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(tmpWork, { recursive: true, force: true });
  }
});

test('BACKLOG F / ADR-160 S5b: aero-lab and ocean-lab agree on vehicle columns, stages, fabricable sentence, and medium ids without cross-imports', () => {
  const aeroSql = fs.readFileSync(path.join(PKG, 'migrations/001-aero-lab.sql'), 'utf8');
  const oceanSql = fs.readFileSync(path.join(STORE_ROOT, 'ocean-lab/migrations/001-ocean-lab.sql'), 'utf8');
  const vehicleCols = ['vehicle_id', 'owner_sub', 'kind', 'name', 'design_vector', 'provenance', 'created_at', 'updated_at'];
  for (const col of vehicleCols) {
    assert.match(aeroSql, new RegExp(`\\b${col}\\b`), `aero_lab_vehicle declares ${col}`);
    assert.match(oceanSql, new RegExp(`\\b${col}\\b`), `ocean_lab_vehicle declares ${col}`);
  }
  const aeroRecord = loadCompiled('routes/floater-record.js');
  const oceanStageSrc = fs.readFileSync(path.join(STORE_ROOT, 'ocean-lab/src-routes/engine/vehicle/stage.ts'), 'utf8');
  assert.deepEqual(aeroRecord.STAGES, ['concept', 'sized', 'parts-complete', 'fabricable', 'built']);
  assert.ok(oceanStageSrc.includes("'concept', 'sized', 'parts-complete', 'fabricable', 'built'"));
  assert.ok(oceanStageSrc.includes(aeroRecord.FABRICABLE_SENTENCE));

  const aeroSrcFiles = fs.readdirSync(path.join(PKG, 'src-routes')).filter((f) => f.endsWith('.ts'));
  for (const f of aeroSrcFiles) {
    const src = fs.readFileSync(path.join(PKG, 'src-routes', f), 'utf8');
    assert.doesNotMatch(src, /from\s+['"][^'"]*ocean-lab/, `${f} has zero runtime import from ocean-lab`);
  }
});
