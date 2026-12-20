'use strict';

const math = require('./math');
const { DEFAULT_PARAMS, alignOhlcvSeries, precomputeFeatures, simulateAlphaWindow } = require('./alpha-engine');
const { buildTearsheet } = require('./tearsheet');

const round = (v, d = 4) => (Number.isFinite(v) ? Number(v.toFixed(d)) : null);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const sigmoid = (x) => 1 / (1 + Math.exp(-clamp(x, -12, 12)));

/** Principled orthogonal strategy archetypes spanning low-turnover dual-momentum, low-vol trend, balanced multi-factor, and defensive sleeves. */
function buildDefaultGrid() {
  return [
    { name: 'dual-mom-def-6', momLookback: 63, topN: 6, entryZ: 0.20, exitZ: -0.35, stopAtrMult: 3.5, stopMode: 'close', rebalanceEvery: 10, absMomGate: true, defensiveAllocFrac: 0.60, volTargetAnnual: 0.16, wMom: 0.40, wTrend: 0.25, wRelStr: 0.20, wRev: 0.05, wLowVol: 0.10 },
    { name: 'dual-mom-wide-8', momLookback: 63, topN: 8, entryZ: 0.10, exitZ: -0.35, stopAtrMult: 3.5, stopMode: 'close', rebalanceEvery: 10, absMomGate: true, defensiveAllocFrac: 0.50, volTargetAnnual: 0.14, wMom: 0.35, wTrend: 0.25, wRelStr: 0.20, wRev: 0.05, wLowVol: 0.15 },
    { name: 'lowvol-trend-6', momLookback: 63, topN: 6, entryZ: 0.15, exitZ: -0.35, stopAtrMult: 0, stopMode: 'close', rebalanceEvery: 10, absMomGate: true, defensiveAllocFrac: 0.70, volTargetAnnual: 0.15, wMom: 0.30, wTrend: 0.25, wRelStr: 0.20, wRev: 0.00, wLowVol: 0.25 },
    { name: 'steady-mom-5', momLookback: 63, topN: 5, entryZ: 0.30, exitZ: -0.30, stopAtrMult: 3.2, stopMode: 'close', rebalanceEvery: 10, absMomGate: true, defensiveAllocFrac: 0.40, volTargetAnnual: 0.16, wMom: 0.45, wTrend: 0.25, wRelStr: 0.20, wRev: 0.05, wLowVol: 0.05 },
    { name: 'balanced-42-5', momLookback: 42, topN: 5, entryZ: 0.30, exitZ: -0.30, stopAtrMult: 3.2, stopMode: 'close', rebalanceEvery: 5, absMomGate: true, defensiveAllocFrac: 0.50, volTargetAnnual: 0.17, wMom: 0.40, wTrend: 0.25, wRelStr: 0.20, wRev: 0.10, wLowVol: 0.05 },
    { name: 'defensive-8-wide', momLookback: 63, topN: 8, entryZ: 0.15, exitZ: -0.35, stopAtrMult: 3.2, stopMode: 'close', rebalanceEvery: 10, absMomGate: false, defensiveAllocFrac: 0.00, volTargetAnnual: 0.14, wMom: 0.40, wTrend: 0.30, wRelStr: 0.20, wRev: 0.10, wLowVol: 0.00 },
    { name: 'quality-trend-7', momLookback: 42, topN: 7, entryZ: 0.15, exitZ: -0.35, stopAtrMult: 0, stopMode: 'close', rebalanceEvery: 10, absMomGate: true, defensiveAllocFrac: 0.55, volTargetAnnual: 0.15, wMom: 0.30, wTrend: 0.25, wRelStr: 0.20, wRev: 0.05, wLowVol: 0.20 },
    { name: 'focused-42-4', momLookback: 42, topN: 4, entryZ: 0.45, exitZ: -0.25, stopAtrMult: 3.0, stopMode: 'close', rebalanceEvery: 5, absMomGate: true, defensiveAllocFrac: 0.45, volTargetAnnual: 0.18, wMom: 0.45, wTrend: 0.25, wRelStr: 0.20, wRev: 0.05, wLowVol: 0.05 },
    { name: 'pullback-dual-5', momLookback: 42, topN: 5, entryZ: 0.20, exitZ: -0.30, stopAtrMult: 3.5, stopMode: 'close', rebalanceEvery: 5, absMomGate: true, defensiveAllocFrac: 0.50, volTargetAnnual: 0.16, wMom: 0.30, wTrend: 0.20, wRelStr: 0.20, wRev: 0.20, wLowVol: 0.10 },
    { name: 'core-trend-nostop', momLookback: 63, topN: 5, entryZ: 0.25, exitZ: -0.35, stopAtrMult: 0, stopMode: 'close', rebalanceEvery: 15, absMomGate: true, defensiveAllocFrac: 0.60, volTargetAnnual: 0.16, wMom: 0.40, wTrend: 0.30, wRelStr: 0.20, wRev: 0.00, wLowVol: 0.10 },
  ];
}

