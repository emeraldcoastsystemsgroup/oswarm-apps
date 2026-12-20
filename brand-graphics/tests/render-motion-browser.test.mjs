import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Module, { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const toolchain = process.env.STORE_CI_TOOLCHAIN || path.resolve(ROOT, '../scripts/toolchain');
process.env.NODE_PATH = [path.resolve(toolchain, 'node_modules'), process.env.NODE_PATH].filter(Boolean).join(':');
Module._initPaths();
const need = createRequire(path.resolve(toolchain, 'package.json'));
const express = need('express');
const { chromium } = need('playwright');
const renderer = need(path.join(ROOT, 'routes/render-ffmpeg.js'));
const types = need(path.join(ROOT, 'routes/render-types.js'));
const { createReviewRoutes } = need(path.join(ROOT, 'routes/review.js'));

const ACTOR = { issuer: 'https://issuer.test', sub: 'motion-sub', principalId: 'p-motion', tenantIds: ['t-1'], isActive: true };

function decodeFrameRgb(file, seconds) {
  return execFileSync('ffmpeg', [
    '-hide_banner', '-nostdin', '-loglevel', 'error', '-i', file,
    '-ss', String(seconds), '-frames:v', '1', '-vf', 'scale=160:160', '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1',
  ], { timeout: 20000, maxBuffer: 8 * 1024 * 1024 });
}

function countChangedPixels(a, b) {
  assert.equal(a.length, b.length);
  let changed = 0;
  for (let i = 0; i < a.length; i += 3) {
    const d = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]));
    if (d > 12) changed += 1;
  }
  return changed;
}

async function startMotionServer(t) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brand-motion-'));
  const ctx = {
    appPackageDir: ROOT,
    brandGraphicsDataDir: dataDir,
    authorization: { currentActor: () => ACTOR, authorize: async () => ({ allowed: true }) },
  };
  const app = express();
  app.use('/api/brand-graphics', createReviewRoutes(ctx));
  app.get('/api/brand-graphics/home-summary', (_q, res) => res.json({ metrics: [], items: [] }));
  app.get('/api/brand-graphics/source-projects', (_q, res) => res.json({ projects: [] }));
  app.get('/api/brand-graphics/source-project-editor.mjs', (_q, res) => res.type('text/javascript').sendFile(path.join(ROOT, 'tools/source-project-editor.mjs')));
  app.get('/api/create/brand-kit', (_q, res) => res.json({ kit: null }));
  const platform = process.env.OSHAL_PLATFORM_ROOT;
  if (platform && fs.existsSync(path.resolve(platform, 'src/shared/ui'))) {
    app.use('/shared/ui', express.static(path.resolve(platform, 'src/shared/ui')));
    app.use('/cockpit', express.static(path.resolve(platform, 'src/pages/cockpit')));
  } else {
    app.get('/cockpit/js/app-handoff.js', (_q, res) => res.type('text/javascript').send('export function receiveHandoff(){}'));
    app.get('/cockpit/js/app-workflows.js', (_q, res) => res.type('text/javascript').send('export async function requestHandoff(){}'));
    app.use('/shared/ui/css', (_q, res) => res.type('text/css').send(''));
    app.use('/ui/kernel', (_q, res) => res.type('text/javascript').send(''));
  }
  app.get('/api/swarm/apps/home-plan', (_q, res) => res.json({ apps: [] }));
  app.get('/api/vids/jobs', (_q, res) => res.json({ workers: [], jobs: [] }));
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  t.after(async () => {
    await new Promise((r) => server.close(r));
    fs.rmSync(dataDir, { recursive: true, force: true });
  });
  return { base: `http://127.0.0.1:${server.address().port}`, dataDir };
}

test('MEDIA-BRAND-MOTION-001: multi-scene clips show kinetic entrance, held plateau, and stepped scene transition', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'brand-motion-multi-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'multi.mp4');
  const input = types.validateRenderInput({
    title: 'Kinetic Multi Scene',
    brief: 'A multi-scene kinetic motion clip.',
    brandStyle: 'oshal',
    durationSec: 5,
    aspect: '1:1',
    voiceover: '',
    music: 'none',
    scenes: [
      { title: 'Violet sunrise', text: 'Over the ridge', duration: 2 },
      { title: 'Copper gardens', text: 'Open at noon', duration: 3 },
    ],
  });
  await renderer.renderBrandClipToFile({}, input, types.OPEN_SWARM_KIT, file);
  const f04 = decodeFrameRgb(file, 0.4);
  const f16 = decodeFrameRgb(file, 1.6);
  const f19 = decodeFrameRgb(file, 1.9);
  const f39 = decodeFrameRgb(file, 3.9);
  assert.ok(countChangedPixels(f04, f16) > 50, 'opening kinetic slide-up entrance visibly moves (0.4s -> 1.6s)');
  assert.ok(countChangedPixels(f16, f19) <= 25, 'settled first scene holds cleanly before boundary (1.6s -> 1.9s)');
  assert.ok(countChangedPixels(f16, f39) > 200, 'second scene & stepped accent progress bar visibly change (1.6s -> 3.9s)');
  assert.ok(countChangedPixels(f04, f39) > 200, 'overall decoded clip visibly changes (0.4s -> 3.9s)');
});

