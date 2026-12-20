import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TOOLCHAIN = path.join(process.env.STORE_CI_TOOLCHAIN || path.resolve(__dirname, '..', '..', 'scripts', 'toolchain'), 'node_modules');
const { chromium } = require(path.join(TOOLCHAIN, 'playwright'));
const { E, runUntilSettled, surfaceAtHeight } = require('./helpers');

const PKG_DIR = path.resolve(__dirname, '..');
const HTML = fs.readFileSync(path.join(PKG_DIR, 'tools', 'embodied.html'), 'utf8');
const JS = fs.readFileSync(path.join(PKG_DIR, 'tools', 'embodied.js'), 'utf8');

/** Build an explored world with both sink dishes and floor clutter for real planning + rehearsal. */
function buildExploredWorld() {
  const scene = E.kitchenScene();
  const floor = { id: 'floor', name: 'Kitchen floor', z: 0, area: { minX: 0.2, maxX: 4.8, minY: 0.2, maxY: 3.8 }, kind: 'floor' };
  scene.surfaces.push(floor);
  scene.objects.push(
    E.objectOn('floor-mug', 'mug', floor, 1.15, 2.25),
    E.objectOn('floor-bowl', 'bowl', floor, 3.65, 1.35),
  );
  const sim = new E.WorldSim({ scene });
  const control = new E.ControlAuthority(sim, () => {});
  control.execute(E.planExplore(sim, 12), 'alice');
  assert.equal(runUntilSettled(control, sim, 1800), 'done', control.executor.failure ?? '');
  sim.world.refresh();
  return sim;
}

/** Read a JSON POST body from an HTTP request. */
function readJson(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { resolve({}); }
    });
  });
}

/** Start a loopback HTTP server serving the real surface backed by the real compiled engine. */
function startServer(sim) {
  let seq = 0;
  const control = { mode: 'idle', holder: null, executor: 'idle', taskId: null, stepIndex: -1, currentStep: null, stepsTotal: 0, failure: null, lastObservation: null, pendingWrites: 0 };
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const p = url.pathname;
    const json = (code, body) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (p === '/api/embodied/app') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(HTML); return; }
    if (p === '/api/embodied/assets/embodied.js') { res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' }); res.end(JS); return; }
    if (p.startsWith('/shared/ui/')) { res.writeHead(200, { 'Content-Type': p.endsWith('.css') ? 'text/css' : 'application/javascript' }); res.end(''); return; }
    if (p === '/api/embodied/state') { json(200, { ...sim.snapshot(), control }); return; }
    if (p === '/api/embodied/world/voxels') { const m = sim.world.map; json(200, { res: m.res, bounds: m.bounds, version: m.version, occupied: m.occupiedList(), stats: m.stats() }); return; }
    if (p === '/api/embodied/picture') { const sensor = url.searchParams.get('sensor') === 'wrist' ? 'wrist' : 'drone'; const pic = sim.picture(sensor); json(200, { simulated: true, sensor, width: pic.width, height: pic.height, rgb: Buffer.from(pic.rgb).toString('base64'), camera: pic.camera, returns: pic.sweep.hits.length }); return; }
    if (p === '/api/embodied/log') { json(200, []); return; }
    if (p === '/api/embodied/tasks' && req.method === 'GET') { json(200, []); return; }
    if (p === '/api/embodied/capabilities') { json(200, { app: 'embodied', simulated: true, tasks: ['explore', 'clear-surface', 'fetch-from-appliance', 'fetch-object', 'tidy-floor'], scenarios: E.listScenarios() }); return; }
    if (p === '/api/embodied/build/drone') { json(200, { simulated: true, generated: true, ...E.buildDrone(url.searchParams.get('fit') || 'recon-mini') }); return; }
    if (p === '/api/embodied/build/arm') { json(200, { simulated: true, generated: true, ...E.buildArm(url.searchParams.get('fit') || 'desk-6') }); return; }
    if (p === '/api/embodied/physics/status') { json(200, { backends: ['kinematic', 'physics', 'node'], engine: { connected: false, code: 'unavailable' }, nodes: [] }); return; }
    if (p === '/api/embodied/physics/reports') { json(200, { dir: '/reports', reports: [], policies: [] }); return; }
    if (p === '/api/embodied/physics/media') { json(200, { schema: E.MEDIUM_PROPERTIES_SCHEMA, engine: null, media: E.allMedia().map(E.mediumView), forceModels: [] }); return; }
    if (p === '/api/embodied/tasks/draft' && req.method === 'POST') {
      const body = await readJson(req);
      try {
        const plan = body.task === 'fetch-object' ? E.planFetchObject(sim, String(body.object || ''), String(body.to || ''))
          : body.task === 'tidy-floor' ? E.planTidyFloor(sim, String(body.to || ''))
            : E.planClearSurface(sim, String(body.from || ''), String(body.to || ''));
        const rehearsal = E.validatePlan(sim, plan);
        json(201, { task_id: `task-${++seq}`, task: plan.task, title: plan.title, status: 'draft', plan, rehearsal });
      } catch (err) {
        json(422, { error: 'plan_refused', message: err instanceof Error ? err.message : String(err) });
      }
      return;
    }
    json(404, { error: 'not_found', path: p });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({
    base: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((done) => server.close(done)),
  })));
}

