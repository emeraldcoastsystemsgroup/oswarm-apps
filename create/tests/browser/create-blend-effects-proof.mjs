import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, startEditorFixture } from './create-editor-fixture.mjs';
import { applyAgentOperations, editingContract } from '../../tools/editor/agent-tools.mjs';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const coreRoot = resolve(process.env.OSHAL_CORE_ROOT || resolve(packageRoot, '../../oshal'));
const platformRoot = resolve(process.env.OSHAL_PLATFORM_ROOT || resolve(packageRoot, '../../oshal-kernel/platform'));
const sharp = createRequire(resolve(coreRoot, 'package.json'))('sharp');

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

function withConciergeRoutes(app, state) {
  app.get('/favicon.ico', (_req, res) => res.sendStatus(204));
  app.get('/api/create/brand-kit', (_req, res) => res.json({ kit: null, permissions: { read: true, write: false } }));
  app.get('/api/create/editing-contract', (_req, res) => res.json(editingContract()));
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

function seedBlendProject(fixture) {
  return fixture.seed({
    version: 1, name: 'Blend modes proof', width: 320, height: 240, background: '#ff8040', images: {},
    layers: [{
      id: 'overlay-box', type: 'rect', name: 'Overlay box',
      x: 80, y: 60, w: 160, h: 120, fill: '#80c0ff', stroke: 'transparent', strokeWidth: 0,
    }],
  });
}

async function exportFile(page, buttonId) {
  await page.locator('#exportMenu > summary').click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator(buttonId).click()]);
  return readFile(await download.path());
}

