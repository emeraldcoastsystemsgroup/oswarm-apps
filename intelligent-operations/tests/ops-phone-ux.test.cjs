'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { playwright } = require('./browser/today-phone-fixture.cjs');

const PKG = path.resolve(__dirname, '..');
const TOOLCHAIN = process.env.STORE_CI_TOOLCHAIN || path.join(PKG, '..', 'scripts', 'toolchain', 'node_modules');
const express = require(path.join(TOOLCHAIN, 'express'));

function startFixture() {
  const app = express();
  const hostHtml = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
    <style>html[data-ef-concierge] #jarvisOrbFab{display:none!important}#jarvisOrbFab{position:fixed;right:12px;bottom:12px;width:48px;height:48px}iframe{border:0;width:100vw;height:100vh;display:block}</style></head>
    <body style="margin:0"><iframe id="appFrame" src="/api/intelligent-operations/app#systems"></iframe><button id="jarvisOrbFab" type="button">Jarvis</button></body></html>`;
  app.get('/host', (_req, res) => res.type('html').send(hostHtml));
  app.get('/blank', (_req, res) => res.type('html').send('<!doctype html><p>away</p>'));
  app.get('/api/intelligent-operations/app', (_req, res) => res.sendFile(path.join(PKG, 'experience', 'index.html')));
  for (const name of fs.readdirSync(path.join(PKG, 'experience'))) {
    if (/\.(js|css)$/.test(name)) app.get(`/api/intelligent-operations/assets/${name}`, (_req, res) => res.sendFile(path.join(PKG, 'experience', name)));
  }
  for (const name of ['operations.css', 'replay-scenarios.js', 'response-artifacts.js', 'anomaly-detector.js']) {
    app.get(`/api/intelligent-operations/assets/${name}`, (_req, res) => res.sendFile(path.join(PKG, 'ui', name)));
  }
  app.get('/api/intelligent-operations/records', (_req, res) => res.json({ sources: [], events: [], inventory: [] }));
  app.get('/api/intelligent-operations/telemetry', (_req, res) => res.json({ installations: [], watch: null, enrollments: [] }));
  app.get('/api/intelligent-operations/graph', (_req, res) => res.json({ assets: [], edges: [], observations: [] }));
  app.get('/api/auth/user', (_req, res) => res.json({ authenticated: true, subject: 'fixture', displayName: 'Fixture' }));
  app.get(/^\/shared\/.*\.css$/, (_req, res) => res.type('css').send(''));
  app.get('/shared/ui/js/jarvis-chat-frame.js', (_req, res) => res.type('js').send('export function mountJarvisChat(){return {destroy(){}};}'));
  app.get(/^\/shared\/.*\.js$/, (_req, res) => res.type('js').send(''));
  app.use('/api', (_req, res) => res.json({}));
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => resolve({
      origin: `http://127.0.0.1:${server.address().port}`,
      close: () => new Promise((done) => { server.closeAllConnections(); server.close(done); }),
    }));
  });
}

let fixture, browser;
test.before(async () => { fixture = await startFixture(); browser = await playwright().chromium.launch({ headless: true }); });
test.after(async () => { await browser?.close(); await fixture?.close(); });

for (const [width, height] of [[412, 915], [1440, 900]]) {
  test(`${width}x${height}: Operations meets 44px phone controls and syncs host data-ef-concierge across tabs`, { timeout: 60000 }, async () => {
    const phone = width <= 640;
    const context = await browser.newContext({ viewport: { width, height }, isMobile: phone, hasTouch: phone });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    try {
      await page.goto(`${fixture.origin}/host`, { waitUntil: 'load' });
      const frame = page.frameLocator('#appFrame');
      await frame.locator('#systems-scope').waitFor({ state: 'visible', timeout: 10000 });
      assert.equal(await page.evaluate(() => document.documentElement.getAttribute('data-ef-concierge')), null, '#systems keeps host orb active');
      if (phone) {
        await frame.locator('#live-cluster summary').click();
        await frame.locator('#cloud-clusters summary').click();
        const ids = ['#systems-scope', '#systems-namespace', '#systems-kind', '#systems-health', '#systems-search', '#live-account', '#live-namespace', '#live-read', '#live-save', '#cloud-aws-account', '#cloud-read', '#cloud-save'];
        for (const sel of ids) {
          const loc = frame.locator(sel);
          await loc.waitFor({ state: 'visible', timeout: 5000 });
          const box = await loc.boundingBox();
          assert.ok(box && box.height >= 44, `${sel} height >= 44px (got ${box ? Math.round(box.height) : 'null'})`);
        }
      }
      const overflow = await page.frame({ url: /\/api\/intelligent-operations\/app/ }).evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(overflow <= 0, `no horizontal overflow at ${width}x${height} (overflow=${overflow}px)`);
      await page.frame({ url: /\/api\/intelligent-operations\/app/ }).evaluate(() => { location.hash = '#console'; });
      await page.waitForFunction(() => document.documentElement.getAttribute('data-ef-concierge') === 'open', null, { timeout: 5000 });
      const orbOnConsole = await page.evaluate(() => getComputedStyle(document.getElementById('jarvisOrbFab')).display);
      assert.equal(orbOnConsole, 'none', 'host orb hides on #console embedded concierge');
      await page.frame({ url: /\/api\/intelligent-operations\/app/ }).evaluate(() => { location.hash = '#systems'; });
      await page.waitForFunction(() => !document.documentElement.hasAttribute('data-ef-concierge'), null, { timeout: 5000 });
      await page.frame({ url: /\/api\/intelligent-operations\/app/ }).evaluate(() => { location.hash = '#commands'; });
      await page.waitForFunction(() => document.documentElement.getAttribute('data-ef-concierge') === 'open', null, { timeout: 5000 });
      await page.evaluate(() => { document.getElementById('appFrame').src = '/blank'; });
      await page.waitForFunction(() => !document.documentElement.hasAttribute('data-ef-concierge'), null, { timeout: 5000 });
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  });
}
