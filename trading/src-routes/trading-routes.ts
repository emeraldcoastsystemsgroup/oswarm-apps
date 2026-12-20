/**
 * Trading routes — the stock-trading app (ADR-052).
 *
 * Split, same as finance / kid-lens / the comms swarm:
 *  - **Execution + reads** (deterministic, no LLM) run here in the controller: record a
 *    signal snapshot, place/inspect an order via the provider-agnostic BrokerAdapter
 *    (@/features/trading), and read the account/positions/ledger.
 *  - **Reasoning** (the decision: does this signal warrant a trade, and what trade?) ALWAYS
 *    runs on the accountable trading-analyst bot via BotNodeClient.execute, so per-call cost
 *    lands in chat_tasks under the bot's own agent_id (ADR-036). The bot is reason-only (no
 *    broker, no CLI), so it runs INLINE on the api container — same path as finance-analyst.
 *
 * The invariant (ADR-052): every order is justified. The data layer enforces it —
 * oshal_trading_orders.decision_id is NOT NULL + FK, and a decision records the signal(s) it
 * reasoned over. So the chain signal -> decision -> order is unbreakable: from any fill you
 * can walk back to the exact tweet/headline and the indicators that moved the bot.
 *
 * Dual ledger: `mode` (paper|live) partitions every store and selects a physically separate
 * broker account. v1 ships PAPER-ONLY by default; a live order requires both
 * TRADING_LIVE_ENABLED=true (broker-provider gate) AND an explicit confirm flag.
 *
 * Every route is requiresAuth-gated at mount (auth is opt-in per route, CLAUDE.md).
 *
 * This file is the MOUNT ENTRY of the trading-routes module family (1000-line cap split):
 * shared helpers live in trading-routes-helpers.ts and the route groups in
 * trading-routes-{book-read,order-flow,algo}-builders.ts. The ENGINE — schema bootstrap,
 * analyst/order core, placeDecisionOrder, resolveMaturedPredictions — lives in
 * src/app/trading-{schema,engine}.ts, which this surface (and the background loops) consume.
 * placeDecisionOrder's env-level live gate (live_blocked) is source-guarded at the engine;
 * POST /trigger stays HERE and keeps the surface's route-level approval gate (live tickets
 * park in backlog), source-guarded in this file by tests/unit/risky-write-guards.spec.ts.
 *
 *
 * @module trading-routes
 */

import { Router, static as serveStatic, type Request, type Response } from 'express';
import * as fs from 'fs';
import * as path from 'path';
import { createChildLogger } from '@/shared/logger';
import type { AppContext } from '@/app/composition/app-context';
import { registerSchwabTokenResolver, type OrderResult } from '@/features/trading';
import { getValidAccessToken } from '@/app/routes/connectors-routes';
import { CreateInternalTicketSchema } from '@/entities/ticket';
import { callerSub, resolveMode, resolveBook, TradingError, type SignalRow } from '@/app/routes/trading-routes-helpers';
import { ensureTradingSchema } from '@/app/trading-schema';
import { placeDecisionOrder, analyzeAndRecordDecision } from '@/app/trading-engine';
import { registerTradingBookReadRoutes } from './trading-routes-book-read-builders';
import { registerTradingOrderFlowRoutes } from './trading-routes-order-flow-builders';
import { registerTradingAlgoRoutes, registerTradingTuningRoutes } from './trading-routes-algo-builders';
import { registerTradingPortfolioRoutes } from './trading-portfolio-routes';
import { registerTradingAccountRoutes } from './trading-accounts-routes';
import { registerTradingManualOrderRoutes } from './trading-manual-order-routes';
import { registerTradingEventPlanRoutes } from './trading-event-plan-routes';
import { registerTradingEarningsRuleRoutes } from './trading-earnings-rule-routes';
import { registerTradingPositionPlanRoutes } from './trading-position-plan-routes';
import { registerTradingResearchRoutes } from './trading-research-routes';
// @ts-expect-error The Quant desk is plain JavaScript under routes/quant.
import { createTradingQuantRoutes } from './quant/routes';
// @ts-expect-error Additive research desk routes live in plain JavaScript under routes/research.
import { registerDeskResearchRoutes } from './research/routes';
import { registerTradingQuoteStreamRoutes } from './trading-quote-stream-routes';
import { registerTradingApprovalsReadRoutes } from './trading-approvals-read';
import { registerTradingWatchlistExportRoutes } from './trading-watchlist-export';
import { TRADING_SPECIALIST_FACT_KEYS, readTradingSpecialistFacts } from './trading-market-facts';

