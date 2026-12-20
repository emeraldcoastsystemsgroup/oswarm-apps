'use strict';

const math = require('./math');

const TRADING_DAYS = 252;
const round = (v, digits = 4) => (Number.isFinite(v) ? Number(v.toFixed(digits)) : null);

/** Convert a sorted equity curve [{ date, equity, benchmark? }] into aligned daily simple returns. */
function extractReturns(curve) {
  const valid = (Array.isArray(curve) ? curve : []).filter(
    (p) => p && typeof p.date === 'string' && Number.isFinite(p.equity) && p.equity > 0,
  );
  const dates = [], returns = [], benchReturns = [], equities = [];
  for (let i = 1; i < valid.length; i += 1) {
    const prev = valid[i - 1], cur = valid[i];
    dates.push(cur.date);
    equities.push(cur.equity);
    returns.push(cur.equity / prev.equity - 1);
    if (Number.isFinite(prev.benchmark) && prev.benchmark > 0 && Number.isFinite(cur.benchmark) && cur.benchmark > 0) {
      benchReturns.push(cur.benchmark / prev.benchmark - 1);
    }
  }
  return { valid, dates, returns, benchReturns: benchReturns.length === returns.length ? benchReturns : [], equities };
}

/** Build the underwater drawdown curve and top-5 drawdown episodes (peak -> trough -> recovery). */
function computeDrawdowns(valid) {
  let peak = valid[0].equity, peakDate = valid[0].date, trough = peak, troughDate = peakDate;
  let inDd = false, ddStartIdx = 0;
  const underwater = [], episodes = [];
  for (let i = 0; i < valid.length; i += 1) {
    const { date, equity } = valid[i];
    if (equity >= peak) {
      if (inDd && trough < peak) {
        episodes.push({
          peakDate, troughDate, recoveryDate: date,
          depthPct: round((trough / peak - 1) * 100, 2),
          durationSessions: i - ddStartIdx, recovered: true,
        });
      }
      peak = equity; peakDate = date; trough = equity; troughDate = date; inDd = false; ddStartIdx = i;
      underwater.push({ date, drawdownPct: 0 });
    } else {
      if (!inDd) { inDd = true; ddStartIdx = i - 1; }
      if (equity < trough) { trough = equity; troughDate = date; }
      underwater.push({ date, drawdownPct: round((equity / peak - 1) * 100, 2) });
    }
  }
  if (inDd && trough < peak) {
    episodes.push({
      peakDate, troughDate, recoveryDate: null,
      depthPct: round((trough / peak - 1) * 100, 2),
      durationSessions: valid.length - 1 - ddStartIdx, recovered: false,
    });
  }
  episodes.sort((a, b) => a.depthPct - b.depthPct);
  const sqSum = underwater.reduce((s, p) => s + (p.drawdownPct || 0) ** 2, 0);
  const ulcerIndex = Math.sqrt(sqSum / Math.max(1, underwater.length));
  const maxDrawdownPct = episodes.length ? episodes[0].depthPct : 0;
  return { underwater, topDrawdowns: episodes.slice(0, 5), maxDrawdownPct, ulcerIndex: round(ulcerIndex, 3) };
}

/** Compound daily returns into a year -> { month: pct, ytd: pct } heatmap structure. */
function computeMonthlyHeatmap(dates, returns) {
  const byYm = new Map();
  for (let i = 0; i < dates.length; i += 1) {
    const ym = dates[i].slice(0, 7);
    byYm.set(ym, (byYm.get(ym) ?? 1) * (1 + returns[i]));
  }
  const years = new Map();
  for (const [ym, factor] of byYm.entries()) {
    const [yr, mo] = ym.split('-');
    if (!years.has(yr)) years.set(yr, { year: yr, months: {}, ytdFactor: 1 });
    const row = years.get(yr);
    row.months[mo] = round((factor - 1) * 100, 2);
    row.ytdFactor *= factor;
  }
  return [...years.values()].sort((a, b) => a.year.localeCompare(b.year))
    .map(({ year, months, ytdFactor }) => ({ year, months, ytdPct: round((ytdFactor - 1) * 100, 2) }));
}

/** Rolling 63-session Sharpe, annualized volatility, and optional SPY beta. */
function computeRolling(dates, returns, benchReturns, dailyRf, window = 63) {
  if (returns.length < window) return [];
  const out = [];
  for (let i = window - 1; i < returns.length; i += 1) {
    const slice = returns.slice(i - window + 1, i + 1);
    const ex = slice.map((r) => r - dailyRf);
    const sd = math.stats.stdev(slice);
    const sharpe = sd > 0 ? (math.stats.mean(ex) / sd) * Math.sqrt(TRADING_DAYS) : null;
    let beta = null;
    if (benchReturns.length === returns.length) {
      const bSlice = benchReturns.slice(i - window + 1, i + 1);
      const bVar = math.stats.covariance(bSlice, bSlice);
      if (bVar > 0) beta = math.stats.covariance(slice, bSlice) / bVar;
    }
    out.push({
      date: dates[i],
      sharpe: round(sharpe, 3),
      volatilityPct: round(sd * Math.sqrt(TRADING_DAYS) * 100, 2),
      beta: round(beta, 3),
    });
  }
  return out;
}

