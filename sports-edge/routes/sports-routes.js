"use strict";
/**
 * Sports Edge routes — /api/sports-edge.
 *
 * The surface is deliberately narrow because the app is: you follow teams, you look at their next
 * games, and you read the preview behind one of them. Everything else on these routes exists to
 * keep that honest — the scorecard that says whether any of this beats the market, and the ledger
 * that shows every call that has ever been made.
 *
 * THERE IS NO ORDER ROUTE, AND THAT IS THE POINT. Phase 1 stakes nothing. The Kelly numbers are
 * computed and recorded so the forward test is real, but there is no endpoint that moves money and
 * no code path that could. When the ledger earns a PROVEN verdict, the rail is Kalshi's existing
 * confirm-gated order path, not something new here.
 *
 * Mounted behind service-or-oidc per the manifest; handlers ALSO self-gate via callerSub, so a
 * mounting mistake cannot expose a person's followed teams anonymously.
 *
 *
 * @module sports-routes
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
exports.createSportsEdgeRoutes = createSportsEdgeRoutes;
const express_1 = require("express");
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const logger_1 = require("@/shared/logger");
const trading_routes_helpers_1 = require("@/app/routes/trading-routes-helpers");
const authz_1 = require("@/shared/middleware/authz");
const sports_ledger_1 = require("./sports-ledger");
const sports_ledger_export_1 = require("./sports-ledger-export");
const sports_follow_export_1 = require("./sports-follow-export");
const sports_slate_export_1 = require("./sports-slate-export");
const sports_store_1 = require("./sports-store");
const sports_espn_1 = require("./sports-espn");
const sports_refresh_1 = require("./sports-refresh");
const sports_fantasy_moved_1 = require("./sports-fantasy-moved");
const sports_line_history_1 = require("./sports-line-history");
const sports_line_store_1 = require("./sports-line-store");
const open_windows_1 = require("./open-windows");
const sports_quant_1 = require("./sports-quant");
const log = (0, logger_1.createChildLogger)({ module: 'sports-routes' });
/** Leagues this package will answer for. Anything else is a 400, never a silent empty result. */
const LEAGUES = ['nfl', 'ncaaf', 'nba'];
/** Package dir captured at load, as a fallback when ctx does not carry one. */
const LOAD_TIME_PACKAGE_DIR = process.env.OSHAL_APP_PACKAGE_DIR || '';
/**
 * @description Locate the directory holding the surface HTML, tolerating the three places a
 * package can be mounted from.
 * @param appPackageDir - Package directory from the app context, when present.
 * @returns Directory containing sports-edge.html.
 */
function surfaceDir(appPackageDir) {
    const candidates = [
        appPackageDir ? path.join(appPackageDir, 'tools') : '',
        LOAD_TIME_PACKAGE_DIR ? path.join(LOAD_TIME_PACKAGE_DIR, 'tools') : '',
        path.resolve(__dirname, '../tools'),
    ].filter(Boolean);
    return candidates.find((d) => fs.existsSync(path.join(d, 'sports-edge.html'))) || candidates[candidates.length - 1];
}
/** Rejects an unknown league rather than returning an empty result that reads like "no games". */
function parseLeague(value, res) {
    const league = String(value || '').toLowerCase();
    if (!LEAGUES.includes(league)) {
        res.status(400).json({ error: `league must be one of ${LEAGUES.join(', ')}` });
        return null;
    }
    return league;
}
/** Resolves the caller or answers 401. Returns null when it has already answered. */
function requireSub(req, res) {
    const sub = (0, trading_routes_helpers_1.callerSub)(req);
    if (!sub) {
        res.status(401).json({ error: 'authentication required' });
        return null;
    }
    return sub;
}
/**
 * @description Build the package's router.
 * @param ctx - App context supplying the pool and package directory.
 * @returns The mounted router.
 */
