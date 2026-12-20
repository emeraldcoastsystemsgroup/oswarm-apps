'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');

delete process.env.DISPLAY;
delete process.env.WAYLAND_DISPLAY;

const PKG = path.resolve(__dirname, '..');
const STORE_ROOT = path.resolve(PKG, '..');
const ROUTE_FILE = path.join(PKG, 'routes', 'kalshi-routes.js');
const EXPORT_FILE = path.join(PKG, 'routes', 'kalshi-export.js');

function resolveDependency(name) {
  const roots = [
    process.env.KALSHI_BROWSER_DEPS,
    process.env.STORE_CI_TOOLCHAIN,
    process.env.OSHAL_CORE_ROOT,
    path.join(STORE_ROOT, 'scripts', 'toolchain'),
  ].filter(Boolean);
  for (const root of roots) {
    const candidate = path.join(path.resolve(root), 'node_modules', name);
    if (fs.existsSync(candidate)) return require(candidate);
  }
  return require(name);
}

const express = resolveDependency('express');
const { chromium } = resolveDependency('playwright');
const exportLib = require(EXPORT_FILE);
const scanConfig = require(path.join(PKG, 'routes', 'kalshi-scan-config.js'));

const NOW = Date.now();
const soon = (hours) => new Date(NOW + hours * 3600000).toISOString();

function fixtureData() {
  const markets = [
    {
      ticker: 'KXWX-26DEC20-T70', eventTicker: 'KXWX-26DEC20', seriesTicker: 'KXWX',
      title: '=HYPERLINK("https://evil.example","High temp above 70F")',
      category: 'Climate and Weather', closeTime: soon(8),
      yesBid: 0.39, yesAsk: 0.40, noBid: 0.59, noAsk: 0.61, lastPrice: 0.40,
      volume: 1400, openInterest: 320, liquidity: 2500, notEvaluable: null,
      hand: {
        ticker: 'KXWX-26DEC20-T70', title: '=HYPERLINK("https://evil.example","High temp above 70F")',
        category: 'Climate and Weather', closeTime: soon(8), side: 'yes', price: 0.40, marketProb: 0.40,
        trueProb: 0.56, calibrationN: 240, feePerContract: 0.017, edgeNet: 0.143, evPerContract: 0.143,
        kellyFraction: 0.12, stakeFraction: 0, confidence: 0.85, riskFlags: [], strength: 'monster',
        spread: 0.01, liquidity: 2500, volume: 1400,
      },
    },
    {
      ticker: 'KXCPI-26DEC-01', eventTicker: 'KXCPI-26DEC', seriesTicker: 'KXCPI',
      title: 'Core CPI monthly change below 0.3%', category: 'Economics', closeTime: soon(12),
      yesBid: 0.54, yesAsk: 0.56, noBid: 0.43, noAsk: 0.45, lastPrice: 0.55,
      volume: 900, openInterest: 210, liquidity: 1800, notEvaluable: null,
      hand: {
        ticker: 'KXCPI-26DEC-01', title: 'Core CPI monthly change below 0.3%',
        category: 'Economics', closeTime: soon(12), side: 'no', price: 0.45, marketProb: 0.45,
        trueProb: 0.44, calibrationN: 180, feePerContract: 0.017, edgeNet: -0.027, evPerContract: -0.027,
        kellyFraction: 0, stakeFraction: 0, confidence: 0.72, riskFlags: [], strength: 'fold',
        spread: 0.02, liquidity: 1800, volume: 900,
      },
    },
    {
      ticker: 'KXLONG-27JAN-01', eventTicker: 'KXLONG-27JAN', seriesTicker: 'KXLONG',
      title: 'Long horizon climate question', category: 'Climate and Weather', closeTime: soon(240),
      yesBid: 0.25, yesAsk: 0.28, noBid: 0.71, noAsk: 0.75, lastPrice: 0.26,
      volume: 300, openInterest: 80, liquidity: 600, hand: null,
      notEvaluable: 'it closes in 10.0 days, beyond the 48-hour horizon the calibration table was measured on',
    },
  ];
  const snapshot = {
    generatedAt: new Date(NOW - 300000).toISOString(),
    payload: {
      generatedAt: new Date(NOW - 300000).toISOString(),
      hands: [markets[0].hand],
      markets,
      evaluable: 2, openPaged: 3, scorecard: [], exchangeActive: true,
      calibrationGeneratedAt: '2026-07-13T00:00:00.000Z', calibrationFileMtime: '2026-07-13T00:00:00.000Z',
      strategy: 'calibration', mayStake: false, gateReason: 'No strategy has 30 settled predictions yet.',
      scanMs: 1200,
    },
  };
  const alerts = new Map([
    ['alice', [{
      user_sub: 'alice', owner_sub: 'alice', apiKey: 'secret-key-id',
      ticker: 'KXWX-26DEC20-T70', strength: 'monster', edge_net: 0.143, channel: 'jarvis', delivered: true,
      created_at: '2026-12-18T12:00:00.000Z', settled: false, won: null, pnl_per_contract: null,
      detail: { title: '+CMD|Alice weather alert', side: 'yes', privateKeyPem: 'SECRET-PEM-DATA' },
    }]],
    ['bob', [{
      user_sub: 'bob',
      ticker: 'KXBOB-SECRET', strength: 'strong', edge_net: 0.088, channel: 'jarvis', delivered: true,
      created_at: '2026-12-18T12:05:00.000Z', settled: true, won: true, pnl_per_contract: 0.42,
      detail: { title: 'Bob private alert', side: 'no' },
    }]],
  ]);
  return { markets, snapshot, alerts };
}

