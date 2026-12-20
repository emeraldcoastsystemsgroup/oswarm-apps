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

function loadCompiledScanRef() {
  const orig = Module._load;
  Module._load = function patched(request, parent, isMain) {
    if (request === 'express') return express;
    if (request === 'multer') { const m = () => ({ single: () => (_q, _s, n) => n() }); m.memoryStorage = () => ({}); return m; }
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

const ADAPTER_STUB = `
export async function bindCadFoundation() {
  return { refresh() {}, flushPending: async () => {}, showPanel() {}, showFeatureForm() {}, showReport() {}, destroy() {} };
}
`;
const STL_V1_STUB = `
window.OSHALStlViewer = {
  apiVersion: 1,
  mount() { return { load() { return { triangles: 12, size: [80, 40, 30] }; }, clear() {}, resize() {}, parseStl() {}, dispose() {} }; },
};
`;

async function startScanRefFixture() {
  const { createScanReferenceRoutes } = loadCompiledScanRef();
  const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cad04-browser-'));
  const rows = new Map();
  let seq = 1;
  const pool = {
    async query(sql, params) {
      if (sql.includes('INSERT INTO cad_model')) {
        const id = `44444444-4444-4444-8444-${String(seq++).padStart(12, '0')}`;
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
        m.revision += 1; m.state = 'built'; m.report = JSON.parse(params[2]); m.feature_status = JSON.parse(params[3]);
        m.updated_at = new Date().toISOString();
        return { rows: [structuredClone(m)] };
      }
      if (sql.includes('UPDATE cad_model SET')) {
        const m = rows.get(params[1]);
        for (const col of ['base', 'source']) {
          const hit = sql.match(new RegExp(`${col} = \\$(\\d+)`));
          if (hit) m[col] = JSON.parse(params[Number(hit[1]) - 1]);
        }
        m.updated_at = new Date().toISOString();
        return { rows: [structuredClone(m)] };
      }
      return { rows: [] };
    },
  };
  const engine = {
    status: () => ({ connected: true, address: 'fake://cad', buildHash: 'fake' }),
    async request(_op, payload) {
      const b = payload.base;
      const sx = Number(b.sizeX), sy = Number(b.sizeY), sz = Number(b.sizeZ);
      return {
        report: { extentsMm: { size: [sx, sy, sz] }, volumeMm3: sx * sy * sz, surfaceAreaMm2: 12000, massG: 119.0, densityGcm3: 1.24, faces: 6, edges: 12, vertices: 8, valid: true, centerOfMassMm: [0, 0, 0] },
        features: [],
        ms: 2,
        exports: { step: 'ISO-10303-21;\nEND-ISO-10303-21;\n', stl: Buffer.alloc(134).toString('base64'), svg: { front: '<svg/>', top: '<svg/>', right: '<svg/>', iso: '<svg/>' } },
      };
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
  app.get('/api/cad-studio/models/:id/artifacts/:key', (_req, res) => res.type('model/stl').send(Buffer.alloc(134)));
  app.get('/api/scan-to-print/artifacts', (_req, res) => res.json({
    items: [{
      name: 'Bracket.stl',
      type: 'model/stl',
      source: '/api/scan-to-print/jobs/11111111-1111-4111-8111-111111111111/artifacts/stl?rev=0123456789abcdef',
      provenance: {
        jobId: '11111111-1111-4111-8111-111111111111',
        title: 'Scanned Bracket',
        revisionTag: '0123456789abcdef',
        units: 'mm',
        nominalMm: { x: 80, y: 40, z: 30 },
        actualMeshMm: { x: 70, y: 40, z: 30 },
        dimensionSources: { x: 'ruler', y: 'derived', z: 'derived' },
        warnings: ['Front and top scale differ by 25%'],
        requiresReview: true,
        manufacturingAccuracyClaimed: false,
      },
    }],
    folders: [],
    nextCursor: null,
  }));
  app.use('/api/cad-studio', createScanReferenceRoutes({ pool, engine, dataRoot, engineBuild: 'fake', callerSub: () => 'alice' }));
  app.use((req, res) => {
    if (req.path.endsWith('.css')) return res.type('text/css').send('');
    if (req.path.endsWith('.js')) return res.type('application/javascript').send('');
    return res.status(200).json({});
  });

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    base: `http://127.0.0.1:${server.address().port}`,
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
  test(`${label}: CAD-04 Reference scan sheet enforces conflict review, builds part, and applies structured 80x40x30 resize`, { timeout: 60000 }, async (t) => {
    const fixture = await startScanRefFixture();
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    t.after(async () => { await context.close(); await fixture.close(); });

    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

    await page.goto(`${fixture.base}/api/cad-studio/app`, { waitUntil: 'load' });
    await page.waitForFunction(() => Boolean(window.CadStudioApp && window.CadScanRefUi));
    await page.evaluate(() => document.getElementById('open-scan-ref').click());
    await page.locator('#scan-ref-sheet[open]').waitFor();

    // Conflict banner visible and Create button disabled until reviewed
    await page.locator('#scan-ref-conflict:not([hidden])').waitFor();
    assert.match(await page.locator('#scan-ref-conflict').textContent(), /80 mm nominal vs 70 mm actual/);
    assert.equal(await page.locator('#scan-ref-create-btn').isDisabled(), true);

    // Check review box and create 70x40x30 editable part first
    await page.selectOption('#scan-ref-basis', 'actual');
    await page.locator('#scan-ref-review-ack').check();
    assert.equal(await page.locator('#scan-ref-create-btn').isDisabled(), false);
    if (isMobile) await page.locator('#scan-ref-create-btn').tap();
    else await page.locator('#scan-ref-create-btn').click();
    await page.waitForFunction(() => Boolean(window.CadStudioApp.getModel()?.source?.kind === 'scan-reference'));

    // Reopen sheet to verify Structured Axis Resize panel appears and resizes to 80 x 40 x 30 mm
    await page.evaluate(() => document.getElementById('open-scan-ref').click());
    await page.locator('#scan-ref-resize-panel:not([hidden])').waitFor();
    await page.fill('#scan-ref-resize-x', '80');
    await page.fill('#scan-ref-resize-y', '40');
    await page.fill('#scan-ref-resize-z', '30');
    if (isMobile) await page.locator('#scan-ref-resize-btn').tap();
    else await page.locator('#scan-ref-resize-btn').click();

    await page.locator('#scan-ref-status:not([hidden])').waitFor();
    assert.match(await page.locator('#scan-ref-status').textContent(), /Rebuilt to 80 × 40 × 30 mm/);

    if (isMobile) {
      for (const sel of ['#scan-ref-select', '#scan-ref-x', '#scan-ref-create-btn', '#scan-ref-resize-btn']) {
        const box = await page.locator(sel).boundingBox();
        assert.ok(box && box.height >= 44, `${sel} height >= 44px on phone, got ${box && box.height}`);
      }
      const fontSize = await page.locator('#scan-ref-x').evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
      assert.ok(fontSize >= 16, `phone input font >= 16px, got ${fontSize}`);
    }

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
    assert.equal(overflow, true, `zero horizontal overflow on ${label}`);
    assert.deepEqual(errors, []);
  });
}
