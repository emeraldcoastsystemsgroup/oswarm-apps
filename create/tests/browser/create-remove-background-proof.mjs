import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, startEditorFixture, inMenu } from './create-editor-fixture.mjs';
import { removeBackgroundForAgent, resolveBackgroundLayer } from '../../tools/editor/agent-tools.mjs';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const coreRoot = resolve(process.env.OSHAL_CORE_ROOT || resolve(packageRoot, '../../oshal'));
const platformRoot = resolve(process.env.OSHAL_PLATFORM_ROOT || resolve(packageRoot, '../../oshal-kernel/platform'));
const sharp = createRequire(resolve(coreRoot, 'package.json'))('sharp');

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

async function buildPortraitPng() {
  const w = 240, h = 240;
  const raw = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const wall = Math.min(255, Math.round(236 + ((x / w) - 0.5) * 14 + ((y / h) - 0.5) * 8));
      let r = wall, g = wall, b = wall - 4;
      const head = ((x - 120) ** 2) / (34 ** 2) + ((y - 78) ** 2) / (40 ** 2) <= 1;
      const neck = Math.abs(x - 120) <= 16 && y >= 106 && y <= 134;
      const shoulders = ((x - 120) ** 2) / (76 ** 2) + ((y - 210) ** 2) / (86 ** 2) <= 1 && y >= 115;
      const shirt = Math.abs(x - 120) < 16 && y >= 134 && y <= 166;
      if (shoulders) { r = 34; g = 60; b = 128; }
      if (shirt) { r = 242; g = 242; b = 238; }
      if (neck || head) { r = 205; g = 148; b = 112; }
      raw[i] = r; raw[i + 1] = g; raw[i + 2] = b; raw[i + 3] = 255;
    }
  }
  return sharp(raw, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
}

function extendRemoveBackgroundRoutes(pngBytes, assetId) {
  return (app, state) => {
    state.assets.set(assetId, {
      asset: { id: assetId, src: `/api/create/project-assets/${assetId}`, width: 240, height: 240, bytes: pngBytes.length },
      bytes: pngBytes,
    });
    app.get('/favicon.ico', (_req, res) => res.sendStatus(204));
    app.get('/api/create/brand-kit', (_req, res) => res.json({ kit: null, revision: 0, permissions: { read: true, write: false } }));
    app.get('/api/create/region-edit-provider', (_req, res) => res.json({ configured: false }));
    app.get('/api/create/projects/:id/psd-source', (_req, res) => res.json({ hasSource: false }));

    app.post('/api/create/projects/:id/remove-background', async (req, res) => {
      if (!state.permissions.view || !state.permissions.read || !state.permissions.change) {
        return res.status(403).json({ error: 'synthetic_permission_denied' });
      }
      const record = state.projects.get(req.params.id);
      if (!record) return res.status(404).json({ error: 'project_not_found' });
      if (req.body?.baseRevision !== undefined && record.revision !== req.body.baseRevision) {
        return res.status(409).json({ error: 'project_revision_conflict' });
      }
      try {
        const resolved = resolveBackgroundLayer(record.document, req.body?.layerId);
        const assetUuid = resolved.asset.src.slice('/api/create/project-assets/'.length);
        const stored = state.assets.get(assetUuid);
        if (!stored) return res.status(404).json({ error: 'project_asset_not_found' });
        const decoded = await sharp(stored.bytes).resize(512, 512, { fit: 'inside', withoutEnlargement: true })
          .ensureAlpha().raw().toBuffer({ resolveWithObject: true });
        const result = removeBackgroundForAgent(record.document, resolved.layer.id, new Uint8Array(decoded.data), decoded.info.width, decoded.info.height, {
          tolerance: req.body?.tolerance, feather: req.body?.feather,
        });
        const next = { ...record, title: result.document.name, revision: record.revision + 1, updatedAt: new Date().toISOString(), document: result.document };
        state.projects.set(record.id, next);
        state.revisions.get(record.id).push(structuredClone(next));
        state.successfulWrites++;
        res.status(201).json({ project: structuredClone(next), layerId: result.layerId, backgroundRemovedRatio: result.backgroundRemovedRatio, pointsCount: result.pointsCount });
      } catch (failure) {
        res.status(400).json({ error: 'invalid_project_document', detail: failure.message });
      }
    });
  };
}

