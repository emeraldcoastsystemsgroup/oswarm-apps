import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Module, { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pkgDir = path.resolve(here, '..');
const repoRoot = path.resolve(pkgDir, '..');
const toolchainDir = process.env.STORE_CI_TOOLCHAIN || path.join(repoRoot, 'scripts', 'toolchain');
process.env.NODE_PATH = [path.join(toolchainDir, 'node_modules'), process.env.NODE_PATH].filter(Boolean).join(path.delimiter);
Module._initPaths();
const tcRequire = createRequire(path.join(toolchainDir, 'package.json'));
const express = tcRequire('express');
const { chromium } = tcRequire('playwright');
const pkgRequire = createRequire(import.meta.url);

const { saveRenderJob } = pkgRequire('../routes/render-store.js');
const { createReviewRoutes } = pkgRequire('../routes/review.js');

function seedJobs(dataDir) {
  const owner = { issuer: 'https://brand-e2e.test', sub: 'creator-1' };
  const baseKit = {
    brandStyle: 'my-brand',
    brandName: 'Northwind Studio',
    primaryColor: '#00a3ff',
    accentColor: '#38bdf8',
    backgroundColor: '#081226',
    logoRef: null,
    source: 'saved-brand-kit',
  };
  saveRenderJob(owner, {
    id: '11111111-1111-4111-8111-111111111111',
    status: 'done',
    title: 'Launch Intro Wide',
    brief: 'Opening brand reveal',
    sourceLink: '',
    brandMode: 'intro',
    voiceover: '',
    music: 'broadcast-sting',
    brandStyle: 'my-brand',
    brandKit: baseKit,
    durationSec: 10,
    aspect: '16:9',
    width: 1280,
    height: 720,
    format: 'mp4',
    fileName: 'launch-intro-16x9.mp4',
    fileBytes: 12000,
    previewUrl: '/api/brand-graphics/renders/11111111-1111-4111-8111-111111111111/download',
    downloadUrl: '/api/brand-graphics/renders/11111111-1111-4111-8111-111111111111/download?download=1',
    renderer: 'local-ffmpeg',
    createdAt: '2026-12-19T10:00:00Z',
    updatedAt: '2026-12-19T10:01:00Z',
  }, dataDir);
  saveRenderJob(owner, {
    id: '22222222-2222-4222-8222-222222222222',
    status: 'failed',
    title: 'Social Teaser Cut',
    brief: 'Vertical social teaser',
    sourceLink: '',
    brandMode: 'graphic',
    voiceover: '',
    music: 'clean-pulse',
    brandStyle: 'oshal',
    brandKit: { ...baseKit, brandStyle: 'oshal', brandName: 'Open Swarm' },
    durationSec: 6,
    aspect: '9:16',
    width: 720,
    height: 1280,
    format: 'mp4',
    fileName: 'social-teaser-9x16.mp4',
    fileBytes: 0,
    previewUrl: '/api/brand-graphics/renders/22222222-2222-4222-8222-222222222222/download',
    downloadUrl: '/api/brand-graphics/renders/22222222-2222-4222-8222-222222222222/download?download=1',
    renderer: 'local-ffmpeg',
    createdAt: '2026-12-19T10:02:00Z',
    updatedAt: '2026-12-19T10:03:00Z',
  }, dataDir);
}

function startServer(t, dataDir) {
  const app = express();
  app.use((req, _res, next) => {
    req.oidc = { user: { sub: 'creator-1', iss: 'https://brand-e2e.test' }, isAuthenticated: () => true };
    next();
  });
  app.get('/shared/ui/css/:file', (_req, res) => res.type('text/css').send(''));
  app.get('/shared/ui/js/surface-theme.js', (_req, res) => res.type('application/javascript').send(''));
  app.get('/shared/ui/js/app-view.js', (_req, res) => res.type('application/javascript').send(
    'window.AppView={active:()=>new URLSearchParams(location.search).has("audience"),boot:(c)=>{if(window.AppView.active()){document.documentElement.dataset.audience=c.app;}},when:(v)=>v};',
  ));
  app.get('/shared/ui/js/editor-foundation.js', (_req, res) => res.status(404).end());
  app.get('/cockpit/js/:file', (_req, res) => res.type('application/javascript').send('export function receiveHandoff(){} export async function requestHandoff(){}'));
  app.get('/ui/kernel/table.js', (_req, res) => res.type('application/javascript').send(''));
  app.get('/api/brand-graphics/home-summary', (_req, res) => res.json({ metrics: [], items: [] }));
  app.get('/api/create/brand-kit', (_req, res) => res.status(404).json({ error: 'not_installed' }));
  app.use('/api/brand-graphics', createReviewRoutes({
    appPackageDir: pkgDir,
    brandGraphicsDataDir: dataDir,
    authorization: {
      currentActor: () => ({ issuer: 'https://brand-e2e.test', sub: 'creator-1', isActive: true }),
      authorize: async () => ({ allowed: true }),
    },
  }));
  app.use((_req, res) => res.status(404).json({ error: 'not_found' }));
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      t.after(() => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }));
      resolve(`http://127.0.0.1:${port}`);
    });
  });
}

