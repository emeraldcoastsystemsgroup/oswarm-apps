/**
 * -----------------------------------------------------------------------------
 * @module motion-studio/tests/catalog-export-browser.test
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { mountMotionCatalogRoutes } from '../routes/catalog-export.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const STORE = path.resolve(ROOT, '..');
const TOOLCHAIN = path.resolve(process.env.STORE_CI_TOOLCHAIN || path.join(STORE, 'scripts', 'toolchain'));
const req = createRequire(path.join(TOOLCHAIN, 'package.json'));
const express = req('express');
const { chromium } = req('playwright');

const PROJECTS = [
  { id: 'comp-1', title: 'Intro Bumper', revision: 4, updatedAt: '2026-12-18T15:00:00.000Z' },
  { id: 'comp-2', title: '=Formula Reel', revision: 2, updatedAt: '2026-12-19T09:00:00.000Z' },
  { id: 'comp-3', title: 'Alpha Title', revision: 8, updatedAt: '2026-12-17T11:00:00.000Z' },
];

let server;
let browser;
let origin;

function buildApp() {
  const app = express();
  const router = express.Router();
  const run = (_perm, fn) => async (r, res) => {
    const out = await fn(r, { list: async () => PROJECTS });
    if (out && typeof out.send === 'function') out.send(res);
    else res.json(out);
  };
  mountMotionCatalogRoutes(router, run);
  router.get('/app', (_r, res) => res.type('html').sendFile(path.join(ROOT, 'tools', 'workbench.html')));
  router.get('/ui/workbench.css', (_r, res) => res.type('text/css').sendFile(path.join(ROOT, 'tools', 'workbench.css')));
  router.get('/ui/catalog-tools.mjs', (_r, res) => res.type('text/javascript').sendFile(path.join(ROOT, 'tools', 'catalog-tools.mjs')));
  router.get('/ui/workbench.mjs', (_r, res) => res.type('text/javascript').send(
    "import { syncMotionCatalogTools } from './catalog-tools.mjs'; fetch('/api/motion-studio/projects').then(r => r.json()).then(d => syncMotionCatalogTools(d.projects));",
  ));
  router.get('/projects', (_r, res) => res.json({ projects: PROJECTS }));
  app.use('/api/motion-studio', router);
  app.get('/shared/ui/css/:file', (_r, res) => res.type('text/css').send(''));
  app.get('/shared/ui/js/:file', (_r, res) => res.type('text/javascript').send(''));
  app.get('/favicon.ico', (_r, res) => res.status(204).end());
  return app;
}

before(async () => {
  server = http.createServer(buildApp());
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true });
});

after(async () => {
  await browser?.close();
  if (server) await new Promise((resolve) => server.close(resolve));
});

async function runViewportAudit(label, viewport, isMobile) {
  const ctx = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

  try {
    await page.goto(`${origin}/api/motion-studio/app`, { waitUntil: 'networkidle' });
    await page.locator('#catalogPanel > summary').click();
    await page.waitForFunction(() => (document.querySelector('#catalogSummary')?.textContent || '').includes('3 compositions'));

    await page.locator('#catalogSort').selectOption('revision_desc');
    await page.locator('#catalogSearch').fill('Alpha');
    await page.waitForFunction(() => (document.querySelector('#catalogSummary')?.textContent || '').includes('Showing 1 of 3'));

    const csvHref = await page.locator('#exportCatalogCsv').getAttribute('href');
    const jsonHref = await page.locator('#exportCatalogJson').getAttribute('href');
    assert.equal(csvHref, '/api/motion-studio/catalog/export.csv?q=Alpha&sort=revision_desc');
    assert.equal(jsonHref, '/api/motion-studio/catalog/export.json?q=Alpha&sort=revision_desc');

    const csvResp = await ctx.request.get(`${origin}${csvHref}`);
    assert.equal(csvResp.status(), 200);
    assert.equal(csvResp.headers()['cache-control'], 'private, no-store');
    assert.equal(csvResp.headers()['x-content-type-options'], 'nosniff');
    assert.equal(csvResp.headers()['content-disposition'], 'attachment; filename="motion-studio-compositions.csv"');
    assert.match(await csvResp.text(), /comp-3,Alpha Title,8/);

    const jsonResp = await ctx.request.get(`${origin}${jsonHref}`);
    assert.equal(jsonResp.status(), 200);
    assert.equal(jsonResp.headers()['content-disposition'], 'attachment; filename="motion-studio-compositions.json"');
    assert.equal((await jsonResp.json()).projects[0].id, 'comp-3');

    const metrics = await page.evaluate(() => {
      const ids = ['#catalogSearch', '#catalogSort', '#exportCatalogCsv', '#exportCatalogJson'];
      const heights = Object.fromEntries(ids.map((s) => [s, Math.round(document.querySelector(s).getBoundingClientRect().height)]));
      const fonts = ['#catalogSearch', '#catalogSort'].map((s) => parseFloat(getComputedStyle(document.querySelector(s)).fontSize));
      return {
        skipHref: document.getElementById('skipCanvas')?.getAttribute('href'),
        overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
        heights,
        fonts,
      };
    });
    assert.equal(metrics.skipHref, '#stage');
    assert.equal(metrics.overflowX, false, `zero horizontal overflow at ${label}`);
    for (const [sel, h] of Object.entries(metrics.heights)) assert.ok(h >= 44, `${label} ${sel} height ${h}px < 44px`);
    for (const f of metrics.fonts) assert.ok(f >= 16, `${label} input font-size ${f}px < 16px`);
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
}

test('desktop 1440x900: Motion Studio catalog filter, summary, and CSV/JSON exports work cleanly', async () => {
  await runViewportAudit('desktop 1440x900', { width: 1440, height: 900 }, false);
});

test('phone 412x915: Motion Studio catalog filter, summary, and CSV/JSON exports meet >= 44px with zero overflow', async () => {
  await runViewportAudit('phone 412x915', { width: 412, height: 915 }, true);
});
