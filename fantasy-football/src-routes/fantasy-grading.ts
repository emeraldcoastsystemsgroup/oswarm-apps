/**
 * The week ledger — every week's advice recorded before kickoff, graded once the week is over.
 *
 * WHAT IS RECORDED, AND WHEN. When a lineup is served, the week's decision is written: the lineup
 * advised, the highest-projected lineup, the win probability each claimed, the swaps that made them
 * differ, and the lineup actually set at that moment. A variance-swap week is then provable from the
 * ledger, not from a screenshot.
 *
 * WHAT IS GRADED, AND FROM WHAT. Once a week is complete, the advised lineup's ACTUAL points are
 * compared with the ACTUAL points of the lineup the manager actually started — for an ESPN league the
 * lineup ESPN holds for that week, for a hand-typed league the one recorded — both scored under the
 * league's own rules from the caller's stored completed weeks (ff_player_weeks). The week's feed
 * cache is NOT used: it is refreshed only while its week is current, so reading actuals from it
 * graded against numbers that never arrived.
 *
 * WHEN A WEEK IS COMPLETE. Strictly before the current week, AND the caller's store already holds
 * that week's actual lines (at least one row). The second condition is what keeps a half-played or
 * not-yet-refreshed week from being graded with every player at zero; once the week's lines are in,
 * a player with no row did not play and scored nothing, which is the truth.
 *
 * A WEEK DOES NOT CLOSE WITH UNGRADED RECOMMENDATIONS: the start/sit calls registered for it are
 * graded from the same actuals first, and the week is marked graded only when none remain open.
 *
 * Grading reads and writes only the caller's own rows; there is no cross-user pass, and it runs in
 * the caller's own requests (the lineup route grades what is due before it builds, and POST /grade).
 *
 *
 * @module fantasy-grading
 */

import type { Pool } from 'pg';
import { applyScoring, type ScoringItem } from './fantasy-scoring';
import { gradeCall, openCallsForWeek } from './fantasy-store';

/** Graded head-to-head result against that week's opponent. */
export type WeekOutcome = 'win' | 'loss' | 'tie';

/** Classify a week's actual score against the opponent's actual score. */
export function classifyOutcome(points: number, opponentPoints: number): WeekOutcome {
  if (points > opponentPoints) return 'win';
  if (points < opponentPoints) return 'loss';
  return 'tie';
}

