
import { medianNumber, type StrategyVerdict } from './sports-ledger';
import type { League } from './sports-odds';

export interface CalibratableRow {
  strategy: string;
  league?: League;
  market?: 'moneyline' | 'spread';
  modelProb?: number;
  marketProb?: number;
  won: boolean;
  brier: number;
  marketBrier: number;
  clv: number | null;
  pnlUnits: number;
}

export interface CalibrationBucket {
  bucket: string;
  low: number;
  high: number;
  count: number;
  meanPredicted: number;
  realisedWinRate: number;
  calibrationGap: number;
  meanMarketProb: number | null;
  brier: number;
  marketBrier: number;
}

export interface MarketCalibrationRow {
  market: 'moneyline' | 'spread';
  graded: number;
  wins: number;
  brier: number;
  marketBrier: number;
  brierSkillScore: number | null;
  meanClv: number;
  medianClv: number | null;
  clvSamples: number;
  clvBeatRate: number | null;
  pnlUnits: number;
}

export interface CalibrationDiagnostics {
  graded: number;
  brierSkillScore: number | null;
  clvSamples: number;
  clvBeatRate: number | null;
  buckets: CalibrationBucket[];
  byMarket: MarketCalibrationRow[];
}

export interface LedgerFilters {
  league?: League;
  market?: 'moneyline' | 'spread';
  status: 'all' | 'settled' | 'pending';
  strategy?: string;
  limit: number;
}

const VALID_LEAGUES = new Set(['nfl', 'ncaaf', 'nba']);
const VALID_MARKETS = new Set(['moneyline', 'spread']);
const VALID_STATUSES = new Set(['all', 'settled', 'pending']);
const STRATEGY_RE = /^[a-z0-9._-]{1,64}$/i;

