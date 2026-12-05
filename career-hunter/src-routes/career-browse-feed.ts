/**
 * CHANGE LOG
 * 27 | maintainer@emeraldcoastsystemsgroup.com | Enforce the 60-day active age boundary in browseFilters(), fall back to first_seen_at for the days filter via COALESCE, and attach posted_age_days and posted_age_label on every browse card.
 * 26 | maintainer@emeraldcoastsystemsgroup.com | Normalize sort=salary across currencies using deterministic annual USD conversion (annualUsdPayExpr) and walk idx_corpus_pay_usd with zero temp B-tree sort when present, retaining the idx_corpus_pay fallback for pre-index read-only corpora.
 * 24 | maintainer@emeraldcoastsystemsgroup.com | An employer name is looked up in the small company table first (employerIds): no employer of that name answers an empty page at once, and matching employers filter postings by company_id, which idx_corpus_company_active serves. Before, `c.name LIKE ?` applied after the join scanned the postings for a name that never came, so a search for an employer that is not in the corpus stalled about ten seconds on production and then failed (T22).
 * 23 | maintainer@emeraldcoastsystemsgroup.com | Rank annual USD pay ahead of non-USD and non-annual figures on sort=salary while keeping idx_corpus_pay index walks with zero temp B-tree sorts.
 * 22 | maintainer@emeraldcoastsystemsgroup.com | Allow indexed feeds and full-text searches to continue past the legacy depth ceiling; preserve a declared bound only for the unindexed fallback.
 * 21 | maintainer@emeraldcoastsystemsgroup.com | Recheck legacy remote flags in public filters and card projections so hybrid or occupational text is not advertised as fully remote.
 * 25 | maintainer@emeraldcoastsystemsgroup.com | Default to literal keyword title tiers with stable newest ties; bound fallback description reads before text matching and final paging.
 * -----------------------------------------------------------------------------
 * SEQ                 | AUTHOR                      | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Plan a corpus-only board feed so a signed-in user with no indexed resume can still search the openings.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Permit bounded 200-result pages selected by the user.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Apply offline location/radius constraints inside every search arm before pools and pages, with exact distance and required geo-index readiness; expose real posting coordinates and salary provenance.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | Search titles and descriptions from the primary keyword box through FTS, retain employer matches and independent advanced-field constraints, and keep legacy fallback semantics consistent.
 */
/**
 * Career Hunter — corpus-only browse feed.
 *
 * The scored board ({@link module:career-board-feed}) drives from `user_signals`: it walks the
 * caller's AI-scored rows in sort-key order and joins the corpus to whatever that bounded pool
 * returns. That is the right plan for a user who HAS a resume, and it returns nothing at all for a
 * user who does not — a brand-new account has zero signal rows, so the board had nothing to render
 * and the surface hid its own search bar behind the onboarding card.
 *
 * This module plans the other half: the shared corpus with **no signals table involved**, so the
 * openings are searchable before a resume exists. It is deliberately NOT the scored feed with the
 * join removed:
 *
 *   - There are no scores here, so there is no `fit` ranking to preserve. The default order is
 *     `first_seen_at DESC`, which `idx_corpus_seen` serves as a bounded index walk.
 *   - Keywords search titles and descriptions through FTS5, with employer names joined from
 *     the small company table. Description-only matches are available from the main box.
 *   - A legacy corpus without FTS uses a bounded **candidate CTE** over title, company and
 *     description arms. The title arm uses `idx_corpus_browse (active, title)`.
 *     Selecting only `id` keeps the statement covered by that index, so a leading-wildcard LIKE
 *     scans ~65MB of title keys instead of ~2GB of rows, and the LIMIT lets a common term stop
 *     early. The pool is unordered — every ordering the browse offers lives on the corpus side, so
 *     ranking happens after the join and `pooled` reports that the ranking saw a bounded set.
 *
 * @module career-browse-feed
 */
import { resolveCareerLocation, careerDistanceSql, careerRadiusPredicate, normalizeCareerCity, type CareerLocation } from './career-geo';
import { fullyRemoteSql } from './career-search-scope';

const pay = require('../lib/career-pay');
const feedback = require('../lib/career-job-feedback');
const jobAge = require('../lib/career-job-age');

interface SqliteStatement {
  all(...params: unknown[]): unknown[];
  get(...params: unknown[]): unknown;
}

interface SqliteDb {
  prepare(sql: string): SqliteStatement;
}

