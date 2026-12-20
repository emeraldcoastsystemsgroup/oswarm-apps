import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, startEditorFixture, inMenu } from './create-editor-fixture.mjs';
import { applyAgentOperations, resolveBackgroundLayer, selectRegionForAgent } from '../../tools/editor/agent-tools.mjs';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const coreRoot = resolve(process.env.OSHAL_CORE_ROOT || resolve(packageRoot, '../../oshal'));
const platformRoot = resolve(process.env.OSHAL_PLATFORM_ROOT || resolve(packageRoot, '../../oshal-kernel/platform'));
const sharp = createRequire(resolve(coreRoot, 'package.json'))('sharp');

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

async function buildTwoObjectPng() {
  const w = 240, h = 240, raw = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      let r = 236, g = 238, b = 242;
      if ((x - 65) ** 2 + (y - 120) ** 2 <= 36 ** 2) { r = 215; g = 38; b = 56; }
      else if (x >= 145 && x <= 205 && y >= 85 && y <= 155) { r = 30; g = 88; b = 210; }
      raw[i] = r; raw[i + 1] = g; raw[i + 2] = b; raw[i + 3] = 255;
    }
  }
  return sharp(raw, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
}

function extendAutoSelectRoutes(pngBytes, assetId) {
  return (app, state) => {
    state.assets.set(assetId, {
      asset: { id: assetId, src: `/api/create/project-assets/${assetId}`, width: 240, height: 240, bytes: pngBytes.length },
      bytes: pngBytes,
    });
    app.get('/favicon.ico', (_req, res) => res.sendStatus(204));
    app.get('/api/create/brand-kit', (_req, res) => res.json({ kit: null, revision: 0, permissions: { read: true, write: false } }));
    app.get('/api/create/region-edit-provider', (_req, res) => res.json({ configured: false }));
    app.get('/api/create/projects/:id/psd-source', (_req, res) => res.json({ hasSource: false }));

    app.post('/api/create/projects/:id/select-region', async (req, res) => {
      if (!state.permissions.view || !state.permissions.read) return res.status(403).json({ error: 'synthetic_permission_denied' });
      const record = state.projects.get(req.params.id);
      if (!record) return res.status(404).json({ error: 'project_not_found' });
      try {
        const resolved = resolveBackgroundLayer(record.document, req.body?.layerId);
        const assetUuid = resolved.asset.src.slice('/api/create/project-assets/'.length);
        const stored = state.assets.get(assetUuid);
        const decoded = await sharp(stored.bytes).resize(512, 512, { fit: 'inside', withoutEnlargement: true })
          .ensureAlpha().raw().toBuffer({ resolveWithObject: true });
        const result = selectRegionForAgent(record.document, resolved.layer.id, new Uint8Array(decoded.data), decoded.info.width, decoded.info.height, {
          mode: req.body?.mode, x: req.body?.x, y: req.body?.y, normalized: Boolean(req.body?.normalized), tolerance: req.body?.tolerance,
        });
        res.json({ projectId: record.id, revision: record.revision, ...result });
      } catch (failure) {
        res.status(400).json({ error: 'invalid_project_document', detail: failure.message });
      }
    });

    app.post('/api/create/projects/:id/operations', (req, res) => {
      const record = state.projects.get(req.params.id);
      if (!record) return res.status(404).json({ error: 'project_not_found' });
      if (record.revision !== req.body.baseRevision) return res.status(409).json({ error: 'project_revision_conflict' });
      const document = applyAgentOperations(record.document, req.body.operations);
      const next = { ...record, title: document.name, revision: record.revision + 1, updatedAt: new Date().toISOString(), document };
      state.projects.set(record.id, next);
      state.revisions.get(record.id).push(structuredClone(next));
      state.successfulWrites++;
      res.status(201).json({ project: structuredClone(next) });
    });
  };
}

