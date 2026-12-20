'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { existsSync, readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { createRequire } = require('node:module');

const root = resolve(__dirname, '..');
const store = resolve(root, '..');

function loadYaml() {
  const roots = [
    process.env.STORE_CI_TOOLCHAIN,
    resolve(store, 'scripts', 'toolchain'),
    process.env.OSHAL_CORE_ROOT,
    process.env.OSHAL_CORE_DIR,
    resolve(store, '../oshal'),
  ].filter(Boolean);
  for (const base of roots) {
    const pkg = resolve(base, 'package.json');
    if (existsSync(pkg)) {
      try { return createRequire(pkg)('js-yaml'); } catch (_) { /* try next */ }
    }
    const direct = resolve(base, 'js-yaml', 'package.json');
    if (existsSync(direct)) return createRequire(direct)('./index.js');
  }
  return require('js-yaml');
}

const yaml = loadYaml();
const group = yaml.load(readFileSync(resolve(root, 'oshal-app.yaml'), 'utf8'));
const required = ['fantasy-football', 'sports-edge'];
const members = new Map(required.map((name) => [name, yaml.load(readFileSync(resolve(store, name, 'oshal-app.yaml'), 'utf8'))]));

test('Intelligent Sports has exactly the operator-decided members and no executable surface of its own', () => {
  assert.equal(group.name, 'intelligent-sports');
  assert.equal(group.kind, 'group');
  assert.equal(group.suite, 'ai-productivity');
  assert.equal(group.version, '1.0.7');
  assert.equal(group.testing?.version, 1);
  assert.equal(group.testing?.catalog, 'tests/test-lab.yaml');
  assert.equal(existsSync(resolve(root, group.testing.catalog)), true);
  assert.deepEqual(group.dependencies.required.apps, required);
  assert.deepEqual(group.dependencies.optional.apps, []);
  for (const key of ['bots', 'routes', 'tools', 'migrations', 'uses', 'ui', 'workflow', 'smoke']) {
    assert.equal(Object.hasOwn(group, key), false, key);
  }
  for (const member of members.values()) assert.notEqual(member.chatBot, 'general-bot', 'each member owns a specialist concierge');
  assert.equal(group.chatBot, members.get('fantasy-football').chatBot, 'the group borrows default member fantasy-football\'s concierge');
  assert.equal(members.get('sports-edge').chatBot, 'sports-quant');
});

test('every tile is a real, unique member surface; no route or label is copied into the group', () => {
  const seen = new Set();
  for (const name of required) assert.ok(group.toolbar.some((item) => item.app === name), name);
  for (const item of group.toolbar) {
    const member = members.get(item.app);
    assert.ok(member, item.app);
    const matches = member.ui.static.filter((surface) => surface.toolName === item.surface);
    assert.equal(matches.length, 1, `${item.app}/${item.surface}`);
    assert.ok(typeof matches[0].label === 'string' && matches[0].label.trim().length > 0, `${item.app}/${item.surface} label`);
    assert.ok(typeof matches[0].iframeUrl === 'string' && matches[0].iframeUrl.startsWith('/'), `${item.app}/${item.surface} iframeUrl`);
    assert.deepEqual(Object.keys(item).filter((key) => !['app', 'surface', 'group', 'section'].includes(key)), []);
    const key = `${item.app}/${item.surface}`;
    assert.equal(seen.has(key), false, key);
    seen.add(key);
  }
  assert.ok(group.toolbar.some((item) => item.surface === group.ribbon.defaultView), 'the default view is a borrowed tile');
  for (const hidden of ['tickets', 'calendar', 'addressbook', 'logs', 'operations']) {
    assert.ok(group.ribbon.hideFrameworkItems.includes(hidden), `hides framework item ${hidden}`);
  }
});

test('the connector allow-list is exactly the members\' declared connector choices', () => {
  const offered = new Set(required.flatMap((name) => members.get(name).dependencies?.optional?.connectors || []));
  assert.deepEqual(new Set(group.dependencies.optional.connectors), offered);
  assert.deepEqual(group.dependencies.required.connectors, []);
});

