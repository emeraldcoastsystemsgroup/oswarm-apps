import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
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

/** Minimal RFC 6455 loopback WebSocket controller server emulating animatronics_wifi_tcp.ino. */
function startFakeWifiController() {
  const written = [];
  const sockets = new Set();
  const sendText = (sock, text) => {
    const payload = Buffer.from(text, 'utf8');
    const hdr = payload.length < 126
      ? Buffer.from([0x81, payload.length])
      : Buffer.from([0x81, 126, (payload.length >> 8) & 0xff, payload.length & 0xff]);
    sock.write(Buffer.concat([hdr, payload]));
  };
  const wsServer = http.createServer((_req, res) => { res.writeHead(426); res.end('Upgrade Required'); });
  wsServer.on('upgrade', (req, socket) => {
    const key = req.headers['sec-websocket-key'];
    const accept = crypto.createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    sockets.add(socket);
    let buf = Buffer.alloc(0);
    socket.on('close', () => sockets.delete(socket));
    socket.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      while (buf.length >= 2) {
        const op = buf[0] & 0x0f;
        const masked = (buf[1] & 0x80) !== 0;
        let len = buf[1] & 0x7f;
        let off = 2;
        if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
        const need = off + (masked ? 4 : 0) + len;
        if (buf.length < need) return;
        const mask = masked ? buf.subarray(off, off + 4) : null;
        const body = Buffer.from(buf.subarray(off + (masked ? 4 : 0), need));
        buf = buf.subarray(need);
        if (op === 0x08) { socket.end(); return; }
        if (mask) for (let i = 0; i < body.length; i += 1) body[i] ^= mask[i & 3];
        for (const raw of body.toString('utf8').split('\n').filter(Boolean)) {
          written.push(raw);
          const msg = E.parseLine(raw);
          if (msg.kind === 'hello') sendText(socket, E.encodeHelloReply('pca9685', 16, 'wifi-tcp'));
          else if (msg.kind === 'limits') sendText(socket, E.encodeOk(`L ${msg.channel}`));
          else if (msg.kind === 'frame') sendText(socket, E.encodeOk(String(msg.seq)));
          else if (msg.kind === 'estop') sendText(socket, E.encodeEstopped());
          else if (msg.kind === 'release') sendText(socket, E.encodeOk('R'));
        }
      }
    });
  });
  return {
    wsServer, written,
    async listen() {
      await new Promise((resolve) => wsServer.listen(0, '127.0.0.1', resolve));
      return `ws://127.0.0.1:${wsServer.address().port}`;
    },
    async close() {
      for (const s of sockets) s.destroy();
      await new Promise((r) => wsServer.close(r));
    },
  };
}

