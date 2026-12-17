/**
 *
 * FRAMEWORK-COUPLED: needs a core checkout for express/multer/sharp. Not part of the store-CI
 * wildcard; run locally: OSHAL_CORE_DIR=<framework checkout> node --test tests/limits.core.test.js
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startFixture } = require('./routes-core.fixture.js');

const MiB = 1024 * 1024;
let fixture;
test.before(async () => { fixture = await startFixture(); });
test.after(async () => fixture.close());

test('/capabilities states the native cap in the native sandbox and the declared ceilings elsewhere', async () => {
  const declared = await fixture.call('/capabilities');
  assert.equal(declared.status, 200);
  assert.equal(declared.body.upload.host, 'declared');
  assert.equal(declared.body.upload.plyBytes, 200 * MiB);
  assert.equal(declared.body.upload.requestBytes, null);

  fixture.env.OSHAL_EGRESS = 'kernel';
  try {
    const native = (await fixture.call('/capabilities')).body.upload;
    assert.equal(native.host, 'native');
    for (const key of ['plyBytes', 'videoBytes', 'imageBytes', 'depthBytes']) assert.equal(native[key], 10 * MiB, key);
    assert.equal(native.requestBytes, 10 * MiB);
    assert.equal(native.declared.plyBytes, 200 * MiB);
    assert.equal(native.imagesPerRequest, 12);
  } finally { delete fixture.env.OSHAL_EGRESS; }
});