async function decodePng(bytes) {
  const { data, info } = await sharp(bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const at = (x, y) => {
    const o = (y * info.width + x) * 4;
    return [data[o], data[o + 1], data[o + 2], data[o + 3]];
  };
  return { width: info.width, height: info.height, data, at };
}

function assertRgbNear(actual, expected, tolerance, label) {
  for (let channel = 0; channel < 4; channel++) {
    assert.ok(
      Math.abs(actual[channel] - expected[channel]) <= tolerance,
      `${label} channel ${channel}: got ${actual[channel]}, expected ${expected[channel]} ±${tolerance} (full [${actual.join(',')}])`,
    );
  }
}

async function setNumberProp(page, key, value) {
  const input = page.locator(`[data-editor-property="${key}"]`);
  await input.fill(String(value));
  await input.press('Enter');
}

async function setColorProp(page, key, hex) {
  const input = page.locator(`[data-editor-property="${key}"]`);
  await input.fill(hex);
  await input.dispatchEvent('change');
}

async function waitSavedAfter(page, previousRevision) {
  await page.waitForFunction(prev => {
    const text = document.getElementById('saveStatus')?.textContent || '';
    const m = /Saved · revision (\d+)/.exec(text);
    return m && Number(m[1]) > prev;
  }, previousRevision, { timeout: 10000 });
  return page.evaluate(() => {
    const m = /Saved · revision (\d+)/.exec(document.getElementById('saveStatus')?.textContent || '');
    return m ? Number(m[1]) : 0;
  });
}

async function routePlatformPicker(context) {
  const pickerJs = await readFile(resolve(platformRoot, 'src/pages/cockpit/js/components/artifact-picker.js'), 'utf8').catch(() => '');
  const pickerCss = await readFile(resolve(platformRoot, 'src/pages/cockpit/js/components/artifact-picker.css'), 'utf8').catch(() => '');
  await context.route('**/api/artifacts/picker.js', route => route.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', body: pickerJs }));
  await context.route('**/api/artifacts/picker.css', route => route.fulfill({ status: 200, contentType: 'text/css; charset=utf-8', body: pickerCss }));
}

test('desktop 1440x900: Multiply/Screen exact pixel math, Shadow + Outer Glow, SVG export, reload persistence and concierge round-trip', async t => {
  const fixture = await startEditorFixture({ extend: withConciergeRoutes });
  const record = seedBlendProject(fixture);
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  t.after(async () => { await context.close(); await fixture.close(); });
  await routePlatformPicker(context);
  const page = await context.newPage(), pageErrors = [], consoleErrors = [];
  page.on('pageerror', err => pageErrors.push(err.message));
  page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });

  await page.goto(`${fixture.origin}/api/create/editor?project=${record.id}`);
  await page.locator('.ef-shell').waitFor();
  await page.locator('#saveStatus').filter({ hasText: 'Saved · revision 1' }).waitFor();
  await page.getByRole('button', { name: 'Select Overlay box', exact: true }).click();

  // Normal baseline pixel inside the overlay box is exact #80c0ff [128, 192, 255, 255].
  const baselineImg = await decodePng(await exportFile(page, '#exportPng'));
  assertRgbNear(baselineImg.at(160, 120), [128, 192, 255, 255], 1, 'normal overlay center');
  assertRgbNear(baselineImg.at(10, 10), [255, 128, 64, 255], 1, 'backdrop corner');

  // Set Multiply via on-screen Format inspector and check exact analytic Multiply RGB:
  // Backdrop #ff8040 [255, 128, 64] * Foreground #80c0ff [128, 192, 255] / 255 = [128, 96, 64, 255].
  await page.locator('[data-editor-property="blendMode"]').selectOption('multiply');
  let rev = await waitSavedAfter(page, 1);
  const multiplyImg = await decodePng(await exportFile(page, '#exportPng'));
  assertRgbNear(multiplyImg.at(160, 120), [128, 96, 64, 255], 2, 'multiply overlap center');
  assertRgbNear(multiplyImg.at(10, 10), [255, 128, 64, 255], 1, 'multiply leaves backdrop untouched');

  // Enable Drop Shadow and Outer Glow on screen; verify halo & offset shadow pixels outside the box.
  await page.locator('[data-editor-property="shadowEnabled"]').check();
  await setColorProp(page, 'shadowColor', '#000000');
  await setNumberProp(page, 'shadowOpacity', 100);
  await setNumberProp(page, 'shadowBlur', 0);
  await setNumberProp(page, 'shadowX', 24);
  await setNumberProp(page, 'shadowY', 0);

  await page.locator('[data-editor-property="glowEnabled"]').check();
  await setColorProp(page, 'glowColor', '#00ffff');
  await setNumberProp(page, 'glowOpacity', 100);
  await setNumberProp(page, 'glowBlur', 16);
  rev = await waitSavedAfter(page, rev);

  const effectsPng = await decodePng(await exportFile(page, '#exportPng'));
  // Left of the box (x=76, y=120) is pure outer glow (no shadow since shadowX=+24): cyan glow blended over orange.
  const leftHalo = effectsPng.at(76, 120);
  assert.notDeepEqual(leftHalo, [255, 128, 64, 255], 'outer glow visibly shifts pixels outside layer bounds');
  // Right of the box (x=252, y=120) sits inside the +24 px black drop shadow (multiplied onto backdrop -> darkened!).
  const rightShadow = effectsPng.at(252, 120);
  assert.ok(rightShadow[0] < 120 && rightShadow[1] < 90, `drop shadow visibly darkens offset pixels: [${rightShadow.join(',')}]`);

  // SVG export carries both mix-blend-mode:multiply and drop-shadow + outer-glow filters.
  const svgXml = (await exportFile(page, '#exportSvg')).toString('utf8');
  assert.match(svgXml, /style="mix-blend-mode:multiply"/);
  assert.match(svgXml, /<feDropShadow dx="24" dy="0" stdDeviation="0" flood-color="#000000" flood-opacity="1"\/>/);
  assert.match(svgXml, /<feDropShadow dx="0" dy="0" stdDeviation="8" flood-color="#00ffff" flood-opacity="1"\/>/);

  // Reload and verify blendMode, shadow and glow survive save/reopen identically.
  await page.reload();
  await page.locator('.ef-shell').waitFor();
  await page.getByRole('button', { name: 'Select Overlay box', exact: true }).click();
  assert.equal(await page.locator('[data-editor-property="blendMode"]').inputValue(), 'multiply');
  assert.equal(await page.locator('[data-editor-property="shadowEnabled"]').isChecked(), true);
  assert.equal(await page.locator('[data-editor-property="glowEnabled"]').isChecked(), true);

  // Concierge apply-edits switches blendMode to Screen and clears shadow/glow -> verify exact Screen RGB:
  // Screen(backdrop [255,128,64], fg [128,192,255]) = [255, 224, 255, 255].
  const current = fixture.state.projects.get(record.id);
  const res = await fetch(`${fixture.origin}/api/create/projects/${record.id}/operations`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ baseRevision: current.revision, operations: [{ type: 'update', id: 'overlay-box', patch: { blendMode: 'screen', shadow: null, glow: null } }] }),
  });
  assert.equal(res.status, 201);
  await page.reload();
  await page.locator('.ef-shell').waitFor();
  await page.getByRole('button', { name: 'Select Overlay box', exact: true }).click();
  assert.equal(await page.locator('[data-editor-property="blendMode"]').inputValue(), 'screen');
  const screenImg = await decodePng(await exportFile(page, '#exportPng'));
  assertRgbNear(screenImg.at(160, 120), [255, 224, 255, 255], 2, 'screen overlap center');

  // Single-step Undo/Redo restores blendMode change cleanly.
  await page.locator('[data-editor-property="blendMode"]').selectOption('difference');
  assert.equal(await page.locator('[data-editor-property="blendMode"]').inputValue(), 'difference');
  await page.locator('#undo').click();
  assert.equal(await page.locator('[data-editor-property="blendMode"]').inputValue(), 'screen');
  await page.locator('#redo').click();
  assert.equal(await page.locator('[data-editor-property="blendMode"]').inputValue(), 'difference');

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, `desktop 1440x900 horizontal overflow: ${overflow}px`);
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(consoleErrors, []);
});

