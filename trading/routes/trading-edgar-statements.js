'use strict';

const { EDGAR_UA } = require('./trading-edgar-filings');

const DAY_MS = 86_400_000;
const round = (v, digits = 2) => (Number.isFinite(v) ? Number(v.toFixed(digits)) : null);

/** Canonical XBRL concept aliases grouped by statement line item and measurement kind (duration vs instant). */
const STATEMENT_CONCEPTS = Object.freeze([
  { key: 'revenue', statement: 'income', kind: 'duration', unitKind: 'currency', tags: [['us-gaap', 'Revenues'], ['us-gaap', 'RevenueFromContractWithCustomerExcludingAssessedTax'], ['us-gaap', 'RevenueFromContractWithCustomerIncludingAssessedTax'], ['us-gaap', 'SalesRevenueNet']] },
  { key: 'costOfRevenue', statement: 'income', kind: 'duration', unitKind: 'currency', tags: [['us-gaap', 'CostOfGoodsAndServicesSold'], ['us-gaap', 'CostOfRevenue'], ['us-gaap', 'CostOfGoodsSold']] },
  { key: 'grossProfit', statement: 'income', kind: 'duration', unitKind: 'currency', tags: [['us-gaap', 'GrossProfit']] },
  { key: 'operatingIncome', statement: 'income', kind: 'duration', unitKind: 'currency', tags: [['us-gaap', 'OperatingIncomeLoss']] },
  { key: 'netIncome', statement: 'income', kind: 'duration', unitKind: 'currency', tags: [['us-gaap', 'NetIncomeLoss'], ['us-gaap', 'ProfitLoss']] },
  { key: 'epsDiluted', statement: 'income', kind: 'duration', unitKind: 'perShare', tags: [['us-gaap', 'EarningsPerShareDiluted']] },
  { key: 'depreciationAmortization', statement: 'cashflow', kind: 'duration', unitKind: 'currency', tags: [['us-gaap', 'DepreciationDepletionAndAmortization'], ['us-gaap', 'DepreciationAndAmortization']] },
  { key: 'operatingCashFlow', statement: 'cashflow', kind: 'duration', unitKind: 'currency', tags: [['us-gaap', 'NetCashProvidedByUsedInOperatingActivities']] },
  { key: 'capex', statement: 'cashflow', kind: 'duration', unitKind: 'currency', tags: [['us-gaap', 'PaymentsToAcquirePropertyPlantAndEquipment'], ['us-gaap', 'PaymentsToAcquireProductiveAssets']] },
  { key: 'assets', statement: 'balance', kind: 'instant', unitKind: 'currency', tags: [['us-gaap', 'Assets']] },
  { key: 'currentAssets', statement: 'balance', kind: 'instant', unitKind: 'currency', tags: [['us-gaap', 'AssetsCurrent']] },
  { key: 'cash', statement: 'balance', kind: 'instant', unitKind: 'currency', tags: [['us-gaap', 'CashAndCashEquivalentsAtCarryingValue'], ['us-gaap', 'CashCashEquivalentsAndShortTermInvestments']] },
  { key: 'liabilities', statement: 'balance', kind: 'instant', unitKind: 'currency', tags: [['us-gaap', 'Liabilities']] },
  { key: 'currentLiabilities', statement: 'balance', kind: 'instant', unitKind: 'currency', tags: [['us-gaap', 'LiabilitiesCurrent']] },
  { key: 'longTermDebt', statement: 'balance', kind: 'instant', unitKind: 'currency', tags: [['us-gaap', 'LongTermDebtNoncurrent'], ['us-gaap', 'LongTermDebt']] },
  { key: 'equity', statement: 'balance', kind: 'instant', unitKind: 'currency', tags: [['us-gaap', 'StockholdersEquity'], ['us-gaap', 'StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest']] },
  { key: 'sharesDiluted', statement: 'balance', kind: 'duration', unitKind: 'shares', tags: [['us-gaap', 'WeightedAverageNumberOfDilutedSharesOutstanding'], ['us-gaap', 'CommonStockSharesOutstanding']] },
]);

/** Validate ISO YYYY-MM-DD and return UTC epoch ms or null. */
function parseDay(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const ms = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value ? ms : null;
}

/** Check whether a unit key matches currency, shares, or per-share expectations. */
function unitMatches(unit, unitKind) {
  if (unitKind === 'currency') return /^[A-Z]{3}$/.test(unit);
  if (unitKind === 'shares') return unit === 'shares';
  if (unitKind === 'perShare') return /^[A-Z]{3}\/shares$/.test(unit);
  return false;
}

