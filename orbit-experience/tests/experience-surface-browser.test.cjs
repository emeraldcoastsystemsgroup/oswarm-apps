'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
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
  var root = mk('div', 'full-swarm full-orbit');
  var top = mk('header', 'orbit-top');
  var heading = mk('div', 'orbit-map-heading');
  heading.append(mk('h1', '', cfg.labels.orbit));
  heading.append(mk('p', '', cfg.headings.orbit.workday));
  var topAction = mk('button', 'action primary', 'Open Catalog');
  topAction.type = 'button';
  top.append(heading, topAction);

  var bar = mk('div', 'directory-filters');
  ['All', 'Finance', 'Studio'].forEach(function (label, idx) {
    var chip = mk('button', 'filter-chip', label);
    chip.type = 'button';
    chip.setAttribute('aria-pressed', idx === 0 ? 'true' : 'false');
    bar.append(chip);
  });

  var controls = mk('div', 'scope-bar');
  var navBtn = mk('button', 'nav-button', 'Applications');
  navBtn.type = 'button';
  var suiteChip = mk('button', 'suite-chip', 'Personal');
  suiteChip.type = 'button';
  var quiet = mk('a', 'quiet-link', 'Workspace help');
  quiet.href = '#help';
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
  input.placeholder = 'Search applications';
  search.append(input);

  var composer = mk('div', 'composer');
  var textarea = mk('textarea');
  textarea.placeholder = 'Ask Orbit';
  var sel = mk('select', 'layout-picker');
  sel.append(mk('option', '', 'Orbit'));
  composer.append(textarea, sel);

  root.append(top, bar, controls, search, composer);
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
  app.use('/api/orbit-experience', router);
  app.get('/experience/experience-live.css', (_req, res) => res.type('css').send(''));
  app.get('/experience/tokens/:file', (_req, res) => res.type('css').send(''));
  app.get('/api/swarm/apps/orbit-experience/theme.css', (_req, res) => res.type('css').send(''));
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

async function measurePage(page) {
  return page.evaluate(() => {
    const overflow = document.documentElement.scrollWidth - window.innerWidth;
    const targets = Array.from(document.querySelectorAll('.action, .nav-button, .filter-chip, .suite-chip, .quiet-link, .segmented button, .layout-picker')).map((el) => ({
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
    return { title: document.title, label: window.OSHAL_EXPERIENCE_CONFIG?.labels?.orbit || null, overflow, targets, square, inputs };
  });
}

async function auditViewport(width, height, expectPhoneTargets) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  const page = await ctx.newPage();
  const errors = [];
  const failed = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
  page.on('response', (res) => { if (res.status() >= 400) failed.push(`${res.status()} ${res.url()}`); });

  try {
    await page.goto(`${baseUrl}/api/orbit-experience/app`, { waitUntil: 'networkidle' });
    const m = await measurePage(page);
    assert.equal(m.title, 'Orbit');
    assert.equal(m.label, 'Orbit');
    assert.ok(m.overflow <= 0, `horizontal overflow ${m.overflow}px at ${width}x${height}`);
    assert.deepEqual(errors, []);
    assert.deepEqual(failed, []);
    if (expectPhoneTargets) {
      for (const t of m.targets) assert.ok(t.h >= 44, `${t.cls} height ${t.h}px < 44px`);
      for (const sq of m.square) assert.ok(sq.w >= 44 && sq.h >= 44, `${sq.cls} size ${sq.w}x${sq.h}px < 44x44px`);
      for (const inp of m.inputs) assert.ok(inp.fontSize >= 16, `${inp.tag} font-size ${inp.fontSize}px < 16px`);
    }
  } finally {
    await ctx.close();
  }
}

test('Orbit renders cleanly in headless Chromium at 1440x900 desktop', async () => {
  await auditViewport(1440, 900, false);
});

test('Orbit enforces >= 44px touch targets, >= 16px inputs, and zero overflow at 412x915 phone', async () => {
  await auditViewport(412, 915, true);
});
