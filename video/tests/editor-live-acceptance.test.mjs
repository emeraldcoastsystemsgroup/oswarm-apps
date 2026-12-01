/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Prove the installed-box acceptance (editor-live-acceptance.mjs) before any box runs it: drive the SAME function against the real compiled routes over a disposable PostgreSQL, with the NAMED acceptance-clip prober (it answers only for the committed clip's exact bytes, with the metadata the runtime image's ffprobe measures for it - see video-editor-media.test.mjs) and the named fixture encoder. A full walk passes and leaves no row and no file; a missing permission fails before anything is created; an incomplete cleanup is reported as a failure, never a pass.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Also prove editor-live-acceptance.mjs against the compiled native routes (storageModel kernel-scoped-documents + video.editor chunked begin/chunk/finish upload, native export_status and nativeArtifact download, and prune cleanup) and pin that legacy multipart uploads refuse 400 invalid_video_edit_upload on native routes.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash, randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { startApi, fixtureEncoder, express, actors, loadCompiled, packageRoot } from './video-editor.fixture.mjs';
import { startPostgres, resetPostgres, EDITOR_TABLES } from './video-editor-postgres.fixture.mjs';
import { runEditorAcceptance, CLIP, CASE_ID } from './editor-live-acceptance.mjs';

const { createVideoEditorRoutes } = loadCompiled('video-editor-routes.js');

let database, cleanup, clipSha;
test.after(async () => { await cleanup?.(); });
test.before(async () => {
  database = await startPostgres(callback => { cleanup = callback; });
  clipSha = createHash('sha256').update(await readFile(CLIP)).digest('hex');
});
test.beforeEach(async () => { await resetPostgres(database.admin); });

/** The NAMED stand-in for ffprobe here: it recognises only the committed clip, by hash, and answers what the real ffprobe measures. */
async function acceptanceClipProber(file) {
  if (createHash('sha256').update(await readFile(file)).digest('hex') !== clipSha) throw new Error('not the committed acceptance clip');
  return { format: { format_name: 'mov,mp4,m4a,3gp,3g2,mj2', duration: '1.000000' }, streams: [
    { codec_type: 'video', codec_name: 'h264', width: 160, height: 90, avg_frame_rate: '30/1', duration: '1.000000' },
    { codec_type: 'audio', codec_name: 'aac', channels: 1, sample_rate: '48000', duration: '1.000000' }] };
}
acceptanceClipProber.fixtureName = 'video-editor-acceptance-clip-prober';

async function leftovers(api) {
  const rows = {};
  for (const table of EDITOR_TABLES) rows[table] = (await database.admin.query(`SELECT count(*)::int AS count FROM ${table}`)).rows[0].count;
  const files = [];
  for (const owner of (await readdir(api.dataRoot)).filter(name => !name.startsWith('.'))) {
    for (const entry of await readdir(join(api.dataRoot, owner), { withFileTypes: true })) {
      if (entry.isFile()) files.push(entry.name);
      else files.push(...(await readdir(join(api.dataRoot, owner, entry.name))));
    }
  }
  return { rows: Object.values(rows).reduce((sum, count) => sum + count, 0), files };
}

test('the acceptance walk passes against the real routes and leaves no row and no file behind', async t => {
  const fixture = fixtureEncoder();
  const api = await startApi(t, database.pool, { prober: acceptanceClipProber, exports: fixture });
  const result = await runEditorAcceptance({ base: api.origin, token: 'loopback-fixture-token' });
  assert.deepEqual([result.case, result.state, result.failure, result.cleanupErrors], [CASE_ID, 'pass', null, []], JSON.stringify(result));
  assert.deepEqual(result.evidence.export.frames, 20, 'the export rendered the SAVED revision, not the first one');
  assert.equal(fixture.calls.length, 1);
  assert.deepEqual(await leftovers(api), { rows: 0, files: [] });
});

test('a missing permission fails the walk before anything is created', async t => {
  const api = await startApi(t, database.pool, { prober: acceptanceClipProber, exports: fixtureEncoder(), denied: ['editor.delete'] });
  const result = await runEditorAcceptance({ base: api.origin, token: 'loopback-fixture-token' });
  assert.equal(result.state, 'fail'); assert.match(result.failure, /lacks editor permissions/);
  assert.deepEqual(await leftovers(api), { rows: 0, files: [] });
});

test('an incomplete cleanup is reported as a failure, never a pass', async t => {
  const api = await startApi(t, database.pool, { prober: acceptanceClipProber, exports: fixtureEncoder() });
  const refusingDelete = (url, init) => (init?.method === 'DELETE' && /\/media\//.test(String(url))
    ? Promise.resolve(new Response('{"error":"fixture_refused"}', { status: 500 })) : fetch(url, init));
  const result = await runEditorAcceptance({ base: api.origin, token: 'loopback-fixture-token', fetchImpl: refusingDelete });
  assert.deepEqual([result.state, result.failure, result.cleanupErrors], ['fail', null, ['media 500']]);
  const media = (await database.admin.query('SELECT asset_id FROM video_edit_assets')).rows;
  assert.equal(media.length, 1, 'the refused delete really left the upload');
  assert.equal((await api.call(`/editor/media/${media[0].asset_id}`, 'DELETE', {})).status, 204);
});

