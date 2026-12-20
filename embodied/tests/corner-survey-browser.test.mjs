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
const { E, explored, runUntilSettled, surfaceAtHeight } = require('./helpers');

const PKG_DIR = path.resolve(__dirname, '..');
const HTML = fs.readFileSync(path.join(PKG_DIR, 'tools', 'embodied.html'), 'utf8');
const JS = fs.readFileSync(path.join(PKG_DIR, 'tools', 'embodied.js'), 'utf8');

function readJson(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { resolve({}); }
    });
  });
}

function startCornerServer(sim) {
  const logs = [];
  const tasks = new Map();
  let nextTask = 1;
  let activeTaskId = null;
  const auth = new E.ControlAuthority(sim, (r) => logs.push(r));
  const controlView = () => ({
    mode: auth.mode, holder: auth.holder, executor: auth.executor.state,
    taskId: activeTaskId, latestDraftId: null, stepIndex: auth.executor.stepIndex,
    currentStep: auth.executor.currentStep?.label ?? null,
    stepsTotal: auth.executor.current?.steps.length ?? 0,
    failure: auth.executor.failure, lastObservation: null, pendingWrites: 0,
  });

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const p = url.pathname;
    const json = (code, body) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (p === '/favicon.ico') { res.writeHead(204); res.end(); return; }
    if (p === '/api/embodied/app') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(HTML); return; }
    if (p === '/api/embodied/assets/embodied.js') { res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' }); res.end(JS); return; }
    if (p.startsWith('/shared/ui/')) { res.writeHead(200, { 'Content-Type': p.endsWith('.css') ? 'text/css' : 'application/javascript' }); res.end(''); return; }
    if (p === '/api/embodied/state') { json(200, { ...sim.snapshot(), control: controlView() }); return; }
    if (p === '/api/embodied/world/voxels') { const m = sim.world.map; json(200, { res: m.res, bounds: m.bounds, version: m.version, occupied: m.occupiedList(), stats: m.stats() }); return; }
    if (p === '/api/embodied/picture') { const sensor = url.searchParams.get('sensor') === 'wrist' ? 'wrist' : 'drone'; const pic = sim.picture(sensor); json(200, { simulated: true, sensor, width: pic.width, height: pic.height, rgb: Buffer.from(pic.rgb).toString('base64'), camera: pic.camera, returns: pic.sweep.hits.length }); return; }
    if (p === '/api/embodied/log') { json(200, logs.slice(-60)); return; }
    if (p === '/api/embodied/tasks' && req.method === 'GET') { json(200, [...tasks.values()]); return; }
    if (p === '/api/embodied/capabilities') { json(200, { app: 'embodied', simulated: true, tasks: ['explore', 'survey-surface', 'clear-surface', 'fetch-from-appliance', 'fetch-object', 'tidy-floor'], scenarios: E.listScenarios() }); return; }
    if (p === '/api/embodied/build/drone') { json(200, { simulated: true, generated: true, ...E.buildDrone(url.searchParams.get('fit') || 'recon-mini') }); return; }
    if (p === '/api/embodied/build/arm') { json(200, { simulated: true, generated: true, ...E.buildArm(url.searchParams.get('fit') || 'desk-6') }); return; }
    if (p === '/api/embodied/physics/status') { json(200, { backends: ['kinematic', 'physics', 'node'], engine: { connected: false, code: 'unavailable' }, nodes: [] }); return; }
    if (p === '/api/embodied/physics/reports') { json(200, { dir: '/reports', reports: [], policies: [] }); return; }
    if (p === '/api/embodied/physics/media') { json(200, { schema: E.MEDIUM_PROPERTIES_SCHEMA, engine: null, media: E.allMedia().map(E.mediumView), forceModels: [] }); return; }
    if (p === '/api/embodied/tasks/draft' && req.method === 'POST') {
      const body = await readJson(req);
      try {
        const plan = body.task === 'survey-surface'
          ? E.planSurfaceSurvey(sim, String(body.surface || body.from || ''))
          : E.planClearSurface(sim, String(body.from || ''), String(body.to || ''));
        const rehearsal = E.validatePlan(sim, plan);
        const id = `task-${nextTask++}`;
        const row = { task_id: id, task: plan.task, title: plan.title, status: 'draft', plan, rehearsal };
        tasks.set(id, row);
        json(201, row);
      } catch (err) {
        json(422, { error: 'plan_refused', message: err.message });
      }
      return;
    }
    const execMatch = p.match(/^\/api\/embodied\/tasks\/([^/]+)\/execute$/);
    if (execMatch && req.method === 'POST') {
      const body = await readJson(req);
      if (body.confirm !== true) { json(428, { error: 'confirmation_required' }); return; }
      const row = tasks.get(execMatch[1]);
      if (!row) { json(404, { error: 'task_not_found' }); return; }
      activeTaskId = row.task_id;
      auth.execute(row.plan, 'operator');
      const end = runUntilSettled(auth, sim);
      row.status = end === 'done' ? 'done' : 'failed';
      activeTaskId = null;
      json(200, { ok: true, taskId: row.task_id, status: row.status, control: controlView() });
      return;
    }
    const getTaskMatch = p.match(/^\/api\/embodied\/tasks\/([^/]+)$/);
    if (getTaskMatch && req.method === 'GET') {
      const row = tasks.get(getTaskMatch[1]);
      json(row ? 200 : 404, row || { error: 'task_not_found' });
      return;
    }
    res.writeHead(404); res.end();
  });

  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({
    base: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((done) => server.close(done)),
  })));
}

