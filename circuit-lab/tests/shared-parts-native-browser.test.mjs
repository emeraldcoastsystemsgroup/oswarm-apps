import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import Module from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const clPkg = path.resolve(here, '..');
const repoRoot = path.resolve(clPkg, '..');
const toolchainDir = process.env.STORE_CI_TOOLCHAIN || path.join(repoRoot, 'scripts/toolchain');
const toolchainRequire = createRequire(path.join(toolchainDir, 'package.json'));
const express = toolchainRequire('express');
const { chromium } = toolchainRequire('playwright');

function readExportFromManifest(pkgName, exportName) {
  const yaml = fs.readFileSync(path.join(repoRoot, pkgName, 'oshal-app.yaml'), 'utf8');
  const re = new RegExp(`^  ${exportName}:\\r?\\n    consumers: \\[circuit-lab\\]\\r?\\n    value: (\\{[^\\r\\n]*\\})$`, 'm');
  const m = re.exec(yaml);
  assert.ok(m, `${pkgName}/oshal-app.yaml must declare dataExports.${exportName} for circuit-lab`);
  return JSON.parse(m[1]);
}

function loadCircuitLabRoutes() {
  const original = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === '@/shared/logger') return { createChildLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) };
    if (request === 'express') return express;
    return original.call(this, request, parent, isMain);
  };
  try {
    return require(path.join(clPkg, 'routes', 'circuit-lab-routes.js'));
  } finally {
    Module._load = original;
  }
}

async function startIsolatedNativeServer() {
  const { createCircuitLabRoutes } = loadCircuitLabRoutes();
  // Isolated package root with ZERO sibling packages (mirrors native oshald snapshot layout).
  const isoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cl-b17-native-'));
  const isoPkg = path.join(isoRoot, 'circuit-lab');
  fs.cpSync(path.join(clPkg, 'catalog'), path.join(isoPkg, 'catalog'), { recursive: true });
  fs.cpSync(path.join(clPkg, 'tools'), path.join(isoPkg, 'tools'), { recursive: true });
  const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cl-b17-data-'));

  const exportsMap = {
    'embodied:parts-catalog': readExportFromManifest('embodied', 'parts-catalog'),
    'animatronics:servos-catalog': readExportFromManifest('animatronics', 'servos-catalog'),
  };

  const designs = [];
  const pool = {
    async query(sql, params = []) {
      const q = String(sql).trim();
      if (/^SELECT\b[\s\S]*FROM\s+circuit_design\b/i.test(q) && /WHERE\s+owner_sub\s*=\s*\$1\s+AND\s+design_id\s*=\s*\$2/i.test(q)) {
        const hit = designs.find((d) => d.owner_sub === params[0] && d.design_id === params[1]);
        return { rows: hit ? [hit] : [], rowCount: hit ? 1 : 0 };
      }
      if (/^SELECT\b[\s\S]*FROM\s+circuit_design\b/i.test(q)) {
        const rows = designs.filter((d) => d.owner_sub === params[0]);
        return { rows, rowCount: rows.length };
      }
      if (/^INSERT\s+INTO\s+circuit_design\b/i.test(q)) {
        const now = new Date().toISOString();
        const parse = (v) => (typeof v === 'string' ? JSON.parse(v) : v);
        const row = {
          design_id: `11111111-1111-4111-8111-${String(designs.length + 1).padStart(12, '0')}`,
          owner_sub: params[0],
          title: params[1],
          parts: parse(params[2]),
          wires: parse(params[3]),
          sim: parse(params[4]),
          source: parse(params[5]),
          board: null,
          report: null,
          failure_reason: null,
          state: 'draft',
          run_count: 0,
          created_at: now,
          updated_at: now,
        };
        designs.push(row);
        return { rows: [row], rowCount: 1 };
      }
      if (/^UPDATE\s+circuit_design\b/i.test(q)) {
        const hit = designs.find((d) => d.owner_sub === params[0] && d.design_id === params[1]);
        if (hit) {
          const parse = (v) => (typeof v === 'string' ? JSON.parse(v) : v);
          for (const [, col, idx] of q.matchAll(/(\w+)\s*=\s*\$(\d+)/g)) {
            const val = params[Number(idx) - 1];
            if (col === 'title') hit.title = val;
            else if (col === 'parts') hit.parts = parse(val);
            else if (col === 'wires') hit.wires = parse(val);
            else if (col === 'sim') hit.sim = parse(val);
            else if (col === 'board') hit.board = val === null ? null : parse(val);
          }
          hit.updated_at = new Date().toISOString();
        }
        return { rows: hit ? [hit] : [], rowCount: hit ? 1 : 0 };
      }
      return { rows: [], rowCount: 0 };
    },
  };

  const fakeEngine = {
    status: () => ({ connected: true, contacted: true, address: 'native://engine.exchange', buildHash: 'a'.repeat(64) }),
    refreshStatus: async () => ({ connected: true, contacted: true, address: 'native://engine.exchange', buildHash: 'a'.repeat(64) }),
  };

  const ctx = {
    pool,
    appPackageDir: isoPkg,
    async intent(name, input) {
      if (name === 'package.data.read') {
        const key = `${input.provider}:${input.name}`;
        if (key in exportsMap) return exportsMap[key];
        throw new Error(`unknown export ${key}`);
      }
      throw new Error(`unexpected intent ${name}`);
    },
  };

  const app = express();
  app.use(express.json({ limit: '2mb' }));
  app.use((req, _res, next) => { req.oidc = { user: { sub: 'alice' }, isAuthenticated: () => true }; next(); });
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  app.get('/shared/ui/css/:file', (_req, res) => res.type('text/css').send(''));
  app.get('/shared/ui/js/surface-bridge-client.js', (_req, res) => res.type('application/javascript').send('export function createSurfaceBridgeClient(){return {attach(){},publish(){}};}'));
  app.get('/shared/ui/js/document-handoff.js', (_req, res) => res.type('application/javascript').send('export function registerDocumentSession(){return ()=>{};}'));
  app.get('/shared/ui/js/:file', (_req, res) => res.type('application/javascript').send(''));
  app.get('/cockpit/js/:file', (_req, res) => res.type('application/javascript').send('export function mountWorkflowBar(){}'));
  app.use('/api/circuit-lab', createCircuitLabRoutes(ctx, { dataRoot, engine: fakeEngine, engineBuild: 'a'.repeat(64) }));

  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return {
    baseUrl: `http://127.0.0.1:${server.address().port}`,
    async close() {
      await new Promise((r) => server.close(r));
      fs.rmSync(isoRoot, { recursive: true, force: true });
      fs.rmSync(dataRoot, { recursive: true, force: true });
    },
  };
}

