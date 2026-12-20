'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  createDevWorkspaceIndexRoutes,
  documentsToCsv,
  filterDocuments,
  searchIndex,
} = require('../routes/dev-workspace');

const SILENT = { debug() {}, info() {}, warn() {}, error() {} };
const ADMIN = { sub: 'admin-1', issuer: 'https://identity.example.test', isActive: true };
const MEMBER = { sub: 'member-1', issuer: 'https://identity.example.test', isActive: true };

function sampleIndex() {
  return {
    collection: 'dev-workspace-local',
    generated_at: '2026-12-19T12:00:00.000Z',
    counts: { documents: 3, chunks: 4, skipped: 0 },
    documents: [
      {
        doc_id: 'doc-adr-077',
        path: 'docs/adr/077-self-developing-platform.md',
        title: '=HYPERLINK("https://evil.example","ADR-077 Platform")',
        source: 'checkout',
        chunks: [{ id: 'c1', text: 'ADR-077 defines the super-admin double gate for the developer console.' }],
      },
      {
        doc_id: 'doc-runbook-1',
        path: 'docs/runbooks/deploy-parity.md',
        title: '+CMD|Deploy parity runbook',
        source: 'checkout',
        chunks: [
          { id: 'c2', text: 'Check parity before promoting.' },
          { id: 'c3', text: 'Verify native catalog hashes.' },
        ],
      },
      {
        doc_id: 'doc-note-1',
        path: 'local-notes/handover.md',
        title: '@SUM(A1) Tonight handover',
        source: 'local-notes',
        chunks: [{ id: 'c4', text: 'Tonight handover notes for ADR-077 verification.' }],
      },
    ],
  };
}

function invoke(handler, method, url, headers = {}, body = null) {
  const hdrs = new Map();
  let ended = false;
  let sentBody = '';
  let jsonBody = null;
  const req = {
    method,
    url,
    protocol: 'http',
    body,
    get: (name) => headers[String(name).toLowerCase()],
  };
  const res = {
    statusCode: 200,
    setHeader(name, value) { hdrs.set(String(name).toLowerCase(), String(value)); return this; },
    status(code) { this.statusCode = code; return this; },
    type(ct) { hdrs.set('content-type', String(ct)); return this; },
    json(obj) { jsonBody = obj; ended = true; return this; },
    send(payload) { sentBody = String(payload ?? ''); ended = true; return this; },
    end(payload) { if (payload !== undefined) sentBody = String(payload); ended = true; return this; },
  };
  handler(req, res, () => { res.statusCode = 404; });
  return { status: res.statusCode, headers: hdrs, json: jsonBody, text: sentBody, ended };
}

