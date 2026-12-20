import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyRetouchStrokes } from '../tools/editor/retouch.mjs';
import { validateProject } from '../tools/editor/model-validation.mjs';
import { applyOperation } from '../tools/editor/model.mjs';
import { exportProjectSvgForAgent, retouchImageForAgent } from '../tools/editor/agent-tools.mjs';

const pkgRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = resolve(pkgRoot, '..');
const toolchainRequire = createRequire(resolve(repoRoot, 'scripts/toolchain/package.json'));
const sharp = toolchainRequire('sharp');
const yaml = toolchainRequire('js-yaml');
const Module = createRequire(import.meta.url)('node:module');
const origLoad = Module._load;
Module._load = function (req, ...rest) {
  if (req === 'sharp') return sharp;
  return origLoad.call(this, req, ...rest);
};
const { renderProjectRaster } = createRequire(import.meta.url)('../routes/create-raster-export.js');

const ASSET_UUID = '00000000-0000-4000-8000-000000000141';

function makeBlemishBuffer(w = 200, h = 200) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      let r = 110, g = 180, b = 235;
      if ((x - 70) ** 2 + (y - 70) ** 2 <= 9 ** 2) { r = 225; g = 30; b = 45; }
      else if (x >= 135 && x <= 175 && y >= 50 && y <= 90) { r = 34; g = 175; b = 78; }
      data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255;
    }
  }
  return data;
}

function pixelAt(data, w, x, y) {
  const o = (y * w + x) * 4;
  return [data[o], data[o + 1], data[o + 2], data[o + 3]];
}

function sampleProject(locked = false) {
  return {
    version: 4, name: 'Retouch Sample', width: 200, height: 200, background: 'transparent',
    images: { photo: { src: `/api/create/project-assets/${ASSET_UUID}`, width: 200, height: 200 } },
    layers: [{ id: 'photo-1', type: 'image', name: 'Photo', assetId: 'photo', x: 0, y: 0, w: 200, h: 200, locked }],
  };
}

test('Spot Heal removes a red blemish on sky-blue surround while preserving unrelated pixels', () => {
  const buf = makeBlemishBuffer();
  assert.deepEqual(pixelAt(buf, 200, 70, 70), [225, 30, 45, 255]);
  applyRetouchStrokes(buf, 200, 200, [{ kind: 'heal', radius: 18, points: [{ x: 70, y: 70 }] }]);
  const [r, g, b, a] = pixelAt(buf, 200, 70, 70);
  assert.ok(Math.abs(r - 110) <= 3 && Math.abs(g - 180) <= 3 && Math.abs(b - 235) <= 3 && a === 255, `healed pixel should match sky-blue surround, got [${r},${g},${b},${a}]`);
  assert.deepEqual(pixelAt(buf, 200, 155, 70), [34, 175, 78, 255], 'unrelated green patch untouched');
});

test('Clone Stamp copies a green patch onto target coordinates with snapshot isolation', () => {
  const buf = makeBlemishBuffer();
  assert.deepEqual(pixelAt(buf, 200, 70, 150), [110, 180, 235, 255]);
  applyRetouchStrokes(buf, 200, 200, [{ kind: 'clone', radius: 16, source: { x: 155, y: 70 }, points: [{ x: 70, y: 150 }] }]);
  const [r, g, b, a] = pixelAt(buf, 200, 70, 150);
  assert.deepEqual([r, g, b, a], [34, 175, 78, 255], 'cloned center matches source green patch');
  assert.deepEqual(pixelAt(buf, 200, 155, 70), [34, 175, 78, 255], 'original source patch untouched');
});

test('model validation enforces retouch bounds, source-image containment, and null clear', () => {
  const base = sampleProject();
  const healed = applyOperation(base, {
    type: 'update', id: 'photo-1',
    patch: { retouch: [{ kind: 'heal', radius: 18, points: [{ x: 70, y: 70 }] }] },
  });
  assert.equal(healed.layers[0].retouch.length, 1);
  const cleared = applyOperation(healed, { type: 'update', id: 'photo-1', patch: { retouch: null } });
  assert.equal(cleared.layers[0].retouch, undefined);

  assert.throws(() => validateProject({
    ...base, layers: [{ ...base.layers[0], retouch: [{ kind: 'heal', radius: 18, points: [{ x: 250, y: 70 }] }] }],
  }), /inside the source image/);
  assert.throws(() => validateProject({
    ...base, layers: [{ ...base.layers[0], retouch: [{ kind: 'clone', radius: 18, points: [{ x: 70, y: 70 }] }] }],
  }), /source point/);
  assert.throws(() => validateProject({
    ...base, layers: [{ ...base.layers[0], retouch: [{ kind: 'heal', radius: 18, source: { x: 10, y: 10 }, points: [{ x: 70, y: 70 }] }] }],
  }), /does not accept a clone source/);
});

