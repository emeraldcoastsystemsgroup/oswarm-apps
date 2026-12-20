/**
 * -----------------------------------------------------------------------------
 * @module kid-lens-export-browser.test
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

function loadYoutubeFactory(expressMod) {
  const stubs = {
    express: expressMod,
    '@/shared/logger': { createChildLogger: () => ({ info() {}, warn() {}, error() {}, debug() {} }) },
    '@/shared/services/database': { runRuntimeSchemaBootstrap: async () => {}, buildOwnerRlsPolicyStatements: () => [] },
    '@/shared/artifact-exchange': {},
    '@/features/personal-data': { encryptField: async () => 'sealed', decryptField: async () => '' },
    '@/features/agent-management': { BotNodeClient: class {}, createRegistryEndpointResolver: () => ({}) },
    '@/app/routes/inline-bot-execution': { executeBotOrInline: async () => ({ response: 'brief' }) },
  };
  const origLoad = Module._load;
  Module._load = function patched(request, parent, isMain) {
    if (Object.prototype.hasOwnProperty.call(stubs, request)) return stubs[request];
    return origLoad.call(this, request, parent, isMain);
  };
  try {
    const file = require.resolve(path.join(PKG, 'routes', 'youtube-kids-routes.js'));
    delete require.cache[file];
    return require(file).createYoutubeKidsRoutes;
  } finally {
    Module._load = origLoad;
  }
}

const AGG = {
  totalWatched: 120,
  distinctChannels: 3,
  dateRange: { from: '2026-09-01T00:00:00.000Z', to: '2026-12-18T00:00:00.000Z' },
  topChannels: [
    { channel: 'Science Kids', count: 60, sampleTitles: ['Rocket build', 'Magnet lab'] },
    { channel: '=LEGO Masters', count: 24, sampleTitles: ['Castle moc', 'Space station'] },
    { channel: 'Origami Club', count: 2, sampleTitles: ['Paper frog'] },
  ],
  monthlyTrend: [{ month: '2026-12', topChannels: [{ channel: 'Science Kids', count: 30 }] }],
};

let browser;
let server;
let origin;

before(async () => {
  const express = loadToolchain('express');
  const { chromium } = loadToolchain('playwright');
  const createYoutubeKidsRoutes = loadYoutubeFactory(express);
  const pool = {
    async query(sql) {
      if (/FROM oshal_youtube_children/i.test(String(sql))) {
        return {
          rows: [{
            child_id: 'leo',
            name: 'Leo',
            aggregate: AGG,
            date_range: AGG.dateRange,
            total_watched: 120,
            has_data: true,
            has_brief: true,
            brief: '## Top interests\n- Science builds and LEGO engineering',
            uploaded_at: '2026-12-18T17:00:00.000Z',
            brief_at: '2026-12-18T18:00:00.000Z',
          }],
        };
      }
      return { rows: [] };
    },
  };
  const app = express();
  app.use(express.json());
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  app.get('/shared/ui/css/:file', (_req, res) => res.type('text/css').send(''));
  app.get('/shared/ui/js/:file', (_req, res) => res.type('application/javascript').send(''));
  app.use('/api/youtube-kids', (req, _res, next) => {
    req.oidc = { isAuthenticated: () => true, user: { sub: 'browser-parent' } };
    next();
  }, createYoutubeKidsRoutes({ pool, appPackageDir: PKG }));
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
  test(`${label}: Kid Lens top channels explorer and .csv/.md exports work cleanly with >= 44px controls`, async () => {
    const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
    const page = await context.newPage();
    const pageErrors = [];
    const consoleErrors = [];
    page.on('pageerror', (e) => pageErrors.push(String(e)));
    page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
    try {
      await page.goto(`${origin}/api/youtube-kids/`, { waitUntil: 'load' });
      await page.locator('#loadChannelsBtn').waitFor({ state: 'visible', timeout: 10000 });
      await page.locator('#loadChannelsBtn').click();
      await page.locator('#channelsList .channel-row').first().waitFor({ state: 'visible', timeout: 10000 });
      assert.equal(await page.locator('#channelsList .channel-row').count(), 3);

      await page.locator('#channelMinCount').selectOption('3');
      await page.locator('#channelSearch').fill('LEGO');
      await page.waitForFunction(() => document.querySelectorAll('#channelsList .channel-row').length === 1);
      assert.match(await page.locator('#channelsList').innerText(), /LEGO Masters/);

      const csvHref = await page.locator('#exportChannelsCsv').getAttribute('href');
      const jsonHref = await page.locator('#exportReportJson').getAttribute('href');
      const mdHref = await page.locator('#exportBriefMd').getAttribute('href');
      assert.equal(csvHref, '/api/youtube-kids/channels/export.csv?childId=leo&q=LEGO&minCount=3');
      assert.equal(jsonHref, '/api/youtube-kids/channels/export.json?childId=leo&q=LEGO&minCount=3');
      assert.equal(mdHref, '/api/youtube-kids/brief/export.md?childId=leo');
      assert.match(await page.locator('#monthlyTrendBox').innerText(), /2026-12: 30/);

      const csvResp = await context.request.get(`${origin}${csvHref}`);
      assert.equal(csvResp.status(), 200);
      assert.equal(csvResp.headers()['cache-control'], 'private, no-store');
      assert.equal(csvResp.headers()['x-content-type-options'], 'nosniff');
      assert.equal(csvResp.headers()['referrer-policy'], 'no-referrer');
      assert.equal(csvResp.headers()['x-robots-tag'], 'noindex, nofollow');
      assert.equal(csvResp.headers()['content-disposition'], 'attachment; filename="kid-lens-channels.csv"');
      const csvBody = await csvResp.text();
      assert.match(csvBody, /Leo,1,'=LEGO Masters,24,20\.0,Castle moc \| Space station/);
      assert.doesNotMatch(csvBody, /Science Kids/);

      const jsonResp = await context.request.get(`${origin}${jsonHref}`);
      assert.equal(jsonResp.status(), 200);
      assert.equal(jsonResp.headers()['cache-control'], 'private, no-store');
      assert.equal(jsonResp.headers()['x-content-type-options'], 'nosniff');
      assert.equal(jsonResp.headers()['referrer-policy'], 'no-referrer');
      assert.equal(jsonResp.headers()['x-robots-tag'], 'noindex, nofollow');
      assert.equal(jsonResp.headers()['content-disposition'], 'attachment; filename="kid-lens-report.json"');
      const jsonText = await jsonResp.text();
      assert.doesNotMatch(jsonText, /browser-parent/);
      assert.equal(JSON.parse(jsonText).channels.length, 1);

      const headJson = await context.request.head(`${origin}${jsonHref}`);
      assert.equal(headJson.status(), 200);
      assert.equal(headJson.headers()['cache-control'], 'private, no-store');

      const mdResp = await context.request.get(`${origin}${mdHref}`);
      assert.equal(mdResp.status(), 200);
      assert.equal(mdResp.headers()['x-content-type-options'], 'nosniff');
      assert.equal(mdResp.headers()['content-disposition'], 'attachment; filename="kid-lens-brief.md"');
      assert.match(await mdResp.text(), /# Kid Lens Parent Brief — Leo/);

      const metrics = await page.evaluate(() => {
        const selectors = ['#loadChannelsBtn', '#exportBriefMd', '#exportChannelsCsv', '#exportReportJson', '#channelSearch', '#channelMinCount'];
        const heights = {};
        for (const sel of selectors) {
          const r = document.querySelector(sel).getBoundingClientRect();
          heights[sel] = Math.round(r.height);
        }
        return {
          skipHref: document.getElementById('skipBrief')?.getAttribute('href'),
          overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
          heights,
        };
      });
      assert.equal(metrics.skipHref, '#main');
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
