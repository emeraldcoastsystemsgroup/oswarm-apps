import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, startEditorFixture, inMenu } from './create-editor-fixture.mjs';
import { exportProjectSvgForAgent } from '../../tools/editor/agent-tools.mjs';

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

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

function extendExportImageRoutes() {
  return (app, state) => {
    app.get('/favicon.ico', (_req, res) => res.sendStatus(204));
    app.get('/api/create/brand-kit', (_req, res) => res.json({ kit: null, revision: 0, permissions: { read: true, write: false } }));
    app.get('/api/create/region-edit-provider', (_req, res) => res.json({ configured: false }));
    app.get('/api/create/projects/:id/psd-source', (_req, res) => res.json({ hasSource: false }));

    const renderOwned = async (id, opts) => {
      const record = state.projects.get(id);
      if (!record) return null;
      const out = await renderProjectRaster(record.document, opts, {
        exportSvg: doc => exportProjectSvgForAgent(doc),
        readAsset: async (assetUuid) => {
          const entry = state.assets.get(assetUuid);
          if (!entry) throw new Error('missing asset');
          return entry.bytes;
        },
      });
      return { record, out };
    };

    app.post('/api/create/projects/:id/export-image', async (req, res) => {
      if (!state.permissions.export || !state.permissions.read) return res.status(403).json({ error: 'synthetic_permission_denied' });
      try {
        const opts = parseExportImageOptions(req.body ?? {}, false);
        const rendered = await renderOwned(req.params.id, opts);
        if (!rendered) return res.status(404).json({ error: 'project_not_found' });
        const { record, out } = rendered;
        const q = new URLSearchParams({ format: out.format, width: String(out.width), height: String(out.height), quality: String(opts.quality) });
        res.json({
          projectId: record.id, title: record.title, revision: record.revision,
          format: out.format, mimeType: out.mimeType, filename: `Poster${out.extension}`,
          width: out.width, height: out.height, quality: opts.quality,
          bytes: out.bytes.length, sha256: out.sha256,
          downloadPath: `/api/create/projects/${record.id}/export-image?${q.toString()}`,
        });
      } catch (failure) {
        res.status(400).json({ error: 'invalid_export_options', detail: failure.message });
      }
    });

    app.get('/api/create/projects/:id/export-image', async (req, res) => {
      if (!state.permissions.export || !state.permissions.read) return res.status(403).json({ error: 'synthetic_permission_denied' });
      try {
        const opts = parseExportImageOptions(req.query ?? {}, true);
        const rendered = await renderOwned(req.params.id, opts);
        if (!rendered) return res.status(404).json({ error: 'project_not_found' });
        res.set('X-Content-Type-Options', 'nosniff')
          .set('X-Create-Export-Sha256', rendered.out.sha256)
          .type(rendered.out.mimeType)
          .send(rendered.out.bytes);
      } catch (failure) {
        res.status(400).json({ error: 'invalid_export_options', detail: failure.message });
      }
    });
  };
}

function seedPosterProject(fixture) {
  return fixture.seed({
    version: 4, name: 'Export Format Poster', width: 640, height: 480, background: '#0f172a', images: {},
    layers: [
      { id: 'card', type: 'rect', name: 'Card', x: 60, y: 60, w: 520, h: 360, fill: '#ef4444' },
      { id: 'star', type: 'rect', shape: 'star', starPoints: 5, innerRadius: 0.45, name: 'Star', x: 240, y: 160, w: 160, h: 160, fill: '#f59e0b' },
      { id: 'title', type: 'text', name: 'Headline', x: 80, y: 80, w: 480, h: 70, text: 'LAUNCH DAY', fontSize: 44, fontWeight: 700, fill: '#ffffff', align: 'center' },
    ],
  });
}

async function routePlatformPicker(context) {
  const pickerJs = await readFile(resolve(platformRoot, 'src/pages/cockpit/js/components/artifact-picker.js'), 'utf8').catch(() => '');
  const pickerCss = await readFile(resolve(platformRoot, 'src/pages/cockpit/js/components/artifact-picker.css'), 'utf8').catch(() => '');
  await context.route('**/api/artifacts/picker.js', route => route.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', body: pickerJs }));
  await context.route('**/api/artifacts/picker.css', route => route.fulfill({ status: 200, contentType: 'text/css; charset=utf-8', body: pickerCss }));
}

async function openExport(page, isPhone) {
  if (isPhone) {
    const alreadyVisible = await page.locator('#exportPng').isVisible().catch(() => false);
    if (!alreadyVisible) {
      const expBtn = await inMenu(page, '#exportFromMenu');
      await expBtn.click();
      await page.locator('#exportPng').waitFor({ state: 'visible' });
    }
  } else {
    const isOpen = await page.locator('#exportMenu').evaluate(el => el.open);
    if (!isOpen) await page.locator('#exportMenu > summary').click();
  }
}

async function downloadExport(page, isPhone, buttonSelector, { scale = '1', width, quality = '92' } = {}) {
  await openExport(page, isPhone);
  await page.locator('#exportScale').selectOption(scale);
  if (scale === 'custom' && width !== undefined) await page.locator('#exportWidth').fill(String(width));
  await page.locator('#exportQuality').fill(String(quality));
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator(buttonSelector).click()]);
  const filePath = await download.path();
  return { filename: download.suggestedFilename(), bytes: await readFile(filePath) };
}

