'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const ROOT = path.resolve(__dirname, '..');
const STORE = path.resolve(ROOT, '..');
const ORIGIN = 'http://127.0.0.1:42431';
const XSS_DETAIL = '<img src=x onerror="window.__xss=1"> 0 of 3 roles have a story';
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

function loadCareerGroupModel() {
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
  const setup = group.setup.map((step) => {
    const probe = members.get(step.app).readiness.find((r) => r.name === step.readiness);
    return {
      label: step.label,
      app: step.app,
      readiness: step.readiness,
      probePath: probe.path,
      fixView: `tool-${step.app}--${step.fix}`,
    };
  });
  return { displayName: group.displayName, defaultView: group.ribbon.defaultView, tiles, setup };
}

function shellStyles() {
  return [
    '* { box-sizing: border-box; } [hidden] { display: none !important; }',
    'body { margin: 0; font: 15px/1.4 system-ui, sans-serif; background: #f3f5f8; color: #142034; display: flex; min-height: 100dvh; }',
    '.visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }',
    '.skip-link { position: fixed; inset-block-start: -100px; inset-inline-start: 10px; z-index: 50; min-height: 44px; padding: 10px 14px; border-radius: 8px; background: #1d4ed8; color: #fff; font-weight: 700; text-decoration: none; display: inline-flex; align-items: center; }',
    '.skip-link:focus, .skip-link:focus-visible { inset-block-start: 10px; }',
    '.nav { width: 264px; flex: 0 0 264px; background: #fff; border-right: 1px solid #d6e0f0; padding: 12px; display: flex; flex-direction: column; gap: 6px; overflow-y: auto; }',
    '.nav h2 { margin: 4px 0 6px; font-size: 16px; }',
    '.band { font-size: 12px; font-weight: 700; color: #4a5a73; margin: 10px 0 2px; text-transform: uppercase; }',
    '.chip-row { display: flex; flex-wrap: wrap; gap: 6px; }',
    'button.chip { min-height: 44px; padding: 6px 10px; border-radius: 999px; font-size: 13px; text-align: center; }',
    'button.chip[aria-pressed="true"] { background: #1d4ed8; border-color: #1d4ed8; color: #fff; }',
    '.empty-bar { display: flex; flex-direction: column; gap: 6px; padding: 8px; border: 1px dashed #c5d3e8; border-radius: 8px; }',
    'input, button { min-height: 44px; padding: 8px 12px; border-radius: 8px; border: 1px solid #c5d3e8; font: 600 16px/1.2 system-ui, sans-serif; }',
    'button { background: #f8fbff; color: inherit; text-align: left; cursor: pointer; }',
    'button[aria-current="page"] { background: #1d4ed8; border-color: #1d4ed8; color: #fff; }',
    ':focus-visible { outline: 3px solid #c2571a; outline-offset: 2px; }',
    '.main { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; }',
    '.topbar { display: none; padding: 8px 12px; background: #fff; border-bottom: 1px solid #d6e0f0; align-items: center; gap: 10px; }',
    'iframe { flex: 1 1 auto; width: 100%; border: 0; min-height: 480px; }',
    '.setup-panel { padding: 16px; display: flex; flex-direction: column; gap: 10px; }',
    '.setup-row { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; padding: 10px 12px; border: 1px solid #d6e0f0; border-radius: 10px; background: #fff; }',
    '.setup-meta { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 1 200px; }',
    '.badge { font-size: 12px; font-weight: 700; color: #334155; }',
    '@media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation-duration: 0.01ms !important; transition-duration: 0.01ms !important; } }',
    '@media (max-width: 640px) { body { flex-direction: column; } .topbar { display: flex; } .nav { width: 100%; flex: 0 0 auto; border-right: 0; border-bottom: 1px solid #d6e0f0; display: none; } .nav.mobile-open { display: flex; } }',
  ].join('\n');
}

