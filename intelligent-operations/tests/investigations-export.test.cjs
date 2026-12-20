'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const Module = require('node:module');
const path = require('node:path');
const { createRequire } = require('node:module');

const PKG = path.resolve(__dirname, '..');
const ROOT = path.resolve(PKG, '..');
const tcRequire = createRequire(path.join(ROOT, 'scripts', 'toolchain', 'package.json'));
const express = tcRequire('express');
const yaml = tcRequire('js-yaml');

function loadOpsModules() {
  const orig = Module._load;
  Module._load = function patched(req, parent, isMain) {
    if (req === 'express') return express;
    return orig.call(this, req, parent, isMain);
  };
  try {
    delete require.cache[require.resolve(path.join(PKG, 'routes', 'investigations-export.js'))];
    delete require.cache[require.resolve(path.join(PKG, 'routes', 'experience.js'))];
    return {
      exp: require(path.join(PKG, 'routes', 'investigations-export.js')),
      experience: require(path.join(PKG, 'routes', 'experience.js')),
    };
  } finally {
    Module._load = orig;
  }
}

const { exp, experience } = loadOpsModules();

test('authorization.yaml binds all investigations export GET/HEAD routes (including export.md) under app.open within 256 http bindings', () => {
  const az = yaml.load(fs.readFileSync(path.join(PKG, 'authorization.yaml'), 'utf8'));
  assert.ok(az.bindings.http.length <= 256, `bindings.http must stay <= 256 (got ${az.bindings.http.length})`);
  for (const p of ['/investigations/summary', '/investigations/export.csv', '/investigations/export.json', '/investigations/export.md', '/assets/investigations-export.js']) {
    for (const m of ['GET', 'HEAD']) {
      const hit = az.bindings.http.find((b) => b.method === m && b.path === p);
      assert.ok(hit, `missing ${m} ${p} binding in authorization.yaml`);
      assert.deepEqual(hit.allOf, ['app.open'], `${m} ${p} must stay bound strictly to app.open`);
    }
  }
});

test('parseInvestigationExportFilters validates state, severity, search length, and rejects unknown or polluted keys', () => {
  assert.deepEqual(exp.parseInvestigationExportFilters({ state: 'FAILED', severity: 'Critical', q: ' pod-1 ' }), {
    state: 'failed', severity: 'critical', q: 'pod-1',
  });
  assert.throws(() => exp.parseInvestigationExportFilters({ state: 'bogus' }), (err) => err.status === 400);
  assert.throws(() => exp.parseInvestigationExportFilters({ severity: 'urgent' }), (err) => err.status === 400);
  assert.throws(() => exp.parseInvestigationExportFilters({ q: 'x'.repeat(121) }), (err) => err.status === 400);
  assert.throws(() => exp.parseInvestigationExportFilters({ owner: 'bob' }), (err) => err.status === 400);
  assert.throws(() => exp.parseInvestigationExportFilters({ state: ['failed', 'done'] }), (err) => err.status === 400);
  assert.throws(() => exp.parseInvestigationExportFilters({ q: { $ne: '' } }), (err) => err.status === 400);
});

