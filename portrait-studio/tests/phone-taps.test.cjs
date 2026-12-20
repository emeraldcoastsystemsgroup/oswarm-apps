'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

function loadPlaywright() {
  const roots = [
    process.env.STORE_CI_TOOLCHAIN,
    process.env.OSHAL_CORE_ROOT && path.join(process.env.OSHAL_CORE_ROOT, 'node_modules'),
    path.resolve(__dirname, '../../scripts/toolchain/node_modules'),
  ].filter(Boolean);
  for (const root of roots) {
    const candidate = path.join(root, 'playwright');
    if (fs.existsSync(candidate)) return require(candidate);
  }
  return require('playwright');
}

const { chromium } = loadPlaywright();
const TOOLS_DIR = path.resolve(__dirname, '../tools');
const HTML_PATH = path.join(TOOLS_DIR, 'portrait-studio.html');
const ORIGIN = 'http://127.0.0.1:41999';

function localAsset(pathname) {
  if (pathname === '/api/portrait-studio/capture-module') return fs.readFileSync(path.join(TOOLS_DIR, 'portrait-capture.js'), 'utf8');
  if (pathname === '/api/portrait-studio/face-module') return fs.readFileSync(path.join(TOOLS_DIR, 'portrait-face.js'), 'utf8');
  const name = path.basename(pathname);
  const full = path.join(TOOLS_DIR, name);
  return fs.existsSync(full) && fs.statSync(full).isFile() ? fs.readFileSync(full, 'utf8') : '';
}

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

for (const [label, viewport, isMobile] of [
  ['phone 412x915', { width: 412, height: 915 }, true],
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
]) {
  test(`${label}: Portrait Studio mode segmented controls meet >= 44px with zero horizontal overflow`, async () => {
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await context.route(`${ORIGIN}/**`, (route) => {
      const p = new URL(route.request().url()).pathname;
      if (p === '/api/portrait-studio/app') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fs.readFileSync(HTML_PATH, 'utf8') });
      if (p.endsWith('.css')) return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
      if (p === '/api/portrait-studio/capture-module' || p === '/api/portrait-studio/face-module' || p.endsWith('.js') || p.endsWith('.mjs')) {
        return route.fulfill({ status: 200, contentType: 'application/javascript', body: localAsset(p) });
      }
      if (p === '/api/portrait-studio/permissions') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ permissions: { view: true, read: true, create: true, 'source.create': true } }) });
      }
      if (p === '/api/portrait-studio/catalog') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ presets: { professional: [], character: [], group: [] }, backgrounds: [], attire: [], headwear: [], props: [], finishes: [], framings: [], groupLimits: { min: 2, max: 6 } }) });
      }
      if (p === '/api/portrait-studio/portraits') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ portraits: [] }) });
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    });
    try {
      await page.goto(`${ORIGIN}/api/portrait-studio/app`, { waitUntil: 'load' });
      await page.locator('#modeProfessional').waitFor({ state: 'visible' });
      const metrics = await page.evaluate(() => {
        const box = (id) => { const r = document.getElementById(id).getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; };
        return {
          overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
          professional: box('modeProfessional'),
          character: box('modeCharacter'),
          group: box('modeGroup'),
        };
      });
      assert.deepEqual(errors, [], `zero page errors: ${errors.join('; ')}`);
      assert.equal(metrics.overflowX, false, `zero horizontal overflow at ${label}`);
      for (const k of ['professional', 'character', 'group']) {
        assert.ok(metrics[k].h >= 44, `${k} button height >= 44px: ${JSON.stringify(metrics[k])}`);
      }
    } finally {
      await context.close();
    }
  });
}
