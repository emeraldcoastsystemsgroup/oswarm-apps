'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');
const { after, before, test } = require('node:test');

const PKG = path.resolve(__dirname, '..');
const TOOLS_DIR = path.join(PKG, 'tools');
const CIRCUIT_BOUGHT = path.resolve(PKG, '../circuit-lab/catalog/bought-parts.json');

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
const { chromium } = loadToolchainModule('playwright');

function loadCompiledBoughtBom() {
  const orig = Module._load;
  Module._load = function patched(request, parent, isMain) {
    if (request === 'express') return express;
    return orig.call(this, request, parent, isMain);
  };
  try {
    delete require.cache[require.resolve(path.join(PKG, 'routes/bought-bom.js'))];
    return require(path.join(PKG, 'routes/bought-bom.js'));
  } finally {
    Module._load = orig;
  }
}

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

const ADAPTER_STUB = `
export async function bindCadFoundation() {
  return { refresh() {}, flushPending: async () => {}, showPanel() {}, showFeatureForm() {}, showReport() {}, destroy() {} };
}
`;
const STL_V1_STUB = `
window.OSHALStlViewer = {
  apiVersion: 1,
  mount() { return { load() { return { triangles: 12, size: [60, 40, 20] }; }, clear() {}, resize() {}, parseStl() {}, dispose() {} }; },
};
`;

