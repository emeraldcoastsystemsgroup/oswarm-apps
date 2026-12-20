'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const ROOT = path.resolve(__dirname, '..', '..');
const SYSTEM_DIR = path.resolve(__dirname, '..');
const SystemHub = require('../ui/system-hub.js');

function loadYamlLib() {
  const candidates = [
    process.env.STORE_CI_TOOLCHAIN,
    path.join(ROOT, 'scripts', 'toolchain'),
    ROOT,
  ].filter(Boolean);
  for (const dir of candidates) {
    try {
      return createRequire(path.join(dir, 'package.json'))('js-yaml');
    } catch { /* try next */ }
  }
  return require('js-yaml');
}

const yaml = loadYamlLib();

function readManifest(appSlug) {
  const raw = fs.readFileSync(path.join(ROOT, appSlug, 'oshal-app.yaml'), 'utf8');
  return yaml.load(raw);
}

test('system/oshal-app.yaml declares System Hub defaultView alongside Identity, Storage, and Cloud', () => {
  const manifest = readManifest('system');
  assert.equal(manifest.version, '1.0.4');
  assert.equal(manifest.chatBot, 'oshal-assistant');
  assert.equal(manifest.ribbon.defaultView, 'system-hub');

  const statics = manifest.ui.static;
  assert.deepEqual(
    statics.map((s) => s.toolName),
    ['system-hub', 'system-identity', 'system-storage', 'system-cloud'],
  );
  assert.equal(statics[0].iframeUrl, '/apps/system/ui/index.html');
  assert.ok(fs.existsSync(path.join(SYSTEM_DIR, 'ui', 'index.html')));
  assert.ok(fs.existsSync(path.join(SYSTEM_DIR, 'ui', 'system-hub.js')));
});

test('every System Hub destination URL matches a declared optional identity, storage, or cloud surface', () => {
  const identity = readManifest('identity');
  const storage = readManifest('storage');
  const cloud = readManifest('cloud');
  const storageRoutes = fs.readFileSync(path.join(ROOT, 'storage', 'routes', 'storage-routes.js'), 'utf8');
  const knownUrls = new Set([
    ...identity.ui.static.map((s) => s.iframeUrl),
    ...storage.ui.static.map((s) => s.iframeUrl),
    ...cloud.ui.static.map((s) => s.iframeUrl),
    '/utilities',
  ]);
  if (storageRoutes.includes("'/assistant/ui'")) knownUrls.add('/api/storage/assistant/ui');

  for (const entry of SystemHub.APPS) {
    assert.ok(knownUrls.has(entry.probeUrl), `probeUrl ${entry.probeUrl} must exist in ${entry.app}`);
    for (const mode of entry.modes) {
      assert.ok(knownUrls.has(mode.url), `mode url ${mode.url} must exist in ${entry.app}`);
    }
  }
});

test('SystemHub.filterApps filters accurately by category and search query', () => {
  assert.equal(SystemHub.filterApps('all', '').length, 3);

  const storage = SystemHub.filterApps('storage', '');
  assert.deepEqual(storage.map((a) => a.app), ['storage']);
  assert.equal(storage[0].modes.length, 3);

  const files = SystemHub.filterApps('all', 'files');
  assert.deepEqual(files.map((a) => a.app), ['storage']);
  assert.deepEqual(files[0].modes.map((m) => m.id), ['storage-files']);

  const cloud = SystemHub.filterApps('cloud', 'connections');
  assert.deepEqual(cloud.map((a) => a.app), ['cloud']);
  assert.deepEqual(cloud[0].modes.map((m) => m.id), ['cloud-connections']);

  assert.deepEqual(SystemHub.filterApps('all', 'nonexistent-system-app'), []);
});

test('SystemHub.readinessState and summarizeHub classify probes and counts deterministically', () => {
  assert.deepEqual(SystemHub.readinessState(200), { state: 'ready', label: 'Installed', tone: 'ok' });
  assert.deepEqual(SystemHub.readinessState(304), { state: 'ready', label: 'Installed', tone: 'ok' });
  assert.deepEqual(SystemHub.readinessState(401), { state: 'auth', label: 'Sign in required', tone: 'warn' });
  assert.deepEqual(SystemHub.readinessState(403), { state: 'auth', label: 'Sign in required', tone: 'warn' });
  assert.deepEqual(SystemHub.readinessState(404), { state: 'missing', label: 'Not installed yet', tone: 'muted' });
  assert.deepEqual(SystemHub.readinessState(503), { state: 'unknown', label: 'Status unavailable', tone: 'muted' });
  assert.deepEqual(SystemHub.readinessState(0), { state: 'unknown', label: 'Status unavailable', tone: 'muted' });

  const initial = SystemHub.summarizeHub(SystemHub.APPS, {});
  assert.equal(initial.visibleApps, 3);
  assert.equal(initial.visibleDestinations, 6);
  assert.equal(SystemHub.formatSummaryLine(initial), '3 of 3 apps · 6 destinations');

  const probed = SystemHub.summarizeHub(SystemHub.APPS, {
    identity: SystemHub.readinessState(200),
    storage: SystemHub.readinessState(401),
    cloud: SystemHub.readinessState(404),
  });
  assert.equal(probed.readyCount, 1);
  assert.equal(probed.authCount, 1);
  assert.equal(probed.missingCount, 1);
  assert.equal(
    SystemHub.formatSummaryLine(probed),
    '3 of 3 apps · 6 destinations · 1 installed · 1 sign-in required · 1 not installed',
  );
});

test('system/ui/index.html uses DOM APIs cleanly with zero innerHTML and zero object URLs', () => {
  const html = fs.readFileSync(path.join(SYSTEM_DIR, 'ui', 'index.html'), 'utf8');
  assert.doesNotMatch(html, /\binnerHTML\b/);
  assert.doesNotMatch(html, /\bcreateObjectURL\b/);
  assert.match(html, /id="categoryChips"/);
  assert.match(html, /id="systemSearch"/);
  assert.match(html, /id="checkAppsBtn"/);
});