/** Classify a single XBRL fact into annual ('annual') or quarterly ('quarterly') strictly under filed <= asOfDate. */
function classifyFact(row, kind, asOfMs) {
  if (!row || typeof row !== 'object') return null;
  const val = Number(row.val);
  const endMs = parseDay(row.end), filedMs = parseDay(row.filed);
  if (!Number.isFinite(val) || endMs === null || filedMs === null) return null;
  if (filedMs > asOfMs || endMs > asOfMs) return null; // Strict point-in-time gate: zero lookahead
  const form = String(row.form || '');
  const isAnnualForm = /^(10-K|20-F|40-F)(\/A)?$/.test(form);
  const isQuarterForm = /^10-Q(\/A)?$/.test(form);
  if (!isAnnualForm && !isQuarterForm) return null;
  if (kind === 'duration') {
    const startMs = parseDay(row.start);
    if (startMs === null || startMs >= endMs) return null;
    const span = (endMs - startMs) / DAY_MS;
    if (isAnnualForm && span >= 335 && span <= 395) return { cadence: 'annual', end: row.end, start: row.start, filed: row.filed, form, accn: row.accn || null, val };
    if (span >= 70 && span <= 115 && (isQuarterForm || (isAnnualForm && row.fp === 'Q4'))) return { cadence: 'quarterly', end: row.end, start: row.start, filed: row.filed, form, accn: row.accn || null, val };
    return null;
  }
  return { cadence: isAnnualForm ? 'annual' : 'quarterly', end: row.end, start: null, filed: row.filed, form, accn: row.accn || null, val };
}

/** Pick the latest filed observation per (cadence, end-date) across prioritized concept aliases. */
function extractMetricPeriods(factsRoot, spec, asOfMs) {
  const byCadence = { annual: new Map(), quarterly: new Map() };
  for (let p = 0; p < spec.tags.length; p += 1) {
    const [tax, tag] = spec.tags[p];
    const concept = factsRoot && factsRoot[tax] && factsRoot[tax][tag];
    if (!concept || !concept.units || typeof concept.units !== 'object') continue;
    for (const [unit, entries] of Object.entries(concept.units)) {
      if (!unitMatches(unit, spec.unitKind) || !Array.isArray(entries)) continue;
      for (const entry of entries) {
        const hit = classifyFact(entry, spec.kind, asOfMs);
        if (!hit) continue;
        const bucket = byCadence[hit.cadence];
        const prev = bucket.get(hit.end);
        // Prefer higher-priority tag, then latest filing date (restatement/amendment <= asOfDate).
        if (!prev || p < prev.priority || (p === prev.priority && hit.filed > prev.filed)) {
          bucket.set(hit.end, { ...hit, unit, tag: `${tax}:${tag}`, priority: p });
        }
      }
    }
  }
  return byCadence;
}

/** Merge extracted per-metric maps into sorted statement period rows (newest first). */
function assemblePeriods(metricMaps, cadence, limit = 8) {
  const dates = new Set();
  for (const map of Object.values(metricMaps)) {
    for (const endDate of map[cadence].keys()) dates.add(endDate);
  }
  return [...dates].sort((a, b) => b.localeCompare(a)).slice(0, limit).map((periodEnd) => {
    const income = {}, balance = {}, cashflow = {}, provenance = {};
    let filedLatest = null, currency = null;
    for (const spec of STATEMENT_CONCEPTS) {
      const obs = metricMaps[spec.key][cadence].get(periodEnd);
      const val = obs ? obs.val : null;
      if (spec.statement === 'income') income[spec.key] = val;
      else if (spec.statement === 'balance') balance[spec.key] = val;
      else cashflow[spec.key] = val;
      if (obs) {
        provenance[spec.key] = { tag: obs.tag, filed: obs.filed, form: obs.form, accession: obs.accn };
        if (!filedLatest || obs.filed > filedLatest) filedLatest = obs.filed;
        if (spec.unitKind === 'currency' && !currency) currency = obs.unit;
      }
    }
    if (income.grossProfit === null && income.revenue !== null && income.costOfRevenue !== null) {
      income.grossProfit = income.revenue - income.costOfRevenue;
    }
    cashflow.freeCashFlow = cashflow.operatingCashFlow !== null && cashflow.capex !== null
      ? cashflow.operatingCashFlow - Math.abs(cashflow.capex)
      : null;
    return { periodEnd, filedAsOf: filedLatest, currency: currency || 'USD', income, balance, cashflow, provenance };
  });
}

