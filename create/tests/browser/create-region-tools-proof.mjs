import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, startEditorFixture, inMenu } from './create-editor-fixture.mjs';
import {
  selectRegionForAgent,
  maskRegionForAgent,
  resolveSelection,
  selectionSummary,
} from '../../tools/editor/agent-tools.mjs';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const coreRoot = resolve(process.env.OSHAL_CORE_ROOT || resolve(packageRoot, '../../oshal'));
const platformRoot = resolve(process.env.OSHAL_PLATFORM_ROOT || resolve(packageRoot, '../../oshal-kernel/platform'));
const sharp = createRequire(resolve(coreRoot, 'package.json'))('sharp');

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

async function buildSolidCrimsonPng() {
  const w = 200, h = 200, raw = Buffer.alloc(w * h * 4);
  for (let i = 0; i < raw.length; i += 4) {
    raw[i] = 212; raw[i + 1] = 36; raw[i + 2] = 64; raw[i + 3] = 255;
  }
  return sharp(raw, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
}

function mountActiveRegionRoutes(app, state, activeRegions) {
  app.put('/api/create/projects/:id/active-region', (req, res) => {
    const record = state.projects.get(req.params.id);
    if (!record) return res.status(404).json({ error: 'project_not_found' });
    try {
      const resolved = resolveSelection(record.document, req.body?.selection);
      activeRegions.set(record.id, resolved.selection);
      res.json({ active: true, ready: true, projectId: record.id, revision: record.revision, layerId: resolved.layer.id, summary: selectionSummary(resolved.selection) });
    } catch (failure) { res.status(400).json({ error: 'invalid_project_document', detail: failure.message }); }
  });
  app.get('/api/create/projects/:id/active-region', (req, res) => {
    const record = state.projects.get(req.params.id);
    if (!record) return res.status(404).json({ error: 'project_not_found' });
    const saved = activeRegions.get(record.id);
    if (!saved) return res.json({ active: false, ready: false, projectId: record.id, revision: record.revision, selection: null });
    try {
      const resolved = resolveSelection(record.document, saved);
      res.json({ active: true, ready: true, projectId: record.id, revision: record.revision, layerId: resolved.layer.id, summary: selectionSummary(resolved.selection), selection: resolved.selection });
    } catch (failure) { res.json({ active: true, ready: false, projectId: record.id, revision: record.revision, issue: failure.message, selection: null }); }
  });
  app.delete('/api/create/projects/:id/active-region', (req, res) => {
    if (!state.projects.has(req.params.id)) return res.status(404).json({ error: 'project_not_found' });
    activeRegions.delete(req.params.id);
    res.json({ active: false, projectId: req.params.id });
  });
}

function mountSelectAndMaskRoutes(app, state, activeRegions) {
  app.post('/api/create/projects/:id/select-region', (req, res) => {
    const record = state.projects.get(req.params.id);
    if (!record) return res.status(404).json({ error: 'project_not_found' });
    try {
      const out = selectRegionForAgent(record.document, req.body?.layerId, null, 0, 0, req.body || {});
      res.json({ projectId: record.id, revision: record.revision, ...out });
    } catch (failure) { res.status(400).json({ error: 'invalid_project_document', detail: failure.message }); }
  });
  app.post('/api/create/projects/:id/mask-region', (req, res) => {
    const record = state.projects.get(req.params.id);
    if (!record) return res.status(404).json({ error: 'project_not_found' });
    try {
      const body = req.body || {};
      const useActive = body.useActiveRegion !== undefined ? Boolean(body.useActiveRegion) : (!body.mode && !body.points);
      const selection = (useActive && !body.mode && !body.points)
        ? activeRegions.get(record.id)
        : selectRegionForAgent(record.document, body.layerId, null, 0, 0, body).selection;
      if (!selection) return res.status(400).json({ error: 'no_active_region' });
      const result = maskRegionForAgent(record.document, body.layerId, selection, { action: body.action, feather: body.feather, inverted: body.inverted });
      const next = { ...record, title: result.document.name, revision: record.revision + 1, updatedAt: new Date().toISOString(), document: result.document };
      state.projects.set(record.id, next);
      state.revisions.get(record.id).push(structuredClone(next));
      state.successfulWrites++;
      res.status(201).json({ project: structuredClone(next), layerId: result.layerId, action: result.action, pointsCount: result.pointsCount });
    } catch (failure) { res.status(400).json({ error: 'invalid_project_document', detail: failure.message }); }
  });
}

function extendRegionToolRoutes(pngBytes, assetId) {
  return (app, state) => {
    const activeRegions = new Map();
    state.assets.set(assetId, {
      asset: { id: assetId, src: `/api/create/project-assets/${assetId}`, width: 200, height: 200, bytes: pngBytes.length },
      bytes: pngBytes,
    });
    app.get('/favicon.ico', (_req, res) => res.sendStatus(204));
    app.get('/api/create/brand-kit', (_req, res) => res.json({ kit: null, revision: 0, permissions: { read: true, write: false } }));
    app.get('/api/create/region-edit-provider', (_req, res) => res.json({ configured: false }));
    app.get('/api/create/projects/:id/psd-source', (_req, res) => res.json({ hasSource: false }));
    mountActiveRegionRoutes(app, state, activeRegions);
    mountSelectAndMaskRoutes(app, state, activeRegions);
  };
}

function seedProject(fixture, assetId) {
  return fixture.seed({
    version: 1, name: 'Region Tools Proof', width: 240, height: 240, background: 'transparent',
    images: { card: { src: `/api/create/project-assets/${assetId}`, width: 200, height: 200 } },
    layers: [{ id: 'card-layer', type: 'image', name: 'Card', assetId: 'card', x: 20, y: 20, w: 200, h: 200 }],
  });
}

async function routeFixtureHelpers(context, fixture) {
  const pickerJs = await readFile(resolve(platformRoot, 'src/pages/cockpit/js/components/artifact-picker.js'), 'utf8').catch(() => '');
  const pickerCss = await readFile(resolve(platformRoot, 'src/pages/cockpit/js/components/artifact-picker.css'), 'utf8').catch(() => '');
  await context.route('**/api/artifacts/picker.js', route => route.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', body: pickerJs }));
  await context.route('**/api/artifacts/picker.css', route => route.fulfill({ status: 200, contentType: 'text/css; charset=utf-8', body: pickerCss }));
  await context.route('**/api/create/permissions', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ permissions: fixture.state.permissions, activeRegion: true }),
  }));
}

