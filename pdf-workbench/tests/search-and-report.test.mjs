import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { requireRuntime } from './fixtures/runtime.mjs';
import {
  searchDocumentPages, buildAnnotationsCsv, buildAnnotationsJson,
  summarizeDocumentAnnotations, filterAnnotations,
  annotationsCsvFilename, annotationsJsonFilename, formatCsvCell, MAX_SEARCH_QUERY,
} from '../tools/search-and-report.mjs';

const PKG_DIR = resolve(import.meta.dirname, '..');
const express = requireRuntime('express');
const yaml = requireRuntime('js-yaml');
const { createPdfRoutes } = await import('../routes/application.mjs');

test('searchDocumentPages supports case-insensitive, case-sensitive, whole-word, punctuation, and bounded truncation', () => {
  const pages = [
    { page: 0, text: 'Clause 1 covers indemnity. Subclause 1.1 lists $1,200 fee.' },
    { page: 1, text: 'Another clause appears here alongside clause two.' },
  ];
  const insensitive = searchDocumentPages(pages, 'clause');
  assert.equal(insensitive.totalMatches, 4);
  assert.equal(insensitive.matchedPages, 2);
  assert.equal(insensitive.matches[0].page, 1);
  assert.equal(insensitive.matches[2].page, 2);

  const whole = searchDocumentPages(pages, 'clause', { wholeWord: true });
  assert.equal(whole.totalMatches, 3, 'wholeWord skips Subclause');

  const exactCaseWhole = searchDocumentPages(pages, 'Clause', { caseSensitive: true, wholeWord: true });
  assert.equal(exactCaseWhole.totalMatches, 1);
  assert.equal(exactCaseWhole.matches[0].page, 1);

  const money = searchDocumentPages(pages, '$1,200');
  assert.equal(money.totalMatches, 1);
  assert.match(money.matches[0].excerpt, /\$1,200/);

  const capped = searchDocumentPages(pages, 'clause', { maxMatches: 2 });
  assert.equal(capped.totalMatches, 4);
  assert.equal(capped.matches.length, 2);
  assert.equal(capped.truncated, true);

  assert.throws(() => searchDocumentPages(pages, '   '), /1 to 128/);
  assert.throws(() => searchDocumentPages(pages, 'a'.repeat(MAX_SEARCH_QUERY + 1)), /1 to 128/);
});

test('buildAnnotationsCsv neutralizes formula triggers, keeps coordinates numeric, and sanitizes filenames', () => {
  const p1 = randomUUID(), p2 = randomUUID(), a1 = randomUUID(), a2 = randomUUID();
  const csv = buildAnnotationsCsv({
    title: 'Client Agreement.pdf',
    model: {
      pages: [{ id: p1 }, { id: p2 }],
      annotations: [
        { id: a1, page: p1, kind: 'text', color: 'ffcc00', text: '=HYPERLINK("http://evil")', rect: [20.126, 40, 180.5, 90] },
        { id: a2, page: p2, kind: 'highlight', color: '2563eb', text: '+cmd|calc, urgent', rect: [10, 20, 100, 35] },
      ],
    },
  });
  assert.match(csv, /^page_number,page_id,annotation_id,kind,color,text,rect_x0,rect_y0,rect_x1,rect_y1\r\n/);
  assert.match(csv, new RegExp(`1,${p1},${a1},text,#ffcc00,"'=HYPERLINK\\(""http://evil""\\)",20\\.13,40,180\\.5,90`));
  assert.match(csv, new RegExp(`2,${p2},${a2},highlight,#2563eb,"'\\+cmd\\|calc, urgent",10,20,100,35`));
  assert.equal(formatCsvCell('@alert'), "'@alert");
  assert.equal(formatCsvCell(-5.25), '-5.25');
  assert.equal(annotationsCsvFilename('Client Agreement.pdf'), 'client-agreement-annotations.csv');
  assert.equal(annotationsCsvFilename('../../etc/passwd.pdf'), 'etc-passwd-annotations.csv');
  assert.equal(annotationsCsvFilename('   '), 'document-annotations.csv');
  assert.equal(annotationsJsonFilename('Client Agreement.pdf'), 'client-agreement-annotations.json');

  const docWithSecrets = {
    id: randomUUID(), title: 'Client Agreement.pdf', revision: 3, owner_sub: 'should-never-leak', owner_issuer: 'secret',
    model: {
      pages: [{ id: p1 }, { id: p2 }],
      annotations: [
        { id: a1, page: p1, kind: 'text', color: 'ffcc00', text: 'Indemnity note', rect: [20, 40, 180, 90] },
        { id: a2, page: p2, kind: 'highlight', color: '2563eb', text: 'Fee highlight', rect: [10, 20, 100, 35] },
      ],
    },
  };
  const summary = summarizeDocumentAnnotations(docWithSecrets, { kind: 'highlight' });
  assert.equal(summary.totalAnnotations, 2);
  assert.equal(summary.filteredCount, 1);
  assert.equal(summary.countsByKind.text, 1);
  assert.equal(summary.countsByKind.highlight, 1);
  assert.equal(summary.annotations[0].id, a2);
  assert.equal('owner_sub' in summary, false);
  const rawJson = buildAnnotationsJson(docWithSecrets, { q: 'indemnity' });
  assert.doesNotMatch(rawJson, /should-never-leak/);
  assert.equal(JSON.parse(rawJson).filteredCount, 1);
  assert.equal(filterAnnotations(docWithSecrets.model.annotations, docWithSecrets.model.pages, { q: 'page 2' }).length, 1);
  assert.throws(() => summarizeDocumentAnnotations(docWithSecrets, { kind: 'bogus' }), /Annotation kind/);
});

