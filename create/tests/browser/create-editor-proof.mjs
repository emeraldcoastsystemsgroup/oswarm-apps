/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Exercise the actual layered editor UI, durable revision contract, downloads, refusal states and responsive themes with synthetic data only.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Hold actual portable-file reads to verify draft protection and control recovery after malformed imports.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Verify friendly nonJSON and20-second timeout errors, unchanged drafts and successful explicit retry over real HTTP.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | Prove actual Daylight and Midnight disclosures remain opaque over a changing raster underlay.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | Drive the image filter look and sliders in the real editor: one undoable edit, neutral sliders for an unfiltered layer, saved/reopened values and an exported PNG that matches the canvas.
 * 6 | maintainer@emeraldcoastsystemsgroup.com | Drive real mask controls through save, reopen, undo and source-preserving removal.
 * 7 | maintainer@emeraldcoastsystemsgroup.com | Prove brush masks, mask combination and editable adjustment persistence with actual rendered pixels and UI gestures.
 * 8 | maintainer@emeraldcoastsystemsgroup.com | Integrate isolated group layers with bounded nesting, uniform transforms, ancestor locks and source-space region mapping.
 * 9 | maintainer@emeraldcoastsystemsgroup.com | Integrate editable cubic vector paths, bounded worker booleans, arrangement and explicit SVG interchange with existing private project flows.
 * 10 | maintainer@emeraldcoastsystemsgroup.com | UX audit 2026-11-06: reach New, My projects, Save a copy, the name and Save automatically through the document menu, edit layer and canvas values in the one Format inspector (the duplicate form is gone), open Insert with Add on a phone and let automatic saving save where a test no longer presses Save.
 * 11 | maintainer@emeraldcoastsystemsgroup.com | Download the prepared PNG through a real link from the sandboxed cockpit editor.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createProject, applyOperation } from '../../tools/editor/model.mjs';
import { chromium, startEditorFixture, syntheticImage, inMenu, rename, manualSaving, field } from './create-editor-fixture.mjs';
let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

async function open(t, options = {}) {
  const fixture = await startEditorFixture(options), context = await browser.newContext({ viewport: { width: options.width ?? 1440, height: options.height ?? 1000 }, acceptDownloads: true });
  const errors = [], external = [], downloads = [];
  t.after(async () => { await context.close(); await fixture.close(); });
  await context.addInitScript(theme => { localStorage.setItem('cockpit-theme', theme); localStorage.setItem('cockpit-application-colors', 'false'); }, options.theme ?? 'workspace');
  await context.route('**/*', route => {
    if (new URL(route.request().url()).origin !== fixture.origin) { external.push(route.request().url()); return route.abort(); } return route.continue();
  });
  const record = options.seed ? fixture.seed(options.seed) : null, page = await context.newPage(); page.setDefaultTimeout(5000);
  page.on('pageerror', error => errors.push(error.message)); page.on('download', download => downloads.push(download));
  const target = new URL('/fixture', fixture.origin);
  if (record) target.searchParams.set('project', record.id);
  if (options.cockpit) target.searchParams.set('cockpit', '1');
  await page.goto(target.href, { waitUntil: 'domcontentloaded', timeout: 15000 });
  const surface = page.frameLocator('#editorFrame');
  await surface.locator('#saveStatus').waitFor();
  if (options.waitReady !== false) await surface.locator('#saveStatus').filter({ hasNotText: /Checking|Loading/ }).waitFor();
  return { page, surface, fixture, errors, external, downloads, record };
}

async function change(surface, selector, value) { await surface.locator(selector).fill(String(value)); await surface.locator(selector).press('Tab'); }
async function noAutosave(value) { await manualSaving(value.surface); }
const press = async (value, id) => (await inMenu(value.surface ?? value, id)).click();
async function saved(value, revision = 1) { await value.surface.locator('#saveStatus').filter({ hasText: `Saved · revision ${revision}` }).waitFor(); }
function clean(value) { assert.deepEqual(value.errors, []); assert.deepEqual(value.external, []); }

async function screenshot(value, name) {
  if (!process.env.CREATE_EDITOR_SCREENSHOT_DIR) return;
  await mkdir(process.env.CREATE_EDITOR_SCREENSHOT_DIR, { recursive: true });
  await value.page.screenshot({ path: resolve(process.env.CREATE_EDITOR_SCREENSHOT_DIR, name + '.png'), fullPage: true });
}

async function download(value, button) {
  await value.surface.locator('#exportMenu summary').click(); const pending = value.page.waitForEvent('download');
  await value.surface.locator(button).click(); const received = await pending, stream = await received.createReadStream(), chunks = [];
  for await (const chunk of stream) chunks.push(chunk); return { name: received.suggestedFilename(), bytes: Buffer.concat(chunks) };
}

async function composition(value) {
  const { surface } = value; await noAutosave(value); await rename(surface, 'Synthetic cover');
  await change(surface, '[data-editor-property="width"]', 320); await change(surface, '[data-editor-property="height"]', 240);
  await surface.locator('#addRectangle').click(); await change(surface, '[data-editor-property="name"]', 'Backdrop');
  await surface.locator('#addText').click(); await change(surface, '[data-editor-property="text"]', 'Synthetic headline');
  await surface.locator('#imageFile').setInputFiles({ name: 'synthetic-red-blue.png', mimeType: 'image/png', buffer: await syntheticImage() });
  await surface.locator('#imageProperties').waitFor(); await surface.locator('#cropX').fill('50'); await surface.locator('#cropW').fill('50'); await surface.locator('#applyCrop').click();
  await surface.locator('#artboard').evaluate(canvas => new Promise((resolve, reject) => {
    const deadline = Date.now() + 3000; const check = () => { const color = canvas.getContext('2d').getImageData(5, 5, 1, 1).data;
      if (color[2] === 255 && color[3] === 255) resolve(); else if (Date.now() > deadline) reject(new Error('Cropped image was not painted')); else requestAnimationFrame(check); }; check();
  }));
}

