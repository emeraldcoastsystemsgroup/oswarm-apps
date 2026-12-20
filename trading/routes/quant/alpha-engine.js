'use strict';

const math = require('./math');
const { buildTearsheet } = require('./tearsheet');
const { evaluateCalibration } = require('../research/calibration');

const round = (v, d = 4) => (Number.isFinite(v) ? Number(v.toFixed(d)) : null);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const sigmoid = (x) => 1 / (1 + Math.exp(-clamp(x, -12, 12)));

/** Default multi-factor alpha parameters (research/simulation only). */
const DEFAULT_PARAMS = Object.freeze({
  momLookback: 42,
  skipBars: 3,
  volLookback: 20,
  trendLookback: 50,
  regimeLookback: 100,
  wMom: 0.45,
  wTrend: 0.25,
  wRelStr: 0.20,
  wRev: 0.10,
  wVolFlow: 0.00,
  wLowVol: 0.00,
  topN: 5,
  entryZ: 0.35,
  exitZ: -0.25,
  holdBufferZ: 0.25,
  maxRsiEntry: 76,
  absMomGate: false,
  defensiveSymbols: ['GLD', 'TLT'],
  defensiveAllocFrac: 0.0,
  stopAtrMult: 2.5,
  stopMode: 'close', // 'close' (triggers at close t, exits at open t+1) | 'intraday' (bar.low <= stop)
  takeProfitAtrMult: 0,
  rebalanceEvery: 5,
  volTargetAnnual: 0.18,
  regimeFloorScale: 0.35,
  maxWeightPct: 28,
  costBps: 7,
  cashYieldAnnual: 0.042,
  startingCapital: 100_000,
  probIntercept: 0.0,
  probSlope: 0.35,
  executionPrice: 'open', // 'open' of bar t+1 (strictly causal) or 'close' of bar t+1
});

/** Align multi-symbol OHLCV arrays onto their common sorted timestamp/date grid. */
function alignOhlcvSeries(seriesMap, benchmark = 'SPY') {
  const symbols = Object.keys(seriesMap || {}).filter((s) => Array.isArray(seriesMap[s]) && seriesMap[s].length >= 25);
  if (!symbols.includes(benchmark)) throw new Error(`Benchmark ${benchmark} series is required.`);
  const maps = new Map();
  for (const sym of symbols) {
    const byKey = new Map();
    for (const bar of seriesMap[sym]) {
      const k = bar.timestamp || bar.date;
      if (k && Number.isFinite(bar.close) && bar.close > 0) {
        byKey.set(k, {
          key: k,
          open: Number.isFinite(bar.open) && bar.open > 0 ? bar.open : bar.close,
          high: Number.isFinite(bar.high) && bar.high > 0 ? bar.high : bar.close,
          low: Number.isFinite(bar.low) && bar.low > 0 ? bar.low : bar.close,
          close: bar.close,
          volume: Number.isFinite(bar.volume) && bar.volume >= 0 ? bar.volume : 0,
        });
      }
    }
    maps.set(sym, byKey);
  }
  const benchKeys = [...maps.get(benchmark).keys()].sort();
  const tradable = symbols.filter((s) => s !== benchmark && maps.get(s).size >= Math.floor(benchKeys.length * 0.85));
  const alignedKeys = benchKeys.filter((k) => tradable.every((s) => maps.get(s).has(k)));
  const bars = {};
  for (const sym of [benchmark, ...tradable]) {
    bars[sym] = alignedKeys.map((k) => maps.get(sym).get(k));
  }
  return { keys: alignedKeys, benchmark, tradable, bars };
}

