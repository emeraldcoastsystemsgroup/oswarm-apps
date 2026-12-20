import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPdfFromJpeg, buildPsdFromLayers, encodePsdRow } from '../tools/editor/export-pdf-psd.mjs';
import { decodePsdRow, readPsd, psdDocument, psdLayerTree } from '../tools/editor/psd-reader.mjs';
import { exportProjectSvgForAgent } from '../tools/editor/agent-tools.mjs';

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
const { parseExportImageOptions, renderProjectRaster } = createRequire(import.meta.url)('../routes/create-raster-export.js');

const ASSET_UUID = '00000000-0000-4000-8000-000000000239';
const HAS_POPPLER = spawnSync('which', ['pdfinfo'], { encoding: 'utf8' }).status === 0
  && spawnSync('which', ['pdftoppm'], { encoding: 'utf8' }).status === 0;

function solidRgba(w, h, [r, g, b, a]) {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < out.length; i += 4) { out[i] = r; out[i + 1] = g; out[i + 2] = b; out[i + 3] = a; }
  return out;
}

test('encodePsdRow PackBits RLE round-trips identically through psd-reader.mjs decodePsdRow', () => {
  const cases = [
    Uint8Array.of(42),
    Uint8Array.from({ length: 200 }, () => 99),
    Uint8Array.from({ length: 135 }, (_, i) => (i * 37) & 255),
    Uint8Array.of(1, 2, 3, 7, 7, 7, 7, 7, 4, 5, 9, 9, 8, 8, 8, 8),
  ];
  for (const row of cases) {
    const encoded = encodePsdRow(row);
    const decoded = decodePsdRow(encoded, row.length);
    assert.deepEqual([...decoded], [...row]);
  }
});

test('buildPdfFromJpeg emits a valid PDF 1.4 document verified by Poppler pdfinfo & pdftoppm', async () => {
  const jpeg = await sharp({ create: { width: 160, height: 120, channels: 3, background: { r: 30, g: 120, b: 220 } } }).jpeg({ quality: 92 }).toBuffer();
  const pdf = buildPdfFromJpeg(new Uint8Array(jpeg), 160, 120, 'Poster (v1)');
  const text = Buffer.from(pdf).toString('latin1');
  assert.ok(text.startsWith('%PDF-1.4\n'));
  assert.match(text, /\/MediaBox \[0 0 160 120\]/);
  assert.match(text, /\/Title \(Poster \\\(v1\\\)\)/);
  assert.match(text, /%%EOF\n$/);
  assert.throws(() => buildPdfFromJpeg(Uint8Array.of(0, 1, 2, 3), 100, 100), /valid JPEG/);

  if (HAS_POPPLER) {
    const info = spawnSync('pdfinfo', ['-'], { input: Buffer.from(pdf), encoding: 'utf8' });
    assert.equal(info.status, 0, info.stderr);
    assert.match(info.stdout, /Pages:\s+1/);
    assert.match(info.stdout, /Page size:\s+160 x 120 pts/);
    assert.match(info.stdout, /PDF version:\s+1\.4/);

    const ppm = spawnSync('pdftoppm', ['-png', '-r', '72', '-singlefile'], { input: Buffer.from(pdf) });
    assert.equal(ppm.status, 0, ppm.stderr?.toString());
    const decoded = await sharp(ppm.stdout).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    assert.equal(decoded.info.width, 160);
    assert.equal(decoded.info.height, 120);
    const o = (60 * 160 + 80) * 4;
    assert.ok(decoded.data[o] < 50 && decoded.data[o + 1] > 100 && decoded.data[o + 2] > 200, 'Poppler rendered blue PDF pixel accurately');
  }
});

test('buildPsdFromLayers round-trips through psd-reader.mjs readPsd and psdDocument with exact layer order, Unicode names, opacity, and pixels', () => {
  const merged = solidRgba(64, 48, [100, 110, 120, 255]);
  const bottom = { name: 'Background Photo', x: 0, y: 0, width: 64, height: 48, rgba: solidRgba(64, 48, [220, 40, 60, 255]), opacity: 1, visible: true, locked: false, blendMode: 'normal' };
  const top = { name: 'Grüppe 🎨', x: 12, y: 8, width: 24, height: 20, rgba: solidRgba(24, 20, [30, 110, 230, 200]), opacity: 0.5, visible: true, locked: true, blendMode: 'normal' };

  const psd = buildPsdFromLayers(64, 48, merged, [bottom, top]);
  const parsed = readPsd(psd);
  assert.equal(parsed.width, 64);
  assert.equal(parsed.height, 48);
  assert.equal(parsed.editable, true, `unexpected report: ${JSON.stringify(parsed.report)}`);
  assert.equal(parsed.flattenable, true);
  assert.equal(parsed.layers.length, 2);

  // Verify psdLayerTree restores Create bottom-to-top order [bottom, top]
  const tree = psdLayerTree(parsed);
  assert.deepEqual(tree.map(n => n.layer.name), ['Background Photo', 'Grüppe 🎨']);
  assert.equal(tree[1].layer.x, 12);
  assert.equal(tree[1].layer.y, 8);
  assert.equal(tree[1].layer.width, 24);
  assert.equal(tree[1].layer.height, 20);
  assert.ok(Math.abs(tree[1].layer.opacity - 128 / 255) < 0.01);
  assert.equal(tree[1].layer.locked, true);
  assert.deepEqual([...tree[0].layer.rgba.subarray(0, 4)], [220, 40, 60, 255]);
  assert.deepEqual([...tree[1].layer.rgba.subarray(0, 4)], [30, 110, 230, 200]);

  const assets = new Map([
    [parsed.layers[0].index, { id: 'a1', width: 24, height: 20, src: `/api/create/project-assets/${ASSET_UUID}` }],
    [parsed.layers[1].index, { id: 'a2', width: 64, height: 48, src: `/api/create/project-assets/${ASSET_UUID}` }],
  ]);
  const reimported = psdDocument(parsed, assets, 'Reimported');
  assert.deepEqual(reimported.layers.map(l => l.name), ['Background Photo', 'Grüppe 🎨']);

  assert.throws(() => buildPsdFromLayers(2049, 100, new Uint8Array(2049 * 100 * 4), []), /2048 px/);
});