async function startBomFixture() {
  const { createBoughtBomRoutes } = loadCompiledBoughtBom();
  const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cad-b13-browser-'));
  const modelId = '33333333-3333-4333-8333-333333333333';
  const model = {
    model_id: modelId,
    owner_sub: 'alice',
    title: 'Bearing Mount',
    base: { kind: 'box', sizeX: 60, sizeY: 40, sizeZ: 20 },
    features: [],
    revision: 1,
    state: 'built',
    report: { extentsMm: { size: [60, 40, 20] }, volumeMm3: 26200, surfaceAreaMm2: 8800, massG: 32.5, densityGcm3: 1.24, faces: 6, edges: 12, vertices: 8, valid: true, centerOfMassMm: [0, 0, 10] },
    feature_status: [],
    failure_reason: null,
    source: {},
    settings: { densityGcm3: 1.24, featureBudgetMs: 60000 },
    artifacts: {},
    created_at: '2026-12-19T00:00:00.000Z',
    updated_at: '2026-12-19T00:00:00.000Z',
  };
  const pool = {
    async query(sql, params) {
      if (sql.includes('SELECT ') && params[0] === 'alice' && params[1] === modelId) return { rows: [structuredClone(model)] };
      if (sql.includes('UPDATE cad_model SET') && params[0] === 'alice' && params[1] === modelId) {
        const m = sql.match(/settings = \$(\d+)/);
        if (m) model.settings = JSON.parse(params[Number(m[1]) - 1]);
        model.updated_at = new Date().toISOString();
        return { rows: [structuredClone(model)] };
      }
      return { rows: [] };
    },
  };
  const catalogDisk = JSON.parse(fs.readFileSync(CIRCUIT_BOUGHT, 'utf8'));
  const app = express();
  app.use(express.json({ limit: '25mb' }));
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  app.get('/shared/ui/js/stl-viewer.js', (_req, res) => res.type('application/javascript').send(STL_V1_STUB));
  app.get('/api/cad-studio/app', (_req, res) => res.type('html').send(fs.readFileSync(path.join(TOOLS_DIR, 'cad-studio.html'), 'utf8')));
  app.get('/api/cad-studio/assets/editor-foundation-adapter.mjs', (_req, res) => res.type('application/javascript').send(ADAPTER_STUB));
  app.get('/api/cad-studio/assets/:file', (req, res) => res.type('application/javascript').send(fs.readFileSync(path.join(TOOLS_DIR, path.basename(req.params.file)), 'utf8')));
  app.get('/api/cad-studio/capabilities', (_req, res) => res.json({ app: 'cad-studio', contract: { features: {}, bases: {} }, templates: [], defaults: { densityGcm3: 1.24, featureBudgetMs: 60000 }, engine: { connected: true, lifecycle: { state: 'ready' } } }));
  app.get('/api/cad-studio/models', (_req, res) => res.json({ models: [model], total: 1, offset: 0, limit: null, nextOffset: null }));
  app.get(`/api/cad-studio/models/${modelId}`, (_req, res) => res.json({ model, revisions: [], engine: { connected: true, lifecycle: { state: 'ready' } } }));
  app.use('/api/cad-studio', createBoughtBomRoutes({
    pool,
    dataRoot,
    callerSub: () => 'alice',
    appPackageDir: PKG,
    readPackageData: async () => catalogDisk,
  }));
  app.use((req, res) => {
    if (req.path.endsWith('.css')) return res.type('text/css').send('');
    if (req.path.endsWith('.js')) return res.type('application/javascript').send('');
    return res.status(200).json({});
  });

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    base: `http://127.0.0.1:${port}`,
    modelId,
    close: async () => {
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
  test(`${label}: Bill of Materials sheet combines printed + bought rows, attaches STEP, and passes ergonomics`, { timeout: 60000 }, async (t) => {
    const fixture = await startBomFixture();
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    t.after(async () => { await context.close(); await fixture.close(); });

    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

    await page.goto(`${fixture.base}/api/cad-studio/app?model=${fixture.modelId}`, { waitUntil: 'load' });
    await page.waitForFunction(() => Boolean(window.CadStudioApp && window.CadBomUi && window.CadStudioApp.getModel()));
    await page.evaluate(() => document.getElementById('open-bom').click());
    await page.locator('#bom-sheet[open]').waitFor();

    // Policy note confirms automated McMaster-Carr retrieval stays off
    assert.match(await page.locator('#bom-policy').textContent(), /McMaster-Carr API retrieval is off/i);
    // Initial printed row is visible
    await page.locator('#bom-rows li[data-bom-kind="printed"]').waitFor();

    // Add 2x 608-2RS bearing
    await page.selectOption('#bom-part-select', 'bearing-608-2rs');
    await page.fill('#bom-qty-input', '2');
    if (isMobile) await page.locator('#bom-add-btn').tap();
    else await page.locator('#bom-add-btn').click();

    await page.locator('#bom-rows li[data-bom-kind="bought"][data-bom-id="bearing-608-2rs"]').waitFor();
    assert.match(await page.locator('#bom-totals').textContent(), /total mass 56\.5 g/);
    assert.match(await page.locator('#bom-totals').textContent(), /bought est\. \$4\.90/);

    // Attach person-downloaded ISO-10303-21 STEP file
    await page.locator('input[data-bom-step-part="bearing-608-2rs"]').setInputFiles({
      name: '60355K505.step',
      mimeType: 'application/step',
      buffer: Buffer.from(SAMPLE_STEP, 'utf8'),
    });
    await page.locator('#bom-rows .bom-step-badge').waitFor();
    assert.match(await page.locator('#bom-rows .bom-step-badge').textContent(), /60355K505\.step/);
    assert.match(await page.locator('#bom-totals').textContent(), /1 STEP attached/);

    // Verify phone touch targets and input font sizes
    if (isMobile) {
      for (const sel of ['#bom-part-select', '#bom-qty-input', '#bom-add-btn', '.bom-upload-label', '.bom-remove-btn']) {
        const box = await page.locator(sel).first().boundingBox();
        assert.ok(box && box.height >= 44, `${sel} height >= 44px on phone, got ${box && box.height}`);
      }
      const fontSize = await page.locator('#bom-qty-input').evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
      assert.ok(fontSize >= 16, `phone input font-size >= 16px, got ${fontSize}`);
    }

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
    assert.equal(overflow, true, `zero horizontal overflow on ${label}`);
    assert.deepEqual(errors, []);
  });
}
