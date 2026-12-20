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

function loadCompiledAssemblies() {
  const orig = Module._load;
  Module._load = function patched(request, parent, isMain) {
    if (request === 'express') return express;
    return orig.call(this, request, parent, isMain);
  };
  try {
    delete require.cache[require.resolve(path.join(PKG, 'routes/assemblies-drawings.js'))];
    return require(path.join(PKG, 'routes/assemblies-drawings.js'));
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
  mount() { return { load() { return { triangles: 12, size: [80, 40, 20] }; }, clear() {}, resize() {}, parseStl() {}, dispose() {} }; },
};
`;

async function startAssemblyFixture() {
  const { createAssemblyRoutes } = loadCompiledAssemblies();
  const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cad09-browser-'));
  const baseId = '11111111-1111-4111-8111-111111111111';
  const capId = '22222222-2222-4222-8222-222222222222';
  const rows = new Map([
    [baseId, {
      model_id: baseId, owner_sub: 'alice', title: 'Base Block',
      base: { kind: 'box', sizeX: 80, sizeY: 40, sizeZ: 20 }, features: [], revision: 1, state: 'built',
      report: { extentsMm: { size: [80, 40, 20] }, volumeMm3: 64000, surfaceAreaMm2: 11200, massG: 79.4, densityGcm3: 1.24, faces: 6, edges: 12, vertices: 8, valid: true, centerOfMassMm: [0, 0, 0] },
      feature_status: [], failure_reason: null, source: {}, settings: { densityGcm3: 1.24, featureBudgetMs: 60000 }, artifacts: {},
      created_at: '2026-12-19T00:00:00Z', updated_at: '2026-12-19T00:00:00Z',
    }],
    [capId, {
      model_id: capId, owner_sub: 'alice', title: 'Top Plate',
      base: { kind: 'box', sizeX: 80, sizeY: 40, sizeZ: 10 }, features: [], revision: 1, state: 'built',
      report: { extentsMm: { size: [80, 40, 10] }, volumeMm3: 32000, surfaceAreaMm2: 8800, massG: 39.7, densityGcm3: 1.24, faces: 6, edges: 12, vertices: 8, valid: true, centerOfMassMm: [0, 0, 0] },
      feature_status: [], failure_reason: null, source: {}, settings: { densityGcm3: 1.24, featureBudgetMs: 60000 }, artifacts: {},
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
  app.use('/api/cad-studio', createAssemblyRoutes({ pool, dataRoot, callerSub: () => 'alice' }));
  app.use((req, res) => {
    if (req.path.endsWith('.css')) return res.type('text/css').send('');
    if (req.path.endsWith('.js')) return res.type('application/javascript').send('');
    return res.status(200).json({});
  });

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    base: `http://127.0.0.1:${server.address().port}`,
    baseId,
    capId,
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
  test(`${label}: CAD-09 Assembly & drawing sheet mates two parts, renders dimensioned SVG, and releases cleanly`, { timeout: 60000 }, async (t) => {
    const fixture = await startAssemblyFixture();
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    t.after(async () => { await context.close(); await fixture.close(); });

    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

    await page.goto(`${fixture.base}/api/cad-studio/app?model=${fixture.baseId}`, { waitUntil: 'load' });
    await page.waitForFunction(() => Boolean(window.CadStudioApp && window.CadAssemblyUi && window.CadStudioApp.getModel()));
    await page.evaluate(() => document.getElementById('open-assembly').click());
    await page.locator('#assembly-sheet[open]').waitFor();

    // Add Top Plate at tz=15 (base top z=10, cap bottom 15-5=10 -> exact coincident mate)
    await page.selectOption('#asm-part-select', fixture.capId);
    await page.fill('#asm-part-tz', '15');
    if (isMobile) await page.locator('#asm-add-instance').tap();
    else await page.locator('#asm-add-instance').click();
    await page.locator('#asm-instances li[data-asm-instance="part-2"]').waitFor();

    // Add coincident-face constraint
    await page.selectOption('#asm-mate-kind', 'coincident-face');
    if (isMobile) await page.locator('#asm-add-constraint').tap();
    else await page.locator('#asm-add-constraint').click();
    await page.locator('#asm-constraints li[data-asm-constraint="mate-1"]').waitFor();
    assert.match(await page.locator('#asm-constraints').textContent(), /PASS/);
    assert.match(await page.locator('#asm-summary').textContent(), /80 × 40 × 30 mm/);
    assert.match(await page.locator('#asm-summary').textContent(), /Ready for release/);

    // Verify SVG drawing loaded and Release assembly export succeeds
    await page.locator('#asm-drawing-img:not([hidden])').waitFor();
    assert.equal(await page.locator('#asm-release-btn').isDisabled(), false);
    if (isMobile) await page.locator('#asm-release-btn').tap();
    else await page.locator('#asm-release-btn').click();
    await page.locator('#asm-release-note').filter({ hasText: /Released rel-/ }).waitFor();

    if (isMobile) {
      for (const sel of ['#asm-tolerance', '#asm-part-select', '#asm-part-tz', '#asm-add-instance', '#asm-add-constraint', '#asm-release-btn']) {
        const box = await page.locator(sel).boundingBox();
        assert.ok(box && box.height >= 44, `${sel} height >= 44px on phone, got ${box && box.height}`);
      }
      const fontSize = await page.locator('#asm-part-tz').evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
      assert.ok(fontSize >= 16, `phone input font >= 16px, got ${fontSize}`);
    }

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
    assert.equal(overflow, true, `zero horizontal overflow on ${label}`);
    assert.deepEqual(errors, []);
  });
}
