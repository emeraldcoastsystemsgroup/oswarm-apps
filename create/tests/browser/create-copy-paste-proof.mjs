import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, startEditorFixture, inMenu } from './create-editor-fixture.mjs';
import { applyAgentOperations } from '../../tools/editor/agent-tools.mjs';
import { exportLayerClipboard } from '../../tools/editor/model.mjs';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const coreRoot = resolve(process.env.OSHAL_CORE_ROOT || resolve(packageRoot, '../../oshal'));
const platformRoot = resolve(process.env.OSHAL_PLATFORM_ROOT || resolve(packageRoot, '../../oshal-kernel/platform'));
const sharp = createRequire(resolve(coreRoot, 'package.json'))('sharp');

const ASSET_ID = '11111111-1111-4111-8111-111111111111';
const ASSET_SRC = `/api/create/project-assets/${ASSET_ID}`;

let browser, redPngBytes;
before(async () => {
  redPngBytes = await sharp({ create: { width: 200, height: 200, channels: 4, background: { r: 239, g: 68, b: 68, alpha: 1 } } }).png().toBuffer();
  browser = await chromium.launch({ headless: true });
});
after(async () => { await browser?.close(); });

function withAssetAndAgentRoutes(app, state) {
  state.assets.set(ASSET_ID, { asset: { id: ASSET_ID, src: ASSET_SRC, width: 200, height: 200, bytes: redPngBytes.length }, bytes: redPngBytes });
  app.get('/favicon.ico', (_req, res) => res.sendStatus(204));
  app.get('/api/create/brand-kit', (_req, res) => res.json({ kit: null, permissions: { read: true, write: false } }));
  app.post('/api/create/projects/:id/operations', (req, res) => {
    const record = state.projects.get(req.params.id);
    if (!record) return res.status(404).json({ error: 'project_not_found' });
    if (record.revision !== req.body.baseRevision) return res.status(409).json({ error: 'project_revision_conflict' });
    try {
      const document = applyAgentOperations(record.document, req.body.operations);
      const next = { ...record, title: document.name, revision: record.revision + 1, updatedAt: new Date().toISOString(), document };
      state.projects.set(record.id, next);
      state.revisions.get(record.id).push(structuredClone(next));
      state.successfulWrites++;
      res.status(201).json({ project: structuredClone(next) });
    } catch (failure) {
      res.status(400).json({ error: 'invalid_project_operations', detail: failure.message });
    }
  });
}

async function routePlatformPicker(context) {
  const pickerJs = await readFile(resolve(platformRoot, 'src/pages/cockpit/js/components/artifact-picker.js'), 'utf8').catch(() => '');
  const pickerCss = await readFile(resolve(platformRoot, 'src/pages/cockpit/js/components/artifact-picker.css'), 'utf8').catch(() => '');
  await context.route('**/api/artifacts/picker.js', route => route.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', body: pickerJs }));
  await context.route('**/api/artifacts/picker.css', route => route.fulfill({ status: 200, contentType: 'text/css; charset=utf-8', body: pickerCss }));
}

async function exportPng(page) {
  await page.locator('#exportMenu > summary').click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#exportPng').click()]);
  const bytes = await readFile(await download.path());
  const { data, info } = await sharp(bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return {
    at: (x, y) => { const o = (y * info.width + x) * 4; return [data[o], data[o + 1], data[o + 2], data[o + 3]]; },
  };
}

function maskedProjectDoc(name) {
  return {
    version: 2, name, width: 400, height: 300, background: '#ffffff',
    images: { hero: { src: ASSET_SRC, width: 200, height: 200 } },
    layers: [{
      id: 'masked-photo', type: 'image', name: 'Masked photo', assetId: 'hero',
      x: 50, y: 50, w: 200, h: 200,
      mask: {
        enabled: true, inverted: false, feather: 0,
        points: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }],
      },
    }],
  };
}

