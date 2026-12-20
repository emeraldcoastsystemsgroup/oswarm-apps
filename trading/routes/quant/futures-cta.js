'use strict';

const { alignOhlcvSeries } = require('./alpha-engine');
const { buildTearsheet } = require('./tearsheet');

const round = (v, d = 4) => (Number.isFinite(v) ? Number(v.toFixed(d)) : null);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Canonical 12-contract cross-asset CME Globex universe (23h markets across 4 asset classes). */
const DEFAULT_FUTURES_CONTRACTS = Object.freeze([
  'ES=F', 'NQ=F', 'YM=F', 'RTY=F', // US Equity Indices: S&P 500, Nasdaq-100, Dow, Russell 2000
  'GC=F', 'SI=F', 'HG=F',          // Metals: Gold, Silver, Copper
  'CL=F', 'NG=F',                  // Energy: WTI Crude Oil, Natural Gas
  'ZN=F', 'ZB=F',                  // Rates: 10-Yr Treasury Note, 30-Yr Bond
  '6E=F',                          // FX: Euro FX
]);

const CONTRACT_LABELS = Object.freeze({
  'ES=F': 'E-mini S&P 500', 'NQ=F': 'E-mini Nasdaq-100', 'YM=F': 'E-mini Dow', 'RTY=F': 'E-mini Russell 2000',
  'GC=F': 'Gold', 'SI=F': 'Silver', 'HG=F': 'Copper', 'CL=F': 'WTI Crude Oil',
  'NG=F': 'Natural Gas', 'ZN=F': '10Y Treasury', 'ZB=F': '30Y Bond', '6E=F': 'Euro FX',
});

const FUTURES_PRESETS = Object.freeze({
  'cta-trend-plus-fade': { name: 'cta-trend-plus-fade', fastLookback: 15, medLookback: 42, slowLookback: 80, volLookback: 20, wFast: 0.15, wMed: 0.30, wSlow: 0.35, wRev: 0.20, signalDeadzone: 0.15, rebalanceEvery: 3, targetVolAnnual: 0.14, maxContractLeverage: 0.50, maxGrossLeverage: 1.8, volCapDampen: true, allowShort: true, costBps: 3, cashYieldAnnual: 0.042 },
  'cta-pure-slow-63-126': { name: 'cta-pure-slow-63-126', fastLookback: 21, medLookback: 63, slowLookback: 84, volLookback: 20, wFast: 0.10, wMed: 0.45, wSlow: 0.45, wRev: 0.00, signalDeadzone: 0.25, rebalanceEvery: 10, targetVolAnnual: 0.15, maxContractLeverage: 0.50, maxGrossLeverage: 2.0, volCapDampen: true, allowShort: true, costBps: 3, cashYieldAnnual: 0.042 },
  'cta-news-fade-mr-ls': { name: 'cta-news-fade-mr-ls', fastLookback: 10, medLookback: 25, slowLookback: 63, volLookback: 20, wFast: 0.00, wMed: 0.20, wSlow: 0.25, wRev: 0.55, signalDeadzone: 0.15, rebalanceEvery: 2, targetVolAnnual: 0.14, maxContractLeverage: 0.45, maxGrossLeverage: 1.6, volCapDampen: true, allowShort: true, costBps: 3, cashYieldAnnual: 0.042 },
});

