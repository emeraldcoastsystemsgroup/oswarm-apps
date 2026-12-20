/**
 * Fantasy Football routes — /api/fantasy-football.
 *
 * OWNERSHIP IS PER PERSON (ADR-146 Q2). Three things make that true here, and each is
 * enforced below the handler as well as in it:
 *   - every table is user_sub-keyed under FORCED exact-owner row-level security (fantasy-store.ts,
 *     migrations/001-002), so even a handler that forgot the owner would read nothing;
 *   - the ESPN connection used is the caller's OWN personal connection (fantasy-context.ts);
 *   - a caller only ever sees the team their own ESPN account owns in a league, or their own
 *     hand-typed league.
 *
 * EVERY RECOMMENDATION IS REGISTERED BEFORE KICKOFF. `GET /lineup` writes the start/sit calls and the
 * week's decision (advised lineup, highest-projected lineup, both win probabilities, the swaps) into
 * the caller's ledgers, and grades whatever of the caller's completed weeks is due before it builds.
 *
 * Mounted behind oidc per the manifest; handlers ALSO self-gate via callerSub, so a mounting
 * mistake cannot expose a person's league anonymously.
 *
 *
 * @module fantasy-routes
 */

import * as fs from 'fs';
import * as path from 'path';
import { Router, type Request, type Response } from 'express';
import type { Pool } from 'pg';
import { createChildLogger } from '@/shared/logger';
import type { AppContext } from '@/app/composition/app-context';
import { servePage } from '@/app/routes/trading-routes-helpers';
import {
  findOwnTeam, opponentOutcomeFor, readCurrentScoringPeriod, readLeagueSettings, readLeagueSettingsOutcome, readMatchupsOutcome, readTeams,
  type FantasyCredential, type FantasyTeam, type LeagueSettings, type PlayerWeekActual,
} from '@/features/fantasy-leagues';
import { lineupMoments, optimiseForWin, type LineupMoments, type WeighedPlayer } from './fantasy-winprob';
import { historyFor, joinRoster } from './fantasy-roster';
import { applyScoring, openSlotStarts, optimiseLineup, startSitCalls, type FantasyPlayer, type ScoringItem } from './fantasy-scoring';
import {
  ensureFantasySchema, fantasyRecord, linkLeague, listCalls, listLeagues, readPlayerWeeks, recordCalls, unlinkLeague,
} from './fantasy-store';
import {
  buildWeekRecordJsonExport,
  parseRecordExportQuery,
  weekRowsToCsv,
} from './fantasy-record-export';
import { answerUnreachable, credentialFor, credentialUnsupported, espn, resolveLeagueContext, type LeagueContext, type LeagueRequest } from './fantasy-context';
import { leagueRequestOf, requireSub, sendContextFailure } from './fantasy-http';
import { projectionsFor, seasonOf, type FeedState } from './fantasy-feed';
import { gradeWeek, openWeeks, recordOpponentOutcome, recordWeek, weekRecord, type OpponentScoreInput } from './fantasy-grading';
import { readManualLeague, scoringRefusedBody, zeroScoringReason } from './fantasy-manual';
import { registerManageRoutes } from './fantasy-manage-routes';
import { registerFantasyQuantRoutes } from './fantasy-quant';

const log = createChildLogger({ module: 'fantasy-football-routes' });

/** Package dir captured at load, as a fallback when ctx does not carry one. */
const LOAD_TIME_PACKAGE_DIR = process.env.OSHAL_APP_PACKAGE_DIR || '';

/**
 * @description Locate the directory holding the surface HTML.
 * @param appPackageDir - Package directory from the app context, when present.
 * @returns Directory containing fantasy-football.html.
 */
function surfaceDir(appPackageDir: string | undefined): string {
  const candidates = [
    appPackageDir ? path.join(appPackageDir, 'tools') : '',
    LOAD_TIME_PACKAGE_DIR ? path.join(LOAD_TIME_PACKAGE_DIR, 'tools') : '',
    path.resolve(__dirname, '../tools'),
  ].filter(Boolean) as string[];
  return candidates.find((d) => fs.existsSync(path.join(d, 'fantasy-football.html'))) || candidates[candidates.length - 1];
}

