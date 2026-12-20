'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const PKG = path.resolve(__dirname, '..');
const CIRCUIT_BOUGHT = path.resolve(PKG, '../circuit-lab/catalog/bought-parts.json');

const SAMPLE_STEP = [
  'ISO-10303-21;',
  'HEADER;',
  "FILE_DESCRIPTION(('608-2RS bearing'),'2;1');",
  "FILE_NAME('608-2rs.step','2026-12-19T00:00:00',('owner'),(''), '','oshal','');",
  "FILE_SCHEMA(('AUTOMOTIVE_DESIGN'));",
  'ENDSEC;',
  'DATA;',
  '#1=CARTESIAN_POINT(\'\',(0.,0.,0.));',
  'ENDSEC;',
  'END-ISO-10303-21;',
  '',
].join('\n');

function loadBoughtBom() {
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
    delete require.cache[require.resolve(path.join(PKG, 'routes/bought-bom.js'))];
    return require(path.join(PKG, 'routes/bought-bom.js'));
  } finally {
    Module._load = orig;
  }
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
    statusCode: 200, payload: undefined, contentType: 'application/json', sentFile: null, headersSent: false,
    setHeader(k, v) { headers[k.toLowerCase()] = v; },
    type(t) { this.contentType = t; return this; },
    status(c) { this.statusCode = c; return this; },
    json(p) { this.payload = p; this.headersSent = true; return this; },
    sendFile(f) { this.sentFile = f; this.headersSent = true; return this; },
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
  return { status: res.statusCode, payload: res.payload, headers, contentType: res.contentType, sentFile: res.sentFile };
}

function makeFakePool(initialModels) {
  const rows = new Map(initialModels.map((m) => [m.model_id, structuredClone(m)]));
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
        const settingsIdx = sql.match(/settings = \$(\d+)/);
        if (settingsIdx) m.settings = JSON.parse(params[Number(settingsIdx[1]) - 1]);
        m.updated_at = new Date().toISOString();
        return { rows: [structuredClone(m)] };
      }
      return { rows: [] };
    },
  };
}

test('loadBoughtPartsCatalogAsync reads natively via package.data.read without sibling fallback on refusal, and reads sibling outside native sandbox', async () => {
  const { loadBoughtPartsCatalogAsync } = loadBoughtBom();
  const disk = JSON.parse(fs.readFileSync(CIRCUIT_BOUGHT, 'utf8'));

  const nativeOk = await loadBoughtPartsCatalogAsync({
    appPackageDir: os.tmpdir(),
    readPackageData: async (pkg, name) => {
      assert.equal(pkg, 'circuit-lab');
      assert.equal(name, 'bought-parts-catalog');
      return disk;
    },
  });
  assert.equal(nativeOk.available, true);
  assert.equal(nativeOk.source, 'native');
  assert.equal(nativeOk.automatedRetrieval.enabled, false);
  assert.ok(nativeOk.parts.some((p) => p.id === 'bearing-608-2rs'));

  // Native refusal MUST fail closed even when sibling directory exists beside PKG.
  const nativeRefused = await loadBoughtPartsCatalogAsync({
    appPackageDir: PKG,
    readPackageData: async () => { throw new Error('package circuit-lab not installed'); },
  });
  assert.equal(nativeRefused.available, false);
  assert.equal(nativeRefused.source, 'unavailable');
  assert.deepEqual(nativeRefused.parts, []);

  // Sibling fallback works outside native sandbox, and fails closed when absent.
  const siblingOk = await loadBoughtPartsCatalogAsync({ appPackageDir: PKG });
  assert.equal(siblingOk.available, true);
  assert.equal(siblingOk.source, 'sibling');
  const siblingMissing = await loadBoughtPartsCatalogAsync({ appPackageDir: os.tmpdir() });
  assert.equal(siblingMissing.available, false);
});

test('validateStepAttachment accepts valid ISO-10303-21 STEP and refuses non-STEP files, bad extensions, and bad base64', () => {
  const { validateStepAttachment } = loadBoughtBom();
  const ok = validateStepAttachment('60355K505_608-2RS.step', Buffer.from(SAMPLE_STEP, 'utf8').toString('base64'));
  assert.equal(ok.filename, '60355K505_608-2RS.step');
  assert.match(ok.sha256, /^[0-9a-f]{64}$/);
  assert.equal(ok.bytes.length, Buffer.byteLength(SAMPLE_STEP, 'utf8'));

  assert.throws(() => validateStepAttachment('bearing.stl', Buffer.from(SAMPLE_STEP).toString('base64')), /\.step or \.stp/);
  assert.throws(() => validateStepAttachment('fake.step', Buffer.from('solid fake\nendsolid fake\n').toString('base64')), /ISO-10303-21/);
  assert.throws(() => validateStepAttachment('bad.step', '%%%not-base64%%%'), /valid base64/);
});

