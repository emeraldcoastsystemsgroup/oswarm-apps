'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const Module = require('node:module');
const path = require('node:path');

function loadFromToolchain(pkg) {
  const roots = [
    process.env.STORE_CI_TOOLCHAIN,
    process.env.STORE_CI_TOOLCHAIN && path.join(process.env.STORE_CI_TOOLCHAIN, 'node_modules'),
    process.env.OSHAL_CORE_ROOT && path.join(process.env.OSHAL_CORE_ROOT, 'node_modules'),
    path.resolve(__dirname, '../../scripts/toolchain/node_modules'),
  ].filter(Boolean);
  for (const root of roots) {
    const candidate = path.join(root, pkg);
    if (fs.existsSync(candidate)) return require(candidate);
  }
  return require(pkg);
}

const { chromium } = loadFromToolchain('playwright');
const express = loadFromToolchain('express');

function loadCompiledModule(filePath, overrides) {
  const mod = new Module(filePath, module);
  mod.filename = filePath;
  mod.paths = Module._nodeModulePaths(path.dirname(filePath));
  mod.require = (request) => {
    if (Object.prototype.hasOwnProperty.call(overrides, request)) return overrides[request];
    return require(request);
  };
  mod._compile(fs.readFileSync(filePath, 'utf8'), filePath);
  return mod.exports;
}

const homeSummaryMod = loadCompiledModule(path.resolve(__dirname, '../routes/home-summary.js'), {
  express,
  '@/shared/middleware/authz': { isOperator: () => true },
});
const { createHomeSummaryRoutes } = homeSummaryMod;
const { createReviewRoutes } = loadCompiledModule(path.resolve(__dirname, '../routes/review.js'), {
  express,
  './home-summary': homeSummaryMod,
});

const SEED_ROWS = [
  {
    workflow_name: 'Finance Ops Discovery',
    status: 'running',
    started_at: '2026-12-19T11:00:00.000Z',
    node_title: 'Assess data links',
    excerpt: 'Checking ledger sync readiness.',
  },
  {
    workflow_name: 'Support Triage Discovery',
    status: 'escalated',
    started_at: '2026-12-18T14:20:00.000Z',
    node_title: 'Review permissions',
    excerpt: '=CMD|test escalated summary',
  },
  {
    workflow_name: 'HR Onboarding Discovery',
    status: 'completed',
    started_at: '2026-12-16T08:15:00.000Z',
    node_title: 'Deliver proposal',
    excerpt: 'Completed workflow evidence',
  },
];

const HOME_PLAN = {
  apps: [
    {
      name: 'finance',
      displayName: 'Finance Workspace',
      suite: 'ai-finance',
      description: 'Trading and budget tracking',
      integrationSources: [{ offers: [{ label: 'Review budget', targetApp: 'presentations', state: 'available' }] }],
    },
    {
      name: 'career-hunter',
      displayName: 'Career Hunter',
      suite: 'ai-productivity',
      description: 'Job discovery and pipeline',
      integrationSources: [{ offers: [{ label: 'Draft cover letter', targetApp: 'office', state: 'available' }] }],
    },
  ],
};

let browser;
let server;
let origin;

before(async () => {
  const pool = {
    async query(q) {
      if (q.text.includes('FILTER(WHERE')) {
        return { rows: [{ running: '1', review: '1', completed: '1' }] };
      }
      return { rows: SEED_ROWS };
    },
  };
  const ctx = {
    appPackageDir: path.resolve(__dirname, '..'),
    pool,
    intent: async () => ({ roles: ['@app-admin'] }),
  };
  const app = express();
  app.use((req, _res, next) => {
    req.oidc = { isAuthenticated: () => true, user: { sub: 'op-sub-1' } };
    next();
  });
  app.get('/cockpit/js/app-handoff.js', (_req, res) => {
    res.type('application/javascript').send('export function receiveHandoff() {}');
  });
  app.get('/cockpit/js/app-workflows.js', (_req, res) => {
    res.type('application/javascript').send('export async function mountConnectedActions() {}');
  });
  app.get('/api/swarm/apps/home-plan', (_req, res) => res.json(HOME_PLAN));
  app.use('/api/capability-ideator/review', createReviewRoutes(ctx));
  app.use('/api/capability-ideator/home-summary', createHomeSummaryRoutes(ctx));
  app.use((req, res) => {
    if (req.path.endsWith('.css')) return res.type('text/css').send('');
    if (req.path.endsWith('.js')) return res.type('application/javascript').send('');
    return res.status(404).end();
  });

  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true });
});

after(async () => {
  await browser?.close();
  if (server) await new Promise((resolve) => server.close(resolve));
});

