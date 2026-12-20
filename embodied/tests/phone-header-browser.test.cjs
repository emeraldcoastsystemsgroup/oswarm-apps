'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const TOOLCHAIN = path.join(process.env.STORE_CI_TOOLCHAIN || path.resolve(__dirname, '..', '..', 'scripts', 'toolchain'), 'node_modules');
const { chromium } = require(path.join(TOOLCHAIN, 'playwright'));
const HTML_PATH = path.resolve(__dirname, '..', 'tools', 'embodied.html');

function startStaticServer() {
  const html = fs.readFileSync(HTML_PATH, 'utf8');
  const server = http.createServer((req, res) => {
    const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
    if (pathname === '/api/embodied/app') {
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

function measurePhoneHeader(page) {
  return page.evaluate(() => {
    const measure = (sel) => {
      const el = document.querySelector(sel);
      const box = el.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(el);
      const text = range.getBoundingClientRect();
      const st = getComputedStyle(el);
      return {
        alignItems: st.alignItems,
        justifyContent: st.justifyContent,
        btnH: Math.round(box.height),
        btnMidY: (box.top + box.bottom) / 2,
        textMidY: (text.top + text.bottom) / 2,
      };
    };
    return {
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      setup: measure('#setup-open'),
      take: measure('#take'),
      estop: measure('#estop'),
      cams: measure('#cams-toggle'),
      explore: measure('#explore'),
    };
  });
}

test('Setup button vertically centers its label alongside Take command and E-STOP at 412x915', { timeout: 60000 }, async (t) => {
  const srv = await startStaticServer();
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); await srv.close(); });
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  await page.goto(`${srv.base}/api/embodied/app`);
  const metrics = await measurePhoneHeader(page);
  assert.equal(metrics.overflowX, 0, 'no horizontal overflow at 412x915');
  assert.equal(metrics.setup.alignItems, 'center');
  assert.equal(metrics.setup.justifyContent, 'center');
  assert.ok(metrics.setup.btnH >= 44, `Setup button height >= 44px, got ${metrics.setup.btnH}`);
  assert.ok(metrics.cams.btnH >= 44, `Cameras button height >= 44px, got ${metrics.cams.btnH}`);
  assert.ok(metrics.explore.btnH >= 44, `Explore the room button height >= 44px, got ${metrics.explore.btnH}`);
  const setupDrift = Math.abs(metrics.setup.textMidY - metrics.setup.btnMidY);
  assert.ok(setupDrift <= 2.5, `Setup text must be vertically centered within 2.5px, got ${setupDrift.toFixed(2)}px`);
  assert.ok(Math.abs(metrics.setup.textMidY - metrics.take.textMidY) <= 3, 'Setup label aligns vertically with Take command');
  assert.ok(Math.abs(metrics.setup.textMidY - metrics.estop.textMidY) <= 3, 'Setup label aligns vertically with E-STOP');
  await page.setViewportSize({ width: 1440, height: 900 });
  const deskOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.equal(deskOverflow, 0, 'no horizontal overflow at 1440x900');
});