test('renderProjectRaster produces Poppler-verified PDF 1.4 and readPsd-verified layered PSD across image + shape projects', async () => {
  const photoPng = await sharp({ create: { width: 120, height: 120, channels: 4, background: { r: 210, g: 35, b: 65, alpha: 1 } } }).png().toBuffer();
  const doc = {
    version: 4, name: 'Campaign Card', width: 240, height: 180, background: '#ffffff',
    images: { hero: { src: `/api/create/project-assets/${ASSET_UUID}`, width: 120, height: 120 } },
    layers: [
      { id: 'img-1', type: 'image', name: 'Hero Photo', assetId: 'hero', x: 20, y: 30, w: 120, h: 120, opacity: 1, visible: true, locked: false },
      { id: 'badge-1', type: 'rect', name: 'Badge 🎨', x: 130, y: 40, w: 80, h: 80, fill: '#1d4ed8', stroke: 'transparent', strokeWidth: 0, opacity: 0.75, visible: true, locked: false },
    ],
  };
  const deps = {
    exportSvg: d => exportProjectSvgForAgent(d),
    readAsset: async () => photoPng,
    buildPdf: buildPdfFromJpeg,
    buildPsd: buildPsdFromLayers,
  };

  // PDF 1.4 export at 0.5x scale -> 120x90 pts
  const pdfOut = await renderProjectRaster(doc, parseExportImageOptions({ format: 'pdf', scale: 0.5, quality: 90 }), deps);
  assert.equal(pdfOut.format, 'pdf');
  assert.equal(pdfOut.mimeType, 'application/pdf');
  assert.equal(pdfOut.extension, '.pdf');
  assert.equal(pdfOut.width, 120);
  assert.equal(pdfOut.height, 90);
  assert.ok(pdfOut.bytes.subarray(0, 8).toString('latin1') === '%PDF-1.4');
  if (HAS_POPPLER) {
    const info = spawnSync('pdfinfo', ['-'], { input: pdfOut.bytes, encoding: 'utf8' });
    assert.equal(info.status, 0, info.stderr);
    assert.match(info.stdout, /Page size:\s+120 x 90 pts/);
  }

  // Layered PSD v1 export -> round-trips cleanly via readPsd!
  const psdOut = await renderProjectRaster(doc, parseExportImageOptions({ format: 'psd' }), deps);
  assert.equal(psdOut.format, 'psd');
  assert.equal(psdOut.mimeType, 'image/vnd.adobe.photoshop');
  assert.equal(psdOut.extension, '.psd');
  const parsed = readPsd(new Uint8Array(psdOut.bytes));
  assert.equal(parsed.editable, true);
  assert.equal(parsed.flattenable, true);
  assert.equal(parsed.width, 240);
  assert.equal(parsed.height, 180);
  const tree = psdLayerTree(parsed);
  assert.deepEqual(tree.map(n => n.layer.name), ['Hero Photo', 'Badge 🎨']);
  assert.equal(tree[0].layer.x, 20);
  assert.equal(tree[0].layer.y, 30);
  assert.equal(tree[1].layer.x, 130);
  assert.equal(tree[1].layer.y, 40);
  assert.ok(Math.abs(tree[1].layer.opacity - 0.75) < 0.01);

  // Oversize PSD refused cleanly
  await assert.rejects(() => renderProjectRaster({ ...doc, width: 2400, height: 1800 }, parseExportImageOptions({ format: 'psd' }), deps),
    err => err.code === 'invalid_export_options' && /2048 px/.test(err.detail));
});

test('manifest, persona, HTML controls, and create-routes allowlist wire PDF and PSD export', () => {
  const manifest = yaml.load(readFileSync(resolve(pkgRoot, 'oshal-app.yaml'), 'utf8'));
  const persona = yaml.load(readFileSync(resolve(pkgRoot, 'personas/create-editor.yaml'), 'utf8'));
  const html = readFileSync(resolve(pkgRoot, 'tools/create-editor.html'), 'utf8');
  const routesJs = readFileSync(resolve(pkgRoot, 'routes/create-routes.js'), 'utf8');

  const tool = manifest.tools.find(item => item.name === 'create-export-image');
  assert.deepEqual(tool.inputSchema.properties.format.enum, ['png', 'jpeg', 'webp', 'tiff', 'pdf', 'psd']);
  assert.match(persona.perspective, /PDF \(1\.4\)/);
  assert.match(html, /id="exportPdf"/);
  assert.match(html, /id="exportPsd"/);
  assert.ok(routesJs.includes("'export-pdf-psd.mjs'"), 'create-routes.js serves /editor/export-pdf-psd.mjs');
});