function seedSceneProject(fixture, assetId) {
  return fixture.seed({
    version: 1, name: 'Tap Select Studio', width: 240, height: 240, background: 'transparent',
    images: { scene: { src: `/api/create/project-assets/${assetId}`, width: 240, height: 240 } },
    layers: [{ id: 'objects-layer', type: 'image', name: 'Objects', assetId: 'scene', x: 0, y: 0, w: 240, h: 240 }],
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
    at: (x, y) => { const o = (y * info.width + x) * 4; return [data[o], data[o + 1], data[o + 2], data[o + 3]]; },
  };
}

async function waitSavedAfter(page, previousRevision) {
  await page.waitForFunction(prev => {
    const m = /Saved · revision (\d+)/.exec(document.getElementById('saveStatus')?.textContent || '');
    return m && Number(m[1]) > prev;
  }, previousRevision, { timeout: 10000 });
}

async function runAutoSelectProof(t, device, label, isPhone) {
  const assetId = isPhone ? '00000000-0000-4000-8000-000000000092' : '00000000-0000-4000-8000-000000000091';
  const pngBytes = await buildTwoObjectPng();
  const fixture = await startEditorFixture({ extend: extendAutoSelectRoutes(pngBytes, assetId) });
  const record = seedSceneProject(fixture, assetId);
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
    const px = document.getElementById('artboard')?.getContext('2d')?.getImageData(65, 120, 1, 1)?.data;
    return px && px[0] > 190 && px[1] < 60;
  });

  // 1. Enable Select mode, choose Tap select (wand), tap directly on the crimson circle at (65, 120).
  await page.locator('#regionMode').click();
  await page.locator('#regionShape').selectOption('wand');
  assert.equal(await page.locator('#regionToleranceWrap').isVisible(), true, `${label}: tolerance control shown for Tap select`);

  const box = await page.locator('#artboard').boundingBox();
  const tapX = box.x + (65 / 240) * box.width;
  const tapY = box.y + (120 / 240) * box.height;
  await page.mouse.click(tapX, tapY);

  await page.waitForFunction(() => /Region:\s*\d+\s*×\s*\d+\s*source pixels of Objects/.test(document.getElementById('regionStatus')?.textContent || ''));

  // 2. Turn tapped selection into a mask via #maskFromRegion and export PNG!
  if (isPhone) await page.locator('.ef-tools').getByRole('button', { name: 'Properties', exact: true }).click();
  await page.locator('#maskFromRegion').waitFor({ state: 'visible' });
  await page.locator('#maskFromRegion').click();
  await waitSavedAfter(page, 1);
  if (isPhone) {
    const closeProps = page.getByRole('button', { name: 'Close properties', exact: true });
    if (await closeProps.isVisible().catch(() => false)) await closeProps.click();
  }

  const circlePng = await exportPng(page, isPhone);
  assert.equal(circlePng.at(65, 120)[3], 255, `${label}: tapped crimson circle stays opaque`);
  assert.equal(circlePng.at(175, 120)[3], 0, `${label}: untapped blue square hidden by mask`);
  assert.equal(circlePng.at(15, 15)[3], 0, `${label}: backdrop hidden by mask`);

  // 3. Undo restores both objects and backdrop; Select subject creates a valid region.
  const revBeforeUndo = fixture.state.projects.get(record.id).revision;
  await page.locator('#undo').click();
  await waitSavedAfter(page, revBeforeUndo);
  const undonePng = await exportPng(page, isPhone);
  assert.equal(undonePng.at(175, 120)[3], 255, `${label}: Undo restores blue square`);
  assert.equal(undonePng.at(15, 15)[3], 255, `${label}: Undo restores backdrop`);

  await page.locator('#clearRegion').click();
  await page.locator('#selectSubject').click();
  await page.waitForFunction(() => /Region:\s*\d+\s*×\s*\d+\s*source pixels of Objects/.test(document.getElementById('regionStatus')?.textContent || ''));

  // 4. Concierge select-region (point on blue square) -> apply-edits mask -> reload -> PNG proof!
  const selRes = await fetch(`${fixture.origin}/api/create/projects/${record.id}/select-region`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: record.id, mode: 'point', x: 175, y: 120, tolerance: 32 }),
  });
  assert.equal(selRes.status, 200);
  const selBody = await selRes.json();
  assert.equal(selBody.selection.kind, 'wand');

  const latest = fixture.state.projects.get(record.id);
  const opRes = await fetch(`${fixture.origin}/api/create/projects/${record.id}/operations`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      baseRevision: latest.revision,
      operations: [{ type: 'mask', id: selBody.layerId, mask: { points: selBody.selection.points, feather: 0 } }],
    }),
  });
  assert.equal(opRes.status, 201);

  await page.reload();
  await page.locator('.ef-shell').waitFor();
  await page.waitForFunction(() => {
    const c = document.getElementById('artboard')?.getContext('2d');
    return c?.getImageData(175, 120, 1, 1)?.data?.[3] === 255 && c?.getImageData(65, 120, 1, 1)?.data?.[3] === 0;
  });
  const squarePng = await exportPng(page, isPhone);
  assert.equal(squarePng.at(175, 120)[3], 255, `${label} concierge: blue square opaque`);
  assert.equal(squarePng.at(65, 120)[3], 0, `${label} concierge: crimson circle transparent`);
  assert.equal(squarePng.at(15, 15)[3], 0, `${label} concierge: backdrop transparent`);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, `${label}: zero horizontal overflow (got ${overflow}px)`);
  assert.deepEqual(errors, [], `${label} errors: ${errors.join('; ')}`);
}

test('CREATE-TOOL-CREATE-12 Tap select and concierge select-region pass Chromium E2E at 1440x900 desktop', async t => {
  await runAutoSelectProof(t, { viewport: { width: 1440, height: 900 } }, 'desktop 1440x900', false);
});

test('CREATE-TOOL-CREATE-12 Tap select and concierge select-region pass Chromium E2E at 412x915 phone', async t => {
  await runAutoSelectProof(t, { viewport: { width: 412, height: 915 } }, 'phone 412x915', true);
});
