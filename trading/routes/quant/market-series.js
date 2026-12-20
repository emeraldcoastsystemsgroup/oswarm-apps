'use strict';

const DEFAULT_INDEX_UNIVERSE = Object.freeze(['SPY', 'DIA', 'QQQ', 'IWM']);
const DEFAULT_GLOBAL_MACRO_UNIVERSE = Object.freeze(['EFA', 'EEM', 'UUP', 'IBIT']);

const DEFAULT_ALPHA_UNIVERSE = Object.freeze([
  'SPY', 'DIA', 'QQQ', 'IWM',
  'EFA', 'EEM', 'UUP', 'IBIT',
  'AAPL', 'MSFT', 'NVDA', 'AMZN', 'GOOGL', 'META', 'TSLA', 'AVGO',
  'JPM', 'GS', 'V', 'MA', 'UNH', 'LLY', 'JNJ', 'XOM', 'CVX', 'COST', 'HD',
  'PG', 'CAT', 'AMD', 'NFLX', 'CRM', 'ORCL', 'GLD', 'TLT',
]);

const DEFAULT_FUTURES_UNIVERSE = Object.freeze([
  'ES=F', 'NQ=F', 'YM=F', 'RTY=F', 'GC=F', 'SI=F', 'HG=F', 'CL=F', 'NG=F', 'ZN=F', 'ZB=F', '6E=F',
]);

const SERIES_CACHE = new Map();
const CACHE_TTL_MS = 5 * 60_000;
const SYMBOL_RE = /^[A-Z0-9.=^-]{1,12}$/;

/** Normalize and bound caller-specified ticker symbols while always ensuring the benchmark is included. */
function sanitizeSymbols(raw, benchmark = 'SPY', defaults = DEFAULT_ALPHA_UNIVERSE) {
  const b = String(benchmark || 'SPY').trim().toUpperCase();
  if (!SYMBOL_RE.test(b)) throw new Error(`Invalid benchmark ticker: ${benchmark}`);
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === 'string' && raw.trim()
      ? raw.split(/[\s,;]+/)
      : [...defaults];
  const out = [b];
  for (const item of list) {
    const s = String(item || '').trim().toUpperCase();
    if (s && SYMBOL_RE.test(s) && !out.includes(s)) out.push(s);
    if (out.length >= 40) break;
  }
  if (out.length < 3) throw new Error('Provide at least 2 tradable ticker symbols alongside the benchmark.');
  return { benchmark: b, symbols: out };
}

/** Validate and normalize caller-supplied OHLCV map ({ SPY: [...], ... }). */
function normalizeSuppliedSeries(rawSeries, benchmark = 'SPY') {
  if (!rawSeries || typeof rawSeries !== 'object' || Array.isArray(rawSeries)) return null;
  const out = {};
  const keys = Object.keys(rawSeries).slice(0, 44);
  for (const rawSym of keys) {
    const sym = String(rawSym || '').trim().toUpperCase();
    if (!SYMBOL_RE.test(sym) || !Array.isArray(rawSeries[rawSym])) continue;
    const bars = [];
    for (const row of rawSeries[rawSym].slice(-2000)) {
      const k = row && (row.timestamp || row.date);
      const close = Number(row && row.close);
      if (!k || !Number.isFinite(close) || close <= 0) continue;
      bars.push({
        date: String(k),
        timestamp: row.timestamp ? String(row.timestamp) : undefined,
        open: Number.isFinite(Number(row.open)) && Number(row.open) > 0 ? Number(row.open) : close,
        high: Number.isFinite(Number(row.high)) && Number(row.high) > 0 ? Number(row.high) : close,
        low: Number.isFinite(Number(row.low)) && Number(row.low) > 0 ? Number(row.low) : close,
        close,
        volume: Number.isFinite(Number(row.volume)) && Number(row.volume) >= 0 ? Number(row.volume) : 0,
      });
    }
    if (bars.length >= 25) out[sym] = bars;
  }
  const b = String(benchmark || 'SPY').trim().toUpperCase();
  if (!out[b]) throw new Error(`Supplied series must contain at least 25 valid bars for benchmark ${b}.`);
  return out;
}

