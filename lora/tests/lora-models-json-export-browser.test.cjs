'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const ROOT = path.resolve(__dirname, '..', '..');
const LORA_DIR = path.resolve(__dirname, '..');
const mod = require('../routes/lora-models-export.js');

function loadFromToolchain(pkgs) {
  const dirs = [process.env.STORE_CI_TOOLCHAIN, path.join(ROOT, 'scripts', 'toolchain'), ROOT].filter(Boolean);
  for (const dir of dirs) {
    const req = createRequire(path.join(dir, 'package.json'));
    for (const pkg of pkgs) {
      try { return req(pkg); } catch { /* try next */ }
    }
  }
  return require(pkgs[0]);
}

const express = loadFromToolchain(['express']);
const yaml = loadFromToolchain(['js-yaml']);
const { chromium } = loadFromToolchain(['playwright', 'playwright-core']);

const SYNTH_HF = 'hf_' + 'replaceWithFixtureVal123';
const CHARACTERS = [
  {
    subject: 'cyclops', display_name: 'Cyclops', trigger_word: 'cyclopschar',
    hero_image: 'hero.png', ident_prompt: 'A heroic visor character', storage_key: 'owned-secret-key',
    active_version: 2, datasetCount: 14, trainingState: 'ready', latest_version: 3, version_count: 3, latest_score: 0.88,
  },
];
const MODELS = [
  { subject: 'cyclops', display_name: `Cyclops ${SYNTH_HF}`, version: 3, status: 'training', active: false, overall: null, owner_sub: 'owner-secret', storage_key: 'key-secret', callback_token: 'cb-secret', parent_version: 2, network_dim: 16, epochs: 12 },
  { subject: 'cyclops', display_name: 'Cyclops Bearer tok999', version: 2, status: 'scored', active: true, overall: 0.88, identity_mean: 0.91, quality_mean: 0.84, min_cell: 0.72, parent_version: 1, network_dim: 16, epochs: 12 },
  { subject: 'cyclops', display_name: 'Cyclops v1', version: 1, status: 'failed', active: false, overall: null, parent_version: null, network_dim: 16, epochs: 10 },
];

test('lora-models-export JSON unit: strict query allowlist, secret scrubbing, and owner/credential stripping', () => {
  assert.equal(mod.parseStrictModelExportFilters({ owner: 'bob' }).ok, false);
  assert.equal(mod.parseStrictModelExportFilters({ status: ['scored', 'failed'] }).ok, false);
  assert.equal(mod.parseStrictModelExportFilters({ subject: 'cyclops', status: 'scored', activeOnly: 'true' }).ok, true);

  const scrubbed = mod.scrubLoraText(`Run ${SYNTH_HF} Bearer tok999 callback_token=abc123 psk=mesh99`);
  assert.equal(scrubbed.includes(SYNTH_HF), false);
  assert.equal(scrubbed.includes('tok999'), false);
  assert.equal(scrubbed.includes('abc123'), false);
  assert.equal(scrubbed.includes('mesh99'), false);

  const json = mod.buildLoraModelsJsonExport(MODELS, { subject: 'cyclops', status: '', activeOnly: false, minScore: null }, 'cyclops', '2026-12-19T19:45:00Z');
  const wire = JSON.stringify(json);
  assert.equal(wire.includes('owner-secret'), false);
  assert.equal(wire.includes('key-secret'), false);
  assert.equal(wire.includes('cb-secret'), false);
  assert.equal(wire.includes(SYNTH_HF), false);
  assert.equal(wire.includes('tok999'), false);
  assert.equal(json.summary.total, 3);
  assert.equal(json.summary.bestVersion.version, 2);
});

