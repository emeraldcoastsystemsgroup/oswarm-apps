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

function withShapeRoutes(app, state) {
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

async function exportFile(page, buttonId) {
  await page.locator('#exportMenu > summary').click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator(buttonId).click()]);
  return readFile(await download.path());
}

async function decodePng(bytes) {
  const { data, info } = await sharp(bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return {
    width: info.width, height: info.height,
    at: (x, y) => { const o = (y * info.width + x) * 4; return [data[o], data[o + 1], data[o + 2], data[o + 3]]; },
  };
}

async function setNumberProp(page, key, value) {
  const input = page.locator(`[data-editor-property="${key}"]`);
  await input.fill(String(value));
  await input.press('Enter');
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

test('desktop 1440x900: Ready-made shapes insert by button and concierge, render exact PNG pixels and SVG markup, edit and survive reload', async t => {
  const fixture = await startEditorFixture({ extend: withShapeRoutes });
  const record = fixture.seed({ version: 1, name: 'Shapes proof', width: 400, height: 300, background: 'transparent', images: {}, layers: [] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  t.after(async () => { await context.close(); await fixture.close(); });
  await routePlatformPicker(context);
  const page = await context.newPage(), pageErrors = [], consoleErrors = [];
  page.on('pageerror', err => pageErrors.push(err.message));
  page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });

  await page.goto(`${fixture.origin}/api/create/editor?project=${record.id}`);
  await page.locator('.ef-shell').waitFor();
  await page.locator('#saveStatus').filter({ hasText: 'Saved · revision 1' }).waitFor();

  // 1. Insert all five ready-made shapes by clicking their rail buttons.
  await page.locator('#addRoundedRect').click();
  await setNumberProp(page, 'x', 10);
  await setNumberProp(page, 'y', 10);
  await setNumberProp(page, 'w', 80);
  await setNumberProp(page, 'h', 80);
  await setNumberProp(page, 'radius', 30);

  await page.locator('#addLine').click();
  await setNumberProp(page, 'x', 110);
  await setNumberProp(page, 'y', 10);
  await setNumberProp(page, 'w', 100);
  await setNumberProp(page, 'h', 40);

  await page.locator('#addArrow').click();
  await setNumberProp(page, 'x', 230);
  await setNumberProp(page, 'y', 10);
  await setNumberProp(page, 'w', 120);
  await setNumberProp(page, 'h', 80);

  await page.locator('#addPolygon').click();
  await setNumberProp(page, 'x', 10);
  await setNumberProp(page, 'y', 140);
  await setNumberProp(page, 'w', 100);
  await setNumberProp(page, 'h', 100);
  await setNumberProp(page, 'sides', 8);

  await page.locator('#addStar').click();
  await setNumberProp(page, 'x', 140);
  await setNumberProp(page, 'y', 140);
  await setNumberProp(page, 'w', 100);
  await setNumberProp(page, 'h', 100);
  await setNumberProp(page, 'starPoints', 6);
  await setNumberProp(page, 'innerRadius', 35);

  let rev = await waitSavedAfter(page, 1);

  // 2. Verify exact PNG pixels for each shape on transparent backdrop!
  const png = await decodePng(await exportFile(page, '#exportPng'));
  // Rounded rect (10..90, 10..90, r=30): center opaque purple, extreme corner (11,11) transparent!
  assert.ok(png.at(50, 50)[3] === 255, 'rounded rect center painted');
  assert.ok(png.at(11, 11)[3] === 0, 'rounded rect outer corner cut by radius');
  // Line (110..210, y center = 30): centerline opaque, (160, 12) transparent!
  assert.ok(png.at(160, 30)[3] === 255, 'line centerline painted');
  assert.ok(png.at(160, 12)[3] === 0, 'above line transparent');
  // Arrow (230..350, 10..90): shaft (250, 50) and head (320, 50) painted, upper cutout (250, 16) transparent!
  assert.ok(png.at(250, 50)[3] === 255, 'arrow shaft painted');
  assert.ok(png.at(320, 50)[3] === 255, 'arrow head painted');
  assert.ok(png.at(250, 16)[3] === 0, 'arrow upper cutout transparent');
  // Octagon (10..110, 140..240): center painted, corner (12, 142) transparent!
  assert.ok(png.at(60, 190)[3] === 255, 'polygon center painted');
  assert.ok(png.at(12, 142)[3] === 0, 'polygon corner transparent');
  // 6-point star (140..240, 140..240): center & top spike painted, outer corner (145, 145) transparent!
  assert.ok(png.at(190, 190)[3] === 255, 'star center painted');
  assert.ok(png.at(190, 148)[3] === 255, 'star top spike painted');
  assert.ok(png.at(145, 145)[3] === 0, 'star outer corner transparent');

  // 3. Verify SVG export carries <rect rx="30">, <line fill="none">, and 3 <polygon> elements.
  const svgXml = (await exportFile(page, '#exportSvg')).toString('utf8');
  assert.match(svgXml, /<rect[^>]+rx="30"/);
  assert.match(svgXml, /<line[^>]+fill="none"[^>]+x1="0" y1="20" x2="100" y2="20"\/>/);
  assert.equal((svgXml.match(/<polygon /g) || []).length, 3);

  // 4. Reload and confirm shapes stay editable with persisted parameters.
  await page.reload();
  await page.locator('.ef-shell').waitFor();
  await page.getByRole('button', { name: 'Select Star', exact: true }).click();
  assert.equal(await page.locator('[data-editor-property="shape"]').inputValue(), 'star');
  assert.equal(await page.locator('[data-editor-property="starPoints"]').inputValue(), '6');
  assert.equal(await page.locator('[data-editor-property="innerRadius"]').inputValue(), '35');

  // Single-step Undo/Redo on Star points edit.
  await setNumberProp(page, 'starPoints', 9);
  assert.equal(await page.locator('[data-editor-property="starPoints"]').inputValue(), '9');
  await page.locator('#undo').click();
  assert.equal(await page.locator('[data-editor-property="starPoints"]').inputValue(), '6');
  await page.locator('#redo').click();
  assert.equal(await page.locator('[data-editor-property="starPoints"]').inputValue(), '9');
  rev = await waitSavedAfter(page, rev);

  // 5. Concierge apply-edits adds a gold star at (280, 140, 100x100) and renders cleanly after reload!
  const current = fixture.state.projects.get(record.id);
  const res = await fetch(`${fixture.origin}/api/create/projects/${record.id}/operations`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      baseRevision: current.revision,
      operations: [{
        type: 'add',
        layer: { id: 'agent-star', type: 'rect', name: 'Gold star', shape: 'star', starPoints: 5, innerRadius: 0.45, x: 280, y: 140, w: 100, h: 100, fill: '#f59e0b' },
      }],
    }),
  });
  assert.equal(res.status, 201);
  await page.reload();
  await page.locator('.ef-shell').waitFor();
  const afterAgentPng = await decodePng(await exportFile(page, '#exportPng'));
  const gold = afterAgentPng.at(330, 190);
  assert.ok(gold[0] > 235 && gold[1] > 145 && gold[1] < 170 && gold[2] < 25 && gold[3] === 255, `gold star pixel: [${gold.join(',')}]`);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, `desktop 1440x900 horizontal overflow: ${overflow}px`);
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(consoleErrors, []);
});

