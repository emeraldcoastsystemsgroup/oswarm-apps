/**
 * -----------------------------------------------------------------------------
 * @module forge-brief-browser.test
 */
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
const FAKE_BEARER = 'Bearer ' + 'replaceWithFixtureForgeJwt88';

let forgeMod;
let browser;
let server;
let origin;
let authSub = 'person-alice';

before(async () => {
  forgeMod = await import(pathToFileURL(path.join(PKG_ROOT, 'routes/forge-routes.mjs')).href);
  const app = express();
  app.use((req, _res, next) => {
    req.oidc = authSub ? { isAuthenticated: () => true, user: { sub: authSub } } : undefined;
    next();
  });
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  app.get('/shared/ui/css/surface-themes.css', (_req, res) => res.type('text/css').send(':root{}'));
  app.get('/shared/ui/js/surface-theme.js', (_req, res) => res.type('text/javascript').send(''));
  app.get('/api/agents', (_req, res) => res.json({ agents: [{ name: 'codex-packer', role: 'bot-authoring/factory' }] }));
  app.get('/api/workflow-studio/definitions', (_req, res) => res.json({ definitions: [] }));
  app.use('/api/codex-packer', forgeMod.createBotForgeRoutes({ appPackageDir: PKG_ROOT }));
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true });
});

after(async () => {
  await browser?.close();
  if (server) await new Promise((resolve) => server.close(resolve));
});

test('scrubForgeText, array query rejection, and blueprintsToMarkdown work deterministically', () => {
  assert.equal(forgeMod.CALLER_OVERRIDE_HEADERS.length, 7);
  const scrubbed = forgeMod.scrubForgeText(`${FAKE_BEARER} api_key=replace-key`);
  assert.doesNotMatch(scrubbed, /replaceWithFixture|replace-key/);
  assert.throws(() => forgeMod.parseBlueprintFilter({ suite: ['ai-finance'] }), /Unsupported filter parameter/);

  const sample = [{ ...forgeMod.STARTER_BLUEPRINTS[0], task: `Summarize with ${FAKE_BEARER}` }];
  const md = forgeMod.blueprintsToMarkdown(forgeMod.STARTER_BLUEPRINTS, sample, { suite: 'all', approval: 'all', q: '' }, '2026-12-19T12:00:00.000Z');
  assert.match(md, /^# Bot Forge Starter Blueprints Brief\n/);
  assert.doesNotMatch(md, /replaceWithFixture/);
});

test('GET/HEAD /blueprints/export.md and summary refuse unauth, all 7 caller-override headers, and unknown queries', async () => {
  authSub = null;
  assert.equal((await fetch(`${origin}/api/codex-packer/blueprints/export.md`)).status, 401);
  authSub = 'person-alice';

  for (const h of forgeMod.CALLER_OVERRIDE_HEADERS) {
    const r = await fetch(`${origin}/api/codex-packer/blueprints/export.md`, { headers: { [h]: 'person-bob' } });
    assert.equal(r.status, 400, `export.md refuses ${h}`);
    assert.equal((await r.json()).error, 'caller_override_refused');
  }
  assert.equal((await fetch(`${origin}/api/codex-packer/blueprints/export.md?owner=bob`)).status, 400);

  for (const method of ['GET', 'HEAD']) {
    const res = await fetch(`${origin}/api/codex-packer/blueprints/export.md?approval=required`, { method });
    assert.equal(res.status, 200, `${method} /blueprints/export.md`);
    assert.equal(res.headers.get('cache-control'), 'private, no-store');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('content-disposition'), 'attachment; filename="bot-forge-blueprints.md"');
    const text = await res.text();
    if (method === 'HEAD') assert.equal(text.length, 0);
    else {
      assert.equal(Number(res.headers.get('content-length')), Buffer.byteLength(text, 'utf8'));
      assert.match(text, /Release Change Digest/);
      assert.doesNotMatch(text, /Meeting Action Extractor/);
    }
  }
});

async function runViewportAudit(label, viewport, isMobile) {
  authSub = 'person-alice';
  const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
  const page = await context.newPage();
  const errors = [];
  const failedReqs = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('response', (r) => { if (r.status() >= 400) failedReqs.push(`${r.status()} ${r.url()}`); });
  try {
    await page.goto(`${origin}/api/codex-packer/app`, { waitUntil: 'load' });
    await page.locator('#blueprint-approval-chips .forge-chip').first().waitFor({ state: 'visible', timeout: 10000 });
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'skipForge');

    const reqChip = page.locator('#blueprint-approval-chips .forge-chip[data-approval="required"]');
    await reqChip.click();
    assert.equal(await reqChip.getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('#blueprint-approval-filter').inputValue(), 'required');
    assert.equal(await page.textContent('#blueprint-summary'), 'Showing 3 of 6 blueprints');

    const mdHref = await page.getAttribute('#blueprints-export-md', 'href');
    assert.equal(mdHref, '/api/codex-packer/blueprints/export.md?approval=required');
    const mdRes = await context.request.get(`${origin}${mdHref}`);
    assert.equal(mdRes.status(), 200);
    assert.equal(mdRes.headers()['cache-control'], 'private, no-store');
    assert.equal(mdRes.headers()['x-content-type-options'], 'nosniff');
    assert.equal(mdRes.headers()['content-disposition'], 'attachment; filename="bot-forge-blueprints.md"');
    assert.match(await mdRes.text(), /Invoice & Receipt Auditor/);
    assert.equal((await context.request.head(`${origin}${mdHref}`)).status(), 200);

    const metrics = await page.evaluate(() => {
      const chipHeights = Array.from(document.querySelectorAll('#blueprint-approval-chips .forge-chip'))
        .map((el) => Math.round(el.getBoundingClientRect().height));
      const mdHeight = Math.round(document.getElementById('blueprints-export-md').getBoundingClientRect().height);
      return { overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1, chipHeights, mdHeight };
    });
    assert.equal(metrics.overflowX, false, `zero horizontal overflow at ${label}`);
    assert.ok(metrics.mdHeight >= 44, `${label} #blueprints-export-md >= 44px (${metrics.mdHeight})`);
    for (const h of metrics.chipHeights) assert.ok(h >= 44, `${label} chip >= 44px (${h})`);
    assert.deepEqual(failedReqs, [], `zero failed responses: ${failedReqs.join('; ')}`);
    assert.deepEqual(errors, [], `zero console/page errors: ${errors.join('; ')}`);
  } finally {
    await context.close();
  }
}

test('desktop 1440x900: Bot Forge skip link, approval chips, and Brief (.md) export work cleanly', () => (
  runViewportAudit('desktop 1440x900', { width: 1440, height: 900 }, false)
));

test('phone 412x915: Bot Forge skip link, approval chips, and Brief (.md) export meet >= 44px with zero overflow', () => (
  runViewportAudit('phone 412x915', { width: 412, height: 915 }, true)
));