async function auditLayout(page) {
  return page.evaluate(() => {
    const vis = (el) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return r.width > 1 && r.height > 1 && cs.display !== 'none' && cs.visibility !== 'hidden';
    };
    const small = [...document.querySelectorAll('button, input:not([type="hidden"]), select, a.btn-link')]
      .filter(vis)
      .map((el) => {
        const r = el.getBoundingClientRect();
        return { id: el.id || '', tag: el.tagName.toLowerCase(), h: Math.round(r.height) };
      })
      .filter((c) => c.h < 44);
    return {
      overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      small,
    };
  });
}

async function verifyBriefAndExports(page, label) {
  await page.goto(`${origin}/api/capability-ideator/review`, { waitUntil: 'load' });
  await page.waitForSelector('#runStatusFilter', { state: 'visible' });
  assert.equal(await page.getAttribute('#skipIdeator', 'href'), '#main-content');
  assert.equal(await page.getAttribute('main#main-content', 'tabindex'), '-1');
  assert.equal(await page.textContent('#runFilterSummary'), 'Showing 3 of 3 runs');
  const briefMetrics = await auditLayout(page);
  assert.equal(briefMetrics.overflowX, false, `zero horizontal overflow on Brief at ${label}`);
  assert.deepEqual(briefMetrics.small, [], `zero sub-44px controls on Brief at ${label}: ${JSON.stringify(briefMetrics.small)}`);

  await page.click('#runStatusChips button[data-status="review"]');
  assert.equal(await page.getAttribute('#runStatusChips button[data-status="review"]', 'aria-pressed'), 'true');
  assert.equal(await page.textContent('#runFilterSummary'), 'Showing 1 of 3 runs');

  const csvHref = await page.getAttribute('#exportCsv', 'href');
  const jsonHref = await page.getAttribute('#exportJson', 'href');
  const mdHref = await page.getAttribute('#exportMd', 'href');
  assert.equal(csvHref, '/api/capability-ideator/review/export.csv?status=review');
  assert.equal(jsonHref, '/api/capability-ideator/review/export.json?status=review');
  assert.equal(mdHref, '/api/capability-ideator/review/export.md?status=review');

  const csvRes = await fetch(`${origin}${csvHref}`);
  assert.equal(csvRes.status, 200);
  assert.equal(csvRes.headers.get('cache-control'), 'private, no-store');
  assert.equal(csvRes.headers.get('x-content-type-options'), 'nosniff');
  const csvText = await csvRes.text();
  assert.ok(csvText.includes('Support Triage Discovery') && csvText.includes("'=CMD|test") && !csvText.includes('Finance Ops Discovery'));
  const mdRes = await fetch(`${origin}${mdHref}`);
  assert.equal(mdRes.status, 200);
  assert.match(await mdRes.text(), /# Capability Ideator Discovery Runs Brief/);
  assert.equal((await fetch(`${origin}${csvHref}`, { method: 'HEAD' })).status, 200);
  const payload = await (await fetch(`${origin}${jsonHref}`)).json();
  assert.equal(payload.runs.length, 1);
}

async function verifyDirectory(page, label) {
  await page.click('#tab-directory');
  await page.waitForSelector('#dirSummary', { state: 'visible' });
  assert.equal(await page.textContent('#dirSummary'), 'Showing 2 of 2 applications');
  await page.fill('#dirSearch', 'no-such-app-needle');
  await page.waitForSelector('#dirEmptyBar:not([hidden])');
  await page.click('#clearDirFilter');
  assert.equal(await page.textContent('#dirSummary'), 'Showing 2 of 2 applications');
  await page.fill('#dirSearch', 'career');
  assert.equal(await page.textContent('#dirSummary'), 'Showing 1 of 2 applications');
  const dirMetrics = await auditLayout(page);
  assert.equal(dirMetrics.overflowX, false, `zero horizontal overflow on Directory at ${label}`);
  assert.deepEqual(dirMetrics.small, [], `zero sub-44px controls on Directory at ${label}: ${JSON.stringify(dirMetrics.small)}`);
}

for (const [label, viewport, isMobile] of [
  ['phone 412x915', { width: 412, height: 915 }, true],
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
]) {
  test(`${label}: Recorded work status filter, query-synced native CSV/JSON/MD exports, directory counter, and >= 44px controls`, async () => {
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    try {
      await verifyBriefAndExports(page, label);
      await verifyDirectory(page, label);
      assert.deepEqual(errors, [], `zero page errors at ${label}: ${errors.join('; ')}`);
    } finally {
      await context.close();
    }
  });
}
