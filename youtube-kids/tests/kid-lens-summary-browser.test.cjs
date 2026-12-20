/**
 * -----------------------------------------------------------------------------
 * @module kid-lens-summary-browser.test
 */
'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');

const PKG = path.resolve(__dirname, '..');
const {
  CALLER_OVERRIDE_HEADERS,
  hasOverrideHeader,
  scrubKidLensText,
  parseChannelFilters,
  filterTopChannels,
  summarizeChildChannels,
} = require(path.join(PKG, 'routes', 'kid-lens-export.js'));

const FAKE_GKEY = 'AIza' + 'ReplaceWithFixtureKey1234567890';
const FAKE_BEARER = 'Bearer ' + 'replaceWithFixtureOauth9988';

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

const AGG_LEO = {
  totalWatched: 120,
  distinctChannels: 3,
  dateRange: { from: '2026-09-01T00:00:00.000Z', to: '2026-12-18T00:00:00.000Z' },
  topChannels: [
    { channel: 'Science Kids', count: 60, sampleTitles: [`Rocket lab ${FAKE_GKEY}`, 'Magnet tricks'] },
    { channel: 'LEGO Masters', count: 24, sampleTitles: [`Castle ${FAKE_BEARER}`, 'Space rover'] },
    { channel: 'Origami Club', count: 2, sampleTitles: ['Paper crane'] },
  ],
  monthlyTrend: [{ month: '2026-12', topChannels: [{ channel: 'Science Kids', count: 30 }] }],
};

function makePool() {
  const byParent = {
    'parent-a': [{
      child_id: 'leo',
      name: 'Leo',
      aggregate: AGG_LEO,
      date_range: AGG_LEO.dateRange,
      total_watched: 120,
      has_data: true,
      has_brief: true,
      brief: `## Top interests\n- Science builds (token=replace-token-xyz)`,
      uploaded_at: '2026-12-18T17:00:00.000Z',
      brief_at: '2026-12-18T18:00:00.000Z',
    }],
    'parent-b': [{
      child_id: 'other-kid',
      name: 'Other Kid',
      aggregate: { totalWatched: 9, distinctChannels: 1, topChannels: [{ channel: 'Private Club', count: 9, sampleTitles: [] }] },
      date_range: null,
      total_watched: 9,
      has_data: true,
      has_brief: true,
      brief: 'Foreign brief',
      uploaded_at: '2026-12-18T17:00:00.000Z',
      brief_at: '2026-12-18T18:00:00.000Z',
    }],
  };
  return {
    async query(sql, params = []) {
      const s = String(sql).trim();
      assert.doesNotMatch(s, /\b(INSERT|UPDATE|DELETE|CREATE|ALTER|DROP)\b/i, 'summary/export queries stay read-only');
      if (/FROM oshal_youtube_children/i.test(s)) return { rows: byParent[params[0]] || [] };
      return { rows: [] };
    },
  };
}

let browser;
let server;
let origin;
let authedSub = 'parent-a';

