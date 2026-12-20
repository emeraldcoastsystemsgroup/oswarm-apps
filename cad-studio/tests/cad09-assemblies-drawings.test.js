'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const PKG = path.resolve(__dirname, '..');

function loadAssemblies() {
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
    return orig.call(this, request, parent, isMain);
  };
  try {
    delete require.cache[require.resolve(path.join(PKG, 'routes/assemblies-drawings.js'))];
    return require(path.join(PKG, 'routes/assemblies-drawings.js'));
  } finally {
    Module._load = orig;
  }
}

function makeFakePool(initial) {
  const rows = new Map(initial.map((m) => [m.model_id, structuredClone(m)]));
  return {
    rows,
    async query(sql, params) {
      if (sql.includes('SELECT ') && sql.includes('WHERE owner_sub = $1 AND model_id = $2')) {
        const m = rows.get(params[1]);
        return { rows: m && m.owner_sub === params[0] ? [structuredClone(m)] : [] };
      }
      if (sql.includes('UPDATE cad_model SET')) {
        const m = rows.get(params[1]);
        if (!m || m.owner_sub !== params[0]) return { rows: [] };
        const hit = sql.match(/settings = \$(\d+)/);
        if (hit) m.settings = JSON.parse(params[Number(hit[1]) - 1]);
        m.updated_at = new Date().toISOString();
        return { rows: [structuredClone(m)] };
      }
      return { rows: [] };
    },
  };
}

