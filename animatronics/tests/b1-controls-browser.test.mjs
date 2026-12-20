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

function createB1State() {
  const catalog = E.loadServoCatalog(path.join(pkgDir, 'catalog', 'servos.json'));
  const rows = E.servoMap(catalog.servos);
  const templates = E.buildTemplates(rows);
  const skull = templates.find((t) => t.id === 'skull');
  const rigId = '55555555-5555-4555-8555-555555555555';
  const rig = {
    rig_id: rigId, title: 'B1 Skull Prop', rig: JSON.parse(JSON.stringify(skull.rig)),
    poses: JSON.parse(JSON.stringify(skull.poses)),
    scenarios: JSON.parse(JSON.stringify(skull.scenarios)),
    armed: false,
    axes: [...E.axisMap(skull.rig).keys()],
    current_pose: E.neutralPose(skull.rig),
    run_count: 0, last_report: null, updated_at: new Date().toISOString(),
  };
  return { catalog, rows, templates, rig, runs: [], scenarioPuts: 0 };
}

function handleApi(state, req, res, body) {
  const send = (code, payload) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(payload)); };
  const p = new URL(req.url, 'http://127.0.0.1').pathname;
  const rid = state.rig.rig_id;
  if (p === '/api/animatronics/capabilities') {
    return send(200, {
      contract: E.describeRigContract(), behaviour: E.describeBehaviourContract(),
      templates: state.templates.map((t) => ({ id: t.id, title: t.title, description: t.description, channels: t.rig.channels.length })),
    });
  }
  if (p === '/api/animatronics/catalog/servos') return send(200, state.catalog);
  if (p === '/api/animatronics/rigs') return send(200, { rigs: [state.rig] });
  if (p === `/api/animatronics/rigs/${rid}` && req.method === 'GET') {
    return send(200, { rig: state.rig, runs: state.runs, power: E.budgetPower(state.rig.rig, state.rows) });
  }
  if (p === `/api/animatronics/rigs/${rid}` && req.method === 'PATCH') {
    const wasArmed = state.rig.armed;
    if (body.rig) {
      state.rig.rig = E.validateRig(body.rig);
      state.rig.axes = [...E.axisMap(state.rig.rig).keys()];
      state.rig.current_pose = E.neutralPose(state.rig.rig);
      state.rig.armed = false;
      state.rig.updated_at = new Date().toISOString();
    }
    return send(200, { rig: state.rig, runs: state.runs, power: E.budgetPower(state.rig.rig, state.rows), disarmed: Boolean(body.rig && wasArmed) });
  }
  if (p === `/api/animatronics/rigs/${rid}/arm` && req.method === 'POST') {
    if (body.confirm !== true) return send(428, { error: 'confirmation_required' });
    state.rig.armed = true;
    state.rig.updated_at = new Date().toISOString();
    state.runs.unshift({ run: state.runs.length + 1, kind: 'arm', frames: 0, verdict: 'armed', created_at: new Date().toISOString() });
    const compiled = E.compileSteps(state.rig.rig, { poses: {}, scenarios: {} }, [], state.rig.current_pose);
    const lines = [
      E.encodeHello(),
      ...state.rig.rig.channels.map((c) => E.encodeLimits(c.channel, c.minUs, c.maxUs)),
      E.encodeFrame(0, state.rig.rig.channels.map((c, i) => [c.channel, compiled.pulses[0][i]])),
    ];
    return send(200, { rig: state.rig, lines });
  }
  if (p === `/api/animatronics/rigs/${rid}/disarm` && req.method === 'POST') {
    state.rig.armed = false;
    state.rig.updated_at = new Date().toISOString();
    return send(200, { rig: state.rig, lines: [E.encodeEstop()] });
  }
  const scenMatch = p.match(new RegExp(`^/api/animatronics/rigs/${rid}/scenarios/([^/]+)$`));
  if (scenMatch && req.method === 'PUT') {
    state.scenarioPuts += 1;
    const name = decodeURIComponent(scenMatch[1]);
    const lib = { poses: state.rig.poses, scenarios: state.rig.scenarios };
    const validated = E.validateScenario(body, state.rig.rig, lib, `scenarios.${name}`);
    state.rig.scenarios[name] = validated;
    state.rig.updated_at = new Date().toISOString();
    return send(200, { rig: state.rig, runs: state.runs, power: E.budgetPower(state.rig.rig, state.rows) });
  }
  if (p === `/api/animatronics/rigs/${rid}/look-at` && req.method === 'POST') {
    const la = E.lookAt(state.rig.rig, { azDeg: Number(body.azDeg || 0), elDeg: Number(body.elDeg || 0) });
    const lib = { poses: state.rig.poses, scenarios: state.rig.scenarios };
    const compiled = E.compileSteps(state.rig.rig, lib, la.steps, state.rig.current_pose);
    const sim = E.rehearse(state.rig.rig, compiled, undefined, state.rows);
    const power = E.budgetPower(state.rig.rig, state.rows, compiled);
    const report = { durationMs: sim.durationMs, frames: sim.frames, channels: sim.channels, warningFrames: sim.warningFrames, power, verdict: { ...sim.verdict, ok: sim.verdict.ok && power.verdict !== 'refuse', power: power.verdict, summary: `ok — ${sim.durationMs} ms` } };
    state.runs.unshift({ run: state.runs.length + 1, kind: 'look-at', scenario: `az ${body.azDeg}° el ${body.elDeg}°`, frames: sim.frames, verdict: report.verdict.summary, created_at: new Date().toISOString() });
    return send(200, { lookAt: { pose: la.pose, residualDeg: la.residualDeg, reachable: la.reachable, used: la.used }, report, frames: { frameMs: compiled.frameMs, axisIndex: compiled.axisIndex, actual: sim.actual }, lines: E.frameLines(compiled.outputs, compiled.pulses) });
  }
  if (p === `/api/animatronics/rigs/${rid}/rehearse` && req.method === 'POST') {
    const lib = { poses: state.rig.poses, scenarios: state.rig.scenarios };
    const steps = body.steps
      ? E.validateScenario({ steps: body.steps }, state.rig.rig, lib, 'steps').steps
      : [{ kind: 'run', scenario: body.scenario || 'BLINK' }];
    const compiled = E.compileSteps(state.rig.rig, lib, steps, state.rig.current_pose);
    const sim = E.rehearse(state.rig.rig, compiled, undefined, state.rows);
    const power = E.budgetPower(state.rig.rig, state.rows, compiled);
    const ok = sim.verdict.ok && power.verdict !== 'refuse';
    const reasons = [...sim.verdict.reasons, ...power.reasons];
    const report = { durationMs: sim.durationMs, frames: sim.frames, channels: sim.channels, warningFrames: sim.warningFrames, power, verdict: { ...sim.verdict, ok, power: power.verdict, reasons, summary: ok ? `ok — ${sim.durationMs} ms` : `refused — ${reasons[0]}` } };
    state.runs.unshift({ run: state.runs.length + 1, kind: 'rehearse', scenario: body.scenario || 'custom', frames: sim.frames, verdict: report.verdict.summary, created_at: new Date().toISOString() });
    return send(200, { report, frames: { frameMs: compiled.frameMs, axisIndex: compiled.axisIndex, actual: sim.actual }, lines: E.frameLines(compiled.outputs, compiled.pulses) });
  }
  if (p === `/api/animatronics/rigs/${rid}/runs`) return send(200, { runs: state.runs });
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
  if (pathname === '/api/animatronics/assets/protocol.js') {
    const src = fs.readFileSync(path.join(pkgDir, 'routes', 'engine', 'protocol.js'), 'utf8');
    res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
    return res.end(`(function(){var exports={};var module={exports:exports};\n${src}\nwindow.AnimatronicsProtocol=module.exports;})();\n`);
  }
  if (pathname.startsWith('/api/animatronics/assets/')) {
    const name = path.basename(pathname);
    res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
    return res.end(fs.readFileSync(path.join(pkgDir, 'tools', name), 'utf8'));
  }
  return false;
}

