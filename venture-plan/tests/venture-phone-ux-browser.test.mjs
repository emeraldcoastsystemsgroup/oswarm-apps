import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const PKG = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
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

async function startFixture() {
  const app = express();
  app.get('/api/venture/', (_req, res) => res.sendFile('venture.html', { root: TOOLS }));
  app.use('/api/venture', express.static(TOOLS));
  app.get('/api/venture/ventures', (_req, res) => res.json({ ventures: [] }));
  app.get(/^\/shared\/.*\.js$/, (_req, res) => res.type('js').send(''));
  app.get(/^\/shared\/.*\.css$/, (_req, res) => res.type('css').send(''));
  app.use('/api', (_req, res) => res.json({ ok: true, items: [], ventures: [] }));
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
  test(`${width}x${height}: Venture Plan buttons and new-venture inputs meet phone touch targets with zero overflow`, { timeout: 60000 }, async () => {
    const phone = width <= 640;
    const context = await browser.newContext({ viewport: { width, height }, isMobile: phone, hasTouch: phone });
    const page = await context.newPage();
    await context.route('**/*', (route) => (new URL(route.request().url()).origin === fixture.origin ? route.continue() : route.abort()));
    try {
      await page.goto(`${fixture.origin}/api/venture/`, { waitUntil: 'load' });
      await page.locator('#emptyNewBtn').waitFor({ state: 'visible', timeout: 15000 });
      if (phone) {
        const emptyBtn = await page.locator('#emptyNewBtn').boundingBox();
        assert.ok(emptyBtn && emptyBtn.height >= 44, `phone #emptyNewBtn height >= 44px (got ${emptyBtn ? Math.round(emptyBtn.height) : 'null'})`);
      }
      await page.locator('#emptyNewBtn').click();
      await page.locator('#n_go').waitFor({ state: 'visible', timeout: 5000 });
      if (phone) {
        for (const sel of ['#n_name', '#n_date', '#n_go', '#n_cancel']) {
          const box = await page.locator(sel).boundingBox();
          assert.ok(box && box.height >= 44, `phone ${sel} height >= 44px (got ${box ? Math.round(box.height) : 'null'})`);
        }
      }
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(overflow <= 0, `no horizontal overflow at ${width}x${height} (overflow=${overflow}px)`);
    } finally {
      await context.close();
    }
  });
}
