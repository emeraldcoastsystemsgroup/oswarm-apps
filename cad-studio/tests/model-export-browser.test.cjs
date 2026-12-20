'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');
const { createRequire } = require('node:module');
const { after, before, test } = require('node:test');

const PKG = path.resolve(__dirname, '..');
const ROOT = path.resolve(PKG, '..');
const toolchainDir = process.env.STORE_CI_TOOLCHAIN || path.join(ROOT, 'scripts', 'toolchain');
const tcRequire = createRequire(path.join(toolchainDir, 'package.json'));
const express = tcRequire('express');
const { chromium } = tcRequire('playwright');

function loadCadRoutes() {
  const orig = Module._load;
  Module._load = function patched(req, parent, isMain) {
    if (req === '@/shared/logger') return { createChildLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) };
    if (req === 'express') return express;
    if (req === 'multer') { const m = () => ({ single: () => (_q, _s, n) => n() }); m.memoryStorage = () => ({}); return m; }
    return orig.call(this, req, parent, isMain);
  };
  try {
    return require(path.join(PKG, 'routes', 'cad-studio-routes.js'));
  } finally {
    Module._load = orig;
  }
}

const ADAPTER_STUB = `
export async function bindCadFoundation() {
  return { refresh() {}, flushPending: async () => {}, showPanel() {}, showFeatureForm() {}, showReport() {}, destroy() {} };
}
`;
const STL_V1_STUB = `
window.OSHALStlViewer = {
  apiVersion: 1,
  mount() { return { load() { return { triangles: 12, size: [80, 40, 12] }; }, clear() {}, resize() {}, parseStl() {}, dispose() {} }; },
};
`;