function createSportsEdgeRoutes(ctx) {
    const pool = ctx.pool;
    const toolsDir = surfaceDir(ctx.appPackageDir);
    const router = (0, express_1.Router)();
    (0, sports_store_1.ensureSchema)(pool).catch((err) => log.error({ err }, 'sports-edge schema ensure failed'));
    (0, sports_line_store_1.ensureLineSchema)(pool).catch((err) => log.error({ err }, 'sports-edge line schema ensure failed'));
    // No background timer: a refresh pass runs only inside an admitted request (POST /refresh/run, which
    // the manifest's `refresh-pass` schedule fires as the person who activated it).
    router.get('/', (0, trading_routes_helpers_1.servePage)(toolsDir, 'sports-edge.html'));
    router.get('/ui', (0, trading_routes_helpers_1.servePage)(toolsDir, 'sports-edge.html'));
    router.get('/concierge.css', (_req, res) => {
        res.setHeader('content-type', 'text/css; charset=utf-8');
        res.setHeader('cache-control', 'no-store');
        res.sendFile(path.join(toolsDir, 'concierge.css'));
    });
    router.get('/concierge.js', (_req, res) => {
        res.setHeader('content-type', 'application/javascript; charset=utf-8');
        res.setHeader('cache-control', 'no-store');
        res.sendFile(path.join(toolsDir, 'concierge.js'));
    });
    router.get('/slate-export-ui.js', (_req, res) => {
        res.setHeader('content-type', 'application/javascript; charset=utf-8');
        res.setHeader('cache-control', 'no-store');
        res.sendFile(path.join(toolsDir, 'slate-export-ui.js'));
    });
    registerTeamRoutes(router, pool);
    registerGameRoutes(router, pool);
    registerPreviewRoutes(router, pool);
    registerRecordRoutes(router, pool);
    registerSettingsRoutes(router, pool);
    registerLineRoutes(router, pool);
    (0, sports_quant_1.registerQuantRoutes)(router, pool);
    // The fantasy half moved to the fantasy-football package (ADR-146 D1); its old routes say so.
    (0, sports_fantasy_moved_1.registerFantasyMoved)(router);
    return router;
}
/**
 * @description The line-capture reads: how much history exists, and one game's movement.
 * @param router - Router to extend.
 * @param pool - Postgres pool.
 * @returns Nothing.
 */
function registerLineRoutes(router, pool) {
    router.get('/lines/status', async (req, res) => {
        if (!requireSub(req, res))
            return;
        try {
            const [stats, deployment] = await Promise.all([
                (0, sports_line_store_1.captureStats)(pool),
                (0, sports_store_1.readSettings)(pool, sports_store_1.DEPLOYMENT_SCOPE).catch(() => ({})),
            ]);
            const slowMinutes = Number(deployment.refreshIntervalMinutes) || 180;
            const cadence = await (0, sports_refresh_1.currentCaptureCadence)(pool, slowMinutes);
            res.json({
                ...stats,
                openWindows: open_windows_1.LEAGUE_OPEN_WINDOWS,
                cadence,
                note: 'Opening lines cannot be backfilled — confirmed-open requires capturing inside the league open window right after a no-price poll.',
            });
        }
        catch (err) {
            log.error({ err }, 'line status failed');
            res.status(500).json({ error: 'could not read the capture status' });
        }
    });
    router.get('/lines/:eventId', async (req, res) => {
        if (!requireSub(req, res))
            return;
        try {
            const book = typeof req.query.book === 'string' && req.query.book ? req.query.book : undefined;
            const rows = await (0, sports_line_store_1.observationsFor)(pool, String(req.params.eventId), book);
            if (!rows.length) {
                res.status(404).json({ error: 'no line history captured for that game' });
                return;
            }
            const kickoff = typeof req.query.kickoff === 'string' && req.query.kickoff
                ? req.query.kickoff : (rows[0]?.gameDate ?? null);
            res.json({
                eventId: String(req.params.eventId),
                observations: rows,
                movement: (0, sports_line_history_1.summariseMovement)(rows, kickoff),
            });
        }
        catch (err) {
            log.error({ err, eventId: req.params.eventId }, 'line history failed');
            res.status(500).json({ error: 'could not read the line history' });
        }
    });
}
/**
 * @description Team discovery and the follow list — the app's entry point, since nothing else
 * happens until a team is followed.
 * @param router - Router to extend.
 * @param pool - Postgres pool.
 * @returns Nothing.
 */
