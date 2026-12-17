import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { startPostgres, resetPostgres } from './video-editor-postgres.fixture.mjs';
import { mediaBytes, clipProbe } from './video-editor.fixture.mjs';
import { chromium, openEditor } from './video-editor-browser.fixture.mjs';

const PHONE = { isMobile: true, hasTouch: true, deviceScaleFactor: 2.5 };
let database, cleanup, browser;
before(async () => { database = await startPostgres(callback => { cleanup = callback; }); browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); await cleanup?.(); });
beforeEach(async () => { await resetPostgres(database.admin); });

test('an empty project offers Add a clip on the first screen and one tap adds the clip to the timeline', async t => {
  const { page, errors } = await openEditor(t, browser, database, { viewport: { width: 390, height: 844 }, device: PHONE, theme: 'light-blue' });
  await page.locator('#addClip:not([disabled])').waitFor({ state: 'attached' });
  const primary = page.locator('.video-start .primary');
  await primary.waitFor();
  const bars = await page.evaluate(() => ({ shell: Math.round(document.querySelector('.ef-shell').getBoundingClientRect().top), viewport: Math.round(document.querySelector('.ef-viewport').getBoundingClientRect().top) }));
  assert.equal(bars.shell, 0, 'no empty band above the app bar');
  assert.ok(bars.viewport <= 74, `content starts ${bars.viewport}px into the frame`);
  assert.equal(await primary.textContent(), 'Add a clip');
  assert.equal(await primary.evaluate(node => { const box = node.getBoundingClientRect(), hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2); return box.bottom <= innerHeight && (hit === node || node.contains(hit)); }), true, 'on the first screen, under the finger');
  assert.equal(await page.locator('body').getAttribute('data-editor-panel'), '', 'no pane opened');
  const chooser = page.waitForEvent('filechooser');
  await primary.tap();
  await (await chooser).setFiles({ name: 'Beach.mp4', mimeType: 'video/mp4', buffer: mediaBytes('video', clipProbe({ seconds: 3 })) });
  await page.locator('#status').filter({ hasText: 'Beach.mp4 added.' }).waitFor();
  assert.ok(await page.locator('#track .segment').count() >= 1, 'the clip is in the timeline');
  assert.equal(await primary.isVisible(), false, 'the start card leaves once there is media');
  const bar = await page.locator('.ef-header-slot').boundingBox();
  assert.ok(bar.height <= 72, `the app bar is one row (${bar.height}px)`);
  assert.equal(await page.locator('.preview .transport #undo').isVisible(), true, 'Undo is in the transport');
  assert.equal(await page.locator('.ef-panes').isVisible(), false, 'no pane bar: the tool row is the bottom bar');
  const row = await page.locator('[data-ds-toolrow]').boundingBox();
  assert.ok(row.y + row.height >= 844 - 1 && row.width >= 389, 'the tool row is the bottom bar');
  assert.equal(await page.locator('[data-ds-toolrow] > button').last().textContent(), '⋯More', 'More is the last tool');
  assert.deepEqual(errors, []);
});

test('the Video manifest declares graphite, a dark category look D2 allows, never sakura', async () => {
  const manifest = await readFile(new URL('../oshal-app.yaml', import.meta.url), 'utf8');
  assert.match(manifest, /^theme: (black|graphite|midnight|amber)$/m, 'the video editors may wear one dark category look with nothing saved (design standard §2.8)');
  assert.doesNotMatch(manifest, /^theme: sakura/m);
});
