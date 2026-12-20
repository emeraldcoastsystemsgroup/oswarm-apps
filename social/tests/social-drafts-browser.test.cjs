/**
 * -----------------------------------------------------------------------------
 * @module social-drafts-browser.test
 */
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');

const PKG = path.resolve(__dirname, '..');

function loadToolchain(name) {
  const roots = [
    process.env.STORE_CI_TOOLCHAIN,
    process.env.OSHAL_CORE_ROOT && path.join(process.env.OSHAL_CORE_ROOT, 'node_modules'),
    path.resolve(PKG, '../scripts/toolchain/node_modules'),
  ].filter(Boolean);
  for (const root of roots) {
    const candidate = path.join(root, name);
    if (fs.existsSync(candidate)) return require(candidate);
  }
  return require(name);
}

function loadContentFactory(expressMod) {
  const stubs = {
    express: expressMod,
    '@/shared/logger': { createChildLogger: () => ({ error() {}, info() {}, warn() {}, debug() {} }) },
    '@/features/agent-management': { BotNodeClient: class {}, createRegistryEndpointResolver: () => ({}) },
    '@/app/routes/inline-bot-execution': { executeBotOrInline: async () => ({ response: 'draft' }) },
  };
  const origLoad = Module._load;
  Module._load = function patched(request, parent, isMain) {
    if (Object.prototype.hasOwnProperty.call(stubs, request)) return stubs[request];
    return origLoad.call(this, request, parent, isMain);
  };
  try {
    const file = require.resolve(path.join(PKG, 'routes', 'social-content-routes.js'));
    delete require.cache[file];
    return require(file).createSocialContentRoutes;
  } finally {
    Module._load = origLoad;
  }
}

const UUID_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const UUID_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

function makeSeedDrafts() {
  return [
    { draft_id: UUID_A, user_sub: 'browser-owner', topic: 'Kernel hotload', take: 'Sub-second', draft: 'Bare-metal hotload is live.', target: 'linkedin', created_at: '2026-12-18T15:00:00.000Z' },
    { draft_id: UUID_B, user_sub: 'browser-owner', topic: '=Launch thread', take: 'Fast', draft: 'Short X launch note.', target: 'twitter', created_at: '2026-12-17T10:00:00.000Z' },
  ];
}

let browser;
let server;
let origin;
let rows;

before(async () => {
  const express = loadToolchain('express');
  const { chromium } = loadToolchain('playwright');
  const createSocialContentRoutes = loadContentFactory(express);
  rows = makeSeedDrafts();
  const pool = {
    async query(sql, params = []) {
      const s = String(sql).trim();
      if (/FROM social_content_focus/i.test(s)) return { rows: [{ focus: 'ai, agents' }] };
      if (/FROM social_content_settings/i.test(s)) return { rows: [{ email_social_scan: false }] };
      if (/SELECT draft_id, topic, take, draft, target, created_at FROM social_content_drafts/i.test(s)) {
        return { rows: rows.filter((r) => r.user_sub === params[0]) };
      }
      if (/DELETE FROM social_content_drafts WHERE draft_id = \$1 AND user_sub = \$2/i.test(s)) {
        const idx = rows.findIndex((r) => r.draft_id === params[0] && r.user_sub === params[1]);
        if (idx < 0) return { rows: [] };
        const [removed] = rows.splice(idx, 1);
        return { rows: [{ draft_id: removed.draft_id }] };
      }
      return { rows: [] };
    },
  };
  const app = express();
  app.use(express.json());
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  app.get('/shared/ui/css/:file', (_req, res) => res.type('text/css').send(''));
  app.get('/shared/ui/js/:file', (_req, res) => res.type('application/javascript').send(''));
  app.get('/api/social/workspace', (_req, res) => res.sendFile(path.join(PKG, 'tools', 'social-workspace.html')));
  app.get('/api/social/profiles', (_req, res) => res.json({ profiles: { linkedin: { name: 'Demo Owner' } } }));
  app.get('/api/social/content/topics', (_req, res) => res.json({ cards: [] }));
  app.use('/api/social/content', (req, _res, next) => {
    req.oidc = { isAuthenticated: () => true, user: { sub: 'browser-owner' } };
    next();
  }, createSocialContentRoutes({ pool }));
  server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true });
});

after(async () => {
  await browser?.close();
  if (server) await new Promise((resolve) => server.close(resolve));
});