async function sampleRgb(bytes, x, y) {
  const { data, info } = await sharp(bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const i = (y * info.width + x) * 4;
  return [data[i], data[i + 1], data[i + 2], data[i + 3]];
}

async function runViewportProof(viewport, label) {
  const isPhone = viewport.width <= 800;
  const fixture = await startEditorFixture({ extend: extendExportImageRoutes() });
  const seeded = seedPosterProject(fixture);
  const context = await browser.newContext({ viewport, acceptDownloads: true });
  await routePlatformPicker(context);
  const page = await context.newPage();
  const errors = [];
  page.on('console', msg => { if (msg.type() === 'error') errors.push(`console:${msg.text()}`); });
  page.on('pageerror', err => errors.push(`pageerror:${err.message}`));

  try {
    await page.goto(`${fixture.origin}/api/create/editor?project=${seeded.id}`, { waitUntil: 'networkidle' });
    await page.locator('.ef-shell').waitFor();
    await page.locator('#saveStatus[data-state="saved"]').waitFor({ timeout: 10000 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 1, `${label}: initial horizontal overflow ${overflow}`);

    // 1. On-screen WebP export at 0.5x -> real WebP decoded at 320x240
    const webpHalf = await downloadExport(page, isPhone, '#exportWebp', { scale: '0.5', quality: '88' });
    assert.match(webpHalf.filename, /\.webp$/);
    const webpMeta = await sharp(webpHalf.bytes).metadata();
    assert.equal(webpMeta.format, 'webp');
    assert.equal(webpMeta.width, 320);
    assert.equal(webpMeta.height, 240);

    // 2. On-screen PNG export at custom width 480 -> aspect-preserving 480x360
    const pngCustom = await downloadExport(page, isPhone, '#exportPng', { scale: 'custom', width: 480 });
    const customMeta = await sharp(pngCustom.bytes).metadata();
    assert.equal(customMeta.format, 'png');
    assert.equal(customMeta.width, 480);
    assert.equal(customMeta.height, 360);

    // 3. On-screen JPEG export at quality 40% vs 95% -> smaller file at 40%
    const jpgLow = await downloadExport(page, isPhone, '#exportJpeg', { scale: '1', quality: '40' });
    const jpgHigh = await downloadExport(page, isPhone, '#exportJpeg', { scale: '1', quality: '95' });
    assert.equal((await sharp(jpgLow.bytes).metadata()).format, 'jpeg');
    assert.equal((await sharp(jpgHigh.bytes).metadata()).format, 'jpeg');
    assert.ok(jpgLow.bytes.length < jpgHigh.bytes.length, `${label}: JPEG q40 (${jpgLow.bytes.length}) < q95 (${jpgHigh.bytes.length})`);

    // 4. On-screen 1x PNG vs concierge POST/GET /api/create/projects/:id/export-image pixel parity
    const uiPng = await downloadExport(page, isPhone, '#exportPng', { scale: '1', quality: '92' });
    const postRes = await page.request.post(`${fixture.origin}/api/create/projects/${seeded.id}/export-image`, {
      data: { id: seeded.id, format: 'png' },
    });
    assert.equal(postRes.status(), 200);
    const postJson = await postRes.json();
    assert.equal(postJson.width, 640);
    assert.equal(postJson.height, 480);
    assert.equal(postJson.format, 'png');

    const getRes = await page.request.get(`${fixture.origin}${postJson.downloadPath}`);
    assert.equal(getRes.status(), 200);
    const srvPng = await getRes.body();
    assert.equal(srvPng.length, postJson.bytes);
    assert.equal(createHash('sha256').update(srvPng).digest('hex'), postJson.sha256);

    for (const [px, py, desc] of [[15, 15, 'navy canvas background'], [100, 350, 'crimson card'], [320, 240, 'gold star center']]) {
      const uiRgb = await sampleRgb(uiPng.bytes, px, py);
      const srvRgb = await sampleRgb(srvPng, px, py);
      for (let c = 0; c < 4; c++) {
        assert.ok(Math.abs(uiRgb[c] - srvRgb[c]) <= 2, `${label} ${desc} ch${c}: ui=${uiRgb} vs server=${srvRgb}`);
      }
    }

    // 5. Concierge TIFF export at 0.5x -> valid TIFF decoded by sharp
    const tiffPost = await page.request.post(`${fixture.origin}/api/create/projects/${seeded.id}/export-image`, {
      data: { id: seeded.id, format: 'tiff', scale: 0.5, quality: 90 },
    });
    assert.equal(tiffPost.status(), 200);
    const tiffJson = await tiffPost.json();
    const tiffBytes = await (await page.request.get(`${fixture.origin}${tiffJson.downloadPath}`)).body();
    const tiffMeta = await sharp(tiffBytes).metadata();
    assert.equal(tiffMeta.format, 'tiff');
    assert.equal(tiffMeta.width, 320);
    assert.equal(tiffMeta.height, 240);

    const finalOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(finalOverflow <= 1, `${label}: final horizontal overflow ${finalOverflow}`);
    assert.deepEqual(errors, [], `${label} errors: ${errors.join('; ')}`);
  } finally {
    await context.close();
    await fixture.close();
  }
}

test('CREATE-TOOL-CREATE-07 & 23: desktop 1440x900 WebP/PNG/JPEG/TIFF size, quality & concierge parity', async () => {
  await runViewportProof({ width: 1440, height: 900 }, 'desktop 1440x900');
});

test('CREATE-TOOL-CREATE-07 & 23: phone 412x915 WebP/PNG/JPEG/TIFF size, quality & concierge parity', async () => {
  await runViewportProof({ width: 412, height: 915 }, 'phone 412x915');
});