async function startFixture() {
  const { createCadStudioRoutes } = loadCadRoutes();
  const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cad-export-e2e-'));
  const mBuilt = '11111111-1111-4111-8111-111111111111';
  const mDraft = '22222222-2222-4222-8222-222222222222';
  const rows = [
    {
      model_id: mBuilt, owner_sub: 'alice',
      title: '=Servo Bracket <img src=x onerror=window.__xss=1>',
      base: { kind: 'box', sizeX: 80, sizeY: 40, sizeZ: 12 },
      features: [
        { id: 'f1', type: 'hole', label: '+M4 Mount', enabled: true, params: { diameterMm: 4.2, axis: 'z' } },
      ],
      revision: 0, state: 'built',
      report: { volumeMm3: 37450.5, extentsMm: { size: [80, 40, 12] }, faces: 6, edges: 12, vertices: 8, valid: true },
      feature_status: [{ id: 'f1', ok: true, ms: 18.5 }],
      failure_reason: null, source: {}, settings: { densityGcm3: 1.24, featureBudgetMs: 60000 },
      created_at: '2026-12-19T00:00:00Z', updated_at: '2026-12-19T02:00:00Z',
    },
    {
      model_id: mDraft, owner_sub: 'alice', title: 'Draft Spacer',
      base: { kind: 'cylinder', radius: 10, height: 15 },
      features: [], revision: 0, state: 'draft',
      report: null, feature_status: null, failure_reason: null, source: {},
      settings: { densityGcm3: 1.24, featureBudgetMs: 60000 },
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
  app.use(express.json());
  app.use((req, _res, next) => { req.oshalCallerSub = 'alice'; next(); });
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  app.get('/api/cad-studio/assets/editor-foundation-adapter.mjs', (_req, res) => res.type('application/javascript').send(ADAPTER_STUB));
  app.get('/shared/ui/js/stl-viewer.js', (_req, res) => res.type('application/javascript').send(STL_V1_STUB));
  app.get('/shared/ui/js/app-view.js', (_req, res) => res.type('application/javascript').send('window.AppView={boot(){},active(){return false;}};'));
  app.get('/shared/ui/js/document-handoff.js', (_req, res) => res.type('application/javascript').send('export function registerDocumentSession(){return ()=>{};}\n'));
  app.get('/api/artifacts/send-to.js', (_req, res) => res.type('application/javascript').send(''));
  app.use('/api/cad-studio', createCadStudioRoutes({ pool, appPackageDir: PKG }, { dataRoot, engine: fakeEngine }));
  app.use((req, res) => {
    if (req.path.endsWith('.css')) return res.type('text/css').send('');
    if (req.path.endsWith('.js')) return res.type('application/javascript').send('');
    return res.status(200).json({});
  });

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    mBuilt,
    base: `http://127.0.0.1:${server.address().port}`,
    close: async () => {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
      fs.rmSync(dataRoot, { recursive: true, force: true });
    },
  };
}

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

for (const [label, viewport, isMobile] of [
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
  ['phone 412x915', { width: 412, height: 915 }, true],
]) {
  test(`${label}: CAD Studio parts filter, summary, and native CSV exports work cleanly`, { timeout: 60000 }, async (t) => {
    const fixture = await startFixture();
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    t.after(async () => { await context.close(); await fixture.close(); });

    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

    await page.goto(`${fixture.base}/api/cad-studio/app`, { waitUntil: 'load' });
    await page.locator('#cadModelExportBar').waitFor({ state: 'visible' });

    assert.equal(await page.evaluate(() => Boolean(window.__xss)), false, 'XSS payload must stay inert');
    assert.match(await page.locator('#cadModelSummary').textContent(), /2 parts · 1 built · 1 draft/);
    assert.equal(await page.locator('#model-list .model-item:visible').count(), 2);

    // Deterministic sorting reorders DOM buttons and syncs sort query parameter to CSV + JSON links
    await page.selectOption('#cadModelSort', 'updated_asc');
    assert.equal(await page.locator('#model-list .model-item').first().getAttribute('data-model-title'), 'Draft Spacer');
    await page.selectOption('#cadModelSort', 'features_desc');
    assert.match(await page.locator('#model-list .model-item').first().getAttribute('data-model-title'), /Servo Bracket/);
    const jsonListHref = await page.locator('#cadExportModelsJson').getAttribute('href');
    assert.equal(jsonListHref, '/api/cad-studio/models/export.json?sort=features_desc');
    const jsonListResp = await page.request.get(`${fixture.base}${jsonListHref}`);
    assert.equal(jsonListResp.status(), 200);
    assert.equal(jsonListResp.headers()['content-disposition'], 'attachment; filename="cad-studio-models.json"');
    assert.equal(jsonListResp.headers()['cache-control'], 'private, no-store');
    assert.equal(jsonListResp.headers()['x-content-type-options'], 'nosniff');
    const jsonListBody = await jsonListResp.json();
    assert.equal(jsonListBody.exported, 'oshal.cad-studio.models');
    assert.equal(jsonListBody.models[0].modelId, fixture.mBuilt);

    await page.selectOption('#cadModelStateFilter', 'built');
    assert.equal(await page.locator('#model-list .model-item:visible').count(), 1);
    await page.fill('#cadModelSearch', 'Servo');
    const modelsHref = await page.locator('#cadExportModelsCsv').getAttribute('href');
    assert.equal(modelsHref, '/api/cad-studio/models/export.csv?state=built&q=Servo&sort=features_desc');

    const modelsResp = await page.request.get(`${fixture.base}${modelsHref}`);
    assert.equal(modelsResp.status(), 200);
    assert.equal(modelsResp.headers()['content-disposition'], 'attachment; filename="cad-studio-models.csv"');
    const modelsCsv = await modelsResp.text();
    assert.equal(modelsCsv.trim().split('\r\n').length, 2);
    assert.match(modelsCsv, /,'=Servo Bracket <img src=x onerror=window\.__xss=1>,built,box,1,0,37450\.500,80\.000,40\.000,12\.000,/);

    // Open the visible part -> active features CSV + part JSON links appear and pass GET & HEAD
    await page.locator('#model-list .model-item:visible').first().click();
    await page.locator('#cadExportActiveFeaturesCsv').waitFor({ state: 'visible' });
    await page.locator('#cadExportActiveModelJson').waitFor({ state: 'visible' });
    const featHref = await page.locator('#cadExportActiveFeaturesCsv').getAttribute('href');
    assert.equal(featHref, `/api/cad-studio/models/${fixture.mBuilt}/features/export.csv`);
    const featResp = await page.request.get(`${fixture.base}${featHref}`);
    assert.equal(featResp.status(), 200);
    assert.equal(featResp.headers()['content-disposition'], 'attachment; filename="cad-studio-features.csv"');
    assert.match(await featResp.text(), /^1,f1,hole,'\+M4 Mount,true,ok,18\.5,axis=z; diameterMm=4\.2$/m);

    const modelJsonHref = await page.locator('#cadExportActiveModelJson').getAttribute('href');
    assert.equal(modelJsonHref, `/api/cad-studio/models/${fixture.mBuilt}/export.json`);
    const modelHead = await page.request.head(`${fixture.base}${modelJsonHref}`);
    assert.equal(modelHead.status(), 200);
    assert.equal(await modelHead.text(), '');
    const modelJsonResp = await page.request.get(`${fixture.base}${modelJsonHref}`);
    assert.equal(modelJsonResp.status(), 200);
    assert.equal(modelJsonResp.headers()['content-disposition'], 'attachment; filename="cad-studio-model.json"');
    const modelJson = await modelJsonResp.json();
    assert.equal(modelJson.exported, 'oshal.cad-studio.model');
    assert.deepEqual(modelJson.model.featuresByType, { hole: 1 });

    const metrics = await page.evaluate((checkMobile) => {
      const overflow = document.documentElement.scrollWidth - window.innerWidth;
      const bar = document.getElementById('cadModelExportBar');
      const controls = Array.from(bar.querySelectorAll('input, select, a')).filter((el) => !el.hidden);
      const tooSmall = checkMobile ? controls.filter((c) => c.getBoundingClientRect().height < 43.5).map((c) => c.id) : [];
      const tinyFont = checkMobile
        ? Array.from(bar.querySelectorAll('input, select')).filter((c) => parseFloat(getComputedStyle(c).fontSize) < 16).map((c) => c.id)
        : [];
      const skip = document.querySelector('.cs-skip-link');
      const skipCollapsed = skip ? Math.round(skip.getBoundingClientRect().height) <= 2 : false;
      const mainHasTabindex = document.getElementById('cad-workspace')?.getAttribute('tabindex') === '-1';
      return { overflow, tooSmall, tinyFont, skipHref: skip?.getAttribute('href') || '', skipCollapsed, mainHasTabindex };
    }, isMobile);

    assert.ok(metrics.overflow <= 1, `${label}: horizontal overflow ${metrics.overflow}px`);
    assert.equal(metrics.skipHref, '#cad-workspace');
    assert.equal(metrics.skipCollapsed, true);
    assert.equal(metrics.mainHasTabindex, true);
    assert.deepEqual(metrics.tooSmall, [], `${label}: phone controls below 44px`);
    assert.deepEqual(metrics.tinyFont, [], `${label}: mobile input font < 16px`);
    assert.deepEqual(errors, [], `${label}: unexpected console/page errors`);
  });
}