test('real editor creates shape, text and cropped image layers, saves/reopens them and downloads PNG plus portable JSON', async t => {
  const value = await open(t); await composition(value); await value.surface.locator('#saveProject').click(); await saved(value);
  assert.equal(value.fixture.state.projects.size, 1); assert.equal(value.fixture.state.uploads, 1);
  const record = [...value.fixture.state.projects.values()][0], document = record.document;
  assert.equal(record.title, 'Synthetic cover'); assert.equal(document.width, 320); assert.equal(document.height, 240);
  assert.deepEqual(document.layers.map(layer => layer.type), ['rect', 'text', 'image']); assert.equal(document.layers[1].text, 'Synthetic headline');
  assert.deepEqual(document.layers[2].crop, { x: .5, y: 0, w: .5, h: 1 }); assert.ok(Object.values(document.images)[0].src.startsWith('/api/create/project-assets/'));
  await press(value, '#newProject'); assert.equal(await value.surface.locator('#layerCount').innerText(), '0');
  await press(value, '#openProjects'); await value.surface.locator(`[data-project-id="${record.id}"]`).getByRole('button', { name: 'Open', exact: true }).click(); await saved(value);
  assert.equal(await value.surface.locator('#projectName').inputValue(), 'Synthetic cover'); assert.equal(await value.surface.locator('#layerCount').innerText(), '3');
  const png = await download(value, '#exportPng'); assert.equal(png.name, 'Synthetic cover.png'); assert.deepEqual([...png.bytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  const portable = await download(value, '#exportJson'), decoded = JSON.parse(portable.bytes.toString());
  assert.equal(portable.name, 'Synthetic cover.create.json'); assert.deepEqual(decoded.layers, document.layers); assert.ok(Object.values(decoded.images)[0].src.startsWith('data:image/png;base64,'));
  assert.equal(value.fixture.state.successfulWrites, 1); await screenshot(value, 'desktop-composition-workspace');
  await press(value, '#newProject'); await value.surface.locator('#projectFile').setInputFiles({ name: portable.name, mimeType: 'application/json', buffer: portable.bytes });
  await value.surface.locator('#layerCount').filter({ hasText: '3' }).waitFor(); await value.surface.locator('#saveProject').click(); await saved(value);
  const imported = [...value.fixture.state.projects.values()].at(-1).document;
  assert.deepEqual(imported.layers, document.layers); assert.notEqual(Object.values(imported.images)[0].src, Object.values(document.images)[0].src);
  assert.equal(value.fixture.state.uploads, 2); clean(value);
});

async function slide(surface, selector, value) {
  await surface.locator(selector).evaluate((node, next) => { node.value = String(next); node.dispatchEvent(new Event('change', { bubbles: true })); }, value);
}
const artboardPixel = (surface, x, y) => surface.locator('#artboard').evaluate((canvas, at) => [...canvas.getContext('2d').getImageData(at.x, at.y, 1, 1).data], { x, y });

test('image filter looks and sliders edit the selected image, save, reopen and export the filtered canvas', async t => {
  const value = await open(t); await noAutosave(value); const { surface } = value;
  await surface.locator('#imageFile').setInputFiles({ name: 'synthetic-filter.png', mimeType: 'image/png', buffer: await syntheticImage() });
  await surface.locator('#imageProperties').waitFor(); const filtered = await surface.locator('[data-editor-property="name"]').inputValue();
  await surface.locator('#artboard').evaluate(canvas => new Promise((resolve, reject) => { const deadline = Date.now() + 3000;
    const check = () => { if (canvas.getContext('2d').getImageData(5, 5, 1, 1).data[3] === 255) resolve(); else if (Date.now() > deadline) reject(new Error('image not painted')); else requestAnimationFrame(check); }; check(); }));
  const at = { x: Math.round(Number(await surface.locator('[data-editor-property="x"]').inputValue()) + 5), y: Math.round(Number(await surface.locator('[data-editor-property="y"]').inputValue()) + 5) };
  const original = await artboardPixel(surface, at.x, at.y);
  await surface.locator('#filterLook').selectOption('mono');
  assert.equal(await surface.locator('#grayscale').inputValue(), '100'); assert.equal(await surface.locator('#filterLook').inputValue(), '');
  const gray = await artboardPixel(surface, at.x, at.y); assert.ok(Math.abs(gray[0] - gray[1]) <= 1 && gray[0] < 200, String(gray));
  await surface.locator('#undo').click(); assert.equal(await surface.locator('#grayscale').inputValue(), '0'); assert.deepEqual(await artboardPixel(surface, at.x, at.y), original);
  await surface.locator('#redo').click(); await slide(surface, '#sepia', 50); await slide(surface, '#blur', 1.5);
  await surface.locator('#imageFile').setInputFiles({ name: 'synthetic-plain.png', mimeType: 'image/png', buffer: await syntheticImage() });
  await surface.locator('#layerCount').filter({ hasText: '2' }).waitFor();
  for (const [id, neutral] of [['#grayscale', '0'], ['#sepia', '0'], ['#blur', '0'], ['#saturation', '100']]) assert.equal(await surface.locator(id).inputValue(), neutral, id);
  await surface.locator('#saveProject').click(); await saved(value);
  const record = [...value.fixture.state.projects.values()][0], [first, second] = record.document.layers;
  assert.deepEqual({ grayscale: first.grayscale, sepia: first.sepia, blur: first.blur, saturation: first.saturation }, { grayscale: 100, sepia: 50, blur: 1.5, saturation: undefined });
  assert.equal(['grayscale', 'sepia', 'blur', 'saturation'].some(key => Object.hasOwn(second, key)), false);
  await press(surface, '#newProject'); await press(surface, '#openProjects');
  await surface.locator(`[data-project-id="${record.id}"]`).getByRole('button', { name: 'Open', exact: true }).click(); await saved(value);
  await surface.getByRole('button', { name: `Select ${filtered}`, exact: true }).click();
  assert.equal(await surface.locator('#grayscale').inputValue(), '100'); assert.equal(await surface.locator('#sepia').inputValue(), '50'); assert.equal(await surface.locator('#blur').inputValue(), '1.5');
  const png = await download(value, '#exportPng'), exported = await surface.locator('#artboard').evaluate(async (canvas, bytes) => {
    const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' })), output = document.createElement('canvas');
    output.width = bitmap.width; output.height = bitmap.height; const ctx = output.getContext('2d'); ctx.drawImage(bitmap, 0, 0);
    const a = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data, b = ctx.getImageData(0, 0, output.width, output.height).data;
    let differing = 0; for (let index = 0; index < a.length; index++) if (Math.abs(a[index] - b[index]) > 1) differing++; return { differing, same: a.length === b.length };
  }, [...png.bytes]);
  assert.deepEqual(exported, { differing: 0, same: true }); clean(value);
});

test('real pointer movement and undo/redo commit one completed gesture and retain keyboard edits', async t => {
  const value = await open(t); await noAutosave(value); const { surface, page } = value;
  await surface.locator('#addRectangle').click(); const beforeX = Number(await surface.locator('[data-editor-property="x"]').inputValue());
  const box = await surface.locator('#artboard').boundingBox(), x = box.x + box.width * .4, y = box.y + box.height * .325;
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 30, y + 20, { steps: 5 }); await page.mouse.up();
  assert.ok(Number(await surface.locator('[data-editor-property="x"]').inputValue()) > beforeX);
  await surface.locator('#undo').click(); assert.equal(Number(await surface.locator('[data-editor-property="x"]').inputValue()), beforeX);
  await surface.locator('#redo').click(); const moved = Number(await surface.locator('[data-editor-property="x"]').inputValue()); assert.ok(moved > beforeX);
  await surface.locator('#artboard').focus(); await surface.locator('#artboard').press('Shift+ArrowRight');
  assert.equal(Number(await surface.locator('[data-editor-property="x"]').inputValue()), moved + 10); clean(value);
});

test('a stale save preserves the draft, pauses overwrite attempts and saves an explicit copy', async t => {
  const value = await open(t); await noAutosave(value); await value.surface.locator('#addRectangle').click();
  await value.surface.locator('#saveProject').click(); await saved(value); const original = [...value.fixture.state.projects.values()][0];
  await rename(value.surface, 'My preserved conflict draft'); value.fixture.state.staleOnce = true;
  await value.surface.locator('#saveProject').click(); await value.surface.locator('#editorError').filter({ hasText: /newer revision/ }).waitFor();
  assert.equal(await value.surface.locator('#projectName').inputValue(), 'My preserved conflict draft'); assert.equal(await value.surface.locator('#saveProject').isDisabled(), true);
  assert.equal(value.fixture.state.projects.get(original.id).title, original.title); assert.equal(value.fixture.state.successfulWrites, 1);
  await press(value, '#saveCopy'); await saved(value); assert.equal(value.fixture.state.projects.size, 2);
  assert.ok([...value.fixture.state.projects.values()].some(row => row.title === 'My preserved conflict draft')); clean(value);
});

test('a revision quota 409 preserves edits and reports the limit without claiming another tab saved them', async t => {
  const value = await open(t); await noAutosave(value); await value.surface.locator('#addRectangle').click();
  await value.surface.locator('#saveProject').click(); await saved(value); const original = [...value.fixture.state.projects.values()][0];
  await rename(value.surface, 'Synthetic quota draft'); value.fixture.state.revisionFailure = 409; value.fixture.state.revisionError = 'project_revision_limit_reached';
  await value.surface.locator('#saveProject').click(); await value.surface.locator('#editorError').waitFor();
  const message = await value.surface.locator('#editorError').innerText(); assert.match(message, /limit/i); assert.doesNotMatch(message, /newer revision|elsewhere/i);
  assert.equal(await value.surface.locator('#projectName').inputValue(), 'Synthetic quota draft'); assert.equal(await value.surface.locator('#saveProject').isDisabled(), false);
  assert.deepEqual(value.fixture.state.projects.get(original.id), original); await press(value, '#saveCopy'); await saved(value);
  assert.equal(value.fixture.state.projects.size, 2); assert.equal(value.fixture.state.successfulWrites, 2); clean(value);
});

for (const status of [403, 503]) test(`unavailable ${status} permission discovery leaves editing disabled without writes`, async t => {
  const value = await open(t, { permissionsFailure: status });
  await value.surface.locator('#editorError').waitFor();
  for (const selector of ['#projectName', '#addRectangle', '#uploadImage', '#saveProject', '#exportPng']) assert.equal(await value.surface.locator(selector).isDisabled(), true);
  await value.surface.locator('#addRectangle').evaluate(node => node.click()); assert.equal(value.fixture.state.successfulWrites, 0); assert.equal(value.fixture.state.uploads, 0);
  assert.equal(value.fixture.state.requests.some(row => row.method !== 'GET'), false); clean(value);
});

test('read-only users can reopen and export their saved canvas while every editing action remains unavailable', async t => {
  const seed = applyOperation(createProject({ name: 'Synthetic read-only project' }), { type: 'add', layer: { id: 'rect', type: 'rect' } });
  const value = await open(t, { seed, permissions: { create: false, change: false, delete: false } });
  await saved(value); assert.equal(await value.surface.locator('#layerCount').innerText(), '1');
  for (const selector of ['#projectName', '#addRectangle', '#uploadImage', '#saveProject', '#undo']) assert.equal(await value.surface.locator(selector).isDisabled(), true);
  const png = await download(value, '#exportPng'); assert.deepEqual([...png.bytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.equal(value.fixture.state.successfulWrites, 0); clean(value);
});

test('fresh export denial produces no download and leaves the saved canvas intact', async t => {
  const value = await open(t); await value.surface.locator('#addRectangle').click(); await saved(value);
  const record = clone([...value.fixture.state.projects.values()][0]); value.fixture.state.permissions.export = false;
  await value.surface.locator('#exportMenu summary').click(); await value.surface.locator('#exportPng').click();
  await value.surface.locator('#editorError').filter({ hasText: /permission_denied/ }).waitFor();
  assert.equal(value.downloads.length, 0); assert.deepEqual(value.fixture.state.projects.get(record.id), record); clean(value);
});

test('live global and optional Create palettes preserve the actual editor document, draft and canvas pixels', async t => {
  const value = await open(t); await composition(value);
  const before = await value.surface.locator('#artboard').evaluate(canvas => { window.originalCanvas = canvas; return [...canvas.getContext('2d').getImageData(5, 5, 1, 1).data]; });
  await value.page.locator('#midnight').click(); await value.surface.locator('html[data-theme="midnight"]').waitFor();
  assert.equal(await value.surface.locator('#projectName').inputValue(), 'Synthetic cover'); assert.equal(await value.surface.locator('#layerCount').innerText(), '3');
  assert.equal(await value.surface.locator('#artboard').evaluate(canvas => canvas === window.originalCanvas), true);
  assert.deepEqual(await value.surface.locator('#artboard').evaluate(canvas => [...canvas.getContext('2d').getImageData(5, 5, 1, 1).data]), before);
  await screenshot(value, 'desktop-composition-midnight'); await value.page.locator('#applicationColors').check(); await value.surface.locator('html[data-theme="create"]').waitFor();
  assert.equal(await value.surface.locator('#projectName').inputValue(), 'Synthetic cover'); await value.page.locator('#applicationColors').uncheck();
  await value.page.locator('#workspace').click(); await value.surface.locator('html[data-theme="workspace"]').waitFor(); clean(value);
});

for (const width of [390, 768]) test(`actual ${width}px editor controls and canvas stay within the viewport`, async t => {
  const value = await open(t, { width, height: 900 }); const { surface } = value;
  await surface.locator('#addPrimary').click(); await surface.locator('#addText').click();
  await surface.locator('.ef-tools').getByRole('button', { name: 'Properties', exact: true }).click();
  await change(surface, '[data-editor-property="text"]', 'Synthetic narrow title');
  const geometry = await surface.locator('html').evaluate(root => ({ width: innerWidth, scroll: root.scrollWidth })); assert.ok(geometry.scroll <= geometry.width + 1);
  for (const selector of ['#documentMenu', '#undo', '#saveStatus', '#addPrimary', '[data-editor-property="text"]', '#artboard']) {
    const box = await surface.locator(selector).evaluate(node => { const r = node.getBoundingClientRect(); return { left: r.left, right: r.right, width: innerWidth, height: r.height }; });
    assert.ok(box.height > 0 && box.left >= -1 && box.right <= box.width + 1, selector);
  }
  await surface.getByRole('button', { name: 'Close inspector', exact: true }).click();
  const art = await surface.locator('#artboard').boundingBox(); await value.page.mouse.click(art.x + art.width - 4, art.y + art.height - 4);
  await surface.locator('.ef-tools').getByRole('button', { name: 'Properties', exact: true }).click();
  assert.equal(await surface.locator('[data-editor-property="width"]').isVisible(), true, 'Canvas dimensions must remain available on narrow screens');
  await change(surface, '[data-editor-property="width"]', 640);
  await surface.getByRole('button', { name: 'Close inspector', exact: true }).click();
  assert.equal(await surface.locator('#artboard').getAttribute('width'), '640');
  await screenshot(value, `editor-${width}-workspace`); clean(value);
});

function clone(value) { return structuredClone(value); }

test('an initial held project read keeps paste disabled until its saved document has opened', async t => {
  const seed = applyOperation(createProject({ name: 'Synthetic loading project' }), { type: 'add', layer: { id: 'rect', type: 'rect' } });
  let heldRead; const held = new Promise(resolve => { heldRead = resolve; });
  const value = await open(t, { seed, holdReads: true, onHeldRead: heldRead, waitReady: false }); await held;
  await value.surface.locator('#artboard').evaluate((canvas, bytes) => {
    const data = new DataTransfer(); data.items.add(new File([new Uint8Array(bytes)], 'synthetic-paste.png', { type: 'image/png' }));
    canvas.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, clipboardData: data }));
  }, [...await syntheticImage()]);
  await value.surface.locator('#artboard').evaluate(() => new Promise(resolve => setTimeout(resolve, 200)));
  assert.equal(value.fixture.state.requests.filter(row => row.method === 'POST').length, 0, 'Pending project load must reject a pasted raster before upload');
  value.fixture.state.holdReads = false; value.fixture.state.pendingReads.splice(0).forEach(release => release()); await saved(value);
  assert.equal(await value.surface.locator('#projectName').inputValue(), seed.name); assert.equal(await value.surface.locator('#layerCount').innerText(), '1'); clean(value);
});

