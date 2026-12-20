'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const PKG = path.resolve(__dirname, '..');
const BLANK_TILE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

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

/** Compute rectangle intersection area in CSS pixels (0 when disjoint). */
function overlapArea(a, b) {
  const x = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x));
  const y = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  return Math.round(x * y);
}

async function startFixture() {
  const app = express();
  app.use('/api/rides/vendor/leaflet', express.static(path.join(PKG, 'tools', 'vendor', 'leaflet')));
  app.get('/api/rides/app', (_req, res) => res.sendFile(path.join(PKG, 'tools', 'rides-app.html')));
  app.get('/api/rides/config', (req, res) => res.json({
    mapProvider: 'osm',
    tileUrl: `http://${req.headers.host}/tiles/{z}/{x}/{y}.png`,
    tileAttribution: 'Fixture OSM',
  }));
  app.get('/api/rides/history', (_req, res) => res.json({ trips: [] }));
  app.get('/api/rides/places', (_req, res) => res.json({ places: [] }));
  app.get('/api/rides/status', (_req, res) => res.json({ connected: false, rail: 'keyless' }));
  app.get('/tiles/:z/:x/:y.png', (_req, res) => res.type('png').send(BLANK_TILE));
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
  test(`${width}x${height}: map toolbar stays clear of Leaflet zoom and phone controls are >= 44px`, { timeout: 60000 }, async () => {
    const phone = width <= 640;
    const context = await browser.newContext({ viewport: { width, height }, isMobile: phone, hasTouch: phone });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await context.route('**/*', (route) => (new URL(route.request().url()).origin === fixture.origin ? route.continue() : route.abort()));
    try {
      await page.goto(`${fixture.origin}/api/rides/app`, { waitUntil: 'load' });
      await page.locator('#osmMap.leaflet-container .leaflet-control-zoom-in').waitFor({ state: 'visible', timeout: 15000 });
      await page.waitForTimeout(200);

      const zoomBox = await page.locator('.leaflet-control-zoom').boundingBox();
      assert.ok(zoomBox && zoomBox.width > 0 && zoomBox.height > 0, 'Leaflet zoom control rendered');
      const chips = page.locator('.map-toolbar .map-chip');
      const chipCount = await chips.count();
      assert.ok(chipCount >= 4, `expected at least 4 map toolbar chips, saw ${chipCount}`);
      for (let i = 0; i < chipCount; i += 1) {
        const chip = chips.nth(i);
        const box = await chip.boundingBox();
        const label = (await chip.textContent()).trim();
        assert.ok(box, `chip "${label}" has a bounding box`);
        assert.equal(overlapArea(box, zoomBox), 0, `map chip "${label}" must not overlap Leaflet zoom control`);
        if (phone) assert.ok(box.height >= 44, `phone map chip "${label}" height >= 44px (got ${Math.round(box.height)})`);
      }

      if (phone) {
        for (const sel of ['.leaflet-control-zoom-in', '.leaflet-control-zoom-out', '#requestBtn', '#estimateBtn', '#locBtn', '#phoneWhereTo', '#phoneWhereGo']) {
          const box = await page.locator(sel).boundingBox();
          assert.ok(box && box.height >= 44, `phone ${sel} height >= 44px (got ${box ? Math.round(box.height) : 'null'})`);
        }
      }

      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(overflow <= 0, `no horizontal overflow at ${width}x${height} (overflow=${overflow}px)`);
      assert.deepEqual(errors, [], `zero page errors (${errors.join('; ')})`);
    } finally {
      await context.close();
    }
  });
}
