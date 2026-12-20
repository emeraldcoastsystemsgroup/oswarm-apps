import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const dsPkg = path.resolve(here, '..');
const repoRoot = path.resolve(dsPkg, '..');
const toolchainRequire = createRequire(path.join(repoRoot, 'scripts/toolchain/package.json'));
const express = toolchainRequire('express');
const { chromium } = toolchainRequire('playwright');

process.env.OSHAL_CORE_ROOT = path.join(repoRoot, 'scripts/toolchain');
const harness = require('./routes.harness.js');
const cadContract = require(path.join(repoRoot, 'cad-studio', 'routes', 'feature-contract.js'));

const SUB = 'b17-browser-person';

async function startServer(t) {
  const { createDesignStudioRoutes, restore } = harness.loadRoutes();
  const dsPool = harness.fakePool();
  const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ds-b17-e2e-'));
  process.env.DESIGN_STUDIO_DATA_DIR = dataRoot;

  const cadPosts = [];
  const models = [];
  const app = express();
  app.use(express.json({ limit: '2mb' }));
  app.use((req, _res, next) => { req.oidc = { user: { sub: SUB }, isAuthenticated: () => true }; next(); });
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  app.get('/shared/ui/css/:file', (_req, res) => res.type('text/css').send(''));
  app.get('/shared/ui/js/surface-bridge-client.js', (_req, res) => res.type('application/javascript').send('export function createSurfaceBridgeClient(){return {attach(){},publish(){}};}'));
  app.get('/shared/ui/js/:file', (_req, res) => res.type('application/javascript').send(''));
  app.use('/api/design-studio', createDesignStudioRoutes({ pool: dsPool, appPackageDir: dsPkg }));

  // Real CAD Studio contract enforcement on POST /api/cad-studio/models!
  app.post('/api/cad-studio/models', (req, res) => {
    cadPosts.push(req.body);
    try {
      const base = cadContract.validateBase(req.body.base);
      const features = cadContract.validateFeatureList(req.body.features || []);
      const model = {
        model_id: `m-${models.length + 1}`, title: req.body.title, revision: 1, state: 'built',
        base, features: features.map((f) => ({ ...f, status: { ok: true } })),
        report: { watertight: true, triangles: 240, volume_cm3: 42.5, bounding_box_mm: [60, 40, 20] },
      };
      models.push(model);
      res.status(201).json({ model, build: { ok: true, revision: 1 } });
    } catch (err) {
      res.status(400).json({ error: err.message, field: err.field || null });
    }
  });
  app.get('/api/cad-studio/models', (_req, res) => res.json({ models }));
  app.get('/api/cad-studio/models/:id', (req, res) => {
    const found = models.find((m) => m.model_id === req.params.id);
    if (!found) { res.status(404).json({ error: 'not found' }); return; }
    res.json({ model: found });
  });
  app.get('/api/cad-studio/capabilities', (_req, res) => res.json({ engine: { connected: true, contacted: true }, contract: cadContract.describeContract() }));
  app.get('/api/circuit-lab/capabilities', (_req, res) => res.json({ engine: { connected: true, contacted: true } }));
  app.get('/api/circuit-lab/designs', (_req, res) => res.json({ designs: [] }));
  app.get('/api/circuit-lab/examples', (_req, res) => res.json({ examples: [] }));
  app.get('/api/embodied/capabilities', (_req, res) => res.json({ engine: { connected: true, contacted: true } }));
  app.get('/api/embodied/physics/status', (_req, res) => res.json({ engine: { connected: true, contacted: true }, nodes: [] }));
  app.get('/api/embodied/physics/reports', (_req, res) => res.json({ reports: [] }));
  app.get('/api/scan-to-print/capabilities', (_req, res) => res.json({ slicerEngine: { connected: true, contacted: true } }));
  app.get('/api/scan-to-print/printers', (_req, res) => res.json({ printers: [] }));
  app.get('/api/scan-to-print/service/printers', (_req, res) => res.json({ printers: [] }));

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    await new Promise((r) => { server.closeAllConnections?.(); server.close(r); });
    restore();
    fs.rmSync(dataRoot, { recursive: true, force: true });
    delete process.env.DESIGN_STUDIO_DATA_DIR;
  });
  return { baseUrl, cadPosts };
}