/**
 * @description Build the package's router.
 * @param ctx - App context supplying the pool and package directory.
 * @returns The mounted router.
 */
export function createFantasyFootballRoutes(ctx: AppContext): Router {
  const pool: Pool = ctx.pool;
  const toolsDir = surfaceDir(ctx.appPackageDir);
  const router = Router();
  ensureFantasySchema(pool).catch((err) => log.error({ err }, 'fantasy-football schema ensure failed'));
  router.get('/', servePage(toolsDir, 'fantasy-football.html'));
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
  registerAccountRoutes(router, pool);
  registerLineupRoute(router, pool);
  registerRecordRoutes(router, pool);
  registerManageRoutes(router, pool);
  registerFantasyQuantRoutes(router, pool);
  return router;
}

/**
 * @description Connection status and league link/unlink.
 * @param router - The package's router.
 * @param pool - Postgres pool.
 * @returns Nothing.
 */
function registerAccountRoutes(router: Router, pool: Pool): void {
  router.get('/status', async (req: Request, res: Response) => {
    const sub = requireSub(req, res);
    if (!sub) return;
    try {
      const { cred, sharedOnly } = await credentialFor(pool, sub);
      res.json({
        connected: Boolean(cred),
        // The SWID identifies the account and is not a secret; espn_s2 is NEVER returned.
        swid: cred?.swid || null,
        season: seasonOf(req.query.season),
        leagues: await listLeagues(pool, sub),
        // Present (false) only where the runtime says it cannot carry ESPN's cookies; connecting cannot
        // help there. Absent where the skill says nothing, rather than claiming support nobody reported.
        ...(credentialUnsupported() ? { credentialSupported: false } : {}),
        connectHint: cred ? null : credentialUnsupported() || (sharedOnly
          ? 'Only a household-shared ESPN connection is available, and this app uses your own account only. Connect your own ESPN Fantasy on the connectors page, or type your league in by hand.'
          : 'Connect ESPN Fantasy on the connectors page (SWID in the account field, espn_s2 as the token), or type your league in by hand.'),
      });
    } catch (err) {
      log.error({ err }, 'fantasy status failed');
      res.status(500).json({ error: 'could not read fantasy status' });
    }
  });
  router.post('/link', async (req: Request, res: Response) => {
    const sub = requireSub(req, res);
    if (sub) await linkHandler(pool, sub, req, res);
  });
  router.delete('/leagues/:season/:leagueId', async (req: Request, res: Response) => {
    const sub = requireSub(req, res);
    if (!sub) return;
    try {
      const removed = await unlinkLeague(pool, sub, seasonOf(req.params.season), String(req.params.leagueId));
      res.json({ ok: true, removed, leagues: await listLeagues(pool, sub) });
    } catch (err) {
      log.error({ err }, 'fantasy unlink failed');
      res.status(500).json({ error: 'could not unlink that league' });
    }
  });
}

/**
 * @description Link a league to the caller, resolving their own team from their SWID.
 * @param pool - Postgres pool.
 * @param sub - Caller's subject.
 * @param req - Request carrying leagueId and season.
 * @param res - Response.
 * @returns Nothing.
 */
