'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const Module = require('node:module');

const ROOT = path.resolve(__dirname, '..');
const TOOLCHAIN = path.resolve(ROOT, '../scripts/toolchain/node_modules');
const express = require(path.join(TOOLCHAIN, 'express'));
const { chromium } = require(path.join(TOOLCHAIN, 'playwright'));

const { alignOhlcvSeries, precomputeFeatures, scoreUniverseAtBar } = require(path.join(ROOT, 'routes/quant/alpha-engine'));
const { fitPlattCalibration, computeCrossSectionalRankIc, runBlindWalkForwardTuning } = require(path.join(ROOT, 'routes/quant/walk-forward-tuner'));
const { classifyMarketSession } = require(path.join(ROOT, 'routes/quant/market-calendar'));
const { FUTURES_PRESETS, computeFuturesFeatures } = require(path.join(ROOT, 'routes/quant/futures-cta'));
const { applyInternalAssessments, runMetaStrategyOfStrategies, buildShadowReadinessAudit } = require(path.join(ROOT, 'routes/quant/meta-allocator'));
const { ToolRegistry, loanAmortizationTool, bondYieldDurationTool } = require(path.join(ROOT, 'routes/research/tools-registry'));
const { detailsHost } = require('./support/native-details-host');

/** Deterministic multi-symbol OHLCV generator (zero external network). */
function buildSyntheticSeries(specs, bars = 280, interval = '1d') {
  const out = {};
  const startMs = Date.parse('2025-01-02T14:30:00Z');
  for (let sIdx = 0; sIdx < specs.length; sIdx += 1) {
    const [sym, startPx, drift, vol] = specs[sIdx];
    let px = startPx;
    let seed = (sIdx + 1) * 9301 + 49297;
    const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return (seed / 0xffffffff) - 0.5; };
    const arr = [];
    for (let i = 0; i < bars; i += 1) {
      const tMs = interval === '15m' ? startMs + i * 15 * 60_000 : startMs + i * 86_400_000;
      const iso = new Date(tMs).toISOString();
      const regimeDrift = i > bars * 0.65 && sym !== 'PG' && sym !== 'GLD' && sym !== 'GC=F' && sym !== 'ZN=F' ? -drift * 0.65 : drift;
      const ret = regimeDrift + rand() * vol * 2;
      const open = px * (1 + rand() * vol * 0.25);
      const close = Math.max(5, px * (1 + ret));
      const high = Math.max(open, close) * (1 + Math.abs(rand()) * vol * 0.5);
      const low = Math.max(1, Math.min(open, close) * (1 - Math.abs(rand()) * vol * 0.5));
      px = close;
      arr.push({
        date: interval === '15m' ? iso : iso.slice(0, 10),
        timestamp: interval === '15m' ? iso : undefined,
        open: Number(open.toFixed(2)), high: Number(high.toFixed(2)),
        low: Number(low.toFixed(2)), close: Number(close.toFixed(2)),
        volume: 1_000_000 + Math.floor(Math.abs(rand()) * 500_000),
      });
    }
    out[sym] = arr;
  }
  return out;
}

function syntheticUniverse(bars = 280, interval = '1d') {
  return buildSyntheticSeries([
    ['SPY', 500, 0.0003, 0.009], ['DIA', 430, 0.0002, 0.008], ['QQQ', 480, 0.0005, 0.013], ['IWM', 215, 0.0002, 0.012],
    ['EFA', 82, 0.0002, 0.009], ['EEM', 45, 0.0001, 0.012], ['UUP', 29, 0.0001, 0.005], ['IBIT', 58, 0.0006, 0.025],
    ['AAPL', 210, 0.0006, 0.013], ['MSFT', 410, 0.0005, 0.012], ['NVDA', 130, 0.0009, 0.022],
    ['PG', 165, 0.0004, 0.007], ['COST', 920, 0.0007, 0.010], ['V', 350, 0.0005, 0.009],
    ['GLD', 240, 0.0004, 0.007], ['TLT', 90, 0.0001, 0.008],
  ], bars, interval);
}

function syntheticFutures(bars = 280, interval = '1d') {
  return buildSyntheticSeries([
    ['ES=F', 5800, 0.0003, 0.009], ['NQ=F', 20500, 0.0005, 0.013], ['YM=F', 43000, 0.0002, 0.008], ['RTY=F', 2200, 0.0001, 0.012],
    ['GC=F', 2650, 0.0006, 0.008], ['SI=F', 31, 0.0007, 0.018], ['HG=F', 4.3, 0.0002, 0.014],
    ['CL=F', 70, -0.0003, 0.019], ['NG=F', 3.1, 0.0001, 0.032],
    ['ZN=F', 110, 0.0001, 0.005], ['ZB=F', 118, 0.0001, 0.007], ['6E=F', 1.08, -0.0002, 0.006],
  ], bars, interval);
}

