import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import fixtureModule from './routes-core.fixture.js';

const { startFixture, json, photo, coreRequire } = fixtureModule;
const { chromium } = coreRequire('playwright');
const sharp = coreRequire('sharp');
const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const platformRoot = [
  process.env.OSHAL_PLATFORM_ROOT,
  resolve(packageRoot, '../../oshal-kernel/platform'),
  resolve(packageRoot, '../../../oshal-kernel/platform'),
].find((p) => p && existsSync(resolve(p, 'src/shared/ui/js/editor-framework.js'))) || resolve(packageRoot, '../../oshal-kernel/platform');
const hasEditorFramework = existsSync(resolve(platformRoot, 'src/shared/ui/js/editor-framework.js'));
const e = coreRequire(resolve(packageRoot, 'routes/engine/index.js'));

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

async function mountPlatformAssets(context) {
  await context.route('**/favicon.ico', (route) => route.fulfill({ status: 204, body: '' }));
  await context.route('**/shared/ui/**', async (route) => {
    const p = new URL(route.request().url()).pathname;
    const isCss = p.endsWith('.css');
    const rel = p.replace(/^\/shared\/ui\//, 'src/shared/ui/');
    const body = await readFile(resolve(platformRoot, rel), 'utf8').catch(() => '');
    await route.fulfill({ status: 200, contentType: `${isCss ? 'text/css' : 'application/javascript'}; charset=utf-8`, body });
  });
  await context.route('**/shared/ui-debug.js', (route) => route.fulfill({ status: 200, contentType: 'application/javascript; charset=utf-8', body: '' }));
  await context.route('**/cockpit/css/themes/*.css', async (route) => {
    const file = new URL(route.request().url()).pathname.split('/').pop();
    const css = await readFile(resolve(platformRoot, 'src/pages/cockpit/css/themes', file), 'utf8').catch(() => '');
    await route.fulfill({ status: 200, contentType: 'text/css; charset=utf-8', body: css });
  });
}

async function discPhoto(rMm) {
  const w = 200, h = 200, data = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
    data.set(Math.hypot(x + 0.5 - w / 2, y + 0.5 - h / 2) < 2 * rMm ? [40, 70, 160] : [214, 200, 176], (y * w + x) * 3);
  }
  return sharp(data, { raw: { width: w, height: h, channels: 3 } }).png().toBuffer();
}

async function seedCylinderJob(fixture, title) {
  const created = await fixture.call('/jobs', json('POST', { title }));
  assert.equal(created.status, 201);
  const id = created.body.job.job_id;
  const up = await fixture.uploadPhotos(id, [['front.png', await photo(40, 50)], ['right.png', await photo(40, 50)], ['top.png', await discPhoto(20)]]);
  assert.equal(up.status, 201);
  for (const [i, view] of ['front', 'right', 'top'].entries()) {
    assert.equal((await fixture.call(`/jobs/${id}/images/${up.body.images[i].image_id}`, json('PATCH', { view }))).status, 200);
  }
  assert.equal((await fixture.call(`/jobs/${id}`, json('PATCH', { knownDimensions: [{ axis: 'z', mm: 50 }] }))).status, 200);
  const rec = await fixture.call(`/jobs/${id}/reconstruct`, json('POST', { resolution: 48, smoothIterations: 0 }));
  assert.equal(rec.status, 200);
  return { id, hullVolume: rec.body.report.gridVolumeMm3 };
}

async function cupPerspectivePng16() {
  const g = e.createOccupancyGrid({ x: 40, y: 40, z: 50 }, 0.5, 1, 0);
  for (let k = 0; k < g.nz; k += 1) for (let j = 0; j < g.ny; j += 1) for (let i = 0; i < g.nx; i += 1) {
    const p = e.voxelCenter(g, i, j, k);
    const r = Math.hypot(p.x, p.y);
    if (r < 20 && p.z > 0 && p.z < 50 && !(r < 14 && p.z > 5)) g.data[e.gridIndex(g, i, j, k)] = 1;
  }
  const rot = e.cameraRotationFromEulerDeg('top', 2.5, -2.5, 0);
  const persp = e.renderPerspectiveDepth(g, {
    width: 160, height: 160,
    intrinsics: { fx: 350, fy: 350, cx: 80, cy: 80 },
    pose: { positionMm: { x: 4, y: -4, z: 150 }, rotation: rot },
    depthKind: 'z',
  });
  const scale = 0.01;
  const samples = Uint16Array.from(persp.data, (d) => (Number.isFinite(d) ? Math.round(d / scale) : 0));
  return sharp(samples, { raw: { width: 160, height: 160, channels: 1 } }).toColourspace('grey16').png().toBuffer();
}

