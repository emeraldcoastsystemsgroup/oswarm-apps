/**
 * -----------------------------------------------------------------------------
 * @module fantasy-record-export
 */

const FORMULA_LEAD = /^[\t\r ]*[=+\-@]|^[\t\r]/;
const ALLOWED_KEYS = new Set(['leagueKey', 'status', 'outcome', 'q', 'sort']);
const VALID_STATUS = new Set(['all', 'graded', 'pending']);
const VALID_OUTCOME = new Set(['all', 'win', 'loss', 'tie']);
const VALID_SORT = new Set(['week_desc', 'week_asc', 'gain_desc', 'pwin_desc']);
const LEAGUE_KEY_RE = /^[a-z0-9:_-]{1,80}$/i;
const MAX_Q_LEN = 100;

export interface RecordExportFilter {
  leagueKey?: string;
  status: string;
  outcome: string;
  q: string;
  sort?: string;
}

export type ParsedRecordExportQuery =
  | { ok: true; filter: RecordExportFilter }
  | { ok: false; error: string };

export interface ExportedWeekRow {
  season: number | null;
  leagueKey: string;
  week: number | null;
  source: string;
  graded: boolean;
  opponentName: string;
  winProbability: number | null;
  meanWinProbability: number | null;
  projectedAdvised: number | null;
  projectedStarted: number | null;
  actualAdvised: number | null;
  actualStarted: number | null;
  actualGain: number | null;
  actualOpponent: number | null;
  advisedOutcome: string;
  startedOutcome: string;
  gradedAt: string;
}

