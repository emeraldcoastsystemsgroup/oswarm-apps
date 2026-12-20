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

import { Router, type Request, type Response } from 'express';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import type { Pool } from 'pg';
import { createChildLogger } from '@/shared/logger';
import type { AppContext } from '@/app/composition/app-context';
import type { KalshiOrderRequest } from '@/features/prediction-markets';
import {
  cancelKalshiOrder, exchangeTradingActive, getCandles, getKalshiPortfolio, getScorecard, kalshiGet,
  kalshiLiveOrdersEnabled, normalizeMarket, parseKalshiSecret, placeKalshiOrder, validateOrderRequest,
} from '@/features/prediction-markets';
import { getValidAccessToken } from '@/app/routes/connectors-routes';
import { callerSub, servePage } from '@/app/routes/trading-routes-helpers';
import { isOperator } from '@/shared/middleware/authz';
import {
  DEPLOYMENT_SCOPE, SCAN_STRATEGY, alertRecord, calibrationMissing, listAlerts, lookupMarketLive, manifestSettingsSchema,
  readCalibration, readSettingsRow, readSnapshot, resolveConfig, scanUnavailableReason, writeSettingsRow,
} from './kalshi-scan-engine';
import { scanFreshness, keysForScope, openHands } from './kalshi-scan-config';
import { explainMarket, openMarkets, type BrowseMarket } from './kalshi-market-explainer';
import { paperBankrollStart, trendSeries } from './kalshi-trends';
import { createPopCache, fetchPops, readOpenAlerts } from './kalshi-pops';
import { gradeDue, gradingSummary, type MarketReader } from './kalshi-grade';
import {
  ALERT_TOPIC, KALSHI_SCAN_SCHEDULE, manualRunAllowed, scanNow, scanRuntimeStatus, scheduledTick, type CalibrationTurn,
} from './kalshi-scan-cron';
import { registerKalshiApprovalsReadRoutes } from './kalshi-approvals-read';
import {
  alertsToCsv,
  buildAlertsJsonExport,
  buildMarketsJsonExport,
  filterAndSortMarkets,
  findCallerOverrideHeader,
  marketsToCsv,
  summarizeMarketsByCategory,
  validateAlertsExportQuery,
  validateMarketsExportQuery,
  validateSummaryQuery,
} from './kalshi-export';

/** One turn of the calibration rebuild over the caller's own tables (lib/kalshi-calibration-store.js). */
const calibrationStore = require('../lib/kalshi-calibration-store') as {
  rebuildTurn(pool: AppContext['pool'], io: { get: (path: string) => Promise<unknown>; normalize: (market: unknown) => unknown;
    candles: (series: string, ticker: string, startTs: number, endTs: number, minutes: number) => Promise<unknown[]> },
    options: { budgetMs: number }): Promise<CalibrationTurn>;
};

const log = createChildLogger({ module: 'kalshi-routes' });

/**
 * ONE pop cache per process. It memoizes priced markets AND carries the rate-limit clock, so two
 * surfaces opened at once queue behind each other instead of both bursting the shared public tier.
 */
const popCache = createPopCache();

/** Load-time-only fallback for frameworks predating ctx.appPackageDir (D10). */
const LOAD_TIME_PACKAGE_DIR = process.env.OSHAL_APP_PACKAGE_DIR || '';

/**
 * @description Resolve the package tools/ directory holding the bundled surface (kalshi.html):
 * ctx.appPackageDir (captured at factory time per D10), the load-time env fallback, then a
 * relative fallback for running the built routes/ next to src-routes/ (tests, local checks).
 * @param appPackageDir - This package's directory from the per-package context.
 * @returns The first candidate dir containing kalshi.html (or the last candidate for sendFile's 404 path).
 */
function surfaceDir(appPackageDir: string | undefined): string {
  const candidates = [
    appPackageDir ? path.join(appPackageDir, 'tools') : '',
    LOAD_TIME_PACKAGE_DIR ? path.join(LOAD_TIME_PACKAGE_DIR, 'tools') : '',
    path.resolve(__dirname, '../tools'),
  ].filter(Boolean) as string[];
  return candidates.find((d) => fs.existsSync(path.join(d, 'kalshi.html'))) || candidates[candidates.length - 1];
}