/** Precompute causal per-symbol rolling features using ONLY indices <= t. */
function computeSymbolFeatures(arr, params) {
  const n = arr.length;
  const momL = params.momLookback, skip = params.skipBars, volL = params.volLookback, trendL = params.trendLookback;
  const ret1 = new Float64Array(n), vol = new Float64Array(n), atr = new Float64Array(n);
  const rsi = new Float64Array(n), smaTrend = new Float64Array(n), smaReg = new Float64Array(n);
  const mom = new Float64Array(n), rawMom = new Float64Array(n), rev5 = new Float64Array(n), volFlow = new Float64Array(n);
  let gainAvg = 0, lossAvg = 0, atrAvg = 0;
  for (let t = 0; t < n; t += 1) {
    const c = arr[t].close, prevC = t > 0 ? arr[t - 1].close : c;
    ret1[t] = t > 0 ? c / prevC - 1 : 0;
    const tr = t === 0 ? arr[t].high - arr[t].low : Math.max(arr[t].high - arr[t].low, Math.abs(arr[t].high - prevC), Math.abs(arr[t].low - prevC));
    atrAvg = t === 0 ? tr : (atrAvg * 13 + tr) / 14;
    atr[t] = atrAvg;
    const chg = c - prevC;
    gainAvg = t === 0 ? Math.max(0, chg) : (gainAvg * 13 + Math.max(0, chg)) / 14;
    lossAvg = t === 0 ? Math.max(0, -chg) : (lossAvg * 13 + Math.max(0, -chg)) / 14;
    rsi[t] = lossAvg === 0 ? (gainAvg > 0 ? 100 : 50) : 100 - 100 / (1 + gainAvg / lossAvg);
    if (t >= volL) {
      let sum = 0, sq = 0, vSum = 0;
      for (let k = t - volL + 1; k <= t; k += 1) { sum += ret1[k]; sq += ret1[k] * ret1[k]; vSum += arr[k].volume; }
      const m = sum / volL;
      vol[t] = Math.sqrt(Math.max(0, (sq - volL * m * m) / Math.max(1, volL - 1)));
      volFlow[t] = vSum > 0 ? clamp((arr[t].volume / (vSum / volL) - 1) * Math.sign(ret1[t]), -3, 3) : 0;
    }
    if (t >= trendL - 1) {
      let s = 0;
      for (let k = t - trendL + 1; k <= t; k += 1) s += arr[k].close;
      smaTrend[t] = s / trendL;
    }
    if (t >= params.regimeLookback - 1) {
      let s = 0;
      for (let k = t - params.regimeLookback + 1; k <= t; k += 1) s += arr[k].close;
      smaReg[t] = s / params.regimeLookback;
    }
    if (t >= momL && t - skip >= 0) {
      const startPx = arr[t - momL].close;
      rawMom[t] = startPx > 0 ? arr[t - skip].close / startPx - 1 : 0;
      mom[t] = vol[t] > 1e-6 ? rawMom[t] / (vol[t] * Math.sqrt(Math.max(1, momL - skip))) : rawMom[t];
    }
    if (t >= 5) rev5[t] = -(c / arr[t - 5].close - 1) / Math.max(vol[t] * Math.sqrt(5), 0.01);
  }
  return { ret1, vol, atr, rsi, smaTrend, smaReg, mom, rawMom, rev5, volFlow };
}

/** Precompute causal per-bar rolling stats across benchmark and all tradable symbols. */
function precomputeFeatures(aligned, params) {
  const feat = {};
  for (const sym of [aligned.benchmark, ...aligned.tradable]) {
    feat[sym] = computeSymbolFeatures(aligned.bars[sym], params);
  }
  return feat;
}

/** Cross-sectionally standardize a symbol -> raw value map into winsorized z-scores [-3, 3]. */
function crossSectionalZ(rawMap) {
  const entries = [...rawMap.entries()].filter(([, v]) => Number.isFinite(v));
  if (entries.length < 2) return new Map(entries.map(([k]) => [k, 0]));
  const vals = entries.map(([, v]) => v);
  const mu = math.stats.mean(vals), sd = math.stats.stdev(vals);
  return new Map(entries.map(([k, v]) => [k, sd > 1e-9 ? clamp((v - mu) / sd, -3, 3) : 0]));
}

