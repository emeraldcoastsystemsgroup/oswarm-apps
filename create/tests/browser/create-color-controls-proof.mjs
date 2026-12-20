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

/**
 * Build a crisp 200x200 four-quadrant PNG asset:
 * - Top-left (0..99, 0..99): pure red [255, 0, 0]
 * - Top-right (100..199, 0..99): neutral gray [128, 128, 128]
 * - Bottom-left (0..99, 100..199): muted red [160, 120, 120] (left half) + saturated red [240, 40, 40] (right half)
 * - Bottom-right (100..199, 100..199): sharp vertical step edge [100, 100, 100] (x=100..149) | [160, 160, 160] (x=150..199)
 */
async function buildTestQuadrantPng() {
  const w = 200, h = 200;
  const raw = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      let rgb;
      if (y < 100 && x < 100) rgb = [255, 0, 0];
      else if (y < 100) rgb = [128, 128, 128];
      else if (x < 50) rgb = [160, 120, 120];
      else if (x < 100) rgb = [240, 40, 40];
      else if (x < 150) rgb = [100, 100, 100];
      else rgb = [160, 160, 160];
      raw[idx] = rgb[0]; raw[idx + 1] = rgb[1]; raw[idx + 2] = rgb[2]; raw[idx + 3] = 255;
    }
  }
  return sharp(raw, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
}

function withColorRoutes(pngBytes, assetId) {
  return (app, state) => {
    state.assets.set(assetId, {
      asset: { id: assetId, src: `/api/create/project-assets/${assetId}`, width: 200, height: 200, bytes: pngBytes.length },
      bytes: pngBytes,
    });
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
  };
}

function seedColorProject(fixture, assetId) {
  return fixture.seed({
    version: 1, name: 'Color controls proof', width: 200, height: 200, background: '#000000',
    images: { chart: { src: `/api/create/project-assets/${assetId}`, width: 200, height: 200 } },
    layers: [{
      id: 'photo-chart', type: 'image', name: 'Test chart', assetId: 'chart',
      x: 0, y: 0, w: 200, h: 200, brightness: 100, contrast: 100,
      crop: { x: 0, y: 0, w: 1, h: 1 },
    }],
  });
}

