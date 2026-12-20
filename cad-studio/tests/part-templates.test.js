'use strict';

const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');
const test = require('node:test');

const { ContractError, validateBase, validateFeatureList } = require('../routes/feature-contract.js');
const { PART_TEMPLATES, buildPartTemplate, listPartTemplates } = require('../routes/part-templates.js');

const PKG = path.resolve(__dirname, '..');

test('all four practical templates compile cleanly with defaults and pass CAD Studio feature-contract validation', () => {
  const catalog = listPartTemplates();
  assert.deepEqual(catalog.map((t) => t.id), ['mounting-plate', 'l-bracket', 'spacer', 'enclosure']);
  assert.equal(PART_TEMPLATES.length, 4);

  for (const tpl of catalog) {
    const built = buildPartTemplate(tpl.id);
    assert.equal(built.templateId, tpl.id);
    assert.ok(built.title.length > 0);
    assert.doesNotThrow(() => validateBase(built.base), `${tpl.id} base passes validateBase`);
    assert.doesNotThrow(() => validateFeatureList(built.features), `${tpl.id} features pass validateFeatureList`);
    assert.equal(built.summary.featureCount, built.features.length);
    assert.ok(built.summary.minWallMm >= 1.2, `${tpl.id} min wall >= 1.2 mm (${built.summary.minWallMm})`);
    assert.equal(built.summary.extentsMm.length, 3);
  }
});

test('mounting-plate places 4 symmetric through-holes and refuses impossible edge offsets, hole collisions, or corner radii', () => {
  const plate = buildPartTemplate('mounting-plate', { widthMm: 100, depthMm: 80, thicknessMm: 8, holeDiameterMm: 6, edgeOffsetMm: 12, cornerRadiusMm: 5 }, 'Motor Plate');
  assert.equal(plate.title, 'Motor Plate');
  assert.deepEqual(plate.base, { kind: 'box', sizeX: 100, sizeY: 80, sizeZ: 8 });
  const holes = plate.features.filter((f) => f.type === 'hole');
  assert.equal(holes.length, 4);
  assert.deepEqual(holes.map((h) => [h.params.x, h.params.y]), [[-38, -28], [38, -28], [-38, 28], [38, 28]]);

  const sharp = buildPartTemplate('mounting-plate', { cornerRadiusMm: 0 });
  assert.equal(sharp.features.some((f) => f.type === 'fillet'), false, 'cornerRadiusMm=0 omits fillet');

  for (const [params, expectedField] of [
    [{ holeDiameterMm: 10, edgeOffsetMm: 5.5 }, 'edgeOffsetMm'],
    [{ widthMm: 30, holeDiameterMm: 6, edgeOffsetMm: 12 }, 'edgeOffsetMm'],
    [{ depthMm: 30, holeDiameterMm: 6, edgeOffsetMm: 12 }, 'edgeOffsetMm'],
    [{ widthMm: 40, depthMm: 30, cornerRadiusMm: 15 }, 'cornerRadiusMm'],
  ]) {
    assert.throws(
      () => buildPartTemplate('mounting-plate', params),
      (err) => err instanceof ContractError && err.field === expectedField,
      `expected ContractError(${expectedField}) for ${JSON.stringify(params)}`,
    );
  }
});

