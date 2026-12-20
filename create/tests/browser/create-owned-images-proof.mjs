import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, startEditorFixture, inMenu } from './create-editor-fixture.mjs';
import { createProject } from '../../tools/editor/model.mjs';
import { placeOwnedImageForAgent } from '../../tools/editor/agent-tools.mjs';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const platformRoot = resolve(process.env.OSHAL_PLATFORM_ROOT || resolve(packageRoot, '../../oshal-kernel/platform'));

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

const DESKTOP = { viewport: { width: 1440, height: 900 } };
const PHONE = { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true };

async function routePlatformPicker(context) {
  const pickerJs = await readFile(resolve(platformRoot, 'src/pages/cockpit/js/components/artifact-picker.js'), 'utf8').catch(() => '');
  const pickerCss = await readFile(resolve(platformRoot, 'src/pages/cockpit/js/components/artifact-picker.css'), 'utf8').catch(() => '');
  await context.route('**/api/artifacts/picker.js', route => route.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', body: pickerJs }));
  await context.route('**/api/artifacts/picker.css', route => route.fulfill({ status: 200, contentType: 'text/css; charset=utf-8', body: pickerCss }));
}

function extendOwnedImageRoutes(app, state) {
  app.get('/favicon.ico', (_req, res) => res.sendStatus(204));
  app.get('/api/create/brand-kit', (_req, res) => res.json({ kit: null, revision: 0, permissions: { read: true, write: true } }));
  app.get('/api/create/region-edit-provider', (_req, res) => res.json({ configured: false }));
  app.get('/api/create/projects/:id/psd-source', (_req, res) => res.json({ hasSource: false }));
  app.get('/api/create/project-assets', (_req, res) => {
    if (!state.permissions.view || !state.permissions.read) return res.status(403).json({ error: 'synthetic_permission_denied' });
    const assets = [...state.assets.values()].reverse().map(({ asset }, index) => ({
      ...asset,
      createdAt: new Date(Date.now() - index * 60_000).toISOString(),
    }));
    res.json({ assets, count: assets.length });
  });
  app.post('/api/create/projects/:id/place-image', (req, res) => {
    if (!state.permissions.view || !state.permissions.read || !state.permissions.change) {
      return res.status(403).json({ error: 'synthetic_permission_denied' });
    }
    const record = state.projects.get(req.params.id);
    if (!record) return res.status(404).json({ error: 'project_not_found' });
    if (req.body.baseRevision !== undefined && record.revision !== req.body.baseRevision) {
      return res.status(409).json({ error: 'project_revision_conflict' });
    }
    const entry = state.assets.get(req.body.assetId);
    if (!entry) return res.status(404).json({ error: 'project_asset_not_found' });
    const placed = placeOwnedImageForAgent(record.document, entry.asset, req.body);
    const next = {
      ...record,
      title: placed.document.name,
      revision: record.revision + 1,
      updatedAt: new Date().toISOString(),
      document: structuredClone(placed.document),
    };
    state.projects.set(record.id, next);
    state.revisions.get(record.id).push(structuredClone(next));
    state.successfulWrites++;
    res.status(201).json({ project: structuredClone(next), layerId: placed.layerId, assetId: entry.asset.id, assetKey: placed.assetKey });
  });
}

async function uploadSolidPhoto(origin, sharp, rgb, width, height, filename) {
  const buf = await sharp({ create: { width, height, channels: 4, background: { r: rgb[0], g: rgb[1], b: rgb[2], alpha: 1 } } }).png().toBuffer();
  const form = new FormData();
  form.append('image', new Blob([buf], { type: 'image/png' }), filename);
  const res = await fetch(`${origin}/api/create/project-assets`, { method: 'POST', body: form });
  assert.equal(res.status, 201);
  return (await res.json()).asset;
}

async function centerPixel(page) {
  return page.evaluate(() => {
    const c = document.getElementById('artboard');
    const [r, g, b, a] = c.getContext('2d').getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1).data;
    return [r, g, b, a];
  });
}

function assertRgbClose(actual, expected, label) {
  for (let i = 0; i < 3; i++) {
    assert.ok(Math.abs(actual[i] - expected[i]) <= 4, `${label}: ch${i} expected ~${expected[i]}, got ${actual[i]}`);
  }
}

