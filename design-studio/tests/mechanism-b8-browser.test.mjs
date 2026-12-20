import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire, Module } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG = path.resolve(__dirname, '..');
const TOOLCHAIN_NM = path.resolve(PKG, '..', 'scripts', 'toolchain', 'node_modules');
const require = createRequire(import.meta.url);

function loadToolchain(name) {
  return require(path.join(TOOLCHAIN_NM, name));
}

function installRouteShims() {
  const origResolve = Module._resolveFilename;
  const noop = () => {};
  const loggerStub = { createChildLogger: () => ({ info: noop, warn: noop, error: noop, debug: noop }) };
  const fakeLoggerId = path.join(PKG, '__test_logger_stub__.cjs');
  require.cache[fakeLoggerId] = { id: fakeLoggerId, filename: fakeLoggerId, loaded: true, exports: loggerStub };
  Module._resolveFilename = function patchedResolve(request, parent, isMain, options) {
    if (request === '@/shared/logger') return fakeLoggerId;
    if (request === 'express' || request === 'multer') return origResolve.call(this, path.join(TOOLCHAIN_NM, request), parent, isMain, options);
    return origResolve.call(this, request, parent, isMain, options);
  };
  return () => { Module._resolveFilename = origResolve; delete require.cache[fakeLoggerId]; };
}

function createMemoryPool() {
  const db = { projects: [], bindings: [], closures: [], mechanisms: [] };
  const query = async (sql, params = []) => {
    const q = sql.replace(/\s+/g, ' ').trim();
    if (q.startsWith('INSERT INTO design_project')) {
      const [id, owner_sub, name, brief, phases, created_at, updated_at] = params;
      db.projects.push({ id, owner_sub, name, brief, phases, created_at, updated_at });
      return { rows: [], rowCount: 1 };
    }
    if (q.startsWith('SELECT id, name, brief, phases') && q.includes('AND id = $2')) {
      return { rows: db.projects.filter((r) => r.owner_sub === params[0] && r.id === params[1]) };
    }
    if (q.startsWith('SELECT id, name, brief, phases')) {
      return { rows: db.projects.filter((r) => r.owner_sub === params[0]) };
    }
    if (q.startsWith('UPDATE design_project SET updated_at')) {
      db.projects.filter((r) => r.owner_sub === params[0] && r.id === params[1]).forEach((r) => { r.updated_at = params[2]; });
      return { rows: [], rowCount: 1 };
    }
    if (q.startsWith('UPDATE design_project SET name')) {
      db.projects.filter((r) => r.owner_sub === params[0] && r.id === params[1]).forEach((r) => {
        r.name = params[2]; r.brief = params[3]; r.phases = params[4]; r.updated_at = params[5];
      });
      return { rows: [], rowCount: 1 };
    }
    if (q.startsWith('DELETE FROM design_project')) {
      const before = db.projects.length;
      db.projects = db.projects.filter((r) => !(r.owner_sub === params[0] && r.id === params[1]));
      db.bindings = db.bindings.filter((r) => !(r.owner_sub === params[0] && r.project_id === params[1]));
      db.closures = db.closures.filter((r) => !(r.owner_sub === params[0] && r.project_id === params[1]));
      db.mechanisms = db.mechanisms.filter((r) => !(r.owner_sub === params[0] && r.project_id === params[1]));
      return { rows: [], rowCount: before - db.projects.length };
    }
    return queryChildTables(db, q, params);
  };
  return { query };
}

function queryChildTables(db, q, params) {
  if (q.startsWith('SELECT id, phase, artifact')) {
    return { rows: db.bindings.filter((r) => r.owner_sub === params[0] && r.project_id === params[1]) };
  }
  if (q.startsWith('INSERT INTO design_binding')) {
    const [id, project_id, owner_sub, phase, artifact, revision, bound_at] = params;
    db.bindings.push({ id, project_id, owner_sub, phase, artifact, revision, bound_at });
    return { rows: [], rowCount: 1 };
  }
  if (q.startsWith('SELECT id, phase, step')) {
    return { rows: db.closures.filter((r) => r.owner_sub === params[0] && r.project_id === params[1]) };
  }
  if (q.startsWith('SELECT project_id, phase, step')) {
    return { rows: db.closures.filter((r) => r.owner_sub === params[0]) };
  }
  if (q.startsWith('SELECT id, mechanism, revision')) {
    return { rows: db.mechanisms.filter((r) => r.owner_sub === params[0] && r.project_id === params[1]) };
  }
  if (q.startsWith('INSERT INTO design_mechanism')) {
    const [id, project_id, owner_sub, mechanism, revision, saved_at] = params;
    db.mechanisms.push({ id, project_id, owner_sub, mechanism, revision, saved_at });
    return { rows: [], rowCount: 1 };
  }
  if (q.startsWith('UPDATE design_mechanism')) {
    db.mechanisms.filter((r) => r.owner_sub === params[0] && r.id === params[1]).forEach((r) => {
      r.mechanism = params[2]; r.revision = params[3]; r.saved_at = params[4];
    });
    return { rows: [], rowCount: 1 };
  }
  throw new Error(`Unhandled test SQL: ${q}`);
}

