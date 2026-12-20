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

import { Router, type Request, type Response } from 'express';
import * as fs from 'fs';
import * as path from 'path';
import type { Pool } from 'pg';
import { createChildLogger } from '@/shared/logger';
import type { AppContext } from '@/app/composition/app-context';
import { callerSub, servePage } from '@/app/routes/trading-routes-helpers';
import { isOperator } from '@/shared/middleware/authz';
import type { League } from './sports-odds';
import { scorecardFromRows } from './sports-ledger';
import { calibrationDiagnostics, ledgerRowsToCsv, ledgerSqlQuery, parseLedgerFilters, scorecardToCsv } from './sports-ledger-export';
import {
  buildFollowedTeamsJsonExport,
  buildLedgerJsonExport,
  followedTeamsToCsv,
  parseFollowExportQuery,
} from './sports-follow-export';
import {
  buildScorecardJsonExport,
  buildSlateJsonExport,
  filterSlateGames,
  parseSlateExportQuery,
  slateGamesToCsv,
  summarizeSlateGames,
} from './sports-slate-export';
import {
  DEPLOYMENT_SCOPE, ensureSchema, followTeam, gradedRows, listFollowed, predictionsForEvent,
  readPreview, readSettings, unfollowTeam, writeSettings,
} from './sports-store';
import { listTeams } from './sports-espn';
import {
  currentCaptureCadence, currentSeason, followedGames, FOLLOWED_GAMES_HORIZON_DAYS, lastPassAt,
  previewFor, refreshRatings, runRefreshPass, refreshStatus,
} from './sports-refresh';
import { registerFantasyMoved } from './sports-fantasy-moved';
import { summariseMovement } from './sports-line-history';
import { captureStats, ensureLineSchema, observationsFor } from './sports-line-store';
import { LEAGUE_OPEN_WINDOWS } from './open-windows';
import { registerQuantRoutes } from './sports-quant';

const log = createChildLogger({ module: 'sports-routes' });

/** Leagues this package will answer for. Anything else is a 400, never a silent empty result. */
const LEAGUES: League[] = ['nfl', 'ncaaf', 'nba'];

/** Package dir captured at load, as a fallback when ctx does not carry one. */
const LOAD_TIME_PACKAGE_DIR = process.env.OSHAL_APP_PACKAGE_DIR || '';

/**
 * @description Locate the directory holding the surface HTML, tolerating the three places a
 * package can be mounted from.
 * @param appPackageDir - Package directory from the app context, when present.
 * @returns Directory containing sports-edge.html.
 */
function surfaceDir(appPackageDir: string | undefined): string {
  const candidates = [
    appPackageDir ? path.join(appPackageDir, 'tools') : '',
    LOAD_TIME_PACKAGE_DIR ? path.join(LOAD_TIME_PACKAGE_DIR, 'tools') : '',
    path.resolve(__dirname, '../tools'),
  ].filter(Boolean) as string[];
  return candidates.find((d) => fs.existsSync(path.join(d, 'sports-edge.html'))) || candidates[candidates.length - 1];
}

/** Rejects an unknown league rather than returning an empty result that reads like "no games". */
function parseLeague(value: unknown, res: Response): League | null {
  const league = String(value || '').toLowerCase() as League;
  if (!LEAGUES.includes(league)) {
    res.status(400).json({ error: `league must be one of ${LEAGUES.join(', ')}` });
    return null;
  }
  return league;
}

/** Resolves the caller or answers 401. Returns null when it has already answered. */
function requireSub(req: Request, res: Response): string | null {
  const sub = callerSub(req);
  if (!sub) { res.status(401).json({ error: 'authentication required' }); return null; }
  return sub;
}

/**
 * @description Build the package's router.
 * @param ctx - App context supplying the pool and package directory.
 * @returns The mounted router.
 */
