'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
test('Home owns its entry, skin and one exact configuration', () => {
  const context = { window: {} }; vm.runInNewContext(read('ui/config.js'), context);
  const presets = context.window.HOMEBASE_PRESETS;
  assert.deepEqual(Object.keys(presets), ['family']);
  assert.equal(presets.family.title, 'Today');
  assert.equal(presets.family.calendarHeading, "Today's Schedule");
  assert.deepEqual(Array.from(presets.family.modules.main).slice(0, 3), ['calendar', 'projects', 'apps']);
  assert.ok(presets.family.hosts.every(host => Array.isArray(host.surfaces) && !host.hiddenTools));
  const entry = read('ui/index.html');
  assert.match(entry, /\/api\/home-experience\/assets\/config\.js/);
  assert.match(entry, /data-experience-app="home-experience"/);
  assert.match(entry, /\/experience\/experience-hosts\.js/);
  assert.ok(entry.indexOf('/experience/homebase-modules.js') < entry.indexOf('/api/home-experience/assets/home-attention.js'));
  assert.ok(entry.indexOf('/api/home-experience/assets/home-attention.js') < entry.indexOf('/experience/homebase.js'));
  for (const file of ['src-routes/experience.ts', 'routes/experience.js']) assert.ok(read(file).includes("router.get('/assets/home-attention.js', send('home-attention.js'))"));
  assert.match(read('ui/family.css'), /data-skin="family"/);
});
test('declares reviewed lifecycle without granting household or school authority', () => {
  const manifest = read('oshal-app.yaml');
  assert.match(manifest, /experience-roles/); assert.match(manifest, /roleTemplates:/);
  assert.match(manifest, /app: purchasing\r?\n\s+role: '@app-admin'/);
  assert.doesNotMatch(manifest, /role: (parent|teacher|admin)\b/);
  assert.match(read('authorization.yaml'), /minimumTier: viewer/);
  assert.match(read('authorization.yaml'), /id: asset-get-home-attention-js\r?\n\s+method: GET\r?\n\s+path: \/assets\/home-attention\.js\r?\n\s+allOf:\r?\n\s+- app\.open/);
  assert.match(read('authorization.yaml'), /id: asset-head-home-attention-js\r?\n\s+method: HEAD\r?\n\s+path: \/assets\/home-attention\.js\r?\n\s+allOf:\r?\n\s+- app\.open/);
  assert.doesNotMatch(read('authorization.yaml'), /effect: (write|execute|delete)/);
  assert.doesNotMatch(read('routes/experience.js'), /\.query\(|INSERT|UPDATE|DELETE|createRole|grantRole/);
});
test('readiness and entry handlers parse without importing deployment modules', () => {
  for (const file of ['routes/experience.js', 'routes/package-smoke.js', 'ui/config.js', 'ui/home-attention.js']) new vm.Script(read(file), { filename: file });
});

test('attention composition is scoped to the exact Home document and retains other factory methods', () => {
  const modules = { roomTabs: () => 'Original tabs' }, shared = { create: () => modules, LOCATION_SETTINGS: '/original/settings' };
  const foreign = { window: { HOMEBASE_MODULES: shared }, document: { body: { dataset: { experienceApp: 'business-experience' } } } };
  vm.runInNewContext(read('ui/home-attention.js'), foreign);
  assert.equal(foreign.window.HOMEBASE_MODULES, shared);
  const home = { window: { HOMEBASE_MODULES: shared }, document: { body: { dataset: { experienceApp: 'home-experience' } } } };
  vm.runInNewContext(read('ui/home-attention.js'), home);
  assert.equal(home.window.HOMEBASE_MODULES.LOCATION_SETTINGS, shared.LOCATION_SETTINGS);
  assert.equal(home.window.HOMEBASE_MODULES.create({ key: 'company' }), modules);
  const state = { page: 'tasks' }, composed = home.window.HOMEBASE_MODULES.create({ key: 'family', state });
  assert.equal(composed.roomTabs(), 'Original tabs');
  state.page = 'files'; assert.equal(composed.roomTabs(), 'Original tabs');
  state.page = 'tool'; assert.equal(composed.roomTabs(), 'Original tabs');
});

/** Complete shipped role membership is an independent consumer contract, not a catalog mirror. */
test('each named application role includes the whole bundle without component selections', () => {
  const manifest = read('oshal-app.yaml');
  const required = ["purchasing", "home", "finance", "little-monsters", "movies", "spotify", "travel", "presentations", "calendar", "circuit-lab", "email-summarizer"];
  const dependencyBlock = manifest.slice(manifest.indexOf('dependencies:'), manifest.indexOf('authorization:'));
  const requiredRows = dependencyBlock.split('  optional:')[0].match(/^      - .+$/gm) || [];
  assert.deepEqual(requiredRows.map(row => row.trim().slice(2)), required);
  assert.match(dependencyBlock, /optional:\r?\n    apps: \[\]/);
  const roleBlock = manifest.slice(manifest.indexOf('  roleTemplates:'), manifest.indexOf('routes:'));
  const bundles = roleBlock.split(/    - id: /).slice(1);
  assert.deepEqual(bundles.map(row => row.split(/\r?\n/)[0]), ["adult", "child", "guest", "trial"]);
  for (const bundle of bundles) {
    const name = bundle.split(/\r?\n/)[0];
    assert.match(bundle, name === 'trial' ? /      version: 1\b/ : /      version: 4\b/);
    const apps = [...bundle.matchAll(/        - app: ([a-z0-9-]+)/g)].map(match => match[1]);
    assert.deepEqual(apps, ['home-experience', ...required]);
    assert.equal(new Set(apps).size, apps.length);
  }
});

test('household guest receives the same learning components with the ordinary student role', () => {
  const guest = read('oshal-app.yaml').split('    - id: guest')[1].split('    - id: trial')[0];
  assert.match(guest, /app: little-monsters\r?\n          role: student/);
  assert.match(guest, /app: circuit-lab\r?\n          role: '@app-admin'/);
  assert.doesNotMatch(guest, /role: (teacher|admin)\b/);
});

test('the Trial member uses the complete Home bundle with explicit lower roles', () => {
  const trial = read('oshal-app.yaml').split('    - id: trial')[1].split('routes:')[0];
  const members = [...trial.matchAll(/        - app: ([a-z0-9-]+)\r?\n          role: ([a-z-]+)/g)]
    .map(([, app, role]) => [app, role]);
  assert.deepEqual(Object.fromEntries(members), {
    'home-experience': 'adult', purchasing: 'app-editor', home: 'app-editor', finance: 'app-editor',
    'little-monsters': 'student', movies: 'app-editor', spotify: 'app-editor', travel: 'app-editor',
    presentations: 'editor', calendar: 'app-editor', 'circuit-lab': 'app-editor', 'email-summarizer': 'app-editor',
  });
  assert.doesNotMatch(trial, /role: .*admin/);
});

/** The Routines page reads schedules through window.OSHAL_LIVE_VIEWS; homebase-data.js refuses with routine_reader_missing without it. */
test('entry loads the shared routine reader before the homebase data client', () => {
  const scripts = [...read('ui/index.html').matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map(match => match[1]);
  const reader = scripts.indexOf('/experience/live-views.js');
  const data = scripts.indexOf('/experience/homebase-data.js');
  assert.ok(data >= 0, 'the entry loads /experience/homebase-data.js');
  assert.ok(reader >= 0, 'the entry loads /experience/live-views.js');
  assert.ok(reader < data, 'live-views.js loads before homebase-data.js');
});

/** Sweep 12: the docked frame's title reaches the concierge as the screen's name, so it is the application's own name. */
test('the page title is the application display name, nothing more', () => {
  const fsx = require('node:fs'), px = require('node:path'), dir = px.resolve(__dirname, '..');
  const name = fsx.readFileSync(px.join(dir, 'oshal-app.yaml'), 'utf8').match(/^displayName: *(.+)$/m)[1].trim();
  const title = fsx.readFileSync(px.join(dir, 'ui', 'index.html'), 'utf8').match(/<title>([^<]*)<\/title>/)[1];
  require('node:assert/strict').equal(title, name);
});

/** Required component changes must invalidate every incomplete enclosing role template. */
test('every template maps the real transitive dependency closure including personal Email', async () => {
  const { readManifestDependencies } = await import('../../scripts/manifest-dependencies.mjs');
  const store = path.dirname(root), required = new Set();
  const visit = (app) => {
    if (required.has(app)) return;
    required.add(app);
    const source = fs.readFileSync(path.join(store, app, 'oshal-app.yaml'), 'utf8');
    const parsed = readManifestDependencies(source, app);
    assert.deepEqual(parsed.problems, [], `${app} has readable dependency declarations`);
    for (const child of parsed.dependencies?.apps || []) visit(child);
  };
  visit(path.basename(root));
  assert.ok(required.has('email-summarizer'), 'the actual Little Monsters dependency reaches Email');
  const templates = read('oshal-app.yaml').split('  roleTemplates:')[1].split('routes:')[0].split(/    - id: /).slice(1);
  for (const template of templates) {
    const name = template.split(/\r?\n/)[0];
    const members = [...template.matchAll(/        - app: ([a-z0-9-]+)\r?\n          role: ['"]?([^'"\r\n]+)['"]?/g)];
    const mapped = members.map(member => member[1]);
    assert.deepEqual([...mapped].sort(), [...required].sort(), `${name} maps every actual required application exactly once`);
    const emailRole = name === 'trial' ? 'app-editor' : '@app-admin';
    assert.equal(members.find(member => member[1] === 'email-summarizer')?.[2], emailRole, `${name} maps Email's reviewed role`);
  }
});

/** Native import accepts exact role members only from the owner's explicit declarations. */
test('each template member is the owner or a directly declared application', async () => {
  const { readManifestDependencies } = await import('../../scripts/manifest-dependencies.mjs');
  const manifest = read('oshal-app.yaml');
  const parsed = readManifestDependencies(manifest, path.basename(root));
  assert.deepEqual(parsed.problems, []);
  const declared = new Set([path.basename(root), ...(parsed.dependencies?.apps || []), ...(parsed.dependencies?.optional?.apps || [])]);
  const templates = manifest.split('  roleTemplates:')[1].split('routes:')[0].split(/    - id: /).slice(1);
  for (const template of templates) {
    const name = template.split(/\r?\n/)[0];
    const members = [...template.matchAll(/        - app: ([a-z0-9-]+)\r?\n          role: ['"]?([^'"\r\n]+)['"]?/g)];
    for (const member of members) assert.ok(declared.has(member[1]), `${name}: ${member[1]} must be a directly declared application before native import`);
    assert.equal(new Set(members.map(member => `${member[1]}:${member[2]}`)).size, members.length, `${name} has distinct exact roles`);
  }
});

test('every mapped member role matches its package catalog contract and home-experience stays within the 256-entry cap', () => {
  const store = path.dirname(root);
  const yaml = require(path.join(store, 'scripts', 'toolchain', 'node_modules', 'js-yaml'));
  const ownCatalog = yaml.load(read('authorization.yaml'));
  const MAX_ENTRIES = 256;
  for (const key of ['roles', 'permissions', 'resources', 'mountPaths']) {
    if (ownCatalog && ownCatalog[key] && typeof ownCatalog[key] === 'object') {
      const count = Array.isArray(ownCatalog[key]) ? ownCatalog[key].length : Object.keys(ownCatalog[key]).length;
      assert.ok(count <= MAX_ENTRIES, `home-experience: ${key} exceeds ${MAX_ENTRIES} (${count})`);
    }
  }
  for (const key of ['http', 'tools', 'bots', 'artifactActions']) {
    const list = ownCatalog && ownCatalog.bindings && ownCatalog.bindings[key];
    if (Array.isArray(list)) assert.ok(list.length <= MAX_ENTRIES, `home-experience: bindings.${key} exceeds ${MAX_ENTRIES} (${list.length})`);
  }
  const manifest = yaml.load(read('oshal-app.yaml'));
  for (const tpl of manifest.experience.roleTemplates) {
    for (const { app, role } of tpl.members) {
      const catalogPath = path.join(store, app, 'authorization.yaml');
      const hasCatalog = fs.existsSync(catalogPath);
      if (role === '@app-admin' || role === 'app-editor') {
        assert.equal(hasCatalog, false, `${tpl.id}:${app} uses compatibility role ${role} and must stay catalog-free`);
      } else {
        assert.equal(hasCatalog, true, `${tpl.id}:${app} uses named role ${role} and must declare authorization.yaml`);
        const memberCatalog = yaml.load(fs.readFileSync(catalogPath, 'utf8'));
        assert.ok(memberCatalog && memberCatalog.roles && Object.hasOwn(memberCatalog.roles, role), `${tpl.id}:${app} must declare role ${role}`);
      }
    }
  }
});

test('compiled experience route serves GET/HEAD readiness and assets with no-store, nosniff, and fail-closed authorization', async () => {
  const http = require('node:http');
  const Module = require('node:module');
  const store = path.dirname(root);
  const dirs = [process.env.STORE_CI_TOOLCHAIN, path.join(store, 'scripts', 'toolchain', 'node_modules')].filter(Boolean);
  const expressDir = dirs.map((d) => path.join(d, 'express')).find((p) => fs.existsSync(p));
  assert.ok(expressDir, 'express toolchain package is required');
  const express = require(expressDir);
  const orig = Module._resolveFilename;
  Module._resolveFilename = function resolveExpress(req, ...rest) { return orig.call(this, req === 'express' ? expressDir : req, ...rest); };
  let routes;
  try { routes = require(path.join(root, 'routes', 'experience.js')); } finally { Module._resolveFilename = orig; }
  assert.throws(() => routes.createExperienceRoutes({}), /requires experience hosting/);
  const registered = {};
  const router = routes.createExperienceRoutes({
    appPackageDir: root,
    authorization: { registerResource: (name, adapter) => { registered[name] = adapter; } },
  });
  const actor = { isActive: true, sub: 'resident-1', issuer: 'https://issuer.invalid' };
  assert.equal(await registered.application.authorize({ actor, grant: { scope: 'own' }, fields: [] }), true);
  assert.equal(await registered.application.authorize({ actor, grant: { scope: 'tenant' }, fields: [] }), false);
  assert.equal(await registered.application.authorize({ actor: null, grant: { scope: 'own' }, fields: [] }), false);
  assert.equal(await registered.application.authorize({ actor, grant: null, fields: [] }), false);
  assert.equal(await registered.application.authorize({ actor, grant: { scope: 'own' }, fields: null }), false);

  const app = express();
  app.use('/api/home-experience', router);
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const base = `http://127.0.0.1:${server.address().port}/api/home-experience`;
    for (const method of ['GET', 'HEAD']) {
      const rootResp = await fetch(`${base}/`, { method });
      assert.equal(rootResp.status, 200);
      assert.equal(rootResp.headers.get('cache-control'), 'private, no-store');
      assert.equal(rootResp.headers.get('x-content-type-options'), 'nosniff');
      if (method === 'GET') assert.deepEqual(await rootResp.json(), { ok: true, experience: 'home-experience', entry: '/api/home-experience/app' });
    }
    for (const asset of ['/app', '/assets/config.js', '/assets/home-attention.js', '/assets/homebase.css']) {
      const resp = await fetch(`${base}${asset}`);
      assert.equal(resp.status, 200, asset);
      assert.equal(resp.headers.get('cache-control'), 'private, no-store', asset);
      assert.equal(resp.headers.get('x-content-type-options'), 'nosniff', asset);
    }
    assert.equal((await fetch(`${base}/`, { method: 'POST' })).status, 404);
    assert.equal((await fetch(`${base}/app`, { method: 'POST' })).status, 404);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('home-attention.js uses no raw DOM sinks or object URLs and fails closed on malformed snapshots', () => {
  const src = read('ui/home-attention.js');
  assert.doesNotMatch(src, /\binnerHTML\b/);
  assert.doesNotMatch(src, /\bcreateObjectURL\b/);
  const modules = { roomTabs: () => '' };
  const shared = { create: () => modules };
  const ctxEnv = { window: { HOMEBASE_MODULES: shared }, document: { body: { dataset: { experienceApp: 'home-experience' } } } };
  vm.runInNewContext(src, ctxEnv);
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const composed = ctxEnv.window.HOMEBASE_MODULES.create({
    key: 'family',
    state: { page: 'home' },
    LIVE: { STATUS_GROUPS: { attention: ['Needs you'] }, localHref: (h) => h, relativeTime: () => 'now' },
    esc,
    pill: (t) => `<span>${esc(t)}</span>`,
    link: (t, h) => `<a href="${esc(h)}">${esc(t)}</a>`,
    btn: (t) => `<button type="button">${esc(t)}</button>`,
    shell: () => ({ workState: () => ({ complete: true, kind: 'ready' }), workNotice: () => '' }),
    snapshot: () => ({ work: null }),
  });
  const html = composed.roomTabs();
  assert.match(html, /data-ticket-source-state="unavailable"/);
  assert.doesNotMatch(html, /No tickets need your attention right now/);
});