function createState() {
  const catalog = E.loadServoCatalog(path.join(pkgDir, 'catalog', 'servos.json'));
  const rows = E.servoMap(catalog.servos);
  const templates = E.buildTemplates(rows);
  const eyes = templates.find((t) => t.id === 'two-axis-eyes');
  const rig = {
    rig_id: '55555555-5555-4555-8555-555555555555',
    title: 'Wi-Fi Eyes Rig', rig: JSON.parse(JSON.stringify(eyes.rig)),
    poses: eyes.poses, scenarios: eyes.scenarios, armed: false,
    axes: [...E.axisMap(eyes.rig).keys()], current_pose: E.neutralPose(eyes.rig),
    run_count: 0, last_report: null, updated_at: new Date().toISOString(),
  };
  return { catalog, rows, templates, rig, runs: [] };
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
    return send(200, { rig: state.rig, power: E.budgetPower(next, state.rows), disarmed: wasArmed });
  }
  if (p === `/api/animatronics/rigs/${rid}/runs`) return send(200, { runs: state.runs });
  if (p === `/api/animatronics/rigs/${rid}/arm` && req.method === 'POST') {
    state.rig.armed = true;
    state.rig.current_pose = E.neutralPose(state.rig.rig);
    const compiled = E.compileSteps(state.rig.rig, { poses: {}, scenarios: {} }, [], state.rig.current_pose);
    const lines = [E.encodeHello(), ...state.rig.rig.channels.map((c) => E.encodeLimits(c.channel, c.minUs, c.maxUs)), E.encodeFrame(0, state.rig.rig.channels.map((c, i) => [c.channel, compiled.pulses[0][i]]))];
    state.runs.unshift({ run: state.runs.length + 1, kind: 'arm', scenario: null, frames: 1, verdict: 'armed', created_at: new Date().toISOString() });
    return send(200, { rig: state.rig, power: E.budgetPower(state.rig.rig, state.rows), lines });
  }
  if (p === `/api/animatronics/rigs/${rid}/disarm` && req.method === 'POST') {
    state.rig.armed = false;
    state.runs.unshift({ run: state.runs.length + 1, kind: 'disarm', scenario: null, frames: 0, verdict: 'disarmed', created_at: new Date().toISOString() });
    return send(200, { rig: state.rig, lines: [E.encodeEstop()] });
  }
  if (p === `/api/animatronics/rigs/${rid}/play` && req.method === 'POST') {
    const compiled = E.compileSteps(state.rig.rig, { poses: state.rig.poses, scenarios: state.rig.scenarios }, [{ kind: 'run', scenario: body.scenario }], state.rig.current_pose);
    const sim = E.rehearse(state.rig.rig, compiled, undefined, state.rows);
    const power = E.budgetPower(state.rig.rig, state.rows, compiled);
    const report = { durationMs: compiled.durationMs, frames: compiled.angles.length, channels: sim.channels, warningFrames: sim.warningFrames, electricalCompanion: sim.electricalCompanion, power, end: compiled.end, verdict: { ...sim.verdict, power: power.verdict, summary: `ok — ${compiled.durationMs} ms` } };
    const lines = E.frameLinesForBoard(state.rig.rig.controller.board, compiled.outputs, compiled.pulses, state.rig.rig.channels, 100);
    state.rig.current_pose = compiled.end;
    state.runs.unshift({ run: state.runs.length + 1, kind: 'play', scenario: body.scenario, frames: compiled.angles.length, verdict: report.verdict.summary, created_at: new Date().toISOString() });
    return send(200, { run: state.runs.length, rig: state.rig, report, frames: { frameMs: 5, axisIndex: compiled.axisIndex, actual: sim.actual }, lines });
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

let server; let baseUrl; let browser; let state; let wifiCtrl; let wsUrl;
before(async () => {
  state = createState();
  wifiCtrl = startFakeWifiController();
  wsUrl = await wifiCtrl.listen();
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
after(async () => {
  if (browser) await browser.close();
  if (wifiCtrl) await wifiCtrl.close();
  if (server) await new Promise((r) => server.close(r));
});

async function runWifiFlow(viewport, isPhone) {
  state = createState();
  wifiCtrl.written.length = 0;
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('dialog', (d) => d.accept());

  await page.goto(`${baseUrl}/api/animatronics/app`, { waitUntil: 'networkidle' });
  await page.waitForSelector('#editor:not([hidden])');

  if (isPhone) { await page.click('#tab-more'); await page.click('#more-setup'); }
  else { await page.click('#tab-setup'); }
  await page.selectOption('#controller-transport', 'wifi-tcp');
  await page.waitForSelector('#controller-endpoint:not([hidden])');
  await page.fill('#controller-endpoint', wsUrl);
  await page.click('#save-rig');
  await page.waitForFunction(() => document.getElementById('connect').textContent === 'Connect (Wi-Fi)');

  await page.click('#connect');
  await page.waitForFunction(() => !document.getElementById('arm').disabled);
  await page.click('#arm');
  await page.waitForFunction(() => document.getElementById('link-pill').textContent.includes('wifi-tcp'));
  const linkInfo = await page.locator('#link-info').textContent();
  assert.match(linkInfo, /transportwifi-tcp/i);
  assert.match(linkInfo, /pca9685 16 ch \(wifi-tcp\)/);

  if (isPhone) {
    await page.click('#tab-more');
    await page.click('#more-perform');
    await page.click('.view-tab.phone[data-sheet="scenarios"]');
  } else {
    await page.click('#tab-perform');
  }
  await page.selectOption('#scenario-select', 'GLANCE_LEFT');
  await page.click('#play');
  await page.waitForFunction(() => document.getElementById('stream-state').textContent === 'idle' && document.querySelectorAll('#runs li').length >= 2);

  assert.ok(wifiCtrl.written.includes('H*48'), 'sent H*48 over real WebSocket');
  assert.ok(wifiCtrl.written.some((l) => l.startsWith('F 100 ')), 'streamed F <seq> frames over real WebSocket');

  await page.click('#estop');
  await page.waitForFunction(() => !document.getElementById('release').disabled);
  assert.equal(wifiCtrl.written[wifiCtrl.written.length - 1], 'E*45');
  await page.click('#release');
  await page.waitForFunction(() => document.getElementById('release').disabled);
  assert.equal(wifiCtrl.written[wifiCtrl.written.length - 1], 'R*52');

  const fit = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  assert.ok(fit.sw <= fit.cw, `zero horizontal overflow at ${viewport.width}x${viewport.height} (${fit.sw} > ${fit.cw})`);
  if (isPhone) {
    const estopH = await page.locator('#estop').evaluate((el) => el.getBoundingClientRect().height);
    assert.ok(estopH >= 44, `phone E-STOP height ${estopH}px >= 44px`);
  }
  assert.deepEqual(errors, [], `zero console/page errors at ${viewport.width}x${viewport.height}`);
  await context.close();
}

test('desktop 1440x900: wifi-tcp rig connects via real WebSocket, verifies HELLO transport=wifi-tcp, plays, and e-stops', async () => {
  await runWifiFlow({ width: 1440, height: 900 }, false);
});

test('phone 412x915: wifi-tcp rig connects via real WebSocket with >=44px taps and zero overflow', async () => {
  await runWifiFlow({ width: 412, height: 915 }, true);
});
