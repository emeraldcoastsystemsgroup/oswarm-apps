"use strict";
/**
 * Kalshi prediction-markets routes — the `?app=kalshi` surface and its data feeds.
 *
 * Serves the surface HTML plus the "poker hand" scan (open markets evaluated against the
 * settled-market calibration table, net of fees), the calibration table, the forward-test
 * scorecard, and the Phase-2 portfolio/confirm-gated orders.
 *
 * NOTHING HERE SCANS ON DEMAND ANY MORE (2026-07-30). `GET /scan` reads the snapshot the
 * background poller (kalshi-scan-cron) keeps warm and returns immediately with its age; the scan
 * itself lives in kalshi-scan-engine. `POST /scan/run` asks for an out-of-band refresh and answers
 * 202 without waiting. See kalshi-scan-cron for why (a 23-second feed walk on the request path).
 *
 *
 * @module kalshi-routes
 */
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.createKalshiRoutes = createKalshiRoutes;
const express_1 = require("express");
const crypto = __importStar(require("crypto"));
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const logger_1 = require("@/shared/logger");
const prediction_markets_1 = require("@/features/prediction-markets");
const connectors_routes_1 = require("@/app/routes/connectors-routes");
const trading_routes_helpers_1 = require("@/app/routes/trading-routes-helpers");
const authz_1 = require("@/shared/middleware/authz");
const kalshi_scan_engine_1 = require("./kalshi-scan-engine");
const kalshi_scan_config_1 = require("./kalshi-scan-config");
const kalshi_market_explainer_1 = require("./kalshi-market-explainer");
const kalshi_trends_1 = require("./kalshi-trends");
const kalshi_pops_1 = require("./kalshi-pops");
const kalshi_grade_1 = require("./kalshi-grade");
const kalshi_scan_cron_1 = require("./kalshi-scan-cron");
const kalshi_approvals_read_1 = require("./kalshi-approvals-read");
const kalshi_export_1 = require("./kalshi-export");
/** One turn of the calibration rebuild over the caller's own tables (lib/kalshi-calibration-store.js). */
const calibrationStore = require('../lib/kalshi-calibration-store');
const log = (0, logger_1.createChildLogger)({ module: 'kalshi-routes' });
/**
 * ONE pop cache per process. It memoizes priced markets AND carries the rate-limit clock, so two
 * surfaces opened at once queue behind each other instead of both bursting the shared public tier.
 */
const popCache = (0, kalshi_pops_1.createPopCache)();
/** Load-time-only fallback for frameworks predating ctx.appPackageDir (D10). */
const LOAD_TIME_PACKAGE_DIR = process.env.OSHAL_APP_PACKAGE_DIR || '';
/**
 * @description Resolve the package tools/ directory holding the bundled surface (kalshi.html):
 * ctx.appPackageDir (captured at factory time per D10), the load-time env fallback, then a
 * relative fallback for running the built routes/ next to src-routes/ (tests, local checks).
 * @param appPackageDir - This package's directory from the per-package context.
 * @returns The first candidate dir containing kalshi.html (or the last candidate for sendFile's 404 path).
 */
function surfaceDir(appPackageDir) {
    const candidates = [
        appPackageDir ? path.join(appPackageDir, 'tools') : '',
        LOAD_TIME_PACKAGE_DIR ? path.join(LOAD_TIME_PACKAGE_DIR, 'tools') : '',
        path.resolve(__dirname, '../tools'),
    ].filter(Boolean);
    return candidates.find((d) => fs.existsSync(path.join(d, 'kalshi.html'))) || candidates[candidates.length - 1];
}
/** Self-heal the audit table (mirrors the trading routes' ensureSchema pattern; migration 074 is
 *  the framework-bootstrap copy of the same DDL — this package ships a migrations/ copy too). */
async function ensureKalshiSchema(pool) {
    await pool.query(`
    CREATE TABLE IF NOT EXISTS kalshi_orders (
      id BIGSERIAL PRIMARY KEY, user_sub TEXT NOT NULL, env TEXT NOT NULL, ticker TEXT NOT NULL,
      side TEXT NOT NULL, action TEXT NOT NULL, count INTEGER NOT NULL, limit_price_cents INTEGER NOT NULL,
      client_order_id TEXT NOT NULL UNIQUE, kalshi_order_id TEXT, kalshi_status TEXT,
      hand_snapshot JSONB, error TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS idx_kalshi_orders_user ON kalshi_orders (user_sub, created_at DESC);
  `);
}
/** Resolve the caller's decrypted Kalshi creds, or answer the response and return null. */
async function resolveCreds(pool, req, res) {
    const sub = (0, trading_routes_helpers_1.callerSub)(req);
    if (!sub) {
        res.status(401).json({ error: 'authentication required' });
        return null;
    }
    const secret = await (0, connectors_routes_1.getValidAccessToken)(pool, sub, 'kalshi').catch(() => null);
    if (!secret) {
        res.status(409).json({ error: 'no Kalshi connection — paste your API key on /utilities first', connected: false });
        return null;
    }
    try {
        return { sub, creds: (0, prediction_markets_1.parseKalshiSecret)(secret) };
    }
    catch (err) {
        res.status(500).json({ error: `stored Kalshi secret unusable: ${err.message}` });
        return null;
    }
}
/**
 * @description Build the Kalshi app routes: the surface + the edge-scan snapshot feeds (Phase 1),
 * the settings/alerts surface for the always-on background scan, and the portfolio/orders execution
 * layer (Phase 2 — confirm-gated, demo exchange unless KALSHI_LIVE_ENABLED, every order audited to
 * kalshi_orders with its hand snapshot). Also STARTS the background scan poller, which is what
 * scopes it to deployments that actually have this app installed.
 * @param ctx - The per-package app context (pool for order audit + connector token resolution;
 * appPackageDir for the bundled surface per D10).
 * @returns The configured router.
 */