test('BOM HTTP routes add bought parts, attach/download person-downloaded STEP, compute unified printed+bought BOM, and enforce owner isolation', async () => {
  const { createBoughtBomRoutes } = loadBoughtBom();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cad-b13-'));
  const modelId = '11111111-1111-4111-8111-111111111111';
  const pool = makeFakePool([{
    model_id: modelId,
    owner_sub: 'alice',
    title: 'Bearing Pillow Block',
    base: { kind: 'box', sizeX: 60, sizeY: 40, sizeZ: 20 },
    features: [],
    revision: 1,
    state: 'built',
    report: { extentsMm: { size: [60, 40, 20] }, massG: 32.5 },
    feature_status: [],
    failure_reason: null,
    source: {},
    settings: { densityGcm3: 1.24 },
    created_at: '2026-12-19T00:00:00.000Z',
    updated_at: '2026-12-19T00:00:00.000Z',
  }]);
  const disk = JSON.parse(fs.readFileSync(CIRCUIT_BOUGHT, 'utf8'));
  const router = createBoughtBomRoutes({
    pool,
    dataRoot: tmp,
    callerSub: (req) => req._sub,
    appPackageDir: PKG,
    readPackageData: async () => disk,
  });

  try {
    // Unauthenticated refused 401
    assert.equal((await invoke(router, 'GET', '/bought-catalog', { sub: null })).status, 401);
    assert.equal((await invoke(router, 'GET', `/models/${modelId}/bom`, { sub: null })).status, 401);

    // Foreign owner refused 404
    assert.equal((await invoke(router, 'GET', `/models/${modelId}/bom`, { sub: 'bob' })).status, 404);

    // Add bought bearing (qty 2) and screws (qty 4)
    const add1 = await invoke(router, 'POST', `/models/${modelId}/bom/bought`, { sub: 'alice', body: { partId: 'bearing-608-2rs', qty: 2 } });
    assert.equal(add1.status, 200);
    assert.equal(add1.payload.bom.rows.length, 2);
    assert.equal(add1.payload.bom.rows[0].kind, 'printed');
    assert.equal(add1.payload.bom.rows[1].kind, 'bought');
    assert.equal(add1.payload.bom.totals.totalMassG, 56.5); // 32.5 + 2*12
    assert.equal(add1.payload.bom.totals.totalApproxUsd, 4.9); // 2*2.45

    // Attaching STEP to non-added part refused 404
    const missingAttach = await invoke(router, 'POST', `/models/${modelId}/bom/bought/shaft-8mm-100mm/step`, {
      sub: 'alice', body: { filename: 'shaft.step', stepBase64: Buffer.from(SAMPLE_STEP).toString('base64') },
    });
    assert.equal(missingAttach.status, 404);

    // Attaching valid ISO-10303-21 STEP succeeds and is downloadable by owner only
    const attached = await invoke(router, 'POST', `/models/${modelId}/bom/bought/bearing-608-2rs/step`, {
      sub: 'alice', body: { filename: '60355K505.step', stepBase64: Buffer.from(SAMPLE_STEP).toString('base64') },
    });
    assert.equal(attached.status, 201);
    assert.equal(attached.payload.attachment.filename, '60355K505.step');
    assert.equal(attached.payload.bom.totals.stepAttachedCount, 1);
    assert.equal(attached.payload.bom.rows[1].stepAttached, true);
    assert.equal(attached.payload.bom.rows[1].stepUrl, `/api/cad-studio/models/${modelId}/bom/bought/bearing-608-2rs/step`);

    const dlAlice = await invoke(router, 'GET', `/models/${modelId}/bom/bought/bearing-608-2rs/step`, { sub: 'alice' });
    assert.equal(dlAlice.status, 200);
    assert.equal(dlAlice.headers['cache-control'], 'private, no-store');
    assert.match(dlAlice.headers['content-disposition'], /attachment; filename="60355K505\.step"/);
    assert.equal(fs.readFileSync(dlAlice.sentFile, 'utf8'), SAMPLE_STEP);

    // Bob cannot read Alice's attached STEP
    assert.equal((await invoke(router, 'GET', `/models/${modelId}/bom/bought/bearing-608-2rs/step`, { sub: 'bob' })).status, 404);

    // Removing the bought row deletes both the BOM entry and its stored STEP file
    const removed = await invoke(router, 'DELETE', `/models/${modelId}/bom/bought/bearing-608-2rs`, { sub: 'alice' });
    assert.equal(removed.status, 200);
    assert.equal(removed.payload.bom.rows.length, 1);
    assert.equal(removed.payload.bom.totals.boughtLineCount, 0);
    assert.equal(fs.existsSync(dlAlice.sentFile), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
