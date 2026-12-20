'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const Module = require('node:module');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const STORE = path.resolve(ROOT, '..');
const TOOLCHAIN = path.resolve(process.env.STORE_CI_TOOLCHAIN || path.join(STORE, 'scripts', 'toolchain'));
const expressHome = path.join(TOOLCHAIN, 'node_modules', 'express');
const express = require(expressHome);
const { chromium } = require(path.join(TOOLCHAIN, 'node_modules', 'playwright'));

function loadCompiledExperience() {
  const resolve = Module._resolveFilename;
  Module._resolveFilename = function resolveExpress(req, ...rest) {
    return resolve.call(this, req === 'express' ? expressHome : req, ...rest);
  };
  try {
    const file = path.join(ROOT, 'routes', 'experience.js');
    delete require.cache[file];
    return require(file);
  } finally {
    Module._resolveFilename = resolve;
  }
}

const RENDER_SHELL_JS = `
(function () {
  var cfg = window.OSHAL_EXPERIENCE_CONFIG;
  var mount = document.getElementById('app');
  if (!cfg || !mount) return;
  function mk(tag, cls, text) {
    var el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined) el.textContent = text;
    return el;
  }
  var root = mk('div', 'full-swarm full-studio');
  var main = mk('main', 'studio-main');
  var top = mk('header', 'studio-top');
  top.append(mk('span', 'crumb', cfg.labels.studio));
  var topAction = mk('button', 'action primary', 'New Project');
  topAction.id = 'studio-open-dialog';
  topAction.type = 'button';
  top.append(topAction);

  var dlg = mk('dialog', 'dialog-backdrop');
  dlg.id = 'studio-dialog';
  var drawer = mk('div', 'drawer');
  var dlgClose = mk('button', 'action', 'Close drawer');
  dlgClose.id = 'studio-dialog-close';
  dlgClose.type = 'button';
  drawer.append(mk('h2', '', 'Application directory'), dlgClose);
  dlg.appendChild(drawer);
  topAction.addEventListener('click', function () { dlg.showModal(); dlgClose.focus(); });
  dlgClose.addEventListener('click', function () { dlg.close(); });

  var conv = mk('section', 'studio-conversation');
  conv.append(mk('h1', '', cfg.headings.studio.workday));
  var bar = mk('div', 'directory-filters');
  ['All', 'Video', 'Design'].forEach(function (label, idx) {
    var chip = mk('button', 'filter-chip', label);
    chip.type = 'button';
    chip.setAttribute('aria-pressed', idx === 0 ? 'true' : 'false');
    bar.append(chip);
  });

  var controls = mk('div', 'scope-bar');
  var navBtn = mk('button', 'nav-button', 'Recent Work');
  navBtn.type = 'button';
  var suiteChip = mk('button', 'suite-chip', 'Creative');
  suiteChip.type = 'button';
  var quiet = mk('a', 'quiet-link', 'Shortcuts');
  quiet.href = '#shortcuts';
  var seg = mk('div', 'segmented');
  var segBtn = mk('button', '', 'Workday');
  segBtn.type = 'button';
  seg.append(segBtn);
  var iconBtn = mk('button', 'icon-button', '+');
  iconBtn.type = 'button';
  iconBtn.setAttribute('aria-label', 'Add shortcut');
  var pinBtn = mk('button', 'pin-button', '*');
  pinBtn.type = 'button';
  pinBtn.setAttribute('aria-label', 'Pin application');
  controls.append(navBtn, suiteChip, quiet, seg, iconBtn, pinBtn);

  var search = mk('div', 'directory-search');
  var input = mk('input');
  input.type = 'search';
  input.placeholder = 'Search creative tools';
  search.append(input);

  var composer = mk('div', 'composer');
  var textarea = mk('textarea');
  textarea.placeholder = 'Describe your next project';
  var sel = mk('select', 'layout-picker');
  sel.append(mk('option', '', 'Studio'));
  composer.append(textarea, sel);

  conv.append(bar, controls, search, composer);
  main.append(top, conv);
  root.append(main, dlg);
  mount.append(root);
})();
`;

let server;
let browser;
let baseUrl;

before(async () => {
  const expMod = loadCompiledExperience();
  const app = express();
  const router = expMod.createExperienceRoutes({
    appPackageDir: ROOT,
    authorization: { registerResource() {} },
  });
  app.use('/api/studio-experience', router);
  app.get('/experience/experience-live.css', (_req, res) => res.type('css').send(''));
  app.get('/experience/tokens/:file', (_req, res) => res.type('css').send(''));
  app.get('/api/swarm/apps/studio-experience/theme.css', (_req, res) => res.type('css').send(''));
  app.get('/experience/full-swarm.js', (_req, res) => res.type('application/javascript').send(RENDER_SHELL_JS));
  app.get('/experience/:file', (_req, res) => res.type('application/javascript').send(''));

  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true });
});

after(async () => {
  if (browser) await browser.close();
  if (server) await new Promise((resolve) => server.close(resolve));
});

