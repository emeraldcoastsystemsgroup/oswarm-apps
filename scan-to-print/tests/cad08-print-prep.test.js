'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const test = require('node:test');

const { startFixture, json, photo } = require('./routes-core.fixture.js');

function loadPrintPrepHelpers() {
  const orig = Module._load;
  const prepPath = require.resolve('../routes/print-prep.js');
  const exchPath = require.resolve('../routes/exchange-routes.js');
  Module._load = function stubDeps(request, parent, isMain) {
    if (request === 'express') return { Router: () => ({ get() {}, post() {}, use() {} }) };
    if (request === '@/shared/logger') return { createChildLogger: () => ({ info() {}, warn() {}, error() {}, debug() {} }) };
    return orig.call(this, request, parent, isMain);
  };
  try {
    return require(prepPath);
  } finally {
    Module._load = orig;
    delete require.cache[prepPath];
    delete require.cache[exchPath];
  }
}

async function buildBoxJob(fixture, title = 'CAD08 Box', resolution = 48) {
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
  return { id, job: rec.body.job };
}

test('pure CAD-08 helpers: profile validation, deterministic sliceBindingTag, and stale check', () => {
  const { parsePrintProfile, computeSliceBinding, checkPrintBindingMatch } = loadPrintPrepHelpers();
  const pla = parsePrintProfile({ material: 'pla' });
  const petg = parsePrintProfile({ material: 'petg', infillPct: 35, wallLoops: 4 });
  assert.equal(pla.nozzleTempC, 210);
  assert.equal(petg.nozzleTempC, 240);
  assert.equal(petg.infillPct, 35);
  assert.throws(() => parsePrintProfile({ material: 'unobtanium' }), RangeError);
  assert.throws(() => parsePrintProfile({ nozzleMm: 0.4, layerHeightMm: 0.5 }), RangeError);
  assert.throws(() => parsePrintProfile({ nozzleTempC: 999 }), RangeError);

  const jobA = { job_id: '11111111-1111-4111-8111-111111111111', updated_at: '2026-12-19T00:00:00Z', settings: { resolution: 48 }, report: { sizeMm: { x: 60, y: 40, z: 30 }, boundsMm: { x: 60, y: 40, z: 30 } } };
  const bindPla = computeSliceBinding(jobA, pla);
  const bindPetg = computeSliceBinding(jobA, petg);
  assert.equal(bindPla.geometryRevisionTag, bindPetg.geometryRevisionTag);
  assert.notEqual(bindPla.profileHash, bindPetg.profileHash);
  assert.notEqual(bindPla.sliceBindingTag, bindPetg.sliceBindingTag);

  assert.equal(checkPrintBindingMatch(jobA, petg, { expectedSliceBinding: bindPetg.sliceBindingTag }).ok, true);
  const stale = checkPrintBindingMatch(jobA, petg, { expectedSliceBinding: bindPla.sliceBindingTag });
  assert.equal(stale.ok, false);
  assert.equal(stale.status, 409);
  assert.equal(stale.body.error, 'print_binding_stale');
});

test('CAD-08 HTTP: GET/PUT /print-prep binds geometry+profile, detects stale G-code, refuses stale print 409 with zero upload, and binds fresh confirmed print', async (t) => {
  const fixture = await startFixture();
  t.after(() => fixture.close());
  fixture.env.SCAN_TO_PRINT_SLICER_CMD = 'fake-slicer --export {input} {output}';

  const built = await buildBoxJob(fixture, 'CAD08 Bracket', 48);
  const reg = await fixture.call('/printers', json('POST', { label: 'Bench Octo', kind: 'octoprint', baseUrl: 'http://192.168.1.55', apiKey: 'secret-octo-key' }));
  assert.equal(reg.status, 201);
  const printerId = reg.body.printer.printer_id;
  const uploadCount = () => fixture.fetchCalls.filter((c) => String(c.url).includes('/api/files/local') && c.init?.method === 'POST').length;

  // 1. Default GET /print-prep returns PLA profile + deterministic binding + slicer ready
  const prep1 = await fixture.call(`/jobs/${built.id}/print-prep`);
  assert.equal(prep1.status, 200);
  assert.equal(prep1.body.profile.material, 'pla');
  assert.equal(prep1.body.slicer.configured, true);
  assert.equal(prep1.body.confirmationRequired, true);
  assert.equal(prep1.body.gcode.present, false);
  const plaBinding = prep1.body.binding.sliceBindingTag;

  // 2. Confirmed print slices and binds G-code to PLA binding tag
  const print1 = await fixture.call(`/jobs/${built.id}/print`, json('POST', {
    printerId, fileKind: 'gcode', confirm: true, expectedSliceBinding: plaBinding,
  }));
  assert.equal(print1.status, 201);
  assert.equal(fixture.execCalls.length, 1);
  assert.equal(uploadCount(), 1);
  assert.equal(print1.body.binding.sliceBindingTag, plaBinding);

  // Check G-code now matches current binding
  const prepAfterPrint = await fixture.call(`/jobs/${built.id}/print-prep`);
  assert.equal(prepAfterPrint.body.gcode.present, true);
  assert.equal(prepAfterPrint.body.gcode.matchesCurrent, true);
  assert.equal(prepAfterPrint.body.gcode.stale, false);

  // 3. Changing profile to PETG invalidates binding and marks stored G-code stale
  const prepPetg = await fixture.call(`/jobs/${built.id}/print-prep`, json('PUT', {
    material: 'petg', infillPct: 30, wallLoops: 3, nozzleTempC: 245, bedTempC: 85, supports: true,
  }));
  assert.equal(prepPetg.status, 200);
  assert.equal(prepPetg.body.profile.material, 'petg');
  assert.equal(prepPetg.body.gcode.stale, true, 'existing PLA G-code is now flagged stale');
  const petgBinding = prepPetg.body.binding.sliceBindingTag;
  assert.notEqual(petgBinding, plaBinding);

  // 4. Printing with old PLA binding tag is refused 409 print_binding_stale with ZERO upload
  const stalePrint = await fixture.call(`/jobs/${built.id}/print`, json('POST', {
    printerId, fileKind: 'gcode', confirm: true, expectedSliceBinding: plaBinding,
  }));
  assert.equal(stalePrint.status, 409);
  assert.equal(stalePrint.body.error, 'print_binding_stale');
  assert.equal(uploadCount(), 1, 'no upload happened on stale binding refusal');

  // 5. Printing with new PETG binding tag re-slices fresh G-code (never reusing stale PLA G-code)
  const print2 = await fixture.call(`/jobs/${built.id}/print`, json('POST', {
    printerId, fileKind: 'gcode', confirm: true, expectedSliceBinding: petgBinding,
  }));
  assert.equal(print2.status, 201);
  assert.equal(fixture.execCalls.length, 2, 'stale PLA G-code was not reused; re-sliced for PETG');
  assert.equal(uploadCount(), 2);
  assert.equal(print2.body.binding.sliceBindingTag, petgBinding);

  // 6. Foreign owner gets 404 on print-prep
  fixture.control.sub = 'bob';
  assert.equal((await fixture.call(`/jobs/${built.id}/print-prep`)).status, 404);
  assert.equal((await fixture.call(`/jobs/${built.id}/print-prep`, json('PUT', { material: 'abs' }))).status, 404);
});
