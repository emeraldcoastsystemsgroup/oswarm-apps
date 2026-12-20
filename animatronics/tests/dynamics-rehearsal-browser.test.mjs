import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const pkgDir = path.resolve(here, '..');
const storeRoot = path.resolve(pkgDir, '..');
const E = require(path.join(pkgDir, 'routes', 'engine', 'index.js'));

function loadPlaywright() {
  const candidates = [
    path.join(storeRoot, 'scripts', 'toolchain', 'node_modules', 'playwright'),
    process.env.OSHAL_CORE_ROOT && path.join(process.env.OSHAL_CORE_ROOT, 'node_modules', 'playwright'),
    process.env.OSHAL_CORE_DIR && path.join(process.env.OSHAL_CORE_DIR, 'node_modules', 'playwright'),
    'playwright',
  ].filter(Boolean);
  for (const id of candidates) {
    try { return require(id); } catch (_) { /* next */ }
  }
  throw new Error('Playwright not found in scripts/toolchain/node_modules or OSHAL_CORE_ROOT');
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
      catch (err) { reject(err); }
    });
    req.on('error', reject);
  });
}

function createDynamicsState() {
  const catalog = E.loadServoCatalog(path.join(pkgDir, 'catalog', 'servos.json'));
  const rows = E.servoMap(catalog.servos);
  const templates = E.buildTemplates(rows);
  const skull = templates.find((t) => t.id === 'skull');
  const rigId = '22222222-2222-4222-8222-222222222222';
  const rig = {
    rig_id: rigId, title: 'Heavy Jaw Skull', rig: skull.rig,
    poses: skull.poses, scenarios: skull.scenarios, armed: false,
    axes: [...E.axisMap(skull.rig).keys()],
    current_pose: E.neutralPose(skull.rig),
    run_count: 0, last_report: null, updated_at: new Date().toISOString(),
  };
  return { catalog, rows, templates, rig, runs: [] };
}

function handleApi(state, req, res, body) {
  const send = (code, payload) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(payload)); };
  const p = new URL(req.url, 'http://127.0.0.1').pathname;
  if (p === '/api/animatronics/capabilities') {
    return send(200, {
      contract: E.describeRigContract(), behaviour: E.describeBehaviourContract(),
      templates: state.templates.map((t) => ({ id: t.id, title: t.title, description: t.description, channels: t.rig.channels.length })),
    });
  }
  if (p === '/api/animatronics/catalog/servos') return send(200, state.catalog);
  if (p === '/api/animatronics/rigs') return send(200, { rigs: [state.rig] });
  if (p === `/api/animatronics/rigs/${state.rig.rig_id}` && req.method === 'GET') {
    return send(200, { rig: state.rig, runs: state.runs, power: E.budgetPower(state.rig.rig, state.rows) });
  }
  if (p === `/api/animatronics/rigs/${state.rig.rig_id}` && req.method === 'PATCH') {
    if (body.rig) {
      state.rig.rig = E.validateRig(body.rig);
      state.rig.axes = [...E.axisMap(state.rig.rig).keys()];
      state.rig.current_pose = E.neutralPose(state.rig.rig);
      state.rig.armed = false;
      state.rig.updated_at = new Date().toISOString();
    }
    return send(200, { rig: state.rig, runs: state.runs, power: E.budgetPower(state.rig.rig, state.rows), disarmed: false });
  }
  if (p === `/api/animatronics/rigs/${state.rig.rig_id}/runs`) return send(200, { runs: state.runs });
  if (p === `/api/animatronics/rigs/${state.rig.rig_id}/rehearse` && req.method === 'POST') {
    const lib = { poses: state.rig.poses, scenarios: state.rig.scenarios };
    const steps = body.steps
      ? E.validateScenario({ steps: body.steps }, state.rig.rig, lib, 'steps').steps
      : [{ kind: 'run', scenario: body.scenario || 'TALK' }];
    const compiled = E.compileSteps(state.rig.rig, lib, steps, state.rig.current_pose);
    const sim = E.rehearse(state.rig.rig, compiled, undefined, state.rows);
    const power = E.budgetPower(state.rig.rig, state.rows, compiled);
    const ok = sim.verdict.ok && power.verdict !== 'refuse';
    const reasons = [...sim.verdict.reasons, ...power.reasons];
    const report = {
      durationMs: sim.durationMs, frames: sim.frames, channels: sim.channels,
      warningFrames: sim.warningFrames, electricalCompanion: sim.electricalCompanion, power,
      verdict: { ...sim.verdict, ok, power: power.verdict, reasons, summary: ok ? `ok — ${sim.durationMs} ms` : `refused — ${reasons[0]}` },
    };
    state.runs.unshift({ run: state.runs.length + 1, kind: 'rehearse', scenario: body.scenario || 'TALK', frames: sim.frames, verdict: report.verdict.summary, created_at: new Date().toISOString() });
    return send(200, { report, frames: { frameMs: compiled.frameMs, axisIndex: compiled.axisIndex, actual: sim.actual }, lines: E.frameLines(compiled.outputs, compiled.pulses) });
  }
  return send(404, { error: 'not_found', path: p });
}

