/**
 * -----------------------------------------------------------------------------
 * @module phone-control-export-browser.test
 */
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createRequire } = require('node:module');

const PKG = path.resolve(__dirname, '..');
const REPO = path.resolve(PKG, '..');
const exportFmt = require(path.join(PKG, 'lib', 'export-format.js'));
const dbStore = require(path.join(PKG, 'lib', 'db.js'));
const { createPhoneControlRoutes } = require(path.join(PKG, 'routes', 'phone-control-routes.js'));

function loadTool(name) {
  const roots = [
    process.env.STORE_CI_TOOLCHAIN && path.join(process.env.STORE_CI_TOOLCHAIN, 'node_modules'),
    process.env.STORE_CI_TOOLCHAIN,
    path.join(REPO, 'scripts', 'toolchain', 'node_modules'),
  ].filter(Boolean);
  for (const root of roots) {
    if (fs.existsSync(path.join(root, name))) {
      return createRequire(path.join(root, 'index.js'))(name);
    }
  }
  throw new Error(`Toolchain dependency ${name} not found`);
}

const express = loadTool('express');
const { chromium } = loadTool('playwright');

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); }, { timeout: 120000 });
after(async () => { await browser?.close(); }, { timeout: 60000 });

test('export-format unit: formula neutralization, allowlisted queries, summary, and owner-free CSV/JSON', () => {
  assert.equal(exportFmt.csvCell('=SUM(A1)'), "'=SUM(A1)");
  assert.equal(exportFmt.csvCell('  =CMD(1)'), "'  =CMD(1)");
  assert.equal(exportFmt.csvCell('+Living, TV'), `"'` + `+Living, TV"`);
  assert.deepEqual(exportFmt.parseDevicesExportQuery({ platform: 'Android', form: 'TV', q: 'den' }), {
    ok: true, platform: 'android', form: 'tv', q: 'den',
  });
  assert.equal(exportFmt.parseDevicesExportQuery({ ownerSub: 'other' }).ok, false);
  assert.equal(exportFmt.parseDevicesExportQuery({ platform: 'windows' }).ok, false);
  assert.equal(exportFmt.parseHistoryExportQuery({ outcome: 'failed', limit: '50' }).ok, true);
  assert.equal(exportFmt.parseHistoryExportQuery({ limit: '999' }).ok, false);
  assert.equal(exportFmt.parseHistoryExportQuery({ token: 'replace-with-value' }).ok, false);

  const devices = [
    {
      id: 'ph_1',
      name: '=CMD Fire TV',
      platform: 'android',
      form: 'tv',
      address: '192.0.2.10:5555',
      computerNodeId: '11111111-1111-4111-8111-111111111111',
      controlEnabled: true,
      ownerSub: 'secret-owner-sub',
      updatedAt: '2026-12-19T12:00:00.000Z',
    },
  ];
  const csv = exportFmt.devicesToCsv(devices);
  assert.match(csv, /^Device ID,Name,Platform,Form,Address,Computer ID,Control Enabled,Updated At\r\n/);
  assert.match(csv, /ph_1,'=CMD Fire TV,android,tv,192\.0\.2\.10:5555,/);
  assert.equal(csv.includes('secret-owner-sub'), false);

  const json = exportFmt.buildDevicesJsonExport(devices, [], { platform: '', form: '', q: '' }, '2026-12-19T12:05:00.000Z');
  assert.equal(JSON.stringify(json).includes('secret-owner-sub'), false);
  assert.equal(json.summary.deviceCount, 1);

  const fleet = exportFmt.buildFleetSummary(
    devices,
    devices,
    [{ computerNodeId: '11111111-1111-4111-8111-111111111111', reportedAt: '2026-12-19T12:04:00.000Z' }],
    [{ ok: true, createdAt: '2026-12-19T12:03:00.000Z' }, { ok: false, createdAt: '2026-12-19T12:04:30.000Z' }],
    { platform: 'android', form: 'tv', q: 'fire' },
    '2026-12-19T12:05:00.000Z',
  );
  assert.equal(fleet.schema, 'oshal.phone-control.summary.v1');
  assert.deepEqual(fleet.devices, {
    total: 1, matched: 1, controlEnabled: 1, controlDisabled: 0,
    byPlatform: { android: 1, ios: 0 }, byForm: { phone: 0, tv: 1 },
  });
  assert.deepEqual(fleet.history, { total: 2, ok: 1, failed: 1, latestEventAt: '2026-12-19T12:04:30.000Z' });
  assert.equal(JSON.stringify(fleet).includes('secret-owner-sub'), false);
});

async function startFixtureServer() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-export-'));
  const db = dbStore.getDatabase(path.join(tmpDir, 'phone_control.sqlite'));
  const ownerA = { issuer: 'https://idp.example', sub: 'owner-a' };
  const ownerB = { issuer: 'https://idp.example', sub: 'owner-b' };
  const hostA = '11111111-1111-4111-8111-111111111111';
  const hostB = '22222222-2222-4222-8222-222222222222';

  const savedA1 = dbStore.savePhone(db, ownerA, { name: '=CMD Den Fire TV', platform: 'android', form: 'tv', computerNodeId: hostA, address: '192.0.2.21:5555' }).phone;
  const savedA2 = dbStore.savePhone(db, ownerA, { name: 'Office Pixel', platform: 'android', form: 'phone', computerNodeId: hostA, address: '192.0.2.22:5555' }).phone;
  dbStore.updatePhone(db, ownerA, savedA2.id, { controlEnabled: false });
  dbStore.savePhone(db, ownerB, { name: 'Foreign Owner Phone', platform: 'ios', form: 'phone', computerNodeId: hostB, address: 'AA:BB:CC:DD:EE:FF' });
  dbStore.saveComputerReport(db, ownerA, hostA, {
    version: '1.21.1',
    adb: { devices: [{ serial: '192.0.2.21:5555', state: 'device' }] },
  });
  dbStore.recordHistory(db, ownerA, { computerNodeId: hostA, phoneId: savedA1.id, action: 'key', summary: '+Pressed HOME', ok: true, exitCode: 0 });
  dbStore.recordHistory(db, ownerA, { computerNodeId: hostA, phoneId: savedA2.id, action: 'screen', summary: 'Capture timed out', ok: false, exitCode: 1, error: 'device offline' });
  dbStore.recordHistory(db, ownerB, { computerNodeId: hostB, action: 'key', summary: 'Foreign secret command', ok: true, exitCode: 0 });

  let activeActor = { isActive: true, issuer: 'https://idp.example', sub: 'owner-a' };
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    if (req.headers['x-test-anon'] === '1') {
      activeActor = null;
    } else {
      const sub = String(req.headers['x-test-sub'] || 'owner-a');
      activeActor = { isActive: true, issuer: 'https://idp.example', sub };
    }
    next();
  });
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  app.get(/^\/shared\/.*\.css$/, (_req, res) => res.type('text/css').send(''));
  app.get('/shared/ui/js/jarvis-chat-frame.js', (_req, res) => res.type('application/javascript').send('export function mountJarvisChat(){return {focus(){},destroy(){}};}'));
  app.get('/shared/ui/js/surface-bridge-client.js', (_req, res) => res.type('application/javascript').send('export function createSurfaceBridgeClient(){return {attach(){},emitContext(){}};}'));
  app.get(/^\/shared\/.*\.js$/, (_req, res) => res.type('application/javascript').send(''));
  app.get('/ui/kernel/screen.css', (_req, res) => res.type('text/css').send(''));
  app.get('/ui/kernel/table.js', (_req, res) => res.type('application/javascript').send(''));
  app.get('/api/computers', (_req, res) => res.json({
    computers: [
      { id: hostA, name: 'Studio Linux', connected: true, can_control: true, this_device: true, platform: 'linux', arch: 'arm64', tools: ['desktop.control'], bound: [] },
      { id: '33333333-3333-4333-8333-333333333333', name: 'Garage Laptop', connected: false, can_control: false, this_device: false, platform: 'linux', arch: 'x64', tools: [], bound: [] },
    ],
  }));
  app.post('/api/computers/:id/run', (_req, res) => res.json({
    exitCode: 0,
    stdout: JSON.stringify({ version: '1.21.1', adb: { devices: [{ serial: '192.0.2.21:5555', state: 'device' }] } }),
    stderr: '',
  }));
  const pcRouter = createPhoneControlRoutes({
    appPackageDir: PKG,
    db,
    authorization: { registerResource() {}, currentActor: () => activeActor },
  });
  app.use('/api/phone-control', (req, res, next) => pcRouter.handle(req, res, next));
  app.get('/api/rdp/sessions', (_req, res) => res.json({ sessions: [] }));
  app.get('/api/downloads/manifest', (_req, res) => res.json({ platforms: [] }));

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  };
  return { origin, close };
}