test('the description says the group gathers its members and gives each act to the member that does it', () => {
  const text = String(group.description).split(/\s+/).join(' ');
  assert.match(text, /^One front door for sport\. Intelligent Sports is a group with no work of its own: one toolbar that opens its two member applications' screens\./, text);
  // What a member does is said of that member by name, never of the group.
  assert.match(text, /Fantasy Football manages your own fantasy football team/, text);
  assert.match(text, /Sports Edge follows a team's next game with an odds maker that is graded on closing-line value/, text);
  for (const [name, member] of members) assert.ok(text.includes(member.displayName), `${name} is named as ${member.displayName}`);
  assert.doesNotMatch(text, /front door for sport: manage/, 'the group no longer lists its members\' work as its own');
  assert.ok(text.split(/\s+/).length <= 80, 'a product description, not a word list');
});

test('group keeps zero executable directories on disk and matches catalog & audit versions', () => {
  for (const dir of ['routes', 'src-routes', 'lib', 'tools', 'migrations', 'ui']) {
    assert.equal(existsSync(resolve(root, dir)), false, `ADR-141 group must not carry ${dir}/`);
  }
  assert.equal(existsSync(resolve(root, 'HOME.md')), true, 'HOME.md present');
  const audit = JSON.parse(readFileSync(resolve(store, 'audits', 'intelligent-sports.json'), 'utf8'));
  const catalog = JSON.parse(readFileSync(resolve(store, 'marketplace.json'), 'utf8'));
  const entry = catalog.apps.find((app) => app.name === 'intelligent-sports');
  assert.ok(entry, 'marketplace.json lists intelligent-sports');
  assert.equal(audit.version, group.version, 'audits/intelligent-sports.json version matches manifest');
  assert.equal(entry.version, group.version, 'marketplace.json version matches manifest');
  assert.deepEqual(entry.dependencies?.apps, group.dependencies.required.apps, 'marketplace dependencies match required apps');
});

test('all required members declare active status, safe same-origin URLs/probes, and <= 256 authz bindings without collisions', () => {
  const split = (p) => String(p).split('/').filter(Boolean);
  for (const [name, member] of members) {
    assert.ok(['active', 'inactive'].includes(member.status), `${name} must declare active or inactive status (got ${member.status})`);
    for (const item of group.toolbar.filter((t) => t.app === name)) {
      const surface = member.ui.static.find((s) => s.toolName === item.surface);
      assert.ok(surface.iframeUrl.startsWith('/') && !surface.iframeUrl.startsWith('//') && !surface.iframeUrl.includes('..'),
        `${name}/${item.surface} must stay same-origin without traversal`);
    }
    for (const probe of member.readiness || []) {
      if (probe.path) {
        assert.ok(String(probe.path).startsWith('/api/') && !String(probe.path).includes('..'),
          `${name} readiness probe ${probe.name} must use a same-origin /api/ path`);
      }
    }
    const authPath = resolve(store, name, 'authorization.yaml');
    if (!existsSync(authPath)) continue;
    const http = yaml.load(readFileSync(authPath, 'utf8'))?.bindings?.http || [];
    assert.ok(http.length <= 256, `${name}/authorization.yaml exceeds 256 HTTP bindings (${http.length})`);
    for (let i = 0; i < http.length; i += 1) {
      for (let j = i + 1; j < http.length; j += 1) {
        if (http[i].method !== http[j].method) continue;
        const a = split(http[i].path), b = split(http[j].path);
        if (a.length !== b.length) continue;
        const collides = a.every((seg, k) => seg.startsWith(':') || b[k].startsWith(':') || seg === b[k]);
        assert.equal(collides, false, `${name} ambiguous authz collision: ${http[i].method} ${http[i].path} vs ${http[j].path}`);
      }
    }
  }
});