test('alpha-engine and futures-cta are strictly causal: scrambling bars after t produces bit-for-bit identical signals at t', () => {
  const base = syntheticUniverse(160, '1d');
  const scrambled = JSON.parse(JSON.stringify(base));
  const checkIdx = 110;
  for (const sym of Object.keys(scrambled)) {
    for (let i = checkIdx + 1; i < scrambled[sym].length; i += 1) {
      scrambled[sym][i].open *= 3.7; scrambled[sym][i].high *= 4.1;
      scrambled[sym][i].low *= 0.2; scrambled[sym][i].close *= 2.9; scrambled[sym][i].volume *= 9;
    }
  }
  const params = { momLookback: 42, skipBars: 3, volLookback: 20, trendLookback: 50, regimeLookback: 90, wMom: 0.45, wTrend: 0.25, wRelStr: 0.20, wRev: 0.10, wVolFlow: 0, wLowVol: 0, probIntercept: -0.05, probSlope: 0.18, volTargetAnnual: 0.16, regimeFloorScale: 0.35 };
  const a1 = alignOhlcvSeries(base, 'SPY'), a2 = alignOhlcvSeries(scrambled, 'SPY');
  assert.deepEqual(scoreUniverseAtBar(a1, precomputeFeatures(a1, params), checkIdx, params), scoreUniverseAtBar(a2, precomputeFeatures(a2, params), checkIdx, params));

  const futBase = syntheticFutures(150, '1d');
  const futScram = JSON.parse(JSON.stringify(futBase));
  for (const sym of Object.keys(futScram)) {
    for (let i = checkIdx + 1; i < futScram[sym].length; i += 1) {
      futScram[sym][i].open *= 2.3; futScram[sym][i].high *= 2.6; futScram[sym][i].low *= 0.3; futScram[sym][i].close *= 1.9;
    }
  }
  const f1 = computeFuturesFeatures(alignOhlcvSeries(futBase, 'ES=F'), FUTURES_PRESETS['cta-trend-plus-fade'], 252);
  const f2 = computeFuturesFeatures(alignOhlcvSeries(futScram, 'ES=F'), FUTURES_PRESETS['cta-trend-plus-fade'], 252);
  for (const sym of Object.keys(f1)) {
    assert.equal(f1[sym].sig[checkIdx], f2[sym].sig[checkIdx], `futures signal ${sym} must have zero lookahead`);
    assert.equal(f1[sym].volAnn[checkIdx], f2[sym].volAnn[checkIdx]);
    assert.equal(f1[sym].atr[checkIdx], f2[sym].atr[checkIdx]);
  }
});

test('classifyMarketSession accurately classifies 18-24h US Equities and 23h CME Globex sessions across all phases', () => {
  // Winter EST = UTC-5
  const rth = classifyMarketSession('2026-12-15T16:00:00Z'); // Tue 11:00 ET
  assert.equal(rth.equities.phase, 'REGULAR');
  assert.equal(rth.futures.phase, 'GLOBEX_OPEN');
  assert.equal(rth.preferredExecutionVenue, 'equities_and_futures');

  const pre = classifyMarketSession('2026-12-15T12:30:00Z'); // Tue 07:30 ET
  assert.equal(pre.equities.phase, 'PRE_MARKET');
  assert.equal(pre.equities.schwabSession, 'SEAMLESS');
  assert.equal(pre.futures.phase, 'GLOBEX_OPEN');

  const ahMaint = classifyMarketSession('2026-12-15T22:30:00Z'); // Tue 17:30 ET
  assert.equal(ahMaint.equities.phase, 'AFTER_HOURS');
  assert.equal(ahMaint.futures.phase, 'DAILY_MAINTENANCE');

  const exto = classifyMarketSession('2026-12-16T03:00:00Z'); // Tue 22:00 ET
  assert.equal(exto.equities.phase, 'OVERNIGHT_EXTO');
  assert.equal(exto.futures.phase, 'GLOBEX_OPEN');
  assert.equal(exto.preferredExecutionVenue, 'futures_globex_primary');

  const friClose = classifyMarketSession('2026-12-19T01:05:00Z'); // Fri 20:05 ET
  assert.equal(friClose.equities.phase, 'WEEKEND_CLOSED');
  assert.equal(friClose.futures.phase, 'WEEKEND_CLOSED');
  assert.equal(friClose.preferredExecutionVenue, 'closed');

  const sunGlobex = classifyMarketSession('2026-12-20T23:30:00Z'); // Sun 18:30 ET
  assert.equal(sunGlobex.equities.phase, 'WEEKEND_CLOSED');
  assert.equal(sunGlobex.futures.phase, 'GLOBEX_OPEN');

  const sunExto = classifyMarketSession('2026-12-21T01:30:00Z'); // Sun 20:30 ET
  assert.equal(sunExto.equities.phase, 'OVERNIGHT_EXTO');
  assert.equal(sunExto.futures.phase, 'GLOBEX_OPEN');
});