const FIXTURE_MODELS = [
  {
    model_id: '11111111-1111-4111-8111-111111111111',
    title: 'Stand',
    state: 'built',
    revision: 3,
    report: { valid: true, massG: 320, extentsMm: { min: [-50, -40, 0], max: [50, 40, 120] } },
    features: [
      { id: 'pivot-bore', type: 'hole', params: { diameter: 8, axis: 'y', x: 10, z: 95, from: 'front' } },
      { id: 'disabled-bore', type: 'hole', enabled: false, params: { diameter: 6, axis: 'z', x: 0, y: 0 } },
      { id: 'failed-bore', type: 'hole', params: { diameter: 6, axis: 'z', x: 15, y: 0 } },
    ],
    feature_status: [{ id: 'failed-bore', ok: false, error: 'outside solid' }],
  },
  {
    model_id: '22222222-2222-4222-8222-222222222222',
    title: 'Arm',
    state: 'built',
    revision: 2,
    report: { valid: true, massG: 140, extentsMm: { min: [-20, -20, 0], max: [20, 20, 200] } },
    features: [
      { id: 'tip-hole', type: 'hole', params: { diameter: 5, axis: 'z', x: 0, y: 10, from: 'top' } },
    ],
    feature_status: [],
  },
];

function registerMockPeers(app, deletedPlantReports) {
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  app.get('/shared/ui/css/surface-themes.css', (_req, res) => res.type('text/css').send(':root{--bg-primary:#0a0a12;--bg-card:#1c1c30;--text-primary:#eeeef5;--accent-primary:#7c7cff}'));
  app.get('/shared/ui/css/surface-glass.css', (_req, res) => res.type('text/css').send(''));
  app.get('/shared/ui/js/surface-theme.js', (_req, res) => res.type('application/javascript').send(''));
  app.get('/shared/ui/js/surface-bridge-client.js', (_req, res) => res.type('application/javascript').send('export function createSurfaceBridgeClient(){return{attach(){},publish(){}};}'));
  app.get('/shared/ui/js/document-handoff.js', (_req, res) => res.type('application/javascript').send(''));
  app.get('/api/cad-studio/models', (_req, res) => res.json({ models: FIXTURE_MODELS }));
  app.get('/api/cad-studio/capabilities', (_req, res) => res.json({ engine: { status: 'ready' } }));
  app.get('/api/cad-studio/materials', (_req, res) => res.json({ materials: [{ id: 'petg', name: 'PETG' }] }));
  app.get('/api/embodied/build/catalog', (_req, res) => res.json({
    servos: [{ id: 'sts3215-12v', name: 'STS3215 12V', stallNm: 2.942, noLoadRadS: 4.7166, continuousNm: 1.471 }],
    motors: [],
  }));
  app.get('/api/embodied/physics/reports', (_req, res) => res.json({ dir: 'reports', reports: [] }));
  app.delete('/api/embodied/physics/plant/reports/:projectId', (req, res) => {
    deletedPlantReports.push(req.params.projectId);
    res.json({ deleted: true, project: req.params.projectId, removed: 1 });
  });
  app.get('/api/embodied/physics/plant/state', (_req, res) => res.status(404).json({ error: 'not_loaded' }));
  app.get('/api/embodied/physics/plant/train', (_req, res) => res.json({ jobs: [], defaults: { timesteps: 100 } }));
  app.get('/api/embodied/physics/status', (_req, res) => res.json({ ok: true, mode: 'ready' }));
  app.get('/api/circuit-lab/catalog/drivers', (_req, res) => res.json({ drivers: [] }));
  app.get('/api/circuit-lab/designs', (_req, res) => res.json({ designs: [] }));
  app.get('/api/circuit-lab/examples', (_req, res) => res.json({ examples: [] }));
  app.get('/api/circuit-lab/capabilities', (_req, res) => res.json({ engine: { status: 'ready' } }));
  app.get('/api/scan-to-print/printers', (_req, res) => res.json({ printers: [] }));
  app.get('/api/scan-to-print/capabilities', (_req, res) => res.json({ engine: { status: 'ready' } }));
  app.get('/api/scan-to-print/jobs', (_req, res) => res.json({ jobs: [] }));
}

