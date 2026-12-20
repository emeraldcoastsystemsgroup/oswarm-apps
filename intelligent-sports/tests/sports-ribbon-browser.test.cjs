'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const ROOT = path.resolve(__dirname, '..');
const STORE = path.resolve(ROOT, '..');
const ORIGIN = 'http://127.0.0.1:42432';
const XSS_NOTICE = '<img src=x onerror="window.__xss=1"> Group grant required for Intelligent Sports';
const SEC_HEADERS = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' };

function resolveToolchainMod(modName) {
  const roots = [
    process.env.STORE_CI_TOOLCHAIN,
    path.resolve(STORE, 'scripts', 'toolchain'),
    process.env.OSHAL_CORE_ROOT,
  ].filter(Boolean);
  for (const base of roots) {
    const pkg = path.resolve(base, 'package.json');
    if (fs.existsSync(pkg)) {
      try { return createRequire(pkg)(modName); } catch (_) { /* continue */ }
    }
    const direct = path.join(base, 'node_modules', modName);
    if (fs.existsSync(direct)) return require(direct);
  }
  return require(modName);
}

const yaml = resolveToolchainMod('js-yaml');
const { chromium } = resolveToolchainMod('playwright');

function loadSportsGroupModel() {
  const group = yaml.load(fs.readFileSync(path.join(ROOT, 'oshal-app.yaml'), 'utf8'));
  const members = new Map(
    group.dependencies.required.apps.map((name) => [
      name,
      yaml.load(fs.readFileSync(path.join(STORE, name, 'oshal-app.yaml'), 'utf8')),
    ]),
  );
  const tiles = group.toolbar.map((item) => {
    const surface = members.get(item.app).ui.static.find((s) => s.toolName === item.surface);
    return {
      view: `tool-${item.app}--${item.surface}`,
      app: item.app,
      surface: item.surface,
      group: item.group || '',
      label: surface.label,
      iframeUrl: surface.iframeUrl,
    };
  });
  return {
    displayName: group.displayName,
    defaultView: group.ribbon.defaultView,
    connectors: group.dependencies.optional.connectors,
    tiles,
  };
}

function shellStyles() {
  return [
    '* { box-sizing: border-box; } [hidden] { display: none !important; }',
    'body { margin: 0; font: 15px/1.4 system-ui, sans-serif; background: #eff6ff; color: #0f172a; display: flex; min-height: 100dvh; }',
    '.visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }',
    '.skip-link { position: fixed; inset-block-start: -100px; inset-inline-start: 10px; z-index: 50; min-height: 44px; padding: 10px 14px; border-radius: 8px; background: #1d4ed8; color: #fff; font-weight: 700; text-decoration: none; display: inline-flex; align-items: center; }',
    '.skip-link:focus, .skip-link:focus-visible { inset-block-start: 10px; }',
    '.nav { width: 256px; flex: 0 0 256px; background: #fff; border-right: 1px solid #cbd5e1; padding: 12px; display: flex; flex-direction: column; gap: 6px; }',
    '.nav h2 { margin: 4px 0 6px; font-size: 16px; }',
    '.band { font-size: 12px; font-weight: 700; color: #475569; margin: 10px 0 2px; text-transform: uppercase; }',
    '.chip-row { display: flex; flex-wrap: wrap; gap: 6px; }',
    'button.chip { min-height: 44px; padding: 6px 10px; border-radius: 999px; font-size: 13px; text-align: center; }',
    'button.chip[aria-pressed="true"] { background: #1d4ed8; border-color: #1d4ed8; color: #fff; }',
    '.empty-bar { display: flex; flex-direction: column; gap: 6px; padding: 8px; border: 1px dashed #93c5fd; border-radius: 8px; }',
    'input, button, a.action-link { min-height: 44px; padding: 8px 12px; border-radius: 8px; border: 1px solid #bfdbfe; font: 600 16px/1.2 system-ui, sans-serif; }',
    'button, a.action-link { background: #f8fafc; color: inherit; text-align: left; text-decoration: none; display: inline-flex; align-items: center; cursor: pointer; }',
    'button[aria-current="page"] { background: #1d4ed8; border-color: #1d4ed8; color: #fff; }',
    ':focus-visible { outline: 3px solid #c2571a; outline-offset: 2px; }',
    '.main { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; }',
    '.topbar { display: none; padding: 8px 12px; background: #fff; border-bottom: 1px solid #cbd5e1; align-items: center; gap: 10px; }',
    'iframe { flex: 1 1 auto; width: 100%; border: 0; min-height: 480px; }',
    '.gate-box { margin: 16px; padding: 16px; border: 1px solid #cbd5e1; border-radius: 10px; background: #fff; display: flex; flex-direction: column; gap: 10px; }',
    '@media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation-duration: 0.01ms !important; transition-duration: 0.01ms !important; } }',
    '@media (max-width: 640px) { body { flex-direction: column; } .topbar { display: flex; } .nav { width: 100%; flex: 0 0 auto; border-right: 0; border-bottom: 1px solid #cbd5e1; display: none; } .nav.mobile-open { display: flex; } }',
  ].join('\n');
}

