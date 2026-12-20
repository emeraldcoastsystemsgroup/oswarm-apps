'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const Module = require('node:module');
const path = require('node:path');

function loadExpress() {
  const roots = [
    process.env.STORE_CI_TOOLCHAIN,
    process.env.STORE_CI_TOOLCHAIN && path.join(process.env.STORE_CI_TOOLCHAIN, 'node_modules'),
    process.env.OSHAL_CORE_ROOT && path.join(process.env.OSHAL_CORE_ROOT, 'node_modules'),
    path.resolve(__dirname, '../../scripts/toolchain/node_modules'),
  ].filter(Boolean);
  for (const root of roots) {
    const candidate = path.join(root, 'express');
    if (fs.existsSync(candidate)) return require(candidate);
  }
  return require('express');
}

const express = loadExpress();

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

const HOME_SUMMARY_FILE = path.resolve(__dirname, '../routes/home-summary.js');
const REVIEW_FILE = path.resolve(__dirname, '../routes/review.js');

const homeSummaryMod = loadCompiledModule(HOME_SUMMARY_FILE, {
  express,
  '@/shared/middleware/authz': { isOperator: (req) => Boolean(req && req._testIsOperator) },
});

const {
  createReviewRoutes,
  csvCell,
  runsToCsv,
  runsToMarkdown,
  parseExportFilter,
  filterRuns,
  OVERRIDE_HEADERS,
} = loadCompiledModule(REVIEW_FILE, {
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
    excerpt: '=CMD|\' /C calc\'!A0 escalated summary Bearer replace-with-demo-token-6666',
  },
  {
    workflow_name: 'HR Onboarding Discovery',
    status: 'completed',
    started_at: '2026-12-16T08:15:00.000Z',
    node_title: 'Deliver proposal',
    excerpt: '-1+2 completed workflow evidence',
  },
];

function startReviewApp({
  authSub = 'op-sub-1',
  isOperator = true,
  appRoles = [],
  poolMode = 'ok',
} = {}) {
  const seenQueries = [];
  const askedIntents = [];
  const pool =
    poolMode === 'missing'
      ? null
      : {
          async query(q) {
            seenQueries.push(q);
            if (poolMode === 'fail') throw new Error('db unreachable');
            return { rows: SEED_ROWS };
          },
        };
  const ctx = {
    appPackageDir: path.resolve(__dirname, '..'),
    pool,
    intent: async (name, input) => {
      askedIntents.push([name, input]);
      return { roles: appRoles };
    },
  };
  const app = express();
  app.use((req, _res, next) => {
    req._testIsOperator = isOperator;
    if (authSub) {
      req.oidc = { isAuthenticated: () => true, user: { sub: authSub } };
    }
    next();
  });
  app.use('/api/capability-ideator/review', createReviewRoutes(ctx));
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        baseUrl: `http://127.0.0.1:${port}`,
        seenQueries,
        askedIntents,
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

test('csvCell, runsToCsv, and parseExportFilter neutralize formulas and validate query parameters', () => {
  assert.equal(csvCell('=2+2'), "'=2+2");
  assert.equal(csvCell('+42'), "'+42");
  assert.equal(csvCell('-42'), "'-42");
  assert.equal(csvCell('@mention'), "'@mention");
  assert.equal(csvCell('  =1+1'), "'  =1+1");
  assert.equal(csvCell('\u0000+cmd'), "'+cmd");
  assert.equal(csvCell('\u00a0-10'), "'\u00a0-10");
  assert.equal(csvCell('\u200b@SUM(A1)'), "'\u200b@SUM(A1)");
  assert.equal(csvCell('\ufeff=CMD()'), "'\ufeff=CMD()");
  assert.equal(csvCell('\n=INJECT'), "' =INJECT");
  assert.equal(csvCell('Bearer replace-with-demo-token-123456').includes('replace-with-demo-token-123456'), false);
  const csv = runsToCsv([
    {
      workflowName: '=Injected',
      status: 'escalated',
      startedAt: '2026-12-18T14:20:00.000Z',
      latestStep: 'Review',
      excerpt: '=CMD|test',
    },
  ]);
  assert.ok(csv.startsWith('Workflow,Status,Started At,Latest Step,Redacted Output Excerpt\r\n'));
  assert.ok(csv.includes("'=Injected,escalated,2026-12-18T14:20:00.000Z,Review,'=CMD|test\r\n"));

  assert.deepEqual(parseExportFilter({}), { status: 'all', q: '' });
  assert.deepEqual(parseExportFilter({ status: 'completed', q: 'onboarding' }), { status: 'completed', q: 'onboarding' });
  assert.throws(() => parseExportFilter({ sub: 'other' }), /Unsupported export filter parameter/);
  assert.throws(() => parseExportFilter({ status: ['running', 'completed'] }), /single scalar string/);
  assert.throws(() => parseExportFilter({ q: { nested: 'x' } }), /single scalar string/);
  assert.throws(() => parseExportFilter({ status: 'invalid' }), /Status filter must be/);
  assert.throws(() => parseExportFilter({ q: 'x'.repeat(81) }), /80 characters or fewer/);

  const rows = filterRuns(
    SEED_ROWS.map((r) => ({
      workflowName: r.workflow_name,
      status: r.status,
      startedAt: r.started_at,
      latestStep: r.node_title,
      excerpt: r.excerpt,
    })),
    { status: 'review', q: 'support' },
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].workflowName, 'Support Triage Discovery');
});

