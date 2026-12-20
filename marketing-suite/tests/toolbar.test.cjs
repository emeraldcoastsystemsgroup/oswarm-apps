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
    resolve(store, '../oshal'),
  ].filter(Boolean);
  for (const base of roots) {
    const pkg = resolve(base, 'package.json');
    if (existsSync(pkg)) {
      try { return createRequire(pkg)('js-yaml'); } catch (_) { /* try next */ }
    }
    const direct = resolve(base, 'js-yaml');
    if (existsSync(direct)) return require(direct);
  }
  return require('js-yaml');
}

const yaml = loadYaml();
const group = yaml.load(readFileSync(resolve(root, 'oshal-app.yaml'), 'utf8'));
const members = new Map(group.dependencies.required.apps.map((name) => [name, yaml.load(readFileSync(resolve(store, name, 'oshal-app.yaml'), 'utf8'))]));

test('the group carries no code of its own and borrows a member concierge', () => {
  for (const key of ['routes', 'tools', 'migrations', 'uses', 'ui', 'bots', 'schedules', 'smoke', 'ticketType']) {
    assert.equal(Object.hasOwn(group, key), false, key);
  }
  assert.equal(group.kind, 'group');
  assert.equal(group.chatBot, 'campaign-director');
  assert.equal(members.get('marketing-engine').chatBot, group.chatBot);
});

test('every toolbar reference resolves once to its declared member with valid metadata and defaultView', () => {
  const seen = new Set();
  for (const name of group.dependencies.required.apps) {
    assert.ok(group.toolbar.some((item) => item.app === name), `member ${name} represented on toolbar`);
  }
  for (const item of group.toolbar) {
    assert.ok(members.has(item.app), item.app);
    const matches = members.get(item.app).ui.static.filter((surface) => surface.toolName === item.surface);
    assert.equal(matches.length, 1, item.surface);
    assert.ok(typeof matches[0].label === 'string' && matches[0].label.trim().length > 0, `${item.app}/${item.surface} label`);
    assert.ok(typeof matches[0].iframeUrl === 'string' && matches[0].iframeUrl.startsWith('/'), `${item.app}/${item.surface} same-origin iframeUrl`);
    assert.equal(seen.has(`${item.app}/${item.surface}`), false, `${item.app}/${item.surface} repeats`);
    seen.add(`${item.app}/${item.surface}`);
    assert.equal(Object.hasOwn(item, 'iframeUrl'), false);
    assert.equal(Object.hasOwn(item, 'label'), false);
  }
  assert.equal(group.ribbon.defaultView, 'marketing-engine');
  assert.ok(group.toolbar.some((item) => item.surface === group.ribbon.defaultView), 'defaultView is a borrowed tile');
  assert.equal((group.ribbon.hideFrameworkItems || []).includes('tickets'), false, 'Monday review tickets stay visible');
});

test('the campaign board, the compose desk and connected accounts stay reachable', () => {
  for (const [app, surface] of [['marketing-engine', 'marketing-engine'], ['switchboard', 'switchboard-compose'], ['social', 'social-accounts']]) {
    assert.ok(group.toolbar.some((item) => item.app === app && item.surface === surface), `${app}/${surface}`);
  }
});

test('every setup step names a unique readiness probe its member declares and a surface in this toolbar', () => {
  const surfaces = new Set(group.toolbar.map((item) => `${item.app}/${item.surface}`));
  const seenProbes = new Set();
  for (const step of group.setup) {
    const member = members.get(step.app);
    assert.ok(member, step.app);
    const declared = (member.readiness || []).map((probe) => probe.name);
    assert.ok(declared.includes(step.readiness), `${step.app} declares no readiness "${step.readiness}" (declares: ${declared.join(', ') || 'none'})`);
    assert.ok(surfaces.has(`${step.app}/${step.fix}`), `${step.app}/${step.fix} is not a borrowed toolbar surface`);
    assert.ok(step.label && step.label.trim().length > 0);
    const probeKey = `${step.app}/${step.readiness}`;
    assert.equal(seenProbes.has(probeKey), false, `duplicate setup probe ${probeKey}`);
    seenProbes.add(probeKey);
  }
});

test('the optional connector allow-list matches the exact union of required member connectors', () => {
  const offered = new Set(group.dependencies.required.apps.flatMap((name) => members.get(name).dependencies?.optional?.connectors || []));
  assert.deepEqual(new Set(group.dependencies.optional.connectors), offered);
  assert.deepEqual(group.dependencies.required.connectors, []);
});

test('finance stays out until the budget link exists', () => {
  assert.equal(group.dependencies.required.apps.includes('finance'), false,
    'a campaign budget held as a finance project is phase P2; until then this group must not force the finance app on an installer');
});

test('the description says the group gathers its members and gives each act to the member that does it', () => {
  const text = String(group.description).split(/\s+/).join(' ');
  assert.match(text, /^One front door for taking a product to market\. Marketing is a group with no work of its own: one toolbar that opens its member applications' screens, and a setup page that shows what is armed and what still needs you\./, text);
  assert.match(text, /Each member does its own work: Marketing Engine the campaign board/, text);
  assert.match(text, /Switchboard the compose desk and scheduled calendar/, text);
  assert.match(text, /Social your social presence and the signals you follow/, text);
  for (const [name, member] of members) assert.ok(text.includes(member.displayName), `${name} is named as ${member.displayName}`);
  assert.doesNotMatch(text, /front door for taking a product to market: the campaign board/, 'the group no longer lists its members\' work as its own');
  assert.ok(text.split(/\s+/).length <= 100, 'a product description, not a word list');
});

test('group keeps zero executable directories on disk and matches catalog & audit versions', () => {
  for (const dir of ['routes', 'src-routes', 'lib', 'tools', 'migrations', 'ui']) {
    assert.equal(existsSync(resolve(root, dir)), false, `ADR-141 group must not carry ${dir}/`);
  }
  const audit = JSON.parse(readFileSync(resolve(store, 'audits', 'marketing-suite.json'), 'utf8'));
  const catalog = JSON.parse(readFileSync(resolve(store, 'marketplace.json'), 'utf8'));
  const entry = catalog.apps.find((a) => a.name === 'marketing-suite');
  assert.ok(entry, 'marketplace.json lists marketing-suite');
  assert.equal(audit.version, group.version, 'audits/marketing-suite.json version matches manifest');
  assert.equal(entry.version, group.version, 'marketplace.json version matches manifest');
});

test('all required members declare valid non-deprecated status, safe same-origin URLs, and <= 256 authz bindings without collisions', () => {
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
    const authDoc = yaml.load(readFileSync(authPath, 'utf8'));
    const http = authDoc?.bindings?.http || [];
    assert.ok(http.length <= 256, `${name}/authorization.yaml exceeds 256 HTTP bindings (${http.length})`);
    for (let i = 0; i < http.length; i += 1) {
      for (let j = i + 1; j < http.length; j += 1) {
        if (http[i].method !== http[j].method) continue;
        const a = split(http[i].path);
        const b = split(http[j].path);
        if (a.length !== b.length) continue;
        const collides = a.every((seg, k) => seg.startsWith(':') || b[k].startsWith(':') || seg === b[k]);
        assert.equal(collides, false, `${name} ambiguous authz collision: ${http[i].method} ${http[i].path} vs ${http[j].path}`);
      }
    }
  }
});