async function linkHandler(pool: Pool, sub: string, req: Request, res: Response): Promise<void> {
  const season = seasonOf(req.body?.season);
  const leagueId = String(req.body?.leagueId || '').trim();
  if (!/^\d+$/.test(leagueId)) { res.status(400).json({ error: 'leagueId must be the numeric id from your league URL' }); return; }
  try {
    const { cred } = await credentialFor(pool, sub);
    const { settings, failure } = await readLeagueSettingsOutcome(season, leagueId, cred, espn);
    if (!settings) {
      if (answerUnreachable(res, failure)) return;
      res.status(cred ? 404 : 403).json({
        error: cred
          ? 'ESPN would not return that league — check the id and season, and that this ESPN account is in it.'
          : credentialUnsupported() || 'That league is private. Connect ESPN Fantasy first, then link it — or type the league in by hand.',
      });
      return;
    }
    const teams = await readTeams(season, leagueId, settings.scoringPeriodId, cred, espn);
    const own = cred ? findOwnTeam(teams, cred.swid) : null;
    await linkLeague(pool, sub, {
      season, leagueId, leagueName: settings.name, teamId: own?.teamId ?? null, teamName: own?.name ?? null,
    });
    log.info({ season, leagueId, teams: teams.length, ownTeam: own?.teamId ?? null }, 'fantasy league linked');
    res.json({
      ok: true, league: settings.name, teamName: own?.name || null, teams: teams.length,
      // Linked, but no team could be matched: say why rather than leave a blank team.
      teamNote: own ? null : (cred ? 'No team in that league belongs to this ESPN account.' : credentialUnsupported()),
      leagues: await listLeagues(pool, sub),
    });
  } catch (err) {
    log.error({ err, season, leagueId }, 'fantasy link failed');
    res.status(502).json({ error: 'could not reach ESPN to link that league' });
  }
}

/**
 * @description The lineup advisor: the P(win)-optimal lineup for the caller's own team — from their
 * ESPN league or their hand-typed one — and the swaps that get there. GET only computes it (a reader
 * request writes nothing); POST /lineup/record grades the due weeks first and records the week's
 * decision and calls, which is the forward test the record screen shows.
 * @param router - The package's router.
 * @param pool - Postgres pool.
 * @returns Nothing.
 */
function registerLineupRoute(router: Router, pool: Pool): void {
  router.get('/lineup', async (req: Request, res: Response) => {
    const sub = requireSub(req, res);
    if (!sub) return;
    await serveLineup(res, pool, sub, leagueRequestOf(req.query as Record<string, unknown>), false);
  });
  router.post('/lineup/record', async (req: Request, res: Response) => {
    const sub = requireSub(req, res);
    if (!sub) return;
    const request = leagueRequestOf({ ...(req.query as Record<string, unknown>), ...(req.body || {}) });
    // Grade what is due first, so the ledger shown beside the lineup is current. A grading failure is
    // logged and never costs the caller the lineup.
    await gradeDue(pool, sub, request.season).catch((err) => log.error({ err }, 'opportunistic grading failed'));
    await serveLineup(res, pool, sub, request, true);
  });
}

/**
 * @description Resolve the league and answer the lineup, recording it only when asked.
 * @param res - Response.
 * @param pool - Postgres pool.
 * @param sub - Caller's subject.
 * @param request - The league request.
 * @param record - Whether to record the week's decision and calls (writer requests only).
 * @returns Nothing.
 */
async function serveLineup(res: Response, pool: Pool, sub: string, request: LeagueRequest, record: boolean): Promise<void> {
  try {
    const result = await resolveLeagueContext(pool, sub, request);
    if (!result.ok) { sendContextFailure(res, result); return; }
    res.json(await buildLineup(pool, sub, result.ctx, record));
  } catch (err) {
    log.error({ err, season: request.season, record }, 'lineup failed');
    res.status(502).json({ error: 'could not build the lineup' });
  }
}

/**
 * @description The opponent's own best lineup, as moments — deliberately THEIR optimal lineup, the
 * only assumption about an opponent that cannot flatter us.
 * @param opponent - The opposing team, or null when the schedule gave no opponent.
 * @param projections - The projection feed.
 * @param settings - The league's rules.
 * @param history - Weekly point totals per player id.
 * @returns Their moments, or null when there is nobody to play.
 */
function opponentMoments(
  opponent: FantasyTeam | null, projections: Record<number, FantasyPlayer>,
  settings: LeagueSettings, history: Map<number, number[]>,
): LineupMoments | null {
  if (!opponent) return null;
  const roster = joinRoster(opponent.entries, projections, history);
  const best = optimiseLineup(roster, settings.slots, settings.scoring);
  return lineupMoments(best.starters.map((a) => a.player as WeighedPlayer), settings.scoring);
}

/**
 * @description The caller's stored weekly lines for these players before the week being set. A
 * failed read is logged and served as no history, which leaves the projections alone.
 * @param pool - Postgres pool.
 * @param sub - Caller's subject.
 * @param at - Season, league key (for the log) and the week being set.
 * @param playerIds - Both rosters' player ids.
 * @returns The stored lines, or none after logging the error.
 */
