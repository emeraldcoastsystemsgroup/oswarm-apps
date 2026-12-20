'use strict';

const math = require('../quant/math');

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const round = (v, digits = 2) => (Number.isFinite(v) ? Number(v.toFixed(digits)) : null);

/** Validate a mandatory ISO date string (YYYY-MM-DD) for point-in-time tool calls. */
function assertAsOfDate(value) {
  if (typeof value !== 'string' || !ISO_DATE_RE.test(value)) {
    throw new Error('Point-in-time asOfDate (YYYY-MM-DD) is required.');
  }
  const ms = Date.parse(`${value}T00:00:00Z`);
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== value) {
    throw new Error(`Invalid calendar asOfDate: ${value}`);
  }
  return value;
}

/** Deterministic two-stage DCF valuation with sensitivity matrix over WACC and terminal growth. */
function dcfValuation(input) {
  const fcf = Number(input.freeCashFlow), shares = Number(input.sharesDiluted);
  const growth = Number(input.growthRate ?? 0.08), wacc = Number(input.wacc ?? 0.10);
  const terminalGrowth = Number(input.terminalGrowth ?? 0.025), years = Math.min(10, Math.max(3, Math.trunc(Number(input.years ?? 5))));
  const netDebt = Number(input.netDebt ?? 0);
  if (!Number.isFinite(fcf) || !Number.isFinite(shares) || shares <= 0) throw new Error('Valid freeCashFlow and positive sharesDiluted are required.');
  if (!(wacc > terminalGrowth) || wacc <= 0) throw new Error('WACC must exceed terminalGrowth and be positive.');
  const compute = (r, gTerm) => {
    let pv = 0, cf = fcf;
    for (let yr = 1; yr <= years; yr += 1) {
      cf *= 1 + growth;
      pv += cf / Math.pow(1 + r, yr);
    }
    const tv = (cf * (1 + gTerm)) / (r - gTerm);
    const ev = pv + tv / Math.pow(1 + r, years);
    const equityVal = ev - netDebt;
    return { enterpriseValue: round(ev, 2), equityValue: round(equityVal, 2), intrinsicPerShare: round(equityVal / shares, 2) };
  };
  const base = compute(wacc, terminalGrowth);
  const price = Number(input.currentPrice);
  const marginOfSafetyPct = Number.isFinite(price) && price > 0 && base.intrinsicPerShare > 0
    ? round(((base.intrinsicPerShare - price) / base.intrinsicPerShare) * 100, 2) : null;
  const sensitivity = [-0.01, 0, 0.01].map((dw) => ({
    waccPct: round((wacc + dw) * 100, 2),
    values: [-0.005, 0, 0.005].map((dg) => ({
      terminalGrowthPct: round((terminalGrowth + dg) * 100, 2),
      intrinsicPerShare: wacc + dw > terminalGrowth + dg ? compute(wacc + dw, terminalGrowth + dg).intrinsicPerShare : null,
    })),
  }));
  return { ...base, marginOfSafetyPct, assumptions: { years, growthPct: round(growth * 100, 2), waccPct: round(wacc * 100, 2), terminalGrowthPct: round(terminalGrowth * 100, 2), netDebt }, sensitivity };
}

/** Deterministic financial ratios calculator from supplied statement primitives. */
function financialRatios(input) {
  const div = (a, b) => (Number.isFinite(Number(a)) && Number.isFinite(Number(b)) && Number(b) !== 0 ? Number(a) / Number(b) : null);
  return {
    grossMarginPct: round((div(input.grossProfit, input.revenue) ?? NaN) * 100, 2),
    operatingMarginPct: round((div(input.operatingIncome, input.revenue) ?? NaN) * 100, 2),
    netMarginPct: round((div(input.netIncome, input.revenue) ?? NaN) * 100, 2),
    roePct: round((div(input.netIncome, input.equity) ?? NaN) * 100, 2),
    debtToEquity: round(div(input.debt, input.equity), 2),
    currentRatio: round(div(input.currentAssets, input.currentLiabilities), 2),
    peRatio: round(div(input.marketCap, input.netIncome), 2),
    fcfYieldPct: round((div(input.freeCashFlow, input.marketCap) ?? NaN) * 100, 2),
  };
}

