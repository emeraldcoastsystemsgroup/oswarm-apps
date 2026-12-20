'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const PKG = path.resolve(__dirname, '..');

function loadScanReference() {
  const routerFactory = () => {
    const stack = [];
    const r = { stack };
    for (const m of ['get', 'post', 'put', 'patch', 'delete']) {
      r[m] = (p, ...fns) => { stack.push({ method: m.toUpperCase(), path: p, fns }); return r; };
    }
    return r;
  };
  const orig = Module._load;
  Module._load = function patched(request, parent, isMain) {
    if (request === 'express') return { Router: routerFactory };
    if (request === 'multer') {
      const m = () => ({ single: () => (_q, _s, n) => n() });
      m.memoryStorage = () => ({});
      return m;
    }
    if (request === '@/shared/logger') return { createChildLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) };
    return orig.call(this, request, parent, isMain);
  };
  try {
    for (const rel of ['routes/scan-reference.js', 'routes/model-routes.js', 'routes/rebuild-service.js']) {
      delete require.cache[require.resolve(path.join(PKG, rel))];
    }
    return require(path.join(PKG, 'routes/scan-reference.js'));
  } finally {
    Module._load = orig;
  }
}

function makeBinaryBoxStl(sx, sy, sz) {
  const hx = sx / 2, hy = sy / 2, hz = sz / 2;
  const tris = [
    [[-hx, -hy, -hz], [hx, -hy, -hz], [hx, hy, -hz]],
    [[-hx, -hy, -hz], [hx, hy, -hz], [-hx, hy, -hz]],
    [[-hx, -hy, hz], [hx, hy, hz], [hx, -hy, hz]],
    [[-hx, -hy, hz], [-hx, hy, hz], [hx, hy, hz]],
  ];
  const buf = Buffer.alloc(84 + tris.length * 50);
  buf.writeUInt32LE(tris.length, 80);
  tris.forEach((tri, idx) => {
    const base = 84 + idx * 50;
    let off = base + 12;
    for (const v of tri) {
      buf.writeFloatLE(v[0], off); buf.writeFloatLE(v[1], off + 4); buf.writeFloatLE(v[2], off + 8);
      off += 12;
    }
  });
  return buf;
}

function makeBoxStep(sx, sy, sz) {
  const hx = sx / 2, hy = sy / 2, hz = sz / 2;
  return [
    'ISO-10303-21;',
    'HEADER;',
    "FILE_DESCRIPTION(('CAD-04 resized solid'),'2;1');",
    "FILE_NAME('plate.step','2026-12-19T00:00:00',('owner'),(''), '','oshal','');",
    "FILE_SCHEMA(('AUTOMOTIVE_DESIGN'));",
    'ENDSEC;',
    'DATA;',
    `#1=CARTESIAN_POINT('',(${-hx},${-hy},${-hz}));`,
    `#2=CARTESIAN_POINT('',(${hx},${hy},${hz}));`,
    'ENDSEC;',
    'END-ISO-10303-21;',
    '',
  ].join('\n');
}

function makeFakePool() {
  const rows = new Map();
  let seq = 1;
  return {
    rows,
    async query(sql, params) {
      if (sql.includes('INSERT INTO cad_model')) {
        const id = `00000000-0000-4000-8000-${String(seq++).padStart(12, '0')}`;
        const row = {
          model_id: id, owner_sub: params[0], title: params[1],
          base: JSON.parse(params[2]), features: JSON.parse(params[3]),
          source: JSON.parse(params[4]), settings: JSON.parse(params[5]),
          revision: 0, state: 'draft', report: null, feature_status: [], failure_reason: null,
          created_at: '2026-12-19T00:00:00.000Z', updated_at: '2026-12-19T00:00:00.000Z',
        };
        rows.set(id, row);
        return { rows: [structuredClone(row)] };
      }
      if (sql.includes('SELECT ') && sql.includes('FROM cad_model WHERE owner_sub = $1 AND model_id = $2')) {
        const m = rows.get(params[1]);
        return { rows: m && m.owner_sub === params[0] ? [structuredClone(m)] : [] };
      }
      if (sql.includes('UPDATE cad_model SET revision = revision + 1')) {
        const m = rows.get(params[1]);
        if (!m || m.owner_sub !== params[0]) return { rows: [] };
        m.revision += 1; m.state = 'built';
        m.report = JSON.parse(params[2]); m.feature_status = JSON.parse(params[3]);
        m.failure_reason = null; m.updated_at = new Date().toISOString();
        return { rows: [structuredClone(m)] };
      }
      if (sql.includes('UPDATE cad_model SET')) {
        const m = rows.get(params[1]);
        if (!m || m.owner_sub !== params[0]) return { rows: [] };
        for (const col of ['title', 'base', 'features', 'source', 'settings']) {
          const hit = sql.match(new RegExp(`${col} = \\$(\\d+)`));
          if (hit) m[col] = col === 'title' ? params[Number(hit[1]) - 1] : JSON.parse(params[Number(hit[1]) - 1]);
        }
        m.updated_at = new Date().toISOString();
        return { rows: [structuredClone(m)] };
      }
      if (sql.includes('DELETE FROM cad_model')) {
        const m = rows.get(params[1]);
        if (m && m.owner_sub === params[0]) { rows.delete(params[1]); return { rowCount: 1, rows: [] }; }
        return { rowCount: 0, rows: [] };
      }
      return { rows: [] };
    },
  };
}