test('csvCell, mdCell, and scrubSecretText neutralize leading-whitespace/NUL/NBSP/ZWSP/BOM formulas, Markdown delimiters, and secrets', () => {
  assert.equal(exp.csvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(exp.csvCell('  +CMD()'), "'  +CMD()");
  assert.equal(exp.csvCell('-10'), "'-10");
  assert.equal(exp.csvCell('@evil'), "'@evil");
  assert.equal(exp.csvCell('\u0000=CMD()'), "'=CMD()");
  assert.equal(exp.csvCell('\u00A0+2'), "'\u00A0+2");
  assert.equal(exp.csvCell('\u200B@RISK'), "'\u200B@RISK");
  assert.equal(exp.csvCell('\uFEFF-1'), "'\uFEFF-1");
  assert.equal(exp.csvCell('a,"b"\nc'), '"a,""b"" c"');
  assert.equal(exp.mdCell('A | B `c`\n<tag>\u0000'), 'A \\| B \\`c\\` &lt;tag&gt;');
  assert.equal(exp.scrubSecretText('Bearer abcdef123456 secret=xyz98765'), '[REDACTED] [REDACTED]');

  const csv = exp.investigationsToCsv([
    {
      investigationId: 'a'.repeat(64), ticketId: '11111111-1111-4111-8111-111111111111',
      state: 'failed', ticketStatus: 'failed', ticketUnavailable: false,
      alertType: '=PodCrashLoop', severity: 'critical', environment: '+prod-us',
      resourceKind: 'pod', resourceId: 'api-0', createdAt: '2026-12-19T10:00:00Z', executionAuthorized: false,
    },
  ]);
  const lines = csv.trim().split('\r\n');
  assert.equal(lines.length, 2);
  assert.equal(lines[0], 'investigation_id,ticket_id,state,ticket_status,alert_type,severity,environment,resource_kind,resource_id,created_at,execution_authorized');
  assert.match(lines[1], /,'=PodCrashLoop,critical,'\+prod-us,pod,api-0,2026-12-19T10:00:00Z,false$/);
});

test('compiled Operations experience routes enforce 403 caller override refusal, 400 query pollution, 401 auth, owner isolation, and GET/HEAD Content-Length parity', async () => {
  const inv1 = 'a'.repeat(64);
  const inv2 = 'b'.repeat(64);
  const tk1 = '11111111-1111-4111-8111-111111111111';
  const tk2 = '22222222-2222-4222-8222-222222222222';
  const dbInv = [
    { user_sub: 'alice', id: inv1, created_at: '2026-12-19T11:00:00Z', record: { id: inv1, deliveryId: 'd1', state: 'queued', ticketId: tk1, createdAt: '2026-12-19T11:00:00Z' } },
    { user_sub: 'alice', id: inv2, created_at: '2026-12-19T10:00:00Z', record: { id: inv2, deliveryId: 'd2', state: 'queued', ticketId: tk2, createdAt: '2026-12-19T10:00:00Z' } },
  ];
  const dbDel = [
    { user_sub: 'alice', id: 'd1', record: { normalized: { data: { alertType: '=NodeMemoryPressure token=leak99999', severity: 'critical', environment: 'prod', resource: { kind: 'node', scope: 'c1', id: 'node-1' } } } } },
    { user_sub: 'alice', id: 'd2', record: { normalized: { data: { alertType: 'DiskWarning', severity: 'warning', environment: 'staging', resource: { kind: 'pod', scope: 'c1', id: 'web-2' } } } } },
  ];
  const ticketsById = {
    [tk1]: { id: tk1, ticketType: 'intelligent-operations', status: 'failed' },
    [tk2]: { id: tk2, ticketType: 'intelligent-operations', status: 'done' },
  };
  let poolCalls = 0;
  const pool = {
    async query(sql, params = []) {
      poolCalls += 1;
      const q = String(sql);
      if (q.includes('FROM operations_investigations')) {
        return { rows: dbInv.filter((r) => r.user_sub === params[0]).map((r) => ({ record: r.record })) };
      }
      if (q.includes('FROM operations_deliveries')) {
        return { rows: dbDel.filter((r) => r.user_sub === params[0] && r.id === params[1]).map((r) => ({ record: r.record })) };
      }
      return { rows: [] };
    },
  };
  const ctx = {
    appPackageDir: PKG,
    pool,
    authorization: { registerResource() {} },
    store: { query: async () => [], put: async () => {} },
    ticketService: { getTicket: async (id) => ticketsById[id] || null },
  };

  const app = express();
  app.use((req, _res, next) => {
    if (req.headers['x-test-sub']) req.oidc = { user: { sub: String(req.headers['x-test-sub']) } };
    next();
  });
  app.use('/api/intelligent-operations', experience.createOperationsExperienceRoutes(ctx));
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/intelligent-operations`;

  try {
    // 403 caller override refusal with ZERO DB reads across all 4 endpoints
    for (const ep of ['/investigations/summary', '/investigations/export.csv', '/investigations/export.json', '/investigations/export.md']) {
      for (const headerName of exp.CALLER_OVERRIDE_HEADERS) {
        const resp = await fetch(`${base}${ep}`, {
          headers: { 'x-test-sub': 'alice', [headerName.toUpperCase()]: 'spoofed' },
        });
        assert.equal(resp.status, 403, `${ep} refuses ${headerName}`);
        assert.equal(resp.headers.get('cache-control'), 'private, no-store');
        assert.equal(resp.headers.get('x-content-type-options'), 'nosniff');
        assert.equal((await resp.json()).error, 'caller_override_refused');
      }
    }
    assert.equal(poolCalls, 0, 'override refusal executes zero SQL queries');

    // 401 unauthenticated and 400 invalid/polluted query params
    for (const ep of ['/investigations/summary', '/investigations/export.csv', '/investigations/export.json', '/investigations/export.md']) {
      assert.equal((await fetch(`${base}${ep}`)).status, 401);
      assert.equal((await fetch(`${base}${ep}?severity=urgent`, { headers: { 'x-test-sub': 'alice' } })).status, 400);
      assert.equal((await fetch(`${base}${ep}?owner=bob`, { headers: { 'x-test-sub': 'alice' } })).status, 400);
      assert.equal((await fetch(`${base}${ep}?state=failed&state=done`, { headers: { 'x-test-sub': 'alice' } })).status, 400);
    }

    // UI asset serves cleanly
    const jsResp = await fetch(`${base}/assets/investigations-export.js`);
    assert.equal(jsResp.status, 200);
    assert.match(await jsResp.text(), /OperationsInvestigationsExport/);

    // GET + HEAD exact Content-Length parity across all 4 endpoints
    for (const [ep, disp] of [
      ['/investigations/summary?severity=critical', null],
      ['/investigations/export.csv?severity=critical&state=failed', 'attachment; filename="intelligent-operations-investigations.csv"'],
      ['/investigations/export.json?state=done', 'attachment; filename="intelligent-operations-investigations.json"'],
      ['/investigations/export.md?severity=critical&state=failed', 'attachment; filename="intelligent-operations-investigations.md"'],
    ]) {
      const getResp = await fetch(`${base}${ep}`, { headers: { 'x-test-sub': 'alice' } });
      const headResp = await fetch(`${base}${ep}`, { method: 'HEAD', headers: { 'x-test-sub': 'alice' } });
      assert.equal(getResp.status, 200, `GET ${ep}`);
      assert.equal(headResp.status, 200, `HEAD ${ep}`);
      assert.equal(getResp.headers.get('cache-control'), 'private, no-store');
      assert.equal(headResp.headers.get('cache-control'), 'private, no-store');
      assert.equal(getResp.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(headResp.headers.get('x-content-type-options'), 'nosniff');
      if (disp) {
        assert.equal(getResp.headers.get('content-disposition'), disp);
        assert.equal(headResp.headers.get('content-disposition'), disp);
      }
      const body = await getResp.text();
      assert.equal(getResp.headers.get('content-length'), String(Buffer.byteLength(body, 'utf8')));
      assert.equal(headResp.headers.get('content-length'), getResp.headers.get('content-length'));
      assert.equal(await headResp.text(), '');
      assert.doesNotMatch(body, /leak99999/, 'credential fragments scrubbed from exports');
    }

    // Verify scrubbed formula-safe CSV and Markdown content
    const csvText = await (await fetch(`${base}/investigations/export.csv?severity=critical&state=failed`, { headers: { 'x-test-sub': 'alice' } })).text();
    assert.equal(csvText.trim().split('\r\n').length, 2);
    assert.match(csvText, /,'=NodeMemoryPressure \[REDACTED\],critical,prod,node,node-1,/);

    const mdText = await (await fetch(`${base}/investigations/export.md?severity=critical&state=failed`, { headers: { 'x-test-sub': 'alice' } })).text();
    assert.match(mdText, /^# Intelligent Operations Investigations Export\n/);
    assert.match(mdText, /\| =NodeMemoryPressure \[REDACTED\] \| prod \| node:node-1 \|/);

    // Cross-owner isolation: Bob sees zero investigations
    const bobSum = await (await fetch(`${base}/investigations/summary`, { headers: { 'x-test-sub': 'bob' } })).json();
    assert.equal(bobSum.total, 0);
    assert.equal(bobSum.filteredCount, 0);
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
});