for (const [label, viewport, isMobile] of [
  ['desktop 1440x900', { width: 1440, height: 900 }, false],
  ['phone 412x915', { width: 412, height: 915 }, true],
]) {
  test(`${label}: Social Saved drafts filter/stats, direct CSV download, Delete, and >= 44px controls work cleanly`, async () => {
    rows = makeSeedDrafts();
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    const page = await context.newPage();
    const pageErrors = [];
    const consoleErrors = [];
    page.on('pageerror', (e) => pageErrors.push(String(e)));
    page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
    page.on('dialog', (dlg) => dlg.accept());
    try {
      await page.goto(`${origin}/api/social/workspace?view=saved`, { waitUntil: 'load' });
      await page.locator('#savedStats .saved-stat').first().waitFor({ state: 'visible', timeout: 10000 });
      assert.match(await page.locator('#savedStats').innerText(), /2\s+Saved/);

      await page.locator('#savedNetFilter').selectOption('twitter');
      await page.locator('#savedSearch').fill('Launch');
      await page.waitForFunction(() => document.querySelectorAll('#saved .saved').length === 1);

      const csvHref = await page.locator('#exportDraftsCsv').getAttribute('href');
      assert.equal(csvHref, '/api/social/content/drafts/export.csv?target=twitter&q=Launch');
      const jsonHref = await page.locator('#exportDraftsJson').getAttribute('href');
      assert.equal(jsonHref, '/api/social/content/drafts/export.json?target=twitter&q=Launch');

      const csvResp = await context.request.get(`${origin}${csvHref}`);
      assert.equal(csvResp.status(), 200);
      assert.equal(csvResp.headers()['cache-control'], 'private, no-store');
      assert.equal(csvResp.headers()['x-content-type-options'], 'nosniff');
      assert.equal(csvResp.headers()['content-disposition'], 'attachment; filename="social-saved-drafts.csv"');
      const csvBody = await csvResp.text();
      assert.match(csvBody, /'=Launch thread/);
      assert.doesNotMatch(csvBody, /Kernel hotload/);

      const jsonResp = await context.request.get(`${origin}${jsonHref}`);
      assert.equal(jsonResp.status(), 200);
      assert.equal(jsonResp.headers()['cache-control'], 'private, no-store');
      assert.equal(jsonResp.headers()['x-content-type-options'], 'nosniff');
      assert.equal(jsonResp.headers()['content-disposition'], 'attachment; filename="social-saved-drafts.json"');
      const jsonText = await jsonResp.text();
      assert.doesNotMatch(jsonText, /browser-owner/);
      assert.equal(JSON.parse(jsonText).drafts.length, 1);

      const headJson = await context.request.head(`${origin}${jsonHref}`);
      assert.equal(headJson.status(), 200);
      assert.equal(headJson.headers()['cache-control'], 'private, no-store');

      await page.locator('#saved .saved .more').first().click();
      await page.locator('#rowMenu [data-m="delete"]').click();
      await page.waitForFunction(() => (document.querySelector('#savedStats')?.textContent || '').includes('1Saved'));

      await page.locator('#savedNetFilter').selectOption('all');
      await page.locator('#savedSearch').fill('');
      await page.waitForFunction(() => document.querySelectorAll('#saved .saved').length === 1);

      const metrics = await page.evaluate(() => {
        const selectors = ['#savedNetFilter', '#savedSearch', '#exportDraftsCsv', '#exportDraftsJson', '#saved .saved .more'];
        const heights = {};
        for (const sel of selectors) {
          const r = document.querySelector(sel).getBoundingClientRect();
          heights[sel] = Math.round(r.height);
        }
        return {
          skipHref: document.getElementById('skipWorkspace')?.getAttribute('href'),
          overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
          heights,
        };
      });
      assert.equal(metrics.skipHref, '#mainWorkspace');
      assert.equal(metrics.overflowX, false, `zero horizontal overflow at ${label}`);
      for (const [sel, h] of Object.entries(metrics.heights)) {
        assert.ok(h >= 44, `${label} ${sel} height >= 44px (got ${h})`);
      }
      assert.deepEqual(pageErrors, [], `zero page errors: ${pageErrors.join('; ')}`);
      assert.deepEqual(consoleErrors, [], `zero console errors: ${consoleErrors.join('; ')}`);
    } finally {
      await context.close();
    }
  });
}
