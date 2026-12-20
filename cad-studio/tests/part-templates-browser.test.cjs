'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { ContractError, describeContract } = require('../routes/feature-contract.js');
const { buildPartTemplate, listPartTemplates } = require('../routes/part-templates.js');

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
const ORIGIN = 'http://cad-templates-e2e.test';

const ADAPTER_STUB = `
export async function bindCadFoundation() {
  return { refresh() {}, flushPending: async () => {}, showPanel() {}, showFeatureForm() {}, showReport() {}, destroy() {} };
}
`;
const STL_V1_STUB = `
window.OSHALStlViewer = {
  apiVersion: 1,
  mount() { return { load() {}, clear() {}, resize() {}, parseStl() {}, dispose() {} }; },
};
`;

async function openCad(browser, viewport, isMobile) {
  const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
  const page = await context.newPage();
  const errors = [];
  const createdPayloads = [];
  let models = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/status of 400 \(Bad Request\)/.test(m.text())) errors.push(m.text());
  });

  await context.route(`${ORIGIN}/**`, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const p = url.pathname;
    if (p === '/api/cad-studio/app') {
      return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fs.readFileSync(path.join(TOOLS_DIR, 'cad-studio.html'), 'utf8') });
    }
    if (p === '/api/cad-studio/assets/editor-foundation-adapter.mjs') {
      return route.fulfill({ status: 200, contentType: 'application/javascript', body: ADAPTER_STUB });
    }
    if (p.startsWith('/api/cad-studio/assets/')) {
      const name = p.slice('/api/cad-studio/assets/'.length);
      return route.fulfill({ status: 200, contentType: 'application/javascript', body: fs.readFileSync(path.join(TOOLS_DIR, name), 'utf8') });
    }
    if (p === '/shared/ui/js/stl-viewer.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: STL_V1_STUB });
    if (p.endsWith('.css')) return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
    if (p.endsWith('.js')) return route.fulfill({ status: 200, contentType: 'application/javascript', body: '' });

    if (p === '/api/cad-studio/capabilities') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ app: 'cad-studio', contract: describeContract(), templates: listPartTemplates(), engine: { connected: true, lifecycle: { state: 'ready' } } }),
      });
    }
    if (p === '/api/cad-studio/templates') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ templates: listPartTemplates() }) });
    }
    if (p.startsWith('/api/cad-studio/templates/') && p.endsWith('/preview') && req.method() === 'POST') {
      const tplId = decodeURIComponent(p.slice('/api/cad-studio/templates/'.length, -'/preview'.length));
      const body = req.postDataJSON() || {};
      try {
        const built = buildPartTemplate(tplId, body.params, body.title);
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(built) });
      } catch (err) {
        const status = err instanceof ContractError && err.field === 'templateId' ? 404 : 400;
        return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ error: 'invalid_template_params', field: err.field, message: err.message }) });
      }
    }
    if (p === '/api/cad-studio/models' && req.method() === 'GET') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ models, total: models.length, offset: 0, limit: null, nextOffset: null }) });
    }
    if (p === '/api/cad-studio/models' && req.method() === 'POST') {
      const body = req.postDataJSON() || {};
      createdPayloads.push(body);
      const built = buildPartTemplate(body.templateId, body.templateParams, body.title);
      const model = {
        model_id: '22222222-2222-4222-8222-222222222222',
        title: built.title,
        revision: 1,
        state: 'built',
        updated_at: '2026-12-19T06:00:00.000Z',
        base: built.base,
        features: built.features,
        feature_status: built.features.map((f) => ({ id: f.id, ok: true, ms: 3 })),
        settings: { densityGcm3: 1.24, featureBudgetMs: 60000 },
        report: { extentsMm: { size: built.summary.extentsMm }, volumeMm3: 12000, surfaceAreaMm2: 4000, massG: 14.9, densityGcm3: 1.24, faces: 12, edges: 24, vertices: 16, valid: true, centerOfMassMm: [0, 0, 10] },
        artifacts: {},
      };
      models = [model];
      return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ model, build: { ok: true, revision: 1 } }) });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });

  await page.goto(`${ORIGIN}/api/cad-studio/app`, { waitUntil: 'load' });
  await page.waitForFunction(() => Boolean(window.CadStudioApp && window.CadTemplatesUi));
  return { context, page, errors, createdPayloads };
}

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