function makeFakeEngine() {
  return {
    status: () => ({ connected: true, address: 'fake://cad', buildHash: 'fake-build-hash' }),
    async request(_op, payload) {
      const b = payload.base;
      const sx = Number(b.sizeX), sy = Number(b.sizeY), sz = Number(b.sizeZ);
      const stl = makeBinaryBoxStl(sx, sy, sz);
      const step = makeBoxStep(sx, sy, sz);
      return {
        report: {
          extentsMm: { min: [-sx / 2, -sy / 2, -sz / 2], max: [sx / 2, sy / 2, sz / 2], size: [sx, sy, sz] },
          volumeMm3: sx * sy * sz, surfaceAreaMm2: 2 * (sx * sy + sy * sz + sx * sz),
          massG: Math.round((sx * sy * sz / 1000) * 1.24 * 100) / 100, densityGcm3: 1.24,
          faces: 6, edges: 12, vertices: 8, valid: true, centerOfMassMm: [0, 0, 0],
        },
        features: [],
        ms: 2,
        exports: {
          step,
          stl: stl.toString('base64'),
          svg: { front: '<svg/>', top: '<svg/>', right: '<svg/>', iso: '<svg/>' },
        },
      };
    },
  };
}

async function invoke(router, method, urlPath, { sub = 'alice', body = {} } = {}) {
  const match = (pattern, actual) => {
    const a = pattern.split('/').filter(Boolean), b = actual.split('/').filter(Boolean);
    if (a.length !== b.length) return null;
    const params = {};
    for (let i = 0; i < a.length; i += 1) {
      if (a[i].startsWith(':')) params[a[i].slice(1)] = decodeURIComponent(b[i]);
      else if (a[i] !== b[i]) return null;
    }
    return params;
  };
  const req = { method, path: urlPath, params: {}, body, _sub: sub };
  const res = {
    statusCode: 200, payload: undefined, headersSent: false,
    status(c) { this.statusCode = c; return this; },
    json(p) { this.payload = p; this.headersSent = true; return this; },
  };
  for (const layer of router.stack) {
    if (layer.method !== method) continue;
    const params = match(layer.path, urlPath);
    if (!params) continue;
    req.params = params;
    for (const fn of layer.fns) {
      await fn(req, res, () => {});
      await new Promise((r) => setImmediate(r));
      if (res.headersSent) break;
    }
    break;
  }
  return { status: res.statusCode, payload: res.payload };
}

test('CAD-04 conflict detection & units validation refuse missing mm units and unreviewed 80x40x30 vs 70x40x30 conflicts', () => {
  const { detectScanDimensionConflicts, validateScanReferenceRequest, ScanConflictError } = loadScanReference();
  const det = detectScanDimensionConflicts({ x: 80, y: 40, z: 30 }, { x: 70, y: 40, z: 30 });
  assert.equal(det.hasConflict, true);
  assert.equal(det.conflicts.length, 1);
  assert.equal(det.conflicts[0].axis, 'x');
  assert.equal(det.conflicts[0].deltaMm, 10);

  const baseReq = {
    title: 'Conflicting Scan Block',
    provenance: {
      jobId: '11111111-1111-4111-8111-111111111111',
      revisionTag: 'a1b2c3d4e5f60708',
      units: 'mm',
      nominalMm: { x: 80, y: 40, z: 30 },
      actualMeshMm: { x: 70, y: 40, z: 30 },
      requiresReview: true,
    },
    dimensionBasis: 'nominal',
    targetExtentsMm: { x: 80, y: 40, z: 30 },
  };
  assert.throws(() => validateScanReferenceRequest(baseReq), ScanConflictError);
  assert.throws(() => validateScanReferenceRequest({ ...baseReq, reviewConfirmed: true, provenance: { ...baseReq.provenance, units: 'in' } }), /explicitly declared as "mm"/);

  const ok = validateScanReferenceRequest({ ...baseReq, reviewConfirmed: true });
  assert.equal(ok.base.kind, 'box');
  assert.equal(ok.base.sizeX, 80);
  assert.equal(ok.base.sizeY, 40);
  assert.equal(ok.base.sizeZ, 30);
  assert.equal(ok.source.manufacturingAccuracyClaimed, false);
  assert.deepEqual(ok.source.actualMeshMm, { x: 70, y: 40, z: 30 });
});