/** Extract period-by-period simple returns from an equity curve. */
function curveReturns(curve) {
  const out = [];
  for (let i = 1; i < curve.length; i += 1) out.push(curve[i].equity / curve[i - 1].equity - 1);
  return out;
}

/** Convert numeric array to average-tie fractional ranks for Spearman Rank-IC. */
function fractionalRanks(vals) {
  const indexed = vals.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
  const ranks = new Array(vals.length);
  for (let i = 0; i < indexed.length;) {
    let j = i + 1;
    while (j < indexed.length && indexed[j].v === indexed[i].v) j += 1;
    const avg = (i + j - 1) / 2 + 1;
    for (let k = i; k < j; k += 1) ranks[indexed[k].i] = avg;
    i = j;
  }
  return ranks;
}

/** Cross-sectional Spearman Rank-IC and ICIR across rebalance dates (Alphalens/Qlib diagnostic). */
function computeCrossSectionalRankIc(predictions) {
  const byDate = new Map();
  for (const p of predictions || []) {
    if (!Number.isFinite(p.score) || !Number.isFinite(p.forwardReturnPct)) continue;
    if (!byDate.has(p.date)) byDate.set(p.date, []);
    byDate.get(p.date).push(p);
  }
  const ics = [];
  for (const rows of byDate.values()) {
    if (rows.length < 4) continue;
    const rx = fractionalRanks(rows.map((r) => r.score));
    const ry = fractionalRanks(rows.map((r) => r.forwardReturnPct));
    const mx = math.stats.mean(rx), my = math.stats.mean(ry);
    let num = 0, dx = 0, dy = 0;
    for (let i = 0; i < rx.length; i += 1) {
      const a = rx[i] - mx, b = ry[i] - my;
      num += a * b; dx += a * a; dy += b * b;
    }
    if (dx > 0 && dy > 0) ics.push(num / Math.sqrt(dx * dy));
  }
  if (!ics.length) return { periods: 0, meanRankIc: null, icir: null, positiveIcPct: null };
  const meanIc = math.stats.mean(ics), sdIc = ics.length >= 2 ? math.stats.stdev(ics) : 0;
  return {
    periods: ics.length,
    meanRankIc: round(meanIc, 4),
    icir: sdIc > 1e-8 ? round(meanIc / sdIc, 3) : null,
    positiveIcPct: round((ics.filter((v) => v > 0).length / ics.length) * 100, 1),
  };
}

/** Fit strictly In-Sample Platt probability calibration (intercept, slope) minimizing L2-regularized log-loss / Brier. */
function fitPlattCalibration(isPredictions) {
  if (!Array.isArray(isPredictions) || isPredictions.length < 25) return { probIntercept: 0.0, probSlope: 0.12 };
  let bestA = 0, bestB = 0.08, bestLoss = Infinity;
  const lambda = 0.008;
  for (let a = -0.30; a <= 0.301; a += 0.05) {
    for (let b = 0.0; b <= 0.451; b += 0.03) {
      let brier = 0;
      for (const p of isPredictions) {
        const pr = sigmoid(a + b * p.score);
        const diff = pr - p.outcome;
        brier += diff * diff;
      }
      const loss = brier / isPredictions.length + lambda * (a * a + b * b);
      if (loss < bestLoss) { bestLoss = loss; bestA = a; bestB = b; }
    }
  }
  return { probIntercept: round(bestA, 4), probSlope: round(bestB, 4) };
}