export interface WeekRecordJsonExport {
  exported: 'oshal.fantasy-football.week-record';
  filter: RecordExportFilter;
  summary: Record<string, unknown>;
  total: number;
  matched: number;
  rows: ExportedWeekRow[];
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

/** @description Validate allowlisted week-record export query parameters fail-closed. */
export function parseRecordExportQuery(
  query: Record<string, unknown> | undefined,
): ParsedRecordExportQuery {
  const input = query && typeof query === 'object' ? query : {};
  for (const key of Object.keys(input)) {
    if (!ALLOWED_KEYS.has(key)) return { ok: false, error: `Unknown query parameter: ${key}` };
  }
  const rawKey = singleQueryString(input.leagueKey);
  const rawStatus = singleQueryString(input.status);
  const rawOutcome = singleQueryString(input.outcome);
  const rawQ = singleQueryString(input.q);
  const rawSort = singleQueryString(input.sort);
  if (rawKey === null || rawStatus === null || rawOutcome === null || rawQ === null || rawSort === null) {
    return { ok: false, error: 'Query parameters must be single strings.' };
  }
  const leagueKey = rawKey.trim();
  const status = rawStatus.trim().toLowerCase() || 'all';
  const outcome = rawOutcome.trim().toLowerCase() || 'all';
  const sort = rawSort.trim().toLowerCase() || 'week_desc';
  const q = rawQ.trim();
  if (leagueKey && !LEAGUE_KEY_RE.test(leagueKey)) {
    return { ok: false, error: 'Invalid leagueKey format.' };
  }
  if (!VALID_STATUS.has(status)) return { ok: false, error: `Invalid status filter: ${status}` };
  if (!VALID_OUTCOME.has(outcome)) return { ok: false, error: `Invalid outcome filter: ${outcome}` };
  if (!VALID_SORT.has(sort)) return { ok: false, error: `Invalid sort order: ${sort}` };
  if (q.length > MAX_Q_LEN) return { ok: false, error: `Search query must be ${MAX_Q_LEN} characters or fewer.` };
  return {
    ok: true,
    filter: { ...(leagueKey ? { leagueKey } : {}), status, outcome, q, sort },
  };
}

function numOrNull(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

/** @description Project one ff_weeks row to strict owner-free, credential-free fields. */
export function projectWeekRow(row: Record<string, unknown>): ExportedWeekRow {
  return {
    season: numOrNull(row.season),
    leagueKey: typeof row.league_key === 'string' ? row.league_key : (typeof row.leagueKey === 'string' ? row.leagueKey : ''),
    week: numOrNull(row.week),
    source: typeof row.source === 'string' ? row.source : '',
    graded: Boolean(row.graded),
    opponentName: typeof row.opponent_name === 'string' ? row.opponent_name : (typeof row.opponentName === 'string' ? row.opponentName : ''),
    winProbability: numOrNull(row.win_probability ?? row.winProbability),
    meanWinProbability: numOrNull(row.mean_win_probability ?? row.meanWinProbability),
    projectedAdvised: numOrNull(row.projected_advised ?? row.projectedAdvised),
    projectedStarted: numOrNull(row.projected_started ?? row.projectedStarted),
    actualAdvised: numOrNull(row.actual_advised ?? row.actualAdvised),
    actualStarted: numOrNull(row.actual_started ?? row.actualStarted),
    actualGain: numOrNull(row.actual_gain ?? row.actualGain),
    actualOpponent: numOrNull(row.actual_opponent ?? row.actualOpponent),
    advisedOutcome: typeof row.advised_outcome === 'string' ? row.advised_outcome : (typeof row.advisedOutcome === 'string' ? row.advisedOutcome : ''),
    startedOutcome: typeof row.started_outcome === 'string' ? row.started_outcome : (typeof row.startedOutcome === 'string' ? row.startedOutcome : ''),
    gradedAt: typeof row.graded_at === 'string' ? row.graded_at : (typeof row.gradedAt === 'string' ? row.gradedAt : ''),
  };
}

/** @description Filter and deterministically sort projected week rows. */
export function filterWeekRows(
  rows: readonly Record<string, unknown>[],
  filter: RecordExportFilter,
): ExportedWeekRow[] {
  const needle = filter.q.toLowerCase();
  const matched = rows.map(projectWeekRow).filter((r) => {
    if (filter.status === 'graded' && !r.graded) return false;
    if (filter.status === 'pending' && r.graded) return false;
    if (filter.outcome !== 'all' && r.advisedOutcome.toLowerCase() !== filter.outcome) return false;
    if (!needle) return true;
    const hay = `week ${r.week ?? ''} ${r.season ?? ''} ${r.opponentName} ${r.leagueKey} ${r.source} ${r.advisedOutcome}`.toLowerCase();
    return hay.includes(needle);
  });
  const sort = filter.sort || 'week_desc';
  const num = (v: number | null, fallback: number): number => (v === null ? fallback : v);
  return matched.sort((a, b) => {
    if (sort === 'week_asc') return num(a.week, 0) - num(b.week, 0) || num(a.season, 0) - num(b.season, 0);
    if (sort === 'gain_desc') return num(b.actualGain, -Infinity) - num(a.actualGain, -Infinity) || num(b.week, 0) - num(a.week, 0);
    if (sort === 'pwin_desc') return num(b.winProbability, -Infinity) - num(a.winProbability, -Infinity) || num(b.week, 0) - num(a.week, 0);
    return num(b.season, 0) - num(a.season, 0) || num(b.week, 0) - num(a.week, 0);
  });
}

const CSV_HEADER = [
  'season', 'league_key', 'week', 'source', 'graded', 'opponent_name',
  'win_probability', 'mean_win_probability', 'projected_advised', 'projected_started',
  'actual_advised', 'actual_started', 'actual_gain', 'actual_opponent',
  'advised_outcome', 'started_outcome', 'graded_at',
].join(',');

/** @description Serialize filtered week ledger rows into RFC 4180 formula-safe CSV. */
export function weekRowsToCsv(
  rows: readonly Record<string, unknown>[],
  filter: RecordExportFilter,
): string {
  const lines = filterWeekRows(rows, filter).map((r) => [
    r.season ?? '', r.leagueKey, r.week ?? '', r.source, r.graded, r.opponentName,
    r.winProbability ?? '', r.meanWinProbability ?? '', r.projectedAdvised ?? '', r.projectedStarted ?? '',
    r.actualAdvised ?? '', r.actualStarted ?? '', r.actualGain ?? '', r.actualOpponent ?? '',
    r.advisedOutcome, r.startedOutcome, r.gradedAt,
  ].map(csvCell).join(','));
  return [CSV_HEADER, ...lines].join('\r\n') + '\r\n';
}

/** @description Serialize filtered week ledger + calibration summary into owner-free JSON export payload. */
export function buildWeekRecordJsonExport(
  record: Record<string, unknown>,
  filter: RecordExportFilter,
): WeekRecordJsonExport {
  const rawRows = Array.isArray(record.rows) ? (record.rows as Record<string, unknown>[]) : [];
  const rows = filterWeekRows(rawRows, filter);
  const summaryKeys = [
    'weeks', 'graded', 'actualGain', 'varianceWeeks', 'outcomesGraded',
    'advisedWins', 'advisedLosses', 'advisedTies', 'realisedWinRate',
    'startedWinRate', 'claimedWinRate', 'calibrationDelta', 'brierScore',
  ];
  const summary: Record<string, unknown> = {};
  for (const key of summaryKeys) {
    if (record[key] !== undefined) summary[key] = record[key];
  }
  return {
    exported: 'oshal.fantasy-football.week-record',
    filter,
    summary,
    total: rawRows.length,
    matched: rows.length,
    rows,
  };
}