/** Fake Web Serial controller answering HELLO and OK lines so Arm/Disarm runs end-to-end. */
const FAKE_SERIAL_INIT = `
(() => {
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  function checksum(body) { let x = 0; for (let i = 0; i < body.length; i += 1) x ^= body.charCodeAt(i) & 0xff; return x.toString(16).toUpperCase().padStart(2, '0'); }
  function wire(body) { return body + '*' + checksum(body) + '\\n'; }
  Object.defineProperty(navigator, 'serial', {
    configurable: true,
    value: {
      async requestPort() {
        let push;
        const readable = new ReadableStream({ start(c) { push = c; } });
        const reply = (body) => push.enqueue(enc.encode(wire(body)));
        const writable = new WritableStream({
          write(chunk) {
            for (const raw of dec.decode(chunk).split('\\n').filter(Boolean)) {
              const star = raw.lastIndexOf('*');
              const body = star > 0 ? raw.slice(0, star) : raw;
              const parts = body.split(' ');
              if (parts[0] === 'H') reply('HELLO oshal-animatronics/1 board=pca9685 channels=16');
              else if (parts[0] === 'L') reply('OK L ' + parts[1]);
              else if (parts[0] === 'F') reply('OK ' + parts[1]);
              else if (parts[0] === 'E') reply('OK E');
              else if (parts[0] === 'R') reply('OK R');
            }
          },
        });
        return { open: async () => {}, close: async () => {}, readable, writable };
      },
    },
  });
})();
`;

