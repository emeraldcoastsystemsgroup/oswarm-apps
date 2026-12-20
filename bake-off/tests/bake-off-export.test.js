'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');

const ROUTES = path.resolve(__dirname, '..', 'routes');
const exportLib = require(path.join(ROUTES, 'bake-off-export.js'));
const scoring = require(path.join(ROUTES, 'bake-off-scoring.js'));
const quiet = { info() {}, warn() {}, error() {}, debug() {}, child() { return quiet; } };

function frameworkStub(request) {
  if (request === '@/shared/logger') return { createChildLogger: () => quiet };
  if (request === '@/app/routes/caller-sub') return { callerSub: (req) => req.sub || null };
  if (request === '@/shared/services/database') {
    return { buildOwnerRlsPolicyStatements: () => [], runRuntimeSchemaBootstrap: async () => undefined };
  }
  if (request === '@/features/agent-management') {
    return { BotNodeClient: class {}, createRegistryEndpointResolver: () => null };
  }
  return {};
}

function mount(pool) {
  const handlers = {};
  const router = {};
  for (const method of ['get', 'head', 'post', 'patch', 'delete', 'put']) {
    router[method] = (paths, fn) => {
      for (const p of [].concat(paths)) handlers[`${method.toUpperCase()} ${p}`] = fn;
    };
  }
  const original = Module._load;
  Module._load = function (request, ...rest) {
    if (request === 'express') return { Router: () => router };
    if (request.startsWith('@/')) return frameworkStub(request);
    return original.call(this, request, ...rest);
  };
  try {
    for (const key of Object.keys(require.cache)) if (key.startsWith(ROUTES)) delete require.cache[key];
    require(path.join(ROUTES, 'bake-off-routes.js')).createBakeOffRoutes({ pool, appPackageDir: path.resolve(__dirname, '..') });
  } finally {
    Module._load = original;
  }
  return handlers;
}

