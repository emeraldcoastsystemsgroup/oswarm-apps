'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const TOOLCHAIN = path.join(process.env.STORE_CI_TOOLCHAIN || path.resolve(__dirname, '..', '..', 'scripts', 'toolchain'), 'node_modules');
const { chromium } = require(path.join(TOOLCHAIN, 'playwright'));
const HTML_PATH = path.resolve(__dirname, '..', 'tools', 'animatronics.html');

function startStaticServer() {
  const html = fs.readFileSync(HTML_PATH, 'utf8');
  const server = http.createServer((req, res) => {
    const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
    if (pathname === '/api/animatronics/app') {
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

test('Animatronics phone 412x915 header safety/action buttons meet >= 44px tap targets with zero overflow', { timeout: 60000 }, async (t) => {
  const srv = await startStaticServer();
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); await srv.close(); });
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  await page.goto(`${srv.base}/api/animatronics/app`, { waitUntil: 'load' });
  const metrics = await page.evaluate(() => {
    const h = (sel) => Math.round(document.querySelector(sel).getBoundingClientRect().height);
    const rigSetupLink = h('#empty button.link');
    document.getElementById('editor').hidden = false;
    return {
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      release: h('#release'),
      help: h('#help-open'),
      estop: h('#estop'),
      rigSetupLink,
      replay: h('#replay'),
    };
  });
  assert.equal(metrics.overflowX, 0, `no horizontal overflow at 412x915: ${JSON.stringify(metrics)}`);
  assert.ok(metrics.release >= 44, `Release >= 44px, got ${metrics.release}`);
  assert.ok(metrics.help >= 44, `Help >= 44px, got ${metrics.help}`);
  assert.ok(metrics.estop >= 44, `E-STOP >= 44px, got ${metrics.estop}`);
  assert.ok(metrics.rigSetupLink >= 44, `Rig setup link >= 44px, got ${metrics.rigSetupLink}`);
  assert.ok(metrics.replay >= 44, `Replay >= 44px, got ${metrics.replay}`);

  await page.setViewportSize({ width: 1440, height: 900 });
  const deskOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.equal(deskOverflow, 0, 'no horizontal overflow at 1440x900');
});
