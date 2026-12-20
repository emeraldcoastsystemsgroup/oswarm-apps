'use strict';

const crypto = require('node:crypto');
const { positionSizingTool } = require('./tools-registry');

const round = (v, d = 2) => (Number.isFinite(v) ? Number(v.toFixed(d)) : null);

/** Score Fundamentals lens strictly from SEC XBRL quality & valuation ratios. */
function fundamentalsLens(bundle) {
  const ratios = bundle.statements && bundle.statements.ratios;
  if (!ratios) return { lens: 'fundamentals', status: 'unavailable', score: 0, bull: [], bear: [], citations: [] };
  const bull = [], bear = [], citations = [`sec-edgar-xbrl period ${ratios.periodEnd} (filed ${ratios.filedAsOf})`];
  let score = 0;
  if (ratios.revenueYoYPct !== null) {
    if (ratios.revenueYoYPct >= 10) { score += 1; bull.push(`Revenue grew ${ratios.revenueYoYPct}% YoY (${ratios.periodEnd}).`); }
    else if (ratios.revenueYoYPct < 0) { score -= 1; bear.push(`Revenue contracted ${ratios.revenueYoYPct}% YoY (${ratios.periodEnd}).`); }
  }
  if (ratios.netMarginPct !== null) {
    if (ratios.netMarginPct >= 15) { score += 1; bull.push(`High net profit margin of ${ratios.netMarginPct}%.`); }
    else if (ratios.netMarginPct < 0) { score -= 1; bear.push(`Unprofitable net margin (${ratios.netMarginPct}%).`); }
  }
  if (ratios.debtToEquity !== null) {
    if (ratios.debtToEquity <= 0.6) { score += 0.5; bull.push(`Conservative balance sheet leverage (D/E ${ratios.debtToEquity}x).`); }
    else if (ratios.debtToEquity > 2.0) { score -= 1; bear.push(`Elevated debt-to-equity ratio (${ratios.debtToEquity}x).`); }
  }
  if (ratios.fcfYieldPct !== null && ratios.fcfYieldPct >= 4) { score += 0.5; bull.push(`Strong free cash flow yield (${ratios.fcfYieldPct}%).`); }
  if (ratios.peRatio !== null && ratios.peRatio > 45) { score -= 0.5; bear.push(`Rich earnings multiple (P/E ${ratios.peRatio}x).`); }
  return { lens: 'fundamentals', status: 'ok', score: round(score, 2), bull, bear, citations };
}

/** Score Technical & Quantitative lens from momentum, trend, and volatility indicators. */
function technicalLens(bundle) {
  const tech = bundle.technicals;
  if (!tech) return { lens: 'technical', status: 'unavailable', score: 0, bull: [], bear: [], citations: [] };
  const bull = [], bear = [], citations = [`daily-price-series asOf ${bundle.asOfDate}`];
  let score = 0;
  if (Number.isFinite(tech.price) && Number.isFinite(tech.sma50) && Number.isFinite(tech.sma200)) {
    if (tech.price > tech.sma50 && tech.sma50 > tech.sma200) { score += 1; bull.push(`Price (${tech.price}) trades above 50d (${tech.sma50}) and 200d (${tech.sma200}) SMAs.`); }
    else if (tech.price < tech.sma200) { score -= 1; bear.push(`Price (${tech.price}) sits below its 200-day moving average (${tech.sma200}).`); }
  }
  if (Number.isFinite(tech.rsi14)) {
    if (tech.rsi14 > 75) { score -= 0.5; bear.push(`Short-term overbought momentum (RSI-14 ${tech.rsi14}).`); }
    else if (tech.rsi14 < 30) { score += 0.5; bull.push(`Oversold mean-reversion zone (RSI-14 ${tech.rsi14}).`); }
  }
  if (Number.isFinite(tech.annualVolPct) && tech.annualVolPct > 50) {
    score -= 0.5; bear.push(`Elevated annualized volatility (${tech.annualVolPct}%).`);
  }
  return { lens: 'technical', status: 'ok', score: round(score, 2), bull, bear, citations };
}