/** Compute causal regime volatility & trend exposure scalar strictly at bar t. */
function computeRegimeState(aligned, feat, t, params, periodsPerYear) {
  const bSym = aligned.benchmark, bBars = aligned.bars[bSym], bFeat = feat[bSym];
  const benchAbove = bFeat.smaReg[t] > 0 ? bBars[t].close >= bFeat.smaReg[t] : true;
  const benchAnnVol = bFeat.vol[t] * Math.sqrt(periodsPerYear);
  let regimeScale = benchAbove ? 1.0 : params.regimeFloorScale;
  if (benchAnnVol > params.volTargetAnnual && benchAnnVol > 0) {
    regimeScale *= clamp(params.volTargetAnnual / benchAnnVol, params.regimeFloorScale, 1.0);
  }
  return { benchAbove, benchAnnVol, regimeScale: clamp(regimeScale, params.regimeFloorScale, 1.0) };
}

/** Score every tradable symbol strictly at bar t using ONLY causal features <= t. */
function scoreUniverseAtBar(aligned, feat, t, params, periodsPerYear = 252) {
  const { benchAbove, benchAnnVol, regimeScale } = computeRegimeState(aligned, feat, t, params, periodsPerYear);
  const bBars = aligned.bars[aligned.benchmark];
  const rawMom = new Map(), rawTrend = new Map(), rawRel = new Map(), rawRev = new Map(), rawFlow = new Map(), rawLowVol = new Map();
  const benchMom = t >= params.momLookback ? bBars[t].close / bBars[t - params.momLookback].close - 1 : 0;
  for (const sym of aligned.tradable) {
    const f = feat[sym], px = aligned.bars[sym][t].close;
    const symMom = t >= params.momLookback ? px / aligned.bars[sym][t - params.momLookback].close - 1 : 0;
    rawMom.set(sym, f.mom[t]);
    rawTrend.set(sym, f.smaTrend[t] > 0 ? px / f.smaTrend[t] - 1 : 0);
    rawRel.set(sym, symMom - benchMom);
    rawRev.set(sym, f.rev5[t]);
    rawFlow.set(sym, f.volFlow[t]);
    rawLowVol.set(sym, f.vol[t] > 0 ? -f.vol[t] : 0);
  }
  const zMom = crossSectionalZ(rawMom), zTrend = crossSectionalZ(rawTrend), zRel = crossSectionalZ(rawRel);
  const zRev = crossSectionalZ(rawRev), zFlow = crossSectionalZ(rawFlow), zLowVol = crossSectionalZ(rawLowVol);
  const slope = Number.isFinite(params.probSlope) ? params.probSlope : (params.probScale || 0.35);
  const intercept = Number.isFinite(params.probIntercept) ? params.probIntercept : 0;

  const ranked = aligned.tradable.map((sym) => {
    const score = params.wMom * (zMom.get(sym) || 0) + params.wTrend * (zTrend.get(sym) || 0) +
      params.wRelStr * (zRel.get(sym) || 0) + params.wRev * (zRev.get(sym) || 0) +
      params.wVolFlow * (zFlow.get(sym) || 0) + (params.wLowVol || 0) * (zLowVol.get(sym) || 0);
    const f = feat[sym], px = aligned.bars[sym][t].close;
    return {
      symbol: sym, price: round(px, 2), score: round(score, 4), probUp: round(sigmoid(intercept + slope * score), 4),
      rsi14: round(f.rsi[t], 1), atr14: round(f.atr[t], 4), volBar: f.vol[t], rawMom: round(f.rawMom[t], 4),
      aboveTrend: f.smaTrend[t] > 0 ? px >= f.smaTrend[t] : true,
      components: { mom: round(zMom.get(sym), 2), trend: round(zTrend.get(sym), 2), relStr: round(zRel.get(sym), 2), rev: round(zRev.get(sym), 2), lowVol: round(zLowVol.get(sym), 2) },
    };
  }).sort((a, b) => b.score - a.score);

  return { barKey: aligned.keys[t], regimeScale: round(regimeScale, 3), benchAboveTrend: benchAbove, benchAnnVolPct: round(benchAnnVol * 100, 2), ranked };
}

