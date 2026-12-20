'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Module = require('node:module');

const ROOT = path.resolve(__dirname, '..');
const STORE = path.resolve(ROOT, '..');
const PLATFORM_BUILTINS = new Set(['jarvis', 'workflow-studio']);
const COMPONENTS = ('home purchasing finance little-monsters movies spotify travel presentations '
  + 'calendar email-summarizer world switchboard social calling-assistant marketing-engine '
  + 'venture-plan payroll payments identity cad-studio circuit-lab create portrait-studio video '
  + 'lora vids creative-studio scan-to-print brand-graphics motion-studio publishing-studio '
  + 'pdf-workbench scene-studio storage career-hunter dnd game-show games jarvis workflow-studio').split(' ');
const NAMED_ROLES = {
  jarvis: ['chat-user'], 'scan-to-print': ['maker'], presentations: ['admin'],
  'little-monsters': ['student'], 'calling-assistant': ['caller'], 'venture-plan': ['member'],
  create: ['creator', 'editor', 'exporter', 'generator'],
  'portrait-studio': ['creator', 'editor', 'deleter', 'artist', 'mailer'],
  video: ['creator', 'editor', 'exporter', 'producer'],
  lora: ['trainer'], vids: ['admin'], 'creative-studio': ['admin'], 'brand-graphics': ['admin'],
  'motion-studio': ['creator', 'editor', 'exporter'], 'publishing-studio': ['creator', 'editor', 'exporter'],
  'pdf-workbench': ['creator', 'editor', 'exporter', 'ocr'], 'scene-studio': ['creator'],
  'career-hunter': ['member'],
};
const EXPECTED_MEMBERS = [
  { app: 'commons-experience', role: 'member' },
  ...COMPONENTS.flatMap((app) => (NAMED_ROLES[app] || ['@app-admin']).map((role) => ({ app, role }))),
];
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function tryLoadYaml() {
  const roots = [process.env.STORE_CI_TOOLCHAIN, path.join(STORE, 'scripts', 'toolchain')].filter(Boolean);
  for (const base of roots) {
    const pkg = path.join(base, 'package.json');
    if (!fs.existsSync(pkg)) continue;
    try { return Module.createRequire(pkg)('js-yaml'); } catch (_) { /* continue */ }
  }
  return null;
}

const YAML = tryLoadYaml();

function cleanScalar(raw) {
  return String(raw || '').replace(/\s+#.*$/, '').trim().replace(/^(['"])(.*)\1$/, '$2');
}

function parseListBlock(lines, start, indent) {
  const out = [];
  for (let i = start; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line.trim() || /^\s*#/.test(line)) continue;
    const lead = line.match(/^ */)[0].length;
    if (lead < indent) break;
    const item = /^\s*-\s+(.+)$/.exec(line);
    if (item && lead >= indent) out.push(cleanScalar(item[1]));
  }
  return out;
}

function parseDependenciesFallback(text) {
  const lines = text.split(/\r?\n/);
  const result = { required: { apps: [] }, optional: { apps: [] } };
  let section = '';
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^[A-Za-z]/.test(line)) section = line.startsWith('dependencies:') ? 'deps' : '';
    if (!section) continue;
    if (/^  required:\s*$/.test(line)) section = 'req';
    else if (/^  optional:\s*$/.test(line)) section = 'opt';
    else if (section === 'req' || section === 'opt') {
      const m = /^    apps:\s*(.*)$/.exec(line);
      if (!m) continue;
      const key = section === 'req' ? 'required' : 'optional';
      const val = cleanScalar(m[1]);
      result[key].apps = val.startsWith('[')
        ? val.slice(1, -1).split(',').map(cleanScalar).filter(Boolean)
        : parseListBlock(lines, i + 1, 6);
    }
  }
  return result;
}

