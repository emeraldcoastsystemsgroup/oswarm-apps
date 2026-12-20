import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const pkgDir = path.resolve(here, '..');
const repoRoot = path.resolve(pkgDir, '..');
const toolchainDir = process.env.STORE_CI_TOOLCHAIN || path.join(repoRoot, 'scripts/toolchain');
const toolchainRequire = createRequire(path.join(toolchainDir, 'package.json'));
const { chromium } = toolchainRequire('playwright');

if (!process.env.OSHAL_CORE_ROOT) process.env.OSHAL_CORE_ROOT = toolchainDir;
const { loadRoutes, fakePool } = require('./routes.harness.js');
const E = require(path.join(pkgDir, 'routes', 'engine', 'index.js'));
const { explored } = require('./helpers.js');

test('B8 & B18 Chromium E2E (1440x900 & 412x915): 90° wide door draft in UI + plant-report delete route', async () => {
  const { express, createEmbodiedRoutes, restore } = loadRoutes();
  const pool = fakePool();
  const app = express();
  app.use(express.json({ limit: '4mb' }));
  app.use((req, _res, next) => {
    const hdr = req.headers['x-test-sub'];
    const sub = hdr === 'none' ? null : (typeof hdr === 'string' && hdr ? hdr : 'alice');
    if (sub) req.oidc = { user: { sub }, isAuthenticated: () => true };
    next();
  });
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  app.get('/shared/ui/css/:file', (_req, res) => res.type('text/css').send(''));
  app.get('/shared/ui/js/surface-bridge-client.js', (_req, res) => res.type('application/javascript').send('export function createSurfaceBridgeClient(){return {attach(){},publish(){}};}'));
  app.get('/shared/ui/js/:file', (_req, res) => res.type('application/javascript').send(''));

  // Intercept /tasks/draft on a dedicated pre-explored WorldSim for deterministic instant UI rehearsal,
  // while forwarding all other endpoints (including /capabilities, /app, /assets, DELETE /physics/plant/reports/:id) to the real compiled router!
  const sim = explored(12);
  let lastDraft = null;
  app.get('/api/embodied/state', (_req, res) => res.json({ ...sim.snapshot(), control: { mode: 'autonomous', holder: null, executor: 'idle', taskId: null, latestDraftId: lastDraft?.task_id ?? null } }));
  app.get('/api/embodied/world', (_req, res) => res.json({ simulated: true, ...sim.world.snapshot() }));
  app.get('/api/embodied/world/voxels', (_req, res) => res.json({ res: sim.world.map.res, bounds: sim.world.map.bounds, version: sim.world.map.version, occupied: [], stats: sim.world.map.stats() }));
  app.get('/api/embodied/log', (_req, res) => res.json([]));
  app.get('/api/embodied/tasks', (_req, res) => res.json(lastDraft ? [lastDraft] : []));
  app.get('/api/embodied/tasks/:id', (_req, res) => (lastDraft ? res.json(lastDraft) : res.status(404).end()));
  app.get('/api/embodied/physics/status', (_req, res) => res.json({ backends: ['kinematic', 'physics', 'node'], engine: { connected: false, code: 'unavailable' }, nodes: [] }));
  app.get('/api/embodied/physics/reports', (_req, res) => res.json({ dir: '/reports', reports: [], policies: [] }));
  app.get('/api/embodied/physics/media', (_req, res) => res.json({ schema: E.MEDIUM_PROPERTIES_SCHEMA, engine: null, media: E.allMedia().map(E.mediumView), forceModels: [] }));
  app.post('/api/embodied/tasks/draft', (req, res) => {
    try {
      const plan = E.planFetchFromAppliance(sim, String(req.body.door || 'fridge'), String(req.body.object || 'milk-1'), String(req.body.to || 'island'), req.body.openAngleDeg === undefined ? undefined : { openAngleDeg: Number(req.body.openAngleDeg) });
      const rehearsal = E.validatePlan(sim, plan);
      lastDraft = { task_id: 'b8-wide-draft-1', task: plan.task, title: plan.title, status: 'draft', plan, rehearsal, current_step: 0, failure: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
      res.status(201).json(lastDraft);
    } catch (e) { res.status(422).json({ error: 'plan_refused', message: e.message }); }
  });
  app.use('/api/embodied', createEmbodiedRoutes({ pool, appPackageDir: pkgDir }, { noTimer: true }));

  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ headless: true });

  try {
    // Verify /capabilities advertises maxWideOpenDeg: 90 and DELETE /physics/plant/reports/:projectId enforces auth + validation.
    const caps = await (await fetch(`${baseUrl}/api/embodied/capabilities`)).json();
    const fridgeCap = caps.appliances.find((a) => a.id === 'fridge');
    assert.equal(fridgeCap.maxOpenDeg, 50);
    assert.equal(fridgeCap.maxWideOpenDeg, 90);

    const anonDel = await fetch(`${baseUrl}/api/embodied/physics/plant/reports/lift-1`, { method: 'DELETE', headers: { 'x-test-sub': 'none' } });
    assert.equal(anonDel.status, 401);
    const badDel = await fetch(`${baseUrl}/api/embodied/physics/plant/reports/..bad..`, { method: 'DELETE' });
    assert.equal(badDel.status, 400);
    const okDel = await fetch(`${baseUrl}/api/embodied/physics/plant/reports/lift-1`, { method: 'DELETE' });
    assert.equal(okDel.status, 200);
    const delBody = await okDel.json();
    assert.equal(delBody.deleted, true);
    assert.equal(delBody.project, 'lift-1');

    // Desktop 1440x900
    const deskCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await deskCtx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });

    await page.goto(`${baseUrl}/api/embodied/app`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#task');
    await page.selectOption('#task', 'fetch-from-appliance');
    await page.waitForSelector('#door-angle', { state: 'visible' });
    await page.selectOption('#door-angle', '90');
    await page.click('#draft');
    await page.waitForFunction(() => /two-stage base repositioning/.test(document.getElementById('task-summary')?.textContent || ''), null, { timeout: 10000 });
    assert.match(await page.locator('#rehearsal').textContent(), /Rehearsal OK on a clone/i);
    assert.ok(lastDraft && lastDraft.rehearsal.ok === true && lastDraft.title.includes('90°'));

    const deskOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(deskOverflow <= 1, `desktop overflow ${deskOverflow}px`);
    assert.deepEqual(errors, [], `desktop errors: ${errors.join('; ')}`);
    await deskCtx.close();

    // Phone 412x915
    const phoneCtx = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });
    const pPage = await phoneCtx.newPage();
    const pErrors = [];
    pPage.on('pageerror', (e) => pErrors.push(`pageerror: ${e.message}`));
    pPage.on('console', (m) => { if (m.type() === 'error') pErrors.push(`console: ${m.text()}`); });

    await pPage.goto(`${baseUrl}/api/embodied/app`, { waitUntil: 'domcontentloaded' });
    await pPage.locator('#tab-task').click();
    await pPage.selectOption('#task', 'fetch-from-appliance');
    await pPage.waitForSelector('#door-angle', { state: 'visible' });
    const draftBtnBox = await pPage.locator('#draft').boundingBox();
    assert.ok(draftBtnBox && draftBtnBox.height >= 44, `phone #draft height >= 44px (got ${draftBtnBox?.height})`);

    const phoneOverflow = await pPage.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(phoneOverflow <= 1, `phone overflow ${phoneOverflow}px`);
    assert.deepEqual(pErrors, [], `phone errors: ${pErrors.join('; ')}`);
    await phoneCtx.close();
  } finally {
    await browser.close();
    await new Promise((r) => server.close(r));
    restore();
  }
});
