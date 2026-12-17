'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { existsSync, readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { createRequire } = require('node:module');
const root = resolve(__dirname, '..'), store = resolve(root, '..');
const core = resolve(process.env.OSHAL_CORE_ROOT || resolve(store, '../oshal'));
const candidates = [process.env.STORE_CI_TOOLCHAIN, resolve(store, 'scripts/toolchain/node_modules'), resolve(core, 'node_modules')].filter(Boolean);
const toolchain = candidates.find(directory => existsSync(resolve(directory, 'js-yaml/package.json')));
if (!toolchain) throw new Error('js-yaml requires scripts/toolchain dependencies or STORE_CI_TOOLCHAIN');
const yaml = createRequire(resolve(toolchain, 'js-yaml/package.json'))('./index.js');
const group = yaml.load(readFileSync(resolve(root, 'oshal-app.yaml'), 'utf8'));
const members = new Map(group.dependencies.required.apps.map(name => [name, yaml.load(readFileSync(resolve(store, name, 'oshal-app.yaml'), 'utf8'))]));

test('Career group retains the destinations delegated from the global Career navigation', () => {
  const delegated = ['career-board', 'career-strengthen', 'career-recruiters', 'career-insights', 'career-settings'];
  for (const merged of ['career-approvals', 'career-submissions', 'career-application-status']) {
    assert.equal(group.toolbar.some(item => item.surface === merged), false, `${merged} is a Job Board stage`);
  }
  for (const surface of delegated) assert.ok(group.toolbar.some(item => item.app === 'career-hunter' && item.surface === surface), surface);
});

test('the Resume band carries the Master record, borrowed from Career by surface name', () => {
  const item = group.toolbar.find(entry => entry.app === 'career-hunter' && entry.surface === 'career-master-record');
  assert.equal(item?.group, 'Resume');
  const surface = members.get('career-hunter').ui.static.find(entry => entry.toolName === 'career-master-record');
  assert.equal(surface?.iframeUrl, '/api/career-hunter/master-record-ui');
  assert.equal(surface.group, 'Resume');
});

test('every shipped toolbar reference resolves once to its declared member rather than a copied URL', () => {
  const seen = new Set();
  for (const item of group.toolbar) {
    assert.ok(members.has(item.app), item.app);
    assert.equal(members.get(item.app).ui.static.filter(surface => surface.toolName === item.surface).length, 1, item.surface);
    assert.equal(seen.has(`${item.app}/${item.surface}`), false); seen.add(`${item.app}/${item.surface}`);
    assert.equal(Object.hasOwn(item, 'iframeUrl'), false);
  }
  for (const key of ['routes', 'tools', 'migrations', 'uses', 'ui']) assert.equal(Object.hasOwn(group, key), false, key);
});

test('Career configuration and sources are a visible borrowed navigation band', () => {
  assert.equal(group.kind, 'group');
  assert.equal(group.version, '1.1.15');
  assert.equal(group.chatBot, members.get('career-hunter').chatBot, 'the group\'s concierge is Career\'s own (1.1.12)');
  assert.deepEqual([...members.keys()], ['career-hunter', 'portrait-studio', 'social']);
  for (const surface of ['career-settings', 'career-companies']) {
    const item = group.toolbar.find(item => item.app === 'career-hunter' && item.surface === surface);
    assert.equal(item?.group, 'Configuration', surface);
    assert.equal(item.section, undefined, 'configuration is not confined to the bottom tray');
  }
  assert.equal(group.toolbar.some(item=>item.surface==='social-accounts'),false);
  assert.equal(group.setup.some(item=>item.app==='social'&&item.readiness==='facebook'),false);
  assert.ok(group.setup.length>0);
  for(const step of group.setup){
    if(step.fix)assert.ok(group.toolbar.some(item=>item.app===step.app&&item.surface===step.fix),step.fix);
  }
  assert.equal(group.experience, undefined, 'the group keeps its no-code contract; Career Hunter owns the authenticated experience');
});

test('the group manifest does not mention print-ingest', () => {
  const content = readFileSync(resolve(root, 'oshal-app.yaml'), 'utf8');
  assert.equal(content.includes('print-ingest'), false, 'no mention of print-ingest should remain');
});

 test('Career opens on Home, then Goals, then Search Jobs, and excludes the global Tickets workbench', () => {
  assert.equal(group.ribbon.defaultView, 'career-hunter--career-home');
  assert.ok(group.ribbon.hideFrameworkItems.includes('tickets'));
  assert.equal(group.toolbar[0].surface, 'career-home');
  assert.equal(group.toolbar[0].group, undefined, 'Home leads the bar ungrouped');
  assert.equal(group.toolbar[1].surface, 'career-goals');
  assert.equal(group.toolbar[1].group, undefined, 'Goals sits beside Home, ungrouped');
  assert.ok(members.get('career-hunter').ui.static.some(item => item.toolName === 'career-goals'), 'a real member surface');
  assert.equal(group.toolbar[2].surface, 'career-search');
  for (const surface of ['career-board','career-submission-activity']) assert.ok(group.toolbar.some(item => item.surface===surface));
  const search = members.get('career-hunter').ui.static.find(item => item.toolName === group.ribbon.defaultView.split('--')[1]);
  assert.equal(search?.iframeUrl, '/api/career-hunter/home');
  assert.ok(group.toolbar.some(item => item.app === 'career-hunter' && item.surface === group.ribbon.defaultView.split('--')[1]));
});