function sendProtectedExport(res, opts) {
    const bytes = Buffer.byteLength(opts.body, 'utf8');
    res.setHeader('cache-control', 'private, no-store');
    res.setHeader('x-content-type-options', 'nosniff');
    if (opts.filename)
        res.setHeader('content-disposition', `attachment; filename="${opts.filename}"`);
    if (opts.count !== undefined)
        res.setHeader('x-export-count', String(opts.count));
    res.setHeader('content-length', String(bytes));
    res.type(opts.contentType);
    if (opts.headOnly) {
        if (typeof res.end === 'function') {
            res.status(200).end('');
            return;
        }
        res.status(200).send('');
        return;
    }
    res.status(200).send(opts.body);
}
function registerGetAndHead(router, routePath, handler) {
    router.get(routePath, handler);
    if (typeof router.head === 'function')
        router.head(routePath, handler);
}
function registerTeamRoutes(router, pool) {
    router.get('/teams', async (req, res) => {
        if (!requireSub(req, res))
            return;
        const league = parseLeague(req.query.league, res);
        if (!league)
            return;
        try {
            const teams = await (0, sports_espn_1.listTeams)(league, { log: (e, f) => log.debug(f, e) });
            res.json({ league, teams });
        }
        catch (err) {
            log.error({ err, league }, 'team list failed');
            res.status(502).json({ error: 'could not reach the schedule service' });
        }
    });
    const handleFollowExport = (kind) => async (req, res) => {
        const sub = requireSub(req, res);
        if (!sub)
            return;
        const parsed = (0, sports_follow_export_1.parseFollowExportQuery)(req.query);
        if ('error' in parsed) {
            res.status(400).json({ error: parsed.error });
            return;
        }
        const headOnly = String(req.method || 'GET').toUpperCase() === 'HEAD';
        try {
            const teams = await (0, sports_store_1.listFollowed)(pool, sub);
            const payload = (0, sports_follow_export_1.buildFollowedTeamsJsonExport)(teams, parsed.filter);
            const body = kind === 'csv' ? (0, sports_follow_export_1.followedTeamsToCsv)(teams, parsed.filter) : JSON.stringify(payload, null, 2);
            sendProtectedExport(res, {
                body,
                contentType: kind === 'csv' ? 'text/csv; charset=utf-8' : 'application/json; charset=utf-8',
                filename: `sports-edge-followed-teams.${kind}`,
                count: payload.matched,
                headOnly,
            });
        }
        catch (err) {
            log.error({ err, kind }, 'followed teams export failed');
            res.status(500).json({ error: 'could not export followed teams' });
        }
    };
    registerGetAndHead(router, '/follow/export.csv', (req, res) => void handleFollowExport('csv')(req, res));
    registerGetAndHead(router, '/follow/export.json', (req, res) => void handleFollowExport('json')(req, res));
    router.get('/follow', async (req, res) => {
        const sub = requireSub(req, res);
        if (!sub)
            return;
        try {
            res.json({ teams: await (0, sports_store_1.listFollowed)(pool, sub) });
        }
        catch (err) {
            log.error({ err }, 'followed list failed');
            res.status(500).json({ error: 'could not read followed teams' });
        }
    });
    router.post('/follow', async (req, res) => {
        const sub = requireSub(req, res);
        if (!sub)
            return;
        const league = parseLeague(req.body?.league, res);
        if (!league)
            return;
        const team = String(req.body?.team || '').toUpperCase().trim();
        const teamId = String(req.body?.teamId || '').trim();
        if (!team || !teamId) {
            res.status(400).json({ error: 'team and teamId are required' });
            return;
        }
        try {
            await (0, sports_store_1.followTeam)(pool, sub, { league, team, teamId, displayName: req.body?.displayName || null });
            log.info({ sub, league, team }, 'team followed');
            res.json({ ok: true, teams: await (0, sports_store_1.listFollowed)(pool, sub) });
        }
        catch (err) {
            log.error({ err, league, team }, 'follow failed');
            res.status(500).json({ error: 'could not follow that team' });
        }
    });
    router.delete('/follow/:league/:team', async (req, res) => {
        const sub = requireSub(req, res);
        if (!sub)
            return;
        try {
            const removed = await (0, sports_store_1.unfollowTeam)(pool, sub, String(req.params.league), String(req.params.team).toUpperCase());
            res.json({ ok: true, removed, teams: await (0, sports_store_1.listFollowed)(pool, sub) });
        }
        catch (err) {
            log.error({ err }, 'unfollow failed');
            res.status(500).json({ error: 'could not unfollow that team' });
        }
    });
}
/**
 * @description The preview routes. GET only reads what is stored, because the native kernel admits a
 * GET as a reader and refuses any SQL write it makes; POST /build builds (or rebuilds) a preview,
 * stores it and registers its calls under writer admission.
 * @param router - Router to extend.
 * @param pool - Postgres pool.
 * @returns Nothing.
 */