test('retouchImageForAgent handles heal, clone, normalized coordinates, clear, and locked refusal', () => {
  const base = sampleProject();
  const r1 = retouchImageForAgent(base, undefined, { action: 'heal', radius: 18, points: [{ x: 0.35, y: 0.35 }], normalized: true });
  assert.equal(r1.layerId, 'photo-1');
  assert.equal(r1.strokeCount, 1);
  assert.deepEqual(r1.document.layers[0].retouch[0].points[0], { x: 70, y: 70 });

  const r2 = retouchImageForAgent(r1.document, 'photo-1', { action: 'clone', radius: 16, source: { x: 155, y: 70 }, points: [{ x: 70, y: 150 }] });
  assert.equal(r2.strokeCount, 2);

  const r3 = retouchImageForAgent(r2.document, 'photo-1', { action: 'clear' });
  assert.equal(r3.strokeCount, 0);
  assert.equal(r3.document.layers[0].retouch, undefined);

  assert.throws(() => retouchImageForAgent(sampleProject(true), 'photo-1', { action: 'heal', points: [{ x: 70, y: 70 }] }), /Locked/);
});

test('renderProjectRaster applies retouch strokes identically in server PNG export while preserving source asset', async () => {
  const pngBytes = await sharp(Buffer.from(makeBlemishBuffer()), { raw: { width: 200, height: 200, channels: 4 } }).png().toBuffer();
  const base = sampleProject();
  const healed = retouchImageForAgent(base, 'photo-1', { action: 'heal', radius: 18, points: [{ x: 70, y: 70 }] }).document;
  const both = retouchImageForAgent(healed, 'photo-1', { action: 'clone', radius: 16, source: { x: 155, y: 70 }, points: [{ x: 70, y: 150 }] }).document;

  const out = await renderProjectRaster(both, { format: 'png', quality: 92 }, {
    exportSvg: doc => exportProjectSvgForAgent(doc),
    readAsset: async () => pngBytes,
    applyRetouch: applyRetouchStrokes,
  });
  const { data, info } = await sharp(out.bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const healedPx = pixelAt(data, info.width, 70, 70);
  const clonedPx = pixelAt(data, info.width, 70, 150);
  assert.ok(Math.abs(healedPx[0] - 110) <= 3 && Math.abs(healedPx[1] - 180) <= 3 && Math.abs(healedPx[2] - 235) <= 3, `server PNG healed pixel expected sky-blue, got ${healedPx}`);
  assert.deepEqual(clonedPx, [34, 175, 78, 255], 'server PNG cloned pixel expected green');
});

test('manifest, persona, authorization, HTML controls, and create-routes allowlist wire create-retouch-image', () => {
  const manifest = yaml.load(readFileSync(resolve(pkgRoot, 'oshal-app.yaml'), 'utf8'));
  const persona = yaml.load(readFileSync(resolve(pkgRoot, 'personas/create-editor.yaml'), 'utf8'));
  const auth = yaml.load(readFileSync(resolve(pkgRoot, 'authorization.yaml'), 'utf8'));
  const html = readFileSync(resolve(pkgRoot, 'tools/create-editor.html'), 'utf8');
  const routesJs = readFileSync(resolve(pkgRoot, 'routes/create-routes.js'), 'utf8');

  const tool = manifest.tools.find(item => item.name === 'create-retouch-image');
  assert.ok(tool, 'create-retouch-image declared in oshal-app.yaml');
  assert.equal(tool.defaultAuthMode, 'ask');
  assert.equal(tool.requiresApproval, true);
  assert.equal(tool.executor.apiEndpoint, 'POST /api/create/projects/{input.id}/retouch');
  assert.equal(persona.authorizations['create-retouch-image'], 'ask');
  assert.ok(auth.bindings.http.some(b => b.method === 'POST' && b.path === '/projects/:id/retouch'));
  assert.ok(auth.bindings.tools.some(b => b.id === 'create-retouch-image'));
  for (const id of ['retouchTool', 'retouchRadius', 'retouchSourceX', 'retouchSourceY', 'clearRetouch', 'retouchStatus']) {
    assert.ok(html.includes(`id="${id}"`), `create-editor.html includes #${id}`);
  }
  assert.ok(routesJs.includes("'retouch.mjs'"), 'create-routes.js serves /editor/retouch.mjs');
});
