'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const test = require('node:test');

const PKG = path.resolve(__dirname, '..');
const TOOLCHAIN = process.env.STORE_CI_TOOLCHAIN || path.join(PKG, '..', 'scripts', 'toolchain', 'node_modules');
const { chromium } = require(path.join(TOOLCHAIN, 'playwright'));

function loadPartsPayload() {
  const orig = Module._load;
  Module._load = function patched(req) {
    if (req === '@/shared/logger') return { createChildLogger: () => ({ info() {}, warn() {}, error() {}, debug() {} }) };
    return orig.apply(this, arguments);
  };
  try {
    const { loadReferenceDesign, floaterSeed, budgetCheck, FABRICABLE_SENTENCE } = require(path.join(PKG, 'routes/floater-record.js'));
    const { floaterPartsModel } = require(path.join(PKG, 'routes/floater-parts.js'));
    const ref = loadReferenceDesign(PKG);
    const seed = floaterSeed(ref);
    const parts = floaterPartsModel(PKG, seed.designVector, '1.4.12', ref);
    const budget = budgetCheck(ref.ledger);
    const stage = { stage: 'sized', reached: ['concept', 'sized'], next: 'parts-complete', blockedBy: [`the mass budget is RED: ${budget.why}`], because: 'evaluation 1 computed every figure.', openLimits: [], fabricable: FABRICABLE_SENTENCE };
    const pod = parts.printed.find((p) => p.id === 'pod-shell');
    return {
      vehicleId: '00000000-0000-4000-8000-00000000a160',
      vehicle: { vehicleId: '00000000-0000-4000-8000-00000000a160', kind: seed.kind, name: seed.name, designVector: seed.designVector },
      stage,
      budget,
      fabricable: FABRICABLE_SENTENCE,
      podPartResponse: {
        vehicleId: '00000000-0000-4000-8000-00000000a160',
        part: { ...pod, portableObject: pod.portableObject },
        fabricable: FABRICABLE_SENTENCE,
        cadStudio: {
          title: `${pod.name} — ${seed.name}`,
          base: pod.geometry.program.base,
          features: pod.geometry.program.features,
          settings: { densityGcm3: pod.densityGcm3 },
          source: { package: 'aero-lab', kind: 'solar-dynastat', vehicleId: '00000000-0000-4000-8000-00000000a160', partId: pod.id },
        },
      },
      partsResponse: {
        vehicleId: '00000000-0000-4000-8000-00000000a160', stage, fabricable: FABRICABLE_SENTENCE,
        schema: parts.schema, engine: parts.engine, vectorFingerprint: parts.vectorFingerprint,
        printed: parts.printed.map(({ geometry, portableObject, ...rest }) => ({ ...rest, program: { baseKind: geometry.program.base.kind, features: geometry.program.features.length } })),
        bought: parts.bought, totals: parts.totals, fabrication: parts.fabrication, budget, notes: parts.notes,
      },
    };
  } finally { Module._load = orig; }
}

const DATA = loadPartsPayload();