function loadCreateKalshiRoutes(state) {
  const originalLoad = Module._load;
  const logger = { debug() {}, info() {}, warn() {}, error() {} };
  const engine = {
    DEPLOYMENT_SCOPE: '__deployment__',
    SCAN_STRATEGY: 'calibration',
    manifestSettingsSchema: () => ({}),
    readSettingsRow: async () => ({}),
    resolveConfig: async () => scanConfig.resolveScanConfig([]),
    writeSettingsRow: async () => ({}),
    listAlerts: async (_pool, sub, limit) => (state.alerts.get(sub) || []).slice(0, limit),
    alertRecord: async (_pool, sub) => scanConfig.summarizeAlertRecord(state.alerts.get(sub) || []),
    readSnapshot: async () => state.snapshot,
    readCalibration: async () => ({ table: { generatedAt: '2026-07-13T00:00:00.000Z', sampleCounts: {} }, mtime: '2026-07-13T00:00:00.000Z', source: 'shipped' }),
    loadCalibration: () => ({ table: null, mtime: null }),
    scanUnavailableReason: () => null,
    calibrationMissing: () => 'calibration missing',
    lookupMarketLive: async () => ({ ok: false, status: 404, error: 'not found' }),
  };
  const cron = {
    ALERT_TOPIC: 'kalshi-edge',
    KALSHI_SCAN_SCHEDULE: { app: 'kalshi', name: 'background-scan', route: '/api/kalshi/scan/tick' },
    scanRuntimeStatus: () => ({ running: false, startedAt: null, lastError: null, lastMs: 1200, lastSource: 'manual', cyclesRun: 1 }),
    manualRunAllowed: () => ({ allowed: true, retryAfterSeconds: 0 }),
    scanNow: async () => state.snapshot.payload,
    scheduledTick: async () => ({ ran: false, reason: 'fresh' }),
  };
  Module._load = function patchedLoad(request, parent, isMain) {
    if (request === 'express') return express;
    if (request === '@/shared/logger') return { createChildLogger: () => logger };
    if (request === '@/shared/middleware/authz') return { isOperator: () => false };
    if (request === '@/app/routes/connectors-routes') return { getValidAccessToken: async () => 'demo-key:demo-pem' };
    if (request === '@/app/routes/trading-routes-helpers') {
      return { callerSub: (req) => req.oidc?.user?.sub || null, servePage: (dir, file) => (_req, res) => res.sendFile(path.join(dir, file)) };
    }
    if (request === '@/features/prediction-markets') {
      return {
        exchangeTradingActive: async () => true, getScorecard: async () => [], kalshiLiveOrdersEnabled: () => false,
        parseKalshiSecret: () => ({ keyId: 'demo-key', privateKeyPem: 'demo-pem' }),
        getKalshiPortfolio: async () => ({ env: 'demo', balanceDollars: 1000, positions: [], restingOrders: [] }),
        validateOrderRequest: () => 'unused', placeKalshiOrder: async () => { throw new Error('unused'); },
        cancelKalshiOrder: async () => { throw new Error('unused'); },
      };
    }
    if (request === './kalshi-scan-engine' && parent?.filename === ROUTE_FILE) return engine;
    if (request === './kalshi-scan-cron' && parent?.filename === ROUTE_FILE) return cron;
    return originalLoad.call(this, request, parent, isMain);
  };
  delete require.cache[ROUTE_FILE];
  try {
    return require(ROUTE_FILE).createKalshiRoutes;
  } finally {
    Module._load = originalLoad;
  }
}

