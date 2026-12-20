'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createRequire } = require('node:module');

const ROOT = path.resolve(__dirname, '..', '..');
const LORA_DIR = path.resolve(__dirname, '..');
const { registerLoraModelsExportRoutes } = require('../routes/lora-models-export.js');

function loadFromToolchain(pkgs) {
  const dirs = [
    process.env.STORE_CI_TOOLCHAIN,
    path.join(ROOT, 'scripts', 'toolchain'),
    ROOT,
  ].filter(Boolean);
  for (const dir of dirs) {
    const req = createRequire(path.join(dir, 'package.json'));
    for (const pkg of pkgs) {
      try { return req(pkg); } catch { /* try next */ }
    }
  }
  return require(pkgs[0]);
}

const express = loadFromToolchain(['express']);
const { chromium } = loadFromToolchain(['playwright', 'playwright-core']);

const CHARACTERS = [
  {
    subject: 'cyclops',
    display_name: 'Cyclops',
    trigger_word: 'cyclopschar',
    hero_image: 'hero.png',
    ident_prompt: 'A heroic sci-fi visor character',
    storage_key: 'owned-cyclops',
    active_version: 2,
    datasetCount: 14,
    trainingState: 'ready',
    latest_version: 3,
    version_count: 3,
    latest_score: 0.88,
  },
];

const MODELS = [
  { subject: 'cyclops', display_name: 'Cyclops', version: 3, status: 'training', active: false, overall: null, parent_version: 2, network_dim: 16, epochs: 12 },
  { subject: 'cyclops', display_name: 'Cyclops', version: 2, status: 'scored', active: true, overall: 0.88, identity_mean: 0.91, quality_mean: 0.84, min_cell: 0.72, parent_version: 1, network_dim: 16, epochs: 12 },
  { subject: 'cyclops', display_name: 'Cyclops', version: 1, status: 'scored', active: false, overall: 0.74, identity_mean: 0.77, quality_mean: 0.70, min_cell: 0.60, parent_version: null, network_dim: 16, epochs: 10 },
];

function mountSharedUiStubs(app) {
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

function startLoraStudioServer() {
  const app = express();
  app.use(express.json());
  mountSharedUiStubs(app);
  app.get('/api/lora/ui', (_req, res) => res.sendFile(path.join(LORA_DIR, 'tools', 'lora.html')));
  app.get('/api/lora/ui/photo-upload.mjs', (_req, res) => res.type('application/javascript').sendFile(path.join(LORA_DIR, 'tools', 'lora-photo-upload.mjs')));
  app.get('/api/lora/ui/models-export.mjs', (_req, res) => res.type('application/javascript').sendFile(path.join(LORA_DIR, 'tools', 'lora-models-export.mjs')));
  app.get('/api/lora/worker', (_req, res) => res.json({ gpuWorker: true }));
  app.get('/api/lora/characters', (_req, res) => res.json({ characters: CHARACTERS }));
  app.get('/api/lora/characters/:subject/editor', (req, res) => res.json({
    subject: req.params.subject,
    characterId: '11111111-1111-4111-8111-111111111111',
    displayName: 'Cyclops',
    revision: 0,
    canConfigure: true,
    canExecute: true,
  }));
  app.get('/api/lora/dataset', (_req, res) => res.json({ images: [] }));
  app.get('/api/lora/models', (_req, res) => res.json({ subject: 'cyclops', models: MODELS }));

  const exportRouter = express.Router();
  registerLoraModelsExportRoutes(exportRouter, {
    callerSub: () => 'owner-browser',
    listOwnerModels: async (_sub, subject) => {
      const list = subject ? MODELS.filter((m) => m.subject === subject) : MODELS;
      return subject && !list.length ? null : { subject: subject || null, models: list };
    },
    logger: { error: () => {} },
  });
  app.use('/api/lora', exportRouter);

  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

async function exerciseExportViewport(browser, baseUrl, viewport, isMobile, label) {
  const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
  page.on('pageerror', (err) => errors.push(String(err)));

  await page.goto(`${baseUrl}/api/lora/ui`, { waitUntil: 'networkidle' });
  const charBtn = isMobile
    ? page.locator('#phoneChars [data-home-index="0"]')
    : page.locator('#chars [data-char-index="0"]');
  await charBtn.waitFor();
  await charBtn.click();
  await page.locator('[data-step="train"]').click();
  await page.locator('#loraModelsExportBar').waitFor();

  assert.match(await page.locator('#loraModelsSummary').textContent(), /3 versions · 2 scored · best v2 \(0\.88\) · active v2/);
  assert.equal(await page.locator('#vers .ver:visible').count(), 3);

  await page.selectOption('#loraModelStatusFilter', 'scored');
  assert.equal(await page.locator('#vers .ver:visible').count(), 2);
  const scoredHref = await page.locator('#loraExportModelsCsv').getAttribute('href');
  assert.equal(scoredHref, '/api/lora/models/export.csv?subject=cyclops&status=scored');

  await page.check('#loraModelActiveOnly');
  assert.equal(await page.locator('#vers .ver:visible').count(), 1);
  const activeHref = await page.locator('#loraExportModelsCsv').getAttribute('href');
  assert.equal(activeHref, '/api/lora/models/export.csv?subject=cyclops&status=scored&activeOnly=true');

  const csvResp = await page.request.get(`${baseUrl}${activeHref}`);
  assert.equal(csvResp.status(), 200);
  assert.equal(csvResp.headers()['content-disposition'], 'attachment; filename="lora-models-cyclops.csv"');
  const csvBody = await csvResp.text();
  assert.equal(csvBody.trim().split('\r\n').length, 2);
  assert.match(csvBody, /cyclops,Cyclops,2,scored,true,0\.88/);

  const metrics = await page.evaluate((checkTouch) => {
    const overflow = document.documentElement.scrollWidth - window.innerWidth;
    const bar = document.getElementById('loraModelsExportBar');
    const items = Array.from(bar.querySelectorAll('select, label, a'));
    const tooSmall = checkTouch
      ? items.filter((el) => el.getBoundingClientRect().height < 43.5).map((el) => el.id || el.textContent?.trim())
      : [];
    return { overflow, tooSmall };
  }, isMobile);
  assert.ok(metrics.overflow <= 1, `${label}: horizontal overflow ${metrics.overflow}px`);
  assert.deepEqual(metrics.tooSmall, [], `${label}: mobile export controls below 44px`);
  assert.deepEqual(errors, [], `${label}: unexpected console/page errors`);
  await context.close();
}

test('LoRA Step 3 versions filter, summary, and native CSV export work at 1440x900 and 412x915', async () => {
  const { server, baseUrl } = await startLoraStudioServer();
  const browser = await chromium.launch({ headless: true });
  try {
    await exerciseExportViewport(browser, baseUrl, { width: 1440, height: 900 }, false, 'desktop');
    await exerciseExportViewport(browser, baseUrl, { width: 412, height: 915 }, true, 'phone');
  } finally {
    await browser.close();
    await new Promise((r) => server.close(r));
  }
});
