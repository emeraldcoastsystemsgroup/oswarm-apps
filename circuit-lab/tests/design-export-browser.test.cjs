'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');
const { createRequire } = require('node:module');
const { after, before, test } = require('node:test');

const PKG = path.resolve(__dirname, '..');
const ROOT = path.resolve(PKG, '..');
const toolchainDir = process.env.STORE_CI_TOOLCHAIN || path.join(ROOT, 'scripts', 'toolchain');
const tcRequire = createRequire(path.join(toolchainDir, 'package.json'));
const express = tcRequire('express');
const { chromium } = tcRequire('playwright');
const dataDir = require(path.join(PKG, 'routes', 'data-dir.js'));

function loadCircuitRoutes() {
  const orig = Module._load;
  Module._load = function patched(req, parent, isMain) {
    if (req === '@/shared/logger') return { createChildLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) };
    if (req === 'express') return express;
    return orig.call(this, req, parent, isMain);
  };
  try {
    return require(path.join(PKG, 'routes', 'circuit-lab-routes.js'));
  } finally {
    Module._load = orig;
  }
}

async function startFixture() {
  const { createCircuitLabRoutes } = loadCircuitRoutes();
  const idRan = '11111111-1111-4111-8111-111111111111';
  const idDraft = '22222222-2222-4222-8222-222222222222';
  const rows = [
    {
      design_id: idRan, owner_sub: 'alice',
      title: '=Servo Driver <img src=x onerror=window.__xss=1>',
      parts: [
        { id: 'B1', type: 'battery', label: '9V', x: 80, y: 120, rotation: 0, props: { volts: 9, internalOhms: 0.5, capacityMah: 500 } },
        { id: 'R1', type: 'resistor', label: '+Limit', x: 220, y: 120, rotation: 0, props: { ohms: 220, ratedWatts: 0.25 } },
      ],
      wires: [{ id: 'W1', kind: 'electrical', from: { part: 'B1', pin: '+' }, to: { part: 'R1', pin: 'a' } }],
      sim: { stopSeconds: 0.02 }, run_count: 2, state: 'ran', report: { warnings: [] },
      failure_reason: null, source: {}, board: null,
      created_at: '2026-12-19T00:00:00Z', updated_at: '2026-12-19T02:00:00Z',
    },
    {
      design_id: idDraft, owner_sub: 'alice', title: 'RC Filter Draft',
      parts: [{ id: 'GND1', type: 'ground', label: '', x: 80, y: 200, rotation: 0, props: {} }],
      wires: [], sim: { stopSeconds: 0.01 }, run_count: 0, state: 'draft', report: null,
      failure_reason: null, source: {}, board: null,
      created_at: '2026-12-19T00:00:00Z', updated_at: '2026-12-19T01:00:00Z',
    },
  ];
  const pool = {
    async query(sql, params = []) {
      const q = String(sql);
      if (q.includes('FROM circuit_design') && q.includes('design_id = $2')) {
        return { rows: rows.filter((r) => r.owner_sub === params[0] && r.design_id === params[1]) };
      }
      if (q.includes('FROM circuit_design')) {
        return { rows: rows.filter((r) => r.owner_sub === params[0]) };
      }
      return { rows: [] };
    },
  };
  const fakeEngine = {
    status: () => ({ connected: true, contacted: true, address: '127.0.0.1:0', buildHash: 'a'.repeat(64) }),
    refreshStatus: async () => ({ connected: true, contacted: true, address: '127.0.0.1:0', buildHash: 'a'.repeat(64) }),
  };

  const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cl-export-e2e-'));
  const rDir = dataDir.runDir(dataRoot, 'alice', idRan, 2);
  fs.mkdirSync(rDir, { recursive: true });
  fs.writeFileSync(dataDir.artifactPath(rDir, 'waveforms'), JSON.stringify({ time: [0, 0.01], signals: {}, netOfPin: {}, units: {} }), 'utf8');

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.oshalCallerSub = 'alice'; next(); });
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  app.get('/shared/ui/js/app-view.js', (_req, res) => res.type('application/javascript').send('window.AppView={boot(){},active(){return false;}};'));
  app.get('/shared/ui/js/surface-bridge-client.js', (_req, res) => res.type('application/javascript').send('export function createSurfaceBridgeClient(){return {attach(){},publish(){}};}\n'));
  app.get('/shared/ui/js/jarvis-chat-frame.js', (_req, res) => res.type('application/javascript').send('export function mountJarvisChat(){return{setHelp(){},setPrompts(){}};}\n'));
  app.get('/shared/ui/js/document-handoff.js', (_req, res) => res.type('application/javascript').send('export function registerDocumentSession(){return ()=>{};}\n'));
  app.get('/cockpit/js/:file', (_req, res) => res.type('application/javascript').send('export function mountWorkflowBar(){}\nexport async function mountConnectedActions(){}\n'));
  app.use('/api/circuit-lab', createCircuitLabRoutes({ pool, appPackageDir: PKG }, { dataRoot, engine: fakeEngine }));
  app.use((req, res) => {
    if (req.path.endsWith('.css')) return res.type('text/css').send('');
    if (req.path.endsWith('.js')) return res.type('application/javascript').send('');
    return res.status(200).json({});
  });

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    idRan,
    base: `http://127.0.0.1:${server.address().port}`,
    close: async () => {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
      fs.rmSync(dataRoot, { recursive: true, force: true });
    },
  };
}

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