test('export routes refuse unauthenticated (401) and non-admin (403) callers with private, no-store', async () => {
  const unauth = await startReviewApp({ authSub: null, isOperator: false });
  try {
    const r = await fetch(`${unauth.baseUrl}/api/capability-ideator/review/export.csv`);
    assert.equal(r.status, 401);
    assert.equal(r.headers.get('cache-control'), 'private, no-store');
  } finally {
    await unauth.close();
  }

  const forbidden = await startReviewApp({ authSub: 'person-regular', isOperator: false, appRoles: ['viewer'] });
  try {
    const r = await fetch(`${forbidden.baseUrl}/api/capability-ideator/review/export.json`);
    assert.equal(r.status, 403);
    assert.equal(r.headers.get('cache-control'), 'private, no-store');
    assert.equal((await r.json()).error, 'Operator access required');
  } finally {
    await forbidden.close();
  }
});

async function assertAdminOverridesAndSummary(baseUrl) {
  for (const hdr of OVERRIDE_HEADERS) {
    const override = await fetch(`${baseUrl}/api/capability-ideator/review/export.csv`, { headers: { [hdr]: 'other-sub' } });
    assert.equal(override.status, 403, `header ${hdr} must return 403`);
    assert.equal(override.headers.get('cache-control'), 'private, no-store');
    assert.equal(override.headers.get('x-content-type-options'), 'nosniff');
    assert.equal((await override.json()).error, 'caller_override_refused');
  }
  assert.equal((await fetch(`${baseUrl}/api/capability-ideator/review/export.json?unknown=1`)).status, 400);
  assert.equal((await fetch(`${baseUrl}/api/capability-ideator/review/summary?status=running&status=completed`)).status, 400);

  const sumGet = await fetch(`${baseUrl}/api/capability-ideator/review/summary?status=review`);
  assert.equal(sumGet.status, 200);
  assert.equal(sumGet.headers.get('cache-control'), 'private, no-store');
  assert.equal(sumGet.headers.get('x-content-type-options'), 'nosniff');
  const sumJson = await sumGet.json();
  assert.equal(sumJson.schema, 'capability-ideator-summary.v1');
  assert.equal(sumJson.runs.length, 1);
  assert.equal(sumJson.runs[0].excerpt.includes('replace-with-demo-token-6666'), false);

  const sumHead = await fetch(`${baseUrl}/api/capability-ideator/review/summary?status=review`, { method: 'HEAD' });
  assert.equal(sumHead.status, 200);
  assert.ok(Number(sumHead.headers.get('content-length')) > 10);
  assert.equal(await sumHead.text(), '');
}

