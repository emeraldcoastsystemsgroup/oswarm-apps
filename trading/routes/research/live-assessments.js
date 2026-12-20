'use strict';

const { EDGAR_TICKERS_URL, EDGAR_UA, cikFromTickerTable } = require('../trading-edgar-filings');
const { readSecThreeStatements } = require('../trading-edgar-statements');
const { archiveAvailable, archiveQuotes } = require('../trading-archive-quotes');
const { readArchiveNews } = require('../trading-archive-news');
const { assembleResearchBundle } = require('./tools-registry');
const { runAdversarialCommittee } = require('./desk-debate');
const quantStore = require('../quant/store');

let tickerTableCache = null;

/** Cached 24h SEC ticker -> CIK directory lookup. */
async function resolveCik(symbol, timeoutMs = 6_000) {
  if (!tickerTableCache || Date.now() - tickerTableCache.at > 86_400_000) {
    const res = await fetch(EDGAR_TICKERS_URL, {
      headers: { 'User-Agent': EDGAR_UA, Accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    tickerTableCache = { at: Date.now(), table: await res.json() };
  }
  return cikFromTickerTable(tickerTableCache.table, symbol);
}

/** Read optional World feed points (FINRA short volume, OpenInsider, Congress) via ctx.pool when available. */
async function readWorldSignals(ctx, symbol, asOfDate) {
  const out = { shortVolume: [], insiders: [], congress: [] };
  if (!ctx || !ctx.pool || typeof ctx.pool.query !== 'function') return out;
  const subject = `world:ticker:${symbol.toLowerCase()}`;
  try {
    const res = await ctx.pool.query(
      `SELECT source, metric_key, value_num, value_text, observed_at, metadata
         FROM world_metrics
        WHERE subject = $1 AND observed_at <= ($2::date + interval '1 day')
        ORDER BY observed_at DESC LIMIT 60`,
      [subject, asOfDate],
    );
    for (const r of res.rows || []) {
      const src = String(r.source || '').toLowerCase();
      const row = { date: r.observed_at ? new Date(r.observed_at).toISOString().slice(0, 10) : asOfDate, metric: r.metric_key, value: Number(r.value_num), text: r.value_text || null, meta: r.metadata || null };
      if (src.includes('finra') || String(r.metric_key || '').includes('short')) out.shortVolume.push({ ...row, shortRatioPct: Number.isFinite(row.value) ? row.value : null });
      else if (src.includes('insider')) out.insiders.push({ ...row, side: String(r.value_text || r.metric_key || '') });
      else if (src.includes('congress') || src.includes('quiver')) out.congress.push({ ...row, side: String(r.value_text || r.metric_key || '') });
    }
  } catch { /* world_metrics is optional */ }
  return out;
}

/** Build a live point-in-time single-stock research bundle across SEC EDGAR, archive quotes/news, and World signals. */
async function buildLiveBundle(ctx, symbol, asOfDate, options = {}) {
  const canArchive = archiveAvailable(ctx);
  const asOfAt = new Date(`${asOfDate}T23:59:59Z`);
  const fetchSec = options.fetchSec !== false;
  const secTimeout = Math.max(1_000, Math.min(8_000, Number(options.timeoutMs) || 5_000));
  const [cik, quote, news, world] = await Promise.all([
    fetchSec ? resolveCik(symbol, secTimeout).catch(() => null) : Promise.resolve(null),
    canArchive ? archiveQuotes(ctx, [symbol]).then((m) => m.get(symbol) || null).catch(() => null) : Promise.resolve(null),
    canArchive ? readArchiveNews(ctx, symbol, asOfAt).catch(() => ({ items: [] })) : Promise.resolve({ items: [] }),
    readWorldSignals(ctx, symbol, asOfDate),
  ]);
  const price = quote && Number.isFinite(Number(quote.price)) ? Number(quote.price) : undefined;
  const statements = cik ? await readSecThreeStatements(cik, symbol, { asOfDate, price }).catch(() => null) : null;
  return assembleResearchBundle(symbol, asOfDate, {
    quote: quote || null,
    statements,
    news: Array.isArray(news) ? news : (news && Array.isArray(news.items) ? news.items : []),
    shortVolume: world.shortVolume,
    insiders: world.insiders,
    congress: world.congress,
  });
}

/** Read owner-scoped Quant Desk history verdict when the nightly desk has published records. */
async function readOwnerQuantVerdict(ctx, owner) {
  if (!ctx || !ctx.pool || typeof ctx.pool.query !== 'function' || !owner) return null;
  try {
    const history = await quantStore.getRecord(ctx.pool, owner, 'history', 'current');
    const leader = history && Array.isArray(history.signals) && history.signals[0];
    return leader && leader.verdict ? String(leader.verdict) : null;
  } catch {
    return null;
  }
}

/**
 * Run bounded parallel internal assessments (5-Lens Committee + SEC 3-Statements + Quant Desk verdict)
 * for up to 8 next-session stock candidates without blocking live requests on slow external feeds.
 */
async function assessSymbolsForMeta(ctx, owner, symbols, asOfDate, options = {}) {
  const list = [...new Set((symbols || []).map((s) => String(s || '').trim().toUpperCase()).filter((s) => /^[A-Z.\-]{1,10}$/.test(s)))].slice(0, 8);
  const out = {};
  if (!list.length) return out;
  const timeoutMs = Math.max(1_000, Math.min(12_000, Number(options.timeoutMs) || 5_000));
  const quantVerdict = await readOwnerQuantVerdict(ctx, owner);
  const settled = await Promise.allSettled(list.map(async (sym) => {
    const work = (async () => {
      const bundle = await buildLiveBundle(ctx, sym, asOfDate, options);
      const committee = runAdversarialCommittee(bundle, { accountEquity: 0, riskPerTradePct: 1.0, maxPositionPct: 10 });
      return [sym, { committee, statements: bundle.statements || null, quantVerdict }];
    })();
    const timer = new Promise((_, rej) => setTimeout(() => rej(new Error('assessment_timeout')), timeoutMs));
    return Promise.race([work, timer]);
  }));
  for (const r of settled) {
    if (r.status === 'fulfilled' && Array.isArray(r.value)) out[r.value[0]] = r.value[1];
  }
  return out;
}

module.exports = { resolveCik, readWorldSignals, buildLiveBundle, assessSymbolsForMeta };