test('applyInternalAssessments and runMetaStrategyOfStrategies vet picks and flex across 4 indices + 12 CME futures', () => {
  const vetted = applyInternalAssessments(
    [
      { symbol: 'BEAR1', weightPct: 12 }, { symbol: 'LIQ1', weightPct: 10 },
      { symbol: 'CAUT1', weightPct: 10 }, { symbol: 'BULL1', weightPct: 10 }, { symbol: 'NONE1', weightPct: 8 },
    ],
    {
      BEAR1: { committee: { stance: 'bearish', netScore: -0.55 } },
      LIQ1: { committee: { stance: 'neutral', netScore: 0.05 }, statements: { ratios: { currentRatio: 0.5, fcfMarginPct: -6 } } },
      CAUT1: { committee: { stance: 'neutral', netScore: -0.10 }, quantVerdict: 'Fails' },
      BULL1: { committee: { stance: 'bullish', netScore: 0.45 }, statements: { ratios: { currentRatio: 2.1, fcfMarginPct: 24 } } },
    },
  );
  assert.equal(vetted[0].assessmentAction, 'VETOED'); assert.equal(vetted[0].adjustedWeightPct, 0);
  assert.equal(vetted[1].assessmentAction, 'VETOED'); assert.equal(vetted[1].adjustedWeightPct, 0);
  assert.equal(vetted[2].assessmentAction, 'HALVED'); assert.equal(vetted[2].adjustedWeightPct, 5);
  assert.equal(vetted[3].assessmentAction, 'BOOSTED'); assert.equal(vetted[3].adjustedWeightPct, 12);
  assert.equal(vetted[4].assessmentAction, 'UNASSESSED_PASS');

  const meta = runMetaStrategyOfStrategies({ equitySeries: syntheticUniverse(290, '1d'), futuresSeries: syntheticFutures(290, '1d') });
  assert.equal(meta.realOrdersPlaced, 0);
  assert.deepEqual(meta.latestRegime.indices.map((x) => x.symbol), ['SPY', 'DIA', 'QQQ', 'IWM']);
  assert.deepEqual(meta.globalMacroPulse.map((x) => x.symbol), ['EFA', 'EEM', 'UUP', 'IBIT']);
  assert.ok(meta.latestRegime.indices[0].cone5d && meta.latestRegime.indices[0].cone5d.p10 < meta.latestRegime.indices[0].cone5d.p90);
  assert.equal(meta.activeSleeves.length, 4);
  assert.equal(meta.futuresPicks.length, 12);
  assert.ok(meta.scorecard.length >= 6);
  for (const p of meta.vettedStockPicks) {
    assert.ok(!['DIA', 'QQQ', 'IWM', 'EFA', 'EEM', 'UUP', 'IBIT'].includes(p.symbol), 'index/macro ETFs must not leak into single-stock picks');
  }
  const shadow = buildShadowReadinessAudit(meta, { rows: [{ label: 'Schwab …1234', equity: 50000, positions: [{ symbol: 'AAPL' }] }] });
  assert.equal(shadow.accountLinked, true);
  assert.equal(shadow.extendedHoursChecklist.length, 4);
});