test('a pending image decode preserves existing painted layers without a missing-asset error', async t => {
  const value = await open(t); await noAutosave(value); await value.surface.locator('#addRectangle').click();
  const before = await value.surface.locator('#artboard').evaluate(canvas => [...canvas.getContext('2d').getImageData(200, 180, 1, 1).data]);
  value.fixture.state.holdAssets = true; const held = new Promise(resolve => { value.fixture.state.onHeldAsset = resolve; });
  await value.surface.locator('#imageFile').setInputFiles({ name: 'synthetic-held.png', mimeType: 'image/png', buffer: await syntheticImage() }); await held;
  assert.equal(await value.surface.locator('#layerCount').innerText(), '2'); assert.equal(await value.surface.locator('#editorError').isVisible(), false);
  assert.deepEqual(await value.surface.locator('#artboard').evaluate(canvas => [...canvas.getContext('2d').getImageData(200, 180, 1, 1).data]), before);
  value.fixture.state.holdAssets = false; value.fixture.state.pendingAssets.splice(0).forEach(release => release());
  await value.surface.locator('#artboard').evaluate(canvas => new Promise((resolve, reject) => {
    const deadline = Date.now() + 3000; const check = () => { if (canvas.getContext('2d').getImageData(5, 5, 1, 1).data[0] === 255) resolve();
      else if (Date.now() > deadline) reject(new Error('Released image did not paint')); else requestAnimationFrame(check); }; check();
  })); clean(value);
});

