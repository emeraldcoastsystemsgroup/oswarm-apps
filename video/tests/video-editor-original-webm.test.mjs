/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Import, reopen, play and export an original Camera-format clip through the touch editor.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, openEditor } from './video-editor-browser.fixture.mjs';
import { startPostgres } from './video-editor-postgres.fixture.mjs';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const ready = page => page.locator('html[data-editor-ready="true"]').waitFor();
const ffmpeg = (...args) => execFileSync('ffmpeg', ['-hide_banner', '-v', 'error', '-nostdin', ...args], {timeout:30000});

async function generateClip(folder) {
  const original = join(folder, 'camera-recording.webm');
  ffmpeg('-f', 'lavfi', '-i', 'testsrc2=size=640x480:rate=20:duration=1.5', '-c:v', 'libvpx-vp9', '-threads', '2', original);
  return readFile(original);
}

async function importClip(page, source) {
  await page.locator('#projectName').fill('Camera recording');
  await page.locator('#projectName').press('Enter');
  await page.getByRole('button', {name:'Add',exact:true}).click();
  const sheet = page.getByRole('dialog', {name:'Add media'});
  const picker = sheet.getByLabel('Add a clip (MP4 or WebM)', {exact:true});
  await picker.setInputFiles({name:'camera-recording.webm',mimeType:'video/webm',buffer:source});
  await page.locator('#status').filter({hasText:'camera-recording.webm added.'}).waitFor();
  await sheet.getByRole('button', {name:'Done',exact:true}).click();
  await page.locator('#saveProject').click();
  await page.locator('#status').filter({hasText:'Saved · revision 1'}).waitFor();
  return new URL(page.url()).searchParams.get('project');
}

async function verifyExport(page, folder, expectedFrames) {
  await page.locator('button.video-export').click();
  await page.locator('#exportMp4').click();
  const exportStatus = page.locator('#exportStatus');
  await exportStatus.filter({hasText:/Export ready\.|Export failed|Export could not/}).waitFor({timeout:30000});
  assert.equal(await exportStatus.textContent(), 'Export ready.');
  const started = page.waitForEvent('download');
  await page.locator('#downloadExport').click();
  const download = await started;
  const output = join(folder, 'video-output.mp4');
  await download.saveAs(output);
  ffmpeg('-xerror', '-i', output, '-f', 'null', '-');
  const entries = 'stream=codec_name,nb_read_frames';
  const probe = JSON.parse(execFileSync('ffprobe', ['-v','error','-count_frames','-select_streams','v:0',
    '-show_entries',entries,'-of','json',output], {encoding:'utf8',timeout:15000}));
  assert.deepEqual(probe.streams, [{codec_name:'h264',nb_read_frames:String(expectedFrames)}]);
}

test('MEDIA-VIDEO-CAMERA-ORIGINAL-BROWSER-002 reopens and exports the original WebM', {timeout:120000}, async t => {
  const folder = await mkdtemp(join(tmpdir(), 'video-original-webm-'));
  t.after(() => rm(folder, {recursive:true,force:true}));
  const fixture = process.env.VIDEO_ORIGINAL_CAMERA_FIXTURE;
  const source = fixture ? await readFile(fixture) : await generateClip(folder);
  const database = await startPostgres(callback => t.after(callback));
  const browser = await chromium.launch({headless:true});
  t.after(() => browser.close());
  const {page, api, errors, external} = await openEditor(t, browser, database, {
    viewport:{width:390,height:844},device:{isMobile:true,hasTouch:true},realMedia:true,
  });
  const projectId = await importClip(page, source);
  const {project} = (await api.call('/editor/projects/' + projectId)).body;
  const [clip] = Object.values(project.document.sources);
  const sourceRoute = '/editor/media/' + clip.asset;
  const original = await api.call(sourceRoute);
  assert.equal(original.status, 200);
  assert.equal(original.headers.get('content-type'), 'video/webm');
  assert.equal(digest(original.body), digest(source));
  const range = await api.call(sourceRoute,'GET',undefined,'alice',{Range:'bytes=19-71'});
  assert.equal(range.status, 206);
  assert.deepEqual(range.body, source.subarray(19, 72));
  assert.equal(range.headers.get('content-range'), `bytes 19-71/${source.length}`);
  assert.equal((await api.call(sourceRoute,'GET',undefined,'bob')).status, 404);

  await page.reload();
  await ready(page);
  await page.locator('#status').filter({hasText:'Saved · revision 1'}).waitFor();
  assert.match(await page.locator('#track .segment').textContent(), /camera-recording\.webm/);
  await page.locator('#play').click();
  await page.waitForFunction(threshold => Array.from(document.querySelectorAll('#previewScreen video'))
    .some(video => video.videoWidth === 640 && video.videoHeight === 480 && video.currentTime > threshold),
  Math.min(0.2, clip.frames / 60));
  const reopenedRange = await api.call(sourceRoute,'GET',undefined,'alice',{Range:'bytes=19-71'});
  assert.deepEqual(reopenedRange.body, range.body);
  await verifyExport(page, folder, clip.frames);
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  console.log(JSON.stringify({inputSha256:digest(source),inputBytes:source.length,frames:clip.frames,fixture:'disposable-postgres-browser'}));
});