/** More employers than this match a name, and the filter stays a name match on the joined table. */
export const EMPLOYER_ID_LIMIT = 2000;

/**
 * @description The employers whose name contains the typed words, read from the company table, which holds a few
 *   thousand rows; postings are then filtered by those ids, never scanned for a name.
 * @param db - A SQLite handle with the shared corpus reachable as `corpus`.
 * @param name - The employer words the person typed.
 * @returns The matching company ids, or null when more than EMPLOYER_ID_LIMIT match.
 */
export function employerIds(db: SqliteDb, name: string): number[] | null {
  const rows = db.prepare('SELECT id FROM corpus.companies WHERE name LIKE ? LIMIT ?').all(`%${name}%`, EMPLOYER_ID_LIMIT + 1) as Array<{ id: number }>;
  return rows.length > EMPLOYER_ID_LIMIT ? null : rows.map((row) => Number(row.id));
}

/** @description Express query shape narrowed to the filter values accepted by the browse feed. */
export type BrowseQuery = Record<string, unknown>;

/**
 * @description ORDER BY expressions keyed by supported browse sort values. Every key is a corpus
 *   column — there are no signals to sort by, which is the whole point of this feed.
 */
export const BROWSE_SORT_MAP: Record<string, string> = {
  // NOTE: there is deliberately no `company` sort. `c.name` lives on the joined table, so
  // no index can serve it, and ordering 1.6M postings by employer name to show twenty rows
  // measured 29.9s -- for an answer ("twenty jobs at companies starting with a digit") that
  // nobody asked for. Filter by company instead; that is indexed and instant.
  relevant: 'p.first_seen_at DESC, p.id DESC',
  recent: 'p.first_seen_at DESC, p.id DESC',
  posted: 'p.posted_date DESC NULLS LAST, p.id DESC',
  salary: 'COALESCE(p.salary_max,p.salary_min,0) DESC, p.id DESC',
  title: 'p.title ASC, p.id ASC',
};

/**
 * Bound on the candidate pool a keyword search ranks within. The pool is an index scan, not a row
 * scan, so this is cheap to raise — but it is not unbounded, because a term matching a large slice
 * of the corpus would otherwise materialise hundreds of thousands of ids to return one page.
 */
export const BROWSE_POOL = 20000;

/**
 * How many candidates ONE search arm may contribute. This is the number that decides
 * whether a search is fast: every candidate costs a random rowid lookup into a 2GB
 * table, so the pool bound is a row-read budget, not a relevance setting. 600 per arm
 * took `engineer` from 33s to well under a second on the live corpus.
 */
export const ARM_POOL = 600;

/** Page geometry ceilings. Deep paging on a scan-shaped feed is where latency actually lives. */
export const MAX_PER = 200;
export const MAX_OFFSET = 2000;

/** The browse card's columns. Deliberately excludes `p.description` (1.1GB of the corpus). */
const SELECT_COLS = `p.id, p.title, c.name AS company, c.industry, p.location, p.url,
        p.posted_date, p.first_seen_at, p.job_type, CASE WHEN ${fullyRemoteSql()} THEN 1 ELSE 0 END AS remote,
        p.state, p.city, p.lat, p.lon,
        p.salary_min, p.salary_max, p.salary_currency, p.salary_period, p.salary_source`;

/** Project distance for the exact center used by SQL filtering. */
function selectCols(location: CareerLocation | null): string {
  return `${SELECT_COLS}, ${location ? careerDistanceSql(location) : 'NULL'} AS distance_miles`;
}

export const CAREER_GEO_INDEX = 'idx_corpus_geo';

/** Old read-only corpora can browse nationally while geographic search waits for its writer. */
export class CareerGeoIndexUnavailable extends Error {
  readonly status = 503;
  readonly code = 'geo_index_unavailable';
  constructor() { super('Local search is being prepared. The job corpus needs its geographic index; try again after its next update.'); this.name = 'CareerGeoIndexUnavailable'; }
}

/** Refuse a radius scan without the covering index, rather than scan description-heavy rows. */
function requireGeoIndex(db: SqliteDb): void {
  const columns = db.prepare(`PRAGMA corpus.index_info(${CAREER_GEO_INDEX})`).all() as { name: string }[];
  if (columns.map(column => column.name).join(',') !== 'active,lat,lon,city') throw new CareerGeoIndexUnavailable();
}

/**
 * @description Reads a trimmed string parameter off an Express query object.
 * @param query - The request query.
 * @param key - Parameter name.
 * @returns The trimmed value, or '' when absent or non-scalar.
 */
