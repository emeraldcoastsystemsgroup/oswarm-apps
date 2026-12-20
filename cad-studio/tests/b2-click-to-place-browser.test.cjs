'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { describeContract, validateFeature } = require('../routes/feature-contract.js');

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
const ORIGIN = 'http://cad-b2-pick.test';
const MODEL_ID = '11111111-1111-4111-8111-111111111111';
const STL_TOLERANCE_MM = 0.05;

function makeBinaryBoxStl(sx = 60, sy = 40, sz = 30) {
  const hx = sx / 2, hy = sy / 2;
  const v = [
    [-hx, -hy, 0], [hx, -hy, 0], [hx, hy, 0], [-hx, hy, 0],
    [-hx, -hy, sz], [hx, -hy, sz], [hx, hy, sz], [-hx, hy, sz],
  ];
  const tris = [
    [0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7],
    [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5],
    [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7],
  ];
  const buf = Buffer.alloc(84 + tris.length * 50);
  buf.writeUInt32LE(tris.length, 80);
  tris.forEach((f, idx) => {
    const a = v[f[0]], b = v[f[1]], c = v[f[2]];
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    [nx / len, ny / len, nz / len, ...a, ...b, ...c].forEach((n, k) => buf.writeFloatLE(n, 84 + idx * 50 + k * 4));
  });
  return buf;
}

function makeModel(revision, features) {
  return {
    model_id: MODEL_ID,
    title: 'Mounting Plate',
    revision,
    state: 'built',
    updated_at: `2026-12-19T05:00:${String(revision).padStart(2, '0')}.000Z`,
    base: { kind: 'box', sizeX: 60, sizeY: 40, sizeZ: 30 },
    settings: { densityGcm3: 1.24, featureBudgetMs: 60000 },
    features,
    feature_status: features.map((f) => ({ id: f.id, ok: true, ms: 4 })),
    report: { extentsMm: { size: [60, 40, 30] }, volumeMm3: 72000, surfaceAreaMm2: 10800, massG: 89.3, densityGcm3: 1.24, faces: 6, edges: 12, vertices: 8, valid: true, centerOfMassMm: [0, 0, 15] },
    artifacts: { stl: `/api/cad-studio/models/${MODEL_ID}/artifacts/stl?revision=${revision}` },
  };
}

const ADAPTER_STUB = `
export async function bindCadFoundation() {
  return {
    refresh() {},
    flushPending: async () => {},
    showPanel() {},
    showFeatureForm() {
      const editor = document.getElementById('feature-editor');
      if (editor) editor.scrollIntoView?.({ block: 'nearest' });
    },
    showReport() {},
    destroy() {},
  };
}
`;

const STL_V1_STUB = `
window.OSHALStlViewer = {
  apiVersion: 1,
  mount() { return { load() {}, clear() {}, resize() {}, parseStl() {}, dispose() {} }; },
  parseStl() { return { positions: new Float32Array(0), normals: new Float32Array(0), triangles: 0 }; },
};
`;

const HANDOFF_STUB = `export function registerDocumentSession() {}`;

function readTool(name) {
  return fs.readFileSync(path.join(TOOLS_DIR, name), 'utf8');
}

