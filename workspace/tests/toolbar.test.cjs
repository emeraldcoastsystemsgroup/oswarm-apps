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
    if (!existsSync(pkg)) continue;
    try { return createRequire(pkg)('js-yaml'); } catch (_) { /* try next */ }
  }
  return require('js-yaml');
}

const yaml = loadYaml();
const group = yaml.load(readFileSync(resolve(root, 'oshal-app.yaml'), 'utf8'));
const required = ['home', 'social', 'career-hunter', 'storage', 'switchboard', 'video'];
const members = new Map(required.map(name => [name, yaml.load(readFileSync(resolve(store, name, 'oshal-app.yaml'), 'utf8'))]));

test('Home Workspace has exactly the operator-approved required members and no own executable surface', () => {
  assert.equal(group.name, 'workspace');
  assert.equal(group.kind, 'group');
  assert.deepEqual(group.dependencies.required.apps, required);
  assert.deepEqual(group.dependencies.optional.apps, []);
  for (const key of ['bots', 'routes', 'tools', 'migrations', 'uses', 'ui', 'workflow']) {
    assert.equal(Object.hasOwn(group, key), false, key);
  }
  assert.equal(group.chatBot, 'home-bot');
  assert.equal(members.get('home').workflow.workerBot, group.chatBot);
});

test('all six members lend real unique surfaces; no route or label is copied into the group', () => {
  const seen = new Set();
  for (const name of required) assert.ok(group.toolbar.some(item => item.app === name), name);
  for (const item of group.toolbar) {
    const member = members.get(item.app);
    assert.ok(member, item.app);
    const matches = member.ui.static.filter(surface => surface.toolName === item.surface);
    assert.equal(matches.length, 1, `${item.app}/${item.surface}`);
    const surface = matches[0];
    assert.ok(typeof surface.label === 'string' && surface.label.trim().length > 0, `${item.app}/${item.surface} label`);
    assert.ok(typeof surface.iframeUrl === 'string' && surface.iframeUrl.startsWith('/'), `${item.app}/${item.surface} same-origin iframeUrl`);
    assert.deepEqual(Object.keys(item).sort(), Object.keys(item).filter(key => ['app', 'surface', 'group', 'section'].includes(key)).sort());
    if (item.section !== undefined) assert.ok(['top', 'bottom'].includes(item.section), item.section);
    const key = `${item.app}/${item.surface}`;
    assert.equal(seen.has(key), false, key);
    seen.add(key);
  }
  assert.equal(group.ribbon.defaultView, 'home-dashboard');
  assert.ok(group.toolbar.some(item => item.surface === group.ribbon.defaultView), 'defaultView exists on toolbar');
  const myDay = group.toolbar.filter(item => item.group === 'My Day').map(item => item.surface);
  assert.deepEqual(myDay, ['switchboard-today', 'switchboard-inbox', 'switchboard-calendar']);
});

test('every setup readiness step maps to a declared member readiness probe and borrowed fix surface', () => {
  assert.ok(Array.isArray(group.setup) && group.setup.length >= 4);
  const toolbarKeys = new Set(group.toolbar.map(item => `${item.app}/${item.surface}`));
  const seenProbes = new Set();
  for (const step of group.setup) {
    const member = members.get(step.app);
    assert.ok(member, `setup member ${step.app}`);
    assert.ok(typeof step.label === 'string' && step.label.trim().length > 0, 'setup label');
    const probes = Array.isArray(member.readiness) ? member.readiness : [];
    assert.ok(probes.some(p => p && p.name === step.readiness), `${step.app} declares readiness ${step.readiness}`);
    assert.ok(member.ui.static.some(s => s.toolName === step.fix), `${step.app} declares fix surface ${step.fix}`);
    assert.ok(toolbarKeys.has(`${step.app}/${step.fix}`), `toolbar borrows setup fix ${step.app}/${step.fix}`);
    const probeKey = `${step.app}/${step.readiness}`;
    assert.equal(seenProbes.has(probeKey), false, `duplicate setup probe ${probeKey}`);
    seenProbes.add(probeKey);
  }
});

test('the connector rail is limited to the six members declared connector choices', () => {
  const offered = new Set(required.flatMap(name => members.get(name).dependencies?.optional?.connectors || []));
  assert.deepEqual(new Set(group.dependencies.optional.connectors), offered);
  assert.deepEqual(group.dependencies.required.connectors, []);
});
