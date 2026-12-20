/**
 * -----------------------------------------------------------------------------
 * @module world-neighbors-export.test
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

const XSS_LABEL = '<img src=x onerror="window.__xss=1"> TSMC';
const SAMPLE_NEIGHBORS = [
  { id: 'world:ticker:amd', weight: 0.91, props: { label: 'AMD' } },
  { id: 'world:ticker:tsm', weight: 0.84, props: { label: XSS_LABEL } },
  { id: 'world:org:formula-co', weight: 0.62, props: { label: '=HYPERLINK("http://x")' } },
  { id: 'world:person:jensen-huang', weight: 0.77, props: { label: 'Jensen Huang' } },
  { id: 'world:ticker:amd', weight: 0.50, props: { label: 'AMD' } },
];

const SAMPLE_SENTIMENT = {
  entity: 'world:ticker:nvda',
  days: 90,
  naive: 0.14,
  reliabilityWeighted: 0.11,
  lean: { balanced: 0.12, consensus: 'mixed', byLean: { below: -0.05, near: 0.12, above: 0.34 } },
  ratings: { windowDays: 90, minComparisons: 20, minSubjects: 3, rated: 1, insufficient: 0 },
  bySource: [
    {
      outlet: 'world:outlet:reuters',
      points: 12,
      value: 0.1,
      rating: { status: 'rated', lean: -0.02, leanBucket: 'near', reliability: 0.9, comparisons: 40, subjects: 8, firstObserved: '2026-09-01', lastObserved: '2026-12-01' },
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

async function startWorldServer(serviceImpl) {
  const app = express();
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  app.get(/^\/shared\/.*\.js$/, (_req, res) => res.type('js').send(''));
  app.get(/^\/shared\/.*\.css$/, (_req, res) => res.type('css').send(''));
  app.get('/api/world/operations/ping', (_req, res) => res.json({ ok: true }));
  app.use('/api/world', mountCompiledWorldRouter(serviceImpl));
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, origin: `http://127.0.0.1:${server.address().port}` };
}

let browser;
test.before(async () => { browser = await chromium.launch({ headless: true }); });
test.after(async () => { await browser?.close(); });

test('world-export neighbors unit: query validation, deduplication, formula-safe CSV, and JSON report', () => {
  assert.equal(exportLib.parseWorldNeighborsExportQuery({}).ok, false);
  assert.equal(exportLib.parseWorldNeighborsExportQuery({ id: 'world:ticker:nvda', token: 'replace-with-value' }).ok, false);
  assert.equal(exportLib.parseWorldNeighborsExportQuery({ id: 'world:ticker:nvda', depth: '4' }).ok, false);
  assert.equal(exportLib.parseWorldNeighborsExportQuery({ id: 'world:ticker:nvda', type: 'BAD TYPE!' }).ok, false);

  const valid = exportLib.parseWorldNeighborsExportQuery({ id: 'world:ticker:nvda', depth: '2', type: 'ticker', q: 'amd' });
  assert.deepEqual(valid, { ok: true, id: 'world:ticker:nvda', depth: 2, type: 'ticker', q: 'amd' });

  const all = exportLib.filterNeighbors(SAMPLE_NEIGHBORS, { type: '', q: '' });
  assert.equal(all.length, 4, 'duplicate AMD neighbor collapsed keeping highest weight');
  assert.equal(all.find((n) => n.label === 'AMD').weight, 0.91);

  const csv = exportLib.neighborsToCsv(SAMPLE_NEIGHBORS, { type: '', q: '' });
  const lines = csv.trimEnd().split('\r\n');
  assert.equal(lines[0], 'Entity,Type,Weight,Canonical Id');
  assert.match(csv, /"'=HYPERLINK\(""http:\/\/x""\)",org,0\.6200,world:org:formula-co/);

  const report = exportLib.buildNeighborsJsonExport(valid, SAMPLE_NEIGHBORS, '2026-12-19T18:40:00.000Z');
  assert.equal(report.summary.totalNeighbors, 4);
  assert.equal(report.summary.exportedNeighbors, 1);
  assert.deepEqual(report.summary.byType, { ticker: 1 });
  assert.equal(report.neighbors[0].label, 'AMD');
});

test('compiled GET /neighbors/export.{csv,json} enforce 503 disabled, 400 guards, cold-read retry, and attachment headers', async () => {
  const s1 = await startWorldServer(null);
  try {
    assert.equal((await fetch(`${s1.origin}/api/world/neighbors/export.csv?id=world:ticker:nvda`)).status, 503);
  } finally {
    s1.server.closeAllConnections?.();
    await new Promise((r) => s1.server.close(r));
  }

  let attempts = 0;
  const s2 = await startWorldServer({
    async listEntities() { return []; },
    async sentimentBreakdown() { return SAMPLE_SENTIMENT; },
    async neighbors() {
      attempts += 1;
      if (attempts === 1) throw new Error('World archive read timed out');
      return SAMPLE_NEIGHBORS;
    },
  });
  try {
    assert.equal((await fetch(`${s2.origin}/api/world/neighbors/export.csv`)).status, 400);
    assert.equal((await fetch(`${s2.origin}/api/world/neighbors/export.json?id=world:ticker:nvda&token=replace-with-value`)).status, 400);

    const csvRes = await fetch(`${s2.origin}/api/world/neighbors/export.csv?id=world:ticker:nvda&depth=1&type=org`);
    assert.equal(csvRes.status, 200);
    assert.equal(attempts, 2, 'cold-read timeout retried once');
    assert.equal(csvRes.headers.get('content-disposition'), 'attachment; filename="world-neighbors-nvda-d1.csv"');
    assert.equal(csvRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(csvRes.headers.get('cache-control'), 'private, no-store');
    assert.ok(Number(csvRes.headers.get('content-length')) > 0);
    assert.match(await csvRes.text(), /"'=HYPERLINK\(""http:\/\/x""\)"/);

    const jsonRes = await fetch(`${s2.origin}/api/world/neighbors/export.json?id=world:ticker:nvda&depth=1&type=person`);
    assert.equal(jsonRes.status, 200);
    assert.equal(jsonRes.headers.get('content-disposition'), 'attachment; filename="world-neighbors-nvda-d1.json"');
    const body = JSON.parse(await jsonRes.text());
    assert.equal(body.summary.exportedNeighbors, 1);
    assert.equal(body.neighbors[0].label, 'Jensen Huang');
  } finally {
    s2.server.closeAllConnections?.();
    await new Promise((r) => s2.server.close(r));
  }
});

async function assertGraphBrowserFlow(page, context, origin, vp) {
  await page.goto(`${origin}/api/world/app`, { waitUntil: 'networkidle' });
  await page.click('button[data-vtab="graph"]');
  await page.locator('#graphFilterInput').waitFor({ state: 'visible' });
  assert.equal(await page.evaluate(() => window.__xss), undefined, 'hostile neighbor label stayed inert');
  assert.equal(await page.locator('#p-graph img').count(), 0, 'zero injected img tags');
  assert.equal(await page.locator('#p-graph .tag:not([hidden])').count(), 4);

  await page.selectOption('#graphTypeFilter', 'ticker');
  assert.equal(await page.locator('#p-graph .tag:not([hidden])').count(), 2);
  assert.match(await page.locator('#graphFilterCount').innerText(), /Showing 2 of 4 entities/);

  await page.fill('#graphFilterInput', 'amd');
  assert.equal(await page.locator('#p-graph .tag:not([hidden])').count(), 1);
  const csvHref = await page.getAttribute('#exportGraphCsv', 'href');
  const jsonHref = await page.getAttribute('#exportGraphJson', 'href');
  assert.equal(csvHref, '/api/world/neighbors/export.csv?id=world%3Aticker%3Anvda&depth=1&type=ticker&q=amd');
  assert.equal(jsonHref, '/api/world/neighbors/export.json?id=world%3Aticker%3Anvda&depth=1&type=ticker&q=amd');

  const [rCsv, rJson] = await Promise.all([csvHref, jsonHref].map((h) => context.request.get(`${origin}${h}`)));
  assert.equal(rCsv.status(), 200);
  assert.equal(rCsv.headers()['content-disposition'], 'attachment; filename="world-neighbors-nvda-d1.csv"');
  assert.match(await rCsv.text(), /AMD,ticker,0\.9100,world:ticker:amd/);
  assert.equal(rJson.status(), 200);
  assert.equal(JSON.parse(await rJson.text()).summary.exportedNeighbors, 1);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 0, `${vp.name}: horizontal overflow ${overflow}px`);
  if (vp.phone) {
    for (const sel of ['#graphFilterInput', '#graphTypeFilter', '#exportGraphCsv', '#exportGraphJson']) {
      const box = await page.locator(sel).boundingBox();
      assert.ok(box && box.height >= 44, `${vp.name}: ${sel} height ${box?.height} < 44px`);
    }
  }
}

for (const vp of [
  { name: '1440x900', width: 1440, height: 900, phone: false },
  { name: '412x915', width: 412, height: 915, phone: true },
]) {
  test(`${vp.name}: World Entity graph filters co-mentions, escapes hostile labels, and serves native CSV/JSON exports`, { timeout: 60000 }, async () => {
    const srv = await startWorldServer({
      async listEntities() { return [{ entity: 'world:ticker:nvda', label: 'NVDA', items: 40 }]; },
      async sentimentBreakdown(entity, days) { return { ...SAMPLE_SENTIMENT, entity, days }; },
      async neighbors() { return SAMPLE_NEIGHBORS; },
    });
    const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: vp.phone, hasTouch: vp.phone });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`); });
    try {
      await assertGraphBrowserFlow(page, context, srv.origin, vp);
      assert.deepEqual(errors, [], `${vp.name}: unexpected browser errors: ${errors.join('; ')}`);
    } finally {
      await context.close();
      srv.server.closeAllConnections?.();
      await new Promise((r) => srv.server.close(r));
    }
  });
}
