'use strict';

const { evaluateLivePortfolioRisk } = require('./live-risk');
const { buildTearsheet } = require('./tearsheet');
const { analyzeExecutionSlippage } = require('./slippage');
const { nyseHolidaysForYear, isNyseTradingDay, classifyMarketSession } = require('./market-calendar');
const { alignOhlcvSeries, simulateAlphaWindow } = require('./alpha-engine');
const { runBlindWalkForwardTuning } = require('./walk-forward-tuner');
const { FUTURES_PRESETS, simulateFuturesCta } = require('./futures-cta');
const { runMetaStrategyOfStrategies, applyInternalAssessments, buildShadowReadinessAudit } = require('./meta-allocator');
const { loadAlphaMarketSeries } = require('./market-series');
const { assessSymbolsForMeta } = require('../research/live-assessments');
const { listRecords, getRecord } = require('../trading-portfolio-store');
const { portfolioHistory } = require('../trading-portfolio-history');
const { accountKey, PortfolioError } = require('../trading-portfolio-model');
const labRef = require('./lab-reference');

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Read cached 13-week Treasury risk-free rate fraction without triggering interactive network I/O. */
async function readCachedRiskFreeRate(ctx, owner) {
  try {
    if (typeof labRef.readCachedTreasuryBill === 'function') {
      const rec = await labRef.readCachedTreasuryBill(ctx, owner);
      if (rec && Number.isFinite(rec.rate)) return { riskFreeAnnual: rec.rate, riskFreeSource: rec.source || 'cached-13w-treasury' };
    }
  } catch { /* fall back cleanly */ }
  return { riskFreeAnnual: 0, riskFreeSource: 'zero-fallback (cached 13w Treasury rate unavailable)' };
}

/** Compute live circuit-breaker and ledger-capacity telemetry from read-only owner order history. */
async function readBreakerTelemetry(ctx, owner) {
  if (!ctx || !ctx.pool || typeof ctx.pool.query !== 'function') {
    return { available: false, reason: 'order history store unavailable' };
  }
  try {
    const res = await ctx.pool.query(
      `SELECT status, created_at FROM oshal_trading_orders WHERE user_sub = $1 ORDER BY created_at DESC LIMIT 2000`,
      [owner],
    );
    const rows = Array.isArray(res && res.rows) ? res.rows : [];
    let consecutiveRejects = 0;
    for (const r of rows) {
      const st = String(r.status || '').toLowerCase();
      if (['rejected', 'refused', 'failed', 'submit_uncertain'].includes(st)) consecutiveRejects += 1;
      else if (['submitted', 'filled', 'working', 'accepted'].includes(st)) break;
    }
    const reasons = consecutiveRejects >= 3 ? [`consecutive reject circuit breaker tripped (${consecutiveRejects} >= 3)`] : [];
    return {
      available: true, halted: reasons.length > 0, reasons, consecutiveRejects,
      ticketCapacity: { accountRows: rows.length, limit: 2000, archivalRecommended: rows.length >= 1600 },
    };
  } catch {
    return { available: false, reason: 'breaker telemetry unavailable for this account' };
  }
}

/** Collect daily close series for held symbols + SPY via portfolioHistory (bounded 1y window). */
async function loadHoldingSeries(ctx, connection, symbols, now) {
  const unique = [...new Set([...symbols.slice(0, 15), 'SPY'])];
  const endDate = now.toISOString().slice(0, 10);
  const startDate = new Date(now.getTime() - 200 * 86_400_000).toISOString().slice(0, 10);
  if (!connection) return {};
  try {
    const config = {
      modelVersion: 1, kind: 'allocation',
      assets: unique.filter((s) => s !== 'SPY').slice(0, 14).map((symbol) => ({ symbol, weightPct: 1 })),
      lookbackSessions: 20, rebalanceSessions: 21, topN: 1, grossExposurePct: 100,
      transactionCostBps: 0, marginAprPct: null, maintenancePct: null, fractionalShares: true,
    };
    if (!config.assets.length) config.assets.push({ symbol: 'SPY', weightPct: 100 });
    const hist = await portfolioHistory(ctx, connection, config, startDate, endDate, now);
    return (hist && hist.series) || {};
  } catch {
    return {};
  }
}