async function startServer() {
  const state = createB1State();
  const server = http.createServer(async (req, res) => {
    try {
      const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
      if (serveStatic(pathname, res) !== false) return;
      const body = req.method === 'POST' || req.method === 'PATCH' || req.method === 'PUT' ? await readJsonBody(req) : {};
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

test('desktop 1440x900: Look-at pad, calibration save disarms armed rig, and scenario JSON editor validation & save', async () => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addInitScript(FAKE_SERIAL_INIT);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('dialog', (d) => d.accept());

  await page.goto(`${server.baseUrl}/api/animatronics/app`, { waitUntil: 'networkidle' });
  await page.waitForSelector('#editor:not([hidden])');

  // 1. Look-at pad pointer click + keyboard Home centering
  const pad = page.locator('#lookpad');
  await pad.scrollIntoViewIfNeeded();
  const padBox = await pad.boundingBox();
  assert.ok(padBox && padBox.width > 50, 'lookpad rendered');
  await pad.click({ position: { x: padBox.width * 0.8, y: padBox.height * 0.25 } });
  await page.waitForFunction(() => /az 3[0-9]|az 40/.test(document.getElementById('look-readout')?.textContent || ''), null, { timeout: 5000 });
  const readoutRight = await page.textContent('#look-readout');
  assert.match(readoutRight, /eyes\.pan|neck\.pan/, `look-readout shows joint angles: ${readoutRight}`);
  assert.match(await page.textContent('#runs'), /look-at/);

  await pad.focus();
  await page.keyboard.press('Home');
  await page.waitForFunction(() => /az 0\.0°, el 0\.0°/.test(document.getElementById('look-readout')?.textContent || ''), null, { timeout: 5000 });

  // 2. Connect + Arm rig -> edit calibration table -> Save calibration disarms the rig
  await page.click('#tab-setup');
  await page.click('#connect');
  await page.waitForFunction(() => !document.getElementById('arm')?.disabled, null, { timeout: 5000 });
  await page.click('#arm');
  await page.waitForFunction(() => document.getElementById('armed-pill')?.textContent === 'ARMED', null, { timeout: 5000 });
  assert.match(await page.textContent('#link-pill'), /pca9685/);

  await page.fill('#channels tr[data-id="jaw"] input[data-key="centerUs"]', '1525');
  await page.fill('#channels tr[data-id="jaw"] input[data-key="maxDegPerS"]', '210');
  await page.click('#save-rig');
  await page.waitForFunction(() => document.getElementById('toast')?.textContent?.includes('rig is disarmed'), null, { timeout: 5000 });
  assert.equal(await page.textContent('#armed-pill'), 'disarmed', 'saving calibration disarms armed rig');
  assert.equal(await page.isDisabled('#play'), true, 'Play disabled after calibration save disarms rig');
  const savedJaw = server.state.rig.rig.channels.find((c) => c.id === 'jaw');
  assert.equal(savedJaw.centerUs, 1525);
  assert.equal(savedJaw.maxDegPerS, 210);

  // 3. Scenario JSON editor: invalid JSON blocked inline (zero PUTs), then new scenario + valid JSON save + rehearse ok
  await page.click('#tab-perform');
  const putsBefore = server.state.scenarioPuts;
  await page.fill('#scenario-json', '{ "steps": [ broken json');
  await page.click('#save-scenario');
  await page.waitForFunction(() => /Not valid JSON/i.test(document.getElementById('scenario-error')?.textContent || ''), null, { timeout: 5000 });
  assert.equal(await page.getAttribute('#scenario-json', 'aria-invalid'), 'true');
  assert.equal(server.state.scenarioPuts, putsBefore, 'malformed JSON must never send PUT');

  // Create new scenario via in-page name dialog, edit JSON, save, and rehearse ok
  await page.click('#new-scenario');
  await page.waitForSelector('#name-dialog[open]');
  await page.fill('#behavior-name', 'SURPRISE_B1');
  await page.click('#name-submit');
  await page.waitForFunction(() => document.getElementById('scenario-select')?.value === 'SURPRISE_B1', null, { timeout: 5000 });

  const customScen = JSON.stringify({
    description: 'B1 quick glance and hold',
    steps: [
      { kind: 'move', pose: 'LOOK_LEFT', ms: 400, ease: 'in-out' },
      { kind: 'hold', ms: 200 },
      { kind: 'move', pose: 'NEUTRAL', ms: 400, ease: 'in-out' },
    ],
  }, null, 2);
  await page.fill('#scenario-json', customScen);
  await page.click('#save-scenario');
  await page.waitForFunction(() => document.getElementById('toast')?.textContent?.includes('Scenario SURPRISE_B1 saved'), null, { timeout: 5000 });
  assert.equal(await page.textContent('#scenario-error'), '');
  assert.equal(await page.getAttribute('#scenario-json', 'aria-invalid'), null);
  await page.click('#rehearse');
  await page.waitForSelector('#verdict.verdict.ok');

  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth), false);
  assert.deepEqual(errors, [], `unexpected desktop errors: ${errors.join('; ')}`);
  await context.close();
});

test('phone 412x915: Look-at sheet, Scenarios JSON editor, and Rig setup calibration fit with >=44px taps and zero overflow', async () => {
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });

  await page.goto(`${server.baseUrl}/api/animatronics/app`, { waitUntil: 'networkidle' });
  await page.waitForSelector('#editor:not([hidden])');

  // Open Look sheet on phone and tap lookpad
  await page.click('.view-tab.phone[data-sheet="look"]');
  await page.waitForSelector('[data-sheet-id="look"].open #lookpad');
  const box = await page.locator('#lookpad').boundingBox();
  await page.mouse.click(box.x + box.width * 0.25, box.y + box.height * 0.5);
  await page.waitForFunction(() => /az -30/.test(document.getElementById('look-readout')?.textContent || ''), null, { timeout: 5000 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth), false, 'phone Look sheet overflow');

  // Open Scenarios sheet on phone and check >=44px action buttons + rehearse
  await page.click('.view-tab.phone[data-sheet="scenarios"]');
  await page.waitForSelector('[data-sheet-id="scenarios"].open #save-scenario');
  const scenMetrics = await page.evaluate(() => ({
    saveH: document.getElementById('save-scenario').getBoundingClientRect().height,
    rehH: document.getElementById('rehearse').getBoundingClientRect().height,
    overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
  }));
  assert.ok(scenMetrics.saveH >= 44, `phone #save-scenario height >= 44px (got ${scenMetrics.saveH})`);
  assert.ok(scenMetrics.rehH >= 44, `phone #rehearse height >= 44px (got ${scenMetrics.rehH})`);
  assert.equal(scenMetrics.overflow, false, 'phone Scenarios sheet overflow');

  assert.deepEqual(errors, [], `unexpected phone errors: ${errors.join('; ')}`);
  await context.close();
});