async function exportRawPng(page, isPhone) {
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
    data, width: info.width, height: info.height,
    at: (x, y) => { const o = (y * info.width + x) * 4; return [data[o], data[o + 1], data[o + 2], data[o + 3]]; },
  };
}

async function waitSavedAfter(page, previousRevision) {
  await page.waitForFunction(prev => {
    const m = /Saved · revision (\d+)/.exec(document.getElementById('saveStatus')?.textContent || '');
    return m && Number(m[1]) > prev;
  }, previousRevision, { timeout: 10000 });
}

async function waitActiveRegion(origin, projectId, expectedActive) {
  for (let i = 0; i < 40; i++) {
    const res = await fetch(`${origin}/api/create/projects/${projectId}/active-region`);
    const body = await res.json();
    if (body.active === expectedActive && (!expectedActive || body.ready)) return body;
    await new Promise(r => setTimeout(r, 80));
  }
  throw new Error(`Timed out waiting for active-region active=${expectedActive}`);
}

async function dragBoxOnArtboard(page, x1, y1, x2, y2) {
  const box = await page.locator('#artboard').boundingBox();
  const sx = box.x + (x1 / 240) * box.width, sy = box.y + (y1 / 240) * box.height;
  const ex = box.x + (x2 / 240) * box.width, ey = box.y + (y2 / 240) * box.height;
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  await page.mouse.move(ex, ey, { steps: 6 });
  await page.mouse.up();
}

async function waitMaskedArtboard(page) {
  await page.locator('.ef-shell').waitFor();
  await page.waitForFunction(() => {
    const c = document.getElementById('artboard')?.getContext('2d');
    return c?.getImageData(120, 120, 1, 1)?.data?.[3] === 255 && c?.getImageData(30, 30, 1, 1)?.data?.[3] === 0;
  });
}

async function closeInspectorIfPhone(page, isPhone) {
  if (!isPhone) return;
  for (const name of ['Close inspector', 'Close properties']) {
    const btn = page.getByRole('button', { name, exact: true });
    if (await btn.isVisible().catch(() => false)) { await btn.click(); break; }
  }
}