let srv; let browser;
test.before(async () => {
  srv = await startIsolatedNativeServer();
  browser = await chromium.launch({ headless: true });
});
test.after(async () => {
  if (browser) await browser.close();
  if (srv) await srv.close();
});

async function runB17Browser(viewport, isPhone) {
  const caps = await (await fetch(`${srv.baseUrl}/api/circuit-lab/capabilities`)).json();
  assert.deepEqual(caps.catalog.unresolved, [], 'capabilities.catalog.unresolved is empty on isolated native root');
  assert.equal(caps.catalog.drivers, 10, 'all 10 drivers resolved natively');

  const drivers = await (await fetch(`${srv.baseUrl}/api/circuit-lab/catalog/drivers`)).json();
  assert.deepEqual(drivers.unresolved, []);
  assert.ok(drivers.drivers.some((d) => d.id === 'servo-bus-sts3215-12v'));
  assert.ok(drivers.drivers.some((d) => d.id === 'servo-micro-9g'));
  assert.ok(drivers.drivers.some((d) => d.id === 'bl-2306-1800kv'));

  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });

  await page.goto(`${srv.baseUrl}/api/circuit-lab/app`, { waitUntil: 'networkidle' });
  await page.waitForSelector('#new-design');
  if (isPhone) {
    const newBox = await page.locator('#new-design').boundingBox();
    assert.ok(newBox && newBox.height >= 44, `phone #new-design height ${newBox?.height} >= 44px`);
  }

  // Create a new circuit, drop a servo from the palette, and verify shared servos populate #from-catalog.
  await page.click('#new-design');
  await page.waitForFunction(() => !document.getElementById('palette')?.textContent?.includes('Loading'));
  await page.locator('#palette button[data-type="servo"]').click();
  await page.waitForSelector('#catalog-row:not([hidden])');
  const opts = await page.locator('#from-catalog option').evaluateAll((els) => els.map((e) => e.value));
  assert.ok(opts.includes('servo-bus-sts3215-12v'), `embodied STS3215 present in #from-catalog (${opts.join(', ')})`);
  assert.ok(opts.includes('servo-micro-9g'), 'animatronics SG90 present in #from-catalog');
  assert.ok(opts.includes('servo-ds3218'), 'animatronics DS3218 present in #from-catalog');

  await page.selectOption('#from-catalog', 'servo-bus-sts3215-12v');
  await page.waitForFunction(() => Number(document.getElementById('prop-stallTorqueMnm')?.value) > 2900);
  const nominalV = await page.locator('#prop-nominalVolts').inputValue();
  assert.equal(Number(nominalV), 12, 'applying embodied STS3215 fills 12 V nameplate');

  const fit = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }));
  assert.ok(fit.sw <= fit.cw + 1, `zero horizontal overflow at ${viewport.width}x${viewport.height} (${fit.sw} > ${fit.cw})`);
  assert.deepEqual(errors, [], `zero console/page errors at ${viewport.width}x${viewport.height}`);
  await ctx.close();
}

test('desktop 1440x900: B17 isolated native circuit-lab resolves all 10 shared drivers and populates #from-catalog', async () => {
  await runB17Browser({ width: 1440, height: 900 }, false);
});

test('phone 412x915: B17 isolated native circuit-lab renders cleanly with >= 44px controls and zero overflow', async () => {
  await runB17Browser({ width: 412, height: 915 }, true);
});
