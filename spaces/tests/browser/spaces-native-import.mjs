/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Replay Native capture import, viewing, download and person isolation from the signed-in cockpit.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Verify a packed model at the Native viewer transport limit with the same browser flow.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Verify an idle viewer stops drawing and a phone drag updates the 3D view.
 */
import assert from 'node:assert/strict';
import { lstat, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const [journal, toolchain] = process.argv.slice(2);
assert.equal((await lstat(journal)).mode & 0o077, 0);
const { origin, owner, other, saved, dense } = JSON.parse(await readFile(journal, 'utf8'));
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
assert.ok(!['38788', '38798'].includes(new URL(origin).port));
const { chromium } = createRequire(toolchain)('playwright');
const browser = await chromium.launch({
  executablePath: '/usr/bin/google-chrome-stable',
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const viewport = { width: 390, height: 844 };
const points = dense ? 262144 : 3;
const fixture = dense ? binaryRoom() : Buffer.from([
  'ply', 'format ascii 1.0', 'element vertex 3',
  'property float x', 'property float y', 'property float z',
  'property uchar red', 'property uchar green', 'property uchar blue', 'end_header',
  '0 0 0 255 0 0', '1 0 0 0 255 0', '0 2 0 0 0 255', '',
].join('\n'));
const title = 'Three-point QA room';
const deniedWrites = [];

function binaryRoom() {
  const header = Buffer.from([
    'ply', 'format binary_little_endian 1.0', 'element vertex ' + points,
    'property float x', 'property float y', 'property float z', 'end_header', '',
  ].join('\n'));
  const coordinates = Buffer.alloc(points * 12);
  for (let i = 0; i < points; i++) {
    const offset = i * 12;
    coordinates.writeFloatLE(i % 512, offset);
    coordinates.writeFloatLE(i >> 9, offset + 4);
    coordinates.writeFloatLE(i % 31, offset + 8);
  }
  coordinates.writeFloatLE(2, 28);
  return Buffer.concat([header, coordinates]);
}

async function login(token, { mayImport = false, mayDelete = null } = {}) {
  const context = await browser.newContext({ viewport, hasTouch: true });
  context.setDefaultTimeout(10000);
  await context.addInitScript(() => {
    if (location.pathname !== '/api/spaces/viewer' || !window.WebGL2RenderingContext) return;
    const prototype = WebGL2RenderingContext.prototype;
    const draw = prototype.drawArraysInstanced;
    window.viewerDraws = 0;
    prototype.drawArraysInstanced = function (...args) {
      window.viewerDraws++;
      return draw.apply(this, args);
    };
  });
  await context.route('**/*', route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    if (request.method() === 'GET') return route.continue();
    if (request.method() === 'POST' && url.pathname === '/api/cockpit/recents') return route.continue();
    if (mayImport && request.method() === 'POST' && url.pathname === '/api/spaces/scans/import') return route.continue();
    if (mayDelete && request.method() === 'DELETE' && url.pathname === '/api/spaces/scans/' + mayDelete) return route.continue();
    deniedWrites.push(request.method() + ' ' + url.pathname);
    return route.abort();
  });
  const session = await context.request.post(origin + '/sessions', { data: { token }, maxRedirects: 0 });
  assert.equal(session.status(), 201);
  const page = await context.newPage();
  return { page, frame: page.frameLocator('iframe[src^="/api/spaces/app"]') };
}

function readApp({ frame }, path) {
  return frame.locator('body').evaluate(async (_body, path) => {
    const reply = await fetch(path, { credentials: 'same-origin', cache: 'no-store' });
    return { status: reply.status, body: await reply.json().catch(() => ({})) };
  }, path);
}

async function openApp({ page, frame }) {
  const listing = page.waitForResponse(reply => new URL(reply.url()).pathname === '/api/spaces/scans');
  listing.catch(() => {});
  assert.equal((await page.goto(origin + '/cockpit/?app=spaces', { waitUntil: 'domcontentloaded' })).status(), 200);
  const reply = await listing;
  assert.equal(reply.status(), 200, await reply.text());
  const result = await reply.json();
  assert.equal(result.importConfigured, true, JSON.stringify(result));
  assert.equal(result.configured, false);
  assert.equal(await frame.locator('#submit-btn').isDisabled(), true);
  await frame.locator('#model:enabled').waitFor();
  return result.scans;
}

async function importModel({ page, frame }) {
  await frame.locator('#title').fill(title);
  await frame.locator('#model').setInputFiles({ name: 'room.ply', mimeType: 'application/octet-stream', buffer: fixture });
  const created = page.waitForResponse(reply => new URL(reply.url()).pathname === '/api/spaces/scans/import');
  created.catch(() => {});
  await frame.getByRole('button', { name: 'Import scan' }).click();
  const reply = await created;
  assert.equal(reply.status(), 201, await reply.text());
  const { scan } = await reply.json();
  assert.equal(scan.title, title);
  assert.equal(scan.gaussianCount, points);
  return scan.id;
}

async function viewAndDownload({ page, frame }, id) {
  const model = page.waitForResponse(reply => new URL(reply.url()).pathname === '/api/spaces/scans/' + id + '/artifact');
  model.catch(() => {});
  await frame.getByText(title, { exact: true }).waitFor();
  await frame.getByRole('button', { name: 'Open 3D scene' }).click();
  const reply = await model;
  assert.equal(reply.status(), 200);
  const bytes = await reply.body();
  assert.equal(bytes.length, points * 32);
  assert.equal(bytes.readFloatLE(32), 1);
  assert.equal(bytes.readFloatLE(68), 2);
  const viewer = frame.frameLocator('#viewer');
  const count = viewer.locator('#stats .count');
  await count.filter({ hasText: points.toLocaleString('en-US') }).waitFor();
  const touchOrbit = await checkTouchOrbit(page, viewer.locator('canvas'));
  const downloading = page.waitForEvent('download');
  downloading.catch(() => {});
  await frame.getByRole('link', { name: /Download model/ }).click();
  const download = await downloading;
  assert.equal(download.suggestedFilename(), 'room.ply');
  const original = await readFile(await download.path());
  assert.deepEqual(original, fixture);
  return { viewerBytes: bytes.length, originalBytes: original.length, filename: download.suggestedFilename(), gaussians: points, touchOrbit };
}

async function checkTouchOrbit(page, canvas) {
  await canvas.scrollIntoViewIfNeeded();
  const still = await canvas.evaluate(async () => {
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    const before = window.viewerDraws;
    await new Promise(resolve => setTimeout(resolve, 150));
    return { before, after: window.viewerDraws };
  });
  assert.ok(still.before > 0);
  assert.equal(still.after, still.before, 'The stationary viewer keeps one rendered view');
  const { x, y, width, height } = await canvas.boundingBox();
  const point = { x: Math.floor(x + width / 2), y: Math.floor(y + height / 2) };
  const device = await page.context().newCDPSession(page);
  await device.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
  await device.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...point, x: point.x + 35 }] });
  await device.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  const after = await canvas.evaluate(async () => {
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    return window.viewerDraws;
  });
  assert.ok(after > still.after, 'A touch drag redraws the orbited view');
  return true;
}

