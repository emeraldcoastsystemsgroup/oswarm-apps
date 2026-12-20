'use strict';

const assert = require('node:assert/strict');
const Module = require('node:module');
const test = require('node:test');

const { startFixture, json, photo } = require('./routes-core.fixture.js');

function loadExchangeHelpers() {
  const orig = Module._load;
  const resolved = require.resolve('../routes/exchange-routes.js');
  Module._load = function stubExpress(request, parent, isMain) {
    if (request === 'express') return { Router: () => ({ get() {}, post() {}, use() {} }) };
    if (request === '@/shared/logger') return { createChildLogger: () => ({ info() {}, warn() {}, error() {}, debug() {} }) };
    return orig.call(this, request, parent, isMain);
  };
  try {
    return require(resolved);
  } finally {
    Module._load = orig;
    delete require.cache[resolved];
  }
}

const { artifactProvenance, artifactRevisionTag, checkArtifactHandoffGuards } = loadExchangeHelpers();

async function buildBoxJob(fixture, title = 'CAD01 Box', resolution = 48) {
  const created = await fixture.call('/jobs', json('POST', { title }));
  assert.equal(created.status, 201);
  const id = created.body.job.job_id;
  const up = await fixture.uploadPhotos(id, [
    ['front.png', await photo(60, 30)],
    ['right.png', await photo(40, 30)],
    ['top.png', await photo(60, 40)],
  ]);
  assert.equal(up.status, 201);
  for (const [i, view] of ['front', 'right', 'top'].entries()) {
    assert.equal((await fixture.call(`/jobs/${id}/images/${up.body.images[i].image_id}`, json('PATCH', { view }))).status, 200);
  }
  assert.equal((await fixture.call(`/jobs/${id}`, json('PATCH', { knownDimensions: [{ axis: 'x', mm: 60 }] }))).status, 200);
  const rec = await fixture.call(`/jobs/${id}/reconstruct`, json('POST', { resolution, smoothIterations: 0 }));
  assert.equal(rec.status, 200);
  return { id, job: rec.body.job, report: rec.body.report };
}

test('pure helpers: artifactRevisionTag, artifactProvenance, and checkArtifactHandoffGuards enforce changed/expired/malformed rules', () => {
  const job = {
    job_id: '11111111-1111-4111-8111-111111111111',
    updated_at: '2026-12-19T10:00:00.000Z',
    source_kind: 'photos',
    settings: { resolution: 64 },
    report: {
      lane: 'photos',
      sizeMm: { x: 60, y: 40, z: 30 },
      boundsMm: { x: 60.2, y: 40.1, z: 30.0 },
      dimensionSources: { x: 'ruler', y: 'derived', z: 'derived' },
      reconciliation: { requiresReview: false, nominalMm: { x: 60, y: 40, z: 30 }, actualMeshMm: { x: 60.2, y: 40.1, z: 30.0 } },
      printable: true,
      warnings: [],
    },
  };
  const rev = artifactRevisionTag(job);
  assert.match(rev, /^[0-9a-f]{16}$/);
  const prov = artifactProvenance(job);
  assert.equal(prov.units, 'mm');
  assert.equal(prov.revisionTag, rev);
  assert.equal(prov.manufacturingAccuracyClaimed, false);
  assert.deepEqual(prov.nominalMm, { x: 60, y: 40, z: 30 });
  assert.deepEqual(prov.actualMeshMm, { x: 60.2, y: 40.1, z: 30.0 });

  assert.equal(checkArtifactHandoffGuards(job, { rev }, 1_700_000_000_000).ok, true);
  const changed = checkArtifactHandoffGuards(job, { rev: 'aaaaaaaaaaaaaaaa' }, 1_700_000_000_000);
  assert.equal(changed.ok, false);
  assert.equal(changed.status, 409);
  assert.equal(changed.body.error, 'artifact_revision_changed');

  const expired = checkArtifactHandoffGuards(job, { rev, expiresAt: '1699999999000' }, 1_700_000_000_000);
  assert.equal(expired.ok, false);
  assert.equal(expired.status, 410);
  assert.equal(expired.body.error, 'artifact_handoff_expired');

  const badExp = checkArtifactHandoffGuards(job, { expiresAt: 'not-a-date' }, 1_700_000_000_000);
  assert.equal(badExp.ok, false);
  assert.equal(badExp.status, 400);
  assert.equal(badExp.body.error, 'invalid_expiry');
});