function seedPortraitProject(fixture, assetId) {
  return fixture.seed({
    version: 1, name: 'Studio Portrait', width: 240, height: 240, background: 'transparent',
    images: { portrait: { src: `/api/create/project-assets/${assetId}`, width: 240, height: 240 } },
    layers: [{ id: 'portrait-layer', type: 'image', name: 'Portrait', assetId: 'portrait', x: 0, y: 0, w: 240, h: 240 }],
  });
}

async function routePlatformPicker(context) {
  const pickerJs = await readFile(resolve(platformRoot, 'src/pages/cockpit/js/components/artifact-picker.js'), 'utf8').catch(() => '');
  const pickerCss = await readFile(resolve(platformRoot, 'src/pages/cockpit/js/components/artifact-picker.css'), 'utf8').catch(() => '');
  await context.route('**/api/artifacts/picker.js', route => route.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', body: pickerJs }));
  await context.route('**/api/artifacts/picker.css', route => route.fulfill({ status: 200, contentType: 'text/css; charset=utf-8', body: pickerCss }));
}

async function exportPng(page, isPhone) {
  if (isPhone) {
    const expBtn = await inMenu(page, '#exportFromMenu');
    await expBtn.click();
    await page.locator('#exportPng').waitFor({ state: 'visible' });
  } else {
    await page.locator('#exportMenu > summary').click();
  }
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#exportPng').click()]);
  const bytes = await readFile(await download.path());
  const { data, info } = await sharp(bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return {
    width: info.width, height: info.height,
    at: (x, y) => { const o = (y * info.width + x) * 4; return [data[o], data[o + 1], data[o + 2], data[o + 3]]; },
  };
}

async function waitSavedAfter(page, previousRevision) {
  await page.waitForFunction(prev => {
    const m = /Saved · revision (\d+)/.exec(document.getElementById('saveStatus')?.textContent || '');
    return m && Number(m[1]) > prev;
  }, previousRevision, { timeout: 10000 });
}

function assertCutoutPixels(png, label) {
  assert.equal(png.at(15, 15)[3], 0, `${label}: top-left wall transparent (alpha=0)`);
  assert.equal(png.at(225, 25)[3], 0, `${label}: top-right wall transparent (alpha=0)`);
  assert.equal(png.at(15, 140)[3], 0, `${label}: left wall transparent (alpha=0)`);
  assert.equal(png.at(120, 75)[3], 255, `${label}: portrait head opaque (alpha=255)`);
  assert.equal(png.at(120, 185)[3], 255, `${label}: portrait shoulders opaque (alpha=255)`);
  assert.equal(png.at(120, 150)[3], 255, `${label}: enclosed white shirt preserved (alpha=255)`);
}

async function runRemoveBackgroundProof(t, device, label, isPhone) {
  const assetId = isPhone ? '00000000-0000-4000-8000-000000000072' : '00000000-0000-4000-8000-000000000071';
  const pngBytes = await buildPortraitPng();
  const fixture = await startEditorFixture({ extend: extendRemoveBackgroundRoutes(pngBytes, assetId) });
  const record = seedPortraitProject(fixture, assetId);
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

  // Wait for image bitmap to render onto the artboard (opaque wall at top-left).
  await page.waitForFunction(() => {
    const px = document.getElementById('artboard')?.getContext('2d')?.getImageData(15, 15, 1, 1)?.data;
    return px && px[3] === 255 && px[0] > 210;
  });

  // 1. Baseline PNG export: wall is opaque (alpha === 255).
  const beforePng = await exportPng(page, isPhone);
  assert.equal(beforePng.at(15, 15)[3], 255, `${label}: baseline wall opaque`);
  assert.equal(beforePng.at(120, 75)[3], 255, `${label}: baseline head opaque`);

  // 2. Select Portrait layer and click on-screen Remove background button.
  if (isPhone) {
    await page.locator('.ef-tools').getByRole('button', { name: 'Layers', exact: true }).click();
    await page.getByRole('button', { name: 'Select Portrait', exact: true }).click();
    await page.getByRole('button', { name: 'Close navigation', exact: true }).click();
    await page.locator('.ef-tools').getByRole('button', { name: 'Properties', exact: true }).click();
  } else {
    await page.getByRole('button', { name: 'Select Portrait', exact: true }).click();
  }
  await page.locator('#removeBackground').waitFor({ state: 'visible' });
  await page.waitForFunction(() => !document.getElementById('removeBackground')?.disabled);
  await page.locator('#removeBackground').click();
  await waitSavedAfter(page, 1);

  if (isPhone) {
    const closeProps = page.getByRole('button', { name: 'Close properties', exact: true });
    if (await closeProps.isVisible().catch(() => false)) await closeProps.click();
  }

  // Export PNG and verify transparent wall + opaque subject + enclosed white shirt preserved!
  const uiCutoutPng = await exportPng(page, isPhone);
  assertCutoutPixels(uiCutoutPng, `${label} on-screen`);

  // 3. Click Undo and confirm opaque wall returns in exported PNG!
  const revBeforeUndo = fixture.state.projects.get(record.id).revision;
  await page.locator('#undo').click();
  await waitSavedAfter(page, revBeforeUndo);
  const undonePng = await exportPng(page, isPhone);
  assert.equal(undonePng.at(15, 15)[3], 255, `${label}: Undo restores opaque wall`);
  assert.equal(undonePng.at(225, 25)[3], 255, `${label}: Undo restores right wall`);

  // 4. Concierge route POST /api/create/projects/:id/remove-background creates a new masked revision!
  const latest = fixture.state.projects.get(record.id);
  const apiRes = await fetch(`${fixture.origin}/api/create/projects/${record.id}/remove-background`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: record.id, baseRevision: latest.revision }),
  });
  assert.equal(apiRes.status, 201, `${label}: concierge remove-background returns 201`);
  const apiBody = await apiRes.json();
  assert.equal(apiBody.layerId, 'portrait-layer');
  assert.ok(apiBody.pointsCount >= 20 && apiBody.backgroundRemovedRatio > 0.5);

  // Reload editor on concierge-updated revision and export PNG verifying transparent background!
  await page.reload();
  await page.locator('.ef-shell').waitFor();
  await page.waitForFunction(() => {
    const c = document.getElementById('artboard')?.getContext('2d');
    const wall = c?.getImageData(15, 15, 1, 1)?.data;
    const head = c?.getImageData(120, 75, 1, 1)?.data;
    return wall && wall[3] === 0 && head && head[3] === 255;
  });
  const conciergeCutoutPng = await exportPng(page, isPhone);
  assertCutoutPixels(conciergeCutoutPng, `${label} concierge`);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, `${label}: zero horizontal overflow (got ${overflow}px)`);
  assert.deepEqual(errors, [], `${label} errors: ${errors.join('; ')}`);
}

test('CREATE-TOOL-CREATE-05 remove background passes Chromium E2E at 1440x900 desktop', async t => {
  await runRemoveBackgroundProof(t, { viewport: { width: 1440, height: 900 } }, 'desktop 1440x900', false);
});

test('CREATE-TOOL-CREATE-05 remove background passes Chromium E2E at 412x915 phone', async t => {
  await runRemoveBackgroundProof(t, { viewport: { width: 412, height: 915 } }, 'phone 412x915', true);
});