test('QuantLib-aligned compute tools (loan_amortization, bond_yield_duration) and Rank-IC diagnostics are exact', async () => {
  const loan = loanAmortizationTool({ principal: 300_000, annualRatePct: 6.0, termMonths: 360, extraMonthly: 300 });
  assert.ok(loan.scheduledMonthlyPaymentUsd > 1790 && loan.scheduledMonthlyPaymentUsd < 1805);
  assert.ok(loan.interestSavedUsd > 50_000 && loan.monthsSaved > 50);

  const bond = bondYieldDurationTool({ faceValue: 1000, couponRatePct: 5.0, yieldToMaturityPct: 5.0, yearsToMaturity: 10, couponsPerYear: 2 });
  assert.ok(Math.abs(bond.cleanPrice - 1000) < 0.05, 'par bond when coupon === YTM');
  assert.ok(bond.modifiedDuration > 7.5 && bond.modifiedDuration < 8.2 && bond.dv01Usd > 0.7);

  const reg = new ToolRegistry();
  const inv = await reg.invoke('bond_yield_duration', { asOfDate: '2026-12-18', faceValue: 1000, couponRatePct: 5.0, yieldToMaturityPct: 5.0, yearsToMaturity: 10 });
  assert.equal(inv.tool, 'bond_yield_duration');

  const perfectIc = computeCrossSectionalRankIc([
    { date: '2026-01-02', score: 1, forwardReturnPct: 1 }, { date: '2026-01-02', score: 2, forwardReturnPct: 2 },
    { date: '2026-01-02', score: 3, forwardReturnPct: 3 }, { date: '2026-01-02', score: 4, forwardReturnPct: 4 },
  ]);
  assert.equal(perfectIc.meanRankIc, 1);
});

test('blind walk-forward tuner runs IS selection, Platt calibration, CSCV/DSR audit, Blind OOS, Top-3 ensemble and live replay', () => {
  const series = syntheticUniverse(260, '1d');
  const res = runBlindWalkForwardTuning(series, { costBps: 7, blindSplitFraction: 0.35, liveWeekBars: 5 });
  assert.equal(res.benchmark, 'SPY');
  assert.ok(res.trialsEvaluated >= 8);
  assert.ok(res.splits.inSample.end === res.splits.blindOutOfSample.start);
  assert.ok(res.selectedBlindWinner.plattCalibrationFit);
  assert.ok(res.blindEnsembleTop3 && res.blindEnsembleTop3.members.length === 3);
  assert.ok(res.overfittingAudit && typeof res.overfittingAudit.cscvPbo === 'number');
  const platt = fitPlattCalibration([
    ...Array.from({ length: 20 }, () => ({ score: 1.2, outcome: 1 })),
    ...Array.from({ length: 20 }, () => ({ score: -1.2, outcome: 0 })),
  ]);
  assert.ok(platt.probSlope > 0);
});

