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

function createBusState() {
  const catalog = E.loadServoCatalog(path.join(pkgDir, 'catalog', 'servos.json'));
  const rows = E.servoMap(catalog.servos);
  const templates = E.buildTemplates(rows);
  const eyes = templates.find((t) => t.id === 'two-axis-eyes');
  const rig = {
    rig_id: '44444444-4444-4444-8444-444444444444',
    title: 'Bus Eyes Rig', rig: JSON.parse(JSON.stringify(eyes.rig)),
    poses: eyes.poses, scenarios: eyes.scenarios, armed: false,
    axes: [...E.axisMap(eyes.rig).keys()], current_pose: E.neutralPose(eyes.rig),
    run_count: 0, last_report: null, updated_at: new Date().toISOString(),
  };
  return { catalog, rows, templates, rig, runs: [], channelState: null };
}

function buildArmLines(rig, pose) {
  const compiled = E.compileSteps(rig, { poses: {}, scenarios: {} }, [], pose);
  if (rig.controller.board === 'serial-bus') {
    const limits = rig.channels.map((c) => { const l = E.busLimitsForChannel(c); return E.encodeBusLimits(c.channel, l.minPos, l.maxPos); });
    const neutral = E.encodeBusFrame(0, rig.channels.map((c, i) => [c.channel, E.pulseToBusPos(compiled.pulses[0][i], c.minUs, c.maxUs)]));
    return [E.encodeHello(), ...limits, neutral, E.encodeReadState(rig.channels.map((c) => c.channel))];
  }
  return [E.encodeHello(), ...rig.channels.map((c) => E.encodeLimits(c.channel, c.minUs, c.maxUs)), E.encodeFrame(0, rig.channels.map((c, i) => [c.channel, compiled.pulses[0][i]]))];
}

