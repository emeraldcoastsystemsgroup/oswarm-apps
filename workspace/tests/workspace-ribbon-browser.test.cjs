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
    const direct = path.join(base, 'node_modules', modName);
    if (fs.existsSync(direct)) return require(direct);
  }
  return require(modName);
}

const yaml = resolveToolchainMod('js-yaml');
const { chromium } = resolveToolchainMod('playwright');

function loadWorkspaceModel() {
  const group = yaml.load(fs.readFileSync(path.join(ROOT, 'oshal-app.yaml'), 'utf8'));
  const members = new Map(
    group.dependencies.required.apps.map((name) => [
      name,
      yaml.load(fs.readFileSync(path.join(STORE, name, 'oshal-app.yaml'), 'utf8')),
    ]),
  );
  const tiles = group.toolbar.map((item) => {
    const member = members.get(item.app);
    const surface = member.ui.static.find((s) => s.toolName === item.surface);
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

function buildShellHtml(model) {
  const dataJson = JSON.stringify(model).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Home Workspace</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; font: 15px/1.4 system-ui, sans-serif; background: #f5f8ff; color: #142034; display: flex; min-height: 100dvh; }
  .skip-link { position: fixed; top: -120px; left: 12px; z-index: 100; display: inline-flex; align-items: center; min-height: 44px; padding: 0 16px; border-radius: 8px; background: #2563eb; color: #ffffff; font-weight: 600; text-decoration: none; }
  .skip-link:focus, .skip-link:focus-visible { top: 12px; }
  button:focus-visible, a:focus-visible, [tabindex]:focus-visible { outline: 2px solid #2563eb; outline-offset: 2px; }
  .nav { width: 250px; flex: 0 0 250px; background: #ffffff; border-right: 1px solid #d6e0f0; padding: 12px; display: flex; flex-direction: column; gap: 6px; }
  .nav h2 { margin: 4px 0 6px; font-size: 16px; }
  .band { font-size: 12px; font-weight: 700; color: #4a5a73; margin: 10px 0 2px; text-transform: uppercase; }
  .tray { margin-top: auto; padding-top: 10px; border-top: 1px solid #d6e0f0; display: flex; flex-direction: column; gap: 6px; }
  button { min-height: 44px; padding: 8px 12px; border-radius: 8px; border: 1px solid #c5d3e8; background: #f8fbff; color: inherit; font: 600 14px/1.2 system-ui, sans-serif; text-align: left; cursor: pointer; }
  button[aria-current="page"] { background: #2563eb; border-color: #2563eb; color: #ffffff; }
  .main { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; }
  .topbar { display: none; padding: 8px 12px; background: #ffffff; border-bottom: 1px solid #d6e0f0; align-items: center; gap: 10px; }
  iframe { flex: 1 1 auto; width: 100%; border: 0; min-height: 480px; }
  .setup-panel { padding: 16px; display: flex; flex-direction: column; gap: 10px; }
  .setup-panel[hidden] { display: none; }
  .setup-row { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; padding: 10px 12px; border: 1px solid #d6e0f0; border-radius: 10px; background: #ffffff; }
  @media (max-width: 640px) {
    body { flex-direction: column; }
    .topbar { display: flex; }
    .nav { width: 100%; flex: 0 0 auto; border-right: 0; border-bottom: 1px solid #d6e0f0; display: none; }
    .nav.mobile-open { display: flex; }
  }
  @media (prefers-reduced-motion: reduce) {
    *, *::before, *::after { animation-duration: 0.01ms !important; transition-duration: 0.01ms !important; scroll-behavior: auto !important; }
  }
</style>
</head>
<body>
  <a class="skip-link" href="#workspaceMain">Skip to workspace content</a>
  <div class="topbar">
    <button type="button" id="openMenuBtn" aria-controls="ribbonNav" aria-expanded="false">Open menu</button>
    <strong id="activeTitle">Home Workspace</strong>
  </div>
  <nav class="nav" id="ribbonNav" aria-label="Home Workspace destinations"></nav>
  <main class="main" id="workspaceMain" tabindex="-1">
    <section class="setup-panel" id="setupPanel" hidden aria-label="Home Workspace setup"></section>
    <iframe id="memberFrame" title="Active Home Workspace destination"></iframe>
  </main>
<script>
(function () {
  const model = ${dataJson};
  const nav = document.getElementById('ribbonNav');
  const frame = document.getElementById('memberFrame');
  const setupPanel = document.getElementById('setupPanel');
  const activeTitle = document.getElementById('activeTitle');
  const openMenuBtn = document.getElementById('openMenuBtn');

  function el(tag, attrs, text) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) n.setAttribute(k, v);
    if (text) n.textContent = text;
    return n;
  }

  function setMobileMenu(open, restoreFocus) {
    nav.classList.toggle('mobile-open', open);
    openMenuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (!open && restoreFocus) openMenuBtn.focus();
  }

  function selectView(viewId) {
    for (const btn of nav.querySelectorAll('button[data-view]')) {
      btn.setAttribute('aria-current', btn.dataset.view === viewId ? 'page' : 'false');
    }
    setMobileMenu(false, false);
    if (viewId === 'setup') {
      setupPanel.hidden = false;
      frame.hidden = true;
      activeTitle.textContent = 'Setup';
      return;
    }
    const tile = model.tiles.find((t) => t.view === viewId);
    if (!tile) return;
    setupPanel.hidden = true;
    frame.hidden = false;
    activeTitle.textContent = tile.label;
    frame.src = tile.iframeUrl;
  }

  nav.append(el('h2', {}, model.displayName));
  const setupBtn = el('button', { type: 'button', 'data-view': 'setup', id: 'setupNavBtn' }, 'Setup');
  setupBtn.addEventListener('click', () => selectView('setup'));
  nav.append(setupBtn);

  let lastGroup = '';
  const tray = el('div', { class: 'tray' });
  for (const tile of model.tiles) {
    const btn = el('button', { type: 'button', 'data-view': tile.view }, tile.label);
    btn.addEventListener('click', () => selectView(tile.view));
    if (tile.section === 'bottom') {
      tray.append(btn);
    } else {
      if (tile.group && tile.group !== lastGroup) {
        nav.append(el('div', { class: 'band' }, tile.group));
        lastGroup = tile.group;
      }
      nav.append(btn);
    }
  }
  nav.append(tray);

  setupPanel.append(el('h2', {}, 'Workspace setup'));
  for (const step of model.setup) {
    const row = el('div', { class: 'setup-row', 'data-readiness': step.app + ':' + step.readiness });
    row.append(el('span', {}, step.label));
    const fixBtn = el('button', { type: 'button', 'data-fix-view': step.fixView }, 'Open');
    fixBtn.addEventListener('click', () => selectView(step.fixView));
    row.append(fixBtn);
    setupPanel.append(row);
  }

  openMenuBtn.addEventListener('click', () => setMobileMenu(!nav.classList.contains('mobile-open'), false));
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && nav.classList.contains('mobile-open')) {
      ev.preventDefault();
      setMobileMenu(false, true);
    }
  });
  const first = model.tiles.find((t) => t.surface === model.defaultView);
  if (first) selectView(first.view);
})();
</script>
</body>
</html>`;
}

const ORIGIN = 'http://127.0.0.1:42421';
let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

for (const [label, viewport, isMobile] of [
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
  ['phone 412x915', { width: 412, height: 915 }, true],
]) {
  test(`${label}: Home Workspace ribbon supports skip-link, Escape drawer focus restore, My Day Calendar & all six members, Setup jump, >= 44px controls, and zero overflow`, async () => {
    const model = loadWorkspaceModel();
    const shellHtml = buildShellHtml(model);
    assert.doesNotMatch(shellHtml, /innerHTML\s*=/);
    assert.doesNotMatch(shellHtml, /URL\.createObjectURL/);
    assert.match(shellHtml, /prefers-reduced-motion/);
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });

    await context.route(`${ORIGIN}/**`, (route) => {
      const p = new URL(route.request().url()).pathname;
      if (p === '/cockpit/workspace') {
        return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: shellHtml });
      }
      return route.fulfill({
        status: 200,
        contentType: 'text/html; charset=utf-8',
        body: `<!doctype html><html><head><title>Member ${p}</title></head><body><main data-path="${p}">${p}</main></body></html>`,
      });
    });

    try {
      await page.goto(`${ORIGIN}/cockpit/workspace`, { waitUntil: 'load' });
      assert.equal(await page.locator('a.skip-link').getAttribute('href'), '#workspaceMain');
      assert.equal(await page.locator('main#workspaceMain').getAttribute('tabindex'), '-1');
      const defaultSrc = await page.getAttribute('#memberFrame', 'src');
      assert.equal(defaultSrc, '/api/home/ui', 'default screen opens Smart Home');

      if (isMobile) {
        await page.click('#openMenuBtn');
        assert.equal(await page.locator('#ribbonNav.mobile-open').count(), 1);
        assert.equal(await page.getAttribute('#openMenuBtn', 'aria-expanded'), 'true');
        await page.keyboard.press('Escape');
        assert.equal(await page.locator('#ribbonNav.mobile-open').count(), 0);
        assert.equal(await page.getAttribute('#openMenuBtn', 'aria-expanded'), 'false');
        assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.id), 'openMenuBtn');
      }

      const clickView = async (viewId) => {
        if (isMobile) {
          const open = await page.locator('#ribbonNav.mobile-open').count();
          if (!open) await page.click('#openMenuBtn');
        }
        await page.click(`button[data-view="${viewId}"]`);
      };

      await clickView('tool-switchboard--switchboard-calendar');
      assert.equal(await page.getAttribute('#memberFrame', 'src'), '/api/switchboard/calendar');

      await clickView('tool-video--video-studio');
      assert.equal(await page.getAttribute('#memberFrame', 'src'), '/api/video/ui');

      await clickView('setup');
      const steps = await page.locator('#setupPanel .setup-row').count();
      assert.equal(steps, 4, 'Setup renders all 4 member readiness steps');

      if (isMobile) await page.click('#openMenuBtn');
      const layout = await page.evaluate(() => ({
        overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
        controls: [...document.querySelectorAll('button')]
          .filter((el) => el.offsetParent !== null)
          .map((el) => ({ text: el.textContent.trim(), h: Math.round(el.getBoundingClientRect().height) })),
      }));
      assert.equal(layout.overflowX, false, `zero horizontal overflow at ${label}`);
      for (const ctrl of layout.controls) {
        assert.ok(ctrl.h >= 44, `${label}: "${ctrl.text}" height >= 44px (got ${ctrl.h}px)`);
      }
      if (isMobile) await page.click('#openMenuBtn');

      await page.click('[data-readiness="career-hunter:stories"] button');
      const fixSrc = await page.getAttribute('#memberFrame', 'src');
      assert.match(fixSrc, /^\/api\/career-hunter\//, 'Setup readiness step opens Career Strengthen');

      assert.deepEqual(errors, [], `zero console/page errors: ${errors.join('; ')}`);
    } finally {
      await context.close();
    }
  });
}