function param(query: BrowseQuery, key: string): string {
  return typeof query[key] === 'string' ? (query[key] as string).trim() : '';
}

/** @description A browse request's predicate, split by which table each rule belongs to. */
export interface BrowseFilters {
  location: CareerLocation | null;
  /** Everything, joined -- what the outer query applies after the corpus join. */
  where: string;
  args: unknown[];
  /**
   * The `postings_corpus`-only half, which a search arm can apply BEFORE it bounds itself.
   * This is a correctness fix as much as a speed one: filtering after a bounded candidate
   * pool means a narrow filter searches only the pool, so "nurse" + state=FL returned ZERO
   * against a corpus that holds plenty of both. Pushed into the arm, the 600 candidates are
   * drawn from rows that already match.
   */
  postingWhere: string;
  postingArgs: unknown[];
}

/**
 * @description Builds the corpus-side predicate for a browse request, excluding the keyword term,
 *   split so the posting-side half can be pushed into the search arms.
 *
 *   `p.target_role = 1` is written bare rather than wrapped in COALESCE so an index can serve
 *   it — the same sargability rule the scored feed's guard enforces.
 * @param query - The browse request query.
 * @param exclusions - The person's hidden jobs and employers (career-job-feedback).
 * @param employers - The ids employerIds found for the typed employer name; without them the name is matched on the
 *   joined company table.
 * @returns The split predicates and their positional bind arguments.
 */
export function browseFilters(query: BrowseQuery, exclusions?: unknown[], employers?: number[] | null): BrowseFilters {
  const g = (k: string) => param(query, k);
  const location = resolveCareerLocation(query);
  const posting: string[] = ['p.active = 1', jobAge.sqlWithinActiveAge('p')];
  const postingArgs: unknown[] = [];
  const company: string[] = [];
  const companyArgs: unknown[] = [];
  const hidden=feedback.predicate(exclusions);if(hidden.sql){company.push(hidden.sql);companyArgs.push(...hidden.args);}
  // The DEFAULT here is the whole corpus, and that inverts the scored board on purpose.
  // `target_role` marks the postings this deployment tracks for resume matching; filtering
  // by it on a general search means a search for "nurse" returns almost nothing, because
  // nursing is not a target role -- measured 1 hit against 1.6M postings, which reads as a
  // broken search rather than a policy. Someone searching a job database is asking about
  // the database. `lane=target` opts back into the tracked lane for callers that want it.
  if (g('lane') === 'target') posting.push('p.target_role = 1');
  // Matching employers known (employerIds): postings by company id, on the posting side so every search arm applies it.
  if (g('company') && employers && employers.length) {
    posting.push(`p.company_id IN (${employers.map(() => '?').join(', ')})`); postingArgs.push(...employers);
  } else if (g('company')) { company.push('c.name LIKE ?'); companyArgs.push(`%${g('company')}%`); }
  if (g('remote') === '1') { posting.push(`p.remote = ? AND ${fullyRemoteSql()}`); postingArgs.push(1); }
  if (g('remote') === '0') { posting.push(`(p.remote = ? OR NOT ${fullyRemoteSql()})`); postingArgs.push(0); }
  if (g('state')) { posting.push('p.state = ?'); postingArgs.push(g('state').toUpperCase()); }
  if (g('city')) { posting.push('lower(trim(p.city)) = ?'); postingArgs.push(normalizeCareerCity(g('city'))); }
  if (location) posting.push(careerRadiusPredicate(location));
  if (g('type')) { posting.push('p.job_type = ?'); postingArgs.push(g('type')); }
  const days = parseInt(g('days'), 10);
  if (days > 0) { posting.push("COALESCE(NULLIF(p.posted_date, ''), date(p.first_seen_at)) >= date('now', ?)"); postingArgs.push(`-${days} days`); }
  const payRange = pay.payFilter(query);
  if (payRange.sql) { posting.push(payRange.sql); postingArgs.push(...payRange.args); }
  return {
    location,
    where: [...posting, ...company].join(' AND '),
    args: [...postingArgs, ...companyArgs],
    postingWhere: posting.join(' AND '),
    postingArgs,
  };
}