let browser;
test.before(async () => { browser = await chromium.launch({ headless: true }); });
test.after(async () => { await browser?.close(); });

test('B17 E2E (1440x900 & 412x915): local-model box + square_cut + flat hole builds in one order and bad order returns contractHint', async (t) => {
  const { baseUrl, cadPosts } = await startServer(t);
  const created = await (await fetch(`${baseUrl}/api/design-studio/projects`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Bracket B17', brief: { what: 'A box with a square cut and one hole', requirements: ['box with square cut and hole'], targets: {} } }),
  })).json();
  const projectId = created.project.id;

  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  t.after(() => ctx.close());
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${baseUrl}/api/design-studio/app#/product/${encodeURIComponent(projectId)}`, { waitUntil: 'networkidle' });
  await page.waitForSelector('#poster-design');

  // Order 1: local-model phrasing (width/depth/height, square_cut, flat hole params) -> MUST succeed in 1 order!
  const goodOrderPromise = fetch(`${baseUrl}/api/design-studio/projects/${projectId}/orders`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      action: 'cad-create',
      input: {
        name: 'Cutout box',
        base: { kind: 'box', width: 60, depth: 40, height: 20 },
        features: [
          { type: 'square_cut', width: 20, depth: 20, height: 10, x: 0, y: 0, z: 15 },
          { type: 'hole', diameter: 6, x: 18, y: 0, through: true },
        ],
      },
    }),
  }).then((r) => r.json());

  const goodRes = await goodOrderPromise;
  assert.equal(goodRes.order.status, 'done', JSON.stringify(goodRes));
  assert.equal(goodRes.order.result.design.bound, true);
  assert.equal(cadPosts.length, 1);
  assert.deepEqual(cadPosts[0].base, { kind: 'box', sizeX: 60, sizeY: 40, sizeZ: 20 });
  assert.deepEqual(cadPosts[0].features, [
    { type: 'box-cut', params: { size: [20, 20, 10], center: [0, 0, 15] } },
    { type: 'hole', params: { diameter: 6, x: 18, y: 0, through: true } },
  ]);

  // Order 2: genuinely missing dimensions -> refused honestly with actionable contractHint!
  const badRes = await (await fetch(`${baseUrl}/api/design-studio/projects/${projectId}/orders`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'cad-create', input: { name: 'Broken box', base: { kind: 'box', width: 60 }, features: [] } }),
  })).json();
  assert.equal(badRes.order.status, 'failed');
  assert.ok(badRes.order.result.contractHint, '400 refusal carries contractHint');
  assert.ok(badRes.order.result.contractHint.featureTypes.includes('box-cut'));
  assert.deepEqual(errors, []);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1), false, 'zero desktop overflow');

  // Phone 412x915 check: zero overflow and >= 44px controls.
  const phone = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });
  t.after(() => phone.close());
  const mPage = await phone.newPage();
  const mErrors = [];
  mPage.on('pageerror', (e) => mErrors.push(e.message));
  await mPage.goto(`${baseUrl}/api/design-studio/app#/product/${encodeURIComponent(projectId)}`, { waitUntil: 'networkidle' });
  await mPage.waitForSelector('#poster-design');
  const m = await mPage.evaluate(() => {
    const btns = [...document.querySelectorAll('button')].filter((b) => {
      const r = b.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
    const minH = btns.length ? Math.min(...btns.map((b) => b.getBoundingClientRect().height)) : 44;
    return { overflow: document.documentElement.scrollWidth > window.innerWidth + 1, minH };
  });
  assert.equal(m.overflow, false, 'zero horizontal overflow at 412x915');
  assert.ok(m.minH >= 44, `phone buttons >= 44px (min=${m.minH})`);
  assert.deepEqual(mErrors, []);
});
