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

async function exportPng(page) {
  await page.locator('#exportMenu > summary').click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#exportPng').click()]);
  const bytes = await readFile(await download.path());
  const { data, info } = await sharp(bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return {
    at: (x, y) => { const o = (y * info.width + x) * 4; return [data[o], data[o + 1], data[o + 2], data[o + 3]]; },
  };
}

async function readState(page) {
  return page.evaluate(async () => {
    const mod = await import('/api/create/editor/editor-state.mjs');
    return {
      selectedIds: mod.activeSelectionIds(),
      layers: mod.state.project.layers.map(({ id, x, y, w, h }) => ({ id, x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) })),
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

test('desktop 1440x900: Shift-click and drag marquee select three layers; one drag moves all three as one undo step; corner resize and PNG export match', async t => {
  const fixture = await startEditorFixture({ extend: withAuxRoutes });
  const record = fixture.seed({
    version: 1, name: 'Multi-select proof', width: 500, height: 400, background: '#ffffff', images: {},
    layers: [
      { id: 'box-1', type: 'rect', name: 'Red', x: 40, y: 40, w: 60, h: 60, fill: '#ef4444' },
      { id: 'box-2', type: 'rect', name: 'Blue', x: 140, y: 80, w: 60, h: 60, fill: '#2563eb' },
      { id: 'box-3', type: 'rect', name: 'Green', x: 240, y: 120, w: 60, h: 60, fill: '#16a34a' },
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

  const art = await page.evaluate(() => document.getElementById('artboard').getBoundingClientRect().toJSON());
  const scale = art.width / 500;
  const pt = (cx, cy) => ({ x: art.x + cx * scale, y: art.y + cy * scale });

  // 1. Shift-click all three layers on canvas -> verifies 3 layers selected.
  await page.mouse.click(pt(70, 70).x, pt(70, 70).y);
  await page.keyboard.down('Shift');
  await page.mouse.click(pt(170, 110).x, pt(170, 110).y);
  await page.mouse.click(pt(270, 150).x, pt(270, 150).y);
  await page.keyboard.up('Shift');

  let cur = await readState(page);
  assert.deepEqual(cur.selectedIds, ['box-1', 'box-2', 'box-3']);
  assert.match(await page.locator('#selectionHint').textContent(), /3 layers selected/);

  // One drag on Box 2 moves ALL THREE together by (+80, +60), and ONE Undo moves ALL THREE back!
  await dragMouse(page, pt(170, 110), pt(250, 170));
  cur = await readState(page);
  for (const [id, ex, ey] of [['box-1', 120, 100], ['box-2', 220, 140], ['box-3', 320, 180]]) {
    const l = cur.layers.find(x => x.id === id);
    assert.ok(Math.abs(l.x - ex) <= 2 && Math.abs(l.y - ey) <= 2, `${id} moved to (${l.x},${l.y}), expected (${ex},${ey})`);
  }

  await page.locator('#undo').click();
  cur = await readState(page);
  assert.deepEqual(cur.layers.map(({ id, x, y }) => ({ id, x, y })), [
    { id: 'box-1', x: 40, y: 40 }, { id: 'box-2', x: 140, y: 80 }, { id: 'box-3', x: 240, y: 120 },
  ], 'ONE Undo restored all three layers together');

  // 2. Deselect on empty canvas, then drag a marquee selection box across all three layers!
  await page.mouse.click(pt(460, 360).x, pt(460, 360).y);
  assert.deepEqual((await readState(page)).selectedIds, []);

  await dragMouse(page, pt(10, 10), pt(330, 210));
  assert.deepEqual((await readState(page)).selectedIds, ['box-1', 'box-2', 'box-3'], 'marquee selected all three layers');

  // Drag all three together by (+100, +100) and verify exported PNG pixels!
  await dragMouse(page, pt(70, 70), pt(170, 170));
  const png = await exportPng(page);
  const red = png.at(170, 170), blue = png.at(270, 210), green = png.at(370, 250), oldSpot = png.at(60, 60);
  assert.ok(red[0] > 220 && red[1] < 90 && red[2] < 90, `Red moved to (170,170): [${red.join(',')}]`);
  assert.ok(blue[2] > 210 && blue[0] < 80, `Blue moved to (270,210): [${blue.join(',')}]`);
  assert.ok(green[1] > 140 && green[0] < 60, `Green moved to (370,250): [${green.join(',')}]`);
  assert.deepEqual(oldSpot, [255, 255, 255, 255], 'old spot clean white with zero marquee pixels');

  // 3. Keyboard Shift+ArrowRight nudges all three by +10 px as one undo step!
  const beforeNudge = (await readState(page)).layers.map(l => l.x);
  await page.locator('#artboard').focus();
  await page.keyboard.press('Shift+ArrowRight');
  const afterNudge = (await readState(page)).layers.map(l => l.x);
  assert.deepEqual(afterNudge, beforeNudge.map(x => x + 10));
  await page.locator('#undo').click();
  assert.deepEqual((await readState(page)).layers.map(l => l.x), beforeNudge);

  // 4. Drag bottom-right corner handle of combined bounding box -> resizes all three proportionally as ONE undo step!
  const beforeResize = (await readState(page)).layers;
  const maxX = Math.max(...beforeResize.map(l => l.x + l.w));
  const maxY = Math.max(...beforeResize.map(l => l.y + l.h));
  await dragMouse(page, pt(maxX, maxY), pt(maxX + 65, maxY + 35));
  const afterResize = (await readState(page)).layers;
  assert.ok(afterResize.every((l, i) => l.w > beforeResize[i].w + 5 && l.h > beforeResize[i].h + 5), 'all three resized proportionally together');
  await page.locator('#undo').click();
  assert.deepEqual((await readState(page)).layers, beforeResize, 'ONE Undo restored all three resized layers');

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, `desktop 1440x900 horizontal overflow: ${overflow}px`);
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(consoleErrors, []);
});

test('phone 412x915: select multiple layers via Layers checkboxes, nudge together, and undo in one step with zero overflow', async t => {
  const fixture = await startEditorFixture({ extend: withAuxRoutes });
  const record = fixture.seed({
    version: 1, name: 'Phone multi-select', width: 320, height: 240, background: '#ffffff', images: {},
    layers: [
      { id: 'box-1', type: 'rect', name: 'Red', x: 20, y: 20, w: 50, h: 50, fill: '#ef4444' },
      { id: 'box-2', type: 'rect', name: 'Blue', x: 90, y: 60, w: 50, h: 50, fill: '#2563eb' },
      { id: 'box-3', type: 'rect', name: 'Green', x: 160, y: 100, w: 50, h: 50, fill: '#16a34a' },
    ],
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

  await page.locator('.ef-tools').getByRole('button', { name: 'Layers', exact: true }).click();
  await page.getByLabel('Arrange Red').check();
  await page.getByLabel('Arrange Blue').check();
  await page.getByLabel('Arrange Green').check();
  const sel = (await readState(page)).selectedIds;
  assert.equal(sel.length, 3, 'all three layers selected on phone');

  // Close Layers drawer, drag Box 1 on canvas, verify all three move together and Undo restores all three!
  await page.locator('.ef-tools').getByRole('button', { name: 'Layers', exact: true }).click();
  await page.locator('#artboard').waitFor({ state: 'visible' });
  const art = await page.evaluate(() => document.getElementById('artboard').getBoundingClientRect().toJSON());
  const scale = art.width / 320;
  await dragMouse(page,
    { x: art.x + 45 * scale, y: art.y + 45 * scale },
    { x: art.x + 85 * scale, y: art.y + 75 * scale });

  const moved = (await readState(page)).layers;
  // Dragging near canvas center (160, 120) snaps the 190x130 combined box cleanly to exact canvas center: box-1=(65,55)!
  for (const [id, ex, ey] of [['box-1', 65, 55], ['box-2', 135, 95], ['box-3', 205, 135]]) {
    const l = moved.find(x => x.id === id);
    assert.equal(l.x, ex, `phone ${id} x snapped to exact canvas-centered ${ex}`);
    assert.equal(l.y, ey, `phone ${id} y snapped to exact canvas-centered ${ey}`);
  }
  await page.locator('#undo').click();
  assert.deepEqual((await readState(page)).layers.map(l => [l.x, l.y]), [[20, 20], [90, 60], [160, 100]]);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, `phone 412x915 horizontal overflow: ${overflow}px`);
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(consoleErrors, []);
});
