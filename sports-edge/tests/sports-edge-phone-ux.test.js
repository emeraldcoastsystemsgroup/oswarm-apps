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
<header><span>Sports Edge</span><button id="jarvisOrbFab" type="button" aria-label="Ask Jarvis">✦</button></header>
<div class="frame-wrap"><iframe id="appFrame" src="/api/sports-edge/"></iframe></div>
</body></html>`;

async function startFixture() {
  const app = express();
  app.get('/__cockpit__', (_req, res) => res.type('html').send(HOST_HTML));
  app.get('/api/sports-edge/', (_req, res) => res.sendFile('sports-edge.html', { root: TOOLS }));
  app.get('/api/sports-edge/concierge.js', (_req, res) => res.type('js').sendFile('concierge.js', { root: TOOLS }));
  app.get('/api/sports-edge/concierge.css', (_req, res) => res.type('css').sendFile('concierge.css', { root: TOOLS }));
  app.get('/api/sports-edge/status', (_req, res) => res.json({
    ok: true, seasons: { nfl: 2026, nba: 2027 },
    lastRefreshedAt: '2026-10-11T07:06:12Z', backgroundRefreshEnabled: false,
  }));
  app.get('/api/sports-edge/followed', (_req, res) => res.json({ followed: [{ league: 'nfl', team: 'KC', displayName: 'Kansas City Chiefs' }] }));
  app.get('/api/sports-edge/games', (_req, res) => res.json({ games: [] }));
  app.get('/shared/ui/js/jarvis-chat-frame.js', (_req, res) => res.type('js').send('export function mountJarvisChat(el){ el.dataset.mounted = "1"; }'));
  app.get('/shared/ui/js/surface-bridge-client.js', (_req, res) => res.type('js').send('export function createSurfaceBridgeClient(){ return { attach(){}, emitContext(){} }; }'));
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

test('manifest declares ribbon.hideAssistant: true for single assistant entry', () => {
  const manifest = fs.readFileSync(path.join(PKG, 'oshal-app.yaml'), 'utf8');
  assert.match(manifest, /ribbon:[\s\S]*?hideAssistant:\s*true/, 'sports-edge manifest must hide Cockpit assistant orb');
});

for (const [width, height] of [[412, 915], [1440, 900]]) {
  test(`${width}x${height}: header never clips #statusline, host orb hides cleanly and restores on pagehide`, { timeout: 60000 }, async () => {
    const phone = width <= 640;
    const context = await browser.newContext({ viewport: { width, height }, isMobile: phone, hasTouch: phone });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await context.route('**/*', (route) => (new URL(route.request().url()).origin === fixture.origin ? route.continue() : route.abort()));
    try {
      await page.goto(`${fixture.origin}/__cockpit__`, { waitUntil: 'load' });
      const frame = await (await page.waitForSelector('#appFrame')).contentFrame();
      await frame.locator('#conciergeToggle').waitFor({ state: 'visible', timeout: 15000 });
      await frame.evaluate(() => {
        document.getElementById('statusline').textContent = 'NFL 2026 · NBA 2027 · refreshed 10/11/2026, 2:06:12 AM · background refresh off';
      });

      const [hdr, sub, toggle] = await Promise.all([
        frame.locator('header').boundingBox(),
        frame.locator('#statusline').boundingBox(),
        frame.locator('#conciergeToggle').boundingBox(),
      ]);
      assert.ok(sub.y >= hdr.y - 0.5 && sub.y + sub.height <= hdr.y + hdr.height + 0.5,
        `#statusline (${Math.round(sub.y)}..${Math.round(sub.y + sub.height)}) must fit inside header (${Math.round(hdr.y)}..${Math.round(hdr.y + hdr.height)})`);
      if (phone) assert.ok(toggle.height >= 44, `phone #conciergeToggle >= 44px (got ${Math.round(toggle.height)})`);

      const initial = await page.evaluate(() => ({
        ef: document.documentElement.getAttribute('data-ef-concierge'),
        host: document.documentElement.hasAttribute('data-se-concierge-host'),
        orbDisplay: getComputedStyle(document.getElementById('jarvisOrbFab')).display,
      }));
      assert.equal(initial.ef, phone ? 'closed' : 'open', 'data-ef-concierge matches initial rail state');
      assert.equal(initial.host, true, 'host ownership marker set');
      assert.equal(initial.orbDisplay, 'none', 'Cockpit assistant orb hidden while Sports Quant owns frame');

      await frame.locator('#conciergeToggle').click();
      assert.equal(await page.evaluate(() => document.documentElement.getAttribute('data-ef-concierge')), phone ? 'open' : 'closed', 'toggling concierge updates host data-ef-concierge');

      const overflow = await frame.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(overflow <= 0, `no horizontal overflow at ${width}x${height} (overflow=${overflow}px)`);

      await page.evaluate(() => { document.getElementById('appFrame').src = 'about:blank'; });
      await page.waitForFunction(() => !document.documentElement.hasAttribute('data-ef-concierge'), null, { timeout: 5000 });
      assert.equal(await page.evaluate(() => document.documentElement.hasAttribute('data-se-concierge-host')), false, 'host marker cleared on pagehide');
      assert.notEqual(await page.evaluate(() => getComputedStyle(document.getElementById('jarvisOrbFab')).display), 'none', 'host orb restores on pagehide');
      assert.deepEqual(errors, [], `zero page errors (${errors.join('; ')})`);
    } finally {
      await context.close();
    }
  });
}
