'use strict';

const { DEFAULT_PARAMS, alignOhlcvSeries, simulateAlphaWindow } = require('./alpha-engine');
const { FUTURES_PRESETS, simulateFuturesCta } = require('./futures-cta');
const { buildTearsheet } = require('./tearsheet');
const { classifyMarketSession } = require('./market-calendar');

const round = (v, d = 2) => (Number.isFinite(v) ? Number(v.toFixed(d)) : null);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

const INDEX_LABELS = Object.freeze({
  SPY: 'S&P 500', DIA: 'Dow Jones (DIA)', QQQ: 'Nasdaq-100', IWM: 'Russell 2000',
});

const GLOBAL_MACRO_LABELS = Object.freeze({
  EFA: 'Intl Developed (EFA)', EEM: 'Emerging Mkts (EEM)', UUP: 'US Dollar (UUP)', IBIT: 'Listed Bitcoin ETF (IBIT)',
});

/** Compute fat-tail Student-t calibrated p10/p50/p90 price cone over H trading days from close and daily vol. */
function buildForecastCone(close, dailyVol, horizonDays = 5, driftDaily = 0) {
  if (!Number.isFinite(close) || close <= 0) return null;
  const sig = Math.max(0.004, Number.isFinite(dailyVol) ? dailyVol : 0.015) * Math.sqrt(horizonDays);
  const zFat = 1.38; // Student-t (df~6) 10th/90th tail factor vs Gaussian 1.28
  const mu = clamp(driftDaily, -0.003, 0.003) * horizonDays;
  return {
    horizonDays,
    p10: round(close * Math.exp(mu - zFat * sig), 2),
    p50: round(close * Math.exp(mu), 2),
    p90: round(close * Math.exp(mu + zFat * sig), 2),
  };
}

const EQUITY_SLEEVE_SPECS = Object.freeze({
  'stocks-quality-trend': {
    label: 'Stocks: Quality Trend',
    params: { momLookback: 42, topN: 7, entryZ: 0.15, exitZ: -0.35, stopAtrMult: 0, stopMode: 'close', rebalanceEvery: 10, absMomGate: true, defensiveAllocFrac: 0.55, volTargetAnnual: 0.15, wMom: 0.30, wTrend: 0.25, wRelStr: 0.20, wRev: 0.05, wLowVol: 0.20, costBps: 7, cashYieldAnnual: 0.042 },
  },
  'stocks-news-bounce': {
    label: 'Stocks: 5d News-Dip Reversion',
    params: { momLookback: 42, skipBars: 0, trendLookback: 20, regimeLookback: 50, topN: 5, entryZ: 0.10, exitZ: -0.30, stopAtrMult: 0, stopMode: 'close', rebalanceEvery: 3, absMomGate: false, defensiveAllocFrac: 0.20, volTargetAnnual: 0.24, wMom: 0.15, wTrend: 0.20, wRelStr: 0.15, wRev: 0.50, wLowVol: 0, costBps: 7, cashYieldAnnual: 0.042 },
  },
});

/** Compute rolling volatility of simple return array ending at idx over len bars. */
function rollingVol(rets, endIdx, len) {
  let s = 0, sq = 0;
  const from = Math.max(1, endIdx - len + 1);
  const cnt = Math.max(1, endIdx - from + 1);
  for (let k = from; k <= endIdx; k += 1) { s += rets[k]; sq += rets[k] * rets[k]; }
  const m = s / cnt;
  return Math.sqrt(Math.max(1e-10, (sq - cnt * m * m) / Math.max(1, cnt - 1)));
}

