'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const Module = require('node:module');
const path = require('node:path');
const { createRequire } = require('node:module');

const PKG = path.resolve(__dirname, '..');
const ROOT = path.resolve(PKG, '..');
const tcRequire = createRequire(path.join(ROOT, 'scripts', 'toolchain', 'package.json'));
const express = tcRequire('express');

function loadQueueModule() {
  const orig = Module._load;
  Module._load = function patched(req, parent, isMain) {
    if (req === 'express') return express;
    return orig.call(this, req, parent, isMain);
  };
  try {
    delete require.cache[require.resolve(path.join(PKG, 'routes', 'processing-queue.js'))];
    return require(path.join(PKG, 'routes', 'processing-queue.js'));
  } finally {
    Module._load = orig;
  }
}

const mod = loadQueueModule();

test('parseQueueExportFilters validates filter, status, phase, search length, and rejects unknown or polluted keys', () => {
  assert.deepEqual(mod.parseQueueExportFilters({ filter: 'ATTENTION', status: 'Failed', phase: 'Investigate', q: ' tk-1 ' }), {
    ok: true,
    filters: { filter: 'attention', status: 'failed', phase: 'investigate', q: 'tk-1' },
  });
  assert.equal(mod.parseQueueExportFilters({ filter: 'bogus' }).ok, false);
  assert.equal(mod.parseQueueExportFilters({ status: 'bogus' }).ok, false);
  assert.equal(mod.parseQueueExportFilters({ phase: 'bad phase!' }).ok, false);
  assert.equal(mod.parseQueueExportFilters({ q: 'x'.repeat(121) }).ok, false);
  assert.equal(mod.parseQueueExportFilters({ owner: 'bob' }).ok, false);
  assert.equal(mod.parseQueueExportFilters({ filter: ['open', 'closed'] }).ok, false);
  assert.equal(mod.parseQueueExportFilters({ status: { $ne: 'done' } }).ok, false);
  assert.equal(mod.parseQueueExportFilters({ q: ['a', 'b'] }).ok, false);
});

