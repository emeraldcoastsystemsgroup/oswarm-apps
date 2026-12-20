import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, startEditorFixture, inMenu } from './create-editor-fixture.mjs';
import { buildPdfFromJpeg, buildPsdFromLayers, exportProjectSvgForAgent } from '../../tools/editor/agent-tools.mjs';
import { readPsd, psdLayerTree } from '../../tools/editor/psd-reader.mjs';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const repoRoot = resolve(packageRoot, '..');
const platformRoot = resolve(process.env.OSHAL_PLATFORM_ROOT || resolve(repoRoot, '../oshal-kernel/platform'));
const toolchainRequire = createRequire(resolve(repoRoot, 'scripts/toolchain/package.json'));
const sharp = toolchainRequire('sharp');
const Module = createRequire(import.meta.url)('node:module');
const origLoad = Module._load;
Module._load = function (req, ...rest) {
  if (req === 'sharp') return sharp;
  return origLoad.call(this, req, ...rest);
};
const { parseExportImageOptions, renderProjectRaster } = createRequire(import.meta.url)('../../routes/create-raster-export.js');
const HAS_POPPLER = spawnSync('which', ['pdfinfo'], { encoding: 'utf8' }).status === 0
  && spawnSync('which', ['pdftoppm'], { encoding: 'utf8' }).status === 0;

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

async function buildPhotoPng() {
  return sharp({ create: { width: 120, height: 120, channels: 4, background: { r: 210, g: 35, b: 65, alpha: 1 } } }).png().toBuffer();
}

function extendExportRoutes(pngBytes, assetId) {
  return (app, state) => {
    state.assets.set(assetId, {
      asset: { id: assetId, src: `/api/create/project-assets/${assetId}`, width: 120, height: 120, bytes: pngBytes.length },
      bytes: pngBytes,
    });
    app.get('/favicon.ico', (_req, res) => res.sendStatus(204));
    app.get('/api/create/brand-kit', (_req, res) => res.json({ kit: null, revision: 0, permissions: { read: true, write: false } }));
    app.get('/api/create/region-edit-provider', (_req, res) => res.json({ configured: false }));
    app.get('/api/create/projects/:id/psd-source', (_req, res) => res.json({ hasSource: false }));

    const renderOwned = async (record, opts) => renderProjectRaster(record.document, opts, {
      exportSvg: doc => exportProjectSvgForAgent(doc),
      readAsset: async (id) => state.assets.get(id).bytes,
      buildPdf: buildPdfFromJpeg,
      buildPsd: buildPsdFromLayers,
    });

    app.post('/api/create/projects/:id/export-image', async (req, res) => {
      const record = state.projects.get(req.params.id);
      if (!record) return res.status(404).json({ error: 'project_not_found' });
      const opts = parseExportImageOptions(req.body ?? {}, false);
      const out = await renderOwned(record, opts);
      const q = new URLSearchParams({ format: out.format, width: String(out.width), height: String(out.height), quality: String(opts.quality) });
      res.json({
        projectId: record.id, format: out.format, mimeType: out.mimeType,
        width: out.width, height: out.height, bytes: out.bytes.length, sha256: out.sha256,
        downloadPath: `/api/create/projects/${record.id}/export-image?${q.toString()}`,
      });
    });

    app.get('/api/create/projects/:id/export-image', async (req, res) => {
      const record = state.projects.get(req.params.id);
      if (!record) return res.status(404).json({ error: 'project_not_found' });
      const opts = parseExportImageOptions(req.query ?? {}, true);
      const out = await renderOwned(record, opts);
      res.type(out.mimeType).send(out.bytes);
    });
  };
}

function seedProject(fixture, assetId) {
  return fixture.seed({
    version: 4, name: 'Studio Export', width: 240, height: 180, background: '#ffffff',
    images: { hero: { src: `/api/create/project-assets/${assetId}`, width: 120, height: 120 } },
    layers: [
      { id: 'photo-1', type: 'image', name: 'Hero Photo', assetId: 'hero', x: 20, y: 30, w: 120, h: 120, opacity: 1, visible: true, locked: false },
      { id: 'badge-1', type: 'rect', name: 'Badge 🎨', x: 130, y: 40, w: 80, h: 80, fill: '#1d4ed8', stroke: 'transparent', strokeWidth: 0, opacity: 0.75, visible: true, locked: false },
    ],
  });
}

async function routePlatformPicker(context) {
  const pickerJs = await readFile(resolve(platformRoot, 'src/pages/cockpit/js/components/artifact-picker.js'), 'utf8').catch(() => '');
  const pickerCss = await readFile(resolve(platformRoot, 'src/pages/cockpit/js/components/artifact-picker.css'), 'utf8').catch(() => '');
  await context.route('**/api/artifacts/picker.js', route => route.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', body: pickerJs }));
  await context.route('**/api/artifacts/picker.css', route => route.fulfill({ status: 200, contentType: 'text/css; charset=utf-8', body: pickerCss }));
}

async function downloadExport(page, isPhone, buttonSelector, { scale = '1', quality = '92' } = {}) {
  if (isPhone) {
    const expBtn = await inMenu(page, '#exportFromMenu');
    await expBtn.click();
    await page.locator(buttonSelector).waitFor({ state: 'visible' });
  } else {
    await page.locator('#exportMenu > summary').click();
  }
  await page.locator('#exportScale').selectOption(scale);
  await page.locator('#exportQuality').fill(quality);
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator(buttonSelector).click()]);
  return { filename: download.suggestedFilename(), bytes: await readFile(await download.path()) };
}