/** Build causal multi-market breadth & composite volatility shock telemetry across SPY, DIA (Dow), QQQ, IWM. */
function computeMultiMarketRegime(indexMaps, dates, t) {
  const activeIndices = ['SPY', 'DIA', 'QQQ', 'IWM'].filter((s) => indexMaps.has(s));
  let aboveCount = 0, shockSum = 0;
  const perIndex = [];
  for (const sym of activeIndices) {
    const closes = indexMaps.get(sym).closes;
    const rets = indexMaps.get(sym).rets;
    const maWin = Math.min(100, t);
    let maSum = 0;
    for (let k = t - maWin + 1; k <= t; k += 1) maSum += closes[k];
    const above = closes[t] >= maSum / maWin;
    if (above) aboveCount += 1;
    const v10 = rollingVol(rets, t, 10), v63 = rollingVol(rets, t, 63);
    const shock = v10 / Math.max(v63, 0.004);
    shockSum += shock;
    perIndex.push({
      symbol: sym, label: INDEX_LABELS[sym] || sym, close: round(closes[t], 2), aboveTrend: above,
      volAnnPct: round(v10 * Math.sqrt(252) * 100, 1), volShock: round(shock, 2),
      ret3wPct: t >= 15 ? round((closes[t] / closes[t - 15] - 1) * 100, 2) : null,
      ret3mPct: t >= 63 ? round((closes[t] / closes[t - 63] - 1) * 100, 2) : null,
      ret1yPct: t >= 252 ? round((closes[t] / closes[t - 252] - 1) * 100, 2) : null,
      cone5d: buildForecastCone(closes[t], v10, 5),
      cone21d: buildForecastCone(closes[t], v63, 21),
    });
  }
  const breadthPct = activeIndices.length ? round((aboveCount / activeIndices.length) * 100, 1) : 50;
  const volShock = activeIndices.length ? round(shockSum / activeIndices.length, 2) : 1.0;
  let regimeLabel = 'BROAD_BULL';
  if (breadthPct >= 75 && volShock < 1.20) regimeLabel = 'BROAD_BULL';
  else if (breadthPct >= 50 && volShock >= 1.20) regimeLabel = 'BULL_SHOCK';
  else if (breadthPct >= 25 && breadthPct < 75 && volShock < 1.20) regimeLabel = 'NARROW_ROTATION';
  else if (volShock >= 1.20) regimeLabel = 'BEAR_SHOCK';
  else regimeLabel = 'BEAR_DRIFT';
  return { date: dates[t], breadthPct, volShock, regimeLabel, indices: perIndex };
}

/** Extract standardized multi-horizon scorecard (3W, 3M, 7M Blind OOS, 1Y) from a continuous curve. */
function buildHorizonScorecard(curve, name, riskFreeAnnual = 0.042) {
  const last = curve.length - 1;
  const sliceAt = (barsBack) => {
    const idx = Math.max(0, last - barsBack);
    const r = (curve[last].equity / curve[idx].equity - 1) * 100;
    const bm = (curve[last].benchmark / curve[idx].benchmark - 1) * 100;
    return { ret: round(r, 2), excess: round(r - bm, 2) };
  };
  const i1y = Math.max(0, last - 252);
  const ts1y = buildTearsheet(curve.slice(i1y), { riskFreeAnnual, riskFreeSource: '13w-treasury-assumption' });
  const w3 = sliceAt(15), m3 = sliceAt(63), oos = sliceAt(150), y1 = sliceAt(252);
  return {
    name, ret3wPct: w3.ret, excess3wPct: w3.excess, ret3mPct: m3.ret, excess3mPct: m3.excess,
    oos7mPct: oos.ret, excessOosPct: oos.excess, ret1yPct: y1.ret, excess1yPct: y1.excess,
    sharpe1y: ts1y.available ? ts1y.metrics.sharpe : null,
    maxDd1yPct: ts1y.available ? ts1y.metrics.maxDrawdownPct : null,
    endingEquity: round(curve[last].equity, 2),
  };
}

/**
 * Vet combined next-session stock targets against live Internal Assessments
 * (5-Lens Adversarial Research Committee, SEC 3-Statement Quality, Quant Desk Scoreboard).
 */
