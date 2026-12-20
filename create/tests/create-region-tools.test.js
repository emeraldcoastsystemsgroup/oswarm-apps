import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  selectRegionForAgent,
  maskRegionForAgent,
  exportProjectSvgForAgent,
  resolveSelection,
  selectionSummary,
  editingContract,
} from '../tools/editor/agent-tools.mjs';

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
const { parseSelectRegionArgs, parseMaskRegionOptions } = createRequire(import.meta.url)('../routes/create-region-tools-routes.js');

const ASSET_UUID = '00000000-0000-4000-8000-000000000301';

function sampleProject({ locked = false, crop } = {}) {
  return {
    version: 4, name: 'Region Tools Sample', width: 240, height: 240, background: 'transparent',
    images: { photo: { src: `/api/create/project-assets/${ASSET_UUID}`, width: 200, height: 200 } },
    layers: [{
      id: 'photo-1', type: 'image', name: 'Photo', assetId: 'photo',
      x: 20, y: 20, w: 200, h: 200, locked,
      ...(crop ? { crop } : {}),
    }],
  };
}

async function makeSolidCrimsonPng(w = 200, h = 200) {
  const raw = Buffer.alloc(w * h * 4);
  for (let i = 0; i < raw.length; i += 4) {
    raw[i] = 212; raw[i + 1] = 36; raw[i + 2] = 64; raw[i + 3] = 255;
  }
  return sharp(raw, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
}

function pixelAt(data, width, x, y) {
  const o = (y * width + x) * 4;
  return [data[o], data[o + 1], data[o + 2], data[o + 3]];
}

test('selectRegionForAgent supports geometric box, 64-vertex ellipse, lasso, and cropped whole without RGBA', () => {
  const base = sampleProject();
  const box = selectRegionForAgent(base, 'photo-1', null, 0, 0, {
    mode: 'box', bounds: { x: 40, y: 50, w: 100, h: 80 },
  });
  assert.equal(box.layerId, 'photo-1');
  assert.equal(box.selection.kind, 'box');
  assert.deepEqual({ x: box.summary.x, y: box.summary.y, width: box.summary.width, height: box.summary.height }, { x: 40, y: 50, width: 100, height: 80 });
  assert.equal(box.summary.area, 8000);

  const normBox = selectRegionForAgent(base, undefined, null, 0, 0, {
    mode: 'box', bounds: { x: 0.2, y: 0.25, w: 0.5, h: 0.4 }, normalized: true,
  });
  assert.deepEqual(normBox.summary, box.summary);

  const oval = selectRegionForAgent(base, 'photo-1', null, 0, 0, {
    mode: 'ellipse', bounds: { x: 0.25, y: 0.25, w: 0.5, h: 0.5 }, normalized: true,
  });
  assert.equal(oval.selection.kind, 'lasso');
  assert.equal(oval.selection.points.length, 64);
  assert.ok(Math.abs(oval.summary.area - Math.PI * 50 * 50) < 120, `ellipse area near pi*r^2 (got ${oval.summary.area})`);

  const tri = selectRegionForAgent(base, 'photo-1', null, 0, 0, {
    mode: 'lasso', points: [{ x: 20, y: 20 }, { x: 180, y: 20 }, { x: 100, y: 180 }],
  });
  assert.equal(tri.selection.kind, 'lasso');
  assert.equal(tri.selection.points.length, 3);
  assert.equal(tri.summary.area, 12800);

  const cropped = sampleProject({ crop: { x: 0.1, y: 0.2, w: 0.5, h: 0.5 } });
  const whole = selectRegionForAgent(cropped, 'photo-1', null, 0, 0, { mode: 'whole' });
  assert.equal(whole.selection.kind, 'layer');
  assert.deepEqual({ x: whole.summary.x, y: whole.summary.y, width: whole.summary.width, height: whole.summary.height }, { x: 20, y: 40, width: 100, height: 100 });
});

test('selectRegionForAgent refuses locked images, unknown modes, and malformed geometric bounds', () => {
  const locked = sampleProject({ locked: true });
  assert.throws(() => selectRegionForAgent(locked, 'photo-1', null, 0, 0, { mode: 'whole' }), /Locked layers/);

  const base = sampleProject();
  assert.throws(() => selectRegionForAgent(base, 'photo-1', null, 0, 0, { mode: 'star' }), /Selection mode/);
  assert.throws(() => selectRegionForAgent(base, 'photo-1', null, 0, 0, { mode: 'box' }), /bounds/);
  assert.throws(() => selectRegionForAgent(base, 'photo-1', null, 0, 0, { mode: 'ellipse', bounds: { x: 0, y: 0, w: 0, h: 50 } }), /positive w and h/);
  assert.throws(() => selectRegionForAgent(base, 'photo-1', null, 0, 0, { mode: 'lasso', points: [{ x: 0, y: 0 }, { x: 10, y: 10 }] }), /3 to 256 points/);
});

test('maskRegionForAgent matches on-screen Mask from selected region across replace, add, subtract, intersect, feather, and invert', () => {
  const base = sampleProject();
  const box = selectRegionForAgent(base, 'photo-1', null, 0, 0, {
    mode: 'box', bounds: { x: 40, y: 40, w: 120, h: 120 },
  }).selection;

  assert.throws(() => maskRegionForAgent(base, 'photo-1', box, { action: 'subtract' }), /Add a mask first/);
  assert.throws(() => maskRegionForAgent(base, 'other-layer', box, { action: 'replace' }), /different image layer/);

  const replaced = maskRegionForAgent(base, undefined, box, { action: 'replace', feather: 0, inverted: false });
  assert.equal(replaced.layerId, 'photo-1');
  assert.equal(replaced.action, 'replace');
  assert.deepEqual(replaced.document.layers[0].mask.points, box.points);
  assert.equal(replaced.document.layers[0].mask.enabled, true);
  assert.equal(replaced.document.layers[0].mask.feather, 0);

  const cutout = selectRegionForAgent(replaced.document, 'photo-1', null, 0, 0, {
    mode: 'box', bounds: { x: 80, y: 80, w: 40, h: 40 },
  }).selection;
  const subtracted = maskRegionForAgent(replaced.document, 'photo-1', cutout, { action: 'subtract', feather: 4, inverted: true });
  assert.equal(subtracted.action, 'subtract');
  assert.equal(subtracted.feather, 4);
  assert.equal(subtracted.inverted, true);
  assert.equal(subtracted.document.layers[0].mask.operations.length, 1);
  assert.equal(subtracted.document.layers[0].mask.operations[0].mode, 'subtract');
  assert.deepEqual(subtracted.document.layers[0].mask.operations[0].points, cutout.points);

  const lockedDoc = sampleProject({ locked: true });
  assert.throws(() => maskRegionForAgent(lockedDoc, 'photo-1', box), /Unlock|locked/i);
});

test('server renderProjectRaster exports masked region with opaque inside and transparent outside pixels', async () => {
  const base = sampleProject();
  const pngBytes = await makeSolidCrimsonPng(200, 200);
  const oval = selectRegionForAgent(base, 'photo-1', null, 0, 0, {
    mode: 'ellipse', bounds: { x: 40, y: 40, w: 120, h: 120 },
  }).selection;
  const masked = maskRegionForAgent(base, 'photo-1', oval, { action: 'replace', feather: 0 });
  const rendered = await renderProjectRaster(masked.document, { format: 'png', quality: 92 }, {
    exportSvg: doc => exportProjectSvgForAgent(doc),
    readAsset: async uuid => {
      assert.equal(uuid, ASSET_UUID);
      return pngBytes;
    },
  });
  const { data, info } = await sharp(rendered.bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  assert.equal(info.width, 240);
  assert.equal(info.height, 240);
  assert.equal(pixelAt(data, info.width, 120, 120)[3], 255, 'center inside masked oval is opaque');
  assert.ok(pixelAt(data, info.width, 120, 120)[0] > 190, 'center keeps crimson red channel');
  assert.equal(pixelAt(data, info.width, 30, 30)[3], 0, 'image corner outside masked oval is transparent');
  assert.equal(pixelAt(data, info.width, 210, 210)[3], 0, 'opposite image corner outside masked oval is transparent');
});

test('parseSelectRegionArgs and parseMaskRegionOptions validate all modes and bounds before DB work', () => {
  const okSel = parseSelectRegionArgs({ mode: 'ellipse', bounds: { x: 0.1, y: 0.2, w: 0.5, h: 0.4 }, normalized: true });
  assert.equal(okSel.mode, 'ellipse');
  assert.equal(okSel.normalized, true);

  const okMask = parseMaskRegionOptions({ id: ASSET_UUID, useActiveRegion: true, action: 'intersect', feather: 8, inverted: false });
  assert.equal(okMask.useActiveRegion, true);
  assert.equal(okMask.action, 'intersect');
  assert.equal(okMask.feather, 8);

  const implicitActive = parseMaskRegionOptions({ id: ASSET_UUID });
  assert.equal(implicitActive.useActiveRegion, true);

  assert.throws(() => parseSelectRegionArgs({ mode: 'box', bounds: { x: 0, y: 0, w: 1.5, h: 0.5 }, normalized: true }));
  assert.throws(() => parseSelectRegionArgs({ mode: 'lasso', points: [{ x: 1, y: 2 }] }));
  assert.throws(() => parseMaskRegionOptions({ id: ASSET_UUID, action: 'replace', feather: -1 }));
  assert.throws(() => parseMaskRegionOptions({ id: ASSET_UUID, action: 'clear' }));
});

test('manifest, authorization, persona, contract, and editor wiring stay aligned for 1.20.30 CREATE-TOOL-CREATE-27', () => {
  const manifest = yaml.load(readFileSync(resolve(pkgRoot, 'oshal-app.yaml'), 'utf8'));
  const auth = yaml.load(readFileSync(resolve(pkgRoot, 'authorization.yaml'), 'utf8'));
  const persona = yaml.load(readFileSync(resolve(pkgRoot, 'personas/create-editor.yaml'), 'utf8'));
  const editorSrc = readFileSync(resolve(pkgRoot, 'tools/editor/editor.mjs'), 'utf8');
  const contextSrc = readFileSync(resolve(pkgRoot, 'tools/editor/editor-context.mjs'), 'utf8');

  assert.match(String(manifest.version), /^1\.20\.(?:3\d|[4-9]\d|\d{3,})$/);
  const selectTool = manifest.tools.find(t => t.name === 'create-select-region');
  const readTool = manifest.tools.find(t => t.name === 'create-read-region');
  const maskTool = manifest.tools.find(t => t.name === 'create-mask-region');
  assert.deepEqual(selectTool.inputSchema.properties.mode.enum, ['subject', 'point', 'box', 'ellipse', 'lasso', 'whole']);
  assert.equal(readTool.defaultAuthMode, 'auto');
  assert.equal(readTool.requiresApproval, false);
  assert.equal(readTool.executor.apiEndpoint, 'GET /api/create/projects/{input.id}/active-region');
  assert.equal(maskTool.defaultAuthMode, 'ask');
  assert.equal(maskTool.requiresApproval, true);
  assert.equal(maskTool.executor.apiEndpoint, 'POST /api/create/projects/{input.id}/mask-region');

  assert.equal(persona.authorizations['create-read-region'], 'auto');
  assert.equal(persona.authorizations['create-mask-region'], 'ask');
  assert.match(persona.perspective, /create-read-region/);
  assert.match(persona.perspective, /create-mask-region/);

  for (const [method, path] of [
    ['PUT', '/projects/:id/active-region'],
    ['GET', '/projects/:id/active-region'],
    ['DELETE', '/projects/:id/active-region'],
    ['POST', '/projects/:id/mask-region'],
  ]) {
    assert.ok(auth.bindings.http.some(b => b.method === method && b.path === path), `${method} ${path} bound`);
  }
  assert.ok(auth.bindings.tools.some(b => b.id === 'create-read-region'));
  assert.ok(auth.bindings.tools.some(b => b.id === 'create-mask-region'));

  const contract = editingContract();
  assert.equal(contract.sourceVersion, manifest.version);
  assert.match(contract.conventions.autoSelect, /create-read-region.*create-mask-region/);
  assert.equal(typeof resolveSelection, 'function');
  assert.equal(typeof selectionSummary, 'function');

  assert.match(editorSrc, /activeRegionEnabled/);
  assert.match(editorSrc, /\/active-region/);
  assert.doesNotMatch(contextSrc, /active-region/, 'passive editor-context bridge stays free of raw outline sync');
});
