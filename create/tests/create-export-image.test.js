import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { resolveExportDimensions } from '../tools/editor/renderer.mjs';
import { exportVectorSvg } from '../tools/editor/vector-svg.mjs';
import { editingContract } from '../tools/editor/agent-tools.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(pkgRoot, '..');
const toolchainRequire = createRequire(path.join(repoRoot, 'scripts/toolchain/package.json'));
const sharp = toolchainRequire('sharp');
const Module = createRequire(import.meta.url)('node:module');
const origLoad = Module._load;
Module._load = function (req, ...rest) {
  if (req === 'sharp') return sharp;
  return origLoad.call(this, req, ...rest);
};
const { parseExportImageOptions, resolveServerExportDimensions, renderProjectRaster } = createRequire(import.meta.url)('../routes/create-raster-export.js');

const ASSET_UUID = '11111111-2222-4333-8444-555555555555';

function vectorPoster() {
  return {
    version: 4, name: 'Launch Poster', width: 640, height: 480, background: '#0f172a', images: {},
    layers: [
      { id: 'card', type: 'rect', name: 'Card', x: 40, y: 40, w: 560, h: 400, fill: '#ef4444', rotation: 0, opacity: 1, visible: true, locked: false },
      { id: 'badge', type: 'rect', shape: 'star', starPoints: 5, innerRadius: 0.45, name: 'Star', x: 250, y: 170, w: 140, h: 140, fill: '#f59e0b', rotation: 0, opacity: 1, visible: true, locked: false },
      { id: 'title', type: 'text', name: 'Title', x: 80, y: 60, w: 480, h: 70, text: 'EXPORT READY', fontFamily: 'sans-serif', fontSize: 42, fontWeight: 700, fill: '#ffffff', align: 'center', rotation: 0, opacity: 1, visible: true, locked: false },
    ],
  };
}

test('resolveExportDimensions and resolveServerExportDimensions agree on scale, custom width/height and limits', () => {
  const doc = { width: 1200, height: 800 };
  for (const opts of [
    { scale: 1 },
    { scale: 0.5 },
    { scale: 2 },
    { width: 600 },
    { height: 400 },
    { width: 900, height: 450 },
  ]) {
    assert.deepEqual(resolveExportDimensions(doc, opts), resolveServerExportDimensions(doc, { format: 'png', quality: 92, ...opts }));
  }
  assert.deepEqual(resolveExportDimensions(doc, { scale: 0.5 }), { width: 600, height: 400 });
  assert.deepEqual(resolveExportDimensions(doc, { width: 600 }), { width: 600, height: 400 });
  assert.throws(() => resolveExportDimensions(doc, { scale: 5 }), /Export scale/);
  assert.throws(() => resolveExportDimensions(doc, { width: 9000 }), /Export width/);
  assert.throws(() => resolveExportDimensions({ width: 6000, height: 6000 }, { scale: 2 }), /8192|32 MP/);
});

test('parseExportImageOptions normalizes aliases and refuses unsupported formats and out-of-range settings', () => {
  assert.deepEqual(parseExportImageOptions({}), { format: 'png', quality: 92, scale: undefined, width: undefined, height: undefined });
  assert.equal(parseExportImageOptions({ format: 'jpg', quality: 75 }).format, 'jpeg');
  assert.equal(parseExportImageOptions({ format: 'tif' }).format, 'tiff');
  assert.deepEqual(parseExportImageOptions({ format: 'webp', scale: '0.5', quality: '80' }, true), { format: 'webp', quality: 80, scale: 0.5, width: undefined, height: undefined });
  assert.equal(parseExportImageOptions({ format: 'pdf' }).format, 'pdf');
  assert.equal(parseExportImageOptions({ format: 'psd' }).format, 'psd');
  assert.throws(() => parseExportImageOptions({ format: 'bmp' }), err => err.code === 'invalid_export_options' && /Format must be png, jpeg, webp, tiff, pdf, or psd/.test(err.detail));
  assert.throws(() => parseExportImageOptions({ format: 'gif' }), err => err.code === 'invalid_export_options' && /Format must be png, jpeg, webp, tiff, pdf, or psd/.test(err.detail));
  assert.throws(() => parseExportImageOptions({ format: 'jpeg', quality: 5 }), err => err.code === 'invalid_export_options' && /Quality must be between 10 and 100/.test(err.detail));
  assert.throws(() => parseExportImageOptions({ format: 'png', scale: 0.1 }), err => err.code === 'invalid_export_options' && /Scale must be between 0.25 and 4/.test(err.detail));
  assert.throws(() => parseExportImageOptions({ format: 'png', width: 8193 }), err => err.code === 'invalid_export_options' && /Width must be an integer between 1 and 8192/.test(err.detail));
});

