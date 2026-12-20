"use strict";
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
exports.TRADING_FACTS_TOOL = exports.TRADING_FACT_BOT_IDS = exports.TRADING_ANALYST_AGENT_ID = void 0;
exports.surfaceDir = surfaceDir;
exports.createTradingRoutes = createTradingRoutes;
const express_1 = require("express");
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const logger_1 = require("@/shared/logger");
const trading_1 = require("@/features/trading");
const connectors_routes_1 = require("@/app/routes/connectors-routes");
const ticket_1 = require("@/entities/ticket");
const trading_routes_helpers_1 = require("@/app/routes/trading-routes-helpers");
const trading_schema_1 = require("@/app/trading-schema");
const trading_engine_1 = require("@/app/trading-engine");
const trading_routes_book_read_builders_1 = require("./trading-routes-book-read-builders");
const trading_routes_order_flow_builders_1 = require("./trading-routes-order-flow-builders");
const trading_routes_algo_builders_1 = require("./trading-routes-algo-builders");
const trading_approvals_read_1 = require("./trading-approvals-read");
const trading_watchlist_export_1 = require("./trading-watchlist-export");
const trading_portfolio_routes_1 = require("./trading-portfolio-routes");
const trading_accounts_routes_1 = require("./trading-accounts-routes");
const trading_manual_order_routes_1 = require("./trading-manual-order-routes");
const trading_event_plan_routes_1 = require("./trading-event-plan-routes");
const trading_earnings_rule_routes_1 = require("./trading-earnings-rule-routes");
const trading_position_plan_routes_1 = require("./trading-position-plan-routes");
const trading_research_routes_1 = require("./trading-research-routes");
const research_desk_routes_1 = require("./research/routes");
const routes_1 = require("./quant/routes");
const trading_quote_stream_routes_1 = require("./trading-quote-stream-routes");
const trading_market_facts_1 = require("./trading-market-facts");
const logger = (0, logger_1.createChildLogger)({ module: 'trading-routes' });
/**
 * The accountable trading specialist. Declared in this package's oshal-app.yaml `bots:` - the
 * kernel registry refuses a specialist registration whose bot this package does not own, and
 * tests/trading-specialist-context.spec.ts pins the two together so the pair cannot drift.
 */
exports.TRADING_ANALYST_AGENT_ID = 'a0000000-0000-0000-0000-000000000046';
/**
 * Every bot this package declares in oshal-app.yaml `bots:`. A kernel that serves a package with
 * `uses: specialist-context` requires each selected bot to have its own registered reader, so the
 * research concierges carry the same book-and-market facts as the accountable trading bot.
 * tests/trading-specialist-context.spec.ts pins this list to the manifest.
 */
exports.TRADING_FACT_BOT_IDS = [
    '4f8a1e72-3c59-4b8d-9e41-7206c8a31f4e', // trading-concierge
    exports.TRADING_ANALYST_AGENT_ID,
    '90a8023d-7f86-485a-b215-f427d92ce032', // futures-research-analyst
    'a0000000-0000-0000-0000-000000000049', // trading-research-analyst
    'a0000000-0000-0000-0000-00000000004a', // weather-analyst
];
/**
 * The named read the facts run under - this package's own `tools:` entry, so the kernel resolves
 * us as its owner. When this app gains an authorization catalog, this is the binding that carries
 * the permission; until then it is the audited name of the read.
 */
exports.TRADING_FACTS_TOOL = 'trading_book_facts';
/** Load-time-only fallback for frameworks predating ctx.appPackageDir (D10). */
const LOAD_TIME_PACKAGE_DIR = process.env.OSHAL_APP_PACKAGE_DIR || '';
/**
 * @description Resolve the package tools/ directory holding the bundled surface (trading.html):
 * ctx.appPackageDir (captured at factory time per D10), the load-time env fallback, then a
 * relative fallback for running the built routes/ next to src-routes/ (tests, local checks).
 * @param appPackageDir - This package's directory from the per-package context.
 * @returns The first candidate dir containing trading.html (or the last candidate for sendFile's 404 path).
 */
function surfaceDir(appPackageDir) {
    const candidates = [
        appPackageDir ? path.join(appPackageDir, 'tools') : '',
        LOAD_TIME_PACKAGE_DIR ? path.join(LOAD_TIME_PACKAGE_DIR, 'tools') : '',
        path.resolve(__dirname, '../tools'),
    ].filter(Boolean);
    return candidates.find((d) => fs.existsSync(path.join(d, 'trading.html'))) || candidates[candidates.length - 1];
}
/**
 * @description Builds the trading router (mounted at /api/trading with auth: service-or-oidc by
 * the ManifestRouteMounter — the EXACT posture core server.ts mounted, ADR-085 D2).
 * @param ctx - The per-package app context (Postgres pool for the per-user, per-mode stores;
 * appPackageDir for the bundled surface per D10).
 * @returns Express router.
 */
