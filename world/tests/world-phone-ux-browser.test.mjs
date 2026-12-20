import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const PKG = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { WORLD_APP_HTML } = require(path.join(PKG, 'routes', 'world-app-html.js'));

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
  app.get('/api/world/app', (_req, res) => res.type('html').send(WORLD_APP_HTML));
  app.get('/api/world/operations/ping', (_req, res) => res.json({ ok: true }));
  app.get('/api/world/entities', (_req, res) => res.json({
    entities: [{ entity: 'world:ticker:nvda', kind: 'ticker', items: 40 }],
  }));
  app.get('/api/world/sentiment', (_req, res) => res.json({
    entity: 'world:ticker:nvda',
    naive: -0.01,
    reliabilityWeighted: -0.03,
    lean: { balanced: -0.03, consensus: 'agree', byLean: { below: -0.05, near: -0.03, above: -0.01 } },
    ratings: { windowDays: 90, minComparisons: 5, minSubjects: 2, rated: 1, insufficient: 0 },
    bySource: [{
      outlet: 'world:outlet:reuters',
      points: 18,
      value: -0.01,
      rating: { status: 'rated', lean: -0.02, leanBucket: 'near', reliability: 0.91, comparisons: 25, subjects: 5, firstObserved: '2026-08-01', lastObserved: '2026-10-01' },
    }],
  }));
  app.get('/api/world/neighbors', (_req, res) => res.json({ neighbors: [] }));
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
  test(`${width}x${height}: World header ops link and By source sort buttons meet 44px phone targets with zero overflow`, { timeout: 60000 }, async () => {
    const phone = width <= 640;
    const context = await browser.newContext({ viewport: { width, height }, isMobile: phone, hasTouch: phone });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await context.route('**/*', (r) => (new URL(r.request().url()).origin === fixture.origin ? r.continue() : r.abort()));
    try {
      await page.goto(`${fixture.origin}/api/world/app`, { waitUntil: 'load' });
      await page.locator('#ops-link').waitFor({ state: 'visible', timeout: 10000 });
      await page.locator('button.th-sort').first().waitFor({ state: 'visible', timeout: 10000 });
      if (phone) {
        const opsBox = await page.locator('#ops-link').boundingBox();
        assert.ok(opsBox && opsBox.height >= 44, `phone #ops-link height >= 44px (got ${opsBox ? Math.round(opsBox.height) : 'null'})`);
        const sortCount = await page.locator('button.th-sort').count();
        assert.ok(sortCount >= 3, `expected >= 3 sort buttons, saw ${sortCount}`);
        for (let i = 0; i < sortCount; i += 1) {
          const box = await page.locator('button.th-sort').nth(i).boundingBox();
          assert.ok(box && box.height >= 44, `phone .th-sort[${i}] height >= 44px (got ${box ? Math.round(box.height) : 'null'})`);
        }
      }
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(overflow <= 0, `no horizontal overflow at ${width}x${height} (overflow=${overflow}px)`);
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  });
}