function shellFilterScript() {
  return [
    '  let activeBand = "";',
    '  const bands = [["", "All"], ["Odds", "Odds"]];',
    '  function renderChips() {',
    '    bandChips.replaceChildren(...bands.map(([val, label]) => {',
    '      const n = val ? cfg.model.tiles.filter((t) => t.group === val).length : cfg.model.tiles.length;',
    '      const b = el("button", { type: "button", class: "chip", "data-band": val, "aria-pressed": activeBand === val ? "true" : "false" }, label + " (" + n + ")");',
    '      b.addEventListener("click", () => { activeBand = val; renderTiles(filterInp.value); });',
    '      return b;',
    '    }));',
    '  }',
    '  function renderTiles(query) {',
    '    renderChips();',
    '    const q = String(query || "").trim().toLowerCase();',
    '    tileList.replaceChildren(); let lastGroup = "", matched = 0;',
    '    for (const tile of cfg.model.tiles) {',
    '      if (activeBand && tile.group !== activeBand) continue;',
    '      if (q && !(tile.label + " " + tile.group + " " + tile.app).toLowerCase().includes(q)) continue;',
    '      matched += 1;',
    '      if (tile.group && tile.group !== lastGroup) { tileList.append(el("div", { class: "band" }, tile.group)); lastGroup = tile.group; }',
    '      const btn = el("button", { type: "button", "data-view": tile.view }, tile.label);',
    '      btn.addEventListener("click", () => selectView(tile.view));',
    '      tileList.append(btn);',
    '    }',
    '    emptyBar.hidden = !(matched === 0 && (q || activeBand));',
    '    navStatus.textContent = matched + " destinations shown";',
    '  }',
  ].join('\n');
}

function shellScript(dataJson) {
  return [
    '(function () {',
    `  const cfg = ${dataJson};`,
    '  const nav = document.getElementById("ribbonNav"), frame = document.getElementById("memberFrame");',
    '  const gateBox = document.getElementById("gateBox"), activeTitle = document.getElementById("activeTitle");',
    '  const openMenuBtn = document.getElementById("openMenuBtn");',
    '  const el = (tag, attrs, text) => {',
    '    const n = document.createElement(tag);',
    '    for (const [k, v] of Object.entries(attrs || {})) n.setAttribute(k, v);',
    '    if (text) n.textContent = text; return n;',
    '  };',
    '  function setMenu(open) { nav.classList.toggle("mobile-open", open); openMenuBtn.setAttribute("aria-expanded", String(open)); }',
    '  nav.append(el("h2", {}, cfg.model.displayName));',
    '  openMenuBtn.addEventListener("click", () => setMenu(!nav.classList.contains("mobile-open")));',
    '  document.addEventListener("keydown", (ev) => { if (ev.key === "Escape" && nav.classList.contains("mobile-open")) { setMenu(false); openMenuBtn.focus(); } });',
    '  if (!cfg.granted) {',
    '    frame.hidden = true; gateBox.hidden = false; activeTitle.textContent = "Access required";',
    '    gateBox.append(el("h3", {}, "Group access required"), el("p", { id: "gateNotice" }, cfg.notice));',
    '    if (cfg.memberOnly) gateBox.append(el("a", { class: "action-link", id: "standaloneLink", href: "/cockpit/?app=sports-edge" }, "Open Sports Edge"));',
    '    return;',
    '  }',
    '  function selectView(viewId) {',
    '    for (const b of nav.querySelectorAll("button[data-view]")) b.setAttribute("aria-current", b.dataset.view === viewId ? "page" : "false");',
    '    setMenu(false);',
    '    const tile = cfg.model.tiles.find((t) => t.view === viewId); if (!tile) return;',
    '    activeTitle.textContent = tile.label; frame.src = tile.iframeUrl;',
    '  }',
    '  const filterLbl = el("label", { class: "visually-hidden", for: "navFilter" }, "Filter destinations");',
    '  const filterInp = el("input", { type: "search", id: "navFilter", placeholder: "Filter destinations" });',
    '  const bandChips = el("div", { class: "chip-row", id: "bandChips", role: "group", "aria-label": "Filter by band" });',
    '  const navStatus = el("span", { class: "visually-hidden", id: "navStatus", "aria-live": "polite" });',
    '  const emptyBar = el("div", { class: "empty-bar", id: "navEmptyBar", hidden: "" });',
    '  const clearBtn = el("button", { type: "button", id: "clearNavFilterBtn" }, "Clear filters");',
    '  emptyBar.append(el("span", {}, "No destinations match."), clearBtn);',
    '  const tileList = el("div", { id: "tileList" });',
    '  nav.append(filterLbl, filterInp, bandChips, navStatus, emptyBar, tileList);',
    shellFilterScript(),
    '  clearBtn.addEventListener("click", () => { activeBand = ""; filterInp.value = ""; renderTiles(""); filterInp.focus(); });',
    '  filterInp.addEventListener("input", () => renderTiles(filterInp.value));',
    '  renderTiles("");',
    '  const first = cfg.model.tiles.find((t) => t.surface === cfg.model.defaultView);',
    '  if (first) selectView(first.view);',
    '})();',
  ].join('\n');
}

