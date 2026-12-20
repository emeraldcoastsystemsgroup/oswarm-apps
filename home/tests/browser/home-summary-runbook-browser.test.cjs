'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const PKG = path.resolve(__dirname, '../..');
const rawTc = process.env.STORE_CI_TOOLCHAIN || path.resolve(PKG, '../scripts/toolchain/node_modules');
const TOOLCHAIN = fs.existsSync(path.join(rawTc, 'node_modules', 'express')) ? path.join(rawTc, 'node_modules') : rawTc;
const express = require(path.join(TOOLCHAIN, 'express'));
const { chromium } = require(path.join(TOOLCHAIN, 'playwright'));

function loadHomeModules(dataDir) {
  const prevPkg = process.env.OSHAL_PACKAGE_DATA_DIR;
  const prevHome = process.env.OSHAL_HOME_DATA_DIR;
  process.env.OSHAL_PACKAGE_DATA_DIR = dataDir;
  process.env.OSHAL_HOME_DATA_DIR = dataDir;
  const stubs = {
    express,
    '@/shared/logger': { createChildLogger: () => ({ info() {}, warn() {}, error() {}, debug() {} }) },
    '@/features/agent-management': { BotNodeClient: class {}, createRegistryEndpointResolver: () => ({}) },
    '@/app/routes/connectors-routes': { getValidAccessToken: async () => null },
    '@/app/home-schedule-dispatch': { getHomeScheduleService: () => null },
    '@/shared/utils/sun-times': { nextSunEvent: () => null },
    '@/app/routes/inline-bot-execution': { executeBotOrInline: async () => ({ response: '' }) },
    '@/shared/security/explicit-write-confirmation': {
      hasExplicitWriteConfirmation: (b) => b?.confirm === true,
      confirmationRequiredPayload: (code) => ({ error: 'confirmation_required', code }),
    },
  };
  const orig = Module._load;
  Module._load = function patched(req, ...rest) {
    if (Object.prototype.hasOwnProperty.call(stubs, req)) return stubs[req];
    return orig.call(this, req, ...rest);
  };
  try {
    const names = ['home-local-swarm.js', 'home-lan-devices.js', 'home-operations-guide.js', 'home-inventory-export.js', 'home-routes.js'];
    const loaded = {};
    for (const name of names) {
      const modPath = path.join(PKG, 'routes', name);
      delete require.cache[require.resolve(modPath)];
      loaded[name] = require(modPath);
    }
    return {
      loaded,
      restore() {
        if (prevPkg === undefined) delete process.env.OSHAL_PACKAGE_DATA_DIR;
        else process.env.OSHAL_PACKAGE_DATA_DIR = prevPkg;
        if (prevHome === undefined) delete process.env.OSHAL_HOME_DATA_DIR;
        else process.env.OSHAL_HOME_DATA_DIR = prevHome;
      },
    };
  } finally { Module._load = orig; }
}

async function startHomeBrowserServer(tmp) {
  const { loaded, restore } = loadHomeModules(tmp);
  const aliceDir = path.join(tmp, 'alice');
  fs.mkdirSync(aliceDir, { recursive: true });
  fs.writeFileSync(path.join(aliceDir, 'devices.json'), JSON.stringify({
    generatedAt: '2026-12-19T18:00:00Z',
    hubs: ['smartthings'],
    devices: [
      { key: 'den-lamp', name: 'Den Lamp', room: 'Den', switch: 'on', level: 55, capabilities: ['switch', 'switchLevel'], sources: [{ hub: 'smartthings' }] },
      { key: 'porch', name: 'Porch Light', room: 'Exterior', capabilities: ['switch'], sources: [{ hub: 'smartthings' }] },
      { key: 'thermostat', name: 'Kitchen Thermostat', room: 'Kitchen', temperatureF: 70, capabilities: ['thermostat'], sources: [{ hub: 'smartthings' }] },
    ],
  }));
  fs.writeFileSync(path.join(aliceDir, 'scenes.json'), JSON.stringify({ scenes: [] }));
  loaded['home-lan-devices.js'].writeLan('alice', { tvs: [{ id: 'tv-a', name: 'Den Roku', kind: 'roku', room: 'Den', controllable: true }] });
  loaded['home-operations-guide.js'].updateOperationsGuideEntry('alice', {
    id: 'note-xss', title: 'Alert<img src=x onerror="window.__homeRunbookXss=1">', device: 'Den Lamp', content: 'Check dimmer load before replacing bulb.',
  });
  loaded['home-operations-guide.js'].updateOperationsGuideEntry('alice', {
    id: 'note-hdmi', title: 'Den Roku input', device: 'Den Roku', content: 'Plugged into HDMI 2.',
  });

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.oidc = { isAuthenticated: () => true, user: { sub: 'alice' } };
    next();
  });
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  app.get('/shared/ui/css/surface-themes.css', (_req, res) => res.type('css').send(''));
  app.get('/shared/ui/css/surface-glass.css', (_req, res) => res.type('css').send(''));
  app.get('/shared/ui/css/app-view.css', (_req, res) => res.type('css').send(''));
  app.get('/shared/ui/js/surface-theme.js', (_req, res) => res.type('js').send(''));
  app.get('/shared/ui/js/app-view.js', (_req, res) => res.type('js').send(''));
  app.get('/cockpit/js/app-workflows.js', (_req, res) => res.type('js').send('export async function mountConnectedActions(){return false;}'));
  app.get('/api/swarm/apps', (_req, res) => res.json({ apps: [{ name: 'home', authorized: true }] }));
  app.get('/api/computers', (_req, res) => res.json({ computers: [] }));
  app.get('/api/home/schedules', (_req, res) => res.json({ schedules: [] }));
  app.use('/api/home', loaded['home-routes.js'].createHomeRoutes({ appPackageDir: PKG }));

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    base: `http://127.0.0.1:${server.address().port}`,
    close: async () => { await new Promise((resolve) => server.close(resolve)); restore(); },
  };
}