async function historyRowsOrNone(
  pool: Pool, sub: string, at: { season: number; leagueKey: string; week: number }, playerIds: number[],
): Promise<PlayerWeekActual[]> {
  return readPlayerWeeks(pool, sub, at.season, at.week, playerIds).catch((err: unknown): PlayerWeekActual[] => {
    log.error({ err, ...at }, 'player-week history read failed; weighing projections alone');
    return [];
  });
}

/**
 * @description Build the lineup response: read the opponent, score both rosters with their
 * histories and optimise for P(win). With no projection available it answers the feed's failure and
 * no numbers. Only a recording request writes (the calls and the week's decision, before kickoff).
 * @param pool - Postgres pool.
 * @param sub - Caller's subject.
 * @param ctx - The league, from either source.
 * @param record - Whether this request may write.
 * @returns The response body.
 */
async function buildLineup(pool: Pool, sub: string, ctx: LeagueContext, record: boolean): Promise<Record<string, unknown>> {
  const { season, week, settings, teams, own } = ctx;
  const zero = zeroScoringReason(settings.scoring);
  if (zero) {
    log.warn({ source: ctx.source, season, week }, 'lineup refused: the league scoring scores nothing');
    return scoringRefusedBody(ctx, zero);
  }
  const started = Date.now();
  const read = await projectionsFor(pool, sub, season, week, { persist: record });
  const fixture = opponentOutcomeFor(ctx.matchups, own.teamId, week);
  const opponent = fixture.opponentTeamId === null ? null : teams.find((t) => t.teamId === fixture.opponentTeamId) || null;
  if (!Object.keys(read.players).length) return unavailableBody(ctx, read.feed, opponent);
  const ids = [...own.rosterPlayerIds, ...(opponent?.rosterPlayerIds || [])];
  // Strictly before the week being set: a player who has not kicked off would enter as a zero.
  const stored = await historyRowsOrNone(pool, sub, { season, leagueKey: ctx.key, week }, ids);
  const history = historyFor(mergeWeeks(stored, read.weeks, week, ids), settings.scoring);
  const roster = joinRoster(own.entries, read.players, history);
  const theirs = opponentMoments(opponent, read.players, settings, history);
  const win = optimiseForWin(roster, settings.slots, settings.scoring, theirs);
  const calls = startSitCalls(own.startingPlayerIds, win.lineup, settings.scoring, roster);
  const currentTotal = currentLineupTotal(own.startingPlayerIds, roster, settings.scoring);
  const registered = record ? await recordLineup(pool, sub, ctx, { win, theirs, calls, currentTotal, opponent }) : 0;
  log.info({
    source: ctx.source, season, week, roster: roster.length, calls: calls.length, registered, record,
    playersWithHistory: roster.filter((p) => p.pointsHistory?.length).length,
    posture: theirs ? win.posture : 'no-opponent', winProbability: theirs ? win.winProbability : null,
    varianceSwaps: win.swaps.length, feed: read.feed.source, ms: Date.now() - started,
  }, 'lineup served');
  const openSlots = openSlotStarts(own.startingPlayerIds, win.lineup);
  const body = lineupBody(ctx, { players: read.players, generatedAt: read.generatedAt, opponent, theirs, win, calls, openSlots, currentTotal, schedule: fixture });
  return { ...body, projectionFeed: read.feed, recorded: record };
}

/**
 * @description Record the week's decision and its start/sit calls in the caller's own ledger.
 * @param pool - Postgres pool.
 * @param sub - Caller's subject.
 * @param ctx - The league.
 * @param r - The computed lineup.
 * @returns How many calls were registered.
 */