async function openCadStudio(browser, viewport, isMobile) {
  const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
  const page = await context.newPage();
  const pageErrors = [], consoleErrors = [], placedFeatures = [];
  let revision = 1;
  const features = [];
  const boxStl = makeBinaryBoxStl(60, 40, 30);

  page.on('pageerror', (e) => pageErrors.push(String(e)));
  page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });

  await context.route(`${ORIGIN}/**`, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const p = url.pathname;
    if (p === '/api/cad-studio/app') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: readTool('cad-studio.html') });
    if (p === '/api/cad-studio/assets/editor-foundation-adapter.mjs') return route.fulfill({ status: 200, contentType: 'application/javascript', body: ADAPTER_STUB });
    if (p === '/api/cad-studio/assets/cad-studio-gl.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: readTool('cad-studio-gl.js') });
    if (p === '/api/cad-studio/assets/cad-studio.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: readTool('cad-studio.js') });
    if (p === '/api/cad-studio/assets/cad-viewport-tools.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: readTool('cad-viewport-tools.js') });
    if (p === '/shared/ui/js/stl-viewer.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: STL_V1_STUB });
    if (p === '/shared/ui/js/document-handoff.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: HANDOFF_STUB });
    if (p.endsWith('.css')) return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
    if (p.endsWith('.js') || p.endsWith('.mjs')) return route.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
    if (p === '/api/cad-studio/capabilities') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ contract: describeContract(), defaults: { densityGcm3: 1.24, featureBudgetMs: 60000 }, engine: { connected: true, lifecycle: { state: 'ready' } } }) });
    }
    if (p === '/api/cad-studio/models') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ models: [makeModel(revision, features)] }) });
    }
    if (p === `/api/cad-studio/models/${MODEL_ID}` && req.method() === 'GET') {
      const m = makeModel(revision, features);
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ model: m, revisions: [{ revision, featureCount: features.length, volumeMm3: 72000, created_at: m.updated_at }], engine: { connected: true, lifecycle: { state: 'ready' } } }) });
    }
    if (p === `/api/cad-studio/models/${MODEL_ID}/artifacts/stl`) {
      return route.fulfill({ status: 200, contentType: 'model/stl', body: boxStl });
    }
    if (p === `/api/cad-studio/models/${MODEL_ID}/features` && req.method() === 'POST') {
      const body = JSON.parse(req.postData() || '{}');
      const validated = validateFeature(body);
      revision += 1;
      features.push(validated);
      placedFeatures.push(validated);
      const m = makeModel(revision, features);
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ model: m, feature: validated, revisions: [{ revision, featureCount: features.length, volumeMm3: 70492, created_at: m.updated_at }], build: { ok: true, ms: 4 } }) });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });

  await page.goto(`${ORIGIN}/api/cad-studio/app?model=${MODEL_ID}`, { waitUntil: 'load' });
  await page.waitForFunction(() => (document.getElementById('viewer-info')?.textContent || '').includes('12 facets'));
  return { context, page, pageErrors, consoleErrors, placedFeatures };
}

async function tapCanvasAt(page, rx, ry) {
  await page.locator('#viewer').scrollIntoViewIfNeeded();
  const pt = await page.evaluate(({ fx, fy }) => {
    const canvas = document.getElementById('viewer');
    const rect = canvas.getBoundingClientRect();
    const cx = rect.left + rect.width * fx;
    const cy = rect.top + rect.height * fy;
    const init = { clientX: cx, clientY: cy, pointerId: 1, button: 0, bubbles: true, cancelable: true };
    canvas.dispatchEvent(new PointerEvent('pointerdown', init));
    canvas.dispatchEvent(new PointerEvent('pointerup', init));
    return { cx, cy, w: rect.width, h: rect.height };
  }, { fx: rx, fy: ry });
  assert.ok(pt.w > 100 && pt.h > 100, '3D canvas has real rendered bounds');
  return { cx: pt.cx, cy: pt.cy };
}