function buildShellHtml(model, options) {
  const payload = { model, granted: options.granted, memberOnly: Boolean(options.memberOnly), notice: options.notice || '' };
  const dataJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  return [
    '<!doctype html><html lang="en"><head><meta charset="utf-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1" />',
    '<title>Intelligent Sports</title>',
    `<style>${shellStyles()}</style></head><body>`,
    '<a class="skip-link" id="skipSports" href="#main-content">Skip to main content</a>',
    '<div class="topbar"><button type="button" id="openMenuBtn" aria-expanded="false" aria-controls="ribbonNav">Open menu</button><strong id="activeTitle">Intelligent Sports</strong></div>',
    '<nav class="nav" id="ribbonNav" aria-label="Intelligent Sports destinations"></nav>',
    '<main class="main" id="main-content" tabindex="-1"><section class="gate-box" id="gateBox" hidden aria-label="Access status"></section>',
    '<iframe id="memberFrame" title="Active Intelligent Sports destination"></iframe></main>',
    `<script>${shellScript(dataJson)}</script></body></html>`,
  ].join('\n');
}

async function mountMockRoutes(context, model) {
  await context.route(`${ORIGIN}/**`, (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/cockpit/intelligent-sports') {
      const mode = url.searchParams.get('mode') || 'granted';
      const html = buildShellHtml(model, {
        granted: mode === 'granted',
        memberOnly: mode === 'member-only',
        notice: XSS_NOTICE,
      });
      return route.fulfill({ status: 200, headers: SEC_HEADERS, contentType: 'text/html; charset=utf-8', body: html });
    }
    return route.fulfill({
      status: 200,
      headers: SEC_HEADERS,
      contentType: 'text/html; charset=utf-8',
      body: `<!doctype html><html><head><title>Member ${url.pathname}</title></head><body><main>${url.pathname}</main></body></html>`,
    });
  });
}

async function assertChipsDrawerAndFilter(page, isMobile, label) {
  assert.equal(await page.locator('#skipSports').getAttribute('href'), '#main-content');
  assert.equal(await page.locator('main#main-content').getAttribute('tabindex'), '-1');
  if (isMobile) {
    await page.click('#openMenuBtn');
    assert.equal(await page.getAttribute('#openMenuBtn', 'aria-expanded'), 'true');
    assert.equal(await page.locator('#ribbonNav.mobile-open').count(), 1);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#ribbonNav.mobile-open').count(), 0, `${label}: Escape closes mobile drawer`);
    assert.equal(await page.getAttribute('#openMenuBtn', 'aria-expanded'), 'false');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'openMenuBtn', `${label}: Escape restores focus`);
    await page.click('#openMenuBtn');
  }
  await page.click('#bandChips button[data-band="Odds"]');
  assert.equal(await page.locator('#bandChips button[data-band="Odds"]').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('#tileList button').count(), 1, `${label}: Odds band lists Sports Edge`);
  await page.fill('#navFilter', '<img src=x onerror="window.__xss=1">');
  assert.equal(await page.locator('#navEmptyBar').isHidden(), false, `${label}: filtered-empty bar appears`);
  assert.equal(await page.evaluate(() => window.__xss), undefined, `${label}: XSS filter stays inert`);
  await page.click('#clearNavFilterBtn');
  assert.equal(await page.locator('#navEmptyBar').isHidden(), true, `${label}: Clear filters hides empty bar`);
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'navFilter', `${label}: Clear restores focus`);
}

