import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG = path.resolve(__dirname, '..');

function loadFromToolchain(pkgName) {
  const roots = [
    process.env.STORE_CI_TOOLCHAIN && path.join(process.env.STORE_CI_TOOLCHAIN, 'node_modules'),
    process.env.STORE_CI_TOOLCHAIN,
    process.env.OSHAL_CORE_ROOT && path.join(process.env.OSHAL_CORE_ROOT, 'node_modules'),
    path.resolve(__dirname, '../../scripts/toolchain/node_modules'),
  ].filter(Boolean);
  for (const root of roots) {
    const candidate = path.join(root, pkgName);
    if (fs.existsSync(candidate)) return require(candidate);
  }
  return require(pkgName);
}

const express = loadFromToolchain('express');
const { chromium } = loadFromToolchain('playwright');
const { registerJobSummaryAndExport } = require(path.join(PKG, 'routes', 'job-export.js'));
const platformRoot = [
  process.env.OSHAL_PLATFORM_ROOT,
  path.resolve(PKG, '../../oshal-kernel/platform'),
  path.resolve(PKG, '../../../oshal-kernel/platform'),
].find((p) => p && fs.existsSync(path.resolve(p, 'src/shared/ui/js/editor-foundation.js'))) || '';

function parseCookie(header, name) {
  for (const part of String(header || '').split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === name) return decodeURIComponent(rest.join('='));
  }
  return null;
}

function makePool() {
  const jobs = [
    {
      job_id: '11111111-1111-4111-8111-111111111111',
      owner_sub: 'e2e-owner',
      title: '=HYPERLINK("https://example.invalid") Gear Bracket',
      source_kind: 'photos',
      state: 'reconstructed',
      known_dimensions: [{ axis: 'x', mm: 60 }],
      settings: {},
      report: { printable: true, triangleCount: 1500, sizeMm: { x: 60, y: 40, z: 30 }, confidence: { level: 'moderate', requiresReview: false, coverage: { coveragePct: 50 } } },
      failure_reason: null,
      created_at: '2026-12-18T10:00:00Z',
      updated_at: '2026-12-19T08:00:00Z',
    },
    {
      job_id: '22222222-2222-4222-8222-222222222222',
      owner_sub: 'e2e-owner',
      title: 'Workshop Spacer Ring',
      source_kind: 'pointcloud',
      state: 'capturing',
      known_dimensions: [],
      settings: {},
      report: null,
      failure_reason: null,
      created_at: '2026-12-18T11:00:00Z',
      updated_at: '2026-12-19T09:00:00Z',
    },
    {
      job_id: '33333333-3333-4333-8333-333333333333',
      owner_sub: 'other-owner',
      title: 'Private Gear Part',
      source_kind: 'photos',
      state: 'reconstructed',
      known_dimensions: [],
      settings: {},
      report: null,
      failure_reason: null,
      created_at: '2026-12-18T12:00:00Z',
      updated_at: '2026-12-19T07:00:00Z',
    },
  ];
  return {
    jobs,
    async query(sql, params = []) {
      if (/FROM scan_print_job/i.test(String(sql))) {
        const rows = jobs.filter((j) => j.owner_sub === params[0]);
        return { rows, rowCount: rows.length };
      }
      return { rows: [], rowCount: 0 };
    },
  };
}

let server;
let baseUrl;
let browser;

before(async () => {
  const pool = makePool();
  const app = express();
  app.use(express.json());
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  app.get('/shared/ui/css/:f', (req, res) => {
    const file = platformRoot && path.join(platformRoot, 'src/shared/ui/css', path.basename(req.params.f));
    const css = file && fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    res.type('text/css').send(css);
  });
  app.get('/shared/ui/js/:f', (req, res) => {
    const file = platformRoot && path.join(platformRoot, 'src/shared/ui/js', path.basename(req.params.f));
    const js = file && fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    res.type('application/javascript').send(js);
  });
  app.get('/cockpit/css/themes/:f', (req, res) => {
    const file = platformRoot && path.join(platformRoot, 'src/pages/cockpit/css/themes', path.basename(req.params.f));
    const css = file && fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    res.type('text/css').send(css);
  });
  app.get('/shared/ui-debug.js', (_req, res) => res.type('application/javascript').send(''));
  app.get('/api/scan-to-print/app', (_req, res) => res.type('html').send(fs.readFileSync(path.join(PKG, 'tools', 'scan-to-print.html'), 'utf8')));
  for (const asset of ['scan-to-print.js', 'scan-to-print-gl.js', 'scan-to-print-camera.js', 'scan-to-print-tools.js']) {
    app.get(`/api/scan-to-print/assets/${asset}`, (_req, res) => {
      res.type('application/javascript').send(fs.readFileSync(path.join(PKG, 'tools', asset), 'utf8'));
    });
  }
  const apiRouter = express.Router();
  apiRouter.use((req, res, next) => {
    const sub = req.headers['x-test-sub'] || parseCookie(req.headers.cookie, 'stp_test_sub');
    if (!sub) { res.status(401).json({ error: 'unauthenticated' }); return; }
    req.scanSub = String(sub);
    next();
  });
  apiRouter.get('/capabilities', (_req, res) => res.json({ app: 'scan-to-print', views: ['front', 'back', 'left', 'right', 'top', 'bottom'], printers: { kinds: ['octoprint'] }, upload: { imageBytes: 10485760, imagesPerRequest: 4, imagesPerJob: 24, videoBytes: 10485760, plyBytes: 10485760, depthBytes: 10485760 } }));
  apiRouter.get('/printers', (_req, res) => res.json({ printers: [] }));
  apiRouter.get('/printers/profiles', (_req, res) => res.json({ profiles: [] }));
  apiRouter.get('/jobs', (req, res) => res.json({ jobs: pool.jobs.filter((j) => j.owner_sub === req.scanSub) }));
  registerJobSummaryAndExport(apiRouter, pool);
  app.use('/api/scan-to-print', apiRouter);

  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true });
});