/** Sanitize user-tunable rolling simulator parameters with strict safe bounds. */
function sanitizeRollingParams(raw = {}, interval = '1d') {
  const is15m = interval === '15m';
  const num = (v, fb, lo, hi) => (Number.isFinite(Number(v)) ? clamp(Number(v), lo, hi) : fb);
  return {
    momLookback: Math.trunc(num(raw.momLookback, is15m ? 16 : 63, 6, 126)),
    skipBars: Math.trunc(num(raw.skipBars, is15m ? 1 : 3, 0, 10)),
    volLookback: Math.trunc(num(raw.volLookback, is15m ? 12 : 20, 5, 60)),
    trendLookback: Math.trunc(num(raw.trendLookback, is15m ? 20 : 50, 8, 120)),
    regimeLookback: Math.trunc(num(raw.regimeLookback, is15m ? 26 : 100, 12, 200)),
    topN: Math.trunc(num(raw.topN, is15m ? 4 : 8, 1, 15)),
    entryZ: num(raw.entryZ, is15m ? 0.25 : 0.15, -1.0, 2.0),
    exitZ: num(raw.exitZ, -0.35, -2.0, 1.0),
    stopAtrMult: num(raw.stopAtrMult, is15m ? 0 : 3.2, 0, 8),
    stopMode: raw.stopMode === 'intraday' ? 'intraday' : 'close',
    rebalanceEvery: Math.trunc(num(raw.rebalanceEvery, is15m ? 4 : 10, 1, 30)),
    volTargetAnnual: num(raw.volTargetAnnual, 0.14, 0.06, 0.45),
    absMomGate: Boolean(raw.absMomGate),
    defensiveAllocFrac: num(raw.defensiveAllocFrac, 0, 0, 1),
    costBps: num(raw.costBps, is15m ? 5 : 7, 0, 50),
    cashYieldAnnual: num(raw.cashYieldAnnual, is15m ? 0 : 0.042, 0, 0.10),
    startingCapital: num(raw.startingCapital, 100_000, 1_000, 100_000_000),
    probIntercept: num(raw.probIntercept, -0.05, -2, 2),
    probSlope: num(raw.probSlope, 0.18, 0, 2),
    wMom: num(raw.wMom, 0.40, 0, 1),
    wTrend: num(raw.wTrend, 0.30, 0, 1),
    wRelStr: num(raw.wRelStr, 0.20, 0, 1),
    wRev: num(raw.wRev, 0.10, 0, 1),
    wLowVol: num(raw.wLowVol, 0.00, 0, 1),
    executionPrice: raw.executionPrice === 'close' ? 'close' : 'open',
  };
}

/** Sanitize CME Futures CTA rolling simulation config for daily or 15m Globex playback. */
function sanitizeFuturesRollingParams(raw = {}, interval = '1d') {
  const is15m = interval === '15m';
  const preset = FUTURES_PRESETS[raw.futuresPreset] || FUTURES_PRESETS['cta-trend-plus-fade'];
  const num = (v, fb, lo, hi) => (Number.isFinite(Number(v)) ? clamp(Number(v), lo, hi) : fb);
  return {
    ...preset,
    fastLookback: is15m ? 10 : preset.fastLookback,
    medLookback: is15m ? 24 : preset.medLookback,
    slowLookback: is15m ? 48 : preset.slowLookback,
    volLookback: is15m ? 16 : preset.volLookback,
    rebalanceEvery: Math.trunc(num(raw.rebalanceEvery, is15m ? 6 : preset.rebalanceEvery, 1, 30)),
    targetVolAnnual: num(raw.volTargetAnnual ?? raw.targetVolAnnual, preset.targetVolAnnual, 0.06, 0.40),
    costBps: num(raw.costBps, preset.costBps, 0, 30),
    cashYieldAnnual: is15m ? 0 : num(raw.cashYieldAnnual, 0.042, 0, 0.10),
    startingCapital: num(raw.startingCapital, 100_000, 1_000, 100_000_000),
    allowShort: raw.allowShort !== false,
  };
}

