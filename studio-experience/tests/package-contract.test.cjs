'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const STORE = path.resolve(ROOT, '..');
const TOOLCHAIN = path.resolve(process.env.STORE_CI_TOOLCHAIN || path.join(STORE, 'scripts', 'toolchain'));
const yaml = require(path.join(TOOLCHAIN, 'node_modules', 'js-yaml'));
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const loadYaml = (file) => yaml.load(fs.readFileSync(file, 'utf8'));

const COMPONENTS = [
  'home', 'purchasing', 'finance', 'little-monsters', 'movies', 'spotify', 'travel',
  'presentations', 'calendar', 'email-summarizer', 'world', 'switchboard', 'social',
  'calling-assistant', 'marketing-engine', 'venture-plan', 'payroll', 'payments', 'identity',
  'cad-studio', 'circuit-lab', 'create', 'portrait-studio', 'video', 'lora', 'vids',
  'creative-studio', 'scan-to-print', 'brand-graphics', 'motion-studio', 'publishing-studio',
  'pdf-workbench', 'scene-studio', 'storage', 'career-hunter', 'dnd', 'game-show', 'games',
  'jarvis', 'workflow-studio',
];
const PLATFORM_BUILTINS = new Set(['jarvis', 'workflow-studio']);
const NAMED_ROLES = {
  jarvis: ['chat-user'], 'scan-to-print': ['maker'], presentations: ['admin'],
  'little-monsters': ['student'], 'calling-assistant': ['caller'], 'venture-plan': ['member'],
  create: ['creator', 'editor', 'exporter', 'generator'],
  'portrait-studio': ['creator', 'editor', 'deleter', 'artist', 'mailer'],
  video: ['creator', 'editor', 'exporter', 'producer'], lora: ['trainer'],
  vids: ['admin'], 'creative-studio': ['admin'], 'brand-graphics': ['admin'],
  'motion-studio': ['creator', 'editor', 'exporter'],
  'publishing-studio': ['creator', 'editor', 'exporter'],
  'pdf-workbench': ['creator', 'editor', 'exporter', 'ocr'],
  'scene-studio': ['creator'], 'career-hunter': ['member'],
};

const manifest = loadYaml(path.join(ROOT, 'oshal-app.yaml'));
const template = manifest.experience.roleTemplates[0];
const expectedMembers = [
  { app: manifest.name, role: 'member' },
  ...COMPONENTS.flatMap((app) => (NAMED_ROLES[app] || ['@app-admin']).map((role) => ({ app, role }))),
];

test('owned Studio display and shared engine contract', () => {
  const context = { window: {} };
  vm.runInNewContext(read('ui/config.js'), context);
  const config = context.window.OSHAL_EXPERIENCE_CONFIG;
  assert.equal(config.labels.studio, 'Studio');
  assert.equal(config.catalog, 'current-caller');
  assert.match(read('ui/index.html'), /data-experience-app="studio-experience"/);
  assert.ok(read('ui/index.html').includes('/api/studio-experience/assets/config.js'));
  assert.ok(read('ui/studio.css').includes('data-skin="studio"'));
});