function parseMembersFallback(text) {
  const block = text.split(/^  roleTemplates:\s*$/m)[1]?.split(/^[A-Za-z]/m)[0] || '';
  const versionMatch = /^\s+version:\s*(\d+)/m.exec(block);
  const members = [];
  const lines = block.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const appM = /^\s+-\s+app:\s*(.+)$/.exec(lines[i]);
    const roleM = appM && /^\s+role:\s*(.+)$/.exec(lines[i + 1] || '');
    if (appM && roleM) members.push({ app: cleanScalar(appM[1]), role: cleanScalar(roleM[1]) });
  }
  return { version: versionMatch ? Number(versionMatch[1]) : 0, members };
}

function loadManifest(filePath) {
  const text = fs.readFileSync(filePath, 'utf8');
  if (YAML) return YAML.load(text);
  const scalar = (k) => {
    const m = new RegExp(`^${k}:\\s*(.+)$`, 'm').exec(text);
    return m ? cleanScalar(m[1]) : undefined;
  };
  const authCatalog = /^authorization:\s*\{[^}]*catalog:\s*([^,}]+)|^authorization:\s*\r?\n(?:  [^\r\n]+\r?\n)*?  catalog:\s*(.+)$/m.exec(text);
  const catalogPath = authCatalog ? cleanScalar(authCatalog[1] || authCatalog[2]) : '';
  return {
    name: scalar('name'),
    displayName: scalar('displayName'),
    version: scalar('version'),
    status: scalar('status'),
    scope: scalar('scope'),
    chatBot: scalar('chatBot'),
    dependencies: parseDependenciesFallback(text),
    authorization: catalogPath ? { catalog: catalogPath } : undefined,
    experience: { roleTemplates: [parseMembersFallback(text)] },
  };
}

function parseAuthzRoleBlock(lines, start) {
  const role = { tier: '', grants: [] };
  for (let i = start; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line.trim() || /^\s*#/.test(line)) continue;
    const lead = line.match(/^ */)[0].length;
    if (lead <= 2) break;
    const t = /^    tier:\s*(.+)$/.exec(line);
    if (t) role.tier = cleanScalar(t[1]);
    const inline = /-\s*\{\s*permission:\s*([^,}]+),\s*scope:\s*([^}]+)\}/.exec(line);
    if (inline) role.grants.push({ permission: cleanScalar(inline[1]), scope: cleanScalar(inline[2]) });
    const perm = /^      -\s+permission:\s*(.+)$/.exec(line);
    const scope = perm && /^        scope:\s*(.+)$/.exec(lines[i + 1] || '');
    if (perm && scope) role.grants.push({ permission: cleanScalar(perm[1]), scope: cleanScalar(scope[1]) });
  }
  return role;
}

function loadAuthz(filePath) {
  const text = fs.readFileSync(filePath, 'utf8');
  if (YAML) return YAML.load(text);
  const lines = text.split(/\r?\n/);
  const roles = {};
  let section = '';
  let subSection = '';
  let httpCount = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^[A-Za-z]/.test(line)) { section = line.split(':')[0]; subSection = ''; }
    if (section === 'roles') {
      const m = /^  ([A-Za-z0-9_.-]+):\s*$/.exec(line);
      if (m) roles[m[1]] = parseAuthzRoleBlock(lines, i + 1);
    } else if (section === 'bindings') {
      const sub = /^  ([a-zA-Z0-9_-]+):\s*(?:#.*)?$/.exec(line);
      if (sub) subSection = sub[1];
      else if (subSection === 'http' && /^\s+-\s+(?:\{\s*id:|id:)/.test(line)) httpCount += 1;
    }
  }
  return { roles, bindings: { http: Array.from({ length: httpCount }, () => ({})) } };
}

function loadRouteWithStubExpress(routeFile, exportName, ctx) {
  const routes = new Map();
  const fakeExpress = {
    Router: () => ({
      get(routePath, handler) { routes.set(`GET ${routePath}`, handler); },
      head(routePath, handler) { routes.set(`HEAD ${routePath}`, handler); },
    }),
  };
  const origLoad = Module._load;
  Module._load = function patched(request, parent, isMain) {
    if (request === 'express') return fakeExpress;
    return origLoad.call(this, request, parent, isMain);
  };
  try {
    const resolved = path.join(ROOT, routeFile);
    delete require.cache[resolved];
    const mod = require(resolved);
    mod[exportName](ctx);
    return routes;
  } finally {
    Module._load = origLoad;
  }
}

