'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createRequire } = require('node:module');

const ROOT = path.resolve(__dirname, '..', '..');
const TOOLS_DIR = path.resolve(__dirname, '..', 'tools');
const { registerSatCatalogExportRoutes } = require('../routes/catalog-export.js');

function loadFromToolchain(pkgs) {
  const dirs = [
    process.env.STORE_CI_TOOLCHAIN,
    path.join(ROOT, 'scripts', 'toolchain'),
    ROOT,
  ].filter(Boolean);
  for (const dir of dirs) {
    const req = createRequire(path.join(dir, 'package.json'));
    for (const pkg of pkgs) {
      try { return req(pkg); } catch { /* next */ }
    }
  }
  return require(pkgs[0]);
}

const express = loadFromToolchain(['express']);
const { chromium } = loadFromToolchain(['playwright', 'playwright-core']);

const ISS_LINE2 = '2 25544  51.6416 247.4627 0006703 130.5360 325.0288 15.72125391563537';
const GEO_LINE2 = '2 41866   0.0412  85.1234 0001234 112.4567 247.6543  1.00271234 12345';

const CATALOG = [
  { satId: 'iss', satnum: 25544, name: 'ISS (ZARYA)', line2: ISS_LINE2, updatedAt: '2026-12-19T10:00:00Z' },
  { satId: 'goes-16', satnum: 41866, name: 'GOES East', line2: GEO_LINE2, updatedAt: '2026-12-18T10:00:00Z' },
];
const FLEET = [
  { satId: 'iss', online: true, engine: 'rk4', telemetry: { mode: 'POINT', pointingErrorDeg: 0.15 } },
];

