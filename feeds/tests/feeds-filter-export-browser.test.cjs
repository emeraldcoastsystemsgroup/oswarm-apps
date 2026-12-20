'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const test = require('node:test');

const PKG = path.resolve(__dirname, '..');
const rawTc = process.env.STORE_CI_TOOLCHAIN || path.resolve(PKG, '../scripts/toolchain/node_modules');
const TOOLCHAIN = fs.existsSync(path.join(rawTc, 'node_modules', 'express')) ? path.join(rawTc, 'node_modules') : rawTc;
const express = require(path.join(TOOLCHAIN, 'express'));
const { chromium } = require(path.join(TOOLCHAIN, 'playwright'));

function loadFeedsModules(opts = {}) {
  const calls = { index: [], warm: [], sql: [] };
  const stubs = {
    express,
    '@/shared/logger': { createChildLogger: () => ({ info() {}, warn() {}, error() {}, debug() {} }) },
    '@/app/routes/connectors-routes': {
      getValidAccessToken: async (_pool, sub) => (opts.tokens && Object.prototype.hasOwnProperty.call(opts.tokens, sub) ? opts.tokens[sub] : null),
    },
    '@/app/routes/feeds-indexing': {
      indexUserFeed: async (_ctx, sub) => { calls.index.push(sub); return 0; },
      getFeedSettings: async (_pool, sub) => (opts.settings && opts.settings[sub]) || {
        pollEnabled: true, pollIntervalMinutes: 15, maxChannels: 20, perChannel: 25,
        sentimentEnabled: true, lastSyncedAt: '2026-12-19T15:30:00.000Z',
      },
      updateFeedSettings: async (_pool, _sub, next) => ({
        pollEnabled: next.pollEnabled ?? true, pollIntervalMinutes: next.pollIntervalMinutes ?? 15,
        maxChannels: next.maxChannels ?? 20, perChannel: next.perChannel ?? 25, sentimentEnabled: next.sentimentEnabled ?? true,
      }),
      maybeSyncOnView: (_ctx, sub) => { calls.warm.push(sub); },
    },
  };
  const orig = Module._load;
  Module._load = function patched(req, ...rest) {
    if (Object.prototype.hasOwnProperty.call(stubs, req)) return stubs[req];
    return orig.call(this, req, ...rest);
  };
  try {
    const expPath = path.join(PKG, 'routes/feeds-export.js');
    const routePath = path.join(PKG, 'routes/feeds-routes.js');
    delete require.cache[require.resolve(expPath)];
    delete require.cache[require.resolve(routePath)];
    return {
      feedsExport: require(expPath),
      createFeedsRoutes: require(routePath).createFeedsRoutes,
      calls,
    };
  } finally { Module._load = orig; }
}

