'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createRequire } = require('node:module');

const ROOT = path.resolve(__dirname, '..', '..');
const TOOLS_DIR = path.resolve(__dirname, '..', 'tools');
const {
  parsePumpkinResponseFilters,
  sortPumpkinResponses,
  filterPumpkinResponses,
  summarizePumpkinResponses,
  buildPumpkinResponsesJsonExport,
  csvCell,
  pumpkinResponsesToCsv,
  registerPumpkinResponsesExportRoutes,
} = require('../routes/pumpkin-responses-export.js');

function loadExpress() {
  const dirs = [
    process.env.STORE_CI_TOOLCHAIN,
    path.join(ROOT, 'scripts', 'toolchain'),
    ROOT,
  ].filter(Boolean);
  for (const dir of dirs) {
    try { return createRequire(path.join(dir, 'package.json'))('express'); } catch { /* next */ }
  }
  return require('express');
}

const express = loadExpress();

const SAMPLE_RESPONSES = [
  {
    id: 'r-1',
    say: '=CMD|boo',
    expression: 'spooky',
    intensity: 0.9,
    source: 'autonomous',
    pinned: true,
    playCount: 5,
    createdAt: '2026-10-31T18:00:00Z',
    updatedAt: '2026-10-31T19:00:00Z',
  },
  {
    id: 'r-2',
    say: 'Trick, "or" Treat!',
    expression: 'happy',
    intensity: 0.7,
    source: 'mimic',
    pinned: false,
    playCount: 2,
    createdAt: '2026-10-31T17:00:00Z',
    updatedAt: '2026-10-31T17:30:00Z',
  },
  {
    id: 'r-3',
    say: 'Take two pieces of candy.',
    expression: 'mischief',
    intensity: 0.6,
    source: 'manual',
    pinned: true,
    playCount: 0,
    createdAt: '2026-10-30T16:00:00Z',
    updatedAt: '2026-10-30T16:00:00Z',
  },
];