function withTempIndex(fn) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dwi-export-'));
  const file = path.join(tmp, 'index.json');
  fs.writeFileSync(file, JSON.stringify(sampleIndex()));
  const prevPath = process.env.OSHAL_DEV_WORKSPACE_INDEX_PATH;
  const prevEnabled = process.env.OSHAL_DEV_WORKSPACE_INDEX_ENABLED;
  process.env.OSHAL_DEV_WORKSPACE_INDEX_PATH = file;
  process.env.OSHAL_DEV_WORKSPACE_INDEX_ENABLED = 'true';
  try {
    return fn(file);
  } finally {
    if (prevPath === undefined) delete process.env.OSHAL_DEV_WORKSPACE_INDEX_PATH;
    else process.env.OSHAL_DEV_WORKSPACE_INDEX_PATH = prevPath;
    if (prevEnabled === undefined) delete process.env.OSHAL_DEV_WORKSPACE_INDEX_ENABLED;
    else process.env.OSHAL_DEV_WORKSPACE_INDEX_ENABLED = prevEnabled;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

test('pure helpers filter documents by source/query, neutralize CSV formulas, and scope search by source', () => {
  const idx = sampleIndex();
  const notesOnly = filterDocuments(idx, { source: 'local-notes', q: '' });
  assert.equal(notesOnly.matched, 1);
  assert.equal(notesOnly.documents[0].doc_id, 'doc-note-1');
  assert.equal(notesOnly.documents[0].chunkCount, 1);
  assert.equal(notesOnly.documents[0].chunks, undefined, 'catalog omits raw chunks');

  const csv = documentsToCsv(filterDocuments(idx, { source: 'all', q: '' }).documents);
  assert.match(csv, /^doc_id,path,title,source,chunk_count\r\n/);
  assert.ok(csv.includes("'=HYPERLINK("), 'leading = neutralized');
  assert.ok(csv.includes("'+CMD|Deploy parity runbook"), 'leading + neutralized');
  assert.ok(csv.includes("'@SUM(A1) Tonight handover"), 'leading @ neutralized');

  assert.deepEqual(searchIndex(idx, 'ADR-077', 5, 'local-notes').map((r) => r.doc_id), ['doc-note-1']);
  assert.deepEqual(searchIndex(idx, 'ADR-077', 5, 'checkout').map((r) => r.doc_id), ['doc-adr-077']);
});

test('GET /documents and GET/HEAD /export enforce auth, super-admin, dev-mode, validation, and no-store attachments', () => {
  withTempIndex(() => {
    let current = null;
    const handler = createDevWorkspaceIndexRoutes({
      appPackageDir: path.resolve(__dirname, '..'),
      authorization: { currentActor: () => current },
      devWorkspaceLogger: SILENT,
      devWorkspaceGates: { devConsoleEnabled: () => true, isSuperAdminSub: (sub) => sub === ADMIN.sub },
    });

    for (const [method, url] of [['GET', '/documents'], ['GET', '/export?format=csv'], ['HEAD', '/export?format=csv']]) {
      const r = invoke(handler, method, url);
      assert.equal(r.status, 401, `${method} ${url} requires signed-in actor`);
      assert.equal(r.headers.get('cache-control'), 'no-store');
    }

    current = MEMBER;
    const nonAdmin = invoke(handler, 'GET', '/export?format=csv');
    assert.equal(nonAdmin.status, 403);
    assert.equal(nonAdmin.json.reason, 'super_admin_required');

    current = ADMIN;
    const offRes = invoke(handler, 'GET', '/documents');
    assert.equal(offRes.status, 403);
    assert.equal(offRes.json.reason, 'dev_mode_off');
    const offHead = invoke(handler, 'HEAD', '/export?format=csv');
    assert.equal(offHead.status, 403);
    assert.equal(offHead.text, '');

    const onRes = invoke(handler, 'POST', '/dev-mode', {
      origin: 'http://localhost', host: 'localhost', 'sec-fetch-site': 'same-origin', 'x-oshal-dev-workspace': '1',
    });
    assert.equal(onRes.status, 200);

    assert.equal(invoke(handler, 'GET', '/documents?source=bogus').status, 400);
    assert.equal(invoke(handler, 'GET', '/export?format=xml').status, 400);
    assert.equal(invoke(handler, 'GET', '/query?q=ADR-077&source=bogus').status, 400);

    const docs = invoke(handler, 'GET', '/documents?source=checkout');
    assert.equal(docs.status, 200);
    assert.equal(docs.headers.get('cache-control'), 'no-store');
    assert.equal(docs.json.total, 3);
    assert.equal(docs.json.matched, 2);
    assert.deepEqual(docs.json.documents.map((d) => d.doc_id), ['doc-adr-077', 'doc-runbook-1']);

    const headCsv = invoke(handler, 'HEAD', '/export?format=csv&source=checkout');
    assert.equal(headCsv.status, 200);
    assert.equal(headCsv.headers.get('cache-control'), 'no-store');
    assert.equal(headCsv.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(headCsv.headers.get('content-disposition'), 'attachment; filename="dev-workspace-index.csv"');
    assert.ok(Number(headCsv.headers.get('content-length')) > 40);
    assert.equal(headCsv.text, '');

    const csvRes = invoke(handler, 'GET', '/export?format=csv&source=local-notes');
    assert.equal(csvRes.status, 200);
    assert.ok(csvRes.text.includes('doc-note-1') && csvRes.text.includes("'@SUM(A1) Tonight handover"));
    assert.ok(!csvRes.text.includes('doc-adr-077'));

    const jsonRes = invoke(handler, 'GET', '/export?format=json&q=deploy');
    assert.equal(jsonRes.status, 200);
    assert.equal(jsonRes.headers.get('content-disposition'), 'attachment; filename="dev-workspace-index.json"');
    const parsed = JSON.parse(jsonRes.text);
    assert.equal(parsed.matched, 1);
    assert.equal(parsed.documents[0].doc_id, 'doc-runbook-1');
    assert.equal(parsed.documents[0].chunks, undefined);
  });
});
