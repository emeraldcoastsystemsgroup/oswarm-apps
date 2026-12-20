import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { startPostgres, resetPostgres } from './video-editor-postgres.fixture.mjs';
import { clipProbe, mediaBytes, mediaForm, startApi } from './video-editor.fixture.mjs';
import { chromium, openEditor } from './video-editor-browser.fixture.mjs';
import { parseSrtToCaptions } from '../tools/editor/srt-captions.mjs';

const PHONE = { viewport: { width: 412, height: 915 }, device: { isMobile: true, hasTouch: true, deviceScaleFactor: 2.625, acceptDownloads: true } };
const DESKTOP = { viewport: { width: 1440, height: 900 }, device: { acceptDownloads: true } };
const press = (locator, touch) => (touch ? locator.tap() : locator.click());

let database, cleanup, browser;
before(async () => {
  database = await startPostgres(cb => { cleanup = cb; });
  browser = await chromium.launch({ headless: true });
});
after(async () => { await browser?.close(); await cleanup?.(); });
beforeEach(async () => { await resetPostgres(database.admin); });

async function assertNoOverflow(page, label) {
  const box = await page.evaluate(() => ({ scrollW: document.documentElement.scrollWidth, innerW: window.innerWidth }));
  assert.ok(box.scrollW <= box.innerW + 2, `${label}: horizontal overflow scrollW=${box.scrollW} > innerW=${box.innerW}`);
}

test('forced-RLS PostgreSQL SRT routes round-trip replace/append import, GET JSON, GET/HEAD .srt attachment, and cross-owner isolation', async t => {
  const api = await startApi(t, database.pool);
  const clipRes = await api.call('/editor/media?kind=video', 'POST', mediaForm(mediaBytes('video', clipProbe({ seconds: 4 })), 'Clip.mp4'));
  assert.equal(clipRes.status, 201);
  const srcMeta = (await api.call('/editor/media')).body.media[0].sourceMetadata;

  const created = await api.call('/editor/agent-projects', 'POST', { title: 'SRT Demo Reel' });
  assert.equal(created.status, 201);
  const { project: p1 } = created.body;

  const withClip = await api.call(`/editor/projects/${p1.id}/operations`, 'POST', {
    id: p1.id, baseRevision: p1.revision,
    operations: [
      { type: 'addSource', sourceMetadata: srcMeta },
      { type: 'addClip', track: 'video1', sourceKey: 'v1', start: 0, in: 0, out: srcMeta.frames },
    ],
  });
  assert.equal(withClip.status, 201);
  const { project: p2 } = withClip.body;

  const srtInitial = '1\n00:00:00,000 --> 00:00:01,500\nWelcome aboard\n\n2\n00:00:01,500 --> 00:00:03,000\nSecond caption\n';
  const imp1 = await api.call(`/editor/projects/${p1.id}/captions/import-srt`, 'POST', {
    id: p1.id, baseRevision: p2.revision, srt: srtInitial, mode: 'replace',
  });
  assert.equal(imp1.status, 201);
  assert.equal(imp1.body.importedCount, 2);
  assert.equal(imp1.body.totalCues, 2);

  const stale = await api.call(`/editor/projects/${p1.id}/captions/import-srt`, 'POST', {
    id: p1.id, baseRevision: p2.revision, srt: srtInitial,
  });
  assert.equal(stale.status, 409);

  const imp2 = await api.call(`/editor/projects/${p1.id}/captions/import-srt`, 'POST', {
    id: p1.id, baseRevision: imp1.body.project.revision, srt: '1\n00:00:03,000 --> 00:00:04,000\nClosing line\n', mode: 'append',
  });
  assert.equal(imp2.status, 201);
  assert.equal(imp2.body.totalCues, 3);

  const jsonRes = await api.call(`/editor/projects/${p1.id}/captions`);
  assert.equal(jsonRes.status, 200);
  assert.equal(jsonRes.body.cueCount, 3);
  assert.equal(jsonRes.body.filename, 'srt-demo-reel-captions.srt');

  const getSrt = await api.call(`/editor/projects/${p1.id}/captions.srt`);
  assert.equal(getSrt.status, 200);
  assert.equal(getSrt.headers.get('content-disposition'), 'attachment; filename="srt-demo-reel-captions.srt"');
  assert.equal(getSrt.headers.get('cache-control'), 'private, no-store');
  assert.equal(getSrt.headers.get('x-content-type-options'), 'nosniff');
  const rawSrt = Buffer.isBuffer(getSrt.body) ? getSrt.body.toString('utf8') : String(getSrt.body);
  assert.equal(Number(getSrt.headers.get('content-length')), Buffer.byteLength(rawSrt, 'utf8'));
  assert.equal(parseSrtToCaptions(rawSrt, { totalFrames: 120 }).cues.length, 3);

  const headSrt = await api.call(`/editor/projects/${p1.id}/captions.srt`, 'HEAD');
  assert.equal(headSrt.status, 200);
  assert.equal(headSrt.headers.get('content-length'), getSrt.headers.get('content-length'));
  assert.equal(Buffer.isBuffer(headSrt.body) ? headSrt.body.length : String(headSrt.body).length, 0);

  // Forced-RLS cross-owner refusal (Bob cannot read or import into Alice's project).
  assert.equal((await api.call(`/editor/projects/${p1.id}/captions.srt`, 'GET', undefined, 'bob')).status, 404);
  assert.equal((await api.call(`/editor/projects/${p1.id}/captions/import-srt`, 'POST', {
    id: p1.id, baseRevision: 1, srt: srtInitial,
  }, 'bob')).status, 404);
});

