'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const Module = require('node:module');
const path = require('node:path');

function loadPlaywright() {
  const roots = [
    process.env.STORE_CI_TOOLCHAIN,
    process.env.OSHAL_CORE_ROOT && path.join(process.env.OSHAL_CORE_ROOT, 'node_modules'),
    path.resolve(__dirname, '../../scripts/toolchain/node_modules'),
  ].filter(Boolean);
  for (const root of roots) {
    const candidate = path.join(root, 'playwright');
    if (fs.existsSync(candidate)) return require(candidate);
  }
  return require('playwright');
}

const ROOT = path.resolve(__dirname, '..');
const TOOLS_DIR = path.join(ROOT, 'tools');

function makeRouter() {
  const r = { routes: [] };
  for (const m of ['get', 'post', 'put', 'patch', 'delete', 'use']) {
    r[m] = (p, ...fns) => { r.routes.push({ method: m, path: p, fns }); };
  }
  return r;
}

const origLoad = Module._load;
Module._load = function load(req, parent, isMain) {
  if (req === '@/shared/logger') return { createChildLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) };
  if (req === 'express') return { Router: makeRouter };
  return origLoad.call(this, req, parent, isMain);
};
const { createHarvestRoutes } = require(path.join(ROOT, 'routes', 'harvest-routes.js'));
const { createRotorRoutes } = require(path.join(ROOT, 'routes', 'rotor-routes.js'));
Module._load = origLoad;

const harvestRouter = createHarvestRoutes({ appPackageDir: ROOT });
const rotorRouter = createRotorRoutes({ appPackageDir: ROOT });

function dispatchCompiled(router, method, routePath, query) {
  const lookup = method === 'HEAD' ? 'get' : method.toLowerCase();
  const hit = router.routes.find((r) => r.method === lookup && r.path === routePath);
  const headers = {};
  const res = {
    statusCode: 200,
    headers,
    body: '',
    setHeader(k, v) { headers[k.toLowerCase()] = String(v); },
    status(c) { res.statusCode = c; return res; },
    json(b) { headers['content-type'] = 'application/json'; res.body = JSON.stringify(b); return res; },
    send(b) { res.body = b; return res; },
    end() { res.body = ''; return res; },
  };
  let i = 0;
  const next = () => { const fn = hit.fns[i++]; if (fn) fn({ method, query }, res, next); };
  next();
  return res;
}

function readToolAsset(pathname) {
  const full = path.join(TOOLS_DIR, path.basename(pathname));
  return fs.existsSync(full) && fs.statSync(full).isFile() ? fs.readFileSync(full, 'utf8') : '';
}

function createFixtureServer() {
  let allowDownloads = true;
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const p = url.pathname;
    const m = req.method || 'GET';
    if (p === '/cockpit') {
      const src = url.searchParams.get('src') || '/api/ocean-lab/harvest-console';
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><body style="margin:0"><iframe title="Ocean Lab" src="${src}" style="width:100vw;height:100vh;border:0;display:block" sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-downloads"></iframe></body>`);
      return;
    }
    if (p === '/api/ocean-lab/harvest-console' || p === '/api/ocean-lab/blade-studio') {
      const file = p.endsWith('harvest-console') ? 'harvest-console.html' : 'blade-studio.html';
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(readToolAsset(file));
      return;
    }
    if ((p === '/api/ocean-lab/harvest/export.csv' || p === '/api/ocean-lab/rotor/export-csv') && (m === 'GET' || m === 'HEAD')) {
      if (!allowDownloads) { res.writeHead(403, { 'Content-Type': 'application/json' }); res.end(m === 'HEAD' ? '' : '{"error":"forbidden"}'); return; }
      const router = p.includes('/harvest/') ? harvestRouter : rotorRouter;
      const out = dispatchCompiled(router, m, p.includes('/harvest/') ? '/export.csv' : '/export-csv', Object.fromEntries(url.searchParams));
      res.writeHead(out.statusCode, out.headers);
      res.end(m === 'HEAD' ? '' : out.body);
      return;
    }
    if (p === '/api/ocean-lab/harvest/sites') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"marine":[],"ground":[]}'); return; }
    if (p.endsWith('.css')) { res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8' }); res.end(''); return; }
    if (p.endsWith('.js') || p.endsWith('.mjs')) { res.writeHead(200, { 'Content-Type': 'application/javascript' }); res.end(readToolAsset(p)); return; }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{}');
  });
  return { server, setAllowed(v) { allowDownloads = v; } };
}

