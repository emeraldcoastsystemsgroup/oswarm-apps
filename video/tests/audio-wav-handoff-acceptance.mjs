/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Exercise native Video import, stored audio bytes and browser playback of an Audio Studio export.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdir, mkdtemp, copyFile, readFile, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const CASE = 'video:audio-studio-wav-handoff';
const input = process.env.OSHAL_VIDEO_WAV_HANDOFF_INPUT;
const output = process.env.OSHAL_VIDEO_WAV_HANDOFF_OUTPUT;
const subject = process.env.OSHAL_VIDEO_WAV_HANDOFF_SUBJECT;
const secret = process.env.OSHAL_VIDEO_WAV_HANDOFF_PASSWORD;
const toolchain = process.env.STORE_CI_TOOLCHAIN;
assert.ok(process.argv.includes('--execute') && process.env.OSHAL_VIDEO_WAV_HANDOFF_DISPOSABLE === '1',
  'Explicit --execute and disposable native fixture designation are required');
assert.ok(input && output && toolchain && secret && subject?.startsWith('qa-media-video-wav-'),
  'Set the source WAV, output directory, pinned toolchain and dedicated fixture sign-in');
const baseUrl = new URL(process.env.OSHAL_VIDEO_WAV_HANDOFF_BASE);
assert.equal(baseUrl.href, baseUrl.origin + '/');
assert.equal(baseUrl.hostname, '127.0.0.1');
assert.equal(baseUrl.protocol, 'http:');
assert.ok(Number(baseUrl.port) > 1024 && ![47831, 38788, 38789, 38791, 38798, 35689, 35690].includes(Number(baseUrl.port)),
  'Use the private fixture port');
const origin = baseUrl.origin;
const readiness = await fetch(origin + '/readyz', { redirect: 'error', signal: AbortSignal.timeout(5000) });
assert.equal(readiness.status, 200);
assert.equal((await readiness.json()).schedulerEnabled, false);
await mkdir(output, { recursive: true, mode: 0o700 });
const out = await mkdtemp(join(resolve(output), 'audio-wav-handoff-'));
const musicName = 'Audio Studio mix.wav';
const clipName = 'Synthetic clip.mp4';
const music = join(out, musicName);
const clip = join(out, clipName);
assert.ok((await stat(input)).size < 1024 * 1024, 'Use a one-second stereo PCM WAV');
await copyFile(input, music);
execFileSync('ffmpeg', ['-v','error','-nostdin','-f','lavfi','-i','testsrc2=size=320x180:rate=30:duration=2',
  '-an','-c:v','libx264','-threads','1','-preset','ultrafast','-pix_fmt','yuv420p',clip], { timeout: 15000 });
const { chromium } = createRequire(join(resolve(toolchain), 'package.json'))('playwright');
const browser = await chromium.launch({ headless: true, args: ['--disable-extensions'] });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
const page = await context.newPage();
page.setDefaultTimeout(16000);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const base = '/api/video/editor';
const result = { case: CASE, state: 'sign_in' };
const frontendErrors = [];
page.on('pageerror', error => frontendErrors.push(error.message));
const status = value => page.locator('#status').filter({ hasText: value }).waitFor({ state: 'attached' });

async function signIn() {
  await page.goto(origin + '/login?next=%2Fcockpit%2F');
  await page.locator('#loginUsername').fill(subject);
  await page.locator('#loginSecret').fill(secret);
  const [session] = await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname === '/sessions' && response.request().method() === 'POST'),
    page.locator('#loginPassword button[type="submit"]').click(),
  ]);
  assert.equal(session.status(), 201);
  await page.waitForURL(url => url.pathname === '/cockpit/');
  assert.ok((await context.cookies()).some(cookie => cookie.httpOnly && cookie.value.startsWith('sess_')));
  result.loginHttp = 201;
}

async function assignOwnVideoRoles() {
  return page.evaluate(async subject => {
    async function request(suffix, body) {
      const response = await fetch('/api/authorization/composites' + suffix, {
        method: body ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      });
      const result = await response.json();
      if (!response.ok) throw Error(`Local role ${suffix} ${response.status} ${result.code ?? result.error}`);
      return result;
    }
    const roles = ['creator', 'editor', 'exporter'];
    const initial = await request('');
    if (!initial.administrator || initial.caller.subject !== subject || initial.assignments.length !== 0) {
      throw Error('Expected a fresh disposable fixture actor');
    }
    for (const role of roles) {
      const catalog = await request('');
      const plan = {
        target: catalog.caller.id,
        assignment_id: 'qa-own-video-' + role,
        action: 'assign',
        selection: { kind: 'granular', app: 'video', role },
        expected_revision: catalog.revision,
        idempotency_key: crypto.randomUUID(),
        reason: 'Own-video synthetic Audio handoff review',
      };
      const preview = await request('/preview', plan);
      await request('/apply', { ...plan, expected_plan_revision: preview.plan_revision });
    }
    return roles;
  }, subject);
}