function registerPreviewRoutes(router, pool) {
    router.get('/preview/:eventId', async (req, res) => {
        if (!requireSub(req, res))
            return;
        const eventId = String(req.params.eventId);
        try {
            const stored = await (0, sports_store_1.readPreview)(pool, eventId);
            if (!stored) {
                res.json({ built: false, eventId, reason: 'no preview has been built for this game yet' });
                return;
            }
            res.json({ built: true, ...stored, calls: await (0, sports_store_1.predictionsForEvent)(pool, eventId) });
        }
        catch (err) {
            log.error({ err, eventId }, 'preview read failed');
            res.status(500).json({ error: 'could not read the stored preview' });
        }
    });
    router.post('/preview/:eventId/build', async (req, res) => {
        if (!requireSub(req, res))
            return;
        const league = parseLeague(req.body?.league ?? req.query.league, res);
        if (!league)
            return;
        const eventId = String(req.params.eventId);
        const started = Date.now();
        try {
            const built = await (0, sports_refresh_1.previewFor)(pool, league, eventId, req.body?.refresh === true);
            if (!built) {
                res.status(404).json({ error: 'that game is not on the upcoming schedule' });
                return;
            }
            log.info({ eventId, league, ms: Date.now() - started }, 'preview built');
            res.json({ built: true, ...built, calls: await (0, sports_store_1.predictionsForEvent)(pool, eventId) });
        }
        catch (err) {
            log.error({ err, eventId }, 'preview build failed');
            res.status(502).json({ error: 'could not build the preview', detail: err.message });
        }
    });
}
/** How far GET /games looks for the next game when the horizon holds none (a bye week, an off-season gap). */
const NEXT_GAME_LOOKAHEAD_DAYS = 35;
/**
 * @description The games and previews — what a followed team plays next, and the full picture
 * behind one of those games.
 * @param router - Router to extend.
 * @param pool - Postgres pool.
 * @returns Nothing.
 */
