/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Independently decode real local renderer motion and script-sensitive audio; retain known output failures without metadata-only substitutes.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Verify cards change in storyboard order at their declared boundary.
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import renderer from '../routes/render-ffmpeg.js';
import types from '../routes/render-types.js';

const execute = promisify(execFile);
const CASE = 'brand-graphics:render-output-semantics';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

async function decode(file, args) {
  const { stdout } = await execute('ffmpeg', ['-hide_banner', '-nostdin', '-loglevel', 'error',
    '-i', file, ...args, 'pipe:1'], { encoding: 'buffer', timeout: 20000, maxBuffer: 16 * 1024 * 1024 });
  return stdout;
}

async function sample(directory, name, voiceover) {
  const file = join(directory, name + '.mp4');
  const input = types.validateRenderInput({ brief: 'A visibly moving introduction for this title.',
    title: 'Output acceptance', brandStyle: 'oshal', durationSec: 5, aspect: '1:1',
    voiceover, music: 'none', format: 'mp4', scenes: [
      { title: 'Violet sunrise', text: 'Over the mountains', duration: 2 },
      { title: 'Copper gardens', text: 'Open at noon', duration: 3 },
    ] });
  const rendered = await renderer.renderBrandClipToFile({}, input, types.OPEN_SWARM_KIT, file);
  const audio = await decode(file, ['-vn', '-ac', '1', '-ar', '16000', '-f', 's16le']);
  const first = await decode(file, ['-ss', '0.4', '-frames:v', '1', '-vf', 'scale=160:160', '-pix_fmt', 'rgb24', '-f', 'rawvideo']);
  const later = await decode(file, ['-ss', '3.9', '-frames:v', '1', '-vf', 'scale=160:160', '-pix_fmt', 'rgb24', '-f', 'rawvideo']);
  const settledFirst = await decode(file, ['-ss', '1.6', '-frames:v', '1', '-vf', 'scale=160:160', '-pix_fmt', 'rgb24', '-f', 'rawvideo']);
  const settledFirstLate = await decode(file, ['-ss', '1.9', '-frames:v', '1', '-vf', 'scale=160:160', '-pix_fmt', 'rgb24', '-f', 'rawvideo']);
  assert.equal(first.length, 160 * 160 * 3);
  assert.equal(later.length, first.length);
  await writeFile(join(directory, name + '.pcm'), audio);
  return { file, audio, first, later, settledFirst, settledFirstLate, rendered, sha256: hash(await readFile(file)) };
}

function temporalChange(first, later) {
  let changedPixels = 0;
  for (let offset = 0; offset < first.length; offset += 3) {
    const distance = Math.max(...[0, 1, 2].map(channel => Math.abs(first[offset + channel] - later[offset + channel])));
    if (distance > 12) changedPixels++;
  }
  return { changedPixels, totalPixels: first.length / 3, visiblyChanges: changedPixels > 25 };
}

function audioPeak(bytes) {
  assert.ok(bytes.length > 16000, 'A real decoded audio stream is required.');
  let peak = 0;
  for (let offset = 0; offset + 1 < bytes.length; offset += 2) peak = Math.max(peak, Math.abs(bytes.readInt16LE(offset)));
  return peak;
}

/** @description Check the actual local encoder, with no database, authority, model or provider doubles.
 * @param {object} options Optional retained output root. @returns {Promise<object>} Independent results and exact limits.
 */
export async function runRenderOutputAcceptance({ output } = {}) {
  if (output) await mkdir(resolve(output), { recursive: true, mode: 0o700 });
  const directory = await mkdtemp(join(output ? resolve(output) : tmpdir(), 'brand-output-'));
  try {
    const a = await sample(directory, 'script-a', 'Violet rivers bend at sunrise.');
    const b = await sample(directory, 'script-b', 'Copper gardens open at noon.');
    const silence = await sample(directory, 'no-voice-or-music', '');
    const motion = temporalChange(a.first, a.later);
    const storyboard = temporalChange(a.settledFirst, a.later);
    const firstSceneHeld = !temporalChange(a.settledFirst, a.settledFirstLate).visiblyChanges;
    assert.equal(a.settledFirst.length, a.first.length);
    assert.equal(a.settledFirstLate.length, a.first.length);
    const audio = { scriptA: hash(a.audio), scriptB: hash(b.audio),
      scriptSensitive: !a.audio.equals(b.audio), silencePeak: audioPeak(silence.audio) };
    const result = { case: CASE, state: motion.visiblyChanges && storyboard.visiblyChanges && firstSceneHeld && audio.scriptSensitive && audio.silencePeak <= 16 ? 'pass' : 'fail',
      motion, storyboard, firstSceneHeld, audio, files: [a, b, silence].map(value => ({ file: value.file, sha256: value.sha256, ...value.rendered })),
      boundary: 'Actual package FFmpeg renderer and independently decoded RGB/PCM. No account, database or provider. '
        + 'Audio sensitivity detects ignored text; it does not prove correct spoken words. Native listening or independent word recognition remains required.',
      retained: Boolean(output), ...(output ? { output: directory } : {}) };
    await writeFile(join(directory, 'result.json'), JSON.stringify(result, null, 2) + '\n');
    return result;
  } finally {
    if (!output) await rm(directory, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  assert.ok(process.argv.includes('--execute'), 'Explicit --execute required for on-demand real output acceptance.');
  const result = await runRenderOutputAcceptance({ output: process.env.OSHAL_BRAND_ACCEPTANCE_OUTPUT });
  process.stdout.write('RESULT ' + JSON.stringify(result) + '\n');
  process.exitCode = result.state === 'pass' ? 0 : 1;
}
