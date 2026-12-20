'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const Module = require('node:module');
const path = require('node:path');
const { createRequire } = require('node:module');

const PKG = path.resolve(__dirname, '..');
const ROOT = path.resolve(PKG, '..');
const toolchainDir = process.env.STORE_CI_TOOLCHAIN || path.join(ROOT, 'scripts', 'toolchain');
const tcRequire = createRequire(path.join(toolchainDir, 'package.json'));
const express = tcRequire('express');

function loadCadModules() {
  const orig = Module._load;
  Module._load = function patched(req, parent, isMain) {
    if (req === '@/shared/logger') return { createChildLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) };
    if (req === 'express') return express;
    if (req === 'multer') { const m = () => ({ single: () => (_q, _s, n) => n() }); m.memoryStorage = () => ({}); return m; }
    return orig.call(this, req, parent, isMain);
  };
  try {
    return {
      exp: require(path.join(PKG, 'routes', 'model-export.js')),
      routes: require(path.join(PKG, 'routes', 'cad-studio-routes.js')),
    };
  } finally {
    Module._load = orig;
  }
}

const { exp, routes } = loadCadModules();

test('parseModelExportFilters and parseFeatureExportFilters validate inputs, allowlists, arrays, and sorts strictly', () => {
  assert.deepEqual(exp.parseModelExportFilters({ state: 'BUILT', baseKind: 'Box', q: ' Bracket ' }), {
    ok: true, filters: { state: 'built', baseKind: 'box', q: 'Bracket', sort: 'updated_desc' },
  });
  assert.deepEqual(exp.parseModelExportFilters({ sort: 'volume_desc' }), {
    ok: true, filters: { state: null, baseKind: null, q: '', sort: 'volume_desc' },
  });
  assert.equal(exp.parseModelExportFilters({ state: 'bogus' }).ok, false);
  assert.equal(exp.parseModelExportFilters({ baseKind: 'pyramid' }).ok, false);
  assert.equal(exp.parseModelExportFilters({ sort: 'random' }).ok, false);
  assert.equal(exp.parseModelExportFilters({ owner_sub: 'alice' }).ok, false);
  assert.equal(exp.parseModelExportFilters({ q: ['a', 'b'] }).ok, false);
  assert.equal(exp.parseModelExportFilters({ q: 'a'.repeat(121) }).ok, false);

  assert.deepEqual(exp.parseFeatureExportFilters({ type: 'Hole', q: 'mount' }), {
    ok: true, filters: { type: 'hole', q: 'mount' },
  });
  assert.equal(exp.parseFeatureExportFilters({ type: 'bad type!' }).ok, false);
  assert.equal(exp.parseFeatureExportFilters({ extra: '1' }).ok, false);
  assert.equal(exp.parseFeatureExportFilters({ type: ['hole', 'fillet'] }).ok, false);
  assert.equal(exp.parseFeatureExportFilters({ q: 'b'.repeat(121) }).ok, false);
});

test('sortModelSummaries, buildModelsJsonExport, and buildModelDetailJsonExport sort deterministically and omit owner ids', () => {
  const items = [
    {
      modelId: '11111111-1111-4111-8111-111111111111', title: 'Zeta Flange', state: 'built',
      baseKind: 'box', featureCount: 5, revision: 2, volumeMm3: 42000,
      bboxXMm: 80, bboxYMm: 40, bboxZMm: 12,
      createdAt: '2026-12-19T00:00:00Z', updatedAt: '2026-12-19T01:00:00Z',
    },
    {
      modelId: '22222222-2222-4222-8222-222222222222', title: 'Alpha Collar', state: 'draft',
      baseKind: 'cylinder', featureCount: 1, revision: 9, volumeMm3: 1000,
      bboxXMm: 20, bboxYMm: 20, bboxZMm: 10,
      createdAt: '2026-12-19T00:00:00Z', updatedAt: '2026-12-19T03:00:00Z',
    },
  ];
  assert.deepEqual(exp.sortModelSummaries(items, 'updated_desc').map((m) => m.title), ['Alpha Collar', 'Zeta Flange']);
  assert.deepEqual(exp.sortModelSummaries(items, 'updated_asc').map((m) => m.title), ['Zeta Flange', 'Alpha Collar']);
  assert.deepEqual(exp.sortModelSummaries(items, 'title_asc').map((m) => m.title), ['Alpha Collar', 'Zeta Flange']);
  assert.deepEqual(exp.sortModelSummaries(items, 'features_desc').map((m) => m.title), ['Zeta Flange', 'Alpha Collar']);
  assert.deepEqual(exp.sortModelSummaries(items, 'revisions_desc').map((m) => m.title), ['Alpha Collar', 'Zeta Flange']);
  assert.deepEqual(exp.sortModelSummaries(items, 'volume_desc').map((m) => m.title), ['Zeta Flange', 'Alpha Collar']);

  const portfolio = exp.buildModelsJsonExport(items, items, { state: null, baseKind: null, q: '', sort: 'volume_desc' }, '2026-12-19T12:00:00Z');
  assert.equal(portfolio.exported, 'oshal.cad-studio.models');
  assert.equal(portfolio.summary.totalFeatures, 6);

  const detail = exp.buildModelDetailJsonExport({
    model_id: '11111111-1111-4111-8111-111111111111', owner_sub: 'secret-owner-q', title: 'Zeta Flange',
    base: { kind: 'box', sizeX: 80, sizeY: 40, sizeZ: 12 },
    features: [
      { id: 'f1', type: 'hole', label: 'M4', enabled: true, params: { diameterMm: 4.2 } },
      { id: 'f2', type: 'hole', label: 'M5', enabled: true, params: { diameterMm: 5.2 } },
    ],
    revision: 2, state: 'built',
    report: { volumeMm3: 42000, extentsMm: { size: [80, 40, 12] } },
    feature_status: null, failure_reason: null, source: { internalPath: '/tmp/secret' }, settings: {},
    created_at: '2026-12-19T00:00:00Z', updated_at: '2026-12-19T01:00:00Z',
  }, '2026-12-19T12:00:00Z');
  assert.equal(detail.exported, 'oshal.cad-studio.model');
  assert.deepEqual(detail.model.featuresByType, { hole: 2 });
  assert.doesNotMatch(JSON.stringify(detail), /secret-owner-q|internalPath/);
});