/** Internal K-fold sub-period Sharpe consistency score strictly inside IS (no OOS visibility). */
function computeInternalFoldStats(rets, folds = 4) {
  const n = rets.length;
  if (n < folds * 10) return { medianSharpe: 0, worstSharpe: 0, foldSharpes: [] };
  const sz = Math.floor(n / folds);
  const srs = [];
  for (let f = 0; f < folds; f += 1) {
    const slice = rets.slice(f * sz, f === folds - 1 ? n : (f + 1) * sz);
    const sd = math.stats.stdev(slice);
    srs.push(sd > 1e-8 ? (math.stats.mean(slice) / sd) * Math.sqrt(252) : 0);
  }
  const sorted = [...srs].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const medianSharpe = sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return { medianSharpe: round(medianSharpe, 3), worstSharpe: round(sorted[0], 3), foldSharpes: srs.map((x) => round(x, 2)) };
}

/** Multi-fold consistency + turnover-regularized IS objective (strictly zero OOS info). */
function inSampleObjective(sim, rets, years) {
  const m = sim.metrics;
  const sr = Number.isFinite(m.sharpe) ? m.sharpe : -5;
  const foldStats = computeInternalFoldStats(rets, 4);
  const annTurnover = (m.turnoverMultiple || 0) / Math.max(0.25, years);
  const churnPenalty = Math.max(0, annTurnover - 8) * 0.06;
  const ddPenalty = Math.max(0, Math.abs(m.maxDrawdownPct || 0) - 10) * 0.06;
  const score = 0.45 * sr + 0.35 * foldStats.medianSharpe + 0.25 * foldStats.worstSharpe - churnPenalty - ddPenalty;
  return { objective: round(score, 4), foldStats, annTurnover: round(annTurnover, 2) };
}

/** Combine K blind equity curves into an equal-weight rebalanced ensemble curve & metrics. */
function buildEnsembleCurve(sims, startingCapital, riskFreeAnnual) {
  if (!sims.length) return null;
  const n = sims[0].curve.length;
  const curve = [{ date: sims[0].curve[0].date, equity: startingCapital, benchmark: sims[0].curve[0].benchmark }];
  let eq = startingCapital;
  for (let t = 1; t < n; t += 1) {
    let avgRet = 0;
    for (const s of sims) avgRet += s.curve[t].equity / s.curve[t - 1].equity - 1;
    eq *= 1 + avgRet / sims.length;
    curve.push({ date: sims[0].curve[t].date, equity: round(eq, 2), benchmark: sims[0].curve[t].benchmark });
  }
  const ts = buildTearsheet(curve, { riskFreeAnnual, riskFreeSource: '13w-treasury-assumption' });
  const totalReturnPct = round((eq / startingCapital - 1) * 100, 2);
  const benchReturnPct = round((curve[n - 1].benchmark / startingCapital - 1) * 100, 2);
  return {
    members: sims.map((s) => s.name),
    metrics: {
      totalReturnPct, benchmarkReturnPct: benchReturnPct, excessReturnPct: round(totalReturnPct - benchReturnPct, 2),
      sharpe: ts.available ? ts.metrics.sharpe : null, sortino: ts.available ? ts.metrics.sortino : null,
      maxDrawdownPct: ts.available ? ts.metrics.maxDrawdownPct : null, winRatePct: ts.available ? ts.metrics.winRatePct : null,
      endingEquity: round(eq, 2),
    },
    curve,
  };
}

/** Run overfitting diagnostics (CSCV PBO & Deflated Sharpe) strictly on IS return columns. */
function runOverfittingAudit(isReturnCols, isResults, grid) {
  let pboReport = null, dsrReport = null;
  try {
    const T = isReturnCols[0].length;
    const matrix = Array.from({ length: T }, (_, row) => isReturnCols.map((col) => col[row] || 0));
    const blocks = Math.min(12, Math.max(4, Math.floor(T / 12) * 2));
    pboReport = math.overfitting.backtestOverfitting(matrix, { blocks });
  } catch { /* non-fatal */ }
  try {
    const srs = isResults.map((r) => r.perPeriodSharpe);
    const srVar = math.stats.variance(srs);
    const winIdx = grid.findIndex((g) => g.name === isResults[0].name);
    const winRets = isReturnCols[winIdx >= 0 ? winIdx : 0];
    const mom = math.stats.moments(winRets);
    if (srVar > 0) {
      dsrReport = math.overfitting.deflatedSharpe({
        sharpe: isResults[0].perPeriodSharpe, observations: winRets.length,
        skew: mom.skew, kurtosis: mom.excessKurtosis + 3, trials: isResults.length, trialsVariance: srVar,
      });
    }
  } catch { /* non-fatal */ }
  return {
    cscvPbo: pboReport ? round(pboReport.pbo, 4) : null,
    probOosLoss: pboReport ? round(pboReport.probabilityOfLossOutOfSample, 4) : null,
    deflatedSharpeProb: dsrReport ? round(dsrReport.deflatedSharpe, 4) : null,
    verdict: pboReport && pboReport.pbo <= 0.35 ? 'low_overfit_risk' : pboReport && pboReport.pbo <= 0.55 ? 'moderate_overfit_risk' : 'elevated_overfit_risk',
  };
}

