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
const { E } = require('./helpers');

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

function seedDiscoveredWorld(sim) {
  const rows = [];
  for (let x = 1.62; x <= 2.38; x += 0.04) {
    for (let y = 1.62; y <= 2.18; y += 0.04) {
      const mug = Math.hypot(x - 2.0, y - 1.9) <= 0.075;
      rows.push(`${x.toFixed(4)} ${y.toFixed(4)} ${(mug ? 0.90 : 0.80).toFixed(4)} 0 0 1`);
    }
  }
  const ply = ['ply', 'format ascii 1.0', `element vertex ${rows.length}`, 'property float x', 'property float y', 'property float z', 'property float nx', 'property float ny', 'property float nz', 'end_header', ...rows].join('\n');
  sim.ingestExternalSweep(E.parsePlyPointCloud(ply, sim.world.map.bounds), 'b11 browser seed');
}

function startB11Server(sim) {
  const logs = [];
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
    if (p === '/api/embodied/picture') {
      const sensor = url.searchParams.get('sensor') === 'wrist' ? 'wrist' : 'drone';
      const pic = sim.picture(sensor);
      const png = E.encodeRgbPng(pic.width, pic.height, pic.rgb);
      if (url.searchParams.get('format') === 'png') {
        res.writeHead(200, { 'Content-Type': 'image/png' }); res.end(png); return;
      }
      const imageBase64 = png.toString('base64');
      const visibleEntities = E.visibleEntitiesInPicture(sim.world, pic.camera, pic.width, pic.height);
      json(200, {
        simulated: true, sensor, width: pic.width, height: pic.height,
        rgb: Buffer.from(pic.rgb).toString('base64'),
        mimeType: 'image/png', imageBase64, imageDataUrl: `data:image/png;base64,${imageBase64}`,
        visibleEntities, camera: pic.camera, returns: pic.sweep.hits.length,
      });
      return;
    }
    if (p === '/api/embodied/world/label' && req.method === 'POST') {
      const body = await readJson(req);
      const id = String(body.id || '');
      const label = String(body.label || '').slice(0, 40) || null;
      const target = sim.world.setLabel(id, label, { guess: body.guess, source: body.source, confidence: body.confidence });
      if (!target) { json(404, { error: 'not_discovered', id }); return; }
      json(200, { ok: true, id, label: target.label, labelGuess: target.labelGuess, labelSource: target.labelSource, labelConfidence: target.labelConfidence });
      return;
    }
    if (p === '/api/embodied/log') { json(200, logs.slice(-60)); return; }
    if (p === '/api/embodied/tasks') { json(200, []); return; }
    if (p === '/api/embodied/capabilities') { json(200, { app: 'embodied', simulated: true, tasks: ['explore', 'survey-surface', 'clear-surface', 'fetch-from-appliance', 'fetch-object', 'tidy-floor'], scenarios: E.listScenarios() }); return; }
    if (p === '/api/embodied/build/drone') { json(200, { simulated: true, generated: true, ...E.buildDrone(url.searchParams.get('fit') || 'recon-mini') }); return; }
    if (p === '/api/embodied/build/arm') { json(200, { simulated: true, generated: true, ...E.buildArm(url.searchParams.get('fit') || 'desk-6') }); return; }
    if (p === '/api/embodied/physics/status') { json(200, { backends: ['kinematic', 'physics', 'node'], engine: { connected: false, code: 'unavailable' }, nodes: [] }); return; }
    if (p === '/api/embodied/physics/reports') { json(200, { dir: '/reports', reports: [], policies: [] }); return; }
    if (p === '/api/embodied/physics/media') { json(200, { schema: E.MEDIUM_PROPERTIES_SCHEMA, engine: null, media: E.allMedia().map(E.mediumView), forceModels: [] }); return; }
    res.writeHead(404); res.end();
  });

  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({
    base: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((done) => server.close(done)),
  })));
}