function createNativeVideoHarness(admin, expectedBytes) {
  const epoch = randomUUID(), chunkBytes = 1024, uploads = new Map(), exportsMap = new Map(), handles = new Map(), ops = [];
  const intent = async (name, input) => {
    assert.equal(name, 'video.editor'); ops.push(input.op);
    if (input.op === 'epoch') return { epoch, chunkBytes };
    if (input.op === 'upload_begin') {
      const id = randomUUID(); uploads.set(id, { id, bytes: input.bytes, parts: [] });
      return { id, chunkBytes, offset: 0 };
    }
    if (input.op === 'upload_chunk') {
      const rec = uploads.get(input.id), offset = rec.parts.reduce((sum, b) => sum + b.length, 0), piece = Buffer.from(input.data, 'base64');
      assert.equal(input.offset, offset); assert.equal(createHash('sha256').update(piece).digest('hex'), input.sha256);
      rec.parts.push(piece); return { offset: offset + piece.length };
    }
    if (input.op === 'upload_finish') {
      const data = Buffer.concat(uploads.get(input.id).parts); assert.deepEqual(data, expectedBytes);
      return { media: { id: input.id, kind: 'video', container: 'mp4', bytes: data.length, sha256: clipSha, frames: 30, durationMs: 1000, width: 160, height: 90, hasAudio: true, videoCodec: 'h264', audioCodec: 'aac' } };
    }
    if (input.op === 'export_start') {
      const mp4 = Buffer.concat([Buffer.from('\0\0\0\x18ftypisom', 'latin1'), Buffer.from('native-20-frame-mp4')]);
      const sha = createHash('sha256').update(mp4).digest('hex');
      const output = { outputBytes: mp4.length, outputSha256: sha, outputFrames: 20, outputDurationMs: 667 };
      await admin.query(`UPDATE video_edit_exports SET status='succeeded', output_bytes=$2, output_sha256=$3, output_frames=$4, output_duration_ms=$5 WHERE export_id=$1`,
        [input.id, output.outputBytes, output.outputSha256, output.outputFrames, output.outputDurationMs]);
      exportsMap.set(input.id, { mp4, output }); return { accepted: true, state: 'queued' };
    }
    if (input.op === 'export_status') return { state: 'succeeded', output: exportsMap.get(input.id).output };
    if (input.op === 'open_export') {
      const handle = `h_${randomUUID()}`; handles.set(handle, exportsMap.get(input.id).mp4); return { handle };
    }
    if (input.op === 'prune') {
      for (const id of input.ids) { uploads.delete(id); exportsMap.delete(id); } return { pruned: input.ids.length };
    }
    throw new Error(`Unexpected native op ${input.op}`);
  };
  return { intent, handles, uploads, exportsMap, ops };
}

async function startNativeApi(t, pool, harness) {
  const scope = new AsyncLocalStorage(), resources = new Map();
  const nativePool = Object.assign(Object.create(pool), { storageModel: 'kernel-scoped-documents' });
  const authorization = {
    currentActor: () => scope.getStore(), registerResource: (name, adapter) => resources.set(name, adapter),
    authorize: async operation => {
      const actor = scope.getStore(), resource = resources.get(operation.permission.startsWith('editor.') ? 'editor' : 'studio');
      return { allowed: !!(actor && resource && await resource.authorize({ actor, operation, grant: { scope: 'own' } })) };
    },
  };
  const app = express();
  app.use((req, res, next) => {
    res.nativeArtifact = handle => { res.status(200).type('video/mp4').send(harness.handles.get(handle)); };
    scope.run(actors[req.header('x-fixture-actor') || 'alice'], next);
  });
  app.use('/api/video', createVideoEditorRoutes({ pool: nativePool, authorization, appPackageDir: packageRoot, intent: harness.intent }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise(done => server.once('listening', done));
  t.after(async () => { server.closeAllConnections(); await new Promise(done => server.close(done)); });
  return { origin: `http://127.0.0.1:${server.address().port}` };
}

test('the acceptance walk passes against the compiled native routes using chunked upload and native artifact download', async t => {
  const clipBytes = await readFile(CLIP);
  const harness = createNativeVideoHarness(database.admin, clipBytes);
  const api = await startNativeApi(t, database.pool, harness);
  const result = await runEditorAcceptance({ base: api.origin, token: 'native-fixture-token' });
  assert.deepEqual([result.case, result.state, result.failure, result.cleanupErrors], [CASE_ID, 'pass', null, []], JSON.stringify(result));
  assert.equal(result.evidence.uploadTransport, 'native-chunked');
  assert.equal(result.evidence.export.frames, 20);
  assert.ok(harness.ops.filter(op => op === 'upload_chunk').length >= 2, 'committed clip transfers across multiple SHA-256 verified native chunks');
  assert.deepEqual([harness.uploads.size, harness.exportsMap.size], [0, 0], 'native prune removed uploaded media and export blobs');
  for (const table of EDITOR_TABLES) assert.equal((await database.admin.query(`SELECT count(*)::int AS count FROM ${table}`)).rows[0].count, 0);
});

test('a legacy multipart upload to the compiled native media route is refused with 400 invalid_video_edit_upload', async t => {
  const harness = createNativeVideoHarness(database.admin, await readFile(CLIP));
  const api = await startNativeApi(t, database.pool, harness);
  const form = new FormData();
  form.append('media', new Blob([await readFile(CLIP)], { type: 'video/mp4' }), 'editor-acceptance-clip.mp4');
  const response = await fetch(`${api.origin}/api/video/editor/media?kind=video`, { method: 'POST', body: form });
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error, 'invalid_video_edit_upload');
});
