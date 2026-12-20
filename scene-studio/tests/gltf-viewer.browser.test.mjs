import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import Module, { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { buildColoredCubeGlb } from './gltf-cube.fixture.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG = path.resolve(HERE, '..');
const REPO = path.resolve(PKG, '..');
const PLATFORM = [
  process.env.OSHAL_KERNEL_PLATFORM,
  process.env.OSHAL_PLATFORM_ROOT,
  path.resolve(REPO, '../oshal-kernel/platform'),
  path.resolve(REPO, '../../oshal-kernel/platform'),
].find((cand) => cand && fs.existsSync(path.join(cand, 'src/shared/ui/js/editor-foundation.js')));
assert.ok(PLATFORM, 'Set OSHAL_KERNEL_PLATFORM (or OSHAL_PLATFORM_ROOT) to the kernel platform tree');

const toolchain = createRequire(path.join(process.env.STORE_CI_TOOLCHAIN || path.join(REPO, 'scripts/toolchain'), 'package.json'));
const express = toolchain('express');
const { chromium } = toolchain('playwright');
const require = createRequire(import.meta.url);
const { HASH, fakePool } = require('./scene.fixture.cjs');

// Valid 1x1 dark-slate PNG for preview.png
const TINY_PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

function buildCubeStl() {
  const tris = [
    [[0, 0, 1], [-1, -1, 1], [1, -1, 1], [1, 1, 1]],
    [[0, 0, 1], [-1, -1, 1], [1, 1, 1], [-1, 1, 1]],
    [[0, 0, -1], [1, -1, -1], [-1, -1, -1], [-1, 1, -1]],
    [[0, 0, -1], [1, -1, -1], [-1, 1, -1], [1, 1, -1]],
    [[1, 0, 0], [1, -1, 1], [1, -1, -1], [1, 1, -1]],
    [[1, 0, 0], [1, -1, 1], [1, 1, -1], [1, 1, 1]],
  ];
  const buf = Buffer.alloc(84 + tris.length * 50);
  buf.writeUInt32LE(tris.length, 80);
  tris.forEach((t, idx) => {
    const off = 84 + idx * 50;
    let p = off;
    for (const vec of t) for (const v of vec) { buf.writeFloatLE(v, p); p += 4; }
  });
  return buf;
}

function loadSceneRoutes() {
  const stubs = {
    '@/shared/logger': { createChildLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) },
    '@/shared/security/explicit-write-confirmation': {
      hasExplicitWriteConfirmation: (body) => Boolean(body && body.confirm === true),
      confirmationRequiredPayload: (guard, action) => ({ error: 'confirmation_required', guard, message: `${action} requires confirm: true.` }),
    },
  };
  const originalLoad = Module._load;
  Module._load = function patched(request, parent, isMain) {
    if (stubs[request]) return stubs[request];
    if (!request.startsWith('.') && !path.isAbsolute(request) && !request.startsWith('node:') && !Module.builtinModules.includes(request) && String(parent?.filename || '').startsWith(PKG + path.sep)) {
      return originalLoad.call(this, toolchain.resolve(request), parent, isMain);
    }
    return originalLoad.call(this, request, parent, isMain);
  };
  try {
    return require(path.join(PKG, 'routes', 'scene-studio-routes.js')).createSceneStudioRoutes;
  } finally {
    Module._load = originalLoad;
  }
}