test('failed autosave stops retrying until an explicit Save and preserves the draft', async t => {
  const value = await open(t); await value.page.clock.install(); await value.surface.locator('#addText').click();
  await value.page.clock.runFor(1600); await saved(value); value.fixture.state.revisionFailure = 503;
  await change(value.surface, '[data-editor-property="text"]', 'Keep this unsaved title');
  const failed = value.page.waitForResponse(response => response.url().endsWith('/revisions') && response.status() === 503);
  await value.page.clock.runFor(1600); await failed; await value.surface.locator('#editorError').filter({ hasText: /save_unavailable/ }).waitFor();
  const writes = () => value.fixture.state.requests.filter(row => row.method === 'POST' && row.path.endsWith('/revisions')).length;
  assert.equal(writes(), 1); await value.page.clock.runFor(10000); assert.equal(writes(), 1);
  assert.equal(await value.surface.locator('[data-editor-property="text"]').inputValue(), 'Keep this unsaved title');
  value.fixture.state.revisionFailure = null; await value.surface.locator('#saveProject').click(); await saved(value, 2);
  assert.equal(writes(), 2); assert.equal([...value.fixture.state.projects.values()][0].document.layers[0].text, 'Keep this unsaved title'); clean(value);
});

test('restoring a held older revision blocks competing edits and saves the restored layers as the next revision', async t => {
  const value = await open(t); await noAutosave(value); await value.surface.locator('#addText').click();
  await change(value.surface, '[data-editor-property="text"]', 'Original title'); await value.surface.locator('#saveProject').click(); await saved(value);
  await change(value.surface, '[data-editor-property="text"]', 'Updated title'); await value.surface.locator('#saveProject').click(); await saved(value, 2);
  const record = [...value.fixture.state.projects.values()][0]; await press(value, '#openProjects');
  const row = value.surface.locator(`[data-project-id="${record.id}"]`); await row.getByRole('button', { name: 'Revisions', exact: true }).click();
  await row.locator('select').selectOption('1'); value.fixture.state.holdReads = true;
  const held = new Promise(resolve => { value.fixture.state.onHeldRead = resolve; }); await row.getByRole('button', { name: 'Restore', exact: true }).click(); await held;
  for (const selector of ['#projectName', '#addText', '#saveProject', '#importProject']) assert.equal(await value.surface.locator(selector).isDisabled(), true);
  value.fixture.state.holdReads = false; value.fixture.state.pendingReads.splice(0).forEach(release => release());
  await value.surface.locator('#projectDialog').waitFor({ state: 'hidden' }); await value.surface.locator('#saveProject').click(); await saved(value, 3);
  const current = value.fixture.state.projects.get(record.id); assert.equal(current.document.layers[0].text, 'Original title');
  assert.equal(value.fixture.state.revisions.get(record.id)[1].document.layers[0].text, 'Updated title'); clean(value);
});

