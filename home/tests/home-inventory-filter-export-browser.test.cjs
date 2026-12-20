'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const PKG = path.resolve(__dirname, '..');
const rawTc = process.env.STORE_CI_TOOLCHAIN || path.resolve(PKG, '../scripts/toolchain/node_modules');
const TOOLCHAIN = fs.existsSync(path.join(rawTc, 'node_modules', 'express')) ? path.join(rawTc, 'node_modules') : rawTc;
const express = require(path.join(TOOLCHAIN, 'express'));
const { chromium } = require(path.join(TOOLCHAIN, 'playwright'));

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

test('inventoryToCsv sanitizes spreadsheet formulas, preserves honest absent states, and diagnostics strips secrets', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'home-export-unit-'));
  const { loaded, restore } = loadHomeModules(tmp);
  try {
    const { buildInventoryRows, filterInventoryRows, inventoryToCsv, buildHomeDiagnosticsPayload, parseInventoryFilter } = loaded['home-inventory-export.js'];
    const rows = buildInventoryRows({
      generatedAt: '2026-12-19T15:00:00Z',
      devices: [
        { key: 'lamp', name: '=CMD("bad")', room: 'Den', switch: 'on', level: 42, capabilities: ['switch', 'switchLevel'], sources: [{ hub: 'smartthings' }] },
        { key: 'porch', name: 'Porch Light', room: 'Exterior', capabilities: ['switch'], sources: [{ hub: 'smartthings' }] },
      ],
    }, [{ id: 'tv-1', name: 'Living Room TV', kind: 'roku', room: 'Living Room', controllable: true }]);
    assert.equal(rows.length, 3);
    assert.equal(rows[1].state, 'State not reported');
    assert.equal(rows[1].brightness, '');
    const csv = inventoryToCsv(rows);
    assert.ok(csv.startsWith('Name,Category,Room,Source,State,Brightness,Temperature F,Capabilities,Last Read\r\n'));
    assert.match(csv, /"'=CMD\(""bad""\)"/);
    assert.match(csv, /Porch Light,Light or switch,Exterior,SmartThings,State not reported,,,switch,/);
    assert.match(csv, /Living Room TV,TV,Living Room,TV \(roku\),State not reported,,,remote-control,/);
    assert.deepEqual(filterInventoryRows(rows, { room: 'Den' }).map((r) => r.room), ['Den']);
    assert.deepEqual(filterInventoryRows(rows, { category: 'TV' }).map((r) => r.name), ['Living Room TV']);
    assert.throws(() => parseInventoryFilter({ unexpected: '1' }));

    const diag = buildHomeDiagnosticsPayload({
      index: { generatedAt: '2026-12-19T15:00:00Z', hubs: ['smartthings'], devices: [{ key: 'lamp', name: 'Lamp', token: 'SECRET_TOKEN_DO_NOT_LEAK' }] },
      scenes: [{ key: 'evening', name: 'Evening', steps: [{ device: 'lamp', cmd: 'on' }] }],
      tvs: [{ id: 'tv-1', name: 'Living Room TV', kind: 'roku', controllable: true }],
      guide: { discoveredDevices: [{ key: 'lamp' }], entries: [{ id: 'n1', title: 'Note', content: 'Check dimmer' }] },
      now: '2026-12-19T15:05:00Z',
    });
    assert.equal(diag.summary.deviceCount, 1);
    assert.equal(diag.summary.tvCount, 1);
    assert.equal(JSON.stringify(diag).includes('SECRET_TOKEN_DO_NOT_LEAK'), false);
  } finally {
    restore();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('desktop 1440x900 & phone 412x915: room/category filters and per-person CSV/JSON native exports on compiled home routes', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'home-export-e2e-'));
  const { loaded, restore } = loadHomeModules(tmp);
  t.after(() => { restore(); fs.rmSync(tmp, { recursive: true, force: true }); });

  const { writePersistedJson, saveSmartThingsToken } = loaded['home-local-swarm.js'];
  const { writeLan } = loaded['home-lan-devices.js'];
  const { updateOperationsGuideEntry } = loaded['home-operations-guide.js'];
  const { createHomeRoutes } = loaded['home-routes.js'];

  // Seed Alice and Bob independently, including a real saved SmartThings token for Alice that must never leak.
  saveSmartThingsToken('alice', 'st-secret-token-alice-9999');
  writePersistedJson('alice', 'devices.json', {
    generatedAt: '2026-12-19T15:00:00Z',
    hubs: ['smartthings'],
    devices: [
      { key: 'fridge', name: 'Family Hub Refrigerator', room: 'Kitchen', temperatureF: 37, capabilities: ['refrigeration'], sources: [{ hub: 'smartthings' }] },
      { key: 'lamp', name: '=Den Reading Lamp', room: 'Den', switch: 'on', level: 65, capabilities: ['switch', 'switchLevel'], sources: [{ hub: 'smartthings' }] },
      { key: 'porch', name: 'Porch Sconce', room: 'Entry', capabilities: ['switch'], sources: [{ hub: 'smartthings' }] },
    ],
    deviceCount: 3,
  });
  writePersistedJson('alice', 'scenes.json', { scenes: [{ key: 'evening', name: 'Evening Glow', steps: [{ device: 'lamp', cmd: 'on' }] }] });
  writeLan('alice', { tvs: [{ id: 'tv-alice', name: 'Den Streaming Stick', kind: 'roku', controllable: true }] });
  updateOperationsGuideEntry('alice', { title: 'Dimmer note', device: 'lamp', content: 'Keep at 65 percent at night.' });

  writePersistedJson('bob', 'devices.json', {
    generatedAt: '2026-12-19T15:00:00Z',
    hubs: ['smartthings'],
    devices: [{ key: 'bob-lock', name: 'Bob Private Lock', room: 'Vault', capabilities: ['lock'], sources: [{ hub: 'smartthings' }] }],
    deviceCount: 1,
  });

  let activeUser = 'alice';
  const app = express();
  app.use((req, _res, next) => {
    req.oidc = activeUser ? { isAuthenticated: () => true, user: { sub: activeUser } } : { isAuthenticated: () => false };
    next();
  });
  app.use('/api/home', createHomeRoutes({ pool: null, appPackageDir: PKG }));
  app.get('/api/computers', (_q, r) => r.json({ computers: [] }));
  app.get('/api/swarm/apps', (_q, r) => r.json({ apps: [{ name: 'home', authorized: true }] }));
  app.get('/shared/ui/css/:f', (_q, r) => r.type('text/css').send(''));
  app.get('/shared/ui/js/:f', (_q, r) => r.type('application/javascript').send(''));
  app.get('/cockpit/js/app-workflows.js', (_q, r) => r.type('application/javascript').send('export async function mountConnectedActions(){}'));
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  t.after(() => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }));
  const base = 'http://127.0.0.1:' + server.address().port;

  // Auth, override, filter validation, and cross-user isolation checks.
  activeUser = null;
  assert.equal((await fetch(`${base}/api/home/export/inventory.csv`)).status, 401);
  assert.equal((await fetch(`${base}/api/home/export/diagnostics.json`)).status, 401);
  activeUser = 'alice';
  assert.equal((await fetch(`${base}/api/home/export/inventory.csv`, { headers: { 'x-oshal-owner': 'bob' } })).status, 400);
  assert.equal((await fetch(`${base}/api/home/export/inventory.csv?bad=1`)).status, 400);
  assert.equal((await fetch(`${base}/api/home/export/diagnostics.json?bad=1`)).status, 400);

  const diagRes = await fetch(`${base}/api/home/export/diagnostics.json`);
  assert.equal(diagRes.status, 200);
  assert.match(diagRes.headers.get('content-type') || '', /^application\/json/i);
  assert.match(diagRes.headers.get('content-disposition') || '', /attachment; filename="smart-home-diagnostics\.json"/);
  assert.equal(diagRes.headers.get('x-content-type-options'), 'nosniff');
  const diagText = await diagRes.text();
  assert.equal(diagText.includes('st-secret-token-alice-9999'), false, 'diagnostics export must never leak saved SmartThings tokens');
  assert.equal(diagText.includes('Bob Private Lock'), false, 'Alice diagnostics must never include Bob devices');
  const diag = JSON.parse(diagText);
  assert.equal(diag.summary.deviceCount, 3);
  assert.equal(diag.summary.tvCount, 1);
  assert.equal(diag.summary.sceneCount, 1);
  assert.equal(diag.summary.runbookEntryCount, diag.operationsGuide.entries.length);
  assert.ok(diag.operationsGuide.entries.some((e) => e.title === 'Dimmer note'));

  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());

  for (const [width, height, mobile] of [[1440, 900, false], [412, 915, true]]) {
    const ctx = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile });
    const page = await ctx.newPage();
    const errors = [];
    const writes = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (req) => { if (req.method() !== 'GET') writes.push(`${req.method()} ${req.url()}`); });

    await page.goto(`${base}/api/home/ui`, { waitUntil: 'networkidle' });
    await page.locator('#homeFilterBar').waitFor({ state: 'visible', timeout: 10000 });
    await page.locator('#grid .card').nth(1).waitFor({ state: 'visible', timeout: 10000 });

    // Every visible button, input, select, and link in #homeView >= 44x44 and zero horizontal overflow.
    const layout = await page.evaluate(() => {
      const small = [];
      for (const el of document.querySelectorAll('#homeView button, #homeView input, #homeView select, #homeView a')) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && (r.width < 44 || r.height < 44)) {
          small.push({ tag: el.tagName, id: el.id, text: el.textContent?.trim(), w: Math.round(r.width), h: Math.round(r.height) });
        }
      }
      return { overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth, small };
    });
    assert.ok(layout.overflow <= 1, `zero horizontal overflow at ${width}px (delta=${layout.overflow})`);
    assert.deepEqual(layout.small, [], `all visible #homeView controls >= 44x44 at ${width}px: ${JSON.stringify(layout.small)}`);

    // Filter by category chip: Lights & switches -> hides kitchen & shows 2 cards.
    await page.locator('.home-filter-chip[data-home-category="devices"]').click();
    assert.equal(await page.locator('#grp-kitchen').isVisible(), false);
    assert.equal(await page.locator('#grid .card').count(), 2);
    assert.equal(await page.locator('#homeSelection').isVisible(), false, 'category filtering never auto-selects a device');

    // Filter by Room = Den -> narrows to 1 card and updates native CSV export href.
    await page.locator('#homeRoomFilter').selectOption('Den');
    assert.equal(await page.locator('#grid .card').count(), 1);
    const csvHref = await page.locator('#homeExportCsv').getAttribute('href');
    assert.equal(csvHref, '/api/home/export/inventory.csv?room=Den');
    const csvRes = await fetch(`${base}${csvHref}`);
    assert.equal(csvRes.status, 200);
    assert.match(csvRes.headers.get('content-type') || '', /^text\/csv/i);
    assert.match(csvRes.headers.get('content-disposition') || '', /attachment; filename="smart-home-inventory\.csv"/);
    const csvText = await csvRes.text();
    assert.match(csvText, /'=Den Reading Lamp/);
    assert.doesNotMatch(csvText, /Porch Sconce/);
    assert.doesNotMatch(csvText, /Bob Private Lock/);

    // Clear restores all groups and resets filters.
    await page.locator('#homeSearchClear').click();
    assert.equal(await page.locator('#grp-kitchen').isVisible(), true);
    assert.equal(await page.locator('#grid .card').count(), 2);
    assert.equal(await page.locator('#homeExportCsv').getAttribute('href'), '/api/home/export/inventory.csv');

    assert.deepEqual(writes, [], `filtering and exporting issued zero writes at ${width}px`);
    assert.deepEqual(errors, [], `zero pageerrors at ${width}px: ${errors.join('; ')}`);
    await ctx.close();
  }
});
