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

const ALL_OVERRIDE_HEADERS = [
  'x-user-id',
  'x-user-sub',
  'x-tenant-id',
  'x-forwarded-user',
  'x-remote-user',
  'x-auth-user',
  'x-oshal-tenant-id',
  'x-oshal-owner',
  'x-oshal-principal-id',
];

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
        sentimentEnabled: true, lastSyncedAt: '2026-12-19T19:00:00.000Z',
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

async function createVoicesHarness(t, secretToken) {
  const nowIso = new Date(Date.now() - 60_000).toISOString();
  const prevIso = new Date(Date.now() - 300_000).toISOString();
  const rowsBySub = {
    alice: [
      { channel_id: 'C1', channel_name: '#launch', channel_type: 'channel', author_id: 'U1-RAW-ID', author_name: '=CMD Alice', text: 'Ship milestone <img src=x onerror="window.__voiceXss=1">', ts: '301', posted_at: nowIso, sentiment: 0.8, sentiment_label: 'positive' },
      { channel_id: 'C2', channel_name: '#ops', channel_type: 'channel', author_id: 'U1-RAW-ID', author_name: '=CMD Alice', text: 'Canary healthy after rollout', ts: '302', posted_at: prevIso, sentiment: 0.05, sentiment_label: 'neutral' },
      { channel_id: 'D1', channel_name: 'DM: Dana', channel_type: 'im', author_id: 'U3-RAW-ID', author_name: '<img src=x onerror="window.__voiceXss=2"> Dana', text: '+Hold deploy until QA signs off', ts: '303', posted_at: prevIso, sentiment: -0.6, sentiment_label: 'negative' },
    ],
    bob: [
      { channel_id: 'C9', channel_name: '#bob-secret', channel_type: 'channel', author_id: 'U9-RAW-ID', author_name: 'Bob Private', text: 'Bob only note', ts: '901', posted_at: nowIso, sentiment: 0.2, sentiment_label: 'positive' },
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

test('feeds-export voices & channels JSON unit: array-param rejection, voice aggregation, formula-safe CSV, no userId leakage', () => {
  const { feedsExport } = loadFeedsModules();
  for (const bad of [
    { type: ['dm', 'channel'] },
    { mood: ['positive', 'negative'] },
    { channel: ['#a', '#b'] },
    { q: ['a', 'b'] },
    { limit: ['10', '20'] },
  ]) {
    assert.throws(() => feedsExport.parseFeedFilter(bad));
  }

  const msgs = [
    { channelId: 'C1', channel: '#launch', type: 'channel', userId: 'U-SECRET-1', user: '=Alice', text: 'Go', ts: '1', time: '2026-12-19T18:00:00.000Z', sentiment: 0.7, sentimentLabel: 'positive' },
    { channelId: 'C2', channel: '#ops', type: 'channel', userId: 'U-SECRET-1', user: '=Alice', text: 'Steady', ts: '2', time: '2026-12-19T19:00:00.000Z', sentiment: 0.0, sentimentLabel: 'neutral' },
    { channelId: 'D1', channel: 'DM: Dana', type: 'im', userId: 'U-SECRET-2', user: '+Dana', text: 'Wait', ts: '3', time: '2026-12-19T18:30:00.000Z', sentiment: -0.5, sentimentLabel: 'negative' },
  ];
  const voices = feedsExport.summarizeFeedVoices(msgs, { filter: { type: 'all' }, lastSyncedAt: '2026-12-19T19:05:00.000Z', now: '2026-12-19T19:10:00.000Z' });
  assert.equal(voices.schema, 'feeds-voices-summary.v1');
  assert.equal(voices.summary.messageCount, 3);
  assert.equal(voices.summary.voiceCount, 2);
  assert.equal(voices.summary.channelCount, 3);
  assert.equal(voices.voices[0].author, '=Alice');
  assert.equal(voices.voices[0].channelCount, 2);
  assert.equal(voices.voices[0].latestMessageAt, '2026-12-19T19:00:00.000Z');
  assert.equal(JSON.stringify(voices).includes('U-SECRET-1'), false);

  const csv = feedsExport.voicesSummaryToCsv(voices);
  assert.ok(csv.startsWith('Author,Messages,Channels,Channel Messages,DM Messages,Positive,Neutral,Negative,Unscored,Latest Message At\r\n'));
  assert.match(csv, /'=Alice,2,2,2,0,1,1,0,0,2026-12-19T19:00:00\.000Z/);
  assert.match(csv, /'\+Dana,1,1,0,1,0,0,1,0,2026-12-19T18:30:00\.000Z/);

  const chSummary = feedsExport.summarizeFeedChannels(msgs, { filter: { type: 'all' }, lastSyncedAt: '2026-12-19T19:05:00.000Z', now: '2026-12-19T19:10:00.000Z' });
  const chJson = feedsExport.buildChannelsJsonExport(chSummary);
  assert.equal(chJson.schema, 'feeds-channels-export.v1');
  assert.equal(chJson.summary.channelCount, 3);
});

test('compiled Feeds routes enforce all 9 override headers, array-param 400, 401/409, owner isolation, and GET/HEAD parity', async (t) => {
  const secretToken = 'replace-with-feeds-voices-fixture-token';
  const { base, state, calls } = await createVoicesHarness(t, secretToken);

  const routes = [
    { path: '/api/feeds/channels/export.json', filename: 'feeds-channels.json' },
    { path: '/api/feeds/voices/summary', filename: null },
    { path: '/api/feeds/voices/export.csv', filename: 'feeds-voices.csv' },
    { path: '/api/feeds/voices/export.json', filename: 'feeds-voices.json' },
    { path: '/api/feeds/export.csv', filename: 'feeds-messages.csv' },
  ];

  // 401 unauthenticated
  state.sub = null;
  for (const r of routes) {
    assert.equal((await fetch(`${base}${r.path}`)).status, 401);
    assert.equal((await fetch(`${base}${r.path}`, { method: 'HEAD' })).status, 401);
  }

  // 409 disconnected
  state.sub = 'bob';
  for (const r of routes) {
    assert.equal((await fetch(`${base}${r.path}`)).status, 409);
  }

  // 400 all 9 caller-override headers + array query params + unknown token key
  state.sub = 'alice';
  for (const hdr of ALL_OVERRIDE_HEADERS) {
    for (const r of routes) {
      const res = await fetch(`${base}${r.path}`, { headers: { [hdr]: 'bob' } });
      assert.equal(res.status, 400, `${hdr} refused on ${r.path}`);
      assert.equal((await res.json()).error, 'caller_override_refused');
    }
  }
  assert.equal((await fetch(`${base}/api/feeds/voices/summary?type=dm&type=channel`)).status, 400);
  assert.equal((await fetch(`${base}/api/feeds/channels/export.json?token=replace-with-value`)).status, 400);

  // GET and HEAD parity + Content-Length + private, no-store + nosniff + zero token/bob/raw-ID leakage
  for (const r of routes) {
    const getRes = await fetch(`${base}${r.path}`);
    assert.equal(getRes.status, 200);
    assert.equal(getRes.headers.get('cache-control'), 'private, no-store');
    assert.equal(getRes.headers.get('x-content-type-options'), 'nosniff');
    if (r.filename) {
      assert.equal(getRes.headers.get('content-disposition'), `attachment; filename="${r.filename}"`);
    }
    const body = await getRes.text();
    assert.equal(Number(getRes.headers.get('content-length')), Buffer.byteLength(body, 'utf8'));
    assert.equal(body.includes(secretToken), false);
    assert.equal(body.includes('Bob Private'), false);
    assert.equal(body.includes('U1-RAW-ID'), false);

    const headRes = await fetch(`${base}${r.path}`, { method: 'HEAD' });
    assert.equal(headRes.status, 200);
    assert.equal(headRes.headers.get('cache-control'), 'private, no-store');
    assert.equal(headRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(Number(headRes.headers.get('content-length')), Buffer.byteLength(body, 'utf8'));
    assert.equal(await headRes.text(), '');
  }

  const voicesCsv = await (await fetch(`${base}/api/feeds/voices/export.csv`)).text();
  assert.match(voicesCsv, /'=CMD Alice,2,2,2,0,1,1,0,0,/);
  assert.deepEqual([calls.index, calls.warm], [[], []], 'read-only routes never trigger sync writes');
});

test('desktop 1440x900 & phone 412x915: clickable pure-DOM Top voices, inert XSS, and synced Channels JSON + Voices CSV/JSON exports', async (t) => {
  const secretToken = 'replace-with-feeds-voices-browser-token';
  const { base, state } = await createVoicesHarness(t, secretToken);
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());

  for (const [width, height, mobile] of [[1440, 900, false], [412, 915, true]]) {
    const ctx = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

    // Disconnected user hides voice/channel exports and top voices.
    state.sub = 'bob';
    await page.goto(`${base}/api/feeds/dashboard`, { waitUntil: 'networkidle' });
    await page.locator('#connectBtn').waitFor({ state: 'visible', timeout: 10000 });
    assert.equal(await page.locator('#feedExportChannelsJson').isVisible(), false);
    assert.equal(await page.locator('#feedExportVoicesCsv').isVisible(), false);
    assert.equal(await page.locator('#feedExportVoicesJson').isVisible(), false);

    // Connected user renders pure-DOM Top voices & stream with inert XSS handling.
    state.sub = 'alice';
    await page.goto(`${base}/api/feeds/dashboard`, { waitUntil: 'networkidle' });
    await page.locator('#topUsers .voice-btn').first().waitFor({ state: 'visible', timeout: 10000 });
    assert.equal(await page.evaluate(() => window.__voiceXss), undefined, 'hostile XSS author/message stayed inert');
    assert.equal(await page.locator('#topUsers img, #stream img').count(), 0, 'zero injected img tags');

    // Touch targets >= 44x44 and zero horizontal overflow.
    const layout = await page.evaluate(() => {
      const small = [];
      for (const el of document.querySelectorAll('#topUsers .voice-btn, #feedExportChannelsJson, #feedExportVoicesCsv, #feedExportVoicesJson')) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && (r.width < 44 || r.height < 44)) {
          small.push({ id: el.id, cls: el.className, w: Math.round(r.width), h: Math.round(r.height) });
        }
      }
      return { overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth, small };
    });
    assert.ok(layout.overflow <= 1, `zero horizontal overflow at ${width}px (delta=${layout.overflow})`);
    assert.deepEqual(layout.small, [], `voice/export controls >= 44x44 at ${width}px: ${JSON.stringify(layout.small)}`);

    // Click Top voice "=CMD Alice" -> filters stream to 2 messages, toggles aria-pressed, syncs export links.
    const aliceVoice = page.locator('#topUsers .voice-btn', { hasText: '=CMD Alice' });
    await aliceVoice.click();
    assert.equal(await aliceVoice.getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('#stream .msg').count(), 2);

    const vCsvHref = await page.locator('#feedExportVoicesCsv').getAttribute('href');
    const vJsonHref = await page.locator('#feedExportVoicesJson').getAttribute('href');
    const cJsonHref = await page.locator('#feedExportChannelsJson').getAttribute('href');
    assert.equal(vCsvHref, '/api/feeds/voices/export.csv?q=%3DCMD+Alice');
    assert.equal(vJsonHref, '/api/feeds/voices/export.json?q=%3DCMD+Alice');
    assert.equal(cJsonHref, '/api/feeds/channels/export.json?q=%3DCMD+Alice');

    const [rVCsv, rVJson, rCJson] = await Promise.all([
      fetch(`${base}${vCsvHref}`),
      fetch(`${base}${vJsonHref}`),
      fetch(`${base}${cJsonHref}`),
    ]);
    assert.equal(rVCsv.status, 200);
    assert.match(await rVCsv.text(), /'=CMD Alice,2,2,2,0,1,1,0,0,/);
    assert.equal(rVJson.status, 200);
    assert.equal((await rVJson.json()).summary.voiceCount, 1);
    assert.equal(rCJson.status, 200);
    assert.equal((await rCJson.json()).schema, 'feeds-channels-export.v1');

    // Clicking the active Top voice again clears the filter and restores all 3 messages.
    await aliceVoice.click();
    assert.equal(await aliceVoice.getAttribute('aria-pressed'), 'false');
    assert.equal(await page.locator('#stream .msg').count(), 3);

    assert.deepEqual(errors, [], `zero console/page errors at ${width}px: ${errors.join('; ')}`);
    await ctx.close();
  }
});