before(async () => {
  const express = loadToolchain('express');
  const { chromium } = loadToolchain('playwright');
  const createYoutubeKidsRoutes = loadYoutubeFactory(express);
  const app = express();
  app.use(express.json());
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  app.get('/shared/ui/css/:file', (_req, res) => res.type('text/css').send(''));
  app.get('/shared/ui/js/:file', (_req, res) => res.type('application/javascript').send(''));
  app.use('/api/youtube-kids', (req, _res, next) => {
    req.oidc = authedSub ? { isAuthenticated: () => true, user: { sub: authedSub } } : undefined;
    next();
  }, createYoutubeKidsRoutes({ pool: makePool(), appPackageDir: PKG }));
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

function assertPrivacyHeaders(headers, label) {
  assert.equal(headers.get('cache-control'), 'private, no-store', `${label} cache-control`);
  assert.equal(headers.get('x-content-type-options'), 'nosniff', `${label} nosniff`);
  assert.equal(headers.get('referrer-policy'), 'no-referrer', `${label} no-referrer`);
  assert.equal(headers.get('x-robots-tag'), 'noindex, nofollow', `${label} noindex`);
}

test('scrubKidLensText, strict query allowlist, override-header detection, and summarizeChildChannels work deterministically', () => {
  assert.equal(CALLER_OVERRIDE_HEADERS.length, 7);
  for (const h of CALLER_OVERRIDE_HEADERS) assert.equal(hasOverrideHeader({ [h]: 'spoof' }), true);
  assert.equal(hasOverrideHeader({ accept: 'application/json' }), false);
  assert.throws(() => parseChannelFilters({ owner: 'bob' }), /unsupported_query_param/);
  assert.throws(() => parseChannelFilters({ userSub: 'bob' }), /unsupported_query_param/);

  const scrubbed = scrubKidLensText(`${FAKE_GKEY} ${FAKE_BEARER} api_key=replace-key`);
  assert.doesNotMatch(scrubbed, /ReplaceWithFixture|replaceWithFixture|replace-key/);

  const rows = filterTopChannels(AGG_LEO, { q: '', minCount: 10, limit: 30 });
  const sum = summarizeChildChannels({
    childId: 'leo',
    childName: 'Leo',
    totalWatched: 120,
    dateRange: AGG_LEO.dateRange,
    aggregate: AGG_LEO,
    brief: 'brief',
    briefAt: '2026-12-18T18:00:00.000Z',
  }, rows, { q: '', minCount: 10, limit: 30 });
  assert.equal(sum.matchedChannels, 2);
  assert.equal(sum.matchedWatches, 84);
  assert.equal(sum.topChannel.channel, 'Science Kids');
  assert.equal(sum.monthlyPoints, 1);
});

test('compiled GET/HEAD /channels/summary and export routes refuse unauth, all 7 override headers, unknown queries, and preserve child-privacy headers', async () => {
  authedSub = null;
  const unauth = await fetch(`${origin}/api/youtube-kids/channels/summary`);
  assert.equal(unauth.status, 401);
  assertPrivacyHeaders(unauth.headers, '401 summary');
  authedSub = 'parent-a';

  for (const h of CALLER_OVERRIDE_HEADERS) {
    const rSum = await fetch(`${origin}/api/youtube-kids/channels/summary?childId=leo`, { headers: { [h]: 'parent-b' } });
    assert.equal(rSum.status, 400, `summary refuses ${h}`);
    assert.equal((await rSum.json()).error, 'caller_override_refused');
    const rBrief = await fetch(`${origin}/api/youtube-kids/brief/export.md?childId=leo`, { headers: { [h]: 'parent-b' } });
    assert.equal(rBrief.status, 400, `brief refuses ${h}`);
  }

  for (const url of [
    '/api/youtube-kids/channels?owner=parent-b',
    '/api/youtube-kids/channels/summary?userSub=parent-b',
    '/api/youtube-kids/channels/export.csv?extra=1',
    '/api/youtube-kids/channels/export.json?owner=parent-b',
    '/api/youtube-kids/brief/export.md?owner=parent-b',
  ]) {
    const bad = await fetch(`${origin}${url}`);
    assert.equal(bad.status, 400, `${url} refuses unknown query`);
    assert.equal((await bad.json()).error, 'unsupported_query_param');
  }

  const foreign = await fetch(`${origin}/api/youtube-kids/channels/summary?childId=other-kid`);
  assert.equal(foreign.status, 404);

  const sumRes = await fetch(`${origin}/api/youtube-kids/channels/summary?childId=leo&minCount=10`);
  assert.equal(sumRes.status, 200);
  assertPrivacyHeaders(sumRes.headers, 'GET /channels/summary');
  const sumBody = await sumRes.text();
  assert.doesNotMatch(sumBody, /parent-a|parent-b|Private Club|ReplaceWithFixture|replaceWithFixture/);
  const parsed = JSON.parse(sumBody);
  assert.equal(parsed.matchedChannels, 2);
  assert.equal(parsed.matchedWatches, 84);
  assert.equal(parsed.topChannel.channel, 'Science Kids');

  const headRes = await fetch(`${origin}/api/youtube-kids/channels/summary?childId=leo&minCount=10`, { method: 'HEAD' });
  assert.equal(headRes.status, 200);
  assertPrivacyHeaders(headRes.headers, 'HEAD /channels/summary');

  const briefRes = await fetch(`${origin}/api/youtube-kids/brief/export.md?childId=leo`);
  assert.equal(briefRes.status, 200);
  assertPrivacyHeaders(briefRes.headers, 'GET /brief/export.md');
  assert.doesNotMatch(await briefRes.text(), /replace-token-xyz/);
});

async function assertTouchMetrics(page, label) {
  const metrics = await page.evaluate(() => {
    const sels = ['#loadChannelsBtn', '#exportBriefMd', '#exportChannelsCsv', '#exportReportJson', '#channelSearch', '#channelMinCount'];
    const heights = {};
    for (const s of sels) heights[s] = Math.round(document.querySelector(s).getBoundingClientRect().height);
    const chipHeights = Array.from(document.querySelectorAll('#channelMinChips .min-chip'))
      .map((el) => Math.round(el.getBoundingClientRect().height));
    return {
      overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      heights,
      chipHeights,
    };
  });
  assert.equal(metrics.overflowX, false, `zero horizontal overflow at ${label}`);
  for (const [sel, h] of Object.entries(metrics.heights)) assert.ok(h >= 44, `${label} ${sel} >= 44px (${h})`);
  for (const h of metrics.chipHeights) assert.ok(h >= 44, `${label} chip >= 44px (${h})`);
}

async function runViewportCheck(label, viewport, isMobile) {
  authedSub = 'parent-a';
  const context = await browser.newContext({ viewport, isMobile, hasTouch: isMobile });
  const page = await context.newPage();
  const errors = [];
  const failedReqs = [];
  const channelReqs = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('request', (req) => { if (/\/api\/youtube-kids\/channels/.test(req.url())) channelReqs.push(req.url()); });
  page.on('response', (res) => { if (res.status() >= 400) failedReqs.push(`${res.status()} ${res.url()}`); });
  try {
    await page.goto(`${origin}/api/youtube-kids/`, { waitUntil: 'load' });
    await page.locator('#loadChannelsBtn').waitFor({ state: 'visible', timeout: 10000 });
    assert.equal(channelReqs.length, 0, 'zero extra initial channel fetches on load');

    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'skipBrief');

    await page.locator('#loadChannelsBtn').click();
    await page.locator('#channelMinChips .min-chip').first().waitFor({ state: 'visible', timeout: 10000 });
    assert.match(await page.locator('#channelsSummaryStrip').innerText(), /Matched: 3 channels/);

    const chip10 = page.locator('#channelMinChips .min-chip[data-min="10"]');
    await chip10.click();
    assert.equal(await chip10.getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('#channelMinCount').inputValue(), '10');
    await page.waitForFunction(() => document.querySelectorAll('#channelsList .channel-row').length === 2);
    assert.match(await page.locator('#channelsSummaryStrip').innerText(), /Matched: 2 channels/);
    assert.equal(await page.locator('#exportChannelsCsv').getAttribute('href'), '/api/youtube-kids/channels/export.csv?childId=leo&minCount=10');
    assert.equal(await page.locator('#exportReportJson').getAttribute('href'), '/api/youtube-kids/channels/export.json?childId=leo&minCount=10');

    const csvRes = await context.request.get(`${origin}/api/youtube-kids/channels/export.csv?childId=leo&minCount=10`);
    assert.equal(csvRes.status(), 200);
    assert.doesNotMatch(await csvRes.text(), /ReplaceWithFixture|replaceWithFixture/);

    await assertTouchMetrics(page, label);
    assert.deepEqual(failedReqs, [], `zero failed responses: ${failedReqs.join('; ')}`);
    assert.deepEqual(errors, [], `zero console/page errors: ${errors.join('; ')}`);
  } finally {
    await context.close();
  }
}

test('desktop 1440x900: Kid Lens summary strip, clickable min-watch chips, keyboard skip link, and scrubbed exports work cleanly', () => (
  runViewportCheck('desktop 1440x900', { width: 1440, height: 900 }, false)
));

test('phone 412x915: Kid Lens summary strip, clickable min-watch chips, and >= 44px controls work with zero overflow', () => (
  runViewportCheck('phone 412x915', { width: 412, height: 915 }, true)
));
