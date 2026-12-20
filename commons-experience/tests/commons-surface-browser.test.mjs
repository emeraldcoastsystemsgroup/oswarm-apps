import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import Module, { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STORE = path.resolve(ROOT, '..');
const XSS_NOTICE = '<img src=x onerror="window.__xss=1"> Commons access requires an active member grant';

function resolvePlaywright() {
  const roots = [process.env.STORE_CI_TOOLCHAIN, path.resolve(STORE, 'scripts', 'toolchain')].filter(Boolean);
  for (const base of roots) {
    const pkg = path.join(base, 'package.json');
    if (!fs.existsSync(pkg)) continue;
    try { return createRequire(pkg)('playwright'); } catch (_) { /* continue */ }
  }
  return createRequire(import.meta.url)('playwright');
}

const { chromium } = resolvePlaywright();

function contentTypeFor(filePath) {
  if (filePath.endsWith('.html')) return 'text/html; charset=utf-8';
  if (filePath.endsWith('.js')) return 'application/javascript; charset=utf-8';
  if (filePath.endsWith('.css')) return 'text/css; charset=utf-8';
  return 'application/octet-stream';
}

function loadRouteMap(routeRel, exportName, ctx) {
  const routes = new Map();
  const fakeExpress = {
    Router: () => ({ get(p, h) { routes.set(p, h); } }),
  };
  const origLoad = Module._load;
  Module._load = function patched(request, parent, isMain) {
    if (request === 'express') return fakeExpress;
    return origLoad.call(this, request, parent, isMain);
  };
  try {
    const req = createRequire(import.meta.url);
    const full = path.join(ROOT, routeRel);
    delete req.cache[full];
    req(full)[exportName](ctx);
    return routes;
  } finally {
    Module._load = origLoad;
  }
}

function runRouteHandler(handler, req, res) {
  const expressRes = {
    set(k, v) { res.setHeader(k, v); return expressRes; },
    status(code) { res.statusCode = code; return expressRes; },
    json(body) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify(body));
      return expressRes;
    },
    sendFile(filePath, cb) {
      try {
        const body = fs.readFileSync(filePath);
        res.setHeader('Content-Type', contentTypeFor(filePath));
        res.end(body);
        if (cb) cb(null);
      } catch (err) {
        if (cb) cb(err);
      }
    },
    get headersSent() { return res.headersSent; },
  };
  handler(req, expressRes);
}

function harnessChromeScript() {
  return [
    '(async function () {',
    '  const host = document.getElementById("app");',
    '  const cfg = window.OSHAL_EXPERIENCE_CONFIG;',
    '  const mode = new URLSearchParams(location.search).get("mode") || "granted";',
    '  const el = (tag, attrs, text) => {',
    '    const n = document.createElement(tag);',
    '    for (const [k, v] of Object.entries(attrs || {})) n.setAttribute(k, v);',
    '    if (text) n.textContent = text;',
    '    return n;',
    '  };',
    '  const shell = el("div", { class: "app-shell full-swarm full-commons", "data-skin": "commons" });',
    '  const layout = el("div", { class: "commons-shell" });',
    '  const rail = el("nav", { class: "commons-rail", "aria-label": "Commons sections" });',
    '  for (const label of ["Rooms", "Files", "Apps", "Settings"]) {',
    '    rail.append(el("button", { type: "button", class: "rail-button" + (label === "Rooms" ? " active" : "") }, label));',
    '  }',
    '  const main = el("main", { class: "commons-main" });',
    '  const header = el("div", { class: "room-header" });',
    '  const titleRow = el("div", { class: "room-title" });',
    '  titleRow.append(el("h1", {}, cfg.labels.commons + " — " + cfg.headings.commons.workday), el("button", { type: "button", class: "action primary", id: "newRoomBtn" }, "New room"));',
    '  const tabs = el("div", { class: "room-tabs", role: "tablist" });',
    '  for (const tab of ["Messages", "Applications", "Files"]) {',
    '    const b = el("button", { type: "button", role: "tab", "aria-selected": tab === "Applications" ? "true" : "false" }, tab);',
    '    b.addEventListener("click", () => { for (const x of tabs.querySelectorAll("button")) x.setAttribute("aria-selected", x === b ? "true" : "false"); });',
    '    tabs.append(b);',
    '  }',
    '  header.append(titleRow, tabs);',
  ].join('\n');
}

function harnessCatalogScript() {
  return [
    '  const feed = el("section", { class: "room-feed", id: "roomFeed" });',
    '  const filters = el("div", { class: "directory-filters" });',
    '  filters.append(el("button", { type: "button", class: "filter-chip", "aria-pressed": "true" }, "All admitted"), el("button", { type: "button", class: "filter-chip", "aria-pressed": "false" }, "Pinned"));',
    '  feed.append(filters);',
    '  const res = await fetch("/api/swarm/apps?mode=" + encodeURIComponent(mode));',
    '  const data = await res.json();',
    '  if (!data.granted) {',
    '    feed.append(el("p", { class: "empty-note", id: "denyNotice" }, data.notice));',
    '  } else {',
    '    const grid = el("div", { class: "room-app-grid" });',
    '    for (const app of data.apps) {',
    '      const card = el("article", { class: "catalog-card", "data-app-card": app.name });',
    '      const top = el("div", { class: "row between" });',
    '      top.append(el("strong", {}, app.displayName), el("button", { type: "button", class: "pin-button", "aria-pressed": "false", "aria-label": "Pin " + app.displayName }, "☆"));',
    '      card.append(top, el("small", {}, app.suite));',
    '      grid.append(card);',
    '    }',
    '    feed.append(grid);',
    '  }',
    '  main.append(header, feed);',
    '  layout.append(rail, main);',
    '  shell.append(layout);',
    '  host.append(shell);',
    '})();',
  ].join('\n');
}