const logger = createChildLogger({ module: 'trading-routes' });

/**
 * The accountable trading specialist. Declared in this package's oshal-app.yaml `bots:` - the
 * kernel registry refuses a specialist registration whose bot this package does not own, and
 * tests/trading-specialist-context.spec.ts pins the two together so the pair cannot drift.
 */
export const TRADING_ANALYST_AGENT_ID = 'a0000000-0000-0000-0000-000000000046';

/**
 * Every bot this package declares in oshal-app.yaml `bots:`. A kernel that serves a package with
 * `uses: specialist-context` requires each selected bot to have its own registered reader, so the
 * research concierges carry the same book-and-market facts as the accountable trading bot.
 * tests/trading-specialist-context.spec.ts pins this list to the manifest.
 */
export const TRADING_FACT_BOT_IDS: readonly string[] = [
  '4f8a1e72-3c59-4b8d-9e41-7206c8a31f4e', // trading-concierge
  TRADING_ANALYST_AGENT_ID,
  '90a8023d-7f86-485a-b215-f427d92ce032', // futures-research-analyst
  'a0000000-0000-0000-0000-000000000049', // trading-research-analyst
  'a0000000-0000-0000-0000-00000000004a', // weather-analyst
];

/**
 * The named read the facts run under - this package's own `tools:` entry, so the kernel resolves
 * us as its owner. When this app gains an authorization catalog, this is the binding that carries
 * the permission; until then it is the audited name of the read.
 */
export const TRADING_FACTS_TOOL = 'trading_book_facts';

/** Load-time-only fallback for frameworks predating ctx.appPackageDir (D10). */
const LOAD_TIME_PACKAGE_DIR = process.env.OSHAL_APP_PACKAGE_DIR || '';

/**
 * @description Resolve the package tools/ directory holding the bundled surface (trading.html):
 * ctx.appPackageDir (captured at factory time per D10), the load-time env fallback, then a
 * relative fallback for running the built routes/ next to src-routes/ (tests, local checks).
 * @param appPackageDir - This package's directory from the per-package context.
 * @returns The first candidate dir containing trading.html (or the last candidate for sendFile's 404 path).
 */
export function surfaceDir(appPackageDir: string | undefined): string {
  const candidates = [
    appPackageDir ? path.join(appPackageDir, 'tools') : '',
    LOAD_TIME_PACKAGE_DIR ? path.join(LOAD_TIME_PACKAGE_DIR, 'tools') : '',
    path.resolve(__dirname, '../tools'),
  ].filter(Boolean) as string[];
  return candidates.find((d) => fs.existsSync(path.join(d, 'trading.html'))) || candidates[candidates.length - 1];
}

/**
 * @description Builds the trading router (mounted at /api/trading with auth: service-or-oidc by
 * the ManifestRouteMounter — the EXACT posture core server.ts mounted, ADR-085 D2).
 * @param ctx - The per-package app context (Postgres pool for the per-user, per-mode stores;
 * appPackageDir for the bundled surface per D10).
 * @returns Express router.
 */