/** Choose inverse-volatility target weights with hysteresis, optional dual-momentum gate, and defensive sleeve. */
function buildTargetWeights(snapshot, heldSymbols, params) {
  const defSet = new Set(Array.isArray(params.defensiveSymbols) ? params.defensiveSymbols : []);
  const useDefSleeve = Number(params.defensiveAllocFrac) > 0 && defSet.size > 0;
  const pool = useDefSleeve ? snapshot.ranked.filter((r) => !defSet.has(r.symbol)) : snapshot.ranked;
  const candidates = pool.filter((r) => {
    const held = heldSymbols.has(r.symbol);
    const absOk = !params.absMomGate || (r.rawMom > 0 && r.aboveTrend);
    if (held) return r.score >= params.exitZ && (r.score + params.holdBufferZ >= params.entryZ) && (!params.absMomGate || r.rawMom > -0.02);
    return r.score >= params.entryZ && r.rsi14 <= params.maxRsiEntry && r.aboveTrend && absOk;
  }).slice(0, params.topN);

  const out = [];
  let usedW = 0;
  if (candidates.length) {
    const invVol = candidates.map((c) => 1 / Math.max(c.volBar || 0.015, 0.004));
    const sumInv = invVol.reduce((s, v) => s + v, 0);
    const maxW = params.maxWeightPct / 100;
    const rawW = candidates.map((c, i) => Math.min(maxW, (invVol[i] / sumInv) * snapshot.regimeScale));
    const totalW = rawW.reduce((s, w) => s + w, 0);
    const scale = totalW > snapshot.regimeScale ? snapshot.regimeScale / totalW : 1;
    candidates.forEach((c, i) => {
      const w = round(rawW[i] * scale, 4);
      usedW += w;
      out.push({ symbol: c.symbol, price: c.price, weight: w, score: c.score, probUp: c.probUp, atr14: c.atr14, sleeve: 'alpha' });
    });
  }
  const idleW = Math.max(0, 1.0 - usedW);
  if (useDefSleeve && idleW > 0.05) {
    const defCands = snapshot.ranked.filter((r) => defSet.has(r.symbol) && r.aboveTrend && r.rawMom > 0);
    const defBudget = Math.min(idleW, (1.0 - usedW) * clamp(params.defensiveAllocFrac, 0, 1));
    if (defCands.length && defBudget > 0.03) {
      const perDef = round(defBudget / defCands.length, 4);
      for (const d of defCands) out.push({ symbol: d.symbol, price: d.price, weight: perDef, score: d.score, probUp: d.probUp, atr14: d.atr14, sleeve: 'defensive' });
    }
  }
  return out;
}