test('manifest, authorization.yaml, and pdf-editor persona declare pdf-search-text and annotations.csv cleanly', () => {
  const manifest = yaml.load(readFileSync(resolve(PKG_DIR, 'oshal-app.yaml'), 'utf8'));
  const auth = yaml.load(readFileSync(resolve(PKG_DIR, 'authorization.yaml'), 'utf8'));
  const persona = readFileSync(resolve(PKG_DIR, 'personas/pdf-editor.yaml'), 'utf8');
  assert.ok(auth.bindings.http.length <= 256, `http bindings (${auth.bindings.http.length}) <= 256`);

  const tool = manifest.tools.find(t => t.name === 'pdf-search-text');
  assert.ok(tool, 'pdf-search-text declared');
  assert.equal(tool.defaultAuthMode, 'auto');
  assert.equal(tool.requiresApproval, false);
  assert.equal(tool.executor.apiEndpoint, 'GET /api/pdf-workbench/documents/{input.id}/search?q={input.q}');

  const httpMap = new Map(auth.bindings.http.map(b => [`${b.method} ${b.path}`, b.allOf]));
  const toolMap = new Map(auth.bindings.tools.map(b => [b.id, b.allOf]));
  assert.deepEqual(httpMap.get('GET /documents/:document/search'), ['document.view', 'document.read']);
  assert.deepEqual(httpMap.get('GET /documents/:document/annotations.csv'), ['document.view', 'document.read', 'document.export']);
  assert.deepEqual(httpMap.get('HEAD /documents/:document/annotations.csv'), ['document.view', 'document.read', 'document.export']);
  assert.deepEqual(httpMap.get('GET /documents/:document/annotations/summary'), ['document.view', 'document.read']);
  assert.deepEqual(httpMap.get('GET /documents/:document/annotations.json'), ['document.view', 'document.read', 'document.export']);
  assert.deepEqual(httpMap.get('HEAD /documents/:document/annotations.json'), ['document.view', 'document.read', 'document.export']);
  assert.deepEqual(toolMap.get('pdf-search-text'), ['document.view', 'document.read']);
  assert.deepEqual(toolMap.get('pdf-annotations-summary'), ['document.view', 'document.read']);
  const sumTool = manifest.tools.find(t => t.name === 'pdf-annotations-summary');
  assert.ok(sumTool, 'pdf-annotations-summary declared');
  assert.equal(sumTool.requiresApproval, false);
  assert.match(persona, /pdf-search-text/);
  assert.match(persona, /pdf-annotations-summary/);
});

function makePdfRouteHarness() {
  const docId = randomUUID(), p1 = randomUUID(), a1 = randomUUID();
  const denied = new Set();
  const docRow = {
    id: docId, title: 'Review Packet', current_revision: 1, revision: 1,
    model: { pages: [{ id: p1, source: randomUUID(), index: 0, rotation: 0 }], annotations: [{ id: a1, page: p1, kind: 'text', color: 'ffcc00', text: '=bad', rect: [10, 20, 100, 50] }], fields: {} },
    inspection: { pages: [{ index: 0, cropBox: [0, 0, 612, 792], rotation: 0, objects: [] }], fields: [], bytes: 100, sha256: 'a'.repeat(64) },
    created_at: '2026-12-19T12:00:00.000Z', updated_at: '2026-12-19T12:00:00.000Z',
  };
  const pool = {
    async connect() {
      return {
        async query(rawSql, params = []) {
          const sql = String(rawSql).replace(/\s+/g, ' ').trim();
          if (/^(BEGIN|COMMIT|ROLLBACK|SET LOCAL|SELECT set_config)/i.test(sql)) return { rows: [] };
          if (/FROM pdf_(documents|revisions)/.test(sql) && params.includes(docId)) return { rows: [docRow] };
          return { rows: [] };
        },
        release() {},
      };
    },
  };
  const ctx = {
    appPackageDir: PKG_DIR, pool,
    intent: () => { throw new Error('no engine'); },
    authorization: {
      registerResource() {},
      currentActor: () => ({ issuer: 'fixture', sub: 'alice', isActive: true }),
      authorize: async ({ permission }) => ({ allowed: !denied.has(permission) }),
    },
  };
  const app = express();
  app.use('/api/pdf-workbench', createPdfRoutes(ctx));
  return { server: http.createServer(app), docId, denied };
}

