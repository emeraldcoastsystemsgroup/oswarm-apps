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

function loadCompiledReview() {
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

const ADAPTER_STUB = `
export async function bindCadFoundation() {
  return { refresh() {}, flushPending: async () => {}, showPanel() {}, showFeatureForm() {}, showReport() {}, destroy() {} };
}
`;
const STL_V1_STUB = `
window.OSHALStlViewer = {
  apiVersion: 1,
  mount() { return { load() { return { triangles: 12, size: [80, 20, 10] }; }, clear() {}, resize() {}, parseStl() {}, dispose() {} }; },
};
`;

async function startReviewFixture() {
  const { createReviewAnalysisRoutes } = loadCompiledReview();
  const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cad10-browser-'));
  const m1 = '11111111-1111-4111-8111-111111111111';
  const m2 = '22222222-2222-4222-8222-222222222222';
  const rows = new Map([
    [m1, {
      model_id: m1, owner_sub: 'alice', title: 'Beam Primary',
      base: { kind: 'box', sizeX: 80, sizeY: 20, sizeZ: 10 }, features: [], revision: 2, state: 'built',
      report: { extentsMm: { size: [80, 20, 10] }, volumeMm3: 16000, surfaceAreaMm2: 5200, massG: 43.2, densityGcm3: 2.7, faces: 6, edges: 12, vertices: 8, valid: true, centerOfMassMm: [0, 0, 0] },
      feature_status: [], failure_reason: null,
      source: { kind: 'scan-reference', revisionTag: 'scanrev1234', scanActualMeshMm: { x: 78.5, y: 20, z: 10 } },
      settings: { densityGcm3: 2.7, featureBudgetMs: 60000 }, artifacts: {},
      created_at: '2026-12-19T00:00:00Z', updated_at: '2026-12-19T00:00:00Z',
    }],
    [m2, {
      model_id: m2, owner_sub: 'alice', title: 'Beam Slim',
      base: { kind: 'box', sizeX: 80, sizeY: 16, sizeZ: 10 }, features: [], revision: 1, state: 'built',
      report: { extentsMm: { size: [80, 16, 10] }, volumeMm3: 12800, surfaceAreaMm2: 4480, massG: 34.6, densityGcm3: 2.7, faces: 6, edges: 12, vertices: 8, valid: true, centerOfMassMm: [0, 0, 0] },
      feature_status: [], failure_reason: null, source: {},
      settings: { densityGcm3: 2.7, featureBudgetMs: 60000 }, artifacts: {},
      created_at: '2026-12-19T00:00:00Z', updated_at: '2026-12-19T00:00:00Z',
    }],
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

  const app = express();
  app.use(express.json({ limit: '5mb' }));
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  app.get('/shared/ui/js/stl-viewer.js', (_req, res) => res.type('application/javascript').send(STL_V1_STUB));
  app.get('/api/cad-studio/app', (_req, res) => res.type('html').send(fs.readFileSync(path.join(TOOLS_DIR, 'cad-studio.html'), 'utf8')));
  app.get('/api/cad-studio/assets/editor-foundation-adapter.mjs', (_req, res) => res.type('application/javascript').send(ADAPTER_STUB));
  app.get('/api/cad-studio/assets/:file', (req, res) => res.type('application/javascript').send(fs.readFileSync(path.join(TOOLS_DIR, path.basename(req.params.file)), 'utf8')));
  app.get('/api/cad-studio/capabilities', (_req, res) => res.json({ app: 'cad-studio', contract: { features: {}, bases: {} }, templates: [], defaults: { densityGcm3: 1.24, featureBudgetMs: 60000 }, engine: { connected: true, lifecycle: { state: 'ready' } } }));
  app.get('/api/cad-studio/models', (_req, res) => res.json({ models: [...rows.values()], total: rows.size, offset: 0, limit: null, nextOffset: null }));
  app.get('/api/cad-studio/models/:id', (req, res) => res.json({ model: rows.get(req.params.id), revisions: [], engine: { connected: true, lifecycle: { state: 'ready' } } }));
  app.use('/api/cad-studio', createReviewAnalysisRoutes({ pool, dataRoot, callerSub: () => 'alice' }));
  app.use((req, res) => {
    if (req.path.endsWith('.css')) return res.type('text/css').send('');
    if (req.path.endsWith('.js')) return res.type('application/javascript').send('');
    return res.status(200).json({});
  });

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    base: `http://127.0.0.1:${server.address().port}`,
    m1,
    m2,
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
  test(`${label}: CAD-10 Review sheet compares candidates, screens 6061-T6 beam, and releases revision`, { timeout: 60000 }, async (t) => {
    const fixture = await startReviewFixture();
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    t.after(async () => { await context.close(); await fixture.close(); });

    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

    await page.goto(`${fixture.base}/api/cad-studio/app?model=${fixture.m1}`, { waitUntil: 'load' });
    await page.waitForFunction(() => Boolean(window.CadStudioApp && window.CadReviewUi && window.CadStudioApp.getModel()));
    await page.evaluate(() => document.getElementById('open-review').click());
    await page.locator('#review-sheet[open]').waitFor();

    // Scan deviation & ADR-139 specialist workflows render immediately
    await page.waitForFunction(() => /1\.5 mm/.test(document.getElementById('rev-scan-dev').textContent || ''));
    const compatText = await page.locator('#rev-compat-list').textContent();
    assert.match(compatText, /Aero Lab/);
    assert.match(compatText, /Ocean Lab/);
    assert.match(compatText, /Embodied Swarm/);

    // Compare candidate
    await page.locator('#rev-compare-btn').click();
    await page.locator(`#rev-compare-list [data-compare-id="${fixture.m2}"]`).waitFor();
    assert.match(await page.locator('#rev-compare-list').textContent(), /-8\.6 g/);

    // Run 6061-T6 structural screening
    await page.locator('#rev-material').selectOption('al-6061-t6');
    await page.locator('#rev-load-case').selectOption('cantilever-tip');
    await page.locator('#rev-force-n').fill('100');
    await page.locator('#rev-analyze-btn').click();
    await page.locator('#rev-analysis-result [data-analysis-verdict="pass"]').waitFor();
    const resText = await page.locator('#rev-analysis-result').textContent();
    assert.match(resText, /24 MPa/);
    assert.match(resText, /Safety factor 11\.5/);
    assert.match(resText, /not full FEA/i);

    // Release revision
    await page.locator('#rev-release-notes').fill('Wave 41 verified release');
    await page.locator('#rev-release-btn').click();
    await page.locator('#rev-release-list [data-release-tag="rev-2-rel-1"]').waitFor();

    if (isMobile) {
      const checks = await page.evaluate(() => {
        const ids = ['rev-compare-btn', 'rev-analyze-btn', 'rev-release-btn', 'rev-material', 'rev-force-n'];
        const heights = ids.map((id) => ({ id, h: document.getElementById(id).getBoundingClientRect().height }));
        const inputFont = parseFloat(getComputedStyle(document.getElementById('rev-force-n')).fontSize);
        const overflow = document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1;
        return { heights, inputFont, overflow };
      });
      for (const h of checks.heights) assert.ok(h.h >= 44, `${h.id} height ${h.h} < 44px`);
      assert.ok(checks.inputFont >= 16, `phone input font ${checks.inputFont} < 16px`);
      assert.equal(checks.overflow, true, 'zero phone horizontal overflow');
    } else {
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
      assert.equal(overflow, true, 'zero desktop horizontal overflow');
    }
    assert.deepEqual(errors, []);
  });
}