/** Execute pending causal rebalance/stop-exit orders at bar t fill price. */
function executePendingOrders(state, aligned, t, params) {
  const { pendingTargets, pendingStopExits, pendingSignalBar, positions, trades, costRate } = state;
  const key = aligned.keys[t];
  const fillOf = (sym) => (params.executionPrice === 'open' ? aligned.bars[sym][t].open : aligned.bars[sym][t].close);
  for (const sym of pendingStopExits) {
    const pos = positions.get(sym);
    if (!pos) continue;
    const px = fillOf(sym), proceeds = pos.qty * px, fee = proceeds * costRate;
    state.cash += proceeds - fee; state.totalFees += fee; state.turnoverUsd += proceeds;
    trades.push({ date: key, signalDate: pendingSignalBar || key, symbol: sym, side: 'sell', reason: 'close_atr_stop', qty: pos.qty, price: round(px, 2), fee: round(fee, 2), realizedPnl: round((px - pos.entryPrice) * pos.qty - fee, 2) });
    positions.delete(sym);
  }
  state.pendingStopExits = [];
  if (!pendingTargets) return;
  let eqAtFill = state.cash;
  for (const [sym, pos] of positions.entries()) eqAtFill += pos.qty * fillOf(sym);
  const wantMap = new Map(pendingTargets.map((x) => [x.symbol, x]));
  for (const [sym, pos] of [...positions.entries()]) {
    const px = fillOf(sym), want = wantMap.get(sym), targetQty = want ? Math.floor((eqAtFill * want.weight) / px) : 0;
    if (targetQty < pos.qty) {
      const sellQty = pos.qty - targetQty, proceeds = sellQty * px, fee = proceeds * costRate;
      state.cash += proceeds - fee; state.totalFees += fee; state.turnoverUsd += proceeds;
      trades.push({ date: key, signalDate: pendingSignalBar, symbol: sym, side: 'sell', reason: want ? 'rebalance_trim' : 'signal_exit', qty: sellQty, price: round(px, 2), fee: round(fee, 2), realizedPnl: round((px - pos.entryPrice) * sellQty - fee, 2) });
      if (targetQty <= 0) positions.delete(sym); else pos.qty = targetQty;
    }
  }
  for (const item of pendingTargets) {
    const px = fillOf(item.symbol), existing = positions.get(item.symbol), curQty = existing ? existing.qty : 0;
    const buyQty = Math.min(Math.floor((eqAtFill * item.weight) / px) - curQty, Math.floor(state.cash / (px * (1 + costRate))));
    if (buyQty <= 0) continue;
    const cost = buyQty * px, fee = cost * costRate, atr = item.atr14 || px * 0.02;
    state.cash -= cost + fee; state.totalFees += fee; state.turnoverUsd += cost;
    const stopPx = params.stopAtrMult > 0 ? px - params.stopAtrMult * atr : 0;
    const tpPx = params.takeProfitAtrMult > 0 ? px + params.takeProfitAtrMult * atr : 0;
    if (existing) {
      const newQty = existing.qty + buyQty;
      existing.entryPrice = (existing.entryPrice * existing.qty + px * buyQty) / newQty;
      existing.qty = newQty; existing.stopPrice = Math.max(existing.stopPrice, stopPx);
    } else {
      positions.set(item.symbol, { qty: buyQty, entryPrice: px, highWater: px, stopPrice: stopPx, takeProfitPrice: tpPx });
    }
    trades.push({ date: key, signalDate: pendingSignalBar, symbol: item.symbol, side: 'buy', reason: existing ? 'rebalance_add' : (item.sleeve === 'defensive' ? 'defensive_entry' : 'alpha_entry'), qty: buyQty, price: round(px, 2), fee: round(fee, 2), score: item.score, probUp: item.probUp });
  }
  state.pendingTargets = null;
}