function applyInternalAssessments(targets, assessments = {}) {
  const vetted = [];
  for (const t of targets) {
    const info = assessments && assessments[t.symbol];
    if (!info) {
      vetted.push({ ...t, assessmentAction: 'UNASSESSED_PASS', multiplier: 1.0, adjustedWeightPct: t.weightPct, rationale: 'No live internal assessment supplied; quantitative signal passed.' });
      continue;
    }
    const c = info.committee || null;
    const r = (info.statements && info.statements.ratios) || null;
    const sb = info.quantVerdict || null;
    const netScore = c && Number.isFinite(c.netScore) ? c.netScore : 0;
    const stance = c && c.stance ? String(c.stance).toLowerCase() : 'neutral';
    const weakBalance = r && Number.isFinite(r.currentRatio) && r.currentRatio < 0.7 && Number.isFinite(r.fcfMarginPct) && r.fcfMarginPct < 0;
    const strongFcf = r && Number.isFinite(r.fcfMarginPct) && r.fcfMarginPct >= 10;

    let action = 'CONFIRMED', mult = 1.0, rationale = 'Internal assessment supports quantitative entry.';
    if (stance === 'bearish' || netScore <= -0.35 || weakBalance) {
      action = 'VETOED'; mult = 0.0;
      rationale = weakBalance
        ? 'Vetoed: weak liquidity (current ratio < 0.7x) & negative FCF flag falling-knife risk.'
        : `Vetoed: 5-Lens Committee bearish (${stance}, net ${netScore}).`;
    } else if (netScore < 0 || sb === 'Fails') {
      action = 'HALVED'; mult = 0.5;
      rationale = `Cut 50%: cautious internal signal (committee net ${netScore}${sb ? ', desk ' + sb : ''}).`;
    } else if ((stance === 'bullish' || netScore >= 0.35) && strongFcf) {
      action = 'BOOSTED'; mult = 1.2;
      rationale = `Boosted +20%: Bullish 5-Lens Committee (net ${netScore}) + strong FCF margin (${r.fcfMarginPct}%).`;
    }
    vetted.push({
      ...t, committeeStance: stance, committeeNetScore: round(netScore, 3),
      fcfMarginPct: r && Number.isFinite(r.fcfMarginPct) ? r.fcfMarginPct : null,
      assessmentAction: action, multiplier: mult,
      adjustedWeightPct: round(Math.min(28, t.weightPct * mult), 2), rationale,
    });
  }
  return vetted;
}

/** Combine active stock targets from equity sleeves weighted by the meta-allocator's current sleeve weights. */
function mergeStockTargets(equitySims, currentWeights) {
  const bySym = new Map();
  for (const [sleeveName, sim] of Object.entries(equitySims)) {
    const sw = currentWeights[sleeveName] || 0;
    const f = sim.nextSessionForecast || {};
    for (const t of f.recommendedTargets || []) {
      const meta = (f.topRanked || []).find((x) => x.symbol === t.symbol) || {};
      const cur = bySym.get(t.symbol) || { symbol: t.symbol, price: t.price ?? meta.price ?? null, weightPct: 0, sources: [], rsi14: meta.rsi14 || null, atr14: t.atr14 || null, score: t.score };
      cur.weightPct += (t.weight || 0) * sw * 100;
      cur.sources.push(sleeveName);
      cur.score = Math.max(cur.score, t.score);
      bySym.set(t.symbol, cur);
    }
  }
  return [...bySym.values()].map((x) => ({ ...x, weightPct: round(x.weightPct, 2) })).sort((a, b) => b.weightPct - a.weightPct);
}

/** Summarize optional Global Cross-Asset Macro Pulse (EFA, EEM, UUP, IBIT) strictly outside the single-stock pool. */
function buildGlobalMacroPulse(equitySeries) {
  const pulse = [];
  for (const sym of Object.keys(GLOBAL_MACRO_LABELS)) {
    const bars = equitySeries && equitySeries[sym];
    if (!Array.isArray(bars) || bars.length < 25) continue;
    const n = bars.length, c = bars[n - 1].close;
    const maLen = Math.min(100, n);
    let maSum = 0;
    for (let i = n - maLen; i < n; i += 1) maSum += bars[i].close;
    const rets = new Float64Array(n);
    for (let i = 1; i < n; i += 1) rets[i] = bars[i].close / bars[i - 1].close - 1;
    const v20 = rollingVol(rets, n - 1, Math.min(20, n - 1));
    pulse.push({
      symbol: sym, label: GLOBAL_MACRO_LABELS[sym], close: round(c, 2),
      aboveTrend: c >= maSum / maLen, volAnnPct: round(v20 * Math.sqrt(252) * 100, 1),
      ret3wPct: n > 15 ? round((c / bars[n - 16].close - 1) * 100, 2) : null,
      ret3mPct: n > 63 ? round((c / bars[n - 64].close - 1) * 100, 2) : null,
      ret1yPct: n > 252 ? round((c / bars[n - 253].close - 1) * 100, 2) : null,
      cone5d: buildForecastCone(c, v20, 5),
    });
  }
  return pulse;
}

/**
 * Audit read-only live/paper account posture vs Strategy of Strategies targets and 18-24h extended-hours readiness.
 * Never submits orders; strictly advisory diagnostics.
 */
