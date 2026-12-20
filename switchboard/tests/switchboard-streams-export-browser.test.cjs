'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const PKG = path.resolve(__dirname, '..');
const ROUTE_FILE = path.join(PKG, 'routes', 'switchboard-streams-routes.js');

function loadFromToolchain(pkgName) {
  const roots = [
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

function parseCookie(header, name) {
  for (const part of String(header || '').split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === name) return decodeURIComponent(rest.join('='));
  }
  return null;
}

function makePool() {
  const posts = [
    {
      post_id: 'aaaaaaaa-1111-4111-8111-111111111111', user_sub: 'e2e-owner', workspace_id: null,
      title: '=HYPERLINK("https://example.invalid") Launch Post', body: 'Streams export test copy',
      state: 'draft', tags: ['launch'], source: 'manual', judge_score: 9, note: null,
      scheduled_at: null, published_at: null, created_at: '2026-12-18T10:00:00Z', updated_at: '2026-12-19T08:00:00Z',
    },
    {
      post_id: 'bbbbbbbb-2222-4222-8222-222222222222', user_sub: 'e2e-owner', workspace_id: null,
      title: 'Approved Release Note', body: 'Ready for review',
      state: 'approved', tags: ['release'], source: 'manual', judge_score: 8, note: null,
      scheduled_at: null, published_at: null, created_at: '2026-12-18T11:00:00Z', updated_at: '2026-12-19T09:00:00Z',
    },
    {
      post_id: 'cccccccc-3333-4333-8333-333333333333', user_sub: 'other-owner', workspace_id: null,
      title: 'Other Owner Private Draft', body: 'Must stay isolated',
      state: 'draft', tags: [], source: 'manual', judge_score: 5, note: null,
      scheduled_at: null, published_at: null, created_at: '2026-12-18T12:00:00Z', updated_at: '2026-12-19T07:00:00Z',
    },
  ];
  const variants = [
    { post_id: posts[0].post_id, user_sub: 'e2e-owner', platform: 'x', body: 'Launch on X', status: 'pending' },
    { post_id: posts[1].post_id, user_sub: 'e2e-owner', platform: 'linkedin', body: 'Approved on LI', status: 'pending' },
  ];
  return {
    async query(sql, params = []) {
      const s = String(sql).replace(/\s+/g, ' ').trim();
      if (/^SELECT state, COUNT\(\*\)::int AS n FROM oshal_switchboard_stream_posts/i.test(s)) {
        const counts = new Map();
        for (const p of posts) if (p.user_sub === params[0]) counts.set(p.state, (counts.get(p.state) || 0) + 1);
        const rows = [...counts.entries()].map(([state, n]) => ({ state, n }));
        return { rows, rowCount: rows.length };
      }
      if (/^SELECT p\.\*, .*FROM oshal_switchboard_stream_posts p WHERE/i.test(s)) {
        const sub = params[0];
        let rows = posts.filter((p) => p.user_sub === sub).map((p) => ({ ...p, revision_count: 0 }));
        if (s.includes('p.state =')) {
          const st = params.find((v, idx) => idx > 0 && ['draft', 'in_review', 'approved', 'scheduled', 'published', 'rejected', 'failed', 'archived'].includes(v));
          if (st) rows = rows.filter((p) => p.state === st);
        }
        if (s.includes('ILIKE')) {
          const raw = params.find((v) => typeof v === 'string' && v.startsWith('%') && v.endsWith('%')) || '';
          const needle = raw.slice(1, -1).toLowerCase();
          rows = rows.filter((p) => `${p.title} ${p.body}`.toLowerCase().includes(needle));
        }
        return { rows, rowCount: rows.length };
      }
      if (/^SELECT \* FROM oshal_switchboard_stream_variants WHERE user_sub = \$1 AND post_id = ANY/i.test(s)) {
        const [sub, ids] = params;
        const rows = variants.filter((v) => v.user_sub === sub && ids.includes(v.post_id));
        return { rows, rowCount: rows.length };
      }
      if (/^SELECT post_id, COUNT\(\*\)::int AS n FROM oshal_switchboard_stream_revisions/i.test(s)) {
        return { rows: [], rowCount: 0 };
      }
      return { rows: [], rowCount: 0 };
    },
  };
}

function loadStreamsRoute() {
  const stubs = {
    express,
    path,
    '@/shared/logger': { createChildLogger: () => ({ info() {}, warn() {}, error() {}, debug() {} }) },
    '@/shared/services/database': { buildOwnerRlsPolicyStatements: () => [], runRuntimeSchemaBootstrap: async () => {} },
    '@/shared/services/database/request-identity': { runWithSystemIdentity: async (fn) => fn() },
    '@/shared/security/explicit-write-confirmation': {
      hasExplicitWriteConfirmation: (body) => !!body && body.confirm === true,
      confirmationRequiredPayload: (guard, action) => ({ error: 'confirmation_required', guard, message: `${action}` }),
    },
    './switchboard-compose-routes': { publishTo: async () => ({ ok: false }) },
    './switchboard-publish-policy': {
      evaluateScheduledPublishGate: () => ({ allowed: false, reason: 'deployment_executor_disabled' }),
      isDeploymentExecutorArmed: () => false,
      readOptedInOwners: async () => new Set(),
    },
    './switchboard-streams-model': require(path.join(PKG, 'routes', 'switchboard-streams-model.js')),
    './switchboard-streams-export': require(path.join(PKG, 'routes', 'switchboard-streams-export.js')),
  };
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', '__filename', '__dirname', fs.readFileSync(ROUTE_FILE, 'utf8'))(
    (id) => {
      if (Object.prototype.hasOwnProperty.call(stubs, id)) return stubs[id];
      throw new Error(`unexpected require: ${id}`);
    },
    mod, mod.exports, ROUTE_FILE, path.dirname(ROUTE_FILE),
  );
  return mod.exports.createStreamsRoutes;
}