/** Apply intraday or close-confirmed trailing ATR stops on bar t. */
function applyTrailingStops(state, aligned, feat, t, params) {
  const key = aligned.keys[t];
  for (const [sym, pos] of [...state.positions.entries()]) {
    const bar = aligned.bars[sym][t], atr = feat[sym].atr[t] || bar.close * 0.02;
    if (params.stopMode === 'close') {
      if (pos.stopPrice > 0 && bar.close <= pos.stopPrice) {
        state.pendingStopExits.push(sym);
        state.pendingSignalBar = key;
        continue;
      }
      if (bar.close > pos.highWater) {
        pos.highWater = bar.close;
        if (params.stopAtrMult > 0) pos.stopPrice = Math.max(pos.stopPrice, pos.highWater - params.stopAtrMult * atr);
      }
      continue;
    }
    if (pos.stopPrice > 0 && bar.low <= pos.stopPrice) {
      const fill = Math.min(bar.open, pos.stopPrice), proceeds = pos.qty * fill, fee = proceeds * state.costRate;
      state.cash += proceeds - fee; state.totalFees += fee; state.turnoverUsd += proceeds;
      state.trades.push({ date: key, signalDate: key, symbol: sym, side: 'sell', reason: 'atr_trailing_stop', qty: pos.qty, price: round(fill, 2), fee: round(fee, 2), realizedPnl: round((fill - pos.entryPrice) * pos.qty - fee, 2) });
      state.positions.delete(sym);
      continue;
    }
    if (pos.takeProfitPrice > 0 && bar.high >= pos.takeProfitPrice) {
      const fill = Math.max(bar.open, pos.takeProfitPrice), proceeds = pos.qty * fill, fee = proceeds * state.costRate;
      state.cash += proceeds - fee; state.totalFees += fee; state.turnoverUsd += proceeds;
      state.trades.push({ date: key, signalDate: key, symbol: sym, side: 'sell', reason: 'atr_take_profit', qty: pos.qty, price: round(fill, 2), fee: round(fee, 2), realizedPnl: round((fill - pos.entryPrice) * pos.qty - fee, 2) });
      state.positions.delete(sym);
      continue;
    }
    if (bar.high > pos.highWater) {
      pos.highWater = bar.high;
      if (params.stopAtrMult > 0) pos.stopPrice = Math.max(pos.stopPrice, pos.highWater - params.stopAtrMult * atr);
    }
  }
}

