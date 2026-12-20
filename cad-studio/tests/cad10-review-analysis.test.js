'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const PKG = path.resolve(__dirname, '..');

function loadToolchainModule(name) {
  const roots = [
    process.env.STORE_CI_TOOLCHAIN,
    process.env.OSHAL_CORE_ROOT && path.join(process.env.OSHAL_CORE_ROOT, 'node_modules'),
    path.resolve(__dirname, '../../scripts/toolchain/node_modules'),
  ].filter(Boolean);
  for (const root of roots) {
    const candidate = path.join(root, name);
    if (fs.existsSync(candidate)) return require(candidate);
  }
  return require(name);
}

const express = loadToolchainModule('express');

function loadReviewModule() {
  const orig = Module._load;
  Module._load = function patched(request, parent, isMain) {
    if (request === 'express') return express;
    return orig.call(this, request, parent, isMain);
  };
  try {
    delete require.cache[require.resolve(path.join(PKG, 'routes/review-analysis.js'))];
    return require(path.join(PKG, 'routes/review-analysis.js'));
  } finally {
    Module._load = orig;
  }
}

function makeModel(id, owner, title, size, massG, extra = {}) {
  return {
    model_id: id,
    owner_sub: owner,
    title,
    base: { kind: 'box', sizeX: size[0], sizeY: size[1], sizeZ: size[2] },
    features: extra.features || [],
    revision: extra.revision ?? 2,
    state: extra.state ?? 'built',
    report: {
      extentsMm: { size },
      volumeMm3: size[0] * size[1] * size[2],
      massG,
      valid: true,
    },
    feature_status: [],
    failure_reason: null,
    source: extra.source || {},
    settings: extra.settings || { densityGcm3: 2.7 },
    artifacts: {},
    created_at: '2026-12-19T00:00:00Z',
    updated_at: '2026-12-19T00:00:00Z',
  };
}

test('CAD-10 pure Euler-Bernoulli solver matches exact textbook cantilever beam stress, deflection, and safety factor', () => {
  const { validateAnalysisRequest, runStructuralScreen, computeScanDeviation } = loadReviewModule();
  // 80 x 20 x 10 mm 6061-T6 cantilever under 100 N Z-tip load:
  // I = 20 * 10^3 / 12 = 1666.6667 mm^4; M = 8000 N*mm; sigma = 24.0 MPa; SF = 276/24 = 11.5; delta = 100*80^3/(3*68900*1666.6667) = 0.1486 mm.
  const beam = makeModel('beam-1', 'alice', 'Alu Cantilever', [80, 20, 10], 43.2, {
    source: { kind: 'scan-reference', revisionTag: 'abcdef1234567890', scanNominalMm: { x: 80, y: 20, z: 10 }, scanActualMeshMm: { x: 78.5, y: 20, z: 10.2 } },
  });
  const req = validateAnalysisRequest({ materialId: 'al-6061-t6', loadCase: 'cantilever-tip', forceN: 100, spanAxis: 'x', loadAxis: 'z' });
  const ev = runStructuralScreen(beam, req);
  assert.equal(ev.solverId, 'euler-bernoulli-screen-v1');
  assert.equal(ev.fullFeaClaimed, false);
  assert.ok(Math.abs(ev.results.maxStressMpa - 24.0) < 0.01, `expected 24.0 MPa, got ${ev.results.maxStressMpa}`);
  assert.ok(Math.abs(ev.results.maxDeflectionMm - 0.1486) < 0.001, `expected 0.1486 mm, got ${ev.results.maxDeflectionMm}`);
  assert.ok(Math.abs(ev.results.safetyFactor - 11.5) < 0.01, `expected SF 11.5, got ${ev.results.safetyFactor}`);
  assert.equal(ev.results.verdict, 'pass');
  assert.match(ev.evidenceSha256, /^[0-9a-f]{64}$/);

  const dev = computeScanDeviation(beam);
  assert.ok(dev);
  assert.equal(dev.basis, 'axis-extents');
  assert.equal(dev.surfacePointCloudRmsMeasured, false);
  assert.equal(dev.deltasVsActualMm.x, 1.5);
  assert.equal(dev.deltasVsActualMm.z, -0.2);
  assert.equal(dev.maxAbsDeviationMm, 1.5);

  assert.throws(() => validateAnalysisRequest({ solverId: 'unvalidated-fea', materialId: 'pla', loadCase: 'cantilever-tip', forceN: 10 }), /unsupported analysis adapter/);
});