let server;
let baseUrl;
let browser;

before(async () => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const sub = req.headers['x-test-sub'] || parseCookie(req.headers.cookie, 'sb_test_sub');
    if (sub) req.oidc = { user: { sub: String(sub) } };
    next();
  });
  app.get('/shared/ui/css/:f', (_req, res) => res.type('text/css').send(''));
  app.get('/shared/ui/js/surface-theme.js', (_req, res) => res.type('application/javascript').send(''));
  app.get('/shared/ui/js/document-handoff.js', (_req, res) => {
    res.type('application/javascript').send('export function registerDocumentSession(){}');
  });
  app.get('/api/switchboard/workspaces', (_req, res) => res.json({ workspaces: [] }));
  const createStreamsRoutes = loadStreamsRoute();
  app.use('/api/switchboard/streams', createStreamsRoutes({ pool: makePool(), appPackageDir: PKG }));
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true });
});

after(async () => {
  if (browser) await browser.close();
  if (server) await new Promise((resolve) => server.close(resolve));
});

async function runViewportExportCheck(viewport, isMobile) {
  const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile, acceptDownloads: true });
  await context.addCookies([{ name: 'sb_test_sub', value: 'e2e-owner', url: baseUrl }]);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  try {
    await page.goto(`${baseUrl}/api/switchboard/streams`, { waitUntil: 'networkidle' });
    assert.equal(await page.locator('a.skip-link').count(), 1);
    assert.match(await page.locator('#streamSummaryChips').innerText(), /1 shown/);
    assert.match(await page.locator('#streamSummaryChips').innerText(), /2 total/);
    assert.equal(await page.locator('#clearStreamFilters').isDisabled(), true);

    await page.fill('#qbox', 'Launch');
    assert.equal(await page.locator('#clearStreamFilters').isDisabled(), false);
    const href = await page.getAttribute('#expStreamsCsv', 'href');
    const jsonHref = await page.getAttribute('#expStreamsJson', 'href');
    assert.ok(href.includes('format=csv') && href.includes('state=draft') && href.includes('q=Launch'), `synced href: ${href}`);
    assert.ok(jsonHref.includes('format=json') && jsonHref.includes('state=draft') && jsonHref.includes('q=Launch'), `synced json href: ${jsonHref}`);

    const [jsonResp, jsonHead] = await Promise.all([
      context.request.get(`${baseUrl}${jsonHref}`),
      context.request.head(`${baseUrl}${jsonHref}`),
    ]);
    assert.equal(jsonResp.status(), 200);
    assert.equal(jsonResp.headers()['x-export-count'], '1');
    assert.equal(JSON.parse(await jsonResp.text()).schema, 'oshal.switchboard.streams.v1');
    assert.equal(jsonHead.status(), 200);
    assert.equal(jsonHead.headers()['x-export-count'], '1');

    if (isMobile) {
      const clearH = await page.evaluate(() => Math.round(document.getElementById('clearStreamFilters').getBoundingClientRect().height));
      assert.ok(clearH >= 44, `phone #clearStreamFilters height >= 44px: ${clearH}`);
      await page.click('#moreBtn');
      const heights = await page.evaluate(() => ({
        csv: Math.round(document.getElementById('expStreamsCsv').getBoundingClientRect().height),
        json: Math.round(document.getElementById('expStreamsJson').getBoundingClientRect().height),
      }));
      assert.ok(heights.csv >= 44 && heights.json >= 44, `phone export tap targets >= 44px: ${JSON.stringify(heights)}`);
    }
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.click('#expStreamsCsv'),
    ]);
    assert.equal(download.suggestedFilename(), 'switchboard-streams.csv');
    const filePath = await download.path();
    const csv = fs.readFileSync(filePath, 'utf8');
    assert.ok(csv.includes("'=HYPERLINK("), 'downloaded CSV neutralizes formula');
    assert.ok(!csv.includes('Other Owner Private Draft'), 'downloaded CSV excludes other owners');
    assert.ok(!csv.includes('Approved Release Note'), 'downloaded CSV respects active filter');

    if (isMobile) await page.click('#moreClose');
    // Escape inside #qbox clears active search cleanly.
    await page.focus('#qbox');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#qbox').inputValue(), '');
    assert.equal(await page.locator('#clearStreamFilters').isDisabled(), true);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
    assert.equal(overflow, false, 'zero horizontal overflow');
    assert.deepEqual(errors, [], `zero console/page errors: ${errors.join('; ')}`);
  } finally {
    await context.close();
  }
}

test('desktop 1440x900: Streams Export CSV link tracks filters and downloads neutralized CSV', async () => {
  await runViewportExportCheck({ width: 1440, height: 900 }, false);
});

test('phone 412x915: Streams More sheet Export CSV/JSON controls meet >= 44px and download CSV', async () => {
  await runViewportExportCheck({ width: 412, height: 915 }, true);
});