async function recordLineup(pool: Pool, sub: string, ctx: LeagueContext, r: any): Promise<number> {
  const { season, week, own } = ctx;
  const { win, theirs, opponent } = r;
  const registered = await recordCalls(pool, sub, season, ctx.key, week, r.calls);
  await recordWeek(pool, sub, {
    season, leagueKey: ctx.key, week, source: ctx.source,
    advised: win.lineup.starters.map((s: any) => s.player.playerId), meanLineup: win.meanLineup.starters.map((s: any) => s.player.playerId),
    started: own.startingPlayerIds, swaps: win.swaps, winProbability: theirs ? win.winProbability : null,
    meanWinProbability: theirs ? win.meanWinProbability : null, projectedAdvised: win.lineup.total, projectedStarted: r.currentTotal,
    opponentTeamId: opponent?.teamId ?? null, opponentName: opponent?.name ?? null,
    opponentStarted: opponent?.startingPlayerIds ?? [],
  });
  return registered;
}

/**
 * @description The stored completed weeks plus the ones the live feed just carried (not stored on a
 * read), restricted to these players and to weeks before the one being set; a fetched line wins.
 * @param stored - Lines read from the caller's store.
 * @param fetched - Lines the live feed carried.
 * @param week - The week being set.
 * @param ids - Both rosters' player ids.
 * @returns The merged lines.
 */
function mergeWeeks(stored: PlayerWeekActual[], fetched: PlayerWeekActual[], week: number, ids: number[]): PlayerWeekActual[] {
  const wanted = new Set(ids);
  const byKey = new Map<string, PlayerWeekActual>();
  for (const line of [...stored, ...fetched]) {
    if (line.week < week && wanted.has(line.playerId)) byKey.set(`${line.playerId}:${line.week}`, line);
  }
  return [...byKey.values()].sort((a, b) => a.week - b.week);
}

/**
 * @description The answer when no projection exists for the week: the league, the team, who they
 * play, and why there are no numbers. No lineup is built from zero-point projections.
 * @param ctx - The league.
 * @param feed - The feed state, carrying the reason.
 * @param opponent - The opposing team, if scheduled.
 * @returns The body.
 */
function unavailableBody(ctx: LeagueContext, feed: FeedState, opponent: FantasyTeam | null): Record<string, unknown> {
  log.warn({ season: ctx.season, week: ctx.week, reason: feed.reason }, 'lineup served without projections');
  return {
    source: ctx.source,
    league: { name: ctx.settings.name, leagueId: ctx.key, season: ctx.season, week: ctx.week },
    team: { teamId: ctx.own.teamId, name: ctx.own.name },
    matchup: { opponentTeamId: opponent?.teamId ?? null, opponentName: opponent?.name ?? null },
    projectionFeed: feed,
    projectionsAvailable: 0,
    optimal: null,
    meanOptimal: null,
    calls: [],
    openSlots: [],
    recorded: false,
  };
}

/**
 * @description The lineup response body.
 * @param ctx - The league.
 * @param r - What buildLineup computed.
 * @returns The body.
 */
function lineupBody(ctx: LeagueContext, r: any): Record<string, unknown> {
  const { win, theirs, opponent } = r;
  return {
    source: ctx.source,
    league: { name: ctx.settings.name, leagueId: ctx.key, season: ctx.season, week: ctx.week },
    team: { teamId: ctx.own.teamId, name: ctx.own.name },
    scoringRules: ctx.settings.scoring.length,
    slots: ctx.settings.slots,
    optimal: win.lineup,
    calls: r.calls,
    // Recommended starters for slots the lineup as set leaves empty (no one to sit, so not a call).
    openSlots: r.openSlots,
    matchup: {
      opponentTeamId: opponent?.teamId ?? null,
      opponentName: opponent?.name ?? null,
      // WHY there is no opponent: a bye, an unscheduled week and an unreadable schedule differ.
      opponentReason: opponent ? 'opponent' : (ctx.scheduleFailure ? 'unreadable' : r.schedule.reason),
      scheduleError: ctx.scheduleFailure ? ctx.scheduleFailure.reason : null,
      opponentProjected: theirs?.mean ?? null,
      opponentSpread: theirs?.sd ?? null,
      yourProjected: win.moments.mean,
      yourSpread: win.moments.sd,
      winProbability: theirs ? win.winProbability : null,
      meanWinProbability: theirs ? win.meanWinProbability : null,
      posture: theirs ? win.posture : null,
      swaps: win.swaps,
      meanFallback: win.meanFallback,
    },
    meanOptimal: win.meanLineup,
    currentTotal: r.currentTotal,
    projectionsGeneratedAt: r.generatedAt,
    projectionsAvailable: Object.keys(r.players).length,
  };
}

