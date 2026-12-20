'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const STORE = path.resolve(ROOT, '..');
const TOOLCHAIN = path.resolve(process.env.STORE_CI_TOOLCHAIN || path.join(STORE, 'scripts', 'toolchain'));
const expressHome = path.join(TOOLCHAIN, 'node_modules', 'express');
const express = require(expressHome);
const yaml = require(path.join(TOOLCHAIN, 'node_modules', 'js-yaml'));
const MAX_HTTP_BINDINGS = 256;
const PLATFORM_APPS = new Set(['jarvis', 'workflow-studio']);

function loadCompiledExperience() {
  const resolve = Module._resolveFilename;
  Module._resolveFilename = function resolveExpress(req, ...rest) {
    return resolve.call(this, req === 'express' ? expressHome : req, ...rest);
  };
  try {
    const file = path.join(ROOT, 'routes', 'experience.js');
    delete require.cache[file];
    return require(file);
  } finally {
    Module._resolveFilename = resolve;
  }
}

const expMod = loadCompiledExperience();
const manifest = yaml.load(fs.readFileSync(path.join(ROOT, 'oshal-app.yaml'), 'utf8'));
const catalog = yaml.load(fs.readFileSync(path.join(ROOT, 'authorization.yaml'), 'utf8'));

function rawRequest(port, method, urlPath, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: urlPath, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, buf: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.end();
  });
}

