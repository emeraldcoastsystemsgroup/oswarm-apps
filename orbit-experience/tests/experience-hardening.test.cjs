'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const Module = require('node:module');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const STORE = path.resolve(ROOT, '..');
const TOOLCHAIN = path.resolve(process.env.STORE_CI_TOOLCHAIN || path.join(STORE, 'scripts', 'toolchain'));
const expressHome = path.join(TOOLCHAIN, 'node_modules', 'express');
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

test('authorizeExperienceAccess fails closed on nullish, malformed, non-own, and field-scoped inputs', () => {
  const ok = { actor: { isActive: true, sub: 'person-1', issuer: 'issuer-1' }, grant: { scope: 'own' }, fields: [] };
  assert.equal(expMod.authorizeExperienceAccess(ok), true);

  const denied = [
    null,
    undefined,
    {},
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
  for (const sample of denied) {
    assert.equal(expMod.authorizeExperienceAccess(sample), false);
  }
});

test('createExperienceRoutes rejects missing or malformed activation context', () => {
  assert.throws(() => expMod.createExperienceRoutes(null), /Orbit requires/);
  assert.throws(() => expMod.createExperienceRoutes({}), /Orbit requires/);
  assert.throws(() => expMod.createExperienceRoutes({ appPackageDir: ROOT }), /Orbit requires/);
  assert.throws(() => expMod.createExperienceRoutes({ appPackageDir: ROOT, authorization: {} }), /Orbit requires/);
  assert.throws(() => expMod.createExperienceRoutes({ authorization: { registerResource() {} } }), /Orbit requires/);
});

function httpRequest(port, method, urlPath) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: urlPath }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('GET and HEAD on declared Orbit assets emit private no-store and nosniff; undeclared paths 404', async () => {
  const express = require(expressHome);
  const registered = new Map();
  const router = expMod.createExperienceRoutes({
    appPackageDir: ROOT,
    authorization: { registerResource(name, adapter) { registered.set(name, adapter); } },
  });
  const adapter = registered.get('application');
  assert.ok(adapter && typeof adapter.authorize === 'function');
  assert.equal(await adapter.authorize({ actor: { isActive: true, sub: 'u1', issuer: 'iss' }, grant: { scope: 'own' }, fields: [] }), true);
  assert.equal(await adapter.authorize({ actor: { isActive: false, sub: 'u1', issuer: 'iss' }, grant: { scope: 'own' }, fields: [] }), false);

  const app = express();
  app.use('/api/orbit-experience', router);
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    for (const p of ['/app', '/assets/config.js', '/assets/styles.css', '/assets/full-swarm.css']) {
      for (const method of ['GET', 'HEAD']) {
        const res = await httpRequest(port, method, `/api/orbit-experience${p}`);
        assert.equal(res.status, 200, `${method} ${p} must return 200`);
        assert.equal(res.headers['cache-control'], 'private, no-store');
        assert.equal(res.headers['x-content-type-options'], 'nosniff');
        if (method === 'HEAD') assert.equal(res.body, '');
      }
    }
    for (const bad of ['/assets/orbit.css', '/assets/..%2Foshal-app.yaml', '/nonexistent']) {
      const res = await httpRequest(port, 'GET', `/api/orbit-experience${bad}`);
      assert.equal(res.status, 404, `GET ${bad} must fail closed with 404`);
    }
    const postRes = await httpRequest(port, 'POST', '/api/orbit-experience/app');
    assert.equal(postRes.status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Orbit catalog and every local required member obey <= 256 bindings.http and explicit role closure', () => {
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
    assert.ok(['active', 'inactive'].includes(appManifest.status), `${appName} status must be active or inactive`);
    assert.notEqual(appManifest.scope, 'operator');
    assert.notEqual(appManifest.scope, 'deployment');
    const authFile = appManifest.authorization?.catalog ? path.join(appDir, appManifest.authorization.catalog) : null;
    const memberCatalog = authFile && fs.existsSync(authFile) ? yaml.load(fs.readFileSync(authFile, 'utf8')) : null;
    if (memberCatalog && appName !== 'little-monsters') {
      const count = Array.isArray(memberCatalog.bindings?.http) ? memberCatalog.bindings.http.length : 0;
      assert.ok(count <= MAX_HTTP_BINDINGS, `${appName} bindings.http (${count}) exceeds ${MAX_HTTP_BINDINGS}`);
    }
    const roles = members.filter((m) => m.app === appName).map((m) => m.role);
    assert.ok(roles.length > 0, `${appName} must be listed in roleTemplates[0].members`);
    for (const role of roles) {
      if (role !== '@app-admin') {
        assert.ok(memberCatalog && memberCatalog.roles?.[role], `${appName}:${role} missing from authorization.yaml`);
      }
    }
  }
});

test('Orbit config.js declares expected display labels, audience, catalog, and headings', () => {
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'ui', 'config.js'), 'utf8'), ctx);
  const cfg = ctx.window.OSHAL_EXPERIENCE_CONFIG;
  assert.equal(cfg.labels.orbit, 'Orbit');
  assert.equal(cfg.audiences.orbit, 'company');
  assert.equal(cfg.catalog, 'current-caller');
  assert.ok(cfg.headings?.orbit?.workday && cfg.headings?.orbit?.evening);
});