async function handleGamesExport(pool, req, res, mode) {
    const sub = requireSub(req, res);
    if (!sub)
        return;
    const parsed = (0, sports_slate_export_1.parseSlateExportQuery)(req.query);
    if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return;
    }
    const headOnly = String(req.method || 'GET').toUpperCase() === 'HEAD';
    const horizonDays = parsed.filter.days ?? sports_refresh_1.FOLLOWED_GAMES_HORIZON_DAYS;
    try {
        const followed = await (0, sports_store_1.listFollowed)(pool, sub);
        const { rows, upstreamOk } = followed.length
            ? await (0, sports_refresh_1.followedGames)(pool, followed, horizonDays)
            : { rows: [], upstreamOk: true };
        const rawRows = rows;
        const filtered = (0, sports_slate_export_1.filterSlateGames)(rawRows, parsed.filter);
        if (mode === 'summary') {
            const body = JSON.stringify({ summary: (0, sports_slate_export_1.summarizeSlateGames)(rawRows, filtered, parsed.filter, horizonDays, upstreamOk) });
            sendProtectedExport(res, { body, contentType: 'application/json; charset=utf-8', count: filtered.length, headOnly });
            return;
        }
        if (mode === 'csv') {
            sendProtectedExport(res, {
                body: (0, sports_slate_export_1.slateGamesToCsv)(filtered), contentType: 'text/csv; charset=utf-8',
                filename: 'sports-edge-games-slate.csv', count: filtered.length, headOnly,
            });
            return;
        }
        const body = JSON.stringify((0, sports_slate_export_1.buildSlateJsonExport)(rawRows, filtered, parsed.filter, horizonDays, upstreamOk), null, 2);
        sendProtectedExport(res, {
            body, contentType: 'application/json; charset=utf-8',
            filename: 'sports-edge-games-slate.json', count: filtered.length, headOnly,
        });
    }
    catch (err) {
        log.error({ err, sub, mode }, 'games slate export failed');
        res.status(500).json({ error: 'could not export upcoming games slate' });
    }
}
function registerGameRoutes(router, pool) {
    registerGetAndHead(router, '/games/summary', (req, res) => void handleGamesExport(pool, req, res, 'summary'));
    registerGetAndHead(router, '/games/export.csv', (req, res) => void handleGamesExport(pool, req, res, 'csv'));
    registerGetAndHead(router, '/games/export.json', (req, res) => void handleGamesExport(pool, req, res, 'json'));
    router.get('/games', async (req, res) => {
        const sub = requireSub(req, res);
        if (!sub)
            return;
        const started = Date.now();
        try {
            const followed = await (0, sports_store_1.listFollowed)(pool, sub);
            if (!followed.length) {
                res.json({ teams: [], games: [], awaitingFollow: true });
                return;
            }
            const horizonDays = Number(req.query.days) || sports_refresh_1.FOLLOWED_GAMES_HORIZON_DAYS;
            const { rows, upstreamOk } = await (0, sports_refresh_1.followedGames)(pool, followed, horizonDays);
            // An empty window (a bye week) read as "no games" with no hint of when the team plays next:
            // look further ahead once and name the next game, so the empty list is an answer, not a dead end.
            const next = !rows.length && upstreamOk ? await (0, sports_refresh_1.followedGames)(pool, followed, NEXT_GAME_LOOKAHEAD_DAYS) : null;
            const nextGame = next && next.upstreamOk ? next.rows[0]?.game ?? null : null;
            log.info({ sub, teams: followed.length, games: rows.length, upstreamOk, ms: Date.now() - started }, 'games served');
            // `upstreamOk` is what stops an unreachable schedule service from rendering as "your team is
            // not playing". An empty list is only an ANSWER when the read actually succeeded.
            res.json({ teams: followed, games: rows, awaitingFollow: false, upstreamOk, horizonDays,
                nextGame, nextGameLookaheadDays: NEXT_GAME_LOOKAHEAD_DAYS });
        }
        catch (err) {
            log.error({ err, sub }, 'games failed');
            res.status(500).json({ error: 'could not assemble upcoming games' });
        }
    });
    router.get('/status', async (req, res) => {
        const sub = requireSub(req, res);
        if (!sub)
            return;
        // The caller's last pass is read from the store; a store with no tables yet simply has none.
        const last = await (0, sports_refresh_1.lastPassAt)(pool, sub).catch(() => null);
        const deployment = await (0, sports_store_1.readSettings)(pool, sports_store_1.DEPLOYMENT_SCOPE).catch(() => ({}));
        const intervalMinutes = Number(deployment.refreshIntervalMinutes) || 180;
        const lineCaptureCadence = await (0, sports_refresh_1.currentCaptureCadence)(pool, intervalMinutes).catch(() => null);
        res.json({
            season: { nfl: (0, sports_refresh_1.currentSeason)('nfl'), nba: (0, sports_refresh_1.currentSeason)('nba') },
            refresh: { ...(0, sports_refresh_1.refreshStatus)(), lastPassAt: last, intervalMinutes, lineCaptureCadence, openWindows: open_windows_1.LEAGUE_OPEN_WINDOWS },
        });
    });
    // One refresh pass for the caller, inside this request: the `refresh-pass` schedule's target. Bounded by
    // the refresh interval; only an operator may force a pass inside it.
    router.post('/refresh/run', async (req, res) => {
        const sub = requireSub(req, res);
        if (!sub)
            return;
        const force = req.body?.force === true;
        if (force && !(0, authz_1.isOperator)(req)) {
            res.status(403).json({ error: 'forcing a refresh pass is operator-only' });
            return;
        }
        try {
            res.json(await (0, sports_refresh_1.runRefreshPass)(pool, sub, { force }));
        }
        catch (err) {
            log.error({ err }, 'requested refresh pass failed');
            res.status(502).json({ error: 'refresh pass failed', detail: err.message });
        }
    });
    router.post('/ratings/refresh', async (req, res) => {
        const sub = requireSub(req, res);
        if (!sub)
            return;
        if (!(0, authz_1.isOperator)(req)) {
            res.status(403).json({ error: 'rebuilding ratings is operator-only' });
            return;
        }
        const league = parseLeague(req.body?.league, res);
        if (!league)
            return;
        try {
            const built = await (0, sports_refresh_1.refreshRatings)(pool, league);
            res.json({ ok: true, league, games: built.games, carriedOver: built.carriedOver });
        }
        catch (err) {
            log.error({ err, league }, 'ratings refresh failed');
            res.status(502).json({ error: 'could not rebuild ratings' });
        }
    });
}
function resolveOptionalLeague(raw, res) {
    if (raw === undefined || raw === '' || raw === 'all')
        return undefined;
    return parseLeague(raw, res);
}
async function handleScorecard(pool, req, res) {
    if (!requireSub(req, res))
        return;
    const filterLeague = resolveOptionalLeague(req.query.league, res);
    if (filterLeague === null)
        return;
    try {
        const rows = await (0, sports_store_1.gradedRows)(pool);
        const scoped = filterLeague ? rows.filter((r) => r.league === filterLeague) : rows;
        res.json({ ...(0, sports_ledger_1.scorecardFromRows)(rows, filterLeague), calibration: (0, sports_ledger_export_1.calibrationDiagnostics)(scoped) });
    }
    catch (err) {
        log.error({ err }, 'scorecard failed');
        res.status(500).json({ error: 'could not read the scorecard' });
    }
}
async function handleScorecardExport(pool, req, res, kind) {
    if (!requireSub(req, res))
        return;
    const filterLeague = resolveOptionalLeague(req.query.league, res);
    if (filterLeague === null)
        return;
    const headOnly = String(req.method || 'GET').toUpperCase() === 'HEAD';
    try {
        const rows = await (0, sports_store_1.gradedRows)(pool);
        const card = (0, sports_ledger_1.scorecardFromRows)(rows, filterLeague);
        if (kind === 'csv') {
            sendProtectedExport(res, {
                body: (0, sports_ledger_export_1.scorecardToCsv)(card), contentType: 'text/csv; charset=utf-8',
                filename: 'sports-edge-scorecard.csv', count: card.verdicts.length, headOnly,
            });
            return;
        }
        const scoped = filterLeague ? rows.filter((r) => r.league === filterLeague) : rows;
        const body = JSON.stringify((0, sports_slate_export_1.buildScorecardJsonExport)(card, (0, sports_ledger_export_1.calibrationDiagnostics)(scoped), filterLeague), null, 2);
        sendProtectedExport(res, {
            body, contentType: 'application/json; charset=utf-8',
            filename: 'sports-edge-scorecard.json', count: card.verdicts.length, headOnly,
        });
    }
    catch (err) {
        log.error({ err, kind }, 'scorecard export failed');
        res.status(500).json({ error: 'could not export the scorecard' });
    }
}
async function handleLedger(pool, req, res, mode) {
    if (!requireSub(req, res))
        return;
    const parsed = (0, sports_ledger_export_1.parseLedgerFilters)(req.query);
    if ('error' in parsed) {
        res.status(400).json({ error: parsed.error });
        return;
    }
    const filters = parsed.filters;
    const headOnly = String(req.method || 'GET').toUpperCase() === 'HEAD';
    try {
        const q = (0, sports_ledger_export_1.ledgerSqlQuery)(filters);
        const r = await pool.query(q.sql, q.params);
        if (mode === 'csv') {
            sendProtectedExport(res, {
                body: (0, sports_ledger_export_1.ledgerRowsToCsv)(r.rows), contentType: 'text/csv; charset=utf-8',
                filename: 'sports-edge-ledger.csv', count: r.rows.length, headOnly,
            });
            return;
        }
        if (mode === 'json') {
            sendProtectedExport(res, {
                body: JSON.stringify((0, sports_follow_export_1.buildLedgerJsonExport)(r.rows, filters), null, 2),
                contentType: 'application/json; charset=utf-8',
                filename: 'sports-edge-ledger.json', count: r.rows.length, headOnly,
            });
            return;
        }
        res.json({ rows: r.rows, filters });
    }
    catch (err) {
        log.error({ err, mode }, mode === 'view' ? 'ledger failed' : 'ledger export failed');
        res.status(500).json({ error: mode === 'view' ? 'could not read the ledger' : 'could not export the ledger' });
    }
}
/**
 * @description The record — the scorecard's verdicts, calibration diagnostics, and the raw ledger.
 * These are the routes that make the package answerable rather than merely opinionated.
 * @param router - Router to extend.
 * @param pool - Postgres pool.
 * @returns Nothing.
 */
