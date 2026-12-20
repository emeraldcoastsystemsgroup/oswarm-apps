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
const { E, explored } = require('./helpers');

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

function startDoorServer(sim) {
  const logs = [];
  const tasks = new Map();
  let nextTask = 1;
  const auth = new E.ControlAuthority(sim, (r) => logs.push(r));
  const controlView = () => ({
    mode: auth.mode, holder: auth.holder, executor: auth.executor.state,
    taskId: null, latestDraftId: null, stepIndex: 0, currentStep: null,
    stepsTotal: 0, failure: null, lastObservation: null, pendingWrites: 0,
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
    if (p === '/api/embodied/world/label' && req.method === 'POST') {
      const body = await readJson(req);
      const target = sim.world.surface(body.id) ?? sim.world.object(body.id) ?? sim.world.door(body.id);
      if (!target) { json(404, { error: 'not_discovered', id: body.id }); return; }
      target.label = body.label || null;
      json(200, { ok: true, id: body.id, label: target.label });
      return;
    }
    if (p === '/api/embodied/tasks/draft' && req.method === 'POST') {
      const body = await readJson(req);
      try {
        const plan = E.planFetchFromAppliance(sim, String(body.door || body.appliance || 'fridge'), String(body.object || 'milk-1'), String(body.to || 'island'));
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
    res.writeHead(404); res.end();
  });

  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({
    base: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((done) => server.close(done)),
  })));
}

test('B9 Chromium E2E (1440x900 & 412x915): discovered door table, door label, fetch-from-appliance draft via door-1, and phone layout', async () => {
  const sim = explored(12);
  assert.ok(sim.world.door('door-1'), 'door-1 discovered after explore');

  const srv = await startDoorServer(sim);
  const browser = await chromium.launch({ headless: true });
  try {
    // 1. Desktop 1440x900
    const deskCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await deskCtx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });

    await page.goto(`${srv.base}/api/embodied/app`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => /door-1/.test(document.getElementById('doors')?.textContent || ''), null, { timeout: 10000 });
    const doorsText = await page.locator('#doors').textContent();
    assert.match(doorsText, /door-1/);
    assert.match(doorsText, /\(3\.70, 3\.20\)/, 'estimated hinge coordinates rendered in #doors');
    assert.match(await page.locator('#world-stats').textContent(), /1 door\(s\)/);

    // Label door-1 -> persists via POST /world/label
    const labelInput = page.locator('#doors input[data-label="door-1"]');
    await labelInput.fill('Fridge');
    await labelInput.dispatchEvent('change');
    await page.waitForFunction(() => /Labelled door-1/i.test(document.querySelector('.toast')?.textContent || ''), null, { timeout: 5000 });
    assert.equal(sim.world.door('door-1').label, 'Fridge');

    // Select fetch-from-appliance -> #door offers door-1 -> Draft rehearses OK naming discovered door
    await page.selectOption('#task', 'fetch-from-appliance');
    await page.locator('#door').waitFor({ state: 'visible', timeout: 5000 });
    assert.equal(await page.locator('#door').inputValue(), 'door-1');
    await page.locator('#draft').click();
    await page.waitForFunction(() => /Rehearsal OK/i.test(document.getElementById('rehearsal')?.textContent || ''), null, { timeout: 15000 });
    assert.match(await page.locator('#task-summary').textContent(), /discovered door Fridge \(estimated hinge/);

    const deskOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(deskOverflow <= 1, `desktop overflow: ${deskOverflow}px`);
    assert.deepEqual(errors, [], `desktop errors: ${errors.join('; ')}`);
    await deskCtx.close();

    // 2. Phone 412x915
    const phoneCtx = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });
    const pPage = await phoneCtx.newPage();
    const pErrors = [];
    pPage.on('pageerror', (e) => pErrors.push(`pageerror: ${e.message}`));
    pPage.on('console', (m) => { if (m.type() === 'error') pErrors.push(`console: ${m.text()}`); });

    await pPage.goto(`${srv.base}/api/embodied/app`, { waitUntil: 'domcontentloaded' });
    await pPage.waitForFunction(() => /door-1/.test(document.getElementById('doors')?.textContent || ''), null, { timeout: 10000 });
    await pPage.locator('#tab-task').click();
    await pPage.locator('#task').waitFor({ state: 'visible', timeout: 5000 });
    await pPage.selectOption('#task', 'fetch-from-appliance');
    await pPage.locator('#door').waitFor({ state: 'visible', timeout: 5000 });
    const draftBox = await pPage.locator('#draft').boundingBox();
    assert.ok(draftBox && draftBox.height >= 44, `phone #draft height >= 44px (got ${draftBox?.height})`);

    const phoneOverflow = await pPage.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(phoneOverflow <= 1, `phone overflow: ${phoneOverflow}px`);
    assert.deepEqual(pErrors, [], `phone errors: ${pErrors.join('; ')}`);
    await phoneCtx.close();
  } finally {
    await browser.close();
    await srv.close();
  }
});