function mean(xs: number[]): number {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function brierSkill(brier: number, marketBrier: number, count: number): number | null {
  if (count <= 0 || !Number.isFinite(marketBrier) || marketBrier <= 0) return null;
  return round4(1 - (brier / marketBrier));
}

function clvMetrics(rows: readonly CalibratableRow[]): { meanClv: number; medianClv: number | null; clvSamples: number; clvBeatRate: number | null } {
  const vals = rows.filter((r) => r.clv !== null && Number.isFinite(r.clv as number)).map((r) => r.clv as number);
  if (!vals.length) return { meanClv: 0, medianClv: null, clvSamples: 0, clvBeatRate: null };
  const beats = vals.filter((v) => v > 0).length;
  return { meanClv: round4(mean(vals)), medianClv: medianNumber(vals), clvSamples: vals.length, clvBeatRate: round4(beats / vals.length) };
}

/** Bin settled predictions with modelProb into 5 probability calibration buckets (0-20% .. 80-100%). */
export function calibrationBuckets(rows: readonly CalibratableRow[]): CalibrationBucket[] {
  const specs = [
    ['0-20%', 0, 0.2], ['20-40%', 0.2, 0.4], ['40-60%', 0.4, 0.6], ['60-80%', 0.6, 0.8], ['80-100%', 0.8, 1.0001],
  ] as const;
  const out: CalibrationBucket[] = [];
  for (const [bucket, low, high] of specs) {
    const inBin = rows.filter((r) => Number.isFinite(r.modelProb as number) && (r.modelProb as number) >= low && (r.modelProb as number) < high);
    if (!inBin.length) continue;
    const meanPred = mean(inBin.map((r) => r.modelProb as number));
    const winRate = inBin.filter((r) => r.won).length / inBin.length;
    const mProbs = inBin.filter((r) => Number.isFinite(r.marketProb as number)).map((r) => r.marketProb as number);
    out.push({
      bucket, low, high: Math.min(1, high), count: inBin.length,
      meanPredicted: round4(meanPred), realisedWinRate: round4(winRate),
      calibrationGap: round4(winRate - meanPred),
      meanMarketProb: mProbs.length ? round4(mean(mProbs)) : null,
      brier: round4(mean(inBin.map((r) => r.brier))),
      marketBrier: round4(mean(inBin.map((r) => r.marketBrier))),
    });
  }
  return out;
}

/** Split settled predictions into moneyline vs spread diagnostics. */
export function marketBreakdown(rows: readonly CalibratableRow[]): MarketCalibrationRow[] {
  const out: MarketCalibrationRow[] = [];
  for (const market of ['moneyline', 'spread'] as const) {
    const sub = rows.filter((r) => r.market === market);
    if (!sub.length) continue;
    const brier = round4(mean(sub.map((r) => r.brier)));
    const marketBrier = round4(mean(sub.map((r) => r.marketBrier)));
    const clv = clvMetrics(sub);
    out.push({
      market, graded: sub.length, wins: sub.filter((r) => r.won).length,
      brier, marketBrier, brierSkillScore: brierSkill(brier, marketBrier, sub.length),
      ...clv, pnlUnits: round4(sub.reduce((s, r) => s + r.pnlUnits, 0)),
    });
  }
  return out;
}

/** Compute overall Brier Skill Score vs market, CLV beat rate, probability buckets, and market split. */
export function calibrationDiagnostics(rows: readonly CalibratableRow[]): CalibrationDiagnostics {
  const brier = mean(rows.map((r) => r.brier));
  const marketBrier = mean(rows.map((r) => r.marketBrier));
  const clv = clvMetrics(rows);
  return {
    graded: rows.length,
    brierSkillScore: brierSkill(brier, marketBrier, rows.length),
    clvSamples: clv.clvSamples,
    clvBeatRate: clv.clvBeatRate,
    buckets: calibrationBuckets(rows),
    byMarket: marketBreakdown(rows),
  };
}

/** Validate query parameters for GET /ledger and GET /ledger.csv. */
export function parseLedgerFilters(query: Record<string, unknown>): { ok: true; filters: LedgerFilters } | { ok: false; error: string } {
  const rawLeague = String(query.league ?? '').trim().toLowerCase();
  const rawMarket = String(query.market ?? '').trim().toLowerCase();
  const rawStatus = String(query.status ?? 'all').trim().toLowerCase() || 'all';
  const rawStrategy = String(query.strategy ?? '').trim();
  if (rawLeague && rawLeague !== 'all' && !VALID_LEAGUES.has(rawLeague)) return { ok: false, error: 'league must be nfl, ncaaf, nba, or all' };
  if (rawMarket && rawMarket !== 'all' && !VALID_MARKETS.has(rawMarket)) return { ok: false, error: 'market must be moneyline, spread, or all' };
  if (!VALID_STATUSES.has(rawStatus)) return { ok: false, error: 'status must be all, settled, or pending' };
  if (rawStrategy && !STRATEGY_RE.test(rawStrategy)) return { ok: false, error: 'strategy contains unsupported characters' };
  const limit = Math.min(Math.max(Math.floor(Number(query.limit) || 100), 1), 500);
  return {
    ok: true,
    filters: {
      ...(rawLeague && rawLeague !== 'all' ? { league: rawLeague as League } : {}),
      ...(rawMarket && rawMarket !== 'all' ? { market: rawMarket as 'moneyline' | 'spread' } : {}),
      status: rawStatus as 'all' | 'settled' | 'pending',
      ...(rawStrategy ? { strategy: rawStrategy } : {}),
      limit,
    },
  };
}

/** Build parameterized SQL WHERE clause for sports_predictions reads. */
export function ledgerSqlQuery(filters: LedgerFilters): { sql: string; params: unknown[] } {
  const where: string[] = [];
  const params: unknown[] = [];
  const push = (val: unknown): string => { params.push(val); return `$${params.length}`; };
  if (filters.league) where.push(`league = ${push(filters.league)}`);
  if (filters.market) where.push(`market = ${push(filters.market)}`);
  if (filters.status === 'settled') where.push('settled = TRUE');
  if (filters.status === 'pending') where.push('settled = FALSE');
  if (filters.strategy) where.push(`strategy = ${push(filters.strategy)}`);
  const limitParam = push(filters.limit);
  const clause = where.length ? `WHERE ${where.join(' AND ')} ` : '';
  const sql = `SELECT strategy, league, event_id, game_date, home_team, away_team, market, side, selection,
                model_prob, market_prob, edge, price_at_pick, stake_fraction, settled, won, brier,
                market_brier, clv, pnl_units, graded_at, created_at
         FROM sports_predictions ${clause}ORDER BY created_at DESC LIMIT ${limitParam}`;
  return { sql, params };
}

/** Escape text CSV cells and neutralize spreadsheet formula triggers (=, +, -, @, tab, CR). */
export function csvTextCell(value: unknown): string {
  const s = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function csvNum(value: unknown, digits = 4): string {
  if (value === null || value === undefined || value === '') return '';
  const n = Number(value);
  return Number.isFinite(n) ? n.toFixed(digits) : '';
}

/** Serialize ledger rows into a formula-safe RFC-4180 CSV document. */
export function ledgerRowsToCsv(rows: readonly any[]): string {
  const header = 'created_at,game_date,league,away_team,home_team,strategy,market,side,selection,model_prob,market_prob,edge,price_at_pick,stake_fraction,settled,won,brier,market_brier,clv,pnl_units';
  const body = (rows || []).map((r) => [
    csvTextCell(r.created_at || ''), csvTextCell(r.game_date || ''), csvTextCell(r.league || ''),
    csvTextCell(r.away_team || ''), csvTextCell(r.home_team || ''), csvTextCell(r.strategy || ''),
    csvTextCell(r.market || ''), csvTextCell(r.side || ''), csvTextCell(r.selection || ''),
    csvNum(r.model_prob, 4), csvNum(r.market_prob, 4), csvNum(r.edge, 4),
    r.price_at_pick === null || r.price_at_pick === undefined ? '' : String(Number(r.price_at_pick)),
    csvNum(r.stake_fraction, 4), r.settled ? 'true' : 'false',
    r.settled ? (r.won ? 'true' : 'false') : '',
    csvNum(r.brier, 4), csvNum(r.market_brier, 4), csvNum(r.clv, 4), csvNum(r.pnl_units, 3),
  ].join(','));
  return [header, ...body].join('\r\n');
}

/** Serialize scorecard verdicts into a formula-safe RFC-4180 CSV document. */
export function scorecardToCsv(scorecard: { league: string; verdicts: readonly StrategyVerdict[] }): string {
  const header = 'league,strategy,verdict,may_stake,graded,wins,losses,brier,market_brier,median_clv_pts,mean_clv_pts,clv_samples,pnl_units,reason';
  const body = (scorecard.verdicts || []).map((v) => {
    const r = v.rollup;
    return [
      csvTextCell(scorecard.league), csvTextCell(v.strategy), csvTextCell(v.verdict),
      v.mayStake ? 'true' : 'false', String(r.graded), String(r.wins), String(r.graded - r.wins),
      csvNum(r.brier, 4), csvNum(r.marketBrier, 4),
      r.medianClv === null ? '' : csvNum(r.medianClv * 100, 2),
      r.clvSamples > 0 ? csvNum(r.meanClv * 100, 2) : '',
      String(r.clvSamples), csvNum(r.pnlUnits, 2), csvTextCell(v.reason),
    ].join(',');
  });
  return [header, ...body].join('\r\n');
}
