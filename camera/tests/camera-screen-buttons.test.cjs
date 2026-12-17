'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PKG = path.resolve(__dirname, '..');
const TOOLCHAIN = process.env.STORE_CI_TOOLCHAIN || path.join(PKG, '..', 'scripts', 'toolchain', 'node_modules');
const KERNEL = process.env.OSHAL_KERNEL_ROOT || path.join(os.homedir(), 'Documents', 'projects', 'oshal-kernel');
const SNAPSHOT = path.join(KERNEL, 'crates', 'api', 'src', 'shell_screen_state.js');
const express = require(path.join(TOOLCHAIN, 'express'));
const { chromium } = require(path.join(TOOLCHAIN, 'playwright'));

async function serve() {
  const app = express();
  app.get('/shell', (_req, res) => res.type('html').send('<!doctype html><title>shell</title><iframe id="active-app-frame" src="/api/camera/app" style="width:412px;height:2000px;border:0"></iframe><script src="/snapshot.js"></script>'));
  app.get('/snapshot.js', (_req, res) => res.type('js').send(fs.readFileSync(SNAPSHOT, 'utf8')));
  app.get('/api/camera/app', (_req, res) => res.sendFile(path.join(PKG, 'tools', 'camera-ops.html')));
  app.use('/api/camera', (_req, res) => res.json({ fleet: [], items: [], metrics: [] }));
  app.get(/^\/shared\/.*\.js$/, (_req, res) => res.type('js').send(''));
  app.get(/^\/shared\/.*\.css$/, (_req, res) => res.type('css').send(''));
  app.use((_req, res) => res.status(404).type('js').send(''));
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

test('the concierge\'s snapshot reads Turn on camera as enabled and no fleet control while no camera node is registered', async (t) => {
  assert.ok(fs.existsSync(SNAPSHOT), `the kernel checkout must be present (set OSHAL_KERNEL_ROOT); missing ${SNAPSHOT}`);
  const { server, base } = await serve();
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); await new Promise((r) => server.close(r)); });
  const page = await (await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true })).newPage();
  await page.goto(`${base}/shell`);
  const frame = page.frameLocator('#active-app-frame');
  await frame.locator('#btnLocalConnect').waitFor();
  await page.waitForTimeout(300);
  const text = await page.evaluate(() => window.captureScreenState(document.getElementById('active-app-frame')).text);
  const lines = text.split('\n');
  assert.ok(lines.includes('[button] Turn on camera'), text);
  assert.ok(lines.includes('[button] Take a photo (disabled; the page\'s note: Turn on the camera first)'), text);
  for (const gone of [/^\[button\] Connect\b/, /^\[button\] Disconnect\b/, /^#+ (Fleet|Control|Telemetry|Event log|Concierge)\b/i, /Delete all media/, /Prepare a diagnostic brief/]) {
    assert.ok(!lines.some((l) => gone.test(l)), 'withheld with no camera node: ' + gone + '\n' + text);
  }
  const persona = fs.readFileSync(path.join(PKG, 'personas', 'camera-operator.yaml'), 'utf8');
  assert.match(persona, /a "\(disabled\)" mark belongs only to the one button on\s+that line/);
  assert.match(persona, /"Turn on camera"/);
});