function startColorBridge(modeRef) {
  const glbB64 = buildColoredCubeGlb().toString('base64');
  const stlB64 = buildCubeStl().toString('base64');
  const files = {
    blender: [{ path: 'scene.blend', data: Buffer.from('BLENDER').toString('base64') }],
    godot: [{ path: 'project.godot', data: Buffer.from('config_version=5\n').toString('base64') }, { path: 'main.tscn', data: Buffer.from('[gd_scene format=3]\n[node name="Root" type="Node3D"]\n').toString('base64') }],
  };
  const handlers = {
    ping: () => ({ pong: true }),
    capabilities: () => ({ versions: { godot: '4.7.2', blender: 'Blender 5.1.0' }, tools: { godot: [{ name: 'add_node' }], blender: [] }, sandbox: { ok: true } }),
    new_project: (req) => ({ files: files[req.kind] || files.blender }),
    mcp_call: () => ({ text: JSON.stringify({ objects: [{ id: 'ColoredCube', name: 'ColoredCube', type: 'MESH' }], total: 1, offset: 0, frame: 1, selected: { id: 'ColoredCube', type: 'MESH', editable: true, location: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], visible: true, color: [0.95, 0.05, 0.05, 1], colorEditable: true, animated: false } }), isError: false, changed: false, delta: { added: [], modified: [], deleted: [] } }),
    object_inspect: () => ({ text: JSON.stringify({ objects: [{ id: 'ColoredCube', name: 'ColoredCube', type: 'MESH' }], total: 1, offset: 0, frame: 1, selected: { id: 'ColoredCube', type: 'MESH', editable: true, location: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], visible: true, color: [0.95, 0.05, 0.05, 1], colorEditable: true, animated: false } }), isError: false, changed: false, delta: { added: [], modified: [], deleted: [] } }),
    preview: () => (modeRef.stlOnly
      ? { png: TINY_PNG_B64, glb: null, stl: stlB64, info: { polygons: 6, camera: 'Camera', seconds: 0.2 } }
      : { png: TINY_PNG_B64, glb: glbB64, stl: stlB64, info: { polygons: 12, camera: 'Camera', seconds: 0.4 } }),
  };
  const sockets = new Set();
  const server = net.createServer((sock) => {
    sockets.add(sock);
    sock.on('close', () => sockets.delete(sock));
    sock.write(JSON.stringify({ bridge: { protocol: 1, buildHash: HASH } }) + '\n');
    let buf = '';
    sock.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      for (let nl = buf.indexOf('\n'); nl >= 0; nl = buf.indexOf('\n')) {
        const msg = JSON.parse(buf.slice(0, nl));
        buf = buf.slice(nl + 1);
        const fn = handlers[msg.op];
        const out = fn ? { id: msg.id, ok: true, result: fn(msg) } : { id: msg.id, ok: false, error: { code: 'refused', message: 'unsupported op' } };
        sock.write(JSON.stringify(out) + '\n');
      }
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({
    port: server.address().port,
    close: () => { for (const s of sockets) s.destroy(); server.close(); },
  })));
}

const createSceneStudioRoutes = loadSceneRoutes();
let bridge, browser, dataRoot;
const modeRef = { stlOnly: false };
const servers = [];

before(async () => {
  bridge = await startColorBridge(modeRef);
  dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'scene-gltf-b4-'));
  browser = await chromium.launch({ headless: true });
}, { timeout: 120000 });

after(async () => {
  await browser?.close();
  for (const s of servers) { s.closeAllConnections(); await new Promise((r) => s.close(r)); }
  bridge?.close();
  if (dataRoot) fs.rmSync(dataRoot, { recursive: true, force: true });
}, { timeout: 60000 });

async function startStudio() {
  const app = express();
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  app.get('/api/jarvis/', (_req, res) => res.type('text/html').send('<!doctype html><html><body></body></html>'));
  app.use((req, _res, next) => { req.oidc = { user: { sub: 'gltf-owner' }, isAuthenticated: () => true }; next(); });
  app.use(express.json({ limit: '1mb' }));
  app.use('/shared/ui', express.static(path.join(PLATFORM, 'src/shared/ui')));
  app.use('/cockpit/css/themes', express.static(path.join(PLATFORM, 'src/pages/cockpit/css/themes')));
  app.use('/api/scene-studio', createSceneStudioRoutes({ pool: fakePool(), appPackageDir: PKG }, {
    dataRoot, env: { SCENE_STUDIO_ENGINE_ADDR: `127.0.0.1:${bridge.port}` }, engineBuild: HASH,
  }));
  const server = app.listen(0, '127.0.0.1');
  servers.push(server);
  await new Promise((r) => server.once('listening', r));
  return `http://127.0.0.1:${server.address().port}`;
}

async function sampleViewerPixels(page) {
  return page.evaluate(async () => {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const canvas = document.getElementById('viewer');
    const url = canvas.toDataURL('image/png');
    const img = new Image();
    await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = reject; img.src = url; });
    const tmp = document.createElement('canvas');
    tmp.width = img.width; tmp.height = img.height;
    const ctx = tmp.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const data = ctx.getImageData(0, 0, tmp.width, tmp.height).data;
    let nonEmpty = 0, chromatic = 0, redDom = 0, greenDom = 0, blueDom = 0, checksum = 0;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
      if (a < 20) continue;
      nonEmpty += 1;
      const spread = Math.max(r, g, b) - Math.min(r, g, b);
      if (spread >= 50) {
        chromatic += 1;
        if (r > g + 35 && r > b + 35) redDom += 1;
        if (g > r + 35 && g > b + 35) greenDom += 1;
        if (b > r + 35 && b > g + 35) blueDom += 1;
      }
      checksum = (checksum * 31 + r * 7 + g * 13 + b * 17) >>> 0;
    }
    return { width: tmp.width, height: tmp.height, nonEmpty, chromatic, redDom, greenDom, blueDom, checksum, backend: canvas.dataset.viewerBackend };
  });
}