test('MEDIA-BRAND-MOTION-001: single-scene clips animate across opening entrance and closing callout beat', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'brand-motion-single-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'single.mp4');
  const input = types.validateRenderInput({
    title: 'Single Beat Opener',
    brief: 'A brief without explicit storyboard scenes still moves across beats.',
    brandStyle: 'oshal',
    durationSec: 5,
    aspect: '16:9',
    voiceover: '',
    music: 'none',
    scenes: [],
  });
  await renderer.renderBrandClipToFile({}, input, types.OPEN_SWARM_KIT, file);
  const f04 = decodeFrameRgb(file, 0.4);
  const f16 = decodeFrameRgb(file, 1.6);
  const f39 = decodeFrameRgb(file, 3.9);
  assert.ok(countChangedPixels(f04, f16) > 50, 'single-scene opening entrance visibly moves (0.4s -> 1.6s)');
  assert.ok(countChangedPixels(f16, f39) > 200, 'single-scene closing callout & accent expansion visibly move (1.6s -> 3.9s)');
  assert.ok(countChangedPixels(f04, f39) > 200, 'single-scene decoded clip visibly changes (0.4s -> 3.9s)');
});

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

test('Browser (1440x900 & 412x915): render, preview, and download produce a visibly moving MP4 with >= 44px phone controls', async (t) => {
  const { base, dataDir } = await startMotionServer(t);
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  t.after(() => desktop.close());
  const page = await desktop.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(15000);
  await page.goto(`${base}/api/brand-graphics/review`);
  await page.locator('#title').fill('Kinetic Launch Clip');
  await page.locator('#notes').fill('Crisp kinetic brand opener with smooth closing callout.');
  await page.locator('#durationSec').fill('5');
  await page.locator('#aspect').selectOption('1:1');
  await page.locator('#render').click();
  await page.locator('#status').filter({ hasText: 'Brand clip rendered' }).waitFor();
  const video = page.locator('#records video.brand-preview-video').first();
  await video.waitFor({ state: 'visible' });
  const dlHref = await page.locator('#records a.brand-download').first().getAttribute('href');
  assert.match(dlHref, /^\/api\/brand-graphics\/renders\/[0-9a-f-]+\/download\?download=1$/);
  const mp4File = path.join(dataDir, 'downloaded.mp4');
  fs.writeFileSync(mp4File, Buffer.from(await (await fetch(`${base}${dlHref}`)).arrayBuffer()));
  assert.ok(countChangedPixels(decodeFrameRgb(mp4File, 0.4), decodeFrameRgb(mp4File, 3.9)) > 200,
    'downloaded browser MP4 visibly moves between 0.4s and 3.9s');
  assert.deepEqual(errors, []);

  const phone = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });
  t.after(() => phone.close());
  const mPage = await phone.newPage();
  const mErrors = [];
  mPage.on('pageerror', (e) => mErrors.push(e.message));
  await mPage.goto(`${base}/api/brand-graphics/review`);
  await mPage.locator('#render').waitFor({ state: 'visible' });
  const metrics = await mPage.evaluate(() => {
    const overflow = document.documentElement.scrollWidth > window.innerWidth + 1;
    const renderH = document.getElementById('render')?.getBoundingClientRect().height || 0;
    const titleH = document.getElementById('title')?.getBoundingClientRect().height || 0;
    return { overflow, renderH, titleH };
  });
  assert.equal(metrics.overflow, false, 'zero horizontal overflow at 412x915');
  assert.ok(metrics.renderH >= 44, `render button >= 44px on phone (got ${metrics.renderH})`);
  assert.ok(metrics.titleH >= 44, `title input >= 44px on phone (got ${metrics.titleH})`);
  assert.deepEqual(mErrors, []);
});