function serveStatic(pathname, res) {
  if (pathname === '/favicon.ico' || pathname.startsWith('/shared/ui/')) {
    res.writeHead(200, { 'Content-Type': pathname.endsWith('.css') ? 'text/css' : 'application/javascript' });
    return res.end('');
  }
  if (pathname === '/cockpit/js/app-workflows.js') { res.writeHead(200, { 'Content-Type': 'application/javascript' }); return res.end('export function mountConnectedActions(){return Promise.resolve();}'); }
  if (pathname === '/cockpit/js/app-handoff.js') { res.writeHead(200, { 'Content-Type': 'application/javascript' }); return res.end('export function receiveHandoff(){return Promise.resolve(null);}'); }
  if (pathname === '/api/animatronics/app') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(fs.readFileSync(path.join(pkgDir, 'tools', 'animatronics.html'), 'utf8')); }
  if (pathname.startsWith('/api/animatronics/assets/')) {
    const name = path.basename(pathname);
    res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
    if (name === 'protocol.js') return res.end(`window.AnimatronicsProtocol = { encodeEstop: () => ${JSON.stringify(E.encodeEstop())}, encodeRelease: () => ${JSON.stringify(E.encodeRelease())} };`);
    return res.end(fs.readFileSync(path.join(pkgDir, 'tools', name), 'utf8'));
  }
  return false;
}

async function startServer() {
  const state = createDynamicsState();
  const server = http.createServer(async (req, res) => {
    try {
      const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
      if (serveStatic(pathname, res) !== false) return;
      const body = req.method === 'POST' || req.method === 'PATCH' ? await readJsonBody(req) : {};
      handleApi(state, req, res, body);
    } catch (err) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'bad_request', message: err.message, field: err.field }));
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { baseUrl: `http://127.0.0.1:${server.address().port}`, state, stop: () => new Promise((r) => server.close(r)) };
}

let browser;
let server;
before(async () => { server = await startServer(); browser = await loadPlaywright().chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); await server?.stop(); });

