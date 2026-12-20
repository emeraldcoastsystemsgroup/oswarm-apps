import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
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
const { boxStl } = require('./stl.fixture.js');
const { buildHexapod } = require(path.join(repoRoot, 'embodied', 'routes', 'engine', 'design', 'hexapod-design.js'));

const SUB = 'b6-browser-person';

async function startServer() {
  const { createDesignStudioRoutes, restore } = harness.loadRoutes();
  const dsPool = harness.fakePool();
  const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ds-b6-e2e-'));
  process.env.DESIGN_STUDIO_DATA_DIR = dataRoot;

  const spider = buildHexapod('spider-18');
  const models = [];
  const stlBuf = boxStl(20, 15, 10);

  const app = express();
  app.use(express.json({ limit: '2mb' }));
  app.use((req, _res, next) => { req.oidc = { user: { sub: SUB }, isAuthenticated: () => true }; next(); });
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  app.get('/shared/ui/css/:file', (_req, res) => res.type('text/css').send(''));
  app.get('/shared/ui/js/surface-bridge-client.js', (_req, res) => res.type('application/javascript').send('export function createSurfaceBridgeClient(){return {attach(){},publish(){}};}'));
  app.get('/shared/ui/js/:file', (_req, res) => res.type('application/javascript').send(''));

  app.use('/api/design-studio', createDesignStudioRoutes({ pool: dsPool, appPackageDir: dsPkg }));

  app.get('/api/embodied/build/hexapod', (_req, res) => res.json(spider));
  app.get('/api/embodied/build/catalog', (_req, res) => res.json({ servos: [], motors: [] }));
  app.get('/api/embodied/physics/hexapod/mjcf', (_req, res) => res.json({ fit: 'spider-18', sha256: 'b6-mjcf' }));
  app.get('/api/embodied/physics/status', (_req, res) => res.json({ engine: { connected: true, contacted: true }, nodes: [] }));
  app.get('/api/embodied/physics/reports', (_req, res) => res.json({ reports: [] }));
  app.get('/api/embodied/capabilities', (_req, res) => res.json({ engine: { connected: true, contacted: true } }));

  app.get('/api/cad-studio/capabilities', (_req, res) => res.json({ engine: { connected: true, contacted: true } }));
  app.get('/api/cad-studio/models', (_req, res) => res.json({ models }));
  app.post('/api/cad-studio/models', (req, res) => {
    const id = crypto.randomUUID();
    const m = {
      model_id: id, title: req.body.title || 'Part', revision: 1, state: 'built',
      source: req.body.source || {}, engine_build: 'b6-test-kernel',
      artifacts: { stl: `/api/cad-studio/models/${id}/artifacts/stl?revision=1` },
      report: { valid: true, massG: 18, volumeMm3: 15000, extentsMm: { min: [0, 0, 0], max: [20, 15, 10] }, densityGcm3: 1.2 },
    };
    models.push(m);
    res.status(201).json({ model: m, build: { ok: true } });
  });
  app.get('/api/cad-studio/models/:id/artifacts/stl', (_req, res) => {
    res.type('application/octet-stream').send(stlBuf);
  });

  app.get('/api/circuit-lab/capabilities', (_req, res) => res.json({ engine: { connected: true, contacted: true } }));
  app.get('/api/circuit-lab/designs', (_req, res) => res.json({ designs: [] }));
  app.get('/api/circuit-lab/examples', (_req, res) => res.json({ examples: [] }));
  app.get('/api/circuit-lab/examples/:id/evaluation', (_req, res) => res.json({ available: false }));

  app.get('/api/scan-to-print/capabilities', (_req, res) => res.json({ slicerEngine: { connected: true, contacted: true } }));
  app.get('/api/scan-to-print/printers', (_req, res) => res.json({ printers: [] }));
  app.get('/api/scan-to-print/service/printers', (_req, res) => res.json({ printers: [] }));

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  return {
    baseUrl, spider,
    async close() {
      await new Promise((r) => server.close(r));
      restore();
      fs.rmSync(dataRoot, { recursive: true, force: true });
    },
  };
}

let srv; let browser;
test.before(async () => {
  srv = await startServer();
  browser = await chromium.launch({ headless: true });
});
test.after(async () => {
  if (browser) await browser.close();
  if (srv) await srv.close();
});