/**
 * Run strict BLIND walk-forward threshold tuning with internal K-fold IS selection,
 * IS-fitted Platt probability calibration, CSCV PBO + DSR audit, Blind OOS holdout,
 * Top-3 Equal-Weight Blind Ensemble, and Live Current-Week Rolling Replay.
 */
function runBlindWalkForwardTuning(seriesMap, options = {}) {
  const aligned = alignOhlcvSeries(seriesMap, options.benchmark || 'SPY');
  const grid = Array.isArray(options.grid) && options.grid.length >= 2 ? options.grid : buildDefaultGrid();
  const baseOverrides = {
    costBps: Number.isFinite(options.costBps) ? options.costBps : DEFAULT_PARAMS.costBps,
    startingCapital: Number.isFinite(options.startingCapital) ? options.startingCapital : DEFAULT_PARAMS.startingCapital,
    cashYieldAnnual: Number.isFinite(options.cashYieldAnnual) ? options.cashYieldAnnual : DEFAULT_PARAMS.cashYieldAnnual,
    executionPrice: options.executionPrice || 'open',
  };
  const maxMom = Math.max(...grid.map((g) => g.momLookback || DEFAULT_PARAMS.momLookback));
  const warmup = Math.max(maxMom + 6, 70);
  const totalBars = aligned.keys.length;
  const liveWeekBars = Math.max(0, Math.trunc(Number(options.liveWeekBars ?? 5)));
  const oosEndIdx = Math.max(warmup + 40, totalBars - 1 - liveWeekBars);
  const blindFraction = clamp(Number(options.blindSplitFraction ?? 0.35), 0.15, 0.50);
  const usable = oosEndIdx - warmup;
  if (usable < 60) throw new Error(`Need at least ${warmup + 60} aligned bars for blind walk-forward tuning; got ${totalBars}.`);
  const splitIdx = warmup + Math.floor(usable * (1 - blindFraction));
  const isYears = (splitIdx - warmup) / (Number(options.periodsPerYear) || 252);

  const featCache = new Map();
  const getFeat = (p) => {
    const key = `${p.momLookback}:${p.skipBars}:${p.volLookback}:${p.trendLookback}:${p.regimeLookback}`;
    if (!featCache.has(key)) featCache.set(key, precomputeFeatures(aligned, p));
    return featCache.get(key);
  };

  // Phase 1: Strictly In-Sample sweep + Platt calibration fit strictly on IS predictions
  const isResults = [], isReturnCols = [];
  for (const cand of grid) {
    const p = { ...DEFAULT_PARAMS, ...baseOverrides, ...cand };
    const sim = simulateAlphaWindow(aligned, p, { startIdx: warmup, endIdx: splitIdx, precomputedFeatures: getFeat(p) });
    const rets = curveReturns(sim.curve);
    isReturnCols.push(rets);
    const platt = fitPlattCalibration(sim.rawPredictions);
    const calibratedParams = { ...p, ...platt };
    const obj = inSampleObjective(sim, rets, isYears);
    isResults.push({
      name: cand.name || `cfg-${isResults.length + 1}`, params: calibratedParams, platt,
      isObjective: obj.objective, isFoldStats: obj.foldStats, isAnnTurnover: obj.annTurnover,
      isMetrics: sim.metrics, isCalibration: sim.calibration,
      perPeriodSharpe: rets.length >= 5 && math.stats.stdev(rets) > 0 ? math.stats.mean(rets) / math.stats.stdev(rets) : 0,
    });
  }

  isResults.sort((a, b) => b.isObjective - a.isObjective);
  const winner = isResults[0];
  const overfittingAudit = runOverfittingAudit(isReturnCols, isResults, grid);

  // Phase 3: Strict BLIND Out-of-Sample Evaluation (untouched holdout window)
  const blindOosStart = splitIdx;
  const topSims = isResults.slice(0, Math.min(5, isResults.length)).map((r) => ({
    name: r.name,
    res: r,
    oos: simulateAlphaWindow(aligned, r.params, { startIdx: blindOosStart, endIdx: oosEndIdx, precomputedFeatures: getFeat(r.params) }),
  }));
  const blindWinnerSim = topSims[0].oos;
  const blindEnsembleTop3 = buildEnsembleCurve(
    topSims.slice(0, Math.min(3, topSims.length)).map((x) => ({ name: x.name, curve: x.oos.curve })),
    baseOverrides.startingCapital,
    baseOverrides.cashYieldAnnual,
  );
  const blindLeaderboard = topSims.map((x, idx) => {
    const ic = computeCrossSectionalRankIc(x.oos.rawPredictions);
    return {
      name: x.name, isRank: idx + 1, isObjective: x.res.isObjective, isSharpe: x.res.isMetrics.sharpe,
      isReturnPct: x.res.isMetrics.totalReturnPct, isAnnTurnover: x.res.isAnnTurnover,
      oosReturnPct: x.oos.metrics.totalReturnPct, oosBenchmarkPct: x.oos.metrics.benchmarkReturnPct,
      oosExcessPct: x.oos.metrics.excessReturnPct, oosSharpe: x.oos.metrics.sharpe,
      oosMaxDdPct: x.oos.metrics.maxDrawdownPct, oosTrades: x.oos.metrics.tradeCount,
      oosBrier: x.oos.calibration.brierScore, oosBss: x.oos.calibration.brierSkillScore,
      oosRankIc: ic.meanRankIc, oosIcir: ic.icir,
    };
  });
  const blindWinnerRankIc = computeCrossSectionalRankIc(blindWinnerSim.rawPredictions);

  // Phase 4: Live Current-Week Rolling Replay with locked blind winner + Top-3 ensemble
  let liveWeekReplay = null, liveWeekEnsemble = null;
  if (liveWeekBars >= 3 && oosEndIdx < totalBars - 1) {
    liveWeekReplay = simulateAlphaWindow(aligned, winner.params, { startIdx: oosEndIdx, endIdx: totalBars - 1, precomputedFeatures: getFeat(winner.params) });
    const lwTop3 = topSims.slice(0, Math.min(3, topSims.length)).map((x) => ({
      name: x.name,
      curve: simulateAlphaWindow(aligned, x.res.params, { startIdx: oosEndIdx, endIdx: totalBars - 1, precomputedFeatures: getFeat(x.res.params) }).curve,
    }));
    liveWeekEnsemble = buildEnsembleCurve(lwTop3, baseOverrides.startingCapital, baseOverrides.cashYieldAnnual);
  }
  const fullLatest = liveWeekReplay || blindWinnerSim;

  return {
    universe: aligned.tradable, benchmark: aligned.benchmark, costBps: baseOverrides.costBps,
    splits: {
      inSample: { start: aligned.keys[warmup], end: aligned.keys[splitIdx], bars: splitIdx - warmup + 1 },
      blindOutOfSample: { start: aligned.keys[blindOosStart], end: aligned.keys[oosEndIdx], bars: oosEndIdx - blindOosStart + 1 },
      liveWeekReplay: liveWeekReplay ? liveWeekReplay.window : null,
    },
    trialsEvaluated: isResults.length,
    selectedBlindWinner: {
      name: winner.name, params: winner.params, plattCalibrationFit: winner.platt,
      isFoldStats: winner.isFoldStats, inSampleMetrics: winner.isMetrics,
      blindOosMetrics: blindWinnerSim.metrics, blindOosCalibration: blindWinnerSim.calibration,
      blindOosRankIc: blindWinnerRankIc,
      blindOosTopPickCalibration: blindWinnerSim.topPickCalibration,
      blindOosTearsheet: blindWinnerSim.tearsheet, blindOosTradesSample: blindWinnerSim.trades.slice(-15),
    },
    blindEnsembleTop3,
    overfittingAudit,
    blindLeaderboard,
    liveWeekReplay: liveWeekReplay ? {
      window: liveWeekReplay.window, metrics: liveWeekReplay.metrics, trades: liveWeekReplay.trades,
      openPositions: liveWeekReplay.openPositions, curve: liveWeekReplay.curve, calibration: liveWeekReplay.calibration,
      ensembleTop3: liveWeekEnsemble,
    } : null,
    nextSessionForecast: fullLatest.nextSessionForecast,
  };
}

module.exports = { buildDefaultGrid, fitPlattCalibration, computeCrossSectionalRankIc, runBlindWalkForwardTuning };