test('mounted routes serve /ui/search-and-report.mjs, guard /search inputs/auth, and enforce export auth on GET/HEAD annotations.csv', async () => {
  const { server, docId, denied } = makePdfRouteHarness();
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    const asset = await fetch(`${origin}/api/pdf-workbench/ui/search-and-report.mjs`);
    assert.equal(asset.status, 200);
    assert.match(await asset.text(), /export function searchDocumentPages/);

    assert.equal((await fetch(`${origin}/api/pdf-workbench/documents/${docId}/search`)).status, 400);
    assert.equal((await fetch(`${origin}/api/pdf-workbench/documents/${docId}/search?q=hi&owner=bob`)).status, 400);

    const csvRes = await fetch(`${origin}/api/pdf-workbench/documents/${docId}/annotations.csv`);
    assert.equal(csvRes.status, 200);
    assert.equal(csvRes.headers.get('content-type'), 'text/csv; charset=utf-8');
    assert.equal(csvRes.headers.get('cache-control'), 'private, no-store');
    assert.equal(csvRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(csvRes.headers.get('content-disposition'), 'attachment; filename="review-packet-annotations.csv"');
    const csvText = await csvRes.text();
    assert.equal(Number(csvRes.headers.get('content-length')), Buffer.byteLength(csvText, 'utf8'));
    assert.match(csvText, /'=bad/);

    const headRes = await fetch(`${origin}/api/pdf-workbench/documents/${docId}/annotations.csv`, { method: 'HEAD' });
    assert.equal(headRes.status, 200);
    assert.equal(headRes.headers.get('content-length'), csvRes.headers.get('content-length'));
    assert.equal(await headRes.text(), '');

    const sumRes = await fetch(`${origin}/api/pdf-workbench/documents/${docId}/annotations/summary?kind=text`);
    assert.equal(sumRes.status, 200);
    assert.equal(sumRes.headers.get('cache-control'), 'private, no-store');
    assert.equal(sumRes.headers.get('x-content-type-options'), 'nosniff');
    const sumJson = await sumRes.json();
    assert.equal(sumJson.ok, true);
    assert.equal(sumJson.totalAnnotations, 1);
    assert.equal(sumJson.filteredCount, 1);
    assert.equal(sumJson.countsByKind.text, 1);
    assert.equal((await fetch(`${origin}/api/pdf-workbench/documents/${docId}/annotations/summary?kind=invalid`)).status, 400);
    assert.equal((await fetch(`${origin}/api/pdf-workbench/documents/${docId}/annotations/summary?owner=bob`)).status, 400);

    const jsonRes = await fetch(`${origin}/api/pdf-workbench/documents/${docId}/annotations.json?kind=text`);
    assert.equal(jsonRes.status, 200);
    assert.equal(jsonRes.headers.get('content-type'), 'application/json; charset=utf-8');
    assert.equal(jsonRes.headers.get('cache-control'), 'private, no-store');
    assert.equal(jsonRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(jsonRes.headers.get('content-disposition'), 'attachment; filename="review-packet-annotations.json"');
    const jsonText = await jsonRes.text();
    assert.equal(Number(jsonRes.headers.get('content-length')), Buffer.byteLength(jsonText, 'utf8'));
    assert.equal(JSON.parse(jsonText).annotations[0].text, '=bad');

    const headJsonRes = await fetch(`${origin}/api/pdf-workbench/documents/${docId}/annotations.json?kind=text`, { method: 'HEAD' });
    assert.equal(headJsonRes.status, 200);
    assert.equal(headJsonRes.headers.get('content-length'), jsonRes.headers.get('content-length'));
    assert.equal(await headJsonRes.text(), '');

    denied.add('document.export');
    assert.equal((await fetch(`${origin}/api/pdf-workbench/documents/${docId}/annotations.csv`)).status, 403);
    assert.equal((await fetch(`${origin}/api/pdf-workbench/documents/${docId}/annotations.json`)).status, 403);
    denied.add('document.read');
    assert.equal((await fetch(`${origin}/api/pdf-workbench/documents/${docId}/search?q=hello`)).status, 403);
    assert.equal((await fetch(`${origin}/api/pdf-workbench/documents/${docId}/annotations/summary`)).status, 403);
  } finally {
    server.closeAllConnections();
    server.close();
  }
});