test('B10 Chromium E2E (1440x900 & 412x915): near-wall badge, survey-surface draft & execute, and phone layout', async () => {
  const sim = explored(12);
  const basin = surfaceAtHeight(sim, 0.72);
  assert.ok(basin && basin.nearWall, 'sink basin flagged near wall');

  const srv = await startCornerServer(sim);
  const browser = await chromium.launch({ headless: true });
  try {
    // 1. Desktop 1440x900
    const deskCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await deskCtx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
    page.on('dialog', (d) => d.accept());

    await page.goto(`${srv.base}/api/embodied/app`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => /near wall/i.test(document.getElementById('surfaces')?.textContent || ''), null, { timeout: 10000 });
    const surfacesText = await page.locator('#surfaces').textContent();
    assert.match(surfacesText, /near wall/i, 'wall-adjacent surfaces show near wall badge');

    // Select survey-surface, choose basin explicitly, draft and verify rehearsal + two-standoff steps
    await page.selectOption('#task', 'survey-surface');
    await page.selectOption('#from', basin.id);
    await page.locator('#draft').click();
    await page.waitForFunction(() => /Rehearsal OK/i.test(document.getElementById('rehearsal')?.textContent || ''), null, { timeout: 15000 });
    const stepsText = await page.locator('#steps').textContent();
    assert.match(stepsText, /close-look standoff 1/i);
    assert.match(stepsText, /close-look standoff 2/i);
    assert.match(stepsText, /wrist depth picture/i);

    // Execute (auto-accepted confirm dialog) -> basin flips to close look ok
    await page.locator('#execute').click();
    await page.waitForFunction(() => /close look ok/i.test(document.getElementById('surfaces')?.textContent || ''), null, { timeout: 15000 });
    assert.equal(sim.world.surface(basin.id).closeLookDone, true);

    const deskOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(deskOverflow <= 0, `desktop horizontal overflow: ${deskOverflow}px`);
    assert.deepEqual(errors, [], `desktop errors: ${errors.join('; ')}`);
    await deskCtx.close();

    // 2. Phone 412x915
    const phoneCtx = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });
    const pPage = await phoneCtx.newPage();
    const pErrors = [];
    pPage.on('pageerror', (e) => pErrors.push(`pageerror: ${e.message}`));
    pPage.on('console', (m) => { if (m.type() === 'error') pErrors.push(`console: ${m.text()}`); });

    await pPage.goto(`${srv.base}/api/embodied/app`, { waitUntil: 'domcontentloaded' });
    await pPage.waitForFunction(() => /close look ok/i.test(document.getElementById('surfaces')?.textContent || ''), null, { timeout: 10000 });
    await pPage.locator('#tab-task').click();
    await pPage.locator('#task').waitFor({ state: 'visible', timeout: 5000 });
    await pPage.selectOption('#task', 'survey-surface');
    const draftBox = await pPage.locator('#draft').boundingBox();
    assert.ok(draftBox && draftBox.height >= 44, `phone #draft height >= 44px (got ${draftBox?.height})`);
    const phoneOverflow = await pPage.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(phoneOverflow <= 0, `phone horizontal overflow: ${phoneOverflow}px`);
    assert.deepEqual(pErrors, [], `phone errors: ${pErrors.join('; ')}`);
    await phoneCtx.close();
  } finally {
    await browser.close();
    await srv.close();
  }
});
