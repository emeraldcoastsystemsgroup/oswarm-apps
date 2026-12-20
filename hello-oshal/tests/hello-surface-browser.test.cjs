'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');

const PKG = path.resolve(__dirname, '..');
const TOOLCHAIN = process.env.STORE_CI_TOOLCHAIN || path.join(PKG, '..', 'scripts', 'toolchain', 'node_modules');
const { chromium } = require(path.join(TOOLCHAIN, 'playwright'));
const { createHelloRoutes } = require(path.join(PKG, 'routes', 'hello.js'));

function startServer() {
  let pingCalls = 0;
  const handler = createHelloRoutes({ fixture: true });
  const server = http.createServer((req, res) => {
    if (req.url && req.url.startsWith('/api/hello-oshal')) {
      const stripped = req.url.slice('/api/hello-oshal'.length) || '/';
      if (stripped.startsWith('/ping')) pingCalls += 1;
      req.url = stripped;
      handler(req, res, () => { res.statusCode = 404; res.end('not_found'); });
      return;
    }
    if (req.url && req.url.startsWith('/shared/') && req.url.endsWith('.css')) {
      res.setHeader('content-type', 'text/css; charset=utf-8');
      res.end('');
      return;
    }
    if (req.url && req.url.startsWith('/shared/') && req.url.endsWith('.js')) {
      res.setHeader('content-type', 'application/javascript; charset=utf-8');
      res.end('');
      return;
    }
    res.statusCode = 404;
    res.end('not_found');
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({
      server,
      base: `http://127.0.0.1:${server.address().port}`,
      getPingCalls: () => pingCalls,
    }));
  });
}

let serverObj;
let browser;
before(async () => {
  serverObj = await startServer();
  browser = await chromium.launch({ headless: true });
});
after(async () => {
  await browser?.close();
  serverObj?.server?.closeAllConnections?.();
  await new Promise((r) => serverObj?.server?.close(r));
});

for (const [label, viewport, isMobile] of [
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
  ['phone 412x915', { width: 412, height: 915 }, true],
]) {
  test(`${label}: Hello Open Swarm surface renders diagnostics, rechecks route, and keeps >= 44px controls with zero overflow`, async () => {
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    try {
      const beforeCalls = serverObj.getPingCalls();
      await page.goto(`${serverObj.base}/api/hello-oshal/app`, { waitUntil: 'load' });
      await page.locator('#status.ok').waitFor();
      assert.equal(await page.locator('#meta-app').textContent(), 'hello-oshal');
      assert.equal(await page.locator('#meta-context').textContent(), 'Received');
      assert.equal(await page.locator('#meta-greeting').textContent(), 'Hello from Blue');
      assert.match(await page.locator('#meta-at').textContent(), /^\d{4}-\d{2}-\d{2}T/);

      if (isMobile) await page.locator('#recheck').tap();
      else await page.locator('#recheck').click();
      await page.waitForFunction(() => !document.getElementById('recheck').disabled);
      assert.ok(serverObj.getPingCalls() >= beforeCalls + 2, 'recheck button triggered a fresh GET /ping');

      const metrics = await page.evaluate(() => ({
        href: document.getElementById('download-status').getAttribute('href'),
        overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
        boxes: ['recheck', 'download-status'].map((id) => {
          const r = document.getElementById(id).getBoundingClientRect();
          return { id, h: Math.round(r.height), w: Math.round(r.width) };
        }),
      }));
      assert.equal(metrics.href, '/api/hello-oshal/status.json?download=1');
      assert.equal(metrics.overflowX, false, `zero horizontal overflow at ${label}`);
      for (const b of metrics.boxes) {
        assert.ok(b.h >= 44, `${b.id} height >= 44px at ${label}: ${JSON.stringify(b)}`);
      }
      assert.deepEqual(errors, [], `zero page errors at ${label}`);
    } finally {
      await context.close();
    }
  });
}
