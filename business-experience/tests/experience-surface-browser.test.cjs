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

const RENDER_SCRIPT = `
(function () {
  var preset = (window.HOMEBASE_PRESETS && window.HOMEBASE_PRESETS.company) || null;
  var root = document.getElementById('homebase-root');
  if (!preset || !root) return;
  function mk(tag, cls, text) {
    var el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined) el.textContent = text;
    return el;
  }
  var exp = mk('div', 'experience');
  exp.setAttribute('data-skin', preset.skin);
  var shell = mk('div', 'home-shell');
  var side = mk('aside', 'home-sidebar');
  var nav = mk('nav', 'side-nav');
  preset.nav.forEach(function (entry, idx) {
    var btn = mk('button', 'nav-link', entry[1]);
    btn.type = 'button';
    if (idx === 0) btn.setAttribute('aria-current', 'page');
    nav.appendChild(btn);
  });
  side.appendChild(nav);

  var main = mk('main', 'home-main');
  var top = mk('div', 'main-top');
  var controls = mk('div', 'top-controls');
  var searchWrap = mk('label', 'home-search');
  var search = mk('input');
  search.id = 'biz-search';
  search.type = 'search';
  search.placeholder = 'Search Business';
  var clearBtn = mk('button', 'text-button', 'Clear');
  clearBtn.id = 'biz-clear';
  clearBtn.type = 'button';
  searchWrap.append(search, clearBtn);
  var openBtn = mk('button', 'button primary', 'Open');
  openBtn.id = 'biz-open';
  openBtn.type = 'button';
  controls.append(searchWrap, openBtn);
  top.append(mk('span', 'breadcrumb', preset.name), controls);

  var dlg = mk('dialog', 'config-dialog');
  dlg.id = 'biz-dialog';
  var dlgClose = mk('button', 'button', 'Dismiss');
  dlgClose.id = 'biz-dialog-close';
  dlgClose.type = 'button';
  dlg.append(mk('h2', '', 'Workspace settings'), dlgClose);
  openBtn.addEventListener('click', function () { dlg.showModal(); dlgClose.focus(); });
  dlgClose.addEventListener('click', function () { dlg.close(); });

  var tabs = mk('div', 'room-tabs');
  var tab1 = mk('button', 'room-tab', 'Overview');
  tab1.id = 'biz-tab-1';
  tab1.type = 'button';
  tab1.setAttribute('aria-current', 'page');
  var closeBtn = mk('button', 'close', '×');
  closeBtn.id = 'biz-close';
  closeBtn.type = 'button';
  tabs.append(tab1, closeBtn);

  var panel = mk('section', 'panel');
  var proj = mk('div', 'project-row');
  var projBtn = mk('button', 'button', 'Inspect');
  projBtn.id = 'biz-proj';
  projBtn.type = 'button';
  proj.append(mk('span', 'step-num', '1'), mk('strong', '', preset.title), projBtn);
  var composer = mk('div', 'composer');
  var compInput = mk('input');
  compInput.id = 'biz-composer-input';
  compInput.type = 'text';
  compInput.placeholder = preset.assistantPrompt;
  var compBtn = mk('button', 'button', '↗');
  compBtn.id = 'biz-composer-send';
  compBtn.type = 'button';
  composer.append(compInput, compBtn);
  var addForm = mk('div', 'add-form');
  var addInput = mk('input');
  addInput.id = 'biz-add-input';
  addInput.type = 'text';
  var addBtn = mk('button', 'button', '+');
  addBtn.id = 'biz-add-btn';
  addBtn.type = 'button';
  addForm.append(addInput, addBtn);
  panel.append(proj, composer, addForm);

  main.append(top, tabs, panel);
  shell.append(side, main);
  exp.append(shell, dlg);
  root.appendChild(exp);
})();
`;

let server;
let base;
let browser;