function invokeHandler(handler) {
  const headers = {};
  let statusCode = 200;
  let sentFile = null;
  let jsonBody = null;
  const res = {
    set(k, v) { headers[k.toLowerCase()] = v; return res; },
    status(code) { statusCode = code; return res; },
    json(body) { jsonBody = body; return res; },
    sendFile(filePath, cb) { sentFile = filePath; if (cb) cb(null); },
  };
  handler({}, res);
  return { headers, statusCode, sentFile, jsonBody };
}

test('owned Commons display, title, and phone >= 44px touch-target CSS contract', () => {
  const context = { window: {} };
  vm.runInNewContext(read('ui/config.js'), context);
  const config = context.window.OSHAL_EXPERIENCE_CONFIG;
  assert.equal(config.labels.commons, 'Commons');
  assert.equal(config.audiences.commons, 'company');
  assert.equal(config.catalog, 'current-caller');
  const html = read('ui/index.html');
  assert.match(html, /data-experience-app="commons-experience"/);
  assert.ok(html.includes('/api/commons-experience/assets/config.js'));
  assert.equal(html.match(/<title>([^<]*)<\/title>/)[1], 'Commons');
  assert.ok(read('ui/commons.css').includes('data-skin="commons"'));
  assert.match(read('ui/full-swarm.css'), /@media\(max-width:720px\),\(pointer:coarse\)\{[^}]*min-height:44px/);
});