function shellNavFilterScript() {
  return [
    '  let activeBand = "";',
    '  const bands = [["", "All"], ["Job Search", "Job Search"], ["Resume", "Resume"], ["Presence", "Presence"], ["Configuration", "Configuration"]];',
    '  function renderChips() {',
    '    bandChips.replaceChildren(...bands.map(([val, label]) => {',
    '      const n = val ? model.tiles.filter((t) => t.group === val).length : model.tiles.length;',
    '      const b = el("button", { type: "button", class: "chip", "data-band": val, "aria-pressed": activeBand === val ? "true" : "false" }, label + " (" + n + ")");',
    '      b.addEventListener("click", () => { activeBand = val; renderTiles(filterInp.value); });',
    '      return b;',
    '    }));',
    '  }',
    '  function renderTiles(query) {',
    '    renderChips();',
    '    const q = String(query || "").trim().toLowerCase();',
    '    tileList.replaceChildren(); let lastGroup = "", matched = 0;',
    '    for (const tile of model.tiles) {',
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

function shellNavScript(dataJson) {
  return [
    '(async function () {',
    `  const model = ${dataJson};`,
    '  const nav = document.getElementById("ribbonNav"), frame = document.getElementById("memberFrame");',
    '  const setupPanel = document.getElementById("setupPanel"), activeTitle = document.getElementById("activeTitle");',
    '  const openMenuBtn = document.getElementById("openMenuBtn");',
    '  const el = (tag, attrs, text) => {',
    '    const n = document.createElement(tag);',
    '    for (const [k, v] of Object.entries(attrs || {})) n.setAttribute(k, v);',
    '    if (text) n.textContent = text; return n;',
    '  };',
    '  function setMenu(open) { nav.classList.toggle("mobile-open", open); openMenuBtn.setAttribute("aria-expanded", String(open)); }',
    '  function selectView(viewId) {',
    '    for (const b of nav.querySelectorAll("button[data-view]")) b.setAttribute("aria-current", b.dataset.view === viewId ? "page" : "false");',
    '    setMenu(false);',
    '    if (viewId === "setup") { setupPanel.hidden = false; frame.hidden = true; activeTitle.textContent = "Setup"; return; }',
    '    const tile = model.tiles.find((t) => t.view === viewId); if (!tile) return;',
    '    setupPanel.hidden = true; frame.hidden = false; activeTitle.textContent = tile.label; frame.src = tile.iframeUrl;',
    '  }',
    '  const filterLbl = el("label", { class: "visually-hidden", for: "navFilter" }, "Filter destinations");',
    '  const filterInp = el("input", { type: "search", id: "navFilter", placeholder: "Filter destinations" });',
    '  const bandChips = el("div", { class: "chip-row", id: "bandChips", role: "group", "aria-label": "Filter by band" });',
    '  const navStatus = el("span", { class: "visually-hidden", id: "navStatus", "aria-live": "polite" });',
    '  const setupBtn = el("button", { type: "button", "data-view": "setup", id: "setupNavBtn" }, "Setup");',
    '  setupBtn.addEventListener("click", () => selectView("setup"));',
    '  const emptyBar = el("div", { class: "empty-bar", id: "navEmptyBar", hidden: "" });',
    '  const clearBtn = el("button", { type: "button", id: "clearNavFilterBtn" }, "Clear filters");',
    '  emptyBar.append(el("span", {}, "No destinations match."), clearBtn);',
    '  const tileList = el("div", { id: "tileList" });',
    '  nav.append(el("h2", {}, model.displayName), filterLbl, filterInp, bandChips, navStatus, setupBtn, emptyBar, tileList);',
    shellNavFilterScript(),
    '  clearBtn.addEventListener("click", () => { activeBand = ""; filterInp.value = ""; renderTiles(""); filterInp.focus(); });',
    '  filterInp.addEventListener("input", () => renderTiles(filterInp.value));',
    '  openMenuBtn.addEventListener("click", () => setMenu(!nav.classList.contains("mobile-open")));',
    '  document.addEventListener("keydown", (ev) => { if (ev.key === "Escape" && nav.classList.contains("mobile-open")) { setMenu(false); openMenuBtn.focus(); } });',
    '  renderTiles(""); selectView("tool-" + model.defaultView);',
  ].join('\n');
}

function shellSetupScript() {
  return [
    '  setupPanel.append(el("h2", {}, "Intelligent Career setup"));',
    '  for (const step of model.setup) {',
    '    let status = "Cannot check", detail = "";',
    '    try {',
    '      const r = await fetch(step.probePath + "?probe=" + encodeURIComponent(step.readiness));',
    '      if (r.ok) { const j = await r.json(); status = j.ready === true ? "Done" : (j.ready === false ? "Needs attention" : "Cannot check"); detail = String(j.detail || ""); }',
    '    } catch (_) { status = "Cannot check"; }',
    '    const row = el("div", { class: "setup-row", "data-readiness": step.app + ":" + step.readiness, "data-status": status });',
    '    const meta = el("div", { class: "setup-meta" });',
    '    meta.append(el("strong", {}, step.label), el("span", { class: "badge" }, status + (detail ? " — " + detail : "")));',
    '    const fixBtn = el("button", { type: "button", "data-fix-view": step.fixView }, "Fix");',
    '    fixBtn.addEventListener("click", () => selectView(step.fixView));',
    '    row.append(meta, fixBtn); setupPanel.append(row);',
    '  }',
    '})();',
  ].join('\n');
}

function buildShellHtml(model) {
  const dataJson = JSON.stringify(model).replace(/</g, '\\u003c');
  return [
    '<!doctype html><html lang="en"><head><meta charset="utf-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1" />',
    '<title>Intelligent Career</title>',
    `<style>${shellStyles()}</style></head><body>`,
    '<a class="skip-link" id="skipCareer" href="#main-content">Skip to main content</a>',
    '<div class="topbar"><button type="button" id="openMenuBtn" aria-expanded="false" aria-controls="ribbonNav">Open menu</button><strong id="activeTitle">Intelligent Career</strong></div>',
    '<nav class="nav" id="ribbonNav" aria-label="Intelligent Career destinations"></nav>',
    '<main class="main" id="main-content" tabindex="-1"><section class="setup-panel" id="setupPanel" hidden aria-label="Intelligent Career setup"></section>',
    '<iframe id="memberFrame" title="Active Intelligent Career destination"></iframe></main>',
    `<script>${shellNavScript(dataJson)}\n${shellSetupScript()}</script></body></html>`,
  ].join('\n');
}

function mockProbeResponse(url) {
  const probe = url.searchParams.get('probe');
  if (probe === 'resume') return { status: 200, body: { ready: true, detail: 'Master résumé saved' } };
  if (probe === 'stories') return { status: 200, body: { ready: false, detail: XSS_DETAIL } };
  if (probe === 'signals') return { status: 200, body: { ready: 'yes', detail: 'Non-boolean answer stays unready' } };
  if (probe === 'materials') return { status: 503, body: { error: 'probe_temporarily_unavailable' } };
  return { status: 200, body: { ready: false, detail: 'Not completed yet' } };
}

async function mountMockRoutes(context, shellHtml, observedHeaders) {
  await context.route(`${ORIGIN}/**`, (route) => {
    const url = new URL(route.request().url());
    observedHeaders.push(url.pathname);
    if (url.pathname === '/cockpit/intelligent-career') {
      return route.fulfill({ status: 200, headers: SEC_HEADERS, contentType: 'text/html; charset=utf-8', body: shellHtml });
    }
    if (url.pathname.endsWith('/readiness') || url.pathname.endsWith('/resume/state')) {
      const mock = mockProbeResponse(url);
      return route.fulfill({ status: mock.status, headers: SEC_HEADERS, contentType: 'application/json', body: JSON.stringify(mock.body) });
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
  assert.equal(await page.locator('#skipCareer').getAttribute('href'), '#main-content');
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
  await page.click('#bandChips button[data-band="Resume"]');
  assert.equal(await page.locator('#bandChips button[data-band="Resume"]').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('#tileList button').count(), 5, `${label}: Resume band lists 5 destinations`);
  await page.fill('#navFilter', '<img src=x onerror="window.__xss=1">');
  assert.equal(await page.locator('#navEmptyBar').isHidden(), false, `${label}: filtered-empty bar appears`);
  assert.equal(await page.evaluate(() => window.__xss), undefined, `${label}: XSS filter stays inert`);
  await page.click('#clearNavFilterBtn');
  assert.equal(await page.locator('#navEmptyBar').isHidden(), true, `${label}: Clear filters hides empty bar`);
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'navFilter', `${label}: Clear restores focus to #navFilter`);
}

async function assertNavigationAndSetup(page, isMobile, label) {
  const clickView = async (viewId) => {
    if (isMobile && !(await page.locator('#ribbonNav.mobile-open').count())) await page.click('#openMenuBtn');
    await page.click(`button[data-view="${viewId}"]`);
  };
  assert.equal(await page.getAttribute('#memberFrame', 'src'), '/api/career-hunter/home');
  await assertChipsDrawerAndFilter(page, isMobile, label);
  for (const [viewId, expectedSrc] of [
    ['tool-career-hunter--career-goals', '/api/career-hunter/goals'],
    ['tool-career-hunter--career-interviews', '/api/career-hunter/interview'],
    ['tool-career-hunter--career-master-record', '/api/career-hunter/master-record-ui'],
    ['tool-portrait-studio--portrait-studio', '/api/portrait-studio/app'],
    ['tool-social--social-workspace', '/api/social/workspace'],
  ]) {
    await clickView(viewId);
    assert.equal(await page.getAttribute('#memberFrame', 'src'), expectedSrc, `${label}: ${viewId}`);
  }
  await clickView('setup');
  await page.locator('#setupPanel .setup-row').nth(4).waitFor({ state: 'visible' });
  assert.equal(await page.getAttribute('[data-readiness="career-hunter:resume"]', 'data-status'), 'Done');
  assert.equal(await page.getAttribute('[data-readiness="social:signals"]', 'data-status'), 'Cannot check');
  assert.equal(await page.getAttribute('[data-readiness="career-hunter:materials"]', 'data-status'), 'Cannot check');
  assert.equal(await page.evaluate(() => window.__xss), undefined, 'hostile probe detail stayed inert');
  assert.equal(await page.locator('#setupPanel img').count(), 0, 'zero injected img tags');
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
  if (isMobile) await page.click('#openMenuBtn');
  await page.click('[data-readiness="career-hunter:stories"] button');
  assert.equal(await page.getAttribute('#memberFrame', 'src'), '/api/career-hunter/strengthen-ui');
}

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

for (const [label, viewport, isMobile] of [
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
  ['phone 412x915', { width: 412, height: 915 }, true],
]) {
  test(`${label}: Intelligent Career ribbon navigates Goals, Interviews & members and renders fail-closed Setup`, async () => {
    const shellHtml = buildShellHtml(loadCareerGroupModel());
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    const page = await context.newPage();
    const errors = [];
    const seenResponses = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error' && !msg.text().includes('status of 503')) errors.push(`console.error: ${msg.text()}`);
    });
    page.on('response', (res) => {
      if (res.url().startsWith(ORIGIN)) seenResponses.push({ cc: res.headers()['cache-control'], ct: res.headers()['x-content-type-options'] });
    });
    await mountMockRoutes(context, shellHtml, []);
    try {
      await page.goto(`${ORIGIN}/cockpit/intelligent-career`, { waitUntil: 'load' });
      await assertNavigationAndSetup(page, isMobile, label);
      assert.ok(seenResponses.length >= 6, `${label}: observed member/readiness responses`);
      for (const h of seenResponses) {
        assert.equal(h.cc, 'private, no-store');
        assert.equal(h.ct, 'nosniff');
      }
      assert.deepEqual(errors, [], `zero console/page errors: ${errors.join('; ')}`);
    } finally {
      await context.close();
    }
  });
}