async function runViewport(viewport, mobile) {
  const html = fs.readFileSync(path.join(PKG, 'tools/aero-lab.html'), 'utf8');
  const js = fs.readFileSync(path.join(PKG, 'tools/aero-lab.js'), 'utf8');
  const geom = fs.readFileSync(path.join(PKG, 'tools/aero-lab-geometry.js'), 'utf8');
  const browser = await chromium.launch({ headless: true });
  const errors = [];
  let partsReads = 0;
  let cadPosted = null;
  try {
    const context = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile });
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(() => { window.__navLog = []; window.__aeroLabNavigate = (u) => { window.__navLog.push(u); }; });
    await page.route('**/*', (route) => {
      const p = new URL(route.request().url()).pathname;
      if (p === '/api/aero-lab/') return route.fulfill({ status: 200, contentType: 'text/html', body: html });
      if (p === '/api/aero-lab/app.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: js });
      if (p === '/api/aero-lab/geometry.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: geom });
      if (p === '/api/aero-lab/capabilities') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ engine: { ok: true, mode: 'local', python: '3.11' }, capabilities: { polar: true, evaluate: true, screen: true, export: true } }) });
      if (p === '/api/aero-lab/vehicles') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ vehicles: [{ vehicle: DATA.vehicle, stage: DATA.stage }], stages: ['concept', 'sized', 'parts-complete', 'fabricable', 'built'], fabricable: DATA.fabricable }) });
      if (p === `/api/aero-lab/vehicles/${DATA.vehicleId}`) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ vehicle: DATA.vehicle, stage: DATA.stage, evaluations: [{ sequence: 1, mediumId: 'air', engineFingerprints: { packageVersion: '1.4.12' }, result: { budget: DATA.budget } }], withheld: [] }) });
      if (p === `/api/aero-lab/vehicles/${DATA.vehicleId}/parts`) { partsReads += 1; return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(DATA.partsResponse) }); }
      if (p === `/api/aero-lab/vehicles/${DATA.vehicleId}/parts/pod-shell`) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(DATA.podPartResponse) });
      if (p === '/api/cad-studio/models' && route.request().method() === 'POST') {
        cadPosted = JSON.parse(route.request().postData() || '{}');
        return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ model: { modelId: 'm-1', title: cadPosted.title, revision: 1 }, build: { ok: true } }) });
      }
      if (p === '/cockpit/js/app-workflows.js' || p === '/shared/ui/js/jarvis-chat-frame.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: 'export async function mountConnectedActions(){} export function mountJarvisChat(){return{setHelp(){},setPrompts(){}};}' });
      if (p.endsWith('.js')) return route.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
      if (p.endsWith('.css')) return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    });
    await page.goto('http://127.0.0.1/api/aero-lab/', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#btnLoadParts', { state: 'attached', timeout: 15000 });
    await page.evaluate(() => { document.body.dataset.view = 'vehicle'; });
    await page.locator('#btnLoadParts').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#btnDesignMd').getAttribute('href'), `/api/aero-lab/vehicles/${DATA.vehicleId}/design.md`);
    assert.equal(await page.locator('#partsPanel').isVisible(), false, '#partsPanel starts hidden');
    if (mobile) {
      const box = await page.locator('#btnLoadParts').boundingBox();
      const mdBox = await page.locator('#btnDesignMd').boundingBox();
      assert.ok(box && box.height >= 44, `phone #btnLoadParts height >= 44px (${box && box.height})`);
      assert.ok(mdBox && mdBox.height >= 44, `phone #btnDesignMd height >= 44px (${mdBox && mdBox.height})`);
      await page.locator('#btnLoadParts').tap();
    } else {
      await page.locator('#btnLoadParts').click();
    }
    await page.locator('#partsPanel:not([hidden])').waitFor();
    await page.locator('#partsPanel', { hasText: 'Avionics & battery pod shell' }).waitFor();
    const text = await page.locator('#partsPanel').textContent();
    assert.match(text, /Avionics & battery pod shell/);
    assert.match(text, /SunnySky X2212/);
    assert.match(text, /\$738\.11/);
    assert.equal(partsReads, 1);
    const openCadBtn = page.locator('.open-cad-part[data-part-id="pod-shell"]');
    if (mobile) {
      const cadBox = await openCadBtn.boundingBox();
      assert.ok(cadBox && cadBox.height >= 44, `phone Open in CAD Studio height >= 44px (${cadBox && cadBox.height})`);
      await openCadBtn.tap();
    } else {
      await openCadBtn.click();
    }
    await page.locator('#partsCadStatus', { hasText: 'Opened in CAD Studio' }).waitFor();
    assert.equal(cadPosted.base.kind, 'box');
    assert.equal(cadPosted.base.sizeX, 180);
    assert.equal(cadPosted.features[0].type, 'shell');
    assert.deepEqual(await page.evaluate(() => window.__navLog), ['/cockpit/?app=cad-studio']);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 1, `zero horizontal overflow (delta=${overflow})`);
    if (mobile) await page.locator('#btnLoadParts').tap(); else await page.locator('#btnLoadParts').click();
    assert.equal(await page.locator('#partsPanel').isVisible(), false, '#partsPanel hides cleanly on toggle');
    assert.deepEqual(errors, [], `zero page errors: ${errors.join('; ')}`);
  } finally { await browser.close(); }
}

test('desktop 1440x900: Floater parts panel renders printed CAD parts and bought BOM_v2.csv cleanly', () => runViewport({ width: 1440, height: 900 }, false));
test('phone 412x915: Floater parts panel meets >= 44px touch targets with zero overflow', () => runViewport({ width: 412, height: 915 }, true));
