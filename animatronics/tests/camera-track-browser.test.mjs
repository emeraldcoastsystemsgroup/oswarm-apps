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
  for (const id of candidates) { try { return require(id); } catch (_) { /* next */ } }
  throw new Error('Playwright not found');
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

function createTrackerState() {
  const catalog = E.loadServoCatalog(path.join(pkgDir, 'catalog', 'servos.json'));
  const rows = E.servoMap(catalog.servos);
  const templates = E.buildTemplates(rows);
  const skull = templates.find((t) => t.id === 'skull');
  const rig = {
    rig_id: '33333333-3333-4333-8333-333333333333',
    title: 'Tracking Skull', rig: skull.rig, poses: skull.poses, scenarios: skull.scenarios,
    armed: false, axes: [...E.axisMap(skull.rig).keys()], current_pose: E.neutralPose(skull.rig),
    run_count: 0, last_report: null, updated_at: new Date().toISOString(),
  };
  return { catalog, rows, templates, rig, runs: [], lookAts: [] };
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
  if (p === `/api/animatronics/rigs/${state.rig.rig_id}`) {
    return send(200, { rig: state.rig, runs: state.runs, power: E.budgetPower(state.rig.rig, state.rows) });
  }
  if (p === `/api/animatronics/rigs/${state.rig.rig_id}/runs`) return send(200, { runs: state.runs });
  if (p === `/api/animatronics/rigs/${state.rig.rig_id}/look-at` && req.method === 'POST') {
    const la = E.lookAt(state.rig.rig, { azDeg: Number(body.azDeg), elDeg: Number(body.elDeg) });
    const compiled = E.compileSteps(state.rig.rig, { poses: state.rig.poses, scenarios: state.rig.scenarios }, la.steps, state.rig.current_pose);
    const sim = E.rehearse(state.rig.rig, compiled, undefined, state.rows);
    const power = E.budgetPower(state.rig.rig, state.rows, compiled);
    const report = { durationMs: sim.durationMs, frames: sim.frames, channels: sim.channels, warningFrames: sim.warningFrames, electricalCompanion: sim.electricalCompanion, power, verdict: { ...sim.verdict, summary: `ok — ${sim.durationMs} ms` } };
    state.lookAts.push({ azDeg: Number(body.azDeg), elDeg: Number(body.elDeg), lookAt: la });
    state.runs.unshift({ run: state.runs.length + 1, kind: 'look-at', scenario: null, frames: sim.frames, verdict: report.verdict.summary, created_at: new Date().toISOString() });
    return send(200, { lookAt: la, report, frames: { frameMs: compiled.frameMs, axisIndex: compiled.axisIndex, actual: sim.actual }, lines: E.frameLines(compiled.outputs, compiled.pulses) });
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
  const state = createTrackerState();
  const server = http.createServer(async (req, res) => {
    try {
      const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
      if (serveStatic(pathname, res) !== false) return;
      const body = req.method === 'POST' ? await readJsonBody(req) : {};
      handleApi(state, req, res, body);
    } catch (err) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'bad_request', message: err.message }));
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { baseUrl: `http://127.0.0.1:${server.address().port}`, state, stop: () => new Promise((r) => server.close(r)) };
}

/** Inject a synthetic moving-face MediaStream via HTMLCanvasElement.captureStream(). */
async function installFakeCamera(page) {
  await page.addInitScript(() => {
    const src = document.createElement('canvas');
    src.width = 160; src.height = 120;
    const ctx = src.getContext('2d');
    let curX = 0.5; let curY = 0.5;
    const paint = () => {
      ctx.fillStyle = '#0c0e14';
      ctx.fillRect(0, 0, src.width, src.height);
      ctx.fillStyle = 'rgb(220, 158, 122)';
      ctx.beginPath();
      ctx.ellipse(curX * src.width, curY * src.height, 22, 26, 0, 0, Math.PI * 2);
      ctx.fill();
    };
    paint();
    window.__moveCameraTarget = (nx, ny) => { curX = nx; curY = ny; paint(); };
    window.__fakeTracks = [];
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: async () => {
          const stream = src.captureStream(15);
          window.__fakeTracks = stream.getTracks();
          const pump = setInterval(() => {
            if (window.__fakeTracks.every((t) => t.readyState === 'ended')) { clearInterval(pump); return; }
            paint();
          }, 50);
          paint();
          return stream;
        },
      },
    });
  });
}