async function importFile(kind, file, picker) {
  let upload;
  function remember(response) {
    const url = new URL(response.url());
    const request = response.request();
    if (request.method() !== 'POST' || url.pathname !== base + '/media' || url.searchParams.get('kind') !== kind) return;
    const multipart = request.headers()['content-type']?.includes('multipart');
    if (multipart || request.postDataJSON()?.op === 'finish') upload = response;
  }
  page.on('response', remember);
  try {
    const [dialog] = await Promise.all([page.waitForEvent('filechooser'), picker.click()]);
    await dialog.setFiles(join(out, file));
    await Promise.race([
      status(file + ' added.'),
      page.locator('#status').filter({ hasText: 'Upload failed' }).waitFor({ state: 'attached' }).then(async () => {
        throw Error(await page.locator('#error').textContent());
      }),
    ]);
    assert.ok(upload);
    assert.equal(upload.status(),201);
    const media = (await upload.json()).media;
    assert.equal(media.kind,kind);
    assert.equal(media.sha256,hash(await readFile(join(out, file))));
    return media;
  } finally {
    page.off('response', remember);
  }
}

async function openAndImport() {
  const first = await page.goto(origin + base);
  assert.equal(first.status(),200);
  await page.locator('html[data-editor-ready=true]').waitFor({state:'attached'});
  await status('Ready.');
  const name = page.getByRole('textbox', { name: 'Project name', exact: true });
  await name.fill('Synthetic Audio to Video handoff');
  await name.press('Tab');
  result.state = 'clip_import';
  const video = await importFile('video', clipName, page.getByRole('button', { name: 'Add a clip', exact: true }));
  assert.equal(video.frames,60);
  assert.equal(video.hasAudio,false);
  result.clip = { id: video.id, frames: video.frames, sha256: video.sha256 };
  result.state = 'wav_import';
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  const picker = page.locator('label.file-button').filter({ has: page.locator('#addBed') });
  const audio = await importFile('audio', musicName, picker);
  assert.equal(audio.frames,30);
  result.audio = { id: audio.id, frames: audio.frames, sha256: audio.sha256 };
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  return audio;
}

async function saveReopen(audio) {
  const [saved] = await Promise.all([
    page.waitForResponse(r=>new URL(r.url()).pathname === base+'/projects' && r.request().method()==='POST'),
    page.locator('#saveProject').click(),
  ]);
  assert.equal(saved.status(),201);
  const project = (await saved.json()).project;
  assert.equal(project.revision,1);
  await status('Saved · revision 1');
  await page.reload();
  await status('Saved · revision 1');
  await page.locator('#track .segment').filter({hasText:clipName}).waitFor();
  const retained = await page.evaluate(async ({ base, id, asset }) => {
    const project = await fetch(`${base}/projects/${id}`);
    const media = await fetch(`${base}/media/${asset}`);
    const raw = await media.arrayBuffer();
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', raw));
    return {
      status: project.status,
      mediaStatus: media.status,
      contentType: media.headers.get('content-type'),
      sha256: Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join(''),
      project: (await project.json()).project,
    };
  }, { base, id: project.id, asset: audio.id });
  assert.equal(retained.status, 200);
  assert.equal(retained.mediaStatus, 200);
  assert.equal(retained.sha256, audio.sha256);
  assert.equal(retained.project.id, project.id);
  assert.equal(retained.project.revision, 1);
  assert.match(retained.contentType, /^audio\/wav/);
  const bed = retained.project.document.audioBed;
  assert.equal(bed.volume, 40);
  assert.equal(retained.project.document.sources[bed.source].asset, audio.id);
  result.project = { id: project.id, revision: 1, bedVolume: bed.volume, mediaSha256: retained.sha256 };
  return project.id;
}

async function playBed() {
  await page.locator('#play').click();
  await page.waitForFunction(()=>{
    const bed=document.getElementById('bedAudio');
    return bed.readyState>=2 && bed.currentTime>.2;
  });
  result.playback=await page.locator('#bedAudio').evaluate(el=>({elapsedSeconds:el.currentTime,durationSeconds:el.duration}));
  assert.equal(result.playback.durationSeconds,1);
  await page.screenshot({path:join(out,'saved-timeline.png')});
}

