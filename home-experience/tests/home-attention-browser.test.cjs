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

function harnessHtml() {
  return [
    '<!doctype html><html lang="en"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1"><title>Home</title>',
    '<link rel="stylesheet" href="/api/home-experience/assets/homebase.css">',
    '</head><body data-page="homebase" data-layout="family" data-experience-app="home-experience">',
    '<div class="experience" data-skin="family"><main class="home-main"><div id="mount"></div></main></div>',
    '<script src="/api/home-experience/assets/config.js"></script>',
    '<script>',
    'window.HOMEBASE_MODULES = { create() { return { roomTabs() { return "<div class=\\"room-tabs\\"><button class=\\"room-tab\\" aria-current=\\"page\\">Room</button><button class=\\"room-tab\\">Tasks</button></div>"; } }; } };',
    '</script>',
    '<script src="/api/home-experience/assets/home-attention.js"></script>',
    '<script>',
    'const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");',
    'window.renderScenario = function(work, workState) {',
    '  const ctx = {',
    '    key: "family", state: { page: "home" }, esc,',
    '    LIVE: {',
    '      STATUS_GROUPS: { attention: ["Needs you", "Approval required", "Review", "Blocked"], active: ["Working"], done: ["Complete"] },',
    '      localHref: (h) => (typeof h === "string" && h.startsWith("/") && !h.startsWith("//") ? h : ""),',
    '      relativeTime: () => "2m ago"',
    '    },',
    '    pill: (t) => "<span class=\\"pill\\">" + esc(t) + "</span>",',
    '    link: (t, h, cls, extra) => "<a class=\\"" + esc(cls) + "\\" href=\\"" + esc(h) + "\\" " + (extra || "") + ">" + esc(t) + "</a>",',
    '    btn: (t, act, cls, attr) => "<button type=\\"button\\" class=\\"" + esc(cls) + "\\" data-act=\\"" + esc(act) + "\\" " + (attr || "") + ">" + esc(t) + "</button>",',
    '    shell: () => ({ workState: () => workState || { complete: true, kind: "ready" }, workNotice: () => "" }),',
    '    snapshot: () => ({ work })',
    '  };',
    '  const html = window.HOMEBASE_MODULES.create(ctx).roomTabs();',
    '  const doc = new DOMParser().parseFromString(html, "text/html");',
    '  const mount = document.getElementById("mount");',
    '  mount.replaceChildren(...doc.body.childNodes);',
    '};',
    '</script></body></html>',
  ].join('\n');
}

function startHarnessServer() {
  const express = loadTool(['express']);
  const routes = loadExperienceRoute();
  const app = express();
  const router = routes.createExperienceRoutes({
    appPackageDir: ROOT,
    authorization: { registerResource: () => {} },
  });
  app.use('/api/home-experience', router);
  app.get('/experience/tokens/skins.css', (_req, res) => { res.type('text/css').send(''); });
  app.get('/harness', (_req, res) => { res.type('text/html').send(harnessHtml()); });
  const server = http.createServer(app);
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, baseUrl: `http://127.0.0.1:${server.address().port}` });
    });
  });
}

async function assertLayoutAndTapTargets(page, label) {
  const metrics = await page.evaluate(() => {
    const overflow = document.documentElement.scrollWidth - window.innerWidth;
    const controls = Array.from(document.querySelectorAll('.home-attention .button'));
    const tooSmall = controls
      .filter((el) => {
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && rect.height < 43.5;
      })
      .map((el) => ({ text: el.textContent.trim(), height: el.getBoundingClientRect().height }));
    return { overflow, count: controls.length, tooSmall };
  });
  assert.ok(metrics.overflow <= 1, `${label}: horizontal overflow ${metrics.overflow}px`);
  assert.deepEqual(metrics.tooSmall, [], `${label}: controls below 44px`);
}

async function runViewportScenario(browser, baseUrl, viewport, label) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
  page.on('pageerror', (err) => errors.push(String(err)));

  await page.goto(`${baseUrl}/harness`, { waitUntil: 'networkidle' });

  await page.evaluate(() => {
    const mk = (ref, labelText, iso, title) => ({
      kind: 'ticket', id: 'ticket:' + ref, ref, href: '/cockpit/?ticket=' + ref,
      appName: 'Finance', status: { label: labelText }, at: iso ? new Date(iso) : null, title,
    });
    window.renderScenario([
      mk('t-2', 'Approval required', '2026-12-18T12:00:00Z', 'Approve budget'),
      mk('t-1', 'Needs you', '2026-12-19T12:00:00Z', '<img src=x onerror="window.xss=1">Review alert'),
      mk('t-3', 'Blocked', null, 'Blocked sync'),
      mk('t-done', 'Complete', '2026-12-19T13:00:00Z', 'Completed item'),
    ]);
  });

  const panel = page.locator('[data-module="home-attention"]');
  assert.equal(await panel.getAttribute('data-ticket-source-state'), 'ready');
  assert.equal(await panel.locator('li').count(), 3);
  assert.equal(await panel.locator('img').count(), 0);
  assert.match(await panel.locator('.home-attention-summary').textContent(), /Breakdown: 1 Needs you · 1 Approval required · 1 Blocked/);
  const hrefs = await panel.locator('a').evaluateAll((els) => els.map((a) => a.getAttribute('href')));
  assert.deepEqual(hrefs, ['/cockpit/?ticket=t-1', '/cockpit/?ticket=t-2', '/cockpit/?ticket=t-3']);
  await assertLayoutAndTapTargets(page, `${label} active tickets`);

  await page.evaluate(() => {
    window.renderScenario([
      { kind: 'ticket', id: 'ticket:t-ok', ref: 't-ok', href: '/cockpit/?ticket=t-ok', appName: 'Home', status: { label: 'Review' }, at: new Date('2026-12-19T10:00:00Z'), title: 'Valid review' },
      { kind: 'ticket', id: 'ticket:t-bad', ref: 't-bad', href: 'https://evil.invalid/ticket', appName: 'Home', status: { label: 'Review' }, at: new Date('2026-12-19T11:00:00Z'), title: 'Bad link' },
    ]);
  });
  assert.equal(await panel.getAttribute('data-ticket-source-state'), 'partial');
  assert.equal(await panel.locator('li').count(), 1);
  assert.match(await panel.innerText(), /Some ticket links are unavailable/);
  await assertLayoutAndTapTargets(page, `${label} partial with retry`);

  await page.evaluate(() => { window.renderScenario([]); });
  assert.equal(await panel.getAttribute('data-ticket-source-state'), 'ready');
  assert.match(await panel.innerText(), /No tickets need your attention right now/);

  assert.deepEqual(errors, [], `${label}: unexpected console/page errors`);
  await context.close();
}

test('Home experience attention panel renders safely with >= 44px controls at 1440x900 and 412x915', async () => {
  const { chromium } = loadTool(['playwright', 'playwright-core']);
  const { server, baseUrl } = await startHarnessServer();
  const browser = await chromium.launch({ headless: true });
  try {
    await runViewportScenario(browser, baseUrl, { width: 1440, height: 900 }, 'desktop');
    await runViewportScenario(browser, baseUrl, { width: 412, height: 915 }, 'phone');
  } finally {
    await browser.close();
    await new Promise((r) => server.close(r));
  }
});
