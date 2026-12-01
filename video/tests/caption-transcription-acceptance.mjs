/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Drive the real configured local recognizer through the source fixture’s explicit speech port.
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Send genuine generated speech uploads without transcript sidecars through real caption HTTP/SQL and require the spoken words, bounded cues, silence and saved-state recovery.
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { startPostgres } from './video-editor-postgres.fixture.mjs';
import { loadCompiled, mediaForm, startApi, timeline } from './video-editor.fixture.mjs';
import { migrateMultitrack, applyMultitrack } from '../tools/editor/multitrack-model.mjs';

const execute = promisify(execFile), CASE = 'video:caption-transcription-acceptance';
const { probeWithFfprobe } = loadCompiled('video-editor-media.js');
const SCRIPTS = [
  { name: 'take-a', text: 'Violet rivers bend at sunrise', words: ['violet', 'rivers', 'sunrise'] },
  { name: 'take-b', text: 'Copper gardens open at noon', words: ['copper', 'gardens', 'noon'] },
  { name: 'take-c', text: '', words: [] },
];

async function realClip(directory, sample) {
  const file = join(directory, sample.name + '.mp4');
  const audio = sample.text ? `flite=text='${sample.text}':voice=slt` : 'anullsrc=channel_layout=stereo:sample_rate=48000:d=6';
  await execute('ffmpeg', ['-hide_banner', '-nostdin', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', 'color=c=0x1e293b:s=320x180:r=30:d=6', '-f', 'lavfi', '-i', audio,
    '-filter_complex', '[1:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,apad=whole_dur=6,atrim=duration=6[a]',
    '-map', '0:v', '-map', '[a]', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-frames:v', '180',
    '-c:a', 'aac', '-ar', '48000', '-ac', '2', file], { timeout: 30000 });
  const { stdout } = await execute('ffmpeg', ['-hide_banner', '-nostdin', '-loglevel', 'error',
    '-i', file, '-vn', '-ac', '1', '-ar', '16000', '-f', 's16le', 'pipe:1'],
  { encoding: 'buffer', timeout: 20000, maxBuffer: 2 * 1024 * 1024 });
  let peak = 0;
  for (let offset = 0; offset + 1 < stdout.length; offset += 2) peak = Math.max(peak, Math.abs(stdout.readInt16LE(offset)));
  assert.ok(stdout.length >= 16000 * 5 * 2);
  assert.ok(sample.text ? peak > 100 : peak <= 16, 'Independent decoded speech/silence control failed.');
  return { bytes: await readFile(file), peak };
}

async function inspectSample(api, directory, sample) {
  const clip = await realClip(directory, sample);
  const uploaded = await api.call('/editor/media?kind=video', 'POST', mediaForm(clip.bytes, sample.name + '.mp4'));
  assert.equal(uploaded.status, 201);
  const media = uploaded.body.media, document = timeline('Unrelated upload', {
    v1: { kind: 'video', asset: media.id, name: 'Unrelated clip', frames: media.frames, width: 320, height: 180, audio: true },
  }, [{ id: 's1', source: 'v1', in: 0, out: media.frames, volume: 100 }]);
  const answer = await api.call('/editor/auto-captions', 'POST', { document });
  assert.equal(answer.status, 200); assert.ok(Array.isArray(answer.body.cues));
  const cues = answer.body.cues, text = cues.map(c => c.text).join(' ').toLowerCase();
  const bounded = cues.every(c => Number.isInteger(c.start) && Number.isInteger(c.end) && c.start >= 0 && c.end > c.start && c.end <= media.frames);
  const savedDocument = applyMultitrack(migrateMultitrack(document), { type: 'setCaptions', cues });
  const saved = await api.call('/editor/projects', 'POST', { title: savedDocument.name, document: savedDocument });
  assert.equal(saved.status, 201, JSON.stringify(saved.body));
  const reopened = await api.call('/editor/projects/' + saved.body.project.id);
  assert.equal(reopened.status, 200); assert.deepEqual(reopened.body.project.document.captions, savedDocument.captions);
  const foreign = await api.call('/editor/auto-captions', 'POST', { document }, 'bob');
  assert.ok([403, 404].includes(foreign.status), 'Foreign media cannot be captioned.');
  return { name: sample.name, expected: sample.text, text, cues, bounded, peak: clip.peak,
    wordChecks: Object.fromEntries(sample.words.map(word => [word, text.includes(word)])),
    state: bounded && (sample.text ? sample.words.every(word => text.includes(word)) : cues.length === 0) ? 'pass' : 'fail',
    savedAndReopened: true, foreignRefused: true };
}

