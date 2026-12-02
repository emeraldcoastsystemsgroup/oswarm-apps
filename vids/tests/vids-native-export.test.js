/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | The compiled Vids router reaches its export routes on the native kernel and refuses an attach honestly there. The native bridge's router (oshal-kernel crates/host-process/bridge/express_shim.js) matches a use() path as a literal prefix and a method route segment by segment with :params; the router below implements exactly that contract. Proves: no use() path is parameterised (router.use('/jobs/:jobId/artifact', ...) answered every export request 404 "No matching application route" live); GET /jobs/:id/artifact answers the record with attach.available false in the native sandbox (OSHAL_EGRESS=kernel) and true elsewhere; POST attach in the native sandbox answers 503 export_storage_unavailable with a sentence, never builds the upload parser and writes nothing to the export directory; another owner's job is still 404 job_not_found.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Verify native kept exports are offered with bounded bytes and separate owner paths.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Exercise the temporary-only native upload boundary and the durable copy for a finished clip.
 *
 * Dependency-free `node --test` suite (the store-CI contract: plain node, no install): framework imports,
 * Express and Multer are doubles; the SQL double answers only the two queries these routes make.
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const { Writable } = require('node:stream');
const { finished } = require('node:stream/promises');

const PKG = path.resolve(__dirname, '..');
const JOB = '40000000-0000-4000-8000-000000000001';
const OTHER = '40000000-0000-4000-8000-000000000003';

/** The native bridge's routing contract: use() paths are literal prefixes; method routes match :params per segment. */
function nativeRouter() {
  const stack = [];
  const router = (req, res, done) => {
    let index = 0;
    const next = (error) => {
      if (error) { res.status(500).json({ error: String(error.message || error) }); return; }
      const layer = stack[index++];
      if (!layer) { done(); return; }
      const pathname = req.url.split('?')[0];
      if (layer.use) {
        const hit = layer.path === '/' || pathname === layer.path || pathname.startsWith(layer.path + '/');
        return hit ? chain(layer.handlers, req, res, next) : next();
      }
      if (layer.method !== req.method.toLowerCase()) return next();
      const want = layer.path.split('/').filter(Boolean), got = pathname.split('/').filter(Boolean), params = {};
      const hit = want.length === got.length && want.every((part, i) => part.startsWith(':') ? ((params[part.slice(1)] = got[i]), true) : part === got[i]);
      if (!hit) return next();
      req.params = params;
      return chain(layer.handlers, req, res, next);
    };
    next();
  };
  router.registered = stack;
  for (const method of ['get', 'post', 'put', 'patch', 'delete']) router[method] = (p, ...handlers) => { stack.push({ method, path: p, handlers: handlers.flat() }); return router; };
  router.use = (p, ...handlers) => { if (typeof p === 'function') { handlers.unshift(p); p = '/'; } stack.push({ use: true, path: p, handlers: handlers.flat() }); return router; };
  return router;
}

/** Run handlers in order the way Express does, including asynchronous ones. */
function chain(handlers, req, res, done) {
  let i = 0;
  const step = (error) => {
    if (error) return done(error);
    const handler = handlers[i++];
    if (!handler) return done();
    try { Promise.resolve(handler(req, res, step)).catch(step); } catch (failure) { step(failure); }
  };
  step();
}

const parsers = [];
function multerDouble() {
  const multer = (options) => {
    parsers.push(options);
    return { single: () => (req, _res, next) => {
      if (!req.upload) { next(); return; }
      const receive = (error, destination) => {
        if (error) { next(error); return; }
        if (destination !== os.tmpdir()) { next(new Error('Native multipart only writes to temporary storage')); return; }
        req.file = { path: req.upload };
        next();
      };
      const { destination } = options.storage;
      if (typeof destination === 'function') destination(req, {}, receive);
      else receive(null, destination);
    } };
  };
  multer.diskStorage = (options) => options;
  multer.MulterError = class MulterError extends Error {};
  return multer;
}

function load() {
  const stubs = {
    express: { Router: nativeRouter },
    multer: multerDouble(),
    '@/shared/logger': { createChildLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) },
    '@/app/routes/remote-client-routes': { remoteClientRegistry: { listClients: () => [] } },
    '@/shared/middleware/authz': { getCaller: (req) => ({ sub: req.sub }), getTrustedServiceUserSub: () => null },
    '@/shared/middleware/trusted-service-user-identity': { requireTrustedServiceUserIdentity: (_req, _res, next) => next() },
    '@/shared/services/database/request-identity': { runWithRequestIdentity: (_identity, fn) => fn() },
    '@/shared/middleware/multipart-identity': { preserveRequestIdentity: (handler) => handler },
  };
  const original = Module._load;
  Module._load = function load(request, parent, isMain) {
    if (Object.prototype.hasOwnProperty.call(stubs, request)) return stubs[request];
    if (request.startsWith('@/')) throw new Error(`Unexpected framework import: ${request}`);
    return original.call(this, request, parent, isMain);
  };
  try { return require(path.join(PKG, 'routes', 'vids-routes.js')); } finally { Module._load = original; }
}