function handleApi(state, req, res, body) {
  const send = (code, payload) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(payload)); };
  const p = new URL(req.url, 'http://127.0.0.1').pathname;
  const rid = state.rig.rig_id;
  if (p === '/api/animatronics/capabilities') {
    return send(200, { contract: E.describeRigContract(), behaviour: E.describeBehaviourContract(), protocol: E.describeProtocol(), templates: state.templates.map((t) => ({ id: t.id, title: t.title, description: t.description, channels: t.rig.channels.length })) });
  }
  if (p === '/api/animatronics/catalog/servos') return send(200, state.catalog);
  if (p === '/api/animatronics/rigs') return send(200, { rigs: [state.rig] });
  if (p === `/api/animatronics/rigs/${rid}` && req.method === 'GET') {
    return send(200, { rig: state.rig, runs: state.runs, power: E.budgetPower(state.rig.rig, state.rows) });
  }
  if (p === `/api/animatronics/rigs/${rid}` && req.method === 'PATCH') {
    const next = E.validateRig(body.rig);
    const wasArmed = state.rig.armed;
    state.rig = { ...state.rig, rig: next, armed: false, axes: [...E.axisMap(next).keys()], current_pose: E.neutralPose(next), updated_at: new Date().toISOString() };
    state.channelState = null;
    return send(200, { rig: state.rig, power: E.budgetPower(next, state.rows), disarmed: wasArmed });
  }
  if (p === `/api/animatronics/rigs/${rid}/runs`) return send(200, { runs: state.runs });
  if (p === `/api/animatronics/rigs/${rid}/channel-state` && req.method === 'GET') {
    const isBus = state.rig.rig.controller.board === 'serial-bus';
    return send(200, { sense: 'channel-state', board: state.rig.rig.controller.board, supported: isBus, pollLine: isBus ? E.encodeReadState(state.rig.rig.channels.map((c) => c.channel)) : null, channelState: isBus ? state.channelState : null });
  }
  if (p === `/api/animatronics/rigs/${rid}/channel-state` && req.method === 'POST') {
    const sense = E.parseChannelStateInput(state.rig.rig, body);
    state.channelState = sense;
    return send(200, { channelState: sense });
  }
  if (p === `/api/animatronics/rigs/${rid}/arm` && req.method === 'POST') {
    state.rig.armed = true;
    state.rig.current_pose = E.neutralPose(state.rig.rig);
    const lines = buildArmLines(state.rig.rig, state.rig.current_pose);
    state.runs.unshift({ run: state.runs.length + 1, kind: 'arm', scenario: null, frames: 1, verdict: 'armed', created_at: new Date().toISOString() });
    return send(200, { rig: state.rig, power: E.budgetPower(state.rig.rig, state.rows), lines });
  }
  if (p === `/api/animatronics/rigs/${rid}/disarm` && req.method === 'POST') {
    state.rig.armed = false;
    state.runs.unshift({ run: state.runs.length + 1, kind: 'disarm', scenario: null, frames: 0, verdict: 'disarmed', created_at: new Date().toISOString() });
    return send(200, { rig: state.rig, lines: [E.encodeEstop()] });
  }
  if (p === `/api/animatronics/rigs/${rid}/play` && req.method === 'POST') {
    const steps = [{ kind: 'run', scenario: body.scenario }];
    const compiled = E.compileSteps(state.rig.rig, { poses: state.rig.poses, scenarios: state.rig.scenarios }, steps, state.rig.current_pose);
    const sim = E.rehearse(state.rig.rig, compiled, undefined, state.rows);
    const power = E.budgetPower(state.rig.rig, state.rows, compiled);
    const report = { durationMs: compiled.durationMs, frames: compiled.angles.length, channels: sim.channels, warningFrames: sim.warningFrames, electricalCompanion: sim.electricalCompanion, power, end: compiled.end, verdict: { ...sim.verdict, power: power.verdict, summary: `ok — ${compiled.durationMs} ms` } };
    const lines = E.frameLinesForBoard(state.rig.rig.controller.board, compiled.outputs, compiled.pulses, state.rig.rig.channels, 100);
    state.rig.current_pose = compiled.end;
    state.runs.unshift({ run: state.runs.length + 1, kind: 'play', scenario: body.scenario, frames: compiled.angles.length, verdict: report.verdict.summary, created_at: new Date().toISOString() });
    return send(200, { run: state.runs.length, rig: state.rig, report, frames: { frameMs: 5, axisIndex: compiled.axisIndex, actual: sim.actual, busPositions: compiled.busPositions }, lines });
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
  if (pathname === '/api/animatronics/assets/protocol.js') {
    const src = fs.readFileSync(path.join(pkgDir, 'routes', 'engine', 'protocol.js'), 'utf8');
    res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
    return res.end(`(function(){var exports={};var module={exports:exports};\n${src}\nwindow.AnimatronicsProtocol=module.exports;})();\n`);
  }
  const m = /^\/api\/animatronics\/assets\/(animatronics(?:-(?:view|serial|tracker))?\.js)$/.exec(pathname);
  if (m) { res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' }); return res.end(fs.readFileSync(path.join(pkgDir, 'tools', m[1]), 'utf8')); }
  return null;
}

function installFakeBusSerial() {
  window.__busWritten = [];
  window.__busPollCount = 0;
  window.__busPositions = { 0: 2048, 1: 2048 };
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  function checksum(body) { let x = 0; for (let i = 0; i < body.length; i += 1) x ^= body.charCodeAt(i) & 0xff; return x.toString(16).toUpperCase().padStart(2, '0'); }
  function wire(body) { return `${body}*${checksum(body)}\n`; }
  Object.defineProperty(navigator, 'serial', {
    configurable: true,
    value: {
      async requestPort() {
        let push;
        const readable = new ReadableStream({ start(c) { push = c; } });
        const reply = (body) => push.enqueue(enc.encode(wire(body)));
        const writable = new WritableStream({
          write(chunk) {
            const text = dec.decode(chunk);
            for (const raw of text.split('\n').filter(Boolean)) {
              window.__busWritten.push(raw);
              const star = raw.lastIndexOf('*');
              const body = star > 0 ? raw.slice(0, star) : raw;
              const parts = body.split(' ');
              if (parts[0] === 'H') reply('HELLO oshal-animatronics/1 board=serial-bus channels=32');
              else if (parts[0] === 'LB') reply(`OK LB ${parts[1]}`);
              else if (parts[0] === 'P') {
                if (parts[2]) {
                  for (const item of parts[2].split(',')) {
                    const [id, pos] = item.split('=').map(Number);
                    window.__busPositions[id] = pos;
                  }
                }
                reply(`OK ${parts[1]}`);
              } else if (parts[0] === 'S') {
                window.__busPollCount += 1;
                const ids = parts[1] ? parts[1].split(',').map(Number) : [0, 1];
                const temp0 = window.__busPollCount >= 2 ? 72 : 36;
                const items = ids.map((id) => `${id}=${window.__busPositions[id] ?? 2048}:${id === 0 ? 18 : -12}:${id === 0 ? temp0 : 38}`);
                reply(`STATE ${items.join(',')}`);
              } else if (parts[0] === 'E') reply('ESTOP');
              else if (parts[0] === 'R') reply('OK R');
            }
          },
        });
        return { readable, writable, async open() {}, async close() { try { push.close(); } catch (_) {} } };
      },
    },
  });
}

let server; let baseUrl; let browser; let state;
before(async () => {
  state = createBusState();
  server = http.createServer(async (req, res) => {
    const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
    if (serveStatic(pathname, res) !== null) return;
    const body = req.method === 'POST' || req.method === 'PATCH' ? await readJsonBody(req) : {};
    handleApi(state, req, res, body);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  browser = await loadPlaywright().chromium.launch({ headless: true });
});
after(async () => { if (browser) await browser.close(); if (server) await new Promise((r) => server.close(r)); });

async function runBusFlow(viewport, isPhone) {
  state = createBusState();
  const context = await browser.newContext({ viewport });
  await context.addInitScript(installFakeBusSerial);
  const page = await context.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('dialog', (d) => d.accept());

  await page.goto(`${baseUrl}/api/animatronics/app`, { waitUntil: 'networkidle' });
  await page.waitForSelector('#editor:not([hidden])');

  if (isPhone) {
    await page.click('#tab-more');
    await page.click('#more-setup');
  } else {
    await page.click('#tab-setup');
  }
  await page.waitForSelector('#controller-board');
  await page.selectOption('#controller-board', 'serial-bus');
  await page.fill('#supply-volts', '7.4');
  await page.fill('#supply-amps', '6');
  const selects = page.locator('#channels tbody select[data-key="model"]');
  const count = await selects.count();
  for (let i = 0; i < count; i += 1) await selects.nth(i).selectOption('feetech-sts3215');
  await page.click('#save-rig');
  await page.waitForSelector('#bus-telemetry-wrap:not([hidden])');

  await page.click('#connect');
  await page.waitForFunction(() => !document.getElementById('arm').disabled);
  await page.click('#arm');
  await page.waitForFunction(() => document.querySelectorAll('#bus-telemetry tbody tr').length === 2);

  const initialRows = await page.locator('#bus-telemetry tbody tr').allTextContents();
  assert.equal(initialRows.length, 2, 'two serial-bus channels populate channel-state table on arm');
  assert.match(initialRows[0], /eyes\.pan.*2048.*36\.0.*ok/);

  if (isPhone) {
    await page.click('#tab-more');
    await page.click('#more-perform');
    await page.click('.view-tab.phone[data-sheet="scenarios"]');
  } else {
    await page.click('#tab-perform');
  }
  await page.selectOption('#scenario-select', 'GLANCE_LEFT');
  await page.click('#play');
  await page.waitForFunction(() => window.__busWritten.some((l) => l.startsWith('P 100 ')));

  const writtenAfterPlay = await page.evaluate(() => [...window.__busWritten]);
  assert.ok(writtenAfterPlay.some((l) => l.startsWith('LB 0 ')), 'sent LB bus clamp for id 0');
  assert.ok(writtenAfterPlay.some((l) => l.startsWith('P 0 ')), 'sent neutral P 0 bus frame');
  assert.ok(writtenAfterPlay.some((l) => l.startsWith('P 100 ')), 'streamed P <seq> id=pos,… bus frames on Play');
  assert.equal(writtenAfterPlay.some((l) => l.startsWith('F ')), false, 'zero PWM F frames sent on serial-bus board');

  if (isPhone) {
    await page.click('#tab-more');
    await page.click('#more-setup');
  } else {
    await page.click('#tab-setup');
  }
  await page.click('#poll-bus');
  await page.waitForFunction(() => /overtemp/.test(document.getElementById('bus-telemetry').textContent));
  assert.equal(state.channelState.sense, 'channel-state');
  assert.equal(state.channelState.channels[0].tempC, 72);
  assert.equal(state.channelState.channels[0].warn, 'overtemp');

  await page.click('#estop');
  await page.waitForFunction(() => window.__busWritten[window.__busWritten.length - 1] === 'E*45');

  const overflow = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  assert.ok(overflow.sw <= overflow.cw, `no horizontal overflow at ${viewport.width}x${viewport.height} (${overflow.sw} > ${overflow.cw})`);
  if (isPhone) {
    const estopH = await page.locator('#estop').evaluate((el) => el.getBoundingClientRect().height);
    assert.ok(estopH >= 44, `phone E-STOP height ${estopH}px >= 44px`);
  }
  assert.deepEqual(errors, [], `zero console/page errors at ${viewport.width}x${viewport.height}`);
  await context.close();
}

test('desktop 1440x900: serial-bus rig emits P frames and reads channel-state telemetry live', async () => {
  await runBusFlow({ width: 1440, height: 900 }, false);
});

test('phone 412x915: serial-bus rig emits P frames and reads channel-state telemetry cleanly', async () => {
  await runBusFlow({ width: 412, height: 915 }, true);
});
