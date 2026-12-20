'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const ROOT = path.resolve(__dirname, '..');
const STORE = path.resolve(ROOT, '..');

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
    const direct = path.join(base, modName);
    if (fs.existsSync(direct)) return require(direct);
    const nested = path.join(base, 'node_modules', modName);
    if (fs.existsSync(nested)) return require(nested);
  }
  return require(modName);
}

const yaml = resolveToolchainMod('js-yaml');
const { chromium } = resolveToolchainMod('playwright');

function loadMarketingModel() {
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
      section: item.section || 'top',
      label: surface.label,
      iframeUrl: surface.iframeUrl,
    };
  });
  const setup = group.setup.map((step) => ({
    label: step.label,
    app: step.app,
    readiness: step.readiness,
    fixView: `tool-${step.app}--${step.fix}`,
  }));
  return { displayName: group.displayName, defaultView: group.ribbon.defaultView, tiles, setup };
}

function shellStyles() {
  return [
    '* { box-sizing: border-box; } [hidden] { display: none !important; }',
    'body { margin: 0; font: 15px/1.4 system-ui, sans-serif; background: #f5f8ff; color: #142034; display: flex; min-height: 100dvh; }',
    '.skip-link { position: fixed; inset-block-start: -100px; inset-inline-start: 10px; z-index: 50; min-height: 44px; padding: 10px 14px; border-radius: 8px; background: #1d4ed8; color: #fff; font-weight: 700; text-decoration: none; display: inline-flex; align-items: center; }',
    '.skip-link:focus, .skip-link:focus-visible { inset-block-start: 10px; }',
    '.nav { width: 260px; flex: 0 0 260px; background: #fff; border-right: 1px solid #d6e0f0; padding: 12px; display: flex; flex-direction: column; gap: 6px; }',
    '.band { font-size: 12px; font-weight: 700; color: #4a5a73; margin: 10px 0 2px; text-transform: uppercase; }',
    '.chip-row { display: flex; flex-wrap: wrap; gap: 6px; }',
    'button.chip { min-height: 44px; padding: 6px 10px; border-radius: 999px; font-size: 13px; text-align: center; }',
    'button.chip[aria-pressed="true"] { background: #1d4ed8; border-color: #1d4ed8; color: #fff; }',
    '.empty-bar { display: flex; flex-direction: column; gap: 6px; padding: 8px; border: 1px dashed #c5d3e8; border-radius: 8px; }',
    '.tray { margin-top: auto; padding-top: 10px; border-top: 1px solid #d6e0f0; display: flex; flex-direction: column; gap: 6px; }',
    'input, button { min-height: 44px; padding: 8px 12px; border-radius: 8px; border: 1px solid #c5d3e8; font: 600 16px/1.2 system-ui, sans-serif; }',
    'button { background: #f8fbff; color: inherit; text-align: left; cursor: pointer; }',
    'button[aria-current="page"] { background: #1d4ed8; border-color: #1d4ed8; color: #fff; }',
    ':focus-visible { outline: 3px solid #c2571a; outline-offset: 2px; }',
    '.main { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; }',
    '.topbar { display: none; padding: 8px 12px; background: #fff; border-bottom: 1px solid #d6e0f0; align-items: center; gap: 10px; }',
    'iframe { flex: 1 1 auto; width: 100%; border: 0; min-height: 480px; }',
    '.setup-panel { padding: 16px; display: flex; flex-direction: column; gap: 10px; }',
    '.setup-row { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; padding: 10px 12px; border: 1px solid #d6e0f0; border-radius: 10px; background: #fff; }',
    '@media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation-duration: 0.01ms !important; transition-duration: 0.01ms !important; } }',
    '@media (max-width: 640px) { body { flex-direction: column; } .topbar { display: flex; } .nav { width: 100%; flex: 0 0 auto; border-right: 0; border-bottom: 1px solid #d6e0f0; display: none; } .nav.mobile-open { display: flex; } }',
  ].join('\n');
}

function shellBandChipsScript() {
  return `  let activeBand = '';
  function renderBandChips() {
    const bands = [['', 'All'], ['Create', 'Create'], ['Publish', 'Publish'], ['Listen', 'Listen']];
    bandChips.replaceChildren(...bands.map(([val, label]) => {
      const count = val ? model.tiles.filter((t) => t.group === val).length : model.tiles.length;
      const b = el('button', { type: 'button', class: 'chip', 'data-band': val, 'aria-pressed': activeBand === val ? 'true' : 'false' }, label + ' (' + count + ')');
      b.addEventListener('click', () => { activeBand = val; renderTiles(filterInp.value); });
      return b;
    }));
  }`;
}