test('host role catalog has no business write or tenant-sharing permission', () => {
  assert.match(read('authorization.yaml'), /minimumTier: viewer/);
  assert.doesNotMatch(read('authorization.yaml'), /effect: (write|execute|delete)/);
  assert.doesNotMatch(read('routes/experience.js'), /\.query\(|INSERT|UPDATE|DELETE|createRole|grantRole/);
  assert.match(read('oshal-app.yaml'), /experience-roles/);
});

test('entry handlers and display configuration parse', () => {
  for (const file of ['routes/experience.js', 'routes/package-smoke.js', 'ui/config.js']) {
    new vm.Script(read(file), { filename: file });
  }
});

test('one complete product role includes every functional component, without optional setup', () => {
  assert.equal(template.version, 9);
  assert.deepEqual(manifest.dependencies.required.apps, COMPONENTS);
  assert.deepEqual(manifest.dependencies.optional.apps, []);
  assert.equal(COMPONENTS.length, 40);
  assert.deepEqual(template.members, expectedMembers);
  assert.equal(template.members.length, 58);
  const ownAdminApps = new Set(['presentations', 'vids', 'creative-studio', 'brand-graphics']);
  assert.ok(template.members.every(({ app, role }) => (
    ownAdminApps.has(app)
      ? role === 'admin'
      : !['@access-admin', '@access-auditor', 'admin', 'manager', 'teacher'].includes(role)
  )));
});

test('four layouts share the same product rights instead of granting one empty shell', () => {
  for (const skin of ['studio', 'jarvis', 'orbit', 'commons']) {
    const other = loadYaml(path.join(STORE, `${skin}-experience`, 'oshal-app.yaml'));
    assert.deepEqual(other.dependencies.required.apps, COMPONENTS);
    assert.deepEqual(other.experience.roleTemplates[0].members.slice(1), expectedMembers.slice(1));
  }
});

test('every public component manifest, named role, dependency closure, and <= 256 HTTP binding cap holds', () => {
  for (const name of COMPONENTS) {
    if (PLATFORM_BUILTINS.has(name)) continue;
    const dir = path.join(STORE, name);
    const mf = loadYaml(path.join(dir, 'oshal-app.yaml'));
    assert.equal(mf.name, name);
    assert.ok(mf.status === 'active' || (name === 'brand-graphics' && mf.status === 'inactive'), `${name} status ${mf.status}`);
    assert.notEqual(mf.scope, 'operator');
    assert.notEqual(mf.scope, 'deployment');
    for (const dep of mf.dependencies?.required?.apps || []) {
      assert.ok(COMPONENTS.includes(dep), `${name} requires ${dep}`);
    }
    const authz = mf.authorization?.catalog ? loadYaml(path.join(dir, mf.authorization.catalog)) : null;
    if (authz) assert.ok(authz.bindings.http.length <= 256, `${name} bindings ${authz.bindings.http.length} <= 256`);
    for (const role of NAMED_ROLES[name] || ['@app-admin']) {
      if (role === '@app-admin') continue;
      assert.ok(authz?.roles?.[role], `${name}:${role} exists`);
      if (['presentations', 'vids', 'creative-studio', 'brand-graphics'].includes(name) && role === 'admin') {
        assert.ok(authz.roles[role].grants.every((g) => g.scope === 'own'));
      } else {
        assert.notEqual(authz.roles[role].tier, 'admin');
      }
    }
  }
});

test('ordinary creative roles grant exact own-scoped create, edit, generate, and export permissions', () => {
  const needs = {
    create: ['project.create', 'project.change', 'project.export', 'project.generate', 'brand.read', 'brand.change'],
    'portrait-studio': ['portrait.create', 'portrait.change', 'portrait.delete', 'portrait.export', 'portrait.email', 'portrait.artist'],
    video: ['studio.generate', 'editor.create', 'editor.change', 'editor.export'],
  };
  for (const [name, required] of Object.entries(needs)) {
    const dir = path.join(STORE, name);
    const mf = loadYaml(path.join(dir, 'oshal-app.yaml'));
    const authz = loadYaml(path.join(dir, mf.authorization.catalog));
    const grants = NAMED_ROLES[name].flatMap((role) => authz.roles[role].grants);
    const perms = new Set(grants.map((g) => g.permission));
    for (const perm of required) assert.ok(perms.has(perm), `${name}:${perm}`);
    assert.ok(grants.every((g) => g.scope === 'own'));
  }
});

test('the page title is the application display name, nothing more', () => {
  const name = read('oshal-app.yaml').match(/^displayName: *(.+)$/m)[1].trim();
  const title = read('ui/index.html').match(/<title>([^<]*)<\/title>/)[1];
  assert.equal(title, name);
});