before(async () => {
  const { createExperienceRoutes } = loadCompiledExperience();
  const app = express();
  app.use('/api/business-experience', createExperienceRoutes({
    appPackageDir: ROOT,
    authorization: { registerResource() {} },
  }));
  app.get('/api/swarm/apps/business-experience/theme.css', (_req, res) => res.type('text/css').send(fs.readFileSync(path.join(ROOT, 'ui', 'company.css'), 'utf8')));
  app.get('/experience/homebase.js', (_req, res) => res.type('application/javascript').send(RENDER_SCRIPT));
  app.get(/^\/experience\/.*\.css$/, (_req, res) => res.type('text/css').send(''));
  app.get(/^\/experience\/.*\.js$/, (_req, res) => res.type('application/javascript').send(''));
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true });
});

after(async () => {
  await browser?.close();
  await new Promise((resolve) => server?.close(resolve));
});

test('Business owned UI assets contain zero innerHTML/createObjectURL sinks and declare skip-link + reduced motion', () => {
  for (const file of ['index.html', 'config.js', 'homebase.css', 'company.css']) {
    const src = fs.readFileSync(path.join(ROOT, 'ui', file), 'utf8');
    assert.doesNotMatch(src, /\.innerHTML\s*=|URL\.createObjectURL/, `${file} must not use unsafe sinks`);
  }
  const css = fs.readFileSync(path.join(ROOT, 'ui', 'homebase.css'), 'utf8');
  assert.match(css, /\.skip-link:focus-visible/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
});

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

  await page.locator('#biz-open').focus();
  await page.locator('#biz-open').click();
  assert.equal(await page.evaluate(() => document.getElementById('biz-dialog').open), true);
  await page.keyboard.press('Escape');
  const afterEsc = await page.evaluate(() => ({
    open: document.getElementById('biz-dialog').open,
    focusedId: document.activeElement?.id,
  }));
  assert.equal(afterEsc.open, false, `${label} Escape closes dialog`);
  assert.equal(afterEsc.focusedId, 'biz-open', `${label} Escape restores focus to trigger`);
}

function assertViewportMetrics(metrics, label, isMobile) {
  assert.equal(metrics.title, 'Business');
  assert.deepEqual(metrics.featured, ['presentations', 'cad-studio', 'marketing-engine', 'finance']);
  assert.equal(metrics.overflowX, false, `zero horizontal overflow at ${label}`);
  if (!isMobile) return;
  for (const c of metrics.controls) {
    assert.ok(c.h >= 44, `${c.sel} phone height >= 44px: ${JSON.stringify(c)}`);
    if (['#biz-close', '#biz-composer-send', '#biz-add-btn'].includes(c.sel)) {
      assert.ok(c.w >= 44, `${c.sel} icon width >= 44px: ${JSON.stringify(c)}`);
    }
    if (['#biz-search', '#biz-composer-input', '#biz-add-input'].includes(c.sel)) {
      assert.ok(c.fontSize >= 16, `${c.sel} phone fontSize >= 16px: ${JSON.stringify(c)}`);
    }
  }
}

for (const [label, viewport, isMobile] of [
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
  ['phone 412x915', { width: 412, height: 915 }, true],
]) {
  test(`${label}: Business experience renders cleanly with keyboard skip-link, Escape restore, >= 44px phone controls, and zero overflow`, async () => {
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
    try {
      await page.goto(`${base}/api/business-experience/app?preset=company`, { waitUntil: 'load' });
      await page.locator('.home-shell').waitFor();
      const metrics = await page.evaluate(() => {
        const preset = window.HOMEBASE_PRESETS && window.HOMEBASE_PRESETS.company;
        const measure = (sel) => {
          const el = document.querySelector(sel);
          const r = el.getBoundingClientRect();
          return { sel, h: Math.round(r.height), w: Math.round(r.width), fontSize: parseFloat(getComputedStyle(el).fontSize) };
        };
        return {
          title: document.title,
          featured: preset ? preset.featured : [],
          overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
          controls: [
            '.nav-link', '#biz-search', '#biz-clear', '#biz-open', '#biz-tab-1',
            '#biz-close', '#biz-proj', '#biz-composer-input', '#biz-composer-send',
            '#biz-add-input', '#biz-add-btn',
          ].map(measure),
        };
      });
      assertViewportMetrics(metrics, label, isMobile);
      await assertKeyboardFlow(page, label);
      assert.deepEqual(errors, [], `zero console/page errors at ${label}`);
    } finally {
      await context.close();
    }
  });
}
