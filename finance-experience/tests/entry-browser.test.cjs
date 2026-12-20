'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const Module = require('node:module');
const { createRequire } = require('node:module');

const ROOT = path.resolve(__dirname, '..');
const STORE = path.resolve(ROOT, '..');

function loadTool(names) {
  const dirs = [
    process.env.STORE_CI_TOOLCHAIN,
    path.join(STORE, 'scripts', 'toolchain'),
    STORE,
  ].filter(Boolean);
  for (const dir of dirs) {
    const req = createRequire(path.join(dir, 'package.json'));
    for (const pkg of names) {
      try { return req(pkg); } catch { /* try next */ }
    }
  }
  return require(names[0]);
}

function loadExperienceRoute() {
  const dirs = [process.env.STORE_CI_TOOLCHAIN, path.join(STORE, 'scripts', 'toolchain', 'node_modules')].filter(Boolean);
  const expressDir = dirs.map((d) => path.join(d, 'express')).find((p) => fs.existsSync(p));
  assert.ok(expressDir, 'express toolchain package is required');
  const orig = Module._resolveFilename;
  Module._resolveFilename = function resolveWithExpress(req, ...rest) {
    return orig.call(this, req === 'express' ? expressDir : req, ...rest);
  };
  try {
    return require(path.join(ROOT, 'routes', 'experience.js'));
  } finally {
    Module._resolveFilename = orig;
  }
}

function startExperienceServer() {
  const express = loadTool(['express']);
  const routes = loadExperienceRoute();
  const app = express();
  const router = routes.createExperienceRoutes({
    authorization: { registerResource: () => {} },
  });
  app.use('/api/finance-experience', router);
  app.get('/api/finance/app', (_req, res) => {
    res.type('html').send('<!doctype html><html lang="en"><head><title>Finance Target</title></head><body><main><h1>Finance App</h1></main></body></html>');
  });
  const server = http.createServer(app);
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, baseUrl: `http://127.0.0.1:${server.address().port}` });
    });
  });
}

async function verifyHandOffViewport(browser, baseUrl, viewport, label) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
  page.on('pageerror', (err) => errors.push(String(err)));

  // Hold the meta-refresh target briefly by serving a non-refresh copy at /preview via route intercept so we can inspect the hand-off UI cleanly.
  await page.route('**/api/finance-experience/app', async (route) => {
    const resp = await route.fetch();
    const html = (await resp.text()).replace(/<meta http-equiv="refresh"[^>]*>/i, '');
    await route.fulfill({ response: resp, body: html });
  });
  await page.goto(`${baseUrl}/api/finance-experience/app`, { waitUntil: 'networkidle' });
  assert.equal(await page.title(), 'Finance');
  const metrics = await page.evaluate(() => {
    const link = document.querySelector('a[href="/api/finance/app"]');
    const rect = link ? link.getBoundingClientRect() : null;
    return {
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      scripts: document.querySelectorAll('script').length,
      text: link ? link.textContent.trim() : '',
      height: rect ? rect.height : 0,
      width: rect ? rect.width : 0,
    };
  });
  assert.ok(metrics.overflow <= 1, `${label}: horizontal overflow ${metrics.overflow}px`);
  assert.equal(metrics.scripts, 0, `${label}: hand-off must carry zero scripts`);
  assert.equal(metrics.text, 'Open Finance');
  assert.ok(metrics.height >= 43.5, `${label}: Open Finance link height ${metrics.height}px < 44px`);
  assert.ok(metrics.width >= 100, `${label}: Open Finance link readable width`);

  await page.unroute('**/api/finance-experience/app');
  await page.goto(`${baseUrl}/api/finance-experience/app`, { waitUntil: 'networkidle' });
  await page.waitForURL('**/api/finance/app');
  assert.equal(await page.title(), 'Finance Target');
  assert.deepEqual(errors, [], `${label}: unexpected console/page errors`);
  await context.close();
}

test('Finance experience hand-off renders cleanly at 1440x900 and 412x915 and reaches /api/finance/app', async () => {
  const { chromium } = loadTool(['playwright', 'playwright-core']);
  const { server, baseUrl } = await startExperienceServer();
  const browser = await chromium.launch({ headless: true });
  try {
    await verifyHandOffViewport(browser, baseUrl, { width: 1440, height: 900 }, 'desktop');
    await verifyHandOffViewport(browser, baseUrl, { width: 412, height: 915 }, 'phone');
  } finally {
    await browser.close();
    await new Promise((r) => server.close(r));
  }
});
