'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const PKG = path.resolve(__dirname, '..');
const rawTc = process.env.STORE_CI_TOOLCHAIN || path.resolve(PKG, '../scripts/toolchain/node_modules');
const TOOLCHAIN = fs.existsSync(path.join(rawTc, 'node_modules', 'express')) ? path.join(rawTc, 'node_modules') : rawTc;
const express = require(path.join(TOOLCHAIN, 'express'));

function loadHomeModules(dataDir) {
  const prevPkg = process.env.OSHAL_PACKAGE_DATA_DIR;
  const prevHome = process.env.OSHAL_HOME_DATA_DIR;
  process.env.OSHAL_PACKAGE_DATA_DIR = dataDir;
  process.env.OSHAL_HOME_DATA_DIR = dataDir;
  const stubs = {
    express,
    '@/shared/logger': { createChildLogger: () => ({ info() {}, warn() {}, error() {}, debug() {} }) },
    '@/features/agent-management': { BotNodeClient: class {}, createRegistryEndpointResolver: () => ({}) },
    '@/app/routes/connectors-routes': { getValidAccessToken: async () => null },
    '@/app/home-schedule-dispatch': { getHomeScheduleService: () => null },
    '@/shared/utils/sun-times': { nextSunEvent: () => null },
    '@/app/routes/inline-bot-execution': { executeBotOrInline: async () => ({ response: '' }) },
    '@/shared/security/explicit-write-confirmation': {
      hasExplicitWriteConfirmation: (b) => b?.confirm === true,
      confirmationRequiredPayload: (code) => ({ error: 'confirmation_required', code }),
    },
  };
  const orig = Module._load;
  Module._load = function patched(req, ...rest) {
    if (Object.prototype.hasOwnProperty.call(stubs, req)) return stubs[req];
    return orig.call(this, req, ...rest);
  };
  try {
    const names = ['home-local-swarm.js', 'home-lan-devices.js', 'home-operations-guide.js', 'home-inventory-export.js', 'home-routes.js'];
    const loaded = {};
    for (const name of names) {
      const modPath = path.join(PKG, 'routes', name);
      delete require.cache[require.resolve(modPath)];
      loaded[name] = require(modPath);
    }
    return {
      loaded,
      restore() {
        if (prevPkg === undefined) delete process.env.OSHAL_PACKAGE_DATA_DIR;
        else process.env.OSHAL_PACKAGE_DATA_DIR = prevPkg;
        if (prevHome === undefined) delete process.env.OSHAL_HOME_DATA_DIR;
        else process.env.OSHAL_HOME_DATA_DIR = prevHome;
      },
    };
  } finally { Module._load = orig; }
}

function seedOwnerFiles(tmp, loaded) {
  const mkDir = (sub) => { const d = path.join(tmp, sub); fs.mkdirSync(d, { recursive: true }); return d; };
  const aliceDir = mkDir('alice');
  fs.writeFileSync(path.join(aliceDir, 'devices.json'), JSON.stringify({
    generatedAt: '2026-12-19T18:00:00Z',
    hubs: ['smartthings'],
    devices: [
      { key: 'den-lamp', name: 'Den Lamp', room: 'Den', switch: 'on', level: 60, capabilities: ['switch', 'switchLevel'], sources: [{ hub: 'smartthings' }] },
      { key: 'porch', name: 'Porch Light', room: 'Exterior', switch: 'off', capabilities: ['switch'], sources: [{ hub: 'smartthings' }] },
      { key: 'fridge', name: 'Family Hub Fridge', room: 'Kitchen', temperatureF: 37, capabilities: ['refrigeration'], sources: [{ hub: 'smartthings' }] },
    ],
  }));
  fs.writeFileSync(path.join(aliceDir, 'scenes.json'), JSON.stringify({ scenes: [{ key: 'evening', name: 'Evening', steps: [{ device: 'den-lamp', cmd: 'on' }] }] }));
  fs.writeFileSync(path.join(aliceDir, 'smartthings-token.json'), JSON.stringify({ token: 'replace-with-smartthings-secret-alice' }));
  loaded['home-lan-devices.js'].writeLan('alice', { tvs: [{ id: 'tv-a', name: 'Den Roku', kind: 'roku', room: 'Den', controllable: true }] });
  loaded['home-operations-guide.js'].updateOperationsGuideEntry('alice', {
    id: 'alice-fridge-note', title: 'Fridge filter cadence', device: 'refrigerator', content: 'Swap the water filter every 6 months.',
  });
  loaded['home-operations-guide.js'].updateOperationsGuideEntry('alice', {
    id: 'alice-tv-note', title: 'Roku HDMI input', device: 'Den Roku', content: 'Uses HDMI 2 on the soundbar.',
  });

  const bobDir = mkDir('bob');
  fs.writeFileSync(path.join(bobDir, 'devices.json'), JSON.stringify({
    generatedAt: '2026-12-19T18:00:00Z', hubs: ['smartthings'],
    devices: [{ key: 'bob-lock', name: 'Bob Vault Lock', room: 'Office', switch: 'on', capabilities: ['lock'] }],
  }));
  loaded['home-operations-guide.js'].updateOperationsGuideEntry('bob', {
    id: 'bob-private-note', title: 'Bob secret code note', device: 'lock', content: 'Bob only note content.',
  });
}