const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'vids-native-export-'));
process.env.CLINE_WORKSPACE_ROOT = workspace;
const { createVidsRoutes } = load();
const transaction = [];
const pool = { async query(text, values) {
  if (/FROM vids_jobs/.test(text)) return { rows: values[0] === JOB && values[1] === 'owner-a' ? [{ status: 'done' }] : [] };
  if (/FROM vids_artifacts/.test(text)) return { rows: [] };
  throw new Error(`Unexpected SQL: ${text}`);
}, async connect() {
  return { async query(text, values) {
    transaction.push(text);
    if (/^(BEGIN|COMMIT|ROLLBACK|SET LOCAL|SELECT pg_advisory_xact_lock)/.test(text)) return { rows: [] };
    if (/SELECT COALESCE/.test(text)) return { rows: [{ used: 0 }] };
    if (/INSERT INTO vids_artifacts/.test(text)) {
      const [job_id, artifact_id, owner_sub, sha256, byte_length] = values;
      return { rows: [{ job_id, artifact_id, owner_sub, sha256, byte_length }] };
    }
    return pool.query(text, values);
  }, release() {} };
} };
const router = createVidsRoutes({ pool });
test.after(() => fs.rmSync(workspace, { recursive: true, force: true }));

/** One request through the router; resolves with the answer (or a 404 when no route matched). */
function call(method, url, sub = 'owner-a', upload) {
  return new Promise((resolve) => {
    const res = { statusCode: 200, headers: {}, set(k, v) { this.headers[k] = v; return this; }, status(code) { this.statusCode = code; return this; },
      json(body) { resolve({ status: this.statusCode, body }); }, end() { resolve({ status: this.statusCode, body: null }); }, headersSent: false };
    router({ method, url, headers: {}, body: {}, sub, upload }, res, () => resolve({ status: 404, body: { error: 'No matching application route' } }));
  });
}

function withNative(native, fn) {
  const before = process.env.OSHAL_EGRESS;
  if (native) process.env.OSHAL_EGRESS = 'kernel'; else delete process.env.OSHAL_EGRESS;
  return Promise.resolve(fn()).finally(() => { if (before === undefined) delete process.env.OSHAL_EGRESS; else process.env.OSHAL_EGRESS = before; });
}

test('no use() path is parameterised: the native bridge would match it literally and never reach the export routes', () => {
  const uses = router.registered.filter((layer) => layer.use).map((layer) => layer.path);
  assert.deepEqual(uses.filter((p) => p.includes(':')), []);
  const exportRoutes = router.registered.filter((layer) => !layer.use && layer.path.startsWith('/jobs/:jobId/artifact')).map((l) => `${l.method} ${l.path}`);
  assert.deepEqual(exportRoutes.sort(), ['delete /jobs/:jobId/artifact', 'get /jobs/:jobId/artifact', 'get /jobs/:jobId/artifact/video.mp4',
    'post /jobs/:jobId/artifact', 'post /jobs/:jobId/artifact/publish', 'post /jobs/:jobId/artifact/unpublish']);
});

test('MEDIA-VIDS-NATIVE-EXPORT-002: receive in native temporary storage and keep the exact private clip', async () => {
  const uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vids-native-upload-'));
  const upload = path.join(uploadDir, 'clip.upload');
  const bytes = fs.readFileSync(path.join(PKG, 'tests', 'fixtures', 'source-preview.mp4'));
  fs.writeFileSync(upload, bytes, { mode: 0o600 });
  const mount = fs.mkdtempSync(path.join(workspace, 'mount-'));
  const prior = process.env.OSHAL_PACKAGE_DATA_DIR;
  process.env.OSHAL_PACKAGE_DATA_DIR = mount;
  try {
    await withNative(true, async () => {
      const answer = await call('POST', `/jobs/${JOB}/artifact`, 'owner-a', upload);
      assert.equal(answer.status, 201, JSON.stringify(answer.body));
      assert.equal(answer.body.artifact.publicUrl, null);
      const { artifactRoot, serveVideo } = require('../routes/vids-artifact-files.js');
      const owner = artifactRoot('owner-a');
      const files = fs.readdirSync(owner);
      assert.equal(files.length, 1);
      assert.deepEqual(fs.readFileSync(path.join(owner, files[0])), bytes);
      const headers = {}, replies = [];
      const response = { set(name, value) { headers[name] = value; return this; },
        lastingFile(name, options) { replies.push({ name, options }); } };
      await serveVideo({ headers: {} }, response, { artifact_id: files[0].slice(0,-4), owner_sub: 'owner-a',
        byte_length: bytes.length, sha256: answer.body.artifact.sha256 }, 'owner-preview');
      assert.equal(headers['Content-Type'], 'video/mp4');
      assert.deepEqual(replies, [{ name: path.relative(mount, path.join(owner, files[0])),
        options: { filename: 'video.mp4', inline: true } }]);
      const chunks = [];
      const transfer = new Writable({ write(chunk, _encoding, next) { chunks.push(Buffer.from(chunk)); next(); } });
      transfer.set = () => transfer;
      transfer.lastingFile = () => assert.fail('artifact exchange requires bytes');
      const completed = finished(transfer);
      await serveVideo({ headers: {} }, transfer, { artifact_id: files[0].slice(0, -4), owner_sub: 'owner-a',
        byte_length: bytes.length, sha256: answer.body.artifact.sha256 });
      await completed;
      assert.deepEqual(Buffer.concat(chunks), bytes);
      const lock = transaction.findIndex(sql => sql.startsWith('SELECT pg_advisory_xact_lock'));
      const quota = transaction.findIndex(sql => sql.startsWith('SELECT COALESCE'));
      assert.ok(lock > 0 && quota > lock);
    });
  } finally {
    fs.rmSync(uploadDir, { recursive: true, force: true });
    fs.rmSync(mount, { recursive: true, force: true });
    if (prior === undefined) delete process.env.OSHAL_PACKAGE_DATA_DIR;
    else process.env.OSHAL_PACKAGE_DATA_DIR = prior;
  }
});