export function createSportsEdgeRoutes(ctx: AppContext): Router {
  const pool: Pool = ctx.pool;
  const toolsDir = surfaceDir(ctx.appPackageDir);
  const router = Router();
  ensureSchema(pool).catch((err) => log.error({ err }, 'sports-edge schema ensure failed'));
  ensureLineSchema(pool).catch((err) => log.error({ err }, 'sports-edge line schema ensure failed'));
  // No background timer: a refresh pass runs only inside an admitted request (POST /refresh/run, which
  // the manifest's `refresh-pass` schedule fires as the person who activated it).

  router.get('/', servePage(toolsDir, 'sports-edge.html'));
  router.get('/ui', servePage(toolsDir, 'sports-edge.html'));
  router.get('/concierge.css', (_req: Request, res: Response) => {
    res.setHeader('content-type', 'text/css; charset=utf-8');
    res.setHeader('cache-control', 'no-store');
    res.sendFile(path.join(toolsDir, 'concierge.css'));
  });
  router.get('/concierge.js', (_req: Request, res: Response) => {
    res.setHeader('content-type', 'application/javascript; charset=utf-8');
    res.setHeader('cache-control', 'no-store');
    res.sendFile(path.join(toolsDir, 'concierge.js'));
  });
  router.get('/slate-export-ui.js', (_req: Request, res: Response) => {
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
  registerQuantRoutes(router, pool);
  // The fantasy half moved to the fantasy-football package (ADR-146 D1); its old routes say so.
  registerFantasyMoved(router);
  return router;
}

/**
 * @description The line-capture reads: how much history exists, and one game's movement.
 * @param router - Router to extend.
 * @param pool - Postgres pool.
 * @returns Nothing.
 */
function registerLineRoutes(router: Router, pool: Pool): void {
  router.get('/lines/status', async (req: Request, res: Response) => {
    if (!requireSub(req, res)) return;
    try {
      const [stats, deployment] = await Promise.all([
        captureStats(pool),
        readSettings(pool, DEPLOYMENT_SCOPE).catch(() => ({} as Record<string, unknown>)),
      ]);
      const slowMinutes = Number(deployment.refreshIntervalMinutes) || 180;
      const cadence = await currentCaptureCadence(pool, slowMinutes);
      res.json({
        ...stats,
        openWindows: LEAGUE_OPEN_WINDOWS,
        cadence,
        note: 'Opening lines cannot be backfilled — confirmed-open requires capturing inside the league open window right after a no-price poll.',
      });
    } catch (err) {
      log.error({ err }, 'line status failed');
      res.status(500).json({ error: 'could not read the capture status' });
    }
  });

  router.get('/lines/:eventId', async (req: Request, res: Response) => {
    if (!requireSub(req, res)) return;
    try {
      const book = typeof req.query.book === 'string' && req.query.book ? req.query.book : undefined;
      const rows = await observationsFor(pool, String(req.params.eventId), book);
      if (!rows.length) { res.status(404).json({ error: 'no line history captured for that game' }); return; }
      const kickoff = typeof req.query.kickoff === 'string' && req.query.kickoff
        ? req.query.kickoff : (rows[0]?.gameDate ?? null);
      res.json({
        eventId: String(req.params.eventId),
        observations: rows,
        movement: summariseMovement(rows, kickoff),
      });
    } catch (err) {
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
function sendProtectedExport(
  res: Response,
  opts: { body: string; contentType: string; filename?: string; count?: number; headOnly: boolean },
): void {
  const bytes = Buffer.byteLength(opts.body, 'utf8');
  res.setHeader('cache-control', 'private, no-store');
  res.setHeader('x-content-type-options', 'nosniff');
  if (opts.filename) res.setHeader('content-disposition', `attachment; filename="${opts.filename}"`);
  if (opts.count !== undefined) res.setHeader('x-export-count', String(opts.count));
  res.setHeader('content-length', String(bytes));
  res.type(opts.contentType);
  if (opts.headOnly) {
    if (typeof res.end === 'function') { res.status(200).end(''); return; }
    res.status(200).send('');
    return;
  }
  res.status(200).send(opts.body);
}

function registerGetAndHead(router: Router, routePath: string, handler: (req: Request, res: Response) => void): void {
  router.get(routePath, handler);
  if (typeof router.head === 'function') router.head(routePath, handler);
}

function registerTeamRoutes(router: Router, pool: Pool): void {
  router.get('/teams', async (req: Request, res: Response) => {
    if (!requireSub(req, res)) return;
    const league = parseLeague(req.query.league, res);
    if (!league) return;
    try {
      const teams = await listTeams(league, { log: (e, f) => log.debug(f, e) });
      res.json({ league, teams });
    } catch (err) {
      log.error({ err, league }, 'team list failed');
      res.status(502).json({ error: 'could not reach the schedule service' });
    }
  });

  const handleFollowExport = (kind: 'csv' | 'json') => async (req: Request, res: Response): Promise<void> => {
    const sub = requireSub(req, res);
    if (!sub) return;
    const parsed = parseFollowExportQuery(req.query as Record<string, unknown>);
    if ('error' in parsed) { res.status(400).json({ error: parsed.error }); return; }
    const headOnly = String(req.method || 'GET').toUpperCase() === 'HEAD';
    try {
      const teams = await listFollowed(pool, sub) as unknown as Record<string, unknown>[];
      const payload = buildFollowedTeamsJsonExport(teams, parsed.filter);
      const body = kind === 'csv' ? followedTeamsToCsv(teams, parsed.filter) : JSON.stringify(payload, null, 2);
      sendProtectedExport(res, {
        body,
        contentType: kind === 'csv' ? 'text/csv; charset=utf-8' : 'application/json; charset=utf-8',
        filename: `sports-edge-followed-teams.${kind}`,
        count: payload.matched,
        headOnly,
      });
    } catch (err) {
      log.error({ err, kind }, 'followed teams export failed');
      res.status(500).json({ error: 'could not export followed teams' });
    }
  };

  registerGetAndHead(router, '/follow/export.csv', (req, res) => void handleFollowExport('csv')(req, res));
  registerGetAndHead(router, '/follow/export.json', (req, res) => void handleFollowExport('json')(req, res));

  router.get('/follow', async (req: Request, res: Response) => {
    const sub = requireSub(req, res);
    if (!sub) return;
    try {
      res.json({ teams: await listFollowed(pool, sub) });
    } catch (err) {
      log.error({ err }, 'followed list failed');
      res.status(500).json({ error: 'could not read followed teams' });
    }
  });

  router.post('/follow', async (req: Request, res: Response) => {
    const sub = requireSub(req, res);
    if (!sub) return;
    const league = parseLeague(req.body?.league, res);
    if (!league) return;
    const team = String(req.body?.team || '').toUpperCase().trim();
    const teamId = String(req.body?.teamId || '').trim();
    if (!team || !teamId) { res.status(400).json({ error: 'team and teamId are required' }); return; }
    try {
      await followTeam(pool, sub, { league, team, teamId, displayName: req.body?.displayName || null });
      log.info({ sub, league, team }, 'team followed');
      res.json({ ok: true, teams: await listFollowed(pool, sub) });
    } catch (err) {
      log.error({ err, league, team }, 'follow failed');
      res.status(500).json({ error: 'could not follow that team' });
    }
  });

  router.delete('/follow/:league/:team', async (req: Request, res: Response) => {
    const sub = requireSub(req, res);
    if (!sub) return;
    try {
      const removed = await unfollowTeam(pool, sub, String(req.params.league), String(req.params.team).toUpperCase());
      res.json({ ok: true, removed, teams: await listFollowed(pool, sub) });
    } catch (err) {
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
function registerPreviewRoutes(router: Router, pool: Pool): void {
  router.get('/preview/:eventId', async (req: Request, res: Response) => {
    if (!requireSub(req, res)) return;
    const eventId = String(req.params.eventId);
    try {
      const stored = await readPreview(pool, eventId);
      if (!stored) { res.json({ built: false, eventId, reason: 'no preview has been built for this game yet' }); return; }
      res.json({ built: true, ...stored, calls: await predictionsForEvent(pool, eventId) });
    } catch (err) {
      log.error({ err, eventId }, 'preview read failed');
      res.status(500).json({ error: 'could not read the stored preview' });
    }
  });

  router.post('/preview/:eventId/build', async (req: Request, res: Response) => {
    if (!requireSub(req, res)) return;
    const league = parseLeague(req.body?.league ?? req.query.league, res);
    if (!league) return;
    const eventId = String(req.params.eventId);
    const started = Date.now();
    try {
      const built = await previewFor(pool, league, eventId, req.body?.refresh === true);
      if (!built) { res.status(404).json({ error: 'that game is not on the upcoming schedule' }); return; }
      log.info({ eventId, league, ms: Date.now() - started }, 'preview built');
      res.json({ built: true, ...built, calls: await predictionsForEvent(pool, eventId) });
    } catch (err) {
      log.error({ err, eventId }, 'preview build failed');
      res.status(502).json({ error: 'could not build the preview', detail: (err as Error).message });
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
async function handleGamesExport(pool: Pool, req: Request, res: Response, mode: 'summary' | 'csv' | 'json'): Promise<void> {
  const sub = requireSub(req, res);
  if (!sub) return;
  const parsed = parseSlateExportQuery(req.query as Record<string, unknown>);
  if (!parsed.ok) { res.status(400).json({ error: parsed.error }); return; }
  const headOnly = String(req.method || 'GET').toUpperCase() === 'HEAD';
  const horizonDays = parsed.filter.days ?? FOLLOWED_GAMES_HORIZON_DAYS;
  try {
    const followed = await listFollowed(pool, sub);
    const { rows, upstreamOk } = followed.length
      ? await followedGames(pool, followed, horizonDays)
      : { rows: [], upstreamOk: true };
    const rawRows = rows as unknown as Record<string, unknown>[];
    const filtered = filterSlateGames(rawRows, parsed.filter);
    if (mode === 'summary') {
      const body = JSON.stringify({ summary: summarizeSlateGames(rawRows, filtered, parsed.filter, horizonDays, upstreamOk) });
      sendProtectedExport(res, { body, contentType: 'application/json; charset=utf-8', count: filtered.length, headOnly });
      return;
    }
    if (mode === 'csv') {
      sendProtectedExport(res, {
        body: slateGamesToCsv(filtered), contentType: 'text/csv; charset=utf-8',
        filename: 'sports-edge-games-slate.csv', count: filtered.length, headOnly,
      });
      return;
    }
    const body = JSON.stringify(buildSlateJsonExport(rawRows, filtered, parsed.filter, horizonDays, upstreamOk), null, 2);
    sendProtectedExport(res, {
      body, contentType: 'application/json; charset=utf-8',
      filename: 'sports-edge-games-slate.json', count: filtered.length, headOnly,
    });
  } catch (err) {
    log.error({ err, sub, mode }, 'games slate export failed');
    res.status(500).json({ error: 'could not export upcoming games slate' });
  }
}

function registerGameRoutes(router: Router, pool: Pool): void {
  registerGetAndHead(router, '/games/summary', (req, res) => void handleGamesExport(pool, req, res, 'summary'));
  registerGetAndHead(router, '/games/export.csv', (req, res) => void handleGamesExport(pool, req, res, 'csv'));
  registerGetAndHead(router, '/games/export.json', (req, res) => void handleGamesExport(pool, req, res, 'json'));

  router.get('/games', async (req: Request, res: Response) => {
    const sub = requireSub(req, res);
    if (!sub) return;
    const started = Date.now();
    try {
      const followed = await listFollowed(pool, sub);
      if (!followed.length) { res.json({ teams: [], games: [], awaitingFollow: true }); return; }
      const horizonDays = Number(req.query.days) || FOLLOWED_GAMES_HORIZON_DAYS;
      const { rows, upstreamOk } = await followedGames(pool, followed, horizonDays);
      // An empty window (a bye week) read as "no games" with no hint of when the team plays next:
      // look further ahead once and name the next game, so the empty list is an answer, not a dead end.
      const next = !rows.length && upstreamOk ? await followedGames(pool, followed, NEXT_GAME_LOOKAHEAD_DAYS) : null;
      const nextGame = next && next.upstreamOk ? next.rows[0]?.game ?? null : null;
      log.info({ sub, teams: followed.length, games: rows.length, upstreamOk, ms: Date.now() - started }, 'games served');
      // `upstreamOk` is what stops an unreachable schedule service from rendering as "your team is
      // not playing". An empty list is only an ANSWER when the read actually succeeded.
      res.json({ teams: followed, games: rows, awaitingFollow: false, upstreamOk, horizonDays,
        nextGame, nextGameLookaheadDays: NEXT_GAME_LOOKAHEAD_DAYS });
    } catch (err) {
      log.error({ err, sub }, 'games failed');
      res.status(500).json({ error: 'could not assemble upcoming games' });
    }
  });

  router.get('/status', async (req: Request, res: Response) => {
    const sub = requireSub(req, res);
    if (!sub) return;
    // The caller's last pass is read from the store; a store with no tables yet simply has none.
    const last = await lastPassAt(pool, sub).catch(() => null);
    const deployment = await readSettings(pool, DEPLOYMENT_SCOPE).catch(() => ({} as Record<string, unknown>));
    const intervalMinutes = Number(deployment.refreshIntervalMinutes) || 180;
    const lineCaptureCadence = await currentCaptureCadence(pool, intervalMinutes).catch(() => null);
    res.json({
      season: { nfl: currentSeason('nfl'), nba: currentSeason('nba') },
      refresh: { ...refreshStatus(), lastPassAt: last, intervalMinutes, lineCaptureCadence, openWindows: LEAGUE_OPEN_WINDOWS },
    });
  });

  // One refresh pass for the caller, inside this request: the `refresh-pass` schedule's target. Bounded by
  // the refresh interval; only an operator may force a pass inside it.
  router.post('/refresh/run', async (req: Request, res: Response) => {
    const sub = requireSub(req, res);
    if (!sub) return;
    const force = req.body?.force === true;
    if (force && !isOperator(req)) { res.status(403).json({ error: 'forcing a refresh pass is operator-only' }); return; }
    try {
      res.json(await runRefreshPass(pool, sub, { force }));
    } catch (err) {
      log.error({ err }, 'requested refresh pass failed');
      res.status(502).json({ error: 'refresh pass failed', detail: (err as Error).message });
    }
  });

  router.post('/ratings/refresh', async (req: Request, res: Response) => {
    const sub = requireSub(req, res);
    if (!sub) return;
    if (!isOperator(req)) { res.status(403).json({ error: 'rebuilding ratings is operator-only' }); return; }
    const league = parseLeague(req.body?.league, res);
    if (!league) return;
    try {
      const built = await refreshRatings(pool, league);
      res.json({ ok: true, league, games: built.games, carriedOver: built.carriedOver });
    } catch (err) {
      log.error({ err, league }, 'ratings refresh failed');
      res.status(502).json({ error: 'could not rebuild ratings' });
    }
  });
}

function resolveOptionalLeague(raw: unknown, res: Response): League | undefined | null {
  if (raw === undefined || raw === '' || raw === 'all') return undefined;
  return parseLeague(raw, res);
}

async function handleScorecard(pool: Pool, req: Request, res: Response): Promise<void> {
  if (!requireSub(req, res)) return;
  const filterLeague = resolveOptionalLeague(req.query.league, res);
  if (filterLeague === null) return;
  try {
    const rows = await gradedRows(pool);
    const scoped = filterLeague ? rows.filter((r) => r.league === filterLeague) : rows;
    res.json({ ...scorecardFromRows(rows, filterLeague), calibration: calibrationDiagnostics(scoped) });
  } catch (err) {
    log.error({ err }, 'scorecard failed');
    res.status(500).json({ error: 'could not read the scorecard' });
  }
}

async function handleScorecardExport(pool: Pool, req: Request, res: Response, kind: 'csv' | 'json'): Promise<void> {
  if (!requireSub(req, res)) return;
  const filterLeague = resolveOptionalLeague(req.query.league, res);
  if (filterLeague === null) return;
  const headOnly = String(req.method || 'GET').toUpperCase() === 'HEAD';
  try {
    const rows = await gradedRows(pool);
    const card = scorecardFromRows(rows, filterLeague);
    if (kind === 'csv') {
      sendProtectedExport(res, {
        body: scorecardToCsv(card), contentType: 'text/csv; charset=utf-8',
        filename: 'sports-edge-scorecard.csv', count: card.verdicts.length, headOnly,
      });
      return;
    }
    const scoped = filterLeague ? rows.filter((r) => r.league === filterLeague) : rows;
    const body = JSON.stringify(buildScorecardJsonExport(card, calibrationDiagnostics(scoped), filterLeague), null, 2);
    sendProtectedExport(res, {
      body, contentType: 'application/json; charset=utf-8',
      filename: 'sports-edge-scorecard.json', count: card.verdicts.length, headOnly,
    });
  } catch (err) {
    log.error({ err, kind }, 'scorecard export failed');
    res.status(500).json({ error: 'could not export the scorecard' });
  }
}

async function handleLedger(pool: Pool, req: Request, res: Response, mode: 'view' | 'csv' | 'json'): Promise<void> {
  if (!requireSub(req, res)) return;
  const parsed = parseLedgerFilters(req.query as Record<string, unknown>);
  if ('error' in parsed) { res.status(400).json({ error: parsed.error }); return; }
  const filters = parsed.filters;
  const headOnly = String(req.method || 'GET').toUpperCase() === 'HEAD';
  try {
    const q = ledgerSqlQuery(filters);
    const r = await pool.query(q.sql, q.params);
    if (mode === 'csv') {
      sendProtectedExport(res, {
        body: ledgerRowsToCsv(r.rows), contentType: 'text/csv; charset=utf-8',
        filename: 'sports-edge-ledger.csv', count: r.rows.length, headOnly,
      });
      return;
    }
    if (mode === 'json') {
      sendProtectedExport(res, {
        body: JSON.stringify(buildLedgerJsonExport(r.rows, filters), null, 2),
        contentType: 'application/json; charset=utf-8',
        filename: 'sports-edge-ledger.json', count: r.rows.length, headOnly,
      });
      return;
    }
    res.json({ rows: r.rows, filters });
  } catch (err) {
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
function registerRecordRoutes(router: Router, pool: Pool): void {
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
function registerSettingsRoutes(router: Router, pool: Pool): void {
  const DEPLOYMENT_KEYS = new Set(['refreshEnabled', 'refreshIntervalMinutes', 'ratingsRefreshHours']);

  router.get('/settings', async (req: Request, res: Response) => {
    const sub = requireSub(req, res);
    if (!sub) return;
    try {
      res.json({
        deployment: await readSettings(pool, DEPLOYMENT_SCOPE),
        user: await readSettings(pool, sub),
        canEditDeployment: isOperator(req),
      });
    } catch (err) {
      log.error({ err }, 'settings read failed');
      res.status(500).json({ error: 'could not read settings' });
    }
  });

  router.put('/settings', async (req: Request, res: Response) => {
    const sub = requireSub(req, res);
    if (!sub) return;
    const patch = (req.body && typeof req.body === 'object') ? req.body as Record<string, unknown> : {};
    const deployment: Record<string, unknown> = {};
    const user: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(patch)) (DEPLOYMENT_KEYS.has(k) ? deployment : user)[k] = v;
    if (Object.keys(deployment).length && !isOperator(req)) {
      res.status(403).json({ error: 'the refresh cadence is operator-only' });
      return;
    }
    try {
      if (Object.keys(deployment).length) await writeSettings(pool, DEPLOYMENT_SCOPE, deployment);
      if (Object.keys(user).length) await writeSettings(pool, sub, user);
      log.info({ sub, deployment: Object.keys(deployment), user: Object.keys(user) }, 'settings updated');
      res.json({ ok: true, deployment: await readSettings(pool, DEPLOYMENT_SCOPE), user: await readSettings(pool, sub) });
    } catch (err) {
      log.error({ err }, 'settings write failed');
      res.status(500).json({ error: 'could not save settings' });
    }
  });
}
