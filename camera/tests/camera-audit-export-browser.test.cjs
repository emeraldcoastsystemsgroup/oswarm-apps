/**
 * -----------------------------------------------------------------------------
 * @module camera-audit-export-browser.test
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

/** Resolve Express and Playwright from STORE_CI_TOOLCHAIN or the repo toolchain directory. */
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

const SAMPLE_CAPTURES = [
  { seq: 3, ts: 1766145600000, kind: 'video', path: '=CMD_clip,1.mp4', durationS: 12.5, sizeBytes: 4200000, thumbUrl: 'http://192.168.1.99/internal.jpg' },
  { seq: 2, ts: 1766145500000, kind: 'photo', path: '+IMG_0002.jpg', durationS: null, sizeBytes: 1850000 },
  { seq: 1, ts: 1766145400000, kind: 'video', path: 'bench_test.mp4', durationS: 5.0, sizeBytes: 980000 },
];

const SAMPLE_AUDIT = [
  { log_id: 'l-1', user_sub: 'op-a', camera_id: 'cam-1', op: 'record', outcome: 'ok', created_at: '2026-12-19T12:05:00.000Z' },
  { log_id: 'l-2', user_sub: 'op-a', camera_id: 'cam-1', op: '=deleteAll', outcome: 'rejected', created_at: '2026-12-19T12:04:00.000Z' },
  { log_id: 'l-3', user_sub: 'op-b', camera_id: 'cam-1', op: 'photo', outcome: 'ok', created_at: '2026-12-19T12:06:00.000Z' },
];

test('camera-export unit: formula neutralization, filter validation, honest summaries, and allowlisted exports', () => {
  assert.equal(exportLib.csvCell('=SUM(A1)'), "'=SUM(A1)");
  assert.equal(exportLib.csvCell('+IMG,2.jpg'), `"'` + `+IMG,2.jpg"`);
  assert.deepEqual(exportLib.parseCapturesFilter({ cameraId: 'cam-1', kind: 'Video', q: 'clip', since: '0' }, 'cam-default'), {
    ok: true, cameraId: 'cam-1', kind: 'video', q: 'clip', since: 0,
  });
  assert.equal(exportLib.parseCapturesFilter({ userSub: 'op-b' }, 'cam-default').ok, false);
  assert.equal(exportLib.parseCapturesFilter({ kind: 'audio' }, 'cam-default').ok, false);
  assert.equal(exportLib.parseCapturesFilter({ since: '-1' }, 'cam-default').ok, false);

  assert.deepEqual(exportLib.parseAuditFilter({ cameraId: 'cam-1', outcome: 'Rejected', limit: '25' }), {
    ok: true, cameraId: 'cam-1', outcome: 'rejected', op: '', q: '', limit: 25,
  });
  assert.equal(exportLib.parseAuditFilter({ tenantId: 'other' }).ok, false);
  assert.equal(exportLib.parseAuditFilter({ outcome: 'maybe' }).ok, false);
  assert.equal(exportLib.parseAuditFilter({ limit: '500' }).ok, false);

  const summary = exportLib.summarizeCaptures(SAMPLE_CAPTURES);
  assert.deepEqual(summary, { total: 3, photos: 1, videos: 2, timelapses: 0, totalDurationS: 17.5 });

  const csv = exportLib.capturesToCsv('cam-1', SAMPLE_CAPTURES);
  const lines = csv.trimEnd().split('\r\n');
  assert.equal(lines[0], 'Timestamp,Camera ID,Kind,Path,Duration (s),Size (bytes)');
  assert.match(lines[1], /,cam-1,video,"'=CMD_clip,1\.mp4",12\.50,4200000$/);
  assert.match(lines[2], /,cam-1,photo,'\+IMG_0002\.jpg,,1850000$/);

  const json = exportLib.buildCapturesJsonExport('cam-1', SAMPLE_CAPTURES, { kind: '', q: '', since: 0 }, '2026-12-19T12:10:00.000Z');
  assert.equal(JSON.stringify(json).includes('192.168.1.99'), false);
  assert.equal(json.summary.videos, 2);

  const auditCsv = exportLib.auditToCsv(SAMPLE_AUDIT.filter((r) => r.user_sub === 'op-a'));
  assert.equal(auditCsv.includes('op-a'), false);
  assert.match(auditCsv, /cam-1,'=deleteAll,rejected/);
});

/** Mount the real compiled Camera router on an in-process Express server with fake CameraService and PG pool. */
async function startCameraServer(express) {
  const telemetry = {
    status: 'connected', connected: true, mode: 'video', recording: false,
    batteryPct: 84, sdRemainingPhotos: 120, sdRemainingVideoS: 3600,
    previewActive: false, model: 'Synthetic Cam', link: 'wifi', firmware: '1.0', serial: 'SIM-01', settings: {},
  };
  const fleet = [{ cameraId: 'cam-1', kind: 'sim', online: true, remote: false, telemetry }];
  class CameraCommandError extends Error {}
  class CameraConfirmationRequiredError extends Error {}
  class CameraService {
    list() { return fleet; }
    getTelemetry() { return telemetry; }
    getEvents() { return []; }
    getCaptures(_id, since = 0) { return SAMPLE_CAPTURES.filter((c) => c.seq > since); }
    async execute() { return telemetry; }
  }
  const stubs = {
    express,
    '@/shared/logger': { createChildLogger: () => ({ error() {}, info() {}, warn() {} }) },
    '@/shared/services/database': { buildOwnerRlsPolicyStatements: () => [], runRuntimeSchemaBootstrap: async () => undefined },
    '@/shared/middleware/authz': { getTrustedServiceUserSub: () => null, hasValidServiceSecret: () => false },
    '@/features/camera': {
      CameraService, CameraCommandError, CameraConfirmationRequiredError, DEFAULT_CAMERA_ID: 'cam-1',
      normalizeCameraCommand: (a) => (a && a.op ? { command: { op: a.op }, errors: [] } : { command: null, errors: ['bad op'] }),
    },
    '@/app/routes/concierge-envelope': { extractEnvelopeJson: () => null, sayOr: (_o, f) => f },
    '@/features/agent-management': { BotNodeClient: class {}, createRegistryEndpointResolver: () => ({}) },
    '@/app/routes/inline-bot-execution': { executeBotOrInline: async () => ({ response: '{}' }) },
  };
  const routePath = path.join(PKG, 'routes', 'camera-routes.js');
  delete require.cache[routePath];
  const origLoad = Module._load;
  Module._load = function (request, ...rest) {
    if (Object.prototype.hasOwnProperty.call(stubs, request)) return stubs[request];
    return origLoad.call(this, request, ...rest);
  };
  let createCameraRoutes;
  try {
    ({ createCameraRoutes } = require(routePath));
  } finally {
    Module._load = origLoad;
  }

  const pool = {
    async query(sql, params = []) {
      if (/FROM camera_command_log WHERE user_sub = \$1/.test(String(sql))) {
        const sub = params[0];
        const limit = Number(params[1]) || 50;
        return { rows: SAMPLE_AUDIT.filter((r) => r.user_sub === sub).slice(0, limit) };
      }
      return { rows: [] };
    },
  };
  const router = createCameraRoutes({ pool, appPackageDir: PKG });
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    if (req.headers['x-test-anon'] === '1') {
      req.oidc = { isAuthenticated: () => false };
    } else {
      req.oidc = { isAuthenticated: () => true, user: { sub: String(req.headers['x-test-sub'] || 'op-a') } };
    }
    next();
  });
  app.get('/shared/ui/css/surface-themes.css', (_req, res) => res.type('text/css').send(''));
  app.get('/shared/ui/css/surface-glass.css', (_req, res) => res.type('text/css').send(''));
  app.get('/shared/ui/css/app-view.css', (_req, res) => res.type('text/css').send(''));
  app.get('/shared/ui/js/surface-theme.js', (_req, res) => res.type('application/javascript').send(''));
  app.get('/shared/ui/js/app-view.js', (_req, res) => res.type('application/javascript').send('window.AppView={boot(){},active(){return null;}};'));
  app.get('/cockpit/js/app-workflows.js', (_req, res) => res.type('application/javascript').send('export async function mountConnectedActions(){}'));
  app.use('/api/camera', router);
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, baseUrl: `http://127.0.0.1:${server.address().port}` };
}