test('CAD-10 HTTP lifecycle: review, compare, analyze, failed-analysis release block, confirm gate, release, and owner isolation', async (t) => {
  const { createReviewAnalysisRoutes } = loadReviewModule();
  const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cad10-http-'));
  const m1 = '11111111-1111-4111-8111-111111111111';
  const m2 = '22222222-2222-4222-8222-222222222222';
  const foreignId = '33333333-3333-4333-8333-333333333333';
  const rows = new Map([
    [m1, makeModel(m1, 'alice', 'Bracket Rev A', [80, 20, 10], 43.2, { source: { kind: 'scan-reference', revisionTag: 'rev01', scanActualMeshMm: { x: 79, y: 20, z: 10 } } })],
    [m2, makeModel(m2, 'alice', 'Bracket Light', [80, 18, 10], 38.9)],
    [foreignId, makeModel(foreignId, 'bob', 'Bob Secret Part', [50, 50, 50], 150)],
  ]);
  const pool = {
    async query(sql, params) {
      if (sql.includes('SELECT ') && sql.includes('WHERE owner_sub = $1 AND model_id = $2')) {
        const m = rows.get(params[1]);
        return { rows: m && m.owner_sub === params[0] ? [structuredClone(m)] : [] };
      }
      if (sql.includes('UPDATE cad_model SET')) {
        const m = rows.get(params[1]);
        const hit = sql.match(/settings = \$(\d+)/);
        if (m && hit) m.settings = JSON.parse(params[Number(hit[1]) - 1]);
        return { rows: m ? [structuredClone(m)] : [] };
      }
      return { rows: [] };
    },
  };

  let activeUser = 'alice';
  const app = express();
  app.use(express.json());
  app.use('/api/cad-studio', createReviewAnalysisRoutes({ pool, dataRoot, callerSub: () => activeUser }));
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dataRoot, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}/api/cad-studio`;
  const reqJson = async (p, opts) => {
    const r = await fetch(`${base}${p}`, opts);
    return { status: r.status, body: await r.json() };
  };

  // GET /review returns scan deviation + ADR-139 specialist compatibility (zero direct runtime imports)
  const rev0 = await reqJson(`/models/${m1}/review`);
  assert.equal(rev0.status, 200);
  assert.equal(rev0.body.review.scanDeviation.maxAbsDeviationMm, 1);
  assert.equal(rev0.body.review.specialistWorkflows.length, 3);
  assert.ok(rev0.body.review.specialistWorkflows.every((w) => w.contract === 'adr-139-artifact-only' && w.directRuntimeImport === false));

  // POST /review/compare compares owned candidates and refuses foreign candidate 404
  const cmp = await reqJson(`/models/${m1}/review/compare`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ candidateModelIds: [m2] }),
  });
  assert.equal(cmp.status, 200);
  assert.equal(cmp.body.comparison.lightestModelId, m2);
  assert.equal(cmp.body.comparison.candidates[1].deltaMassG, -4.3);

  const cmpForeign = await reqJson(`/models/${m1}/review/compare`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ candidateModelIds: [foreignId] }),
  });
  assert.equal(cmpForeign.status, 404);

  // Unsupported analysis adapter fails closed 400
  const badSolver = await reqJson(`/models/${m1}/review/analyze`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ solverId: 'fake-fea', materialId: 'pla', loadCase: 'cantilever-tip', forceN: 50 }),
  });
  assert.equal(badSolver.status, 400);
  assert.equal(badSolver.body.error, 'unsupported_analysis_adapter');

  // Overloaded PLA run fails screening and blocks release (409)
  const failRun = await reqJson(`/models/${m1}/review/analyze`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ materialId: 'pla', loadCase: 'cantilever-tip', forceN: 500 }),
  });
  assert.equal(failRun.status, 201);
  assert.equal(failRun.body.analysis.results.verdict, 'fail');

  const unconfirmed = await reqJson(`/models/${m1}/review/release`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({}),
  });
  assert.equal(unconfirmed.status, 428);

  const blocked = await reqJson(`/models/${m1}/review/release`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ confirm: true }),
  });
  assert.equal(blocked.status, 409);
  assert.equal(blocked.body.error, 'release_blocked_analysis_failed');

  // Passing 6061-T6 run unlocks release and writes immutable evidence file on disk
  const passRun = await reqJson(`/models/${m1}/review/analyze`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ materialId: 'al-6061-t6', loadCase: 'cantilever-tip', forceN: 100 }),
  });
  assert.equal(passRun.status, 201);
  assert.equal(passRun.body.analysis.results.verdict, 'pass');

  const released = await reqJson(`/models/${m1}/review/release`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ confirm: true, notes: 'Approved for prototype build' }),
  });
  assert.equal(released.status, 201);
  assert.equal(released.body.release.releaseTag, 'rev-2-rel-1');
  assert.equal(released.body.release.analysisDigestSha256, passRun.body.analysis.evidenceSha256);
  assert.ok(fs.existsSync(path.join(dataRoot, 'alice', m1, 'releases', 'rev-2-rel-1.json')));

  // Owner isolation
  activeUser = 'bob';
  const bobTry = await reqJson(`/models/${m1}/review`);
  assert.equal(bobTry.status, 404);
});
