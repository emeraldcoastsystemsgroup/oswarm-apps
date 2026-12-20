/**
 * -----------------------------------------------------------------------------
 * @module sports-slate-export
 */

import type { scorecardFromRows } from './sports-ledger';
import type { CalibrationDiagnostics } from './sports-ledger-export';

const FORMULA_LEAD = /^[\s]*[=+\-@\t\r]/;
const ALLOWED_SLATE_KEYS = new Set(['league', 'edgeOnly', 'q', 'days']);
const VALID_LEAGUES = new Set(['all', 'nfl', 'ncaaf', 'nba']);
const TRUE_VALUES = new Set(['true', '1']);
const FALSE_VALUES = new Set(['', 'false', '0']);
const MAX_Q_LEN = 100;

export interface SlateExportFilter {
  league: string;
  edgeOnly: boolean;
  q: string;
  days: number | null;
}

export type ParsedSlateExportQuery =
  | { ok: true; filter: SlateExportFilter }
  | { ok: false; error: string };

export interface ProjectedSlateGame {
  eventId: string;
  league: string;
  date: string;
  awayTeam: string;
  homeTeam: string;
  venue: string;
  projectedMargin: number | null;
  homeWinProbability: number | null;
  hasEdge: boolean;
  edgeSelection: string | null;
  edgeMarket: string | null;
  edgePoints: number | null;
  previewBuilt: boolean;
}

export interface SlateSummary {
  totalGames: number;
  matchedGames: number;
  gamesWithEdge: number;
  previewsBuilt: number;
  avgEdgePoints: number | null;
  byLeague: Record<string, number>;
  horizonDays: number;
  upstreamOk: boolean;
  filter: SlateExportFilter;
}