/** Run futures rolling simulation response for POST /portfolio/rolling-sim when assetClass === 'futures'. */
async function handleFuturesRollingSim(body, interval) {
  const loaded = await loadAlphaMarketSeries({ ...body, assetClass: 'futures', interval, benchmark: body.benchmark || 'ES=F' });
  const aligned = alignOhlcvSeries(loaded.series, loaded.benchmark);
  const cfg = sanitizeFuturesRollingParams(body.params || body, interval);
  const periodsPerYear = interval === '15m' ? 252 * 92 : 252;
  const warmup = Math.max(cfg.slowLookback + 2, cfg.volLookback + 2, 24);
  const maxWindow = aligned.keys.length - 1 - warmup;
  const requestedBars = Number.isFinite(Number(body.windowBars)) ? Math.trunc(Number(body.windowBars)) : (interval === '15m' ? maxWindow : 150);
  const startIdx = Math.max(warmup, aligned.keys.length - 1 - clamp(requestedBars, 5, Math.max(5, maxWindow)));
  const sim = simulateFuturesCta(aligned, cfg, { startIdx, endIdx: aligned.keys.length - 1, periodsPerYear });
  return {
    researchOnly: true, realOrdersPlaced: 0, assetClass: 'futures', interval,
    includePrePost: loaded.includePrePost, dataSource: loaded.source, failedSymbols: loaded.failed,
    universe: sim.contracts, benchmark: aligned.benchmark, ...sim,
  };
}