export function createTradingRoutes(ctx: AppContext): Router {
  const router = Router();
  const apiDir = surfaceDir(ctx.appPackageDir);

  // ADR-090 specialist context. Registration is SYNCHRONOUS and inside the factory on purpose:
  // the mounter stages this package's readers around the factory call and rolls them back if the
  // factory fails, so a half-activated package can never leave a live reader behind.
  //
  // A protected run is tool-less, so this append is the trading bot's only data channel. The
  // manifest declares `uses: specialist-context`, which makes a kernel that predates the channel
  // REFUSE this package outright rather than install it with the channel silently missing. The
  // port can still be absent on a framework that has the skill but composes no registry (no
  // server.ts wiring) - that is a deployment fault, not a package one, so it is logged loudly
  // rather than thrown, which would unmount 89 working routes over a missing prompt appendix.
  //
  // The declared set is BOTH halves: the per-book numbers and the market context. Declaring only
  // the book half is what left the bot able to report the operator's equity to the cent while
  // answering that it could not access index or market-mover data - the surface route had the
  // screener all along, and a tool-less worker can never call a route.
  if (ctx.specialistContext) {
    const port = ctx.specialistContext;
    for (const agentId of TRADING_FACT_BOT_IDS) {
      port.register({
        agentId,
        toolName: TRADING_FACTS_TOOL,
        facts: [...TRADING_SPECIALIST_FACT_KEYS],
        read: (input) => readTradingSpecialistFacts(ctx, { sub: input.sub, signal: input.signal }),
      });
    }
  } else {
    logger.error({ agentId: TRADING_ANALYST_AGENT_ID, tool: TRADING_FACTS_TOOL },
      'No specialist-context port on this framework - the trading bot will be dispatched with no book or market facts');
  }

  // Wire the Schwab LIVE rail's per-user token lookup (ADR-036 brokered creds): the trading feature
  // slice can't import the app-layer connector store (FSD), so it calls back through this resolver to
  // decrypt/refresh the caller's Schwab access token. No-op for the Alpaca (paper/autopilot) rail.
  // ADR-134 D5.6: the resolver is connectionKey-CAPABLE (3-arg — the core factory's fail-closed
  // guard checks Function.length): a book bound to a specific Schwab LOGIN passes its connection_key
  // (= oshal_connections.account_key), which maps to that login's connection row; no key = the
  // default connection, exactly today's behavior for legacy/unbound books.
  registerSchwabTokenResolver(async (_mode, sub, connectionKey) => {
    if (!connectionKey || connectionKey === 'default') return getValidAccessToken(ctx.pool, sub, 'schwab');
    const row = (await ctx.pool.query(
      `SELECT connection_id FROM oshal_connections WHERE user_sub=$1 AND provider='schwab' AND account_key=$2 LIMIT 1`,
      [sub, connectionKey])).rows[0];
    // FAIL CLOSED: a bound book whose login connection is gone gets NO token (the fire skips) —
    // never a silent fallback onto a different login's token against a bound account.
    if (!row) return null;
    return getValidAccessToken(ctx.pool, sub, 'schwab', { connectionId: String(row.connection_id) });
  });

  // Route groups register in the ORIGINAL pre-split order (surface/reads → signal→decision→order
  // flow → POST /trigger below → algo engine → tuning). Paths are all distinct, but the order is
  // preserved anyway so the mounted surface is exactly what it was before the decomposition.
  // ADR-134 PR3: the accounts/books/summary family registers FIRST (most-specific paths).
  registerTradingAccountRoutes(router, ctx);
  registerTradingPortfolioRoutes(router, ctx);
  // ADR-136 D2: the surface is a thin shell + per-view modules under tools/ui, served same-origin
  // behind the SAME auth posture as the surface (this router is mounted service-or-oidc). no-cache
  // so a redeploy is picked up on the next load without a cache-busting rename; ETags keep it cheap.
  router.use('/ui', serveStatic(path.join(apiDir, 'ui'), {
    etag: true, maxAge: 0, index: false, fallthrough: false,
    setHeaders: (res) => { res.setHeader('Cache-Control', 'no-cache'); },
  }));
  // ADR-136 D3: direct trades — operator-authored decisions + quotes (before the generic flow).
  registerTradingManualOrderRoutes(router, ctx);
  registerTradingQuoteStreamRoutes(router, ctx);
  // ADR-136 D6: event playbooks — the IPO watch/entry/exit plans (before the generic flow).
  registerTradingEventPlanRoutes(router, ctx);
  // ADR-136 D5: earnings-reaction rules — arm/list/cancel over the kernel rule store (before the generic flow).
  registerTradingEarningsRuleRoutes(router, ctx);
  // ADR-052 addendum P4: per-position exit plans — list and the confirm-gated amend (before the generic flow).
  registerTradingPositionPlanRoutes(router, ctx);
  // ADR-138: single-stock research, the per-user watchlist, and pinned lots (before the generic flow).
  // The research-only Quant desk: a sub-route of this mount, so no manifest route or schedule authority changes.
  router.use('/quant', createTradingQuantRoutes(ctx));
  registerDeskResearchRoutes(router, ctx);
  registerTradingResearchRoutes(router, ctx);
  registerTradingBookReadRoutes(router, ctx, apiDir);
  registerTradingOrderFlowRoutes(router, ctx, placeDecisionOrder);

  /** POST /trigger — turn captured signal(s) into a `trading-decision` ticket.
   *  Body: { mode?, signalIds: string[] }. The ticket carries the signalIds so the decision reasons
   *  over the SAME captured artifacts the provenance chain stores. This is the bridge a cron/
   *  heuristic/sentiment signal generator calls.
   *
   *  AUTONOMY (ADR-052/053): PAPER trades need NO approval — the ticket is created 'approved' and
   *  this route runs the loop inline (analyst decides → if actionable, places the order) and drives
   *  the ticket approved → complete (or escalated on failure). LIVE stays gated: the ticket is left
   *  'backlog' for manual approval and nothing is placed here. */
  router.post('/trigger', async (req: Request, res: Response) => {
    const sub = callerSub(req);
    if (!sub) { res.status(401).json({ error: 'not_authenticated' }); return; }
    const b = (req.body || {}) as { mode?: string; book?: string; signalIds?: string[] };
    const signalIds = Array.isArray(b.signalIds) ? b.signalIds.map(String) : [];
    if (!signalIds.length) { res.status(400).json({ error: 'signal_ids_required', message: 'Provide at least one captured signalId to trigger a decision ticket.' }); return; }
    try {
      await ensureTradingSchema(ctx.pool);
      const book = await resolveBook(ctx.pool, sub, b.book ?? b.mode);
      const mode = book.kind;
      const signals = (await ctx.pool.query(
        `SELECT signal_id, source, author, title, body, url, symbols, indicators, observed_at
           FROM oshal_trading_signals WHERE user_sub=$1 AND book_id=$2 AND signal_id = ANY($3::uuid[])`,
        [sub, book.bookId, signalIds])).rows as SignalRow[];
      if (!signals.length) { res.status(404).json({ error: 'signals_not_found', message: 'No matching captured signals for this book.' }); return; }
      const syms = [...new Set(signals.flatMap((s) => (s.symbols || []) as string[]))];
      const lead = signals[0];
      // Paper auto-approves; live waits for a human (the ADR-052 autonomy gate).
      const input = CreateInternalTicketSchema.parse({
        title: `Trading signal: ${lead.title || (lead.body || '').slice(0, 80)}${syms.length ? ' [' + syms.join(', ') + ']' : ''}`,
        description: `A ${mode} trading-decision triggered by ${signals.length} captured signal(s) from `
          + `${[...new Set(signals.map((s) => s.source))].join(', ')}. Reason over the signal(s) and decide whether to trade.`,
        ticketType: 'trading-decision',
        status: mode === 'paper' ? 'approved' : 'backlog',
        ownerSub: sub,
        payload: { mode, signalIds, symbols: syms },
        metadata: { source: 'trading-trigger', book: mode },
      });
      const ticket = await ctx.ticketService.createTicket(input);

      // LIVE: leave the ticket for manual approval; place nothing here.
      if (mode === 'live') {
        res.status(201).json({ ok: true, ticketId: ticket.ticketId, status: ticket.status, mode, signalIds, note: 'Live trades require approval — ticket left in backlog.' });
        return;
      }

      // PAPER: run the loop now, no approval. Decide → (if actionable) place → complete the ticket.
      try {
        const { decisionId, decision } = await analyzeAndRecordDecision(ctx, sub, book, signals);
        let order: OrderResult | null = null;
        if (decision.action !== 'hold') {
          order = await placeDecisionOrder(ctx.pool, sub, book, decisionId, ticket.ticketId, false);
        }
        await ctx.ticketService.updateStatus(ticket.ticketId, 'complete').catch(() => { /* status best-effort */ });
        res.status(201).json({
          ok: true, ticketId: ticket.ticketId, status: 'complete', mode, decisionId,
          action: decision.action,
          order: order ? { id: order.id, status: order.status, symbol: order.symbol, side: order.side, qty: order.qty, type: order.type } : null,
          note: decision.action === 'hold' ? 'Analyst held — no trade (justified non-action).' : undefined,
        });
      } catch (e) {
        // A guardrail block / not-actionable is a clean "no trade" → complete; anything else escalates.
        const benign = e instanceof TradingError && (e.code === 'guardrail_blocked' || e.code === 'not_actionable');
        await ctx.ticketService.updateStatus(
          ticket.ticketId,
          benign ? 'complete' : 'escalated',
          benign ? {
            reason: e instanceof TradingError ? e.code : 'trading_decision_not_actionable',
            source: 'trading-trigger',
            message: (e as Error).message,
          } : {
            reason: 'trading_trigger_failed',
            source: 'trading-trigger',
            message: (e as Error).message,
          },
        ).catch(() => { /* best-effort */ });
        res.status(201).json({ ok: true, ticketId: ticket.ticketId, status: benign ? 'complete' : 'escalated', mode, note: (e as Error).message });
      }
    } catch (err) {
      logger.error({ err }, 'trading trigger failed');
      res.status(500).json({ error: (err as Error).message });
    }
  });

  registerTradingAlgoRoutes(router, ctx);
  registerTradingTuningRoutes(router, ctx);
  registerTradingApprovalsReadRoutes(router, ctx, logger);
  registerTradingWatchlistExportRoutes(router, ctx, logger);

  return router;
}
