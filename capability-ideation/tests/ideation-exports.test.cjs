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

function loadCompiledModule(filePath, overrides) {
  const mod = new Module(filePath, module);
  mod.filename = filePath;
  mod.paths = Module._nodeModulePaths(path.dirname(filePath));
  mod.require = (request) => (Object.prototype.hasOwnProperty.call(overrides, request) ? overrides[request] : require(request));
  mod._compile(fs.readFileSync(filePath, 'utf8'), filePath);
  return mod.exports;
}

const express = loadExpress();
const {
  createIdeationRoutes,
  csvCell,
  runsToCsv,
  runsToMarkdown,
  parseRunFilter,
  filterRuns,
  OVERRIDE_HEADERS,
} = loadCompiledModule(path.resolve(__dirname, '../routes/ideation-routes.js'), { express });

const SEED_ROWS = [
  {
    workflow_name: 'Quarterly Invoice Triage',
    status: 'running',
    started_at: '2026-12-19T12:00:00.000Z',
    node_title: 'Draft capability brief',
    excerpt: 'Mapped ERP webhook gap for vendor invoices.',
  },
  {
    workflow_name: 'Support Queue Escalation',
    status: 'suspended',
    started_at: '2026-12-18T09:30:00.000Z',
    node_title: 'Coordinator check',
    excerpt: '=HYPERLINK("https://example.test","review"), quote "check" Bearer replace-with-demo-token-3333',
  },
  {
    workflow_name: 'Contract Renewal Radar',
    status: 'completed',
    started_at: '2026-12-17T15:45:00.000Z',
    node_title: 'Final proposal',
    excerpt: '+SUM(1,2) renewal tracker with calendar alerts.',
  },
];

function startApp({ authSub = 'person-alice', poolMode = 'ok' } = {}) {
  const seenQueries = [];
  const pool =
    poolMode === 'missing'
      ? null
      : {
          async query(q) {
            seenQueries.push(q);
            if (poolMode === 'fail') throw new Error('db offline');
            if (q.text.includes('FILTER(WHERE')) {
              return { rows: [{ running: 1, review: 1, completed: 1 }] };
            }
            return { rows: SEED_ROWS };
          },
        };
  const app = express();
  app.use((req, _res, next) => {
    if (authSub) {
      req.oidc = { isAuthenticated: () => true, user: { sub: authSub } };
    }
    next();
  });
  app.use('/api/capability-ideation', createIdeationRoutes({ pool }));
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        baseUrl: `http://127.0.0.1:${port}`,
        seenQueries,
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

test('csvCell and runsToCsv neutralize spreadsheet formula prefixes and keep RFC 4180 quoting', () => {
  assert.equal(csvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(csvCell('+cmd'), "'+cmd");
  assert.equal(csvCell('-1+2'), "'-1+2");
  assert.equal(csvCell('@evil'), "'@evil");
  assert.equal(csvCell('\t=1'), "'\t=1");
  assert.equal(csvCell('  =1+1'), "'  =1+1");
  assert.equal(csvCell('\u0000+cmd'), "'+cmd");
  assert.equal(csvCell('\u00a0-10'), "'\u00a0-10");
  assert.equal(csvCell('\u200b@SUM(A1)'), "'\u200b@SUM(A1)");
  assert.equal(csvCell('\ufeff=CMD()'), "'\ufeff=CMD()");
  assert.equal(csvCell('\n=INJECT'), "' =INJECT");
  assert.equal(csvCell('Bearer replace-with-demo-token-123456').includes('replace-with-demo-token-123456'), false);
  assert.equal(csvCell('plain, "quoted"\nline'), '"plain, ""quoted"" line"');
  const csv = runsToCsv([
    {
      workflowName: '=BadName',
      status: 'suspended',
      startedAt: '2026-12-18T09:30:00.000Z',
      latestStep: 'Review',
      excerpt: '=HYPERLINK("https://example.test","go")',
    },
  ]);
  assert.ok(csv.endsWith('\r\n'));
  const lines = csv.split('\r\n');
  assert.equal(lines[0], 'Workflow,Status,Started At,Latest Step,Redacted Output Excerpt');
  assert.ok(lines[1].startsWith("'=BadName,suspended,2026-12-18T09:30:00.000Z,Review,"));
  assert.ok(lines[1].includes('"\'=HYPERLINK(""https://example.test"",""go"")"'));
});

test('parseRunFilter validates status, search length, and rejects unknown parameters', () => {
  assert.deepEqual(parseRunFilter({}), { status: 'all', q: '' });
  assert.deepEqual(parseRunFilter({ status: 'REVIEW', q: '  escalation ' }), { status: 'review', q: 'escalation' });
  assert.throws(() => parseRunFilter({ owner_sub: 'other' }), /Unsupported filter parameter/);
  assert.throws(() => parseRunFilter({ status: ['running', 'completed'] }), /single scalar string/);
  assert.throws(() => parseRunFilter({ q: { nested: 'x' } }), /single scalar string/);
  assert.throws(() => parseRunFilter({ status: 'deleted' }), /Status filter must be/);
  assert.throws(() => parseRunFilter({ q: 'a'.repeat(81) }), /80 characters or fewer/);
  const filtered = filterRuns(
    SEED_ROWS.map((r) => ({
      workflowName: r.workflow_name,
      status: r.status,
      startedAt: r.started_at,
      latestStep: r.node_title,
      excerpt: r.excerpt,
    })),
    { status: 'review', q: 'coordinator' },
  );
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].workflowName, 'Support Queue Escalation');
});