async function withServer(appDir, fn) {
  const registered = new Map();
  const router = expMod.createExperienceRoutes({
    appPackageDir: appDir,
    authorization: { registerResource(name, adapter) { registered.set(name, adapter); } },
  });
  const app = express();
  app.use('/api/studio-experience', router);
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    await fn(server.address().port, registered);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

function assertNoStore(res, label) {
  assert.equal(res.headers['cache-control'], 'private, no-store', `${label} cache-control`);
  assert.equal(res.headers['x-content-type-options'], 'nosniff', `${label} nosniff`);
  assert.ok(/^\d+$/.test(String(res.headers['content-length'] || '')), `${label} numeric content-length`);
}

test('authorizeExperienceAccess fails closed on nullish, malformed, non-own, and field-scoped inputs', () => {
  const ok = { actor: { isActive: true, sub: 'person-1', issuer: 'issuer-1' }, grant: { scope: 'own' }, fields: [] };
  assert.equal(expMod.authorizeExperienceAccess(ok), true);
  const denied = [
    null, undefined, {},
    { actor: null, grant: { scope: 'own' }, fields: [] },
    { actor: { isActive: true, sub: 'person-1', issuer: 'issuer-1' }, grant: null, fields: [] },
    { actor: { isActive: 'true', sub: 'person-1', issuer: 'issuer-1' }, grant: { scope: 'own' }, fields: [] },
    { actor: { isActive: false, sub: 'person-1', issuer: 'issuer-1' }, grant: { scope: 'own' }, fields: [] },
    { actor: { isActive: true, sub: '   ', issuer: 'issuer-1' }, grant: { scope: 'own' }, fields: [] },
    { actor: { isActive: true, sub: 42, issuer: 'issuer-1' }, grant: { scope: 'own' }, fields: [] },
    { actor: { isActive: true, sub: 'person-1', issuer: '' }, grant: { scope: 'own' }, fields: [] },
    { actor: { isActive: true, sub: 'person-1', issuer: 'issuer-1' }, grant: { scope: 'all' }, fields: [] },
    { actor: { isActive: true, sub: 'person-1', issuer: 'issuer-1' }, grant: { scope: 'own' }, fields: ['email'] },
    { actor: { isActive: true, sub: 'person-1', issuer: 'issuer-1' }, grant: { scope: 'own' }, fields: null },
  ];
  for (const sample of denied) assert.equal(expMod.authorizeExperienceAccess(sample), false);
});

test('createExperienceRoutes rejects missing or malformed activation context', () => {
  const bad = [
    null, undefined, {}, { appPackageDir: ROOT },
    { appPackageDir: ROOT, authorization: {} },
    { authorization: { registerResource() {} } },
    { appPackageDir: '   ', authorization: { registerResource() {} } },
  ];
  for (const ctx of bad) assert.throws(() => expMod.createExperienceRoutes(ctx), /Studio requires/);
});

test('Studio GET/HEAD readiness root and declared assets emit exact Content-Length parity and fail closed when tampered', async () => {
  await withServer(ROOT, async (port, registered) => {
    const adapter = registered.get('application');
    assert.ok(adapter && typeof adapter.authorize === 'function');
    assert.equal(await adapter.authorize({ actor: { isActive: true, sub: 'u1', issuer: 'iss' }, grant: { scope: 'own' }, fields: [] }), true);
    assert.equal(await adapter.authorize({ actor: { isActive: false, sub: 'u1', issuer: 'iss' }, grant: { scope: 'own' }, fields: [] }), false);

    for (const p of ['/', '/app', '/assets/config.js', '/assets/styles.css', '/assets/full-swarm.css']) {
      const getRes = await rawRequest(port, 'GET', `/api/studio-experience${p}`);
      const headRes = await rawRequest(port, 'HEAD', `/api/studio-experience${p}`);
      assert.equal(getRes.status, 200, `GET ${p}`);
      assert.equal(headRes.status, 200, `HEAD ${p}`);
      assertNoStore(getRes, `GET ${p}`);
      assertNoStore(headRes, `HEAD ${p}`);
      assert.equal(Number(getRes.headers['content-length']), getRes.buf.byteLength);
      assert.equal(headRes.headers['content-length'], getRes.headers['content-length']);
      assert.equal(headRes.buf.byteLength, 0);
    }
    const ready = JSON.parse((await rawRequest(port, 'GET', '/api/studio-experience/')).buf.toString('utf8'));
    assert.equal(ready.status, 'ready');
    assert.equal(ready.ok, true);
    assert.equal(ready.experience, 'studio-experience');
    assert.equal(ready.version, manifest.version);
    assert.equal(ready.entry, '/api/studio-experience/app');
  });

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-exp-failclosed-'));
  try {
    fs.mkdirSync(path.join(tmpRoot, 'ui'));
    await withServer(tmpRoot, async (port) => {
      const getRes = await rawRequest(port, 'GET', '/api/studio-experience/');
      const headRes = await rawRequest(port, 'HEAD', '/api/studio-experience/');
      assert.equal(getRes.status, 503);
      assert.equal(headRes.status, 503);
      assertNoStore(getRes, '503 readiness GET');
      assertNoStore(headRes, '503 readiness HEAD');
      assert.equal(headRes.buf.byteLength, 0);
      assert.equal(JSON.parse(getRes.buf.toString('utf8')).error, 'experience_readiness_unavailable');
    });
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('Studio refuses all 12 caller-override headers with 403, enforces strict query allowlists (400), RFC-9110 405, and 404 on undeclared paths', async () => {
  assert.equal(expMod.CALLER_OVERRIDE_HEADERS.length, 12);
  await withServer(ROOT, async (port) => {
    for (const header of expMod.CALLER_OVERRIDE_HEADERS) {
      const res = await rawRequest(port, 'GET', '/api/studio-experience/', { [header]: 'spoofed' });
      assert.equal(res.status, 403, `GET / with ${header}`);
      assertNoStore(res, `403 ${header}`);
      assert.deepEqual(JSON.parse(res.buf.toString('utf8')), { error: 'caller_override_refused', header });
      const headRes = await rawRequest(port, 'HEAD', '/api/studio-experience/app', { [header]: 'spoofed' });
      assert.equal(headRes.status, 403, `HEAD /app with ${header}`);
      assertNoStore(headRes, `403 HEAD ${header}`);
      assert.equal(headRes.buf.byteLength, 0);
    }

    assert.equal((await rawRequest(port, 'GET', '/api/studio-experience/app?skin=studio&audience=company&v=1.1.10')).status, 200);
    assert.equal((await rawRequest(port, 'GET', '/api/studio-experience/assets/styles.css?v=1.1.10')).status, 200);
    const badQueries = [
      '/?foo=1', '/?v=1', '/app?unknown=1', '/app?skin=studio&skin=other',
      '/app?skin[a]=1', '/app?skin=bad%00val', '/assets/config.js?foo=1',
      '/assets/styles.css?v=1&v=2', '/assets/full-swarm.css?v=../secret',
    ];
    for (const q of badQueries) {
      const res = await rawRequest(port, 'GET', `/api/studio-experience${q}`);
      assert.equal(res.status, 400, `expected 400 for ${q}`);
      assertNoStore(res, `400 ${q}`);
      assert.equal(JSON.parse(res.buf.toString('utf8')).error, 'invalid_query');
    }

    for (const p of ['/', '/app', '/assets/config.js', '/assets/styles.css', '/assets/full-swarm.css']) {
      for (const verb of ['POST', 'PUT', 'PATCH', 'DELETE']) {
        const res = await rawRequest(port, verb, `/api/studio-experience${p}`);
        assert.equal(res.status, 405, `${verb} ${p}`);
        assert.equal(res.headers.allow, 'GET, HEAD');
        assertNoStore(res, `405 ${verb} ${p}`);
      }
    }
    for (const bad of ['/assets/studio.css', '/assets/..%2Foshal-app.yaml', '/nonexistent']) {
      const res = await rawRequest(port, 'GET', `/api/studio-experience${bad}`);
      assert.equal(res.status, 404, `GET ${bad}`);
      assertNoStore(res, `404 ${bad}`);
    }
  });
});

test('Studio catalog and every local required member obey strict <= 256 bindings.http and explicit role closure', () => {
  const ownBindings = Array.isArray(catalog.bindings?.http) ? catalog.bindings.http : [];
  assert.ok(ownBindings.length > 0 && ownBindings.length <= MAX_HTTP_BINDINGS);
  assert.equal(catalog.permissions?.['app.open']?.minimumTier, 'viewer');
  assert.equal(catalog.roles?.member?.tier, 'viewer');

  const requiredApps = manifest.dependencies?.required?.apps || [];
  assert.ok(requiredApps.length >= 30);
  const members = manifest.experience?.roleTemplates?.[0]?.members || [];
  for (const appName of requiredApps) {
    if (PLATFORM_APPS.has(appName)) continue;
    const appDir = path.join(STORE, appName);
    const appManifest = yaml.load(fs.readFileSync(path.join(appDir, 'oshal-app.yaml'), 'utf8'));
    assert.equal(appManifest.name, appName);
    assert.ok(['active', 'inactive'].includes(appManifest.status));
    assert.notEqual(appManifest.scope, 'operator');
    assert.notEqual(appManifest.scope, 'deployment');
    const authFile = appManifest.authorization?.catalog ? path.join(appDir, appManifest.authorization.catalog) : null;
    const memberCatalog = authFile && fs.existsSync(authFile) ? yaml.load(fs.readFileSync(authFile, 'utf8')) : null;
    if (memberCatalog) {
      const count = Array.isArray(memberCatalog.bindings?.http) ? memberCatalog.bindings.http.length : 0;
      assert.ok(count <= MAX_HTTP_BINDINGS, `${appName} bindings.http (${count}) exceeds ${MAX_HTTP_BINDINGS}`);
    }
    const roles = members.filter((m) => m.app === appName).map((m) => m.role);
    assert.ok(roles.length > 0);
    for (const role of roles) {
      if (role !== '@app-admin') assert.ok(memberCatalog && memberCatalog.roles?.[role], `${appName}:${role}`);
    }
  }
});

test('Studio config.js declares expected display labels, audience, catalog, and headings', () => {
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'ui', 'config.js'), 'utf8'), ctx);
  const cfg = ctx.window.OSHAL_EXPERIENCE_CONFIG;
  assert.equal(cfg.labels.studio, 'Studio');
  assert.equal(cfg.audiences.studio, 'company');
  assert.equal(cfg.catalog, 'current-caller');
  assert.ok(cfg.headings?.studio?.workday && cfg.headings?.studio?.evening);
});
