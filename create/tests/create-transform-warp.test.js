import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyLayerTransformWarp } from '../tools/editor/transform-warp.mjs';
import { validateProject } from '../tools/editor/model-validation.mjs';
import { applyOperation } from '../tools/editor/model.mjs';
import { worldToLayer } from '../tools/editor/hit-test.mjs';
import { exportVectorSvg } from '../tools/editor/vector-svg.mjs';
import { exportProjectSvgForAgent, transformLayerForAgent } from '../tools/editor/agent-tools.mjs';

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

const ASSET_UUID = '00000000-0000-4000-8000-000000000251';

function makeSolidCrimsonBuffer(w = 200, h = 200) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = 210; data[i + 1] = 35; data[i + 2] = 65; data[i + 3] = 255;
  }
  return data;
}

function makeGridBuffer(w = 120, h = 120) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const band = ((Math.floor(x / 12) + Math.floor(y / 12)) % 2) === 0;
      data[i] = band ? 220 : 30; data[i + 1] = band ? 60 : 140; data[i + 2] = band ? 50 : 220; data[i + 3] = 255;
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
    version: 4, name: 'Transform Warp Sample', width: 240, height: 240, background: 'transparent',
    images: { card: { src: `/api/create/project-assets/${ASSET_UUID}`, width: 200, height: 200 } },
    layers: [
      { id: 'photo-1', type: 'image', name: 'Card', assetId: 'card', x: 20, y: 20, w: 200, h: 200, locked },
      { id: 'badge-1', type: 'rect', name: 'Badge', x: 20, y: 20, w: 200, h: 200, fill: '#1d4ed8', stroke: 'transparent', strokeWidth: 0 },
      { id: 'adj-1', type: 'adjustment', name: 'Color', x: 0, y: 0, w: 240, h: 240, exposure: 0.2 },
    ],
  };
}

test('perspective trapezoid distortion clears top corners while preserving top-center and bottom corners', () => {
  const src = makeSolidCrimsonBuffer(200, 200);
  const out = applyLayerTransformWarp(src, 200, 200, {
    perspective: { tl: { x: 0.25, y: 0 }, tr: { x: -0.25, y: 0 }, br: { x: 0, y: 0 }, bl: { x: 0, y: 0 } },
  });
  assert.equal(pixelAt(out, 200, 10, 10)[3], 0, 'top-left corner outside trapezoid is transparent');
  assert.equal(pixelAt(out, 200, 190, 10)[3], 0, 'top-right corner outside trapezoid is transparent');
  assert.deepEqual(pixelAt(out, 200, 100, 10), [210, 35, 65, 255], 'top-center stays opaque crimson');
  assert.deepEqual(pixelAt(out, 200, 10, 190), [210, 35, 65, 255], 'bottom-left stays opaque crimson');
  assert.deepEqual(pixelAt(out, 200, 190, 190), [210, 35, 65, 255], 'bottom-right stays opaque crimson');
});

test('arc, flag, bulge, and wave warps shift pixels deterministically with arc lifting bottom-center', () => {
  const solid = makeSolidCrimsonBuffer(200, 200);
  const arced = applyLayerTransformWarp(solid, 200, 200, { warp: { style: 'arc', bend: 100 } });
  assert.equal(pixelAt(arced, 200, 100, 190)[3], 0, 'arc bend +100 lifts bottom-center transparent');
  assert.equal(pixelAt(arced, 200, 8, 8)[3], 0, 'arc bend +100 drops top-left corner transparent');
  assert.equal(pixelAt(arced, 200, 100, 80)[3], 255, 'arc center remains opaque crimson');

  const grid = makeGridBuffer(120, 120);
  for (const style of ['flag', 'bulge', 'wave']) {
    const warped = applyLayerTransformWarp(grid, 120, 120, { warp: { style, bend: 75 } });
    let diff = 0;
    for (let i = 0; i < grid.length; i += 4) {
      if (Math.abs(warped[i] - grid[i]) > 15 || warped[i + 3] !== grid[i + 3]) diff++;
    }
    assert.ok(diff > 1500, `${style} warp visibly moves pixels (${diff} changed)`);
  }
});