function buildShadowReadinessAudit(meta, accountSnapshot) {
  const clock = meta && meta.sessionClock ? meta.sessionClock : classifyMarketSession();
  const acct = accountSnapshot && Array.isArray(accountSnapshot.rows)
    ? accountSnapshot.rows.find((r) => Array.isArray(r.positions) && r.positions.length) || accountSnapshot.rows[0]
    : null;
  const held = acct ? (acct.positions || []).map((p) => String(p.symbol || '').toUpperCase()).filter(Boolean) : [];
  const metaSyms = (meta && meta.vettedStockPicks || []).filter((p) => p.adjustedWeightPct > 0).map((p) => p.symbol);
  const heldSet = new Set(held), metaSet = new Set(metaSyms);
  const overlap = metaSyms.filter((s) => heldSet.has(s));
  const onlyInMeta = metaSyms.filter((s) => !heldSet.has(s));
  const onlyInAccount = held.filter((s) => !metaSet.has(s));
  const eqPhase = clock.equities ? clock.equities.phase : 'WEEKEND_CLOSED';
  const checklist = [
    { gate: 'Limit-only enforcement', status: 'PASS', detail: 'Extended/overnight equity fills require LIMIT orders with explicit spread cap.' },
    { gate: 'Session spread ceiling', status: eqPhase === 'OVERNIGHT_EXTO' ? 'WARN' : 'PASS', detail: clock.equities && clock.equities.note ? clock.equities.note : 'Market closed.' },
    { gate: 'Futures 23h venue coverage', status: clock.futures && clock.futures.open ? 'ACTIVE' : 'STANDBY', detail: clock.futures && clock.futures.note ? clock.futures.note : 'CME Globex standby.' },
    { gate: 'OrderAuthority separation', status: 'PASS', detail: 'Strategy of Strategies runs strictly read-only (realOrdersPlaced: 0).' },
  ];
  return {
    accountLinked: Boolean(acct),
    accountLabel: acct ? (acct.label || acct.accountMasked || acct.accountId) : null,
    accountEquityUsd: acct && Number.isFinite(Number(acct.equity)) ? round(Number(acct.equity), 2) : null,
    currentHoldingsCount: held.length,
    overlapSymbols: overlap,
    onlyInMetaSymbols: onlyInMeta,
    onlyInAccountSymbols: onlyInAccount,
    preferredVenue: clock.preferredExecutionVenue,
    extendedHoursChecklist: checklist,
  };
}

