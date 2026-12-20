'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');

delete process.env.DISPLAY;
delete process.env.WAYLAND_DISPLAY;

const PKG = path.resolve(__dirname, '..');
const STORE_ROOT = path.resolve(PKG, '..');
const ROUTES = path.join(PKG, 'routes');

function resolveDep(name) {
  const roots = [
    process.env.STORE_CI_TOOLCHAIN,
    process.env.OSHAL_CORE_ROOT,
    path.join(STORE_ROOT, 'scripts', 'toolchain'),
  ].filter(Boolean);
  for (const root of roots) {
    const candidate = path.join(path.resolve(root), 'node_modules', name);
    if (fs.existsSync(candidate)) return require(candidate);
  }
  return require(name);
}

const express = resolveDep('express');
const { chromium } = resolveDep('playwright');
const quiet = { info() {}, warn() {}, error() {}, debug() {}, child() { return quiet; } };

function loadBakeOffRoutes() {
  const original = Module._load;
  Module._load = function (request, ...rest) {
    if (request === 'express') return express;
    if (request === '@/shared/logger') return { createChildLogger: () => quiet };
    if (request === '@/app/routes/caller-sub') {
      return { callerSub: (req) => req.oidc?.user?.sub || null };
    }
    if (request === '@/shared/services/database') {
      return { buildOwnerRlsPolicyStatements: () => [], runRuntimeSchemaBootstrap: async () => undefined };
    }
    if (request === '@/features/agent-management') {
      return { BotNodeClient: class {}, createRegistryEndpointResolver: () => null };
    }
    if (request === '@/app/routes/inline-bot-execution') {
      return { executeBotOrInline: async () => ({ response: '', cost: 0 }) };
    }
    if (request === '@/shared/middleware/authz') return { isOperator: () => false };
    if (request === '@/app/extensions/swarm/swarm-bot-registry') {
      return { getActiveRegistry: () => [], isBotAccessibleTo: () => true };
    }
    if (request === '@/features/quality-judge') return { JudgeService: class {} };
    if (request.startsWith('@/')) return {};
    return original.call(this, request, ...rest);
  };
  try {
    for (const key of Object.keys(require.cache)) if (key.startsWith(ROUTES)) delete require.cache[key];
    return require(path.join(ROUTES, 'bake-off-routes.js')).createBakeOffRoutes;
  } finally {
    Module._load = original;
  }
}

function fixturePool() {
  const jobs = [
    {
      id: 'job-1', owner_sub: 'alice', name: '=HYPERLINK("https://evil.example","Inbox triage") Bearer replace-with-demo-token-9002',
      prompt: 'Classify support tickets into billing, bug, or general.', rubric: ['accuracy', 'concision'],
      reference: null, quality_bar: 75, monthly_volume: 1000, lane_agent_ids: ['a1', 'a2'],
      created_at: '2026-12-10T00:00:00.000Z', updated_at: '2026-12-10T00:00:00.000Z',
    },
    {
      id: 'job-2', owner_sub: 'alice', name: 'Release notes summary',
      prompt: 'Summarize merged commits into customer-facing notes.', rubric: ['clarity'],
      reference: null, quality_bar: 85, monthly_volume: 200, lane_agent_ids: [],
      created_at: '2026-12-11T00:00:00.000Z', updated_at: '2026-12-11T00:00:00.000Z',
    },
  ];
  const runs = [{
    id: 'run-1', job_id: 'job-1', owner_sub: 'alice', status: 'complete',
    lanes_requested: 2, lanes_completed: 2, error: null,
    started_at: '2026-12-12T01:00:00.000Z', finished_at: '2026-12-12T01:02:00.000Z',
  }];
  const results = [
    {
      id: 'res-1', run_id: 'run-1', owner_sub: 'alice', lane_bot: '+CMD|fast-lane', lane_agent_id: 'a1',
      lane_harness: 'native', lane_provider: 'local', observed_model: 'model-fast', ok: true,
      cost_usd: 0.002, total_tokens: 400, duration_ms: 900, judge_score: 84, judge_mode: 'llm', error: null,
    },
    {
      id: 'res-2', run_id: 'run-1', owner_sub: 'alice', lane_bot: 'heavy-lane', lane_agent_id: 'a2',
      lane_harness: 'native', lane_provider: 'hosted', observed_model: 'model-heavy', ok: true,
      cost_usd: 0.012, total_tokens: 520, duration_ms: 1900, judge_score: 91, judge_mode: 'llm', error: null,
    },
  ];
  return {
    async query(text, values = []) {
      const sql = String(text);
      if (/FROM bake_off_jobs WHERE owner_sub = \$1 ORDER BY/.test(sql)) return { rows: jobs.filter((j) => j.owner_sub === values[0]) };
      if (/FROM bake_off_jobs WHERE id = \$1 AND owner_sub = \$2/.test(sql)) return { rows: jobs.filter((j) => j.id === values[0] && j.owner_sub === values[1]) };
      if (/FROM bake_off_runs WHERE id = \$1 AND job_id = \$2 AND owner_sub = \$3/.test(sql)) return { rows: runs.filter((r) => r.id === values[0] && r.job_id === values[1] && r.owner_sub === values[2]) };
      if (/FROM bake_off_runs WHERE job_id = \$1 AND owner_sub = \$2/.test(sql)) return { rows: runs.filter((r) => r.job_id === values[0] && r.owner_sub === values[1]) };
      if (/FROM bake_off_results WHERE run_id = \$1 AND owner_sub = \$2/.test(sql)) return { rows: results.filter((r) => r.run_id === values[0] && r.owner_sub === values[1]) };
      return { rows: [] };
    },
  };
}

