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
    try { return require(id); } catch (_) { /* try next */ }
  }
  throw new Error('Playwright is not installed in scripts/toolchain/node_modules or OSHAL_CORE_ROOT');
}

function synthesizeMonoWav(sampleRate = 8000, durationSec = 0.6) {
  const count = Math.floor(sampleRate * durationSec);
  const dataSize = count * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + dataSize, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22); buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < count; i += 1) {
    const t = i / sampleRate;
    const amp = t >= 0.12 && t <= 0.45 ? 0.8 : 0;
    const sample = Math.round(Math.sin(2 * Math.PI * 440 * t) * amp * 32767);
    buf.writeInt16LE(sample, 44 + i * 2);
  }
  return buf;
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

function createAnimatronicsState() {
  const catalog = E.loadServoCatalog(path.join(pkgDir, 'catalog', 'servos.json'));
  const rows = E.servoMap(catalog.servos);
  const templates = E.buildTemplates(rows);
  const skull = templates.find((t) => t.id === 'skull');
  const rigId = '11111111-1111-4111-8111-111111111111';
  const rig = {
    rig_id: rigId, title: 'Porch Talking Skull', rig: skull.rig,
    poses: skull.poses, scenarios: skull.scenarios, armed: false,
    axes: [...E.axisMap(skull.rig).keys()],
    current_pose: E.neutralPose(skull.rig),
    run_count: 0, last_report: null,
    updated_at: new Date().toISOString(),
  };
  return { catalog, rows, templates, rig, runs: [], rehearsals: [] };
}

function handleApiRoute(state, req, res, body) {
  const send = (code, payload) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(payload)); };
  const p = new URL(req.url, 'http://127.0.0.1').pathname;
  if (p === '/api/animatronics/capabilities') {
    return send(200, {
      contract: E.describeRigContract(),
      behaviour: E.describeBehaviourContract(),
      templates: state.templates.map((t) => ({ id: t.id, title: t.title, description: t.description, channels: t.rig.channels.length })),
    });
  }
  if (p === '/api/animatronics/catalog/servos') return send(200, state.catalog);
  if (p === '/api/animatronics/rigs') return send(200, { rigs: [state.rig] });
  if (p === `/api/animatronics/rigs/${state.rig.rig_id}`) {
    return send(200, { rig: state.rig, runs: state.runs, power: E.budgetPower(state.rig.rig, state.rows) });
  }
  if (p === `/api/animatronics/rigs/${state.rig.rig_id}/runs`) return send(200, { runs: state.runs });
  if (p === `/api/animatronics/rigs/${state.rig.rig_id}/rehearse` && req.method === 'POST') {
    const lib = { poses: state.rig.poses, scenarios: state.rig.scenarios };
    const steps = body.steps
      ? E.validateScenario({ steps: body.steps }, state.rig.rig, lib, 'steps').steps
      : [{ kind: 'run', scenario: body.scenario || 'TALK' }];
    const compiled = E.compileSteps(state.rig.rig, lib, steps, state.rig.current_pose);
    const rehearsal = E.rehearse(state.rig.rig, compiled);
    const power = E.budgetPower(state.rig.rig, state.rows, compiled);
    const report = {
      durationMs: rehearsal.durationMs, frames: rehearsal.frames,
      channels: rehearsal.channels, power,
      verdict: { ...rehearsal.verdict, summary: rehearsal.verdict.ok ? `Rehearsal ok (${rehearsal.durationMs} ms)` : rehearsal.verdict.reasons[0] },
    };
    const lines = E.frameLines(compiled.outputs, compiled.pulses);
    state.rehearsals.push({ body, compiled, report, lines });
    state.runs.unshift({ run: state.runs.length + 1, kind: 'rehearse', scenario: body.scenario || 'inline', frames: rehearsal.frames, verdict: report.verdict.summary, created_at: new Date().toISOString() });
    return send(200, { report, frames: { frameMs: compiled.frameMs, axisIndex: compiled.axisIndex, actual: rehearsal.actual }, lines });
  }
  return send(404, { error: 'not_found', path: p });
}