/**
 * @description What the lineup the manager actually set is projected to score.
 * @param startingIds - Player ids currently started.
 * @param roster - The whole roster.
 * @param scoring - The league's rules.
 * @returns Projected points for the lineup as set.
 */
function currentLineupTotal(startingIds: number[], roster: FantasyPlayer[], scoring: ScoringItem[]): number {
  const byId = new Map(roster.map((p) => [p.playerId, p]));
  let total = 0;
  for (const id of startingIds) {
    const p = byId.get(id);
    if (p) total += applyScoring(p.projectedStats, scoring);
  }
  return Math.round(total * 100) / 100;
}

/**
 * @description The graded record, the start/sit ledger and the week ledger, plus the caller's own
 * grading pass.
 * @param router - The package's router.
 * @param pool - Postgres pool.
 * @returns Nothing.
 */
function registerRecordRoutes(router: Router, pool: Pool): void {
  const handleRecordExport = (kind: 'csv' | 'json') => async (req: Request, res: Response): Promise<void> => {
    const sub = requireSub(req, res);
    if (!sub) return;
    const parsed = parseRecordExportQuery(req.query as Record<string, unknown>);
    if ('error' in parsed) { res.status(400).json({ error: parsed.error }); return; }
    try {
      const record = await weekRecord(pool, sub, parsed.filter.leagueKey) as unknown as Record<string, unknown>;
      const rows = Array.isArray(record.rows) ? (record.rows as Record<string, unknown>[]) : [];
      res.setHeader('cache-control', 'private, no-store');
      res.setHeader('x-content-type-options', 'nosniff');
      res.setHeader('content-disposition', `attachment; filename="fantasy-week-record.${kind}"`);
      const mime = kind === 'csv' ? 'text/csv; charset=utf-8' : 'application/json; charset=utf-8';
      if (String(req.method || 'GET').toUpperCase() === 'HEAD') {
        res.type(mime);
        if (typeof res.end === 'function') res.status(200).end();
        else res.status(200).send('');
        return;
      }
      if (kind === 'csv') {
        res.type(mime).send(weekRowsToCsv(rows, parsed.filter));
        return;
      }
      res.type(mime).send(
        JSON.stringify(buildWeekRecordJsonExport(record, parsed.filter), null, 2),
      );
    } catch (err) {
      log.error({ err, kind }, 'fantasy record export failed');
      res.status(500).json({ error: 'could not export the fantasy record' });
    }
  };

  router.get('/record/export.csv', (req, res) => void handleRecordExport('csv')(req, res));
  router.get('/record/export.json', (req, res) => void handleRecordExport('json')(req, res));
  if (typeof router.head === 'function') {
    router.head('/record/export.csv', (req, res) => void handleRecordExport('csv')(req, res));
    router.head('/record/export.json', (req, res) => void handleRecordExport('json')(req, res));
  }

  router.get('/record', async (req: Request, res: Response) => {
    const sub = requireSub(req, res);
    if (!sub) return;
    const leagueKey = typeof req.query.leagueKey === 'string' && req.query.leagueKey ? req.query.leagueKey.slice(0, 80) : undefined;
    try {
      res.json({
        record: await fantasyRecord(pool, sub, leagueKey),
        calls: await listCalls(pool, sub, Math.min(Math.max(Number(req.query.limit) || 100, 1), 500), leagueKey),
        weeks: await weekRecord(pool, sub, leagueKey),
      });
    } catch (err) {
      log.error({ err }, 'fantasy record failed');
      res.status(500).json({ error: 'could not read the fantasy record' });
    }
  });
  router.post('/grade', async (req: Request, res: Response) => {
    const sub = requireSub(req, res);
    if (!sub) return;
    const season = seasonOf(req.body?.season);
    const parsed = parseOpponentScores(req.body, season);
    if (!parsed.ok) { res.status(400).json({ error: parsed.error }); return; }
    try {
      const out = await gradeDue(pool, sub, season, parsed.items);
      if (!parsed.hasExplicit) { res.json({ ok: true, ...out }); return; }
      let outcomesRecorded = 0;
      for (const item of parsed.items) outcomesRecorded += await recordOpponentOutcome(pool, sub, item);
      res.json({ ok: true, ...out, outcomesRecorded });
    } catch (err) {
      log.error({ err, season }, 'fantasy grading failed');
      res.status(502).json({ error: 'could not grade the outstanding weeks' });
    }
  });
}

