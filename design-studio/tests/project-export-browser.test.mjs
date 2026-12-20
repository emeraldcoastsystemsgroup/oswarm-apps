import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const dsPkg = path.resolve(here, '..');
const repoRoot = path.resolve(dsPkg, '..');
const toolchainRequire = createRequire(path.join(repoRoot, 'scripts/toolchain/package.json'));
const express = toolchainRequire('express');
const { chromium } = toolchainRequire('playwright');

process.env.OSHAL_CORE_ROOT = path.join(repoRoot, 'scripts/toolchain');
const harness = require('./routes.harness.js');

const SUB = 'ds-export-browser-person';

async function startServer(t) {
  const { createDesignStudioRoutes, restore } = harness.loadRoutes();
  const dsPool = harness.fakePool();
  const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ds-export-e2e-'));
  process.env.DESIGN_STUDIO_DATA_DIR = dataRoot;

  const app = express();
  app.use(express.json({ limit: '2mb' }));
  app.use((req, _res, next) => { req.oidc = { user: { sub: SUB }, isAuthenticated: () => true }; next(); });
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  app.get('/shared/ui/css/:file', (_req, res) => res.type('text/css').send(''));
  app.get('/shared/ui/js/surface-bridge-client.js', (_req, res) => res.type('application/javascript').send('export function createSurfaceBridgeClient(){return {attach(){},publish(){}};}'));
  app.get('/shared/ui/js/:file', (_req, res) => res.type('application/javascript').send(''));
  app.use('/api/design-studio', createDesignStudioRoutes({ pool: dsPool, appPackageDir: dsPkg }));

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    await new Promise((r) => { server.closeAllConnections?.(); server.close(r); });
    restore();
    fs.rmSync(dataRoot, { recursive: true, force: true });
    delete process.env.DESIGN_STUDIO_DATA_DIR;
  });
  return { baseUrl };
}

async function seedProducts(baseUrl) {
  const p1 = await (await fetch(`${baseUrl}/api/design-studio/projects`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      name: 'Hexapod Walker',
      brief: { what: 'Six-legged robot chassis', requirements: ['six legs', 'motors'], targets: {} },
    }),
  })).json();
  await fetch(`${baseUrl}/api/design-studio/projects/${p1.project.id}/close`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ phase: 'brief', evidence: 'Brief reviewed and locked.', revision: 'rev-1' }),
  });
  await fetch(`${baseUrl}/api/design-studio/projects`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      name: 'Wall Hook',
      brief: { what: 'Simple printed hook', requirements: ['holds coat'], targets: {} },
    }),
  });
}

async function verifyViewport(browser, baseUrl, viewport, isMobile, label) {
  const ctx = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto(`${baseUrl}/api/design-studio/app#/`, { waitUntil: 'networkidle' });
  await page.locator('#products-toolbar').waitFor();
  assert.equal(await page.locator('#studio .btn-primary:visible').count(), 1, `${label}: New product remains sole primary`);
  assert.match(await page.locator('#products-summary').textContent(), /2 of 2 products · 0 complete · 1 in progress · 1 open/);

  await page.selectOption('#products-state-filter', 'in_progress');
  assert.equal(await page.locator('#screen-products a.poster:visible').count(), 1);
  assert.equal(await page.locator('#products-export-csv').getAttribute('href'), '/api/design-studio/projects-export?format=csv&state=in_progress');
  assert.equal(await page.locator('#products-export-json').getAttribute('href'), '/api/design-studio/projects-export?format=json&state=in_progress');

  await page.fill('#products-search', 'Hexapod');
  const csvHref = await page.locator('#products-export-csv').getAttribute('href');
  const headResp = await page.request.head(`${baseUrl}${csvHref}`);
  assert.equal(headResp.status(), 200);
  assert.equal(headResp.headers()['content-disposition'], 'attachment; filename="design-studio-projects.csv"');
  assert.equal(headResp.headers()['x-content-type-options'], 'nosniff');

  const csvResp = await page.request.get(`${baseUrl}${csvHref}`);
  assert.equal(csvResp.status(), 200);
  assert.match(await csvResp.text(), /Hexapod Walker/);

  const jsonHref = await page.locator('#products-export-json').getAttribute('href');
  const jsonResp = await page.request.get(`${baseUrl}${jsonHref}`);
  assert.equal(jsonResp.status(), 200);
  assert.equal(jsonResp.headers()['content-disposition'], 'attachment; filename="design-studio-projects.json"');
  const jsonBody = await jsonResp.json();
  assert.equal(jsonBody.schema, 'design-studio-projects-export/1');
  assert.equal(jsonBody.projects.length, 1);

  const metrics = await page.evaluate((checkTouch) => {
    const overflow = document.documentElement.scrollWidth - window.innerWidth;
    const bar = document.getElementById('products-toolbar');
    const items = [...bar.querySelectorAll('input, select, a')];
    const small = checkTouch ? items.filter((el) => el.getBoundingClientRect().height < 43.5).map((el) => el.id) : [];
    return { overflow, small };
  }, isMobile);
  assert.ok(metrics.overflow <= 1, `${label}: horizontal overflow ${metrics.overflow}px`);
  assert.deepEqual(metrics.small, [], `${label}: phone controls under 44px`);
  assert.deepEqual(errors, [], `${label}: page errors`);
  await ctx.close();
}

test('Design Studio Products toolbar filters live and downloads native CSV/JSON at 1440x900 and 412x915', async (t) => {
  const { baseUrl } = await startServer(t);
  await seedProducts(baseUrl);
  const browser = await chromium.launch({ headless: true });
  try {
    await verifyViewport(browser, baseUrl, { width: 1440, height: 900 }, false, 'desktop');
    await verifyViewport(browser, baseUrl, { width: 412, height: 915 }, true, 'phone');
  } finally {
    await browser.close();
  }
});