function serveStaticAsset(pathname, res) {
  if (pathname === '/favicon.ico' || pathname.startsWith('/shared/ui/')) {
    res.writeHead(200, { 'Content-Type': pathname.endsWith('.css') ? 'text/css' : 'application/javascript' });
    return res.end('');
  }
  if (pathname === '/cockpit/js/app-workflows.js') {
    res.writeHead(200, { 'Content-Type': 'application/javascript' });
    return res.end('export function mountConnectedActions(){return Promise.resolve();}');
  }
  if (pathname === '/cockpit/js/app-handoff.js') {
    res.writeHead(200, { 'Content-Type': 'application/javascript' });
    return res.end('export function receiveHandoff(){return Promise.resolve(null);}');
  }
  if (pathname === '/api/animatronics/app') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(fs.readFileSync(path.join(pkgDir, 'tools', 'animatronics.html'), 'utf8'));
  }
  if (pathname.startsWith('/api/animatronics/assets/')) {
    const name = path.basename(pathname);
    const filePath = name === 'protocol.js'
      ? path.join(pkgDir, 'routes', 'engine', 'protocol.js')
      : path.join(pkgDir, 'tools', name);
    res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
    if (name === 'protocol.js') {
      const mod = E;
      return res.end(`window.AnimatronicsProtocol = { encodeEstop: () => ${JSON.stringify(mod.encodeEstop())}, encodeRelease: () => ${JSON.stringify(mod.encodeRelease())} };`);
    }
    return res.end(fs.readFileSync(filePath, 'utf8'));
  }
  return false;
}

async function startFixtureServer() {
  const state = createAnimatronicsState();
  const server = http.createServer(async (req, res) => {
    try {
      const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
      if (serveStaticAsset(pathname, res) !== false) return;
      const body = req.method === 'POST' ? await readJsonBody(req) : {};
      handleApiRoute(state, req, res, body);
    } catch (err) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'bad_request', message: err.message, field: err.field }));
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return { baseUrl: `http://127.0.0.1:${port}`, state, stop: () => new Promise((r) => server.close(r)) };
}

let browser;
let server;

before(async () => {
  server = await startFixtureServer();
  browser = await loadPlaywright().chromium.launch({ headless: true });
});

after(async () => {
  await browser?.close();
  await server?.stop();
});