test('desktop 1440x900: loaded jaw stalls on SG90 with timeline warnings & Circuit Lab companion, passes on MG996R', async () => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  await page.goto(`${server.baseUrl}/api/animatronics/app`, { waitUntil: 'networkidle' });
  await page.waitForSelector('#editor:not([hidden])');

  // Configure heavy jaw load + SG90 servo in Rig setup
  await page.click('#tab-setup');
  await page.selectOption('#channels tr[data-id="jaw"] select[data-key="model"]', 'sg90');
  await page.fill('#channels tr[data-id="jaw"] input[data-load="gravityKgCm"]', '2.4');
  await page.fill('#channels tr[data-id="jaw"] input[data-load="inertiaKgCm2"]', '18');
  await page.click('#save-rig');
  await page.waitForFunction(() => document.getElementById('toast')?.textContent?.includes('Calibration saved'));

  // Rehearse TALK -> stalls with timeline warning markers
  await page.click('#tab-perform');
  await page.selectOption('#scenario-select', 'TALK');
  await page.click('#rehearse');
  await page.waitForSelector('#verdict.verdict.bad');
  assert.match(await page.textContent('#verdict'), /jaw stalls under load/);
  await page.waitForSelector('#timeline-warnings:not([hidden]) .warn-tick.stall');
  assert.match(await page.textContent('#timeline-warnings'), /STALL WARNING/);
  assert.match(await page.textContent('#report-channels'), /STALL/);
  assert.match(await page.textContent('#electrical-companion'), /circuit-lab \/ servo/);

  // Swap jaw back to MG996R -> TALK passes with zero stall markers, and GLANCE_LEFT clears all warnings
  await page.click('#tab-setup');
  await page.selectOption('#channels tr[data-id="jaw"] select[data-key="model"]', 'mg996r');
  await page.click('#save-rig');
  await page.waitForFunction(() => document.getElementById('toast')?.textContent?.includes('Calibration saved'));
  await page.click('#tab-perform');
  await page.selectOption('#scenario-select', 'TALK');
  await page.click('#rehearse');
  await page.waitForSelector('#verdict.verdict.ok');
  assert.equal(await page.locator('#timeline-warnings .warn-tick.stall').count(), 0, 'zero stall ticks on MG996R');
  await page.selectOption('#scenario-select', 'GLANCE_LEFT');
  await page.click('#rehearse');
  await page.waitForFunction(() => document.querySelectorAll('#runs li').length >= 3);
  assert.equal(await page.locator('#timeline-warnings').isHidden(), true, 'GLANCE_LEFT has zero warning frames');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth), false);
  assert.deepEqual(errors, [], `unexpected desktop errors: ${errors.join('; ')}`);
  await context.close();
});

test('phone 412x915: calibration load table & dynamics rehearsal warnings fit with zero overflow and >=44px taps', async () => {
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  await page.goto(`${server.baseUrl}/api/animatronics/app`, { waitUntil: 'networkidle' });
  await page.waitForSelector('#editor:not([hidden])');

  await page.click('#tab-more');
  await page.click('#more-setup');
  await page.waitForSelector('#channels tr[data-id="jaw"]');
  const setupMetrics = await page.evaluate(() => ({
    overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    saveH: document.getElementById('save-rig').getBoundingClientRect().height,
  }));
  assert.equal(setupMetrics.overflow, false, 'phone Rig setup has zero horizontal overflow');
  assert.ok(setupMetrics.saveH >= 44, `Save calibration height >= 44px (got ${setupMetrics.saveH})`);

  await page.selectOption('#channels tr[data-id="jaw"] select[data-key="model"]', 'sg90');
  await page.fill('#channels tr[data-id="jaw"] input[data-load="gravityKgCm"]', '2.4');
  await page.click('#save-rig');
  await page.waitForFunction(() => document.getElementById('toast')?.textContent?.includes('Calibration saved'));

  await page.click('#tab-more');
  await page.click('#more-perform');
  await page.click('.view-tab.phone[data-sheet="scenarios"]');
  await page.selectOption('#scenario-select', 'TALK');
  await page.click('#rehearse');
  await page.waitForSelector('#timeline-warnings:not([hidden]) .warn-tick.stall');
  await page.click('#tab-more');
  await page.click('#more-menu [data-sheet="log"]');
  await page.waitForSelector('#verdict.verdict.bad');
  assert.match(await page.textContent('#electrical-companion'), /circuit-lab \/ servo/);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth), false);
  assert.deepEqual(errors, [], `unexpected phone errors: ${errors.join('; ')}`);
  await context.close();
});
