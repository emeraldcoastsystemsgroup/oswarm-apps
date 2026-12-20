'use strict';

const math = require('./math');

const round = (v, digits = 2) => (Number.isFinite(v) ? Number(v.toFixed(digits)) : null);

/** Extract numeric field from camelCase or snake_case order records. */
function num(row, ...keys) {
  for (const k of keys) {
    const v = Number(row && row[k]);
    if (Number.isFinite(v) && v > 0) return v;
  }
  return null;
}

/** Signed adverse slippage in basis points: positive means worse than arrival/limit reference. */
function orderSlippageBps(order) {
  const side = String(order.side || '').toLowerCase();
  const ref = num(order, 'arrivalPrice', 'arrival_price', 'referencePrice', 'reference_price', 'limitPrice', 'limit_price');
  const fill = num(order, 'averageFillPrice', 'average_fill_price', 'filledAvgPrice', 'filled_avg_price', 'fillPrice');
  if (!ref || !fill || (side !== 'buy' && side !== 'sell')) return null;
  const diff = side === 'buy' ? (fill - ref) / ref : (ref - fill) / ref;
  return diff * 10_000;
}

/**
 * Compute execution quality, implementation shortfall (bps), and live-vs-backtest cost drift.
 * @param {Array<object>} orders - Order rows (live tickets or paper orders).
 * @param {{assumedBacktestBps?:number}} [options] - Optional modeled one-way backtest cost (bps).
 */
function analyzeExecutionSlippage(orders, options = {}) {
  const rows = Array.isArray(orders) ? orders : [];
  const submitted = rows.length;
  const filled = rows.filter((o) => String(o.status || '').toLowerCase() === 'filled');
  const partial = rows.filter((o) => String(o.status || '').toLowerCase().includes('partial'));
  const rejected = rows.filter((o) => ['rejected', 'refused', 'failed'].includes(String(o.status || '').toLowerCase()));
  const measured = [];
  const bySymbol = new Map();
  let totalNotional = 0, weightedSum = 0;

  for (const order of filled) {
    const bps = orderSlippageBps(order);
    if (bps === null) continue;
    const qty = num(order, 'filledQty', 'filled_qty', 'qty', 'quantity') || 1;
    const fill = num(order, 'averageFillPrice', 'average_fill_price', 'filledAvgPrice', 'filled_avg_price', 'fillPrice') || 0;
    const notional = qty * fill;
    const sym = String(order.symbol || 'UNKNOWN').toUpperCase();
    measured.push({ symbol: sym, side: String(order.side || '').toLowerCase(), bps, notional });
    totalNotional += notional;
    weightedSum += bps * notional;
    if (!bySymbol.has(sym)) bySymbol.set(sym, { symbol: sym, orders: 0, notional: 0, weightedBps: 0 });
    const entry = bySymbol.get(sym);
    entry.orders += 1;
    entry.notional += notional;
    entry.weightedBps += bps * notional;
  }

  const bpsList = measured.map((m) => m.bps);
  const weightedAvgBps = totalNotional > 0 ? weightedSum / totalNotional : null;
  const medianBps = bpsList.length ? math.stats.quantile(bpsList, 0.5) : null;
  const p95Bps = bpsList.length >= 2 ? math.stats.quantile(bpsList, 0.95) : (bpsList[0] ?? null);
  const assumed = Number.isFinite(options.assumedBacktestBps) ? Number(options.assumedBacktestBps) : null;
  const costDriftBps = weightedAvgBps !== null && assumed !== null ? weightedAvgBps - assumed : null;

  return {
    submittedCount: submitted,
    filledCount: filled.length,
    partialCount: partial.length,
    rejectedCount: rejected.length,
    measuredSlippageCount: measured.length,
    fillRatePct: submitted > 0 ? round((filled.length / submitted) * 100, 2) : null,
    rejectRatePct: submitted > 0 ? round((rejected.length / submitted) * 100, 2) : null,
    weightedAvgSlippageBps: round(weightedAvgBps, 2),
    medianSlippageBps: round(medianBps, 2),
    p95SlippageBps: round(p95Bps, 2),
    assumedBacktestBps: assumed,
    costDriftBps: round(costDriftBps, 2),
    bySymbol: [...bySymbol.values()]
      .map((s) => ({ symbol: s.symbol, orders: s.orders, notionalUsd: round(s.notional, 2), avgSlippageBps: s.notional > 0 ? round(s.weightedBps / s.notional, 2) : null }))
      .sort((a, b) => Math.abs(b.avgSlippageBps || 0) - Math.abs(a.avgSlippageBps || 0)),
  };
}

module.exports = { analyzeExecutionSlippage, orderSlippageBps };