async function startFixtureServer() {
  const restore = installRouteShims();
  const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ds-b8-browser-'));
  const prevDir = process.env.DESIGN_STUDIO_DATA_DIR;
  process.env.DESIGN_STUDIO_DATA_DIR = dataRoot;
  const express = loadToolchain('express');
  const { createDesignStudioRoutes } = require(path.join(PKG, 'routes', 'design-studio-routes.js'));
  const app = express();
  const deletedPlantReports = [];
  app.use(express.json());
  app.use((req, _res, next) => { req.oidc = { user: { sub: 'test-engineer' } }; next(); });
  registerMockPeers(app, deletedPlantReports);
  app.use('/api/design-studio', createDesignStudioRoutes({ pool: createMemoryPool(), appPackageDir: PKG }));
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const close = async () => {
    await new Promise((resolve) => server.close(resolve));
    if (prevDir === undefined) delete process.env.DESIGN_STUDIO_DATA_DIR;
    else process.env.DESIGN_STUDIO_DATA_DIR = prevDir;
    fs.rmSync(dataRoot, { recursive: true, force: true });
    restore();
  };
  return { baseUrl, dataRoot, deletedPlantReports, close };
}

async function apiJson(baseUrl, method, route, body) {
  const res = await fetch(`${baseUrl}/api/design-studio${route}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: await res.json() };
}

async function seedProject(baseUrl, name) {
  const created = await apiJson(baseUrl, 'POST', '/projects', {
    name,
    brief: { what: 'a desktop sensor arm', requirements: ['holds a sensor head'], targets: {} },
    phases: [
      { kind: 'brief', engine: 'reasoned', label: 'Brief', required: true },
      { kind: 'design', engine: 'cad-studio', label: 'Design', required: true },
      { kind: 'simulate', engine: 'embodied', label: 'Simulate', required: true },
      { kind: 'build', engine: 'reasoned', label: 'Build', required: true },
    ],
  });
  assert.equal(created.status, 201);
  const id = created.json.project.id;
  const bound = await apiJson(baseUrl, 'POST', `/projects/${id}/bind`, {
    phase: 'design',
    artifact: {
      engine: 'cad-studio',
      kind: 'cad-models',
      parts: [{ id: 'stand', name: 'Stand' }, { id: 'arm', name: 'Arm' }],
      modelIds: [FIXTURE_MODELS[0].model_id, FIXTURE_MODELS[1].model_id],
      models: [
        { partId: 'stand', modelId: FIXTURE_MODELS[0].model_id },
        { partId: 'arm', modelId: FIXTURE_MODELS[1].model_id },
      ],
    },
  });
  assert.equal(bound.status, 201);
  return id;
}

async function waitReady(page, screen) {
  await page.waitForFunction(
    (expected) => {
      const root = document.getElementById('studio');
      return !!root && root.dataset.ready === '1' && (!expected || root.dataset.screen === expected);
    },
    screen,
    { timeout: 10000 },
  );
}

const SPEC_READS = {
  parts: [{ id: 'stand', massG: 320, extentsMm: [100, 80, 120] }, { id: 'arm', massG: 140, extentsMm: [40, 40, 200] }],
  motors: [{ rowId: 'sts3215-12v', source: 'embodied', stallNm: 2.942, noLoadRadS: 4.7166, continuousNm: 1.471 }],
};

async function verifyDesktopOriginAndReach(page, baseUrl, id) {
  await page.goto(`${baseUrl}/api/design-studio/app#/product/${id}/mechanism`);
  await waitReady(page, 'mechanism');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false, 'desktop 1440x900 zero overflow');
  await page.click('#mech-add-joint');
  await page.fill('#j0-id', 'arm-hinge');
  await page.selectOption('#j0-parent', 'stand');
  await page.selectOption('#j0-child', 'arm');
  await page.selectOption('#j0-type', 'hinge');
  await page.selectOption('#j0-motor', 'sts3215-12v');
  await page.fill('#j0-ratio', '12');

  const anchorValues = await page.locator('#j0-origin-anchor option').evaluateAll((opts) => opts.map((o) => o.value));
  assert.ok(anchorValues.includes('face:top') && anchorValues.includes('hole:pivot-bore'), 'faces and active CAD hole listed');
  assert.ok(!anchorValues.includes('hole:disabled-bore') && !anchorValues.includes('hole:failed-bore'), 'disabled/failed holes excluded');
  await page.selectOption('#j0-origin-anchor', 'face:top');
  assert.deepEqual([await page.inputValue('#j0-origin-x'), await page.inputValue('#j0-origin-y'), await page.inputValue('#j0-origin-z')], ['0', '0', '120']);
  await page.selectOption('#j0-origin-anchor', 'hole:pivot-bore');
  assert.deepEqual([await page.inputValue('#j0-origin-x'), await page.inputValue('#j0-origin-y'), await page.inputValue('#j0-origin-z')], ['10', '40', '95']);

  await page.selectOption('#j0-parent', 'arm');
  const armAnchors = await page.locator('#j0-origin-anchor option').evaluateAll((opts) => opts.map((o) => o.value));
  assert.ok(armAnchors.includes('hole:tip-hole') && !armAnchors.includes('hole:pivot-bore'), 'switching parent refreshes hole anchors');
  await page.selectOption('#j0-parent', 'stand');
  await page.selectOption('#j0-origin-anchor', 'hole:pivot-bore');

  await page.fill('#mech-payload-mass', '0.75');
  await page.selectOption('#mech-payload-part', 'arm');
  await page.check('#mech-task-kind-reach');
  await page.fill('#mech-task-target-x', '180');
  await page.fill('#mech-task-target-y', '-40');
  await page.fill('#mech-task-target-z', '220');
  await page.fill('#mech-task-time', '3');
  assert.match(await page.textContent('#mech-task'), /reach world target \(180, -40, 220\) mm in 3 s/);

  await page.click('#mech-save');
  await waitReady(page, 'product');
  assert.match(await page.textContent('#simulate-stage'), /reach \(180, -40, 220\) mm in 3 s/);
  assert.equal(await page.isDisabled('#act-simulate'), false, 'Build the plant enabled for reach task');
  const reachSpec = await apiJson(baseUrl, 'POST', `/projects/${id}/plant-spec`, SPEC_READS);
  assert.equal(reachSpec.status, 200);
  assert.deepEqual(reachSpec.json.spec.joints[0].originM, [0.01, 0.04, 0.095]);
  assert.deepEqual(reachSpec.json.spec.task, { kind: 'reach', targetM: [0.18, -0.04, 0.22], deltaM: [0.18, -0.04, 0.22], timeS: 3, loadKg: 0.75, line: null });
}