async function holdPortableRead(surface) {
  await surface.locator('html').evaluate(() => {
    const original = File.prototype.text; window.importReadStarted = false;
    File.prototype.text = function () {
      if (this.name !== 'synthetic-deferred.create.json') return original.call(this);
      window.importReadStarted = true;
      return new Promise((resolve, reject) => { window.releaseImportRead = () => { File.prototype.text = original; return original.call(this).then(resolve, reject); }; });
    };
  });
}

for (const valid of [true, false]) test(`a deferred ${valid ? 'valid' : 'malformed'} portable import blocks competing edits and restores controls safely`, { timeout: 20000 }, async t => {
  const seed = applyOperation(createProject({ name: 'Synthetic saved original' }), { type: 'add', layer: { id: 'original', type: 'rect' } });
  const value = await open(t, { seed }); await saved(value); await noAutosave(value); await holdPortableRead(value.surface);
  const imported = applyOperation(createProject({ name: 'Synthetic imported design' }), { type: 'add', layer: { id: 'imported', type: 'text', text: 'Editable imported title' } });
  await value.surface.locator('#projectFile').setInputFiles({ name: 'synthetic-deferred.create.json', mimeType: 'application/json', buffer: Buffer.from(valid ? JSON.stringify(imported) : '{invalid-json') });
  assert.equal(await value.surface.locator('html').evaluate(() => window.importReadStarted), true);
  for (const selector of ['#projectName', '#addText', '#newProject', '#openProjects', '#saveProject', '#importProject']) {
    assert.equal(await value.surface.locator(selector).isDisabled(), true, `${selector} must remain disabled until the file read finishes`);
  }
  await value.surface.locator('#addText').evaluate(node => node.click()); await value.surface.locator('#newProject').evaluate(node => node.click());
  assert.equal(await value.surface.locator('#layerCount').innerText(), '1'); assert.equal(await value.surface.locator('#projectName').inputValue(), seed.name);
  await value.surface.locator('html').evaluate(() => window.releaseImportRead());
  if (valid) await value.surface.locator('#saveStatus').filter({ hasText: 'Unsaved changes' }).waitFor();
  else await value.surface.locator('#editorError').waitFor();
  assert.equal(await value.surface.locator('#projectName').inputValue(), valid ? imported.name : seed.name);
  assert.equal(await value.surface.locator('#newProject').isDisabled(), false); assert.equal(await value.surface.locator('#addText').isDisabled(), false);
  assert.deepEqual(value.fixture.state.projects.get(value.record.id).document, seed);
  assert.equal(value.fixture.state.successfulWrites, 0); assert.equal(value.fixture.state.uploads, 0); clean(value);
});