test('B4 desktop (1440x900): coloured glTF cube renders with materials (no CDN), orbits on drag, toggles wireframe/reset, and falls back to STL', async () => {
  modeRef.stlOnly = false;
  const origin = await startStudio();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  const externalUrls = [];
  let gltfScriptStatus = 0;
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('request', (req) => {
    const u = req.url();
    if (!u.startsWith(origin) && !u.startsWith('data:') && !u.startsWith('blob:')) externalUrls.push(u);
  });
  page.on('response', (res) => { if (res.url().endsWith('/api/scene-studio/assets/gltf-viewer.mjs')) gltfScriptStatus = res.status(); });

  await page.goto(`${origin}/api/scene-studio/app`);
  await page.locator('.ef-shell').waitFor({ timeout: 15000 });
  await page.locator('#home-types [data-scene-type="model"]').click();
  await page.locator('#viewer-mode').waitFor({ state: 'visible', timeout: 15000 });
  assert.equal(gltfScriptStatus, 200, 'gltf-viewer.mjs served directly from this package');
  assert.deepEqual(externalUrls, [], 'zero third-party CDN requests');
  assert.equal(await page.locator('#viewer-mode').textContent(), 'glTF colour');
  assert.equal(await page.locator('#viewer-reset').isVisible(), true);
  assert.equal(await page.locator('#viewer-wireframe').isVisible(), true);

  const initial = await sampleViewerPixels(page);
  assert.ok(initial.nonEmpty > 500, `cube rendered non-empty pixels (${initial.nonEmpty})`);
  assert.ok(initial.chromatic > 300, `cube rendered vivid coloured material pixels (${initial.chromatic}), not monochrome STL`);
  assert.ok(initial.redDom + initial.greenDom + initial.blueDom > 300, `material hues present: R=${initial.redDom} G=${initial.greenDom} B=${initial.blueDom}`);
  const huesSeen = [initial.redDom > 20, initial.greenDom > 20, initial.blueDom > 20].filter(Boolean).length;
  assert.ok(huesSeen >= 2, `at least 2 distinct coloured cube faces visible simultaneously (R=${initial.redDom} G=${initial.greenDom} B=${initial.blueDom})`);

  // Drag the canvas to orbit the camera and prove the rendered pixels update
  const box = await page.locator('#viewer').boundingBox();
  assert.ok(box && box.width >= 200 && box.height >= 200, 'viewer canvas has real stage geometry');
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.5 + 110, box.y + box.height * 0.5 - 45, { steps: 6 });
  await page.mouse.up();
  const orbited = await sampleViewerPixels(page);
  assert.notEqual(orbited.checksum, initial.checksum, 'dragging the 3-D viewer orbits the cube');

  // Wireframe toggle + Reset view
  await page.locator('#viewer-wireframe').click();
  assert.equal(await page.locator('#viewer-wireframe').getAttribute('aria-pressed'), 'true');
  const wired = await sampleViewerPixels(page);
  assert.notEqual(wired.checksum, orbited.checksum, 'wireframe overlay redraws canvas');
  await page.locator('#viewer-wireframe').click();
  assert.equal(await page.locator('#viewer-wireframe').getAttribute('aria-pressed'), 'false');
  await page.locator('#viewer-reset').click();
  const afterReset = await sampleViewerPixels(page);
  assert.equal(afterReset.checksum, initial.checksum, 'Reset view returns camera to initial framing');

  // STL-only fallback when preview.glbUrl is absent
  modeRef.stlOnly = true;
  await page.locator('#render-preview').click();
  await page.waitForFunction(() => document.getElementById('viewer-mode')?.textContent === 'STL mesh', { timeout: 10000 });
  assert.equal(await page.locator('#viewer-reset').isVisible(), false, 'glTF-specific Reset control hidden on STL fallback');
  assert.equal(await page.locator('#viewer-wireframe').isVisible(), false, 'glTF-specific Wireframe control hidden on STL fallback');

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 1, `desktop overflow ${overflow}px`);
  assert.deepEqual(errors, [], `unexpected desktop errors: ${errors.join('; ')}`);
  await context.close();
});

test('B4 phone (412x915): coloured glTF cube renders cleanly with >= 44px controls and zero overflow', async () => {
  modeRef.stlOnly = false;
  const origin = await startStudio();
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });

  await page.goto(`${origin}/api/scene-studio/app`);
  await page.locator('.ef-shell').waitFor({ timeout: 15000 });
  await page.locator('#home-types [data-scene-type="model"]').click();
  await page.locator('#viewer-mode').waitFor({ state: 'visible', timeout: 15000 });
  assert.equal(await page.locator('#viewer-mode').textContent(), 'glTF colour');

  const sample = await sampleViewerPixels(page);
  assert.ok(sample.chromatic > 200, `phone rendered vivid coloured pixels (${sample.chromatic})`);

  for (const sel of ['#viewer-reset', '#viewer-wireframe']) {
    const b = await page.locator(sel).boundingBox();
    assert.ok(b && b.height >= 44, `${sel} phone tap target >= 44px (got ${b?.height})`);
  }
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 1, `phone horizontal overflow ${overflow}px`);
  assert.deepEqual(errors, [], `unexpected phone errors: ${errors.join('; ')}`);
  await context.close();
});
