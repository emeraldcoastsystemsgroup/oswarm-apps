'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const PKG = path.resolve(__dirname, '..');
const TOOLS = path.join(PKG, 'tools');
const TOOLCHAIN = process.env.STORE_CI_TOOLCHAIN || path.join(PKG, '..', 'scripts', 'toolchain', 'node_modules');
const express = require(path.join(TOOLCHAIN, 'express'));
const { chromium } = require(path.join(TOOLCHAIN, 'playwright'));

function startFixture() {
  const app = express();
  const hostHtml = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
    <style>html[data-ef-concierge] #jarvisOrbFab{display:none!important}#jarvisOrbFab{position:fixed;right:12px;bottom:12px;width:48px;height:48px}iframe{border:0;width:100vw;height:100vh;display:block}</style></head>
    <body style="margin:0"><iframe id="appFrame" src="/api/phone-control/ui"></iframe><button id="jarvisOrbFab" type="button">Jarvis</button></body></html>`;
  app.get('/host', (_req, res) => res.type('html').send(hostHtml));
  app.get('/blank', (_req, res) => res.type('html').send('<!doctype html><p>away</p>'));
  app.get('/api/phone-control/ui', (_req, res) => res.sendFile(path.join(TOOLS, 'phone-control.html')));
  app.get('/api/phone-control/ui/:file', (req, res) => {
    const file = path.basename(req.params.file);
    const full = path.join(TOOLS, file);
    if (!fs.existsSync(full)) return res.status(404).end();
    if (file.endsWith('.mjs') || file.endsWith('.js')) res.type('application/javascript');
    return res.sendFile(full);
  });
  app.get('/api/phone-control/devices', (_req, res) => res.json({ devices: [] }));
  app.get('/api/phone-control/reports', (_req, res) => res.json({ reports: [] }));
  app.get('/api/computers', (_req, res) => res.json({ computers: [] }));
  app.get('/ui/kernel/table.js', (_req, res) => res.type('application/javascript').send(''));
  app.get(/^\/shared\/.*\.css$/, (_req, res) => res.type('css').send(''));
  app.get('/shared/ui/js/jarvis-chat-frame.js', (_req, res) => res.type('application/javascript').send('export function mountJarvisChat(){return {focus(){},destroy(){}};}'));
  app.get('/shared/ui/js/surface-bridge-client.js', (_req, res) => res.type('application/javascript').send('export function createSurfaceBridgeClient(){return {attach(){},emitContext(){}};}'));
  app.get(/^\/shared\/.*\.js$/, (_req, res) => res.type('application/javascript').send(''));
  app.use('/api', (_req, res) => res.json({}));
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => resolve({
      origin: `http://127.0.0.1:${server.address().port}`,
      close: () => new Promise((done) => { server.closeAllConnections(); server.close(done); }),
    }));
  });
}

let fixture, browser;
test.before(async () => { fixture = await startFixture(); browser = await chromium.launch({ headless: true }); });
test.after(async () => { await browser?.close(); await fixture?.close(); });

for (const [width, height] of [[412, 915], [1440, 900]]) {
  test(`${width}x${height}: Phone Control syncs host data-ef-concierge for Connection Concierge and restores on close and pagehide`, { timeout: 60000 }, async () => {
    const phone = width <= 640;
    const context = await browser.newContext({ viewport: { width, height }, isMobile: phone, hasTouch: phone });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    try {
      await page.goto(`${fixture.origin}/host`, { waitUntil: 'load' });
      const frame = page.frameLocator('#appFrame');
      await frame.locator('#addDeviceBtn').waitFor({ state: 'visible', timeout: 10000 });
      assert.equal(await page.evaluate(() => document.documentElement.getAttribute('data-ef-concierge')), null, 'Home keeps host orb visible');
      await frame.locator('#addDeviceBtn').click();
      await frame.locator('#connectConciergeCard').waitFor({ state: 'visible', timeout: 10000 });
      await frame.locator('#connectConciergeCard').click();
      await page.waitForFunction(() => document.documentElement.getAttribute('data-ef-concierge') === 'open', null, { timeout: 5000 });
      assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('jarvisOrbFab')).display), 'none', 'host orb hides while Connection Concierge is open');
      await frame.locator('#connectCloseBtn').click();
      await page.waitForFunction(() => !document.documentElement.hasAttribute('data-ef-concierge'), null, { timeout: 5000 });
      await frame.locator('#addDeviceBtn').click();
      await frame.locator('#connectConciergeCard').click();
      await page.waitForFunction(() => document.documentElement.getAttribute('data-ef-concierge') === 'open', null, { timeout: 5000 });
      await page.evaluate(() => { document.getElementById('appFrame').src = '/blank'; });
      await page.waitForFunction(() => !document.documentElement.hasAttribute('data-ef-concierge'), null, { timeout: 5000 });
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  });
}
