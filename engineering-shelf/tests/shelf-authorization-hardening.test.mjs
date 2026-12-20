import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const store = path.resolve(root, '..');
const toolchain = path.resolve(process.env.STORE_CI_TOOLCHAIN || path.join(store, 'scripts', 'toolchain'));
const need = createRequire(path.join(toolchain, 'package.json'));
const yaml = need('js-yaml');
const MAX_HTTP_BINDINGS = 256;

function loadCompiled(file) {
  const expressHome = path.join(toolchain, 'node_modules', 'express');
  const Module = need('node:module');
  const resolve = Module._resolveFilename;
  Module._resolveFilename = function resolveExpress(req, ...rest) {
    return resolve.call(this, req === 'express' ? expressHome : req, ...rest);
  };
  try { return need(path.join(root, 'routes', file)); } finally { Module._resolveFilename = resolve; }
}

const shelf = loadCompiled('shelf-routes.js');
const smoke = loadCompiled('package-smoke.js');
const manifest = yaml.load(fs.readFileSync(path.join(root, 'oshal-app.yaml'), 'utf8'));
const catalog = yaml.load(fs.readFileSync(path.join(root, 'authorization.yaml'), 'utf8'));

test('authorizeShelfAccess fails closed on nullish, non-boolean, non-string, wrong-scope, and non-array inputs', () => {
  const valid = { actor: { isActive: true, sub: 'person-1', issuer: 'issuer-1' }, grant: { scope: 'own' }, fields: [] };
  assert.equal(shelf.authorizeShelfAccess(valid), true);

  const denied = [
    null,
    undefined,
    {},
    { actor: null, grant: { scope: 'own' }, fields: [] },
    { actor: { isActive: true, sub: 'person-1', issuer: 'issuer-1' }, grant: null, fields: [] },
    { actor: { isActive: 'true', sub: 'person-1', issuer: 'issuer-1' }, grant: { scope: 'own' }, fields: [] },
    { actor: { isActive: 1, sub: 'person-1', issuer: 'issuer-1' }, grant: { scope: 'own' }, fields: [] },
    { actor: { isActive: false, sub: 'person-1', issuer: 'issuer-1' }, grant: { scope: 'own' }, fields: [] },
    { actor: { isActive: true, sub: 42, issuer: 'issuer-1' }, grant: { scope: 'own' }, fields: [] },
    { actor: { isActive: true, sub: '   ', issuer: 'issuer-1' }, grant: { scope: 'own' }, fields: [] },
    { actor: { isActive: true, sub: 'person-1', issuer: '' }, grant: { scope: 'own' }, fields: [] },
    { actor: { isActive: true, sub: 'person-1', issuer: null }, grant: { scope: 'own' }, fields: [] },
    { actor: { isActive: true, sub: 'person-1', issuer: 'issuer-1' }, grant: { scope: 'tenant' }, fields: [] },
    { actor: { isActive: true, sub: 'person-1', issuer: 'issuer-1' }, grant: { scope: 'global' }, fields: [] },
    { actor: { isActive: true, sub: 'person-1', issuer: 'issuer-1' }, grant: { scope: 'own' }, fields: null },
    { actor: { isActive: true, sub: 'person-1', issuer: 'issuer-1' }, grant: { scope: 'own' }, fields: 'none' },
    { actor: { isActive: true, sub: 'person-1', issuer: 'issuer-1' }, grant: { scope: 'own' }, fields: ['title'] },
    { actor: { isActive: true, sub: 'person-1\u0000admin', issuer: 'issuer-1' }, grant: { scope: 'own' }, fields: [] },
    { actor: { isActive: true, sub: 'person-1\r\nX: 1', issuer: 'issuer-1' }, grant: { scope: 'own' }, fields: [] },
    { actor: { isActive: true, sub: ' person-1 ', issuer: 'issuer-1' }, grant: { scope: 'own' }, fields: [] },
    { actor: { isActive: true, sub: 'p'.repeat(257), issuer: 'issuer-1' }, grant: { scope: 'own' }, fields: [] },
    { actor: { isActive: true, sub: 'person-1', issuer: 'issuer-1\u007f' }, grant: { scope: 'own' }, fields: [] },
    { actor: { isActive: true, sub: 'person-1', issuer: 'issuer-1', state: 'revoked' }, grant: { scope: 'own' }, fields: [] },
    { actor: { isActive: true, sub: 'person-1', issuer: 'issuer-1', revoked: true }, grant: { scope: 'own' }, fields: [] },
    { actor: { isActive: true, sub: 'person-1', issuer: 'issuer-1', disabled: true }, grant: { scope: 'own' }, fields: [] },
    { actor: { isActive: true, sub: 'person-1', issuer: 'issuer-1', kind: 'service' }, grant: { scope: 'own' }, fields: [] },
    { actor: { isActive: true, sub: 'person-1', issuer: 'issuer-1' }, grant: { scope: 'own', permission: 'admin.all' }, fields: [] },
    { actor: { isActive: true, sub: 'person-1', issuer: 'issuer-1' }, grant: { scope: 'own', resource: 'other' }, fields: [] },
    { actor: { isActive: true, sub: 'person-1', issuer: 'issuer-1' }, grant: { scope: 'own' }, resource: 'other', fields: [] },
    { actor: { isActive: true, sub: 'person-1', issuer: 'issuer-1' }, grant: { scope: 'own' }, fields: [], headers: { 'X-User-Id': 'spoof' } },
    { actor: { isActive: true, sub: 'person-1', issuer: 'issuer-1' }, grant: { scope: 'own' }, fields: [], headers: { 'x-oshal-tenant-id': 't-2' } },
  ];
  for (const input of denied) {
    assert.equal(shelf.authorizeShelfAccess(input), false, `expected false for ${JSON.stringify(input)}`);
  }
  assert.equal(shelf.isSafeIdentityToken('person-1'), true);
  assert.equal(shelf.isSafeIdentityToken('person-1\u0000'), false);
  assert.equal(shelf.hasCallerOverrideHeader({ 'X-Forwarded-User': 'bob' }), true);
  assert.equal(shelf.hasCallerOverrideHeader({ accept: 'application/json' }), false);
});