async function assertOverrideAndBadFilter(baseUrl) {
  const override = await fetch(`${baseUrl}/api/capability-ideation/summary`, { headers: { 'x-user-id': 'person-bob' } });
  assert.equal(override.status, 403);
  assert.equal(override.headers.get('cache-control'), 'private, no-store');
  assert.equal(override.headers.get('x-content-type-options'), 'nosniff');
  assert.equal((await override.json()).error, 'caller_override_refused');
  const badParam = await fetch(`${baseUrl}/api/capability-ideation/summary?owner=bob`);
  assert.equal(badParam.status, 400);
  assert.equal((await badParam.json()).error, 'invalid_filter');
  const arrayPolluted = await fetch(`${baseUrl}/api/capability-ideation/summary?status=running&status=completed`);
  assert.equal(arrayPolluted.status, 400);
}

test('GET /summary enforces OIDC auth, owner_sub=$1 scoping, override refusal, filter validation, and 503 on missing pool', async () => {
  const unauth = await startApp({ authSub: null });
  try {
    const r = await fetch(`${unauth.baseUrl}/api/capability-ideation/summary`);
    assert.equal(r.status, 401);
    assert.equal(r.headers.get('cache-control'), 'private, no-store');
  } finally {
    await unauth.close();
  }

  const ok = await startApp({ authSub: 'person-alice' });
  try {
    await assertOverrideAndBadFilter(ok.baseUrl);
    const res = await fetch(`${ok.baseUrl}/api/capability-ideation/summary?status=review&q=escalation`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'private, no-store');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    const body = await res.json();
    assert.equal(body.schema, 'capability-ideation-summary.v1');
    assert.equal(body.totalRuns, 3);
    assert.equal(body.runs.length, 1);
    assert.equal(body.runs[0].workflowName, 'Support Queue Escalation');
    assert.equal(body.runs[0].excerpt.includes('replace-with-demo-token-3333'), false);

    const headSummary = await fetch(`${ok.baseUrl}/api/capability-ideation/summary?status=review&q=escalation`, { method: 'HEAD' });
    assert.equal(headSummary.status, 200);
    assert.ok(Number(headSummary.headers.get('content-length')) > 10);
    assert.equal(await headSummary.text(), '');
    assert.equal(ok.seenQueries.length, 4);
    for (const q of ok.seenQueries) {
      assert.ok(q.text.includes('owner_sub = $1'), 'SQL must filter by owner_sub = $1');
      assert.equal(q.values[0], 'person-alice');
    }
  } finally {
    await ok.close();
  }

  const down = await startApp({ authSub: 'person-alice', poolMode: 'missing' });
  try {
    assert.equal((await fetch(`${down.baseUrl}/api/capability-ideation/summary`)).status, 503);
  } finally {
    await down.close();
  }
});