test('desktop 1440x900: perspective 16-bit PNG depth upload reprojects and carves the cup cavity over real HTTP routes', { timeout: 120000 }, async (t) => {
  const fixture = await startFixture();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  t.after(async () => { await context.close(); await fixture.close(); });
  await mountPlatformAssets(context);
  const page = await context.newPage(), errors = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`); });

  const { id, hullVolume } = await seedCylinderJob(fixture, 'B2 Perspective Cup');
  const pngBuffer = await cupPerspectivePng16();

  await page.goto(fixture.base + '/app');
  await page.locator('#job-list .job-item').filter({ hasText: 'B2 Perspective Cup' }).click({ timeout: 15000 });
  await page.locator('#report').filter({ hasText: /facets/ }).waitFor({ timeout: 15000 });

  // Open Advanced details containing #depth-panel
  const adv = page.locator('#depth-panel').locator('xpath=ancestor::details[1]');
  await adv.evaluate((el) => { el.open = true; });
  await page.locator('#depth-projection').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#depth-perspective-fields').isVisible(), false, 'perspective fields hidden in orthographic mode');

  await page.selectOption('#depth-projection', 'perspective');
  assert.equal(await page.locator('#depth-perspective-fields').isVisible(), true, 'perspective fields visible when selected');

  // Client-side validation catches invalid fx <= 0 before upload
  await page.locator('#depth-file').setInputFiles({ name: 'cup-persp.png', mimeType: 'image/png', buffer: pngBuffer });
  await page.fill('#depth-fx', '0');
  await page.click('#upload-depth');
  assert.match(await page.locator('#depth-note').textContent(), /fx and fy must be positive/);

  // Enter valid tilted perspective camera parameters and refine hull
  await page.selectOption('#depth-format', 'png16');
  await page.selectOption('#depth-view', 'top');
  await page.selectOption('#depth-kind', 'z');
  await page.fill('#depth-mm-per-px', '0.5');
  await page.fill('#depth-plane-mm', '');
  await page.fill('#depth-scale', '0.01');
  await page.fill('#depth-u-center', '60');
  await page.fill('#depth-v-center', '60');
  await page.fill('#depth-fx', '350');
  await page.fill('#depth-fy', '350');
  await page.fill('#depth-pos-x', '4');
  await page.fill('#depth-pos-y', '-4');
  await page.fill('#depth-pos-z', '150');
  await page.fill('#depth-pitch', '2.5');
  await page.fill('#depth-yaw', '-2.5');
  await page.fill('#depth-roll', '0');
  await page.fill('#depth-max-lean', '45');
  await page.fill('#depth-target-width', '120');
  await page.fill('#depth-target-height', '120');

  await page.click('#upload-depth');
  await page.locator('#depth-note').filter({ hasText: /reprojected top:/ }).waitFor({ timeout: 25000 });
  const noteText = await page.locator('#depth-note').textContent();
  assert.match(noteText, /lane: depth/);
  assert.match(noteText, /reprojected top: \d+ landed, 0 lean-dropped/);

  const detail = await fixture.call(`/jobs/${id}`);
  assert.equal(detail.body.job.report.lane, 'depth');
  assert.ok(detail.body.job.report.gridVolumeMm3 < hullVolume * 0.7, 'cup cavity carved into the hull');

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, `desktop 1440x900 horizontal overflow: ${overflow}px`);
  assert.deepEqual(errors, [], `zero console/page errors: ${errors.join('; ')}`);
});

test('phone 412x915: perspective depth controls render cleanly with zero overflow and >= 44px upload button', { timeout: 120000 }, async (t) => {
  const fixture = await startFixture();
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });
  t.after(async () => { await context.close(); await fixture.close(); });
  await mountPlatformAssets(context);
  const page = await context.newPage(), errors = [];
  page.on('pageerror', (err) => errors.push(`phone pageerror: ${err.message}`));
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`phone console.error: ${msg.text()}`); });

  await seedCylinderJob(fixture, 'Phone B2 Cup');
  await page.goto(fixture.base + '/app');
  if (hasEditorFramework) {
    await page.locator('.ef-shell').waitFor();
    await page.locator('.ef-panes').getByRole('button', { name: 'Objects', exact: true }).tap();
    await page.locator('#job-list .job-item').filter({ hasText: 'Phone B2 Cup' }).tap();
  } else {
    await page.locator('#job-list .job-item').filter({ hasText: 'Phone B2 Cup' }).evaluate((el) => el.click());
  }
  await page.locator('#report').filter({ hasText: /facets/ }).waitFor({ timeout: 15000 });

  const adv = page.locator('#depth-panel').locator('xpath=ancestor::details[1]');
  await adv.evaluate((el) => { el.open = true; });
  await page.selectOption('#depth-projection', 'perspective');
  await page.locator('#depth-perspective-fields').waitFor({ state: 'visible' });
  const btnBox = await page.locator('#upload-depth').boundingBox();
  assert.ok(btnBox && btnBox.height >= 44, `phone #upload-depth height >= 44px, got ${btnBox && btnBox.height}`);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, `phone 412x915 horizontal overflow: ${overflow}px`);
  assert.deepEqual(errors, [], `zero console/page errors: ${errors.join('; ')}`);
});