async function invoke(router, method, urlPath, { sub = 'alice', body = {}, query = {} } = {}) {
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
  const req = { method, path: urlPath, params: {}, body, query, _sub: sub };
  const headers = {};
  const res = {
    statusCode: 200, payload: undefined, contentType: 'application/json', headersSent: false,
    setHeader(k, v) { headers[k.toLowerCase()] = v; },
    type(t) { this.contentType = t; return this; },
    status(c) { this.statusCode = c; return this; },
    json(p) { this.payload = p; this.headersSent = true; return this; },
    send(p) { this.payload = p; this.headersSent = true; return this; },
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
  return { status: res.statusCode, payload: res.payload, headers, contentType: res.contentType };
}

test('CAD-09 two-part assembly constraints, interference detection, dimensioned drawing SVG, confirm-gated release, and owner isolation', async () => {
  const { createAssemblyRoutes } = loadAssemblies();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cad09-'));
  const baseId = '11111111-1111-4111-8111-111111111111';
  const capId = '22222222-2222-4222-8222-222222222222';
  const bobPartId = '33333333-3333-4333-8333-333333333333';
  const pool = makeFakePool([
    {
      model_id: baseId, owner_sub: 'alice', title: 'Base Plate',
      base: { kind: 'box', sizeX: 80, sizeY: 40, sizeZ: 20 }, features: [], revision: 2, state: 'built',
      report: { extentsMm: { size: [80, 40, 20] }, massG: 79.4 }, settings: {},
      created_at: '2026-12-19T00:00:00Z', updated_at: '2026-12-19T00:00:00Z',
    },
    {
      model_id: capId, owner_sub: 'alice', title: 'Top Clamp',
      base: { kind: 'box', sizeX: 80, sizeY: 40, sizeZ: 10 }, features: [], revision: 1, state: 'built',
      report: { extentsMm: { size: [80, 40, 10] }, massG: 39.7 }, settings: {},
      created_at: '2026-12-19T00:00:00Z', updated_at: '2026-12-19T00:00:00Z',
    },
    {
      model_id: bobPartId, owner_sub: 'bob', title: 'Foreign Part',
      base: { kind: 'box', sizeX: 20, sizeY: 20, sizeZ: 20 }, features: [], revision: 1, state: 'built',
      report: { extentsMm: { size: [20, 20, 20] }, massG: 10 }, settings: {},
      created_at: '2026-12-19T00:00:00Z', updated_at: '2026-12-19T00:00:00Z',
    },
  ]);
  const router = createAssemblyRoutes({ pool, dataRoot: tmp, callerSub: (req) => req._sub });

  try {
    // 1. Foreign part reference is refused 404
    const foreignRef = await invoke(router, 'PUT', `/models/${baseId}/assembly`, {
      sub: 'alice',
      body: {
        instances: [
          { instanceId: 'base', partModelId: baseId, partRevision: 2, transformMm: { tx: 0, ty: 0, tz: 0 } },
          { instanceId: 'foreign', partModelId: bobPartId, partRevision: 1, transformMm: { tx: 0, ty: 0, tz: 20 } },
        ],
      },
    });
    assert.equal(foreignRef.status, 404);

    // 2. Overlapping two-part assembly detects interference & fails coincident mate, refusing release 409
    const badMate = await invoke(router, 'PUT', `/models/${baseId}/assembly`, {
      sub: 'alice',
      body: {
        title: 'Clamp Assembly',
        tolerance: { standard: 'iso2768-f' },
        instances: [
          { instanceId: 'base', partModelId: baseId, partRevision: 2, transformMm: { tx: 0, ty: 0, tz: 0 } },
          { instanceId: 'cap', partModelId: capId, partRevision: 1, transformMm: { tx: 0, ty: 0, tz: 10 } },
        ],
        constraints: [
          { constraintId: 'seat', kind: 'coincident-face', partA: 'base', faceA: 'top', partB: 'cap', faceB: 'bottom', offsetMm: 0 },
        ],
      },
    });
    assert.equal(badMate.status, 200);
    assert.equal(badMate.payload.evaluation.valid, false);
    assert.equal(badMate.payload.evaluation.interferences.length, 1);
    assert.equal(badMate.payload.evaluation.readyToRelease, false);

    // Release without confirm -> 428; with confirm while invalid -> 409
    assert.equal((await invoke(router, 'POST', `/models/${baseId}/assembly/release`, { sub: 'alice', body: {} })).status, 428);
    const badRel = await invoke(router, 'POST', `/models/${baseId}/assembly/release`, { sub: 'alice', body: { confirm: true } });
    assert.equal(badRel.status, 409);
    assert.equal(badRel.payload.error, 'assembly_not_ready');

    // 3. Properly mated two-part assembly (base top at z=+10, cap bottom at z=15-5=+10) passes both coincident & concentric mates
    const goodMate = await invoke(router, 'PUT', `/models/${baseId}/assembly`, {
      sub: 'alice',
      body: {
        title: 'Clamp Assembly',
        tolerance: { standard: 'iso2768-m' },
        instances: [
          { instanceId: 'base', partModelId: baseId, partRevision: 2, transformMm: { tx: 0, ty: 0, tz: 0 } },
          { instanceId: 'cap', partModelId: capId, partRevision: 1, transformMm: { tx: 0, ty: 0, tz: 15 } },
        ],
        constraints: [
          { constraintId: 'seat', kind: 'coincident-face', partA: 'base', faceA: 'top', partB: 'cap', faceB: 'bottom', offsetMm: 0 },
          { constraintId: 'align-z', kind: 'concentric-axis', partA: 'base', partB: 'cap', axis: 'z', toleranceMm: 0.1 },
        ],
      },
    });
    assert.equal(goodMate.status, 200);
    assert.equal(goodMate.payload.evaluation.valid, true);
    assert.equal(goodMate.payload.evaluation.readyToRelease, true);
    assert.deepEqual(goodMate.payload.evaluation.boundsMm, { x: 80, y: 40, z: 30 });
    assert.equal(goodMate.payload.evaluation.totals.totalMassG, 119.1);
    assert.equal(goodMate.payload.evaluation.bom.length, 2);

    // 4. Dimensioned & toleranced SVG drawing carries revision, hash, ISO 2768-m tolerance, BOM, and PASS constraints
    const svgRes = await invoke(router, 'GET', `/models/${baseId}/assembly/drawing.svg`, { sub: 'alice', query: { download: '1' } });
    assert.equal(svgRes.status, 200);
    assert.equal(svgRes.contentType, 'image/svg+xml');
    assert.equal(svgRes.headers['x-oshal-assembly-hash'], goodMate.payload.evaluation.assemblyRevisionHash);
    assert.match(svgRes.headers['content-disposition'], /attachment; filename="assembly-r2-/);
    assert.match(String(svgRes.payload), /ISO 2768-m medium/);
    assert.match(String(svgRes.payload), /80\.0 ±0\.10 mm/);
    assert.match(String(svgRes.payload), /CONSTRAINTS SATISFIED — READY FOR RELEASE/);
    assert.match(String(svgRes.payload), /base \(r2\)/);
    assert.match(String(svgRes.payload), /cap \(r1\)/);

    // 5. Confirmed release persists immutable release record & SVG file on disk
    const rel = await invoke(router, 'POST', `/models/${baseId}/assembly/release`, { sub: 'alice', body: { confirm: true } });
    assert.equal(rel.status, 201);
    assert.match(rel.payload.release.releaseTag, /^rel-[0-9a-f]{8}-1$/);
    assert.match(rel.payload.release.drawingSha256, /^[0-9a-f]{64}$/);
    assert.equal(rel.payload.release.partRevisions.length, 2);

    // 6. Owner isolation: Bob gets 404 on Alice's assembly and drawing
    assert.equal((await invoke(router, 'GET', `/models/${baseId}/assembly`, { sub: 'bob' })).status, 404);
    assert.equal((await invoke(router, 'GET', `/models/${baseId}/assembly/drawing.svg`, { sub: 'bob' })).status, 404);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