async function compareOwner(access, id) {
  const list = await openApp(access);
  assert.deepEqual(list, []);
  const replies = {};
  for (const suffix of ['', '/artifact', '/geometry']) {
    const response = await readApp(access, '/api/spaces/scans/' + id + suffix);
    assert.equal(response.status, 404, JSON.stringify(response));
    replies[suffix || '/metadata'] = response.status;
  }
  return replies;
}

async function deleteCapture(access, id) {
  const { page, frame } = access;
  page.once('dialog', dialog => dialog.accept());
  const removed = page.waitForResponse(reply => reply.request().method() === 'DELETE'
    && new URL(reply.url()).pathname === '/api/spaces/scans/' + id);
  removed.catch(() => {});
  await frame.getByRole('button', { name: 'Delete capture' }).click();
  assert.equal((await removed).status(), 200);
  assert.deepEqual(await openApp(access), []);
  const artifact = await readApp(access, '/api/spaces/scans/' + id + '/artifact');
  assert.equal(artifact.status, 404);
  return true;
}

try {
  const access = await login(owner, { mayImport: !saved, mayDelete: saved });
  const first = await openApp(access);
  if (!saved) assert.deepEqual(first, []);
  const id = saved || await importModel(access);
  const rows = await openApp(access);
  assert.deepEqual(rows.map(row => row.id), [id]);
  const downloaded = await viewAndDownload(access, id);
  const summary = await readApp(access, '/api/spaces/home-summary');
  assert.equal(summary.status, 200, JSON.stringify(summary));
  assert.equal(summary.body.metrics.find(metric => metric.id === 'scans-ready').value, '1');
  const otherActor = await compareOwner(await login(other), id);
  const deleted = saved ? await deleteCapture(access, id) : false;
  assert.deepEqual(deniedWrites, []);
  console.log(JSON.stringify({ id, viewport, ...downloaded, otherActor, reopened: true, restarted: Boolean(saved), deleted }));
} finally {
  await browser.close();
}