test('summarizeHomeInventory, filterOperationsGuideEntries, deleteOperationsGuideEntry, and operationsGuideToMarkdown', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'home-runbook-unit-'));
  const { loaded, restore } = loadHomeModules(tmp);
  try {
    const exp = loaded['home-inventory-export.js'];
    const guideLib = loaded['home-operations-guide.js'];
    const rows = exp.buildInventoryRows({
      generatedAt: '2026-12-19T18:00:00Z',
      devices: [
        { key: 'a', name: 'Lamp A', room: 'Den', switch: 'on', capabilities: ['switch'] },
        { key: 'b', name: 'Lamp B', room: 'Den', switch: 'off', capabilities: ['switch'] },
        { key: 'c', name: 'Hall Sensor', capabilities: ['temperatureMeasurement'] },
      ],
    }, [{ id: 'tv-1', name: 'Living TV', kind: 'roku', room: 'Living Room', controllable: true }]);
    const summary = exp.summarizeHomeInventory({
      rows, hubDeviceCount: 3, tvCount: 1, sceneCount: 2, runbookEntryCount: 1, discoveredDeviceCount: 2, hubs: ['smartthings'], lastRead: '2026-12-19T18:00:00Z',
    });
    assert.deepEqual(summary.switches, { on: 1, off: 1, unreported: 2 });
    assert.deepEqual(summary.byRoom, { Den: 2, 'Living Room': 1, Unassigned: 1 });
    assert.equal(summary.totalDevices, 4);

    guideLib.updateOperationsGuideEntry('alice', { id: 'n-1', title: 'Fridge check', device: 'fridge', content: 'Check crisper drawer.' });
    guideLib.updateOperationsGuideEntry('bob', { id: 'b-1', title: 'Bob note', content: 'Private to Bob.' });
    const md = guideLib.operationsGuideToMarkdown(guideLib.readOperationsGuide('alice'), { q: 'crisper', exportedAt: '2026-12-19T18:05:00Z' });
    assert.match(md, /^# Open Swarm Smart Home Operations Guide/);
    assert.match(md, /### Fridge check/);
    assert.equal(md.includes('Private to Bob'), false);

    assert.equal(guideLib.deleteOperationsGuideEntry('alice', '../etc').error, 'invalid_entry_id');
    assert.equal(guideLib.deleteOperationsGuideEntry('alice', 'b-1').error, 'entry_not_found');
    const del = guideLib.deleteOperationsGuideEntry('alice', 'n-1');
    assert.equal(del.ok, true);
    assert.equal(guideLib.readOperationsGuide('alice').entries.some((e) => e.id === 'n-1'), false);
    assert.equal(guideLib.readOperationsGuide('bob').entries.some((e) => e.id === 'b-1'), true);
  } finally {
    restore();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('compiled home routes enforce auth, override guards, per-person isolation on /export/summary, /export/runbook.md, and DELETE /operations-guide/:id', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'home-runbook-routes-'));
  const { loaded, restore } = loadHomeModules(tmp);
  seedOwnerFiles(tmp, loaded);

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const sub = req.headers['x-test-sub'];
    req.oidc = sub && sub !== 'none' ? { isAuthenticated: () => true, user: { sub } } : { isAuthenticated: () => false };
    next();
  });
  app.use('/api/home', loaded['home-routes.js'].createHomeRoutes({ appPackageDir: PKG }));
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    restore();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  for (const [method, url] of [['GET', '/api/home/export/summary'], ['GET', '/api/home/export/runbook.md'], ['DELETE', '/api/home/operations-guide/alice-tv-note']]) {
    const r = await fetch(`${base}${url}`, { method, headers: { 'x-test-sub': 'none' } });
    assert.equal(r.status, 401, `${method} ${url} must require auth`);
    const ov = await fetch(`${base}${url}`, { method, headers: { 'x-test-sub': 'alice', 'x-oshal-owner': 'bob' } });
    assert.equal(ov.status, 400, `${method} ${url} must reject caller override headers`);
  }

  assert.equal((await fetch(`${base}/api/home/export/summary?bogus=1`, { headers: { 'x-test-sub': 'alice' } })).status, 400);
  assert.equal((await fetch(`${base}/api/home/export/runbook.md?owner=bob`, { headers: { 'x-test-sub': 'alice' } })).status, 400);

  const sumRes = await fetch(`${base}/api/home/export/summary?room=Den`, { headers: { 'x-test-sub': 'alice' } });
  assert.equal(sumRes.status, 200);
  assert.equal(sumRes.headers.get('cache-control'), 'private, no-store');
  assert.equal(sumRes.headers.get('x-content-type-options'), 'nosniff');
  const sum = await sumRes.json();
  assert.equal(sum.totalDevices, 2);
  assert.deepEqual(sum.switches, { on: 1, off: 0, unreported: 1 });
  assert.deepEqual(sum.byRoom, { Den: 2 });
  assert.equal(JSON.stringify(sum).includes('Bob Vault Lock'), false);
  assert.equal(JSON.stringify(sum).includes('replace-with-smartthings-secret-alice'), false);

  const headMd = await fetch(`${base}/api/home/export/runbook.md?q=HDMI`, { method: 'HEAD', headers: { 'x-test-sub': 'alice' } });
  assert.equal(headMd.status, 200);
  assert.equal(headMd.headers.get('content-disposition'), 'attachment; filename="smart-home-runbook.md"');
  assert.equal(headMd.headers.get('cache-control'), 'private, no-store');
  assert.equal(headMd.headers.get('x-content-type-options'), 'nosniff');

  const mdRes = await fetch(`${base}/api/home/export/runbook.md?q=HDMI`, { headers: { 'x-test-sub': 'alice' } });
  const mdText = await mdRes.text();
  assert.match(mdText, /### Roku HDMI input/);
  assert.equal(mdText.includes('Fridge filter cadence'), false);
  assert.equal(mdText.includes('Bob only note'), false);
  assert.equal(mdText.includes('replace-with-smartthings-secret-alice'), false);

  const crossDel = await fetch(`${base}/api/home/operations-guide/bob-private-note`, { method: 'DELETE', headers: { 'x-test-sub': 'alice' } });
  assert.equal(crossDel.status, 404);

  const okDel = await fetch(`${base}/api/home/operations-guide/alice-tv-note`, { method: 'DELETE', headers: { 'x-test-sub': 'alice' } });
  assert.equal(okDel.status, 200);
  assert.equal(okDel.headers.get('cache-control'), 'private, no-store');
  const delBody = await okDel.json();
  assert.equal(delBody.deletedId, 'alice-tv-note');
  assert.equal(delBody.guide.entries.some((e) => e.id === 'alice-tv-note'), false);
  assert.equal(loaded['home-operations-guide.js'].readOperationsGuide('bob').entries.some((e) => e.id === 'bob-private-note'), true);
});