test('compiled Camera routes enforce auth, override rejection, operator audit isolation, and native exports', async (t) => {
  const tc = loadToolchain();
  if (!tc) { t.skip('Express toolchain not installed'); return; }
  const { server, baseUrl } = await startCameraServer(tc.express);
  t.after(async () => { server.closeAllConnections?.(); await new Promise((r) => server.close(r)); });

  const anonRes = await fetch(`${baseUrl}/api/camera/audit`, { headers: { 'x-test-anon': '1' } });
  assert.equal(anonRes.status, 401);

  const overrideRes = await fetch(`${baseUrl}/api/camera/captures/export.csv`, { headers: { 'x-user-sub': 'op-b' } });
  assert.equal(overrideRes.status, 400);

  const badQueryRes = await fetch(`${baseUrl}/api/camera/audit/export.csv?userSub=op-b`);
  assert.equal(badQueryRes.status, 400);

  const auditRes = await fetch(`${baseUrl}/api/camera/audit?cameraId=cam-1`);
  assert.equal(auditRes.status, 200);
  const auditJson = await auditRes.json();
  assert.deepEqual(auditJson.summary, { total: 2, ok: 1, rejected: 1 });
  assert.equal(JSON.stringify(auditJson).includes('op-b'), false);
  assert.equal(JSON.stringify(auditJson).includes('op-a'), false);

  const csvRes = await fetch(`${baseUrl}/api/camera/captures/export.csv?cameraId=cam-1&kind=video&q=CMD`);
  assert.equal(csvRes.status, 200);
  assert.equal(csvRes.headers.get('content-disposition'), 'attachment; filename="camera-captures.csv"');
  assert.equal(csvRes.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(csvRes.headers.get('cache-control'), 'no-store');
  const csvBody = await csvRes.text();
  assert.match(csvBody, /"'=CMD_clip,1\.mp4",12\.50,4200000/);
  assert.doesNotMatch(csvBody, /bench_test\.mp4/);

  const auditCsvRes = await fetch(`${baseUrl}/api/camera/audit/export.csv?cameraId=cam-1&outcome=rejected`);
  assert.equal(auditCsvRes.status, 200);
  assert.equal(auditCsvRes.headers.get('content-disposition'), 'attachment; filename="camera-audit.csv"');
  const auditCsv = await auditCsvRes.text();
  assert.match(auditCsv, /cam-1,'=deleteAll,rejected/);
  assert.doesNotMatch(auditCsv, /record,ok/);
  assert.equal(auditCsv.includes('op-b'), false);
});

for (const vp of [
  { name: '1440x900', width: 1440, height: 900, hasTouch: false },
  { name: '412x915', width: 412, height: 915, hasTouch: true },
]) {
  test(`${vp.name}: Camera Ops remote screen filters captures, displays command history, and exports via native attachments`, async (t) => {
    const tc = loadToolchain();
    if (!tc) { t.skip('Playwright/Express toolchain not installed'); return; }
    const { server, baseUrl } = await startCameraServer(tc.express);
    const browser = await tc.playwright.chromium.launch({ headless: true });
    t.after(async () => {
      await browser.close().catch(() => {});
      server.closeAllConnections?.();
      await new Promise((r) => server.close(r));
    });

    const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, hasTouch: vp.hasTouch });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`); });

    await page.goto(`${baseUrl}/api/camera/app`, { waitUntil: 'networkidle' });
    await page.waitForSelector('#tabCameras:not([hidden])');
    await page.click('#tabCameras');
    await page.waitForSelector('#capTools');
    await page.waitForSelector('#auditPanel');
    await page.waitForFunction(() => document.querySelectorAll('#capList .cap-item').length === 3);
    await page.waitForFunction(() => document.querySelectorAll('#auditList .ev').length === 2);

    // Filter captures by kind & keyword; confirm native attachment links update.
    await page.selectOption('#capKindFilter', 'video');
    await page.fill('#capFilter', 'CMD');
    assert.equal(await page.locator('#capList .cap-item').count(), 1);
    assert.match(await page.locator('#capSummary').innerText(), /Showing 1 of 3 captures/);

    const capCsvHref = await page.getAttribute('#capExportCsv', 'href');
    const capJsonHref = await page.getAttribute('#capExportJson', 'href');
    assert.equal(capCsvHref, '/api/camera/captures/export.csv?cameraId=cam-1&kind=video&q=CMD');
    assert.equal(capJsonHref, '/api/camera/captures/export.json?cameraId=cam-1&kind=video&q=CMD');

    const dlJson = await context.request.get(`${baseUrl}${capJsonHref}`);
    assert.equal(dlJson.status(), 200);
    assert.equal(dlJson.headers()['content-disposition'], 'attachment; filename="camera-captures.json"');
    const jsonPayload = JSON.parse(await dlJson.text());
    assert.equal(jsonPayload.summary.total, 1);
    assert.equal(jsonPayload.summary.videos, 1);

    // Filter operator command history by outcome; confirm audit CSV link follows.
    await page.selectOption('#auditOutcomeFilter', 'rejected');
    assert.equal(await page.locator('#auditList .ev').count(), 1);
    const auditHref = await page.getAttribute('#auditExportCsv', 'href');
    assert.equal(auditHref, '/api/camera/audit/export.csv?cameraId=cam-1&outcome=rejected');
    const dlAudit = await context.request.get(`${baseUrl}${auditHref}`);
    assert.equal(dlAudit.status(), 200);
    assert.equal(dlAudit.headers()['content-disposition'], 'attachment; filename="camera-audit.csv"');

    // Touch targets >= 44x44 and zero horizontal overflow.
    const metrics = await page.evaluate(() => {
      const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
      const sels = ['#capFilter', '#capKindFilter', '#capExportCsv', '#capExportJson', '#auditOutcomeFilter', '#auditExportCsv'];
      const boxes = sels.map((sel) => {
        const rect = document.querySelector(sel).getBoundingClientRect();
        return { sel, width: Math.round(rect.width), height: Math.round(rect.height) };
      });
      return { overflow, boxes };
    });
    assert.ok(metrics.overflow <= 1, `${vp.name}: horizontal overflow ${metrics.overflow}px`);
    for (const box of metrics.boxes) {
      assert.ok(box.height >= 44, `${vp.name}: ${box.sel} height ${box.height}px < 44px`);
      assert.ok(box.width >= 44, `${vp.name}: ${box.sel} width ${box.width}px < 44px`);
    }
    assert.deepEqual(errors, [], `${vp.name}: unexpected browser errors: ${errors.join('; ')}`);
  });
}