test('CAD-01 HTTP: GET /artifacts lists current STL/OBJ/SVG/report with mm provenance and refuses changed, unauthenticated, foreign, and expired reads', async (t) => {
  const fixture = await startFixture();
  t.after(() => fixture.close());

  // Draft job with no reconstruction must not appear in GET /artifacts.
  const draft = await fixture.call('/jobs', json('POST', { title: 'Unbuilt Draft' }));
  assert.equal(draft.status, 201);

  const built = await buildBoxJob(fixture, 'Measured Bracket', 48);
  const listed = await fixture.call('/artifacts');
  assert.equal(listed.status, 200);
  assert.equal(listed.body.items.length, 4, 'STL, SVG, OBJ, and JSON report appear for current built job only');
  assert.deepEqual(listed.body.items.map((it) => it.type).sort(), ['application/json', 'image/svg+xml', 'model/obj', 'model/stl']);
  const stlItem = listed.body.items.find((it) => it.type === 'model/stl');
  assert.ok(stlItem);
  assert.equal(stlItem.provenance.units, 'mm');
  assert.equal(stlItem.provenance.jobId, built.id);
  assert.equal(stlItem.provenance.manufacturingAccuracyClaimed, false);
  assert.match(stlItem.source, new RegExp(`\\?rev=${stlItem.provenance.revisionTag}$`));
  const firstRev = stlItem.provenance.revisionTag;

  // 1. Valid current-revision fetch returns 200 with provenance headers.
  const okUrl = `/jobs/${built.id}/artifacts/stl?rev=${firstRev}&expiresAt=${Date.now() + 60_000}`;
  const okRes = await fetch(`${fixture.base}${okUrl}`);
  assert.equal(okRes.status, 200);
  assert.equal(okRes.headers.get('x-oshal-units'), 'mm');
  assert.equal(okRes.headers.get('x-oshal-revision'), firstRev);
  assert.equal(okRes.headers.get('x-oshal-manufacturing-accuracy-claimed'), 'false');

  // 2. Expired handoff returns 410 artifact_handoff_expired.
  const expRes = await fixture.call(`/jobs/${built.id}/artifacts/stl?rev=${firstRev}&expiresAt=${Date.now() - 10_000}`);
  assert.equal(expRes.status, 410);
  assert.equal(expRes.body.error, 'artifact_handoff_expired');

  // 3. Foreign owner gets 404 (and empty picker listing).
  fixture.control.sub = 'bob';
  assert.equal((await fixture.call('/artifacts')).body.items.length, 0);
  assert.equal((await fixture.call(`/jobs/${built.id}/artifacts/stl?rev=${firstRev}`)).status, 404);

  // 4. Unauthenticated / revoked caller gets 401.
  fixture.control.sub = null;
  assert.equal((await fixture.call('/artifacts')).status, 401);
  assert.equal((await fixture.call(`/jobs/${built.id}/artifacts/stl?rev=${firstRev}`)).status, 401);

  // 5. Rebuilding the scan changes revisionTag; old ?rev= is refused 409 artifact_revision_changed.
  fixture.control.sub = 'alice';
  const rebuilt = await fixture.call(`/jobs/${built.id}/reconstruct`, json('POST', { resolution: 64, smoothIterations: 1 }));
  assert.equal(rebuilt.status, 200);
  const changedRes = await fixture.call(`/jobs/${built.id}/artifacts/stl?rev=${firstRev}`);
  assert.equal(changedRes.status, 409);
  assert.equal(changedRes.body.error, 'artifact_revision_changed');
  assert.equal(changedRes.body.expectedRevision, firstRev);
  assert.notEqual(changedRes.body.currentRevision, firstRev);

  const freshRes = await fixture.call(`/jobs/${built.id}/artifacts/report?rev=${changedRes.body.currentRevision}`);
  assert.equal(freshRes.status, 200);
});
