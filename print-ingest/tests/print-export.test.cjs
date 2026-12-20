'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const ROOT = path.resolve(__dirname, '..', '..');
const PKG_DIR = path.resolve(__dirname, '..');
const {
  resolveIntakeSource,
  parsePrintExportFilters,
  filterPrintDocuments,
  summarizePrintDocuments,
  csvCell,
  printDocumentsToCsv,
  buildPrintJsonExport,
  findCallerOverrideHeader,
  registerPrintExportRoutes,
} = require('../routes/print-export.js');

function loadFromToolchain(pkg) {
  const dirs = [
    process.env.STORE_CI_TOOLCHAIN,
    path.join(ROOT, 'scripts', 'toolchain'),
    ROOT,
  ].filter(Boolean);
  for (const dir of dirs) {
    try { return createRequire(path.join(dir, 'package.json'))(pkg); } catch { /* next */ }
  }
  return require(pkg);
}

const express = loadFromToolchain('express');
const yaml = loadFromToolchain('js-yaml');

const SAMPLE_DOCS = [
  {
    intakeId: 'doc-1',
    title: '=CMD|invoice',
    state: 'awaiting_approval',
    textChars: 420,
    sidecar: { source: 'printer', printerName: 'DeskJet Virtual', originatingComputer: 'office-pc' },
    fanout: null,
    createdAt: '2026-12-19T10:00:00Z',
    decidedAt: null,
  },
  {
    intakeId: 'doc-2',
    title: 'Quarterly "Tax", Summary',
    state: 'ingested',
    textChars: 1850,
    sidecar: { source: 'artifact', artifactRef: 'art_1234567890' },
    fanout: [
      { label: 'Private to me', ok: true },
      { label: '+Finance Corpus', ok: true },
    ],
    createdAt: '2026-12-18T09:00:00Z',
    decidedAt: '2026-12-18T09:05:00Z',
  },
  {
    intakeId: 'doc-3',
    title: 'Partial Policy Notes',
    state: 'partially_ingested',
    textChars: 900,
    sidecar: { originatingComputer: 'laptop-01' },
    fanout: [
      { label: 'Private to me', ok: true },
      { label: 'Shared Knowledge', ok: false, error: 'forbidden' },
    ],
    createdAt: '2026-12-17T08:00:00Z',
    decidedAt: '2026-12-17T08:10:00Z',
  },
];

