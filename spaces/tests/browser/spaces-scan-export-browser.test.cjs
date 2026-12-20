/**
 * -----------------------------------------------------------------------------
 * @module spaces-scan-export-browser.test
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');
const { mkdtemp, rm } = require('node:fs/promises');
const { NativeCaptureStore } = require('../../routes/native-capture-store');

const PKG = path.resolve(__dirname, '../..');
const REPO = path.resolve(PKG, '..');
const TOOLS = path.join(PKG, 'tools');

function ensureToolchainPaths() {
  const roots = [
    process.env.STORE_CI_TOOLCHAIN && path.join(process.env.STORE_CI_TOOLCHAIN, 'node_modules'),
    process.env.STORE_CI_TOOLCHAIN,
    path.join(REPO, 'scripts', 'toolchain', 'node_modules'),
  ].filter((p) => p && fs.existsSync(p));
  if (!roots.length) return;
  const current = process.env.NODE_PATH ? process.env.NODE_PATH.split(path.delimiter) : [];
  const merged = [...new Set([...roots, ...current])];
  process.env.NODE_PATH = merged.join(path.delimiter);
  Module._initPaths();
}

const ASCII_PLY = Buffer.from([
  'ply', 'format ascii 1.0', 'element vertex 3',
  'property float x', 'property float y', 'property float z', 'end_header',
  '0 0 0', '3.0 0 0', '0 4.0 2.0', '',
].join('\n'));

async function startFixture() {
  ensureToolchainPaths();
  const express = require('express');
  const { createNativeCaptureRoutes } = require('../../routes/native-capture-routes');
  const root = await mkdtemp(path.join(os.tmpdir(), 'spaces-browser-export-'));
  const store = new NativeCaptureStore(root, 'browser-owner');
  await store.import({ title: 'Living Room LiDAR', sourceName: 'living.ply', extension: '.ply', bytes: ASCII_PLY });
  await store.import({ title: '=Workshop Bay', sourceName: 'shop.ply', extension: '.ply', bytes: ASCII_PLY });

  const app = express();
  app.use((req, _res, next) => { req.oidc = { user: { principalId: 'browser-owner' } }; next(); });
  app.get('/api/spaces/app', (_req, res) => res.sendFile('spaces.html', { root: TOOLS }));
  app.use('/api/spaces', createNativeCaptureRoutes(root));
  app.get(/^\/api\/artifacts\/.*\.js$/, (_req, res) => res.type('js').send(''));
  app.get(/^\/shared\/.*\.js$/, (_req, res) => res.type('js').send(''));
  app.get(/^\/shared\/.*\.css$/, (_req, res) => res.type('css').send(''));
  app.get(/^\/cockpit\/.*\.js$/, (_req, res) => res.type('js').send('export function mountConnectedActions(){}'));
  app.use('/api', (_req, res) => res.json({}));

  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  return {
    origin: `http://127.0.0.1:${server.address().port}`,
    close: async () => {
      await new Promise((done) => { server.closeAllConnections(); server.close(done); });
      await rm(root, { recursive: true, force: true });
    },
  };
}

let fixture, browser;
test.before(async () => {
  fixture = await startFixture();
  ensureToolchainPaths();
  const { chromium } = require('playwright');
  browser = await chromium.launch({ headless: true });
});
test.after(async () => {
  await browser?.close();
  await fixture?.close();
});

for (const [width, height] of [[1440, 900], [412, 915]]) {
  test(`${width}x${height}: Spaces scan filter bar, native CSV/JSON exports, and phone touch targets work cleanly`, { timeout: 60000 }, async () => {
    const phone = width <= 640;
    const context = await browser.newContext({ viewport: { width, height }, isMobile: phone, hasTouch: phone });
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    await context.route('**/*', (r) => (new URL(r.request().url()).origin === fixture.origin ? r.continue() : r.abort()));
    try {
      await page.goto(`${fixture.origin}/api/spaces/app`, { waitUntil: 'networkidle' });
      await page.waitForSelector('#scan-tools:not([hidden])');
      assert.equal(await page.locator('#scan-list .scan').count(), 2);
      assert.match(await page.locator('#scan-filter-count').textContent(), /2 scans/);

      await page.fill('#scan-search', 'workshop');
      assert.equal(await page.locator('#scan-list .scan').count(), 1);
      assert.match(await page.locator('#scan-filter-count').textContent(), /Showing 1 of 2 scans/);

      const csvHref = await page.locator('#scan-export-csv').getAttribute('href');
      const jsonHref = await page.locator('#scan-export-json').getAttribute('href');
      const mdHref = await page.locator('#scan-export-md').getAttribute('href');
      assert.equal(csvHref, '/api/spaces/scans/export.csv?q=workshop');
      assert.equal(jsonHref, '/api/spaces/scans/export.json?q=workshop');
      assert.equal(mdHref, '/api/spaces/scans/export.md?q=workshop');

      const csvResp = await page.request.get(`${fixture.origin}${csvHref}`);
      assert.equal(csvResp.status(), 200);
      assert.equal(csvResp.headers()['content-disposition'], 'attachment; filename="spaces-scans.csv"');
      const csvText = await csvResp.text();
      assert.match(csvText, /'=Workshop Bay/);
      assert.doesNotMatch(csvText, /Living Room LiDAR/);

      const jsonResp = await page.request.get(`${fixture.origin}${jsonHref}`);
      assert.equal(jsonResp.status(), 200);
      const jsonData = await jsonResp.json();
      assert.equal(jsonData.matched, 1);
      assert.equal(jsonData.scans[0].title, '=Workshop Bay');

      const mdResp = await page.request.get(`${fixture.origin}${mdHref}`);
      assert.equal(mdResp.status(), 200);
      assert.equal(mdResp.headers()['content-disposition'], 'attachment; filename="spaces-scans.md"');
      assert.match(await mdResp.text(), /# Spaces Scan Inventory/);

      await page.selectOption('#scan-status', 'failed');
      assert.equal(await page.locator('#scan-list .scan').count(), 0);
      assert.match(await page.locator('#scan-list .empty').textContent(), /No scans match/);
      await page.click('#scan-empty-clear');
      assert.equal(await page.locator('#scan-list .scan').count(), 2, 'Clear filters restores all scan cards');
      assert.equal(await page.evaluate(() => document.activeElement?.id), 'scan-search', 'Clear filters returns focus to #scan-search');

      await page.locator('#evidenceReview > summary').click();
      assert.equal(await page.locator('#evidenceReview').evaluate((el) => el.open), true);
      await page.locator('#evidenceNotes').focus();
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('#evidenceReview').evaluate((el) => el.open), false, 'Escape closes diagnostic brief sheet');
      assert.equal(await page.evaluate(() => document.activeElement?.tagName), 'SUMMARY');

      const metrics = await page.evaluate(() => {
        const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
        const selectors = ['#scan-search', '#scan-status', '#scan-export-csv', '#scan-export-json', '#scan-export-md', '#scan-list a.ghost'];
        const heights = selectors.map((sel) => {
          const el = document.querySelector(sel);
          return { sel, h: el ? Math.round(el.getBoundingClientRect().height) : 0 };
        });
        const hasSkip = Boolean(document.querySelector('a.skip-link[href="#spaces-main"]') && document.querySelector('main#spaces-main[tabindex="-1"]'));
        return { overflow, heights, hasSkip };
      });
      assert.equal(metrics.hasSkip, true);
      assert.ok(metrics.overflow <= 1, `unexpected horizontal overflow (${metrics.overflow}px) at ${width}x${height}`);
      if (phone) {
        for (const item of metrics.heights) {
          assert.ok(item.h >= 44, `${item.sel} height ${item.h}px < 44px at ${width}x${height}`);
        }
      }
      assert.deepEqual(pageErrors, []);
    } finally {
      await context.close();
    }
  });
}
