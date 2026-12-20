'use strict';

const math = require('./math');

const TRADING_DAYS = 252;
const round = (v, digits = 4) => (Number.isFinite(v) ? Number(v.toFixed(digits)) : null);

/** Build a date -> daily simple return map from [{ date, close }] rows. */
function returnsByDate(bars) {
  const sorted = (Array.isArray(bars) ? bars : [])
    .filter((b) => b && typeof b.date === 'string' && Number.isFinite(b.close) && b.close > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
  const map = new Map();
  for (let i = 1; i < sorted.length; i += 1) {
    map.set(sorted[i].date, sorted[i].close / sorted[i - 1].close - 1);
  }
  return map;
}

/** Intersect dates across symbols so covariance/portfolio returns stay strictly aligned. */
function alignReturnSeries(symbols, seriesMap) {
  const maps = new Map();
  const excluded = [];
  for (const sym of symbols) {
    const m = returnsByDate(seriesMap[sym]);
    if (m.size >= 20) maps.set(sym, m);
    else excluded.push({ symbol: sym, reason: 'fewer than 20 daily return observations' });
  }
  const active = [...maps.keys()];
  if (!active.length) return { active: [], dates: [], matrix: [], excluded };
  let common = [...maps.get(active[0]).keys()];
  for (let i = 1; i < active.length; i += 1) {
    const m = maps.get(active[i]);
    common = common.filter((d) => m.has(d));
  }
  common.sort();
  const matrix = active.map((sym) => common.map((d) => maps.get(sym).get(d)));
  return { active, dates: common, matrix, excluded };
}

/** Extract top correlated symbol pairs above threshold. */
function topCorrelatedPairs(symbols, corrMatrix, threshold = 0.5, limit = 5) {
  const pairs = [];
  for (let i = 0; i < symbols.length; i += 1) {
    for (let j = i + 1; j < symbols.length; j += 1) {
      const c = corrMatrix[i][j];
      if (Number.isFinite(c) && Math.abs(c) >= threshold) {
        pairs.push({ a: symbols[i], b: symbols[j], correlation: round(c, 3) });
      }
    }
  }
  return pairs.sort((x, y) => Math.abs(y.correlation) - Math.abs(x.correlation)).slice(0, limit);
}

/** Compute Cornish-Fisher and Student-t VaR cleanly when sample size supports moments/tail fit. */
function tailVarModels(portReturns) {
  const m = math.stats.moments(portReturns);
  const sd = Math.sqrt(Math.max(m.variance, 0));
  if (!(sd > 0)) return { cornishFisher95: null, studentT95: null, tail: null };
  const cf = math.risk.cornishFisherVaR({ mean: m.mean, sd, skew: m.skew, excessKurtosis: m.excessKurtosis, confidence: 0.95 });
  let st = null, tail = null;
  if (portReturns.length >= 50) {
    try {
      tail = math.risk.tailReport(portReturns);
      st = math.risk.studentTVaR({ mean: m.mean, sd, nu: tail.studentTNu, confidence: 0.95 });
    } catch { /* fallback if constant or degenerate returns */ }
  }
  return {
    cornishFisher95: round(cf.valueAtRisk * 100, 2),
    studentT95: st ? round(st.valueAtRisk * 100, 2) : null,
    tail: tail ? {
      skew: round(tail.skew, 3),
      excessKurtosis: round(tail.excessKurtosis, 3),
      studentTNu: round(tail.studentTNu, 2),
      beyond3sdTimesNormal: round(tail.timesNormal, 2),
    } : null,
  };
}

/**
 * Evaluate live portfolio risk metrics from real positions and verified daily price series.
 * @param {{equity:number, cash?:number, positions:Array<{symbol:string, marketValue:number}>}} account - Account holdings.
 * @param {Record<string, Array<{date:string, close:number}>>} priceSeries - Daily closes keyed by symbol (plus optional SPY).
 * @returns {object} Structured live risk report.
 */
function evaluateLivePortfolioRisk(account, priceSeries) {
  const equity = Number(account && account.equity);
  const rawPos = Array.isArray(account && account.positions) ? account.positions : [];
  const positions = rawPos
    .filter((p) => p && typeof p.symbol === 'string' && Number.isFinite(p.marketValue) && Math.abs(p.marketValue) > 0)
    .map((p) => ({ symbol: p.symbol.trim().toUpperCase(), marketValue: Number(p.marketValue) }));
  if (!Number.isFinite(equity) || equity <= 0 || !positions.length) {
    return { status: 'no_positions', equity: Number.isFinite(equity) ? equity : null, positions: positions.length };
  }
  const gross = positions.reduce((s, p) => s + Math.abs(p.marketValue), 0);
  const equityWeights = positions.map((p) => ({ symbol: p.symbol, weight: p.marketValue / equity, grossShare: Math.abs(p.marketValue) / gross }));
  const hhi = equityWeights.reduce((s, p) => s + p.grossShare * p.grossShare, 0);
  const sortedByWeight = [...equityWeights].sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight));
  const { active, dates, matrix, excluded } = alignReturnSeries(positions.map((p) => p.symbol), priceSeries || {});
  if (dates.length < 20 || !active.length) {
    return {
      status: 'insufficient_history',
      equity: round(equity, 2),
      grossExposurePct: round((gross / equity) * 100, 2),
      concentration: {
        hhi: round(hhi, 4),
        effectiveHoldings: hhi > 0 ? round(1 / hhi, 2) : 0,
        topHolding: { symbol: sortedByWeight[0].symbol, weightPct: round(sortedByWeight[0].weight * 100, 2) },
      },
      excludedSymbols: excluded,
      alignedSessions: dates.length,
    };
  }
  const activeWeights = active.map((sym) => equityWeights.find((w) => w.symbol === sym).weight);
  const portReturns = dates.map((_, t) => active.reduce((s, _sym, i) => s + activeWeights[i] * matrix[i][t], 0));
  const h95 = math.risk.historicalVaR(portReturns, { confidence: 0.95 });
  const h99 = math.risk.historicalVaR(portReturns, { confidence: 0.99 });
  const tails = tailVarModels(portReturns);
  const sigma = math.portfolio.covarianceMatrix(matrix);
  const corr = math.portfolio.correlationMatrix(sigma);
  const pRisk = math.portfolio.portfolioRisk(activeWeights, sigma);
  let rpDrift = [];
  try {
    const rpWeights = math.portfolio.riskParity(sigma);
    const totalActive = activeWeights.reduce((s, w) => s + Math.abs(w), 0) || 1;
    rpDrift = active.map((sym, i) => {
      const normActual = activeWeights[i] / totalActive;
      return {
        symbol: sym,
        actualPct: round(normActual * 100, 2),
        riskParityPct: round(rpWeights[i] * 100, 2),
        driftPct: round((normActual - rpWeights[i]) * 100, 2),
        riskContributionPct: round(pRisk.riskContributions[i] * 100, 2),
      };
    }).sort((a, b) => Math.abs(b.driftPct) - Math.abs(a.driftPct));
  } catch { /* non-positive-definite edge case */ }
  let spyBeta = null;
  const spyMap = returnsByDate((priceSeries || {}).SPY);
  if (spyMap.size >= 20) {
    const pairIdx = dates.map((d, i) => (spyMap.has(d) ? i : -1)).filter((i) => i >= 0);
    if (pairIdx.length >= 20) {
      const pr = pairIdx.map((i) => portReturns[i]);
      const sr = pairIdx.map((i) => spyMap.get(dates[i]));
      const sVar = math.stats.covariance(sr, sr);
      if (sVar > 0) spyBeta = math.stats.covariance(pr, sr) / sVar;
    }
  }
  const shockBeta = spyBeta !== null ? spyBeta : gross / equity;
  const stressScenarios = [-5, -10, -20].map((shockPct) => {
    const estPct = shockPct * shockBeta;
    return {
      marketShockPct: shockPct,
      estimatedPortfolioPct: round(estPct, 2),
      estimatedDollarImpact: round((estPct / 100) * equity, 2),
    };
  });
  return {
    status: 'ok',
    alignedSessions: dates.length,
    window: { start: dates[0], end: dates[dates.length - 1] },
    equity: round(equity, 2),
    grossExposurePct: round((gross / equity) * 100, 2),
    annualVolatilityPct: round(pRisk.volatility * Math.sqrt(TRADING_DAYS) * 100, 2),
    spyBeta: round(spyBeta, 3),
    var: {
      historical95Pct: round(h95.valueAtRisk * 100, 2),
      historical95Usd: round(h95.valueAtRisk * equity, 2),
      cvar95Pct: round(h95.expectedShortfall * 100, 2),
      cvar95Usd: round(h95.expectedShortfall * equity, 2),
      historical99Pct: round(h99.valueAtRisk * 100, 2),
      cvar99Pct: round(h99.expectedShortfall * 100, 2),
      cornishFisher95Pct: tails.cornishFisher95,
      studentT95Pct: tails.studentT95,
    },
    tail: tails.tail,
    concentration: {
      hhi: round(hhi, 4),
      effectiveHoldings: hhi > 0 ? round(1 / hhi, 2) : 0,
      diversificationRatio: round(pRisk.diversificationRatio, 3),
      effectiveBets: round(pRisk.effectiveBets, 2),
      topHolding: { symbol: sortedByWeight[0].symbol, weightPct: round(sortedByWeight[0].weight * 100, 2) },
    },
    topCorrelatedPairs: topCorrelatedPairs(active, corr, 0.5, 5),
    riskParityDrift: rpDrift,
    stressScenarios,
    excludedSymbols: excluded,
  };
}

module.exports = { evaluateLivePortfolioRisk, returnsByDate, alignReturnSeries };