test('l-bracket builds base + upright flange + 4 holes and refuses short flanges, colliding holes, or over-large fillets', () => {
  const brk = buildPartTemplate('l-bracket', { widthMm: 60, baseDepthMm: 50, uprightHeightMm: 48, thicknessMm: 6, holeDiameterMm: 5, holeInsetMm: 14, filletRadiusMm: 2 });
  assert.deepEqual(brk.summary.extentsMm, [60, 50, 48]);
  assert.equal(brk.features[0].type, 'box-add');
  assert.deepEqual(brk.features[0].params.size, [60, 6, 48]);
  const zHoles = brk.features.filter((f) => f.type === 'hole' && f.params.axis === 'z');
  const yHoles = brk.features.filter((f) => f.type === 'hole' && f.params.axis === 'y');
  assert.equal(zHoles.length, 2);
  assert.equal(yHoles.length, 2);
  assert.equal(zHoles[0].params.y, -3);
  assert.equal(yHoles[0].params.z, 27);

  for (const [params, expectedField] of [
    [{ baseDepthMm: 16, thicknessMm: 8, holeDiameterMm: 6 }, 'baseDepthMm'],
    [{ uprightHeightMm: 16, thicknessMm: 8, holeDiameterMm: 6 }, 'uprightHeightMm'],
    [{ holeDiameterMm: 6, holeInsetMm: 4 }, 'holeInsetMm'],
    [{ widthMm: 30, holeDiameterMm: 6, holeInsetMm: 12 }, 'holeInsetMm'],
    [{ thicknessMm: 4, filletRadiusMm: 2.5 }, 'filletRadiusMm'],
  ]) {
    assert.throws(
      () => buildPartTemplate('l-bracket', params),
      (err) => err instanceof ContractError && err.field === expectedField,
      `expected ContractError(${expectedField}) for ${JSON.stringify(params)}`,
    );
  }
});

test('spacer enforces >= 1.2 mm radial wall and safe chamfer limits', () => {
  const sp = buildPartTemplate('spacer', { outerDiameterMm: 24, innerDiameterMm: 10, heightMm: 20, chamferMm: 1 });
  assert.deepEqual(sp.base, { kind: 'cylinder', diameter: 24, height: 20 });
  assert.equal(sp.summary.minWallMm, 7);
  assert.equal(sp.features.length, 3);

  for (const [params, expectedField] of [
    [{ outerDiameterMm: 12, innerDiameterMm: 10 }, 'innerDiameterMm'],
    [{ outerDiameterMm: 12, innerDiameterMm: 14 }, 'innerDiameterMm'],
    [{ outerDiameterMm: 20, innerDiameterMm: 16, heightMm: 10, chamferMm: 1.5 }, 'chamferMm'],
    [{ outerDiameterMm: 30, innerDiameterMm: 8, heightMm: 4, chamferMm: 2 }, 'chamferMm'],
  ]) {
    assert.throws(
      () => buildPartTemplate('spacer', params),
      (err) => err instanceof ContractError && err.field === expectedField,
      `expected ContractError(${expectedField}) for ${JSON.stringify(params)}`,
    );
  }
});

test('enclosure builds open-top cavity + rear cable port and refuses collapsed walls, thick floors, or oversized ports', () => {
  const enc = buildPartTemplate('enclosure', { widthMm: 100, depthMm: 70, heightMm: 40, wallMm: 3, floorMm: 3, cornerRadiusMm: 4, cableHoleDiameterMm: 12 });
  assert.deepEqual(enc.base, { kind: 'box', sizeX: 100, sizeY: 70, sizeZ: 40 });
  const cavity = enc.features.find((f) => f.type === 'box-cut');
  assert.ok(cavity);
  assert.deepEqual(cavity.params.size, [94, 64, 38]);
  const port = enc.features.find((f) => f.type === 'hole');
  assert.ok(port);
  assert.equal(port.params.axis, 'y');
  assert.equal(port.params.through, false);

  for (const [params, expectedField] of [
    [{ widthMm: 20, wallMm: 7 }, 'wallMm'],
    [{ heightMm: 12, floorMm: 9 }, 'floorMm'],
    [{ widthMm: 40, depthMm: 30, cornerRadiusMm: 10 }, 'cornerRadiusMm'],
    [{ heightMm: 20, floorMm: 4, cableHoleDiameterMm: 14 }, 'cableHoleDiameterMm'],
    [{ cableHoleDiameterMm: 1 }, 'cableHoleDiameterMm'],
  ]) {
    assert.throws(
      () => buildPartTemplate('enclosure', params),
      (err) => err instanceof ContractError && err.field === expectedField,
      `expected ContractError(${expectedField}) for ${JSON.stringify(params)}`,
    );
  }

  assert.throws(() => buildPartTemplate('nonexistent'), (err) => err instanceof ContractError && err.field === 'templateId');
  assert.throws(() => buildPartTemplate('spacer', { bogusMm: 5 }), (err) => err instanceof ContractError && err.field === 'bogusMm');
});