let browser;
before(async () => {
  browser = await chromium.launch({
    headless: true,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
});
after(async () => { await browser?.close(); });

for (const [label, viewport, isMobile] of [
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
  ['phone 412x915', { width: 412, height: 915 }, true],
]) {
  test(`B2 ${label}: click on WebGL part fills hole coordinates/axis and places hole within 1 STL tolerance`, async () => {
    const { context, page, pageErrors, consoleErrors, placedFeatures } = await openCadStudio(browser, viewport, isMobile);
    try {
      await page.click('[data-cad-view="top"]');
      await page.waitForTimeout(80);
      await page.click('#cad-pick-place');
      assert.equal(await page.getAttribute('#cad-pick-place', 'aria-pressed'), 'true');

      await tapCanvasAt(page, 0.56, 0.44);
      const exactTop = await page.evaluate(() => window.CadStudioApp.getViewer().getLastPick());
      assert.ok(exactTop, 'top-face click resolved a 3D surface pick');
      assert.equal(exactTop.axis, 'z');
      assert.equal(exactTop.face, 'top');
      assert.ok(Math.abs(exactTop.point[2] - 30) <= STL_TOLERANCE_MM, `top pick Z=${exactTop.point[2]} lies on z=30 face`);
      assert.ok(Math.abs(exactTop.point[0]) > 1 && Math.abs(exactTop.point[1]) > 1, `off-center click picked non-zero X/Y: ${JSON.stringify(exactTop.point)}`);

      const formValues = await page.evaluate(() => ({
        pressed: document.getElementById('cad-pick-place').getAttribute('aria-pressed'),
        readout: document.getElementById('cad-pick-readout').textContent,
        type: document.getElementById('feature-type').value,
        axis: document.querySelector('#params-form [data-param="axis"]').value,
        x: Number(document.querySelector('#params-form [data-param="x"]').value),
        y: Number(document.querySelector('#params-form [data-param="y"]').value),
        z: Number(document.querySelector('#params-form [data-param="z"]').value),
      }));
      assert.equal(formValues.pressed, 'false', 'pick mode turns off cleanly after landing a pick');
      assert.equal(formValues.type, 'hole');
      assert.equal(formValues.axis, 'z');
      assert.match(formValues.readout, /top face \(axis z\)/);
      assert.ok(Math.hypot(formValues.x - exactTop.point[0], formValues.y - exactTop.point[1]) <= STL_TOLERANCE_MM);

      await page.fill('#params-form [data-param="diameter"]', '8');
      await page.click('#feature-submit');
      await page.waitForFunction(() => document.querySelectorAll('#feature-list li').length >= 1);
      assert.equal(placedFeatures.length, 1);
      const placed = placedFeatures[0];
      assert.equal(placed.type, 'hole');
      assert.equal(placed.params.axis, 'z');
      assert.equal(placed.params.diameter, 8);
      const holeOffsetMm = Math.hypot(placed.params.x - exactTop.point[0], placed.params.y - exactTop.point[1]);
      assert.ok(holeOffsetMm <= STL_TOLERANCE_MM, `placed hole landed ${holeOffsetMm} mm from picked point (limit ${STL_TOLERANCE_MM} mm)`);

      await page.click('[data-cad-view="right"]');
      await page.waitForTimeout(80);
      await tapCanvasAt(page, 0.54, 0.48);
      const exactRight = await page.evaluate(() => window.CadStudioApp.getViewer().getLastPick());
      assert.ok(exactRight && exactRight.axis === 'x' && exactRight.face === 'right', `right-face pick: ${JSON.stringify(exactRight)}`);
      assert.ok(Math.abs(exactRight.point[0] - 30) <= STL_TOLERANCE_MM, `right pick X=${exactRight.point[0]} lies on x=30 face`);
      const rightAxis = await page.inputValue('#params-form [data-param="axis"]');
      assert.equal(rightAxis, 'x');

      const layout = await page.evaluate(() => {
        const btn = document.getElementById('cad-pick-place').getBoundingClientRect();
        return {
          overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
          pickBtnH: Math.round(btn.height),
        };
      });
      assert.equal(layout.overflowX, false, `zero horizontal overflow at ${label}`);
      assert.ok(layout.pickBtnH >= 44, `Pick on 3D model button height >= 44px (${layout.pickBtnH})`);
      assert.deepEqual(pageErrors, [], `zero page errors: ${pageErrors.join('; ')}`);
      assert.deepEqual(consoleErrors, [], `zero console errors: ${consoleErrors.join('; ')}`);
    } finally {
      await context.close();
    }
  });
}
