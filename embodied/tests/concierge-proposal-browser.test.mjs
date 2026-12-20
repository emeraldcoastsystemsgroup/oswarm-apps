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
const { E, explored, surfaceAtHeight } = require('./helpers');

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

function startProposalServer(sim) {
  let seq = 0;
  const tasks = new Map();
  const executed = [];
  const control = { mode: 'idle', holder: null, executor: 'idle', taskId: null, latestDraftId: null, stepIndex: -1, currentStep: null, stepsTotal: 0, failure: null, lastObservation: null, pendingWrites: 0 };

  function pushProposal(plan, rehearsal) {
    const id = `prop-${++seq}`;
    const row = { task_id: id, task: plan.task, title: plan.title, status: 'draft', plan, rehearsal };
    tasks.set(id, row);
    control.latestDraftId = id;
    return row;
  }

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
    if (p === '/api/embodied/capabilities') { json(200, { app: 'embodied', simulated: true, tasks: ['explore', 'clear-surface', 'fetch-from-appliance', 'fetch-object', 'tidy-floor'], scenarios: E.listScenarios() }); return; }
    if (p === '/api/embodied/build/drone') { json(200, { simulated: true, generated: true, ...E.buildDrone(url.searchParams.get('fit') || 'recon-mini') }); return; }
    if (p === '/api/embodied/build/arm') { json(200, { simulated: true, generated: true, ...E.buildArm(url.searchParams.get('fit') || 'desk-6') }); return; }
    if (p === '/api/embodied/physics/status') { json(200, { backends: ['kinematic', 'physics', 'node'], engine: { connected: false, code: 'unavailable' }, nodes: [] }); return; }
    if (p === '/api/embodied/physics/reports') { json(200, { dir: '/reports', reports: [], policies: [] }); return; }
    if (p === '/api/embodied/physics/media') { json(200, { schema: E.MEDIUM_PROPERTIES_SCHEMA, engine: null, media: E.allMedia().map(E.mediumView), forceModels: [] }); return; }
    if (p === '/api/embodied/tasks' && req.method === 'GET') { json(200, [...tasks.values()].reverse()); return; }
    const taskMatch = /^\/api\/embodied\/tasks\/([^/]+)$/.exec(p);
    if (taskMatch && req.method === 'GET') {
      const row = tasks.get(taskMatch[1]);
      if (!row) { json(404, { error: 'task_not_found' }); return; }
      json(200, row); return;
    }
    const execMatch = /^\/api\/embodied\/tasks\/([^/]+)\/execute$/.exec(p);
    if (execMatch && req.method === 'POST') {
      const body = await readJson(req);
      const row = tasks.get(execMatch[1]);
      if (!row) { json(404, { error: 'task_not_found' }); return; }
      if (body.confirm !== true) { json(428, { error: 'confirmation_required' }); return; }
      row.status = 'executing';
      if (control.latestDraftId === row.task_id) control.latestDraftId = null;
      executed.push({ taskId: row.task_id, confirm: body.confirm });
      json(200, { ok: true, taskId: row.task_id, rehearsal: row.rehearsal, control });
      return;
    }
    json(404, { error: 'not_found', path: p });
  });

  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({
    base: `http://127.0.0.1:${server.address().port}`,
    pushProposal,
    executed,
    close: () => new Promise((done) => server.close(done)),
  })));
}