function createTradingRoutes(ctx) {
    const router = (0, express_1.Router)();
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
        for (const agentId of exports.TRADING_FACT_BOT_IDS) {
            port.register({
                agentId,
                toolName: exports.TRADING_FACTS_TOOL,
                facts: [...trading_market_facts_1.TRADING_SPECIALIST_FACT_KEYS],
                read: (input) => (0, trading_market_facts_1.readTradingSpecialistFacts)(ctx, { sub: input.sub, signal: input.signal }),
            });
        }
    }
    else {
        logger.error({ agentId: exports.TRADING_ANALYST_AGENT_ID, tool: exports.TRADING_FACTS_TOOL }, 'No specialist-context port on this framework - the trading bot will be dispatched with no book or market facts');
    }
    // Wire the Schwab LIVE rail's per-user token lookup (ADR-036 brokered creds): the trading feature
    // slice can't import the app-layer connector store (FSD), so it calls back through this resolver to
    // decrypt/refresh the caller's Schwab access token. No-op for the Alpaca (paper/autopilot) rail.
    // ADR-134 D5.6: the resolver is connectionKey-CAPABLE (3-arg — the core factory's fail-closed
    // guard checks Function.length): a book bound to a specific Schwab LOGIN passes its connection_key
    // (= oshal_connections.account_key), which maps to that login's connection row; no key = the
    // default connection, exactly today's behavior for legacy/unbound books.
    (0, trading_1.registerSchwabTokenResolver)(async (_mode, sub, connectionKey) => {
        if (!connectionKey || connectionKey === 'default')
            return (0, connectors_routes_1.getValidAccessToken)(ctx.pool, sub, 'schwab');
        const row = (await ctx.pool.query(`SELECT connection_id FROM oshal_connections WHERE user_sub=$1 AND provider='schwab' AND account_key=$2 LIMIT 1`, [sub, connectionKey])).rows[0];
        // FAIL CLOSED: a bound book whose login connection is gone gets NO token (the fire skips) —
        // never a silent fallback onto a different login's token against a bound account.
        if (!row)
            return null;
        return (0, connectors_routes_1.getValidAccessToken)(ctx.pool, sub, 'schwab', { connectionId: String(row.connection_id) });
    });
    // Route groups register in the ORIGINAL pre-split order (surface/reads → signal→decision→order
    // flow → POST /trigger below → algo engine → tuning). Paths are all distinct, but the order is
    // preserved anyway so the mounted surface is exactly what it was before the decomposition.
    // ADR-134 PR3: the accounts/books/summary family registers FIRST (most-specific paths).
    (0, trading_accounts_routes_1.registerTradingAccountRoutes)(router, ctx);
    (0, trading_portfolio_routes_1.registerTradingPortfolioRoutes)(router, ctx);
    // ADR-136 D2: the surface is a thin shell + per-view modules under tools/ui, served same-origin
    // behind the SAME auth posture as the surface (this router is mounted service-or-oidc). no-cache
    // so a redeploy is picked up on the next load without a cache-busting rename; ETags keep it cheap.
    router.use('/ui', (0, express_1.static)(path.join(apiDir, 'ui'), {
        etag: true, maxAge: 0, index: false, fallthrough: false,
        setHeaders: (res) => { res.setHeader('Cache-Control', 'no-cache'); },
    }));
    // ADR-136 D3: direct trades — operator-authored decisions + quotes (before the generic flow).
    (0, trading_manual_order_routes_1.registerTradingManualOrderRoutes)(router, ctx);
    (0, trading_quote_stream_routes_1.registerTradingQuoteStreamRoutes)(router, ctx);
    // ADR-136 D6: event playbooks — the IPO watch/entry/exit plans (before the generic flow).
    (0, trading_event_plan_routes_1.registerTradingEventPlanRoutes)(router, ctx);
    // ADR-136 D5: earnings-reaction rules — arm/list/cancel over the kernel rule store (before the generic flow).
    (0, trading_earnings_rule_routes_1.registerTradingEarningsRuleRoutes)(router, ctx);
    // ADR-052 addendum P4: per-position exit plans — list and the confirm-gated amend (before the generic flow).
    (0, trading_position_plan_routes_1.registerTradingPositionPlanRoutes)(router, ctx);
    // ADR-138: single-stock research, the per-user watchlist, and pinned lots (before the generic flow).
    // The research-only Quant desk: a sub-route of this mount, so no manifest route or schedule authority changes.
    router.use('/quant', (0, routes_1.createTradingQuantRoutes)(ctx));
    (0, research_desk_routes_1.registerDeskResearchRoutes)(router, ctx);
    (0, trading_research_routes_1.registerTradingResearchRoutes)(router, ctx);
    (0, trading_routes_book_read_builders_1.registerTradingBookReadRoutes)(router, ctx, apiDir);
    (0, trading_routes_order_flow_builders_1.registerTradingOrderFlowRoutes)(router, ctx, trading_engine_1.placeDecisionOrder);
    /** POST /trigger — turn captured signal(s) into a `trading-decision` ticket.
     *  Body: { mode?, signalIds: string[] }. The ticket carries the signalIds so the decision reasons
     *  over the SAME captured artifacts the provenance chain stores. This is the bridge a cron/
     *  heuristic/sentiment signal generator calls.
     *
     *  AUTONOMY (ADR-052/053): PAPER trades need NO approval — the ticket is created 'approved' and
     *  this route runs the loop inline (analyst decides → if actionable, places the order) and drives
     *  the ticket approved → complete (or escalated on failure). LIVE stays gated: the ticket is left
     *  'backlog' for manual approval and nothing is placed here. */
    router.post('/trigger', async (req, res) => {
        const sub = (0, trading_routes_helpers_1.callerSub)(req);
        if (!sub) {
            res.status(401).json({ error: 'not_authenticated' });
            return;
        }
        const b = (req.body || {});
        const signalIds = Array.isArray(b.signalIds) ? b.signalIds.map(String) : [];
        if (!signalIds.length) {
            res.status(400).json({ error: 'signal_ids_required', message: 'Provide at least one captured signalId to trigger a decision ticket.' });
            return;
        }
        try {
            await (0, trading_schema_1.ensureTradingSchema)(ctx.pool);
            const book = await (0, trading_routes_helpers_1.resolveBook)(ctx.pool, sub, b.book ?? b.mode);
            const mode = book.kind;
            const signals = (await ctx.pool.query(`SELECT signal_id, source, author, title, body, url, symbols, indicators, observed_at
           FROM oshal_trading_signals WHERE user_sub=$1 AND book_id=$2 AND signal_id = ANY($3::uuid[])`, [sub, book.bookId, signalIds])).rows;
            if (!signals.length) {
                res.status(404).json({ error: 'signals_not_found', message: 'No matching captured signals for this book.' });
                return;
            }
            const syms = [...new Set(signals.flatMap((s) => (s.symbols || [])))];
            const lead = signals[0];
            // Paper auto-approves; live waits for a human (the ADR-052 autonomy gate).
            const input = ticket_1.CreateInternalTicketSchema.parse({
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
                const { decisionId, decision } = await (0, trading_engine_1.analyzeAndRecordDecision)(ctx, sub, book, signals);
                let order = null;
                if (decision.action !== 'hold') {
                    order = await (0, trading_engine_1.placeDecisionOrder)(ctx.pool, sub, book, decisionId, ticket.ticketId, false);
                }
                await ctx.ticketService.updateStatus(ticket.ticketId, 'complete').catch(() => { });
                res.status(201).json({
                    ok: true, ticketId: ticket.ticketId, status: 'complete', mode, decisionId,
                    action: decision.action,
                    order: order ? { id: order.id, status: order.status, symbol: order.symbol, side: order.side, qty: order.qty, type: order.type } : null,
                    note: decision.action === 'hold' ? 'Analyst held — no trade (justified non-action).' : undefined,
                });
            }
            catch (e) {
                // A guardrail block / not-actionable is a clean "no trade" → complete; anything else escalates.
                const benign = e instanceof trading_routes_helpers_1.TradingError && (e.code === 'guardrail_blocked' || e.code === 'not_actionable');
                await ctx.ticketService.updateStatus(ticket.ticketId, benign ? 'complete' : 'escalated', benign ? {
                    reason: e instanceof trading_routes_helpers_1.TradingError ? e.code : 'trading_decision_not_actionable',
                    source: 'trading-trigger',
                    message: e.message,
                } : {
                    reason: 'trading_trigger_failed',
                    source: 'trading-trigger',
                    message: e.message,
                }).catch(() => { });
                res.status(201).json({ ok: true, ticketId: ticket.ticketId, status: benign ? 'complete' : 'escalated', mode, note: e.message });
            }
        }
        catch (err) {
            logger.error({ err }, 'trading trigger failed');
            res.status(500).json({ error: err.message });
        }
    });
    (0, trading_routes_algo_builders_1.registerTradingAlgoRoutes)(router, ctx);
    (0, trading_routes_algo_builders_1.registerTradingTuningRoutes)(router, ctx);
    (0, trading_approvals_read_1.registerTradingApprovalsReadRoutes)(router, ctx, logger);
    (0, trading_watchlist_export_1.registerTradingWatchlistExportRoutes)(router, ctx, logger);
    return router;
}
