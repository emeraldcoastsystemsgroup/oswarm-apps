'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { createRequire } = require('node:module');
const root = resolve(__dirname, '..'), store = resolve(root, '..');
const core = resolve(process.env.OSHAL_CORE_ROOT || resolve(store, '../oshal'));
const yaml = createRequire(resolve(core, 'package.json'))('js-yaml');
const group = yaml.load(readFileSync(resolve(root, 'oshal-app.yaml'), 'utf8'));
const members = new Map(group.dependencies.required.apps.map((name) => [name, yaml.load(readFileSync(resolve(store, name, 'oshal-app.yaml'), 'utf8'))]));

test('the group carries no code of its own', () => {
  for (const key of ['routes', 'tools', 'migrations', 'uses', 'ui', 'bots', 'schedules', 'smoke', 'ticketType']) {
    assert.equal(Object.hasOwn(group, key), false, key);
  }
  assert.equal(group.kind, 'group');
});

test('every toolbar reference resolves once to its declared member rather than a copied URL', () => {
  const seen = new Set();
  for (const item of group.toolbar) {
    assert.ok(members.has(item.app), item.app);
    assert.equal(members.get(item.app).ui.static.filter((surface) => surface.toolName === item.surface).length, 1, item.surface);
    assert.equal(seen.has(`${item.app}/${item.surface}`), false, `${item.app}/${item.surface} repeats`);
    seen.add(`${item.app}/${item.surface}`);
    assert.equal(Object.hasOwn(item, 'iframeUrl'), false);
    assert.equal(Object.hasOwn(item, 'label'), false);
  }
});

test('the campaign board, the compose desk and connected accounts stay reachable', () => {
  for (const [app, surface] of [['marketing-engine', 'marketing-engine'], ['switchboard', 'switchboard-compose'], ['social', 'social-accounts']]) {
    assert.ok(group.toolbar.some((item) => item.app === app && item.surface === surface), `${app}/${surface}`);
  }
});

test('every setup step names a readiness probe its member declares and a surface in this toolbar', () => {
  const surfaces = new Set(group.toolbar.map((item) => item.surface));
  for (const step of group.setup) {
    const member = members.get(step.app);
    assert.ok(member, step.app);
    const declared = (member.readiness || []).map((probe) => probe.name);
    assert.ok(declared.includes(step.readiness), `${step.app} declares no readiness "${step.readiness}" (declares: ${declared.join(', ') || 'none'})`);
    assert.ok(surfaces.has(step.fix), `${step.fix} is not a toolbar surface`);
    assert.ok(step.label && step.label.trim().length > 0);
  }
});

test('finance stays out until the budget link exists', () => {
  assert.equal(group.dependencies.required.apps.includes('finance'), false,
    'a campaign budget held as a finance project is phase P2; until then this group must not force the finance app on an installer');
});

test('the description says the group gathers its members and gives each act to the member that does it', () => {
  const text = String(group.description).split(/\s+/).join(' ');
  assert.match(text, /^One front door for taking a product to market\. Marketing is a group with no work of its own: one toolbar that opens its member applications' screens, and a setup page that shows what is armed and what still needs you\./, text);
  // What a member does is said of that member by name, never of the group.
  assert.match(text, /Each member does its own work: Marketing Engine the campaign board/, text);
  assert.match(text, /Switchboard the compose desk and scheduled calendar/, text);
  assert.match(text, /Social your social presence and the signals you follow/, text);
  for (const [name, member] of members) assert.ok(text.includes(member.displayName), `${name} is named as ${member.displayName}`);
  assert.doesNotMatch(text, /front door for taking a product to market: the campaign board/, 'the group no longer lists its members\' work as its own');
  assert.ok(text.split(/\s+/).length <= 100, 'a product description, not a word list');
});