test('desktop 1440x900: Part templates sheet validates constraints, refuses impossible spacer bore, and creates an L-Bracket', async () => {
  const { context, page, errors, createdPayloads } = await openCad(browser, { width: 1440, height: 900 }, false);
  try {
    await page.locator('#part-menu').click();
    await page.locator('#open-templates').click();
    await page.locator('#template-sheet[open]').waitFor();
    await page.locator('#template-tabs button[data-template-id="spacer"]').waitFor();

    // Switch to Spacer and trigger impossible wall refusal (OD 20, ID 19 -> 0.5 mm wall < 1.2 mm).
    await page.locator('#template-tabs button[data-template-id="spacer"]').click();
    await page.locator('input[data-tpl-param="innerDiameterMm"]').fill('19');
    await page.locator('#template-preview-btn').click();
    await page.locator('#template-error:not([hidden])').waitFor();
    assert.match(await page.locator('#template-error').textContent(), /innerDiameterMm.*1\.2 mm/);
    assert.equal(createdPayloads.length, 0);

    // Fix bore and verify live valid summary.
    await page.locator('input[data-tpl-param="innerDiameterMm"]').fill('8');
    await page.locator('#template-preview-btn').click();
    await page.locator('#template-summary:not([hidden])').waitFor();
    assert.match(await page.locator('#template-summary').textContent(), /Valid: 20 × 20 × 15 mm/);

    // Switch to L-Bracket, set custom title, create part, and verify opened model.
    await page.locator('#template-tabs button[data-template-id="l-bracket"]').click();
    await page.locator('#template-title-input').fill('Servo Mount L-Bracket');
    await page.locator('#template-create-btn').click();
    await page.locator('#model-panel:not([hidden])').waitFor();
    assert.equal(await page.locator('#template-sheet').evaluate((d) => d.open), false);
    assert.equal(createdPayloads.length, 1);
    assert.equal(createdPayloads[0].templateId, 'l-bracket');
    assert.equal(createdPayloads[0].title, 'Servo Mount L-Bracket');
    assert.equal(await page.locator('#model-heading').textContent(), 'Servo Mount L-Bracket');
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('phone 412x915: Part templates sheet meets >= 44px touch targets, >= 16px inputs, and zero horizontal overflow', async () => {
  const { context, page, errors } = await openCad(browser, { width: 412, height: 915 }, true);
  try {
    await page.evaluate(() => document.getElementById('open-templates').click());
    await page.locator('#template-sheet[open]').waitFor();
    await page.locator('#template-tabs button[data-template-id="enclosure"]').waitFor();
    await page.locator('#template-tabs button[data-template-id="enclosure"]').tap();
    await page.locator('#template-preview-btn').tap();
    await page.locator('#template-summary:not([hidden])').waitFor();

    const metrics = await page.evaluate(() => {
      const sheet = document.getElementById('template-sheet');
      const items = [...sheet.querySelectorAll('button:not([data-cs-close]), input')].map((el) => {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return { tag: el.tagName, id: el.id || el.dataset.templateId || el.dataset.tplParam || '', h: Math.round(r.height), font: parseFloat(cs.fontSize) };
      });
      return { items, scrollW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth };
    });
    assert.ok(metrics.scrollW <= metrics.clientW + 1, `zero phone overflow (${metrics.scrollW} <= ${metrics.clientW})`);
    for (const item of metrics.items) {
      assert.ok(item.h >= 44, `${item.tag}#${item.id} height >= 44px (${item.h})`);
      if (item.tag === 'INPUT') assert.ok(item.font >= 16, `input#${item.id} font >= 16px (${item.font})`);
    }
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});
