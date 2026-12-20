/**
 * -----------------------------------------------------------------------------
 * @module camera-fleet-summary-audit-json.test
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const Module = require('node:module');
const { createRequire } = require('node:module');

const PKG = path.resolve(__dirname, '..');
const exportLib = require('../routes/camera-export.js');

function loadToolchain() {
  const candidates = [];
  if (process.env.STORE_CI_TOOLCHAIN) {
    const raw = path.resolve(process.env.STORE_CI_TOOLCHAIN);
    candidates.push(path.join(raw, 'node_modules'), raw);
  }
  candidates.push(path.join(PKG, '..', 'scripts', 'toolchain', 'node_modules'));
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'express')) && fs.existsSync(path.join(dir, 'playwright'))) {
      const req = createRequire(path.join(dir, 'index.js'));
      return { express: req('express'), playwright: req('playwright') };
    }
  }
  return null;
}

const SAMPLE_FLEET = [
  {
    cameraId: 'cam-gopro', kind: 'gopro', online: true, remote: true, lastSeenMs: 1766145600000,
    endpointUrl: 'http://10.0.0.44:9100/secret-node', videoUrl: 'http://10.0.0.44:8554/stream',
    telemetry: { status: 'recording', connected: true, mode: 'video', recording: true, batteryPct: 42, sdRemainingPhotos: 210, sdRemainingVideoS: 1800, model: 'HERO12' },
  },
  {
    cameraId: 'cam-sim', kind: 'sim', online: true, remote: false, lastSeenMs: 1766145601000,
    telemetry: { status: 'connected', connected: true, mode: 'photo', recording: false, batteryPct: 88, sdRemainingPhotos: 90, sdRemainingVideoS: 600, model: 'Synthetic Cam' },
  },
  {
    cameraId: 'cam-off', kind: 'gopro', online: false, remote: true, lastSeenMs: 1766140000000,
    telemetry: { status: 'disconnected', connected: false, mode: 'video', recording: true, batteryPct: 5 },
  },
];

const SAMPLE_AUDIT = [
  { log_id: 'l-1', user_sub: 'op-a', camera_id: 'cam-gopro', op: 'record', outcome: 'ok', created_at: '2026-12-19T12:05:00.000Z' },
  { log_id: 'l-2', user_sub: 'op-a', camera_id: 'cam-gopro', op: 'photo<img src=x onerror="window.__camXss=1">', outcome: 'rejected', created_at: '2026-12-19T12:04:00.000Z' },
  { log_id: 'l-3', user_sub: 'op-b', camera_id: 'cam-gopro', op: 'deleteAll', outcome: 'ok', created_at: '2026-12-19T12:06:00.000Z' },
];

test('camera-export unit: summarizeFleet and buildAuditJsonExport enforce honest telemetry and allowlisting', () => {
  const sum = exportLib.summarizeFleet(SAMPLE_FLEET, SAMPLE_AUDIT.filter((r) => r.user_sub === 'op-a'), '2026-12-19T12:10:00.000Z');
  assert.deepEqual(sum.summary, {
    totalCameras: 3, onlineCameras: 2, offlineCameras: 1, recordingCameras: 1,
    simCameras: 1, realCameras: 2, lowestBatteryPct: 42,
    totalSdRemainingPhotos: 300, totalSdRemainingVideoS: 2400,
  });
  assert.deepEqual(sum.audit, { total: 2, ok: 1, rejected: 1 });
  const serialized = JSON.stringify(sum);
  assert.equal(serialized.includes('10.0.0.44'), false);
  assert.equal(serialized.includes('secret-node'), false);
  assert.equal(serialized.includes('op-a'), false);

  const unreported = exportLib.summarizeFleet([{ cameraId: 'cam-bare', kind: 'gopro', online: true, telemetry: { status: 'connected' } }], []);
  assert.equal(unreported.summary.lowestBatteryPct, null);
  assert.equal(unreported.summary.totalSdRemainingPhotos, null);
  assert.equal(unreported.summary.totalSdRemainingVideoS, null);

  const auditJson = exportLib.buildAuditJsonExport(
    SAMPLE_AUDIT.filter((r) => r.user_sub === 'op-a'),
    { cameraId: 'cam-gopro', outcome: '', op: '', q: 'record', limit: 50 },
    '2026-12-19T12:10:00.000Z',
  );
  assert.equal(JSON.stringify(auditJson).includes('op-a'), false);
  assert.equal(auditJson.summary.total, 2);
  assert.equal(auditJson.entries[0].logId, 'l-1');
});

function buildCameraStubs(express, fleetRef) {
  class CameraCommandError extends Error {}
  class CameraConfirmationRequiredError extends Error {}
  class CameraService {
    list() { return fleetRef.current; }
    getTelemetry(id) { return (fleetRef.current.find((c) => c.cameraId === id) || fleetRef.current[0]).telemetry; }
    getEvents() { return []; }
    getCaptures() { return []; }
    async execute() { return fleetRef.current[0].telemetry; }
  }
  return {
    express,
    '@/shared/logger': { createChildLogger: () => ({ error() {}, info() {}, warn() {} }) },
    '@/shared/services/database': { buildOwnerRlsPolicyStatements: () => [], runRuntimeSchemaBootstrap: async () => undefined },
    '@/shared/middleware/authz': { getTrustedServiceUserSub: () => null, hasValidServiceSecret: () => false },
    '@/features/camera': {
      CameraService, CameraCommandError, CameraConfirmationRequiredError, DEFAULT_CAMERA_ID: 'cam-gopro',
      normalizeCameraCommand: (a) => (a && a.op ? { command: { op: a.op }, errors: [] } : { command: null, errors: ['bad op'] }),
    },
    '@/app/routes/concierge-envelope': { extractEnvelopeJson: () => null, sayOr: (_o, f) => f },
    '@/features/agent-management': { BotNodeClient: class {}, createRegistryEndpointResolver: () => ({}) },
    '@/app/routes/inline-bot-execution': { executeBotOrInline: async () => ({ response: '{}' }) },
  };
}

async function startCameraServer(express, initialFleet) {
  const fleetRef = { current: initialFleet };
  const stubs = buildCameraStubs(express, fleetRef);
  const origLoad = Module._load;
  Module._load = function patched(request, parent, isMain) {
    if (Object.prototype.hasOwnProperty.call(stubs, request)) return stubs[request];
    return origLoad.call(this, request, parent, isMain);
  };
  const routePath = require.resolve('../routes/camera-routes.js');
  delete require.cache[routePath];
  const { createCameraRoutes } = require(routePath);
  Module._load = origLoad;

  const pool = {
    async query(sql, params) {
      if (String(sql).includes('FROM camera_command_log')) {
        const [sub, lim] = params;
        return { rows: SAMPLE_AUDIT.filter((r) => r.user_sub === sub).slice(0, lim) };
      }
      return { rows: [] };
    },
  };
  let activeSub = 'op-a';
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const sub = req.headers['x-test-sub'] === 'none' ? null : (req.headers['x-test-sub'] || activeSub);
    req.oidc = sub ? { isAuthenticated: () => true, user: { sub } } : { isAuthenticated: () => false };
    next();
  });
  app.get('/shared/ui/css/surface-themes.css', (_req, res) => res.type('css').send(''));
  app.get('/shared/ui/css/surface-glass.css', (_req, res) => res.type('css').send(''));
  app.get('/shared/ui/css/app-view.css', (_req, res) => res.type('css').send(''));
  app.get('/shared/ui/js/surface-theme.js', (_req, res) => res.type('js').send(''));
  app.get('/shared/ui/js/app-view.js', (_req, res) => res.type('js').send(''));
  app.get('/cockpit/js/app-workflows.js', (_req, res) => res.type('js').send('export async function mountConnectedActions(){return false;}'));
  app.use('/api/camera', createCameraRoutes({ pool, appPackageDir: PKG }));
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    base: `http://127.0.0.1:${server.address().port}`,
    fleetRef,
    setSub(sub) { activeSub = sub; },
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

test('compiled routes enforce auth, override guards, operator isolation, and headers on /fleet/summary and /audit/export.json', async (t) => {
  const tc = loadToolchain();
  assert.ok(tc, 'store toolchain with express must be available');
  const srv = await startCameraServer(tc.express, SAMPLE_FLEET);
  t.after(() => srv.close());

  const anonSum = await fetch(`${srv.base}/api/camera/fleet/summary`, { headers: { 'x-test-sub': 'none' } });
  assert.equal(anonSum.status, 401);
  const anonJson = await fetch(`${srv.base}/api/camera/audit/export.json`, { headers: { 'x-test-sub': 'none' } });
  assert.equal(anonJson.status, 401);

  const overrideRes = await fetch(`${srv.base}/api/camera/fleet/summary`, { headers: { 'x-user-sub': 'op-b' } });
  assert.equal(overrideRes.status, 400);
  const badQuery = await fetch(`${srv.base}/api/camera/fleet/summary?tenant=other`);
  assert.equal(badQuery.status, 400);
  const badJsonQuery = await fetch(`${srv.base}/api/camera/audit/export.json?owner=op-b`);
  assert.equal(badJsonQuery.status, 400);

  const sumRes = await fetch(`${srv.base}/api/camera/fleet/summary`);
  assert.equal(sumRes.status, 200);
  assert.equal(sumRes.headers.get('cache-control'), 'private, no-store');
  assert.equal(sumRes.headers.get('x-content-type-options'), 'nosniff');
  const sumBody = await sumRes.json();
  assert.equal(sumBody.summary.onlineCameras, 2);
  assert.equal(sumBody.summary.recordingCameras, 1);
  assert.equal(sumBody.summary.lowestBatteryPct, 42);
  assert.equal(sumBody.audit.total, 2);
  assert.equal(JSON.stringify(sumBody).includes('10.0.0.44'), false);
  assert.equal(JSON.stringify(sumBody).includes('deleteAll'), false);

  const headRes = await fetch(`${srv.base}/api/camera/audit/export.json?cameraId=cam-gopro&q=record`, { method: 'HEAD' });
  assert.equal(headRes.status, 200);
  assert.equal(headRes.headers.get('content-disposition'), 'attachment; filename="camera-audit.json"');
  assert.equal(headRes.headers.get('cache-control'), 'private, no-store');
  assert.equal(headRes.headers.get('x-content-type-options'), 'nosniff');

  const jsonRes = await fetch(`${srv.base}/api/camera/audit/export.json?cameraId=cam-gopro&q=record`);
  assert.equal(jsonRes.status, 200);
  const jsonBody = await jsonRes.json();
  assert.equal(jsonBody.summary.total, 1);
  assert.equal(jsonBody.entries[0].op, 'record');
  assert.equal(JSON.stringify(jsonBody).includes('op-a'), false);
  assert.equal(JSON.stringify(jsonBody).includes('deleteAll'), false);
});

async function runViewportCheck(browser, srv, viewport) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  const failed404 = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('response', (r) => { if (r.status() === 404) failed404.push(r.url()); });

  await page.goto(`${srv.base}/api/camera/app`, { waitUntil: 'networkidle' });
  await page.waitForSelector('#tabCameras:not([hidden])');
  await page.click('#tabCameras');
  await page.waitForSelector('#fleetHealthStrip:not([hidden])');
  await page.waitForSelector('#auditFilter');

  const stripText = await page.locator('#fleetHealthStrip').textContent();
  assert.match(stripText, /Online 2\/3/);
  assert.match(stripText, /Recording 1/);
  assert.match(stripText, /Min battery 42%/);

  assert.equal(await page.evaluate(() => Boolean(window.__camXss)), false);
  await page.fill('#auditFilter', 'record');
  const filteredText = await page.locator('#auditList').textContent();
  assert.match(filteredText, /record \(accepted\)/);
  assert.equal(filteredText.includes('photo<img'), false);

  const jsonHref = await page.locator('#auditExportJson').getAttribute('href');
  assert.match(jsonHref, /\/api\/camera\/audit\/export\.json\?.*cameraId=cam-gopro.*q=record/);
  const dlRes = await fetch(`${srv.base}${jsonHref}`);
  assert.equal(dlRes.status, 200);
  assert.equal(dlRes.headers.get('content-disposition'), 'attachment; filename="camera-audit.json"');
  const dlBody = await dlRes.json();
  assert.equal(dlBody.entries.length, 1);

  for (const sel of ['#auditFilter', '#auditOutcomeFilter', '#auditExportCsv', '#auditExportJson']) {
    const box = await page.locator(sel).boundingBox();
    assert.ok(box && box.width >= 44 && box.height >= 44, `${sel} target too small: ${JSON.stringify(box)}`);
  }
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(overflow <= 1, `horizontal overflow ${overflow}px at ${viewport.width}x${viewport.height}`);
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(consoleErrors, []);
  assert.deepEqual(failed404, []);
  await ctx.close();
}

  const browserFleet = SAMPLE_FLEET.map(({ videoUrl: _v, ...rest }) => rest);
  for (const viewport of [{ width: 1440, height: 900 }, { width: 412, height: 915 }]) {
  test(`${viewport.width}x${viewport.height}: Fleet Health strip, command search filter, and audit JSON attachment work cleanly`, async (t) => {
    const tc = loadToolchain();
    assert.ok(tc, 'store toolchain with playwright must be available');
    const srv = await startCameraServer(tc.express, browserFleet);
    const browser = await tc.playwright.chromium.launch({ headless: true });
    t.after(async () => { await browser.close(); await srv.close(); });
    await runViewportCheck(browser, srv, viewport);
  });
}