/** Score Sentiment & Alternative Data lens (OpenInsider, Congress disclosures, FINRA short-volume, News). */
function sentimentLens(bundle) {
  const alt = bundle.altData || {};
  const insiders = (alt.openInsider && alt.openInsider.rows) || [];
  const congress = (alt.congressDisclosures && alt.congressDisclosures.rows) || [];
  const shortRow = alt.finraShortVolume && alt.finraShortVolume.latest;
  const newsCount = (bundle.news && bundle.news.count) || 0;
  if (!insiders.length && !congress.length && !shortRow && !newsCount) {
    return { lens: 'sentiment_catalysts', status: 'unavailable', score: 0, bull: [], bear: [], citations: [] };
  }
  const bull = [], bear = [], citations = [];
  let score = 0;
  const insiderBuys = insiders.filter((r) => /buy|purchase/i.test(String(r.side || r.type || ''))).length;
  const insiderSells = insiders.filter((r) => /sell|sale/i.test(String(r.side || r.type || ''))).length;
  if (insiderBuys > insiderSells && insiderBuys > 0) { score += 1; bull.push(`${insiderBuys} OpenInsider purchase(s) vs ${insiderSells} sale(s).`); citations.push('world:openinsider'); }
  else if (insiderSells > insiderBuys + 2) { score -= 0.5; bear.push(`Net insider selling (${insiderSells} sales vs ${insiderBuys} buys).`); citations.push('world:openinsider'); }
  const congBuys = congress.filter((r) => /buy|purchase/i.test(String(r.side || r.type || ''))).length;
  if (congBuys > 0) { score += 0.5; bull.push(`${congBuys} recent Congressional buy disclosure(s) through ${bundle.asOfDate}.`); citations.push('world:quiver-congress'); }
  if (shortRow && Number.isFinite(shortRow.shortRatioPct)) {
    citations.push(`world:finra-short-volume (${shortRow.date || bundle.asOfDate})`);
    if (shortRow.shortRatioPct >= 55) { score -= 0.5; bear.push(`Elevated FINRA daily short volume ratio (${shortRow.shortRatioPct}%).`); }
    else if (shortRow.shortRatioPct <= 35) { score += 0.5; bull.push(`Low FINRA short volume ratio (${shortRow.shortRatioPct}%).`); }
  }
  if (newsCount > 0) citations.push(`news-archive (${newsCount} headlines <= ${bundle.asOfDate})`);
  return { lens: 'sentiment_catalysts', status: 'ok', score: round(score, 2), bull, bear, citations };
}

/** Score Macro & Event-Market lens (Kalshi event probabilities). */
function macroLens(bundle) {
  const markets = (bundle.altData && bundle.altData.kalshiCatalysts && bundle.altData.kalshiCatalysts.rows) || [];
  if (!markets.length) return { lens: 'macro_events', status: 'unavailable', score: 0, bull: [], bear: [], citations: [] };
  const bull = [], bear = [], citations = markets.map((m) => `kalshi:${m.ticker || m.title}`);
  for (const m of markets.slice(0, 3)) {
    const prob = Number.isFinite(m.yesProbPct) ? `${round(m.yesProbPct, 1)}%` : 'unpriced';
    if (m.direction === 'tail-risk' || /recession|hike|default|tariff/i.test(String(m.title || ''))) {
      bear.push(`Macro event risk: ${m.title} (${prob} implied).`);
    } else {
      bull.push(`Catalyst market: ${m.title} (${prob} implied).`);
    }
  }
  return { lens: 'macro_events', status: 'ok', score: 0, bull, bear, citations };
}

/** Synthesize Risk lens and Conservative/Neutral/Aggressive sizing bands. */
function riskLens(bundle, options) {
  const price = Number((bundle.quote && bundle.quote.price) || (bundle.technicals && bundle.technicals.price));
  const equity = Number(options.accountEquity || 0);
  const bear = [], bull = [], citations = [];
  let sizing = null;
  if (equity > 0 && Number.isFinite(price) && price > 0) {
    const stopPrice = Number.isFinite(bundle.technicals && bundle.technicals.atr14)
      ? Math.max(0.01, price - 2 * bundle.technicals.atr14)
      : price * 0.92;
    sizing = positionSizingTool({ accountEquity: equity, price, stopPrice, riskPerTradePct: options.riskPerTradePct || 1.0, maxPositionPct: options.maxPositionPct || 10 });
    citations.push(`position_sizing (equity $${round(equity, 2)}, stop $${round(stopPrice, 2)})`);
    bull.push(`Defined stop-risk sizing: neutral ${sizing.bands.neutral.shares} shares ($${sizing.bands.neutral.notionalUsd}).`);
  } else {
    bear.push('Account equity or live quote unavailable; sizing deferred until measured equity is verified.');
  }
  const missing = Object.entries(bundle.availability || {}).filter(([, st]) => st !== 'ok').map(([k]) => k);
  if (missing.length >= 4) bear.push(`Data coverage gap: ${missing.join(', ')} unavailable as of ${bundle.asOfDate}.`);
  return { lens: 'risk', status: 'ok', score: 0, bull, bear, citations, sizing };
}