test('desktop 1440x900: copy masked image layer from Project A and paste into Project B with pixel-identical render and shared owned image', async t => {
  const fixture = await startEditorFixture({ extend: withAssetAndAgentRoutes });
  const projA = fixture.seed(maskedProjectDoc('Source Poster'));
  const projB = fixture.seed({ version: 1, name: 'Target Poster', width: 400, height: 300, background: '#ffffff', images: {}, layers: [] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  t.after(async () => { await context.close(); await fixture.close(); });
  await routePlatformPicker(context);
  const page = await context.newPage(), pageErrors = [], consoleErrors = [];
  page.on('pageerror', err => pageErrors.push(err.message));
  page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });

  // 1. Open Project A, export baseline PNG, select Masked photo, copy via Ctrl+C.
  await page.goto(`${fixture.origin}/api/create/editor?project=${projA.id}`);
  await page.locator('.ef-shell').waitFor();
  await page.locator('#saveStatus').filter({ hasText: 'Saved · revision 1' }).waitFor();
  await page.waitForFunction(async () => (await import('/api/create/editor/editor-state.mjs')).state.images.has('hero'));

  const pngA = await exportPng(page);
  const redA = pngA.at(100, 100), maskedOutA = pngA.at(200, 200);
  assert.ok(redA[0] > 220 && redA[1] < 90 && redA[2] < 90, `Project A inside mask is red: [${redA.join(',')}]`);
  assert.deepEqual(maskedOutA, [255, 255, 255, 255], 'Project A outside mask is pure white');

  await page.getByRole('button', { name: 'Select Masked photo', exact: true }).click();
  await page.locator('#artboard').focus();
  await page.keyboard.press('Control+c');

  // 2. Open Project B via My projects and paste via Ctrl+V!
  await (await inMenu(page, '#openProjects')).click();
  await page.locator('.project-row').filter({ hasText: 'Target Poster' }).getByRole('button', { name: 'Open', exact: true }).click();
  await page.locator('#documentTitle').filter({ hasText: 'Target Poster' }).waitFor();
  assert.equal(await page.locator('#layerCount').textContent(), '0');

  await page.locator('#artboard').focus();
  await page.keyboard.press('Control+v');
  await page.locator('#layerCount').filter({ hasText: '1' }).waitFor();
  await page.waitForFunction(async () => (await import('/api/create/editor/editor-state.mjs')).state.images.has('hero'));

  // 3. Verify Project B layer preserves exact mask and shares the EXACT same owned image asset URL!
  const stateB = await page.evaluate(async () => {
    const { state } = await import('/api/create/editor/editor-state.mjs');
    return { layers: state.project.layers, images: state.project.images };
  });
  assert.equal(stateB.layers.length, 1);
  assert.notEqual(stateB.layers[0].id, 'masked-photo', 'fresh layer ID in Project B');
  assert.equal(stateB.layers[0].assetId, 'hero');
  assert.equal(stateB.images.hero.src, ASSET_SRC, 'exact same owned image reused');
  assert.deepEqual(stateB.layers[0].mask, projA.document.layers[0].mask, 'mask preserved 1:1');

  // 4. Export PNG of Project B and confirm pixel-identical masked appearance!
  const pngB = await exportPng(page);
  assert.deepEqual(pngB.at(100, 100), redA, 'Project B inside mask matches Project A pixel-for-pixel');
  assert.deepEqual(pngB.at(200, 200), [255, 255, 255, 255], 'Project B outside mask stays pure white');

  // 5. Single-step Undo/Redo on paste!
  await page.locator('#undo').click();
  assert.equal(await page.locator('#layerCount').textContent(), '0');
  await page.locator('#redo').click();
  assert.equal(await page.locator('#layerCount').textContent(), '1');

  // 6. Concierge paste operation also pastes the same masked layer into Project B!
  const clip = exportLayerClipboard(projA.document, ['masked-photo']);
  const curB = fixture.state.projects.get(projB.id);
  const res = await fetch(`${fixture.origin}/api/create/projects/${projB.id}/operations`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ baseRevision: curB.revision, operations: [{ type: 'paste', layers: clip.layers, images: clip.images, offset: 30 }] }),
  });
  assert.equal(res.status, 201);
  const afterAgent = fixture.state.projects.get(projB.id).document;
  assert.ok(afterAgent.layers.some(l => l.x === 80 && l.mask?.points?.length === 4 && afterAgent.images[l.assetId]?.src === ASSET_SRC));

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, `desktop 1440x900 horizontal overflow: ${overflow}px`);
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(consoleErrors, []);
});

test('phone 412x915: Copy layer from Project A and Paste layer into Project B via Arrange menu with zero overflow', async t => {
  const fixture = await startEditorFixture({ extend: withAssetAndAgentRoutes });
  const projA = fixture.seed(maskedProjectDoc('Phone Source'));
  const projB = fixture.seed({ version: 1, name: 'Phone Target', width: 400, height: 300, background: '#ffffff', images: {}, layers: [] });
  const context = await browser.newContext({ viewport: { width: 412, height: 915 } });
  t.after(async () => { await context.close(); await fixture.close(); });
  await routePlatformPicker(context);
  const page = await context.newPage(), pageErrors = [], consoleErrors = [];
  page.on('pageerror', err => pageErrors.push(err.message));
  page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });

  await page.goto(`${fixture.origin}/api/create/editor?project=${projA.id}`);
  await page.locator('.ef-shell').waitFor();
  await page.locator('#saveStatus').filter({ hasText: 'Saved · revision 1' }).waitFor();

  // Select Masked photo and Copy layer via Layers drawer -> Arrange menu
  await page.locator('.ef-tools').getByRole('button', { name: 'Layers', exact: true }).click();
  await page.getByRole('button', { name: 'Select Masked photo', exact: true }).click();
  await page.locator('#layerArrange > summary').click();
  await page.locator('#copyLayer').click();

  // Navigate to Project B via query (preserving sessionStorage clipboard across projects) and Paste layer!
  await page.goto(`${fixture.origin}/api/create/editor?project=${projB.id}`);
  await page.locator('.ef-shell').waitFor();
  await page.locator('#saveStatus').filter({ hasText: 'Saved · revision 1' }).waitFor();

  await page.locator('.ef-tools').getByRole('button', { name: 'Layers', exact: true }).click();
  await page.locator('#layerArrange > summary').click();
  await page.locator('#pasteLayer').click();
  await page.locator('#layerCount').filter({ hasText: '1' }).waitFor();

  const pasted = await page.evaluate(async () => {
    const { state } = await import('/api/create/editor/editor-state.mjs');
    return { layer: state.project.layers[0], images: state.project.images };
  });
  assert.equal(pasted.images[pasted.layer.assetId].src, ASSET_SRC);
  assert.deepEqual(pasted.layer.mask, projA.document.layers[0].mask);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, `phone 412x915 horizontal overflow: ${overflow}px`);
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(consoleErrors, []);
});