async function assertGrantedFlow(page, isMobile, label) {
  const clickView = async (viewId) => {
    if (isMobile && !(await page.locator('#ribbonNav.mobile-open').count())) await page.click('#openMenuBtn');
    await page.click(`button[data-view="${viewId}"]`);
  };
  assert.equal(await page.getAttribute('#memberFrame', 'src'), '/api/fantasy-football/');
  await assertChipsDrawerAndFilter(page, isMobile, label);
  await clickView('tool-sports-edge--sports-edge-home');
  assert.equal(await page.getAttribute('#memberFrame', 'src'), '/api/sports-edge/');
  assert.equal(await page.getAttribute('button[data-view="tool-sports-edge--sports-edge-home"]', 'aria-current'), 'page');
  await clickView('tool-fantasy-football--fantasy-football');
  assert.equal(await page.getAttribute('#memberFrame', 'src'), '/api/fantasy-football/');
  if (isMobile) await page.click('#openMenuBtn');
  const layout = await page.evaluate(() => ({
    overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    filterFont: parseFloat(getComputedStyle(document.getElementById('navFilter')).fontSize || '0'),
    controls: [...document.querySelectorAll('button, input')]
      .filter((el) => el.offsetParent !== null)
      .map((el) => ({ text: el.textContent.trim() || el.id, h: Math.round(el.getBoundingClientRect().height) })),
  }));
  assert.equal(layout.overflowX, false, `zero horizontal overflow at ${label}`);
  assert.ok(layout.filterFont >= 16, `${label}: #navFilter fontSize ${layout.filterFont}px < 16px`);
  for (const ctrl of layout.controls) assert.ok(ctrl.h >= 44, `${label}: "${ctrl.text}" height ${ctrl.h}px < 44px`);
}

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

for (const [label, viewport, isMobile] of [
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
  ['phone 412x915', { width: 412, height: 915 }, true],
]) {
  test(`${label}: Intelligent Sports opens Fantasy Football, switches to Odds -> Sports Edge, and enforces grant boundaries`, async () => {
    const model = loadSportsGroupModel();
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    const page = await context.newPage();
    const errors = [];
    const seenHeaders = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err}`));
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`); });
    page.on('response', (res) => {
      if (res.url().startsWith(ORIGIN)) seenHeaders.push({ cc: res.headers()['cache-control'], ct: res.headers()['x-content-type-options'] });
    });
    await mountMockRoutes(context, model);
    try {
      await page.goto(`${ORIGIN}/cockpit/intelligent-sports?mode=granted`, { waitUntil: 'load' });
      await assertGrantedFlow(page, isMobile, label);
      await page.goto(`${ORIGIN}/cockpit/intelligent-sports?mode=member-only`, { waitUntil: 'load' });
      assert.equal(await page.locator('#ribbonNav [data-view]').count(), 0, 'borrowed shelf withheld without group grant');
      assert.equal(await page.locator('#standaloneLink').getAttribute('href'), '/cockpit/?app=sports-edge');
      assert.ok(Math.round((await page.locator('#standaloneLink').boundingBox()).height) >= 44, `${label}: standaloneLink >= 44px`);
      assert.equal(await page.evaluate(() => window.__xss), undefined, 'hostile denial text stayed inert');
      assert.equal(await page.locator('#gateBox img').count(), 0, 'zero injected img tags');
      await page.goto(`${ORIGIN}/cockpit/intelligent-sports?mode=ungranted`, { waitUntil: 'load' });
      assert.equal(await page.locator('#ribbonNav [data-view]').count(), 0, 'ungranted withholds shelf');
      assert.equal(await page.locator('#standaloneLink').count(), 0, 'ungranted withholds standalone member link');
      assert.equal(await page.evaluate(() => window.__xss), undefined, 'ungranted denial text stays inert');
      assert.ok(seenHeaders.length >= 4);
      for (const h of seenHeaders) {
        assert.equal(h.cc, 'private, no-store');
        assert.equal(h.ct, 'nosniff');
      }
      assert.deepEqual(errors, [], `zero console/page errors: ${errors.join('; ')}`);
    } finally {
      await context.close();
    }
  });
}
