import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkCatalogLimits, checkStoreParity } from './check-auth-migration-parity.mjs';
import { loadYamlText, parseYamlSubset, resolveToolchain } from './auth-migration-yaml.mjs';
import { bindingsOverlap, httpPermissions } from './auth-migration-routes.mjs';

const REPO_ROOT = resolve(fileURLToPath(import.meta.url), '..', '..', '..');

/** @description Create an isolated temporary store fixture containing one valid authorized package. */
function makeFixtureStore(t, overrides = {}) {
  const root = mkdtempSync(join(tmpdir(), 'oshal-auth-mig-parity-'));
  t.after(() => { assert.equal(dirname(root), tmpdir()); rmSync(root, { recursive: true, force: true }); });
  const appDir = join(root, 'demo');
  mkdirSync(join(appDir, 'migrations'), { recursive: true });
  mkdirSync(join(appDir, 'routes'), { recursive: true });
  writeFileSync(join(appDir, 'migrations', '001-init.sql'), 'CREATE TABLE IF NOT EXISTS demo_items (id text primary key);\n');
  writeFileSync(join(appDir, 'routes', 'demo-routes.js'), overrides.routeCode || DEFAULT_DEMO_ROUTE);
  writeFileSync(join(appDir, 'routes', 'smoke.js'), DEFAULT_SMOKE_ROUTE);
  writeFileSync(join(appDir, 'oshal-app.yaml'), overrides.manifest || DEFAULT_MANIFEST);
  writeFileSync(join(appDir, 'authorization.yaml'), overrides.catalog || DEFAULT_CATALOG);
  return { root, appDir };
}

const DEFAULT_DEMO_ROUTE = [
  "'use strict';",
  'function createDemoRoutes() {',
  '  return { routes: [{ method: "GET", pathStr: "/items" }, { method: "POST", pathStr: "/items/:id/run" }] };',
  '}',
  'module.exports = { createDemoRoutes };',
  '',
].join('\n');

const DEFAULT_SMOKE_ROUTE = [
  "'use strict';",
  'function createSmokeRoutes() {',
  '  return { routes: [{ method: "GET", pathStr: "/" }] };',
  '}',
  'module.exports = { createSmokeRoutes };',
  '',
].join('\n');

const DEFAULT_MANIFEST = [
  'name: demo',
  'version: 1.0.0',
  'authorization:',
  '  version: 1',
  '  catalog: authorization.yaml',
  '  roleTemplates:',
  '    - id: editor',
  '      version: 1',
  '      label: Demo Editor',
  '      members:',
  '        - { app: demo, role: editor }',
  'migrations:',
  '  - migrations/001-init.sql',
  'routes:',
  '  - { module: routes/smoke.js, factory: createSmokeRoutes, mountPath: /api/demo/_smoke, auth: service }',
  '  - { module: routes/demo-routes.js, factory: createDemoRoutes, mountPath: /api/demo, auth: oidc }',
  'smoke:',
  '  - { name: package-readiness, method: GET, path: /api/demo/_smoke, auth: service }',
  'summary:',
  '  path: /api/demo/items',
  'tools:',
  '  - name: demo-run',
  '    executor:',
  '      apiEndpoint: "POST /api/demo/items/{id}/run"',
  'bots:',
  '  - { name: demo-bot, agentId: 11111111-1111-4111-8111-111111111111 }',
  '',
].join('\n');

const DEFAULT_CATALOG = [
  'version: 1',
  'resources:',
  '  items: { scopes: [own] }',
  'permissions:',
  '  items.read: { resource: items, effect: read, minimumTier: viewer }',
  '  items.write: { resource: items, effect: write, minimumTier: editor }',
  'roles:',
  '  editor:',
  '    tier: editor',
  '    grants:',
  '      - { permission: items.read, scope: own }',
  '      - { permission: items.write, scope: own }',
  'bindings:',
  '  http:',
  '    - { id: smoke, method: GET, path: /_smoke, allOf: [items.read] }',
  '    - { id: list-items, method: GET, path: /items, allOf: [items.read] }',
  '    - { id: run-item, method: POST, path: /items/:id/run, allOf: [items.read, items.write] }',
  '  tools:',
  '    - { id: demo-run, allOf: [items.read, items.write] }',
  '  bots:',
  '    - { id: 11111111-1111-4111-8111-111111111111, allOf: [items.read] }',
  '',
].join('\n');