/** Fetch one symbol's OHLCV bars from public chart data with 5-minute TTL cache and optional extended-hours bars. */
async function fetchChartBars(symbol, range, interval, includePrePost = false) {
  const preFlag = interval !== '1d' && includePrePost ? '1' : '0';
  const cacheKey = `${symbol}:${range}:${interval}:${preFlag}`;
  const hit = SERIES_CACHE.get(cacheKey);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.bars;
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${encodeURIComponent(range)}&interval=${encodeURIComponent(interval)}&includeAdjustedClose=true&includePrePost=${preFlag === '1' ? 'true' : 'false'}`;
  const resp = await fetch(url, {
    headers: { 'User-Agent': 'open-swarm-quant-research/1.0' },
    signal: AbortSignal.timeout(8000),
  });
  if (!resp.ok) throw new Error(`Chart fetch failed for ${symbol} (HTTP ${resp.status}).`);
  const json = await resp.json();
  const res = json && json.chart && json.chart.result && json.chart.result[0];
  if (!res || !Array.isArray(res.timestamp)) throw new Error(`No chart bars returned for ${symbol}.`);
  const q = (res.indicators && res.indicators.quote && res.indicators.quote[0]) || {};
  const adj = (res.indicators && res.indicators.adjclose && res.indicators.adjclose[0] && res.indicators.adjclose[0].adjclose) || null;
  const bars = [];
  const seen = new Set();
  for (let i = 0; i < res.timestamp.length; i += 1) {
    const rawC = q.close && q.close[i];
    if (!Number.isFinite(rawC) || rawC <= 0) continue;
    const adjC = adj && Number.isFinite(adj[i]) && adj[i] > 0 ? adj[i] : rawC;
    const ratio = interval === '1d' ? adjC / rawC : 1;
    const iso = new Date(res.timestamp[i] * 1000).toISOString();
    const key = interval === '1d' ? iso.slice(0, 10) : iso;
    if (seen.has(key)) continue;
    seen.add(key);
    bars.push({
      date: key,
      timestamp: interval === '1d' ? undefined : iso,
      open: Number.isFinite(q.open && q.open[i]) ? q.open[i] * ratio : adjC,
      high: Number.isFinite(q.high && q.high[i]) ? q.high[i] * ratio : adjC,
      low: Number.isFinite(q.low && q.low[i]) ? q.low[i] * ratio : adjC,
      close: adjC,
      volume: Number.isFinite(q.volume && q.volume[i]) ? q.volume[i] : 0,
    });
  }
  if (bars.length < 25) throw new Error(`Insufficient bars (${bars.length}) for ${symbol}.`);
  SERIES_CACHE.set(cacheKey, { at: Date.now(), bars });
  return bars;
}

/** Load OHLCV series for a universe (prefers caller-supplied series, falls back to cached public chart bars). */
async function loadAlphaMarketSeries(body = {}, options = {}) {
  const assetClass = body.assetClass === 'futures' ? 'futures' : 'equities';
  const interval = body.interval === '15m' ? '15m' : '1d';
  const range = interval === '15m' ? '5d' : (body.range === '1y' ? '1y' : '2y');
  const includePrePost = Boolean(body.includePrePost);
  const benchmark = String(body.benchmark || (assetClass === 'futures' ? 'ES=F' : 'SPY')).trim().toUpperCase();
  if (body.series) {
    const series = normalizeSuppliedSeries(body.series, benchmark);
    return { assetClass, benchmark, interval, includePrePost, source: 'caller_supplied', series, failed: [] };
  }
  const defaults = assetClass === 'futures' ? DEFAULT_FUTURES_UNIVERSE : DEFAULT_ALPHA_UNIVERSE;
  const { symbols } = sanitizeSymbols(body.symbols, benchmark, defaults);
  const fetcher = options.fetchChartBars || fetchChartBars;
  const series = {}, failed = [];
  for (let i = 0; i < symbols.length; i += 4) {
    const chunk = symbols.slice(i, i + 4);
    const settled = await Promise.allSettled(chunk.map(async (sym) => [sym, await fetcher(sym, range, interval, includePrePost)]));
    for (let j = 0; j < settled.length; j += 1) {
      if (settled[j].status === 'fulfilled') {
        const [sym, bars] = settled[j].value;
        series[sym] = bars;
      } else {
        failed.push({ symbol: chunk[j], reason: String(settled[j].reason && settled[j].reason.message || settled[j].reason) });
      }
    }
  }
  if (!series[benchmark]) throw new Error(`Unable to load benchmark ${benchmark} market data.`);
  if (Object.keys(series).length < 3) throw new Error('Loaded fewer than 2 tradable symbols.');
  return { assetClass, benchmark, interval, includePrePost, source: 'public_market_chart', series, failed };
}

module.exports = {
  DEFAULT_INDEX_UNIVERSE,
  DEFAULT_GLOBAL_MACRO_UNIVERSE,
  DEFAULT_ALPHA_UNIVERSE,
  DEFAULT_FUTURES_UNIVERSE,
  sanitizeSymbols,
  normalizeSuppliedSeries,
  fetchChartBars,
  loadAlphaMarketSeries,
};