test('createShelfRoutes rejects missing or malformed authorization ports before returning a router', () => {
  for (const badCtx of [null, undefined, {}, { authorization: null }, { authorization: {} }]) {
    assert.throws(() => shelf.createShelfRoutes(badCtx), /requires application authorization/);
  }
});

test('shelf and member catalogs stay strictly within oshald 256 bindings.http ceiling and admit scan-to-print exports', () => {
  assert.ok(catalog.bindings.http.length <= MAX_HTTP_BINDINGS, `engineering-shelf bindings.http=${catalog.bindings.http.length} <= 256`);
  const scanCatalog = yaml.load(fs.readFileSync(path.join(store, 'scan-to-print', 'authorization.yaml'), 'utf8'));
  assert.ok(scanCatalog.bindings.http.length <= MAX_HTTP_BINDINGS, `scan-to-print bindings.http=${scanCatalog.bindings.http.length} <= 256`);
  const makerGrants = new Set(scanCatalog.roles.maker.grants.map((g) => g.permission));
  for (const [method, routePath] of [['GET', '/summary'], ['GET', '/exports/jobs'], ['HEAD', '/exports/jobs']]) {
    const binding = scanCatalog.bindings.http.find((b) => b.method === method && b.path === routePath);
    assert.ok(binding, `scan-to-print binds ${method} ${routePath}`);
    for (const perm of binding.allOf) {
      assert.ok(makerGrants.has(perm), `scan-to-print maker role grants ${perm} for ${method} ${routePath}`);
    }
  }
});

test('composed readiness mount handles HEAD cleanly and refuses PUT, PATCH, DELETE, POST with 404', async () => {
  const express = need(path.join(toolchain, 'node_modules', 'express'));
  const registered = {};
  const adapterRouter = shelf.createShelfRoutes({
    authorization: { registerResource: (name, adapter) => { registered[name] = adapter; } },
  });
  assert.equal(await registered.shelf.authorize(null), false, 'registered adapter fails closed on null');
  const shared = express.Router();
  shared.use(smoke.createPackageSmokeRoutes({ appPackageDir: root }));
  shared.use(adapterRouter);
  const app = express();
  app.use('/api/engineering-shelf/_smoke', shared);
  const server = http.createServer(app);
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    const head = await fetch(`${base}/api/engineering-shelf/_smoke`, { method: 'HEAD' });
    assert.equal(head.status, 200);
    assert.equal(await head.text(), '');
    const get = await fetch(`${base}/api/engineering-shelf/_smoke`);
    assert.deepEqual([get.status, (await get.json()).version], [200, manifest.version]);
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      assert.equal((await fetch(`${base}/api/engineering-shelf/_smoke`, { method })).status, 404, `${method} refused`);
    }
  } finally {
    await new Promise((done) => server.close(done));
  }
});
