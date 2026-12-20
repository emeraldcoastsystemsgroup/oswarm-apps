'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const PKG = path.resolve(__dirname, '..');
const TOOLS = path.join(PKG, 'tools');

/** Resolve a store toolchain package regardless of whether STORE_CI_TOOLCHAIN includes node_modules. */
function loadTool(name) {
  const roots = [
    process.env.STORE_CI_TOOLCHAIN && path.join(process.env.STORE_CI_TOOLCHAIN, 'node_modules'),
    process.env.STORE_CI_TOOLCHAIN,
    path.resolve(PKG, '..', 'scripts', 'toolchain', 'node_modules'),
  ].filter(Boolean);
  for (const root of roots) {
    if (fs.existsSync(path.join(root, name))) return require(path.join(root, name));
  }
  throw new Error(`Toolchain package ${name} not found (tried ${roots.join(', ')})`);
}

const express = loadTool('express');
const { chromium } = loadTool('playwright');

const HOST_HTML = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>
  html,body{margin:0;height:100%;overflow:hidden}
  header{height:46px;display:flex;align-items:center;justify-content:space-between;padding:0 12px;box-sizing:border-box}
  #jarvisOrbFab{width:40px;height:40px;border-radius:50%}
  html[data-ef-concierge] #jarvisOrbFab{display:none!important}
  .frame-wrap{position:fixed;top:46px;left:0;right:0;bottom:0}
  iframe{width:100%;height:100%;border:0;display:block}
</style></head><body>
<header><span>Life</span><button id="jarvisOrbFab" type="button" aria-label="Ask Jarvis">✦</button></header>
<div class="frame-wrap"><iframe id="appFrame" src="/api/movies/app"></iframe></div>
</body></html>`;

const TRENDING = [{
  id: 603, key: 'movie:603', mediaType: 'movie', title: 'The Matrix', year: '1999',
  rating: 8.7, overview: 'A computer hacker learns the truth about reality.',
  poster: null, backdrop: null,
}];

async function startFixture() {
  const app = express();
  app.get('/__life__', (_req, res) => res.type('html').send(HOST_HTML));
  app.get('/api/movies/app', (_req, res) => res.sendFile('movies-app.html', { root: TOOLS }));
  app.get('/api/movies/config', (_req, res) => res.json({ connected: true }));
  app.get('/api/movies/watchlist', (_req, res) => res.json({ items: [] }));
  app.get('/api/movies/trending', (_req, res) => res.json({ items: TRENDING }));
  app.get('/api/movies/title/:type/:id', (_req, res) => res.json({ item: TRENDING[0], watch: { flatrate: [], rent: [], buy: [] } }));
  app.get('/shared/ui/js/jarvis-chat-frame.js', (_req, res) => res.type('js').send('export function mountJarvisChat(el){ el.dataset.mounted = "1"; return { focus(){} }; }'));
  app.get('/cockpit/js/app-handoff.js', (_req, res) => res.type('js').send('export function receiveHandoff(){}'));
  app.get('/cockpit/js/app-workflows.js', (_req, res) => res.type('js').send('export function mountConnectedActions(){ return Promise.resolve(); }'));
  app.get(/^\/shared\/.*\.js$/, (_req, res) => res.type('js').send(''));
  app.get(/^\/shared\/.*\.css$/, (_req, res) => res.type('css').send(''));
  app.use('/api', (_req, res) => res.json({}));
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const origin = `http://127.0.0.1:${server.address().port}`;
  return { origin, close: () => new Promise((done) => { server.closeAllConnections(); server.close(done); }) };
}

let fixture, browser;
test.before(async () => {
  fixture = await startFixture();
  browser = await chromium.launch({ headless: true });
});
test.after(async () => {
  await browser?.close();
  await fixture?.close();
});

for (const [width, height] of [[412, 915], [1440, 900]]) {
  test(`${width}x${height}: Movies hides host orb inside group shell, restores on pagehide, and meets 44px phone targets`, { timeout: 60000 }, async () => {
    const phone = width <= 640;
    const context = await browser.newContext({ viewport: { width, height }, isMobile: phone, hasTouch: phone });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await context.route('**/*', (route) => (new URL(route.request().url()).origin === fixture.origin ? route.continue() : route.abort()));
    try {
      await page.goto(`${fixture.origin}/__life__`, { waitUntil: 'load' });
      const frame = await (await page.waitForSelector('#appFrame')).contentFrame();
      await frame.locator('#heroWatch').waitFor({ state: 'visible', timeout: 15000 });

      const initial = await page.evaluate(() => ({
        ef: document.documentElement.getAttribute('data-ef-concierge'),
        host: document.documentElement.hasAttribute('data-movies-concierge-host'),
        orbDisplay: getComputedStyle(document.getElementById('jarvisOrbFab')).display,
      }));
      assert.equal(initial.ef, 'closed', 'initial host data-ef-concierge is closed');
      assert.equal(initial.host, true, 'host ownership marker set');
      assert.equal(initial.orbDisplay, 'none', 'group shell orb hidden while Movies owns frame');

      if (phone) {
        for (const sel of ['#heroWatch', '#heroAdd', '#askBtn', '.chip[data-type="all"]', '.chip[data-type="movie"]', '.chip[data-type="tv"]']) {
          const box = await frame.locator(sel).boundingBox();
          assert.ok(box && box.height >= 44, `phone ${sel} height >= 44px (got ${box ? Math.round(box.height) : 'null'})`);
        }
      }

      await frame.locator('#askBtn').click();
      assert.equal(await page.evaluate(() => document.documentElement.getAttribute('data-ef-concierge')), 'open', 'opening Ask sets data-ef-concierge to open');
      await frame.evaluate(() => window.closeAsk());
      assert.equal(await page.evaluate(() => document.documentElement.getAttribute('data-ef-concierge')), 'closed', 'closing Ask restores data-ef-concierge to closed');

      const overflow = await frame.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(overflow <= 0, `no horizontal overflow at ${width}x${height} (overflow=${overflow}px)`);

      await page.evaluate(() => { document.getElementById('appFrame').src = 'about:blank'; });
      await page.waitForFunction(() => !document.documentElement.hasAttribute('data-ef-concierge'), null, { timeout: 5000 });
      assert.equal(await page.evaluate(() => document.documentElement.hasAttribute('data-movies-concierge-host')), false, 'host marker cleared on pagehide');
      assert.notEqual(await page.evaluate(() => getComputedStyle(document.getElementById('jarvisOrbFab')).display), 'none', 'host orb restores after leaving Movies');
      assert.deepEqual(errors, [], `zero page errors (${errors.join('; ')})`);
    } finally {
      await context.close();
    }
  });
}