function startSatServer() {
  const app = express();
  app.use(express.json());
  app.get('/shared/ui/css/:file', (_req, res) => res.type('text/css').send(''));
  app.get('/shared/ui/js/surface-theme.js', (_req, res) => res.type('application/javascript').send(''));
  app.get('/shared/ui/js/app-view.js', (_req, res) => res.type('application/javascript').send('window.AppView={boot(){},active(){return false;}};'));
  app.get('/shared/ui/js/jarvis-chat-frame.js', (_req, res) => res.type('application/javascript').send(
    'export function mountJarvisChat(){return{setHelp(){},setPrompts(){},destroy(){}};}\n',
  ));
  app.get('/cockpit/js/app-workflows.js', (_req, res) => res.type('application/javascript').send(
    'export async function mountConnectedActions(){}\n',
  ));
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  app.get('/api/sat/app', (_req, res) => res.sendFile(path.join(TOOLS_DIR, 'sat-ops.html')));
  app.get('/api/sat/fleet', (_req, res) => res.json({ fleet: FLEET }));
  app.get('/api/sat/catalog', (_req, res) => res.json({ catalog: CATALOG }));
  app.post('/api/sat/track', (_req, res) => res.json({
    points: [
      { utcMs: Date.now() - 1000, eciKm: { x: 6800, y: 0, z: 0 }, latDeg: 0, lonDeg: 0, altKm: 420 },
      { utcMs: Date.now() + 60000, eciKm: { x: 6790, y: 120, z: 50 }, latDeg: 1, lonDeg: 2, altKm: 420 },
    ],
  }));

  const exportRouter = express.Router();
  registerSatCatalogExportRoutes(exportRouter, {
    listCatalog: async () => CATALOG,
    listFleet: async () => FLEET,
    resolveToolFile: (name) => path.join(TOOLS_DIR, name),
  });
  app.use('/api/sat', exportRouter);

  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

async function runViewport(browser, baseUrl, viewport, isMobile, label) {
  const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
  page.on('pageerror', (err) => errors.push(String(err)));

  await page.goto(`${baseUrl}/api/sat/app`, { waitUntil: 'load' });
  await page.locator('#satCatalogExportBar').waitFor({ timeout: 5000 });

  assert.equal(await page.locator('a.skip-link').count(), 1);
  assert.match(await page.locator('#satCatalogSummary').textContent(), /2 satellites · 1 fleet-linked/);
  assert.match(await page.locator('#satCatalogSummaryChips').textContent(), /2 shown/);
  assert.match(await page.locator('#satCatalogSummaryChips').textContent(), /LEO 1/);
  assert.equal(await page.locator('#satCatalogClearBtn').isDisabled(), true);
  assert.equal(await page.locator('#catalogList .sat-row:visible').count(), 2);

  await page.selectOption('#satCatalogRegimeFilter', 'leo');
  assert.equal(await page.locator('#catalogList .sat-row:visible').count(), 1);
  assert.equal(await page.locator('#satCatalogClearBtn').isDisabled(), false);
  assert.equal(
    await page.locator('#satExportCatalogCsv').getAttribute('href'),
    '/api/sat/catalog/export.csv?regime=leo',
  );
  assert.equal(
    await page.locator('#satExportCatalogJson').getAttribute('href'),
    '/api/sat/catalog/export.json?regime=leo',
  );

  await page.check('#satCatalogLinkedOnly');
  await page.fill('#satCatalogSearch', '25544');
  const href = await page.locator('#satExportCatalogCsv').getAttribute('href');
  const jsonHref = await page.locator('#satExportCatalogJson').getAttribute('href');
  assert.equal(href, '/api/sat/catalog/export.csv?regime=leo&linked=true&q=25544');
  assert.equal(jsonHref, '/api/sat/catalog/export.json?regime=leo&linked=true&q=25544');

  const [csvResp, jsonResp, jsonHead] = await Promise.all([
    page.request.get(`${baseUrl}${href}`),
    page.request.get(`${baseUrl}${jsonHref}`),
    page.request.head(`${baseUrl}${jsonHref}`),
  ]);
  assert.equal(csvResp.status(), 200);
  assert.equal(csvResp.headers()['content-disposition'], 'attachment; filename="sat-ops-catalog.csv"');
  const csvText = await csvResp.text();
  assert.equal(csvText.trim().split('\r\n').length, 2);
  assert.match(csvText, /iss,ISS \(ZARYA\),25544,leo,51\.642,15\.7213,true,true,POINT,rk4,/);
  assert.equal(jsonResp.status(), 200);
  assert.equal(jsonResp.headers()['content-disposition'], 'attachment; filename="sat-ops-catalog.json"');
  assert.equal(jsonResp.headers()['cache-control'], 'private, no-store');
  assert.equal(jsonResp.headers()['x-export-count'], '1');
  const parsedJson = JSON.parse(await jsonResp.text());
  assert.equal(parsedJson.schema, 'oshal.sat-ops.catalog.v1');
  assert.equal(parsedJson.satellites[0].satId, 'iss');
  assert.equal(jsonHead.status(), 200);
  assert.equal(jsonHead.headers()['x-export-count'], '1');

  // Escape resets all filters cleanly.
  await page.focus('#satCatalogSearch');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#satCatalogSearch').inputValue(), '');
  assert.equal(await page.locator('#satCatalogClearBtn').isDisabled(), true);
  assert.equal(await page.locator('#catalogList .sat-row:visible').count(), 2);

  const metrics = await page.evaluate((checkTouch) => {
    const overflow = document.documentElement.scrollWidth - window.innerWidth;
    const bar = document.getElementById('satCatalogExportBar');
    const items = Array.from(bar.querySelectorAll('input[type="search"], select, label, a, button'));
    const tooSmall = checkTouch
      ? items.filter((el) => el.getBoundingClientRect().height < 43.5).map((el) => el.id || el.textContent?.trim())
      : [];
    return { overflow, tooSmall };
  }, isMobile);
  assert.ok(metrics.overflow <= 1, `${label}: horizontal overflow ${metrics.overflow}px`);
  assert.deepEqual(metrics.tooSmall, [], `${label}: phone export controls below 44px`);
  assert.deepEqual(errors, [], `${label}: unexpected console/page errors`);
  await context.close();
}

test('Sat Ops Orbit catalog filter, summary, and native CSV export work at 1440x900 and 412x915', async () => {
  const { server, baseUrl } = await startSatServer();
  const browser = await chromium.launch({ headless: true });
  try {
    await runViewport(browser, baseUrl, { width: 1440, height: 900 }, false, 'desktop');
    await runViewport(browser, baseUrl, { width: 412, height: 915 }, true, 'phone');
  } finally {
    await browser.close();
    await new Promise((r) => server.close(r));
  }
});