/** @description One page of browsable openings plus the facts explaining how it was ranked. */
export interface BrowsePage {
  location: CareerLocation | null;
  jobs: Record<string, unknown>[];
  page: number;
  per: number;
  /** Always true — the surface uses it to render score-free cards and an Apply-now that onboards. */
  browse: true;
  /** True when a keyword search ranked within a bounded candidate pool rather than every match. */
  pooled: boolean;
  /** The pool bound that produced this page, or null when no keyword search was requested. */
  poolSize: number | null;
  /** True when the search ran through the full-text index rather than LIKE arms. */
  fullText: boolean;
  /** True when this search also matched against posting descriptions. */
  deep: boolean;
  /** True when this page came back short — the caller can say "that's everything". */
  exhausted: boolean;
  /** True when the requested page was past {@link MAX_OFFSET} and was refused rather than scanned. */
  capped: boolean;
}

/**
 * @description Normalises finite integer page geometry. Indexed feeds page through the full
 *   matching set; only the legacy unindexed keyword fallback retains its explicit depth ceiling.
 * @param query - The browse request query.
 * @returns The page number, page size, row offset, and whether the depth was clamped.
 */
export function browsePageGeometry(
  query: BrowseQuery,
): { page: number; per: number; offset: number; capped: boolean } {
  const size=Number(query.per),number=Number(query.page);
  const per=Math.min(Math.max(Number.isFinite(size)&&size?Math.trunc(size):60,1),MAX_PER);
  const page=Math.min(Math.max(Number.isFinite(number)?Math.trunc(number)||1:1,1),Math.floor(Number.MAX_SAFE_INTEGER/per));
  return {page,per,offset:(page-1)*per,capped:false};
}

/**
 * @description Runs a browse page whose keyword term drives a bounded candidate pool.
 * @param db - A handle with the shared corpus reachable as `corpus`.
 * @param term - The trimmed keyword, matched against posting titles only.
 * @param filters - The remaining corpus predicate and its arguments.
 * @param plan - Sort ordering and page geometry.
 * @returns The rows this page produced.
 */
export function searchCandidateSql(
  deep: boolean,
  postingWhere = 'active = 1',
  geographic = false,
): { sql: string; arms: number; parts: string[] } {
  // EVERY arm is independently ordered and bounded, and that is the whole design.
  //
  // An unordered pool has to be materialised before the outer query can rank it, and each
  // candidate costs a random rowid lookup into a 2GB table whose rows carry ~2.6KB of
  // description. At a 20,000-row pool that measured **33 seconds** for `engineer` on the
  // live 1.6M-posting corpus. Ordering inside the arm turns the scan into a bounded
  // top-N over integer ids — no row is touched until the pool is already small.
  //
  // `id DESC` rather than `first_seen_at DESC`: ids are assigned at ingest, so they track
  // arrival, and unlike the date they are IN the covering index as the rowid. Ordering by
  // the date here would re-introduce the row lookups this bound exists to avoid; the final
  // ordering the caller asked for is still applied by the outer query.
  // `cid`, not `id`: the employer arm joins two tables that BOTH have an `id`, so
  // ordering on the bare name is an "ambiguous column name" error rather than a slow
  // query — the kind of break a fixture catches and a production corpus never gets to.
  //
  // `cid + 0`, not `cid`, and it is load-bearing. `cid` IS the rowid, so a bare
  // `ORDER BY cid DESC` lets SQLite satisfy the ordering by walking any index in rowid
  // order — and it duly picks `idx_corpus_active`, which does NOT carry the title, so
  // every entry needs a row read to test the LIKE. Measured on the live corpus, that is
  // the whole table. The `+ 0` makes the sort key an expression rather than the rowid,
  // so the planner goes back to the covering index and sorts the integer ids it already
  // has. Verified by the query-plan guard, which asserts covered AND unsorted-by-rows.
  const arm = (body: string) =>
    `SELECT cid AS id FROM (${body} ORDER BY cid + 0 DESC LIMIT ${ARM_POOL})`;
  // Arm 1 — titles. Covered by idx_corpus_browse (active, title): a leading-wildcard
  // LIKE scans ~65MB of title keys rather than ~2GB of rows.
  const indexHint = geographic ? ` INDEXED BY ${CAREER_GEO_INDEX}` : '';
  const arms = [
    arm(`SELECT id AS cid FROM corpus.postings_corpus p${indexHint} WHERE ${postingWhere} AND p.title LIKE ?`),
  ];
  // Arm 2 — employer names. `companies` is a few thousand rows, so the scan is trivial,
  // and its postings come back through idx_corpus_company_active. This is what makes
  // "search by company name" work from the same box a user types a job title into.
  // CROSS JOIN, and it is not decorative: in SQLite it is the documented way to PIN the
  // loop order, and the order is the whole performance story here. Left to reorder, the
  // planner drives from `postings_corpus` — every active posting, one company lookup each
  // — because on a corpus with no ANALYZE it cannot know `companies` is thousands of rows
  // against millions. Driving from the small side instead, matching employers' postings
  // come back through idx_corpus_company_active.
  arms.push(arm(
    `SELECT p.id AS cid FROM corpus.companies c
            CROSS JOIN corpus.postings_corpus p ON p.company_id = c.id
           WHERE c.name LIKE ? AND ${postingWhere}`,
  ));
  // Only a bounded recent eligible ID pool may read unindexed descriptions. A rare text
  // must never force a scan of every description-heavy row before the arm finds its LIMIT.
  if (deep) {
    arms.push(arm(
      `SELECT p.id AS cid FROM (
         SELECT p.id FROM corpus.postings_corpus p${indexHint}
          WHERE ${postingWhere} ORDER BY p.id DESC LIMIT ${ARM_POOL}
       ) AS text_pool JOIN corpus.postings_corpus p ON p.id = text_pool.id
       WHERE p.description LIKE ?`,
    ));
  }
  return { sql: arms.join('\n         UNION\n        '), arms: arms.length, parts: arms };
}