function startPrintExportApp(owners) {
  const app = express();
  const router = express.Router();
  registerPrintExportRoutes(router, {
    callerSub: (req) => {
      const sub = req.header('x-test-sub');
      return sub ? String(sub) : null;
    },
    listOwnerDocuments: async (sub) => owners[sub] || [],
    resolveUiFile: (name) => path.join(PKG_DIR, 'ui', name),
  });
  app.use('/api/print-ingest', router);
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

test('resolveIntakeSource and parsePrintExportFilters classify and validate inputs cleanly', () => {
  assert.equal(resolveIntakeSource({ source: 'printer' }), 'printer');
  assert.equal(resolveIntakeSource({ artifactRef: 'art_abc12345' }), 'artifact');
  assert.equal(resolveIntakeSource({ originatingComputer: 'host' }), 'direct');

  assert.deepEqual(parsePrintExportFilters({ state: 'INGESTED', source: 'artifact', q: ' tax ' }), {
    ok: true,
    filters: { state: 'ingested', source: 'artifact', q: 'tax' },
  });
  assert.deepEqual(parsePrintExportFilters({ state: 'bogus' }), { ok: false, error: 'invalid_state' });
  assert.deepEqual(parsePrintExportFilters({ source: 'bogus' }), { ok: false, error: 'invalid_source' });
  assert.deepEqual(parsePrintExportFilters({ ownerSub: 'other' }), { ok: false, error: 'unsupported_query_param' });
  assert.deepEqual(parsePrintExportFilters({ state: ['ingested', 'rejected'] }), { ok: false, error: 'invalid_query_param' });
  assert.equal(findCallerOverrideHeader({ 'X-Owner-Sub': 'other' }), 'x-owner-sub');
  assert.equal(findCallerOverrideHeader({ accept: 'application/json' }), null);
});

test('filterPrintDocuments and summarizePrintDocuments compute accurate inbox aggregates', () => {
  const printerOnly = filterPrintDocuments(SAMPLE_DOCS, { state: '', source: 'printer', q: 'deskjet' });
  assert.deepEqual(printerOnly.map((d) => d.intakeId), ['doc-1']);

  const summary = summarizePrintDocuments(SAMPLE_DOCS);
  assert.equal(summary.total, 3);
  assert.equal(summary.awaitingCount, 1);
  assert.equal(summary.filedCount, 1);
  assert.equal(summary.partialOrFailedCount, 1);
  assert.equal(summary.printerSourceCount, 1);
  assert.equal(summary.totalChars, 3170);
  assert.equal(summary.totalFiledCopies, 3);
  assert.equal(summary.bySource.artifact, 1);
  assert.equal(summary.bySource.direct, 1);
});

test('csvCell and printDocumentsToCsv neutralize formula prefixes and format RFC-4180 CSV', () => {
  assert.equal(csvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(csvCell(' +1'), "' +1");
  assert.equal(csvCell('\u0000=CMD'), "'\u0000=CMD");
  assert.equal(csvCell('-cmd'), "'-cmd");
  assert.equal(csvCell('@host'), "'@host");

  const jsonPayload = buildPrintJsonExport([
    { ...SAMPLE_DOCS[0], textBody: 'SECRET-RAW-BODY', sidecar: { ...SAMPLE_DOCS[0].sidecar, clientIp: '10.0.0.9', requestingUser: 'alice' } },
  ], { state: '', source: '', q: '' }, '2026-12-19T00:00:00Z');
  assert.equal(jsonPayload.schema, 'oshal.print-ingest.documents.v1');
  const rawJson = JSON.stringify(jsonPayload);
  assert.doesNotMatch(rawJson, /SECRET-RAW-BODY|10\.0\.0\.9|requestingUser/);

  const csv = printDocumentsToCsv(SAMPLE_DOCS);
  const lines = csv.trim().split('\r\n');
  assert.equal(lines.length, 4);
  assert.match(lines[0], /^intake_id,title,state,source,originating_computer,printer_name,text_chars,/);
  assert.match(lines[1], /^doc-1,'=CMD\|invoice,awaiting_approval,printer,office-pc,DeskJet Virtual,420,/);
  assert.match(lines[2], /^doc-2,"Quarterly ""Tax"", Summary",ingested,artifact,,,1850,Private to me; \+Finance Corpus,/);
  assert.match(lines[3], /^doc-3,Partial Policy Notes,partially_ingested,direct,laptop-01,,900,Private to me,Shared Knowledge,/);
});

test('compiled routes enforce auth, owner isolation, filter validation, and attachment headers', async () => {
  const { server, baseUrl } = await startPrintExportApp({
    'owner-a': SAMPLE_DOCS,
    'owner-b': [],
  });
  try {
    const anon = await fetch(`${baseUrl}/api/print-ingest/documents/summary`);
    assert.equal(anon.status, 401);
    assert.equal(anon.headers.get('cache-control'), 'private, no-store');
    assert.equal(anon.headers.get('x-content-type-options'), 'nosniff');
    assert.equal((await fetch(`${baseUrl}/api/print-ingest/documents/export.json`)).status, 401);

    const bad = await fetch(`${baseUrl}/api/print-ingest/documents/summary?state=nope`, { headers: { 'x-test-sub': 'owner-a' } });
    assert.equal(bad.status, 400);
    assert.equal((await fetch(`${baseUrl}/api/print-ingest/documents/summary?ownerSub=owner-b`, { headers: { 'x-test-sub': 'owner-a' } })).status, 400);
    assert.equal((await fetch(`${baseUrl}/api/print-ingest/documents/export.json?state=ingested&state=rejected`, { headers: { 'x-test-sub': 'owner-a' } })).status, 400);

    for (const badHeader of ['x-oshal-user-sub', 'x-user-sub', 'x-owner-sub', 'x-forwarded-user', 'x-tenant-id', 'x-act-as']) {
      const h = { 'x-test-sub': 'owner-a', [badHeader]: 'owner-b' };
      assert.equal((await fetch(`${baseUrl}/api/print-ingest/documents/summary`, { headers: h })).status, 400, `summary rejects ${badHeader}`);
      assert.equal((await fetch(`${baseUrl}/api/print-ingest/documents/export.csv`, { headers: h })).status, 400, `csv rejects ${badHeader}`);
      assert.equal((await fetch(`${baseUrl}/api/print-ingest/documents/export.json`, { headers: h })).status, 400, `json rejects ${badHeader}`);
    }

    const other = await fetch(`${baseUrl}/api/print-ingest/documents/summary`, { headers: { 'x-test-sub': 'owner-b' } });
    assert.equal(other.status, 200);
    assert.equal((await other.json()).summary.total, 0);

    const sumHead = await fetch(`${baseUrl}/api/print-ingest/documents/summary?source=artifact`, { method: 'HEAD', headers: { 'x-test-sub': 'owner-a' } });
    assert.equal(sumHead.status, 200);
    assert.equal(sumHead.headers.get('cache-control'), 'private, no-store');
    assert.equal(sumHead.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(sumHead.headers.get('x-export-count'), '1');
    assert.ok(Number(sumHead.headers.get('content-length')) > 40);
    assert.equal(await sumHead.text(), '');

    const sumRes = await fetch(`${baseUrl}/api/print-ingest/documents/summary?source=artifact`, { headers: { 'x-test-sub': 'owner-a' } });
    assert.equal(sumRes.status, 200);
    assert.equal(sumRes.headers.get('cache-control'), 'private, no-store');
    assert.equal(sumRes.headers.get('x-export-count'), '1');
    const sumBody = await sumRes.json();
    assert.equal(sumBody.schema, 'oshal.print-ingest.summary.v1');
    assert.equal(sumBody.summary.total, 1);
    assert.equal(sumBody.summary.totalFiledCopies, 2);

    const headRes = await fetch(`${baseUrl}/api/print-ingest/documents/export.csv?state=ingested`, {
      method: 'HEAD',
      headers: { 'x-test-sub': 'owner-a' },
    });
    assert.equal(headRes.status, 200);
    assert.equal(headRes.headers.get('cache-control'), 'private, no-store');
    assert.equal(headRes.headers.get('content-disposition'), 'attachment; filename="print-inbox.csv"');
    assert.equal(headRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(headRes.headers.get('x-export-count'), '1');
    assert.equal(await headRes.text(), '');

    const csvRes = await fetch(`${baseUrl}/api/print-ingest/documents/export.csv?state=ingested`, { headers: { 'x-test-sub': 'owner-a' } });
    assert.equal(csvRes.status, 200);
    assert.equal(csvRes.headers.get('x-export-count'), '1');
    const lines = (await csvRes.text()).trim().split('\r\n');
    assert.equal(lines.length, 2);
    assert.match(lines[1], /^doc-2,"Quarterly ""Tax"", Summary",ingested,artifact,/);

    const headJsonRes = await fetch(`${baseUrl}/api/print-ingest/documents/export.json?state=ingested`, {
      method: 'HEAD',
      headers: { 'x-test-sub': 'owner-a' },
    });
    assert.equal(headJsonRes.status, 200);
    assert.equal(headJsonRes.headers.get('cache-control'), 'private, no-store');
    assert.equal(headJsonRes.headers.get('content-disposition'), 'attachment; filename="print-inbox.json"');
    assert.equal(headJsonRes.headers.get('x-export-count'), '1');
    assert.equal(await headJsonRes.text(), '');

    const jsonRes = await fetch(`${baseUrl}/api/print-ingest/documents/export.json?state=ingested`, { headers: { 'x-test-sub': 'owner-a' } });
    assert.equal(jsonRes.status, 200);
    assert.equal(jsonRes.headers.get('x-export-count'), '1');
    const jsonBody = await jsonRes.json();
    assert.equal(jsonBody.schema, 'oshal.print-ingest.documents.v1');
    assert.equal(jsonBody.documents.length, 1);
    assert.equal(jsonBody.documents[0].intakeId, 'doc-2');

    const modRes = await fetch(`${baseUrl}/api/print-ingest/ui/inbox-export.mjs`);
    assert.equal(modRes.status, 200);
    assert.match(modRes.headers.get('content-type') || '', /javascript/);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('print-ingest/authorization.yaml binds all seven export and UI module endpoints cleanly', () => {
  const catalog = yaml.load(fs.readFileSync(path.join(PKG_DIR, 'authorization.yaml'), 'utf8'));
  const http = catalog.bindings.http;
  assert.ok(http.length <= 256, `authorization.yaml bindings (${http.length}) stay <= 256`);
  const find = (method, p) => http.find((b) => b.method === method && b.path === p);
  assert.deepEqual(find('GET', '/api/print-ingest/documents/summary')?.allOf, ['app.open', 'intake.read']);
  assert.deepEqual(find('HEAD', '/api/print-ingest/documents/summary')?.allOf, ['app.open', 'intake.read']);
  assert.deepEqual(find('GET', '/api/print-ingest/documents/export.csv')?.allOf, ['app.open', 'intake.read']);
  assert.deepEqual(find('HEAD', '/api/print-ingest/documents/export.csv')?.allOf, ['app.open', 'intake.read']);
  assert.deepEqual(find('GET', '/api/print-ingest/documents/export.json')?.allOf, ['app.open', 'intake.read']);
  assert.deepEqual(find('HEAD', '/api/print-ingest/documents/export.json')?.allOf, ['app.open', 'intake.read']);
  assert.deepEqual(find('GET', '/api/print-ingest/ui/inbox-export.mjs')?.allOf, ['app.open', 'intake.read']);
});