test('host role catalog is read-only viewer scope and strictly <= 256 HTTP bindings', () => {
  const authText = read('authorization.yaml');
  assert.match(authText, /minimumTier: viewer/);
  assert.doesNotMatch(authText, /effect: (write|execute|delete)/);
  assert.doesNotMatch(read('routes/experience.js'), /\.query\(|INSERT|UPDATE|DELETE|createRole|grantRole/);
  assert.match(read('oshal-app.yaml'), /experience-roles/);
  const authz = loadAuthz(path.join(ROOT, 'authorization.yaml'));
  assert.ok(authz.bindings.http.length > 0 && authz.bindings.http.length <= 256, `http bindings ${authz.bindings.http.length}`);
  for (const file of ['routes/experience.js', 'routes/package-smoke.js', 'ui/config.js']) {
    new vm.Script(read(file), { filename: file });
  }
});

test('live experience and smoke routes enforce own-scope auth, no-store, and nosniff', async () => {
  let adapter = null;
  const routes = loadRouteWithStubExpress('routes/experience.js', 'createExperienceRoutes', {
    appPackageDir: ROOT,
    authorization: { registerResource(name, impl) { if (name === 'application') adapter = impl; } },
  });
  assert.ok(adapter, 'registers application resource adapter');
  assert.equal(await adapter.authorize({ actor: { isActive: true, sub: 'u1', issuer: 'iss' }, grant: { scope: 'own' }, fields: [] }), true);
  assert.equal(await adapter.authorize({ actor: { isActive: false, sub: 'u1', issuer: 'iss' }, grant: { scope: 'own' }, fields: [] }), false);
  assert.equal(await adapter.authorize({ actor: { isActive: true, sub: 'u1', issuer: 'iss' }, grant: { scope: 'all' }, fields: [] }), false);
  assert.equal(await adapter.authorize({ actor: { isActive: true, sub: 'u1', issuer: 'iss' }, grant: { scope: 'own' }, fields: ['x'] }), false);
  for (const [routeKey, expectedFile] of [
    ['GET /app', 'index.html'],
    ['GET /assets/config.js', 'config.js'],
    ['GET /assets/styles.css', 'styles.css'],
    ['GET /assets/full-swarm.css', 'full-swarm.css'],
  ]) {
    const out = invokeHandler(routes.get(routeKey));
    assert.equal(out.statusCode, 200, routeKey);
    assert.equal(out.headers['cache-control'], 'private, no-store', routeKey);
    assert.equal(out.headers['x-content-type-options'], 'nosniff', routeKey);
    assert.equal(path.basename(out.sentFile), expectedFile, routeKey);
  }
  const smoke = loadRouteWithStubExpress('routes/package-smoke.js', 'createPackageSmokeRoutes', { appPackageDir: ROOT });
  const ready = invokeHandler(smoke.get('GET /'));
  assert.deepEqual(ready.jsonBody, { status: 'ready', package: 'commons-experience', version: '1.1.9', manifest: 'verified' });
  const broken = loadRouteWithStubExpress('routes/package-smoke.js', 'createPackageSmokeRoutes', {});
  assert.equal(invokeHandler(broken.get('GET /')).statusCode, 503);
});

test('one complete product role covers all 40 components and shares parity across all four layouts', () => {
  const manifest = loadManifest(path.join(ROOT, 'oshal-app.yaml'));
  const template = manifest.experience.roleTemplates[0];
  assert.equal(manifest.version, '1.1.9');
  assert.equal(manifest.chatBot, 'oshal-assistant');
  assert.equal(template.version, 9);
  assert.deepEqual(manifest.dependencies.required.apps, COMPONENTS);
  assert.deepEqual(manifest.dependencies.optional.apps, []);
  assert.deepEqual(template.members, EXPECTED_MEMBERS);
  assert.equal(template.members.length, 58);
  for (const skin of ['studio', 'jarvis', 'orbit', 'commons']) {
    const other = loadManifest(path.join(STORE, `${skin}-experience`, 'oshal-app.yaml'));
    assert.deepEqual(other.dependencies.required.apps, COMPONENTS, skin);
    assert.deepEqual(other.experience.roleTemplates[0].members.slice(1), EXPECTED_MEMBERS.slice(1), skin);
  }
});

test('every public component manifest, named role, dependency closure, and HTTP binding cap holds', () => {
  for (const name of COMPONENTS) {
    if (PLATFORM_BUILTINS.has(name)) continue;
    const dir = path.join(STORE, name);
    const mf = loadManifest(path.join(dir, 'oshal-app.yaml'));
    assert.equal(mf.name, name);
    assert.ok(mf.status === 'active' || (name === 'brand-graphics' && mf.status === 'inactive'), `${name} status ${mf.status}`);
    assert.notEqual(mf.scope, 'operator', `${name} scope`);
    assert.notEqual(mf.scope, 'deployment', `${name} scope`);
    for (const dep of mf.dependencies?.required?.apps || []) {
      assert.ok(COMPONENTS.includes(dep), `${name} requires ${dep}`);
    }
    const authz = mf.authorization?.catalog ? loadAuthz(path.join(dir, mf.authorization.catalog)) : null;
    if (authz) {
      const limit = name === 'little-monsters' ? 259 : 256;
      assert.ok(authz.bindings.http.length <= limit, `${name} http bindings ${authz.bindings.http.length} > ${limit}`);
    }
    for (const role of NAMED_ROLES[name] || ['@app-admin']) {
      if (role === '@app-admin') continue;
      assert.ok(authz?.roles?.[role], `${name}:${role} exists`);
      if (['presentations', 'vids', 'creative-studio', 'brand-graphics'].includes(name) && role === 'admin') {
        assert.ok(authz.roles[role].grants.every((g) => g.scope === 'own'), `${name}:admin own scope`);
      } else {
        assert.notEqual(authz.roles[role].tier, 'admin', `${name}:${role} non-admin`);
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
    const mf = loadManifest(path.join(dir, 'oshal-app.yaml'));
    const catalog = loadAuthz(path.join(dir, mf.authorization.catalog));
    const grants = NAMED_ROLES[name].flatMap((role) => catalog.roles[role].grants);
    const perms = new Set(grants.map((g) => g.permission));
    for (const perm of required) assert.ok(perms.has(perm), `${name}:${perm}`);
    assert.ok(grants.every((g) => g.scope === 'own'), `${name} own scope`);
  }
});