test('csvCell, mdCell, and scrubSecretText neutralize leading-whitespace/NUL/NBSP/ZWSP/BOM formulas, Markdown delimiters, and secrets', () => {
  assert.equal(mod.csvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(mod.csvCell('  +CMD()'), "'  +CMD()");
  assert.equal(mod.csvCell('-10'), "'-10");
  assert.equal(mod.csvCell('@evil'), "'@evil");
  assert.equal(mod.csvCell('\u0000=CMD()'), "'=CMD()");
  assert.equal(mod.csvCell('\u00A0+2'), "'\u00A0+2");
  assert.equal(mod.csvCell('\u200B@RISK'), "'\u200B@RISK");
  assert.equal(mod.csvCell('\uFEFF-1'), "'\uFEFF-1");
  assert.equal(mod.csvCell('a,"b"\nc'), '"a,""b"" c"');
  assert.equal(mod.mdCell('A | B `c`\n<tag>\u0000'), 'A \\| B \\`c\\` &lt;tag&gt;');
  assert.equal(mod.scrubSecretText('Bearer abcdef123456 token=xyz98765'), '[REDACTED] [REDACTED]');

  const csv = mod.queueRowsToCsv([
    {
      ticketId: '=tk-1', status: 'failed', phase: 'investigate',
      state: 'failed in the investigate phase', filedAt: '2026-12-19T10:00:00.000Z',
      filed: '1 hour ago', lastMovedAt: '2026-12-19T10:30:00.000Z', lastMoved: '30 minutes ago',
    },
  ]);
  const lines = csv.trim().split('\r\n');
  assert.equal(lines.length, 2);
  assert.equal(lines[0], 'ticket_id,status,phase,state,filed_at,last_moved_at');
  assert.match(lines[1], /^'=tk-1,failed,investigate,failed in the investigate phase,2026-12-19T10:00:00\.000Z,2026-12-19T10:30:00\.000Z$/);
});

test('compiled queue routes enforce 403 caller override refusal, 400 query pollution, 401 auth, and GET/HEAD Content-Length parity across CSV/JSON/MD', async () => {
  const sampleTickets = [
    {
      ticketId: '=tk-101', ticketType: 'intelligent-processing', status: 'awaiting_approval',
      position: { name: 'review' }, createdAt: Date.parse('2026-12-19T10:00:00Z'), updatedAt: Date.parse('2026-12-19T11:00:00Z'),
    },
    {
      ticketId: 'tk-102', ticketType: 'intelligent-processing', status: 'done',
      position: { name: 'revise' }, createdAt: Date.parse('2026-12-19T09:00:00Z'), updatedAt: Date.parse('2026-12-19T09:30:00Z'),
    },
    {
      ticketId: 'other-1', ticketType: 'build', status: 'running',
      position: { name: 'build' }, createdAt: Date.parse('2026-12-19T11:30:00Z'), updatedAt: Date.parse('2026-12-19T11:35:00Z'),
    },
  ];
  let portCalls = 0;
  const app = express();
  app.use((req, _res, next) => {
    if (req.headers['x-test-sub']) req.oidc = { user: { sub: String(req.headers['x-test-sub']) } };
    next();
  });
  app.use('/api/intelligent-processing/queue', mod.createProcessingQueueRoutes({
    ticketService: { listTickets: async () => { portCalls += 1; return sampleTickets; } },
  }));
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/intelligent-processing/queue`;

  try {
    // Strict 403 caller-identity override header refusal with ZERO ticket port reads
    for (const suffix of ['', '/summary', '/export.csv', '/export.json', '/export.md']) {
      for (const headerName of mod.CALLER_OVERRIDE_HEADERS) {
        const resp = await fetch(`${base}${suffix}`, {
          headers: { 'x-test-sub': 'alice', [headerName.toUpperCase()]: 'spoofed' },
        });
        assert.equal(resp.status, 403, `${suffix || '/'} refuses ${headerName}`);
        assert.equal(resp.headers.get('cache-control'), 'private, no-store');
        assert.equal(resp.headers.get('x-content-type-options'), 'nosniff');
        assert.equal((await resp.json()).error, 'caller_override_refused');
      }
    }
    assert.equal(portCalls, 0, 'override refusal executes zero ticket port reads');

    // 401 unauthenticated and 400 invalid/polluted queries
    for (const suffix of ['/summary', '/export.csv', '/export.json', '/export.md']) {
      assert.equal((await fetch(`${base}${suffix}`)).status, 401);
      assert.equal((await fetch(`${base}${suffix}?filter=invalid`, { headers: { 'x-test-sub': 'alice' } })).status, 400);
      assert.equal((await fetch(`${base}${suffix}?owner=bob`, { headers: { 'x-test-sub': 'alice' } })).status, 400);
      assert.equal((await fetch(`${base}${suffix}?filter=open&filter=closed`, { headers: { 'x-test-sub': 'alice' } })).status, 400);
    }

    // GET + HEAD exact Content-Length parity across all 5 endpoints
    for (const [suffix, disp] of [
      ['', null],
      ['/summary?filter=attention', null],
      ['/export.csv?filter=attention', 'attachment; filename="intelligent-processing-queue.csv"'],
      ['/export.json?filter=all', 'attachment; filename="intelligent-processing-queue.json"'],
      ['/export.md?filter=attention', 'attachment; filename="intelligent-processing-queue.md"'],
    ]) {
      const getResp = await fetch(`${base}${suffix}`, { headers: { 'x-test-sub': 'alice' } });
      const headResp = await fetch(`${base}${suffix}`, { method: 'HEAD', headers: { 'x-test-sub': 'alice' } });
      assert.equal(getResp.status, 200, `GET ${suffix || '/'}`);
      assert.equal(headResp.status, 200, `HEAD ${suffix || '/'}`);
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
      assert.doesNotMatch(body, /other-1/);
    }

    const csvText = await (await fetch(`${base}/export.csv?filter=attention`, { headers: { 'x-test-sub': 'alice' } })).text();
    assert.equal(csvText.trim().split('\r\n').length, 2);
    assert.match(csvText, /^'=tk-101,awaiting_approval,review,/m);

    const mdText = await (await fetch(`${base}/export.md?filter=attention`, { headers: { 'x-test-sub': 'alice' } })).text();
    assert.match(mdText, /^# Intelligent Processing Queue Export\n/);
    assert.match(mdText, /\| =tk-101 \| awaiting_approval \| review \|/);

    const jsonData = await (await fetch(`${base}/export.json?filter=all`, { headers: { 'x-test-sub': 'alice' } })).json();
    assert.equal(jsonData.filteredCount, 2);
    assert.equal(jsonData.executionAuthorized, false);
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
});
