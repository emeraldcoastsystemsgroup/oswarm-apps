'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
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

const { chromium } = loadPlaywright();
const TOOLS_DIR = path.resolve(__dirname, '../tools');
const ORIGIN = 'http://aero-export-eval.test';
const VEHICLE_ID = '33333333-3333-4333-8333-333333333333';
const HASH_A = crypto.createHash('sha256').update('wing-stl-bytes').digest('hex');
const HASH_B = crypto.createHash('sha256').update('bom-csv-bytes').digest('hex');
const ENGINE_HASH = 'a'.repeat(64);

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

for (const [label, viewport, isMobile] of [
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
  ['phone 412x915', { width: 412, height: 915 }, true],
]) {
  test(`BACKLOG F ${label}: Export Build Files records evaluation #2 on the Floater record with zero overflow`, async () => {
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    const page = await context.newPage();
    const pageErrors = [], consoleErrors = [], evalPosts = [];
    const evaluations = [{
      evaluationId: 'eval-1',
      sequence: 1,
      mediumId: 'air',
      vectorFingerprint: 'b'.repeat(64),
      engineFingerprints: { package: 'aero-lab', packageVersion: '1.4.10', generator: 'engine/export_build_files.py', engineBuildHash: ENGINE_HASH },
      result: { artifacts: [{ name: 'wing.stl', bytes: 14, sha256: HASH_A }], budget: { status: 'red', certifiedG: 1998.1, asBuiltG: 2272.4, deltaG: 274.3 } },
      createdAt: '2026-12-19T00:00:00Z',
    }];
    const vehicle = { vehicleId: VEHICLE_ID, kind: 'solar-dynastat', name: 'Floater', designVector: { area_m2: 0.9 }, provenance: {}, createdAt: '2026-12-19T00:00:00Z', updatedAt: '2026-12-19T00:00:00Z' };
    const stage = { stage: 'sized', reached: ['concept', 'sized'], next: 'parts-complete', blockedBy: ['mass budget is red'], because: 'evaluation 1 computed every figure.', openLimits: [], fabricable: 'fabricable means the files are complete and self-consistent.' };

    page.on('pageerror', (e) => pageErrors.push(String(e)));
    page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });

    await context.route(`${ORIGIN}/**`, (route) => {
      const req = route.request();
      const p = new URL(req.url()).pathname;
      if (p === '/api/aero-lab/app') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fs.readFileSync(path.join(TOOLS_DIR, 'aero-lab.html'), 'utf8') });
      if (p === '/api/aero-lab/geometry.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: fs.readFileSync(path.join(TOOLS_DIR, 'aero-lab-geometry.js'), 'utf8') });
      if (p === '/api/aero-lab/app.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: fs.readFileSync(path.join(TOOLS_DIR, 'aero-lab.js'), 'utf8') });
      if (p.endsWith('.css')) return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
      if (p.endsWith('.js') || p.endsWith('.mjs')) return route.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
      if (p === '/api/aero-lab/capabilities') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ engine: { present: true, version: '1.4.10', python: '3.11' }, capabilities: { polar: true, evaluate: true, screen: true, mission: true, export: true, hybrid: true }, bounds: null }) });
      }
      if (p === '/api/aero-lab/vehicles') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ vehicles: [{ vehicle, stage }], stages: ['concept', 'sized', 'parts-complete', 'fabricable', 'built'], fabricable: stage.fabricable }) });
      }
      if (p === `/api/aero-lab/vehicles/${VEHICLE_ID}` && req.method() === 'GET') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ vehicle, stage, evaluations, withheld: [] }) });
      }
      if (p === '/api/aero-lab/export' && req.method() === 'POST') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            exportId: 'exp-e2e-2',
            files: ['wing.stl', 'BOM.csv'],
            design: { area_m2: 0.9 },
            artifacts: [
              { name: 'wing.stl', bytes: 14, sha256: HASH_A },
              { name: 'BOM.csv', bytes: 13, sha256: HASH_B },
            ],
            snapshot: null,
            validators: {},
          }),
        });
      }
      if (p === `/api/aero-lab/vehicles/${VEHICLE_ID}/evaluations` && req.method() === 'POST') {
        const body = JSON.parse(req.postData() || '{}');
        evalPosts.push(body);
        const eval2 = {
          evaluationId: 'eval-2',
          sequence: 2,
          mediumId: 'air',
          vectorFingerprint: 'b'.repeat(64),
          engineFingerprints: { package: 'aero-lab', packageVersion: '1.4.10', generator: 'engine/export_build_files.py', engineBuildHash: ENGINE_HASH },
          result: { exportId: body.exportId, artifacts: body.artifacts },
          createdAt: '2026-12-19T00:05:00Z',
        };
        evaluations.push(eval2);
        return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ vehicle, stage, evaluation: eval2, evaluations, withheld: [] }) });
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    });

    try {
      await page.goto(`${ORIGIN}/api/aero-lab/app`, { waitUntil: 'load' });
      await page.waitForFunction(() => (document.getElementById('vehicleCard')?.textContent || '').includes('engine/export_build_files.py'));
      if (isMobile) {
        await page.click('#pb-more');
        await page.click('#pb-more-menu [data-view="vehicle"]');
      } else {
        await page.click('#tab-vehicle');
      }
      await page.waitForSelector('#btnExport', { state: 'visible' });

      await page.click('#btnExport');
      await page.waitForFunction(() => (document.getElementById('exportCard')?.textContent || '').includes('evaluation #2'));
      await page.waitForFunction(() => document.querySelectorAll('#vehicleCard tbody tr').length === 2);

      assert.equal(evalPosts.length, 1);
      assert.equal(evalPosts[0].exportId, 'exp-e2e-2');
      assert.equal(evalPosts[0].artifacts.length, 2);
      assert.equal(evalPosts[0].artifacts[0].sha256, HASH_A);

      const vehicleText = await page.textContent('#vehicleCard');
      assert.match(vehicleText, /2 files/);

      const layout = await page.evaluate(() => ({
        overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
        exportBtnH: Math.round(document.getElementById('btnExport').getBoundingClientRect().height),
      }));
      assert.equal(layout.overflowX, false, `zero horizontal overflow at ${label}`);
      if (isMobile) assert.ok(layout.exportBtnH >= 44, `#btnExport height >= 44px on phone (${layout.exportBtnH})`);
      assert.deepEqual(pageErrors, [], `zero page errors: ${pageErrors.join('; ')}`);
      assert.deepEqual(consoleErrors, [], `zero console errors: ${consoleErrors.join('; ')}`);
    } finally {
      await context.close();
    }
  });
}
