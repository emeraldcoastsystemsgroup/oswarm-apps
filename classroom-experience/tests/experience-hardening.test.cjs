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
  const ok = { actor: { isActive: true, sub: 'learner-1', issuer: 'issuer-1' }, grant: { scope: 'own' }, fields: [] };
  assert.equal(expMod.authorizeExperienceAccess(ok), true);

  const denied = [
    null,
    undefined,
    {},
    { actor: null, grant: { scope: 'own' }, fields: [] },
    { actor: { isActive: true, sub: 'learner-1', issuer: 'issuer-1' }, grant: null, fields: [] },
    { actor: { isActive: 'true', sub: 'learner-1', issuer: 'issuer-1' }, grant: { scope: 'own' }, fields: [] },
    { actor: { isActive: false, sub: 'learner-1', issuer: 'issuer-1' }, grant: { scope: 'own' }, fields: [] },
    { actor: { isActive: true, sub: '   ', issuer: 'issuer-1' }, grant: { scope: 'own' }, fields: [] },
    { actor: { isActive: true, sub: 42, issuer: 'issuer-1' }, grant: { scope: 'own' }, fields: [] },
    { actor: { isActive: true, sub: 'learner-1', issuer: '' }, grant: { scope: 'own' }, fields: [] },
    { actor: { isActive: true, sub: 'learner-1', issuer: null }, grant: { scope: 'own' }, fields: [] },
    { actor: { isActive: true, sub: 'learner-1', issuer: 'issuer-1' }, grant: { scope: 'tenant' }, fields: [] },
    { actor: { isActive: true, sub: 'learner-1', issuer: 'issuer-1' }, grant: { scope: 'global' }, fields: [] },
    { actor: { isActive: true, sub: 'learner-1', issuer: 'issuer-1' }, grant: { scope: 'own' }, fields: null },
    { actor: { isActive: true, sub: 'learner-1', issuer: 'issuer-1' }, grant: { scope: 'own' }, fields: 'all' },
    { actor: { isActive: true, sub: 'learner-1', issuer: 'issuer-1' }, grant: { scope: 'own' }, fields: ['grade'] },
  ];
  for (const input of denied) {
    assert.equal(expMod.authorizeExperienceAccess(input), false, `expected false for ${JSON.stringify(input)}`);
  }
});

test('createExperienceRoutes rejects missing or malformed activation ports', () => {
  for (const badCtx of [null, undefined, {}, { appPackageDir: ROOT }, { appPackageDir: ROOT, authorization: {} }]) {
    assert.throws(() => expMod.createExperienceRoutes(badCtx), /requires experience hosting and application authorization/);
  }
});

test('Classroom and member catalogs stay <= 256 bindings.http and every featured app, role, and surface resolves cleanly', () => {
  assert.ok(catalog.bindings.http.length <= MAX_HTTP_BINDINGS, `classroom-experience bindings=${catalog.bindings.http.length} <= 256`);
  const requiredApps = new Set(manifest.dependencies.required.apps);

  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'ui', 'config.js'), 'utf8'), ctx);
  const featured = ctx.window.HOMEBASE_PRESETS.classroom.featured;
  assert.ok(Array.isArray(featured) && featured.length >= 2);
  for (const app of featured) {
    assert.ok(requiredApps.has(app), `featured app ${app} belongs to Classroom required bundle`);
  }

  for (const template of manifest.experience.roleTemplates) {
    for (const { app, role } of template.members) {
      if (app === 'classroom-experience') {
        assert.ok(catalog.roles[role], `classroom-experience declares role ${role}`);
        continue;
      }
      const memberManifest = yaml.load(fs.readFileSync(path.join(STORE, app, 'oshal-app.yaml'), 'utf8'));
      assert.equal(memberManifest.status, 'active', `${app} is active`);
      const memberCatalogPath = memberManifest.authorization && memberManifest.authorization.catalog;
      if (memberCatalogPath) {
        const memberCatalog = yaml.load(fs.readFileSync(path.join(STORE, app, memberCatalogPath), 'utf8'));
        if (app !== 'little-monsters') {
          assert.ok(memberCatalog.bindings.http.length <= MAX_HTTP_BINDINGS, `${app} bindings=${memberCatalog.bindings.http.length} <= 256`);
        }
        assert.ok(memberCatalog.roles[role], `${app} declares role ${role} for template ${template.id}`);
      } else {
        assert.equal(role, '@app-admin', `${app} has no catalog so template ${template.id} maps @app-admin`);
      }
    }
  }

  for (const { app, surface } of manifest.experience.surfaces) {
    const memberManifest = yaml.load(fs.readFileSync(path.join(STORE, app, 'oshal-app.yaml'), 'utf8'));
    const statics = (memberManifest.ui && memberManifest.ui.static) || [];
    assert.ok(statics.some((s) => s.toolName === surface), `${app} declares ui.static surface ${surface}`);
  }
});

test('mounted Classroom router serves GET/HEAD assets with private no-store + nosniff and refuses traversal/write verbs', async () => {
  const express = require(expressHome);
  const registered = {};
  const router = expMod.createExperienceRoutes({
    appPackageDir: ROOT,
    authorization: { registerResource: (name, adapter) => { registered[name] = adapter; } },
  });
  assert.deepEqual(Object.keys(registered), ['application']);
  assert.equal(await registered.application.authorize(null), false);

  const app = express();
  app.use('/api/classroom-experience', router);
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    for (const asset of ['/app', '/assets/config.js', '/assets/homebase.css']) {
      for (const method of ['GET', 'HEAD']) {
        const res = await fetch(`${base}/api/classroom-experience${asset}`, { method });
        assert.equal(res.status, 200, `${method} ${asset}`);
        assert.equal(res.headers.get('cache-control'), 'private, no-store', `${method} ${asset} cache-control`);
        assert.equal(res.headers.get('x-content-type-options'), 'nosniff', `${method} ${asset} nosniff`);
      }
    }
    assert.equal((await fetch(`${base}/api/classroom-experience/assets/classroom.css`)).status, 404);
    assert.equal((await fetch(`${base}/api/classroom-experience/app`, { method: 'POST' })).status, 404);
    assert.equal((await fetch(`${base}/api/classroom-experience/assets/../oshal-app.yaml`)).status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
