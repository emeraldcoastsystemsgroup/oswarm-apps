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

function buildTestPly() {
  const rows = [];
  for (let x = 1.62; x <= 2.38; x += 0.04) {
    for (let y = 1.62; y <= 2.18; y += 0.04) {
      const onMug = Math.hypot(x - 2.0, y - 1.9) <= 0.075;
      rows.push(`${x.toFixed(4)} ${y.toFixed(4)} ${(onMug ? 0.90 : 0.80).toFixed(4)} 0 0 1`);
    }
  }
  return ['ply', 'format ascii 1.0', `element vertex ${rows.length}`, 'property float x', 'property float y', 'property float z', 'property float nx', 'property float ny', 'property float nz', 'end_header', ...rows].join('\n');
}

function startExternalScanServer(sim) {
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
    if (p === '/api/embodied/picture') { const sensor = url.searchParams.get('sensor') === 'wrist' ? 'wrist' : 'drone'; const pic = sim.picture(sensor); json(200, { simulated: true, sensor, width: pic.width, height: pic.height, rgb: Buffer.from(pic.rgb).toString('base64'), camera: pic.camera, returns: pic.sweep.hits.length }); return; }
    if (p === '/api/embodied/log') { json(200, logs.slice(-60)); return; }
    if (p === '/api/embodied/tasks') { json(200, []); return; }
    if (p === '/api/embodied/capabilities') { json(200, { app: 'embodied', simulated: true, tasks: ['explore', 'survey-surface', 'clear-surface', 'fetch-from-appliance', 'fetch-object', 'tidy-floor'], scenarios: E.listScenarios() }); return; }
    if (p === '/api/embodied/build/drone') { json(200, { simulated: true, generated: true, ...E.buildDrone(url.searchParams.get('fit') || 'recon-mini') }); return; }
    if (p === '/api/embodied/build/arm') { json(200, { simulated: true, generated: true, ...E.buildArm(url.searchParams.get('fit') || 'desk-6') }); return; }
    if (p === '/api/embodied/physics/status') { json(200, { backends: ['kinematic', 'physics', 'node'], engine: { connected: false, code: 'unavailable' }, nodes: [] }); return; }
    if (p === '/api/embodied/physics/reports') { json(200, { dir: '/reports', reports: [], policies: [] }); return; }
    if (p === '/api/embodied/physics/media') { json(200, { schema: E.MEDIUM_PROPERTIES_SCHEMA, engine: null, media: E.allMedia().map(E.mediumView), forceModels: [] }); return; }
    if (p === '/api/embodied/scan' && req.method === 'POST') {
      const body = await readJson(req);
      try {
        const bounds = sim.world.map.bounds;
        const sweep = body.mode === 'ply'
          ? E.parsePlyPointCloud(body.ply, bounds, { origin: body.origin, scaleM: body.scaleM })
          : E.parseExternalSweep(body, bounds);
        sim.ingestExternalSweep(sweep, 'external .ply seed');
        json(200, { ok: true, mode: body.mode || 'external-sweep', returns: sweep.hits.length, misses: sweep.misses.length, world: sim.world.snapshot() });
      } catch (err) {
        json(400, { error: 'invalid_external_scan', field: err.field, message: err.message });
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

test('B5 Chromium E2E (1440x900 & 412x915): uploading an ASCII .ply scan seeds the map and discovers surface + object', async () => {
  const sim = new E.WorldSim();
  assert.equal(sim.world.surfaces.length, 0);

  const srv = await startExternalScanServer(sim);
  const browser = await chromium.launch({ headless: true });
  try {
    // 1. Desktop 1440x900
    const deskCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await deskCtx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });

    await page.goto(`${srv.base}/api/embodied/app`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#ply-seed-btn');
    assert.equal(await page.isDisabled('#ply-seed-btn'), false, 'Seed map from .ply button is active when idle');

    await page.setInputFiles('#ply-file', {
      name: 'spaces-table.ply',
      mimeType: 'text/plain',
      buffer: Buffer.from(buildTestPly(), 'utf8'),
    });
    await page.waitForFunction(() => /Seeded spaces-table\.ply:.*surface\(s\)/.test(document.getElementById('external-scan-status')?.textContent || ''), null, { timeout: 10000 });
    await page.waitForFunction(() => /surf-1/.test(document.getElementById('surfaces')?.textContent || ''), null, { timeout: 10000 });
    assert.match(await page.locator('#surfaces').textContent(), /0\.80 m/);
    assert.match(await page.locator('#objects').textContent(), /obj-1/);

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
    await pPage.waitForFunction(() => /surf-1/.test(document.getElementById('surfaces')?.textContent || ''), null, { timeout: 10000 });
    await pPage.locator('#tab-pad').click();
    const seedBtn = pPage.locator('#ply-seed-btn');
    await seedBtn.waitFor({ state: 'visible', timeout: 5000 });
    const box = await seedBtn.boundingBox();
    assert.ok(box && box.height >= 44, `phone #ply-seed-btn height >= 44px (got ${box?.height})`);

    const phoneOverflow = await pPage.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(phoneOverflow <= 1, `phone overflow: ${phoneOverflow}px`);
    assert.deepEqual(pErrors, [], `phone errors: ${pErrors.join('; ')}`);
    await phoneCtx.close();
  } finally {
    await browser.close();
    await srv.close();
  }
});