async function runBrowserFlow(t, options, label) {
  const touch = label.startsWith('phone');
  const { page, errors, external } = await openEditor(t, browser, database, { ...options, theme: 'light-blue' });
  const consoleErrors = [];
  page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text()); });

  await page.locator('#addClip').setInputFiles({ name: 'Beach.mp4', mimeType: 'video/mp4', buffer: mediaBytes('video', clipProbe({ seconds: 3 })) });
  await page.locator('#status').filter({ hasText: 'Beach.mp4 added.' }).waitFor();
  await assertNoOverflow(page, `${label} timeline`);

  await press(page.locator('[data-ds-toolrow]').getByRole('button', { name: /^.?\s*Text$/ }), touch);
  const sheet = page.locator('dialog.ds-layer[open]');
  await sheet.waitFor();

  for (const sel of ['.rp-file-btn', '[data-srt-download]', '[data-srt-paste-box] summary']) {
    const box = await sheet.locator(sel).boundingBox();
    assert.ok(box && box.height >= 44, `${label}: ${sel} height >= 44px (got ${box?.height})`);
  }

  // Import a .srt file with 2 in-range cues + 1 past-end cue + inline italic tag.
  const fileSrt = '1\n00:00:00,000 --> 00:00:01,000\n<i>First</i> subtitle\n\n2\n00:00:01,000 --> 00:00:02,000\nSecond subtitle\n\n3\n00:00:09,000 --> 00:00:10,000\nSkipped cue\n';
  await sheet.locator('[data-srt-file]').setInputFiles({ name: 'captions.srt', mimeType: 'application/x-subrip', buffer: Buffer.from(fileSrt, 'utf8') });
  await sheet.locator('[data-auto-captions-status]').filter({ hasText: /Imported 2 SRT captions \(2 total\).*1 past timeline end skipped/ }).waitFor();
  assert.equal(await sheet.locator('[data-auto-captions-list] li').count(), 2);

  // Expand Paste SRT, append a 3rd cue.
  await press(sheet.locator('[data-srt-paste-box] summary'), touch);
  await sheet.locator('[data-srt-mode]').selectOption('append');
  await sheet.locator('[data-srt-textarea]').fill('1\n00:00:02,000 --> 00:00:03,000\nThird appended cue\n');
  await press(sheet.locator('[data-srt-import]'), touch);
  await sheet.locator('[data-auto-captions-status]').filter({ hasText: /Imported 1 SRT caption \(3 total\)/ }).waitFor();
  assert.equal(await sheet.locator('[data-auto-captions-list] li').count(), 3);

  // Trigger native Download SRT (auto-saves dirty draft then downloads .srt attachment).
  const [download] = await Promise.all([page.waitForEvent('download'), press(sheet.locator('[data-srt-download]'), touch)]);
  assert.match(download.suggestedFilename(), /-captions\.srt$/);
  const downloadedText = await readFile(await download.path(), 'utf8');
  const roundTripped = parseSrtToCaptions(downloadedText, { totalFrames: 90 }).cues;
  assert.deepEqual(roundTripped.map(c => [c.start, c.end, c.text]), [
    [0, 30, 'First subtitle'], [30, 60, 'Second subtitle'], [60, 90, 'Third appended cue'],
  ]);

  await page.goBack();
  await sheet.waitFor({ state: 'detached' });
  await page.locator('#captionOverlay').filter({ hasText: 'First subtitle' }).waitFor();
  await assertNoOverflow(page, `${label} after SRT import`);
  assert.deepEqual(errors, [], `${label} page errors`);
  assert.deepEqual(consoleErrors, [], `${label} console errors`);
  assert.deepEqual(external, [], `${label} external requests`);
}

for (const [label, opts] of [['desktop 1440x900', DESKTOP], ['phone 412x915', PHONE]]) {
  test(`${label}: Text sheet imports .srt file, appends pasted SRT, previews cue, and downloads native .srt`, async t => {
    await runBrowserFlow(t, opts, label);
  });
}