async function assertCsvAndJsonExports(baseUrl) {
  const csvRes = await fetch(`${baseUrl}/api/capability-ideation/runs/export.csv?status=review`);
  assert.equal(csvRes.status, 200);
  assert.equal(csvRes.headers.get('cache-control'), 'private, no-store');
  assert.equal(csvRes.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(csvRes.headers.get('content-disposition'), 'attachment; filename="capability-ideation-runs.csv"');
  assert.match(csvRes.headers.get('content-type'), /^text\/csv; charset=utf-8/i);
  const csvText = await csvRes.text();
  assert.equal(Number(csvRes.headers.get('content-length')), Buffer.byteLength(csvText, 'utf8'));
  assert.ok(csvText.includes('Support Queue Escalation') && !csvText.includes('Quarterly Invoice Triage') && csvText.includes("'=HYPERLINK("));

  const csvHead = await fetch(`${baseUrl}/api/capability-ideation/runs/export.csv?status=review`, { method: 'HEAD' });
  assert.equal(csvHead.status, 200);
  assert.equal(csvHead.headers.get('content-length'), String(Buffer.byteLength(csvText, 'utf8')));
  assert.equal(await csvHead.text(), '');

  const jsonRes = await fetch(`${baseUrl}/api/capability-ideation/runs/export.json?status=completed`);
  assert.equal(jsonRes.status, 200);
  assert.equal(jsonRes.headers.get('content-disposition'), 'attachment; filename="capability-ideation-runs.json"');
  const jsonText = await jsonRes.text();
  const parsed = JSON.parse(jsonText);
  assert.equal(parsed.schema, 'capability-ideation-runs.v1');
  assert.deepEqual(parsed.filter, { status: 'completed', q: '' });
  assert.equal(parsed.runs.length, 1);
  assert.equal(parsed.runs[0].workflowName, 'Contract Renewal Radar');

  const jsonHead = await fetch(`${baseUrl}/api/capability-ideation/runs/export.json?status=completed`, { method: 'HEAD' });
  assert.equal(jsonHead.status, 200);
  assert.equal(jsonHead.headers.get('content-length'), String(Buffer.byteLength(jsonText, 'utf8')));
  assert.equal(await jsonHead.text(), '');
}

test('GET and HEAD /runs/export.{csv,json,md} send native attachment headers, formula-safe CSV, Markdown briefs & 403 override refusal', async () => {
  const srv = await startApp({ authSub: 'person-alice' });
  try {
    await assertCsvAndJsonExports(srv.baseUrl);
    const mdRes = await fetch(`${srv.baseUrl}/api/capability-ideation/runs/export.md?status=review`);
    assert.equal(mdRes.status, 200);
    assert.equal(mdRes.headers.get('content-disposition'), 'attachment; filename="capability-ideation-runs.md"');
    assert.match(mdRes.headers.get('content-type'), /^text\/markdown; charset=utf-8/i);
    const mdText = await mdRes.text();
    assert.ok(mdText.includes('# Capability Ideation Discovery Runs Brief'));
    assert.equal(mdText.includes('replace-with-demo-token-3333'), false);
    const mdHead = await fetch(`${srv.baseUrl}/api/capability-ideation/runs/export.md?status=review`, { method: 'HEAD' });
    assert.equal(mdHead.status, 200);
    assert.equal(mdHead.headers.get('content-length'), String(Buffer.byteLength(mdText, 'utf8')));
    assert.equal(await mdHead.text(), '');
    assert.equal((await fetch(`${srv.baseUrl}/api/capability-ideation/runs/export.csv?status=bogus`)).status, 400);
    for (const hdr of OVERRIDE_HEADERS) {
      const override = await fetch(`${srv.baseUrl}/api/capability-ideation/runs/export.json`, { headers: { [hdr]: 'person-bob' } });
      assert.equal(override.status, 403, `header ${hdr} must return 403`);
    }
  } finally {
    await srv.close();
  }
  const unavailable = await startApp({ authSub: 'person-alice', poolMode: 'fail' });
  try {
    assert.equal((await fetch(`${unavailable.baseUrl}/api/capability-ideation/runs/export.csv`)).status, 503);
  } finally {
    await unavailable.close();
  }
});

test('capability-ideation/ui/index.html uses pure DOM rendering, native export links, and zero client blob URLs or operator route leaks', () => {
  const html = fs.readFileSync(path.resolve(__dirname, '../ui/index.html'), 'utf8');
  const code = html.replace(/<!--[\s\S]*?-->/g, '');
  assert.doesNotMatch(code, /\b(?:innerHTML|outerHTML|insertAdjacentHTML|document\.write)\b/);
  assert.doesNotMatch(code, /\bURL\.createObjectURL\b/);
  assert.doesNotMatch(code, /\/api\/capability-ideator\b/);
  assert.match(code, /\/api\/capability-ideation\/summary/);
  assert.match(code, /\/api\/capability-ideation\/runs\/export\.csv/);
  assert.match(code, /\/api\/capability-ideation\/runs\/export\.json/);
  assert.match(code, /\/api\/capability-ideation\/runs\/export\.md/);
  assert.equal(typeof runsToMarkdown, 'function');
});