async function runOwnedImagesProof(t, device, label) {
  let sharpRef;
  const fixture = await startEditorFixture({
    extend(app, state, deps) {
      sharpRef = deps.sharp;
      extendOwnedImageRoutes(app, state);
    },
  });
  const context = await browser.newContext(device);
  t.after(async () => { await context.close(); await fixture.close(); });
  await routePlatformPicker(context);
  await context.addInitScript(() => {
    localStorage.setItem('cockpit-theme', 'light-blue');
    localStorage.setItem('cockpit-application-colors', 'false');
  });

  // Upload two photos in chronological order: older crimson, then latest emerald.
  const older = await uploadSolidPhoto(fixture.origin, sharpRef, [220, 38, 38], 300, 200, 'older-crimson.png');
  const latest = await uploadSolidPhoto(fixture.origin, sharpRef, [16, 185, 129], 400, 250, 'latest-emerald.png');

  // Verify concierge list-images endpoint returns owned uploads newest first.
  const listedRes = await fetch(`${fixture.origin}/api/create/project-assets`);
  assert.equal(listedRes.status, 200);
  const listed = await listedRes.json();
  assert.equal(listed.count, 2);
  assert.equal(listed.assets[0].id, latest.id, `${label}: newest photo first`);
  assert.equal(listed.assets[1].id, older.id);

  // Seed a saved blank project and place the latest photo via concierge endpoint ("put my last photo on this canvas").
  const project = fixture.seed(createProject({ name: 'Canvas Photo Test', width: 800, height: 600, background: '#ffffff' }));
  const placeRes = await fetch(`${fixture.origin}/api/create/projects/${project.id}/place-image`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: project.id, assetId: listed.assets[0].id, baseRevision: 1, name: 'Last photo', fit: 'contain' }),
  });
  assert.equal(placeRes.status, 201);
  const placed = await placeRes.json();
  assert.equal(placed.project.revision, 2);
  assert.equal(placed.assetId, latest.id);

  // Open/refresh the editor on the updated project and verify the placed emerald photo renders live.
  const page = await context.newPage();
  const errors = [];
  page.setDefaultTimeout(7000);
  page.on('console', msg => { if (msg.type() === 'error') errors.push(`console: ${msg.text()}`); });
  page.on('pageerror', err => errors.push(`pageerror: ${err.message}`));
  page.on('dialog', async d => { errors.push(`unexpected dialog: ${d.type()}`); await d.dismiss(); });

  await page.goto(`${fixture.origin}/api/create/editor?project=${project.id}`);
  await page.locator('.ef-shell').waitFor();
  await page.locator('#saveStatus').filter({ hasText: 'Saved · revision 2' }).waitFor();
  assert.equal(await page.locator('#layerCount').textContent(), '1');
  await page.waitForFunction(() => {
    const c = document.getElementById('artboard');
    const d = c.getContext('2d').getImageData(400, 300, 1, 1).data;
    return Math.abs(d[0] - 16) <= 4 && Math.abs(d[1] - 185) <= 4 && Math.abs(d[2] - 129) <= 4;
  });
  assertRgbClose(await centerPixel(page), [16, 185, 129], `${label} concierge placed emerald photo`);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true, `${label}: no horizontal overflow after concierge reload`);

  // On-screen Open... -> My uploaded images... dialog: verify both photos appear newest first and place the older crimson photo.
  const openBtn = await inMenu(page, '#myUploadedImages');
  if (device.hasTouch) await openBtn.tap(); else await openBtn.click();
  await page.locator('#myImagesDialog').waitFor({ state: 'visible' });
  await page.locator('#myImagesStatus').filter({ hasText: '2 uploaded images ready to place.' }).waitFor();
  const cardIds = await page.locator('#myImagesGrid .uploaded-image-card').evaluateAll(els => els.map(el => el.dataset.assetId));
  assert.deepEqual(cardIds, [latest.id, older.id], `${label}: dialog orders newest first`);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true, `${label}: no overflow with dialog open`);

  const olderPlaceBtn = page.locator(`.uploaded-image-card[data-asset-id="${older.id}"] button`);
  if (device.hasTouch) await olderPlaceBtn.tap(); else await olderPlaceBtn.click();
  await page.locator('#myImagesDialog').waitFor({ state: 'hidden' });
  assert.equal(await page.locator('#layerCount').textContent(), '2');
  await page.waitForFunction(() => {
    const c = document.getElementById('artboard');
    const d = c.getContext('2d').getImageData(400, 300, 1, 1).data;
    return Math.abs(d[0] - 220) <= 4 && Math.abs(d[1] - 38) <= 4 && Math.abs(d[2] - 38) <= 4;
  });
  assertRgbClose(await centerPixel(page), [220, 38, 38], `${label} on-screen placed crimson photo`);

  // Undo restores the canvas cleanly back to the single concierge-placed emerald photo.
  if (device.hasTouch) await page.locator('#undo').tap(); else await page.locator('#undo').click();
  assert.equal(await page.locator('#layerCount').textContent(), '1');
  await page.waitForFunction(() => {
    const c = document.getElementById('artboard');
    const d = c.getContext('2d').getImageData(400, 300, 1, 1).data;
    return Math.abs(d[0] - 16) <= 4 && Math.abs(d[1] - 185) <= 4 && Math.abs(d[2] - 129) <= 4;
  });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true, `${label}: no horizontal overflow after undo`);
  assert.deepEqual(errors, [], `${label} errors: ${errors.join('; ')}`);
}

test('CREATE-TOOL-CREATE-01 owned image listing and placement work via concierge and editor dialog at 1440x900 desktop', async t => {
  await runOwnedImagesProof(t, DESKTOP, 'desktop 1440x900');
});

test('CREATE-TOOL-CREATE-01 owned image listing and placement work via concierge and editor dialog at 412x915 phone', async t => {
  await runOwnedImagesProof(t, PHONE, 'phone 412x915');
});