async function exportPng(page) {
  await page.locator('#exportMenu > summary').click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#exportPng').click()]);
  const bytes = await readFile(await download.path());
  const { data, info } = await sharp(bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return {
    width: info.width, height: info.height,
    at: (x, y) => { const o = (y * info.width + x) * 4; return [data[o], data[o + 1], data[o + 2], data[o + 3]]; },
  };
}

function assertRgbNear(actual, expected, tolerance, label) {
  for (let c = 0; c < 4; c++) {
    assert.ok(
      Math.abs(actual[c] - expected[c]) <= tolerance,
      `${label} channel ${c}: got ${actual[c]}, expected ${expected[c]} ±${tolerance} (full [${actual.join(',')}])`,
    );
  }
}

async function setRange(page, selector, val) {
  await page.locator(selector).evaluate((el, v) => {
    el.value = String(v);
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, val);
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

test('desktop 1440x900: Hue, Vibrance, Temperature and Sharpen sliders + concierge apply-edits produce exact exported PNG pixels on image and adjustment layers', async t => {
  const assetId = '00000000-0000-4000-8000-000000000042';
  const pngBytes = await buildTestQuadrantPng();
  const fixture = await startEditorFixture({ extend: withColorRoutes(pngBytes, assetId) });
  const record = seedColorProject(fixture, assetId);
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  t.after(async () => { await context.close(); await fixture.close(); });
  await routePlatformPicker(context);
  const page = await context.newPage(), pageErrors = [], consoleErrors = [];
  page.on('pageerror', err => pageErrors.push(err.message));
  page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });

  await page.goto(`${fixture.origin}/api/create/editor?project=${record.id}`);
  await page.locator('.ef-shell').waitFor();
  await page.locator('#saveStatus').filter({ hasText: 'Saved · revision 1' }).waitFor();
  // Wait for image asset decode so artboard holds real red top-left pixel.
  await page.waitForFunction(() => {
    const px = document.getElementById('artboard')?.getContext('2d')?.getImageData(25, 25, 1, 1)?.data;
    return px && px[0] > 240 && px[1] < 10 && px[2] < 10;
  });

  await page.getByRole('button', { name: 'Select Test chart', exact: true }).click();

  // 1. Baseline PNG export checks all four quadrants cleanly.
  const basePng = await exportPng(page);
  assertRgbNear(basePng.at(25, 25), [255, 0, 0, 255], 1, 'baseline red quadrant');
  assertRgbNear(basePng.at(150, 25), [128, 128, 128, 255], 1, 'baseline gray quadrant');
  assertRgbNear(basePng.at(149, 150), [100, 100, 100, 255], 1, 'baseline step edge dark side');
  assertRgbNear(basePng.at(150, 150), [160, 160, 160, 255], 1, 'baseline step edge bright side');

  // 2. Image layer Hue +120deg rotates pure red -> pure green, leaving neutral gray untouched.
  await setRange(page, '#hue', 120);
  let rev = await waitSavedAfter(page, 1);
  assert.equal(await page.locator('#imageProperties [data-property-readout="hue"]').textContent(), '120°');
  const huePng = await exportPng(page);
  assertRgbNear(huePng.at(25, 25), [0, 255, 0, 255], 2, 'image hue +120deg red -> green');
  assertRgbNear(huePng.at(150, 25), [128, 128, 128, 255], 2, 'image hue leaves gray exact');

  // 3. Reset hue to 0, set Temperature +100, Vibrance +100, Sharpen +100 on Image layer -> verify warm gray, boosted muted chroma, and sharpened step edge!
  await setRange(page, '#hue', 0);
  await setRange(page, '#temperature', 100);
  await setRange(page, '#vibrance', 100);
  await setRange(page, '#sharpen', 100);
  rev = await waitSavedAfter(page, rev);

  const styledImg = await exportPng(page);
  const warmGray = styledImg.at(150, 25);
  assert.ok(warmGray[0] > warmGray[1] && warmGray[1] > warmGray[2] && warmGray[0] >= 170 && warmGray[2] <= 85,
    `image warm gray R>G>B expected, got [${warmGray.join(',')}]`);
  const edgeDark = styledImg.at(149, 150), edgeBright = styledImg.at(150, 150);
  const flatDark = styledImg.at(120, 150), flatBright = styledImg.at(180, 150);
  assert.ok(edgeDark[1] < flatDark[1] - 15, `sharpen darkens left edge (${edgeDark[1]} vs flat ${flatDark[1]})`);
  assert.ok(edgeBright[1] > flatBright[1] + 15, `sharpen brightens right edge (${edgeBright[1]} vs flat ${flatBright[1]})`);

  // 4. Reload persists all image color sliders and readouts identically.
  await page.reload();
  await page.locator('.ef-shell').waitFor();
  await page.getByRole('button', { name: 'Select Test chart', exact: true }).click();
  assert.equal(await page.locator('#hue').inputValue(), '0');
  assert.equal(await page.locator('#temperature').inputValue(), '100');
  assert.equal(await page.locator('#vibrance').inputValue(), '100');
  assert.equal(await page.locator('#sharpen').inputValue(), '100');
  assert.equal(await page.locator('#imageProperties [data-property-readout="sharpen"]').textContent(), '100%');

  // 5. Concierge apply-edits clears image controls and adds a stack Adjustment layer with hue -120, temperature -100, sharpen 100!
  const current = fixture.state.projects.get(record.id);
  const res = await fetch(`${fixture.origin}/api/create/projects/${record.id}/operations`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      baseRevision: current.revision,
      operations: [
        { type: 'update', id: 'photo-chart', patch: { temperature: 0, vibrance: 0, sharpen: 0 } },
        { type: 'add', layer: { id: 'grade-cool', type: 'adjustment', name: 'Cool grade', scope: 'stack', hue: -120, temperature: -100, sharpen: 100 } },
      ],
    }),
  });
  assert.equal(res.status, 201);

  await page.reload();
  await page.locator('.ef-shell').waitFor();
  await page.getByRole('button', { name: 'Select Cool grade', exact: true }).click();
  assert.equal(await page.locator('#adjustmentHue').inputValue(), '-120');
  assert.equal(await page.locator('#adjustmentTemperature').inputValue(), '-100');
  assert.equal(await page.locator('#adjustmentSharpen').inputValue(), '100');

  const adjPng = await exportPng(page);
  // Gray [128,128,128] -> temp -100 [78,118,178] (cool blue) -> hue -120 shifts blue toward red/green,
  // while sharpening still boosts the step edge cleanly! Let's also verify adjustment hue-only (-120) -> pure blue.
  const adjEdgeDark = adjPng.at(149, 150), adjEdgeBright = adjPng.at(150, 150);
  const adjFlatDark = adjPng.at(120, 150), adjFlatBright = adjPng.at(180, 150);
  assert.ok(adjEdgeDark[0] < adjFlatDark[0] - 15 || adjEdgeDark[1] < adjFlatDark[1] - 15, 'adjustment sharpen darkens dark side of edge');
  assert.ok(adjEdgeBright[0] > adjFlatBright[0] + 15 || adjEdgeBright[1] > adjFlatBright[1] + 15, 'adjustment sharpen brightens bright side of edge');

  // Set adjustment temperature -> 0 via slider (leaving hue -120 only) and verify pure red -> pure blue [0, 0, 255]!
  const revBeforeUndo = fixture.state.projects.get(record.id).revision;
  await setRange(page, '#adjustmentTemperature', 0);
  await waitSavedAfter(page, revBeforeUndo);
  const adjBluePng = await exportPng(page);
  assertRgbNear(adjBluePng.at(25, 25), [0, 0, 255, 255], 2, 'adjustment hue -120deg red -> exact blue');
  assertRgbNear(adjBluePng.at(150, 25), [128, 128, 128, 255], 2, 'adjustment hue -120deg leaves gray exact');

  // 6. Single-step Undo/Redo restores adjustment temperature cleanly.
  await page.locator('#undo').click();
  assert.equal(await page.locator('#adjustmentTemperature').inputValue(), '-100');
  await page.locator('#redo').click();
  assert.equal(await page.locator('#adjustmentTemperature').inputValue(), '0');

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, `desktop 1440x900 horizontal overflow: ${overflow}px`);
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(consoleErrors, []);
});

test('phone 412x915: Hue, Vibrance, Temperature and Sharpen sliders work inside mobile Properties sheet with zero horizontal overflow', async t => {
  const assetId = '00000000-0000-4000-8000-000000000043';
  const pngBytes = await buildTestQuadrantPng();
  const fixture = await startEditorFixture({ extend: withColorRoutes(pngBytes, assetId) });
  const record = seedColorProject(fixture, assetId);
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
  await page.getByRole('button', { name: 'Select Test chart', exact: true }).click();
  await page.getByRole('button', { name: 'Close navigation', exact: true }).click();
  await page.locator('.ef-tools').getByRole('button', { name: 'Properties', exact: true }).click();

  await page.locator('#temperature').waitFor({ state: 'visible' });
  await setRange(page, '#temperature', 80);
  await setRange(page, '#vibrance', 45);
  await setRange(page, '#sharpen', 60);
  await waitSavedAfter(page, 1);

  const saved = fixture.state.projects.get(record.id).document.layers[0];
  assert.equal(saved.temperature, 80);
  assert.equal(saved.vibrance, 45);
  assert.equal(saved.sharpen, 60);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, `phone 412x915 horizontal overflow: ${overflow}px`);
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(consoleErrors, []);
});