test('phone 412x915: Insert ready-made Star from Add sheet and edit Points/Inner radius with zero horizontal overflow', async t => {
  const fixture = await startEditorFixture({ extend: withShapeRoutes });
  const record = fixture.seed({ version: 1, name: 'Phone shapes', width: 320, height: 240, background: '#ffffff', images: {}, layers: [] });
  const context = await browser.newContext({ viewport: { width: 412, height: 915 } });
  t.after(async () => { await context.close(); await fixture.close(); });
  await routePlatformPicker(context);
  const page = await context.newPage(), pageErrors = [], consoleErrors = [];
  page.on('pageerror', err => pageErrors.push(err.message));
  page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });

  await page.goto(`${fixture.origin}/api/create/editor?project=${record.id}`);
  await page.locator('.ef-shell').waitFor();
  await page.locator('#saveStatus').filter({ hasText: 'Saved · revision 1' }).waitFor();

  await page.locator('#addPrimary').click();
  await page.locator('#addStar').click();
  await page.locator('.ef-tools').getByRole('button', { name: 'Properties', exact: true }).click();
  await page.locator('[data-editor-property="starPoints"]').waitFor({ state: 'visible' });
  await setNumberProp(page, 'starPoints', 8);
  await setNumberProp(page, 'innerRadius', 30);
  await waitSavedAfter(page, 1);

  const saved = fixture.state.projects.get(record.id).document.layers[0];
  assert.equal(saved.shape, 'star');
  assert.equal(saved.starPoints, 8);
  assert.equal(saved.innerRadius, 0.3);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, `phone 412x915 horizontal overflow: ${overflow}px`);
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(consoleErrors, []);
});