function createKalshiRoutes(ctx) {
    const pool = ctx.pool;
    // Kalshi's public market data, which grading reads results from. An installation without the reader says so.
    const marketReader = typeof prediction_markets_1.kalshiGet === 'function' ? (path) => (0, prediction_markets_1.kalshiGet)(path) : null;
    // The tick's calibration turn reads Kalshi through the same throttled reader, and needs its market and price readers too.
    const calibrator = marketReader && typeof prediction_markets_1.normalizeMarket === 'function' && typeof prediction_markets_1.getCandles === 'function'
        ? (budgetMs) => calibrationStore.rebuildTurn(pool, { get: marketReader, normalize: prediction_markets_1.normalizeMarket,
            candles: prediction_markets_1.getCandles }, { budgetMs })
        : undefined;
    const toolsDir = surfaceDir(ctx.appPackageDir);
    const router = (0, express_1.Router)();
    ensureKalshiSchema(pool).catch((err) => log.error({ err }, 'kalshi schema ensure failed'));
    // No background timer: the scan runs only inside an admitted request (POST /scan/tick, which the
    // manifest's `background-scan` schedule fires as the person who activated it, or "Scan now").
    router.get('/', (0, trading_routes_helpers_1.servePage)(toolsDir, 'kalshi.html'));
    router.get('/ui', (0, trading_routes_helpers_1.servePage)(toolsDir, 'kalshi.html'));
    // THE SNAPSHOT READ. Never scans, never blocks: the poller owns the feed walk. Before the first
    // scan lands the answer is an honest 200 with `hands: []` + `awaitingFirstScan` — an EMPTY table
    // on this surface means "the evaluator folded everything", so a not-yet-scanned state must say
    // which of the two it is rather than borrowing the fold's wording.
    router.get('/scan', async (req, res) => {
        if (!(0, trading_routes_helpers_1.callerSub)(req)) {
            res.status(401).json({ error: 'authentication required' });
            return;
        }
        try {
            const cfg = await (0, kalshi_scan_engine_1.resolveConfig)(ctx, (0, trading_routes_helpers_1.callerSub)(req));
            const snap = await (0, kalshi_scan_engine_1.readSnapshot)(pool);
            const runtime = (0, kalshi_scan_cron_1.scanRuntimeStatus)();
            const fresh = (0, kalshi_scan_config_1.scanFreshness)(snap?.generatedAt ?? null, cfg, Date.now());
            // Why a scan cannot run on this installation, shown before any tick has tried and failed.
            const unavailable = (0, kalshi_scan_engine_1.scanUnavailableReason)(ctx.appPackageDir);
            if (!snap) {
                const calib = await (0, kalshi_scan_engine_1.readCalibration)(pool, ctx.appPackageDir);
                res.json({
                    generatedAt: null, hands: [], evaluable: 0, openPaged: 0, scorecard: [], awaitingFirstScan: true,
                    exchangeActive: false, calibrationGeneratedAt: calib.table?.generatedAt ?? null, calibrationFileMtime: calib.mtime,
                    strategy: 'calibration', mayStake: false,
                    gateReason: unavailable ?? 'the background scan has not produced its first snapshot yet',
                    scan: { ...fresh, running: runtime.running, intervalMinutes: cfg.scanIntervalMinutes, enabled: cfg.scanEnabled, lastError: runtime.lastError ?? unavailable, unavailable, schedule: kalshi_scan_cron_1.KALSHI_SCAN_SCHEDULE },
                });
                return;
            }
            // A market that closed after the snapshot was taken is no longer a hand: serving it put
            // closed markets in the table and in the concierge's recommendations.
            const open = (0, kalshi_scan_config_1.openHands)(snap.payload.hands, Date.now());
            // The browse rows (every walked market) have their own routes; the hands feed stays small.
            const { markets: browse, ...served } = snap.payload;
            res.json({
                ...served,
                hands: open.hands,
                marketsScanned: Array.isArray(browse) ? browse.length : 0,
                closedSinceScan: open.closedSinceScan,
                awaitingFirstScan: false,
                scan: {
                    ...fresh, running: runtime.running, intervalMinutes: cfg.scanIntervalMinutes,
                    enabled: cfg.scanEnabled, lastError: runtime.lastError ?? unavailable, lastMs: snap.payload.scanMs ?? runtime.lastMs,
                    lastSource: runtime.lastSource, unavailable, schedule: kalshi_scan_cron_1.KALSHI_SCAN_SCHEDULE,
                },
            });
        }
        catch (err) {
            log.error({ err }, 'kalshi snapshot serve failed');
            res.status(503).json({ error: err.message });
        }
    });
    /** The browse rows of the last snapshot still open now, or null before the first scan. */
    async function browseRows() {
        const snap = await (0, kalshi_scan_engine_1.readSnapshot)(pool);
        if (!snap)
            return null;
        const open = (0, kalshi_market_explainer_1.openMarkets)(snap.payload.markets, Date.now());
        return { generatedAt: snap.payload.generatedAt, mayStake: snap.payload.mayStake, gateReason: snap.payload.gateReason,
            calibrationGeneratedAt: snap.payload.calibrationGeneratedAt, rows: open.markets, closedSinceScan: open.closedSinceScan,
            // A snapshot written before 1.7.0 has hands but no browse rows: the next scan fills them.
            needsRescan: !Array.isArray(snap.payload.markets) };
    }
    /** Enforce caller auth, private no-store headers, and caller-override header rejection on summary/export reads. */
    function guardExportRead(req, res) {
        res.setHeader('Cache-Control', 'private, no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        const sub = (0, trading_routes_helpers_1.callerSub)(req);
        if (!sub) {
            res.status(401).json({ error: 'authentication required' });
            return null;
        }
        const override = (0, kalshi_export_1.findCallerOverrideHeader)(req.headers);
        if (override) {
            res.status(400).json({ error: 'caller override header rejected', header: override });
            return null;
        }
        return sub;
    }
    /** Send a private no-store native file attachment response for GET or HEAD export endpoints. */
    function sendAttachment(res, format, baseName, body, exportCount, headOnly) {
        res.setHeader('Cache-Control', 'private, no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Type', format === 'csv' ? 'text/csv; charset=utf-8' : 'application/json; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${baseName}.${format}"`);
        res.setHeader('X-Export-Count', String(exportCount));
        res.setHeader('Content-Length', String(Buffer.byteLength(body, 'utf8')));
        if (headOnly) {
            res.status(200).end();
            return;
        }
        res.status(200).send(body);
    }
    // Browse every market the last scan walked, playable or not, with each row's verdict in words.
    router.get('/markets', async (req, res) => {
        if (!(0, trading_routes_helpers_1.callerSub)(req)) {
            res.status(401).json({ error: 'authentication required' });
            return;
        }
        try {
            const snap = await browseRows();
            if (!snap) {
                res.json({ generatedAt: null, awaitingFirstScan: true, total: 0, shown: 0, categories: [], counts: { playable: 0, fold: 0, notEvaluable: 0 }, markets: [] });
                return;
            }
            const limit = Math.max(1, Math.min(1500, Math.round(Number(req.query.limit)) || 300));
            const strengthOf = (m) => (m.hand ? m.hand.strength : 'not-evaluable');
            const kept = (0, kalshi_export_1.filterAndSortMarkets)(snap.rows, req.query);
            const opts = { mayStake: snap.mayStake, gateReason: snap.gateReason, calibrationGeneratedAt: snap.calibrationGeneratedAt };
            const counts = { playable: 0, fold: 0, notEvaluable: 0 };
            for (const m of snap.rows) {
                const s = strengthOf(m);
                if (s === 'not-evaluable')
                    counts.notEvaluable += 1;
                else if (s === 'fold')
                    counts.fold += 1;
                else
                    counts.playable += 1;
            }
            res.json({
                generatedAt: snap.generatedAt, awaitingFirstScan: false, needsRescan: snap.needsRescan, total: snap.rows.length, shown: Math.min(kept.length, limit), matched: kept.length,
                closedSinceScan: snap.closedSinceScan, mayStake: snap.mayStake, counts,
                categories: Array.from(new Set(snap.rows.map((m) => m.category))).sort(),
                markets: kept.slice(0, limit).map((m) => { const why = (0, kalshi_market_explainer_1.explainMarket)(m, opts); return { ...m, verdict: why.verdict, side: why.side, headline: why.headline }; }),
            });
        }
        catch (err) {
            log.error({ err }, 'kalshi markets serve failed');
            res.status(503).json({ error: err.message });
        }
    });
    /** Serve per-category edge breakdown across open walked markets (GET or HEAD, mounted before /markets/:ticker). */
    async function handleMarketsSummary(req, res, headOnly) {
        if (!guardExportRead(req, res))
            return;
        const valid = (0, kalshi_export_1.validateSummaryQuery)(req.query);
        if (!valid.ok) {
            res.status(400).json({ error: valid.error });
            return;
        }
        try {
            const snap = await browseRows();
            const categories = snap ? (0, kalshi_export_1.summarizeMarketsByCategory)(snap.rows) : [];
            const payload = snap
                ? {
                    generatedAt: snap.generatedAt,
                    awaitingFirstScan: false,
                    needsRescan: snap.needsRescan,
                    total: snap.rows.length,
                    closedSinceScan: snap.closedSinceScan,
                    categories,
                }
                : { generatedAt: null, awaitingFirstScan: true, total: 0, closedSinceScan: 0, categories };
            const body = JSON.stringify(payload);
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.setHeader('X-Export-Count', String(categories.length));
            res.setHeader('Content-Length', String(Buffer.byteLength(body, 'utf8')));
            if (headOnly) {
                res.status(200).end();
                return;
            }
            res.status(200).send(body);
        }
        catch (err) {
            log.error({ err }, 'kalshi markets summary failed');
            res.status(503).json({ error: err.message });
        }
    }
    if (typeof router.head === 'function') {
        router.head('/markets/summary', (req, res) => { void handleMarketsSummary(req, res, true); });
    }
    router.get('/markets/summary', (req, res) => { void handleMarketsSummary(req, res, req.method === 'HEAD'); });
    /** Serve filtered open markets as a native CSV or JSON download (GET or HEAD). */
    async function handleMarketsExport(req, res, headOnly) {
        if (!guardExportRead(req, res))
            return;
        const parsed = (0, kalshi_export_1.validateMarketsExportQuery)(req.query);
        if (!parsed.ok) {
            res.status(400).json({ error: parsed.error });
            return;
        }
        try {
            const snap = await browseRows();
            const kept = snap ? (0, kalshi_export_1.filterAndSortMarkets)(snap.rows, parsed.value).slice(0, parsed.value.limit) : [];
            const body = parsed.value.format === 'csv'
                ? (0, kalshi_export_1.marketsToCsv)(kept)
                : JSON.stringify((0, kalshi_export_1.buildMarketsJsonExport)(kept, snap?.generatedAt ?? null, !snap), null, 2);
            sendAttachment(res, parsed.value.format, 'kalshi-markets', body, kept.length, headOnly);
        }
        catch (err) {
            log.error({ err }, 'kalshi markets export failed');
            res.status(503).json({ error: err.message });
        }
    }
    if (typeof router.head === 'function') {
        router.head('/markets/export', (req, res) => { void handleMarketsExport(req, res, true); });
    }
    router.get('/markets/export', (req, res) => { void handleMarketsExport(req, res, req.method === 'HEAD'); });
    // One market with its full walkthrough: from the snapshot, else read live and priced against the shipped table.
    router.get('/markets/:ticker', async (req, res) => {
        if (!(0, trading_routes_helpers_1.callerSub)(req)) {
            res.status(401).json({ error: 'authentication required' });
            return;
        }
        const ticker = String(req.params.ticker || '').trim().toUpperCase();
        if (!/^[A-Z0-9][A-Z0-9._-]{0,79}$/.test(ticker)) {
            res.status(400).json({ error: 'a Kalshi market ticker is letters, digits, dots and dashes' });
            return;
        }
        try {
            const snap = await browseRows();
            const opts = { mayStake: snap?.mayStake ?? false, gateReason: snap?.gateReason ?? null, calibrationGeneratedAt: snap?.calibrationGeneratedAt ?? null };
            const stored = snap?.rows.find((m) => m.ticker === ticker);
            if (stored) {
                res.json({ source: 'snapshot', generatedAt: snap.generatedAt, market: stored, why: (0, kalshi_market_explainer_1.explainMarket)(stored, opts) });
                return;
            }
            // Not in the last scan: one live read of that market, priced against the shipped table (engine, never a walk).
            const live = await (0, kalshi_scan_engine_1.lookupMarketLive)(ticker, ctx.appPackageDir, pool);
            if (!live.ok) {
                res.status(live.status).json({ error: live.error });
                return;
            }
            res.json({ source: 'live', generatedAt: new Date().toISOString(), market: live.row, why: (0, kalshi_market_explainer_1.explainMarket)(live.row, { ...opts, calibrationGeneratedAt: live.calibrationGeneratedAt }) });
        }
        catch (err) {
            log.error({ err, ticker }, 'kalshi market walkthrough failed');
            res.status(502).json({ error: err.message });
        }
    });
    // Out-of-band refresh ("Scan now"). Answers 202 once its scan has finished inside this request (work
    // after the response would run outside its admission), or 503 with the reason it failed; it is
    // single-flighted in the cron, so double-clicking costs nothing.
    router.post('/scan/run', async (req, res) => {
        const sub = (0, trading_routes_helpers_1.callerSub)(req);
        if (!sub) {
            res.status(401).json({ error: 'authentication required' });
            return;
        }
        const runtime = (0, kalshi_scan_cron_1.scanRuntimeStatus)();
        if (runtime.running) {
            res.status(202).json({ started: false, alreadyRunning: true, startedAt: runtime.startedAt });
            return;
        }
        // Throttled: each manual run is a 60-page walk on a shared ~3 rps public tier, and this route
        // is open to any signed-in user. Unthrottled, a click loop pins the scanner and risks a 429
        // for the whole deployment (self-review, 2026-07-30).
        const gate = (0, kalshi_scan_cron_1.manualRunAllowed)();
        if (!gate.allowed) {
            res.status(429).set('Retry-After', String(gate.retryAfterSeconds)).json({
                started: false, error: `a manual scan ran recently — try again in ${gate.retryAfterSeconds}s`,
                retryAfterSeconds: gate.retryAfterSeconds,
            });
            return;
        }
        log.info({ sub }, 'kalshi manual scan requested');
        const startedAt = new Date().toISOString();
        try {
            // Finished inside this request: work after the response would run outside its admission.
            const payload = await (0, kalshi_scan_cron_1.scanNow)(ctx, 'manual');
            res.status(202).json({ started: true, finished: true, startedAt, generatedAt: payload.generatedAt });
        }
        catch (err) {
            res.status(503).json({ started: false, error: err.message });
        }
    });
    // One scheduled tick (the `background-scan` schedule's target): scans only when the snapshot is due.
    router.post('/scan/tick', async (req, res) => {
        if (!(0, trading_routes_helpers_1.callerSub)(req)) {
            res.status(401).json({ error: 'authentication required' });
            return;
        }
        try {
            const outcome = await (0, kalshi_scan_cron_1.scheduledTick)(ctx, marketReader ? () => (0, kalshi_grade_1.gradeDue)(pool, marketReader) : undefined, calibrator);
            if (!outcome.ran && outcome.reason === 'unavailable') {
                res.status(503).json({ error: 'kalshi_scan_unavailable', detail: outcome.detail });
                return;
            }
            res.json(outcome);
        }
        catch (err) {
            log.error({ err }, 'kalshi scheduled tick failed');
            res.status(502).json({ error: 'kalshi scan failed', detail: err.message });
        }
    });
    /* ─── Settings (the YAML defaults, overridable per deployment + per user) ────── */
    // GET returns the RESOLVED config the caller actually runs under, plus the raw override rows and
    // which keys the caller may edit — so the surface renders exactly the knobs it is allowed to save.
    router.get('/settings', async (req, res) => {
        const sub = (0, trading_routes_helpers_1.callerSub)(req);
        if (!sub) {
            res.status(401).json({ error: 'authentication required' });
            return;
        }
        try {
            const operator = (0, authz_1.isOperator)(req);
            res.json({
                // `schema` is the manifest's own settings.schema — the surface renders the panel FROM the
                // YAML (labels, bounds, scope), so "config lives in the yaml" is literally true here.
                schema: (0, kalshi_scan_engine_1.manifestSettingsSchema)(ctx.appPackageDir),
                config: await (0, kalshi_scan_engine_1.resolveConfig)(ctx, sub),
                deploymentConfig: await (0, kalshi_scan_engine_1.resolveConfig)(ctx, null),
                overrides: {
                    deployment: await (0, kalshi_scan_engine_1.readSettingsRow)(pool, kalshi_scan_engine_1.DEPLOYMENT_SCOPE),
                    user: await (0, kalshi_scan_engine_1.readSettingsRow)(pool, sub),
                },
                editable: { user: (0, kalshi_scan_config_1.keysForScope)('user'), deployment: operator ? (0, kalshi_scan_config_1.keysForScope)('deployment') : [] },
                isOperator: operator,
                alertTopic: kalshi_scan_cron_1.ALERT_TOPIC,
                scan: (0, kalshi_scan_cron_1.scanRuntimeStatus)(),
            });
        }
        catch (err) {
            log.error({ err }, 'kalshi settings read failed');
            res.status(503).json({ error: err.message });
        }
    });
    // PUT saves one scope. The USER scope is always the caller's own row (never a sub from the body);
    // the DEPLOYMENT scope changes how often this deployment scans for everyone, so it is
    // operator-only — a fail-closed 403 rather than a silently-ignored write.
    router.put('/settings', async (req, res) => {
        const sub = (0, trading_routes_helpers_1.callerSub)(req);
        if (!sub) {
            res.status(401).json({ error: 'authentication required' });
            return;
        }
        const body = (req.body || {});
        const scope = body.scope === 'deployment' ? 'deployment' : 'user';
        if (scope === 'deployment' && !(0, authz_1.isOperator)(req)) {
            res.status(403).json({ error: 'the scan cadence is deployment-wide — operator only' });
            return;
        }
        try {
            const stored = await (0, kalshi_scan_engine_1.writeSettingsRow)(pool, scope === 'deployment' ? kalshi_scan_engine_1.DEPLOYMENT_SCOPE : sub, scope, body.settings);
            res.json({ ok: true, scope, stored, config: await (0, kalshi_scan_engine_1.resolveConfig)(ctx, sub) });
        }
        catch (err) {
            log.error({ err, scope }, 'kalshi settings write failed');
            res.status(503).json({ error: err.message });
        }
    });
    /** The caller's own alert history — what the background scan has already told them about. */
    router.get('/alerts', async (req, res) => {
        const sub = (0, trading_routes_helpers_1.callerSub)(req);
        if (!sub) {
            res.status(401).json({ error: 'authentication required' });
            return;
        }
        try {
            const limit = Number(req.query.limit) || 50;
            res.json({ alerts: await (0, kalshi_scan_engine_1.listAlerts)(pool, sub, limit), record: await (0, kalshi_scan_engine_1.alertRecord)(pool, sub) });
        }
        catch (err) {
            log.error({ err }, 'kalshi alerts read failed');
            res.status(503).json({ error: err.message });
        }
    });
    /** Serve the caller's own recorded alert history as a native CSV or JSON attachment. */
    async function handleAlertsExport(req, res, headOnly) {
        const sub = guardExportRead(req, res);
        if (!sub)
            return;
        const parsed = (0, kalshi_export_1.validateAlertsExportQuery)(req.query);
        if (!parsed.ok) {
            res.status(400).json({ error: parsed.error });
            return;
        }
        try {
            const [alerts, record] = await Promise.all([(0, kalshi_scan_engine_1.listAlerts)(pool, sub, parsed.value.limit), (0, kalshi_scan_engine_1.alertRecord)(pool, sub)]);
            const body = parsed.value.format === 'csv'
                ? (0, kalshi_export_1.alertsToCsv)(alerts)
                : JSON.stringify((0, kalshi_export_1.buildAlertsJsonExport)(alerts, record), null, 2);
            sendAttachment(res, parsed.value.format, 'kalshi-alerts', body, alerts.length, headOnly);
        }
        catch (err) {
            log.error({ err }, 'kalshi alerts export failed');
            res.status(503).json({ error: err.message });
        }
    }
    if (typeof router.head === 'function') {
        router.head('/alerts/export', (req, res) => { void handleAlertsExport(req, res, true); });
    }
    router.get('/alerts/export', (req, res) => { void handleAlertsExport(req, res, req.method === 'HEAD'); });
    // "POPS": price since announced, for the caller's OPEN alerts only — a settled market has an
    // outcome, not a move. Deliberately a SEPARATE read from /alerts: this one talks to Kalshi, and
    // the alert table must render instantly whether or not the exchange answers. Bounded, spaced and
    // cached in kalshi-pops (the public tier is ~3 rps and the background scan already spends it);
    // a per-market failure is counted in `unavailable`, never thrown.
    router.get('/alerts/pops', async (req, res) => {
        const sub = (0, trading_routes_helpers_1.callerSub)(req);
        if (!sub) {
            res.status(401).json({ error: 'authentication required' });
            return;
        }
        try {
            const limit = Number(req.query.limit) || 50;
            const open = await (0, kalshi_pops_1.readOpenAlerts)(pool, sub, kalshi_scan_engine_1.SCAN_STRATEGY, limit);
            res.json(await (0, kalshi_pops_1.fetchPops)(open, prediction_markets_1.getCandles, {
                cache: popCache,
                onError: (err, ticker) => log.error({ err, ticker }, 'kalshi pop candle read failed'),
            }));
        }
        catch (err) {
            log.error({ err }, 'kalshi pops read failed');
            res.status(503).json({ error: err.message });
        }
    });
    // THE TRENDS READ. The ledger as a trader watches it — every strategy's cumulative P&L (one
    // contract per pick), rolling hit rate against rolling breakeven, when each forward test reaches
    // its verdict, and the four books. Only SELECTs; `days` bounds the window (default: everything).
    router.get('/trends', async (req, res) => {
        if (!(0, trading_routes_helpers_1.callerSub)(req)) {
            res.status(401).json({ error: 'authentication required' });
            return;
        }
        try {
            const days = Number(req.query.days);
            res.json(await (0, kalshi_trends_1.trendSeries)(pool, {
                sinceDays: Number.isFinite(days) && days > 0 ? Math.min(365, Math.floor(days)) : null,
                bankrollStart: (0, kalshi_trends_1.paperBankrollStart)(),
            }));
        }
        catch (err) {
            log.error({ err }, 'kalshi trends failed');
            res.status(503).json({ error: err.message });
        }
    });
    // Where the ledger stands: what is past its close and ungraded, what is still open, what is graded.
    router.get('/grade', async (req, res) => {
        if (!(0, trading_routes_helpers_1.callerSub)(req)) {
            res.status(401).json({ error: 'authentication required' });
            return;
        }
        try {
            res.json(await (0, kalshi_grade_1.gradingSummary)(pool));
        }
        catch (err) {
            log.error({ err }, 'kalshi grading summary failed');
            res.status(503).json({ error: err.message });
        }
    });
    // Grade what is past its close from Kalshi's public results. One call fits the kernel's 60 seconds; a long
    // list is walked by calling again with the `lastTicker` the run returned.
    router.post('/grade', async (req, res) => {
        if (!(0, trading_routes_helpers_1.callerSub)(req)) {
            res.status(401).json({ error: 'authentication required' });
            return;
        }
        if (!marketReader) {
            res.status(503).json({ error: 'kalshi_market_reader_unavailable', detail: 'This installation has no Kalshi market reader, so results cannot be looked up here.' });
            return;
        }
        const after = typeof (req.body || {}).after === 'string' ? String(req.body.after).slice(0, 200) : undefined;
        try {
            const run = await (0, kalshi_grade_1.gradeDue)(pool, marketReader, { after });
            if (run.error)
                log.warn({ error: run.error }, 'kalshi grading could not reach Kalshi');
            res.json({ run, summary: await (0, kalshi_grade_1.gradingSummary)(pool) });
        }
        catch (err) {
            log.error({ err }, 'kalshi grading failed');
            res.status(502).json({ error: 'kalshi grading failed', detail: err.message });
        }
    });
    router.get('/scorecard', async (req, res) => {
        if (!(0, trading_routes_helpers_1.callerSub)(req)) {
            res.status(401).json({ error: 'authentication required' });
            return;
        }
        try {
            res.json({ minGraded: Number(process.env.KALSHI_MIN_GRADED) || 30, strategies: await (0, prediction_markets_1.getScorecard)(pool) });
        }
        catch (err) {
            log.error({ err }, 'kalshi scorecard failed');
            res.status(503).json({ error: err.message });
        }
    });
    router.get('/calibration', async (req, res) => {
        if (!(0, trading_routes_helpers_1.callerSub)(req)) {
            res.status(401).json({ error: 'authentication required' });
            return;
        }
        const { table, mtime, source } = await (0, kalshi_scan_engine_1.readCalibration)(pool, ctx.appPackageDir);
        if (!table) {
            res.status(503).json({ error: (0, kalshi_scan_engine_1.calibrationMissing)(ctx.appPackageDir) });
            return;
        }
        res.json({ mtime, source, table });
    });
    router.get('/status', async (req, res) => {
        const sub = (0, trading_routes_helpers_1.callerSub)(req);
        if (!sub) {
            res.status(401).json({ error: 'authentication required' });
            return;
        }
        try {
            const { table, mtime, source } = await (0, kalshi_scan_engine_1.readCalibration)(pool, ctx.appPackageDir);
            const cfg = await (0, kalshi_scan_engine_1.resolveConfig)(ctx, sub);
            const snap = await (0, kalshi_scan_engine_1.readSnapshot)(pool);
            const runtime = (0, kalshi_scan_cron_1.scanRuntimeStatus)();
            res.json({
                exchangeActive: await (0, prediction_markets_1.exchangeTradingActive)().catch(() => false),
                calibration: table ? { generatedAt: table.generatedAt, fileMtime: mtime, source, sampleCounts: table.sampleCounts } : null,
                // Kept for compatibility with the surface's older field name; the snapshot IS the cache now.
                scanCachedAt: snap?.generatedAt ?? null,
                scan: {
                    ...(0, kalshi_scan_config_1.scanFreshness)(snap?.generatedAt ?? null, cfg, Date.now()),
                    enabled: cfg.scanEnabled, intervalMinutes: cfg.scanIntervalMinutes,
                    running: runtime.running, lastMs: snap?.payload.scanMs ?? runtime.lastMs,
                    lastError: runtime.lastError, lastSource: runtime.lastSource, cyclesRun: runtime.cyclesRun,
                    unavailable: (0, kalshi_scan_engine_1.scanUnavailableReason)(ctx.appPackageDir),
                },
                notify: { jarvis: cfg.notifyJarvis, outward: cfg.notifyOutward, topic: kalshi_scan_cron_1.ALERT_TOPIC },
                liveOrdersEnabled: (0, prediction_markets_1.kalshiLiveOrdersEnabled)(),
            });
        }
        catch (err) {
            log.error({ err }, 'kalshi status failed');
            res.status(503).json({ error: err.message });
        }
    });
    /* ─── Phase 2: portfolio + confirm-gated orders (ADR-094) ───────────────────── */
    router.get('/portfolio', async (req, res) => {
        const r = await resolveCreds(pool, req, res);
        if (!r)
            return;
        try {
            res.json(await (0, prediction_markets_1.getKalshiPortfolio)(r.creds));
        }
        catch (err) {
            log.error({ err }, 'kalshi portfolio fetch failed');
            res.status(502).json({ error: err.message });
        }
    });
    router.post('/orders', async (req, res) => {
        const r = await resolveCreds(pool, req, res);
        if (!r)
            return;
        const body = (req.body || {});
        const refusal = (0, prediction_markets_1.validateOrderRequest)(body);
        if (refusal) {
            res.status(400).json({ error: refusal });
            return;
        }
        const order = body;
        try {
            // The live gate reads the key's DETECTED exchange (a balance read primes the cache) —
            // never a client-supplied flag. Default posture: demo-only.
            const snapshot = await (0, prediction_markets_1.getKalshiPortfolio)(r.creds);
            if (snapshot.env === 'live' && !(0, prediction_markets_1.kalshiLiveOrdersEnabled)()) {
                // A BLOCKED order is a real event: log it AND audit it. Returning 403 silently meant the
                // operator clicked Bet twice, saw nothing in the logs or the ledger, and reasonably
                // concluded the app was broken (2026-07-14). An audit trail that omits refusals lies.
                const reason = 'live-exchange orders are disabled (KALSHI_LIVE_ENABLED is off). Your default Kalshi connection is the LIVE account — save the DEMO key on /utilities and click "make default" to paper-trade.';
                log.warn({ sub: r.sub, ticker: order.ticker, side: order.side, count: order.count, env: snapshot.env }, 'kalshi order BLOCKED by the live-money gate');
                await pool.query(`INSERT INTO kalshi_orders (user_sub, env, ticker, side, action, count, limit_price_cents, client_order_id, kalshi_status, hand_snapshot, error)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'blocked',$9,$10)`, [r.sub, snapshot.env, order.ticker, order.side, order.action, order.count, order.priceCents,
                    crypto.randomUUID(), body.handSnapshot ? JSON.stringify(body.handSnapshot) : null, reason]).catch((e) => log.error({ err: e }, 'kalshi blocked-order audit insert failed'));
                res.status(403).json({ error: reason, env: snapshot.env, blocked: true });
                return;
            }
            const clientOrderId = crypto.randomUUID();
            let placed;
            try {
                placed = await (0, prediction_markets_1.placeKalshiOrder)(r.creds, order, clientOrderId);
            }
            catch (err) {
                await pool.query(`INSERT INTO kalshi_orders (user_sub, env, ticker, side, action, count, limit_price_cents, client_order_id, kalshi_status, hand_snapshot, error)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'rejected',$9,$10)`, [r.sub, snapshot.env, order.ticker, order.side, order.action, order.count, order.priceCents, clientOrderId,
                    body.handSnapshot ? JSON.stringify(body.handSnapshot) : null, err.message.slice(0, 500)]).catch((e) => log.error({ err: e }, 'kalshi order audit insert failed (rejection path)'));
                throw err;
            }
            await pool.query(`INSERT INTO kalshi_orders (user_sub, env, ticker, side, action, count, limit_price_cents, client_order_id, kalshi_order_id, kalshi_status, hand_snapshot)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`, [r.sub, snapshot.env, order.ticker, order.side, order.action, order.count, order.priceCents, clientOrderId,
                placed.orderId, placed.status, body.handSnapshot ? JSON.stringify(body.handSnapshot) : null]).catch((e) => log.error({ err: e }, 'kalshi order audit insert failed'));
            res.json({ env: snapshot.env, order: placed });
        }
        catch (err) {
            log.error({ err, ticker: order.ticker }, 'kalshi order placement failed');
            res.status(502).json({ error: err.message });
        }
    });
    router.delete('/orders/:orderId', async (req, res) => {
        const r = await resolveCreds(pool, req, res);
        if (!r)
            return;
        try {
            const order = await (0, prediction_markets_1.cancelKalshiOrder)(r.creds, String(req.params.orderId));
            await pool.query(`UPDATE kalshi_orders SET kalshi_status = $1 WHERE kalshi_order_id = $2 AND user_sub = $3`, [order.status || 'canceled', order.orderId, r.sub]).catch((e) => log.error({ err: e }, 'kalshi order audit update failed'));
            res.json({ order });
        }
        catch (err) {
            log.error({ err, orderId: req.params.orderId }, 'kalshi order cancel failed');
            res.status(502).json({ error: err.message });
        }
    });
    router.get('/orders/history', async (req, res) => {
        const sub = (0, trading_routes_helpers_1.callerSub)(req);
        if (!sub) {
            res.status(401).json({ error: 'authentication required' });
            return;
        }
        try {
            const { rows } = await pool.query(`SELECT env, ticker, side, action, count, limit_price_cents, kalshi_order_id, kalshi_status, error, created_at
         FROM kalshi_orders WHERE user_sub = $1 ORDER BY created_at DESC LIMIT 100`, [sub]);
            res.json({ orders: rows });
        }
        catch (err) {
            res.status(503).json({ error: err.message });
        }
    });
    (0, kalshi_approvals_read_1.registerKalshiApprovalsReadRoutes)(router, pool, log);
    return router;
}
