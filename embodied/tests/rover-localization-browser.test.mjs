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

function startRoverServer(sim) {
  const logs = [];
  const auth = new E.ControlAuthority(sim, (r) => logs.push(r));
  const controlView = () => ({
    mode: auth.mode, holder: auth.holder, executor: auth.executor.state,
    taskId: null, latestDraftId: null, stepIndex: auth.executor.stepIndex,
    currentStep: auth.executor.currentStep?.id ?? null, stepsTotal: 0,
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
    if (p === '/api/embodied/tasks') { json(200, []); return; }
    if (p === '/api/embodied/capabilities') { json(200, { app: 'embodied', simulated: true, tasks: ['explore', 'clear-surface', 'fetch-from-appliance', 'fetch-object', 'tidy-floor'], scenarios: E.listScenarios() }); return; }
    if (p === '/api/embodied/build/drone') { json(200, { simulated: true, generated: true, ...E.buildDrone(url.searchParams.get('fit') || 'recon-mini') }); return; }
    if (p === '/api/embodied/build/arm') { json(200, { simulated: true, generated: true, ...E.buildArm(url.searchParams.get('fit') || 'desk-6') }); return; }
    if (p === '/api/embodied/physics/status') { json(200, { backends: ['kinematic', 'physics', 'node'], engine: { connected: false, code: 'unavailable' }, nodes: [] }); return; }
    if (p === '/api/embodied/physics/reports') { json(200, { dir: '/reports', reports: [], policies: [] }); return; }
    if (p === '/api/embodied/physics/media') { json(200, { schema: E.MEDIUM_PROPERTIES_SCHEMA, engine: null, media: E.allMedia().map(E.mediumView), forceModels: [] }); return; }
    if (p === '/api/embodied/control/take' && req.method === 'POST') { auth.take('operator'); json(200, { ok: true, control: controlView() }); return; }
    if (p === '/api/embodied/control/release' && req.method === 'POST') { auth.release('operator'); json(200, { ok: true, control: controlView() }); return; }
    if (p === '/api/embodied/scan' && req.method === 'POST') {
      const body = await readJson(req);
      const s = body.sensor === 'wrist' ? sim.scanWrist().sweep : body.sensor === 'drone' ? sim.scanDrone() : sim.scanRover();
      json(200, { ok: true, returns: s.hits.length, ...sim.world.stats() });
      return;
    }
    if (p === '/api/embodied/control/command' && req.method === 'POST') {
      const body = await readJson(req);
      try {
        const out = auth.manual({ nodeId: body.nodeId, command: body.command, params: body.params }, 'operator');
        if (body.command === 'jog') sim.advance(1200);
        json(200, out);
      } catch (err) {
        json(400, { error: 'command_refused', message: err.message });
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

test('B12 Chromium E2E (1440x900 & 412x915): rover localisation HUD, scan registration, lost refusal, and manual Recover', async () => {
  const sim = explored();
  // Drive to open kitchen floor so rover has clean room visibility and slight initial drift
  sim.driveTo({ x: 2.0, y: 1.0, yaw: 0 });
  sim.advance(10000);
  assert.ok(sim.roverLocalizationError().positionM > 0.01, 'initial odometry drift present');

  const srv = await startRoverServer(sim);
  const browser = await chromium.launch({ headless: true });
  try {
    // 1. Desktop 1440x900
    const deskCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await deskCtx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });

    await page.goto(`${srv.base}/api/embodied/app`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => /localisation/i.test(document.getElementById('unit')?.textContent || ''), null, { timeout: 10000 });
    const unitBefore = await page.locator('#unit').textContent();
    assert.match(unitBefore, /believed pose/i);
    assert.match(unitBefore, /localisation/i);
    assert.match(unitBefore, /truth \(sim only\)/i);

    // Take command and trigger Base LiDAR scan -> registers rover back to tracking
    await page.locator('#take').click();
    await page.waitForFunction(() => !document.querySelector('button[data-cmd="rover-recover"]')?.disabled, null, { timeout: 5000 });
    await page.locator('button[data-cmd="scan"][data-sensor="rover"]').click();
    await page.waitForFunction(() => /tracking · 1 registration/i.test(document.getElementById('unit')?.textContent || ''), null, { timeout: 10000 });
    assert.ok(sim.roverLocalizationError().positionM < 0.015, 'UI Base LiDAR scan pulled rover error under 1.5 cm');

    // Inject 26 cm belief error -> normal Base LiDAR declares rover lost
    sim.unit.base = { ...sim.unit.base, x: sim.unit.base.x + 0.21, y: sim.unit.base.y + 0.15, yaw: sim.unit.base.yaw + 0.15 };
    await page.locator('button[data-cmd="scan"][data-sensor="rover"]').click();
    await page.waitForFunction(() => /lost · 1 registration/i.test(document.getElementById('unit')?.textContent || ''), null, { timeout: 10000 });

    // Lost rover refuses jog command via UI with visible toast (ignore expected 400 console log)
    await page.locator('button[data-cmd="jog"][data-v="0.3"]').click();
    await page.waitForFunction(() => /rover localisation lost/i.test(document.querySelector('.toast')?.textContent || ''), null, { timeout: 5000 });

    // Clicking Recover runs wide planar relocalisation -> back to tracking
    await page.locator('button[data-cmd="rover-recover"]').click();
    await page.waitForFunction(() => /tracking · 2 registration/i.test(document.getElementById('unit')?.textContent || ''), null, { timeout: 10000 });
    assert.ok(sim.roverLocalizationError().positionM < 0.02, 'UI Recover relocalised rover under 2 cm');

    const deskOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(deskOverflow <= 1, `desktop overflow ${deskOverflow}px`);
    const unexpectedDeskErrors = errors.filter((e) => !/400 \(Bad Request\)/.test(e));
    assert.deepEqual(unexpectedDeskErrors, [], `unexpected desktop errors: ${unexpectedDeskErrors.join('; ')}`);
    await deskCtx.close();

    // 2. Phone 412x915
    const phoneCtx = await browser.newContext({ viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true });
    const pPage = await phoneCtx.newPage();
    const pErrors = [];
    pPage.on('pageerror', (e) => pErrors.push(`pageerror: ${e.message}`));
    pPage.on('console', (m) => { if (m.type() === 'error') pErrors.push(`console: ${m.text()}`); });

    await pPage.goto(`${srv.base}/api/embodied/app`, { waitUntil: 'domcontentloaded' });
    await pPage.waitForFunction(() => /tracking · 2 registration/i.test(document.getElementById('unit')?.textContent || ''), null, { timeout: 10000 });

    // Open Manual sheet on phone and verify Recover rover button >= 44px
    const padTrigger = pPage.locator('[data-open-sheet="pad-panel"]');
    if (await padTrigger.isVisible()) await padTrigger.click();
    const recoverBtn = pPage.locator('button[data-cmd="rover-recover"]');
    await recoverBtn.waitFor({ state: 'visible', timeout: 5000 });
    const box = await recoverBtn.boundingBox();
    assert.ok(box && box.height >= 44, `phone Recover rover button height >= 44px (got ${box?.height})`);

    const phoneOverflow = await pPage.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(phoneOverflow <= 1, `phone horizontal overflow ${phoneOverflow}px`);
    assert.deepEqual(pErrors, [], `unexpected phone errors: ${pErrors.join('; ')}`);
    await phoneCtx.close();
  } finally {
    await browser.close();
    await srv.close();
  }
});