/** @description Escape one CSV cell per RFC 4180 and neutralize spreadsheet formula prefixes. */
export function csvCell(value: unknown): string {
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  let text = value === null || value === undefined ? '' : String(value);
  if (FORMULA_LEAD.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function singleQueryString(raw: unknown): string | null {
  if (raw === undefined || raw === null) return '';
  return typeof raw === 'string' ? raw : null;
}

function parseOptionalDays(rawDays: string): { ok: true; days: number | null } | { ok: false; error: string } {
  if (!rawDays) return { ok: true, days: null };
  if (!/^\d+$/.test(rawDays)) return { ok: false, error: 'days must be an integer between 1 and 60.' };
  const n = Number(rawDays);
  if (!Number.isInteger(n) || n < 1 || n > 60) return { ok: false, error: 'days must be an integer between 1 and 60.' };
  return { ok: true, days: n };
}

/** @description Validate allowlisted upcoming-slate query parameters fail-closed. */
export function parseSlateExportQuery(query: Record<string, unknown> | undefined): ParsedSlateExportQuery {
  const input = query && typeof query === 'object' ? query : {};
  for (const key of Object.keys(input)) {
    if (!ALLOWED_SLATE_KEYS.has(key)) return { ok: false, error: `Unknown query parameter: ${key}` };
  }
  const rawLeague = singleQueryString(input.league);
  const rawEdge = singleQueryString(input.edgeOnly);
  const rawQ = singleQueryString(input.q);
  const rawDays = singleQueryString(input.days);
  if (rawLeague === null || rawEdge === null || rawQ === null || rawDays === null) {
    return { ok: false, error: 'Query parameters must be single strings.' };
  }
  const league = rawLeague.trim().toLowerCase() || 'all';
  if (!VALID_LEAGUES.has(league)) return { ok: false, error: `Invalid league filter: ${league}` };
  const edgeToken = rawEdge.trim().toLowerCase();
  if (!TRUE_VALUES.has(edgeToken) && !FALSE_VALUES.has(edgeToken)) {
    return { ok: false, error: 'edgeOnly must be true or false.' };
  }
  const q = rawQ.trim();
  if (q.length > MAX_Q_LEN) return { ok: false, error: `Search query must be ${MAX_Q_LEN} characters or fewer.` };
  const parsedDays = parseOptionalDays(rawDays.trim());
  if (!parsedDays.ok) return parsedDays;
  return { ok: true, filter: { league, edgeOnly: TRUE_VALUES.has(edgeToken), q, days: parsedDays.days } };
}

function asObj(val: unknown): Record<string, unknown> {
  return val && typeof val === 'object' && !Array.isArray(val) ? (val as Record<string, unknown>) : {};
}

function finiteOrNull(val: unknown): number | null {
  if (typeof val !== 'number' || !Number.isFinite(val)) return null;
  return val;
}

/** @description Project one followed-game slate row into an allowlisted owner-free record. */
export function projectSlateGame(row: Record<string, unknown>): ProjectedSlateGame {
  const game = asObj(row.game);
  const headline = row.headline && typeof row.headline === 'object' ? asObj(row.headline) : null;
  const topEdge = headline && headline.topEdge && typeof headline.topEdge === 'object' ? asObj(headline.topEdge) : null;
  const rawEdge = topEdge ? finiteOrNull(topEdge.edge) : null;
  return {
    eventId: String(game.eventId || ''),
    league: String(game.league || '').toLowerCase(),
    date: String(game.date || ''),
    awayTeam: String(game.awayTeam || ''),
    homeTeam: String(game.homeTeam || ''),
    venue: String(game.venue || ''),
    projectedMargin: headline ? finiteOrNull(headline.projectedMargin) : null,
    homeWinProbability: headline ? finiteOrNull(headline.homeWinProbability) : null,
    hasEdge: Boolean(topEdge && rawEdge !== null),
    edgeSelection: topEdge && topEdge.selection ? String(topEdge.selection) : null,
    edgeMarket: topEdge && topEdge.market ? String(topEdge.market) : null,
    edgePoints: rawEdge === null ? null : Math.round(rawEdge * 1000) / 10,
    previewBuilt: Boolean(headline),
  };
}

/** @description Filter upcoming slate games by league, edge-only flag, and search substring. */
export function filterSlateGames(
  rows: readonly Record<string, unknown>[],
  filter: SlateExportFilter,
): ProjectedSlateGame[] {
  const needle = filter.q.toLowerCase();
  return rows.map(projectSlateGame).filter((g) => {
    if (filter.league !== 'all' && g.league !== filter.league) return false;
    if (filter.edgeOnly && !g.hasEdge) return false;
    if (!needle) return true;
    const hay = [g.eventId, g.league, g.awayTeam, g.homeTeam, g.venue, g.edgeSelection || ''].join(' ').toLowerCase();
    return hay.includes(needle);
  });
}

/** @description Summarize all and filtered upcoming slate matchups. */
export function summarizeSlateGames(
  allRows: readonly Record<string, unknown>[],
  filtered: readonly ProjectedSlateGame[],
  filter: SlateExportFilter,
  horizonDays: number,
  upstreamOk: boolean,
): SlateSummary {
  const edgeRows = filtered.filter((g) => g.hasEdge && g.edgePoints !== null);
  const byLeague: Record<string, number> = {};
  for (const g of filtered) {
    if (g.league) byLeague[g.league] = (byLeague[g.league] || 0) + 1;
  }
  const avgEdgePoints = edgeRows.length
    ? Math.round((edgeRows.reduce((s, g) => s + (g.edgePoints || 0), 0) / edgeRows.length) * 10) / 10
    : null;
  return {
    totalGames: allRows.length,
    matchedGames: filtered.length,
    gamesWithEdge: edgeRows.length,
    previewsBuilt: filtered.filter((g) => g.previewBuilt).length,
    avgEdgePoints,
    byLeague,
    horizonDays,
    upstreamOk,
    filter,
  };
}

const SLATE_CSV_HEADER = 'event_id,league,game_date,away_team,home_team,venue,projected_margin,home_win_prob,edge_selection,edge_pts,preview_built';

/** @description Serialize filtered upcoming slate games into formula-safe RFC 4180 CSV. */
export function slateGamesToCsv(rows: readonly ProjectedSlateGame[]): string {
  const lines = rows.map((g) => [
    csvCell(g.eventId),
    csvCell(g.league),
    csvCell(g.date),
    csvCell(g.awayTeam),
    csvCell(g.homeTeam),
    csvCell(g.venue),
    g.projectedMargin === null ? '' : g.projectedMargin.toFixed(2),
    g.homeWinProbability === null ? '' : g.homeWinProbability.toFixed(4),
    csvCell(g.edgeSelection || ''),
    g.edgePoints === null ? '' : g.edgePoints.toFixed(1),
    g.previewBuilt ? 'true' : 'false',
  ].join(','));
  return [SLATE_CSV_HEADER, ...lines].join('\r\n') + '\r\n';
}

/** @description Build an owner-free upcoming games slate JSON export payload. */
export function buildSlateJsonExport(
  allRows: readonly Record<string, unknown>[],
  filtered: readonly ProjectedSlateGame[],
  filter: SlateExportFilter,
  horizonDays: number,
  upstreamOk: boolean,
  exportedAt?: string,
): Record<string, unknown> {
  return {
    exported: 'oshal.sports-edge.slate',
    exportedAt: exportedAt || new Date().toISOString(),
    summary: summarizeSlateGames(allRows, filtered, filter, horizonDays, upstreamOk),
    games: filtered,
  };
}

/** @description Build an owner-free scorecard + calibration JSON export payload. */
export function buildScorecardJsonExport(
  card: ReturnType<typeof scorecardFromRows>,
  calibration: CalibrationDiagnostics,
  league?: string,
  exportedAt?: string,
): Record<string, unknown> {
  return {
    exported: 'oshal.sports-edge.scorecard',
    exportedAt: exportedAt || new Date().toISOString(),
    ...card,
    league: league || 'all',
    calibration,
  };
}