/**
 * @description Runs a search page whose term drives a bounded candidate pool.
 * @param db - A handle with the shared corpus reachable as `corpus`.
 * @param term - The trimmed keyword.
 * @param deep - Whether to also scan posting descriptions (slow, opt-in).
 * @param filters - The remaining corpus predicate and its arguments.
 * @param plan - Sort ordering and page geometry.
 * @returns The rows this page produced.
 */
const SALARY_USD_ORDER = `${pay.annualUsdPayExpr('p.')} DESC, p.id DESC`;
const SALARY_CANDIDATE_ORDER = `${pay.annualUsdPayExpr('p.')} DESC, COALESCE(p.salary_max,p.salary_min,0) DESC, p.id DESC`;
const USD_ANNUAL_PAY_SQL = "UPPER(COALESCE(p.salary_currency, '')) = 'USD' AND COALESCE(p.salary_period, '') = 'year' AND COALESCE(p.salary_max,p.salary_min,0) > 0";

/** Whether the attached corpus carries the currency-normalized salary index. */
export function hasPayUsdIndex(db: SqliteDb): boolean {
  try {
    const row = db.prepare(
      "SELECT 1 AS ok FROM corpus.sqlite_master WHERE type='index' AND name=?",
    ).get(pay.SALARY_USD_INDEX) as { ok?: number } | undefined;
    return !!row?.ok;
  } catch { return false; }
}

function runSearch(
  db: SqliteDb,
  query: BrowseQuery,
  filters: BrowseFilters,
  plan: BrowsePlan,
): Record<string, unknown>[] {
  const term = param(query, 'q');
  const title = param(query, 'title');
  const description = param(query, 'description');
  const candidates = searchCandidateSql(!!(term || description), filters.postingWhere, !!filters.location);
  const extra = [];
  const extraArgs: unknown[] = [];
  if (title) { extra.push('p.title LIKE ?'); extraArgs.push(`%${title}%`); }
  if (description) { extra.push('p.description LIKE ?'); extraArgs.push(`%${description}%`); }
  const orderSql = plan.order === BROWSE_SORT_MAP.salary ? SALARY_CANDIDATE_ORDER : plan.order;
  const sql = `WITH cand AS (
        ${candidates.sql}
         LIMIT ${BROWSE_POOL})   /* backstop only — each arm is already bounded */
      SELECT ${selectCols(filters.location)}
        FROM cand
        JOIN corpus.postings_corpus p ON p.id = cand.id
        JOIN corpus.companies c ON c.id = p.company_id
       WHERE ${filters.where}${extra.length ? ` AND ${extra.join(' AND ')}` : ''}
       ORDER BY ${orderSql}
       LIMIT ? OFFSET ?`;
  const like = `%${term || title || description}%`;
  // Each arm carries the pushed-down predicate AND the term, in the order they appear in
  // its SQL. The employer arm reads its term FIRST (the company name leads its WHERE), so
  // the binding order is per-arm rather than uniform.
  const bindings: unknown[] = [];
  candidates.parts.forEach((part, index) => {
    const employerArm = index === 1;
    if (employerArm) bindings.push(like, ...filters.postingArgs);
    else bindings.push(...filters.postingArgs, like);
  });
  return db.prepare(sql).all(
    ...bindings, ...filters.args, ...extraArgs, ...plan.orderArgs, plan.per, plan.offset,
  ) as Record<string, unknown>[];
}