test('model validation enforces skew/perspective/warp bounds, convexity, adjustment refusal, neutral omission, and v4 upgrade', () => {
  const base = sampleProject();
  const transformed = applyOperation(base, {
    type: 'update', id: 'photo-1',
    patch: {
      skewX: 20, skewY: -10,
      perspective: { tl: { x: 0.2, y: 0 }, tr: { x: -0.2, y: 0 }, br: { x: 0, y: 0 }, bl: { x: 0, y: 0 } },
      warp: { style: 'arc', bend: 60 },
    },
  });
  assert.equal(transformed.layers[0].skewX, 20);
  assert.equal(transformed.layers[0].skewY, -10);
  assert.equal(transformed.layers[0].perspective.tl.x, 0.2);
  assert.equal(transformed.layers[0].warp.style, 'arc');

  const cleared = applyOperation(transformed, {
    type: 'update', id: 'photo-1',
    patch: { skewX: 0, skewY: 0, perspective: null, warp: null },
  });
  assert.equal(cleared.layers[0].skewX, undefined, 'neutral skewX omitted');
  assert.equal(cleared.layers[0].skewY, undefined, 'neutral skewY omitted');
  assert.equal(cleared.layers[0].perspective, undefined, 'null perspective cleared');
  assert.equal(cleared.layers[0].warp, undefined, 'null warp cleared');

  assert.throws(() => validateProject({
    ...base, layers: [{ ...base.layers[0], perspective: { tl: { x: 0.45, y: 0.45 }, tr: { x: -0.45, y: 0.45 }, br: { x: -0.45, y: -0.45 }, bl: { x: 0.45, y: -0.45 } } }],
  }), /convex/);
  assert.throws(() => validateProject({
    ...base, layers: [base.layers[0], base.layers[1], { ...base.layers[2], skewX: 15 }],
  }), /Adjustment layers cannot be skewed/);
  assert.throws(() => validateProject({ ...base, layers: [{ ...base.layers[0], skewX: 65 }] }), /Skew X/);

  const v1Base = validateProject({
    version: 1, name: 'Upgrade', width: 200, height: 200, background: '#ffffff', images: {},
    layers: [{ id: 's1', type: 'rect', name: 'Box', x: 10, y: 10, w: 80, h: 80, fill: '#111111', stroke: 'transparent', strokeWidth: 0 }],
  });
  assert.throws(() => validateProject({
    ...v1Base, layers: [{ ...v1Base.layers[0], skewX: 18 }],
  }), /require project version 4/);
  const v1Upgraded = applyOperation(v1Base, { type: 'update', id: 's1', patch: { skewX: 18 } });
  assert.equal(v1Upgraded.version, 4, 'applyOperation auto-upgrades v1 project to v4 when adding skew');
  assert.equal(v1Upgraded.layers[0].skewX, 18);
});

test('worldToLayer inverts sequential skewX and skewY accurately and exportVectorSvg emits SVG skew transforms', () => {
  const layer = { id: 's1', type: 'rect', x: 100, y: 100, w: 120, h: 80, rotation: 0, skewX: 30, skewY: -15 };
  const tx = Math.tan(30 * Math.PI / 180), ty = Math.tan(-15 * Math.PI / 180);
  const lx0 = 25, ly0 = -18;
  // Forward sequential skewX then skewY on center-relative point (lx0, ly0):
  const wy = ty * lx0 + ly0;
  const wx = lx0 + tx * wy;
  const inv = worldToLayer(layer, { x: 160 + wx, y: 140 + wy });
  assert.ok(Math.abs(inv.x - (lx0 + layer.w / 2)) < 1e-6 && Math.abs(inv.y - (ly0 + layer.h / 2)) < 1e-6, `worldToLayer inverted skew to (${inv.x}, ${inv.y})`);

  const svgDoc = validateProject({
    version: 4, name: 'Skew SVG', width: 200, height: 200, background: '#ffffff', images: {},
    layers: [{ id: 's1', type: 'rect', name: 'Box', x: 20, y: 20, w: 100, h: 80, fill: '#1d4ed8', stroke: 'transparent', strokeWidth: 0, skewX: 20, skewY: -12 }],
  });
  const svg = exportVectorSvg(svgDoc);
  assert.match(svg, /skewX\(20\)/);
  assert.match(svg, /skewY\(-12\)/);
});

test('transformLayerForAgent applies skew, perspective, warp, reset, and enforces lock/adjustment guards', () => {
  const base = sampleProject();
  const r1 = transformLayerForAgent(base, 'photo-1', {
    skewX: 15, skewY: -5,
    perspective: { tl: { x: 0.25, y: 0 }, tr: { x: -0.25, y: 0 } },
    warp: { style: 'arc', bend: 80 },
  });
  assert.equal(r1.layerId, 'photo-1');
  assert.equal(r1.skewX, 15);
  assert.equal(r1.skewY, -5);
  assert.equal(r1.warp.style, 'arc');
  assert.equal(r1.perspective.tl.x, 0.25);

  const r2 = transformLayerForAgent(r1.document, 'photo-1', { reset: true });
  assert.equal(r2.skewX, 0);
  assert.equal(r2.perspective, null);
  assert.equal(r2.warp, null);

  assert.throws(() => transformLayerForAgent(sampleProject(true), 'photo-1', { skewX: 10 }), /Locked/);
  assert.throws(() => transformLayerForAgent(base, 'adj-1', { skewX: 10 }), /Adjustment layers/);
});