async function runB6Flow(viewport, isPhone) {
  const created = await fetch(`${srv.baseUrl}/api/design-studio/projects`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ example: 'spider-18', name: `Spider B6 ${viewport.width}` }),
  });
  assert.equal(created.status, 201);
  const { project } = await created.json();

  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const pageErrors = [];
  const badHttp = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  page.on('response', (res) => {
    if (res.status() >= 400 && !res.url().endsWith('/print-set')) badHttp.push(`${res.status()} ${res.url()}`);
  });

  await page.goto(`${srv.baseUrl}/api/design-studio/app#/product/${encodeURIComponent(project.id)}`, { waitUntil: 'networkidle' });
  await page.waitForSelector('#poster-fabricate');
  await page.waitForFunction(() => {
    const b = document.getElementById('act-fabricate');
    return b && !b.disabled && b.textContent.includes('Make the print set');
  });

  await page.click('#act-fabricate');
  await page.waitForSelector('#make-dialog[open]');
  await page.waitForFunction(() => {
    const b = document.getElementById('make-close');
    const r = document.getElementById('make-result');
    return b && !b.disabled && r && r.textContent.includes('13 of 13 parts exported watertight');
  }, { timeout: 20000 });
  await page.click('#make-close');

  await page.waitForSelector('#fabricate-sheet-preview');
  await page.locator('#fabricate-sheet-preview summary').click();
  const rows = await page.locator('#fabricate-sheet-preview tbody tr').allTextContents();
  assert.equal(rows.length, srv.spider.printed.length, 'all 13 spider parts rendered in Print settings preview');
  assert.ok(rows.some((r) => r.includes('plate.stl') && r.includes('collars up') && r.includes('0.2 mm') && r.includes('no')));
  assert.ok(rows.some((r) => r.includes('coxa-bracket.stl') && r.includes('arms down on one face') && r.includes('0.2 mm') && r.includes('yes')));
  assert.ok(rows.some((r) => r.includes('femur.stl') && r.includes('on its side (a cheek on the bed)') && r.includes('0.2 mm') && r.includes('yes')));
  assert.ok(rows.some((r) => r.includes('foot.stl') && r.includes('bore up') && r.includes('0.2 mm') && r.includes('no')));
  assert.ok(rows.some((r) => r.includes('cam.stl') && r.includes('flange down') && r.includes('0.16 mm') && r.includes('no')));
  for (const r of rows) assert.ok(!r.includes('not stated'), `spider print settings row has no "not stated": ${r}`);

  const sheetRes = await fetch(`${srv.baseUrl}/api/design-studio/projects/${encodeURIComponent(project.id)}/print-set/PRINT-SHEET.md`);
  assert.equal(sheetRes.status, 200);
  const sheet = await sheetRes.text();
  assert.ok(sheet.includes('| `plate.stl` | 2 | PETG | collars up | 0.2 mm | no |'));
  assert.ok(sheet.includes('| `coxa-bracket.stl` | 6 | PETG | arms down on one face | 0.2 mm | yes |'));
  assert.ok(sheet.includes('| `femur.stl` | 6 | PETG | on its side (a cheek on the bed) | 0.2 mm | yes |'));
  assert.ok(sheet.includes('| `foot.stl` | 6 | TPU 95A | bore up | 0.2 mm | no |'));
  assert.ok(sheet.includes('| `cam.stl` | 1 | PETG | flange down | 0.16 mm | no |'));
  const partLines = sheet.split('\n').filter((l) => l.startsWith('| `'));
  assert.equal(partLines.length, 13);
  for (const l of partLines) {
    const cols = l.split('|').slice(1, -1).map((s) => s.trim());
    assert.notEqual(cols[3], 'not stated');
    assert.notEqual(cols[4], 'not stated');
    assert.notEqual(cols[5], 'not stated');
  }

  const fit = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  assert.ok(fit.sw <= fit.cw, `zero horizontal overflow at ${viewport.width}x${viewport.height} (${fit.sw} > ${fit.cw})`);
  if (isPhone) {
    const sumH = await page.locator('#fabricate-sheet-preview summary').evaluate((el) => el.getBoundingClientRect().height);
    assert.ok(sumH >= 44, `phone print-settings summary height ${sumH}px >= 44px`);
  }
  assert.deepEqual(pageErrors, [], `zero page errors at ${viewport.width}x${viewport.height}`);
  assert.deepEqual(badHttp, [], `zero unexpected HTTP >= 400 errors at ${viewport.width}x${viewport.height}`);
  await context.close();
}

test('desktop 1440x900: spider-18 print set renders embodied orientation, layer height, and supports on sheet & poster', async () => {
  await runB6Flow({ width: 1440, height: 900 }, false);
});

test('phone 412x915: spider-18 print settings table fits cleanly with >=44px summary tap and zero overflow', async () => {
  await runB6Flow({ width: 412, height: 915 }, true);
});
