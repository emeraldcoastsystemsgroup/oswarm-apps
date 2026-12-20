'use strict';

const { callerSub } = require('@/app/routes/trading-routes-helpers');
const { readSecThreeStatements } = require('../trading-edgar-statements');
const { ToolRegistry, assertAsOfDate } = require('./tools-registry');
const { runAdversarialCommittee } = require('./desk-debate');
const { evaluateCalibration } = require('./calibration');
const { resolveCik, buildLiveBundle } = require('./live-assessments');

const SYMBOL_RE = /^[A-Z.\-]{1,10}$/;
const registry = new ToolRegistry();

/** Register additive research, committee, compute tool, and prediction calibration routes. */
function registerDeskResearchRoutes(router, ctx) {
  const requireCaller = (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const owner = callerSub(req);
    if (!owner) { res.status(401).json({ error: 'not_authenticated' }); return null; }
    return owner;
  };
  const parseSymbol = (req, res) => {
    const sym = String((req.params && req.params.symbol) || '').trim().toUpperCase();
    if (!SYMBOL_RE.test(sym)) { res.status(400).json({ error: 'symbol_invalid', message: 'Provide a valid ticker symbol.' }); return null; }
    return sym;
  };

  /** GET /research/:symbol/statements — point-in-time 3-Statement SEC EDGAR XBRL financials & ratios. */
  router.get('/research/:symbol/statements', async (req, res) => {
    if (!requireCaller(req, res)) return;
    const sym = parseSymbol(req, res); if (!sym) return;
    try {
      const rawAsOf = req.query && (req.query.asOfDate || req.query.asOf);
      const asOfDate = rawAsOf ? assertAsOfDate(String(rawAsOf)) : new Date().toISOString().slice(0, 10);
      const cik = await resolveCik(sym);
      if (!cik) { res.status(404).json({ error: 'cik_not_found', message: `No SEC registrant CIK found for ${sym}.` }); return; }
      const price = req.query && Number.isFinite(Number(req.query.price)) ? Number(req.query.price) : undefined;
      res.json(await readSecThreeStatements(cik, sym, { asOfDate, price }));
    } catch (err) {
      res.status(400).json({ error: 'statements_unavailable', message: String((err && err.message) || 'SEC financial statements unavailable.') });
    }
  });

  /** GET /research/:symbol/bundle — unified point-in-time research bundle + available compute tools. */
  router.get('/research/:symbol/bundle', async (req, res) => {
    if (!requireCaller(req, res)) return;
    const sym = parseSymbol(req, res); if (!sym) return;
    try {
      const rawAsOf = req.query && (req.query.asOfDate || req.query.asOf);
      const asOfDate = rawAsOf ? assertAsOfDate(String(rawAsOf)) : new Date().toISOString().slice(0, 10);
      const bundle = await buildLiveBundle(ctx, sym, asOfDate);
      res.json({ bundle, computeTools: registry.list() });
    } catch (err) {
      res.status(400).json({ error: 'bundle_unavailable', message: String((err && err.message) || 'Research bundle unavailable.') });
    }
  });

  /** POST /research/:symbol/committee — 5-lens Adversarial Research Committee (research-only, zero orders). */
  router.post('/research/:symbol/committee', async (req, res) => {
    if (!requireCaller(req, res)) return;
    const sym = parseSymbol(req, res); if (!sym) return;
    try {
      const body = (req.body && typeof req.body === 'object') ? req.body : {};
      const asOfDate = body.asOfDate ? assertAsOfDate(String(body.asOfDate)) : new Date().toISOString().slice(0, 10);
      const bundle = body.bundle && typeof body.bundle === 'object' ? body.bundle : await buildLiveBundle(ctx, sym, asOfDate);
      const committee = runAdversarialCommittee(bundle, {
        accountEquity: Number(body.accountEquity) || 0,
        riskPerTradePct: Number(body.riskPerTradePct) || 1.0,
        maxPositionPct: Number(body.maxPositionPct) || 10,
      });
      res.json({ committee });
    } catch (err) {
      res.status(400).json({ error: 'committee_failed', message: String((err && err.message) || 'Committee analysis unavailable.') });
    }
  });

  /** POST /research/compute/:tool — run a deterministic ToolRegistry calculation with mandatory asOfDate. */
  router.post('/research/compute/:tool', async (req, res) => {
    if (!requireCaller(req, res)) return;
    try {
      const body = (req.body && typeof req.body === 'object') ? req.body : {};
      res.json(await registry.invoke(String(req.params.tool || ''), body));
    } catch (err) {
      res.status(400).json({ error: 'compute_tool_failed', message: String((err && err.message) || 'Compute tool refused input.') });
    }
  });

  /** GET /predictions/calibration — probabilistic Brier/BSS/ECE scorecard over graded owner predictions. */
  router.get('/predictions/calibration', async (req, res) => {
    const owner = requireCaller(req, res); if (!owner) return;
    let rows = [];
    if (ctx && ctx.pool && typeof ctx.pool.query === 'function') {
      try {
        const result = await ctx.pool.query(
          `SELECT symbol, confidence AS probability, correct AS outcome, horizon_days AS horizon
             FROM oshal_trading_predictions
            WHERE user_sub = $1 AND correct IS NOT NULL
            ORDER BY resolved_at DESC NULLS LAST LIMIT 1000`,
          [owner],
        );
        rows = result.rows || [];
      } catch { /* predictions table optional on fresh installations */ }
    }
    res.json({ calibration: evaluateCalibration(rows) });
  });
}

module.exports = { registerDeskResearchRoutes };