/**
 * @description Runs a browse page with no keyword term, driven straight off the sort index.
 * @param db - A handle with the shared corpus reachable as `corpus`.
 * @param filters - The corpus predicate and its arguments.
 * @param plan - Sort ordering and page geometry.
 * @returns The rows this page produced.
 */
function runLegacySalaryFeed(
  db: SqliteDb,
  filters: BrowseFilters,
  plan: BrowsePlan,
): Record<string, unknown>[] {
  let slot = 0;
  const numberedWhere = filters.where.replace(/\?/g, () => `?${++slot}`);
  const perParam = `?${slot + 1}`;
  const offParam = `?${slot + 2}`;
  const cols = selectCols(filters.location);
  const sql = `SELECT * FROM (
      SELECT ${cols}
        FROM corpus.postings_corpus p
        JOIN corpus.companies c ON c.id = p.company_id
       WHERE ${numberedWhere} AND ${USD_ANNUAL_PAY_SQL}
       ORDER BY ${plan.order}
       LIMIT (${perParam} + ${offParam}))
    UNION ALL
    SELECT * FROM (
      SELECT ${cols}
        FROM corpus.postings_corpus p
        JOIN corpus.companies c ON c.id = p.company_id
       WHERE ${numberedWhere} AND NOT (${USD_ANNUAL_PAY_SQL})
       ORDER BY ${plan.order}
       LIMIT (${perParam} + ${offParam}))
    LIMIT ${perParam} OFFSET ${offParam}`;
  return db.prepare(sql).all(...filters.args, plan.per, plan.offset) as Record<string, unknown>[];
}

function runFeed(
  db: SqliteDb,
  filters: BrowseFilters,
  plan: BrowsePlan,
): Record<string, unknown>[] {
  if (plan.order === BROWSE_SORT_MAP.salary && !filters.location) {
    if (!hasPayUsdIndex(db)) return runLegacySalaryFeed(db, filters, plan);
    const sql = `SELECT ${selectCols(filters.location)}
        FROM corpus.postings_corpus p
        JOIN corpus.companies c ON c.id = p.company_id
       WHERE ${filters.where}
       ORDER BY ${SALARY_USD_ORDER}
       LIMIT ? OFFSET ?`;
    return db.prepare(sql).all(...filters.args, plan.per, plan.offset) as Record<string, unknown>[];
  }
  const orderSql = plan.order === BROWSE_SORT_MAP.salary ? SALARY_CANDIDATE_ORDER : plan.order;
  const sql = `SELECT ${selectCols(filters.location)}
        FROM corpus.postings_corpus p${filters.location ? ` INDEXED BY ${CAREER_GEO_INDEX}` : ''}
        JOIN corpus.companies c ON c.id = p.company_id
       WHERE ${filters.where}
       ORDER BY ${orderSql}
       LIMIT ? OFFSET ?`;
  return db.prepare(sql).all(...filters.args, plan.per, plan.offset) as Record<string, unknown>[];
}

/**
 * @description Runs one page through the full-text index.
 *
 *   No candidate pool and no arm bound: FTS hands back a small match set, so the filters
 *   and the ORDER BY apply directly and the LIMIT stops the walk. That is what removes
 *   BOTH the latency and the pool-shaped correctness bug — a filter here narrows the
 *   whole match, not the first 600 rows of it.
 *
 *   `q` additionally matches EMPLOYER names, which FTS does not index (company lives on
 *   the joined table), so the simple box ORs a company predicate alongside the match.
 * @param db - A handle with the shared corpus reachable as `corpus`.
 * @param expression - The FTS MATCH expression.
 * @param employer - Employer text to OR in, or '' to match on the index alone.
 * @param filters - The corpus predicate and its arguments.
 * @param plan - Sort ordering and page geometry.
 * @returns The rows this page produced.
 */
