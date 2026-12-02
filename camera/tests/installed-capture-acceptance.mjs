#!/usr/bin/env node
/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Test installed Camera controls with native sessions and an explicit generated camera, independently decode downloads and revoke the exact test session.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Capture through the signed-in cockpit, compare each repeat download and reopen the saved files after reload.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, writeFile, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const CASE_ID = 'camera:installed-generated-capture';
const COCKPIT_PATH = '/cockpit/?app=camera';
const CAMERA_FRAME = 'iframe[src^="/api/camera/app"]';
const SHAPES = [
  { name: 'desktop', viewport: { width: 1440, height: 900 } },
  { name: 'phone', viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true },
];

function execute(program, args) {
  const result = spawnSync(program, args, { timeout: 20000, maxBuffer: 2 * 1024 * 1024 });
  assert.equal(result.status, 0, program + ': ' + (result.error?.message || result.stderr?.toString()));
  return result.stdout;
}

async function inspect(file, mode) {
  const bytes = await readFile(file);
  assert.ok(bytes.length > 1000 && bytes.length < 32 * 1024 * 1024);
  const meta = JSON.parse(execute('ffprobe', ['-v', 'error', '-count_frames', '-show_entries',
    'stream=codec_name,width,height,nb_read_frames,r_frame_rate:format=duration', '-of', 'json', file]));
  const stream = meta.streams[0];
  assert.ok(stream.width >= 320 && stream.height >= 240);
  if (mode === 'Photo') assert.equal(stream.codec_name, 'png');
  else assert.ok(['vp8', 'vp9', 'h264'].includes(stream.codec_name));
  const frames = Number(stream.nb_read_frames);
  assert.ok(frames >= (mode === 'Photo' ? 1 : 2));
  const pixels = execute('ffmpeg', ['-v', 'error', '-i', file, '-vf', 'scale=16:16',
    '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1']);
  assert.equal(pixels.length, 768);
  assert.ok(new Set(pixels).size > 16, 'the decoded generated camera frame has actual image content');
  return { file, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'),
    codec: stream.codec_name, width: stream.width, height: stream.height, frames,
    duration: Number.isFinite(Number(meta.format.duration)) ? Number(meta.format.duration) : null };
}

async function capture(page, camera, shape, mode, output) {
  const activate = locator => shape.hasTouch ? locator.tap() : locator.click();
  await activate(camera.getByRole('button', { name: mode, exact: true }));
  const pending = page.waitForEvent('download', { timeout: 30000 });
  await activate(camera.locator('#btnShutter'));
  if (mode !== 'Photo') {
    await page.waitForTimeout(mode === 'Video' ? 1500 : 3400);
    await activate(camera.locator('#btnShutter'));
  }
  const download = await pending;
  const name = download.suggestedFilename();
  assert.match(name, mode === 'Photo' ? /^photo-.*\.png$/ : /\.(webm|mp4)$/);
  const file = join(output, shape.name + '-' + mode.toLowerCase() + '-' + name);
  await download.saveAs(file);
  return { mode, filename: name, ...await inspect(file, mode) };
}

async function compareRepeatDownloads(page, camera, artifacts, activate) {
  const links = camera.locator('#localStrip .strip-item');
  assert.equal(await links.count(), artifacts.length);
  for (const [index, artifact] of [...artifacts].reverse().entries()) {
    const pending = page.waitForEvent('download', { timeout: 10000 });
    await activate(links.nth(index));
    const download = await pending;
    assert.equal(download.suggestedFilename(), artifact.filename);
    assert.deepEqual(await readFile(await download.path()), await readFile(artifact.file));
  }
}