/** @description Require actual transcription from unknown uploaded audio, without using the in-app TTS transcript cache.
 * @param {object} options Optional retained output root. @returns {Promise<object>} Real caption-output results and boundaries.
 */
function localSpeech(url, key) {
  assert.ok(url && key, 'Set the local recognizer URL and its test/service key for the measured speech check.');
  const target = new URL(url);
  assert.equal(target.protocol, 'http:');
  assert.ok(['127.0.0.1', 'localhost'].includes(target.hostname), 'The synthetic fixture only calls loopback speech.');
  return async (name, input) => {
    assert.equal(name, 'voice.transcribe');
    const audio = Buffer.from(input.audioBase64, 'base64');
    assert.equal(audio.toString('ascii', 0, 4), 'RIFF');
    const response = await fetch(target, { method: 'POST', signal: AbortSignal.timeout(120000),
      headers: { 'content-type': input.mimeType, 'x-speaker-service-key': key }, body: audio });
    const value = await response.json();
    if (response.status === 422 && value.error === 'no_speech_detected') return { segments: [], measuredSilence: true };
    assert.ok(response.ok, 'The configured local recognizer returned HTTP ' + response.status);
    return value;
  };
}

export async function runCaptionTranscriptionAcceptance({ output, url, key } = {}) {
  const intent = localSpeech(url, key);
  if (output) await mkdir(resolve(output), { recursive: true, mode: 0o700 });
  const directory = await mkdtemp(join(output ? resolve(output) : tmpdir(), 'video-caption-'));
  const cleanups = [], fixture = { after: fn => cleanups.push(fn) };
  try {
    const database = await startPostgres(fn => cleanups.push(fn));
    const api = await startApi(fixture, database.pool, { prober: probeWithFfprobe, intent });
    const samples = [];
    for (const sample of SCRIPTS) samples.push(await inspectSample(api, directory, sample));
    const result = { case: CASE, state: samples.every(s => s.state === 'pass') ? 'pass' : 'fail', samples,
      boundary: 'Actual FFmpeg/flite speech and silent uploads, real source HTTP/owner-RLS SQL and saved captions; '
        + 'installed local recognizer behind a named fixture intent seam. No in-app TTS transcript cache or native browser account.',
      retained: Boolean(output), ...(output ? { output: directory } : {}) };
    await writeFile(join(directory, 'result.json'), JSON.stringify(result, null, 2) + '\n');
    return result;
  } finally {
    const errors = [];
    for (const cleanup of cleanups.reverse()) { try { await cleanup(); } catch (error) { errors.push(error); } }
    if (!output) await rm(directory, { recursive: true, force: true });
    if (errors.length) throw new AggregateError(errors, 'Caption fixture cleanup failed.');
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  assert.ok(process.argv.includes('--execute'), 'Explicit --execute required for real caption output acceptance.');
  const result = await runCaptionTranscriptionAcceptance({ output: process.env.OSHAL_VIDEO_CAPTION_ACCEPTANCE_OUTPUT,
    url: process.env.OSHAL_VIDEO_CAPTION_STT_URL, key: process.env.OSHAL_VIDEO_CAPTION_STT_KEY });
  process.stdout.write('RESULT ' + JSON.stringify(result) + '\n');
  process.exitCode = result.state === 'pass' ? 0 : 1;
}
