'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const TOOLCHAIN = path.join(process.env.STORE_CI_TOOLCHAIN || path.resolve(__dirname, '..', '..', 'scripts', 'toolchain'), 'node_modules');
const { chromium } = require(path.join(TOOLCHAIN, 'playwright'));
const HTML_PATH = path.resolve(__dirname, '..', 'tools', 'circuit-lab.html');

function startStaticServer() {
  const html = fs.readFileSync(HTML_PATH, 'utf8');
  const server = http.createServer((req, res) => {
    const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
    if (pathname === '/api/circuit-lab/app') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }
    res.writeHead(200, { 'Content-Type': pathname.endsWith('.css') ? 'text/css' : 'application/javascript' });
    res.end('');
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({
    base: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((done) => server.close(done)),
  })));
}

test('Circuit Lab phone 412x915 header controls and circuit list buttons meet >= 44px tap targets with zero overflow', { timeout: 60000 }, async (t) => {
  const srv = await startStaticServer();
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); await srv.close(); });
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  await page.goto(`${srv.base}/api/circuit-lab/app`, { waitUntil: 'load' });
  await page.evaluate(() => {
    const list = document.getElementById('design-list');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'design-item';
    b.textContent = 'RC charge';
    list.append(b);
  });
  const metrics = await page.evaluate(() => {
    const h = (sel) => Math.round(document.querySelector(sel).getBoundingClientRect().height);
    return {
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      exampleSelect: h('#example-select'),
      newDesign: h('#new-design'),
      designItem: h('#design-list button'),
    };
  });
  assert.equal(metrics.overflowX, 0, `no horizontal overflow at 412x915: ${JSON.stringify(metrics)}`);
  assert.ok(metrics.exampleSelect >= 44, `Examples select >= 44px, got ${metrics.exampleSelect}`);
  assert.ok(metrics.newDesign >= 44, `New circuit button >= 44px, got ${metrics.newDesign}`);
  assert.ok(metrics.designItem >= 44, `Design list item >= 44px, got ${metrics.designItem}`);

  await page.setViewportSize({ width: 1440, height: 900 });
  const deskOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.equal(deskOverflow, 0, 'no horizontal overflow at 1440x900');
});
