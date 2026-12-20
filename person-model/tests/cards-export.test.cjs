/**
 * -----------------------------------------------------------------------------
 * @module cards-export.test
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

const PKG_ROOT = path.resolve(__dirname, '..');
const STORE_ROOT = path.resolve(PKG_ROOT, '..');
const TOOLCHAIN = process.env.STORE_CI_TOOLCHAIN
  ? (fs.existsSync(path.join(process.env.STORE_CI_TOOLCHAIN, 'node_modules'))
    ? path.join(path.resolve(process.env.STORE_CI_TOOLCHAIN), 'node_modules')
    : path.resolve(process.env.STORE_CI_TOOLCHAIN))
  : path.join(STORE_ROOT, 'scripts/toolchain/node_modules');

const express = require(path.join(TOOLCHAIN, 'express'));
const originalLoad = Module._load;
Module._load = function patchedLoad(request, parent, isMain) {
  if (request === 'express') return express;
  return originalLoad.call(this, request, parent, isMain);
};
const { chromium } = require(path.join(TOOLCHAIN, 'playwright'));
const exportLib = require('../routes/cards-export.mjs');
const { createPersonModelSurfaceRoutes } = require('../routes/person-model-routes.mjs');

function sampleState() {
  return {
    id: 'profile-v1',
    selfProfile: {
      profileId: 'self-profile',
      fullName: 'Workspace Owner',
      address: '1 Example Way, Springfield',
      email: 'owner@private.example.test',
      phone: '555-0199',
      clearance: 'SENSITIVE-CLEARANCE-MARKER',
      facts: [{ id: 'f1', category: 'household', text: 'Gate code is 9912' }],
      continuousLearningEnabled: true,
    },
    cards: [
      {
        cardId: 'card-alex',
        name: '=Alex Rivera',
        role: 'Program Director',
        organization: 'Summit Systems',
        relationship: 'Colleague',
        email: 'alex.private@summit.example.test',
        phone: '555-0101',
        source: 'eavesdrop',
        utterances: 14,
        lastHeardAt: '2026-12-19T09:00:00.000Z',
        topics: ['radar', 'milestone'],
        openCommitments: ['Send proposal draft by Friday'],
        recentQuotes: [{ quote: 'PRIVATE-VERBATIM-QUOTE-ALPHA', capturedAt: '2026-12-19T09:00:00.000Z' }],
        notes: 'PRIVATE-NOTE-DO-NOT-EXPORT',
        updatedAt: '2026-12-19T09:00:00.000Z',
      },
      {
        cardId: 'card-mia',
        name: 'Mia Morgan',
        role: 'Student',
        organization: 'Household',
        relationship: 'Family',
        email: '',
        phone: '',
        source: 'eavesdrop',
        utterances: 22,
        lastHeardAt: '2026-12-19T08:00:00.000Z',
        topics: ['robotics', 'schedule'],
        openCommitments: [],
        recentQuotes: [],
        notes: '',
        updatedAt: '2026-12-19T08:00:00.000Z',
      },
    ],
  };
}

function requestHttp(baseUrl, urlPath, headers = {}, method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = http.request(`${baseUrl}${urlPath}`, { method, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({
        status: res.statusCode,
        headers: res.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      }));
    });
    req.on('error', reject);
    req.end();
  });
}

function getHttp(baseUrl, urlPath, headers = {}) {
  return requestHttp(baseUrl, urlPath, headers, 'GET');
}

function startApp(stateRecord) {
  const app = express();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'person-model-export-'));
  app.get('/shared/ui/css/surface-themes.css', (_req, res) => res.type('text/css').send(':root{}'));
  app.get('/shared/ui/css/surface-glass.css', (_req, res) => res.type('text/css').send(''));
  app.get('/shared/ui/js/surface-theme.js', (_req, res) => res.type('text/javascript').send(''));
  const store = {
    query: async () => [structuredClone(stateRecord)],
    put: async () => {},
  };
  app.use('/api/person-model', (req, _res, next) => {
    if (req.headers['x-test-unauth'] !== '1') {
      req.principal = { id: 'fixture-owner', tenant: 'fixture-tenant', state: 'active', kind: 'person' };
    }
    next();
  }, createPersonModelSurfaceRoutes({ appPackageDir: PKG_ROOT, dataDir, store }));
  app.get('/api/jarvis/ambient/person/:ep', (req, res) => {
    if (req.params.ep === 'projection') return res.json({ semanticAvailable: false, ledger: null });
    res.json({ cards: [], people: [], asks: [], rows: [] });
  });
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => resolve({
      origin: `http://127.0.0.1:${server.address().port}`,
      close: async () => {
        await new Promise((done) => { server.closeAllConnections(); server.close(done); });
        fs.rmSync(dataDir, { recursive: true, force: true });
      },
    }));
  });
}

test('csvCell and parseCardsExportQuery enforce RFC 4180 formula safety and fail-closed query allowlist', () => {
  assert.equal(exportLib.csvCell(14), '14');
  assert.equal(exportLib.csvCell(true), 'true');
  assert.equal(exportLib.csvCell('=Alex Rivera'), "'=Alex Rivera");
  assert.equal(exportLib.csvCell('  =Alex Rivera'), "'  =Alex Rivera");
  assert.equal(exportLib.csvCell('+cmd, "test"'), "\"'+cmd, \"\"test\"\"\"");
  assert.deepEqual(exportLib.parseCardsExportQuery({}), {
    ok: true, filter: { relationship: 'all', commitments: 'all', q: '' },
  });
  assert.equal(exportLib.parseCardsExportQuery({ bogus: '1' }).ok, false);
  assert.equal(exportLib.parseCardsExportQuery({ commitments: 'closed' }).ok, false);
  assert.equal(exportLib.parseCardsExportQuery({ relationship: 'x'.repeat(61) }).ok, false);
  assert.equal(exportLib.parseCardsExportQuery({ q: 'x'.repeat(101) }).ok, false);
  assert.equal(exportLib.parseCardsExportQuery({ q: ['a', 'b'] }).ok, false);
  assert.equal(exportLib.findCallerOverrideHeader({ 'X-User-Sub': 'other' }), 'x-user-sub');
  assert.equal(exportLib.findCallerOverrideHeader({ accept: 'application/json' }), null);
});

test('routes enforce 403/400/200, HEAD parity, override-header rejection, and strict PII redaction across CSV/JSON/Markdown/summary', async (t) => {
  const fixture = await startApp(sampleState());
  t.after(() => fixture.close());

  const unauth = await getHttp(fixture.origin, '/api/person-model/profile-cards/export.csv', { 'x-test-unauth': '1' });
  assert.equal(unauth.status, 403);
  assert.equal(unauth.headers['cache-control'], 'private, no-store');
  assert.equal(unauth.headers['x-content-type-options'], 'nosniff');
  assert.equal((await getHttp(fixture.origin, '/api/person-model/profile-cards/summary', { 'x-test-unauth': '1' })).status, 403);
  const badQuery = await getHttp(fixture.origin, '/api/person-model/profile-cards/export.json?evil=1');
  assert.equal(badQuery.status, 400);

  for (const badHeader of ['x-oshal-user-sub', 'x-user-sub', 'x-owner-sub', 'x-forwarded-user', 'x-tenant-id', 'x-act-as']) {
    const h = { [badHeader]: 'other-person' };
    assert.equal((await getHttp(fixture.origin, '/api/person-model/profile-cards/summary', h)).status, 400, `summary rejects ${badHeader}`);
    assert.equal((await getHttp(fixture.origin, '/api/person-model/profile-cards/export.csv', h)).status, 400, `csv rejects ${badHeader}`);
    assert.equal((await getHttp(fixture.origin, '/api/person-model/profile-cards/export.md', h)).status, 400, `md rejects ${badHeader}`);
  }

  const forbiddenList = [
    '1 Example Way', 'Gate code is 9912', 'SENSITIVE-CLEARANCE-MARKER',
    'owner@private.example.test', 'alex.private@summit.example.test',
    '555-0101', '555-0199', 'PRIVATE-VERBATIM-QUOTE-ALPHA', 'PRIVATE-NOTE-DO-NOT-EXPORT',
  ];

  const sumHead = await requestHttp(fixture.origin, '/api/person-model/profile-cards/summary', {}, 'HEAD');
  assert.equal(sumHead.status, 200);
  assert.equal(sumHead.headers['cache-control'], 'private, no-store');
  assert.equal(sumHead.headers['x-content-type-options'], 'nosniff');
  assert.equal(sumHead.headers['x-export-count'], '2');
  assert.ok(Number(sumHead.headers['content-length']) > 40);
  assert.equal(sumHead.body, '');

  const sumRes = await getHttp(fixture.origin, '/api/person-model/profile-cards/summary');
  assert.equal(sumRes.status, 200);
  assert.equal(sumRes.headers['x-export-count'], '2');
  const sumJson = JSON.parse(sumRes.body);
  assert.equal(sumJson.schema, 'oshal.person-model.summary.v1');
  assert.equal(sumJson.summary.totalUtterances, 36);
  assert.equal(sumJson.summary.withOpenCommitments, 1);
  assert.equal(sumJson.summary.withContactInfo, 1);
  for (const forbidden of forbiddenList) {
    assert.doesNotMatch(sumRes.body, new RegExp(forbidden.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  }

  const csvHead = await requestHttp(fixture.origin, '/api/person-model/profile-cards/export.csv?commitments=open', {}, 'HEAD');
  assert.equal(csvHead.status, 200);
  assert.equal(csvHead.headers['x-export-count'], '1');
  assert.equal(csvHead.headers['content-disposition'], 'attachment; filename="ambient-business-cards.csv"');
  assert.equal(csvHead.body, '');

  const csvRes = await getHttp(fixture.origin, '/api/person-model/profile-cards/export.csv?commitments=open');
  assert.equal(csvRes.status, 200);
  assert.match(csvRes.headers['content-type'], /^text\/csv/i);
  assert.equal(csvRes.headers['content-disposition'], 'attachment; filename="ambient-business-cards.csv"');
  assert.equal(csvRes.headers['x-content-type-options'], 'nosniff');
  assert.equal(csvRes.headers['cache-control'], 'private, no-store');
  assert.equal(csvRes.headers['x-export-count'], '1');
  assert.equal(csvHead.headers['content-length'], csvRes.headers['content-length']);
  assert.match(csvRes.body, /'=Alex Rivera/);
  assert.doesNotMatch(csvRes.body, /Mia Morgan/);
  for (const forbidden of forbiddenList) {
    assert.doesNotMatch(csvRes.body, new RegExp(forbidden.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  }

  const jsonRes = await getHttp(fixture.origin, '/api/person-model/profile-cards/export.json?relationship=Colleague&q=radar');
  assert.equal(jsonRes.status, 200);
  assert.equal(jsonRes.headers['content-disposition'], 'attachment; filename="ambient-business-cards.json"');
  assert.equal(jsonRes.headers['x-export-count'], '1');
  const payload = JSON.parse(jsonRes.body);
  assert.equal(payload.schema, 'oshal.person-model.business-cards.v1');
  assert.equal(payload.exported, 'oshal.person-model.business-cards');
  assert.equal(payload.redacted, true);
  assert.equal(payload.matched, 1);
  assert.equal(payload.cards[0].hasContactInfo, true);
  assert.equal(payload.cards[0].quoteCount, 1);
  assert.equal('email' in payload.cards[0], false);
  assert.equal('phone' in payload.cards[0], false);
  assert.equal('recentQuotes' in payload.cards[0], false);
  assert.equal('notes' in payload.cards[0], false);
  assert.doesNotMatch(jsonRes.body, /PRIVATE-VERBATIM-QUOTE-ALPHA|alex\.private|Gate code/);

  const mdHead = await requestHttp(fixture.origin, '/api/person-model/profile-cards/export.md?relationship=Colleague', {}, 'HEAD');
  assert.equal(mdHead.status, 200);
  assert.equal(mdHead.headers['x-export-count'], '1');
  assert.equal(mdHead.headers['content-disposition'], 'attachment; filename="ambient-business-cards.md"');
  assert.equal(mdHead.body, '');

  const mdRes = await getHttp(fixture.origin, '/api/person-model/profile-cards/export.md?relationship=Colleague');
  assert.equal(mdRes.status, 200);
  assert.match(mdRes.headers['content-type'], /^text\/markdown/i);
  assert.equal(mdRes.headers['x-export-count'], '1');
  assert.match(mdRes.body, /Ambient Recall — Redacted Business Cards Directory/);
  assert.match(mdRes.body, /=Alex Rivera — Colleague/);
  for (const forbidden of forbiddenList) {
    assert.doesNotMatch(mdRes.body, new RegExp(forbidden.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  }
});

for (const [width, height] of [[1440, 900], [412, 915]]) {
  test(`${width}x${height}: Profile & Cards relationship/commitment filters and redacted CSV/JSON exports work in Chromium`, { timeout: 60000 }, async (t) => {
    const fixture = await startApp(sampleState());
    const browser = await chromium.launch({ headless: true });
    t.after(async () => { await browser.close(); await fixture.close(); });
    const phone = width <= 640;
    const context = await browser.newContext({ viewport: { width, height }, isMobile: phone, hasTouch: phone });
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    try {
      await page.goto(`${fixture.origin}/api/person-model/app?tab=cards`, { waitUntil: 'networkidle' });
      await page.waitForSelector('#business-cards-grid .biz-card');
      assert.equal(await page.locator('a.skip-link').getAttribute('href'), '#pm-main');
      assert.equal(await page.locator('#business-cards-grid .biz-card').count(), 2);
      const initChips = await page.locator('#cards-summary-chips').textContent();
      assert.match(initChips, /Showing:\s*2\/2/);
      assert.match(initChips, /Open commitments:\s*1/);
      assert.equal(await page.evaluate(() => document.getElementById('cards-clear-filters').hidden), true);

      await page.focus('.tabs [data-tab="recall"]');
      await page.keyboard.press('ArrowRight');
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-tab')), 'cards');

      await page.selectOption('#cards-relationship', 'Colleague');
      await page.selectOption('#cards-commitments', 'open');
      assert.equal(await page.locator('#business-cards-grid .biz-card').count(), 1);
      assert.match(await page.locator('#cards-count-badge').textContent(), /1 card/);
      assert.match(await page.locator('#cards-summary-chips').textContent(), /Showing:\s*1\/2/);
      assert.equal(await page.evaluate(() => document.getElementById('cards-clear-filters').hidden), false);

      const csvHref = await page.locator('#cards-export-csv').getAttribute('href');
      const jsonHref = await page.locator('#cards-export-json').getAttribute('href');
      const mdHref = await page.locator('#cards-export-md').getAttribute('href');
      assert.equal(csvHref, '/api/person-model/profile-cards/export.csv?relationship=Colleague&commitments=open');
      assert.equal(jsonHref, '/api/person-model/profile-cards/export.json?relationship=Colleague&commitments=open');
      assert.equal(mdHref, '/api/person-model/profile-cards/export.md?relationship=Colleague&commitments=open');

      const csvResp = await page.request.get(`${fixture.origin}${csvHref}`);
      assert.equal(csvResp.status(), 200);
      assert.match(await csvResp.text(), /'=Alex Rivera/);
      const mdResp = await page.request.get(`${fixture.origin}${mdHref}`);
      assert.equal(mdResp.status(), 200);
      assert.match(await mdResp.text(), /Redacted Business Cards Directory/);

      const metrics = await page.evaluate(() => {
        const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
        const selectors = ['#cards-filter', '#cards-relationship', '#cards-commitments', '#cards-clear-filters', '#cards-export-csv', '#cards-export-json', '#cards-export-md', '#new-card-toggle'];
        const heights = selectors.map((sel) => {
          const el = document.querySelector(sel);
          return { sel, h: el ? Math.round(el.getBoundingClientRect().height) : 0 };
        });
        return { overflow, heights };
      });
      assert.ok(metrics.overflow <= 1, `unexpected horizontal overflow (${metrics.overflow}px) at ${width}x${height}`);
      if (phone) {
        for (const item of metrics.heights) {
          assert.ok(item.h >= 44, `${item.sel} height ${item.h}px < 44px at ${width}x${height}`);
        }
      }

      await page.focus('#cards-filter');
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('#business-cards-grid .biz-card').count(), 2);
      assert.equal(await page.evaluate(() => document.getElementById('cards-clear-filters').hidden), true);
      assert.deepEqual(pageErrors, []);
    } finally {
      await context.close();
    }
  });
}
