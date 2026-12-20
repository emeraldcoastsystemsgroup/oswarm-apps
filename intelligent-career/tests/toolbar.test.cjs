'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { existsSync, readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { createRequire } = require('node:module');
const root = resolve(__dirname, '..'), store = resolve(root, '..');
const core = resolve(process.env.OSHAL_CORE_ROOT || resolve(store, '../oshal'));
const candidates = [
  process.env.STORE_CI_TOOLCHAIN && resolve(process.env.STORE_CI_TOOLCHAIN, 'node_modules'),
  process.env.STORE_CI_TOOLCHAIN,
  resolve(store, 'scripts/toolchain/node_modules'),
  resolve(core, 'node_modules'),
].filter(Boolean);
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
    const matches = members.get(item.app).ui.static.filter(surface => surface.toolName === item.surface);
    assert.equal(matches.length, 1, item.surface);
    assert.ok(typeof matches[0].label === 'string' && matches[0].label.trim().length > 0, `${item.app}/${item.surface} label`);
    assert.ok(typeof matches[0].iframeUrl === 'string' && matches[0].iframeUrl.startsWith('/'), `${item.app}/${item.surface} iframeUrl`);
    assert.deepEqual(Object.keys(item).filter(key => !['app', 'surface', 'group', 'section'].includes(key)), []);
    assert.equal(seen.has(`${item.app}/${item.surface}`), false); seen.add(`${item.app}/${item.surface}`);
    assert.equal(Object.hasOwn(item, 'iframeUrl'), false);
  }
  for (const key of ['bots', 'routes', 'tools', 'migrations', 'uses', 'ui', 'workflow', 'smoke']) {
    assert.equal(Object.hasOwn(group, key), false, key);
  }
});

test('Career configuration and sources are a visible borrowed navigation band', () => {
  assert.equal(group.kind, 'group');
  assert.equal(group.version, '1.1.17');
  assert.equal(group.testing?.version, 1);
  assert.equal(group.testing?.catalog, 'tests/test-lab.yaml');
  assert.equal(existsSync(resolve(root, group.testing.catalog)), true);
  assert.equal(group.chatBot, members.get('career-hunter').chatBot, 'the group\'s concierge is Career\'s own (1.1.12)');
  assert.deepEqual([...members.keys()], ['career-hunter', 'portrait-studio', 'social']);
  for (const surface of ['career-settings', 'career-companies']) {
    const item = group.toolbar.find(item => item.app === 'career-hunter' && item.surface === surface);
    assert.equal(item?.group, 'Configuration', surface);
    assert.equal(item.section, undefined, 'configuration is not confined to the bottom tray');
  }
  assert.equal(group.toolbar.some(item => item.surface === 'social-accounts'), false);
  assert.equal(group.setup.some(item => item.app === 'social' && item.readiness === 'facebook'), false);
  assert.equal(group.experience, undefined, 'the group keeps its no-code contract; Career Hunter owns the authenticated experience');
});

test('every setup step maps to a declared member readiness probe and borrowed fix surface', () => {
  assert.ok(Array.isArray(group.setup) && group.setup.length >= 5);
  const seenProbes = new Set();
  for (const step of group.setup) {
    const member = members.get(step.app);
    assert.ok(member, step.app);
    assert.ok(typeof step.label === 'string' && step.label.trim().length > 0, 'setup label');
    const probes = Array.isArray(member.readiness) ? member.readiness : [];
    assert.ok(probes.some(probe => probe && probe.name === step.readiness), `${step.app} readiness ${step.readiness}`);
    assert.ok(group.toolbar.some(item => item.app === step.app && item.surface === step.fix), step.fix);
    const probeKey = `${step.app}/${step.readiness}`;
    assert.equal(seenProbes.has(probeKey), false, `duplicate setup probe ${probeKey}`);
    seenProbes.add(probeKey);
  }
});

test('the connector allow-list is exactly the union of the three required members', () => {
  const offered = new Set(group.dependencies.required.apps.flatMap(name => members.get(name).dependencies?.optional?.connectors || []));
  assert.deepEqual(new Set(group.dependencies.optional.connectors), offered);
  assert.deepEqual(group.dependencies.required.connectors, []);
});

test('Job Search borrows Interviews from Career Hunter by surface name', () => {
  const item = group.toolbar.find(entry => entry.app === 'career-hunter' && entry.surface === 'career-interviews');
  assert.equal(item?.group, 'Job Search');
  const surface = members.get('career-hunter').ui.static.find(entry => entry.toolName === 'career-interviews');
  assert.equal(surface?.iframeUrl, '/api/career-hunter/interview');
  assert.equal(surface?.label, 'Interviews');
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

test('group keeps zero executable directories on disk and matches catalog & audit versions', () => {
  for (const dir of ['routes', 'src-routes', 'lib', 'tools', 'migrations', 'ui']) {
    assert.equal(existsSync(resolve(root, dir)), false, `ADR-141 group must not carry ${dir}/`);
  }
  assert.equal(existsSync(resolve(root, 'HOME.md')), true, 'HOME.md present');
  const audit = JSON.parse(readFileSync(resolve(store, 'audits', 'intelligent-career.json'), 'utf8'));
  const catalog = JSON.parse(readFileSync(resolve(store, 'marketplace.json'), 'utf8'));
  const entry = catalog.apps.find(app => app.name === 'intelligent-career');
  assert.ok(entry, 'marketplace.json lists intelligent-career');
  assert.equal(audit.version, group.version, 'audits/intelligent-career.json version matches manifest');
  assert.equal(entry.version, group.version, 'marketplace.json version matches manifest');
  assert.deepEqual(entry.dependencies?.apps, group.dependencies.required.apps, 'marketplace dependencies match required apps');
});

test('all required members declare active status, safe same-origin URLs/probes, and <= 256 authz bindings without collisions', () => {
  const split = p => String(p).split('/').filter(Boolean);
  for (const [name, member] of members) {
    assert.ok(['active', 'inactive'].includes(member.status), `${name} must declare active or inactive status (got ${member.status})`);
    assert.notEqual(member.chatBot, 'general-bot', `${name} owns a specialist concierge`);
    for (const item of group.toolbar.filter(t => t.app === name)) {
      const surface = member.ui.static.find(s => s.toolName === item.surface);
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