test('concierge draft proposal surfaces with rehearsal verdict, confirm-gated Execute, and refused-proposal guard at 1440x900 and 412x915', { timeout: 90000 }, async (t) => {
  const sim = explored(12);
  const basin = surfaceAtHeight(sim, 0.72);
  const counter = surfaceAtHeight(sim, 0.90);
  const plate = sim.world.objectsOn(basin.id).find((o) => o.guess === 'plate');
  assert.ok(basin && counter && plate);

  const okPlan = {
    ...E.planFetchObject(sim, plate.id, counter.id),
    proposal: { proposedBy: 'embodied-operator', rationale: 'Move one discovered plate onto the counter while leaving the rest in the sink.', proposedAt: '2026-12-19T00:00:00.000Z' },
  };
  const okRehearsal = E.validatePlan(sim, okPlan);
  assert.equal(okRehearsal.ok, true, JSON.stringify(okRehearsal.issues));

  const srv = await startProposalServer(sim);
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); await srv.close(); });

  const errors = [];
  const dialogs = [];
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console.error: ${m.text()}`); });
  page.on('dialog', (d) => { dialogs.push(d.message()); void d.accept(); });

  await page.goto(`${srv.base}/api/embodied/app`, { waitUntil: 'domcontentloaded' });
  await page.locator('#world-stats').filter({ hasText: /% of the room known/ }).waitFor({ timeout: 10000 });
  assert.equal(await page.locator('#proposal-card').isVisible(), false, 'proposal card stays hidden before any proposal');

  // 1. Out-of-band concierge proposal arrives (passing rehearsal) -> surface reveals #proposal-card automatically
  const okRow = srv.pushProposal(okPlan, okRehearsal);
  await page.locator('#proposal-card').waitFor({ state: 'visible', timeout: 10000 });
  assert.equal(await page.locator('#proposal-by').textContent(), 'Proposed by embodied-operator');
  assert.match(await page.locator('#proposal-verdict').textContent(), /Rehearsal OK/);
  assert.match(await page.locator('#proposal-rationale').textContent(), /Move one discovered plate/);
  assert.equal(await page.locator('#proposal-execute').isDisabled(), false, 'passing proposal unlocks Review & Execute');
  assert.ok((await page.locator('#steps li').count()) > 10, 'steps rendered for review');

  // 2. Clicking Review & Execute prompts confirm dialog and sends confirm: true
  await page.click('#proposal-execute');
  await page.locator('#proposal-card').waitFor({ state: 'hidden', timeout: 10000 });
  assert.equal(dialogs.length, 1, 'explicit confirmation dialog shown before execute');
  assert.deepEqual(srv.executed, [{ taskId: okRow.task_id, confirm: true }]);

  // 3. Refused rehearsal proposal keeps Review & Execute disabled and Dismiss clears it without executing
  const refusedPlan = {
    ...okPlan,
    title: 'Blocked shelf move',
    proposal: { proposedBy: 'embodied-operator', rationale: 'Attempt blocked route.', proposedAt: '2026-12-19T00:01:00.000Z' },
  };
  srv.pushProposal(refusedPlan, { ok: false, issues: ['base-003: refused: unknown space'], durationS: 2, stepsCompleted: 2, stepsTotal: okPlan.steps.length });
  await page.locator('#proposal-card').waitFor({ state: 'visible', timeout: 10000 });
  assert.match(await page.locator('#proposal-verdict').textContent(), /Rehearsal REFUSED/);
  assert.match(await page.locator('#proposal-rationale').textContent(), /unknown space/);
  assert.equal(await page.locator('#proposal-execute').isDisabled(), true, 'refused proposal cannot be executed');
  await page.click('#proposal-dismiss');
  await page.locator('#proposal-card').waitFor({ state: 'hidden', timeout: 5000 });
  assert.equal(srv.executed.length, 1, 'dismissing a refused proposal executes nothing');

  const deskOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.equal(deskOverflow, 0, 'zero horizontal overflow at 1440x900');

  // 4. Phone 412x915: fresh proposal renders cleanly in #task-panel sheet with >= 44px buttons
  srv.pushProposal(okPlan, okRehearsal);
  const phoneCtx = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });
  const phonePage = await phoneCtx.newPage();
  phonePage.on('pageerror', (e) => errors.push(`phone pageerror: ${e.message}`));
  phonePage.on('console', (m) => { if (m.type() === 'error') errors.push(`phone console.error: ${m.text()}`); });

  await phonePage.goto(`${srv.base}/api/embodied/app`, { waitUntil: 'domcontentloaded' });
  await phonePage.locator('#world-stats').filter({ hasText: /% of the room known/ }).waitFor({ timeout: 10000 });
  await phonePage.click('#tab-task');
  await phonePage.locator('#task-panel.open').waitFor({ timeout: 5000 });
  await phonePage.locator('#proposal-card').waitFor({ state: 'visible', timeout: 10000 });
  const execBox = await phonePage.locator('#proposal-execute').boundingBox();
  const dismissBox = await phonePage.locator('#proposal-dismiss').boundingBox();
  assert.ok(execBox && execBox.height >= 44, `phone #proposal-execute >= 44px, got ${execBox && execBox.height}`);
  assert.ok(dismissBox && dismissBox.height >= 44, `phone #proposal-dismiss >= 44px, got ${dismissBox && dismissBox.height}`);
  const phoneOverflow = await phonePage.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.equal(phoneOverflow, 0, 'zero horizontal overflow at 412x915');
  assert.deepEqual(errors, [], `zero console/page errors, got: ${errors.join('; ')}`);

  await phoneCtx.close();
  await context.close();
});