test('HTTP routes serve GET /templates, /capabilities templates, POST /templates/:id/preview (200/400/404), and POST /models from templateId', async () => {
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
  const origLoad = Module._load;
  Module._load = function patched(request, parent, isMain) {
    if (request === 'express') return { Router: routerFactory };
    if (request === 'multer') {
      const m = () => ({ single: () => (_req, _res, next) => next() });
      m.memoryStorage = () => ({});
      return m;
    }
    if (request === '@/shared/logger') {
      return { createChildLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) };
    }
    return origLoad.call(this, request, parent, isMain);
  };
  let createCadStudioRoutes;
  try {
    delete require.cache[require.resolve(path.join(PKG, 'routes/cad-studio-routes.js'))];
    ({ createCadStudioRoutes } = require(path.join(PKG, 'routes/cad-studio-routes.js')));
  } finally {
    Module._load = origLoad;
  }

  const inserted = [];
  const pool = {
    async query(sql, params) {
      if (/INSERT INTO cad_studio_models/i.test(sql)) {
        inserted.push(params);
        return { rows: [] };
      }
      return { rows: [] };
    },
  };
  const engine = {
    status: () => ({ connected: true, address: 'native://engine.exchange', buildHash: 'abc' }),
    refreshStatus: async () => ({ connected: true, address: 'native://engine.exchange', lifecycle: { state: 'ready' } }),
  };
  const router = createCadStudioRoutes({ pool, appPackageDir: PKG }, { engine, engineBuild: 'abc' });

  async function invoke(method, routePath, { params = {}, body = {} } = {}) {
    const req = { method, path: routePath, params, query: {}, body, oidc: { user: { sub: 'alice' } } };
    const res = { statusCode: 200, payload: null, headersSent: false, setHeader() {}, status(c) { this.statusCode = c; return this; }, json(p) { this.payload = p; this.headersSent = true; return this; } };
    for (const layer of router.stack) {
      if (layer.method === 'USE') { await layer.fns[0](req, res, () => {}); if (res.headersSent) return res; }
      if (layer.method === method && layer.path === routePath) {
        for (const fn of layer.fns) { await fn(req, res, () => {}); if (res.headersSent) return res; }
        return res;
      }
    }
    throw new Error(`route not found: ${method} ${routePath}`);
  }

  const tplList = await invoke('GET', '/templates');
  assert.equal(tplList.statusCode, 200);
  assert.deepEqual(tplList.payload.templates.map((t) => t.id), ['mounting-plate', 'l-bracket', 'spacer', 'enclosure']);

  const caps = await invoke('GET', '/capabilities');
  assert.equal(caps.statusCode, 200);
  assert.equal(caps.payload.templates.length, 4);

  const previewOk = await invoke('POST', '/templates/:templateId/preview', { params: { templateId: 'spacer' }, body: { params: { outerDiameterMm: 22, innerDiameterMm: 8, heightMm: 12, chamferMm: 0.5 } } });
  assert.equal(previewOk.statusCode, 200);
  assert.equal(previewOk.payload.base.kind, 'cylinder');
  assert.equal(previewOk.payload.summary.minWallMm, 7);

  const previewBad = await invoke('POST', '/templates/:templateId/preview', { params: { templateId: 'spacer' }, body: { params: { outerDiameterMm: 10, innerDiameterMm: 9 } } });
  assert.equal(previewBad.statusCode, 400);
  assert.equal(previewBad.payload.error, 'invalid_template_params');
  assert.equal(previewBad.payload.field, 'innerDiameterMm');

  const previewMissing = await invoke('POST', '/templates/:templateId/preview', { params: { templateId: 'unknown' } });
  assert.equal(previewMissing.statusCode, 404);
  assert.equal(previewMissing.payload.error, 'template_not_found');

  const createBad = await invoke('POST', '/models', { body: { templateId: 'enclosure', templateParams: { widthMm: 20, wallMm: 8 } } });
  assert.equal(createBad.statusCode, 400);
  assert.equal(createBad.payload.field, 'wallMm');
  assert.equal(inserted.length, 0, 'impossible template constraints write zero DB rows');
});