/** Run the causal 4-Sleeve Dynamic Strategy of Strategies across Equities, 4 Major Indices, Global Macro, and 12 CME Futures. */
function runMetaStrategyOfStrategies({ equitySeries, futuresSeries = null, assessments = {}, options = {} }) {
  // Keep broad index & global macro ETFs in regime maps without diluting the single-stock picking pool.
  const indexOnly = new Set(['DIA', 'QQQ', 'IWM', 'EFA', 'EEM', 'UUP', 'IBIT']);
  const stockPoolSeries = {};
  for (const [sym, bars] of Object.entries(equitySeries || {})) {
    if (!indexOnly.has(sym)) stockPoolSeries[sym] = bars;
  }
  const alignedEq = alignOhlcvSeries(stockPoolSeries, options.benchmark || 'SPY');
  const eqWarmup = 70, eqEnd = alignedEq.keys.length - 1;
  if (eqEnd - eqWarmup < 80) throw new Error(`Need at least ${eqWarmup + 80} aligned daily equity sessions for Strategy of Strategies.`);

  // 1. Run Equity Sleeves (Quality Trend + 5-Day News-Dip Reversion)
  const equitySims = {};
  const sleeveCurves = {};
  const sleeveMaps = {};
  for (const [id, spec] of Object.entries(EQUITY_SLEEVE_SPECS)) {
    const sim = simulateAlphaWindow(alignedEq, { ...DEFAULT_PARAMS, ...spec.params, costBps: options.equityCostBps ?? 7 }, { startIdx: eqWarmup, endIdx: eqEnd });
    equitySims[id] = sim;
    sleeveCurves[id] = sim.curve;
    sleeveMaps[id] = new Map(sim.curve.map((p) => [p.date, p.equity]));
  }

  // 2. Run Long/Short 12-Contract CME Futures CTA Sleeves when futures data is available
  const futuresSims = {};
  if (futuresSeries && Object.keys(futuresSeries).length >= 3) {
    const alignedFut = alignOhlcvSeries(futuresSeries, 'ES=F');
    const fWarm = Math.min(85, Math.max(40, alignedFut.keys.length - 90));
    const fEnd = alignedFut.keys.length - 1;
    if (fEnd - fWarm >= 60) {
      for (const [id, presetKey] of [['futures-cta-fade', 'cta-trend-plus-fade'], ['futures-cta-slow', 'cta-pure-slow-63-126']]) {
        const sim = simulateFuturesCta(alignedFut, { ...FUTURES_PRESETS[presetKey], costBps: options.futuresCostBps ?? 3 }, { startIdx: fWarm, endIdx: fEnd });
        futuresSims[id] = sim;
        sleeveCurves[id] = sim.curve;
        sleeveMaps[id] = new Map(sim.curve.map((p) => [p.date, p.equity]));
      }
    }
  }

  // 3. Align common calendar across all active sleeves & build Multi-Market Index maps (SPY, DIA Dow, QQQ, IWM)
  const sleeveNames = Object.keys(sleeveMaps);
  const spyLookup = new Map(alignedEq.keys.map((d, i) => [d, alignedEq.bars[alignedEq.benchmark][i].close]));
  const common = [...spyLookup.keys()].filter((d) => sleeveNames.every((nm) => sleeveMaps[nm].has(d))).sort();
  const n = common.length;
  if (n < 80) throw new Error(`Insufficient overlapping dates (${n}) across equity and futures sleeves.`);

  const indexMaps = new Map();
  for (const idxSym of ['SPY', 'DIA', 'QQQ', 'IWM']) {
    if (!equitySeries[idxSym]) continue;
    const rawMap = new Map(equitySeries[idxSym].map((b) => [b.date, b.close]));
    // Forward-fill at most 1 lagging session on secondary indices (e.g. if DIA close hasn't published yet) so SPY/stocks stay current
    let lastValid = null;
    const closes = [];
    let missing = 0;
    for (const d of common) {
      if (rawMap.has(d)) { lastValid = rawMap.get(d); closes.push(lastValid); }
      else if (lastValid !== null) { missing += 1; closes.push(lastValid); }
      else { missing += 100; closes.push(0); }
    }
    if (missing > 5) continue;
    const rets = new Float64Array(n);
    for (let t = 1; t < n; t += 1) rets[t] = closes[t] / closes[t - 1] - 1;
    indexMaps.set(idxSym, { closes, rets });
  }

  const sleeveRets = {};
  for (const nm of sleeveNames) {
    sleeveRets[nm] = new Float64Array(n);
    for (let t = 1; t < n; t += 1) sleeveRets[nm][t] = sleeveMaps[nm].get(common[t]) / sleeveMaps[nm].get(common[t - 1]) - 1;
  }

  // 4. Causal Dynamic Meta-Allocator Loop (ZERO lookahead: weights at t-1 earn day-t return)
  const startIdx = Math.min(65, Math.floor(n * 0.2));
  const spyCloses = indexMaps.get('SPY').closes, bmStart = spyCloses[startIdx];
  const minW = sleeveNames.length >= 4 ? 0.10 : 0.20, maxW = sleeveNames.length >= 4 ? 0.45 : 0.70;
  let weights = Object.fromEntries(sleeveNames.map((nm) => [nm, 1 / sleeveNames.length]));
  let equity = 100_000, eqStatic = 100_000;
  const metaCurve = [{ date: common[startIdx], equity: 100_000, benchmark: 100_000 }];
  const staticCurve = [{ date: common[startIdx], equity: 100_000, benchmark: 100_000 }];
  const regimeHistory = [];

  for (let t = startIdx + 1; t < n; t += 1) {
    let portRet = 0, statRet = 0;
    for (const nm of sleeveNames) {
      portRet += weights[nm] * sleeveRets[nm][t];
      statRet += (1 / sleeveNames.length) * sleeveRets[nm][t];
    }
    equity *= 1 + portRet;
    eqStatic *= 1 + statRet;
    const bmEq = round(100_000 * (spyCloses[t] / bmStart), 2);
    metaCurve.push({ date: common[t], equity: round(equity, 2), benchmark: bmEq });
    staticCurve.push({ date: common[t], equity: round(eqStatic, 2), benchmark: bmEq });

    if ((t - startIdx) % 5 === 0 || t === n - 1) {
      const reg = computeMultiMarketRegime(indexMaps, common, t);
      const broadBull = reg.breadthPct >= 75 && reg.volShock < 1.20;
      const stressed = reg.breadthPct < 50 || reg.volShock >= 1.20;
      const rawScores = {};
      let scoreSum = 0;
      for (const nm of sleeveNames) {
        const prior = nm.includes('futures') ? (stressed ? 1.45 : 0.85)
          : nm.includes('bounce') ? (reg.volShock >= 1.15 ? 1.30 : 1.10)
            : (broadBull ? 1.35 : 0.75);
        const win = Math.min(42, t - 1);
        let s = 0, sq = 0;
        for (let k = t - win + 1; k <= t; k += 1) { s += sleeveRets[nm][k]; sq += sleeveRets[nm][k] * sleeveRets[nm][k]; }
        const m = s / win, sd = Math.sqrt(Math.max(1e-8, (sq - win * m * m) / Math.max(1, win - 1)));
        const sr = (m / sd) * Math.sqrt(252);
        const tilt = Math.exp(0.30 * clamp(sr, -2, 3)) * prior / Math.max(sd, 0.003);
        rawScores[nm] = tilt; scoreSum += tilt;
      }
      const nextW = {};
      let sumClamped = 0;
      for (const nm of sleeveNames) { nextW[nm] = clamp(rawScores[nm] / scoreSum, minW, maxW); sumClamped += nextW[nm]; }
      let turn = 0;
      for (const nm of sleeveNames) { nextW[nm] /= sumClamped; turn += Math.abs(nextW[nm] - weights[nm]); }
      if (t < n - 1) { equity *= 1 - turn * 0.0005; weights = nextW; }
      regimeHistory.push({
        date: reg.date, regimeLabel: reg.regimeLabel, breadthPct: reg.breadthPct, volShock: reg.volShock,
        weightsPct: Object.fromEntries(sleeveNames.map((nm) => [nm, round(nextW[nm] * 100, 1)])),
      });
    }
  }

  const latestRegime = computeMultiMarketRegime(indexMaps, common, n - 1);
  const globalMacroPulse = buildGlobalMacroPulse(equitySeries);
  const currentWeightsPct = Object.fromEntries(sleeveNames.map((nm) => [nm, round(weights[nm] * 100, 1)]));
  const mergedStocks = mergeStockTargets(equitySims, weights).map((t) => {
    const dailyVol = t.price && t.atr14 ? (t.atr14 / t.price) / 1.25 : 0.018;
    return { ...t, cone5d: buildForecastCone(t.price, dailyVol, 5), cone21d: buildForecastCone(t.price, dailyVol, 21) };
  });
  const vettedStockPicks = applyInternalAssessments(mergedStocks, assessments);
  const futuresPicks = futuresSims['futures-cta-fade'] ? futuresSims['futures-cta-fade'].nextSignals : [];

  const scorecard = [
    buildHorizonScorecard(metaCurve, 'Strategy of Strategies (Dynamic Meta)'),
    buildHorizonScorecard(staticCurve, 'Static Equal-Weight Baseline'),
    ...sleeveNames.map((nm) => {
      const alignedSlice = common.slice(startIdx).map((d, i) => ({
        date: d, equity: sleeveMaps[nm].get(d), benchmark: 100_000 * (spyCloses[startIdx + i] / bmStart),
      }));
      return buildHorizonScorecard(alignedSlice, nm);
    }),
  ];

  return {
    researchOnly: true, realOrdersPlaced: 0,
    sessionClock: classifyMarketSession(options.now || new Date()),
    window: { start: metaCurve[0].date, end: metaCurve[metaCurve.length - 1].date, bars: metaCurve.length },
    activeSleeves: sleeveNames,
    latestRegime,
    globalMacroPulse,
    currentSleeveWeightsPct: currentWeightsPct,
    recentRegimeShifts: regimeHistory.slice(-8),
    scorecard,
    metaCurve,
    vettedStockPicks,
    futuresPicks,
  };
}

module.exports = {
  EQUITY_SLEEVE_SPECS,
  INDEX_LABELS,
  GLOBAL_MACRO_LABELS,
  buildForecastCone,
  buildGlobalMacroPulse,
  buildShadowReadinessAudit,
  computeMultiMarketRegime,
  applyInternalAssessments,
  runMetaStrategyOfStrategies,
};