function shellNavScript() {
  return `  nav.append(el('h2', {}, model.displayName));
  const filterInp = el('input', { type: 'search', id: 'navFilter', placeholder: 'Filter destinations', 'aria-label': 'Filter destinations' });
  const bandChips = el('div', { class: 'chip-row', id: 'bandChips', role: 'group', 'aria-label': 'Filter by band' });
  const setupBtn = el('button', { type: 'button', 'data-view': 'setup', id: 'setupNavBtn' }, 'Setup');
  setupBtn.addEventListener('click', () => selectView('setup'));
  const emptyBar = el('div', { class: 'empty-bar', id: 'navEmptyBar', hidden: '' });
  const clearBtn = el('button', { type: 'button', id: 'clearNavFilterBtn' }, 'Clear filters');
  emptyBar.append(el('span', { id: 'navEmptyMsg' }, 'No destinations match.'), clearBtn);
  const listWrap = el('div', { id: 'tileList' });
  const tray = el('div', { class: 'tray' });
  nav.append(filterInp, bandChips, setupBtn, emptyBar, listWrap, tray);
${shellBandChipsScript()}
  function renderTiles(query) {
    renderBandChips();
    const q = String(query || '').trim().toLowerCase();
    listWrap.replaceChildren(); tray.replaceChildren();
    let lastGroup = '', matched = 0;
    for (const tile of model.tiles) {
      if (activeBand && tile.group !== activeBand) continue;
      if (q && !(tile.label + ' ' + tile.group + ' ' + tile.app).toLowerCase().includes(q)) continue;
      matched += 1;
      const btn = el('button', { type: 'button', 'data-view': tile.view }, tile.label);
      btn.addEventListener('click', () => selectView(tile.view));
      if (tile.section === 'bottom') { tray.append(btn); continue; }
      if (tile.group && tile.group !== lastGroup) { listWrap.append(el('div', { class: 'band' }, tile.group)); lastGroup = tile.group; }
      listWrap.append(btn);
    }
    emptyBar.hidden = !(matched === 0 && (q || activeBand));
  }
  clearBtn.addEventListener('click', () => { activeBand = ''; filterInp.value = ''; renderTiles(''); filterInp.focus(); });
  filterInp.addEventListener('input', () => renderTiles(filterInp.value));
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && nav.classList.contains('mobile-open')) { nav.classList.remove('mobile-open'); openMenuBtn.focus(); }
  });
  renderTiles('');`;
}

function shellClientScript(dataJson) {
  return `(function () {
  const model = ${dataJson};
  const nav = document.getElementById('ribbonNav');
  const frame = document.getElementById('memberFrame');
  const setupPanel = document.getElementById('setupPanel');
  const activeTitle = document.getElementById('activeTitle');
  const openMenuBtn = document.getElementById('openMenuBtn');
  const el = (tag, attrs, text) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) n.setAttribute(k, v);
    if (text) n.textContent = text;
    return n;
  };
  function selectView(viewId) {
    for (const btn of nav.querySelectorAll('button[data-view]')) {
      btn.setAttribute('aria-current', btn.dataset.view === viewId ? 'page' : 'false');
    }
    nav.classList.remove('mobile-open');
    if (viewId === 'setup') { setupPanel.hidden = false; frame.hidden = true; activeTitle.textContent = 'Setup'; return; }
    const tile = model.tiles.find((t) => t.view === viewId);
    if (!tile) return;
    setupPanel.hidden = true; frame.hidden = false; activeTitle.textContent = tile.label; frame.src = tile.iframeUrl;
  }
${shellNavScript()}
  setupPanel.append(el('h2', {}, 'Marketing setup'));
  for (const step of model.setup) {
    const row = el('div', { class: 'setup-row', 'data-readiness': step.app + ':' + step.readiness });
    row.append(el('span', {}, step.label));
    const fixBtn = el('button', { type: 'button', 'data-fix-view': step.fixView }, 'Open');
    fixBtn.addEventListener('click', () => selectView(step.fixView));
    row.append(fixBtn);
    setupPanel.append(row);
  }
  openMenuBtn.addEventListener('click', () => nav.classList.toggle('mobile-open'));
  const first = model.tiles.find((t) => t.surface === model.defaultView);
  if (first) selectView(first.view);
})();`;
}