test('live store passes migration-manifest and authorization binding parity in built-in zero-dep mode', async () => {
  const result = await checkStoreParity(REPO_ROOT, { forceBuiltin: true });
  assert.deepEqual(result.violations, []);
  assert.ok(result.packages >= 90, `expected >= 90 packages, saw ${result.packages}`);
  assert.ok(result.migratedPackages >= 55, `expected >= 55 migrated packages, saw ${result.migratedPackages}`);
  assert.ok(result.authorizedPackages >= 35, `expected >= 35 authorized packages, saw ${result.authorizedPackages}`);
});

test('live store passes full dynamic route parity and built-in YAML agrees with js-yaml when toolchain is present', async () => {
  const toolchain = resolveToolchain(REPO_ROOT);
  if (!toolchain) {
    // Bare checkout without scripts/toolchain still proves built-in mode over all packages.
    const bare = await checkStoreParity(REPO_ROOT, { forceBuiltin: true });
    assert.deepEqual(bare.violations, []);
    return;
  }
  const result = await checkStoreParity(REPO_ROOT, { requireDynamic: true });
  assert.deepEqual(result.violations, []);
  assert.ok(result.dynamicRoutesChecked >= 1400, `expected >= 1400 routes, saw ${result.dynamicRoutesChecked}`);

  const apps = readdirSync(REPO_ROOT, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(REPO_ROOT, entry.name, 'oshal-app.yaml')))
    .map((entry) => entry.name)
    .sort();
  for (const app of apps) {
    const manifestText = readFileSync(join(REPO_ROOT, app, 'oshal-app.yaml'), 'utf8');
    const jsManifest = loadYamlText(manifestText, `${app}/oshal-app.yaml`, REPO_ROOT);
    const biManifest = parseYamlSubset(manifestText, `${app}/oshal-app.yaml`);
    assert.deepEqual(biManifest.migrations ?? [], jsManifest.migrations ?? [], `${app} migrations mismatch`);
    if (jsManifest.authorization) {
      const catRel = jsManifest.authorization.catalog || 'authorization.yaml';
      const catText = readFileSync(join(REPO_ROOT, app, catRel), 'utf8');
      const jsCat = loadYamlText(catText, `${app}/${catRel}`, REPO_ROOT);
      const biCat = parseYamlSubset(catText, `${app}/${catRel}`);
      assert.deepEqual(biCat.bindings, jsCat.bindings, `${app} authorization bindings mismatch`);
      assert.deepEqual(Object.keys(biCat.permissions || {}).sort(), Object.keys(jsCat.permissions || {}).sort(), `${app} permissions mismatch`);
      assert.deepEqual(Object.keys(biCat.roles || {}).sort(), Object.keys(jsCat.roles || {}).sort(), `${app} roles mismatch`);
    }
  }
});

test('migration parity refuses undeclared forward SQL, missing files, duplicates, and invalid native skips', async (t) => {
  const base = makeFixtureStore(t);
  assert.deepEqual((await checkStoreParity(base.root, { forceBuiltin: true })).violations, []);

  // Undeclared forward SQL file (payroll 2.4.4 failure class)
  writeFileSync(join(base.appDir, 'migrations', '002-extra.sql'), 'CREATE TABLE demo_extra (id text);\n');
  const undeclared = await checkStoreParity(base.root, { forceBuiltin: true });
  assert.ok(undeclared.violations.some((v) => v.includes('undeclared forward migration on disk: migrations/002-extra.sql')));
  rmSync(join(base.appDir, 'migrations', '002-extra.sql'));

  // Reviewed non-forward teardown uninstall.sql passes only when containing DROP TABLE
  writeFileSync(join(base.appDir, 'migrations', 'uninstall.sql'), 'DROP TABLE IF EXISTS demo_items;\n');
  assert.deepEqual((await checkStoreParity(base.root, { forceBuiltin: true })).violations, []);
  writeFileSync(join(base.appDir, 'migrations', 'uninstall.sql'), 'CREATE TABLE sneaky (id text);\n');
  const fakeUninstall = await checkStoreParity(base.root, { forceBuiltin: true });
  assert.ok(fakeUninstall.violations.some((v) => v.includes('migrations/uninstall.sql')));
  rmSync(join(base.appDir, 'migrations', 'uninstall.sql'));

  // Missing declared migration, duplicate migration, and invalid nativeMigrations skip
  const broken = makeFixtureStore(t, {
    manifest: [
      'name: demo',
      'version: 1.0.0',
      'migrations:',
      '  - migrations/001-init.sql',
      '  - migrations/001-init.sql',
      '  - migrations/999-missing.sql',
      'nativeMigrations:',
      '  - { id: migrations/888-ghost.sql, native: skip, reason: "" }',
      '',
    ].join('\n'),
  });
  rmSync(join(broken.appDir, 'authorization.yaml'));
  const res = await checkStoreParity(broken.root, { forceBuiltin: true });
  assert.ok(res.violations.some((v) => v.includes('duplicate declared migration')));
  assert.ok(res.violations.some((v) => v.includes('declared migration missing on disk: migrations/999-missing.sql')));
  assert.ok(res.violations.some((v) => v.includes('nativeMigrations references undeclared migration')));
  assert.ok(res.violations.some((v) => v.includes('must include a non-empty reason')));
});

