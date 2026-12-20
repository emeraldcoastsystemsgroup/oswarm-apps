import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, startEditorFixture } from './create-editor-fixture.mjs';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const coreRoot = resolve(process.env.OSHAL_CORE_ROOT || resolve(packageRoot, '../../oshal'));
const platformRoot = resolve(process.env.OSHAL_PLATFORM_ROOT || resolve(packageRoot, '../../oshal-kernel/platform'));
const sharp = createRequire(resolve(coreRoot, 'package.json'))('sharp');

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

function withAuxRoutes(app) {
  app.get('/favicon.ico', (_req, res) => res.sendStatus(204));
  app.get('/api/create/brand-kit', (_req, res) => res.json({ kit: null, permissions: { read: true, write: false } }));
}

async function routePlatformPicker(context) {
  const pickerJs = await readFile(resolve(platformRoot, 'src/pages/cockpit/js/components/artifact-picker.js'), 'utf8').catch(() => '');
  const pickerCss = await readFile(resolve(platformRoot, 'src/pages/cockpit/js/components/artifact-picker.css'), 'utf8').catch(() => '');
  await context.route('**/api/artifacts/picker.js', route => route.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', body: pickerJs }));
  await context.route('**/api/artifacts/picker.css', route => route.fulfill({ status: 200, contentType: 'text/css; charset=utf-8', body: pickerCss }));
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

async function readEditorGuides(page) {
  return page.evaluate(async () => {
    const { state } = await import('/api/create/editor/editor-state.mjs');
    return {
      rulers: state.rulers,
      smartGuides: state.smartGuides,
      guides: { x: [...state.guides.x], y: [...state.guides.y] },
      layers: state.project.layers.map(({ id, x, y, w, h }) => ({ id, x, y, w, h })),
    };
  });
}

async function dragMouse(page, from, to) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
}

test('desktop 1440x900: drag guides from rulers, snap layers to guides and sibling edges, and keep guides out of PNG/SVG exports', async t => {
  const fixture = await startEditorFixture({ extend: withAuxRoutes });
  const record = fixture.seed({
    version: 1, name: 'Guides proof', width: 400, height: 300, background: '#ffffff', images: {},
    layers: [
      { id: 'box-a', type: 'rect', name: 'Box A', x: 20, y: 30, w: 80, h: 60, fill: '#2563eb' },
      { id: 'box-b', type: 'rect', name: 'Box B', x: 240, y: 180, w: 80, h: 60, fill: '#ef4444' },
    ],
  });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  t.after(async () => { await context.close(); await fixture.close(); });
  await routePlatformPicker(context);
  const page = await context.newPage(), pageErrors = [], consoleErrors = [];
  page.on('pageerror', err => pageErrors.push(err.message));
  page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });

  await page.goto(`${fixture.origin}/api/create/editor?project=${record.id}`);
  await page.locator('.ef-shell').waitFor();
  await page.locator('#saveStatus').filter({ hasText: 'Saved · revision 1' }).waitFor();

  // 1. Toggle rulers on and verify both rulers align with the artboard.
  await page.locator('#toggleRulers').click();
  await page.locator('#rulerX').waitFor({ state: 'visible' });
  await page.locator('#rulerY').waitFor({ state: 'visible' });
  const rects = await page.evaluate(() => ({
    art: document.getElementById('artboard').getBoundingClientRect().toJSON(),
    rx: document.getElementById('rulerX').getBoundingClientRect().toJSON(),
    ry: document.getElementById('rulerY').getBoundingClientRect().toJSON(),
  }));
  assert.ok(Math.abs(rects.rx.width - rects.art.width) <= 2, 'horizontal ruler spans artboard width');
  assert.ok(Math.abs(rects.ry.height - rects.art.height) <= 2, 'vertical ruler spans artboard height');
  const scale = rects.art.width / 400;

  // 2. Drag a vertical guide from #rulerY onto canvas x = 160 and a horizontal guide from #rulerX onto canvas y = 110.
  await dragMouse(page,
    { x: rects.ry.x + rects.ry.width / 2, y: rects.ry.y + 40 },
    { x: rects.art.x + 160 * scale, y: rects.art.y + 80 * scale });
  await dragMouse(page,
    { x: rects.rx.x + 60, y: rects.rx.y + rects.rx.height / 2 },
    { x: rects.art.x + 120 * scale, y: rects.art.y + 110 * scale });

  const afterDrag = await readEditorGuides(page);
  assert.equal(afterDrag.guides.x.length, 1, 'vertical guide dragged from left ruler');
  assert.equal(afterDrag.guides.y.length, 1, 'horizontal guide dragged from top ruler');
  const guideX = afterDrag.guides.x[0], guideY = afterDrag.guides.y[0];
  assert.ok(Math.abs(guideX - 160) <= 2, `vertical guide near 160: got ${guideX}`);
  assert.ok(Math.abs(guideY - 110) <= 2, `horizontal guide near 110: got ${guideY}`);

  // 3. Drag Box B (currently at 240, 180; center 280, 210) so its top-left lands 3 px off (guideX, guideY) -> snaps EXACTLY to user guides!
  const bStart = { x: rects.art.x + 280 * scale, y: rects.art.y + 210 * scale };
  const bToGuides = { x: rects.art.x + (guideX + 40 + 3) * scale, y: rects.art.y + (guideY + 30 + 3) * scale };
  await dragMouse(page, bStart, bToGuides);

  const snappedToGuides = (await readEditorGuides(page)).layers.find(l => l.id === 'box-b');
  assert.equal(snappedToGuides.x, guideX, 'Box B left edge snapped exactly to vertical user guide');
  assert.equal(snappedToGuides.y, guideY, 'Box B top edge snapped exactly to horizontal user guide');

  // 4. Drag Box B near Box A's right edge (x = 100) and top edge (y = 30), offset by +3 px -> snaps EXACTLY via smart guides!
  const bFromGuides = { x: rects.art.x + (guideX + 40) * scale, y: rects.art.y + (guideY + 30) * scale };
  const bToSibling = { x: rects.art.x + (100 + 40 + 3) * scale, y: rects.art.y + (30 + 30 + 3) * scale };
  await dragMouse(page, bFromGuides, bToSibling);

  const snappedToSibling = (await readEditorGuides(page)).layers.find(l => l.id === 'box-b');
  assert.equal(snappedToSibling.x, 100, 'Box B left edge snapped to Box A right edge (100)');
  assert.equal(snappedToSibling.y, 30, 'Box B top edge snapped to Box A top edge (30)');

  // 5. Export PNG and SVG with guides STILL visible on screen -> verify ZERO guide pixels/markup enter exports!
  const png = await decodePng(await exportFile(page, '#exportPng'));
  assert.deepEqual(png.at(guideX, 260), [255, 255, 255, 255], 'vertical user guide absent from exported PNG');
  assert.deepEqual(png.at(360, guideY), [255, 255, 255, 255], 'horizontal user guide absent from exported PNG');
  // Also confirm Box B actually rendered at its snapped location (140, 60) in red!
  const red = png.at(140, 60);
  assert.ok(red[0] > 220 && red[1] < 90 && red[2] < 90 && red[3] === 255, `Box B painted at snapped coords: [${red.join(',')}]`);

  const svg = (await exportFile(page, '#exportSvg')).toString('utf8');
  assert.doesNotMatch(svg, /#06b6d4|#ec4899|#0891b2/i, 'no guide colors in exported SVG');
  assert.doesNotMatch(svg, /<line\b/i, 'no guide lines in exported SVG');

  // 6. Clear guides cleanly from Arrange menu.
  await page.locator('#layerArrange > summary').click();
  await page.locator('#clearGuides').click();
  const cleared = await readEditorGuides(page);
  assert.deepEqual(cleared.guides, { x: [], y: [] });
  assert.equal(await page.locator('#clearGuides').isDisabled(), true);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, `desktop 1440x900 horizontal overflow: ${overflow}px`);
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(consoleErrors, []);
});