const { chromium } = loadPlaywright();
let browser;
let fixture;
let origin;

before(async () => {
  fixture = createFixtureServer();
  await new Promise((resolve) => fixture.server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${fixture.server.address().port}`;
  browser = await chromium.launch({ headless: true });
});

after(async () => {
  await browser?.close();
  await new Promise((resolve) => { fixture.server.closeAllConnections(); fixture.server.close(resolve); });
});

async function assertFrameMetrics(frame, selector, label) {
  const m = await frame.locator(selector).evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1, btnH: Math.round(r.height) };
  });
  assert.equal(m.overflowX, false, `zero horizontal overflow (${label} ${selector})`);
  assert.ok(m.btnH >= 44, `${selector} height >= 44px (${m.btnH}px, ${label})`);
}

for (const [label, viewport, isMobile] of [
  ['phone 412x915', { width: 412, height: 915 }, true],
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
]) {
  test(`${label}: Harvest Console and Blade Studio CSV downloads work natively inside sandboxed cockpit iframe`, { timeout: 60000 }, async () => {
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile, acceptDownloads: true });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));

    try {
      // 1. Harvest Console CSV download inside sandboxed cockpit iframe (including refusal recovery)
      fixture.setAllowed(false);
      await page.goto(`${origin}/cockpit?src=${encodeURIComponent('/api/ocean-lab/harvest-console')}`, { waitUntil: 'load' });
      const harvestFrame = page.frameLocator('iframe');
      await harvestFrame.locator('#verdict-word').waitFor();
      await assertFrameMetrics(harvestFrame, '#harvestExportCsv', label);
      await harvestFrame.locator('#harvestExportCsv').click();
      await harvestFrame.locator('#harvestExportStatus', { hasText: /CSV export unavailable/ }).waitFor({ timeout: 10000 });

      fixture.setAllowed(true);
      const [harvestDl] = await Promise.all([
        page.waitForEvent('download', { timeout: 15000 }),
        harvestFrame.locator('#harvestExportCsv').click(),
      ]);
      assert.equal(harvestDl.suggestedFilename(), 'ocean-harvest-ground.csv');
      const harvestCsv = fs.readFileSync(await harvestDl.path(), 'utf8');
      assert.match(harvestCsv, /^t_hours,harvest_w,draw_w,net_w,soc_wh,soc_pct\r\n/);
      assert.ok(harvestCsv.trim().split('\r\n').length > 100);
      await harvestFrame.locator('#harvestExportStatus', { hasText: /Download requested for \d+ samples/ }).waitFor({ timeout: 10000 });

      // 2. Blade Studio spanwise stations CSV download inside sandboxed cockpit iframe
      await page.goto(`${origin}/cockpit?src=${encodeURIComponent('/api/ocean-lab/blade-studio')}`, { waitUntil: 'load' });
      const bladeFrame = page.frameLocator('iframe');
      await bladeFrame.locator('#tab-analysis').click();
      await bladeFrame.locator('#bladeExportCsv').waitFor({ state: 'visible', timeout: 15000 });
      await assertFrameMetrics(bladeFrame, '#bladeExportCsv', label);

      const [bladeDl] = await Promise.all([
        page.waitForEvent('download', { timeout: 15000 }),
        bladeFrame.locator('#bladeExportCsv').click(),
      ]);
      assert.equal(bladeDl.suggestedFilename(), 'ocean-blade-R150mm-B3-stations.csv');
      const bladeCsv = fs.readFileSync(await bladeDl.path(), 'utf8');
      assert.match(bladeCsv, /^element_no,r_frac,radius_m,chord_m,alpha_deg,phi_deg,cl,cd,cl_cd,reynolds,a,a_prime,d_thrust_n,d_torque_nm,converged\r\n/);
      assert.equal(bladeCsv.trim().split('\r\n').length, 49, '1 header + 48 default BEMT annular elements');
      await bladeFrame.locator('#bladeCsvStatus', { hasText: /Download requested for 48 spanwise stations/ }).waitFor({ timeout: 10000 });
      assert.deepEqual(errors, [], `zero page errors: ${errors.join('; ')}`);
    } finally {
      await context.close();
    }
  });
}