test('fetch-object and tidy-floor draft and rehearse cleanly at 1440x900 desktop and 412x915 phone', { timeout: 90000 }, async (t) => {
  const sim = buildExploredWorld();
  const counter = surfaceAtHeight(sim, 0.90);
  const basin = surfaceAtHeight(sim, 0.72);
  const basinPlate = sim.world.objectsOn(basin.id).find((o) => o.guess === 'plate');
  assert.ok(counter && basin && basinPlate, 'explored world has counter, basin and plate');

  const srv = await startServer(sim);
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); await srv.close(); });

  const errors = [];
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console.error: ${m.text()}`); });

  await page.goto(`${srv.base}/api/embodied/app`, { waitUntil: 'domcontentloaded' });
  await page.locator('#world-stats').filter({ hasText: /% of the room known/ }).waitFor({ timeout: 10000 });
  await page.locator('#fetch-object option').first().waitFor({ state: 'attached', timeout: 10000 });

  // 1. Desktop: Fetch a discovered object
  await page.selectOption('#task', 'fetch-object');
  assert.equal(await page.locator('#fetch-object').isVisible(), true, '#fetch-object visible for fetch-object');
  assert.equal(await page.locator('#to').isVisible(), true, '#to visible for fetch-object');
  assert.equal(await page.locator('#from').isVisible(), false, '#from hidden for fetch-object');
  await page.selectOption('#fetch-object', basinPlate.id);
  await page.selectOption('#to', counter.id);
  await page.click('#draft');
  await page.locator('#rehearsal').filter({ hasText: 'Rehearsal OK on a clone' }).waitFor({ timeout: 20000 });
  assert.match(await page.locator('#task-summary').textContent(), /Fetch .* onto /);
  assert.ok((await page.locator('#steps li').count()) > 10, 'step list rendered for fetch-object');
  assert.equal(await page.locator('#execute').isDisabled(), false, 'Execute unlocks after passing rehearsal');

  // 2. Desktop: Tidy floor onto a surface (auto-prefers elevated surface when #to sits on floor)
  const floor = surfaceAtHeight(sim, 0.0);
  await page.selectOption('#to', floor.id);
  await page.selectOption('#task', 'tidy-floor');
  const autoTo = await page.locator('#to').inputValue();
  assert.notEqual(autoTo, floor.id, 'switching to tidy-floor shifts #to away from floor onto an elevated surface');
  await page.selectOption('#to', counter.id);
  await page.click('#draft');
  await page.locator('#rehearsal').filter({ hasText: 'Rehearsal OK on a clone' }).waitFor({ timeout: 20000 });
  assert.match(await page.locator('#task-summary').textContent(), /Tidy the floor onto /);
  assert.ok((await page.locator('#steps li').count()) > 20, 'step list rendered for tidy-floor');

  const deskOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.equal(deskOverflow, 0, 'zero horizontal overflow at 1440x900');

  // 3. Phone 412x915: open Task sheet, draft tidy-floor, verify >= 44px button and zero overflow
  const phoneCtx = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });
  const phonePage = await phoneCtx.newPage();
  phonePage.on('pageerror', (e) => errors.push(`phone pageerror: ${e.message}`));
  phonePage.on('console', (m) => { if (m.type() === 'error') errors.push(`phone console.error: ${m.text()}`); });

  await phonePage.goto(`${srv.base}/api/embodied/app`, { waitUntil: 'domcontentloaded' });
  await phonePage.locator('#world-stats').filter({ hasText: /% of the room known/ }).waitFor({ timeout: 10000 });
  await phonePage.click('#tab-task');
  await phonePage.locator('#task-panel.open').waitFor({ timeout: 5000 });
  await phonePage.selectOption('#task', 'tidy-floor');
  await phonePage.selectOption('#to', counter.id);
  const draftBox = await phonePage.locator('#draft').boundingBox();
  assert.ok(draftBox && draftBox.height >= 44, `phone #draft height >= 44px, got ${draftBox && draftBox.height}`);
  await phonePage.click('#draft');
  await phonePage.locator('#rehearsal').filter({ hasText: 'Rehearsal OK on a clone' }).waitFor({ timeout: 20000 });
  const phoneOverflow = await phonePage.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.equal(phoneOverflow, 0, 'zero horizontal overflow at 412x915');
  assert.deepEqual(errors, [], `zero console/page errors, got: ${errors.join('; ')}`);
  await phoneCtx.close();
  await context.close();
});