test('live meta-strategy, session, futures rolling-sim, committee & Chromium UI pass desktop (1440px) and phone (412px)', async (t) => {
  const dailySeries = syntheticUniverse(280, '1d');
  const futuresDaily = syntheticFutures(280, '1d');
  const intraSeries = syntheticUniverse(90, '15m');
  const futuresIntra = syntheticFutures(90, '15m');

  const ms = require(path.join(ROOT, 'routes/quant/market-series'));
  const origLoad = ms.loadAlphaMarketSeries;
  ms.loadAlphaMarketSeries = async (body = {}) => {
    if (body.series) return origLoad(body);
    const isFut = body.assetClass === 'futures';
    const interval = body.interval === '15m' ? '15m' : '1d';
    const series = isFut ? (interval === '15m' ? futuresIntra : futuresDaily) : (interval === '15m' ? intraSeries : dailySeries);
    return origLoad({ ...body, interval, series, benchmark: body.benchmark || (isFut ? 'ES=F' : 'SPY') });
  };
  t.after(() => { ms.loadAlphaMarketSeries = origLoad; });

  const h = await detailsHost();
  t.after(() => new Promise((r) => h.server.close(r)));

  const origIntent = h.ctx.intent;
  h.ctx.intent = async (name, input) => {
    if (name === 'prices.latest') return { prices: (input.symbols || []).map((s) => ({ symbol: s, price: 141.22, at: '2026-12-18T21:00:00Z' })) };
    if (name === 'feeds.news') return { items: [{ hash: 'h1', title: 'Earnings beat and margin expansion', outlet: 'Wire', url: 'https://example.com/news', firstSeenAt: '2026-12-18T12:00:00Z' }] };
    return origIntent(name, input);
  };
  const origLoadMod = Module._load;
  Module._load = function patched(req, ...rest) {
    if (req === '@/app/routes/trading-routes-helpers') return { callerSub: (r) => r.oshalCallerSub || null };
    return origLoadMod.call(this, req, ...rest);
  };
  let registerDeskResearchRoutes;
  try {
    const rPath = path.join(ROOT, 'routes/research/routes.js');
    delete require.cache[require.resolve(rPath)];
    registerDeskResearchRoutes = require(rPath).registerDeskResearchRoutes;
  } finally {
    Module._load = origLoadMod;
  }
  const researchRouter = express.Router();
  registerDeskResearchRoutes(researchRouter, h.ctx);
  h.app.use('/api/trading', researchRouter);
  h.app.get('/api/trading/paper/books', (_q, r) => r.json({ books: [] }));
  h.app.get('/api/trading/quant/status', (_q, r) => r.json({ ok: true, enabled: false }));
  h.app.get('/api/trading/reports/oshal', (_q, r) => r.json({ report: { headline: 'Summary', summary: 'OK' } }));

  // 1. Direct API route checks
  const sessRes = await fetch(h.base + '/api/trading/portfolio/session');
  assert.equal(sessRes.status, 200);
  const sessJson = await sessRes.json();
  assert.ok(sessJson.equities && sessJson.equities.phase && sessJson.futures && sessJson.futures.phase);

  const metaRes = await fetch(h.base + '/api/trading/portfolio/meta-strategy', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ fetchSec: false, includeInternalAssessments: true }),
  });
  assert.equal(metaRes.status, 200);
  const metaJson = await metaRes.json();
  assert.equal(metaJson.realOrdersPlaced, 0);
  assert.deepEqual(metaJson.latestRegime.indices.map((x) => x.symbol), ['SPY', 'DIA', 'QQQ', 'IWM']);
  assert.equal(metaJson.futuresPicks.length, 12);

  const futSimRes = await fetch(h.base + '/api/trading/portfolio/rolling-sim', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ assetClass: 'futures', interval: '1d', includePrePost: true, windowBars: 100 }),
  });
  assert.equal(futSimRes.status, 200);
  const futSimJson = await futSimRes.json();
  assert.equal(futSimJson.assetClass, 'futures');
  assert.equal(futSimJson.realOrdersPlaced, 0);
  assert.equal(futSimJson.nextSignals.length, 12);

  const badRes = await fetch(h.base + '/api/trading/portfolio/rolling-sim', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ series: { ONLY: [] } }),
  });
  assert.equal(badRes.status, 400);

  const commRes = await fetch(h.base + '/api/trading/research/NVDA/committee', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ asOfDate: '2026-12-18' }),
  });
  assert.equal(commRes.status, 200);
  const commData = (await commRes.json()).committee;
  assert.ok(commData.bullMemo && commData.traceId && commData.handoffs.length === 4 && commData.investorPersonas.length === 4);

  // 2. Real Chromium Browser E2E on desktop (1440px) and phone (412px)
  const browser = await chromium.launch();
  t.after(() => browser.close());
  for (const width of [1440, 412]) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(h.base + '/api/trading/?view=reports&sub=alpha', { waitUntil: 'networkidle' });
    await page.locator('#alphaSessionBanner').getByText(/CME Globex \(23h\):/).waitFor({ timeout: 10000 });
    await page.click('#alphaRunMetaBtn');
    await page.locator('#alphaMetaPanel').getByText(/Dow Jones \(DIA\)/).waitFor({ timeout: 15000 });
    await page.locator('#alphaMetaPanel').getByText(/Global Cross-Asset Macro Pulse/).waitFor({ timeout: 10000 });
    await page.locator('#alphaMetaPanel').getByText(/Shadow Comparison vs Connected Account/).waitFor({ timeout: 10000 });
    await page.locator('#alphaMetaPanel').getByText(/E-mini Dow/).waitFor({ timeout: 10000 });
    await page.click('#alphaRunTuneBtn');
    await page.getByText(/Blind walk-forward winner:/).waitFor({ timeout: 15000 });
    await page.getByText(/Rank-IC/).waitFor({ timeout: 10000 });
    await page.selectOption('#alphaAssetClass', 'futures');
    await page.click('#alphaRunSimBtn');
    await page.getByText(/CME Futures L\/S/).waitFor({ timeout: 10000 });
    await page.locator('#alphaChartHost svg polyline').first().waitFor({ timeout: 10000 });
    await page.click('#alphaResetBtn');
    await page.click('#alphaNextBtn');
    await page.click('#alphaEndBtn');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2), 'no horizontal overflow at width ' + width);
    assert.deepEqual(errors, [], 'zero pageerrors at width ' + width);
    await ctx.close();
  }
});
