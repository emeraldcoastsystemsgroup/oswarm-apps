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
  const calls = { index: [], warm: [] };
  const stubs = {
    express,
    '@/shared/logger': { createChildLogger: () => ({ info() {}, warn() {}, error() {}, debug() {} }) },
    '@/app/routes/connectors-routes': {
      getValidAccessToken: async (_pool, sub) => (opts.tokens && Object.prototype.hasOwnProperty.call(opts.tokens, sub) ? opts.tokens[sub] : null),
    },
    '@/app/routes/feeds-indexing': {
      indexUserFeed: async (_ctx, sub) => { calls.index.push(sub); return 0; },
      getFeedSettings: async () => ({
        pollEnabled: true, pollIntervalMinutes: 15, maxChannels: 20, perChannel: 25,
        sentimentEnabled: true, lastSyncedAt: '2026-12-19T18:00:00.000Z',
      }),
      updateFeedSettings: async (_pool, _sub, next) => next,
      maybeSyncOnView: (_ctx, sub) => { calls.warm.push(sub); },
    },
  };
  const orig = Module._load;
  Module._load = (req, ...rest) => (Object.prototype.hasOwnProperty.call(stubs, req) ? stubs[req] : orig.call(Module, req, ...rest));
  try {
    const expPath = path.join(PKG, 'routes/feeds-export.js');
    const routePath = path.join(PKG, 'routes/feeds-routes.js');
    delete require.cache[require.resolve(expPath)];
    delete require.cache[require.resolve(routePath)];
    return { feedsExport: require(expPath), createFeedsRoutes: require(routePath).createFeedsRoutes, calls };
  } finally { Module._load = orig; }
}

async function createFeedsHarness(t, secretToken) {
  const nowIso = new Date(Date.now() - 90_000).toISOString();
  const prevIso = new Date(Date.now() - 420_000).toISOString();
  const rowsBySub = {
    alice: [
      { channel_id: 'C1', channel_name: '=SUM(A1)#launch', channel_type: 'channel', author_id: 'U1', author_name: 'Alice', text: 'Ship notes <img src=x onerror="window.__feedsXss=1">', ts: '201', posted_at: nowIso, sentiment: 0.71, sentiment_label: 'positive' },
      { channel_id: 'C1', channel_name: '=SUM(A1)#launch', channel_type: 'channel', author_id: 'U2', author_name: 'Ben', text: 'Checklist signed off for release', ts: '202', posted_at: prevIso, sentiment: 0.05, sentiment_label: 'neutral' },
      { channel_id: 'D1', channel_name: '+DM: Dana', channel_type: 'im', author_id: 'U3', author_name: 'Dana', text: 'Hold staging deploy for five minutes', ts: '203', posted_at: prevIso, sentiment: -0.62, sentiment_label: 'negative' },
    ],
    bob: [
      { channel_id: 'C9', channel_name: '#bob-only', channel_type: 'channel', author_id: 'U9', author_name: 'Bob', text: 'Private bob message', ts: '901', posted_at: nowIso, sentiment: 0.2, sentiment_label: 'positive' },
    ],
  };
  const { createFeedsRoutes, calls } = loadFeedsModules({ tokens: { alice: secretToken } });
  const pool = { async query(_sql, [sub, limit]) { return { rows: (rowsBySub[sub] || []).slice(0, limit) }; } };
  const state = { sub: 'alice' };
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.oidc = state.sub ? { isAuthenticated: () => true, user: { sub: state.sub } } : { isAuthenticated: () => false };
    next();
  });
  app.use('/api/feeds', createFeedsRoutes({ pool, appPackageDir: PKG }));
  app.get('/shared/ui/css/:f', (_q, r) => r.type('text/css').send(''));
  app.get('/shared/ui/js/:f', (_q, r) => r.type('application/javascript').send(''));
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  t.after(() => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }));
  return { base: `http://127.0.0.1:${server.address().port}`, state, calls };
}