test('desktop 1440x900: WebAudio WAV envelope extraction + Pumpkin speak BroadcastChannel & postMessage hand-offs', async () => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  await page.goto(`${server.baseUrl}/api/animatronics/app`, { waitUntil: 'networkidle' });
  await page.waitForSelector('#editor:not([hidden])');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  assert.equal(overflow, false, 'desktop 1440x900 must have zero horizontal overflow');

  // 1) WebAudio audio-file -> TALK envelope
  const wav = synthesizeMonoWav(8000, 0.6);
  const beforeWav = server.state.rehearsals.length;
  await page.setInputFiles('#talk-audio-file', { name: 'porch-clip.wav', mimeType: 'audio/wav', buffer: wav });
  await page.waitForFunction(() => document.getElementById('talk-envelope-status')?.textContent?.includes('porch-clip.wav'));
  await page.waitForSelector('#verdict.verdict.ok');
  await page.waitForSelector('#replay:not([disabled])');
  assert.equal(server.state.rehearsals.length, beforeWav + 1, 'audio clip triggers real rehearsal');
  const wavRun = server.state.rehearsals.at(-1);
  assert.equal(wavRun.report.verdict.ok, true, 'WAV TALK envelope rehearses ok on skull jaw');
  assert.ok(wavRun.lines.length >= 2, 'controller protocol lines generated from compiled jaw frames');
  const wavStep = JSON.parse(await page.inputValue('#scenario-json')).steps[0];
  assert.equal(wavStep.kind, 'talk');
  assert.ok(Math.max(...wavStep.envelope) > 0.8 && wavStep.envelope.at(-1) === 0, 'envelope captures burst peak and closes cleanly');
  const jawIdx = wavRun.compiled.axisIndex['jaw.open'];
  const jawAngles = wavRun.compiled.angles.map((r) => r[jawIdx]);
  assert.ok(Math.max(...jawAngles) > 25 && Math.max(...jawAngles) <= 35 && Math.min(...jawAngles) >= 0, 'jaw angles stay strictly inside [0, 35]');

  // 2) Pumpkin speak browser hand-off over BroadcastChannel (text only -> speech envelope)
  const beforeBc = server.state.rehearsals.length;
  await page.evaluate(() => {
    const ch = new BroadcastChannel('oshal-animatronics-talk');
    ch.postMessage({ type: 'oshal:pumpkin-speak', text: 'Beware the porch!', play: false });
    ch.close();
  });
  await page.waitForFunction(() => document.getElementById('talk-envelope-status')?.textContent?.includes('Beware the porch!'));
  await page.waitForFunction(() => document.querySelectorAll('#runs li').length >= 2);
  assert.equal(server.state.rehearsals.length, beforeBc + 1, 'BroadcastChannel speak triggers rehearsal');
  assert.equal(server.state.rehearsals.at(-1).report.verdict.ok, true, 'speech cadence envelope rehearses ok');

  // 3) Pumpkin speak browser hand-off over same-origin postMessage (explicit envelope)
  const beforePm = server.state.rehearsals.length;
  await page.evaluate(() => {
    window.postMessage({ type: 'oshal:pumpkin-speak', envelopeHz: 10, envelope: [0, 0.4, 0.9, 0.4, 0], play: false }, window.location.origin);
  });
  await page.waitForFunction(() => document.getElementById('scenario-json')?.value?.includes('0.9'));
  await page.waitForFunction(() => document.querySelectorAll('#runs li').length >= 3);
  assert.equal(server.state.rehearsals.length, beforePm + 1, 'same-origin postMessage triggers rehearsal');
  assert.deepEqual(JSON.parse(await page.inputValue('#scenario-json')).steps[0].envelope, [0, 0.4, 0.9, 0.4, 0]);
  assert.equal(server.state.rehearsals.at(-1).report.verdict.ok, true);
  assert.deepEqual(errors, [], `unexpected browser errors: ${errors.join('; ')}`);
  await context.close();
});

test('phone 412x915: Scenarios sheet opens cleanly, 44px touch targets, WebAudio WAV envelope, zero overflow', async () => {
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  await page.goto(`${server.baseUrl}/api/animatronics/app`, { waitUntil: 'networkidle' });
  await page.waitForSelector('#editor:not([hidden])');
  await page.click('.view-tab.phone[data-sheet="scenarios"]');
  await page.waitForSelector('section[data-sheet-id="scenarios"].open');
  const metrics = await page.evaluate(() => {
    const btn = document.getElementById('talk-from-audio').getBoundingClientRect();
    return {
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      btnHeight: btn.height,
    };
  });
  assert.equal(metrics.overflow, false, 'phone 412x915 must have zero horizontal overflow');
  assert.ok(metrics.btnHeight >= 44, `Audio -> TALK button height must be >= 44px on phone (got ${metrics.btnHeight})`);

  const wav = synthesizeMonoWav(8000, 0.5);
  const beforeMobile = server.state.rehearsals.length;
  await page.setInputFiles('#talk-audio-file', { name: 'mobile-clip.wav', mimeType: 'audio/wav', buffer: wav });
  await page.waitForFunction(() => document.getElementById('talk-envelope-status')?.textContent?.includes('mobile-clip.wav'));
  await page.waitForSelector('#verdict.verdict.ok', { state: 'attached' });
  await page.waitForSelector('#replay:not([disabled])');
  await page.click('#tab-more');
  await page.click('#more-menu [data-sheet="log"]');
  await page.waitForSelector('#verdict.verdict.ok', { state: 'visible' });
  assert.equal(server.state.rehearsals.length, beforeMobile + 1);
  assert.equal(server.state.rehearsals.at(-1).report.verdict.ok, true);
  assert.deepEqual(errors, [], `unexpected phone errors: ${errors.join('; ')}`);
  await context.close();
});