test('csvCell, modelsToCsv, and modelFeaturesToCsv neutralize formula prefixes and format RFC-4180 CSV', () => {
  assert.equal(exp.csvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(exp.csvCell('  +CMD()'), "'  +CMD()");
  assert.equal(exp.csvCell('-10'), "'-10");
  assert.equal(exp.csvCell('@evil'), "'@evil");
  assert.equal(exp.csvCell('a,"b"\nc'), '"a,""b"" c"');

  const mCsv = exp.modelsToCsv([
    {
      modelId: '11111111-1111-4111-8111-111111111111', title: '=Bracket A', state: 'built',
      baseKind: 'box', featureCount: 2, revision: 3, volumeMm3: 16000,
      bboxXMm: 80, bboxYMm: 20, bboxZMm: 10,
      createdAt: '2026-12-19T00:00:00Z', updatedAt: '2026-12-19T01:00:00Z',
    },
  ]);
  const mLines = mCsv.trim().split('\r\n');
  assert.equal(mLines.length, 2);
  assert.match(mLines[0], /^model_id,title,state,base_kind,feature_count,revision,volume_mm3,bbox_x_mm,bbox_y_mm,bbox_z_mm,created_at,updated_at$/);
  assert.match(mLines[1], /^11111111-1111-4111-8111-111111111111,'=Bracket A,built,box,2,3,16000\.000,80\.000,20\.000,10\.000,/);

  const fCsv = exp.modelFeaturesToCsv(
    [
      { id: 'f1', type: 'hole', label: '+Mount M4', enabled: true, params: { diameterMm: 4.2, axis: 'z' } },
      { id: 'f2', type: 'fillet', label: 'Edge', enabled: false, params: { radiusMm: 2 } },
    ],
    [{ id: 'f1', ok: true, ms: 14.5 }, { id: 'f2', ok: false, code: 'budget_exceeded', ms: 601.2 }],
    { type: null, q: '' },
  );
  const fLines = fCsv.trim().split('\r\n');
  assert.equal(fLines.length, 3);
  assert.match(fLines[1], /^1,f1,hole,'\+Mount M4,true,ok,14\.5,axis=z; diameterMm=4\.2$/);
  assert.match(fLines[2], /^2,f2,fillet,Edge,false,budget_exceeded,601\.2,radiusMm=2$/);
});

test('compiled CAD Studio routes enforce auth, owner isolation, HEAD parity, and CSV exports', async () => {
  const mBuilt = '11111111-1111-4111-8111-111111111111';
  const mDraft = '22222222-2222-4222-8222-222222222222';
  const rows = [
    {
      model_id: mBuilt, owner_sub: 'alice', title: '=Motor Mount',
      base: { kind: 'box', sizeX: 80, sizeY: 40, sizeZ: 12 },
      features: [
        { id: 'f1', type: 'hole', label: '@Center Bore', enabled: true, params: { diameterMm: 10, axis: 'z' } },
        { id: 'f2', type: 'chamfer', label: 'Top Rim', enabled: true, params: { distanceMm: 1.5 } },
      ],
      revision: 4, state: 'built',
      report: { volumeMm3: 37450.5, extentsMm: { size: [80, 40, 12] } },
      feature_status: [{ id: 'f1', ok: true, ms: 22.4 }, { id: 'f2', ok: true, ms: 11.0 }],
      failure_reason: null, source: {}, settings: { densityGcm3: 1.24 },
      created_at: '2026-12-19T00:00:00Z', updated_at: '2026-12-19T02:00:00Z',
    },
    {
      model_id: mDraft, owner_sub: 'alice', title: 'Cylinder Spacer',
      base: { kind: 'cylinder', radius: 12, height: 15 },
      features: [], revision: 0, state: 'draft',
      report: null, feature_status: null, failure_reason: null, source: {}, settings: { densityGcm3: 1.24 },
      created_at: '2026-12-19T00:00:00Z', updated_at: '2026-12-19T01:00:00Z',
    },
  ];
  const pool = {
    async query(sql, params = []) {
      const q = String(sql);
      if (q.includes('FROM cad_model') && q.includes('model_id = $2')) {
        return { rows: rows.filter((r) => r.owner_sub === params[0] && r.model_id === params[1]) };
      }
      if (q.includes('FROM cad_model')) {
        return { rows: rows.filter((r) => r.owner_sub === params[0]) };
      }
      return { rows: [] };
    },
  };
  const fakeEngine = {
    status: () => ({ connected: true, contacted: true, address: '127.0.0.1:0', buildHash: 'a'.repeat(64) }),
    refreshStatus: async () => ({ connected: true, contacted: true, address: '127.0.0.1:0', buildHash: 'a'.repeat(64) }),
  };

  const app = express();
  app.use((req, _res, next) => {
    if (req.headers['x-test-sub']) req.oshalCallerSub = String(req.headers['x-test-sub']);
    next();
  });
  app.use('/api/cad-studio', routes.createCadStudioRoutes({ pool, appPackageDir: PKG }, { engine: fakeEngine }));
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;

  try {
    // 401 unauthenticated fail-closed (GET & HEAD)
    assert.equal((await fetch(`${base}/api/cad-studio/models/summary`)).status, 401);
    assert.equal((await fetch(`${base}/api/cad-studio/models/export.csv`)).status, 401);
    assert.equal((await fetch(`${base}/api/cad-studio/models/export.json`)).status, 401);
    assert.equal((await fetch(`${base}/api/cad-studio/models/export.json`, { method: 'HEAD' })).status, 401);
    assert.equal((await fetch(`${base}/api/cad-studio/models/${mBuilt}/features/export.csv`)).status, 401);
    assert.equal((await fetch(`${base}/api/cad-studio/models/${mBuilt}/export.json`)).status, 401);

    // UI module served cleanly with nosniff
    const uiResp = await fetch(`${base}/api/cad-studio/assets/cad-export-ui.mjs`);
    assert.equal(uiResp.status, 200);
    assert.equal(uiResp.headers.get('x-content-type-options'), 'nosniff');
    assert.match(await uiResp.text(), /export function mountCadModelExport/);

    // Invalid filter, unknown query key, & bad UUID return 400
    assert.equal((await fetch(`${base}/api/cad-studio/models/summary?state=nope`, { headers: { 'x-test-sub': 'alice' } })).status, 400);
    assert.equal((await fetch(`${base}/api/cad-studio/models/summary?owner_sub=bob`, { headers: { 'x-test-sub': 'alice' } })).status, 400);
    assert.equal((await fetch(`${base}/api/cad-studio/models/export.json?sort=bogus`, { headers: { 'x-test-sub': 'alice' } })).status, 400);
    assert.equal((await fetch(`${base}/api/cad-studio/models/not-a-uuid/features/export.csv`, { headers: { 'x-test-sub': 'alice' } })).status, 400);
    assert.equal((await fetch(`${base}/api/cad-studio/models/${mBuilt}/export.json?extra=1`, { headers: { 'x-test-sub': 'alice' } })).status, 400);

    // Summary JSON + HEAD parity + private, no-store + nosniff
    const sumResp = await fetch(`${base}/api/cad-studio/models/summary?sort=volume_desc`, { headers: { 'x-test-sub': 'alice' } });
    assert.equal(sumResp.status, 200);
    assert.equal(sumResp.headers.get('cache-control'), 'private, no-store');
    assert.equal(sumResp.headers.get('x-content-type-options'), 'nosniff');
    const summary = await sumResp.json();
    assert.equal(summary.total, 2);
    assert.equal(summary.byState.built, 1);
    assert.equal(summary.byState.draft, 1);
    assert.equal(summary.totalFeatures, 2);
    assert.equal(summary.builtWithVolumeCount, 1);
    assert.equal(summary.filters.sort, 'volume_desc');
    assert.equal((await fetch(`${base}/api/cad-studio/models/summary`, { method: 'HEAD', headers: { 'x-test-sub': 'alice' } })).status, 200);

    // Models CSV filtered by state=built&baseKind=box + formula neutralization + HEAD parity
    const csvResp = await fetch(`${base}/api/cad-studio/models/export.csv?state=built&baseKind=box`, { headers: { 'x-test-sub': 'alice' } });
    assert.equal(csvResp.status, 200);
    assert.equal(csvResp.headers.get('content-disposition'), 'attachment; filename="cad-studio-models.csv"');
    assert.equal(csvResp.headers.get('cache-control'), 'private, no-store');
    assert.equal(csvResp.headers.get('x-content-type-options'), 'nosniff');
    const csvText = await csvResp.text();
    assert.equal(csvText.trim().split('\r\n').length, 2);
    assert.match(csvText, /,'=Motor Mount,built,box,2,4,37450\.500,80\.000,40\.000,12\.000,/);
    const headCsv = await fetch(`${base}/api/cad-studio/models/export.csv?state=built`, { method: 'HEAD', headers: { 'x-test-sub': 'alice' } });
    assert.equal(headCsv.status, 200);
    assert.equal(await headCsv.text(), '');

    // Portfolio JSON export sorted by features_desc + owner-free + HEAD parity
    const portfolioResp = await fetch(`${base}/api/cad-studio/models/export.json?sort=features_desc`, { headers: { 'x-test-sub': 'alice' } });
    assert.equal(portfolioResp.status, 200);
    assert.equal(portfolioResp.headers.get('content-disposition'), 'attachment; filename="cad-studio-models.json"');
    assert.equal(portfolioResp.headers.get('cache-control'), 'private, no-store');
    assert.equal(portfolioResp.headers.get('x-content-type-options'), 'nosniff');
    const portfolioText = await portfolioResp.text();
    assert.doesNotMatch(portfolioText, /alice/);
    const portfolio = JSON.parse(portfolioText);
    assert.equal(portfolio.exported, 'oshal.cad-studio.models');
    assert.deepEqual(portfolio.models.map((m) => m.modelId), [mBuilt, mDraft]);
    const headPortfolio = await fetch(`${base}/api/cad-studio/models/export.json`, { method: 'HEAD', headers: { 'x-test-sub': 'alice' } });
    assert.equal(headPortfolio.status, 200);
    assert.equal(await headPortfolio.text(), '');

    // Single-model parametric JSON export + HEAD parity
    const detailResp = await fetch(`${base}/api/cad-studio/models/${mBuilt}/export.json`, { headers: { 'x-test-sub': 'alice' } });
    assert.equal(detailResp.status, 200);
    assert.equal(detailResp.headers.get('content-disposition'), 'attachment; filename="cad-studio-model.json"');
    assert.equal(detailResp.headers.get('cache-control'), 'private, no-store');
    assert.equal(detailResp.headers.get('x-content-type-options'), 'nosniff');
    const detailText = await detailResp.text();
    assert.doesNotMatch(detailText, /alice/);
    const detail = JSON.parse(detailText);
    assert.equal(detail.exported, 'oshal.cad-studio.model');
    assert.deepEqual(detail.model.featuresByType, { hole: 1, chamfer: 1 });
    assert.equal(detail.model.features.length, 2);
    assert.equal((await fetch(`${base}/api/cad-studio/models/${mBuilt}/export.json`, { method: 'HEAD', headers: { 'x-test-sub': 'alice' } })).status, 200);

    // Per-model features CSV filtered by type=hole + HEAD parity
    const featResp = await fetch(`${base}/api/cad-studio/models/${mBuilt}/features/export.csv?type=hole`, { headers: { 'x-test-sub': 'alice' } });
    assert.equal(featResp.status, 200);
    assert.equal(featResp.headers.get('content-disposition'), 'attachment; filename="cad-studio-features.csv"');
    const featText = await featResp.text();
    assert.equal(featText.trim().split('\r\n').length, 2);
    assert.match(featText, /^1,f1,hole,'@Center Bore,true,ok,22\.4,axis=z; diameterMm=10$/m);
    assert.equal((await fetch(`${base}/api/cad-studio/models/${mBuilt}/features/export.csv`, { method: 'HEAD', headers: { 'x-test-sub': 'alice' } })).status, 200);

    // Cross-owner isolation: Bob gets empty summary and 404 on Alice's model features & model JSON
    const bobSum = await (await fetch(`${base}/api/cad-studio/models/summary`, { headers: { 'x-test-sub': 'bob' } })).json();
    assert.equal(bobSum.total, 0);
    assert.equal((await fetch(`${base}/api/cad-studio/models/${mBuilt}/features/export.csv`, { headers: { 'x-test-sub': 'bob' } })).status, 404);
    assert.equal((await fetch(`${base}/api/cad-studio/models/${mBuilt}/export.json`, { headers: { 'x-test-sub': 'bob' } })).status, 404);
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
});