async function verifyOverview(page, srv, viewport) {
  await page.goto(`${srv.base}/api/home/ui`, { waitUntil: 'networkidle' });
  await page.waitForSelector('#homeSummaryStrip:not([hidden])');
  const stripText = await page.locator('#homeSummaryStrip').textContent();
  assert.match(stripText, /3 devices|4 devices/);
  assert.match(stripText, /1 on/);
  assert.match(stripText, /3 rooms/);

  await page.selectOption('#homeRoomFilter', 'Den');
  const denStrip = await page.locator('#homeSummaryStrip').textContent();
  assert.match(denStrip, /1 on/);
  assert.match(denStrip, /1 room/);

  const overviewMdBox = await page.locator('#homeExportRunbook').boundingBox();
  assert.ok(overviewMdBox && overviewMdBox.width >= 44 && overviewMdBox.height >= 44, `overview runbook link too small: ${JSON.stringify(overviewMdBox)}`);
  const mdHref = await page.locator('#homeExportRunbook').getAttribute('href');
  const mdRes = await fetch(`${srv.base}${mdHref}`);
  assert.equal(mdRes.status, 200);
  assert.equal(mdRes.headers.get('content-disposition'), 'attachment; filename="smart-home-runbook.md"');
  assert.match(await mdRes.text(), /### Den Roku input/);

  const ovHome = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(ovHome <= 1, `overview horizontal overflow ${ovHome}px at ${viewport.width}x${viewport.height}`);
}

async function verifyHelpRunbook(page, viewport, dialogs) {
  await page.click('[data-open="help"]');
  await page.waitForSelector('#page-help:not([hidden])');
  await page.waitForSelector('#runbookSearch');
  assert.equal(await page.evaluate(() => Boolean(window.__homeRunbookXss)), false);

  await page.fill('#runbookSearch', 'HDMI');
  assert.equal(await page.locator('#runbookEntries .runbook-entry').count(), 1);
  assert.equal(await page.locator('#runbookExportMd').getAttribute('href'), '/api/home/export/runbook.md?q=HDMI');

  for (const sel of ['#runbookSearch', '#runbookExportMd', '[data-runbook-remove="note-hdmi"]']) {
    const box = await page.locator(sel).boundingBox();
    assert.ok(box && box.width >= 44 && box.height >= 44, `${sel} target too small: ${JSON.stringify(box)}`);
  }

  await page.click('[data-runbook-remove="note-hdmi"]');
  await page.click('[data-runbook-cancel="note-hdmi"]');
  assert.equal(await page.locator('[data-entry-id="note-hdmi"]').count(), 1);

  await page.click('[data-runbook-remove="note-hdmi"]');
  await page.click('[data-runbook-confirm="note-hdmi"]');
  await page.waitForFunction(() => !document.querySelector('[data-entry-id="note-hdmi"]'));
  assert.equal(dialogs.length, 0, 'in-page confirm must never open window.confirm');

  const ovHelp = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(ovHelp <= 1, `help horizontal overflow ${ovHelp}px at ${viewport.width}x${viewport.height}`);
}

async function verifyViewport(browser, srv, viewport) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  const pageErrors = [], consoleErrors = [], failed404 = [], dialogs = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('response', (r) => { if (r.status() === 404) failed404.push(r.url()); });
  page.on('dialog', (d) => { dialogs.push(d.message()); d.dismiss(); });

  await verifyOverview(page, srv, viewport);
  await verifyHelpRunbook(page, viewport, dialogs);
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(consoleErrors, []);
  assert.deepEqual(failed404, []);
  await ctx.close();
}

for (const viewport of [{ width: 1440, height: 900 }, { width: 412, height: 915 }]) {
  test(`${viewport.width}x${viewport.height}: summary strip, runbook Markdown export, search, and in-page confirmed removal`, async (t) => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'home-runbook-e2e-'));
    const srv = await startHomeBrowserServer(tmp);
    const browser = await chromium.launch({ headless: true });
    t.after(async () => {
      await browser.close();
      await srv.close();
      fs.rmSync(tmp, { recursive: true, force: true });
    });
    await verifyViewport(browser, srv, viewport);
  });
}