/** Derive 4 distinct investor persona votes (Value, Quality, Momentum, Macro/Risk) with explicit dissent tracking. */
function buildInvestorPersonas(bundle, lenses) {
  const byLens = Object.fromEntries(lenses.map((l) => [l.lens, l]));
  const ratios = (bundle.statements && bundle.statements.ratios) || {};
  const voteOf = (s) => (s >= 0.5 ? 'BUY_THESIS' : s <= -0.5 ? 'AVOID_THESIS' : 'HOLD_WATCH');
  const valScore = (ratios.fcfYieldPct >= 4 ? 1 : 0) - (ratios.peRatio > 40 ? 1 : 0) + (ratios.debtToEquity <= 0.6 ? 0.5 : ratios.debtToEquity > 2 ? -1 : 0);
  const qualScore = (ratios.netMarginPct >= 15 ? 1 : ratios.netMarginPct < 0 ? -1 : 0) + (ratios.revenueYoYPct >= 10 ? 1 : ratios.revenueYoYPct < 0 ? -1 : 0);
  const momScore = (byLens.technical && byLens.technical.score) || 0;
  const macroScore = ((byLens.sentiment_catalysts && byLens.sentiment_catalysts.score) || 0) - ((byLens.macro_events && byLens.macro_events.bear.length) || 0) * 0.5;
  return [
    { persona: 'Value Discipline', vote: voteOf(valScore), score: round(valScore, 2), focus: 'FCF yield, P/E discipline, balance-sheet leverage' },
    { persona: 'Quality Compounder', vote: voteOf(qualScore), score: round(qualScore, 2), focus: 'Durable net margins and YoY revenue compounding' },
    { persona: 'Momentum & Trend', vote: voteOf(momScore), score: round(momScore, 2), focus: '50d/200d trend structure, RSI-14, realized volatility' },
    { persona: 'Macro & Tail-Risk', vote: voteOf(macroScore), score: round(macroScore, 2), focus: 'Smart-money flow, FINRA short ratio, macro catalysts' },
  ];
}

/**
 * Run the 5-lens Adversarial Research Committee over a point-in-time single-stock research bundle.
 * Strictly research-only: liveExecutionAvailable=false, ordersSubmitted=0.
 */
function runAdversarialCommittee(bundle, options = {}) {
  const lenses = [
    fundamentalsLens(bundle),
    technicalLens(bundle),
    sentimentLens(bundle),
    macroLens(bundle),
    riskLens(bundle, options),
  ];
  const activeCount = lenses.filter((l) => l.status === 'ok').length;
  const bullPoints = lenses.flatMap((l) => l.bull);
  const bearPoints = lenses.flatMap((l) => l.bear);
  const netScore = round(lenses.reduce((s, l) => s + (Number(l.score) || 0), 0), 2);
  const stance = activeCount < 2 ? 'insufficient_evidence'
    : netScore >= 1.5 ? 'constructive_bull'
    : netScore <= -1.5 ? 'defensive_bear'
    : 'balanced_watch';
  const risk = lenses.find((l) => l.lens === 'risk');
  const investorPersonas = buildInvestorPersonas(bundle, lenses);
  const votes = new Set(investorPersonas.map((p) => p.vote));
  const traceId = crypto.createHash('sha256').update(`${bundle.symbol}:${bundle.asOfDate}:${netScore}:${activeCount}`).digest('hex').slice(0, 16);
  const handoffs = [
    { step: 1, from: 'point_in_time_bundle', to: 'specialist_lenses', status: 'ok', summary: `Assembled ${activeCount}/5 active evidence lenses <= ${bundle.asOfDate}.` },
    { step: 2, from: 'specialist_lenses', to: 'bull_bear_synthesizer', status: 'ok', summary: `Synthesized ${bullPoints.length} bull points vs ${bearPoints.length} bear points (net ${netScore}).` },
    { step: 3, from: 'bull_bear_synthesizer', to: 'investor_persona_panel', status: 'ok', summary: `${investorPersonas.length} personas voted; dissent=${votes.size > 1}.` },
    { step: 4, from: 'investor_persona_panel', to: 'risk_sizing_gate', status: 'ok', summary: risk && risk.sizing ? `Sized neutral ${risk.sizing.bands.neutral.shares} sh; zero orders submitted.` : 'Risk gate deferred sizing; zero orders submitted.' },
  ];
  return {
    traceId,
    symbol: bundle.symbol,
    asOfDate: bundle.asOfDate,
    researchOnly: true,
    liveExecutionAvailable: false,
    ordersSubmitted: 0,
    stance,
    netScore,
    activeLenses: activeCount,
    hasPersonaDissent: votes.size > 1,
    investorPersonas,
    handoffs,
    bullMemo: { pointCount: bullPoints.length, points: bullPoints },
    bearMemo: { pointCount: bearPoints.length, points: bearPoints },
    sizingBands: risk ? risk.sizing : null,
    lenses: lenses.map(({ sizing: _s, ...rest }) => rest),
    citations: [...new Set(lenses.flatMap((l) => l.citations))],
    caveat: 'Adversarial committee output is point-in-time research synthesis only. It is not investment advice and places zero orders.',
  };
}

module.exports = { runAdversarialCommittee };