let browser;
let server;
before(async () => { server = await startServer(); browser = await loadPlaywright().chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); await server?.stop(); });

test('desktop 1440x900: moving camera target moves eyes then neck, dead-band suppresses jitter, stop ends tracks', async () => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  await installFakeCamera(page);
  await page.goto(`${server.baseUrl}/api/animatronics/app`, { waitUntil: 'networkidle' });
  await page.waitForSelector('#editor:not([hidden])');
  await page.fill('#track-hz', '8');
  await page.click('#track-toggle');
  await page.waitForSelector('#track-preview:not([hidden])');
  await page.waitForFunction(() => document.getElementById('track-status')?.textContent?.includes('Target (face)'));

  const beforeMove = server.state.lookAts.length;
  const startPupilCx = Number(await page.getAttribute('#view .pupil', 'cx'));

  // Move target to left of camera frame (mirrored -> positive azimuth ~21°: prop looks right)
  await page.evaluate(() => window.__moveCameraTarget(0.15, 0.35));
  await page.waitForFunction(() => {
    const txt = document.getElementById('look-readout')?.textContent || '';
    const m = /eyes\.pan\s+([-\d.]+)°/.exec(txt);
    return m && Number(m[1]) > 8;
  });
  await page.waitForFunction((n) => Number(document.querySelector('#view .pupil')?.getAttribute('cx')) !== n, startPupilCx);

  const moved = server.state.lookAts.at(-1);
  assert.ok(server.state.lookAts.length > beforeMove, 'moving target emitted look-at');
  assert.ok(moved.azDeg > 15, `expected positive azDeg > 15 (got ${moved.azDeg})`);
  assert.ok(moved.lookAt.pose['eyes.pan'] > 0 && moved.lookAt.pose['neck.yaw'] > 0, 'both eyes.pan and neck.yaw follow');
  assert.ok(moved.lookAt.pose['eyes.pan'] > moved.lookAt.pose['neck.yaw'], 'eyes take the larger leading share');

  // Sub-deadband jitter (1% frame shift ≈ 0.6° < 3° dead-band) must NOT emit a new look-at
  const afterMoveCount = server.state.lookAts.length;
  await page.evaluate(() => window.__moveCameraTarget(0.16, 0.35));
  await page.waitForFunction(() => document.getElementById('track-status')?.textContent?.includes('[deadband]'));
  assert.equal(server.state.lookAts.length, afterMoveCount, 'sub-deadband jitter suppressed');

  // Stop tracking and verify all camera MediaStream tracks end cleanly
  await page.click('#track-toggle');
  await page.waitForFunction(() => document.getElementById('track-toggle')?.textContent === 'Start camera track');
  const states = await page.evaluate(() => (window.__fakeTracks || []).map((t) => t.readyState));
  assert.ok(states.length >= 1 && states.every((s) => s === 'ended'), `all camera tracks must be ended: ${JSON.stringify(states)}`);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth), false);
  assert.deepEqual(errors, [], `unexpected desktop errors: ${errors.join('; ')}`);
  await context.close();
});

test('phone 412x915: Look sheet camera tracking controls have >=44px touch targets and zero overflow', async () => {
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  await installFakeCamera(page);
  await page.goto(`${server.baseUrl}/api/animatronics/app`, { waitUntil: 'networkidle' });
  await page.waitForSelector('#editor:not([hidden])');
  await page.click('.view-tab.phone[data-sheet="look"]');
  await page.waitForSelector('section[data-sheet-id="look"].open');
  const metrics = await page.evaluate(() => ({
    overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    btnH: document.getElementById('track-toggle').getBoundingClientRect().height,
  }));
  assert.equal(metrics.overflow, false, 'phone Look sheet must have zero overflow');
  assert.ok(metrics.btnH >= 44, `Start camera track height >= 44px (got ${metrics.btnH})`);
  await page.click('#track-toggle');
  await page.waitForFunction(() => document.getElementById('track-status')?.textContent?.includes('Target (face)'));
  await page.click('#track-toggle');
  assert.deepEqual(errors, [], `unexpected phone errors: ${errors.join('; ')}`);
  await context.close();
});
