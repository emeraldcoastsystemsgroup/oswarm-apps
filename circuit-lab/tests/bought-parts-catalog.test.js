'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const test = require('node:test');

const PKG = path.resolve(__dirname, '..');
const { buildCombinedBom, listBoughtParts, loadBoughtCatalog, validateBoughtCatalog } = require('../routes/bought-catalog.js');

function loadCircuitRoutes() {
  const routerFactory = () => {
    const stack = [];
    const r = {
      stack,
      param: () => r,
      use: (p, sub) => {
        if (typeof p === 'string' && sub?.stack) for (const layer of sub.stack) stack.push({ ...layer, path: p + layer.path });
        else if (p?.stack) for (const layer of p.stack) stack.push(layer);
        else if (typeof p === 'function') stack.push({ method: 'USE', path: '', fns: [p] });
        return r;
      },
    };
    for (const m of ['get', 'post', 'put', 'patch', 'delete']) {
      r[m] = (p, ...fns) => { stack.push({ method: m.toUpperCase(), path: p, fns }); return r; };
    }
    return r;
  };
  const orig = Module._load;
  Module._load = function patched(request, parent, isMain) {
    if (request === 'express') return { Router: routerFactory };
    if (request === '@/shared/logger') return { createChildLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) };
    return orig.call(this, request, parent, isMain);
  };
  try {
    delete require.cache[require.resolve(path.join(PKG, 'routes/circuit-lab-routes.js'))];
    return require(path.join(PKG, 'routes/circuit-lab-routes.js'));
  } finally {
    Module._load = orig;
  }
}

test('catalog/bought-parts.json validates with kind=bought rows, https sourceUrl, positive mass/price, and automatedRetrieval=false', () => {
  const catalog = loadBoughtCatalog(path.join(PKG, 'catalog/bought-parts.json'));
  assert.equal(catalog.schemaVersion, 1);
  assert.equal(catalog.automatedRetrieval.enabled, false);
  assert.match(catalog.automatedRetrieval.vendor, /McMaster/i);
  assert.ok(catalog.parts.length >= 5);
  for (const row of catalog.parts) {
    assert.equal(row.kind, 'bought');
    assert.ok(Object.keys(row.dimensionsMm).length > 0);
    assert.ok(row.massG > 0);
    assert.ok(row.approxUsd > 0);
    assert.match(row.sourceUrl, /^https:\/\//);
  }
  assert.equal(listBoughtParts(catalog.parts, 'bearing').length, 1);
  assert.equal(listBoughtParts(catalog.parts, 'fastener').length, 2);
});

test('validateBoughtCatalog fails closed on enabled automatedRetrieval, non-https sourceUrl, wrong kind, or duplicate id', () => {
  const base = JSON.parse(fs.readFileSync(path.join(PKG, 'catalog/bought-parts.json'), 'utf8'));
  assert.throws(() => validateBoughtCatalog({ ...base, automatedRetrieval: { ...base.automatedRetrieval, enabled: true } }), /enabled must remain false/);
  assert.throws(() => validateBoughtCatalog({ ...base, parts: [{ ...base.parts[0], kind: 'printed' }] }), /kind must be "bought"/);
  assert.throws(() => validateBoughtCatalog({ ...base, parts: [{ ...base.parts[0], sourceUrl: 'http://example.com/part' }] }), /must use https/);
  assert.throws(() => validateBoughtCatalog({ ...base, parts: [base.parts[0], base.parts[0]] }), /duplicate id/);
});

test('oshal-app.yaml dataExports.bought-parts-catalog matches catalog/bought-parts.json and declares cad-studio consumer', () => {
  const manifest = fs.readFileSync(path.join(PKG, 'oshal-app.yaml'), 'utf8');
  const match = manifest.match(/bought-parts-catalog:\n\s+consumers:\s*\[([^\]]+)\]\n\s+value:\s*(\{[^\n]+\})/);
  assert.ok(match, 'manifest declares dataExports.bought-parts-catalog with inline value');
  assert.ok(match[1].split(',').map((s) => s.trim()).includes('cad-studio'));
  const exported = JSON.parse(match[2]);
  const disk = JSON.parse(fs.readFileSync(path.join(PKG, 'catalog/bought-parts.json'), 'utf8'));
  assert.deepEqual(exported, disk);
  assert.ok(Buffer.byteLength(match[2], 'utf8') < 16384, 'export stays under the 16 KiB native dataExport ceiling');
});

test('buildCombinedBom lists printed and bought rows together with combined mass and cost', () => {
  const catalog = loadBoughtCatalog(path.join(PKG, 'catalog/bought-parts.json'));
  const bom = buildCombinedBom(
    [{ id: 'plate-r1', name: 'Bearing Block', qty: 1, massG: 24.5, approxUsd: 1.2 }],
    [{ partId: 'bearing-608-2rs', qty: 2, stepAttached: true }, { partId: 'screw-m3x12-shcs', qty: 4, stepAttached: false }],
    catalog,
  );
  assert.equal(bom.rows.length, 3);
  assert.equal(bom.rows[0].kind, 'printed');
  assert.equal(bom.rows[1].kind, 'bought');
  assert.equal(bom.rows[1].stepAttached, true);
  assert.equal(bom.rows[1].totalMassG, 24);
  assert.equal(bom.totalMassG, 52.9);
  assert.equal(bom.totalApproxUsd, 6.66);
  assert.throws(() => buildCombinedBom([], [{ partId: 'nonexistent', qty: 1 }], catalog), /Unknown bought part/);
});

test('GET /catalog/bought-parts serves validated bought parts, filters category, and refuses invalid category', async () => {
  const { createCircuitLabRoutes } = loadCircuitRoutes();
  const pool = { async query() { return { rows: [] }; } };
  const engine = {
    status: () => ({ connected: true, address: 'native://engine.exchange', buildHash: 'abc' }),
    refreshStatus: async () => ({ connected: true, address: 'native://engine.exchange', lifecycle: { state: 'ready' } }),
  };
  const router = createCircuitLabRoutes({ pool, appPackageDir: PKG }, { engine, engineBuild: 'abc' });
  const layer = router.stack.find((l) => l.method === 'GET' && l.path === '/catalog/bought-parts');
  assert.ok(layer);

  const run = (query) => {
    const res = { statusCode: 200, payload: null, status(c) { this.statusCode = c; return this; }, json(p) { this.payload = p; } };
    layer.fns[0]({ query }, res, () => {});
    return res;
  };
  const all = run({});
  assert.equal(all.statusCode, 200);
  assert.equal(all.payload.automatedRetrieval.enabled, false);
  assert.ok(all.payload.parts.length >= 5);

  const bearings = run({ category: 'bearing' });
  assert.equal(bearings.statusCode, 200);
  assert.equal(bearings.payload.parts.length, 1);
  assert.equal(bearings.payload.parts[0].id, 'bearing-608-2rs');

  const bad = run({ category: 'bogus' });
  assert.equal(bad.statusCode, 400);
  assert.equal(bad.payload.field, 'category');
});