function registerRecordRoutes(router, pool) {
    router.get('/scorecard', (req, res) => void handleScorecard(pool, req, res));
    registerGetAndHead(router, '/scorecard.csv', (req, res) => void handleScorecardExport(pool, req, res, 'csv'));
    registerGetAndHead(router, '/scorecard.json', (req, res) => void handleScorecardExport(pool, req, res, 'json'));
    router.get('/ledger', (req, res) => void handleLedger(pool, req, res, 'view'));
    registerGetAndHead(router, '/ledger.csv', (req, res) => void handleLedger(pool, req, res, 'csv'));
    registerGetAndHead(router, '/ledger.json', (req, res) => void handleLedger(pool, req, res, 'json'));
}
/**
 * @description Settings, split by scope: cadence knobs are operator-only because one refresh
 * serves everyone, while horizon and alert knobs are the caller's own.
 * @param router - Router to extend.
 * @param pool - Postgres pool.
 * @returns Nothing.
 */
function registerSettingsRoutes(router, pool) {
    const DEPLOYMENT_KEYS = new Set(['refreshEnabled', 'refreshIntervalMinutes', 'ratingsRefreshHours']);
    router.get('/settings', async (req, res) => {
        const sub = requireSub(req, res);
        if (!sub)
            return;
        try {
            res.json({
                deployment: await (0, sports_store_1.readSettings)(pool, sports_store_1.DEPLOYMENT_SCOPE),
                user: await (0, sports_store_1.readSettings)(pool, sub),
                canEditDeployment: (0, authz_1.isOperator)(req),
            });
        }
        catch (err) {
            log.error({ err }, 'settings read failed');
            res.status(500).json({ error: 'could not read settings' });
        }
    });
    router.put('/settings', async (req, res) => {
        const sub = requireSub(req, res);
        if (!sub)
            return;
        const patch = (req.body && typeof req.body === 'object') ? req.body : {};
        const deployment = {};
        const user = {};
        for (const [k, v] of Object.entries(patch))
            (DEPLOYMENT_KEYS.has(k) ? deployment : user)[k] = v;
        if (Object.keys(deployment).length && !(0, authz_1.isOperator)(req)) {
            res.status(403).json({ error: 'the refresh cadence is operator-only' });
            return;
        }
        try {
            if (Object.keys(deployment).length)
                await (0, sports_store_1.writeSettings)(pool, sports_store_1.DEPLOYMENT_SCOPE, deployment);
            if (Object.keys(user).length)
                await (0, sports_store_1.writeSettings)(pool, sub, user);
            log.info({ sub, deployment: Object.keys(deployment), user: Object.keys(user) }, 'settings updated');
            res.json({ ok: true, deployment: await (0, sports_store_1.readSettings)(pool, sports_store_1.DEPLOYMENT_SCOPE), user: await (0, sports_store_1.readSettings)(pool, sub) });
        }
        catch (err) {
            log.error({ err }, 'settings write failed');
            res.status(500).json({ error: 'could not save settings' });
        }
    });
}
