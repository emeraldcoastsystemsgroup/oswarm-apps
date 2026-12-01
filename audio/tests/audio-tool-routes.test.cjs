/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Add behaviour tests for the audio-editing-contract and audio-list-mixdowns tools and their real GET /api/audio/editor/editing-contract and GET /api/audio/editor/projects/:id/mixdowns routes: contract shape, rendered mixdown listing, two-arm owner isolation, personal-scope spoof 400 refusal, and 401 unauthenticated refusal.
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const http = require('node:http');
const crypto = require('node:crypto');
const Module = require('node:module');

process.env.OSHAL_AUDIO_TEST_SECRET = crypto.randomBytes(24).toString('hex');

const pkgDir = path.resolve(__dirname, '..');
const origLoad = Module._load;
Module._load = function (reqId, parent, isMain) {
  if (reqId === 'express') {
    const mini = origLoad.call(this, path.join(pkgDir, 'lib', 'router.js'), parent, isMain);
    return Object.assign(() => mini.createRouter(), { Router: mini.createRouter, json: mini.json });
  }
  return origLoad.call(this, reqId, parent, isMain);
};
const dbModule = require(path.join(pkgDir, 'lib', 'db.js'));
const { BlobStore } = require(path.join(pkgDir, 'lib', 'blob_store.js'));
const DSPEngine = require(path.join(pkgDir, 'lib', 'dsp_engine.js'));
const { SecurityMiddleware } = require(path.join(pkgDir, 'lib', 'security.js'));
const { createRouter } = require(path.join(pkgDir, 'lib', 'router.js'));
const { createAudioRoutes } = require(path.join(pkgDir, 'routes', 'audio-routes.js'));

const testVault = fs.mkdtempSync(path.join(os.tmpdir(), 'audio-tool-routes-'));
const db = dbModule.getDatabase(path.join(testVault, 'audio_tools.sqlite'));
const blobStore = new BlobStore(testVault);
const repo = dbModule.createAudioRepository({ db });
const rootRouter = createRouter();
rootRouter.use('/api/audio', createAudioRoutes({ appPackageDir: pkgDir, db, repo, blobStore }));

let server;
let baseUrl;

function request(method, reqPath, headers = {}, body = null) {
  return new Promise((resolve, reject) => {
    const url = new URL(reqPath, baseUrl);
    const req = http.request(url, {
      method,
      headers: Object.assign({ 'Content-Type': 'application/json' }, headers),
    }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch {}
        resolve({ status: res.statusCode, json, text });
      });
    });
    req.on('error', reject);
    if (body !== null && body !== undefined) req.write(JSON.stringify(body));
    req.end();
  });
}

function makeToneBase64() {
  const n = 24000;
  const arr = new Float32Array(n);
  for (let i = 0; i < n; i += 1) arr[i] = Math.sin(2 * Math.PI * 440 * (i / 48000)) * 0.3;
  return DSPEngine.encodeWav([arr], 48000).toString('base64');
}

test.before(async () => {
  await new Promise((resolve) => {
    server = http.createServer((req, res) => rootRouter.handle(req, res));
    server.listen(0, '127.0.0.1', () => {
      baseUrl = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  fs.rmSync(testVault, { recursive: true, force: true });
});

test('manifest declares audio-editing-contract and audio-list-mixdowns with their editor routes', () => {
  const manifest = fs.readFileSync(path.join(pkgDir, 'oshal-app.yaml'), 'utf8');
  assert.match(manifest, /name:\s*audio-editing-contract\b/);
  assert.match(manifest, /apiEndpoint:\s*["']?GET \/api\/audio\/editor\/editing-contract\b/);
  assert.match(manifest, /name:\s*audio-list-mixdowns\b/);
  assert.match(manifest, /apiEndpoint:\s*["']?GET \/api\/audio\/editor\/projects\/\{input\.id\}\/mixdowns\b/);
});

test('GET /api/audio/editor/editing-contract returns contract for authorized callers and refuses unauthenticated or spoofed calls', async () => {
  const unauth = await request('GET', '/api/audio/editor/editing-contract');
  assert.equal(unauth.status, 401);

  const viewerToken = SecurityMiddleware.generateToken({ sub: 'viewer-contract', role: 'viewer' });
  const spoofed = await request('GET', '/api/audio/editor/editing-contract?tenantId=foreign', {
    Authorization: `Bearer ${viewerToken}`,
  });
  assert.equal(spoofed.status, 400);
  assert.equal(spoofed.json.error, 'audio_personal_scope_only');

  const ok = await request('GET', '/api/audio/editor/editing-contract', {
    Authorization: `Bearer ${viewerToken}`,
  });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.contractVersion, '2.1.0');
  assert.ok(Array.isArray(ok.json.operations) && ok.json.operations.some((op) => op.type === 'applyMacro'));
  assert.ok(Array.isArray(ok.json.macros) && ok.json.macros.length > 0);
});

test('GET /api/audio/editor/projects/:id/mixdowns lists owner renders and isolates foreign owners and unauthenticated callers', async () => {
  const ownerToken = SecurityMiddleware.generateToken({ issuer: 'https://issuer.a', sub: 'mix-owner', role: 'editor' });
  const otherIssuerToken = SecurityMiddleware.generateToken({ issuer: 'https://issuer.b', sub: 'mix-owner', role: 'editor' });

  const created = await request('POST', '/api/audio/editor/agent-projects', {
    Authorization: `Bearer ${ownerToken}`,
  }, { title: 'Mixdown Check', sampleRate: 48000 });
  assert.equal(created.status, 201);
  const projectId = created.json.project.id;

  const unauth = await request('GET', `/api/audio/editor/projects/${projectId}/mixdowns`);
  assert.equal(unauth.status, 401);

  const empty = await request('GET', `/api/audio/editor/projects/${projectId}/mixdowns`, {
    Authorization: `Bearer ${ownerToken}`,
  });
  assert.equal(empty.status, 200);
  assert.deepEqual(empty.json.mixdowns, []);

  const stem = await request('POST', `/api/audio/editor/projects/${projectId}/stems`, {
    Authorization: `Bearer ${ownerToken}`,
  }, { id: projectId, name: 'tone.wav', trackName: 'Tone', audioBase64: makeToneBase64() });
  assert.equal(stem.status, 201);

  const rendered = await request('POST', `/api/audio/editor/projects/${projectId}/render`, {
    Authorization: `Bearer ${ownerToken}`,
  }, { format: 'wav' });
  assert.equal(rendered.status, 201);

  const listed = await request('GET', `/api/audio/editor/projects/${projectId}/mixdowns`, {
    Authorization: `Bearer ${ownerToken}`,
  });
  assert.equal(listed.status, 200);
  assert.equal(listed.json.mixdowns.length, 1);
  assert.equal(listed.json.mixdowns[0].projectId, projectId);
  assert.equal(listed.json.mixdowns[0].format, 'wav');

  const foreign = await request('GET', `/api/audio/editor/projects/${projectId}/mixdowns`, {
    Authorization: `Bearer ${otherIssuerToken}`,
  });
  assert.equal(foreign.status, 200);
  assert.deepEqual(foreign.json.mixdowns, [], 'same sub under a different issuer sees zero mixdowns');
});