test('authorization parity refuses missing smoke, overlapping HTTP bindings, tool mismatches, and unbound bots', async (t) => {
  // Missing /_smoke binding (motion-studio failure class)
  const noSmoke = makeFixtureStore(t, {
    catalog: [
      'version: 1',
      'resources:',
      '  items: { scopes: [own] }',
      'permissions:',
      '  items.read: { resource: items, effect: read, minimumTier: viewer }',
      '  items.write: { resource: items, effect: write, minimumTier: editor }',
      'roles:',
      '  editor: { tier: editor, grants: [{ permission: items.read, scope: own }, { permission: items.write, scope: own }] }',
      'bindings:',
      '  http:',
      '    - { id: list-items, method: GET, path: /items, allOf: [items.read] }',
      '    - { id: run-item, method: POST, path: /items/:id/run, allOf: [items.read, items.write] }',
      '    - { id: overlap-item, method: POST, path: /items/special/run, allOf: [items.read, items.write] }',
      '  tools:',
      '    - { id: demo-run, allOf: [items.read] }',
      '  bots: []',
      '',
    ].join('\n'),
  });
  const res = await checkStoreParity(noSmoke.root, { forceBuiltin: true });
  assert.ok(res.violations.some((v) => v.includes('unbound smoke[package-readiness] (GET /api/demo/_smoke)')));
  assert.ok(res.violations.some((v) => v.includes('overlapping HTTP bindings run-item and overlap-item')));
  assert.ok(res.violations.some((v) => v.includes('tool demo-run permissions [items.read] do not match route')));
  assert.ok(res.violations.some((v) => v.includes('manifest bot demo-bot')));
});

test('dynamic route parity catches unbound mounted routes (create 1.20.20 class) and honors anonymousRoutes', async (t) => {
  const stubToolchain = resolveToolchain(REPO_ROOT) || { dir: REPO_ROOT, express: { Router: () => ({ stack: [] }) } };
  const unbound = makeFixtureStore(t, {
    routeCode: [
      "'use strict';",
      'function createDemoRoutes() {',
      '  return { routes: [',
      '    { method: "GET", pathStr: "/items" },',
      '    { method: "POST", pathStr: "/items/:id/run" },',
      '    { method: "GET", pathStr: "/templates" },',
      '    { method: "POST", pathStr: "/templates/:id/projects" },',
      '  ] };',
      '}',
      'module.exports = { createDemoRoutes };',
      '',
    ].join('\n'),
  });
  const res = await checkStoreParity(unbound.root, { toolchainOverride: stubToolchain });
  assert.ok(res.violations.some((v) => v.includes('GET /api/demo/templates')));
  assert.ok(res.violations.some((v) => v.includes('POST /api/demo/templates/:id/projects')));

  const anon = makeFixtureStore(t, {
    routeCode: [
      "'use strict';",
      'function createDemoRoutes() {',
      '  return { routes: [',
      '    { method: "GET", pathStr: "/items" },',
      '    { method: "POST", pathStr: "/items/:id/run" },',
      '    { method: "GET", pathStr: "/public/:token/file.mp4" },',
      '  ] };',
      '}',
      'module.exports = { createDemoRoutes };',
      '',
    ].join('\n'),
    manifest: [
      'name: demo',
      'version: 1.0.0',
      'authorization:',
      '  version: 1',
      '  catalog: authorization.yaml',
      'migrations:',
      '  - migrations/001-init.sql',
      'routes:',
      '  - { module: routes/smoke.js, factory: createSmokeRoutes, mountPath: /api/demo/_smoke, auth: service }',
      '  - module: routes/demo-routes.js',
      '    factory: createDemoRoutes',
      '    mountPath: /api/demo',
      '    auth: oidc',
      '    anonymousRoutes:',
      '      - { method: GET, path: /public/:token/file.mp4 }',
      'smoke:',
      '  - { name: package-readiness, method: GET, path: /api/demo/_smoke, auth: service }',
      'tools:',
      '  - name: demo-run',
      '    executor:',
      '      apiEndpoint: "POST /api/demo/items/{id}/run"',
      'bots:',
      '  - { name: demo-bot, agentId: 11111111-1111-4111-8111-111111111111 }',
      '',
    ].join('\n'),
  });
  const anonRes = await checkStoreParity(anon.root, { toolchainOverride: stubToolchain });
  assert.deepEqual(anonRes.violations, []);
});

