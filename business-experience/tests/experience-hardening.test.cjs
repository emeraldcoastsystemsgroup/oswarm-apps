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
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, buf: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.end();
  });
}

async function withServer(appDir, fn) {
  const registered = {};
  const router = expMod.createExperienceRoutes({
    appPackageDir: appDir,
    authorization: { registerResource: (name, adapter) => { registered[name] = adapter; } },
  });
  const app = express();
  app.use('/api/business-experience', router);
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
    { actor: { isActive: true, sub: 'person-1', issuer: null }, grant: { scope: 'own' }, fields: [] },
    { actor: { isActive: true, sub: 'person-1', issuer: 'issuer-1' }, grant: { scope: 'tenant' }, fields: [] },
    { actor: { isActive: true, sub: 'person-1', issuer: 'issuer-1' }, grant: { scope: 'global' }, fields: [] },
    { actor: { isActive: true, sub: 'person-1', issuer: 'issuer-1' }, grant: { scope: 'own' }, fields: null },
    { actor: { isActive: true, sub: 'person-1', issuer: 'issuer-1' }, grant: { scope: 'own' }, fields: 'all' },
    { actor: { isActive: true, sub: 'person-1', issuer: 'issuer-1' }, grant: { scope: 'own' }, fields: ['email'] },
  ];
  for (const input of denied) assert.equal(expMod.authorizeExperienceAccess(input), false);
});

test('createExperienceRoutes rejects missing or malformed activation ports', () => {
  const badContexts = [
    null, undefined, {}, { appPackageDir: ROOT },
    { appPackageDir: ROOT, authorization: {} },
    { appPackageDir: '   ', authorization: { registerResource() {} } },
  ];
  for (const badCtx of badContexts) {
    assert.throws(() => expMod.createExperienceRoutes(badCtx), /requires experience hosting and application authorization/);
  }
});

test('Business and member catalogs stay <= 256 bindings.http and every featured app, role, and surface resolves cleanly', () => {
  assert.ok(catalog.bindings.http.length <= MAX_HTTP_BINDINGS);
  const requiredApps = new Set(manifest.dependencies.required.apps);
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'ui', 'config.js'), 'utf8'), ctx);
  for (const app of ctx.window.HOMEBASE_PRESETS.company.featured) {
    assert.ok(requiredApps.has(app), `featured app ${app} belongs to Business required bundle`);
  }
  for (const template of manifest.experience.roleTemplates) {
    for (const { app, role } of template.members) {
      if (app === 'business-experience') { assert.ok(catalog.roles[role]); continue; }
      const memberManifest = yaml.load(fs.readFileSync(path.join(STORE, app, 'oshal-app.yaml'), 'utf8'));
      assert.equal(memberManifest.status, 'active');
      const memberCatalogPath = memberManifest.authorization && memberManifest.authorization.catalog;
      if (memberCatalogPath) {
        const memberCatalog = yaml.load(fs.readFileSync(path.join(STORE, app, memberCatalogPath), 'utf8'));
        assert.ok(memberCatalog.bindings.http.length <= MAX_HTTP_BINDINGS, `${app} bindings <= 256`);
        if (role !== '@app-admin') assert.ok(memberCatalog.roles[role], `${app}:${role}`);
      } else {
        assert.equal(role, '@app-admin');
      }
    }
  }
  for (const { app, surface } of manifest.experience.surfaces) {
    const memberManifest = yaml.load(fs.readFileSync(path.join(STORE, app, 'oshal-app.yaml'), 'utf8'));
    assert.ok(((memberManifest.ui && memberManifest.ui.static) || []).some((s) => s.toolName === surface));
  }
});

