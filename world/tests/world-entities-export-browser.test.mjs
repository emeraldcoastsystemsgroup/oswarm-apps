/**
 * -----------------------------------------------------------------------------
 * @module world-entities-export-browser.test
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

const OVERRIDE_HEADERS = [
  'x-user-id',
  'x-user-sub',
  'x-tenant-id',
  'x-forwarded-user',
  'x-remote-user',
  'x-auth-user',
];

const XSS_SUBJECT = '<img src=x onerror="window.__subjXss=1"> ACME';
const SAMPLE_ENTITIES = [
  { entity: 'world:ticker:nvda', label: 'NVDA', items: 40, lastSeen: '2026-12-19T14:00:00.000Z' },
  { entity: 'world:ticker:acme', label: XSS_SUBJECT, items: 25, lastSeen: '2026-12-19T13:30:00.000Z' },
  { entity: 'world:topic:macro-rates', label: '=CMD("calc") Rates', items: 18, lastSeen: '2026-12-19T12:00:00.000Z' },
  { entity: 'world:crypto:btc', label: '+BTC Spot', items: 12, lastSeen: '2026-12-19T11:00:00.000Z' },
  { entity: 'world:ticker:nvda', label: 'NVDA', items: 10, lastSeen: '2026-12-18T14:00:00.000Z' },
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

test('world-export entities unit: override headers, query validation, dedupe/sort, summary, and formula-safe CSV', () => {
  assert.equal(exportLib.rejectWorldOverrideHeaders({}), null);
  for (const h of OVERRIDE_HEADERS) {
    const err = exportLib.rejectWorldOverrideHeaders({ [h]: 'spoofed-actor' });
    assert.equal(err?.ok, false);
    assert.equal(err?.error, 'identity_override_rejected');
  }

  assert.equal(exportLib.parseWorldEntitiesExportQuery({ token: 'replace-with-value' }).ok, false);
  assert.equal(exportLib.parseWorldEntitiesExportQuery({ kind: 'bogus' }).ok, false);
  assert.equal(exportLib.parseWorldEntitiesExportQuery({ kind: ['ticker', 'crypto'] }).ok, false);
  assert.equal(exportLib.parseWorldEntitiesExportQuery({ limit: '201' }).ok, false);
  assert.equal(exportLib.parseWorldEntitiesExportQuery({ q: 'a'.repeat(121) }).ok, false);

  const valid = exportLib.parseWorldEntitiesExportQuery({ kind: 'ticker', q: 'nvda', limit: '50' });
  assert.deepEqual(valid, { ok: true, kind: 'ticker', q: 'nvda', limit: 50 });

  const normalized = exportLib.normalizeWorldEntities(SAMPLE_ENTITIES);
  assert.equal(normalized.length, 4, 'duplicate world:ticker:nvda collapsed keeping highest item count');
  assert.equal(normalized[0].entity, 'world:ticker:nvda');
  assert.equal(normalized[0].items, 40);

  const summary = exportLib.buildWorldEntitiesSummary(
    { ok: true, kind: '', q: '', limit: 200 },
    SAMPLE_ENTITIES,
    '2026-12-19T19:30:00.000Z',
  );
  assert.equal(summary.schema, 'world-entities-summary.v1');
  assert.equal(summary.summary.totalSubjects, 4);
  assert.equal(summary.summary.filteredSubjects, 4);
  assert.equal(summary.summary.totalItems, 95);
  assert.deepEqual(summary.summary.byKind, { ticker: 2, topic: 1, crypto: 1 });

  const csv = exportLib.entitiesToCsv(SAMPLE_ENTITIES, { kind: '', q: '' });
  const lines = csv.trimEnd().split('\r\n');
  assert.equal(lines[0], 'Subject,Kind,Items,Last Seen,Canonical Id');
  assert.match(csv, /"'=CMD\(""calc""\) Rates",topic,18,/);
  assert.match(csv, /'\+BTC Spot,crypto,12,/);

  const jsonExport = exportLib.buildWorldEntitiesJsonExport(valid, SAMPLE_ENTITIES, '2026-12-19T19:30:00.000Z');
  assert.equal(jsonExport.schema, 'world-entities-export.v1');
  assert.equal(jsonExport.summary.exportedSubjects, 1);
  assert.equal(jsonExport.entities[0].label, 'NVDA');
});

test('compiled World read-only summary/export routes enforce 6 override headers, 503 disabled, cold-read retry, and GET/HEAD parity', async () => {
  const s1 = await startWorldServer(null);
  try {
    for (const p of ['/api/world/entities/summary', '/api/world/entities/export.csv', '/api/world/entities/export.json']) {
      assert.equal((await fetch(`${s1.origin}${p}`)).status, 503);
      assert.equal((await fetch(`${s1.origin}${p}`, { method: 'HEAD' })).status, 503);
    }
  } finally {
    s1.server.closeAllConnections?.();
    await new Promise((r) => s1.server.close(r));
  }

  let attempts = 0;
  const s2 = await startWorldServer({
    async listEntities() {
      attempts += 1;
      if (attempts === 1) throw new Error('World archive read timed out');
      return SAMPLE_ENTITIES;
    },
    async sentimentBreakdown(entity, days) { return { ...SAMPLE_SENTIMENT, entity, days }; },
    async neighbors() { return []; },
  });
  try {
    // Reject all 6 caller-override headers across summary and export endpoints.
    for (const h of OVERRIDE_HEADERS) {
      for (const p of [
        '/api/world/entities/summary',
        '/api/world/entities/export.csv',
        '/api/world/entities/export.json',
        '/api/world/sentiment/export.csv?entity=world:ticker:nvda',
        '/api/world/neighbors/export.csv?id=world:ticker:nvda',
      ]) {
        const res = await fetch(`${s2.origin}${p}`, { headers: { [h]: 'forged-user' } });
        assert.equal(res.status, 400, `${h} rejected on ${p}`);
        assert.equal((await res.json()).error, 'identity_override_rejected');
      }
    }

    assert.equal((await fetch(`${s2.origin}/api/world/entities/summary?token=replace-with-value`)).status, 400);
    assert.equal((await fetch(`${s2.origin}/api/world/entities/export.csv?kind=ticker&kind=crypto`)).status, 400);

    // Cold-read timeout retries once then succeeds with GET/HEAD parity.
    const sumGet = await fetch(`${s2.origin}/api/world/entities/summary?kind=ticker`);
    assert.equal(sumGet.status, 200);
    assert.equal(attempts, 2, 'cold-read timeout retried once');
    assert.equal(sumGet.headers.get('cache-control'), 'private, no-store');
    assert.equal(sumGet.headers.get('x-content-type-options'), 'nosniff');
    const sumBody = await sumGet.text();
    assert.equal(Number(sumGet.headers.get('content-length')), Buffer.byteLength(sumBody, 'utf8'));
    assert.equal(JSON.parse(sumBody).summary.filteredSubjects, 2);

    const sumHead = await fetch(`${s2.origin}/api/world/entities/summary?kind=ticker`, { method: 'HEAD' });
    assert.equal(sumHead.status, 200);
    assert.equal(sumHead.headers.get('cache-control'), 'private, no-store');
    assert.equal(sumHead.headers.get('x-content-type-options'), 'nosniff');
    assert.ok(Number(sumHead.headers.get('content-length')) > 0);
    assert.equal(await sumHead.text(), '');

    const csvGet = await fetch(`${s2.origin}/api/world/entities/export.csv?kind=topic`);
    assert.equal(csvGet.status, 200);
    assert.equal(csvGet.headers.get('content-disposition'), 'attachment; filename="world-subjects-topic.csv"');
    assert.equal(csvGet.headers.get('cache-control'), 'private, no-store');
    assert.equal(csvGet.headers.get('x-content-type-options'), 'nosniff');
    const csvText = await csvGet.text();
    assert.equal(Number(csvGet.headers.get('content-length')), Buffer.byteLength(csvText, 'utf8'));
    assert.match(csvText, /"'=CMD\(""calc""\) Rates",topic,18,/);

    const csvHead = await fetch(`${s2.origin}/api/world/entities/export.csv?kind=topic`, { method: 'HEAD' });
    assert.equal(csvHead.status, 200);
    assert.equal(csvHead.headers.get('content-disposition'), 'attachment; filename="world-subjects-topic.csv"');
    assert.equal(Number(csvHead.headers.get('content-length')), Buffer.byteLength(csvText, 'utf8'));
    assert.equal(await csvHead.text(), '');

    const jsonGet = await fetch(`${s2.origin}/api/world/entities/export.json?kind=crypto`);
    assert.equal(jsonGet.status, 200);
    assert.equal(jsonGet.headers.get('content-disposition'), 'attachment; filename="world-subjects-crypto.json"');
    assert.equal(jsonGet.headers.get('cache-control'), 'private, no-store');
    const jsonText = await jsonGet.text();
    assert.equal(Number(jsonGet.headers.get('content-length')), Buffer.byteLength(jsonText, 'utf8'));
    assert.equal(JSON.parse(jsonText).summary.exportedSubjects, 1);

    const sentHead = await fetch(`${s2.origin}/api/world/sentiment/export.csv?entity=world:ticker:nvda`, { method: 'HEAD' });
    assert.equal(sentHead.status, 200);
    assert.equal(sentHead.headers.get('cache-control'), 'private, no-store');
    assert.ok(Number(sentHead.headers.get('content-length')) > 0);
    assert.equal(await sentHead.text(), '');
  } finally {
    s2.server.closeAllConnections?.();
    await new Promise((r) => s2.server.close(r));
  }
});

for (const vp of [
  { name: '1440x900', width: 1440, height: 900, phone: false },
  { name: '412x915', width: 412, height: 915, phone: true },
]) {
  test(`${vp.name}: World tracked subjects pure-DOM rail, skip-link, inert XSS, and synced CSV/JSON exports`, { timeout: 60000 }, async () => {
    const srv = await startWorldServer({
      async listEntities() { return SAMPLE_ENTITIES.slice(0, 4); },
      async sentimentBreakdown(entity, days) { return { ...SAMPLE_SENTIMENT, entity, days }; },
      async neighbors() { return []; },
    });
    const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: vp.phone, hasTouch: vp.phone });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`); });

    try {
      await page.goto(`${srv.origin}/api/world/app`, { waitUntil: 'networkidle' });
      assert.equal(await page.evaluate(() => window.__subjXss), undefined, 'hostile subject label stayed inert');
      assert.equal(await page.locator('#subjects img').count(), 0, 'zero injected img tags in subjects rail');

      // Keyboard skip-link focuses into view and targets #main.
      const skip = page.locator('a.skip-link');
      assert.equal(await skip.getAttribute('href'), '#main');
      await skip.focus();
      const skipBox = await skip.boundingBox();
      assert.ok(skipBox && skipBox.x >= 0 && skipBox.height >= 44 && skipBox.width >= 44, `${vp.name}: skip-link visible & >= 44px`);

      if (vp.phone) {
        await page.click('#subjPickerBtn');
      }
      await page.locator('#subjTools').waitFor({ state: 'visible' });
      assert.match(await page.locator('#subjSummary').innerText(), /4 of 4 subjects · 95 items/);

      for (const sel of ['#exportSubjCsv', '#exportSubjJson']) {
        const box = await page.locator(sel).boundingBox();
        assert.ok(box && box.height >= 44 && box.width >= 44, `${vp.name}: ${sel} touch target >= 44px`);
      }

      // Filter by asset class chip + keyword and verify summary & native export hrefs stay synced.
      await page.click('#kindChips button[data-kind="ticker"]');
      assert.match(await page.locator('#subjSummary').innerText(), /2 of 4 subjects · 65 items/);
      await page.fill('#subjSearch', 'nvda');
      assert.match(await page.locator('#subjSummary').innerText(), /1 of 4 subjects · 40 items/);

      const csvHref = await page.getAttribute('#exportSubjCsv', 'href');
      const jsonHref = await page.getAttribute('#exportSubjJson', 'href');
      assert.equal(csvHref, '/api/world/entities/export.csv?kind=ticker&q=nvda');
      assert.equal(jsonHref, '/api/world/entities/export.json?kind=ticker&q=nvda');

      const [rCsv, rJson, hCsv] = await Promise.all([
        context.request.get(`${srv.origin}${csvHref}`),
        context.request.get(`${srv.origin}${jsonHref}`),
        context.request.head(`${srv.origin}${csvHref}`),
      ]);
      assert.equal(rCsv.status(), 200);
      assert.equal(rCsv.headers()['content-disposition'], 'attachment; filename="world-subjects-ticker.csv"');
      assert.equal(rCsv.headers()['cache-control'], 'private, no-store');
      assert.match(await rCsv.text(), /NVDA,ticker,40,/);
      assert.equal(hCsv.status(), 200);
      assert.equal(rJson.status(), 200);
      assert.equal(JSON.parse(await rJson.text()).summary.exportedSubjects, 1);

      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(overflow <= 0, `${vp.name}: horizontal overflow ${overflow}px`);
      assert.deepEqual(errors, [], `${vp.name}: unexpected browser errors: ${errors.join('; ')}`);
    } finally {
      await context.close();
      srv.server.closeAllConnections?.();
      await new Promise((r) => srv.server.close(r));
    }
  });
}