async function verifyDrawnMaskParity(page, fixture, record, label, isPhone) {
  await page.locator('#regionMode').click();
  await page.locator('#regionShape').selectOption('box');
  await dragBoxOnArtboard(page, 60, 60, 180, 180);
  await page.waitForFunction(() => /Region:\s*\d+\s*×\s*\d+\s*source pixels of Card/.test(document.getElementById('regionStatus')?.textContent || ''));

  const synced = await waitActiveRegion(fixture.origin, record.id, true);
  assert.equal(synced.layerId, 'card-layer', `${label}: synced active region targets card-layer`);
  assert.equal(synced.selection.kind, 'box', `${label}: synced active region kind is box`);
  assert.equal(synced.selection.points.length, 4, `${label}: synced box has 4 points`);
  assert.ok(synced.summary.width >= 95 && synced.summary.width <= 145, `${label}: synced width near 120px (got ${synced.summary.width})`);

  if (isPhone) await page.locator('.ef-tools').getByRole('button', { name: 'Properties', exact: true }).click();
  await page.locator('#maskFromRegion').waitFor({ state: 'visible' });
  await page.locator('#maskFromRegion').click();
  await waitSavedAfter(page, 1);
  await closeInspectorIfPhone(page, isPhone);
  const pngOnScreen = await exportRawPng(page, isPhone);
  assert.equal(pngOnScreen.at(120, 120)[3], 255, `${label}: on-screen mask center opaque`);
  assert.equal(pngOnScreen.at(30, 30)[3], 0, `${label}: on-screen mask corner transparent`);

  const revBeforeUndo = fixture.state.projects.get(record.id).revision;
  await page.locator('#undo').click();
  await waitSavedAfter(page, revBeforeUndo);
  const maskRes = await fetch(`${fixture.origin}/api/create/projects/${record.id}/mask-region`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: record.id, useActiveRegion: true }),
  });
  assert.equal(maskRes.status, 201, `${label}: concierge mask-region succeeds`);
  await page.reload();
  await waitMaskedArtboard(page);
  const pngConcierge = await exportRawPng(page, isPhone);
  assert.equal(Buffer.compare(pngOnScreen.data, pngConcierge.data), 0, `${label}: concierge mask-region matches #maskFromRegion pixel-for-pixel`);
}

async function verifyGeometricEllipseMask(page, fixture, record, label, isPhone) {
  const selRes = await fetch(`${fixture.origin}/api/create/projects/${record.id}/select-region`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: record.id, mode: 'ellipse', bounds: { x: 0.25, y: 0.25, w: 0.5, h: 0.5 }, normalized: true }),
  });
  assert.equal(selRes.status, 200);
  const selJson = await selRes.json();
  assert.equal(selJson.selection.points.length, 64, `${label}: geometric ellipse returns 64 vertices`);

  const ovalMaskRes = await fetch(`${fixture.origin}/api/create/projects/${record.id}/mask-region`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: record.id, mode: 'ellipse', bounds: { x: 0.25, y: 0.25, w: 0.5, h: 0.5 }, normalized: true }),
  });
  assert.equal(ovalMaskRes.status, 201);
  await page.reload();
  await waitMaskedArtboard(page);
  const pngOval = await exportRawPng(page, isPhone);
  assert.equal(pngOval.at(120, 120)[3], 255, `${label}: ellipse mask keeps center opaque`);
  assert.equal(pngOval.at(30, 30)[3], 0, `${label}: ellipse mask clears outer corner`);
  assert.equal(pngOval.at(72, 72)[3], 0, `${label}: ellipse mask clears corner of bounding box`);
}

async function runRegionToolsProof(t, device, label, isPhone) {
  const assetId = isPhone ? '00000000-0000-4000-8000-000000000302' : '00000000-0000-4000-8000-000000000301';
  const fixture = await startEditorFixture({ extend: extendRegionToolRoutes(await buildSolidCrimsonPng(), assetId) });
  const record = seedProject(fixture, assetId);
  const context = await browser.newContext({ ...device, acceptDownloads: true });
  t.after(async () => { await context.close(); await fixture.close(); });
  await routeFixtureHelpers(context, fixture);
  await context.addInitScript(() => {
    localStorage.setItem('cockpit-theme', 'light-blue');
    localStorage.setItem('cockpit-application-colors', 'false');
  });

  const page = await context.newPage(), errors = [];
  page.setDefaultTimeout(8000);
  page.on('console', msg => { if (msg.type() === 'error') errors.push(`console: ${msg.text()}`); });
  page.on('pageerror', err => errors.push(`pageerror: ${err.message}`));

  await page.goto(`${fixture.origin}/api/create/editor?project=${record.id}`);
  await page.locator('.ef-shell').waitFor();
  await page.locator('#saveStatus').filter({ hasText: 'Saved · revision 1' }).waitFor();
  await page.waitForFunction(() => {
    const px = document.getElementById('artboard')?.getContext('2d')?.getImageData(120, 120, 1, 1)?.data;
    return px && px[0] > 190 && px[3] === 255;
  });

  await verifyDrawnMaskParity(page, fixture, record, label, isPhone);
  await verifyGeometricEllipseMask(page, fixture, record, label, isPhone);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, `${label}: zero horizontal overflow (got ${overflow}px)`);
  assert.deepEqual(errors, [], `${label} errors: ${errors.join('; ')}`);
}

test('CREATE-TOOL-CREATE-27 Selections as a tool passes Chromium E2E at 1440x900 desktop', async t => {
  await runRegionToolsProof(t, { viewport: { width: 1440, height: 900 } }, 'desktop 1440x900', false);
});

test('CREATE-TOOL-CREATE-27 Selections as a tool passes Chromium E2E at 412x915 phone', async t => {
  await runRegionToolsProof(t, { viewport: { width: 412, height: 915 } }, 'phone 412x915', true);
});
