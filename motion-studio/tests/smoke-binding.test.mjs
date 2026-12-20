import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Module, { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadYamlText, resolveToolchain } from '../../scripts/security/auth-migration-yaml.mjs';
import { httpPermissions } from '../../scripts/security/auth-migration-routes.mjs';

const PKG_ROOT = resolve(fileURLToPath(import.meta.url), '..', '..');
const REPO_ROOT = resolve(PKG_ROOT, '..');
const require = createRequire(import.meta.url);

/** @description Invoke a single GET / route handler on a router stack with mock req/res. */
function invokeSmokeRouter(router) {
  const layer = router.stack.find((item) => item.route?.path === '/' && item.route.methods?.get);
  assert.ok(layer, 'package-smoke router must mount GET /');
  let status = 200;
  let payload = null;
  const res = {
    status(code) { status = code; return res; },
    json(body) { payload = body; return res; },
  };
  layer.route.stack[0].handle({}, res, () => {});
  return { status, payload };
}

test('motion-studio binds GET /_smoke unambiguously to existing project.view grant', () => {
  const manifest = loadYamlText(readFileSync(join(PKG_ROOT, 'oshal-app.yaml'), 'utf8'), 'motion-studio/oshal-app.yaml', REPO_ROOT);
  const catalog = loadYamlText(readFileSync(join(PKG_ROOT, 'authorization.yaml'), 'utf8'), 'motion-studio/authorization.yaml', REPO_ROOT);
  const mounts = (manifest.routes || []).map((route) => route.mountPath).filter(Boolean);
  assert.ok(mounts.includes('/api/motion-studio/_smoke'), 'manifest mounts /api/motion-studio/_smoke');
  const resolved = httpPermissions(catalog, mounts, 'GET', '/api/motion-studio/_smoke');
  assert.equal(resolved.status, 'ok', 'GET /api/motion-studio/_smoke must resolve unambiguously');
  assert.deepEqual(resolved.allOf, ['project.view']);
  assert.ok(catalog.permissions['project.view'], 'reuses existing project.view permission');
});

test('motion-studio package-smoke handler reports ready manifest identity', () => {
  const toolchain = resolveToolchain(REPO_ROOT);
  if (!toolchain) return;
  const tcModules = join(toolchain.dir, 'node_modules');
  if (!String(process.env.NODE_PATH || '').split(':').includes(tcModules)) {
    process.env.NODE_PATH = process.env.NODE_PATH ? `${tcModules}:${process.env.NODE_PATH}` : tcModules;
    Module._initPaths();
  }
  const manifest = loadYamlText(readFileSync(join(PKG_ROOT, 'oshal-app.yaml'), 'utf8'), 'motion-studio/oshal-app.yaml', REPO_ROOT);
  const { createPackageSmokeRoutes } = require(join(PKG_ROOT, 'routes', 'package-smoke.js'));
  const router = createPackageSmokeRoutes({ appPackageDir: PKG_ROOT });
  const { status, payload } = invokeSmokeRouter(router);
  assert.equal(status, 200);
  assert.equal(payload.status, 'ready');
  assert.equal(payload.package, 'motion-studio');
  assert.equal(payload.version, String(manifest.version));
  assert.equal(payload.manifest, 'verified');
});