async function withServer(fn) {
  const createBakeOffRoutes = loadBakeOffRoutes();
  const app = express();
  app.use((req, _res, next) => {
    const cookieSub = /(?:^|;\s*)bo_test_sub=([^;]+)/.exec(String(req.headers.cookie || ''))?.[1] || '';
    const sub = req.headers['x-test-sub'] || cookieSub;
    req.oidc = sub ? { isAuthenticated: () => true, user: { sub: String(sub) } } : { isAuthenticated: () => false };
    next();
  });
  app.get('/shared/ui/css/:file', (_req, res) => res.type('text/css').send(''));
  app.get('/shared/ui/js/:file', (_req, res) => res.type('text/javascript').send(''));
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  app.get('/api/bake-off/home-summary', (_req, res) => res.json({ items: [] }));
  app.use('/api/bake-off', createBakeOffRoutes({ pool: fixturePool(), appPackageDir: PKG }));
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  try {
    await fn(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
}

async function verifyChipsAndDownloads(page, width, height) {
  assert.equal(await page.locator('#skipBakeOff').getAttribute('href'), '#main-content');
  assert.equal(await page.locator('main#main-content').getAttribute('tabindex'), '-1');
  await page.click('#jobScopeChips button[data-scope="custom"]');
  assert.equal(await page.locator('#jobScopeChips button[data-scope="custom"]').getAttribute('aria-pressed'), 'true');
  await page.waitForFunction(() => document.querySelectorAll('#jobs button').length === 1);

  await page.fill('#jobFilter', 'no-such-job-needle');
  await page.waitForFunction(() => !document.getElementById('jobsEmptyBar').hidden);
  await page.click('#clearJobFilter');
  await page.waitForFunction(() => document.getElementById('jobsEmptyBar').hidden && document.querySelectorAll('#jobs button').length === 2);

  await page.fill('#jobFilter', 'Inbox');
  await page.waitForFunction(() => document.querySelectorAll('#jobs button').length === 1);
  const beforeSelect = await page.evaluate(() => ({
    summary: document.getElementById('jobsSummary').textContent,
    jobsHref: document.getElementById('exportJobsCsv').getAttribute('href'),
    reportBarHidden: document.getElementById('reportExportBar').hidden,
    overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    heights: ['jobFilter', 'exportJobsCsv', 'exportJobsJson', 'exportJobsMd'].map((id) => document.getElementById(id).getBoundingClientRect().height),
  }));
  assert.match(beforeSelect.summary, /2 saved · avg bar 80\/100/);
  assert.equal(beforeSelect.jobsHref, '/api/bake-off/jobs/export?format=csv&q=Inbox');
  assert.equal(beforeSelect.reportBarHidden, true);
  assert.equal(beforeSelect.overflowX, false, `zero horizontal overflow before select at ${width}x${height}`);
  assert.ok(beforeSelect.heights.every((h) => h >= 44), `job filter & export links >= 44px at ${width}x${height}`);

  const [jobsDl] = await Promise.all([page.waitForEvent('download'), page.click('#exportJobsCsv')]);
  assert.equal(jobsDl.suggestedFilename(), 'bake-off-jobs.csv');
  const jobsCsv = fs.readFileSync(await jobsDl.path(), 'utf8');
  assert.ok(jobsCsv.includes("'=HYPERLINK(") && !jobsCsv.includes('Release notes') && !jobsCsv.includes('replace-with-demo-token-9002'));

  const [jobsMdDl] = await Promise.all([page.waitForEvent('download'), page.click('#exportJobsMd')]);
  assert.equal(jobsMdDl.suggestedFilename(), 'bake-off-jobs.md');
  const jobsMd = fs.readFileSync(await jobsMdDl.path(), 'utf8');
  assert.ok(jobsMd.includes('# AI Bake-Off Saved Jobs Brief') && !jobsMd.includes('replace-with-demo-token-9002'));
}

async function runViewport(browser, base, width, height) {
  const context = await browser.newContext({
    viewport: { width, height },
    isMobile: width < 640,
    hasTouch: width < 640,
    acceptDownloads: true,
  });
  await context.addCookies([{ name: 'bo_test_sub', value: 'alice', url: base }]);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  try {
    await page.goto(`${base}/api/bake-off/`, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => document.querySelectorAll('#jobs button').length === 2);
    await verifyChipsAndDownloads(page, width, height);

    await page.click('#jobs button[data-id="job-1"]');
    await page.waitForFunction(() => !document.getElementById('reportExportBar').hidden);

    const afterSelect = await page.evaluate(() => ({
      overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      heights: ['exportReportCsv', 'exportReportJson', 'exportReportMd'].map((id) => document.getElementById(id).getBoundingClientRect().height),
    }));
    assert.equal(afterSelect.overflowX, false, `zero horizontal overflow after report render at ${width}x${height}`);
    assert.ok(afterSelect.heights.every((h) => h >= 44), `report export links >= 44px at ${width}x${height}`);

    const [repDl] = await Promise.all([page.waitForEvent('download'), page.click('#exportReportCsv')]);
    assert.equal(repDl.suggestedFilename(), 'bake-off-report.csv');
    const repCsv = fs.readFileSync(await repDl.path(), 'utf8');
    assert.ok(repCsv.includes("'=HYPERLINK(") && repCsv.includes("'+CMD|fast-lane") && repCsv.includes('10.00'));

    const [repMdDl] = await Promise.all([page.waitForEvent('download'), page.click('#exportReportMd')]);
    assert.equal(repMdDl.suggestedFilename(), 'bake-off-report.md');
    const repMd = fs.readFileSync(await repMdDl.path(), 'utf8');
    assert.ok(repMd.includes('# AI Bake-Off Report') && !repMd.includes('replace-with-demo-token-9002'));

    await page.click('#del');
    await page.waitForFunction(() => !document.getElementById('askSheet').hidden);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.getElementById('askSheet').hidden);
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'del', `Escape restores focus to #del at ${width}x${height}`);
    assert.deepEqual(errors, [], `zero console/page errors at ${width}x${height}`);
  } finally {
    await context.close();
  }
}

test('Chromium 1440x900 and 412x915 filter saved jobs and download native jobs & report CSV attachments', async () => {
  await withServer(async (base) => {
    const browser = await chromium.launch({ headless: true });
    try {
      await runViewport(browser, base, 1440, 900);
      await runViewport(browser, base, 412, 915);
    } finally {
      await browser.close();
    }
  });
});
