'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createRequire } = require('node:module');

const ROOT = path.resolve(__dirname, '..', '..');
const TOOLS_DIR = path.resolve(__dirname, '..', 'tools');
const { registerPumpkinResponsesExportRoutes } = require('../routes/pumpkin-responses-export.js');
const { BUILTIN_PRESETS } = require('../routes/pumpkin-engine-presets.js');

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

const RESPONSES = [
  {
    id: 'r-1',
    say: 'Welcome to the haunted porch!',
    expression: 'spooky',
    intensity: 0.9,
    source: 'autonomous',
    pinned: true,
    playCount: 4,
    createdAt: '2026-10-31T18:00:00Z',
    updatedAt: '2026-10-31T19:00:00Z',
  },
  {
    id: 'r-2',
    say: 'Happy Halloween, friends!',
    expression: 'happy',
    intensity: 0.7,
    source: 'mimic',
    pinned: false,
    playCount: 1,
    createdAt: '2026-10-31T17:00:00Z',
    updatedAt: '2026-10-31T17:30:00Z',
  },
];

function startPumpkinServer() {
  const app = express();
  app.use(express.json());
  app.get('/shared/ui/css/:file', (_req, res) => res.type('text/css').send(''));
  app.get('/shared/ui/js/surface-theme.js', (_req, res) => res.type('application/javascript').send(''));
  app.get('/shared/ui/js/app-view.js', (_req, res) => res.type('application/javascript').send('window.AppView={boot(){},active(){return false;}};'));
  app.get('/api/pumpkin/app', (_req, res) => res.sendFile(path.join(TOOLS_DIR, 'pumpkin-app.html')));
  app.get('/api/pumpkin/assets/pumpkin-face.js', (_req, res) => res.sendFile(path.join(TOOLS_DIR, 'pumpkin-face.js')));
  app.get('/api/pumpkin/assets/pumpkin-audio.js', (_req, res) => res.sendFile(path.join(TOOLS_DIR, 'pumpkin-audio.js')));
  app.get('/api/auth/user', (_req, res) => res.json({ guestMode: false, user: { sub: 'host-browser', is_guest: false } }));
  app.get('/api/pumpkin/presets', (_req, res) => res.json({ presets: BUILTIN_PRESETS }));
  app.get('/api/pumpkin/settings', (_req, res) => res.json({ activePreset: 'inflatable', mode: 'mimic', roomLabel: 'porch' }));
  app.get('/api/pumpkin/links', (_req, res) => res.json({ projectorUrl: 'http://127.0.0.1/p', remoteUrl: 'http://127.0.0.1/r', projectorShort: '/p' }));
  app.get('/api/pumpkin/qr', (_req, res) => res.status(204).end());
  app.get('/api/pumpkin/rooms', (_req, res) => res.json({ rooms: [] }));
  app.get('/api/pumpkin/responses', (_req, res) => res.json({ responses: RESPONSES }));

  const exportRouter = express.Router();
  registerPumpkinResponsesExportRoutes(exportRouter, {
    withSub: (fn) => async (req, res) => fn(req, res, 'host-browser'),
    listOwnerResponses: async () => RESPONSES,
    resolveToolFile: (name) => path.join(TOOLS_DIR, name),
  });
  app.use('/api/pumpkin', exportRouter);

  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

async function assertBarA11y(page, isMobile, label) {
  const metrics = await page.evaluate((checkTouch) => {
    const skip = document.querySelector('.pk-skip-link');
    const main = document.getElementById('pumpkin-main');
    const chips = Array.from(document.querySelectorAll('#pumpkinSavedChips .pk-exp-chip')).map((el) => el.textContent.trim());
    const overflow = document.documentElement.scrollWidth - window.innerWidth;
    const bar = document.getElementById('pumpkinSavedExportBar');
    const items = Array.from(bar.querySelectorAll('input[type="search"], select, label, a, button'));
    const tooSmall = checkTouch
      ? items.filter((el) => el.getBoundingClientRect().height < 43.5).map((el) => el.id || el.textContent?.trim())
      : [];
    const zoomRisk = checkTouch
      ? Array.from(bar.querySelectorAll('input[type="search"], select')).filter((el) => parseFloat(getComputedStyle(el).fontSize) < 16).map((el) => el.id)
      : [];
    return {
      skipHref: skip ? skip.getAttribute('href') : null,
      skipW: skip ? Math.round(skip.getBoundingClientRect().width) : -1,
      mainTabindex: main ? main.getAttribute('tabindex') : null,
      chips,
      overflow,
      tooSmall,
      zoomRisk,
    };
  }, isMobile);
  assert.equal(metrics.skipHref, '#pumpkin-main', `${label}: skip link targets #pumpkin-main`);
  assert.ok(metrics.skipW <= 1, `${label}: skip link collapsed before focus (${metrics.skipW})`);
  assert.equal(metrics.mainTabindex, '-1', `${label}: #pumpkin-main focusable`);
  assert.equal(metrics.chips.length, 4, `${label}: 4 summary chips (${JSON.stringify(metrics.chips)})`);
  assert.ok(metrics.overflow <= 1, `${label}: horizontal overflow ${metrics.overflow}px`);
  assert.deepEqual(metrics.tooSmall, [], `${label}: phone export controls below 44px`);
  assert.deepEqual(metrics.zoomRisk, [], `${label}: phone inputs/selects below 16px`);
}

async function runViewport(browser, baseUrl, viewport, isMobile, label) {
  const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
  page.on('pageerror', (err) => errors.push(String(err)));

  await page.goto(`${baseUrl}/api/pumpkin/app`, { waitUntil: 'networkidle' });
  await page.locator('#pumpkinSavedExportBar').waitFor();

  assert.match(await page.locator('#pumpkinSavedSummary').textContent(), /2 lines shown · 1 pinned · 5 plays/);
  assert.equal(await page.locator('#savedList .savedRow:visible').count(), 2);
  assert.equal(await page.locator('#pumpkinSavedClear').isDisabled(), true);

  await page.selectOption('#pumpkinSavedSort', 'say_asc');
  const firstSortedId = await page.locator('#savedList .savedRow').first().getAttribute('data-response-id');
  assert.equal(firstSortedId, 'r-2', `${label}: say_asc puts "Happy Halloween" before "Welcome"`);
  assert.equal(await page.locator('#pumpkinExportSavedJson').getAttribute('href'), '/api/pumpkin/responses/export.json?sort=say_asc');

  await page.selectOption('#pumpkinSavedSourceFilter', 'autonomous');
  assert.equal(await page.locator('#savedList .savedRow:visible').count(), 1);
  await page.check('#pumpkinSavedPinnedOnly');
  await page.fill('#pumpkinSavedSearch', 'haunted');
  const csvHref = await page.locator('#pumpkinExportSavedCsv').getAttribute('href');
  const jsonHref = await page.locator('#pumpkinExportSavedJson').getAttribute('href');
  assert.equal(csvHref, '/api/pumpkin/responses/export.csv?source=autonomous&pinned=true&q=haunted&sort=say_asc');
  assert.equal(jsonHref, '/api/pumpkin/responses/export.json?source=autonomous&pinned=true&q=haunted&sort=say_asc');

  const csvResp = await page.request.get(`${baseUrl}${csvHref}`);
  assert.equal(csvResp.status(), 200);
  assert.equal(csvResp.headers()['content-disposition'], 'attachment; filename="pumpkin-responses.csv"');
  assert.match(await csvResp.text(), /r-1,Welcome to the haunted porch!,spooky,0\.9,autonomous,true,4,/);

  const jsonResp = await page.request.get(`${baseUrl}${jsonHref}`);
  assert.equal(jsonResp.status(), 200);
  assert.equal(jsonResp.headers()['content-disposition'], 'attachment; filename="pumpkin-responses.json"');
  const jsonData = await jsonResp.json();
  assert.equal(jsonData.matched, 1);
  assert.equal(jsonData.responses[0].id, 'r-1');

  await assertBarA11y(page, isMobile, label);
  await page.locator('#pumpkinSavedSearch').press('Escape');
  assert.equal(await page.locator('#pumpkinSavedSearch').inputValue(), '', `${label}: Escape clears search`);
  await page.click('#pumpkinSavedClear');
  assert.equal(await page.locator('#savedList .savedRow:visible').count(), 2, `${label}: Clear restores all rows`);
  assert.equal(await page.locator('#pumpkinSavedClear').isDisabled(), true, `${label}: Clear disables after reset`);
  assert.deepEqual(errors, [], `${label}: unexpected console/page errors`);
  await context.close();
}

test('Pumpkin Control Saved lines filter, summary, and native CSV export work at 1440x900 and 412x915', async () => {
  const { server, baseUrl } = await startPumpkinServer();
  const browser = await chromium.launch({ headless: true });
  try {
    await runViewport(browser, baseUrl, { width: 1440, height: 900 }, false, 'desktop');
    await runViewport(browser, baseUrl, { width: 412, height: 915 }, true, 'phone');
  } finally {
    await browser.close();
    await new Promise((r) => server.close(r));
  }
});