/** Compute deterministic quality and valuation ratios from the latest complete annual period. */
function computeQualityRatios(latestAnnual, priorAnnual, market = {}) {
  if (!latestAnnual) return null;
  const { income, balance, cashflow } = latestAnnual;
  const div = (n, d) => (Number.isFinite(n) && Number.isFinite(d) && d !== 0 ? n / d : null);
  const rev = income.revenue, gp = income.grossProfit, op = income.operatingIncome, ni = income.netIncome;
  const fcf = cashflow.freeCashFlow, eq = balance.equity, assets = balance.assets, debt = balance.longTermDebt;
  const cash = balance.cash || 0;
  const ebitda = op !== null && cashflow.depreciationAmortization !== null ? op + Math.abs(cashflow.depreciationAmortization) : null;
  const marketCap = Number.isFinite(market.marketCap) && market.marketCap > 0
    ? market.marketCap
    : (Number.isFinite(market.price) && market.price > 0 && Number.isFinite(balance.sharesDiluted) && balance.sharesDiluted > 0 ? market.price * balance.sharesDiluted : null);
  const ev = marketCap !== null ? marketCap + (debt || 0) - cash : null;
  const priorRev = priorAnnual && priorAnnual.income ? priorAnnual.income.revenue : null;
  return {
    periodEnd: latestAnnual.periodEnd,
    filedAsOf: latestAnnual.filedAsOf,
    revenueYoYPct: priorRev > 0 && rev !== null ? round(((rev / priorRev) - 1) * 100, 2) : null,
    grossMarginPct: round((div(gp, rev) ?? NaN) * 100, 2),
    operatingMarginPct: round((div(op, rev) ?? NaN) * 100, 2),
    netMarginPct: round((div(ni, rev) ?? NaN) * 100, 2),
    fcfMarginPct: round((div(fcf, rev) ?? NaN) * 100, 2),
    roePct: eq > 0 && ni !== null ? round((ni / eq) * 100, 2) : null,
    roaPct: assets > 0 && ni !== null ? round((ni / assets) * 100, 2) : null,
    currentRatio: round(div(balance.currentAssets, balance.currentLiabilities), 2),
    debtToEquity: eq > 0 && debt !== null ? round(debt / eq, 2) : null,
    marketCapUsd: marketCap !== null ? round(marketCap, 2) : null,
    peRatio: marketCap !== null && ni > 0 ? round(marketCap / ni, 2) : null,
    fcfYieldPct: marketCap !== null && fcf !== null ? round((fcf / marketCap) * 100, 2) : null,
    evToEbitda: ev !== null && ebitda > 0 ? round(ev / ebitda, 2) : null,
  };
}

/**
 * Extract point-in-time 3-statement financials (Annual & Quarterly) and ratios from SEC XBRL facts.
 * Every fact is strictly gated by filed <= asOfDate so historical backtests/research have zero lookahead.
 */
function extractStatementsFromFacts(companyFacts, options = {}) {
  const asOfDate = options.asOfDate || new Date().toISOString().slice(0, 10);
  const asOfMs = parseDay(asOfDate);
  if (asOfMs === null) throw new Error(`Invalid asOfDate: ${asOfDate}`);
  const factsRoot = (companyFacts && companyFacts.facts) || {};
  const metricMaps = {};
  for (const spec of STATEMENT_CONCEPTS) {
    metricMaps[spec.key] = extractMetricPeriods(factsRoot, spec, asOfMs);
  }
  const annual = assemblePeriods(metricMaps, 'annual', options.limit || 5);
  const quarterly = assemblePeriods(metricMaps, 'quarterly', options.limit || 8);
  return {
    symbol: options.symbol || null,
    cik: options.cik || (companyFacts && companyFacts.cik ? String(companyFacts.cik).padStart(10, '0') : null),
    entityName: (companyFacts && companyFacts.entityName) || null,
    asOfDate,
    pointInTimeGate: 'filed <= asOfDate',
    source: 'sec-edgar-xbrl',
    annual,
    quarterly,
    ratios: computeQualityRatios(annual[0] || null, annual[1] || null, { marketCap: options.marketCap, price: options.price }),
  };
}

const cache = new Map();
let nextSlot = 0;

/** Rate-limited (4 req/s) SEC companyfacts reader with bounded cache. */
async function readSecThreeStatements(cik, symbol, options = {}) {
  if (!/^\d{10}$/.test(cik)) throw new Error('Invalid 10-digit SEC CIK.');
  const asOfDate = options.asOfDate || new Date().toISOString().slice(0, 10);
  const hit = cache.get(cik);
  if (hit && Date.now() - hit.at < 3_600_000) {
    return extractStatementsFromFacts(hit.facts, { ...options, cik, symbol, asOfDate });
  }
  const wait = Math.max(Date.now(), nextSlot) - Date.now();
  nextSlot = Math.max(Date.now(), nextSlot) + 250;
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  const fetcher = options.fetch || globalThis.fetch;
  const res = await fetcher(`https://data.sec.gov/api/xbrl/companyfacts/CIK${cik}.json`, {
    headers: { 'User-Agent': EDGAR_UA, Accept: 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`SEC companyfacts unavailable (HTTP ${res.status}).`);
  const facts = await res.json();
  if (cache.size >= 16) cache.delete(cache.keys().next().value);
  cache.set(cik, { at: Date.now(), facts });
  return extractStatementsFromFacts(facts, { ...options, cik, symbol, asOfDate });
}

module.exports = {
  STATEMENT_CONCEPTS,
  extractStatementsFromFacts,
  computeQualityRatios,
  readSecThreeStatements,
};
