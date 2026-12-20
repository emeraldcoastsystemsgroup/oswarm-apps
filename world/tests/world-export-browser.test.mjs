/**
 * -----------------------------------------------------------------------------
 * @module world-export-browser.test
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import Module, { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const PKG = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = path.resolve(PKG, '..');
const exportLib = require(path.join(PKG, 'routes', 'world-export.js'));

function loadTool(name) {
  const roots = [
    process.env.STORE_CI_TOOLCHAIN && path.join(process.env.STORE_CI_TOOLCHAIN, 'node_modules'),
    process.env.STORE_CI_TOOLCHAIN,
    path.join(REPO, 'scripts', 'toolchain', 'node_modules'),
  ].filter(Boolean);
  for (const root of roots) {
    if (fs.existsSync(path.join(root, name))) return require(path.join(root, name));
  }
  throw new Error(`Toolchain package ${name} not found`);
}

const express = loadTool('express');
const { chromium } = loadTool('playwright');

const SAMPLE_SENTIMENT = {
  entity: 'world:ticker:nvda',
  days: 90,
  naive: 0.14,
  reliabilityWeighted: 0.11,
  lean: { balanced: 0.12, consensus: 'mixed', byLean: { below: -0.05, near: 0.12, above: 0.34 } },
  ratings: { windowDays: 90, minComparisons: 20, minSubjects: 3, rated: 2, insufficient: 1 },
  bySource: [
    {
      outlet: 'world:outlet:reuters',
      points: 24,
      value: 0.08,
      rating: { status: 'rated', lean: -0.04, leanBucket: 'near', reliability: 0.92, comparisons: 80, subjects: 15, firstObserved: '2026-09-01', lastObserved: '2026-12-01' },
    },
    {
      outlet: '=CMD News Wire',
      points: 11,
      value: 0.31,
      rating: { status: 'rated', lean: 0.22, leanBucket: 'above', reliability: 0.78, comparisons: 35, subjects: 8, firstObserved: '2026-09-15', lastObserved: '2026-12-01' },
    },
    {
      outlet: '+Thin Blog',
      points: 2,
      value: -0.4,
      rating: { status: 'insufficient', lean: null, leanBucket: null, reliability: null, comparisons: 3, subjects: 1, firstObserved: '2026-11-20', lastObserved: '2026-11-28' },
    },
  ],
};

function mountCompiledWorldRouter(serviceImpl) {
  const stubs = {
    express,
    '@/shared/logger': { createChildLogger: () => ({ info() {}, warn() {}, error() {}, debug() {} }) },
    '@/features/world-data/world-intelligence-service': { createWorldIntelligenceService: () => serviceImpl },
    '@/features/world-data/world-types': { WorldContributionSchema: { safeParse: () => ({ success: false, error: { issues: [] } }) } },
    '@/features/world-data/outlet-ratings': { buildOutletSeedContribution: () => ({}) },
    '@/features/world-data/news-fetcher': { ingestFeeds: async () => ({}), backtest: async () => ({}) },
  };
  for (const rel of ['world-routes.js', 'world-export.js', 'world-app-html.js']) {
    delete require.cache[path.join(PKG, 'routes', rel)];
  }
  const origLoad = Module._load;
  Module._load = function patched(request, parent, isMain) {
    if (Object.prototype.hasOwnProperty.call(stubs, request)) return stubs[request];
    return origLoad.call(this, request, parent, isMain);
  };
  try {
    return require(path.join(PKG, 'routes', 'world-routes.js')).createWorldRoutes();
  } finally {
    Module._load = origLoad;
  }
}

let browser;
test.before(async () => { browser = await chromium.launch({ headless: true }); });
test.after(async () => { await browser?.close(); });

test('world-export unit: formula safety, strict query guards, and honest insufficient-data export rows', () => {
  assert.equal(exportLib.csvCell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
  assert.equal(exportLib.safeEntitySlug('world:ticker:nvda'), 'nvda');
  assert.equal(exportLib.parseWorldExportQuery({ entity: 'world:ticker:nvda', token: 'replace-with-value' }).ok, false);
  assert.equal(exportLib.parseWorldExportQuery({ entity: 'world:ticker:nvda', days: '0' }).ok, false);
  assert.equal(exportLib.parseWorldExportQuery({ entity: 'world:ticker:nvda', ratingStatus: 'invalid' }).ok, false);

  const valid = exportLib.parseWorldExportQuery({ entity: 'world:ticker:nvda', days: '30', ratingStatus: 'rated', q: 'cmd' });
  assert.deepEqual(valid, { ok: true, entity: 'world:ticker:nvda', days: 30, ratingStatus: 'rated', leanBucket: '', q: 'cmd' });

  const csvAll = exportLib.sentimentToCsv(SAMPLE_SENTIMENT, { ratingStatus: '', leanBucket: '', q: '' });
  const lines = csvAll.trimEnd().split('\r\n');
  assert.equal(lines[0], 'Source,Rating Status,Lean,Lean Bucket,Reliability,Comparisons,Subjects,First Observed,Last Observed,Points,Sentiment');
  assert.match(lines[2], /^'=CMD News Wire,rated,0\.2200,above,0\.7800,35,8,/);
  assert.match(lines[3], /^'\+Thin Blog,insufficient,,,,3,1,2026-11-20,2026-11-28,2,-0\.4000$/);

  const jsonRated = exportLib.buildSentimentJsonExport(valid, SAMPLE_SENTIMENT, '2026-12-19T16:00:00.000Z');
  assert.equal(jsonRated.summary.exportedSources, 1);
  assert.equal(jsonRated.bySource[0].source, '=CMD News Wire');
});

test('compiled World routes enforce 503 disabled, 400 query guards, cold-read retry, and native CSV/JSON attachments', async () => {
  // Disabled service -> 503.
  const disabledApp = express();
  disabledApp.use('/api/world', mountCompiledWorldRouter(null));
  const s1 = http.createServer(disabledApp);
  await new Promise((r) => s1.listen(0, '127.0.0.1', r));
  try {
    const r = await fetch(`http://127.0.0.1:${s1.address().port}/api/world/sentiment/export.csv?entity=world:ticker:nvda`);
    assert.equal(r.status, 503);
  } finally {
    s1.closeAllConnections?.();
    await new Promise((r) => s1.close(r));
  }

  // Enabled service with 1 cold-read timeout then success.
  let attempts = 0;
  const app = express();
  app.use('/api/world', mountCompiledWorldRouter({
    async sentimentBreakdown(entity, days) {
      attempts += 1;
      if (attempts === 1) throw new Error('World archive read timed out');
      return { ...SAMPLE_SENTIMENT, entity, days };
    },
    async listEntities() { return []; },
    async neighbors() { return []; },
  }));
  const s2 = http.createServer(app);
  await new Promise((r) => s2.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${s2.address().port}`;
  try {
    assert.equal((await fetch(`${origin}/api/world/sentiment/export.csv`)).status, 400);
    assert.equal((await fetch(`${origin}/api/world/sentiment/export.json?entity=world:ticker:nvda&token=replace-with-value`)).status, 400);

    const csvRes = await fetch(`${origin}/api/world/sentiment/export.csv?entity=world:ticker:nvda&days=30&ratingStatus=rated`);
    assert.equal(csvRes.status, 200);
    assert.equal(attempts, 2, 'cold-read timeout retried once');
    assert.equal(csvRes.headers.get('content-disposition'), 'attachment; filename="world-sentiment-nvda-30d.csv"');
    assert.equal(csvRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(csvRes.headers.get('cache-control'), 'private, no-store');
    assert.ok(Number(csvRes.headers.get('content-length')) > 0);
    const csvText = await csvRes.text();
    assert.match(csvText, /Reuters,rated/);
    assert.match(csvText, /'=CMD News Wire,rated/);
    assert.doesNotMatch(csvText, /Thin Blog/);

    const jsonRes = await fetch(`${origin}/api/world/sentiment/export.json?entity=world:ticker:nvda&days=90&ratingStatus=insufficient`);
    assert.equal(jsonRes.status, 200);
    assert.equal(jsonRes.headers.get('content-disposition'), 'attachment; filename="world-sentiment-nvda-90d.json"');
    const parsed = JSON.parse(await jsonRes.text());
    assert.equal(parsed.summary.exportedSources, 1);
    assert.equal(parsed.bySource[0].lean, null);
    assert.equal(parsed.bySource[0].reliability, null);
  } finally {
    s2.closeAllConnections?.();
    await new Promise((r) => s2.close(r));
  }
});

for (const vp of [
  { name: '1440x900', width: 1440, height: 900, phone: false },
  { name: '412x915', width: 412, height: 915, phone: true },
]) {
  test(`${vp.name}: World dashboard filters By source by status/keyword and serves native CSV/JSON exports`, { timeout: 60000 }, async () => {
    const app = express();
    app.get('/favicon.ico', (_req, res) => res.status(204).end());
    app.get(/^\/shared\/.*\.js$/, (_req, res) => res.type('js').send(''));
    app.get(/^\/shared\/.*\.css$/, (_req, res) => res.type('css').send(''));
    app.get('/api/world/operations/ping', (_req, res) => res.json({ ok: true }));
    app.use('/api/world', mountCompiledWorldRouter({
      async listEntities() { return [{ entity: 'world:ticker:nvda', label: 'NVDA', items: 40 }]; },
      async sentimentBreakdown(entity, days) { return { ...SAMPLE_SENTIMENT, entity, days }; },
      async neighbors() { return []; },
    }));
    const server = http.createServer(app);
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const origin = `http://127.0.0.1:${server.address().port}`;
    const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: vp.phone, hasTouch: vp.phone });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`); });

    try {
      await page.goto(`${origin}/api/world/app`, { waitUntil: 'networkidle' });
      await page.locator('#srcFilterInput').waitFor({ state: 'visible' });
      assert.equal(await page.locator('#p-sent .src-card tbody tr:not([hidden])').count(), 3);

      // Filter to Rated only + keyword "reuters" and verify native export links update dynamically.
      await page.selectOption('#srcRatingFilter', 'rated');
      assert.equal(await page.locator('#p-sent .src-card tbody tr:not([hidden])').count(), 2);
      assert.match(await page.locator('#srcFilterCount').innerText(), /Showing 2 of 3 sources/);

      await page.fill('#srcFilterInput', 'reuters');
      assert.equal(await page.locator('#p-sent .src-card tbody tr:not([hidden])').count(), 1);
      const csvHref = await page.getAttribute('#exportSentCsv', 'href');
      const jsonHref = await page.getAttribute('#exportSentJson', 'href');
      assert.equal(csvHref, '/api/world/sentiment/export.csv?entity=world%3Aticker%3Anvda&days=90&ratingStatus=rated&q=reuters');
      assert.equal(jsonHref, '/api/world/sentiment/export.json?entity=world%3Aticker%3Anvda&days=90&ratingStatus=rated&q=reuters');

      const [rCsv, rJson] = await Promise.all([csvHref, jsonHref].map((h) => context.request.get(`${origin}${h}`)));
      assert.equal(rCsv.status(), 200);
      assert.equal(rCsv.headers()['content-disposition'], 'attachment; filename="world-sentiment-nvda-90d.csv"');
      assert.match(await rCsv.text(), /Reuters,rated/);
      assert.equal(rJson.status(), 200);
      assert.equal(rJson.headers()['content-disposition'], 'attachment; filename="world-sentiment-nvda-90d.json"');
      assert.equal(JSON.parse(await rJson.text()).summary.exportedSources, 1);

      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(overflow <= 0, `${vp.name}: horizontal overflow ${overflow}px`);
      if (vp.phone) {
        for (const sel of ['#srcFilterInput', '#srcRatingFilter', '#exportSentCsv', '#exportSentJson']) {
          const box = await page.locator(sel).boundingBox();
          assert.ok(box && box.height >= 44, `${vp.name}: ${sel} height ${box?.height} < 44px`);
        }
      }
      assert.deepEqual(errors, [], `${vp.name}: unexpected browser errors: ${errors.join('; ')}`);
    } finally {
      await context.close();
      server.closeAllConnections?.();
      await new Promise((r) => server.close(r));
    }
  });
}