test('lora/authorization.yaml binds GET and HEAD /models/export.json under lora.read within <= 256 cap', () => {
  const catalog = yaml.load(fs.readFileSync(path.join(LORA_DIR, 'authorization.yaml'), 'utf8'));
  const http = catalog.bindings.http;
  assert.ok(http.length <= 256, `HTTP bindings ${http.length} exceed 256 cap`);
  const find = (method, p) => http.find((b) => b.method === method && b.path === p);
  assert.deepEqual(find('GET', '/models/export.json')?.allOf, ['lora.read']);
  assert.deepEqual(find('HEAD', '/models/export.json')?.allOf, ['lora.read']);
});

function mountSharedUiStubs(app) {
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  app.get('/shared/ui/css/:file', (_req, res) => res.type('text/css').send(''));
  app.get('/shared/ui/js/surface-theme.js', (_req, res) => res.type('application/javascript').send(''));
  app.get('/shared/ui/js/app-view.js', (_req, res) => res.type('application/javascript').send('window.AppView={boot(){},active(){return false;}};'));
  app.get('/api/artifacts/send-to.js', (_req, res) => res.type('application/javascript').send(''));
  app.get('/shared/ui/js/editor-foundation.js', (_req, res) => res.type('application/javascript').send(
    'export function createEditorFoundation(){return{refresh(){},showPanel(){},destroy(){},hasPending(){return false;},discardPending(){}};}\n',
  ));
  app.get('/shared/ui/js/editor-assistant.js', (_req, res) => res.type('application/javascript').send(
    'export async function createRegisteredEditorAssistant(){return{element:document.createElement("div"),refresh(){},destroy(){}};}\n',
  ));
  app.get('/shared/ui/js/document-handoff.js', (_req, res) => res.type('application/javascript').send(
    'export function registerDocumentSession(){}\n',
  ));
}

function startLoraServer() {
  const app = express();
  mountSharedUiStubs(app);
  app.get('/api/lora/ui', (_req, res) => res.sendFile(path.join(LORA_DIR, 'tools', 'lora.html')));
  app.get('/api/lora/ui/photo-upload.mjs', (_req, res) => res.type('application/javascript').sendFile(path.join(LORA_DIR, 'tools', 'lora-photo-upload.mjs')));
  app.get('/api/lora/ui/models-export.mjs', (_req, res) => res.type('application/javascript').sendFile(path.join(LORA_DIR, 'tools', 'lora-models-export.mjs')));
  app.get('/api/lora/worker', (_req, res) => res.json({ gpuWorker: true }));
  app.get('/api/lora/characters', (_req, res) => res.json({ characters: CHARACTERS }));
  app.get('/api/lora/characters/:subject/editor', (req, res) => res.json({
    subject: req.params.subject, characterId: '11111111-1111-4111-8111-111111111111',
    displayName: 'Cyclops', revision: 0, canConfigure: true, canExecute: true,
  }));
  app.get('/api/lora/dataset', (_req, res) => res.json({ images: [] }));
  app.get('/api/lora/models', (_req, res) => res.json({ subject: 'cyclops', models: MODELS }));

  const exportRouter = express.Router();
  mod.registerLoraModelsExportRoutes(exportRouter, {
    callerSub: (req) => (req.header('x-test-sub') === 'none' ? null : (req.header('x-test-sub') || 'owner-a')),
    listOwnerModels: async (ownerSub, subject) => {
      if (ownerSub !== 'owner-a') return subject ? null : { subject: null, models: [] };
      const list = subject ? MODELS.filter((m) => m.subject === subject) : MODELS;
      return subject && !list.length ? null : { subject: subject || null, models: list };
    },
    logger: { error: () => {} },
  });
  app.use('/api/lora', exportRouter);

  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      resolve({ server, baseUrl: `http://127.0.0.1:${server.address().port}` });
    });
  });
}