async function exportTimeline(id) {
  await page.locator('button.video-export').click();
  const [queued] = await Promise.all([
    page.waitForResponse(r=>new URL(r.url()).pathname===base+'/projects/'+id+'/exports'&&r.request().method()==='POST'),
    page.locator('#exportMp4').click(),
  ]);
  assert.equal(queued.status(),202);
  result.exportJob=(await queued.json()).export.id;
  const label = page.locator('#exportStatus').filter({ hasText: /Export (ready\.|failed:|cancelled\.)/ });
  await label.waitFor({state:'attached',timeout:90000});
  result.exportStatus=await label.textContent();
  assert.equal(result.exportStatus,'Export ready.');
  const [download]=await Promise.all([page.waitForEvent('download'),page.locator('#downloadExport').click()]);
  const path=join(out,'audio-studio-mix-on-video.mp4');
  await download.saveAs(path);
  result.output = { file: 'audio-studio-mix-on-video.mp4', sha256: hash(await readFile(path)) };
  result.decoded = inspectExport(path);
}

function probe(file) {
  const args = ['-v','error','-show_entries','format=duration:stream=codec_type,codec_name,width,height,nb_frames,channels,sample_rate','-of','json',file];
  return JSON.parse(execFileSync('ffprobe', args, { timeout: 10000 }));
}

function pcm(file) {
  const args = ['-v','error','-nostdin','-i',file,'-map','0:a:0','-f','f32le','-acodec','pcm_f32le','pipe:1'];
  return execFileSync('ffmpeg', args, { maxBuffer: 2 * 1024 * 1024, timeout: 15000 });
}

function measureMatch(source, output, channel) {
  let sourceEnergy = 0, exportEnergy = 0, cross = 0;
  for (let frame = 7200; frame < 40800; frame++) {
    const offset = (frame * 2 + channel) * 4;
    const a = source.readFloatLE(offset), b = output.readFloatLE(offset);
    sourceEnergy += a * a;
    exportEnergy += b * b;
    cross += a * b;
  }
  const rms = Math.sqrt(exportEnergy / 33600);
  assert.ok(rms > 0.001);
  const gain = cross / sourceEnergy, correlation = cross / Math.sqrt(sourceEnergy * exportEnergy);
  assert.ok(gain > 0.35 && gain < 0.45 && correlation > 0.98, 'the decoded channel must follow its exact source at the saved 40% volume');
  return { rms, gain, correlation };
}

function inspectExport(file) {
  const original = probe(music), exported = probe(file);
  const input = original.streams.find(stream => stream.codec_type === 'audio');
  const video = exported.streams.find(stream => stream.codec_type === 'video');
  const sound = exported.streams.find(stream => stream.codec_type === 'audio');
  assert.deepEqual([input.codec_name, input.channels, Number(input.sample_rate), Number(original.format.duration)], ['pcm_s16le', 2, 48000, 1]);
  assert.deepEqual([video.codec_name, video.width, video.height, Number(video.nb_frames)], ['h264', 1280, 720, 60]);
  assert.deepEqual([sound.codec_name, sound.channels, Number(sound.sample_rate), Number(exported.format.duration)], ['aac', 2, 48000, 2]);
  const source = pcm(music), rendered = pcm(file);
  const left = measureMatch(source, rendered, 0), right = measureMatch(source, rendered, 1);
  assert.ok(right.rms > left.rms, 'the Audio Studio right pan must survive export');
  let silentTailPeak = 0;
  for (let offset = 55200 * 8; offset < 88800 * 8; offset += 4) silentTailPeak = Math.max(silentTailPeak, Math.abs(rendered.readFloatLE(offset)));
  assert.ok(silentTailPeak < 0.001, 'audio must stop naturally after the one-second mix');
  return { frames: 60, seconds: 2, channels: 2, sampleRate: 48000, left, right, silentTailPeak };
}

try {
  await signIn();
  result.state = 'assign_roles';
  result.roles = await assignOwnVideoRoles();
  result.state = 'editor';
  const audio = await openAndImport();
  result.state = 'reopen';
  const id = await saveReopen(audio);
  result.state = 'playback';
  await playBed();
  result.state = 'export';
  await exportTimeline(id);
  assert.deepEqual(frontendErrors, []);
  result.state = 'passed';
} catch (error) {
  result.error=String(error.stack).replaceAll(secret, '[redacted]').split('\n').slice(0,10).join('\n');
  if (result.state!=='sign_in') await page.screenshot({path:join(out,'diagnostic.png'),timeout:2500}).catch(()=>{});
  process.exitCode=1;
} finally {
  await browser.close();
  await writeFile(join(out, 'result.json'), JSON.stringify(result, null, 2) + '\n', { mode: 0o600 });
  process.stdout.write('RESULT ' + JSON.stringify({ ...result, outputDirectory: out }) + '\n');
}