test('compiled Phone & Device Control export & summary routes enforce auth, owner isolation, query guards, and GET/HEAD parity', async () => {
  const { origin, close } = await startFixtureServer();
  try {
    const anon = await fetch(`${origin}/api/phone-control/exports/devices.csv`, { headers: { 'x-test-anon': '1' } });
    assert.equal(anon.status, 401);
    const anonSummary = await fetch(`${origin}/api/phone-control/exports/summary`, { headers: { 'x-test-anon': '1' } });
    assert.equal(anonSummary.status, 401);

    const bad = await fetch(`${origin}/api/phone-control/exports/devices.json?ownerSub=owner-b`);
    assert.equal(bad.status, 400);
    const badSummary = await fetch(`${origin}/api/phone-control/exports/summary?userSub=owner-b`);
    assert.equal(badSummary.status, 400);

    const summaryRes = await fetch(`${origin}/api/phone-control/exports/summary?form=tv`);
    assert.equal(summaryRes.status, 200);
    assert.equal(summaryRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(summaryRes.headers.get('cache-control'), 'private, no-store');
    assert.equal(summaryRes.headers.get('x-export-count'), '1');
    const summaryJson = await summaryRes.json();
    assert.equal(summaryJson.schema, 'oshal.phone-control.summary.v1');
    assert.deepEqual(summaryJson.devices, {
      total: 2, matched: 1, controlEnabled: 1, controlDisabled: 0,
      byPlatform: { android: 1, ios: 0 }, byForm: { phone: 0, tv: 1 },
    });
    assert.equal(summaryJson.history.total, 2);
    assert.equal(JSON.stringify(summaryJson).includes('Foreign Owner Phone'), false);
    assert.equal(JSON.stringify(summaryJson).includes('owner-a'), false);

    const summaryHead = await fetch(`${origin}/api/phone-control/exports/summary?form=tv`, { method: 'HEAD' });
    assert.equal(summaryHead.status, 200);
    assert.equal(summaryHead.headers.get('x-export-count'), '1');
    assert.ok(Number(summaryHead.headers.get('content-length')) > 50);
    assert.equal(await summaryHead.text(), '');

    const devCsv = await fetch(`${origin}/api/phone-control/exports/devices.csv?form=tv`);
    assert.equal(devCsv.status, 200);
    assert.equal(devCsv.headers.get('content-disposition'), 'attachment; filename="phone-control-devices.csv"');
    assert.equal(devCsv.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(devCsv.headers.get('cache-control'), 'private, no-store');
    assert.equal(devCsv.headers.get('x-export-count'), '1');
    const devCsvText = await devCsv.text();
    assert.match(devCsvText, /'=CMD Den Fire TV,android,tv/);
    assert.doesNotMatch(devCsvText, /Foreign Owner Phone/);
    assert.doesNotMatch(devCsvText, /Office Pixel/);

    const devCsvHead = await fetch(`${origin}/api/phone-control/exports/devices.csv?form=tv`, { method: 'HEAD' });
    assert.equal(devCsvHead.status, 200);
    assert.equal(devCsvHead.headers.get('x-export-count'), '1');
    assert.equal(Number(devCsvHead.headers.get('content-length')), Buffer.byteLength(devCsvText, 'utf8'));
    assert.equal(await devCsvHead.text(), '');

    const devJson = await fetch(`${origin}/api/phone-control/exports/devices.json`);
    assert.equal(devJson.status, 200);
    assert.equal(devJson.headers.get('content-disposition'), 'attachment; filename="phone-control-devices.json"');
    assert.equal(devJson.headers.get('x-export-count'), '2');
    const parsedDevs = JSON.parse(await devJson.text());
    assert.equal(parsedDevs.summary.deviceCount, 2);
    assert.equal(parsedDevs.summary.controlEnabledCount, 1);
    assert.equal(JSON.stringify(parsedDevs).includes('Foreign Owner Phone'), false);
    assert.equal(JSON.stringify(parsedDevs).includes('owner-a'), false);

    const devJsonHead = await fetch(`${origin}/api/phone-control/exports/devices.json`, { method: 'HEAD' });
    assert.equal(devJsonHead.status, 200);
    assert.equal(devJsonHead.headers.get('x-export-count'), '2');
    assert.equal(await devJsonHead.text(), '');

    const histCsv = await fetch(`${origin}/api/phone-control/exports/history.csv?outcome=failed`);
    assert.equal(histCsv.status, 200);
    assert.equal(histCsv.headers.get('content-disposition'), 'attachment; filename="phone-control-history.csv"');
    assert.equal(histCsv.headers.get('x-export-count'), '1');
    const histCsvText = await histCsv.text();
    assert.match(histCsvText, /Capture timed out/);
    assert.doesNotMatch(histCsvText, /Pressed HOME/);
    assert.doesNotMatch(histCsvText, /Foreign secret command/);

    const histCsvHead = await fetch(`${origin}/api/phone-control/exports/history.csv?outcome=failed`, { method: 'HEAD' });
    assert.equal(histCsvHead.status, 200);
    assert.equal(histCsvHead.headers.get('x-export-count'), '1');
    assert.equal(await histCsvHead.text(), '');

    const histJson = await fetch(`${origin}/api/phone-control/exports/history.json`);
    assert.equal(histJson.status, 200);
    assert.equal(histJson.headers.get('x-export-count'), '2');
    const parsedHist = JSON.parse(await histJson.text());
    assert.deepEqual(parsedHist.summary, { total: 2, ok: 1, failed: 1 });
    assert.equal(JSON.stringify(parsedHist).includes('Foreign secret command'), false);

    const histJsonHead = await fetch(`${origin}/api/phone-control/exports/history.json`, { method: 'HEAD' });
    assert.equal(histJsonHead.status, 200);
    assert.equal(histJsonHead.headers.get('x-export-count'), '2');
    assert.equal(await histJsonHead.text(), '');
  } finally {
    await close();
  }
});

for (const vp of [
  { name: '1440x900', width: 1440, height: 900, phone: false },
  { name: '412x915', width: 412, height: 915, phone: true },
]) {
  test(`${vp.name}: Phone & Device Control filters overview by state/search and serves native CSV exports`, { timeout: 60000 }, async () => {
    const { origin, close } = await startFixtureServer();
    const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: vp.phone, hasTouch: vp.phone });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('response', (res) => { if (res.status() >= 400) errors.push(`http ${res.status()}: ${res.url()}`); });
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`); });

    try {
      await page.goto(`${origin}/api/phone-control/ui`, { waitUntil: 'networkidle' });
      await page.locator('#computerRail .pc-rail-item').first().waitFor();

      // Summary chips reflect the full fleet initially.
      assert.match(await page.locator('#deviceSummaryChips').innerText(), /4 devices/);
      assert.match(await page.locator('#deviceSummaryChips').innerText(), /2 connected/);

      // Filter by Not connected -> shows Garage Laptop and updates summary chips.
      await page.selectOption('#deviceStatusFilter', 'offline');
      assert.match(await page.locator('#computerRail').innerText(), /Garage Laptop/);
      assert.match(await page.locator('#deviceSummaryChips').innerText(), /of 4 shown/);

      // Filter by Control off -> surfaces Office Pixel under Studio Linux.
      await page.selectOption('#deviceStatusFilter', 'control-off');
      assert.match(await page.locator('#computerRail').innerText(), /Office Pixel/);

      // Reset state filter and type search -> CSV & JSON device links carry ?q=den.
      await page.selectOption('#deviceStatusFilter', '');
      await page.fill('#deviceSearch', 'Den');
      assert.equal(await page.getAttribute('#exportDevicesCsv', 'href'), '/api/phone-control/exports/devices.csv?q=den');
      assert.equal(await page.getAttribute('#exportDevicesJson', 'href'), '/api/phone-control/exports/devices.json?q=den');
      assert.equal(await page.getAttribute('#exportHistoryCsv', 'href'), '/api/phone-control/exports/history.csv');
      assert.equal(await page.getAttribute('#exportHistoryJson', 'href'), '/api/phone-control/exports/history.json');

      const [devResp, devJsonResp, histResp, histJsonResp] = await Promise.all([
        context.request.get(`${origin}${await page.getAttribute('#exportDevicesCsv', 'href')}`),
        context.request.get(`${origin}${await page.getAttribute('#exportDevicesJson', 'href')}`),
        context.request.get(`${origin}${await page.getAttribute('#exportHistoryCsv', 'href')}`),
        context.request.get(`${origin}${await page.getAttribute('#exportHistoryJson', 'href')}`),
      ]);
      assert.equal(devResp.status(), 200);
      assert.equal(devResp.headers()['content-disposition'], 'attachment; filename="phone-control-devices.csv"');
      assert.match(await devResp.text(), /'=CMD Den Fire TV/);
      assert.equal(devJsonResp.status(), 200);
      assert.equal(devJsonResp.headers()['content-disposition'], 'attachment; filename="phone-control-devices.json"');
      assert.equal(JSON.parse(await devJsonResp.text()).summary.deviceCount, 1);
      assert.equal(histResp.status(), 200);
      assert.equal(histResp.headers()['content-disposition'], 'attachment; filename="phone-control-history.csv"');
      assert.match(await histResp.text(), /'\+Pressed HOME/);
      assert.equal(histJsonResp.status(), 200);
      assert.equal(histJsonResp.headers()['content-disposition'], 'attachment; filename="phone-control-history.json"');
      assert.equal(JSON.parse(await histJsonResp.text()).summary.total, 2);

      // Escape inside #deviceSearch resets both search and state filter cleanly.
      await page.selectOption('#deviceStatusFilter', 'offline');
      await page.focus('#deviceSearch');
      await page.keyboard.press('Escape');
      assert.equal(await page.inputValue('#deviceSearch'), '');
      assert.equal(await page.inputValue('#deviceStatusFilter'), '');
      assert.match(await page.locator('#deviceSummaryChips').innerText(), /4 devices/);

      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(overflow <= 0, `${vp.name}: horizontal overflow ${overflow}px`);
      for (const sel of ['#deviceStatusFilter', '#exportDevicesCsv', '#exportDevicesJson', '#exportHistoryCsv', '#exportHistoryJson']) {
        const box = await page.locator(sel).boundingBox();
        assert.ok(box && box.height >= 44 && box.width >= 44, `${vp.name}: ${sel} box ${JSON.stringify(box)} < 44x44`);
      }
      assert.deepEqual(errors, [], `${vp.name}: unexpected browser errors: ${errors.join('; ')}`);
    } finally {
      await context.close();
      await close();
    }
  });
}
