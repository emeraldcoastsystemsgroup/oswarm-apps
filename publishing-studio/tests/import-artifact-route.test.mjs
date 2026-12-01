/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Add behaviour tests for the publishing-import-artifact tool and mounted POST /api/publishing-studio/assets/import-artifact route over disposable forced-RLS PostgreSQL: chunked PNG import and byte-exact readback, idempotent requestKey replay, cross-owner 404 isolation, permission 403/401 refusals, and invalid ref, unsupported MIME, and source-changed 400/409 refusals.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { requireRuntime } from './fixtures/runtime.mjs';
import { brochureImage } from './fixtures/brochure.mjs';
import { digest } from '../routes/model.mjs';

const { createPublishingRoutes } = await import('../routes/application.mjs');
const express = requireRuntime('express');

async function startMounted(f, artifactHandler) {
  const ctx = {
    ...f.ctx,
    intent: (name, input) => (name === 'artifact.exchange' ? artifactHandler(input) : f.ctx.intent(name, input)),
  };
  const app = express();
  app.use((req, _res, next) => f.as(req.headers['x-test-owner'] ?? 'alice', next));
  app.use('/api/publishing-studio', createPublishingRoutes(ctx));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  return {
    url: `http://127.0.0.1:${server.address().port}/api/publishing-studio`,
    close: () => new Promise((r) => server.close(r)),
  };
}

function makeArtifactPort(artifacts) {
  let metaReads = 0;
  return async (input) => {
    const entry = artifacts.get(input.ref);
    if (!entry) throw new Error('artifact_not_found');
    if (input.op === 'metadata') {
      metaReads += 1;
      const hash = entry.driftOnSecondRead && metaReads >= 2 ? '0'.repeat(64) : entry.sha256;
      return { ref: input.ref, type: entry.mime, size: entry.bytes.length, sha256: hash };
    }
    if (input.op === 'chunk') {
      const end = Math.min(entry.bytes.length, input.offset + 4096);
      return {
        ref: input.ref,
        offset: input.offset,
        size: entry.bytes.length,
        dataBase64: entry.bytes.subarray(input.offset, end).toString('base64'),
        done: end >= entry.bytes.length,
      };
    }
    throw new Error('unsupported_artifact_op');
  };
}

test('manifest declares publishing-import-artifact backed by POST /api/publishing-studio/assets/import-artifact', () => {
  const manifest = readFileSync(resolve(import.meta.dirname, '..', 'oshal-app.yaml'), 'utf8');
  assert.match(manifest, /name:\s*publishing-import-artifact\b/);
  assert.match(manifest, /apiEndpoint:\s*["']?POST \/api\/publishing-studio\/assets\/import-artifact\b/);
});

test('POST /assets/import-artifact imports chunked PNG into forced-RLS SQL and enforces ownership, permissions, and source integrity', { timeout: 120000 }, async () => {
  const { fixture } = await import('./fixtures/fixture.mjs');
  const f = await fixture();
  const png = brochureImage();
  const validRef = `art_${'a'.repeat(64)}`;
  const pdfRef = `art_${'b'.repeat(64)}`;
  const driftRef = `art_${'c'.repeat(64)}`;
  const artifacts = new Map([
    [validRef, { mime: 'image/png', bytes: png, sha256: digest(png) }],
    [pdfRef, { mime: 'application/pdf', bytes: Buffer.from('%PDF-1.4\n'), sha256: digest(Buffer.from('%PDF-1.4\n')) }],
    [driftRef, { mime: 'image/png', bytes: png, sha256: digest(png), driftOnSecondRead: true }],
  ]);
  const app = await startMounted(f, makeArtifactPort(artifacts));
  const postImport = (body, owner = 'alice') => fetch(`${app.url}/assets/import-artifact`, {
    method: 'POST',
    headers: { 'x-test-owner': owner, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  try {
    const key = randomUUID();
    const ok = await postImport({ ref: validRef, title: 'Imported Brochure Art', requestKey: key });
    const okJson = await ok.json();
    assert.equal(ok.status, 201, JSON.stringify(okJson));
    assert.equal(okJson.asset.sha256, digest(png));

    const replay = await postImport({ ref: validRef, title: 'Imported Brochure Art', requestKey: key });
    assert.equal(replay.status, 201);
    assert.equal((await replay.json()).asset.id, okJson.asset.id);

    const content = await fetch(`${app.url}/assets/${okJson.asset.id}/content`, { headers: { 'x-test-owner': 'alice' } });
    assert.equal(content.status, 200);
    assert.deepEqual(Buffer.from(await content.arrayBuffer()), png);

    const bobRead = await fetch(`${app.url}/assets/${okJson.asset.id}/content`, { headers: { 'x-test-owner': 'bob' } });
    assert.equal(bobRead.status, 404);

    assert.equal((await postImport({ ref: 'bad-ref', title: 'Bad', requestKey: randomUUID() })).status, 400);
    assert.equal((await postImport({ ref: pdfRef, title: 'Not Image', requestKey: randomUUID() })).status, 400);
    assert.equal((await postImport({ ref: validRef, title: 'Extra', requestKey: randomUUID(), tenant: 'other' })).status, 400);
    assert.equal((await postImport({ ref: driftRef, title: 'Drifted', requestKey: randomUUID() })).status, 409);

    const aliceState = f.states.get('alice');
    aliceState.denied.add('asset.import');
    assert.equal((await postImport({ ref: validRef, title: 'Denied', requestKey: randomUUID() })).status, 403);
    aliceState.denied.delete('asset.import');
    aliceState.active = false;
    assert.equal((await postImport({ ref: validRef, title: 'Inactive', requestKey: randomUUID() })).status, 401);
  } finally {
    await app.close();
    await f.close();
  }
});