function harnessBootScript() {
  return `${harnessChromeScript()}\n${harnessCatalogScript()}`;
}

function createServer() {
  const expRoutes = loadRouteMap('routes/experience.js', 'createExperienceRoutes', {
    appPackageDir: ROOT,
    authorization: { registerResource() {} },
  });
  const smokeRoutes = loadRouteMap('routes/package-smoke.js', 'createPackageSmokeRoutes', { appPackageDir: ROOT });
  const skinCss = fs.readFileSync(path.join(ROOT, 'ui', 'commons.css'), 'utf8');
  return http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/commons-experience/_smoke')) {
      return runRouteHandler(smokeRoutes.get('/'), req, res);
    }
    if (url.pathname.startsWith('/api/commons-experience/')) {
      const sub = url.pathname.slice('/api/commons-experience'.length);
      const handler = expRoutes.get(sub);
      if (handler) return runRouteHandler(handler, req, res);
    }
    if (url.pathname === '/api/swarm/apps/commons-experience/theme.css') {
      res.setHeader('Content-Type', 'text/css; charset=utf-8');
      return res.end(skinCss);
    }
    if (url.pathname === '/experience/tokens/skins.css' || url.pathname === '/experience/experience-live.css') {
      res.setHeader('Content-Type', 'text/css; charset=utf-8');
      return res.end('');
    }
    if (url.pathname === '/experience/full-swarm.js') {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      return res.end(harnessBootScript());
    }
    if (url.pathname.startsWith('/experience/') && url.pathname.endsWith('.js')) {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      return res.end('');
    }
    if (url.pathname === '/api/swarm/apps') {
      const granted = url.searchParams.get('mode') !== 'ungranted';
      const body = granted
        ? { granted: true, apps: [{ name: 'home', displayName: 'Smart Home', suite: 'ai-home' }, { name: 'career-hunter', displayName: 'Intelligent Career', suite: 'ai-knowledge' }] }
        : { granted: false, apps: [], notice: XSS_NOTICE };
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      return res.end(JSON.stringify(body));
    }
    res.statusCode = 404;
    res.end('not found');
  });
}

let server;
let origin;
let browser;

before(async () => {
  server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true });
});

after(async () => {
  await browser?.close();
  await new Promise((resolve) => server?.close(resolve));
});

test('real compiled Commons HTTP routes return private, no-store and nosniff headers plus verified smoke', async () => {
  for (const p of ['/api/commons-experience/app', '/api/commons-experience/assets/config.js', '/api/commons-experience/assets/styles.css', '/api/commons-experience/assets/full-swarm.css']) {
    const res = await fetch(origin + p);
    assert.equal(res.status, 200, p);
    assert.equal(res.headers.get('cache-control'), 'private, no-store', p);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff', p);
  }
  const smoke = await (await fetch(`${origin}/api/commons-experience/_smoke`)).json();
  assert.deepEqual(smoke, { status: 'ready', package: 'commons-experience', version: '1.1.9', manifest: 'verified' });
});

for (const [label, viewport, isMobile] of [
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
  ['phone 412x915', { width: 412, height: 915 }, true],
]) {
  test(`${label}: Commons renders admitted apps with skin tokens, >= 44px phone controls, and fail-closed ungranted shelf`, async () => {
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err}`));
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`); });
    try {
      await page.goto(`${origin}/api/commons-experience/app?mode=granted`, { waitUntil: 'load' });
      await page.locator('[data-app-card="home"]').waitFor({ state: 'visible' });
      assert.equal(await page.title(), 'Commons');
      assert.equal(await page.evaluate(() => window.OSHAL_EXPERIENCE_CONFIG?.catalog), 'current-caller');
      assert.equal(await page.locator('[data-app-card="trading"]').count(), 0, 'unadmitted app absent');
      const metrics = await page.evaluate(() => ({
        accent: getComputedStyle(document.querySelector('[data-skin="commons"]')).getPropertyValue('--accent').trim(),
        overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
        buttons: [...document.querySelectorAll('button')]
          .filter((b) => b.offsetParent !== null)
          .map((b) => ({ text: b.textContent.trim(), h: Math.round(b.getBoundingClientRect().height) })),
      }));
      assert.equal(metrics.accent, '#725191', 'Commons skin accent applied');
      assert.equal(metrics.overflowX, false, `zero horizontal overflow at ${label}`);
      if (isMobile) {
        for (const btn of metrics.buttons) assert.ok(btn.h >= 44, `${label}: "${btn.text}" height ${btn.h}px < 44px`);
      }
      await page.goto(`${origin}/api/commons-experience/app?mode=ungranted`, { waitUntil: 'load' });
      await page.locator('#denyNotice').waitFor({ state: 'visible' });
      assert.equal(await page.locator('[data-app-card]').count(), 0, 'ungranted shelf withholds member cards');
      assert.equal(await page.evaluate(() => window.__xss), undefined, 'hostile denial text stayed inert');
      assert.equal(await page.locator('#denyNotice img').count(), 0, 'zero injected img tags');
      assert.deepEqual(errors, [], `zero console/page errors: ${errors.join('; ')}`);
    } finally {
      await context.close();
    }
  });
}