async function runPdfPsdProof(t, device, label, isPhone) {
  const assetId = isPhone ? '00000000-0000-4000-8000-000000000240' : '00000000-0000-4000-8000-000000000241';
  const pngBytes = await buildPhotoPng();
  const fixture = await startEditorFixture({ extend: extendExportRoutes(pngBytes, assetId) });
  const record = seedProject(fixture, assetId);
  const context = await browser.newContext({ ...device, acceptDownloads: true });
  t.after(async () => { await context.close(); await fixture.close(); });
  await routePlatformPicker(context);
  await context.addInitScript(() => {
    localStorage.setItem('cockpit-theme', 'light-blue');
    localStorage.setItem('cockpit-application-colors', 'false');
  });

  const page = await context.newPage(), errors = [];
  page.setDefaultTimeout(7000);
  page.on('console', msg => { if (msg.type() === 'error') errors.push(`console: ${msg.text()}`); });
  page.on('pageerror', err => errors.push(`pageerror: ${err.message}`));

  await page.goto(`${fixture.origin}/api/create/editor?project=${record.id}`);
  await page.locator('.ef-shell').waitFor();
  await page.locator('#saveStatus').filter({ hasText: 'Saved · revision 1' }).waitFor();
  await page.waitForFunction(() => {
    const px = document.getElementById('artboard')?.getContext('2d')?.getImageData(60, 80, 1, 1)?.data;
    return px && px[0] > 190 && px[3] === 255;
  });

  // 1. On-screen PDF 1.4 export at 0.5x scale -> 120 x 90 pts
  const browserPdf = await downloadExport(page, isPhone, '#exportPdf', { scale: '0.5', quality: '92' });
  assert.ok(browserPdf.filename.endsWith('.pdf'), `${label}: PDF filename`);
  assert.equal(browserPdf.bytes.subarray(0, 8).toString('latin1'), '%PDF-1.4');
  if (HAS_POPPLER) {
    const info = spawnSync('pdfinfo', ['-'], { input: browserPdf.bytes, encoding: 'utf8' });
    assert.equal(info.status, 0, info.stderr);
    assert.match(info.stdout, /Pages:\s+1/);
    assert.match(info.stdout, /Page size:\s+120 x 90 pts/);
  }

  // 2. On-screen layered Photoshop PSD v1 export at 1x -> round-trip via readPsd!
  const browserPsd = await downloadExport(page, isPhone, '#exportPsd', { scale: '1' });
  assert.ok(browserPsd.filename.endsWith('.psd'), `${label}: PSD filename`);
  const parsedBrowser = readPsd(new Uint8Array(browserPsd.bytes));
  assert.equal(parsedBrowser.editable, true, `${label}: browser PSD is editable`);
  assert.equal(parsedBrowser.flattenable, true, `${label}: browser PSD is flattenable`);
  assert.equal(parsedBrowser.width, 240);
  assert.equal(parsedBrowser.height, 180);
  const browserTree = psdLayerTree(parsedBrowser);
  assert.deepEqual(browserTree.map(n => n.layer.name), ['Hero Photo', 'Badge 🎨']);
  assert.equal(browserTree[0].layer.x, 20);
  assert.equal(browserTree[0].layer.y, 30);
  assert.equal(browserTree[1].layer.x, 130);
  assert.equal(browserTree[1].layer.y, 40);
  assert.ok(Math.abs(browserTree[1].layer.opacity - 0.75) < 0.01);

  // 3. Concierge POST/GET /export-image parity for BOTH PDF and PSD!
  const pdfMetaRes = await fetch(`${fixture.origin}/api/create/projects/${record.id}/export-image`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: record.id, format: 'pdf', scale: 0.5, quality: 92 }),
  });
  assert.equal(pdfMetaRes.status, 200);
  const pdfMeta = await pdfMetaRes.json();
  assert.equal(pdfMeta.format, 'pdf');
  assert.equal(pdfMeta.width, 120);
  assert.equal(pdfMeta.height, 90);
  const srvPdfBytes = Buffer.from(await (await fetch(`${fixture.origin}${pdfMeta.downloadPath}`)).arrayBuffer());
  assert.equal(srvPdfBytes.subarray(0, 8).toString('latin1'), '%PDF-1.4');

  const psdMetaRes = await fetch(`${fixture.origin}/api/create/projects/${record.id}/export-image`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: record.id, format: 'psd' }),
  });
  assert.equal(psdMetaRes.status, 200);
  const psdMeta = await psdMetaRes.json();
  assert.equal(psdMeta.format, 'psd');
  const srvPsdBytes = Buffer.from(await (await fetch(`${fixture.origin}${psdMeta.downloadPath}`)).arrayBuffer());
  const parsedServer = readPsd(new Uint8Array(srvPsdBytes));
  assert.equal(parsedServer.editable, true);
  assert.deepEqual(psdLayerTree(parsedServer).map(n => n.layer.name), ['Hero Photo', 'Badge 🎨']);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, `${label}: zero horizontal overflow (got ${overflow}px)`);
  assert.deepEqual(errors, [], `${label} errors: ${errors.join('; ')}`);
}

test('CREATE-TOOL-CREATE-23 PDF 1.4 and layered PSD v1 export pass Chromium E2E at 1440x900 desktop', async t => {
  await runPdfPsdProof(t, { viewport: { width: 1440, height: 900 } }, 'desktop 1440x900', false);
});

test('CREATE-TOOL-CREATE-23 PDF 1.4 and layered PSD v1 export pass Chromium E2E at 412x915 phone', async t => {
  await runPdfPsdProof(t, { viewport: { width: 412, height: 915 } }, 'phone 412x915', true);
});