test('phone 412x915: Blend mode, Shadow and Outer glow controls work with zero horizontal overflow', async t => {
  const fixture = await startEditorFixture({ extend: withConciergeRoutes });
  const record = seedBlendProject(fixture);
  const context = await browser.newContext({ viewport: { width: 412, height: 915 } });
  t.after(async () => { await context.close(); await fixture.close(); });
  await routePlatformPicker(context);
  const page = await context.newPage(), pageErrors = [], consoleErrors = [];
  page.on('pageerror', err => pageErrors.push(err.message));
  page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });

  await page.goto(`${fixture.origin}/api/create/editor?project=${record.id}`);
  await page.locator('.ef-shell').waitFor();
  await page.locator('#saveStatus').filter({ hasText: 'Saved · revision 1' }).waitFor();
  await page.locator('.ef-tools').getByRole('button', { name: 'Layers', exact: true }).click();
  await page.getByRole('button', { name: 'Select Overlay box', exact: true }).click();
  await page.getByRole('button', { name: 'Close navigation', exact: true }).click();
  await page.locator('.ef-tools').getByRole('button', { name: 'Properties', exact: true }).click();

  const blendSelect = page.locator('[data-editor-property="blendMode"]');
  await blendSelect.waitFor({ state: 'visible' });
  await blendSelect.selectOption('overlay');
  await page.locator('[data-editor-property="glowEnabled"]').check();
  await waitSavedAfter(page, 1);

  const saved = fixture.state.projects.get(record.id).document.layers[0];
  assert.equal(saved.blendMode, 'overlay');
  assert.ok(saved.glow && saved.glow.blur === 16);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, `phone 412x915 horizontal overflow: ${overflow}px`);
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(consoleErrors, []);
});