for (const status of [502, 200]) test(`My projects reports a readable error for an HTML ${status} response and retries without losing the canvas`, { timeout: 20000 }, async t => {
  const value = await open(t); await noAutosave(value); await value.surface.locator('#addText').click();
  await rename(value.surface, 'Synthetic preserved gateway draft');
  value.fixture.state.listReply = { status, body: '<!DOCTYPE html><html><body>Synthetic gateway page</body></html>' };
  await press(value, '#openProjects');
  await value.surface.locator('#projectList').filter({ hasNotText: 'Loading your projects' }).waitFor();
  const message = await value.surface.locator('#projectList').innerText();
  assert.match(message, status === 502 ? /server.*502.*try again/i : /unreadable response.*try again/i);
  assert.doesNotMatch(message, /Unexpected token|DOCTYPE|JSON\.parse|<html/i);
  assert.equal(await value.surface.locator('#projectName').inputValue(), 'Synthetic preserved gateway draft'); assert.equal(await value.surface.locator('#layerCount').innerText(), '1');
  value.fixture.state.listReply = null; await value.surface.locator('#closeProjects').click(); await press(value, '#openProjects');
  await value.surface.locator('#projectList').filter({ hasText: 'No image projects yet' }).waitFor();
  assert.equal(value.fixture.state.successfulWrites, 0); assert.equal(value.fixture.state.uploads, 0); clean(value);
});

for (const width of [1440, 412]) test(`cockpit PNG export offers a real download link at ${width}px`, { timeout: 20000 }, async t => {
  const seed = applyOperation(createProject({ name: 'Synthetic cockpit export', width: 320, height: 240 }),
    { type: 'add', layer: { id: 'rect', type: 'rect' } });
  const value = await open(t, { seed, cockpit: true, width });
  const openExport = () => width > 800 ? value.surface.locator('#exportMenu summary').click() : press(value, '#exportFromMenu');
  await saved(value);
  await openExport();
  await value.surface.locator('#exportPng').click();
  const link = value.surface.getByRole('link', { name: 'Open PNG download in new tab', exact: true });
  await link.waitFor({ timeout: 3000 });
  assert.ok((await link.boundingBox()).height >= 44);
  const target = new URL(await link.getAttribute('href'),value.fixture.origin);
  assert.equal(target.pathname,'/api/create/editor');
  assert.equal(target.searchParams.get('project'),value.record.id);
  assert.equal(target.searchParams.get('exportRevision'),'1');
  assert.equal(target.searchParams.get('format'),'image/png');
  assert.equal(value.downloads.length, 0, 'the frame waits for the person to activate the link');
  const [standalone] = await Promise.all([value.page.context().waitForEvent('page'),link.press('Enter')]);
  await standalone.locator('#exportPng').waitFor();
  const [received] = await Promise.all([standalone.waitForEvent('download'),standalone.locator('#exportPng').click()]);
  assert.equal(received.suggestedFilename(), seed.name + '.png');
  const stream = await received.createReadStream(), chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  const png = Buffer.concat(chunks);
  assert.equal(png.toString('hex', 0, 8), '89504e470d0a1a0a');
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [320, 240]);
  await standalone.close();
  if (width > 800) {
    await value.surface.locator('#exportMenu summary').click();
    await openExport();
    assert.equal(await link.count(), 0);
  }
  assert.equal(value.fixture.state.successfulWrites, 0);
  clean(value);
});