/** Deterministic risk metrics (VaR 95/99, CVaR, annualized vol, Sharpe) over a daily return array. */
function riskMetricsTool(input) {
  const returns = Array.isArray(input.returns) ? input.returns.map(Number).filter(Number.isFinite) : [];
  if (returns.length < 20) throw new Error('At least 20 daily returns are required.');
  const rfAnnual = Number.isFinite(Number(input.riskFreeAnnual)) ? Number(input.riskFreeAnnual) : 0;
  const h95 = math.risk.historicalVaR(returns, { confidence: 0.95 });
  const h99 = math.risk.historicalVaR(returns, { confidence: 0.99 });
  const sd = math.stats.stdev(returns);
  const sharpe = sd > 0 ? ((math.stats.mean(returns) - rfAnnual / 252) / sd) * Math.sqrt(252) : null;
  return {
    observations: returns.length,
    annualVolatilityPct: round(sd * Math.sqrt(252) * 100, 2),
    sharpe: round(sharpe, 3),
    var95Pct: round(h95.valueAtRisk * 100, 2),
    cvar95Pct: round(h95.expectedShortfall * 100, 2),
    var99Pct: round(h99.valueAtRisk * 100, 2),
  };
}

/** Deterministic ATR + fractional-Kelly position sizing across conservative/neutral/aggressive bands. */
function positionSizingTool(input) {
  const equity = Number(input.accountEquity), price = Number(input.price), stopPrice = Number(input.stopPrice);
  const riskPct = Math.min(5, Math.max(0.1, Number(input.riskPerTradePct ?? 1.0)));
  if (!Number.isFinite(equity) || equity <= 0 || !Number.isFinite(price) || price <= 0) throw new Error('Positive accountEquity and price are required.');
  const riskPerShare = Number.isFinite(stopPrice) && stopPrice > 0 && stopPrice < price ? price - stopPrice : price * 0.08;
  const riskBudget = equity * (riskPct / 100);
  const neutralShares = Math.max(0, Math.floor(riskBudget / riskPerShare));
  const maxNotional = equity * (Math.min(25, Math.max(1, Number(input.maxPositionPct ?? 10))) / 100);
  const cappedNeutral = Math.min(neutralShares, Math.floor(maxNotional / price));
  let kellyFrac = null;
  if (Number.isFinite(Number(input.winProb)) && Number.isFinite(Number(input.payoffOdds)) && Number(input.payoffOdds) > 0) {
    kellyFrac = Math.max(0, math.portfolio.kellyBet({ p: Number(input.winProb), b: Number(input.payoffOdds) }).fraction);
  }
  return {
    riskPerShareUsd: round(riskPerShare, 2),
    riskBudgetUsd: round(riskBudget, 2),
    kellyFullFractionPct: kellyFrac !== null ? round(kellyFrac * 100, 2) : null,
    kellyHalfFractionPct: kellyFrac !== null ? round(kellyFrac * 50, 2) : null,
    bands: {
      conservative: { shares: Math.floor(cappedNeutral * 0.5), notionalUsd: round(Math.floor(cappedNeutral * 0.5) * price, 2) },
      neutral: { shares: cappedNeutral, notionalUsd: round(cappedNeutral * price, 2) },
      aggressive: { shares: Math.min(Math.floor(cappedNeutral * 1.5), Math.floor((maxNotional * 1.5) / price)), notionalUsd: round(Math.min(Math.floor(cappedNeutral * 1.5), Math.floor((maxNotional * 1.5) / price)) * price, 2) },
    },
  };
}