async function verifySwingAndSpec(page, baseUrl, id) {
  await page.goto(`${baseUrl}/api/design-studio/app#/product/${id}/mechanism`);
  await waitReady(page, 'mechanism');
  assert.equal(await page.inputValue('#j0-origin-anchor'), 'hole:pivot-bore', 'saved CAD hole anchor re-selected on load');
  assert.equal(await page.isChecked('#mech-task-kind-reach'), true, 'saved reach kind re-selected on load');
  await page.check('#mech-task-kind-swing');
  await page.fill('#mech-task-angle', '90');
  await page.selectOption('#mech-task-joint', 'arm-hinge');
  await page.fill('#mech-task-time', '2');
  assert.match(await page.textContent('#mech-task'), /swing arm-hinge to 90° in 2 s/);
  await page.click('#mech-save');
  await waitReady(page, 'product');
  assert.match(await page.textContent('#simulate-stage'), /swing arm-hinge 90° in 2 s/);
  assert.equal(await page.isDisabled('#act-simulate'), false, 'Build the plant enabled for swing task');
  const swingSpec = await apiJson(baseUrl, 'POST', `/projects/${id}/plant-spec`, SPEC_READS);
  assert.deepEqual(swingSpec.json.spec.task, { kind: 'swing', angleDeg: 90, angleRad: 1.5708, joint: 'arm-hinge', timeS: 2, loadKg: 0.75, line: null });
}