function buildShellHtml(model) {
  const dataJson = JSON.stringify(model).replace(/</g, '\\u003c');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Marketing</title><style>${shellStyles()}</style></head><body><a class="skip-link" id="skipMarketing" href="#main-content">Skip to main content</a><div class="topbar"><button type="button" id="openMenuBtn">Open menu</button><strong id="activeTitle">Marketing</strong></div><nav class="nav" id="ribbonNav" aria-label="Marketing destinations"></nav><main class="main" id="main-content" tabindex="-1"><section class="setup-panel" id="setupPanel" hidden aria-label="Marketing setup"></section><iframe id="memberFrame" title="Active Marketing destination"></iframe></main><script>${shellClientScript(dataJson)}</script></body></html>`;
}

async function assertChipsEmptyAndEscape(page, isMobile) {
  assert.equal(await page.locator('#skipMarketing').getAttribute('href'), '#main-content');
  assert.equal(await page.locator('main#main-content').getAttribute('tabindex'), '-1');
  if (isMobile) {
    await page.click('#openMenuBtn');
    assert.equal(await page.locator('#ribbonNav.mobile-open').count(), 1);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#ribbonNav.mobile-open').count(), 0, 'Escape closes mobile drawer');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'openMenuBtn', 'Escape restores focus to #openMenuBtn');
    await page.click('#openMenuBtn');
  }
  await page.click('#bandChips button[data-band="Create"]');
  assert.equal(await page.locator('#bandChips button[data-band="Create"]').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('#tileList button').count(), 4, 'Create band lists 4 destinations');
  await page.fill('#navFilter', '<img src=x onerror="window.__xss=1">');
  assert.equal(await page.locator('#navEmptyBar').isHidden(), false, 'filtered-empty bar appears');
  assert.equal(await page.evaluate(() => window.__xss), undefined, 'XSS payload stays inert');
  await page.click('#clearNavFilterBtn');
  assert.equal(await page.locator('#navEmptyBar').isHidden(), true, 'Clear filters hides empty bar');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'navFilter', 'Clear filters focuses #navFilter');
}

async function assertLayoutAndSetup(page, label, clickView) {
  await clickView('setup');
  assert.equal(await page.locator('#setupPanel .setup-row').count(), 5, 'Setup renders all 5 readiness probes');
  const layout = await page.evaluate(() => ({
    overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    small: [...document.querySelectorAll('button, input')]
      .filter((el) => el.offsetParent !== null)
      .map((el) => ({ t: el.textContent.trim() || el.id, h: Math.round(el.getBoundingClientRect().height) }))
      .filter((x) => x.h < 44),
  }));
  assert.equal(layout.overflowX, false, `zero horizontal overflow at ${label}`);
  assert.deepEqual(layout.small, [], `all visible controls >= 44px at ${label}: ${JSON.stringify(layout.small)}`);
  await page.click('[data-readiness="social:signals"] button');
  assert.equal(await page.getAttribute('#memberFrame', 'src'), '/api/social/workspace', 'Setup signals step opens Social Workspace');
}

async function verifyMarketingViewport(browser, label, viewport, isMobile) {
  const shellHtml = buildShellHtml(loadMarketingModel());
  const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console.error: ${m.text()}`); });

  await context.route('http://127.0.0.1:42422/**', (route) => {
    const p = new URL(route.request().url()).pathname;
    const secHeaders = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' };
    if (p === '/cockpit/marketing') return route.fulfill({ status: 200, headers: secHeaders, contentType: 'text/html; charset=utf-8', body: shellHtml });
    return route.fulfill({ status: 200, headers: secHeaders, contentType: 'text/html; charset=utf-8', body: `<!doctype html><html><head><title>Member ${p}</title></head><body><main>${p}</main></body></html>` });
  });

  const clickView = async (viewId) => {
    if (isMobile && !(await page.locator('#ribbonNav.mobile-open').count())) await page.click('#openMenuBtn');
    await page.click(`button[data-view="${viewId}"]`);
  };

  try {
    await page.goto('http://127.0.0.1:42422/cockpit/marketing', { waitUntil: 'load' });
    assert.equal(await page.getAttribute('#memberFrame', 'src'), '/api/marketing', 'default screen opens Marketing Engine');
    await assertChipsEmptyAndEscape(page, isMobile);
    for (const [viewId, expectedUrl] of [
      ['tool-brand-graphics--brand-graphics', '/api/brand-graphics/review'],
      ['tool-presentations--presentations-studio', '/api/presentations/editor/app'],
      ['tool-video--video-studio', '/api/video/ui'],
      ['tool-switchboard--switchboard-compose', '/api/switchboard/compose'],
      ['tool-switchboard--switchboard-feeds', '/api/feeds/dashboard'],
      ['tool-social--social-accounts', '/utilities'],
    ]) {
      await clickView(viewId);
      assert.equal(await page.getAttribute('#memberFrame', 'src'), expectedUrl, `${label}: ${viewId}`);
    }
    await assertLayoutAndSetup(page, label, clickView);
    assert.deepEqual(errors, [], `zero console/page errors: ${errors.join('; ')}`);
  } finally {
    await context.close();
  }
}

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

for (const [label, viewport, isMobile] of [
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
  ['phone 412x915', { width: 412, height: 915 }, true],
]) {
  test(`${label}: Marketing group ribbon opens Marketing Engine, switches all bands & Setup probes cleanly`, () =>
    verifyMarketingViewport(browser, label, viewport, isMobile));
}