test('renderProjectRaster renders sharp-verified PNG, JPEG (quality sensitive), WebP and TIFF at exact dimensions', async () => {
  const doc = vectorPoster();
  const deps = { exportSvg: d => exportVectorSvg(d, { allowServerMetrics: true }), readAsset: async () => Buffer.alloc(0) };

  for (const [format, expectedExt, expectedMime] of [
    ['png', '.png', 'image/png'],
    ['jpeg', '.jpg', 'image/jpeg'],
    ['webp', '.webp', 'image/webp'],
    ['tiff', '.tif', 'image/tiff'],
  ]) {
    const out = await renderProjectRaster(doc, parseExportImageOptions({ format, scale: 0.5, quality: 90 }), deps);
    assert.equal(out.format, format);
    assert.equal(out.extension, expectedExt);
    assert.equal(out.mimeType, expectedMime);
    assert.equal(out.width, 320);
    assert.equal(out.height, 240);
    assert.equal(out.sha256, createHash('sha256').update(out.bytes).digest('hex'));
    const meta = await sharp(out.bytes).metadata();
    assert.equal(meta.format, format);
    assert.equal(meta.width, 320);
    assert.equal(meta.height, 240);
  }

  const lowQ = await renderProjectRaster(doc, parseExportImageOptions({ format: 'jpeg', quality: 25 }), deps);
  const highQ = await renderProjectRaster(doc, parseExportImageOptions({ format: 'jpeg', quality: 98 }), deps);
  assert.ok(lowQ.bytes.length < highQ.bytes.length, `expected q25 (${lowQ.bytes.length}) < q98 (${highQ.bytes.length})`);
});

test('renderProjectRaster composites masked raster image layers with exact transparency and JPEG white flatten', async () => {
  const srcPng = await sharp({ create: { width: 100, height: 100, channels: 4, background: { r: 220, g: 40, b: 60, alpha: 1 } } }).png().toBuffer();
  const doc = {
    version: 4, name: 'Masked Photo', width: 200, height: 200, background: 'transparent',
    images: { photo: { src: `/api/create/project-assets/${ASSET_UUID}`, width: 100, height: 100 } },
    layers: [{
      id: 'img1', type: 'image', name: 'Photo', assetId: 'photo', x: 50, y: 50, w: 100, h: 100,
      rotation: 0, opacity: 1, visible: true, locked: false,
      mask: { enabled: true, inverted: false, feather: 0, points: [{ x: 25, y: 25 }, { x: 75, y: 25 }, { x: 75, y: 75 }, { x: 25, y: 75 }] },
    }],
  };
  const deps = {
    exportSvg: d => exportVectorSvg(d, { allowServerMetrics: true }),
    readAsset: async (id) => { assert.equal(id, ASSET_UUID); return srcPng; },
  };
  const pngOut = await renderProjectRaster(doc, parseExportImageOptions({ format: 'png' }), deps);
  const { data, info } = await sharp(pngOut.bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const px = (x, y) => { const i = (y * info.width + x) * 4; return [data[i], data[i + 1], data[i + 2], data[i + 3]]; };
  // Inside masked square (100, 100) stays opaque crimson; outside masked square (55, 55) and canvas corner (5, 5) stay transparent!
  assert.equal(px(100, 100)[3], 255);
  assert.ok(px(100, 100)[0] > 190 && px(100, 100)[1] < 70);
  assert.equal(px(55, 55)[3], 0);
  assert.equal(px(5, 5)[3], 0);

  // JPEG flattens transparent pixels onto white (#ffffff)
  const jpgOut = await renderProjectRaster(doc, parseExportImageOptions({ format: 'jpeg', quality: 92 }), deps);
  const jpgRaw = await sharp(jpgOut.bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const jpx = (x, y) => { const i = (y * jpgRaw.info.width + x) * 4; return [jpgRaw.data[i], jpgRaw.data[i + 1], jpgRaw.data[i + 2]]; };
  assert.ok(jpx(5, 5)[0] > 245 && jpx(5, 5)[1] > 245 && jpx(5, 5)[2] > 245, 'JPEG background flattened onto white');
});

test('CREATE-TOOL-CREATE-07 & 23 manifest, authorization, persona, contract and editor UI are wired together', () => {
  const manifest = fs.readFileSync(path.join(pkgRoot, 'oshal-app.yaml'), 'utf8');
  const auth = fs.readFileSync(path.join(pkgRoot, 'authorization.yaml'), 'utf8');
  const persona = fs.readFileSync(path.join(pkgRoot, 'personas/create-editor.yaml'), 'utf8');
  const html = fs.readFileSync(path.join(pkgRoot, 'tools/create-editor.html'), 'utf8');

  assert.match(editingContract().sourceVersion, /^1\.20\./);
  assert.match(editingContract().conventions.exports, /create-export-image/);
  assert.match(manifest, /name:\s*create-export-image/);
  assert.match(manifest, /POST \/api\/create\/projects\/\{input\.id\}\/export-image/);
  assert.match(auth, /id:\s*export-project-image,\s*method:\s*POST,\s*path:\s*'\/projects\/:id\/export-image'/);
  assert.match(auth, /id:\s*download-project-image,\s*method:\s*GET,\s*path:\s*'\/projects\/:id\/export-image'/);
  assert.match(auth, /id:\s*create-export-image,\s*allOf:\s*\[project\.view,\s*project\.read,\s*project\.export\]/);
  assert.match(persona, /create-export-image:\s*auto/);
  assert.match(html, /id="exportWebp"/);
  assert.match(html, /id="exportScale"/);
  assert.match(html, /id="exportWidth"/);
  assert.match(html, /id="exportQuality"/);
});