/** Precompute causal contract-level volatility, ATR14, and blended TSMOM + 5-bar news-fade signal. */
function computeFuturesFeatures(aligned, cfg, periodsPerYear) {
  const allSyms = [aligned.benchmark, ...aligned.tradable];
  const n = aligned.keys.length;
  const volL = cfg.volLookback || 20, fastL = cfg.fastLookback || 15, medL = cfg.medLookback || 42, slowL = cfg.slowLookback || 80;
  const minT = Math.max(slowL, volL, 6);
  const feat = {};
  for (const sym of allSyms) {
    const arr = aligned.bars[sym];
    const ret1 = new Float64Array(n), volAnn = new Float64Array(n), atr = new Float64Array(n), sig = new Float64Array(n);
    let atrAvg = 0;
    for (let t = 0; t < n; t += 1) {
      const c = arr[t].close, pc = t > 0 ? arr[t - 1].close : c;
      ret1[t] = t > 0 ? c / pc - 1 : 0;
      const tr = t === 0 ? arr[t].high - arr[t].low : Math.max(arr[t].high - arr[t].low, Math.abs(arr[t].high - pc), Math.abs(arr[t].low - pc));
      atrAvg = t === 0 ? tr : (atrAvg * 13 + tr) / 14;
      atr[t] = atrAvg;
      let volBar = 0.01;
      if (t >= volL) {
        let s = 0, sq = 0;
        for (let k = t - volL + 1; k <= t; k += 1) { s += ret1[k]; sq += ret1[k] * ret1[k]; }
        const m = s / volL;
        volBar = Math.sqrt(Math.max(1e-10, (sq - volL * m * m) / Math.max(1, volL - 1)));
      }
      const vA = Math.max(volBar * Math.sqrt(periodsPerYear), 0.04);
      volAnn[t] = vA;
      if (t >= minT) {
        const tFast = Math.tanh((c / arr[t - fastL].close - 1) / (volBar * Math.sqrt(fastL) + 1e-6));
        const tMed = Math.tanh((c / arr[t - medL].close - 1) / (volBar * Math.sqrt(medL) + 1e-6));
        const tSlow = Math.tanh((c / arr[t - slowL].close - 1) / (volBar * Math.sqrt(slowL) + 1e-6));
        const rev5 = -Math.tanh((c / arr[t - 5].close - 1) / (volBar * Math.sqrt(5) + 1e-6));
        let blend = (cfg.wFast ?? 0.15) * tFast + (cfg.wMed ?? 0.30) * tMed + (cfg.wSlow ?? 0.35) * tSlow + (cfg.wRev ?? 0.20) * rev5;
        if (cfg.volCapDampen !== false && vA > 0.40) blend *= 0.40 / vA;
        const dz = cfg.signalDeadzone ?? 0.15;
        let outS = Math.abs(blend) >= dz ? blend : 0;
        if (cfg.allowShort === false && outS < 0) outS = 0;
        sig[t] = outS;
      }
    }
    feat[sym] = { volAnn, atr, sig };
  }
  return feat;
}

/** Build inverse-vol parity signed target weights across all contracts strictly at bar t. */
function buildFuturesTargets(allSyms, feat, t, cfg) {
  const target = new Map();
  const perAsset = (cfg.targetVolAnnual || 0.14) / Math.sqrt(Math.max(1, allSyms.length * 0.55));
  const maxC = cfg.maxContractLeverage || 0.50;
  const maxG = cfg.maxGrossLeverage || 1.8;
  let gross = 0;
  for (const sym of allSyms) {
    const s = feat[sym].sig[t], vAnn = feat[sym].volAnn[t] || 0.20;
    if (s === 0) continue;
    const w = clamp(s * (perAsset / Math.max(vAnn, 0.05)), -maxC, maxC);
    target.set(sym, w);
    gross += Math.abs(w);
  }
  if (gross > maxG) {
    const sc = maxG / gross;
    for (const [sym, w] of target.entries()) target.set(sym, w * sc);
  }
  return target;
}