test('renderProjectRaster applies perspective & arc warp to both image and shape layers in server PNG export', async () => {
  const pngBytes = await sharp(Buffer.from(makeSolidCrimsonBuffer(200, 200)), { raw: { width: 200, height: 200, channels: 4 } }).png().toBuffer();
  const imgDoc = validateProject({
    version: 4, name: 'Warped Photo', width: 240, height: 240, background: 'transparent',
    images: { card: { src: `/api/create/project-assets/${ASSET_UUID}`, width: 200, height: 200 } },
    layers: [{
      id: 'photo-1', type: 'image', name: 'Card', assetId: 'card', x: 20, y: 20, w: 200, h: 200,
      perspective: { tl: { x: 0.25, y: 0 }, tr: { x: -0.25, y: 0 }, br: { x: 0, y: 0 }, bl: { x: 0, y: 0 } },
      warp: { style: 'arc', bend: 80 },
    }],
  });
  const imgOut = await renderProjectRaster(imgDoc, { format: 'png', quality: 92 }, {
    exportSvg: doc => exportProjectSvgForAgent(doc),
    readAsset: async () => pngBytes,
    applyTransformWarp: applyLayerTransformWarp,
  });
  const imgDecoded = await sharp(imgOut.bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  assert.equal(pixelAt(imgDecoded.data, imgDecoded.info.width, 26, 26)[3], 0, 'server PNG perspective+arc image clears top-left corner');
  assert.equal(pixelAt(imgDecoded.data, imgDecoded.info.width, 120, 214)[3], 0, 'server PNG arc image lifts bottom-center');
  assert.equal(pixelAt(imgDecoded.data, imgDecoded.info.width, 120, 100)[3], 255, 'server PNG arc image center stays opaque');

  const shapeDoc = validateProject({
    version: 4, name: 'Warped Shape', width: 240, height: 240, background: 'transparent', images: {},
    layers: [{
      id: 'badge-1', type: 'rect', name: 'Badge', x: 20, y: 20, w: 200, h: 200,
      fill: '#1d4ed8', stroke: 'transparent', strokeWidth: 0,
      perspective: { tl: { x: 0.25, y: 0 }, tr: { x: -0.25, y: 0 }, br: { x: 0, y: 0 }, bl: { x: 0, y: 0 } },
    }],
  });
  const shapeOut = await renderProjectRaster(shapeDoc, { format: 'png', quality: 92 }, {
    exportSvg: doc => exportProjectSvgForAgent(doc),
    readAsset: async () => pngBytes,
    applyTransformWarp: applyLayerTransformWarp,
  });
  const shapeDecoded = await sharp(shapeOut.bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  assert.equal(pixelAt(shapeDecoded.data, shapeDecoded.info.width, 26, 26)[3], 0, 'server PNG perspective shape clears top-left corner');
  assert.equal(pixelAt(shapeDecoded.data, shapeDecoded.info.width, 120, 120)[3], 255, 'server PNG perspective shape center stays blue opaque');
});

test('manifest, persona, authorization, HTML controls, and create-routes allowlist wire create-transform-layer', () => {
  const manifest = yaml.load(readFileSync(resolve(pkgRoot, 'oshal-app.yaml'), 'utf8'));
  const persona = yaml.load(readFileSync(resolve(pkgRoot, 'personas/create-editor.yaml'), 'utf8'));
  const auth = yaml.load(readFileSync(resolve(pkgRoot, 'authorization.yaml'), 'utf8'));
  const html = readFileSync(resolve(pkgRoot, 'tools/create-editor.html'), 'utf8');
  const routesJs = readFileSync(resolve(pkgRoot, 'routes/create-routes.js'), 'utf8');

  const tool = manifest.tools.find(item => item.name === 'create-transform-layer');
  assert.ok(tool, 'create-transform-layer declared in oshal-app.yaml');
  assert.equal(tool.defaultAuthMode, 'ask');
  assert.equal(tool.requiresApproval, true);
  assert.equal(tool.executor.apiEndpoint, 'POST /api/create/projects/{input.id}/transform-layer');
  assert.equal(persona.authorizations['create-transform-layer'], 'ask');
  assert.ok(auth.bindings.http.some(b => b.method === 'POST' && b.path === '/projects/:id/transform-layer'));
  assert.ok(auth.bindings.tools.some(b => b.id === 'create-transform-layer'));
  for (const id of ['transformControls', 'skewX', 'skewY', 'perspectiveMode', 'perspTlX', 'perspTrX', 'warpStyle', 'warpBend', 'resetTransform']) {
    assert.ok(html.includes(`id="${id}"`), `create-editor.html includes #${id}`);
  }
  assert.ok(routesJs.includes("'transform-warp.mjs'"), 'create-routes.js serves /editor/transform-warp.mjs');
});
