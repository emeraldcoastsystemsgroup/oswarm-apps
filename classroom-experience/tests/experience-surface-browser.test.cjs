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
  var preset = (window.HOMEBASE_PRESETS && window.HOMEBASE_PRESETS.classroom) || null;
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
  search.id = 'cls-search';
  search.type = 'search';
  search.placeholder = 'Search Classroom';
  var clearBtn = mk('button', 'text-button', 'Clear');
  clearBtn.id = 'cls-clear';
  clearBtn.type = 'button';
  searchWrap.append(search, clearBtn);
  var openBtn = mk('button', 'button primary', 'Open');
  openBtn.id = 'cls-open';
  openBtn.type = 'button';
  controls.append(searchWrap, openBtn);
  top.append(mk('span', 'breadcrumb', preset.name), controls);

  var tabs = mk('div', 'room-tabs');
  var tab1 = mk('button', 'room-tab', 'Classwork');
  tab1.id = 'cls-tab-1';
  tab1.type = 'button';
  tab1.setAttribute('aria-current', 'page');
  var closeBtn = mk('button', 'close', '×');
  closeBtn.id = 'cls-close';
  closeBtn.type = 'button';
  tabs.append(tab1, closeBtn);

  var panel = mk('section', 'panel');
  var proj = mk('div', 'project-row');
  var projBtn = mk('button', 'button', 'Open');
  projBtn.id = 'cls-proj';
  projBtn.type = 'button';
  proj.append(mk('span', 'step-num', '1'), mk('strong', '', preset.title), projBtn);
  var composer = mk('div', 'composer');
  var compInput = mk('input');
  compInput.id = 'cls-composer-input';
  compInput.type = 'text';
  compInput.placeholder = preset.assistantPrompt;
  var compBtn = mk('button', 'button', '↗');
  compBtn.id = 'cls-composer-send';
  compBtn.type = 'button';
  composer.append(compInput, compBtn);
  var addForm = mk('div', 'add-form');
  var addInput = mk('input');
  addInput.id = 'cls-add-input';
  addInput.type = 'text';
  var addBtn = mk('button', 'button', '+');
  addBtn.id = 'cls-add-btn';
  addBtn.type = 'button';
  addForm.append(addInput, addBtn);
  panel.append(proj, composer, addForm);

  main.append(top, tabs, panel);
  shell.append(side, main);
  exp.appendChild(shell);
  root.appendChild(exp);
})();
`;

let server;
let base;
let browser;

before(async () => {
  const { createExperienceRoutes } = loadCompiledExperience();
  const app = express();
  app.use('/api/classroom-experience', createExperienceRoutes({
    appPackageDir: ROOT,
    authorization: { registerResource() {} },
  }));
  app.get('/api/swarm/apps/classroom-experience/theme.css', (_req, res) => res.type('text/css').send(fs.readFileSync(path.join(ROOT, 'ui', 'classroom.css'), 'utf8')));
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

for (const [label, viewport, isMobile] of [
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
  ['phone 412x915', { width: 412, height: 915 }, true],
]) {
  test(`${label}: Classroom experience renders cleanly with >= 44px phone controls, >= 16px inputs, and zero overflow`, async () => {
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    try {
      await page.goto(`${base}/api/classroom-experience/app`, { waitUntil: 'load' });
      await page.locator('.home-shell').waitFor();
      const metrics = await page.evaluate(() => {
        const preset = window.HOMEBASE_PRESETS && window.HOMEBASE_PRESETS.classroom;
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
            '.nav-link', '#cls-search', '#cls-clear', '#cls-open', '#cls-tab-1',
            '#cls-close', '#cls-proj', '#cls-composer-input', '#cls-composer-send',
            '#cls-add-input', '#cls-add-btn',
          ].map(measure),
        };
      });
      assert.equal(metrics.title, 'Classroom');
      assert.deepEqual(metrics.featured, ['little-monsters', 'presentations', 'circuit-lab']);
      assert.equal(metrics.overflowX, false, `zero horizontal overflow at ${label}`);
      if (isMobile) {
        for (const c of metrics.controls) {
          assert.ok(c.h >= 44, `${c.sel} phone height >= 44px: ${JSON.stringify(c)}`);
          if (['#cls-close', '#cls-composer-send', '#cls-add-btn'].includes(c.sel)) {
            assert.ok(c.w >= 44, `${c.sel} icon width >= 44px: ${JSON.stringify(c)}`);
          }
          if (['#cls-search', '#cls-composer-input', '#cls-add-input'].includes(c.sel)) {
            assert.ok(c.fontSize >= 16, `${c.sel} phone fontSize >= 16px: ${JSON.stringify(c)}`);
          }
        }
      }
      assert.deepEqual(errors, [], `zero page errors at ${label}`);
    } finally {
      await context.close();
    }
  });
}
