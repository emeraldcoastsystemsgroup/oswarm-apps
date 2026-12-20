/**
 * -----------------------------------------------------------------------------
 * @module sports-follow-export
 */

import type { LedgerFilters } from './sports-ledger-export';

const FORMULA_LEAD = /^[=+\-@\t\r]/;
const ALLOWED_FOLLOW_KEYS = new Set(['league', 'q']);
const VALID_LEAGUES = new Set(['all', 'nfl', 'ncaaf', 'nba']);
const MAX_Q_LEN = 100;

export interface FollowExportFilter {
  league: string;
  q: string;
}

export type ParsedFollowExportQuery =
  | { ok: true; filter: FollowExportFilter }
  | { ok: false; error: string };

export interface ExportedFollowedTeam {
  league: string;
  team: string;
  displayName: string;
  teamId: string;
  addedAt: string;
}

export interface FollowedTeamsJsonExport {
  exported: 'oshal.sports-edge.followed-teams';
  filter: FollowExportFilter;
  total: number;
  matched: number;
  teams: ExportedFollowedTeam[];
}

export interface LedgerJsonExport {
  exported: 'oshal.sports-edge.ledger';
  filters: LedgerFilters;
  count: number;
  rows: Record<string, unknown>[];
}

/** @description Escape one CSV cell per RFC 4180 and neutralize spreadsheet formula prefixes on strings. */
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

/** @description Validate allowlisted followed-teams export query parameters fail-closed. */
export function parseFollowExportQuery(
  query: Record<string, unknown> | undefined,
): ParsedFollowExportQuery {
  const input = query && typeof query === 'object' ? query : {};
  for (const key of Object.keys(input)) {
    if (!ALLOWED_FOLLOW_KEYS.has(key)) return { ok: false, error: `Unknown query parameter: ${key}` };
  }
  const rawLeague = singleQueryString(input.league);
  const rawQ = singleQueryString(input.q);
  if (rawLeague === null || rawQ === null) {
    return { ok: false, error: 'Query parameters must be single strings.' };
  }
  const league = rawLeague.trim().toLowerCase() || 'all';
  const q = rawQ.trim();
  if (!VALID_LEAGUES.has(league)) return { ok: false, error: `Invalid league filter: ${league}` };
  if (q.length > MAX_Q_LEN) return { ok: false, error: `Search query must be ${MAX_Q_LEN} characters or fewer.` };
  return { ok: true, filter: { league, q } };
}

/** @description Project one followed-team row into an owner-free record. */
export function projectFollowedTeam(row: Record<string, unknown>): ExportedFollowedTeam {
  return {
    league: typeof row.league === 'string' ? row.league.toLowerCase() : '',
    team: typeof row.team === 'string' ? row.team.toUpperCase() : '',
    displayName: typeof row.displayName === 'string'
      ? row.displayName
      : (typeof row.display_name === 'string' ? row.display_name : ''),
    teamId: typeof row.teamId === 'string'
      ? row.teamId
      : (typeof row.team_id === 'string' ? row.team_id : ''),
    addedAt: typeof row.addedAt === 'string'
      ? row.addedAt
      : (typeof row.created_at === 'string' ? row.created_at : ''),
  };
}

/** @description Filter followed-team records by league and search substring. */
export function filterFollowedTeams(
  rows: readonly Record<string, unknown>[],
  filter: FollowExportFilter,
): ExportedFollowedTeam[] {
  const needle = filter.q.toLowerCase();
  return rows.map(projectFollowedTeam).filter((t) => {
    if (filter.league !== 'all' && t.league !== filter.league) return false;
    if (!needle) return true;
    const hay = `${t.league} ${t.team} ${t.displayName} ${t.teamId}`.toLowerCase();
    return hay.includes(needle);
  });
}

const FOLLOW_CSV_HEADER = 'league,team,display_name,team_id,added_at';

/** @description Serialize filtered followed teams into RFC 4180 formula-safe CSV. */
export function followedTeamsToCsv(
  rows: readonly Record<string, unknown>[],
  filter: FollowExportFilter,
): string {
  const lines = filterFollowedTeams(rows, filter).map((t) => [
    t.league, t.team, t.displayName, t.teamId, t.addedAt,
  ].map(csvCell).join(','));
  return [FOLLOW_CSV_HEADER, ...lines].join('\r\n') + '\r\n';
}

/** @description Serialize filtered followed teams into owner-free JSON export payload. */
export function buildFollowedTeamsJsonExport(
  rows: readonly Record<string, unknown>[],
  filter: FollowExportFilter,
): FollowedTeamsJsonExport {
  const teams = filterFollowedTeams(rows, filter);
  return {
    exported: 'oshal.sports-edge.followed-teams',
    filter,
    total: rows.length,
    matched: teams.length,
    teams,
  };
}

const LEDGER_FIELDS = [
  'id', 'created_at', 'league', 'event_id', 'home_team', 'away_team', 'game_date',
  'market', 'strategy', 'selection', 'model_prob', 'market_prob', 'edge', 'kelly_fraction',
  'settled', 'won', 'brier', 'market_brier', 'clv', 'pnl_units', 'settled_at',
] as const;

/** @description Project filtered ledger rows into owner-free JSON export payload. */
export function buildLedgerJsonExport(
  rows: readonly Record<string, unknown>[],
  filters: LedgerFilters,
): LedgerJsonExport {
  const clean = rows.map((row) => {
    const out: Record<string, unknown> = {};
    for (const key of LEDGER_FIELDS) {
      if (row[key] !== undefined) out[key] = row[key];
    }
    return out;
  });
  return {
    exported: 'oshal.sports-edge.ledger',
    filters,
    count: clean.length,
    rows: clean,
  };
}