async function assertAdminExports(baseUrl) {
  const mdRes = await fetch(`${baseUrl}/api/capability-ideator/review/export.md?status=review`);
  assert.equal(mdRes.status, 200);
  assert.equal(mdRes.headers.get('content-disposition'), 'attachment; filename="capability-ideator-runs.md"');
  assert.match(mdRes.headers.get('content-type'), /^text\/markdown; charset=utf-8/i);
  const mdText = await mdRes.text();
  assert.ok(mdText.includes('# Capability Ideator Discovery Runs Brief') && !mdText.includes('replace-with-demo-token-6666'));
  const mdHead = await fetch(`${baseUrl}/api/capability-ideator/review/export.md?status=review`, { method: 'HEAD' });
  assert.equal(mdHead.status, 200);
  assert.equal(mdHead.headers.get('content-length'), String(Buffer.byteLength(mdText, 'utf8')));

  const csvRes = await fetch(`${baseUrl}/api/capability-ideator/review/export.csv?status=review`);
  assert.equal(csvRes.status, 200);
  assert.equal(csvRes.headers.get('content-disposition'), 'attachment; filename="capability-ideator-runs.csv"');
  const csvBody = await csvRes.text();
  assert.equal(Number(csvRes.headers.get('content-length')), Buffer.byteLength(csvBody, 'utf8'));
  assert.ok(csvBody.includes('Support Triage Discovery') && csvBody.includes("'=CMD|") && !csvBody.includes('Finance Ops Discovery'));
  assert.equal((await fetch(`${baseUrl}/api/capability-ideator/review/export.csv?status=review`, { method: 'HEAD' })).headers.get('content-length'), String(Buffer.byteLength(csvBody, 'utf8')));

  const jsonRes = await fetch(`${baseUrl}/api/capability-ideator/review/export.json?status=completed`);
  assert.equal(jsonRes.status, 200);
  const jsonText = await jsonRes.text();
  const parsed = JSON.parse(jsonText);
  assert.equal(parsed.schema, 'capability-ideator-runs.v1');
  assert.equal(parsed.totalRuns, 3);
  assert.equal(parsed.runs[0].workflowName, 'HR Onboarding Discovery');
  assert.equal((await fetch(`${baseUrl}/api/capability-ideator/review/export.json?status=completed`, { method: 'HEAD' })).headers.get('content-length'), String(Buffer.byteLength(jsonText, 'utf8')));
}

test('export routes admit @app-admin and kernel operator, enforce owner_sub=$1, refuse overrides and bad filters, and return GET/HEAD attachments', async () => {
  const appAdmin = await startReviewApp({ authSub: 'admin-sub-2', isOperator: false, appRoles: ['@app-admin'] });
  try {
    await assertAdminOverridesAndSummary(appAdmin.baseUrl);
    await assertAdminExports(appAdmin.baseUrl);
    assert.ok(appAdmin.askedIntents.length >= 2);
    assert.deepEqual(appAdmin.askedIntents[0], ['auth.application', {}]);
    for (const q of appAdmin.seenQueries) {
      assert.ok(q.text.includes('owner_sub = $1'), 'SQL must filter by owner_sub = $1');
      assert.equal(q.values[0], 'admin-sub-2');
    }
  } finally {
    await appAdmin.close();
  }
  const op = await startReviewApp({ authSub: 'op-sub-1', isOperator: true, appRoles: [] });
  try {
    assert.equal((await fetch(`${op.baseUrl}/api/capability-ideator/review/export.json`)).status, 200);
    assert.deepEqual(op.askedIntents, [], 'kernel operator is admitted without querying auth.application');
  } finally {
    await op.close();
  }
  const down = await startReviewApp({ authSub: 'op-sub-1', isOperator: true, poolMode: 'fail' });
  try {
    assert.equal((await fetch(`${down.baseUrl}/api/capability-ideator/review/export.csv`)).status, 503);
  } finally {
    await down.close();
  }
});

test('capability-ideator/tools/review.html uses pure DOM rendering, native export links, and zero client blob URLs', () => {
  const html = fs.readFileSync(path.resolve(__dirname, '../tools/review.html'), 'utf8');
  const code = html.replace(/<!--[\s\S]*?-->/g, '');
  assert.doesNotMatch(code, /\b(?:innerHTML|outerHTML|insertAdjacentHTML|document\.write)\b/);
  assert.doesNotMatch(code, /\bURL\.createObjectURL\b/);
  assert.match(code, /\/api\/capability-ideator\/review\/export\.csv/);
  assert.match(code, /\/api\/capability-ideator\/review\/export\.json/);
  assert.match(code, /\/api\/capability-ideator\/review\/export\.md/);
  assert.equal(typeof runsToMarkdown, 'function');
});