function attachErrorTracking(page, errors) {
  const EXPECTED_404 = /\/api\/(?:design-studio\/projects\/[^/]+\/mechanism|embodied\/physics\/plant\/state)(?:\?|$)/;
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    if (/Failed to load resource: the server responded with a status of 404/.test(m.text())) return;
    errors.push(`console: ${m.text()}`);
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('response', (res) => {
    if (res.status() >= 400 && !(res.status() === 404 && EXPECTED_404.test(res.url()))) {
      errors.push(`unexpected HTTP ${res.status()} on ${res.url()}`);
    }
  });
}

async function verifyMobileViewport(browser, baseUrl, id, errors) {
  const mobileCtx = await browser.newContext({ viewport: { width: 412, height: 915 } });
  const mobilePage = await mobileCtx.newPage();
  attachErrorTracking(mobilePage, errors);
  await mobilePage.goto(`${baseUrl}/api/design-studio/app#/product/${id}/mechanism`);
  await waitReady(mobilePage, 'mechanism');
  const m = await mobilePage.evaluate(() => {
    const h = (sel) => { const n = document.querySelector(sel); return n ? Math.round(n.getBoundingClientRect().height) : 0; };
    return { overflow: document.documentElement.scrollWidth > window.innerWidth, originPickerH: h('#j0-origin-anchor'), radioH: h('.task-radio'), saveH: h('#mech-save'), addH: h('#mech-add-joint') };
  });
  assert.equal(m.overflow, false, 'mobile 412x915 has zero horizontal overflow');
  assert.ok(m.originPickerH >= 44 && m.radioH >= 44 && m.saveH >= 44 && m.addH >= 44, `mobile controls >= 44px: ${JSON.stringify(m)}`);
  await mobileCtx.close();
}

async function verifyDeletePrintSetCleanup(fixture, page, id, siblingId) {
  const Store = require(path.join(PKG, 'routes', 'print-set-store.js'));
  const Model = require(path.join(PKG, 'routes', 'print-set-model.js'));
  const setInput = Model.validateSetInput({ engine: 'embodied', designRevision: 'r1', designRoute: '/api/embodied/build/hexapod', parts: [{ id: 'stand', name: 'Stand', qty: 1 }], bought: [] });
  const dirDeleted = Store.setDir(fixture.dataRoot, 'test-engineer', id);
  const dirSibling = Store.setDir(fixture.dataRoot, 'test-engineer', siblingId);
  Store.beginSet(dirDeleted, { id, name: 'B8 Sensor Arm' }, setInput);
  Store.beginSet(dirSibling, { id: siblingId, name: 'B8 Sibling Arm' }, setInput);
  await page.goto(`${fixture.baseUrl}/api/design-studio/app#/product/${id}/settings`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#delete-product', { state: 'visible' });
  page.once('dialog', (d) => d.accept());
  await page.click('#delete-product');
  await page.waitForFunction(() => document.getElementById('studio')?.dataset.screen === 'products', null, { timeout: 5000 });
  assert.equal(fs.existsSync(dirDeleted), false, 'deleted project print-set folder removed from disk');
  assert.equal(fs.existsSync(dirSibling), true, 'sibling project print-set folder preserved');
  assert.deepEqual(fixture.deletedPlantReports, [id], 'deleting product also clears its embodied plant reports');
}

test('B8 & B18 E2E (1440x900 desktop & 412x915 mobile): geometry origin picker, reach & swing tasks, plant-spec, and delete cleanup', async () => {
  const { chromium } = loadToolchain('playwright');
  const fixture = await startFixtureServer();
  const browser = await chromium.launch({ headless: true });
  try {
    const id = await seedProject(fixture.baseUrl, 'B8 Sensor Arm');
    const siblingId = await seedProject(fixture.baseUrl, 'B8 Sibling Arm');
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const errors = [];
    attachErrorTracking(page, errors);
    await verifyDesktopOriginAndReach(page, fixture.baseUrl, id);
    await verifySwingAndSpec(page, fixture.baseUrl, id);
    await verifyMobileViewport(browser, fixture.baseUrl, id, errors);
    await verifyDeletePrintSetCleanup(fixture, page, id, siblingId);
    assert.deepEqual(errors, [], `zero console or page errors: ${errors.join('; ')}`);
    await context.close();
  } finally {
    await browser.close();
    await fixture.close();
  }
});
