/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Verify manifest schemas, authorization bindings, and fail-closed HTTP guards for pdf-read-page-text, pdf-start-ocr, and pdf-read-ocr-text without SQL or engine doubles.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { requireRuntime } from './fixtures/runtime.mjs';

const require = requireRuntime;
const yaml = require('js-yaml');
const express = require('express');
const { createPdfRoutes } = await import('../routes/application.mjs');

const PKG_DIR = resolve(import.meta.dirname, '..');

async function withGuardedServer(run) {
  const state = { active: true, denied: new Set() };
  const ctx = {
    appPackageDir: PKG_DIR,
    pool: { connect: () => { throw new Error('unexpected SQL access'); } },
    intent: () => { throw new Error('unexpected engine access'); },
    authorization: {
      currentActor: () => ({ issuer: 'fixture', sub: 'alice', isActive: state.active }),
      authorize: async ({ permission }) => ({ allowed: state.active && !state.denied.has(permission) }),
      registerResource: () => {},
    },
  };
  const app = express();
  app.use('/api/pdf-workbench', createPdfRoutes(ctx));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const url = `http://127.0.0.1:${server.address().port}/api/pdf-workbench`;
  try {
    await run(url, state);
  } finally {
    await new Promise((r) => server.close(r));
  }
}

test('manifest and authorization.yaml bind pdf-read-page-text, pdf-start-ocr, and pdf-read-ocr-text fail-closed', () => {
  const manifest = yaml.load(fs.readFileSync(resolve(PKG_DIR, 'oshal-app.yaml'), 'utf8'));
  const auth = yaml.load(fs.readFileSync(resolve(PKG_DIR, 'authorization.yaml'), 'utf8'));
  const tools = new Map(manifest.tools.map((t) => [t.name, t]));
  const toolBindings = new Map(auth.bindings.tools.map((b) => [b.id, b.allOf]));
  const httpBindings = new Map(auth.bindings.http.map((b) => [`${b.method} ${b.path}`, b.allOf]));

  const readText = tools.get('pdf-read-page-text');
  assert.equal(readText?.executor.apiEndpoint, 'GET /api/pdf-workbench/documents/{input.id}/text/{input.page}/{input.offset}?revision={input.revision}');
  assert.equal(readText.requiresApproval, false);
  assert.equal(readText.defaultAuthMode, 'auto');
  assert.deepEqual(toolBindings.get('pdf-read-page-text'), ['document.view', 'document.read']);
  assert.deepEqual(httpBindings.get('GET /documents/:document/text/:page/:offset'), ['document.view', 'document.read']);

  const startOcr = tools.get('pdf-start-ocr');
  assert.equal(startOcr?.executor.apiEndpoint, 'POST /api/pdf-workbench/documents/{input.id}/ocr');
  assert.equal(startOcr.requiresApproval, true);
  assert.equal(startOcr.defaultAuthMode, 'ask');
  assert.equal(startOcr.inputSchema.properties.language.const, 'eng');
  assert.deepEqual(toolBindings.get('pdf-start-ocr'), ['document.view', 'document.read', 'document.ocr']);
  assert.deepEqual(httpBindings.get('POST /documents/:document/ocr'), ['document.view', 'document.read', 'document.ocr']);

  const readOcr = tools.get('pdf-read-ocr-text');
  assert.equal(readOcr?.executor.apiEndpoint, 'GET /api/pdf-workbench/jobs/{input.id}/ocr/{input.page}/{input.offset}');
  assert.equal(readOcr.requiresApproval, false);
  assert.equal(readOcr.defaultAuthMode, 'auto');
  assert.deepEqual(toolBindings.get('pdf-read-ocr-text'), ['document.view', 'document.read', 'document.ocr']);
  assert.deepEqual(httpBindings.get('GET /jobs/:job/ocr/:page/:offset'), ['document.view', 'document.read', 'document.ocr']);
});

test('GET /documents/:document/text/:page/:offset refuses scope spoof, invalid selectors, denied read, and inactive callers', async () => {
  await withGuardedServer(async (url, state) => {
    const docId = randomUUID();
    const scopeSpoof = await fetch(`${url}/documents/${docId}/text/0/0?revision=1&owner=bob`);
    assert.equal(scopeSpoof.status, 400);
    assert.equal((await scopeSpoof.json()).error, 'pdf_personal_scope_only');

    const badRev = await fetch(`${url}/documents/${docId}/text/0/0?revision=0`);
    assert.equal(badRev.status, 400);
    assert.equal((await badRev.json()).error, 'pdf_invalid_revision');

    const badDoc = await fetch(`${url}/documents/not-a-uuid/text/0/0?revision=1`);
    assert.equal(badDoc.status, 400);
    assert.equal((await badDoc.json()).error, 'pdf_invalid_id');

    state.denied.add('document.read');
    assert.equal((await fetch(`${url}/documents/${docId}/text/0/0?revision=1`)).status, 403);
    state.denied.clear();

    state.active = false;
    assert.equal((await fetch(`${url}/documents/${docId}/text/0/0?revision=1`)).status, 401);
  });
});

test('POST /documents/:document/ocr and GET /jobs/:job/ocr/:page/:offset refuse malformed inputs, denied ocr, and inactive callers', async () => {
  await withGuardedServer(async (url, state) => {
    const docId = randomUUID();
    const jobId = randomUUID();
    const pageId = randomUUID();
    const postOcr = (body) => fetch(`${url}/documents/${docId}/ocr`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    const mismatch = await postOcr({ id: randomUUID(), revision: 1, pageIds: [pageId], language: 'eng', requestKey: randomUUID() });
    assert.equal(mismatch.status, 400);
    assert.equal((await mismatch.json()).error, 'pdf_path_body_mismatch');

    const badLang = await postOcr({ revision: 1, pageIds: [pageId], language: 'fra', requestKey: randomUUID() });
    assert.equal(badLang.status, 400);
    assert.equal((await badLang.json()).error, 'pdf_ocr_selection_invalid');

    const dupPages = await postOcr({ revision: 1, pageIds: [pageId, pageId], language: 'eng', requestKey: randomUUID() });
    assert.equal(dupPages.status, 400);
    assert.equal((await dupPages.json()).error, 'pdf_ocr_selection_invalid');

    const ocrSpoof = await fetch(`${url}/jobs/${jobId}/ocr/0/0`, { headers: { 'x-tenant-id': 'other' } });
    assert.equal(ocrSpoof.status, 400);
    assert.equal((await ocrSpoof.json()).error, 'pdf_personal_scope_only');

    state.denied.add('document.ocr');
    assert.equal((await postOcr({ revision: 1, pageIds: [pageId], language: 'eng', requestKey: randomUUID() })).status, 403);
    assert.equal((await fetch(`${url}/jobs/${jobId}/ocr/0/0`)).status, 403);
    state.denied.clear();

    state.active = false;
    assert.equal((await postOcr({ revision: 1, pageIds: [pageId], language: 'eng', requestKey: randomUUID() })).status, 401);
    assert.equal((await fetch(`${url}/jobs/${jobId}/ocr/0/0`)).status, 401);
  });
});