function runFullText(
  db: SqliteDb,
  expression: string,
  employer: string,
  filters: BrowseFilters,
  plan: BrowsePlan,
  advanced: string,
): Record<string, unknown>[] {
  // UNION inside one `IN`, never `OR`. An `OR c.name LIKE ?` beside the match forces
  // SQLite to abandon the FTS set as a driver and evaluate both halves per row: measured
  // 22.7s for `engineer` + remote, against 42ms for the union below and 32ms for the
  // match alone. The employer half is bounded because it is a LIKE over company names,
  // and its postings come back through idx_corpus_company_active.
  const employerArm = `
         UNION
        SELECT id FROM (SELECT p2.id AS id FROM corpus.companies c2
                CROSS JOIN corpus.postings_corpus p2 ON p2.company_id = c2.id
               WHERE c2.name LIKE ? AND ${filters.postingWhere.replace(/\bp\./g, 'p2.')}
                 ${advanced ? `AND p2.id IN (SELECT rowid FROM corpus.${FTS_TABLE} WHERE ${FTS_TABLE} MATCH ?)` : ''}
               ORDER BY p2.id DESC)`;
  const candidates = `SELECT rowid FROM corpus.${FTS_TABLE} WHERE ${FTS_TABLE} MATCH ?`
    + (employer ? employerArm : '');
  const orderSql = plan.order === BROWSE_SORT_MAP.salary ? SALARY_CANDIDATE_ORDER : plan.order;
  const sql = `SELECT ${selectCols(filters.location)}
        FROM corpus.postings_corpus p${filters.location ? ` INDEXED BY ${CAREER_GEO_INDEX}` : ''}
        JOIN corpus.companies c ON c.id = p.company_id
       WHERE p.id IN (${candidates}) AND ${filters.where}
       ORDER BY ${orderSql}
       LIMIT ? OFFSET ?`;
  const args: unknown[] = [expression];
  if (employer) args.push(`%${employer}%`, ...filters.postingArgs);
  if (employer && advanced) args.push(advanced);
  return db.prepare(sql).all(
    ...args, ...filters.args, ...plan.orderArgs, plan.per, plan.offset,
  ) as Record<string, unknown>[];
}

interface BrowsePlan { order: string; orderArgs: unknown[]; per: number; offset: number }

/** Literal title containment only; no résumé score or inferred job quality participates. */
function searchOrder(query: BrowseQuery): Pick<BrowsePlan, 'order' | 'orderArgs'> {
  const sort = String(query.sort || 'relevant');
  const order = BROWSE_SORT_MAP[sort] || BROWSE_SORT_MAP.recent;
  const words = sort === 'relevant' ? keywordTokens(param(query, 'q')) : [];
  if (!words.length) return { order, orderArgs: [] };
  const title = words.map(() => "instr(lower(COALESCE(p.title, '')), lower(?)) > 0").join(' AND ');
  return { order: `CASE WHEN ${title} THEN 0 ELSE 1 END ASC, ${order}`, orderArgs: words };
}

/**
 * @description Plans and runs one page of the corpus-only browse feed.
 * @param db - A SQLite handle with the shared corpus reachable as `corpus`. No `user_signals`
 *   table is read or required, so this works for an account that has never uploaded a resume.
 * @param query - The browse request query (`q`, filters, `sort`, `per`, `page`).
 * @returns The page of score-free job cards plus the plan that produced it.
 */
export function fetchBrowsePage(db: SqliteDb, query: BrowseQuery, exclusions?: unknown[]): BrowsePage {
  const sort = String(query.sort || 'relevant');
  const ranking = searchOrder(query);
  const { page, per, offset } = browsePageGeometry(query);
  const employerName = param(query, 'company');
  const employers = employerName ? employerIds(db, employerName) : null;
  if (employers && employers.length === 0) {
    // No employer of that name: answer at once rather than scan the postings for one (T22).
    return { jobs: [], location: browseFilters(query, exclusions).location, page, per, browse: true, pooled: false, poolSize: null,
      fullText: false, deep: !!(param(query, 'q') || param(query, 'description')), exhausted: true, capped: false };
  }
  const filters = browseFilters(query, exclusions, employers);
  if (filters.location) requireGeoIndex(db);
  const term = param(query, 'q');

  const description = param(query, 'description');
  const advancedTitle = param(query, 'title');
  const wantsText = !!(term || advancedTitle || description);
  const fullText = wantsText && hasFullText(db);
  const expression = fullText ? ftsExpressionFor(query) : '';
  const capped=wantsText&&!fullText&&offset>MAX_OFFSET;
  if(capped)return {jobs:[],page,per,browse:true,pooled:true,poolSize:BROWSE_POOL,location:filters.location,fullText:false,deep:true,exhausted:true,capped};
  const plan = { ...ranking, per, offset };

  let jobs: Record<string, unknown>[];
  if (fullText && expression) {
    // Ranking by rowid is ranking by ingest order, which IS "newest first" here and
    // costs nothing; the date column would re-sort the match set for the same answer.
    const ftsPlan = sort === 'recent'
      ? { ...plan, order: 'p.id DESC' } : plan;
    jobs = runFullText(db, expression, term, filters, ftsPlan, ftsExpressionFor({ ...query, q: '' }));
  } else if (wantsText) {
    jobs = runSearch(db, query, filters, plan);
  } else {
    jobs = runFeed(db, filters, plan);
  }
  const nowMs = Date.now();
  return {
    jobs: jobs.map(job => ({
      ...pay.decoratePay(job, query),
      posted_age_days: jobAge.postedAgeDays(job, nowMs),
      posted_age_label: jobAge.postedAgeLabel(job, nowMs),
    })),
    location: filters.location,
    page,
    per,
    browse: true,
    pooled: wantsText && !fullText,
    poolSize: wantsText && !fullText ? BROWSE_POOL : null,
    fullText: fullText && !!expression,
    deep: !!(term || description),
    exhausted: jobs.length < per,
    capped,
  };
}