function parseOpponentScores(
  body: any, defaultSeason: number,
): { ok: true; hasExplicit: boolean; items: OpponentScoreInput[] } | { ok: false; error: string } {
  const raw = Array.isArray(body?.results)
    ? body.results
    : (body && body.opponentPoints !== undefined ? [body] : null);
  if (!raw) return { ok: true, hasExplicit: false, items: [] };
  if (raw.length > 50) return { ok: false, error: 'results may contain at most 50 entries' };
  const items: OpponentScoreInput[] = [];
  for (const entry of raw) {
    const leagueKey = typeof entry?.leagueKey === 'string' ? entry.leagueKey.trim().slice(0, 80) : '';
    const week = Number(entry?.week);
    const pts = Number(entry?.opponentPoints);
    const season = entry?.season === undefined ? defaultSeason : seasonOf(entry.season);
    if (!leagueKey) return { ok: false, error: 'each result requires a leagueKey' };
    if (!Number.isInteger(week) || week < 1 || week > 22) return { ok: false, error: 'each result requires an integer week (1-22)' };
    if (!Number.isFinite(pts) || pts < -100 || pts > 500) return { ok: false, error: 'each result requires a finite opponentPoints (-100 to 500)' };
    const opponentName = typeof entry?.opponentName === 'string' && entry.opponentName.trim() ? entry.opponentName.trim().slice(0, 120) : null;
    items.push({ season, leagueKey, week, opponentPoints: pts, opponentName });
  }
  return { ok: true, hasExplicit: true, items };
}

/**
 * @description Grade the caller's completed weeks (and the start/sit calls inside them) from their
 * stored actuals. For an ESPN league the lineup actually started is ESPN's for that week, read with
 * the caller's own credential; for a hand-typed league it is the one recorded. Only the caller's own
 * rows are read or written.
 * @param pool - Postgres pool.
 * @param sub - Caller's subject.
 * @param season - Season year.
 * @param explicitScores - Optional hand-typed opponent scores keyed by (season, leagueKey, week).
 * @returns How many weeks were graded and how many are still incomplete.
 */
export async function gradeDue(
  pool: Pool, sub: string, season: number, explicitScores: OpponentScoreInput[] = [],
): Promise<{ graded: number; incomplete: number }> {
  const currentWeek = await readCurrentScoringPeriod(season, espn);
  const open = await openWeeks(pool, sub, season, currentWeek);
  if (!open.length) return { graded: 0, incomplete: 0 };
  const byKey = new Map(explicitScores.map((x) => [`${x.season}:${x.leagueKey}:${x.week}`, x]));
  let cred: FantasyCredential | null | undefined;
  const rules = new Map<string, ScoringItem[] | null>();
  let graded = 0;
  let incomplete = 0;
  for (const week of open) {
    if (week.source === 'espn' && cred === undefined) cred = (await credentialFor(pool, sub)).cred;
    if (!rules.has(week.leagueKey)) rules.set(week.leagueKey, await scoringFor(pool, sub, season, week.leagueKey, cred ?? null));
    const scoring = rules.get(week.leagueKey);
    if (!scoring) { incomplete += 1; continue; }
    const lineups = week.source === 'espn'
      ? await espnWeekLineups(season, week.leagueKey, week.week, week.opponentTeamId, cred ?? null)
      : await manualWeekOpponent(pool, sub, week.leagueKey, week.week, week.opponentStarted);
    const manual = byKey.get(`${week.season}:${week.leagueKey}:${week.week}`);
    const gradeRes = await gradeWeek(pool, sub, week, {
      scoring,
      startedIds: lineups.startedIds,
      opponentStartedIds: lineups.opponentStartedIds,
      opponentTeamId: lineups.opponentTeamId,
      opponentName: manual?.opponentName ?? lineups.opponentName,
      opponentPoints: manual?.opponentPoints ?? null,
    });
    if (gradeRes === 'graded') graded += 1;
    else incomplete += 1;
  }
  if (graded) log.info({ season, graded, incomplete }, 'fantasy weeks graded');
  return { graded, incomplete };
}