test('phone 412x915: toggle rulers and add/clear guides from Arrange menu with zero horizontal overflow', async t => {
  const fixture = await startEditorFixture({ extend: withAuxRoutes });
  const record = fixture.seed({
    version: 1, name: 'Phone guides', width: 320, height: 240, background: '#ffffff', images: {},
    layers: [{ id: 'box-a', type: 'rect', name: 'Box A', x: 20, y: 20, w: 80, h: 60, fill: '#2563eb' }],
  });
  const context = await browser.newContext({ viewport: { width: 412, height: 915 } });
  t.after(async () => { await context.close(); await fixture.close(); });
  await routePlatformPicker(context);
  const page = await context.newPage(), pageErrors = [], consoleErrors = [];
  page.on('pageerror', err => pageErrors.push(err.message));
  page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });

  await page.goto(`${fixture.origin}/api/create/editor?project=${record.id}`);
  await page.locator('.ef-shell').waitFor();
  await page.locator('#saveStatus').filter({ hasText: 'Saved · revision 1' }).waitFor();

  // Toggle rulers on phone and verify no overflow.
  await page.locator('#toggleRulers').click();
  await page.locator('#rulerX').waitFor({ state: 'visible' });
  await page.locator('#rulerY').waitFor({ state: 'visible' });
  let overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, `phone 412x915 overflow with rulers open: ${overflow}px`);

  // Add and clear a guide via the Layers -> Arrange menu on phone.
  await page.locator('.ef-tools').getByRole('button', { name: 'Layers', exact: true }).click();
  await page.locator('#layerArrange > summary').click();
  await page.locator('#guideAxis').selectOption('x');
  await page.locator('#guidePos').fill('120');
  await page.locator('#addGuide').click();

  const added = await readEditorGuides(page);
  assert.deepEqual(added.guides.x, [120]);
  assert.equal(await page.locator('#clearGuides').isDisabled(), false);

  await page.locator('#clearGuides').click();
  assert.deepEqual((await readEditorGuides(page)).guides, { x: [], y: [] });

  overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, `phone 412x915 horizontal overflow: ${overflow}px`);
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(consoleErrors, []);
});