test('B11 Chromium E2E (1440x900 & 412x915): PNG camera pictures decode cleanly and concierge label guesses render badges + >=44px Confirm', async () => {
  const sim = new E.WorldSim();
  seedDiscoveredWorld(sim);
  const objId = sim.world.objects[0].id;
  const surfId = sim.world.surfaces[0].id;
  sim.world.setLabel(objId, 'ceramic mug', { guess: true, source: 'picture-guess', confidence: 'high' });
  sim.world.setLabel(surfId, 'prep counter', { guess: true, source: 'picture-guess', confidence: 'medium' });

  const srv = await startB11Server(sim);
  const browser = await chromium.launch({ headless: true });
  try {
    // 1. Desktop 1440x900: verify PNG decoding + guess badge + Confirm flow
    const deskCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await deskCtx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });

    await page.goto(`${srv.base}/api/embodied/app`, { waitUntil: 'networkidle' });
    await page.locator(`.label-guess-badge[data-guess-id="${objId}"]`).waitFor({ state: 'visible' });

    // Verify real Chromium <img> decodes GET /picture imageDataUrl cleanly
    const pngMetrics = await page.evaluate(async () => {
      const pic = await (await fetch('/api/embodied/picture?sensor=drone')).json();
      const img = new Image();
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = () => reject(new Error('PNG failed to decode'));
        img.src = pic.imageDataUrl;
      });
      return {
        w: img.naturalWidth, h: img.naturalHeight, mimeType: pic.mimeType,
        pngReady: document.getElementById('pic-drone')?.dataset.pngReady,
      };
    });
    assert.equal(pngMetrics.mimeType, 'image/png');
    assert.equal(pngMetrics.w, 160);
    assert.equal(pngMetrics.h, 120);
    assert.equal(pngMetrics.pngReady, '1');

    // Confirm the object's guessed label -> guess badge disappears and label stays confirmed
    await page.locator(`button.label-confirm[data-confirm-label="${objId}"]`).click();
    await page.locator(`.label-guess-badge[data-guess-id="${objId}"]`).waitFor({ state: 'detached' });
    assert.equal(sim.world.object(objId).label, 'ceramic mug');
    assert.equal(sim.world.object(objId).labelGuess, false);
    assert.equal(sim.world.object(objId).labelSource, 'human');
    const deskOverflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
    assert.equal(deskOverflow, false, 'desktop 1440x900 zero horizontal overflow');
    assert.deepEqual(errors, []);
    await deskCtx.close();

    // 2. Phone 412x915: verify surface guess badge + Confirm tap target >= 44px & zero overflow
    const phoneCtx = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });
    const phonePage = await phoneCtx.newPage();
    const phoneErrors = [];
    phonePage.on('pageerror', (e) => phoneErrors.push(`pageerror: ${e.message}`));
    phonePage.on('console', (m) => { if (m.type() === 'error') phoneErrors.push(`console: ${m.text()}`); });

    await phonePage.goto(`${srv.base}/api/embodied/app`, { waitUntil: 'networkidle' });
    const confirmBtn = phonePage.locator(`button.label-confirm[data-confirm-label="${surfId}"]`);
    await confirmBtn.waitFor({ state: 'visible' });
    const btnH = await confirmBtn.evaluate((el) => Math.round(el.getBoundingClientRect().height));
    assert.ok(btnH >= 44, `phone Confirm button height >= 44px (got ${btnH})`);
    await confirmBtn.tap();
    await phonePage.locator(`.label-guess-badge[data-guess-id="${surfId}"]`).waitFor({ state: 'detached' });
    assert.equal(sim.world.surface(surfId).labelGuess, false);
    const phoneOverflow = await phonePage.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
    assert.equal(phoneOverflow, false, 'phone 412x915 zero horizontal overflow');
    assert.deepEqual(phoneErrors, []);
    await phoneCtx.close();
  } finally {
    await browser.close();
    await srv.close();
  }
});