/**
 * @description A league's scoring rules, by ledger key.
 * @param pool - Postgres pool.
 * @param sub - Caller's subject.
 * @param season - Season year.
 * @param key - ESPN league id or `manual:<id>`.
 * @param cred - The caller's own ESPN credential (ESPN leagues only).
 * @returns The rules, or null when the league cannot be read.
 */
async function scoringFor(pool: Pool, sub: string, season: number, key: string, cred: FantasyCredential | null): Promise<ScoringItem[] | null> {
  if (key.startsWith('manual:')) return (await readManualLeague(pool, sub, Number(key.slice(7))))?.league.scoring || null;
  return (await readLeagueSettings(season, key, cred, espn))?.scoring || null;
}

interface GradedWeekLineups {
  startedIds: number[] | null;
  opponentStartedIds: number[] | null;
  opponentTeamId: number | null;
  opponentName: string | null;
}

/**
 * @description Both the caller's own started lineup and their scheduled opponent's actual started
 * lineup for a completed ESPN week.
 */
async function espnWeekLineups(
  season: number, leagueId: string, week: number, recordedOppId: number | null, cred: FantasyCredential | null,
): Promise<GradedWeekLineups> {
  if (!cred) return { startedIds: null, opponentStartedIds: null, opponentTeamId: recordedOppId, opponentName: null };
  const teams = await readTeams(season, leagueId, week, cred, espn);
  const own = findOwnTeam(teams, cred.swid);
  let oppTeamId = recordedOppId;
  if (oppTeamId === null && own) {
    const out = await readMatchupsOutcome(season, leagueId, cred, espn).catch((err) => {
      log.error({ err, season, leagueId, week }, 'espn matchup read failed during grading');
      return { matchups: [], failure: null };
    });
    oppTeamId = opponentOutcomeFor(out.matchups, own.teamId, week).opponentTeamId;
  }
  const opp = oppTeamId === null ? null : teams.find((t) => t.teamId === oppTeamId) || null;
  return {
    startedIds: own ? own.startingPlayerIds : null,
    opponentStartedIds: opp ? opp.startingPlayerIds : null,
    opponentTeamId: opp?.teamId ?? oppTeamId,
    opponentName: opp?.name ?? null,
  };
}

/**
 * @description Resolve the scheduled opponent's starters for a manual league when not yet snapshotted.
 */
async function manualWeekOpponent(
  pool: Pool, sub: string, key: string, week: number, recorded: number[],
): Promise<GradedWeekLineups> {
  if (recorded.length) return { startedIds: null, opponentStartedIds: recorded, opponentTeamId: null, opponentName: null };
  const stored = await readManualLeague(pool, sub, Number(key.slice(7)));
  if (!stored) return { startedIds: null, opponentStartedIds: null, opponentTeamId: null, opponentName: null };
  const mine = stored.league.teams.find((t) => t.mine);
  if (!mine) return { startedIds: null, opponentStartedIds: null, opponentTeamId: null, opponentName: null };
  const matchups = stored.league.schedule.map((m) => ({
    matchupPeriodId: m.week, homeTeamId: m.home, awayTeamId: m.away,
  }));
  const oppId = opponentOutcomeFor(matchups, mine.teamId, week).opponentTeamId;
  const opp = oppId === null ? null : stored.league.teams.find((t) => t.teamId === oppId) || null;
  return { startedIds: null, opponentStartedIds: opp ? opp.starting : null, opponentTeamId: opp?.teamId ?? null, opponentName: opp?.name ?? null };
}