async function withServer(state, fn) {
  const createKalshiRoutes = loadCreateKalshiRoutes(state);
  const app = express();
  app.use((req, _res, next) => {
    const cookieSub = /(?:^|;\s*)kx_test_sub=([^;]+)/.exec(String(req.headers.cookie || ''))?.[1] || '';
    const sub = req.headers['x-test-sub'] || cookieSub;
    req.oidc = sub ? { isAuthenticated: () => true, user: { sub: String(sub) } } : { isAuthenticated: () => false };
    next();
  });
  app.get('/shared/ui/css/:file', (_req, res) => res.type('text/css').send(''));
  app.get('/shared/ui/js/:file', (_req, res) => res.type('text/javascript').send(''));
  app.get('/cockpit/js/app-workflows.js', (_req, res) => res.type('text/javascript').send('export async function mountConnectedActions(){}'));
  app.get('/api/v1/agent/schedules', (_req, res) => res.json({ schedules: [] }));
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  const pool = { query: async () => ({ rows: [], rowCount: 0 }) };
  app.use('/api/kalshi', createKalshiRoutes({ pool, appPackageDir: PKG }));
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  try {
    await fn(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
}

test('pure export helpers aggregate categories and produce formula-safe plain-word CSV', () => {
  const { markets, alerts } = fixtureData();
  const summary = exportLib.summarizeMarketsByCategory(markets);
  assert.equal(summary.length, 2);
  assert.deepEqual(summary[0], {
    category: 'Climate and Weather', total: 2, withEdge: 1, noEdge: 0, noEstimate: 1,
    bestEdgeCents: 14.3, bestRating: 'Big edge', totalVolume: 1700,
  });
  assert.deepEqual(summary[1], {
    category: 'Economics', total: 1, withEdge: 0, noEdge: 1, noEstimate: 0,
    bestEdgeCents: -2.7, bestRating: 'No edge', totalVolume: 900,
  });
  const mCsv = exportLib.marketsToCsv(markets);
  assert.match(mCsv, /^ticker,title,category,rating,side,yes_ask_cents,no_ask_cents,true_prob_pct,net_edge_cents,volume,liquidity_usd,close_time\r\n/);
  assert.ok(mCsv.includes("'=HYPERLINK("), 'formula neutralized in market title');
  assert.ok(mCsv.includes(',Big edge,YES,40.0,61.0,56.0,14.3,1400,2500.00,'));
  assert.ok(mCsv.includes(',No edge,NO,56.0,45.0,44.0,-2.7,900,1800.00,'));
  assert.ok(mCsv.includes(',No estimate,,28.0,75.0,,,300,600.00,'));

  const aCsv = exportLib.alertsToCsv(alerts.get('alice'));
  assert.match(aCsv, /^announced_at,ticker,title,rating,side,net_edge_cents,outcome,pnl_per_contract_usd,channel,delivered\r\n/);
  assert.ok(aCsv.includes("'+CMD|Alice weather alert,Big edge,YES,14.3,open,,jarvis,true"));

  const mJson = exportLib.buildMarketsJsonExport(markets, '2026-12-19T00:00:00.000Z', false);
  assert.equal(mJson.schema, 'oshal.kalshi.markets.v1');
  assert.equal(mJson.markets[0].rating, 'Big edge');
  assert.equal(mJson.markets[1].rating, 'No edge');
  const aJson = exportLib.buildAlertsJsonExport(alerts.get('alice'), { settled: 0 }, '2026-12-19T00:00:00.000Z');
  assert.equal(aJson.schema, 'oshal.kalshi.alerts.v1');
  const rawAlertJson = JSON.stringify(aJson);
  assert.ok(!rawAlertJson.includes('user_sub') && !rawAlertJson.includes('owner_sub') && !rawAlertJson.includes('secret-key-id') && !rawAlertJson.includes('SECRET-PEM-DATA'), 'credential-free JSON strips subjects and secrets');
});

test('GET/HEAD /markets/summary, /markets/export, and /alerts/export enforce auth, strict query allowlist, override-header rejection, and attachments', async () => {
  const state = fixtureData();
  const OVERRIDE_HEADERS = ['x-oshal-user-sub', 'x-user-sub', 'x-owner-sub', 'x-forwarded-user', 'x-tenant-id', 'x-act-as'];
  await withServer(state, async (base) => {
    for (const [method, url] of [
      ['GET', '/api/kalshi/markets/summary'],
      ['HEAD', '/api/kalshi/markets/summary'],
      ['GET', '/api/kalshi/markets/export?format=csv'],
      ['HEAD', '/api/kalshi/markets/export?format=csv'],
      ['GET', '/api/kalshi/alerts/export?format=csv'],
      ['HEAD', '/api/kalshi/alerts/export?format=csv'],
    ]) {
      const r = await fetch(base + url, { method });
      assert.equal(r.status, 401, `${method} ${url} requires auth`);
      assert.equal(r.headers.get('cache-control'), 'private, no-store');
    }

    const alice = { 'x-test-sub': 'alice' };
    for (const badHeader of OVERRIDE_HEADERS) {
      const h = { ...alice, [badHeader]: 'bob' };
      assert.equal((await fetch(`${base}/api/kalshi/markets/summary`, { headers: h })).status, 400, `summary rejects ${badHeader}`);
      assert.equal((await fetch(`${base}/api/kalshi/markets/export?format=json`, { headers: h })).status, 400, `markets export rejects ${badHeader}`);
      assert.equal((await fetch(`${base}/api/kalshi/alerts/export?format=json`, { headers: h })).status, 400, `alerts export rejects ${badHeader}`);
    }
    for (const badUrl of [
      '/api/kalshi/markets/summary?ownerSub=bob',
      '/api/kalshi/markets/export?format=xml',
      '/api/kalshi/markets/export?format=csv&userSub=bob',
      '/api/kalshi/markets/export?format=csv&format=json',
      '/api/kalshi/markets/export?format=csv&verdict=bogus',
      '/api/kalshi/markets/export?format=csv&sort=bogus',
      '/api/kalshi/markets/export?format=csv&limit=0',
      '/api/kalshi/alerts/export?format=xml',
      '/api/kalshi/alerts/export?format=csv&ownerSub=bob',
      '/api/kalshi/alerts/export?format=csv&limit=-5',
    ]) {
      assert.equal((await fetch(base + badUrl, { headers: alice })).status, 400, `${badUrl} rejected with 400`);
    }

    const headSum = await fetch(`${base}/api/kalshi/markets/summary`, { method: 'HEAD', headers: alice });
    assert.equal(headSum.status, 200);
    assert.equal(headSum.headers.get('cache-control'), 'private, no-store');
    assert.equal(headSum.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(headSum.headers.get('x-export-count'), '2');
    assert.ok(Number(headSum.headers.get('content-length')) > 40);
    assert.equal(await headSum.text(), '');

    const sumRes = await fetch(`${base}/api/kalshi/markets/summary`, { headers: alice });
    assert.equal(sumRes.status, 200);
    assert.equal(sumRes.headers.get('cache-control'), 'private, no-store');
    assert.equal(sumRes.headers.get('x-export-count'), '2');
    const sum = await sumRes.json();
    assert.equal(sum.total, 3);
    assert.equal(sum.categories[0].category, 'Climate and Weather');
    assert.equal(sum.categories[0].withEdge, 1);

    const headM = await fetch(`${base}/api/kalshi/markets/export?format=csv`, { method: 'HEAD', headers: alice });
    assert.equal(headM.status, 200);
    assert.equal(headM.headers.get('cache-control'), 'private, no-store');
    assert.equal(headM.headers.get('x-export-count'), '3');
    assert.equal(headM.headers.get('content-disposition'), 'attachment; filename="kalshi-markets.csv"');
    assert.ok(Number(headM.headers.get('content-length')) > 80);
    assert.equal(await headM.text(), '');

    const csvM = await (await fetch(`${base}/api/kalshi/markets/export?format=csv&category=Economics`, { headers: alice })).text();
    assert.ok(csvM.includes('KXCPI-26DEC-01') && !csvM.includes('KXWX-26DEC20-T70'));

    const jsonMRes = await fetch(`${base}/api/kalshi/markets/export?format=json`, { headers: alice });
    assert.equal(jsonMRes.headers.get('cache-control'), 'private, no-store');
    assert.equal(jsonMRes.headers.get('x-export-count'), '3');
    assert.equal(jsonMRes.headers.get('content-disposition'), 'attachment; filename="kalshi-markets.json"');
    const jsonM = await jsonMRes.json();
    assert.equal(jsonM.schema, 'oshal.kalshi.markets.v1');
    assert.equal(jsonM.exported, 3);
    assert.equal(jsonM.categories.length, 2);
    assert.equal(jsonM.markets[0].rating, 'Big edge');

    const headA = await fetch(`${base}/api/kalshi/alerts/export?format=csv`, { method: 'HEAD', headers: alice });
    assert.equal(headA.status, 200);
    assert.equal(headA.headers.get('cache-control'), 'private, no-store');
    assert.equal(headA.headers.get('x-export-count'), '1');
    assert.equal(headA.headers.get('content-disposition'), 'attachment; filename="kalshi-alerts.csv"');
    const csvA = await (await fetch(`${base}/api/kalshi/alerts/export?format=csv`, { headers: alice })).text();
    assert.ok(csvA.includes("'+CMD|Alice weather alert"), 'Alice alert exported and neutralized');
    assert.ok(!csvA.includes('KXBOB-SECRET'), 'Bob alert never leaks into Alice export');

    const jsonARes = await fetch(`${base}/api/kalshi/alerts/export?format=json`, { headers: alice });
    assert.equal(jsonARes.headers.get('cache-control'), 'private, no-store');
    assert.equal(jsonARes.headers.get('x-export-count'), '1');
    const jsonAText = await jsonARes.text();
    assert.ok(!jsonAText.includes('SECRET-PEM-DATA') && !jsonAText.includes('secret-key-id') && !jsonAText.includes('KXBOB-SECRET'));
    const jsonA = JSON.parse(jsonAText);
    assert.equal(jsonA.schema, 'oshal.kalshi.alerts.v1');
    assert.equal(jsonA.exported, 1);
  });
});

async function openTab(page, tab) {
  const direct = page.locator(`.tab[data-tab="${tab}"]`);
  if (await direct.isVisible()) { await direct.click(); return; }
  await page.locator('#tab-more').click();
  await page.locator(`#more-menu [data-more="${tab}"]`).click();
}

async function runBrowserFlow(browser, base, width, height) {
  const context = await browser.newContext({
    viewport: { width, height },
    isMobile: width < 640,
    hasTouch: width < 640,
    acceptDownloads: true,
  });
  await context.addCookies([{ name: 'kx_test_sub', value: 'alice', url: base }]);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
  try {
    await page.goto(`${base}/api/kalshi/`, { waitUntil: 'networkidle' });
    const skipHref = await page.getAttribute('a.skip-link', 'href');
    assert.equal(skipHref, '#kx-main');
    await openTab(page, 'scan');
    await page.waitForFunction(() => document.querySelectorAll('#kx-cat-summary-rows tr').length === 2);
    const scanMetrics = await page.evaluate(() => ({
      rows: [...document.querySelectorAll('#kx-cat-summary-rows tr')].map((tr) => tr.innerText),
      chips: document.getElementById('kx-summary-chips')?.textContent || '',
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      exportHeights: ['#kx-export-markets-csv', '#kx-export-markets-json'].map((s) => document.querySelector(s).getBoundingClientRect().height),
    }));
    assert.match(scanMetrics.chips, /Categories:\s*2/);
    assert.match(scanMetrics.chips, /Open markets:\s*3/);
    assert.match(scanMetrics.chips, /With an edge:\s*1/);
    assert.ok(scanMetrics.rows[0].includes('Climate and Weather') && scanMetrics.rows[0].includes('Big edge'));
    assert.ok(scanMetrics.rows[1].includes('Economics') && scanMetrics.rows[1].includes('No edge'));
    assert.ok(scanMetrics.scrollWidth <= scanMetrics.clientWidth, `Scan zero overflow at ${width}x${height}`);
    assert.ok(scanMetrics.exportHeights.every((h) => h >= 44), `Scan export links >= 44px at ${width}x${height}`);

    await page.fill('#q', 'KXWX');
    const clearHeight = await page.evaluate(() => document.getElementById('scan-clear').getBoundingClientRect().height);
    assert.ok(clearHeight >= 44, `Clear filters button >= 44px at ${width}x${height}`);
    await page.focus('#q');
    await page.keyboard.press('Escape');
    assert.equal(await page.inputValue('#q'), '', `Escape clears Scan search at ${width}x${height}`);
    assert.equal(await page.evaluate(() => document.getElementById('scan-clear').hidden), true);

    const [mktDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.click('#kx-export-markets-csv'),
    ]);
    assert.equal(mktDownload.suggestedFilename(), 'kalshi-markets.csv');
    const mktCsv = fs.readFileSync(await mktDownload.path(), 'utf8');
    assert.ok(mktCsv.includes("'=HYPERLINK(") && mktCsv.includes('Big edge'));

    await openTab(page, 'alerts');
    await page.waitForFunction(() => document.querySelectorAll('#alert-rows tr').length === 1);
    const alertMetrics = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      exportHeights: ['#kx-export-alerts-csv', '#kx-export-alerts-json'].map((s) => document.querySelector(s).getBoundingClientRect().height),
    }));
    assert.ok(alertMetrics.scrollWidth <= alertMetrics.clientWidth, `Alerts zero overflow at ${width}x${height}`);
    assert.ok(alertMetrics.exportHeights.every((h) => h >= 44), `Alerts export links >= 44px at ${width}x${height}`);

    const [alertDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.click('#kx-export-alerts-csv'),
    ]);
    assert.equal(alertDownload.suggestedFilename(), 'kalshi-alerts.csv');
    const alertCsv = fs.readFileSync(await alertDownload.path(), 'utf8');
    assert.ok(alertCsv.includes("'+CMD|Alice weather alert") && !alertCsv.includes('KXBOB-SECRET'));
    assert.deepEqual(errors, [], `zero console/page errors at ${width}x${height}`);
  } finally {
    await context.close();
  }
}

test('Chromium 1440x900 and 412x915 render category breakdown and download native market & alert CSVs', async () => {
  const state = fixtureData();
  await withServer(state, async (base) => {
    const browser = await chromium.launch({ headless: true });
    try {
      await runBrowserFlow(browser, base, 1440, 900);
      await runBrowserFlow(browser, base, 412, 915);
    } finally {
      await browser.close();
    }
  });
});