async function reopenSavedDownloads(page, camera, artifacts, activate) {
  await page.reload();
  await camera.locator('#stage.live video').waitFor({ state: 'visible' });
  await activate(camera.locator('#btnLocalStop'));
  assert.equal(await camera.locator('#localVideo').evaluate(node => node.srcObject), null);
  assert.equal(await camera.locator('#localStrip .strip-item').count(), 0);
  for (const artifact of artifacts) {
    const reopened = await inspect(artifact.file, artifact.mode);
    assert.equal(reopened.sha256, artifact.sha256);
    assert.equal(reopened.frames, artifact.frames);
  }
}

async function captureFailure(page, shape, output, errors, commands) {
  await page.screenshot({ path: join(output, shape.name + '-failure.png'), fullPage: true });
  await writeFile(join(output, shape.name + '-failure.json'), JSON.stringify({
    url: page.url(), errors, commands, text: (await page.locator('body').innerText()).slice(0, 3000),
  }, null, 2) + '\n');
}

async function cameraPage(browser, shape, base, state, output) {
  const context = await browser.newContext({ ...shape, storageState: state,
    acceptDownloads: true, permissions: ['camera'] });
  const page = await context.newPage(), errors = [], commands = [], dialogs = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('dialog', dialog => { dialogs.push(dialog.type()); void dialog.dismiss(); });
  page.on('request', request => {
    if (request.method() !== 'GET' && new URL(request.url()).pathname.startsWith('/api/camera/')) commands.push(request.method() + ' ' + new URL(request.url()).pathname);
  });
  try {
    await page.goto(base + COCKPIT_PATH);
    const camera = page.frameLocator(CAMERA_FRAME);
    await camera.locator('#stage.live video').waitFor({ state: 'visible' });
    assert.match(await page.locator(CAMERA_FRAME).getAttribute('sandbox'), /\ballow-downloads\b/);
    const frame = page.frames().find(frame => new URL(frame.url()).pathname === '/api/camera/app');
    assert.ok(frame);
    await frame.waitForFunction(() => document.getElementById('localVideo')?.videoWidth > 0);
    assert.equal(await camera.locator('#btnConnect').isVisible(), false, 'no remote-camera controls with no registered node');
    const artifacts = [];
    for (const mode of ['Photo', 'Video', 'Timelapse']) artifacts.push(await capture(page, camera, shape, mode, output));
    const activate = locator => shape.hasTouch ? locator.tap() : locator.click();
    await compareRepeatDownloads(page, camera, artifacts, activate);
    await activate(camera.locator('#btnMore')); await activate(camera.locator('#menuClear'));
    assert.equal(await camera.locator('#deleteConfirm').evaluate(node => node.open), true);
    await activate(camera.locator('#btnDeleteConfirm'));
    assert.equal(await camera.locator('#localStrip .strip-item').count(), 0);
    await activate(camera.locator('#btnLocalStop'));
    assert.equal(await camera.locator('#localVideo').evaluate(node => node.srcObject), null);
    assert.ok(await frame.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await reopenSavedDownloads(page, camera, artifacts, activate);
    await page.screenshot({ path: join(output, shape.name + '.png'), fullPage: true });
    assert.deepEqual(errors, []); assert.deepEqual(commands, []); assert.deepEqual(dialogs, []);
    return { viewport: shape.viewport, touch: Boolean(shape.hasTouch), entry: COCKPIT_PATH, artifacts, errors,
      repeatDownloadsMatched: artifacts.length, reopenedAfterCockpitReload: artifacts.length, remoteCommands: commands };
  } catch (error) {
    await captureFailure(page, shape, output, errors, commands);
    throw error;
  } finally { await context.close(); }
}

async function installation(base, token) {
  const options = { headers: { authorization: 'Bearer ' + token }, redirect: 'error', signal: AbortSignal.timeout(15000) };
  const fleet = await fetch(base + '/api/camera/fleet', options);
  assert.equal(fleet.status, 200); const current = await fleet.json();
  assert.deepEqual(current.fleet, [], 'this acceptance is restricted to a deployment with no remote camera node');
  const smoke = await fetch(base + '/api/camera/_smoke', options);
  assert.equal(smoke.status, 200); const identity = await smoke.json();
  assert.equal(identity.package, 'camera'); return { fleet: current, version: identity.version };
}

/**
 * @description Exercise the installed local-capture workflow with genuine native admission and an explicitly generated media device.
 * @param {object} options Base origin, existing authorized token, proof root and pinned Playwright toolchain.
 * @returns {Promise<object>} Actual downloads, independent decode results and exact native-session cleanup.
 */
export async function runInstalledCamera({ base, token, output, toolchain }) {
  const origin = new URL(base);
  assert.ok(origin.protocol === 'https:' || origin.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname));
  assert.ok(!origin.username && !origin.password && !origin.search && !origin.hash && origin.pathname === '/');
  base = origin.origin; assert.ok(token && output && toolchain);
  execute('ffprobe', ['-version']); execute('ffmpeg', ['-version']);
  await mkdir(output, { recursive: true, mode: 0o700 });
  const directory = await mkdtemp(join(resolve(output), 'camera-installed-'));
  const result = { case: CASE_ID, state: 'fail', output: directory, cleanupErrors: [], evidence: [] };
  const require = createRequire(join(resolve(toolchain), 'package.json'));
  let browser, context, session;
  try {
    Object.assign(result, await installation(base, token));
    browser = await require('playwright').chromium.launch({ headless: true,
      args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
    context = await browser.newContext();
    const response = await context.request.post(base + '/sessions', { data: { token } });
    assert.equal(response.status(), 201); session = (await response.json()).session;
    assert.ok(typeof session === 'string' && session.length > 10);
    assert.notEqual(session, token, 'cleanup may revoke only the newly minted native session');
    await writeFile(join(directory, 'recovery.private.json'), JSON.stringify({ base, session }), { mode: 0o600 });
    const state = await context.storageState();
    for (const shape of SHAPES) result.evidence.push(await cameraPage(browser, shape, base, state, directory));
  } catch (error) { result.failure = String(error.message).replaceAll(token, '[redacted]'); }
  if (session) try {
    const revoked = await fetch(base + '/sessions', { method: 'DELETE', headers: { authorization: 'Bearer ' + session }, redirect: 'error', signal: AbortSignal.timeout(15000) });
    assert.equal(revoked.status, 200);
    const refused = await fetch(base + '/api/camera/fleet', { headers: { authorization: 'Bearer ' + session }, redirect: 'error', signal: AbortSignal.timeout(15000) });
    assert.equal(refused.status, 401);
  } catch { result.cleanupErrors.push('native session revocation'); }
  for (const item of [context, browser]) try { await item?.close(); } catch { result.cleanupErrors.push('browser cleanup'); }
  if (!result.failure && !result.cleanupErrors.length) result.state = 'pass';
  if (!result.cleanupErrors.length) await unlink(join(directory, 'recovery.private.json')).catch(() => {});
  result.boundary = 'Installed Camera and native session under an existing authorized actor. Camera frames come only from the explicit Chromium generated device. No physical camera, remote-camera command, provider, new person or role grant.';
  await writeFile(join(directory, 'result.json'), JSON.stringify(result, null, 2) + '\n', { mode: 0o600 });
  return result;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  assert.ok(process.argv.includes('--execute'), 'Explicit --execute required.');
  const env = process.env;
  const result = await runInstalledCamera({ base: env.OSHAL_CAMERA_ACCEPTANCE_BASE_URL || 'http://127.0.0.1:38788',
    token: env.OSHAL_CAMERA_ACCEPTANCE_TOKEN, output: env.OSHAL_CAMERA_ACCEPTANCE_OUTPUT, toolchain: env.STORE_CI_TOOLCHAIN });
  process.stdout.write('RESULT ' + JSON.stringify(result) + '\n'); process.exitCode = result.state === 'pass' ? 0 : 1;
}