/** Compute benchmark-relative alpha, beta, and information ratio when aligned benchmark returns exist. */
function computeBenchmarkStats(returns, benchReturns, dailyRf) {
  if (benchReturns.length !== returns.length || returns.length < 5) {
    return { beta: null, alphaAnnualPct: null, informationRatio: null, correlation: null };
  }
  const bVar = math.stats.covariance(benchReturns, benchReturns);
  const beta = bVar > 0 ? math.stats.covariance(returns, benchReturns) / bVar : null;
  const meanR = math.stats.mean(returns), meanB = math.stats.mean(benchReturns);
  const alphaDaily = beta !== null ? (meanR - dailyRf) - beta * (meanB - dailyRf) : null;
  const active = returns.map((r, i) => r - benchReturns[i]);
  const te = math.stats.stdev(active);
  const informationRatio = te > 0 ? (math.stats.mean(active) / te) * Math.sqrt(TRADING_DAYS) : null;
  const corr = bVar > 0 && math.stats.stdev(returns) > 0 ? math.stats.correlation(returns, benchReturns) : null;
  return {
    beta: round(beta, 3),
    alphaAnnualPct: alphaDaily !== null ? round(alphaDaily * TRADING_DAYS * 100, 2) : null,
    informationRatio: round(informationRatio, 3),
    correlation: round(corr, 3),
  };
}

/**
 * Compute a QuantStats-grade deterministic tearsheet over a price-backed equity curve.
 * @param {Array<{date:string, equity:number, benchmark?:number}>} curve - Daily equity series.
 * @param {{riskFreeAnnual?:number, riskFreeSource?:string}} [options] - Annual risk-free fraction (e.g. 0.043).
 */
function buildTearsheet(curve, options = {}) {
  const { valid, dates, returns, benchReturns } = extractReturns(curve);
  if (valid.length < 5 || returns.length < 4) {
    return { available: false, reason: 'At least 5 daily equity observations are required for a tearsheet.', sessions: valid.length };
  }
  const rfAnnual = Number.isFinite(options.riskFreeAnnual) ? options.riskFreeAnnual : 0;
  const rfSource = options.riskFreeSource || (rfAnnual === 0 ? 'zero-fallback (risk-free rate unavailable)' : 'cached-13w-treasury');
  const dailyRf = rfAnnual / TRADING_DAYS;
  const firstEq = valid[0].equity, lastEq = valid[valid.length - 1].equity;
  const totalReturn = lastEq / firstEq - 1;
  const years = returns.length / TRADING_DAYS;
  const cagr = years > 0 && lastEq > 0 ? Math.pow(lastEq / firstEq, 1 / years) - 1 : 0;
  const meanDaily = math.stats.mean(returns);
  const volDaily = math.stats.stdev(returns);
  const excessDaily = returns.map((r) => r - dailyRf);
  const sharpe = volDaily > 0 ? (math.stats.mean(excessDaily) / volDaily) * Math.sqrt(TRADING_DAYS) : null;
  const downsideSq = returns.reduce((s, r) => s + Math.min(0, r - dailyRf) ** 2, 0) / returns.length;
  const downsideDev = Math.sqrt(downsideSq);
  const sortino = downsideDev > 0 ? (math.stats.mean(excessDaily) / downsideDev) * Math.sqrt(TRADING_DAYS) : null;
  const wins = returns.filter((r) => r > 0), losses = returns.filter((r) => r < 0);
  const grossGain = wins.reduce((s, r) => s + r, 0), grossLoss = Math.abs(losses.reduce((s, r) => s + r, 0));
  const excessGain = excessDaily.filter((r) => r > 0).reduce((s, r) => s + r, 0);
  const excessLoss = Math.abs(excessDaily.filter((r) => r < 0).reduce((s, r) => s + r, 0));
  const omega = excessLoss > 0 ? excessGain / excessLoss : null;
  const profitFactor = grossLoss > 0 ? grossGain / grossLoss : null;
  const avgWin = wins.length ? grossGain / wins.length : 0;
  const avgLoss = losses.length ? grossLoss / losses.length : 0;
  const payoffRatio = avgLoss > 0 ? avgWin / avgLoss : null;
  const dd = computeDrawdowns(valid);
  const calmar = dd.maxDrawdownPct < 0 ? (cagr * 100) / Math.abs(dd.maxDrawdownPct) : null;
  const bench = computeBenchmarkStats(returns, benchReturns, dailyRf);
  const var95 = returns.length >= 20 ? math.risk.historicalVaR(returns, { confidence: 0.95 }) : null;
  return {
    available: true,
    sessions: valid.length,
    window: { start: valid[0].date, end: valid[valid.length - 1].date },
    riskFreeAnnualPct: round(rfAnnual * 100, 3),
    riskFreeSource: rfSource,
    metrics: {
      totalReturnPct: round(totalReturn * 100, 2),
      cagrPct: round(cagr * 100, 2),
      annualVolatilityPct: round(volDaily * Math.sqrt(TRADING_DAYS) * 100, 2),
      sharpe: round(sharpe, 3),
      sortino: round(sortino, 3),
      calmar: round(calmar, 3),
      omega: round(omega, 3),
      profitFactor: round(profitFactor, 3),
      payoffRatio: round(payoffRatio, 3),
      winRatePct: round((wins.length / returns.length) * 100, 2),
      bestDayPct: round(Math.max(...returns) * 100, 2),
      worstDayPct: round(Math.min(...returns) * 100, 2),
      maxDrawdownPct: dd.maxDrawdownPct,
      ulcerIndex: dd.ulcerIndex,
      dailyVaR95Pct: var95 ? round(var95.valueAtRisk * 100, 2) : null,
      dailyCVaR95Pct: var95 ? round(var95.expectedShortfall * 100, 2) : null,
      meanDailyReturnPct: round(meanDaily * 100, 4),
      ...bench,
    },
    topDrawdowns: dd.topDrawdowns,
    monthlyReturns: computeMonthlyHeatmap(dates, returns),
    underwater: dd.underwater,
    rolling63d: computeRolling(dates, returns, benchReturns, dailyRf, 63),
  };
}

module.exports = { buildTearsheet, computeDrawdowns, computeMonthlyHeatmap };