test('feeds-export neutralizes CSV formulas, cleans Slack markup, filters accurately, and builds safe digests', () => {
  const { feedsExport } = loadFeedsModules();
  const { cleanSlackMarkup, filterFeedMessages, messagesToCsv, buildFeedDigestPayload, parseFeedFilter } = feedsExport;
  assert.equal(cleanSlackMarkup('Ping <@U123> in <#C1|launch> see <https://example.test|docs> &amp; go'), 'Ping @someone in #launch see docs & go');

  const msgs = [
    { channelId: 'C1', channel: '#launch', type: 'channel', user: 'Alice', text: '=HYPERLINK("https://bad.test") release ready', ts: '1', time: '2026-12-19T15:00:00.000Z', sentiment: 0.72, sentimentLabel: 'positive' },
    { channelId: 'D1', channel: 'DM: Dana', type: 'im', user: 'Dana', text: '+Urgent blocker on staging', ts: '2', time: '2026-12-19T14:30:00.000Z', sentiment: -0.65, sentimentLabel: 'negative' },
    { channelId: 'C2', channel: '#ops', type: 'channel', user: 'Ben', text: 'Routine deployment checklist', ts: '3', time: '2026-12-19T14:00:00.000Z', sentiment: null, sentimentLabel: null },
  ];
  assert.deepEqual(filterFeedMessages(msgs, { type: 'dm' }).map((m) => m.ts), ['2']);
  assert.deepEqual(filterFeedMessages(msgs, { mood: 'positive' }).map((m) => m.ts), ['1']);
  assert.deepEqual(filterFeedMessages(msgs, { channel: '#launch', q: 'release' }).map((m) => m.ts), ['1']);

  const csv = messagesToCsv(msgs);
  assert.ok(csv.startsWith('Posted At,Channel,Type,Author,Mood,Sentiment Score,Message\r\n'));
  assert.match(csv, /"'=HYPERLINK\(""https:\/\/bad\.test""\) release ready"/);
  assert.match(csv, /DM,Dana,negative,-0\.650,'\+Urgent blocker on staging/);
  assert.match(csv, /#ops,Channel,Ben,unscored,,Routine deployment checklist/);

  const digest = buildFeedDigestPayload(msgs, { filter: { type: 'all' }, lastSyncedAt: '2026-12-19T15:30:00.000Z', now: '2026-12-19T15:35:00.000Z' });
  assert.equal(digest.summary.messageCount, 3);
  assert.equal(digest.summary.moodCounts.positive, 1);
  assert.equal(digest.summary.moodCounts.negative, 1);
  assert.equal(digest.summary.moodCounts.unscored, 1);
  assert.throws(() => parseFeedFilter({ mood: 'angry' }));
  assert.throws(() => parseFeedFilter({ unknown: '1' }));
  assert.throws(() => parseFeedFilter({ limit: '-5' }));
});

test('desktop 1440x900 & phone 412x915: Feeds triage filters, hot-area/topic drill-down, and read-only CSV/JSON exports', async (t) => {
  const secretToken = 'replace-with-slack-fixture-token-never-leak';
  const nowIso = new Date(Date.now() - 120_000).toISOString();
  const prevIso = new Date(Date.now() - 600_000).toISOString();
  const rowsBySub = {
    alice: [
      { channel_id: 'C1', channel_name: '#launch', channel_type: 'channel', author_id: 'U1', author_name: 'Alice', text: '=HYPERLINK("https://bad.test") deployment milestone passed', ts: '101', posted_at: nowIso, sentiment: 0.68, sentiment_label: 'positive' },
      { channel_id: 'C1', channel_name: '#launch', channel_type: 'channel', author_id: 'U2', author_name: 'Ben', text: 'deployment checklist verified in staging', ts: '102', posted_at: prevIso, sentiment: 0.45, sentiment_label: 'positive' },
      { channel_id: 'D1', channel_name: 'DM: Dana', channel_type: 'im', author_id: 'U3', author_name: 'Dana', text: 'Can we pause rollout until canary settles?', ts: '103', posted_at: prevIso, sentiment: -0.52, sentiment_label: 'negative' },
    ],
    bob: [
      { channel_id: 'C9', channel_name: '#bob-private', channel_type: 'channel', author_id: 'U9', author_name: 'Bob', text: 'Bob secret thread', ts: '901', posted_at: nowIso, sentiment: 0.1, sentiment_label: 'neutral' },
    ],
  };
  const { createFeedsRoutes, calls } = loadFeedsModules({ tokens: { alice: secretToken } });
  const pool = {
    async query(sql, params) {
      calls.sql.push(sql);
      const [sub, limit] = params;
      return { rows: (rowsBySub[sub] || []).slice(0, limit) };
    },
  };
  let activeSub = 'alice';
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.oidc = activeSub ? { isAuthenticated: () => true, user: { sub: activeSub } } : { isAuthenticated: () => false };
    next();
  });
  app.use('/api/feeds', createFeedsRoutes({ pool, appPackageDir: PKG }));
  app.get('/shared/ui/css/:f', (_q, r) => r.type('text/css').send(''));
  app.get('/shared/ui/js/:f', (_q, r) => r.type('application/javascript').send(''));
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  t.after(() => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }));
  const base = 'http://127.0.0.1:' + server.address().port;

  // Auth, override, filter validation, disconnected 409, and zero-write export checks.
  activeSub = null;
  assert.equal((await fetch(`${base}/api/feeds/export.csv`)).status, 401);
  assert.equal((await fetch(`${base}/api/feeds/export.json`)).status, 401);
  activeSub = 'bob'; // bob has no Slack token -> 409 not connected
  assert.equal((await fetch(`${base}/api/feeds/export.csv`)).status, 409);
  assert.equal((await fetch(`${base}/api/feeds/export.json`)).status, 409);
  activeSub = 'alice';
  assert.equal((await fetch(`${base}/api/feeds/export.csv`, { headers: { 'x-oshal-owner': 'bob' } })).status, 400);
  assert.equal((await fetch(`${base}/api/feeds/export.csv?mood=invalid`)).status, 400);
  assert.equal((await fetch(`${base}/api/feeds/export.json?bad=1`)).status, 400);

  const exportCsv = await fetch(`${base}/api/feeds/export.csv?channel=%23launch&mood=positive`);
  assert.equal(exportCsv.status, 200);
  assert.match(exportCsv.headers.get('content-type') || '', /^text\/csv/i);
  assert.match(exportCsv.headers.get('content-disposition') || '', /attachment; filename="feeds-messages\.csv"/);
  assert.equal(exportCsv.headers.get('x-content-type-options'), 'nosniff');
  const exportCsvText = await exportCsv.text();
  assert.match(exportCsvText, /"'=HYPERLINK\(""https:\/\/bad\.test""\) deployment milestone passed"/);
  assert.doesNotMatch(exportCsvText, /Bob secret thread/);
  assert.doesNotMatch(exportCsvText, /canary settles/);
  assert.equal(exportCsvText.includes(secretToken), false);
  assert.deepEqual(calls.index, [], 'export routes never trigger indexing writes');
  assert.deepEqual(calls.warm, [], 'export routes never trigger background sync');

  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());

  for (const [width, height, mobile] of [[1440, 900, false], [412, 915, true]]) {
    const ctx = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));

    // Disconnected user sees only Connect Slack and hides triage/export bar.
    activeSub = 'bob';
    await page.goto(`${base}/api/feeds/dashboard`, { waitUntil: 'networkidle' });
    await page.locator('#connectBtn').waitFor({ state: 'visible', timeout: 10000 });
    assert.equal(await page.locator('#triageBar').isVisible(), false);
    assert.equal(await page.locator('#syncBtn').isVisible(), false);

    // Connected user sees full triage bar, clickable hot areas/topics, and native exports.
    activeSub = 'alice';
    await page.goto(`${base}/api/feeds/dashboard`, { waitUntil: 'networkidle' });
    await page.locator('#triageBar').waitFor({ state: 'visible', timeout: 10000 });
    await page.locator('#stream .msg').nth(2).waitFor({ state: 'visible', timeout: 10000 });

    const metrics = await page.evaluate(() => {
      const small = [];
      for (const el of document.querySelectorAll('#triageBar button, #triageBar input, #triageBar select, #triageBar a, #topics button, #hotAreas button')) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && (r.width < 44 || r.height < 44)) {
          small.push({ tag: el.tagName, id: el.id, text: el.textContent?.trim(), w: Math.round(r.width), h: Math.round(r.height) });
        }
      }
      return { overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth, small };
    });
    assert.ok(metrics.overflow <= 1, `zero horizontal overflow at ${width}px (delta=${metrics.overflow})`);
    assert.deepEqual(metrics.small, [], `all triage/drill-down controls >= 44x44 at ${width}px: ${JSON.stringify(metrics.small)}`);

    // Click DMs chip -> shows 1 DM message and updates export hrefs.
    await page.locator('.triage-chip[data-feed-type="dm"]').click();
    assert.equal(await page.locator('#stream .msg').count(), 1);
    assert.match(await page.locator('#stream').textContent(), /canary settles/);
    const dmJsonHref = await page.locator('#feedExportJson').getAttribute('href');
    assert.equal(dmJsonHref, '/api/feeds/export.json?type=dm');
    const dmJsonRes = await fetch(`${base}${dmJsonHref}`);
    assert.equal(dmJsonRes.status, 200);
    assert.match(dmJsonRes.headers.get('content-disposition') || '', /attachment; filename="feeds-digest\.json"/);
    const dmDigest = await dmJsonRes.json();
    assert.equal(dmDigest.summary.messageCount, 1);
    assert.equal(dmDigest.messages[0].type, 'dm');
    assert.equal(JSON.stringify(dmDigest).includes(secretToken), false);

    // Click Clear -> restores all 3 messages, then click Trending topic chip "deployment" -> filters to 2 messages.
    await page.locator('#feedClearBtn').click();
    assert.equal(await page.locator('#stream .msg').count(), 3);
    await page.locator('#topics button.chip', { hasText: 'deployment' }).click();
    assert.equal(await page.locator('#stream .msg').count(), 2);
    assert.equal(await page.locator('#feedExportCsv').getAttribute('href'), '/api/feeds/export.csv?q=deployment');

    assert.deepEqual(errors, [], `zero pageerrors at ${width}px: ${errors.join('; ')}`);
    await ctx.close();
  }
});