/** Win credit for a graded outcome (1 = win, 0.5 = tie, 0 = loss). */
export function outcomeCredit(outcome: unknown): number | null {
  if (outcome === 'win') return 1;
  if (outcome === 'tie') return 0.5;
  if (outcome === 'loss') return 0;
  return null;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

/** A week's decision, as recorded when the lineup is served. */
export interface WeekDecision {
  season: number;
  leagueKey: string;
  week: number;
  source: 'espn' | 'manual';
  advised: number[];
  meanLineup: number[];
  started: number[];
  swaps: unknown[];
  winProbability: number | null;
  meanWinProbability: number | null;
  projectedAdvised: number;
  projectedStarted: number;
  opponentTeamId?: number | null;
  opponentName?: string | null;
  opponentStarted?: number[] | null;
}

/**
 * @description Record (or refresh, until graded) a week's decision before kickoff.
 * @param pool - Postgres pool.
 * @param userSub - Caller's subject.
 * @param d - The decision.
 * @returns Rows written (0 when the week is already graded).
 */
export async function recordWeek(pool: Pool, userSub: string, d: WeekDecision): Promise<number> {
  const oppStarted = Array.isArray(d.opponentStarted) ? JSON.stringify(d.opponentStarted) : null;
  const r = await pool.query(
    `INSERT INTO ff_weeks (user_sub, season, league_key, week, source, advised, mean_lineup, started, swaps,
       win_probability, mean_win_probability, projected_advised, projected_started,
       opponent_team_id, opponent_name, opponent_started)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
     ON CONFLICT (user_sub, season, league_key, week) DO UPDATE
     SET advised = EXCLUDED.advised, mean_lineup = EXCLUDED.mean_lineup, started = EXCLUDED.started,
         swaps = EXCLUDED.swaps, win_probability = EXCLUDED.win_probability,
         mean_win_probability = EXCLUDED.mean_win_probability, projected_advised = EXCLUDED.projected_advised,
         projected_started = EXCLUDED.projected_started, opponent_team_id = EXCLUDED.opponent_team_id,
         opponent_name = EXCLUDED.opponent_name, opponent_started = EXCLUDED.opponent_started, recorded_at = now()
     WHERE ff_weeks.graded = FALSE`,
    [userSub, d.season, d.leagueKey, d.week, d.source, JSON.stringify(d.advised), JSON.stringify(d.meanLineup),
      JSON.stringify(d.started), JSON.stringify(d.swaps), d.winProbability, d.meanWinProbability,
      d.projectedAdvised, d.projectedStarted, d.opponentTeamId ?? null, d.opponentName ?? null, oppStarted],
  );
  return r.rowCount || 0;
}

/** An ungraded week. */
export interface OpenWeek {
  season: number;
  leagueKey: string;
  week: number;
  source: 'espn' | 'manual';
  advised: number[];
  started: number[];
  opponentTeamId: number | null;
  opponentName: string | null;
  opponentStarted: number[];
}

/**
 * @description The caller's ungraded weeks strictly before `beforeWeek`.
 * @param pool - Postgres pool.
 * @param userSub - Caller's subject.
 * @param season - Season year.
 * @param beforeWeek - The current week; it and later weeks are in progress.
 * @returns Open weeks, oldest first.
 */
export async function openWeeks(pool: Pool, userSub: string, season: number, beforeWeek: number): Promise<OpenWeek[]> {
  const r = await pool.query(
    `SELECT season, league_key, week, source, advised, started, opponent_team_id, opponent_name, opponent_started FROM ff_weeks
     WHERE user_sub = $1 AND season = $2 AND week < $3 AND graded = FALSE ORDER BY week ASC LIMIT 100`,
    [userSub, season, beforeWeek],
  );
  return r.rows.map((x: any) => ({
    season: Number(x.season), leagueKey: x.league_key, week: Number(x.week), source: x.source,
    advised: (x.advised as number[]).map(Number), started: (x.started as number[]).map(Number),
    opponentTeamId: x.opponent_team_id === null || x.opponent_team_id === undefined ? null : Number(x.opponent_team_id),
    opponentName: typeof x.opponent_name === 'string' ? x.opponent_name : null,
    opponentStarted: Array.isArray(x.opponent_started) ? x.opponent_started.map(Number) : [],
  }));
}

/**
 * @description The caller's stored actual points for one completed week, scored under a league's
 * rules — or null when the store holds no line at all for that week yet (not complete).
 * @param pool - Postgres pool.
 * @param userSub - Caller's subject.
 * @param season - Season year.
 * @param week - The week.
 * @param scoring - The league's rules.
 * @returns Points by player id (absent = did not play), or null.
 */
export async function weekActuals(
  pool: Pool, userSub: string, season: number, week: number, scoring: ScoringItem[],
): Promise<Map<number, number> | null> {
  const r = await pool.query(
    'SELECT player_id, stats FROM ff_player_weeks WHERE user_sub = $1 AND season = $2 AND week = $3',
    [userSub, season, week],
  );
  if (!r.rows.length) return null;
  return new Map(r.rows.map((x: any) => [Number(x.player_id), applyScoring(x.stats, scoring)]));
}

/** What grading one week needs from the caller's league. */
export interface WeekGradeInputs {
  scoring: ScoringItem[];
  /** The lineup actually started that week (ESPN's for a connected league); null = use the recorded one. */
  startedIds: number[] | null;
  /** The opponent's actual starter ids for that week when known; null = use the recorded snapshot. */
  opponentStartedIds?: number[] | null;
  /** Explicit hand-typed or externally observed opponent total points for that week. */
  opponentPoints?: number | null;
  opponentTeamId?: number | null;
  opponentName?: string | null;
}

/**
 * @description Grade one open week: settle its start/sit calls from the same actuals, then close the
 * week with the advised lineup's actual points against the started lineup's and, when known, the
 * opponent's actual score and realised win/loss/tie outcomes.
 * @param pool - Postgres pool.
 * @param userSub - Caller's subject.
 * @param open - The open week.
 * @param inputs - The league's rules, started lineup, and optional opponent actuals.
 * @returns 'graded', or 'incomplete' when the week's actual lines are not in yet.
 */
export async function gradeWeek(pool: Pool, userSub: string, open: OpenWeek, inputs: WeekGradeInputs): Promise<'graded' | 'incomplete'> {
  const actual = await weekActuals(pool, userSub, open.season, open.week, inputs.scoring);
  if (!actual) return 'incomplete';
  const pts = (ids: number[]) => Math.round(ids.reduce((s, id) => s + (actual.get(id) || 0), 0) * 100) / 100;
  for (const call of await openCallsForWeek(pool, userSub, open.season, open.leagueKey, open.week)) {
    await gradeCall(pool, userSub, call.id, actual.get(call.startPlayerId) || 0, actual.get(call.sitPlayerId) || 0);
  }
  if ((await openCallsForWeek(pool, userSub, open.season, open.leagueKey, open.week)).length) return 'incomplete';
  const started = inputs.startedIds ?? open.started;
  const advised = pts(open.advised);
  const startedPts = pts(started);
  const oppIds = inputs.opponentStartedIds ?? (open.opponentStarted?.length ? open.opponentStarted : null);
  const explicitOpp = typeof inputs.opponentPoints === 'number' && Number.isFinite(inputs.opponentPoints)
    ? Math.round(inputs.opponentPoints * 100) / 100 : null;
  const actualOpp = explicitOpp !== null ? explicitOpp : (oppIds && oppIds.length ? pts(oppIds) : null);
  const advisedOutcome = actualOpp === null ? null : classifyOutcome(advised, actualOpp);
  const startedOutcome = actualOpp === null ? null : classifyOutcome(startedPts, actualOpp);
  await pool.query(
    `UPDATE ff_weeks SET graded = TRUE, started = $5, actual_advised = $6, actual_started = $7, actual_gain = $6::numeric - $7::numeric,
       opponent_team_id = COALESCE($8, opponent_team_id), opponent_name = COALESCE($9, opponent_name),
       opponent_started = COALESCE($10, opponent_started), actual_opponent = $11,
       advised_outcome = $12, started_outcome = $13, graded_at = now()
     WHERE user_sub = $1 AND season = $2 AND league_key = $3 AND week = $4 AND graded = FALSE`,
    [userSub, open.season, open.leagueKey, open.week, JSON.stringify(started), advised, startedPts,
      inputs.opponentTeamId ?? null, inputs.opponentName ?? null, oppIds ? JSON.stringify(oppIds) : null,
      actualOpp, advisedOutcome, startedOutcome],
  );
  return 'graded';
}

/** Input for recording an observed opponent actual score on a graded week. */
export interface OpponentScoreInput {
  season: number;
  leagueKey: string;
  week: number;
  opponentPoints: number;
  opponentName?: string | null;
}

/**
 * @description Record an observed opponent score on an already-graded week row, deriving the
 * advised and started win/loss/tie outcomes from the stored actual points.
 * @param pool - Postgres pool.
 * @param userSub - Caller's subject.
 * @param input - League, week, and observed opponent score.
 * @returns Rows updated (0 when no graded row matches).
 */
export async function recordOpponentOutcome(pool: Pool, userSub: string, input: OpponentScoreInput): Promise<number> {
  const opp = Math.round(input.opponentPoints * 100) / 100;
  const cur = await pool.query(
    `SELECT actual_advised, actual_started FROM ff_weeks
     WHERE user_sub = $1 AND season = $2 AND league_key = $3 AND week = $4 AND graded = TRUE`,
    [userSub, input.season, input.leagueKey, input.week],
  );
  if (!cur.rows.length) return 0;
  const row = cur.rows[0];
  const advisedOutcome = classifyOutcome(Number(row.actual_advised), opp);
  const startedOutcome = classifyOutcome(Number(row.actual_started), opp);
  const res = await pool.query(
    `UPDATE ff_weeks SET actual_opponent = $5, advised_outcome = $6, started_outcome = $7,
       opponent_name = COALESCE($8, opponent_name)
     WHERE user_sub = $1 AND season = $2 AND league_key = $3 AND week = $4 AND graded = TRUE`,
    [userSub, input.season, input.leagueKey, input.week, opp, advisedOutcome, startedOutcome, input.opponentName ?? null],
  );
  return res.rowCount || 0;
}

/** Aggregate win-rate and probability-calibration rollup across graded week rows. */
export interface WinCalibrationSummary {
  outcomesGraded: number;
  advisedWins: number;
  advisedLosses: number;
  advisedTies: number;
  startedWins: number;
  startedLosses: number;
  startedTies: number;
  realisedWinRate: number | null;
  startedWinRate: number | null;
  calibratedWeeks: number;
  claimedWinRate: number | null;
  calibrationDelta: number | null;
  brierScore: number | null;
}

/**
 * @description Compute realised win rate, claimed P(win), calibration delta, and Brier score over
 * graded week rows. Ties count as 0.5 wins; rows without a valid outcome or claimed probability are
 * excluded cleanly rather than fabricated.
 * @param rows - Week-ledger rows.
 * @returns Calibration rollup.
 */
export function summarizeWinCalibration(rows: readonly any[]): WinCalibrationSummary {
  let advisedWins = 0; let advisedLosses = 0; let advisedTies = 0;
  let startedWins = 0; let startedLosses = 0; let startedTies = 0;
  let claimedSum = 0; let pairedRealisedSum = 0; let brierSum = 0; let calibratedWeeks = 0;
  for (const r of rows) {
    if (!r.graded) continue;
    const adv = outcomeCredit(r.advised_outcome);
    if (adv !== null) {
      if (adv === 1) advisedWins += 1; else if (adv === 0.5) advisedTies += 1; else advisedLosses += 1;
      const claimed = r.win_probability === null || r.win_probability === undefined ? NaN : Number(r.win_probability);
      if (Number.isFinite(claimed) && claimed >= 0 && claimed <= 1) {
        calibratedWeeks += 1; claimedSum += claimed; pairedRealisedSum += adv; brierSum += (claimed - adv) ** 2;
      }
    }
    const st = outcomeCredit(r.started_outcome);
    if (st !== null) { if (st === 1) startedWins += 1; else if (st === 0.5) startedTies += 1; else startedLosses += 1; }
  }
  const outcomesGraded = advisedWins + advisedLosses + advisedTies;
  const startedGraded = startedWins + startedLosses + startedTies;
  const realisedWinRate = outcomesGraded ? round4((advisedWins + 0.5 * advisedTies) / outcomesGraded) : null;
  const startedWinRate = startedGraded ? round4((startedWins + 0.5 * startedTies) / startedGraded) : null;
  const claimedWinRate = calibratedWeeks ? round4(claimedSum / calibratedWeeks) : null;
  const pairedRealised = calibratedWeeks ? pairedRealisedSum / calibratedWeeks : null;
  return {
    outcomesGraded, advisedWins, advisedLosses, advisedTies, startedWins, startedLosses, startedTies,
    realisedWinRate, startedWinRate, calibratedWeeks, claimedWinRate,
    calibrationDelta: claimedWinRate !== null && pairedRealised !== null ? round4(pairedRealised - claimedWinRate) : null,
    brierScore: calibratedWeeks ? round4(brierSum / calibratedWeeks) : null,
  };
}

/** The week ledger, rolled up. */
export interface WeekRecord extends WinCalibrationSummary {
  weeks: number;
  graded: number;
  /** Actual points the advised lineups scored above the lineups started, summed. */
  actualGain: number;
  /** Weeks where the advice differed from the highest-projected lineup (a variance swap). */
  varianceWeeks: number;
  rows: any[];
}

/**
 * @description The caller's week ledger, newest first, with its rollup: one league's weeks when a league key is given
 * (the board under a league shows that league's record, never another league's rows), else every league's.
 * @param pool - Postgres pool.
 * @param userSub - Caller's subject.
 * @param leagueKey - The ledger key (an ESPN league id or `manual:<id>`), or absent for all leagues.
 * @returns The rollup and rows.
 */
export async function weekRecord(pool: Pool, userSub: string, leagueKey?: string): Promise<WeekRecord> {
  const columns = `season, league_key, week, source, advised, mean_lineup, started, swaps, win_probability,
            mean_win_probability, projected_advised, projected_started, graded, actual_advised, actual_started,
            actual_gain, opponent_team_id, opponent_name, actual_opponent, advised_outcome, started_outcome,
            recorded_at, graded_at`;
  const r = leagueKey
    ? await pool.query(
      `SELECT ${columns}
     FROM ff_weeks WHERE user_sub = $1 AND league_key = $2 ORDER BY season DESC, week DESC LIMIT 60`,
      [userSub, leagueKey],
    )
    : await pool.query(
      `SELECT ${columns}
     FROM ff_weeks WHERE user_sub = $1 ORDER BY season DESC, week DESC LIMIT 60`,
      [userSub],
    );
  const graded = r.rows.filter((x: any) => x.graded);
  return {
    weeks: r.rows.length,
    graded: graded.length,
    actualGain: Math.round(graded.reduce((s: number, x: any) => s + Number(x.actual_gain || 0), 0) * 100) / 100,
    varianceWeeks: r.rows.filter((x: any) => Array.isArray(x.swaps) && x.swaps.length > 0).length,
    ...summarizeWinCalibration(r.rows),
    rows: r.rows,
  };
}