test('Studio owned UI assets contain zero innerHTML/createObjectURL sinks and declare skip-link + reduced motion', () => {
  for (const file of ['index.html', 'config.js', 'full-swarm.css', 'styles.css', 'studio.css']) {
    const src = fs.readFileSync(path.join(ROOT, 'ui', file), 'utf8');
    assert.doesNotMatch(src, /\.innerHTML\s*=|URL\.createObjectURL/, `${file} must not use unsafe sinks`);
  }
  const css = fs.readFileSync(path.join(ROOT, 'ui', 'full-swarm.css'), 'utf8');
  assert.match(css, /\.skip-link:focus-visible/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
});

async function measurePage(page) {
  return page.evaluate(() => {
    const overflow = document.documentElement.scrollWidth - window.innerWidth;
    const targets = Array.from(document.querySelectorAll('.action, .nav-button, .filter-chip, .suite-chip, .quiet-link, .segmented button, .layout-picker')).filter((el) => !el.closest('dialog')).map((el) => ({
      cls: el.className || el.tagName,
      h: Math.round(el.getBoundingClientRect().height),
    }));
    const square = Array.from(document.querySelectorAll('.icon-button, .pin-button')).map((el) => {
      const r = el.getBoundingClientRect();
      return { cls: el.className, w: Math.round(r.width), h: Math.round(r.height) };
    });
    const inputs = Array.from(document.querySelectorAll('input, textarea, select')).map((el) => ({
      tag: el.tagName,
      fontSize: parseFloat(getComputedStyle(el).fontSize),
    }));
    return { title: document.title, label: window.OSHAL_EXPERIENCE_CONFIG?.labels?.studio || null, overflow, targets, square, inputs };
  });
}

async function assertKeyboardFlow(page, label) {
  await page.keyboard.press('Tab');
  const skipState = await page.evaluate(() => {
    const active = document.activeElement;
    const rect = active ? active.getBoundingClientRect() : null;
    return { cls: active ? active.className : '', top: rect ? rect.top : -999, h: rect ? rect.height : 0 };
  });
  assert.equal(skipState.cls, 'skip-link', `${label} first Tab lands on skip-link`);
  assert.ok(skipState.top >= 0 && skipState.h >= 44, `${label} skip-link visible and >= 44px`);
  await page.keyboard.press('Enter');
  const mainFocused = await page.evaluate(() => ({
    tag: document.activeElement?.tagName,
    id: document.activeElement?.id,
    tabindex: document.activeElement?.getAttribute('tabindex'),
  }));
  assert.equal(mainFocused.tag, 'MAIN', `${label} skip-link focuses <main>`);
  assert.equal(mainFocused.id, 'main-content', `${label} <main> gets #main-content`);
  assert.equal(mainFocused.tabindex, '-1', `${label} <main> has tabindex=-1`);

  await page.locator('#studio-open-dialog').focus();
  await page.locator('#studio-open-dialog').click();
  assert.equal(await page.evaluate(() => document.getElementById('studio-dialog').open), true);
  await page.keyboard.press('Escape');
  const afterEsc = await page.evaluate(() => ({
    open: document.getElementById('studio-dialog').open,
    focusedId: document.activeElement?.id,
  }));
  assert.equal(afterEsc.open, false, `${label} Escape closes dialog`);
  assert.equal(afterEsc.focusedId, 'studio-open-dialog', `${label} Escape restores focus to trigger`);
}

async function auditViewport(width, height, expectPhoneTargets) {
  const label = `${width}x${height}`;
  const ctx = await browser.newContext({ viewport: { width, height } });
  const page = await ctx.newPage();
  const errors = [];
  const failed = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
  page.on('response', (res) => { if (res.status() >= 400) failed.push(`${res.status()} ${res.url()}`); });
  try {
    await page.goto(`${baseUrl}/api/studio-experience/app?skin=studio`, { waitUntil: 'networkidle' });
    const m = await measurePage(page);
    assert.equal(m.title, 'Studio');
    assert.equal(m.label, 'Studio');
    assert.ok(m.overflow <= 0, `horizontal overflow ${m.overflow}px at ${label}`);
    if (expectPhoneTargets) {
      for (const t of m.targets) assert.ok(t.h >= 44, `${t.cls} height ${t.h}px < 44px`);
      for (const sq of m.square) assert.ok(sq.w >= 44 && sq.h >= 44, `${sq.cls} size ${sq.w}x${sq.h}px < 44x44px`);
      for (const inp of m.inputs) assert.ok(inp.fontSize >= 16, `${inp.tag} font-size ${inp.fontSize}px < 16px`);
    }
    await assertKeyboardFlow(page, label);
    assert.deepEqual(errors, []);
    assert.deepEqual(failed, []);
  } finally {
    await ctx.close();
  }
}

test('Studio renders cleanly in headless Chromium at 1440x900 desktop', async () => {
  await auditViewport(1440, 900, false);
});

test('Studio enforces >= 44px touch targets, >= 16px inputs, keyboard a11y, and zero overflow at 412x915 phone', async () => {
  await auditViewport(412, 915, true);
});
