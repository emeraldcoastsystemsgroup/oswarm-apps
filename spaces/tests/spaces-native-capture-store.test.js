/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Verify that Native model imports preserve downloads and stay private across store instances.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Fill the 8 MiB viewer buffer with a valid binary PLY within the converter worker's heap limit.
 */
const assert = require('node:assert/strict');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const test = require('node:test');
const { NativeCaptureStore } = require('../routes/native-capture-store');

const ply = Buffer.from([
  'ply', 'format ascii 1.0', 'element vertex 3',
  'property float x', 'property float y', 'property float z', 'end_header',
  '0 0 0', '1 0 0', '0 2 0', '',
].join('\n'));

async function createStores(t) {
  const root = await mkdtemp(join(tmpdir(), 'spaces-captures-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return {
    root,
    owner: new NativeCaptureStore(root, 'owner'),
    other: new NativeCaptureStore(root, 'another-admitted-person'),
  };
}

test('an imported capture keeps its original bytes and its viewer model inside the owner store', async t => {
  const { root, owner, other } = await createStores(t);
  const captured = await owner.import({
    title: 'QA room', sourceName: 'room.ply', extension: '.ply', bytes: ply,
  });
  assert.equal(captured.status, 'ready');
  assert.equal(captured.gaussianCount, 3);

  const reopened = new NativeCaptureStore(root, 'owner');
  assert.deepEqual(await reopened.list(), [captured]);
  assert.deepEqual(await reopened.bytes(captured.id, true), { bytes: ply, extension: '.ply' });
  const viewer = await reopened.bytes(captured.id, false);
  assert.equal(viewer.extension, '.splat');
  assert.equal(viewer.bytes.length, 96);
  assert.equal(viewer.bytes.readFloatLE(32), 1);
  assert.equal(viewer.bytes.readFloatLE(68), 2);

  const packed = await reopened.import({
    title: 'Packed room', sourceName: 'room.splat', extension: '.splat', bytes: viewer.bytes,
  });
  assert.deepEqual(await reopened.bytes(packed.id, true), viewer);
  assert.deepEqual(await reopened.bytes(packed.id, false), viewer);
  assert.deepEqual(await other.list(), []);
  assert.equal(await other.get(captured.id), null);
  assert.equal(await other.bytes(captured.id, true), null);
  assert.equal(await other.bytes(captured.id, false), null);
  assert.equal(await other.remove(captured.id), false);
  assert.equal(await reopened.remove(captured.id), true);
  assert.equal(await reopened.bytes(captured.id, true), null);
  assert.deepEqual(await reopened.list(), [packed]);
});

test('invalid uploads do not create saved captures', async t => {
  const { owner } = await createStores(t);
  const input = { title: 'Invalid room', sourceName: 'room.ply', extension: '.ply' };
  await assert.rejects(owner.import({ ...input, bytes: Buffer.alloc(0) }), { status: 400 });
  await assert.rejects(owner.import({ ...input, bytes: Buffer.alloc(8 * 1024 * 1024 + 1) }), { status: 413 });
  await assert.rejects(owner.import({ ...input, bytes: Buffer.from('bad PLY') }), { status: 422 });
  await assert.rejects(owner.import({
    ...input, sourceName: 'room.splat', extension: '.splat', bytes: Buffer.alloc(32),
  }), { status: 422 });
  assert.deepEqual(await owner.list(), []);
});

test('a binary room at the viewer limit converts inside the capture worker', async t => {
  const { owner } = await createStores(t);
  const count = 262144;
  const header = Buffer.from([
    'ply', 'format binary_little_endian 1.0', 'comment end_header inside a comment',
    'element vertex ' + count, 'property float x', 'property float y', 'property float z',
    'property uchar red', 'property uchar green', 'property uchar blue', 'end_header', '',
  ].join('\r\n'));
  const records = Buffer.alloc(count * 15);
  for (let i = 0; i < count; i++) {
    const offset = i * 15;
    records.writeFloatLE(i % 512, offset);
    records.writeFloatLE(i >> 9, offset + 4);
    records.writeFloatLE(i % 31, offset + 8);
    records.set([190, 180, 160], offset + 12);
  }
  const captured = await owner.import({
    title: 'Binary room', sourceName: 'room.ply', extension: '.ply', bytes: Buffer.concat([header, records]),
  });
  const viewer = await owner.bytes(captured.id, false);
  assert.equal(captured.gaussianCount, count);
  assert.equal(viewer.bytes.length, 8 * 1024 * 1024);
  assert.deepEqual(Array.from(viewer.bytes.subarray(24, 28)), [190, 180, 160, 255]);
  assert.equal(viewer.bytes.readFloatLE(viewer.bytes.length - 32), 511);
});