/** Self-heal the audit table (mirrors the trading routes' ensureSchema pattern; migration 074 is
 *  the framework-bootstrap copy of the same DDL — this package ships a migrations/ copy too). */
async function ensureKalshiSchema(pool: Pool): Promise<void> {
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
async function resolveCreds(pool: Pool, req: Request, res: Response): Promise<{ sub: string; creds: ReturnType<typeof parseKalshiSecret> } | null> {
  const sub = callerSub(req);
  if (!sub) { res.status(401).json({ error: 'authentication required' }); return null; }
  const secret = await getValidAccessToken(pool, sub, 'kalshi').catch(() => null);
  if (!secret) { res.status(409).json({ error: 'no Kalshi connection — paste your API key on /utilities first', connected: false }); return null; }
  try {
    return { sub, creds: parseKalshiSecret(secret) };
  } catch (err) {
    res.status(500).json({ error: `stored Kalshi secret unusable: ${(err as Error).message}` });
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
export function createKalshiRoutes(ctx: AppContext): Router {
  const pool = ctx.pool;
  // Kalshi's public market data, which grading reads results from. An installation without the reader says so.
  const marketReader: MarketReader | null = typeof kalshiGet === 'function' ? (path) => kalshiGet(path) : null;
  // The tick's calibration turn reads Kalshi through the same throttled reader, and needs its market and price readers too.
  const calibrator = marketReader && typeof normalizeMarket === 'function' && typeof getCandles === 'function'
    ? (budgetMs: number) => calibrationStore.rebuildTurn(pool, { get: marketReader, normalize: normalizeMarket as (market: unknown) => unknown,
      candles: getCandles as (series: string, ticker: string, startTs: number, endTs: number, minutes: number) => Promise<unknown[]> }, { budgetMs })
    : undefined;
  const toolsDir = surfaceDir(ctx.appPackageDir);
  const router = Router();
  ensureKalshiSchema(pool).catch((err) => log.error({ err }, 'kalshi schema ensure failed'));
  // No background timer: the scan runs only inside an admitted request (POST /scan/tick, which the
  // manifest's `background-scan` schedule fires as the person who activated it, or "Scan now").

  router.get('/', servePage(toolsDir, 'kalshi.html'));
  router.get('/ui', servePage(toolsDir, 'kalshi.html'));

  // THE SNAPSHOT READ. Never scans, never blocks: the poller owns the feed walk. Before the first
  // scan lands the answer is an honest 200 with `hands: []` + `awaitingFirstScan` — an EMPTY table
  // on this surface means "the evaluator folded everything", so a not-yet-scanned state must say
  // which of the two it is rather than borrowing the fold's wording.
  router.get('/scan', async (req: Request, res: Response) => {
    if (!callerSub(req)) { res.status(401).json({ error: 'authentication required' }); return; }
    try {
      const cfg = await resolveConfig(ctx, callerSub(req));
      const snap = await readSnapshot(pool);
      const runtime = scanRuntimeStatus();
      const fresh = scanFreshness(snap?.generatedAt ?? null, cfg, Date.now());
      // Why a scan cannot run on this installation, shown before any tick has tried and failed.
      const unavailable = scanUnavailableReason(ctx.appPackageDir);
      if (!snap) {
        const calib = await readCalibration(pool, ctx.appPackageDir);
        res.json({
          generatedAt: null, hands: [], evaluable: 0, openPaged: 0, scorecard: [], awaitingFirstScan: true,
          exchangeActive: false, calibrationGeneratedAt: calib.table?.generatedAt ?? null, calibrationFileMtime: calib.mtime,
          strategy: 'calibration', mayStake: false,
          gateReason: unavailable ?? 'the background scan has not produced its first snapshot yet',
          scan: { ...fresh, running: runtime.running, intervalMinutes: cfg.scanIntervalMinutes, enabled: cfg.scanEnabled, lastError: runtime.lastError ?? unavailable, unavailable, schedule: KALSHI_SCAN_SCHEDULE },
        });
        return;
      }
      // A market that closed after the snapshot was taken is no longer a hand: serving it put
      // closed markets in the table and in the concierge's recommendations.
      const open = openHands(snap.payload.hands, Date.now());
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
          lastSource: runtime.lastSource, unavailable, schedule: KALSHI_SCAN_SCHEDULE,
        },
      });
    } catch (err) {
      log.error({ err }, 'kalshi snapshot serve failed');
      res.status(503).json({ error: (err as Error).message });
    }
  });

  /** The browse rows of the last snapshot still open now, or null before the first scan. */
  async function browseRows(): Promise<{ generatedAt: string; mayStake: boolean; gateReason: string | null; calibrationGeneratedAt: string | null; rows: BrowseMarket[]; closedSinceScan: number; needsRescan: boolean } | null> {
    const snap = await readSnapshot(pool);
    if (!snap) return null;
    const open = openMarkets(snap.payload.markets, Date.now());
    return { generatedAt: snap.payload.generatedAt, mayStake: snap.payload.mayStake, gateReason: snap.payload.gateReason,
      calibrationGeneratedAt: snap.payload.calibrationGeneratedAt, rows: open.markets, closedSinceScan: open.closedSinceScan,
      // A snapshot written before 1.7.0 has hands but no browse rows: the next scan fills them.
      needsRescan: !Array.isArray(snap.payload.markets) };
  }

  /** Enforce caller auth, private no-store headers, and caller-override header rejection on summary/export reads. */
  function guardExportRead(req: Request, res: Response): string | null {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const sub = callerSub(req);
    if (!sub) { res.status(401).json({ error: 'authentication required' }); return null; }
    const override = findCallerOverrideHeader(req.headers as Record<string, unknown>);
    if (override) { res.status(400).json({ error: 'caller override header rejected', header: override }); return null; }
    return sub;
  }

  /** Send a private no-store native file attachment response for GET or HEAD export endpoints. */
  function sendAttachment(
    res: Response,
    format: 'csv' | 'json',
    baseName: string,
    body: string,
    exportCount: number,
    headOnly: boolean,
  ): void {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', format === 'csv' ? 'text/csv; charset=utf-8' : 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${baseName}.${format}"`);
    res.setHeader('X-Export-Count', String(exportCount));
    res.setHeader('Content-Length', String(Buffer.byteLength(body, 'utf8')));
    if (headOnly) { res.status(200).end(); return; }
    res.status(200).send(body);
  }

  // Browse every market the last scan walked, playable or not, with each row's verdict in words.
  router.get('/markets', async (req: Request, res: Response) => {
    if (!callerSub(req)) { res.status(401).json({ error: 'authentication required' }); return; }
    try {
      const snap = await browseRows();
      if (!snap) { res.json({ generatedAt: null, awaitingFirstScan: true, total: 0, shown: 0, categories: [], counts: { playable: 0, fold: 0, notEvaluable: 0 }, markets: [] }); return; }
      const limit = Math.max(1, Math.min(1500, Math.round(Number(req.query.limit)) || 300));
      const strengthOf = (m: BrowseMarket) => (m.hand ? m.hand.strength : 'not-evaluable');
      const kept = filterAndSortMarkets(snap.rows, req.query as Record<string, unknown>);
      const opts = { mayStake: snap.mayStake, gateReason: snap.gateReason, calibrationGeneratedAt: snap.calibrationGeneratedAt };
      const counts = { playable: 0, fold: 0, notEvaluable: 0 };
      for (const m of snap.rows) { const s = strengthOf(m); if (s === 'not-evaluable') counts.notEvaluable += 1; else if (s === 'fold') counts.fold += 1; else counts.playable += 1; }
      res.json({
        generatedAt: snap.generatedAt, awaitingFirstScan: false, needsRescan: snap.needsRescan, total: snap.rows.length, shown: Math.min(kept.length, limit), matched: kept.length,
        closedSinceScan: snap.closedSinceScan, mayStake: snap.mayStake, counts,
        categories: Array.from(new Set(snap.rows.map((m) => m.category))).sort(),
        markets: kept.slice(0, limit).map((m) => { const why = explainMarket(m, opts); return { ...m, verdict: why.verdict, side: why.side, headline: why.headline }; }),
      });
    } catch (err) {
      log.error({ err }, 'kalshi markets serve failed');
      res.status(503).json({ error: (err as Error).message });
    }
  });

  /** Serve per-category edge breakdown across open walked markets (GET or HEAD, mounted before /markets/:ticker). */
  async function handleMarketsSummary(req: Request, res: Response, headOnly: boolean): Promise<void> {
    if (!guardExportRead(req, res)) return;
    const valid = validateSummaryQuery(req.query as Record<string, unknown>);
    if (!valid.ok) { res.status(400).json({ error: valid.error }); return; }
    try {
      const snap = await browseRows();
      const categories = snap ? summarizeMarketsByCategory(snap.rows) : [];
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
      if (headOnly) { res.status(200).end(); return; }
      res.status(200).send(body);
    } catch (err) {
      log.error({ err }, 'kalshi markets summary failed');
      res.status(503).json({ error: (err as Error).message });
    }
  }
  if (typeof router.head === 'function') {
    router.head('/markets/summary', (req: Request, res: Response) => { void handleMarketsSummary(req, res, true); });
  }
  router.get('/markets/summary', (req: Request, res: Response) => { void handleMarketsSummary(req, res, req.method === 'HEAD'); });

  /** Serve filtered open markets as a native CSV or JSON download (GET or HEAD). */
  async function handleMarketsExport(req: Request, res: Response, headOnly: boolean): Promise<void> {
    if (!guardExportRead(req, res)) return;
    const parsed = validateMarketsExportQuery(req.query as Record<string, unknown>);
    if (!parsed.ok) { res.status(400).json({ error: parsed.error }); return; }
    try {
      const snap = await browseRows();
      const kept = snap ? filterAndSortMarkets(snap.rows, parsed.value).slice(0, parsed.value.limit) : [];
      const body = parsed.value.format === 'csv'
        ? marketsToCsv(kept)
        : JSON.stringify(buildMarketsJsonExport(kept, snap?.generatedAt ?? null, !snap), null, 2);
      sendAttachment(res, parsed.value.format, 'kalshi-markets', body, kept.length, headOnly);
    } catch (err) {
      log.error({ err }, 'kalshi markets export failed');
      res.status(503).json({ error: (err as Error).message });
    }
  }
  if (typeof router.head === 'function') {
    router.head('/markets/export', (req: Request, res: Response) => { void handleMarketsExport(req, res, true); });
  }
  router.get('/markets/export', (req: Request, res: Response) => { void handleMarketsExport(req, res, req.method === 'HEAD'); });

  // One market with its full walkthrough: from the snapshot, else read live and priced against the shipped table.
  router.get('/markets/:ticker', async (req: Request, res: Response) => {
    if (!callerSub(req)) { res.status(401).json({ error: 'authentication required' }); return; }
    const ticker = String(req.params.ticker || '').trim().toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9._-]{0,79}$/.test(ticker)) { res.status(400).json({ error: 'a Kalshi market ticker is letters, digits, dots and dashes' }); return; }
    try {
      const snap = await browseRows();
      const opts = { mayStake: snap?.mayStake ?? false, gateReason: snap?.gateReason ?? null, calibrationGeneratedAt: snap?.calibrationGeneratedAt ?? null };
      const stored = snap?.rows.find((m) => m.ticker === ticker);
      if (stored) { res.json({ source: 'snapshot', generatedAt: snap!.generatedAt, market: stored, why: explainMarket(stored, opts) }); return; }
      // Not in the last scan: one live read of that market, priced against the shipped table (engine, never a walk).
      const live = await lookupMarketLive(ticker, ctx.appPackageDir, pool);
      if (!live.ok) { res.status(live.status).json({ error: live.error }); return; }
      res.json({ source: 'live', generatedAt: new Date().toISOString(), market: live.row, why: explainMarket(live.row, { ...opts, calibrationGeneratedAt: live.calibrationGeneratedAt }) });
    } catch (err) {
      log.error({ err, ticker }, 'kalshi market walkthrough failed');
      res.status(502).json({ error: (err as Error).message });
    }
  });

  // Out-of-band refresh ("Scan now"). Answers 202 once its scan has finished inside this request (work
  // after the response would run outside its admission), or 503 with the reason it failed; it is
  // single-flighted in the cron, so double-clicking costs nothing.
  router.post('/scan/run', async (req: Request, res: Response) => {
    const sub = callerSub(req);
    if (!sub) { res.status(401).json({ error: 'authentication required' }); return; }
    const runtime = scanRuntimeStatus();
    if (runtime.running) {
      res.status(202).json({ started: false, alreadyRunning: true, startedAt: runtime.startedAt });
      return;
    }
    // Throttled: each manual run is a 60-page walk on a shared ~3 rps public tier, and this route
    // is open to any signed-in user. Unthrottled, a click loop pins the scanner and risks a 429
    // for the whole deployment (self-review, 2026-07-30).
    const gate = manualRunAllowed();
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
      const payload = await scanNow(ctx, 'manual');
      res.status(202).json({ started: true, finished: true, startedAt, generatedAt: payload.generatedAt });
    } catch (err) {
      res.status(503).json({ started: false, error: (err as Error).message });
    }
  });

  // One scheduled tick (the `background-scan` schedule's target): scans only when the snapshot is due.
  router.post('/scan/tick', async (req: Request, res: Response) => {
    if (!callerSub(req)) { res.status(401).json({ error: 'authentication required' }); return; }
    try {
      const outcome = await scheduledTick(ctx, marketReader ? () => gradeDue(pool, marketReader) : undefined, calibrator);
      if (!outcome.ran && outcome.reason === 'unavailable') { res.status(503).json({ error: 'kalshi_scan_unavailable', detail: outcome.detail }); return; }
      res.json(outcome);
    } catch (err) {
      log.error({ err }, 'kalshi scheduled tick failed');
      res.status(502).json({ error: 'kalshi scan failed', detail: (err as Error).message });
    }
  });

  /* ─── Settings (the YAML defaults, overridable per deployment + per user) ────── */

  // GET returns the RESOLVED config the caller actually runs under, plus the raw override rows and
  // which keys the caller may edit — so the surface renders exactly the knobs it is allowed to save.
  router.get('/settings', async (req: Request, res: Response) => {
    const sub = callerSub(req);
    if (!sub) { res.status(401).json({ error: 'authentication required' }); return; }
    try {
      const operator = isOperator(req);
      res.json({
        // `schema` is the manifest's own settings.schema — the surface renders the panel FROM the
        // YAML (labels, bounds, scope), so "config lives in the yaml" is literally true here.
        schema: manifestSettingsSchema(ctx.appPackageDir),
        config: await resolveConfig(ctx, sub),
        deploymentConfig: await resolveConfig(ctx, null),
        overrides: {
          deployment: await readSettingsRow(pool, DEPLOYMENT_SCOPE),
          user: await readSettingsRow(pool, sub),
        },
        editable: { user: keysForScope('user'), deployment: operator ? keysForScope('deployment') : [] },
        isOperator: operator,
        alertTopic: ALERT_TOPIC,
        scan: scanRuntimeStatus(),
      });
    } catch (err) {
      log.error({ err }, 'kalshi settings read failed');
      res.status(503).json({ error: (err as Error).message });
    }
  });

  // PUT saves one scope. The USER scope is always the caller's own row (never a sub from the body);
  // the DEPLOYMENT scope changes how often this deployment scans for everyone, so it is
  // operator-only — a fail-closed 403 rather than a silently-ignored write.
  router.put('/settings', async (req: Request, res: Response) => {
    const sub = callerSub(req);
    if (!sub) { res.status(401).json({ error: 'authentication required' }); return; }
    const body = (req.body || {}) as { scope?: string; settings?: unknown };
    const scope = body.scope === 'deployment' ? 'deployment' : 'user';
    if (scope === 'deployment' && !isOperator(req)) {
      res.status(403).json({ error: 'the scan cadence is deployment-wide — operator only' });
      return;
    }
    try {
      const stored = await writeSettingsRow(pool, scope === 'deployment' ? DEPLOYMENT_SCOPE : sub, scope, body.settings);
      res.json({ ok: true, scope, stored, config: await resolveConfig(ctx, sub) });
    } catch (err) {
      log.error({ err, scope }, 'kalshi settings write failed');
      res.status(503).json({ error: (err as Error).message });
    }
  });

  /** The caller's own alert history — what the background scan has already told them about. */
  router.get('/alerts', async (req: Request, res: Response) => {
    const sub = callerSub(req);
    if (!sub) { res.status(401).json({ error: 'authentication required' }); return; }
    try {
      const limit = Number(req.query.limit) || 50;
      res.json({ alerts: await listAlerts(pool, sub, limit), record: await alertRecord(pool, sub) });
    } catch (err) {
      log.error({ err }, 'kalshi alerts read failed');
      res.status(503).json({ error: (err as Error).message });
    }
  });

  /** Serve the caller's own recorded alert history as a native CSV or JSON attachment. */
  async function handleAlertsExport(req: Request, res: Response, headOnly: boolean): Promise<void> {
    const sub = guardExportRead(req, res);
    if (!sub) return;
    const parsed = validateAlertsExportQuery(req.query as Record<string, unknown>);
    if (!parsed.ok) { res.status(400).json({ error: parsed.error }); return; }
    try {
      const [alerts, record] = await Promise.all([listAlerts(pool, sub, parsed.value.limit), alertRecord(pool, sub)]);
      const body = parsed.value.format === 'csv'
        ? alertsToCsv(alerts)
        : JSON.stringify(buildAlertsJsonExport(alerts, record), null, 2);
      sendAttachment(res, parsed.value.format, 'kalshi-alerts', body, alerts.length, headOnly);
    } catch (err) {
      log.error({ err }, 'kalshi alerts export failed');
      res.status(503).json({ error: (err as Error).message });
    }
  }
  if (typeof router.head === 'function') {
    router.head('/alerts/export', (req: Request, res: Response) => { void handleAlertsExport(req, res, true); });
  }
  router.get('/alerts/export', (req: Request, res: Response) => { void handleAlertsExport(req, res, req.method === 'HEAD'); });

  // "POPS": price since announced, for the caller's OPEN alerts only — a settled market has an
  // outcome, not a move. Deliberately a SEPARATE read from /alerts: this one talks to Kalshi, and
  // the alert table must render instantly whether or not the exchange answers. Bounded, spaced and
  // cached in kalshi-pops (the public tier is ~3 rps and the background scan already spends it);
  // a per-market failure is counted in `unavailable`, never thrown.
  router.get('/alerts/pops', async (req: Request, res: Response) => {
    const sub = callerSub(req);
    if (!sub) { res.status(401).json({ error: 'authentication required' }); return; }
    try {
      const limit = Number(req.query.limit) || 50;
      const open = await readOpenAlerts(pool, sub, SCAN_STRATEGY, limit);
      res.json(await fetchPops(open, getCandles, {
        cache: popCache,
        onError: (err, ticker) => log.error({ err, ticker }, 'kalshi pop candle read failed'),
      }));
    } catch (err) {
      log.error({ err }, 'kalshi pops read failed');
      res.status(503).json({ error: (err as Error).message });
    }
  });

  // THE TRENDS READ. The ledger as a trader watches it — every strategy's cumulative P&L (one
  // contract per pick), rolling hit rate against rolling breakeven, when each forward test reaches
  // its verdict, and the four books. Only SELECTs; `days` bounds the window (default: everything).
  router.get('/trends', async (req: Request, res: Response) => {
    if (!callerSub(req)) { res.status(401).json({ error: 'authentication required' }); return; }
    try {
      const days = Number(req.query.days);
      res.json(await trendSeries(pool, {
        sinceDays: Number.isFinite(days) && days > 0 ? Math.min(365, Math.floor(days)) : null,
        bankrollStart: paperBankrollStart(),
      }));
    } catch (err) {
      log.error({ err }, 'kalshi trends failed');
      res.status(503).json({ error: (err as Error).message });
    }
  });

  // Where the ledger stands: what is past its close and ungraded, what is still open, what is graded.
  router.get('/grade', async (req: Request, res: Response) => {
    if (!callerSub(req)) { res.status(401).json({ error: 'authentication required' }); return; }
    try {
      res.json(await gradingSummary(pool));
    } catch (err) {
      log.error({ err }, 'kalshi grading summary failed');
      res.status(503).json({ error: (err as Error).message });
    }
  });

  // Grade what is past its close from Kalshi's public results. One call fits the kernel's 60 seconds; a long
  // list is walked by calling again with the `lastTicker` the run returned.
  router.post('/grade', async (req: Request, res: Response) => {
    if (!callerSub(req)) { res.status(401).json({ error: 'authentication required' }); return; }
    if (!marketReader) { res.status(503).json({ error: 'kalshi_market_reader_unavailable', detail: 'This installation has no Kalshi market reader, so results cannot be looked up here.' }); return; }
    const after = typeof (req.body || {}).after === 'string' ? String(req.body.after).slice(0, 200) : undefined;
    try {
      const run = await gradeDue(pool, marketReader, { after });
      if (run.error) log.warn({ error: run.error }, 'kalshi grading could not reach Kalshi');
      res.json({ run, summary: await gradingSummary(pool) });
    } catch (err) {
      log.error({ err }, 'kalshi grading failed');
      res.status(502).json({ error: 'kalshi grading failed', detail: (err as Error).message });
    }
  });

  router.get('/scorecard', async (req: Request, res: Response) => {
    if (!callerSub(req)) { res.status(401).json({ error: 'authentication required' }); return; }
    try {
      res.json({ minGraded: Number(process.env.KALSHI_MIN_GRADED) || 30, strategies: await getScorecard(pool) });
    } catch (err) {
      log.error({ err }, 'kalshi scorecard failed');
      res.status(503).json({ error: (err as Error).message });
    }
  });

  router.get('/calibration', async (req: Request, res: Response) => {
    if (!callerSub(req)) { res.status(401).json({ error: 'authentication required' }); return; }
    const { table, mtime, source } = await readCalibration(pool, ctx.appPackageDir);
    if (!table) { res.status(503).json({ error: calibrationMissing(ctx.appPackageDir) }); return; }
    res.json({ mtime, source, table });
  });

  router.get('/status', async (req: Request, res: Response) => {
    const sub = callerSub(req);
    if (!sub) { res.status(401).json({ error: 'authentication required' }); return; }
    try {
      const { table, mtime, source } = await readCalibration(pool, ctx.appPackageDir);
      const cfg = await resolveConfig(ctx, sub);
      const snap = await readSnapshot(pool);
      const runtime = scanRuntimeStatus();
      res.json({
        exchangeActive: await exchangeTradingActive().catch(() => false),
        calibration: table ? { generatedAt: table.generatedAt, fileMtime: mtime, source, sampleCounts: table.sampleCounts } : null,
        // Kept for compatibility with the surface's older field name; the snapshot IS the cache now.
        scanCachedAt: snap?.generatedAt ?? null,
        scan: {
          ...scanFreshness(snap?.generatedAt ?? null, cfg, Date.now()),
          enabled: cfg.scanEnabled, intervalMinutes: cfg.scanIntervalMinutes,
          running: runtime.running, lastMs: snap?.payload.scanMs ?? runtime.lastMs,
          lastError: runtime.lastError, lastSource: runtime.lastSource, cyclesRun: runtime.cyclesRun,
          unavailable: scanUnavailableReason(ctx.appPackageDir),
        },
        notify: { jarvis: cfg.notifyJarvis, outward: cfg.notifyOutward, topic: ALERT_TOPIC },
        liveOrdersEnabled: kalshiLiveOrdersEnabled(),
      });
    } catch (err) {
      log.error({ err }, 'kalshi status failed');
      res.status(503).json({ error: (err as Error).message });
    }
  });

  /* ─── Phase 2: portfolio + confirm-gated orders (ADR-094) ───────────────────── */

  router.get('/portfolio', async (req: Request, res: Response) => {
    const r = await resolveCreds(pool, req, res);
    if (!r) return;
    try {
      res.json(await getKalshiPortfolio(r.creds));
    } catch (err) {
      log.error({ err }, 'kalshi portfolio fetch failed');
      res.status(502).json({ error: (err as Error).message });
    }
  });

  router.post('/orders', async (req: Request, res: Response) => {
    const r = await resolveCreds(pool, req, res);
    if (!r) return;
    const body = (req.body || {}) as Partial<KalshiOrderRequest> & { handSnapshot?: unknown };
    const refusal = validateOrderRequest(body);
    if (refusal) { res.status(400).json({ error: refusal }); return; }
    const order = body as KalshiOrderRequest;
    try {
      // The live gate reads the key's DETECTED exchange (a balance read primes the cache) —
      // never a client-supplied flag. Default posture: demo-only.
      const snapshot = await getKalshiPortfolio(r.creds);
      if (snapshot.env === 'live' && !kalshiLiveOrdersEnabled()) {
        // A BLOCKED order is a real event: log it AND audit it. Returning 403 silently meant the
        // operator clicked Bet twice, saw nothing in the logs or the ledger, and reasonably
        // concluded the app was broken (2026-07-14). An audit trail that omits refusals lies.
        const reason = 'live-exchange orders are disabled (KALSHI_LIVE_ENABLED is off). Your default Kalshi connection is the LIVE account — save the DEMO key on /utilities and click "make default" to paper-trade.';
        log.warn({ sub: r.sub, ticker: order.ticker, side: order.side, count: order.count, env: snapshot.env },
          'kalshi order BLOCKED by the live-money gate');
        await pool.query(
          `INSERT INTO kalshi_orders (user_sub, env, ticker, side, action, count, limit_price_cents, client_order_id, kalshi_status, hand_snapshot, error)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'blocked',$9,$10)`,
          [r.sub, snapshot.env, order.ticker, order.side, order.action, order.count, order.priceCents,
            crypto.randomUUID(), body.handSnapshot ? JSON.stringify(body.handSnapshot) : null, reason],
        ).catch((e) => log.error({ err: e }, 'kalshi blocked-order audit insert failed'));
        res.status(403).json({ error: reason, env: snapshot.env, blocked: true });
        return;
      }
      const clientOrderId = crypto.randomUUID();
      let placed;
      try {
        placed = await placeKalshiOrder(r.creds, order, clientOrderId);
      } catch (err) {
        await pool.query(
          `INSERT INTO kalshi_orders (user_sub, env, ticker, side, action, count, limit_price_cents, client_order_id, kalshi_status, hand_snapshot, error)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'rejected',$9,$10)`,
          [r.sub, snapshot.env, order.ticker, order.side, order.action, order.count, order.priceCents, clientOrderId,
            body.handSnapshot ? JSON.stringify(body.handSnapshot) : null, (err as Error).message.slice(0, 500)],
        ).catch((e) => log.error({ err: e }, 'kalshi order audit insert failed (rejection path)'));
        throw err;
      }
      await pool.query(
        `INSERT INTO kalshi_orders (user_sub, env, ticker, side, action, count, limit_price_cents, client_order_id, kalshi_order_id, kalshi_status, hand_snapshot)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [r.sub, snapshot.env, order.ticker, order.side, order.action, order.count, order.priceCents, clientOrderId,
          placed.orderId, placed.status, body.handSnapshot ? JSON.stringify(body.handSnapshot) : null],
      ).catch((e) => log.error({ err: e }, 'kalshi order audit insert failed'));
      res.json({ env: snapshot.env, order: placed });
    } catch (err) {
      log.error({ err, ticker: order.ticker }, 'kalshi order placement failed');
      res.status(502).json({ error: (err as Error).message });
    }
  });

  router.delete('/orders/:orderId', async (req: Request, res: Response) => {
    const r = await resolveCreds(pool, req, res);
    if (!r) return;
    try {
      const order = await cancelKalshiOrder(r.creds, String(req.params.orderId));
      await pool.query(
        `UPDATE kalshi_orders SET kalshi_status = $1 WHERE kalshi_order_id = $2 AND user_sub = $3`,
        [order.status || 'canceled', order.orderId, r.sub],
      ).catch((e) => log.error({ err: e }, 'kalshi order audit update failed'));
      res.json({ order });
    } catch (err) {
      log.error({ err, orderId: req.params.orderId }, 'kalshi order cancel failed');
      res.status(502).json({ error: (err as Error).message });
    }
  });

  router.get('/orders/history', async (req: Request, res: Response) => {
    const sub = callerSub(req);
    if (!sub) { res.status(401).json({ error: 'authentication required' }); return; }
    try {
      const { rows } = await pool.query(
        `SELECT env, ticker, side, action, count, limit_price_cents, kalshi_order_id, kalshi_status, error, created_at
         FROM kalshi_orders WHERE user_sub = $1 ORDER BY created_at DESC LIMIT 100`, [sub]);
      res.json({ orders: rows });
    } catch (err) {
      res.status(503).json({ error: (err as Error).message });
    }
  });

  registerKalshiApprovalsReadRoutes(router, pool, log);
  return router;
}