for (const [label, viewport, isMobile] of [
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
  ['phone 412x915', { width: 412, height: 915 }, true],
]) {
  test(`${label}: Circuit Lab design filter, summary, and native CSV exports work cleanly`, { timeout: 60000 }, async (t) => {
    const fixture = await startFixture();
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    t.after(async () => { await context.close(); await fixture.close(); });

    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

    await page.goto(`${fixture.base}/api/circuit-lab/app`, { waitUntil: 'load' });
    await page.locator('#clDesignExportBar').waitFor({ state: 'visible' });

    assert.equal(await page.evaluate(() => Boolean(window.__xss)), false, 'XSS payload must stay inert');
    assert.match(await page.locator('#clDesignSummary').textContent(), /2 circuits · 1 ran · 1 draft/);
    assert.equal(await page.locator('#design-list .design-item:visible').count(), 2);

    // Deterministic sorting reorders DOM buttons and syncs sort query parameter to CSV + JSON links
    await page.selectOption('#clDesignSort', 'updated_asc');
    assert.equal(await page.locator('#design-list .design-item').first().getAttribute('data-design-title'), 'RC Filter Draft');
    await page.selectOption('#clDesignSort', 'parts_desc');
    assert.match(await page.locator('#design-list .design-item').first().getAttribute('data-design-title'), /Servo Driver/);
    const jsonListHref = await page.locator('#clExportDesignsJson').getAttribute('href');
    assert.equal(jsonListHref, '/api/circuit-lab/designs/export.json?sort=parts_desc');
    const jsonListResp = await page.request.get(`${fixture.base}${jsonListHref}`);
    assert.equal(jsonListResp.status(), 200);
    assert.equal(jsonListResp.headers()['content-disposition'], 'attachment; filename="circuit-lab-designs.json"');
    assert.equal(jsonListResp.headers()['cache-control'], 'private, no-store');
    assert.equal(jsonListResp.headers()['x-content-type-options'], 'nosniff');
    const jsonListBody = await jsonListResp.json();
    assert.equal(jsonListBody.exported, 'oshal.circuit-lab.designs');
    assert.equal(jsonListBody.designs[0].designId, fixture.idRan);

    await page.selectOption('#clDesignStateFilter', 'ran');
    assert.equal(await page.locator('#design-list .design-item:visible').count(), 1);
    await page.fill('#clDesignSearch', 'Servo');
    const designsHref = await page.locator('#clExportDesignsCsv').getAttribute('href');
    assert.equal(designsHref, '/api/circuit-lab/designs/export.csv?state=ran&q=Servo&sort=parts_desc');

    const designsResp = await page.request.get(`${fixture.base}${designsHref}`);
    assert.equal(designsResp.status(), 200);
    assert.equal(designsResp.headers()['content-disposition'], 'attachment; filename="circuit-lab-designs.csv"');
    const designsCsv = await designsResp.text();
    assert.equal(designsCsv.trim().split('\r\n').length, 2);
    assert.match(designsCsv, /,'=Servo Driver <img src=x onerror=window\.__xss=1>,ran,2,1,2,/);

    // Open the visible circuit -> active parts CSV + circuit JSON links appear and pass GET & HEAD
    await page.locator('#design-list .design-item:visible').first().click();
    await page.locator('#clExportActivePartsCsv').waitFor({ state: 'visible' });
    await page.locator('#clExportActiveDesignJson').waitFor({ state: 'visible' });
    const partsHref = await page.locator('#clExportActivePartsCsv').getAttribute('href');
    assert.equal(partsHref, `/api/circuit-lab/designs/${fixture.idRan}/parts/export.csv`);
    const partsResp = await page.request.get(`${fixture.base}${partsHref}`);
    assert.equal(partsResp.status(), 200);
    assert.equal(partsResp.headers()['content-disposition'], 'attachment; filename="circuit-lab-parts.csv"');
    assert.match(await partsResp.text(), /R1,resistor,'\+Limit,220,120,0,/);

    const designJsonHref = await page.locator('#clExportActiveDesignJson').getAttribute('href');
    assert.equal(designJsonHref, `/api/circuit-lab/designs/${fixture.idRan}/export.json`);
    const designHead = await page.request.head(`${fixture.base}${designJsonHref}`);
    assert.equal(designHead.status(), 200);
    assert.equal(await designHead.text(), '');
    const designJsonResp = await page.request.get(`${fixture.base}${designJsonHref}`);
    assert.equal(designJsonResp.status(), 200);
    assert.equal(designJsonResp.headers()['content-disposition'], 'attachment; filename="circuit-lab-design.json"');
    const designJson = await designJsonResp.json();
    assert.equal(designJson.exported, 'oshal.circuit-lab.design');
    assert.deepEqual(designJson.design.partsByType, { battery: 1, resistor: 1 });

    const metrics = await page.evaluate((checkMobile) => {
      const overflow = document.documentElement.scrollWidth - window.innerWidth;
      const bar = document.getElementById('clDesignExportBar');
      const controls = Array.from(bar.querySelectorAll('input, select, a')).filter((el) => !el.hidden);
      const tooSmall = checkMobile ? controls.filter((c) => c.getBoundingClientRect().height < 43.5).map((c) => c.id) : [];
      const tinyFont = checkMobile
        ? Array.from(bar.querySelectorAll('input, select')).filter((c) => parseFloat(getComputedStyle(c).fontSize) < 16).map((c) => c.id)
        : [];
      const skip = document.querySelector('.cl-skip-link');
      const skipCollapsed = skip ? Math.round(skip.getBoundingClientRect().height) <= 2 : false;
      const mainHasTabindex = document.getElementById('circuit-workspace')?.getAttribute('tabindex') === '-1';
      return { overflow, tooSmall, tinyFont, skipHref: skip?.getAttribute('href') || '', skipCollapsed, mainHasTabindex };
    }, isMobile);

    assert.ok(metrics.overflow <= 1, `${label}: horizontal overflow ${metrics.overflow}px`);
    assert.equal(metrics.skipHref, '#circuit-workspace');
    assert.equal(metrics.skipCollapsed, true);
    assert.equal(metrics.mainHasTabindex, true);
    assert.deepEqual(metrics.tooSmall, [], `${label}: phone controls below 44px`);
    assert.deepEqual(metrics.tinyFont, [], `${label}: mobile input font < 16px`);
    assert.deepEqual(errors, [], `${label}: unexpected console/page errors`);
  });
}