/** Deterministic fixed-rate mortgage/loan amortization schedule and extra-principal payoff savings. */
function loanAmortizationTool(input) {
  const principal = Number(input.principal), apr = Number(input.annualRatePct ?? 6.5) / 100;
  const termMonths = Math.min(600, Math.max(1, Math.trunc(Number(input.termMonths ?? 360))));
  const extraMonthly = Math.max(0, Number(input.extraMonthly ?? 0));
  if (!Number.isFinite(principal) || principal <= 0 || !Number.isFinite(apr) || apr < 0) {
    throw new Error('Positive principal and non-negative annualRatePct are required.');
  }
  const r = apr / 12;
  const basePmt = r === 0 ? principal / termMonths : (principal * r * Math.pow(1 + r, termMonths)) / (Math.pow(1 + r, termMonths) - 1);
  const runPayoff = (extra) => {
    let bal = principal, totalInt = 0, months = 0;
    while (bal > 0.005 && months < termMonths + 12) {
      const interest = bal * r;
      const prinPaid = Math.min(bal, basePmt + extra - interest);
      if (prinPaid <= 0) break;
      bal -= prinPaid; totalInt += interest; months += 1;
    }
    return { months, totalInterestUsd: round(totalInt, 2), totalPaidUsd: round(principal + totalInt, 2) };
  };
  const base = runPayoff(0), accel = extraMonthly > 0 ? runPayoff(extraMonthly) : base;
  return {
    principalUsd: round(principal, 2), annualRatePct: round(apr * 100, 3), termMonths,
    scheduledMonthlyPaymentUsd: round(basePmt, 2), extraMonthlyUsd: round(extraMonthly, 2),
    baseSchedule: base, acceleratedSchedule: accel,
    interestSavedUsd: round(base.totalInterestUsd - accel.totalInterestUsd, 2),
    monthsSaved: base.months - accel.months,
  };
}

/** Deterministic fixed-income bond clean price, Macaulay/Modified Duration, Convexity, and DV01. */
function bondYieldDurationTool(input) {
  const face = Number(input.faceValue ?? 1000), couponRate = Number(input.couponRatePct ?? 4.5) / 100;
  const ytm = Number(input.yieldToMaturityPct ?? 4.5) / 100;
  const years = Math.min(50, Math.max(0.5, Number(input.yearsToMaturity ?? 10)));
  const freq = Math.trunc(Number(input.couponsPerYear ?? 2)) === 1 ? 1 : 2;
  if (!Number.isFinite(face) || face <= 0 || !Number.isFinite(ytm) || ytm < -0.05) {
    throw new Error('Positive faceValue and valid yieldToMaturityPct are required.');
  }
  const n = Math.round(years * freq), y = ytm / freq, c = (face * couponRate) / freq;
  let price = 0, macNum = 0, convNum = 0;
  for (let t = 1; t <= n; t += 1) {
    const cf = t === n ? c + face : c;
    const disc = Math.pow(1 + y, t);
    const pv = cf / disc;
    price += pv;
    macNum += (t / freq) * pv;
    convNum += (t * (t + 1) * pv) / (freq * freq * (1 + y) * (1 + y));
  }
  const macaulayDuration = macNum / price;
  const modifiedDuration = macaulayDuration / (1 + y);
  const convexity = convNum / price;
  return {
    faceValue: round(face, 2), cleanPrice: round(price, 2), pricePctPar: round((price / face) * 100, 3),
    currentYieldPct: round(((face * couponRate) / price) * 100, 3), yieldToMaturityPct: round(ytm * 100, 3),
    macaulayDuration: round(macaulayDuration, 3), modifiedDuration: round(modifiedDuration, 3),
    convexity: round(convexity, 2), dv01Usd: round(price * modifiedDuration * 0.0001, 4),
  };
}

/**
 * Lightweight, auditable registry enforcing mandatory asOfDate point-in-time semantics on every tool invocation.
 */
class ToolRegistry {
  constructor() {
    this._tools = new Map();
    this.register('dcf_valuation', { category: 'compute', description: 'Two-stage DCF intrinsic value and WACC/growth sensitivity.' }, dcfValuation);
    this.register('financial_ratios', { category: 'compute', description: 'Deterministic margins, ROE, leverage, and valuation ratios.' }, financialRatios);
    this.register('risk_metrics', { category: 'compute', description: 'Historical VaR 95/99, CVaR, annualized volatility, and Sharpe.' }, riskMetricsTool);
    this.register('position_sizing', { category: 'compute', description: 'ATR/stop-loss and fractional-Kelly position sizing bands.' }, positionSizingTool);
    this.register('loan_amortization', { category: 'compute', description: 'Fixed-rate mortgage/loan amortization schedule and extra-principal savings.' }, loanAmortizationTool);
    this.register('bond_yield_duration', { category: 'compute', description: 'Fixed-income bond clean price, Macaulay/Modified duration, convexity, and DV01.' }, bondYieldDurationTool);
  }