/** Run strictly causal Long/Short Multi-Asset CME Futures CTA simulation over [startIdx .. endIdx]. */
function simulateFuturesCta(seriesOrAligned, rawCfg = {}, range = {}) {
  const aligned = seriesOrAligned && seriesOrAligned.keys ? seriesOrAligned : alignOhlcvSeries(seriesOrAligned, rawCfg.benchmark || 'ES=F');
  const cfg = { ...FUTURES_PRESETS['cta-trend-plus-fade'], ...rawCfg };
  const periodsPerYear = Number(range.periodsPerYear) || 252;
  const warmup = Math.max((cfg.slowLookback || 80) + 2, (cfg.volLookback || 20) + 2, 30);
  const startIdx = Math.max(warmup, Number.isInteger(range.startIdx) ? range.startIdx : warmup);
  const endIdx = Math.min(aligned.keys.length - 1, Number.isInteger(range.endIdx) ? range.endIdx : aligned.keys.length - 1);
  if (endIdx - startIdx < 3) throw new Error(`Insufficient futures bars (${startIdx}..${endIdx}).`);

  const allSyms = [aligned.benchmark, ...aligned.tradable];
  const feat = range.precomputedFeatures || computeFuturesFeatures(aligned, cfg, periodsPerYear);
  const costRate = (cfg.costBps ?? 3) / 10_000;
  const rfPerBar = cfg.cashYieldAnnual > 0 ? Math.pow(1 + cfg.cashYieldAnnual, 1 / periodsPerYear) - 1 : 0;
  const startCap = Number(cfg.startingCapital) || 100_000;
  const rebal = Math.max(1, Math.trunc(cfg.rebalanceEvery || 3));
  const bSym = aligned.benchmark, benchStart = aligned.bars[bSym][startIdx].close;

  let equity = startCap, totalFees = 0, turnoverUsd = 0;
  const weights = new Map();
  let pendingWeights = null, pendingBar = null;
  const curve = [], trades = [];

  for (let t = startIdx; t <= endIdx; t += 1) {
    const key = aligned.keys[t];
    if (t > startIdx) {
      if (rfPerBar > 0) equity *= 1 + rfPerBar * 0.90; // 90% unencumbered T-bill margin collateral
      let openPnl = 0;
      for (const [sym, w] of weights.entries()) openPnl += equity * w * (aligned.bars[sym][t].open / aligned.bars[sym][t - 1].close - 1);
      equity += openPnl;
    }
    if (pendingWeights) {
      for (const sym of allSyms) {
        const oldW = weights.get(sym) || 0, newW = pendingWeights.get(sym) || 0, diff = newW - oldW;
        if (Math.abs(diff) >= 0.04) {
          const notional = Math.abs(diff) * equity, fee = notional * costRate;
          equity -= fee; totalFees += fee; turnoverUsd += notional;
          const side = diff > 0 ? (oldW < 0 && newW <= 0 ? 'cover' : 'buy_long') : (oldW > 0 && newW >= 0 ? 'sell_long' : 'sell_short');
          trades.push({ date: key, signalDate: pendingBar, symbol: sym, label: CONTRACT_LABELS[sym] || sym, side, fromWeight: round(oldW, 3), toWeight: round(newW, 3), price: round(aligned.bars[sym][t].open, 2), fee: round(fee, 2), signal: round(feat[sym].sig[t - 1], 3) });
          if (Math.abs(newW) < 0.01) weights.delete(sym); else weights.set(sym, newW);
        }
      }
      pendingWeights = null;
    }
    let closePnl = 0, gross = 0, net = 0;
    for (const [sym, w] of weights.entries()) {
      closePnl += equity * w * (aligned.bars[sym][t].close / aligned.bars[sym][t].open - 1);
      gross += Math.abs(w); net += w;
    }
    equity += closePnl;
    curve.push({ date: key, equity: round(equity, 2), benchmark: round(startCap * (aligned.bars[bSym][t].close / benchStart), 2), grossLev: round(gross, 2), netLev: round(net, 2), positionsCount: weights.size });
    if (t < endIdx && (t - startIdx) % rebal === 0) {
      pendingWeights = buildFuturesTargets(allSyms, feat, t, cfg);
      pendingBar = key;
    }
  }

  const finalTargets = buildFuturesTargets(allSyms, feat, endIdx, cfg);
  const nextSignals = allSyms.map((sym) => {
    const w = finalTargets.get(sym) || 0, px = aligned.bars[sym][endIdx].close, atr = feat[sym].atr[endIdx];
    const dir = w > 0.03 ? 'LONG' : w < -0.03 ? 'SHORT' : 'FLAT';
    return {
      symbol: sym, label: CONTRACT_LABELS[sym] || sym, close: round(px, 2), direction: dir,
      signal: round(feat[sym].sig[endIdx], 3), annVolPct: round(feat[sym].volAnn[endIdx] * 100, 1),
      targetWeightPct: round(w * 100, 1), atr14: round(atr, 2),
      suggestedStop: dir === 'LONG' ? round(px - 2.5 * atr, 2) : dir === 'SHORT' ? round(px + 2.5 * atr, 2) : null,
    };
  }).sort((a, b) => Math.abs(b.targetWeightPct) - Math.abs(a.targetWeightPct));

  const tearsheet = buildTearsheet(curve, { riskFreeAnnual: cfg.cashYieldAnnual || 0, riskFreeSource: 'collateral-tbill' });
  const lastEq = curve[curve.length - 1].equity, lastBm = curve[curve.length - 1].benchmark;
  const totalReturnPct = round((lastEq / startCap - 1) * 100, 2);
  const benchReturnPct = round((lastBm / startCap - 1) * 100, 2);
  return {
    name: cfg.name, params: cfg, contracts: allSyms,
    window: { start: aligned.keys[startIdx], end: aligned.keys[endIdx], bars: endIdx - startIdx + 1 },
    metrics: {
      totalReturnPct, benchmarkReturnPct: benchReturnPct, excessReturnPct: round(totalReturnPct - benchReturnPct, 2),
      sharpe: tearsheet.available ? tearsheet.metrics.sharpe : null, sortino: tearsheet.available ? tearsheet.metrics.sortino : null,
      maxDrawdownPct: tearsheet.available ? tearsheet.metrics.maxDrawdownPct : null, winRatePct: tearsheet.available ? tearsheet.metrics.winRatePct : null,
      tradeCount: trades.length, totalFeesUsd: round(totalFees, 2), turnoverMultiple: round(turnoverUsd / startCap, 2), endingEquity: lastEq,
    },
    tearsheet, curve, trades, nextSignals,
  };
}

module.exports = { DEFAULT_FUTURES_CONTRACTS, CONTRACT_LABELS, FUTURES_PRESETS, computeFuturesFeatures, simulateFuturesCta };