test('httpPermissions and bindingsOverlap mirror exact native oshald matching rules', () => {
  assert.equal(bindingsOverlap({ method: 'GET', path: '/a/:id' }, { method: 'GET', path: '/a/list' }), true);
  assert.equal(bindingsOverlap({ method: 'GET', path: '/a/:id' }, { method: 'POST', path: '/a/list' }), false);
  const catalog = {
    bindings: {
      http: [
        { id: 'root', method: 'GET', path: '/', allOf: ['app.read'] },
        { id: 'smoke', method: 'GET', path: '/_smoke', allOf: ['app.read'] },
      ],
    },
  };
  assert.equal(httpPermissions(catalog, ['/api/app', '/api/app/_smoke'], 'GET', '/api/app/_smoke').status, 'ambiguous');
  assert.equal(httpPermissions(catalog, ['/api/app'], 'GET', '/api/app/_smoke').status, 'ok');
});

test('authorization catalog limit guard enforces oshald 256-entry cap across lists, maps, and mountPaths', async (t) => {
  const makeHttpBindings = (count) => Array.from({ length: count }, (_, i) => ({
    id: `get-item-${i}`, method: 'GET', path: `/items/${i}`, allOf: ['items.read'],
  }));
  const okViolations = [];
  checkCatalogLimits('demo', { version: 1, bindings: { http: makeHttpBindings(256) } }, {}, okViolations);
  assert.deepEqual(okViolations, [], 'exact 256-entry list boundary passes');

  const overHttp = [];
  checkCatalogLimits('demo', { version: 1, bindings: { http: makeHttpBindings(257) } }, {}, overHttp);
  assert.ok(overHttp.some((v) => v.includes('authorization list bindings.http has 257 entries (exceeds oshald cap of 256)')));

  const overTools = [];
  checkCatalogLimits('demo', { version: 1, bindings: { tools: Array.from({ length: 257 }, (_, i) => ({ id: `t-${i}`, allOf: ['items.read'] })) } }, {}, overTools);
  assert.ok(overTools.some((v) => v.includes('authorization list bindings.tools has 257 entries (exceeds oshald cap of 256)')));

  const overPerms = [];
  const perms257 = Object.fromEntries(Array.from({ length: 257 }, (_, i) => [`p.${i}`, { resource: 'items', effect: 'read' }]));
  checkCatalogLimits('demo', { version: 1, permissions: perms257 }, {}, overPerms);
  assert.ok(overPerms.some((v) => v.includes('authorization map permissions has 257 entries (exceeds oshald cap of 256)')));

  const overMounts = [];
  checkCatalogLimits('demo', { version: 1 }, { authorization: { mountPaths: Array.from({ length: 257 }, (_, i) => `/api/d/${i}`) } }, overMounts);
  assert.ok(overMounts.some((v) => v.includes('authorization.mountPaths has 257 entries (exceeds oshald cap of 256)')));

  // End-to-end fixture store check: 257 HTTP bindings in authorization.yaml fails checkStoreParity.
  const extraHttp = Array.from({ length: 254 }, (_, i) => `    - { id: extra-${i}, method: GET, path: /extra/${i}, allOf: [items.read] }`).join('\n');
  const bloated = makeFixtureStore(t, {
    catalog: DEFAULT_CATALOG.replace(
      '    - { id: run-item, method: POST, path: /items/:id/run, allOf: [items.read, items.write] }',
      `    - { id: run-item, method: POST, path: /items/:id/run, allOf: [items.read, items.write] }\n${extraHttp}`,
    ),
  });
  const res = await checkStoreParity(bloated.root, { forceBuiltin: true });
  assert.ok(res.violations.some((v) => v.includes('bindings.http has 257 entries (exceeds oshald cap of 256)')));
});