function startPumpkinExportApp(owners) {
  const app = express();
  const router = express.Router();
  const withSub = (fn) => async (req, res) => {
    const sub = req.header('x-test-sub');
    if (!sub) { res.status(401).json({ error: 'unauthenticated' }); return; }
    await fn(req, res, String(sub));
  };
  registerPumpkinResponsesExportRoutes(router, {
    withSub,
    listOwnerResponses: async (sub) => owners[sub] || [],
    resolveToolFile: (name) => path.join(TOOLS_DIR, name),
  });
  app.use('/api/pumpkin', router);
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

test('parsePumpkinResponseFilters enforces strict allowlist, array rejection, sort, and length bounds', () => {
  assert.deepEqual(parsePumpkinResponseFilters({}), {
    ok: true,
    filters: { source: '', expression: '', pinned: null, q: '', sort: 'pinned_desc' },
  });
  assert.deepEqual(parsePumpkinResponseFilters({ source: 'AUTONOMOUS', expression: 'SPOOKY', pinned: 'true', q: ' boo ', sort: 'PLAYS_DESC' }), {
    ok: true,
    filters: { source: 'autonomous', expression: 'spooky', pinned: true, q: 'boo', sort: 'plays_desc' },
  });
  assert.deepEqual(parsePumpkinResponseFilters({ source: 'bad' }), { ok: false, error: 'invalid_source' });
  assert.deepEqual(parsePumpkinResponseFilters({ source: ['mimic', 'manual'] }), { ok: false, error: 'invalid_source' });
  assert.deepEqual(parsePumpkinResponseFilters({ expression: 'bad' }), { ok: false, error: 'invalid_expression' });
  assert.deepEqual(parsePumpkinResponseFilters({ pinned: 'maybe' }), { ok: false, error: 'invalid_pinned' });
  assert.deepEqual(parsePumpkinResponseFilters({ sort: 'random' }), { ok: false, error: 'invalid_sort' });
  assert.deepEqual(parsePumpkinResponseFilters({ owner_sub: 'host-b' }), { ok: false, error: 'invalid_query' });
  assert.deepEqual(parsePumpkinResponseFilters({ q: 'a'.repeat(121) }), { ok: false, error: 'invalid_query' });
});

test('sortPumpkinResponses, filterPumpkinResponses, and summarizePumpkinResponses compute deterministic order and aggregates', () => {
  assert.deepEqual(sortPumpkinResponses(SAMPLE_RESPONSES, 'pinned_desc').map((r) => r.id), ['r-1', 'r-3', 'r-2']);
  assert.deepEqual(sortPumpkinResponses(SAMPLE_RESPONSES, 'plays_desc').map((r) => r.id), ['r-1', 'r-2', 'r-3']);
  assert.deepEqual(sortPumpkinResponses(SAMPLE_RESPONSES, 'updated_desc').map((r) => r.id), ['r-1', 'r-2', 'r-3']);
  assert.deepEqual(sortPumpkinResponses(SAMPLE_RESPONSES, 'say_asc').map((r) => r.id), ['r-1', 'r-3', 'r-2']);

  const pinnedAuto = filterPumpkinResponses(SAMPLE_RESPONSES, { source: 'autonomous', expression: '', pinned: true, q: '', sort: 'pinned_desc' });
  assert.deepEqual(pinnedAuto.map((r) => r.id), ['r-1']);

  const summary = summarizePumpkinResponses(SAMPLE_RESPONSES);
  assert.equal(summary.total, 3);
  assert.equal(summary.pinnedCount, 2);
  assert.equal(summary.unpinnedCount, 1);
  assert.equal(summary.totalPlays, 7);
  assert.deepEqual(summary.topPlayed, { id: 'r-1', say: '=CMD|boo', playCount: 5 });
  assert.equal(summary.bySource.autonomous, 1);
  assert.equal(summary.byExpression.spooky, 1);

  const jsonDoc = buildPumpkinResponsesJsonExport(
    SAMPLE_RESPONSES.map((r) => ({ ...r, owner_sub: 'secret-owner-sub' })),
    SAMPLE_RESPONSES.slice(0, 1).map((r) => ({ ...r, owner_sub: 'secret-owner-sub' })),
    { source: 'autonomous', expression: '', pinned: true, q: '', sort: 'pinned_desc' },
  );
  assert.equal(jsonDoc.total, 3);
  assert.equal(jsonDoc.matched, 1);
  assert.ok(!JSON.stringify(jsonDoc).includes('secret-owner-sub'));
});

test('csvCell and pumpkinResponsesToCsv neutralize formula prefixes and quote RFC-4180 cells', () => {
  assert.equal(csvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(csvCell(' +cmd'), "' +cmd");
  assert.equal(csvCell('-run'), "'-run");
  assert.equal(csvCell('@host'), "'@host");

  const csv = pumpkinResponsesToCsv(SAMPLE_RESPONSES);
  const lines = csv.trim().split('\r\n');
  assert.equal(lines.length, 4);
  assert.match(lines[0], /^id,say,expression,intensity,source,pinned,play_count,/);
  assert.match(lines[1], /^r-1,'=CMD\|boo,spooky,0\.9,autonomous,true,5,/);
  assert.match(lines[2], /^r-2,"Trick, ""or"" Treat!",happy,0\.7,mimic,false,2,/);
});

test('compiled routes enforce auth, strict allowlists, owner isolation, HEAD parity, and attachment headers', async () => {
  const { server, baseUrl } = await startPumpkinExportApp({
    'host-a': SAMPLE_RESPONSES.map((r) => ({ ...r, owner_sub: 'host-a-secret' })),
    'host-b': [],
  });
  try {
    assert.equal((await fetch(`${baseUrl}/api/pumpkin/responses/summary`)).status, 401);
    assert.equal((await fetch(`${baseUrl}/api/pumpkin/responses/export.json`)).status, 401);
    assert.equal((await fetch(`${baseUrl}/api/pumpkin/responses/summary?source=nope`, { headers: { 'x-test-sub': 'host-a' } })).status, 400);
    assert.equal((await fetch(`${baseUrl}/api/pumpkin/responses/summary?owner_sub=host-b`, { headers: { 'x-test-sub': 'host-a' } })).status, 400);
    assert.equal((await fetch(`${baseUrl}/api/pumpkin/responses/export.json?sort=bogus`, { headers: { 'x-test-sub': 'host-a' } })).status, 400);

    const other = await fetch(`${baseUrl}/api/pumpkin/responses/summary`, { headers: { 'x-test-sub': 'host-b' } });
    assert.equal(other.status, 200);
    assert.equal((await other.json()).summary.total, 0);

    const headSum = await fetch(`${baseUrl}/api/pumpkin/responses/summary?pinned=true`, { method: 'HEAD', headers: { 'x-test-sub': 'host-a' } });
    assert.equal(headSum.status, 200);
    assert.equal(headSum.headers.get('cache-control'), 'private, no-store');
    assert.equal(headSum.headers.get('x-content-type-options'), 'nosniff');
    assert.ok(Number(headSum.headers.get('content-length')) > 20);
    assert.equal(await headSum.text(), '');

    const sumRes = await fetch(`${baseUrl}/api/pumpkin/responses/summary?pinned=true`, { headers: { 'x-test-sub': 'host-a' } });
    assert.equal(sumRes.status, 200);
    assert.equal(sumRes.headers.get('cache-control'), 'private, no-store');
    assert.equal(sumRes.headers.get('x-content-type-options'), 'nosniff');
    const sumRaw = await sumRes.text();
    assert.ok(!sumRaw.includes('host-a-secret'));
    const sumBody = JSON.parse(sumRaw);
    assert.equal(sumBody.summary.total, 2);
    assert.equal(sumBody.summary.totalPlays, 5);

    const headCsv = await fetch(`${baseUrl}/api/pumpkin/responses/export.csv?source=mimic`, { method: 'HEAD', headers: { 'x-test-sub': 'host-a' } });
    assert.equal(headCsv.status, 200);
    assert.equal(headCsv.headers.get('content-disposition'), 'attachment; filename="pumpkin-responses.csv"');
    assert.equal(headCsv.headers.get('cache-control'), 'private, no-store');
    assert.equal(headCsv.headers.get('x-content-type-options'), 'nosniff');
    assert.ok(Number(headCsv.headers.get('content-length')) > 20);
    assert.equal(await headCsv.text(), '');

    const csvRes = await fetch(`${baseUrl}/api/pumpkin/responses/export.csv?source=mimic`, { headers: { 'x-test-sub': 'host-a' } });
    assert.equal(csvRes.status, 200);
    const lines = (await csvRes.text()).trim().split('\r\n');
    assert.equal(lines.length, 2);
    assert.match(lines[1], /^r-2,"Trick, ""or"" Treat!",happy,0\.7,mimic,false,2,/);

    const headJson = await fetch(`${baseUrl}/api/pumpkin/responses/export.json?sort=plays_desc`, { method: 'HEAD', headers: { 'x-test-sub': 'host-a' } });
    assert.equal(headJson.status, 200);
    assert.equal(headJson.headers.get('content-disposition'), 'attachment; filename="pumpkin-responses.json"');
    assert.equal(headJson.headers.get('cache-control'), 'private, no-store');
    assert.equal(headJson.headers.get('x-content-type-options'), 'nosniff');
    assert.ok(Number(headJson.headers.get('content-length')) > 20);
    assert.equal(await headJson.text(), '');

    const jsonRes = await fetch(`${baseUrl}/api/pumpkin/responses/export.json?sort=plays_desc`, { headers: { 'x-test-sub': 'host-a' } });
    assert.equal(jsonRes.status, 200);
    const jsonRaw = await jsonRes.text();
    assert.ok(!jsonRaw.includes('host-a-secret'));
    const jsonParsed = JSON.parse(jsonRaw);
    assert.deepEqual(jsonParsed.responses.map((r) => r.id), ['r-1', 'r-2', 'r-3']);
    assert.equal(jsonParsed.filters.sort, 'plays_desc');

    const modRes = await fetch(`${baseUrl}/api/pumpkin/assets/pumpkin-responses-export.mjs`);
    assert.equal(modRes.status, 200);
    assert.match(modRes.headers.get('content-type') || '', /javascript/);
  } finally {
    await new Promise((r) => server.close(r));
  }
});
