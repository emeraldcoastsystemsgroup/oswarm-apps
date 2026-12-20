'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const Module = require('node:module');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

function loadFromToolchain(pkg) {
  const roots = [
    process.env.STORE_CI_TOOLCHAIN,
    process.env.STORE_CI_TOOLCHAIN && path.join(process.env.STORE_CI_TOOLCHAIN, 'node_modules'),
    process.env.OSHAL_CORE_ROOT && path.join(process.env.OSHAL_CORE_ROOT, 'node_modules'),
    path.resolve(__dirname, '../../scripts/toolchain/node_modules'),
  ].filter(Boolean);
  for (const root of roots) {
    const candidate = path.join(root, pkg);
    if (fs.existsSync(candidate)) return require(candidate);
  }
  return require(pkg);
}

const { chromium } = loadFromToolchain('playwright');
const express = loadFromToolchain('express');
const originalLoad = Module._load;
Module._load = function patchedLoad(request, parent, isMain) {
  if (request === 'express') return express;
  return originalLoad.call(this, request, parent, isMain);
};

const PKG_ROOT = path.resolve(__dirname, '..');

let browser;
let server;
let origin;

before(async () => {
  const { createBotForgeRoutes } = await import(pathToFileURL(path.join(PKG_ROOT, 'routes/forge-routes.mjs')).href);
  const app = express();
  app.use((req, _res, next) => {
    req.oidc = { isAuthenticated: () => true, user: { sub: 'person-alice' } };
    next();
  });
  app.get('/shared/ui/css/surface-themes.css', (_req, res) => res.type('text/css').send(':root{}'));
  app.get('/shared/ui/js/surface-theme.js', (_req, res) => res.type('text/javascript').send(''));
  app.get('/api/agents', (_req, res) => {
    res.json({
      agents: [{ name: 'codex-packer', role: 'bot-authoring/factory' }],
    });
  });
  app.get('/api/workflow-studio/definitions', (_req, res) => {
    res.json({
      definitions: [
        {
          id: '11111111-1111-4111-8111-111111111111',
          name: 'Release Helper',
          description: 'Builds operator release checklists.',
          version: 2,
          publication: { published: true, package: 'authored-release-helper-12ab' },
        },
        {
          id: '22222222-2222-4222-8222-222222222222',
          name: 'Invoice Checker Draft',
          description: 'Audits invoice subtotals.',
          version: 1,
          publication: null,
        },
      ],
    });
  });
  app.use('/api/codex-packer', createBotForgeRoutes({ appPackageDir: PKG_ROOT }));

  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true });
});

after(async () => {
  await browser?.close();
  if (server) await new Promise((resolve) => server.close(resolve));
});

async function auditLayout(page) {
  return page.evaluate(() => {
    const vis = (el) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return r.width > 1 && r.height > 1 && cs.display !== 'none' && cs.visibility !== 'hidden';
    };
    const small = [...document.querySelectorAll('button, input:not([type="hidden"]):not([type="checkbox"]), select, a.forge-btn-link, label.forge-check')]
      .filter(vis)
      .map((el) => {
        const r = el.getBoundingClientRect();
        return { id: el.id || el.className || '', tag: el.tagName.toLowerCase(), h: Math.round(r.height) };
      })
      .filter((c) => c.h < 44);
    return {
      overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      small,
    };
  });
}

for (const [label, viewport, isMobile] of [
  ['phone 412x915', { width: 412, height: 915 }, true],
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
]) {
  test(`${label}: Starter Blueprints filter/load/export, Your Authored Bots filter, >= 44px controls, and zero overflow`, async () => {
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));

    try {
      await page.goto(`${origin}/api/codex-packer/app`, { waitUntil: 'load' });
      await page.waitForSelector('#blueprint-summary:not([hidden])');
      assert.equal(await page.textContent('#blueprint-summary'), 'Showing 6 of 6 blueprints');
      assert.equal(await page.textContent('#authored-summary'), 'Showing 2 of 2 bots');

      const layout = await auditLayout(page);
      assert.equal(layout.overflowX, false, `zero horizontal overflow at ${label}`);
      assert.deepEqual(layout.small, [], `zero sub-44px controls at ${label}: ${JSON.stringify(layout.small)}`);

      await page.selectOption('#blueprint-suite-filter', 'ai-finance');
      await page.selectOption('#blueprint-approval-filter', 'required');
      await page.fill('#blueprint-search', 'invoice');
      assert.equal(await page.textContent('#blueprint-summary'), 'Showing 1 of 6 blueprints');

      const csvHref = await page.getAttribute('#blueprints-export-csv', 'href');
      const jsonHref = await page.getAttribute('#blueprints-export-json', 'href');
      assert.equal(csvHref, '/api/codex-packer/blueprints/export.csv?suite=ai-finance&approval=required&q=invoice');
      assert.equal(jsonHref, '/api/codex-packer/blueprints/export.json?suite=ai-finance&approval=required&q=invoice');

      const csvRes = await fetch(`${origin}${csvHref}`);
      assert.equal(csvRes.status, 200);
      assert.equal(csvRes.headers.get('cache-control'), 'private, no-store');
      assert.equal(csvRes.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(csvRes.headers.get('content-disposition'), 'attachment; filename="bot-forge-blueprints.csv"');
      const csvText = await csvRes.text();
      assert.ok(csvText.includes('invoice-receipt-auditor'));
      assert.ok(!csvText.includes('meeting-action-extractor'));

      const csvHead = await fetch(`${origin}${csvHref}`, { method: 'HEAD' });
      assert.equal(csvHead.status, 200);
      assert.equal(await csvHead.text(), '');

      const jsonRes = await fetch(`${origin}${jsonHref}`);
      assert.equal(jsonRes.status, 200);
      const jsonData = await jsonRes.json();
      assert.equal(jsonData.blueprints.length, 1);
      assert.equal(jsonData.blueprints[0].id, 'invoice-receipt-auditor');

      await page.click('#blueprint-list button');
      assert.equal(await page.inputValue('#bot-name'), 'Invoice & Receipt Auditor');
      assert.equal(await page.inputValue('#bot-suite'), 'ai-finance');
      assert.equal(await page.isChecked('#require-approval'), true);

      await page.selectOption('#authored-status-filter', 'live');
      assert.equal(await page.textContent('#authored-summary'), 'Showing 1 of 2 bots');
      await page.selectOption('#authored-status-filter', 'all');
      await page.fill('#authored-search', 'invoice');
      assert.equal(await page.textContent('#authored-summary'), 'Showing 1 of 2 bots');

      assert.deepEqual(errors, [], `zero page errors at ${label}: ${errors.join('; ')}`);
    } finally {
      await context.close();
    }
  });
}