async function assertSummaryRouteGuards(base, state, secretToken, calls) {
  state.sub = null;
  assert.equal((await fetch(`${base}/api/feeds/summary`)).status, 401);
  assert.equal((await fetch(`${base}/api/feeds/channels/export.csv`)).status, 401);
  state.sub = 'bob';
  assert.equal((await fetch(`${base}/api/feeds/summary`)).status, 409);
  assert.equal((await fetch(`${base}/api/feeds/channels/export.csv`)).status, 409);
  state.sub = 'alice';
  for (const hdr of ['x-oshal-owner', 'x-oshal-tenant-id', 'x-tenant-id', 'x-oshal-principal-id']) {
    assert.equal((await fetch(`${base}/api/feeds/summary`, { headers: { [hdr]: 'bob' } })).status, 400);
    assert.equal((await fetch(`${base}/api/feeds/channels/export.csv`, { headers: { [hdr]: 'bob' } })).status, 400);
  }
  assert.equal((await fetch(`${base}/api/feeds/summary?bad=1`)).status, 400);
  assert.equal((await fetch(`${base}/api/feeds/channels/export.csv?mood=invalid`)).status, 400);

  const sumRes = await fetch(`${base}/api/feeds/summary`);
  assert.equal(sumRes.status, 200);
  assert.equal(sumRes.headers.get('cache-control'), 'private, no-store');
  assert.equal(sumRes.headers.get('x-content-type-options'), 'nosniff');
  const sum = await sumRes.json();
  assert.deepEqual([sum.summary.messageCount, sum.summary.channelCount, sum.summary.dmCount, sum.summary.channelMessageCount, sum.summary.authorCount], [3, 2, 1, 2, 3]);
  assert.equal(JSON.stringify(sum).includes('bob-only'), false);
  assert.equal(JSON.stringify(sum).includes(secretToken), false);

  const headRes = await fetch(`${base}/api/feeds/channels/export.csv`, { method: 'HEAD' });
  assert.equal(headRes.status, 200);
  assert.match(headRes.headers.get('content-disposition') || '', /attachment; filename="feeds-channels\.csv"/);
  assert.equal(headRes.headers.get('cache-control'), 'private, no-store');
  assert.equal(headRes.headers.get('x-content-type-options'), 'nosniff');

  const csvRes = await fetch(`${base}/api/feeds/channels/export.csv`);
  assert.equal(csvRes.status, 200);
  const csvText = await csvRes.text();
  assert.ok(csvText.startsWith('Channel,Type,Messages,Authors,Positive,Neutral,Negative,Unscored,Latest Message At\r\n'));
  assert.match(csvText, /'=SUM\(A1\)#launch,Channel,2,2,1,1,0,0,/);
  assert.match(csvText, /'\+DM: Dana,DM,1,1,0,0,1,0,/);
  assert.equal(csvText.includes('bob-only'), false);
  assert.equal(csvText.includes(secretToken), false);
  assert.deepEqual([calls.index, calls.warm], [[], []]);
}

async function verifyFeedsViewport(browser, base, state, secretToken, width, height, mobile) {
  const ctx = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

  state.sub = 'bob';
  await page.goto(`${base}/api/feeds/dashboard`, { waitUntil: 'networkidle' });
  await page.locator('#connectBtn').waitFor({ state: 'visible', timeout: 10000 });
  assert.equal(await page.locator('#channelSummaryStrip').isVisible(), false);
  assert.equal(await page.locator('#feedExportChannelsCsv').isVisible(), false);

  state.sub = 'alice';
  await page.goto(`${base}/api/feeds/dashboard`, { waitUntil: 'networkidle' });
  await page.locator('#channelSummaryStrip .summary-pill').first().waitFor({ state: 'visible', timeout: 10000 });
  assert.equal(await page.evaluate(() => window.__feedsXss), undefined, 'XSS payload must stay inert');

  await page.keyboard.press('Tab');
  const skipBox = await page.locator('.skip-link').boundingBox();
  assert.ok(skipBox && skipBox.x >= 0 && skipBox.height >= 44 && skipBox.width >= 44, `skip link visible on focus at ${width}px`);
  assert.equal(await page.locator('.skip-link').getAttribute('href'), '#workArea');

  const summaryText = await page.locator('#channelSummaryStrip').textContent();
  assert.match(summaryText || '', /Channels:\s*2/);
  assert.match(summaryText || '', /DMs:\s*1/);

  await page.locator('.triage-chip[data-feed-type="dm"]').click();
  const dmSummaryText = await page.locator('#channelSummaryStrip').textContent();
  assert.match(dmSummaryText || '', /Channels:\s*0/);
  assert.match(dmSummaryText || '', /DMs:\s*1/);
  const chCsvHref = await page.locator('#feedExportChannelsCsv').getAttribute('href');
  assert.equal(chCsvHref, '/api/feeds/channels/export.csv?type=dm');
  const chCsvRes = await fetch(`${base}${chCsvHref}`);
  assert.equal(chCsvRes.status, 200);
  const chCsvText = await chCsvRes.text();
  assert.match(chCsvText, /'\+DM: Dana,DM,1,1,0,0,1,0,/);
  assert.doesNotMatch(chCsvText, /#launch/);
  assert.equal(chCsvText.includes(secretToken), false);

  const layout = await page.evaluate(() => {
    const small = [];
    for (const el of document.querySelectorAll('#triageBar button, #triageBar input, #triageBar select, #triageBar a')) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && (r.width < 44 || r.height < 44)) small.push({ id: el.id, w: Math.round(r.width), h: Math.round(r.height) });
    }
    return { overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth, small };
  });
  assert.ok(layout.overflow <= 1, `zero overflow at ${width}px (delta=${layout.overflow})`);
  assert.deepEqual(layout.small, [], `all triage controls >= 44x44 at ${width}px`);
  assert.deepEqual(errors, [], `zero console/page errors at ${width}px: ${errors.join('; ')}`);
  await ctx.close();
}

test('summarizeFeedChannels aggregates volume, authors, moods, latest timestamps, and formula-safe channel CSV', () => {
  const { feedsExport } = loadFeedsModules();
  const payload = feedsExport.summarizeFeedChannels([
    { channelId: 'C2', channel: '@ops', type: 'channel', user: 'Ben', text: 'Ok', ts: '1', time: '2026-12-19T14:00:00.000Z', sentiment: null, sentimentLabel: null },
    { channelId: 'C1', channel: '=launch', type: 'channel', user: 'Alice', text: 'Go', ts: '2', time: '2026-12-19T15:00:00.000Z', sentiment: 0.8, sentimentLabel: 'positive' },
    { channelId: 'C1', channel: '=launch', type: 'channel', user: 'Alice', text: 'Done', ts: '3', time: '2026-12-19T16:00:00.000Z', sentiment: -0.4, sentimentLabel: 'negative' },
    { channelId: 'D1', channel: '-DM: Sam', type: 'im', user: 'Sam', text: 'Ping', ts: '4', time: '2026-12-19T15:30:00.000Z', sentiment: 0, sentimentLabel: 'neutral' },
  ], { filter: { type: 'all' }, lastSyncedAt: '2026-12-19T16:05:00.000Z', now: '2026-12-19T16:10:00.000Z' });

  assert.deepEqual(payload.summary, {
    messageCount: 4, channelCount: 3, dmCount: 1, channelMessageCount: 3, authorCount: 3,
    moodCounts: { positive: 1, neutral: 1, negative: 1, unscored: 1 },
  });
  assert.equal(payload.channels[0].channel, '=launch');
  assert.equal(payload.channels[0].authorCount, 1);
  assert.equal(payload.channels[0].latestMessageAt, '2026-12-19T16:00:00.000Z');
  const csv = feedsExport.channelSummaryToCsv(payload);
  assert.match(csv, /^Channel,Type,Messages,Authors,Positive,Neutral,Negative,Unscored,Latest Message At\r\n/);
  assert.match(csv, /'=launch,Channel,2,1,1,0,1,0,2026-12-19T16:00:00\.000Z/);
  assert.match(csv, /'-DM: Sam,DM,1,1,0,1,0,0,2026-12-19T15:30:00\.000Z/);
  assert.match(csv, /'@ops,Channel,1,1,0,0,0,1,2026-12-19T14:00:00\.000Z/);
});

test('desktop 1440x900 & phone 412x915: Feeds summary API, channel CSV export, skip-link focus, and XSS safety', async (t) => {
  const secretToken = 'replace-with-feeds-summary-fixture-token';
  const { base, state, calls } = await createFeedsHarness(t, secretToken);
  await assertSummaryRouteGuards(base, state, secretToken, calls);
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  for (const [w, h, mobile] of [[1440, 900, false], [412, 915, true]]) {
    await verifyFeedsViewport(browser, base, state, secretToken, w, h, mobile);
  }
});
