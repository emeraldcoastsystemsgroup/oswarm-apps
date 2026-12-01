/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | End-to-end HTTP, forced-RLS PostgreSQL, Poppler text extraction, and Tesseract OCR route proofs for pdf-read-page-text, pdf-start-ocr, and pdf-read-ocr-text.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';
import { fixture } from './fixtures/fixture.mjs';

const sha = (buf) => createHash('sha256').update(buf).digest('hex');

async function apiJson(f, route, { method = 'GET', body, owner = 'alice' } = {}) {
  const headers = { 'x-test-owner': owner, ...(body ? { 'Content-Type': 'application/json' } : {}) };
  const res = await fetch(`${f.url}/api/pdf-workbench${route}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, headers: res.headers, data: await res.json() };
}

async function contentSha(f, docId, revision, owner = 'alice') {
  const res = await fetch(`${f.url}/api/pdf-workbench/documents/${docId}/revisions/${revision}/content`, {
    headers: { 'x-test-owner': owner },
  });
  assert.equal(res.status, 200);
  return sha(Buffer.from(await res.arrayBuffer()));
}

async function uploadAndCreate(f, filePath, title, owner = 'alice') {
  const bytes = await readFile(filePath);
  const form = new FormData();
  form.append('file', new Blob([bytes], { type: 'application/pdf' }), 'source.pdf');
  form.append('title', title);
  form.append('requestKey', randomUUID());
  const up = await fetch(`${f.url}/api/pdf-workbench/sources/upload`, {
    method: 'POST',
    headers: { 'x-test-owner': owner },
    body: form,
  });
  assert.equal(up.status, 200);
  const { source } = await up.json();
  const doc = await apiJson(f, '/documents', {
    method: 'POST',
    owner,
    body: { source: source.id, title, requestKey: randomUUID() },
  });
  assert.equal(doc.status, 200);
  return doc.data.document;
}

async function waitForJob(f, jobId, owner = 'alice') {
  for (let i = 0; i < 120; i++) {
    const polled = await apiJson(f, `/jobs/${jobId}`, { owner });
    assert.equal(polled.status, 200);
    if (polled.data.job.state === 'ready') return polled.data.job;
    if (['failed', 'cancelled'].includes(polled.data.job.state)) {
      assert.fail(`job ended unexpectedly: ${JSON.stringify(polled.data.job)}`);
    }
    await pause(75);
  }
  assert.fail(`PDF job ${jobId} timed out`);
}

async function assertOcrReadAndSlice(f, jobId, pageId) {
  const ocrPage = await apiJson(f, `/jobs/${jobId}/ocr/0/0`);
  assert.equal(ocrPage.status, 200);
  assert.equal(ocrPage.headers.get('cache-control'), 'private, no-store');
  assert.equal(ocrPage.data.job, jobId);
  assert.equal(ocrPage.data.pageId, pageId);
  assert.equal(ocrPage.data.language, 'eng');
  assert.equal(ocrPage.data.originalUnchanged, true);
  assert.match(ocrPage.data.text, /FIRST PAGE 1/i);
  assert.equal(ocrPage.data.totalCodeUnits, ocrPage.data.text.length);
  assert.equal(ocrPage.data.nextOffset, null);

  const ocrSlice = await apiJson(f, `/jobs/${jobId}/ocr/0/4`);
  assert.equal(ocrSlice.status, 200);
  assert.equal(ocrSlice.data.offset, 4);
  assert.equal(ocrSlice.data.text, ocrPage.data.text.slice(4));

  assert.equal((await apiJson(f, `/jobs/${jobId}/ocr/1/0`)).status, 404);
  assert.equal((await apiJson(f, `/jobs/${jobId}/ocr/0/9999`)).status, 404);
}

async function assertOcrOwnershipAndRefusals(f, docId, pageId, jobId) {
  const unknownPage = await apiJson(f, `/documents/${docId}/ocr`, {
    method: 'POST',
    body: { revision: 1, pageIds: [randomUUID()], language: 'eng', requestKey: randomUUID() },
  });
  assert.equal(unknownPage.status, 400);
  assert.equal(unknownPage.data.error, 'pdf_invalid_page_selection');

  const foreignStart = await apiJson(f, `/documents/${docId}/ocr`, {
    method: 'POST',
    owner: 'bob',
    body: { revision: 1, pageIds: [pageId], language: 'eng', requestKey: randomUUID() },
  });
  assert.equal(foreignStart.status, 404);
  assert.equal(foreignStart.data.error, 'pdf_document_unavailable');

  const foreignRead = await apiJson(f, `/jobs/${jobId}/ocr/0/0`, { owner: 'bob' });
  assert.equal(foreignRead.status, 404);
  assert.equal(foreignRead.data.error, 'pdf_job_unavailable');

  f.states.get('alice').add('document.ocr');
  try {
    const deniedStart = await apiJson(f, `/documents/${docId}/ocr`, {
      method: 'POST',
      body: { revision: 1, pageIds: [pageId], language: 'eng', requestKey: randomUUID() },
    });
    assert.equal(deniedStart.status, 403);
    assert.equal(deniedStart.data.error, 'pdf_permission_denied');
    assert.equal((await apiJson(f, `/jobs/${jobId}/ocr/0/0`)).status, 403);
  } finally {
    f.states.get('alice').delete('document.ocr');
  }
  assert.equal((await apiJson(f, `/jobs/${jobId}/ocr/0/0`, { owner: 'mallory' })).status, 401);
}

test('GET /documents/:document/text/:page/:offset reads selectable text and enforces ownership and auth', async (t) => {
  const f = await fixture();
  t.after(() => f.close());

  const doc = await uploadAndCreate(f, join(f.directory, 'first.pdf'), 'Selectable PDF');
  const p0 = await apiJson(f, `/documents/${doc.id}/text/0/0?revision=1`);
  assert.equal(p0.status, 200);
  assert.equal(p0.headers.get('cache-control'), 'private, no-store');
  assert.match(p0.data.text, /FIRST PAGE 1/);
  assert.equal(p0.data.totalCodeUnits, p0.data.text.length);
  assert.equal(p0.data.nextOffset, null);

  const p0Slice = await apiJson(f, `/documents/${doc.id}/text/0/6?revision=1`);
  assert.equal(p0Slice.status, 200);
  assert.equal(p0Slice.data.text, p0.data.text.slice(6));
  assert.match((await apiJson(f, `/documents/${doc.id}/text/1/0?revision=1`)).data.text, /FIRST PAGE 2/);

  assert.equal((await apiJson(f, `/documents/${doc.id}/text/2/0?revision=1`)).data.error, 'pdf_text_unavailable');
  assert.equal((await apiJson(f, `/documents/${doc.id}/text/0/9999?revision=1`)).data.error, 'pdf_text_unavailable');
  assert.equal((await apiJson(f, `/documents/${doc.id}/text/0/0?revision=1`, { owner: 'bob' })).status, 404);

  f.states.get('alice').add('document.read');
  try {
    assert.equal((await apiJson(f, `/documents/${doc.id}/text/0/0?revision=1`)).status, 403);
  } finally {
    f.states.get('alice').delete('document.read');
  }
  assert.equal((await apiJson(f, `/documents/${doc.id}/text/0/0?revision=1`, { owner: 'mallory' })).status, 401);
});

test('POST /documents/:document/ocr and GET /jobs/:job/ocr/:page/:offset run real OCR with idempotency and isolation', async (t) => {
  const f = await fixture();
  t.after(() => f.close());

  const doc = await uploadAndCreate(f, join(f.directory, 'scanned.pdf'), 'Scanned PDF');
  const pageId = doc.model.pages[0].id;
  const beforeSha = await contentSha(f, doc.id, 1);

  assert.equal((await apiJson(f, `/documents/${doc.id}/text/0/0?revision=1`)).data.text, '');

  const requestKey = randomUUID();
  const payload = { id: doc.id, revision: 1, pageIds: [pageId], language: 'eng', requestKey };
  const queued = await apiJson(f, `/documents/${doc.id}/ocr`, { method: 'POST', body: payload });
  assert.equal(queued.status, 202);
  assert.equal(queued.data.created, true);
  assert.equal(queued.data.job.kind, 'ocr');
  const jobId = queued.data.job.id;

  const replayed = await apiJson(f, `/documents/${doc.id}/ocr`, { method: 'POST', body: payload });
  assert.equal(replayed.status, 202);
  assert.equal(replayed.data.replayed, true);
  assert.equal(replayed.data.job.id, jobId);

  const conflict = await apiJson(f, `/documents/${doc.id}/ocr`, {
    method: 'POST',
    body: { id: doc.id, revision: 1, pageIds: [randomUUID()], language: 'eng', requestKey },
  });
  assert.equal(conflict.status, 409);
  assert.equal(conflict.data.error, 'pdf_request_conflict');

  const done = await waitForJob(f, jobId);
  assert.equal(done.state, 'ready');
  await assertOcrReadAndSlice(f, jobId, pageId);
  await assertOcrOwnershipAndRefusals(f, doc.id, pageId, jobId);

  const rev = await apiJson(f, `/documents/${doc.id}/revisions`, {
    method: 'POST',
    body: { baseRevision: 1, operations: [{ op: 'rotate', page: pageId, degrees: 90 }], requestKey: randomUUID() },
  });
  assert.equal(rev.status, 202);
  await waitForJob(f, rev.data.job.id);
  assert.equal((await apiJson(f, `/jobs/${rev.data.job.id}/ocr/0/0`)).data.error, 'pdf_ocr_unavailable');
  assert.equal(await contentSha(f, doc.id, 1), beforeSha);
});