/** Register additive live risk, tearsheet, slippage, calendar, session clock, alpha tuner, meta-strategy, and rolling-ticker endpoints. */
function registerQuantLiveRoutes(route, ctx, deps) {
  /** GET /portfolio/risk — live portfolio VaR/CVaR/Beta/HHI/Risk-Parity + kernel circuit-breaker telemetry. */
  route('get', '/portfolio/risk', async (req, owner, at) => {
    const snapshot = await deps.snapshot(owner, at);
    const wanted = req.query && req.query.accountId && req.query.connectionKey
      ? accountKey({ accountId: req.query.accountId, connectionKey: req.query.connectionKey })
      : null;
    const acct = wanted
      ? snapshot.rows.find((r) => accountKey(r) === wanted)
      : snapshot.rows.find((r) => Array.isArray(r.positions) && r.positions.length) || snapshot.rows[0];
    if (!acct) return { status: 'no_accounts', risk: null, breakers: null };
    const connection = acct.kind === 'outside' ? snapshot.native.accounts[0]?.connectionKey : String(acct.connectionKey || '');
    const symbols = (acct.positions || []).map((p) => String(p.symbol || '').toUpperCase()).filter(Boolean);
    const [series, breakers] = await Promise.all([
      loadHoldingSeries(ctx, connection, symbols, at),
      readBreakerTelemetry(ctx, owner),
    ]);
    return { accountId: acct.accountId, connectionKey: acct.connectionKey, asOf: at.toISOString(), risk: evaluateLivePortfolioRisk(acct, series), breakers };
  });

  /** GET /portfolio/tearsheet — QuantStats tearsheet over a saved or latest completed backtest run. */
  route('get', '/portfolio/tearsheet', async (req, owner) => {
    const runId = req.query && req.query.runId ? String(req.query.runId).trim() : '';
    let run = null;
    if (runId) run = await getRecord(ctx, owner, 'run', runId);
    else {
      const runs = await listRecords(ctx, owner, 'run');
      run = runs.find((r) => r.status === 'completed' && r.result && Array.isArray(r.result.curve));
    }
    if (!run || !run.result || !Array.isArray(run.result.curve)) {
      return { available: false, reason: 'No completed backtest run found. Run a portfolio backtest first.' };
    }
    const rf = await readCachedRiskFreeRate(ctx, owner);
    return {
      runId: run.id, strategyId: run.strategyId,
      strategyName: run.strategy && run.strategy.name ? run.strategy.name : null,
      tearsheet: buildTearsheet(run.result.curve, rf),
    };
  });

  /** GET /reconciliation/slippage — realized execution slippage (bps) and fill-rate analytics. */
  route('get', '/reconciliation/slippage', async (req, owner) => {
    const assumedBps = req.query && req.query.assumedBps !== undefined ? Number(req.query.assumedBps) : null;
    let rows = [];
    if (ctx && ctx.pool && typeof ctx.pool.query === 'function') {
      try {
        const res = await ctx.pool.query(
          `SELECT symbol, side, status, qty, filled_qty, limit_price, filled_avg_price, created_at
             FROM oshal_trading_orders WHERE user_sub = $1 ORDER BY created_at DESC LIMIT 500`,
          [owner],
        );
        rows = res.rows || [];
      } catch { /* fallback if orders table absent on native-only installation */ }
    }
    return {
      slippage: analyzeExecutionSlippage(rows, { assumedBacktestBps: Number.isFinite(assumedBps) ? assumedBps : undefined }),
      sourceCount: rows.length,
    };
  });

  /** GET /portfolio/calendar?year=YYYY — algorithmic NYSE holiday calendar for any year. */
  route('get', '/portfolio/calendar', async (req, _owner, at) => {
    const year = Math.trunc(Number((req.query && req.query.year) || at.getUTCFullYear()));
    const today = at.toISOString().slice(0, 10);
    return { year, holidays: [...nyseHolidaysForYear(year)].sort(), today, todayIsTradingDay: isNyseTradingDay(today) };
  });

  /** GET /portfolio/session — live 18-24h US equity extended/overnight & 23h CME Globex futures session phase and guardrails. */
  route('get', '/portfolio/session', async (_req, _owner, at) => classifyMarketSession(at));

  /** POST /portfolio/meta-strategy — Multi-Market Strategy of Strategies (SPY/DIA/QQQ/IWM + 12 L/S CME Futures + Internal Assessments). */
  route('post', '/portfolio/meta-strategy', async (req, owner, at) => {
    const body = req.body || {};
    try {
      const eqLoaded = await loadAlphaMarketSeries({
        symbols: body.symbols, benchmark: body.benchmark || 'SPY', range: '2y',
        assetClass: 'equities', interval: '1d', series: body.equitySeries,
      });
      let futLoaded = null;
      if (body.includeFutures !== false) {
        futLoaded = await loadAlphaMarketSeries({
          symbols: body.futuresSymbols, benchmark: body.futuresBenchmark || 'ES=F', range: '2y',
          assetClass: 'futures', interval: '1d', series: body.futuresSeries,
        }).catch(() => null);
      }
      const meta = runMetaStrategyOfStrategies({
        equitySeries: eqLoaded.series,
        futuresSeries: futLoaded ? futLoaded.series : null,
        assessments: body.assessments && typeof body.assessments === 'object' ? body.assessments : {},
        options: {
          benchmark: eqLoaded.benchmark,
          equityCostBps: clamp(Number(body.equityCostBps ?? 7), 0, 50),
          futuresCostBps: clamp(Number(body.futuresCostBps ?? 3), 0, 30),
          now: at,
        },
      });
      let assessmentsSource = body.assessments ? 'caller_supplied' : 'none';
      let liveAssessedCount = body.assessments ? Object.keys(body.assessments).length : 0;
      if (body.includeInternalAssessments !== false && !body.assessments && meta.vettedStockPicks.length) {
        const syms = meta.vettedStockPicks.map((p) => p.symbol);
        const liveAssessments = await assessSymbolsForMeta(ctx, owner, syms, meta.window.end, {
          timeoutMs: 4_500, fetchSec: body.fetchSec !== false,
        });
        liveAssessedCount = Object.keys(liveAssessments).length;
        if (liveAssessedCount > 0) {
          meta.vettedStockPicks = applyInternalAssessments(meta.vettedStockPicks, liveAssessments);
          assessmentsSource = 'live_internal_committee_and_sec';
        }
      }
      const snapshot = deps && typeof deps.snapshot === 'function' ? await deps.snapshot(owner, at).catch(() => null) : null;
      const shadowAudit = buildShadowReadinessAudit(meta, snapshot);
      return {
        ...meta,
        shadowAudit,
        dataSource: { equities: eqLoaded.source, futures: futLoaded ? futLoaded.source : 'unavailable', assessments: assessmentsSource, liveAssessedCount },
        failedSymbols: { equities: eqLoaded.failed, futures: futLoaded ? futLoaded.failed : [] },
      };
    } catch (err) {
      throw new PortfolioError(400, 'meta_strategy_invalid', String(err && err.message || err));
    }
  });

  /** POST /portfolio/alpha-tune — strictly causal blind walk-forward threshold tuner (research only, zero orders). */
  route('post', '/portfolio/alpha-tune', async (req) => {
    const body = req.body || {};
    try {
      const loaded = await loadAlphaMarketSeries({ ...body, interval: '1d' });
      const result = runBlindWalkForwardTuning(loaded.series, {
        benchmark: loaded.benchmark,
        costBps: clamp(Number(body.costBps ?? 7), 0, 50),
        startingCapital: clamp(Number(body.startingCapital ?? 100_000), 1_000, 100_000_000),
        cashYieldAnnual: clamp(Number(body.cashYieldAnnual ?? 0.042), 0, 0.10),
        blindSplitFraction: clamp(Number(body.blindSplitFraction ?? 0.35), 0.15, 0.50),
        liveWeekBars: Math.trunc(clamp(Number(body.liveWeekBars ?? 5), 0, 25)),
        grid: Array.isArray(body.grid) && body.grid.length >= 2 && body.grid.length <= 24 ? body.grid : undefined,
      });
      return {
        researchOnly: true, realOrdersPlaced: 0,
        dataSource: loaded.source, failedSymbols: loaded.failed, ...result,
      };
    } catch (err) {
      throw new PortfolioError(400, 'alpha_tune_invalid', String(err && err.message || err));
    }
  });

  /** POST /portfolio/rolling-sim — causal rolling-ticker active simulation (equities or 12-contract CME futures, daily or 15m + extended hours, zero orders). */
  route('post', '/portfolio/rolling-sim', async (req) => {
    const body = req.body || {};
    const interval = body.interval === '15m' ? '15m' : '1d';
    try {
      if (body.assetClass === 'futures') return await handleFuturesRollingSim(body, interval);
      const loaded = await loadAlphaMarketSeries({ ...body, assetClass: 'equities', interval });
      const aligned = alignOhlcvSeries(loaded.series, loaded.benchmark);
      const params = sanitizeRollingParams(body.params || body, interval);
      const periodsPerYear = interval === '15m' ? (loaded.includePrePost ? 252 * 64 : 252 * 26) : 252;
      const warmup = Math.max(params.momLookback + params.skipBars + 2, params.trendLookback + 2, params.volLookback + 2, 22);
      const maxWindow = aligned.keys.length - 1 - warmup;
      const requestedBars = Number.isFinite(Number(body.windowBars)) ? Math.trunc(Number(body.windowBars)) : (interval === '15m' ? maxWindow : 150);
      const startIdx = Math.max(warmup, aligned.keys.length - 1 - clamp(requestedBars, 5, Math.max(5, maxWindow)));
      const sim = simulateAlphaWindow(aligned, params, {
        startIdx, endIdx: aligned.keys.length - 1, periodsPerYear,
        riskFreeAnnual: interval === '15m' ? 0 : params.cashYieldAnnual,
      });
      const { rawPredictions, ...publicSim } = sim;
      return {
        researchOnly: true, realOrdersPlaced: 0, assetClass: 'equities', interval,
        includePrePost: loaded.includePrePost, dataSource: loaded.source, failedSymbols: loaded.failed,
        universe: aligned.tradable, benchmark: aligned.benchmark, ...publicSim,
      };
    } catch (err) {
      throw new PortfolioError(400, 'rolling_sim_invalid', String(err && err.message || err));
    }
  });
}

module.exports = { registerQuantLiveRoutes, sanitizeRollingParams, sanitizeFuturesRollingParams };