const FIXTURE_JOBS = [
  {
    id: 'job-1', owner_sub: 'alice', name: '=HYPERLINK("https://evil.example","Inbox triage") Bearer replace-with-demo-token-9001',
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
  {
    id: 'job-bob', owner_sub: 'bob', name: 'Bob private benchmark',
    prompt: 'Private benchmark prompt for bob only.', rubric: ['accuracy'],
    reference: null, quality_bar: 90, monthly_volume: 500, lane_agent_ids: [],
    created_at: '2026-12-12T00:00:00.000Z', updated_at: '2026-12-12T00:00:00.000Z',
  },
];
const FIXTURE_RUNS = [{
  id: 'run-1', job_id: 'job-1', owner_sub: 'alice', status: 'complete',
  lanes_requested: 2, lanes_completed: 2, error: null,
  started_at: '2026-12-12T01:00:00.000Z', finished_at: '2026-12-12T01:02:00.000Z',
}];
const FIXTURE_RESULTS = [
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

function fixturePool() {
  return {
    async query(text, values = []) {
      const sql = String(text);
      if (/FROM bake_off_jobs WHERE owner_sub = \$1 ORDER BY/.test(sql)) return { rows: FIXTURE_JOBS.filter((j) => j.owner_sub === values[0]) };
      if (/FROM bake_off_jobs WHERE id = \$1 AND owner_sub = \$2/.test(sql)) return { rows: FIXTURE_JOBS.filter((j) => j.id === values[0] && j.owner_sub === values[1]) };
      if (/FROM bake_off_runs WHERE id = \$1 AND job_id = \$2 AND owner_sub = \$3/.test(sql)) return { rows: FIXTURE_RUNS.filter((r) => r.id === values[0] && r.job_id === values[1] && r.owner_sub === values[2]) };
      if (/FROM bake_off_runs WHERE job_id = \$1 AND owner_sub = \$2/.test(sql)) return { rows: FIXTURE_RUNS.filter((r) => r.job_id === values[0] && r.owner_sub === values[1]) };
      if (/FROM bake_off_results WHERE run_id = \$1 AND owner_sub = \$2/.test(sql)) return { rows: FIXTURE_RESULTS.filter((r) => r.run_id === values[0] && r.owner_sub === values[1]) };
      return { rows: [] };
    },
  };
}

async function call(handler, req) {
  const headers = new Map();
  const res = {
    statusCode: 200,
    headersSent: false,
    body: null,
    text: '',
    setHeader(k, v) { headers.set(String(k).toLowerCase(), String(v)); return this; },
    status(code) { this.statusCode = code; return this; },
    json(obj) { this.body = obj; this.headersSent = true; return this; },
    send(payload) { this.text = String(payload ?? ''); this.headersSent = true; return this; },
    end(payload) { if (payload !== undefined) this.text = String(payload); this.headersSent = true; return this; },
  };
  await handler({ method: 'GET', headers: {}, params: {}, body: {}, query: {}, originalUrl: '/', ...req }, res);
  return { ...res, headers };
}

test('pure export helpers summarize jobs and render formula-safe CSV for jobs and reports', () => {
  const jobs = [
    { id: 'j1', name: '=SUM(A1)', qualityBar: 70, monthlyVolume: 500, laneAgentIds: ['a1'], rubric: ['r1', 'r2'], createdAt: '2026-12-10T00:00:00Z', updatedAt: '2026-12-10T00:00:00Z' },
    { id: 'j2', name: '@ALERT', qualityBar: 90, monthlyVolume: 300, laneAgentIds: [], rubric: ['r1'], createdAt: '2026-12-11T00:00:00Z', updatedAt: '2026-12-11T00:00:00Z' },
  ];
  assert.deepEqual(exportLib.summarizeJobsPortfolio(jobs), {
    totalJobs: 2, avgQualityBar: 80, totalMonthlyVolume: 800, customLaneJobs: 1, rubricCriteriaTotal: 3,
  });
  const jCsv = exportLib.jobsToCsv(jobs);
  assert.match(jCsv, /^job_id,name,quality_bar,monthly_volume,custom_lane_count,rubric_criteria_count,created_at,updated_at\r\n/);
  assert.ok(jCsv.includes("'=SUM(A1)") && jCsv.includes("'@ALERT"));
  assert.equal(exportLib.textCsvCell('  =1+1'), "'  =1+1");
  assert.equal(exportLib.textCsvCell('\u0000+cmd'), "'\u0000+cmd");
  assert.equal(exportLib.textCsvCell('\u00a0-10'), "'\u00a0-10");
  assert.equal(exportLib.textCsvCell('\u200b@SUM(A1)'), "'\u200b@SUM(A1)");
  assert.equal(exportLib.textCsvCell('\ufeff=CMD()'), "'\ufeff=CMD()");
  assert.equal(exportLib.textCsvCell('Bearer replace-with-demo-token-123456').includes('replace-with-demo-token-123456'), false);
  assert.equal(exportLib.filterJobs(jobs, '', 'custom').length, 1);
  assert.equal(exportLib.filterJobs(jobs, '', 'default').length, 1);

  const rep = scoring.buildReport([
    { laneBot: '+fast', laneAgentId: 'a1', laneHarness: 'h', laneProvider: 'p1', observedModel: 'm1', ok: true, costUsd: 0.002, totalTokens: 300, durationMs: 800, judgeScore: 84, judgeMode: 'llm' },
    { laneBot: 'slow', laneAgentId: 'a2', laneHarness: 'h', laneProvider: 'p2', observedModel: 'm2', ok: true, costUsd: 0.012, totalTokens: 500, durationMs: 1600, judgeScore: 90, judgeMode: 'llm' },
  ], { qualityBar: 75, monthlyVolume: 1000 });
  const rCsv = exportLib.reportToCsv(jobs[0], { id: 'run-1', status: 'complete' }, rep, false);
  assert.ok(rCsv.includes("'=SUM(A1)") && rCsv.includes("'+fast") && rCsv.includes(',true,true,,84.00,0.002000,true,300,800,llm,0.010000,10.00,'));
});

test('GET /summary and GET/HEAD export routes enforce auth, owner isolation, validation, and no-store attachments', async () => {
  const routes = mount(fixturePool());

  for (const [key, method] of [
    ['GET /summary', 'GET'],
    ['HEAD /summary', 'HEAD'],
    ['GET /jobs/export', 'GET'],
    ['HEAD /jobs/export', 'HEAD'],
    ['GET /jobs/:id/report/export', 'GET'],
    ['HEAD /jobs/:id/report/export', 'HEAD'],
  ]) {
    const r = await call(routes[key], { method, params: { id: 'job-1' } });
    assert.equal(r.statusCode, 401, `${key} requires auth`);
    assert.equal(r.headers.get('cache-control'), 'private, no-store');
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  }

  const sum = await call(routes['GET /summary'], { sub: 'alice' });
  assert.equal(sum.statusCode, 200);
  assert.equal(sum.headers.get('cache-control'), 'private, no-store');
  assert.equal(sum.body.totalJobs, 2);
  assert.equal(sum.body.avgQualityBar, 80);
  assert.equal(sum.body.totalMonthlyVolume, 1200);

  assert.equal((await call(routes['GET /jobs/export'], { sub: 'alice', query: { format: 'xml' } })).statusCode, 400);
  assert.equal((await call(routes['GET /jobs/:id/report/export'], { sub: 'alice', params: { id: 'job-1' }, query: { format: 'xml' } })).statusCode, 400);

  const headJobs = await call(routes['HEAD /jobs/export'], { method: 'HEAD', sub: 'alice', query: { format: 'csv' } });
  assert.equal(headJobs.statusCode, 200);
  assert.equal(headJobs.headers.get('content-disposition'), 'attachment; filename="bake-off-jobs.csv"');
  assert.ok(Number(headJobs.headers.get('content-length')) > 50);
  assert.equal(headJobs.text, '');

  const csvJobs = await call(routes['GET /jobs/export'], { sub: 'alice', query: { format: 'csv', q: 'inbox' } });
  assert.equal(csvJobs.statusCode, 200);
  assert.ok(csvJobs.text.includes("'=HYPERLINK(") && !csvJobs.text.includes('Release notes') && !csvJobs.text.includes('Bob private'));
});

test('GET/HEAD /jobs/:id/report/export enforces owner isolation, 409 unrun, and formula-safe CSV/JSON attachments', async () => {
  const routes = mount(fixturePool());

  const foreignRep = await call(routes['GET /jobs/:id/report/export'], { sub: 'bob', params: { id: 'job-1' }, query: { format: 'csv' } });
  assert.equal(foreignRep.statusCode, 404, 'foreign owner receives 404');

  const noRunRep = await call(routes['GET /jobs/:id/report/export'], { sub: 'alice', params: { id: 'job-2' }, query: { format: 'csv' } });
  assert.equal(noRunRep.statusCode, 409, 'job without run receives 409');

  const headRep = await call(routes['HEAD /jobs/:id/report/export'], { method: 'HEAD', sub: 'alice', params: { id: 'job-1' }, query: { format: 'csv' } });
  assert.equal(headRep.statusCode, 200);
  assert.equal(headRep.headers.get('content-disposition'), 'attachment; filename="bake-off-report.csv"');
  assert.equal(headRep.text, '');

  const csvRep = await call(routes['GET /jobs/:id/report/export'], { sub: 'alice', params: { id: 'job-1' }, query: { format: 'csv' } });
  assert.equal(csvRep.statusCode, 200);
  assert.ok(csvRep.text.includes("'=HYPERLINK(") && csvRep.text.includes("'+CMD|fast-lane") && csvRep.text.includes('10.00'));

  const jsonRep = await call(routes['GET /jobs/:id/report/export'], { sub: 'alice', params: { id: 'job-1' }, query: { format: 'json' } });
  assert.equal(jsonRep.statusCode, 200);
  assert.equal(jsonRep.headers.get('content-disposition'), 'attachment; filename="bake-off-report.json"');
  const parsed = JSON.parse(jsonRep.text);
  assert.equal(parsed.job.id, 'job-1');
  assert.equal(parsed.report.recommendation.winner.bot, '+CMD|fast-lane');
  assert.equal(jsonRep.text.includes('replace-with-demo-token-9001'), false);
});

test('bake-off Wave 136: 403 caller-override refusal, strict query pollution rejection, HEAD /summary & Markdown briefs', async () => {
  const routes = mount(fixturePool());
  for (const hdr of exportLib.CALLER_OVERRIDE_HEADERS) {
    const r = await call(routes['GET /summary'], { sub: 'alice', headers: { [hdr]: 'spoofed-owner' } });
    assert.equal(r.statusCode, 403, `header ${hdr} must return 403`);
    assert.equal(r.body.error, 'caller_override_refused');
    assert.equal(r.headers.get('cache-control'), 'private, no-store');
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  }
  assert.equal((await call(routes['GET /summary'], { sub: 'alice', query: { bogus: '1' } })).statusCode, 400);
  assert.equal((await call(routes['GET /summary'], { sub: 'alice', query: { laneScope: ['custom', 'default'] } })).statusCode, 400);
  assert.equal((await call(routes['GET /summary'], { sub: 'alice', query: { q: { nested: 'x' } } })).statusCode, 400);
  assert.equal((await call(routes['GET /jobs/export'], { sub: 'alice', query: { format: ['csv', 'json'] } })).statusCode, 400);
  assert.equal((await call(routes['GET /jobs/:id/report/export'], { sub: 'alice', params: { id: 'job-1' }, query: { extra: '1' } })).statusCode, 400);

  const sumCustom = await call(routes['GET /summary'], { sub: 'alice', query: { laneScope: 'custom' } });
  const sumHead = await call(routes['HEAD /summary'], { method: 'HEAD', sub: 'alice', query: { laneScope: 'custom' } });
  assert.equal(sumCustom.body.totalJobs, 1);
  assert.equal(sumHead.statusCode, 200);
  assert.equal(sumHead.text, '');
  assert.equal(sumHead.headers.get('cache-control'), 'private, no-store');
  assert.ok(Number(sumHead.headers.get('content-length')) > 10);

  const mdJobs = await call(routes['GET /jobs/export'], { sub: 'alice', query: { format: 'md', laneScope: 'custom' } });
  const mdJobsHead = await call(routes['HEAD /jobs/export'], { method: 'HEAD', sub: 'alice', query: { format: 'md', laneScope: 'custom' } });
  assert.equal(mdJobs.statusCode, 200);
  assert.equal(mdJobs.headers.get('content-disposition'), 'attachment; filename="bake-off-jobs.md"');
  assert.match(mdJobs.headers.get('content-type'), /text\/markdown/);
  assert.equal(mdJobsHead.headers.get('content-length'), mdJobs.headers.get('content-length'));
  assert.match(mdJobs.text, /# AI Bake-Off Saved Jobs Brief/);
  assert.equal(mdJobs.text.includes('replace-with-demo-token-9001'), false);
  assert.equal(mdJobs.text.includes('Release notes'), false);

  const mdRep = await call(routes['GET /jobs/:id/report/export'], { sub: 'alice', params: { id: 'job-1' }, query: { format: 'md' } });
  const mdRepHead = await call(routes['HEAD /jobs/:id/report/export'], { method: 'HEAD', sub: 'alice', params: { id: 'job-1' }, query: { format: 'md' } });
  assert.equal(mdRep.statusCode, 200);
  assert.equal(mdRep.headers.get('content-disposition'), 'attachment; filename="bake-off-report.md"');
  assert.equal(mdRepHead.headers.get('content-length'), mdRep.headers.get('content-length'));
  assert.match(mdRep.text, /# AI Bake-Off Report/);
  assert.equal(mdRep.text.includes('replace-with-demo-token-9001'), false);
});