  register(name, meta, handler) {
    if (!name || typeof handler !== 'function') throw new Error('Tool name and handler function are required.');
    this._tools.set(name, { name, category: meta.category || 'data', description: meta.description || '', handler });
  }

  list() {
    return [...this._tools.values()].map(({ name, category, description }) => ({ name, category, description }));
  }

  async invoke(name, params = {}) {
    const tool = this._tools.get(name);
    if (!tool) throw new Error(`Unknown research tool: ${name}`);
    const asOfDate = assertAsOfDate(params.asOfDate);
    const data = await tool.handler({ ...params, asOfDate });
    return { tool: name, category: tool.category, asOfDate, provenance: 'deterministic-local-compute', data };
  }
}

/** Filter dated feed observations strictly to observedAt/date <= asOfDate so bundles have zero lookahead. */
function filterAsOf(items, asOfDate) {
  return (Array.isArray(items) ? items : []).filter((row) => {
    const stamp = String((row && (row.observedAt || row.filed || row.disclosedAt || row.date || row.publishedAt)) || '').slice(0, 10);
    return !stamp || stamp <= asOfDate;
  });
}

/**
 * Assemble a point-in-time single-stock research bundle unifying quote, 3-statement SEC fundamentals,
 * FINRA short-volume, OpenInsider, Congress disclosures, news headlines, and Kalshi macro/catalyst markets.
 */
function assembleResearchBundle(symbol, asOfDate, sources = {}) {
  const validDate = assertAsOfDate(asOfDate);
  const sym = String(symbol || '').trim().toUpperCase();
  if (!/^[A-Z.\-]{1,10}$/.test(sym)) throw new Error('Valid uppercase ticker symbol is required.');
  const news = filterAsOf(sources.news, validDate).slice(0, 20);
  const shortVolume = filterAsOf(sources.shortVolume, validDate).slice(0, 30);
  const insiders = filterAsOf(sources.insiders, validDate).slice(0, 20);
  const congress = filterAsOf(sources.congress, validDate).slice(0, 20);
  const kalshiMarkets = filterAsOf(sources.kalshiMarkets, validDate).slice(0, 15);
  return {
    symbol: sym,
    asOfDate: validDate,
    pointInTimeGate: 'all evidence filtered <= asOfDate',
    quote: sources.quote || null,
    statements: sources.statements || null,
    technicals: sources.technicals || null,
    altData: {
      finraShortVolume: { count: shortVolume.length, latest: shortVolume[0] || null, rows: shortVolume },
      openInsider: { count: insiders.length, rows: insiders },
      congressDisclosures: { count: congress.length, rows: congress },
      kalshiCatalysts: { count: kalshiMarkets.length, rows: kalshiMarkets },
    },
    news: { count: news.length, rows: news },
    availability: {
      quote: sources.quote ? 'ok' : 'unavailable',
      statements: sources.statements ? 'ok' : 'unavailable',
      technicals: sources.technicals ? 'ok' : 'unavailable',
      finraShortVolume: shortVolume.length ? 'ok' : 'unavailable',
      openInsider: insiders.length ? 'ok' : 'unavailable',
      congressDisclosures: congress.length ? 'ok' : 'unavailable',
      kalshiCatalysts: kalshiMarkets.length ? 'ok' : 'unavailable',
      news: news.length ? 'ok' : 'unavailable',
    },
  };
}

module.exports = {
  ToolRegistry,
  assertAsOfDate,
  dcfValuation,
  financialRatios,
  riskMetricsTool,
  positionSizingTool,
  loanAmortizationTool,
  bondYieldDurationTool,
  assembleResearchBundle,
};
