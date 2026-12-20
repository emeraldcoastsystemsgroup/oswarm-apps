import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const PKG = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TOOLS = path.join(PKG, 'tools');

function loadTool(name) {
  const roots = [
    process.env.STORE_CI_TOOLCHAIN && path.join(process.env.STORE_CI_TOOLCHAIN, 'node_modules'),
    process.env.STORE_CI_TOOLCHAIN,
    path.resolve(PKG, '..', 'scripts', 'toolchain', 'node_modules'),
  ].filter(Boolean);
  for (const root of roots) {
    if (fs.existsSync(path.join(root, name))) return require(path.join(root, name));
  }
  throw new Error(`Toolchain package ${name} not found`);
}

const express = loadTool('express');
const { chromium } = loadTool('playwright');

async function startFixture() {
  const app = express();
  app.get('/api/spaces/', (_req, res) => res.sendFile('spaces.html', { root: TOOLS }));
  app.get('/api/spaces/scans', (_req, res) => res.json({ scans: [] }));
  app.get('/api/spaces/capabilities', (_req, res) => res.json({ upload: false, import: true, sim: false }));
  app.get(/^\/api\/artifacts\/.*\.js$/, (_req, res) => res.type('js').send(''));
  app.get(/^\/shared\/.*\.js$/, (_req, res) => res.type('js').send(''));
  app.get(/^\/shared\/.*\.css$/, (_req, res) => res.type('css').send(''));
  app.use('/api', (_req, res) => res.json({}));
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  return { origin: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((done) => { server.closeAllConnections(); server.close(done); }) };
}

let fixture, browser;
test.before(async () => { fixture = await startFixture(); browser = await chromium.launch({ headless: true }); });
test.after(async () => { await browser?.close(); await fixture?.close(); });

for (const [width, height] of [[412, 915], [1440, 900]]) {
  test(`${width}x${height}: Spaces inputs and buttons meet phone 44px targets with zero overflow`, { timeout: 60000 }, async () => {
    const phone = width <= 640;
    const context = await browser.newContext({ viewport: { width, height }, isMobile: phone, hasTouch: phone });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await context.route('**/*', (r) => (new URL(r.request().url()).origin === fixture.origin ? r.continue() : r.abort()));
    try {
      await page.goto(`${fixture.origin}/api/spaces/`, { waitUntil: 'load' });
      await page.locator('#submit-btn').waitFor({ state: 'visible', timeout: 10000 });
      if (phone) {
        for (const sel of ['#title', '#video', '#submit-btn', '#guide-btn', '#model', '#import-btn', '#drone-scan-btn', '#evidenceChoice']) {
          const loc = page.locator(sel);
          if (sel === '#evidenceChoice' && !(await loc.isVisible())) continue;
          const box = await loc.boundingBox();
          assert.ok(box && box.height >= 44, `phone ${sel} height >= 44px (got ${box ? Math.round(box.height) : 'null'})`);
        }
      }
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(overflow <= 0, `no horizontal overflow at ${width}x${height} (overflow=${overflow}px)`);
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  });
}