test('Business GET/HEAD readiness root and declared assets emit exact Content-Length parity and fail closed when tampered', async () => {
  await withServer(ROOT, async (port, registered) => {
    assert.deepEqual(Object.keys(registered), ['application']);
    assert.equal(await registered.application.authorize(null), false);
    for (const routePath of ['/', '/app', '/assets/config.js', '/assets/homebase.css']) {
      const getRes = await rawRequest(port, 'GET', `/api/business-experience${routePath}`);
      const headRes = await rawRequest(port, 'HEAD', `/api/business-experience${routePath}`);
      assert.equal(getRes.status, 200, `GET ${routePath}`);
      assert.equal(headRes.status, 200, `HEAD ${routePath}`);
      assertNoStore(getRes, `GET ${routePath}`);
      assertNoStore(headRes, `HEAD ${routePath}`);
      assert.equal(Number(getRes.headers['content-length']), getRes.buf.byteLength, `GET ${routePath} exact length`);
      assert.equal(headRes.headers['content-length'], getRes.headers['content-length'], `HEAD ${routePath} parity`);
      assert.equal(headRes.buf.byteLength, 0, `HEAD ${routePath} empty body`);
    }
    const ready = JSON.parse((await rawRequest(port, 'GET', '/api/business-experience/')).buf.toString('utf8'));
    assert.equal(ready.status, 'ready');
    assert.equal(ready.ok, true);
    assert.equal(ready.experience, 'business-experience');
    assert.equal(ready.version, manifest.version);
    assert.equal(ready.entry, '/api/business-experience/app');
  });

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'biz-exp-failclosed-'));
  try {
    fs.mkdirSync(path.join(tmpRoot, 'ui'));
    await withServer(tmpRoot, async (port) => {
      const getRes = await rawRequest(port, 'GET', '/api/business-experience/');
      const headRes = await rawRequest(port, 'HEAD', '/api/business-experience/');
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

test('Business refuses all 12 caller-override headers with 403, enforces strict query allowlists (400), RFC-9110 405, and 404 on undeclared paths', async () => {
  assert.equal(expMod.CALLER_OVERRIDE_HEADERS.length, 12);
  await withServer(ROOT, async (port) => {
    for (const header of expMod.CALLER_OVERRIDE_HEADERS) {
      const res = await rawRequest(port, 'GET', '/api/business-experience/', { [header]: 'spoofed-user' });
      assert.equal(res.status, 403, `GET / with ${header}`);
      assertNoStore(res, `403 ${header}`);
      assert.deepEqual(JSON.parse(res.buf.toString('utf8')), { error: 'caller_override_refused', header });
      const headRes = await rawRequest(port, 'HEAD', '/api/business-experience/app', { [header]: 'spoofed-user' });
      assert.equal(headRes.status, 403, `HEAD /app with ${header}`);
      assertNoStore(headRes, `403 HEAD ${header}`);
      assert.equal(headRes.buf.byteLength, 0);
    }

    assert.equal((await rawRequest(port, 'GET', '/api/business-experience/app?preset=company&skin=company&audience=company&homePage=projects&v=1.0.8')).status, 200);
    assert.equal((await rawRequest(port, 'GET', '/api/business-experience/assets/config.js?v=1.0.8')).status, 200);
    const badQueries = [
      '/?foo=bar', '/?v=1', '/app?unknown=1', '/app?preset=company&preset=other',
      '/app?preset[nested]=1', '/app?preset=bad%00val', '/assets/config.js?foo=1',
      '/assets/homebase.css?v=1&v=2', '/assets/config.js?v=../secret',
    ];
    for (const q of badQueries) {
      const res = await rawRequest(port, 'GET', `/api/business-experience${q}`);
      assert.equal(res.status, 400, `expected 400 for ${q}`);
      assertNoStore(res, `400 ${q}`);
      assert.equal(JSON.parse(res.buf.toString('utf8')).error, 'invalid_query');
    }

    for (const routePath of ['/', '/app', '/assets/config.js', '/assets/homebase.css']) {
      for (const verb of ['POST', 'PUT', 'PATCH', 'DELETE']) {
        const res = await rawRequest(port, verb, `/api/business-experience${routePath}`);
        assert.equal(res.status, 405, `${verb} ${routePath}`);
        assert.equal(res.headers.allow, 'GET, HEAD', `${verb} ${routePath} Allow`);
        assertNoStore(res, `405 ${verb} ${routePath}`);
      }
    }
    for (const badPath of ['/assets/company.css', '/assets/..%2Foshal-app.yaml', '/nonexistent']) {
      const res = await rawRequest(port, 'GET', `/api/business-experience${badPath}`);
      assert.equal(res.status, 404, `404 ${badPath}`);
      assertNoStore(res, `404 ${badPath}`);
    }
  });
});