test('a held export times out at20seconds with readable guidance and explicit retry downloads the saved canvas', { timeout: 20000 }, async t => {
  const seed = applyOperation(createProject({ name: 'Synthetic timeout canvas' }), { type: 'add', layer: { id: 'rect', type: 'rect' } });
  const value = await open(t, { seed }); await saved(value);
  await value.page.clock.install({ time: new Date('2026-09-12T12:00:00Z') }); await value.page.clock.pauseAt(new Date('2026-09-12T12:01:00Z'));
  value.fixture.state.holdExports = true; const held = new Promise(resolve => { value.fixture.state.onHeldExport = resolve; });
  await value.surface.locator('#exportMenu summary').click(); await value.surface.locator('#exportPng').click(); await held;
  await value.page.clock.runFor(19999); assert.equal(await value.surface.locator('#editorError').isVisible(), false); assert.equal(value.downloads.length, 0);
  await value.page.clock.runFor(1); await value.surface.locator('#editorError').waitFor();
  const message = await value.surface.locator('#editorError').innerText(); assert.match(message, /took too long.*try again/i); assert.doesNotMatch(message, /signal|AbortError|aborted/i);
  assert.equal(await value.surface.locator('#projectName').inputValue(), seed.name); assert.deepEqual(value.fixture.state.projects.get(value.record.id).document, seed);
  value.fixture.state.holdExports = false; const downloaded = value.page.waitForEvent('download');
  await value.surface.locator('#exportMenu summary').click(); await value.surface.locator('#exportPng').click();
  const file = await downloaded; assert.equal(file.suggestedFilename(), seed.name + '.png'); const stream = await file.createReadStream(), chunks = [];
  for await (const chunk of stream) chunks.push(chunk); assert.deepEqual([...Buffer.concat(chunks).subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.equal(value.fixture.state.successfulWrites, 0); assert.equal(value.fixture.state.uploads, 0); clean(value);
});

async function paintUnderlay(surface, color) {
  await surface.locator('html').evaluate((_root, fill) => {
    let canvas = document.getElementById('synthetic-opacity-underlay');
    if (!canvas) {
      canvas = document.createElement('canvas'); canvas.id = 'synthetic-opacity-underlay'; canvas.setAttribute('aria-hidden', 'true');
      canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;z-index:9;pointer-events:none'; document.body.append(canvas);
    }
    canvas.width = innerWidth; canvas.height = innerHeight; const ctx = canvas.getContext('2d'); ctx.fillStyle = fill; ctx.fillRect(0, 0, canvas.width, canvas.height);
  }, color);
}

async function opaqueScene(value, locator) {
  const frame = await value.page.locator('#editorFrame').boundingBox();
  const captures = [];
  for (const color of ['#ff0000', '#00ffff']) {
    await paintUnderlay(value.surface, color);
    const box = await locator.boundingBox();
    const surface = await value.page.screenshot({ animations: 'disabled', caret: 'hide', clip: {
      x: Math.ceil(box.x + 20), y: Math.ceil(box.y + 20), width: Math.floor(box.width - 40), height: Math.floor(box.height - 40) } });
    const outside = await value.page.screenshot({ clip: { x: frame.x + 2, y: frame.y + 2, width: 3, height: 3 } }); captures.push({ surface, outside });
  }
  assert.equal(captures[0].outside.equals(captures[1].outside), false, 'Positive control: changing the real raster underlay must change exposed pixels');
  assert.equal(captures[0].surface.equals(captures[1].surface), true, 'The disclosure interior must be independent of the raster behind it; rounded outer corners remain transparent');
  const alpha = await locator.evaluate(node => { const values = getComputedStyle(node).backgroundColor.match(/[\d.]+/g).map(Number); return values.length === 4 ? values[3] : 1; });
  assert.equal(alpha, 1, 'The disclosure must use an opaque palette surface');
}

for (const theme of ['daylight', 'midnight']) for (const kind of ['dialog', 'menu']) test(`${theme} ${kind} is opaque above changing canvas content`, { timeout: 20000 }, async t => {
  const value = await open(t, { theme });
  await value.surface.locator(`html[data-theme="${theme}"]`).waitFor(); assert.equal(await value.page.locator('html').getAttribute('data-theme'), theme);
  await value.surface.locator('#addText').click(); await change(value.surface, '[data-editor-property="text"]', 'Synthetic content behind disclosures'); await noAutosave(value);
  if (kind === 'dialog') {
    await press(value, '#openProjects'); await value.surface.locator('#projectList').filter({ hasText: 'No image projects yet' }).waitFor();
  } else await value.surface.locator('#exportMenu summary').click();
  await opaqueScene(value, value.surface.locator(kind === 'dialog' ? '#projectDialog' : '#exportMenu .popover'));
  assert.equal(await value.surface.locator('[data-editor-property="text"]').inputValue(), 'Synthetic content behind disclosures');
  assert.equal(value.fixture.state.successfulWrites, 0); assert.equal(value.fixture.state.uploads, 0); clean(value);
});


test('image mask controls persist a v2 project and undo, reopen, invert and disable without losing the source', async t => {
  const value = await open(t), { surface } = value;
  await noAutosave(value);
  await surface.locator('#imageFile').setInputFiles({ name: 'mask-source.png', mimeType: 'image/png', buffer: await syntheticImage() });
  await surface.locator('#imageProperties').waitFor();
  await surface.locator('#regionMode').click(); await surface.locator('#selectWholeImage').click(); await surface.locator('#maskFromRegion').click();
  await surface.locator('#maskStatus').filter({ hasText: 'Enabled' }).waitFor();
  await change(surface, '#maskFeather', 3);
  await surface.locator('#invertMask').click();
  await surface.locator('#maskStatus').filter({ hasText: 'outside region' }).waitFor();
  await surface.locator('#undo').click();
  await surface.locator('#maskStatus').filter({ hasText: 'inside region' }).waitFor();
  await surface.locator('#saveProject').click(); await saved(value);
  const record = [...value.fixture.state.projects.values()][0];
  assert.equal(record.document.version, 2); assert.equal(record.document.layers[0].mask.feather, 3);
  const original = record.document.images[record.document.layers[0].assetId].src;
  await value.page.goto(value.fixture.origin + '/fixture?project=' + record.id);
  await surface.locator('#saveStatus').filter({ hasText: 'Saved' }).waitFor();
  await surface.locator('.layer-select').first().click();
  await surface.locator('#maskStatus').filter({ hasText: '3 source px feather' }).waitFor();
  await noAutosave(value); await surface.locator('#toggleMask').click();
  await surface.locator('#maskStatus').filter({ hasText: 'Disabled' }).waitFor();
  await surface.locator('#removeMask').click();
  await surface.locator('#maskStatus').filter({ hasText: 'No mask' }).waitFor();
  await surface.locator('#undo').click();
  await surface.locator('#maskStatus').filter({ hasText: 'Disabled' }).waitFor();
  await surface.locator('#saveProject').click(); await saved(value, 2);
  assert.equal(value.fixture.state.projects.get(record.id).document.images[record.document.layers[0].assetId].src, original);
  clean(value);
});


test('mask brush gestures and adjustment properties save, reopen and preserve real pixels', async t => {
  const value = await open(t), { surface, page } = value; await noAutosave(value);
  await change(surface, '[data-editor-property="width"]', 80); await change(surface, '[data-editor-property="height"]', 60);
  await surface.locator('#imageFile').setInputFiles({ name: 'brush-source.png', mimeType: 'image/png', buffer: await syntheticImage() });
  await surface.locator('#imageProperties').waitFor();
  await surface.locator('#maskBrush').selectOption('subtract'); await surface.locator('#maskBrushSize').fill('8');
  const box = await surface.locator('#artboard').boundingBox();
  await page.mouse.click(box.x + 10, box.y + 10);
  await surface.locator('#maskStatus').filter({ hasText: '1 edits' }).waitFor();
  let alpha = await surface.locator('#artboard').evaluate(canvas => canvas.getContext('2d').getImageData(10, 10, 1, 1).data[3]);
  assert.equal(alpha, 0); await surface.locator('#undo').click();
  await surface.locator('#maskStatus').filter({ hasText: 'No mask' }).waitFor();
  await page.mouse.move(box.x + 10, box.y + 10); await page.mouse.down();
  await page.mouse.move(box.x + 15, box.y + 10, { steps: 3 }); await page.mouse.up();
  await surface.locator('#maskStatus').filter({ hasText: '1 edits' }).waitFor();
  await surface.locator('#maskBrush').selectOption('');
  await surface.locator('#addAdjustment').click(); await surface.locator('#adjustmentProperties').waitFor();
  await surface.locator('#adjustmentScope').selectOption('layer');
  await change(surface, '[data-property="exposure"]', -1);
  await surface.locator('#adjustmentCurve').fill('0:0, 0.5:0.6, 1:1'); await surface.locator('#applyAdjustmentCurve').click();
  await surface.locator('#saveProject').click(); await saved(value);
  const record = [...value.fixture.state.projects.values()][0];
  assert.equal(record.document.version, 3); assert.equal(record.document.layers[0].mask.operations[0].kind, 'brush');
  assert.equal(record.document.layers[1].scope, 'layer'); assert.equal(record.document.layers[1].exposure, -1);
  assert.deepEqual(record.document.layers[1].curve[1], { x: .5, y: .6 });
  await page.goto(value.fixture.origin + '/fixture?project=' + record.id);
  await surface.locator('#saveStatus').filter({ hasText: 'Saved' }).waitFor();
  await surface.locator('.layer-select').first().click();
  await surface.locator('#adjustmentProperties').waitFor();
  assert.equal(await surface.locator('[data-property="exposure"]').inputValue(), '-1'); clean(value);
});


test('group controls retain isolated opacity and child identity through save/reopen and ungroup', async t => {
  const value = await open(t), { surface, page } = value; await noAutosave(value);
  await surface.locator('#addRectangle').click(); await change(surface, '[data-editor-property="name"]', 'First child');
  await surface.locator('#addEllipse').click(); await change(surface, '[data-editor-property="name"]', 'Second child');
  await surface.locator('#layerArrange summary').click(); await surface.locator('#groupBelow').click(); await change(surface, '[data-editor-property="name"]', 'My group');
  await change(surface, '[data-editor-property="opacity"]', 50);
  await surface.locator('#saveProject').click(); await saved(value);
  const record = [...value.fixture.state.projects.values()][0];
  assert.equal(record.document.layers.at(-1).type, 'group'); assert.equal(record.document.layers.at(-1).children.length, 2);
  await page.goto(value.fixture.origin + '/fixture?project=' + record.id);
  await surface.locator('#saveStatus').filter({ hasText: 'Saved' }).waitFor();
  await surface.locator('.layer-select').filter({ hasText: 'My group' }).click();
  assert.equal(await surface.locator('[data-editor-property="opacity"]').inputValue(), '50');
  await noAutosave(value); await change(surface, '[data-editor-property="opacity"]', 100); await surface.locator('#layerArrange summary').click(); await surface.locator('#ungroupLayer').click();
  await surface.locator('#layerCount').filter({ hasText: '2' }).waitFor();
  await surface.locator('#saveProject').click(); await saved(value, 2);
  assert.equal(value.fixture.state.projects.get(record.id).document.layers.length, 2); clean(value);
});


test('vector pen, cubic node edits and timed-worker booleans produce saved editable geometry', async t => {
  const value = await open(t), { surface, page } = value; await noAutosave(value);
  await change(surface, '[data-editor-property="width"]', 100); await change(surface, '[data-editor-property="height"]', 100);
  const box = await surface.locator('#artboard').boundingBox();
  const pen = async points => {
    await surface.locator('#vectorPen').click();
    for (const [x, y] of points) await page.mouse.click(box.x + x, box.y + y);
    await surface.locator('#finishVector').click(); await surface.locator('#vectorProperties').waitFor();
  };
  await pen([[10, 10], [60, 10], [60, 60], [10, 60]]); await change(surface, '[data-editor-property="name"]', 'Outer path');
  await pen([[25, 25], [45, 25], [45, 45], [25, 45]]); await change(surface, '[data-editor-property="name"]', 'Inner path');
  await surface.locator('.layer-select').filter({ hasText: 'Outer path' }).click();
  await surface.locator('#vectorOperand').selectOption({ label: 'Inner path' }); await surface.locator('#vectorBoolean').selectOption('difference');
  await surface.locator('#applyVectorBoolean').click(); await surface.locator('.layer-select').filter({ hasText: 'difference result' }).waitFor();
  assert.equal(await surface.locator('#vectorContour option').count(), 2);
  await surface.locator('#insertVectorNode').click(); await surface.locator('#smoothVectorNode').click();
  await surface.locator('#cornerVectorNode').click();
  await surface.locator('#applyVectorGradient').click(); await surface.locator('#saveProject').click(); await saved(value);
  const record = [...value.fixture.state.projects.values()][0];
  assert.equal(record.document.layers.length, 3); assert.ok(record.document.layers.slice(0, 2).every(layer => !layer.visible));
  assert.equal(record.document.layers[2].type, 'path'); assert.equal(record.document.layers[2].gradient.stops.length, 2);
  const svg = await download(value, '#exportSvg'); assert.match(svg.bytes.toString(), /<linearGradient/); assert.match(svg.bytes.toString(), /fill-rule="evenodd"/);
  clean(value);
});

test('SVG import preserves cubic editing and refuses executable content without replacing the project', async t => {
  const value = await open(t), { surface } = value; await noAutosave(value);
  const source = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100"><path d="M10 10 C30 10 50 30 50 50 L10 50 Z" fill="#ff0000"/></svg>';
  await surface.locator('#vectorSvgFile').setInputFiles({ name: 'curve.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(source) });
  await surface.locator('#layerCount').filter({ hasText: '1' }).waitFor();
  await surface.locator('.layer-select').first().click(); await surface.locator('#vectorProperties').waitFor();
  await surface.locator('#saveProject').click(); await saved(value);
  const record = [...value.fixture.state.projects.values()][0]; assert.equal(record.document.layers[0].contours[0].nodes.length, 3);
  await surface.locator('#vectorSvgFile').setInputFiles({ name: 'bad.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(source.replace('<path', '<script>alert(1)</script><path')) });
  await surface.locator('#editorError').filter({ hasText: /refused/ }).waitFor();
  assert.equal(value.fixture.state.projects.get(record.id).revision, 1); clean(value);
});