test('CAD-04 HTTP lifecycle: 409 unreviewed refusal, confirmed create, structured 80x40x30 resize, independent STL/STEP bounds proof, and owner isolation', async () => {
  const { createScanReferenceRoutes, verifyExportedBounds } = loadScanReference();
  const { artifactPath, revisionDir } = require('../routes/data-dir.js');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cad04-'));
  const pool = makeFakePool();
  const engine = makeFakeEngine();
  const router = createScanReferenceRoutes({ pool, engine, dataRoot: tmp, engineBuild: 'fake-build-hash', callerSub: (req) => req._sub });

  try {
    const payload = {
      title: 'Measured Bracket',
      provenance: {
        jobId: '11111111-1111-4111-8111-111111111111',
        revisionTag: '0123456789abcdef',
        units: 'mm',
        nominalMm: { x: 80, y: 40, z: 30 },
        actualMeshMm: { x: 70, y: 40, z: 30 },
        dimensionSources: { x: 'ruler', y: 'derived', z: 'derived' },
        warnings: ['Front and top scale differ by 25%'],
        requiresReview: true,
      },
      alignment: { origin: 'center', upAxis: 'z', rotateZDeg: 90, scaleFactor: 1 },
      dimensionBasis: 'actual',
      targetExtentsMm: { x: 70, y: 40, z: 30 },
    };

    // Unauthenticated refused 401
    assert.equal((await invoke(router, 'POST', '/models/from-scan-reference', { sub: null, body: payload })).status, 401);

    // Unreviewed conflict refused 409 with zero DB writes
    const unreviewed = await invoke(router, 'POST', '/models/from-scan-reference', { sub: 'alice', body: payload });
    assert.equal(unreviewed.status, 409);
    assert.equal(unreviewed.payload.error, 'scan_conflict_review_required');
    assert.equal(pool.rows.size, 0);

    // Confirmed create builds editable 70x40x30 part alongside preserved scan provenance
    const created = await invoke(router, 'POST', '/models/from-scan-reference', { sub: 'alice', body: { ...payload, reviewConfirmed: true } });
    assert.equal(created.status, 201);
    const modelId = created.payload.model.model_id;
    assert.equal(created.payload.model.revision, 1);
    assert.equal(created.payload.boundsCheck.ok, true);
    assert.deepEqual(created.payload.model.source.nominalMm, { x: 80, y: 40, z: 30 });
    assert.deepEqual(created.payload.model.source.actualMeshMm, { x: 70, y: 40, z: 30 });

    // Bob cannot resize Alice's scan-reference part
    assert.equal((await invoke(router, 'POST', `/models/${modelId}/scan-reference/resize`, { sub: 'bob', body: { targetExtentsMm: { x: 80, y: 40, z: 30 } } })).status, 404);

    // Explicit structured axis resize to 80 x 40 x 30 mm rebuilds geometry and preserves original scan evidence
    const resized = await invoke(router, 'POST', `/models/${modelId}/scan-reference/resize`, {
      sub: 'alice',
      body: { targetExtentsMm: { x: 80, y: 40, z: 30 }, reason: 'Match nominal ruler width 80 mm' },
    });
    assert.equal(resized.status, 200);
    assert.equal(resized.payload.model.revision, 2);
    assert.equal(resized.payload.boundsCheck.ok, true);
    assert.deepEqual(resized.payload.boundsCheck.actualMm, { x: 80, y: 40, z: 30 });
    assert.deepEqual(resized.payload.model.source.actualMeshMm, { x: 70, y: 40, z: 30 }, 'original scan evidence stays immutable');
    assert.equal(resized.payload.model.source.resizeHistory.length, 1);

    // Independently reimport exported STL and STEP from revision 2 and verify 80 x 40 x 30 mm within 0.05 mm
    const rev2Dir = revisionDir(tmp, 'alice', modelId, 2);
    const stlBytes = new Uint8Array(fs.readFileSync(artifactPath(rev2Dir, 'stl')));
    const stepText = fs.readFileSync(artifactPath(rev2Dir, 'step'), 'utf8');
    const verified = verifyExportedBounds({ stlBytes, stepText, targetExtentsMm: { x: 80, y: 40, z: 30 } });
    assert.equal(verified.ok, true);
    assert.equal(verified.stl.ok, true);
    assert.equal(verified.step.ok, true);
    assert.equal(verified.stl.maxDeltaMm, 0);
    assert.equal(verified.step.maxDeltaMm, 0);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