// ── Full-text search ─────────────────────────────────────────────────────────
// Everything above plans around `LIKE` over a covering index, which is the best a
// corpus with no full-text index can do — and it is not good enough once a text term
// meets a narrow filter: the arm can no longer be covered, so it reads rows, and
// `nurse` + state=FL + fte measured 12-17s on the live corpus.
//
// With FTS5 the same search is 9ms, because the match no longer scans anything: the
// index hands back a small candidate set and the filters apply to that. The virtual
// table is EXTERNAL-CONTENT (`content='postings_corpus'`), so it stores only the index
// and its rowid IS the posting id — no duplicated text, and the join is a rowid lookup.
// Building it over 1.59M postings including descriptions took 62s, once.

/** @description The FTS5 table the search prefers when the corpus carries one. */
export const FTS_TABLE = 'postings_fts';

/**
 * @description Whether this corpus has the full-text index. Probed per handle rather than
 *   cached on the module, because a corpus is replaced nightly and a stale "yes" would
 *   make every search throw rather than fall back.
 * @param db - A handle with the corpus attached.
 * @returns True when the FTS table exists and can be queried.
 */
export function hasFullText(db: SqliteDb): boolean {
  try {
    const row = db.prepare(
      "SELECT 1 AS ok FROM corpus.sqlite_master WHERE type='table' AND name=?",
    ).get(FTS_TABLE) as { ok?: number } | undefined;
    return !!row?.ok;
  } catch { return false; }
}

/** One literal tokenizer serves both indexed matching and deterministic title tiers. */
function keywordTokens(text: string): string[] {
  return String(text || '').split(/[^\p{L}\p{N}+#]+/u).map(word => word.trim()).filter(Boolean).slice(0, 8);
}

/**
 * @description Escapes a user's words into an FTS5 MATCH expression scoped to one column.
 *
 *   Every token is double-quoted, which makes it a literal string to FTS5 — so a user
 *   typing `c++`, `NOT`, `*` or an unbalanced quote gets a search for those characters
 *   rather than a syntax error or an operator they did not ask for. Tokens are ANDed,
 *   which is what "contains all of these words" means to someone using a search box.
 * @param column - The FTS column to scope to (`title` or `description`).
 * @param text - The user's raw input.
 * @returns A MATCH expression, or '' when the input carries no usable token.
 */
export function ftsMatchExpression(column: string, text: string): string {
  const tokens = keywordTokens(text);
  if (!tokens.length) return '';
  return tokens.map((word) => `${column}:"${word.replace(/"/g, '""')}"`).join(' AND ');
}

/**
 * @description Builds the MATCH expression for a request from the three text inputs the
 *   screen offers: the primary box (`q`, titles and descriptions), plus independent advanced fields.
 * @param query - The browse request query.
 * @returns The combined MATCH expression, or '' when no full-text term was asked for.
 */
export function ftsExpressionFor(query: BrowseQuery): string {
  const parts = [
    ftsMatchExpression('{title description}', param(query, 'q')),
    ftsMatchExpression('title', param(query, 'title')),
    ftsMatchExpression('description', param(query, 'description')),
  ].filter(Boolean);
  return parts.join(' AND ');
}