async function verifyViewport(browser, baseUrl, viewport, isMobile, label) {
  const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto(`${baseUrl}/api/brand-graphics/review`, { waitUntil: 'domcontentloaded' });
  await page.locator('#renderExportBar').waitFor();
  assert.match(await page.locator('#renderExportSummary').textContent(), /2 of 2 renders shown · 1 done · 16s total/);
  assert.equal(await page.locator('.brand-preview-card').count(), 2);

  await page.selectOption('#renderFilterAspect', '16:9');
  assert.match(await page.locator('#renderExportSummary').textContent(), /1 of 2 renders shown · 1 done · 10s total/);
  assert.equal(await page.locator('.brand-preview-card').count(), 1);
  assert.equal(await page.locator('#renderExportCsv').getAttribute('href'), '/api/brand-graphics/render-export?format=csv&aspect=16%3A9');
  assert.equal(await page.locator('#renderExportJson').getAttribute('href'), '/api/brand-graphics/render-export?format=json&aspect=16%3A9');

  await page.fill('#renderFilterQuery', 'Launch');
  const csvHref = await page.locator('#renderExportCsv').getAttribute('href');
  const csvResp = await page.request.get(`${baseUrl}${csvHref}`);
  assert.equal(csvResp.status(), 200);
  assert.equal(csvResp.headers()['content-disposition'], 'attachment; filename="brand-graphics-renders.csv"');
  assert.match(await csvResp.text(), /Launch Intro Wide/);

  const jsonHref = await page.locator('#renderExportJson').getAttribute('href');
  const jsonResp = await page.request.get(`${baseUrl}${jsonHref}`);
  assert.equal(jsonResp.status(), 200);
  assert.equal(jsonResp.headers()['content-disposition'], 'attachment; filename="brand-graphics-renders.json"');
  const jsonBody = await jsonResp.json();
  assert.equal(jsonBody.renders.length, 1);

  const metrics = await page.evaluate((checkTouch) => {
    const overflow = document.documentElement.scrollWidth - window.innerWidth;
    const bar = document.getElementById('renderExportBar');
    const items = [...bar.querySelectorAll('input, select, a')];
    const small = checkTouch ? items.filter((el) => el.getBoundingClientRect().height < 43.5).map((el) => el.id) : [];
    return { overflow, small };
  }, isMobile);
  assert.ok(metrics.overflow <= 1, `${label}: horizontal overflow ${metrics.overflow}px`);
  assert.deepEqual(metrics.small, [], `${label}: phone controls under 44px`);
  assert.deepEqual(errors, [], `${label}: page errors`);

  // Audience isolation check: ?audience=family never mounts #renderExportBar.
  await page.goto(`${baseUrl}/api/brand-graphics/review?audience=family`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('html[data-audience="brand-graphics"]');
  assert.equal(await page.locator('#renderExportBar').count(), 0, `${label}: audience=family mounts zero export toolbar`);
  await context.close();
}

test('Brand Graphics Recorded work filter, summary, and CSV/JSON exports work at 1440x900 and 412x915', async (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bg-export-e2e-'));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  seedJobs(dataDir);
  const baseUrl = await startServer(t, dataDir);
  const browser = await chromium.launch({ headless: true });
  try {
    await verifyViewport(browser, baseUrl, { width: 1440, height: 900 }, false, 'desktop');
    await verifyViewport(browser, baseUrl, { width: 412, height: 915 }, true, 'phone');
  } finally {
    await browser.close();
  }
});