/** Run a strictly causal rolling-ticker simulation over aligned bars [startIdx .. endIdx]. */
function simulateAlphaWindow(aligned, rawParams = {}, range = {}) {
  const params = { ...DEFAULT_PARAMS, ...rawParams };
  const periodsPerYear = Number(range.periodsPerYear) || 252;
  const warmup = Math.max(params.momLookback + params.skipBars + 2, params.trendLookback + 2, params.volLookback + 2, 22);
  const startIdx = Math.max(warmup, Number.isInteger(range.startIdx) ? range.startIdx : warmup);
  const endIdx = Math.min(aligned.keys.length - 1, Number.isInteger(range.endIdx) ? range.endIdx : aligned.keys.length - 1);
  if (endIdx - startIdx < 3) throw new Error(`Insufficient bars in simulation range (${startIdx}..${endIdx}).`);

  const feat = range.precomputedFeatures || precomputeFeatures(aligned, params);
  const rfPerBar = params.cashYieldAnnual > 0 ? Math.pow(1 + params.cashYieldAnnual, 1 / periodsPerYear) - 1 : 0;
  const state = {
    cash: params.startingCapital, positions: new Map(), totalFees: 0, turnoverUsd: 0,
    trades: [], costRate: params.costBps / 10_000, pendingTargets: null, pendingStopExits: [], pendingSignalBar: null,
  };
  const curve = [], predictions = [], bSym = aligned.benchmark, benchStart = aligned.bars[bSym][startIdx].close;

  for (let t = startIdx; t <= endIdx; t += 1) {
    if (t > startIdx && rfPerBar > 0 && state.cash > 0) state.cash *= 1 + rfPerBar;
    executePendingOrders(state, aligned, t, params);
    applyTrailingStops(state, aligned, feat, t, params);
    let holdingsVal = 0;
    for (const [sym, pos] of state.positions.entries()) holdingsVal += pos.qty * aligned.bars[sym][t].close;
    const equity = state.cash + holdingsVal;
    const benchEq = params.startingCapital * (aligned.bars[bSym][t].close / benchStart);
    curve.push({ date: aligned.keys[t], equity: round(equity, 2), cash: round(state.cash, 2), gross: round(holdingsVal, 2), benchmark: round(benchEq, 2), positionsCount: state.positions.size });

    if (t < endIdx && (t - startIdx) % params.rebalanceEvery === 0) {
      const snap = scoreUniverseAtBar(aligned, feat, t, params, periodsPerYear);
      state.pendingTargets = buildTargetWeights(snap, new Set(state.positions.keys()), params);
      state.pendingSignalBar = aligned.keys[t];
      const horizon = Math.min(params.rebalanceEvery, endIdx - t);
      const benchFwd = aligned.bars[bSym][t + horizon].close / aligned.bars[bSym][t].close - 1;
      for (const r of snap.ranked) {
        const symFwd = aligned.bars[r.symbol][t + horizon].close / aligned.bars[r.symbol][t].close - 1;
        predictions.push({
          date: aligned.keys[t], symbol: r.symbol, probability: r.probUp, score: r.score, horizon,
          topPick: snap.ranked.indexOf(r) < params.topN,
          outcome: symFwd > benchFwd ? 1 : 0, absOutcome: symFwd > 0 ? 1 : 0,
          forwardReturnPct: round(symFwd * 100, 2), excessReturnPct: round((symFwd - benchFwd) * 100, 2),
        });
      }
    }
  }

  const finalSnap = scoreUniverseAtBar(aligned, feat, endIdx, params, periodsPerYear);
  const nextTargets = buildTargetWeights(finalSnap, new Set(state.positions.keys()), params);
  const tearsheet = buildTearsheet(curve, { riskFreeAnnual: range.riskFreeAnnual ?? params.cashYieldAnnual, riskFreeSource: '13w-treasury-assumption' });
  const topPreds = predictions.filter((p) => p.topPick);
  const lastEq = curve[curve.length - 1].equity, lastBench = curve[curve.length - 1].benchmark;
  const totalReturnPct = round((lastEq / params.startingCapital - 1) * 100, 2);
  const benchReturnPct = round((lastBench / params.startingCapital - 1) * 100, 2);

  return {
    params, window: { start: aligned.keys[startIdx], end: aligned.keys[endIdx], bars: endIdx - startIdx + 1 },
    metrics: {
      totalReturnPct, benchmarkReturnPct: benchReturnPct, excessReturnPct: round(totalReturnPct - benchReturnPct, 2),
      sharpe: tearsheet.available ? tearsheet.metrics.sharpe : null, sortino: tearsheet.available ? tearsheet.metrics.sortino : null,
      maxDrawdownPct: tearsheet.available ? tearsheet.metrics.maxDrawdownPct : null, winRatePct: tearsheet.available ? tearsheet.metrics.winRatePct : null,
      profitFactor: tearsheet.available ? tearsheet.metrics.profitFactor : null, tradeCount: state.trades.length,
      totalFeesUsd: round(state.totalFees, 2), turnoverMultiple: round(state.turnoverUsd / params.startingCapital, 2), endingEquity: lastEq,
    },
    calibration: evaluateCalibration(predictions),
    topPickCalibration: evaluateCalibration(topPreds),
    absoluteDirectionCalibration: evaluateCalibration(predictions.map((p) => ({ probability: p.probability, outcome: p.absOutcome }))),
    rawPredictions: predictions,
    tearsheet, curve, trades: state.trades,
    openPositions: [...state.positions.entries()].map(([sym, p]) => ({
      symbol: sym, qty: p.qty, entryPrice: round(p.entryPrice, 2), lastPrice: round(aligned.bars[sym][endIdx].close, 2),
      stopPrice: round(p.stopPrice, 2), unrealizedPnlUsd: round((aligned.bars[sym][endIdx].close - p.entryPrice) * p.qty, 2),
    })),
    nextSessionForecast: {
      asOf: aligned.keys[endIdx], regimeScale: finalSnap.regimeScale, benchAboveTrend: finalSnap.benchAboveTrend,
      benchAnnVolPct: finalSnap.benchAnnVolPct, recommendedTargets: nextTargets,
      topRanked: finalSnap.ranked.slice(0, 8), bottomRanked: finalSnap.ranked.slice(-5).reverse(),
    },
  };
}

module.exports = {
  DEFAULT_PARAMS,
  alignOhlcvSeries,
  precomputeFeatures,
  scoreUniverseAtBar,
  buildTargetWeights,
  simulateAlphaWindow,
};