test('a native sandbox without the lasting mount explains the refusal, while the legacy route offers attach', async () => {
  await withNative(true, async () => {
    const answer = await call('GET', `/jobs/${JOB}/artifact`);
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    assert.equal(answer.body.artifact, null);
    assert.equal(answer.body.attach.available, false);
    assert.match(answer.body.attach.detail, /^Video exports cannot be kept on this installation yet/);
  });
  await withNative(false, async () => {
    const answer = await call('GET', `/jobs/${JOB}/artifact`);
    assert.deepEqual(answer.body.attach, { available: true, maxBytes: 128 * 1024 * 1024 });
  });
});

test('a native attach without the mount returns 503 before it parses or writes the upload', async () => {
  await withNative(true, async () => {
    parsers.length = 0;
    const answer = await call('POST', `/jobs/${JOB}/artifact`);
    assert.equal(answer.status, 503);
    assert.equal(answer.body.error, 'export_storage_unavailable');
    assert.match(answer.body.detail, /Nothing was uploaded or saved\.$/);
    assert.equal(parsers.length, 0, 'the multipart parser is never built');
    assert.deepEqual(fs.readdirSync(workspace), [], 'no export directory or file');
  });
});

test('another owner\'s job stays 404 job_not_found on every export verb', async () => {
  await withNative(true, async () => {
    for (const [method, url] of [['GET', `/jobs/${OTHER}/artifact`], ['POST', `/jobs/${OTHER}/artifact`], ['GET', `/jobs/${JOB}/artifact`]]) {
      const answer = await call(method, url, url.includes(OTHER) ? 'owner-a' : 'owner-b');
      assert.equal(answer.status, 404, `${method} ${url}`);
      assert.equal(answer.body.error, 'job_not_found');
    }
  });
});

test('MEDIA-VIDS-NATIVE-EXPORT-001: the native mount offers a bounded attach and stores owners separately', async () => {
  const prior = process.env.OSHAL_PACKAGE_DATA_DIR;
  process.env.OSHAL_PACKAGE_DATA_DIR = workspace;
  try {
    await withNative(true, async () => {
      const answer = await call('GET', `/jobs/${JOB}/artifact`);
      assert.deepEqual(answer.body.attach, { available: true, maxBytes: 8 * 1024 * 1024 });
      const { artifactPath, ensureArtifactRoot, inspectVideo } = require('../routes/vids-artifact-files.js');
      const owner = await ensureArtifactRoot('owner-a');
      const other = await ensureArtifactRoot('owner-b');
      assert.notEqual(owner, other);
      assert.equal(path.dirname(owner), path.join(workspace, 'vids-artifacts'));
      assert.equal(path.dirname(artifactPath(JOB, 'owner-a')), owner);
      const file = artifactPath(JOB, 'owner-a');
      fs.copyFileSync(path.join(PKG, 'tests', 'fixtures', 'source-preview.mp4'), file);
      const measured = await inspectVideo(file);
      assert.equal(measured.byteLength, fs.statSync(file).size);
      assert.match(measured.sha256, /^[0-9a-f]{64}$/);
      assert.equal(fs.existsSync(artifactPath(JOB, 'owner-b')), false);
    });
  } finally {
    if (prior === undefined) delete process.env.OSHAL_PACKAGE_DATA_DIR;
    else process.env.OSHAL_PACKAGE_DATA_DIR = prior;
  }
});