after(async () => {
  if (browser) await browser.close();
  if (server) await new Promise((resolve) => server.close(resolve));
});

async function runViewportCheck(viewport, isMobile) {
  const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile, acceptDownloads: true });
  await context.addCookies([{ name: 'stp_test_sub', value: 'e2e-owner', url: baseUrl }]);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  try {
    await page.goto(`${baseUrl}/api/scan-to-print/app`, { waitUntil: 'networkidle' });
    await page.waitForSelector('#job-list .job-item', { state: 'attached' });
    if (isMobile && platformRoot) {
      await page.locator('.ef-shell').waitFor();
      await page.locator('.ef-more-button').tap();
      await page.locator('#open-catalog-export').tap();
    } else {
      await page.click('#object-menu');
      await page.click('#open-catalog-export');
    }
    await page.waitForSelector('#catalog-sheet[open]');
    await page.waitForFunction(() => /2 objects/.test(document.getElementById('catalog-summary')?.textContent || ''));
    assert.equal(await page.locator('#catalog-chips .catalog-chip').count(), 4);
    await page.selectOption('#job-filter-source', 'photos');
    await page.selectOption('#job-filter-sort', 'triangles_desc');
    await page.check('#job-filter-printable');
    await page.fill('#job-filter-q', 'Gear');
    await page.waitForFunction(() => /1 objects/.test(document.getElementById('catalog-summary')?.textContent || ''));
    const href = await page.getAttribute('#export-jobs-csv', 'href');
    assert.ok(href.includes('/exports/jobs') && href.includes('format=csv') && href.includes('sourceKind=photos') && href.includes('sort=triangles_desc') && href.includes('printableOnly=true') && href.includes('q=Gear'), `synced href: ${href}`);
    const headSum = await page.request.head(`${baseUrl}/api/scan-to-print/summary?printableOnly=true`);
    assert.equal(headSum.status(), 200);
    assert.equal(await headSum.text(), '');
    const jsonHref = await page.getAttribute('#export-jobs-json', 'href');
    const jsonResp = await page.request.get(`${baseUrl}${jsonHref}`);
    assert.equal(jsonResp.status(), 200);
    const jsonPayload = await jsonResp.json();
    assert.equal(jsonPayload.exported, 1);
    assert.equal(jsonPayload.filters.sort, 'triangles_desc');

    const a11y = await page.evaluate((checkMobile) => {
      const skip = document.querySelector('.stp-skip-link');
      const skipCollapsed = skip ? Math.round(skip.getBoundingClientRect().height) <= 2 : false;
      const mainHasTabindex = document.getElementById('scan-workspace')?.getAttribute('tabindex') === '-1';
      const ids = ['job-filter-q', 'job-filter-state', 'job-filter-source', 'job-filter-sort', 'export-jobs-csv', 'export-jobs-json'];
      const heights = Object.fromEntries(ids.map((id) => [id, Math.round(document.getElementById(id).getBoundingClientRect().height)]));
      const tinyFont = checkMobile
        ? ['job-filter-q', 'job-filter-state', 'job-filter-source', 'job-filter-sort'].filter((id) => parseFloat(getComputedStyle(document.getElementById(id)).fontSize) < 16)
        : [];
      return { skipHref: skip?.getAttribute('href') || '', skipCollapsed, mainHasTabindex, heights, tinyFont };
    }, isMobile);
    assert.equal(a11y.skipHref, '#scan-workspace');
    assert.equal(a11y.skipCollapsed, true);
    assert.equal(a11y.mainHasTabindex, true);
    if (isMobile) {
      for (const [id, h] of Object.entries(a11y.heights)) assert.ok(h >= 44, `${id} height ${h}px < 44px`);
      assert.deepEqual(a11y.tinyFont, [], `mobile input font < 16px: ${a11y.tinyFont.join(', ')}`);
    }
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.click('#export-jobs-csv'),
    ]);
    assert.equal(download.suggestedFilename(), 'scan-to-print-jobs.csv');
    const csv = fs.readFileSync(await download.path(), 'utf8');
    assert.ok(csv.includes("'=HYPERLINK("), 'downloaded CSV neutralizes formula');
    assert.ok(!csv.includes('Workshop Spacer Ring'), 'downloaded CSV respects search filter');
    assert.ok(!csv.includes('Private Gear Part'), 'downloaded CSV enforces owner isolation');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
    assert.equal(overflow, false, 'zero horizontal overflow');
    assert.deepEqual(errors, [], `zero console/page errors: ${errors.join('; ')}`);
  } finally {
    await context.close();
  }
}

test('desktop 1440x900: Scan to Print filters objects and downloads formula-safe CSV', async () => {
  await runViewportCheck({ width: 1440, height: 900 }, false);
});

test('phone 412x915: Scan to Print object filter and export controls meet >= 44px with native download', async () => {
  await runViewportCheck({ width: 412, height: 915 }, true);
});
