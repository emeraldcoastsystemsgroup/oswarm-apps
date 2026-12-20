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
const ORIGIN = 'http://127.0.0.1:42605';

let browser;
before(async () => { browser = await chromium.launch({ headless: true }); });
after(async () => { await browser?.close(); });

for (const [label, viewport, isMobile] of [
  ['phone 412x915', { width: 412, height: 915 }, true],
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
]) {
  test(`${label}: class-view has zero overflow and test-prep phone controls meet >= 44px`, async () => {
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await context.route(`${ORIGIN}/**`, (route) => {
      const p = new URL(route.request().url()).pathname;
      if (p === '/cv') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fs.readFileSync(path.join(TOOLS_DIR, 'class-view.html'), 'utf8') });
      if (p === '/tp') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fs.readFileSync(path.join(TOOLS_DIR, 'test-prep.html'), 'utf8') });
      if (p === '/api/education/education.css') return route.fulfill({ status: 200, contentType: 'text/css; charset=utf-8', body: fs.readFileSync(path.join(TOOLS_DIR, 'education.css'), 'utf8') });
      if (p === '/api/education/prep.css') return route.fulfill({ status: 200, contentType: 'text/css; charset=utf-8', body: fs.readFileSync(path.join(TOOLS_DIR, 'test-prep.css'), 'utf8') });
      if (p.endsWith('.css')) return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
      if (p === '/api/education/mascot.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: fs.readFileSync(path.join(TOOLS_DIR, 'lm-mascot.js'), 'utf8') });
      if (p === '/api/education/prep.js') return route.fulfill({ status: 200, contentType: 'application/javascript', body: fs.readFileSync(path.join(TOOLS_DIR, 'test-prep.js'), 'utf8') });
      if (p.endsWith('.js') || p.endsWith('.mjs')) {
        const local = path.join(TOOLS_DIR, path.basename(p));
        const body = fs.existsSync(local) && fs.statSync(local).isFile() ? fs.readFileSync(local, 'utf8') : '';
        return route.fulfill({ status: 200, contentType: 'application/javascript', body });
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    });
    try {
      await page.goto(`${ORIGIN}/cv`, { waitUntil: 'load' });
      const cv = await page.evaluate(() => ({
        overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
        btnRight: Math.round(document.getElementById('clsTopicBtn').getBoundingClientRect().right),
        vw: document.documentElement.clientWidth,
      }));
      assert.equal(cv.overflowX, false, `class-view zero horizontal overflow at ${label}`);
      assert.ok(cv.btnRight <= cv.vw + 1, `#clsTopicBtn fits within viewport: ${JSON.stringify(cv)}`);

      await page.goto(`${ORIGIN}/tp`, { waitUntil: 'load' });
      const tp = await page.evaluate(() => {
        const ids = ['prep-tab-plan', 'prep-tab-practice', 'prep-tab-lessons', 'prep-exam', 'prep-date', 'prep-budget'];
        const boxes = {};
        for (const id of ids) {
          const el = document.getElementById(id);
          if (!el) continue;
          boxes[id] = { h: Math.round(el.getBoundingClientRect().height), fs: parseFloat(getComputedStyle(el).fontSize) };
        }
        return { overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1, boxes };
      });
      assert.equal(tp.overflowX, false, `test-prep zero horizontal overflow at ${label}`);
      if (isMobile) {
        for (const [id, box] of Object.entries(tp.boxes)) {
          assert.ok(box.h >= 44, `${id} phone height >= 44px: ${JSON.stringify(box)}`);
          if (!id.startsWith('prep-tab-')) assert.ok(box.fs >= 16, `${id} phone fontSize >= 16px: ${JSON.stringify(box)}`);
        }
      }
      assert.deepEqual(errors, [], `zero page errors: ${errors.join('; ')}`);
    } finally {
      await context.close();
    }
  });
}