test('compiled GET and HEAD /models/export.json enforce auth, override guards, owner scoping, and redaction', async () => {
  const { server, baseUrl } = await startLoraServer();
  try {
    assert.equal((await fetch(`${baseUrl}/api/lora/models/export.json`, { headers: { 'x-test-sub': 'none' } })).status, 401);
    assert.equal((await fetch(`${baseUrl}/api/lora/models/export.json`, { headers: { 'x-oshal-owner': 'owner-b' } })).status, 400);
    assert.equal((await fetch(`${baseUrl}/api/lora/models/export.json?owner=owner-b`)).status, 400);
    assert.equal((await fetch(`${baseUrl}/api/lora/models/export.json?subject=cyclops`, { headers: { 'x-test-sub': 'owner-b' } })).status, 404);

    const headRes = await fetch(`${baseUrl}/api/lora/models/export.json?subject=cyclops&status=scored`, { method: 'HEAD' });
    assert.equal(headRes.status, 200);
    assert.equal(headRes.headers.get('content-disposition'), 'attachment; filename="lora-models-cyclops.json"');
    assert.equal(headRes.headers.get('cache-control'), 'private, no-store');
    assert.equal(headRes.headers.get('x-content-type-options'), 'nosniff');

    const jsonRes = await fetch(`${baseUrl}/api/lora/models/export.json?subject=cyclops`);
    const body = await jsonRes.json();
    assert.equal(body.summary.total, 3);
    assert.equal(JSON.stringify(body).includes(SYNTH_HF), false);
    assert.equal(JSON.stringify(body).includes('owner-secret'), false);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

async function verifyLoraViewport(browser, baseUrl, viewport, isMobile, label) {
  const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));

  await page.goto(`${baseUrl}/api/lora/ui`, { waitUntil: 'networkidle' });
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('skip-link')), true, `${label}: skip-link focus`);

  const charBtn = isMobile ? page.locator('#phoneChars [data-home-index="0"]') : page.locator('#chars [data-char-index="0"]');
  await charBtn.waitFor();
  await charBtn.click();
  await page.locator('[data-step="train"]').click();
  await page.locator('#loraModelStatusChips button').first().waitFor();

  await page.click('#loraModelStatusChips button[data-lora-status="scored"]');
  assert.equal(await page.locator('#loraModelStatusFilter').inputValue(), 'scored');
  assert.equal(await page.locator('#vers .ver:visible').count(), 1);
  const href = await page.locator('#loraExportModelsJson').getAttribute('href');
  assert.equal(href, '/api/lora/models/export.json?subject=cyclops&status=scored');

  const dl = await page.request.get(`${baseUrl}${href}`);
  assert.equal(dl.status(), 200);
  assert.equal(dl.headers()['content-disposition'], 'attachment; filename="lora-models-cyclops.json"');
  const parsed = await dl.json();
  assert.equal(parsed.models.length, 1);
  assert.equal(parsed.models[0].version, 2);

  const metrics = await page.evaluate((checkTouch) => {
    const overflow = document.documentElement.scrollWidth - window.innerWidth;
    const bar = document.getElementById('loraModelsExportBar');
    const items = Array.from(bar.querySelectorAll('select, label, a, button'));
    const tooSmall = checkTouch
      ? items.filter((n) => n.getBoundingClientRect().height < 43.5).map((n) => n.id || n.textContent?.trim())
      : [];
    return { overflow, tooSmall };
  }, isMobile);
  assert.ok(metrics.overflow <= 1, `${label}: overflow ${metrics.overflow}px`);
  assert.deepEqual(metrics.tooSmall, [], `${label}: mobile controls below 44px`);
  assert.deepEqual(errors, [], `${label}: unexpected browser errors`);
  await context.close();
}

test('LoRA status chips, Export JSON, and skip-link pass at 1440x900 and 412x915', async () => {
  const { server, baseUrl } = await startLoraServer();
  const browser = await chromium.launch({ headless: true });
  try {
    await verifyLoraViewport(browser, baseUrl, { width: 1440, height: 900 }, false, 'desktop');
    await verifyLoraViewport(browser, baseUrl, { width: 412, height: 915 }, true, 'phone');
  } finally {
    await browser.close();
    await new Promise((r) => server.close(r));
  }
});
