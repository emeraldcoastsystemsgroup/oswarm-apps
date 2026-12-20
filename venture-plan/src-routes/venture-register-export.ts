/**
 * -----------------------------------------------------------------------------
 * @module venture-register-export
 */

import {
  isWeakerConfidence,
  SOURCE_CONFIDENCE_CEILING,
  type Confidence as EngineConfidence,
} from './venture-assumptions';
import type { Assumption } from './venture-types';

const FORMULA_LEAD = /^[\s\u0000-\u001f]*[=+\-@\t\r]/;
const ALLOWED_KEYS = new Set(['confidence', 'domain', 'q', 'sort']);
const VALID_GRADES = new Set<string>(['quoted', 'observed', 'benchmarked', 'estimated', 'guessed']);
const GRADE_RANK: Record<EngineConfidence, number> = {
  guessed: 0, estimated: 1, benchmarked: 2, observed: 3, quoted: 4,
};
export const VALID_REGISTER_SORTS = ['weakest_first', 'key_asc', 'domain_asc', 'newest_desc'] as const;
export type RegisterSortKey = (typeof VALID_REGISTER_SORTS)[number];
const VALID_SORT_SET = new Set<string>(VALID_REGISTER_SORTS);
const VALID_CONF = new Set([
  'all', 'needs-quote', 'quoted', 'observed', 'benchmarked', 'estimated', 'guessed',
]);
const DOMAIN_SLUG = /^[a-z0-9_-]{1,40}$/;
const MAX_Q_LEN = 100;

export interface RegisterExportFilter {
  confidence: string;
  domain: string;
  q: string;
  sort?: RegisterSortKey;
}

export type ParsedRegisterExportQuery =
  | { ok: true; filter: Required<RegisterExportFilter> }
  | { ok: false; error: string };

export interface ExportedAssumption {
  key: string;
  domain: string;
  label: string;
  unit: string;
  value: number | string | null;
  low: number | null;
  high: number | null;
  sourceKind: string;
  sourceDetail: string;
  sourceUrl: string;
  confidence: string;
  grade: EngineConfidence;
  authoredBy: string;
  createdAt: string;
}

export interface RegisterJsonExport {
  exported: 'oshal.venture-plan.assumptions';
  venture: string;
  filter: Required<RegisterExportFilter>;
  total: number;
  matched: number;
  summary: {
    needsQuote: number;
    byGrade: Record<EngineConfidence, number>;
    domains: Record<string, number>;
  };
  assumptions: ExportedAssumption[];
}

export interface RegisterSummaryPayload {
  venture: string;
  filter: Required<RegisterExportFilter>;
  total: number;
  matched: number;
  summary: {
    needsQuote: number;
    byGrade: Record<EngineConfidence, number>;
    domains: Record<string, number>;
  };
  assumptions: ExportedAssumption[];
}

/** @description Escape one CSV cell per RFC 4180 and neutralize spreadsheet formula prefixes on strings. */
export function csvCell(value: unknown): string {
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  let text = value === null || value === undefined ? '' : String(value);
  if (FORMULA_LEAD.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

/** @description Map a stored assumption to the engine confidence ladder (matching venture-store-compose). */
export function gradeAssumption(a: Pick<Assumption, 'sourceKind' | 'confidence'> & { grade?: EngineConfidence }): EngineConfidence {
  if (a.grade && VALID_GRADES.has(a.grade)) {
    return a.grade;
  }
  if (a.sourceKind === 'model-estimate') return a.confidence === 'low' ? 'guessed' : 'estimated';
  if (a.sourceKind === 'vendor-quote') return 'quoted';
  const claimed: EngineConfidence = a.confidence === 'high'
    ? 'observed'
    : a.confidence === 'medium' ? 'benchmarked' : 'estimated';
  const sourceKind = a.sourceKind === 'published-source'
    ? 'published-rate'
    : a.sourceKind === 'user-entered' ? 'operator-input' : 'benchmark';
  const ceiling = SOURCE_CONFIDENCE_CEILING[sourceKind] ?? 'estimated';
  return isWeakerConfidence(ceiling, claimed) ? ceiling : claimed;
}

function singleQueryString(raw: unknown): string | null {
  if (raw === undefined || raw === null) return '';
  if (typeof raw === 'string') return raw;
  return null;
}

/** @description Validate allowlisted register-export query parameters fail-closed. */
export function parseRegisterExportQuery(query: Record<string, unknown> | undefined): ParsedRegisterExportQuery {
  const input = query && typeof query === 'object' ? query : {};
  for (const key of Object.keys(input)) {
    if (!ALLOWED_KEYS.has(key)) return { ok: false, error: `Unknown query parameter: ${key}` };
  }
  const rawConf = singleQueryString(input.confidence);
  const rawDom = singleQueryString(input.domain);
  const rawQ = singleQueryString(input.q);
  const rawSort = singleQueryString(input.sort);
  if (rawConf === null || rawDom === null || rawQ === null || rawSort === null) {
    return { ok: false, error: 'Query parameters must be single strings.' };
  }
  const confidence = rawConf.trim().toLowerCase() || 'all';
  const domain = rawDom.trim().toLowerCase() || 'all';
  const q = rawQ.trim();
  const sort = (rawSort.trim().toLowerCase() || 'weakest_first') as RegisterSortKey;
  if (!VALID_CONF.has(confidence)) return { ok: false, error: `Invalid confidence filter: ${confidence}` };
  if (domain !== 'all' && !DOMAIN_SLUG.test(domain)) return { ok: false, error: `Invalid domain filter: ${domain}` };
  if (q.length > MAX_Q_LEN) return { ok: false, error: `Search query must be ${MAX_Q_LEN} characters or fewer.` };
  if (!VALID_SORT_SET.has(sort)) return { ok: false, error: `Invalid sort filter: ${sort}` };
  return { ok: true, filter: { confidence, domain, q, sort } };
}

/** @description Strip user-subject prefixes from authoredBy so exports never leak raw auth subjects. */
function publicAuthor(authoredBy: unknown): string {
  const raw = typeof authoredBy === 'string' ? authoredBy.trim() : '';
  if (!raw) return '';
  return raw.startsWith('user:') ? 'owner' : raw;
}

/** @description Project one assumption row into a safe, graded export record. */
export function projectAssumption(a: Assumption & { grade?: EngineConfidence }): ExportedAssumption {
  return {
    key: a.key,
    domain: a.domain,
    label: a.label,
    unit: a.unit,
    value: a.valueNum === null ? (a.valueText ?? null) : a.valueNum,
    low: a.lowNum ?? null,
    high: a.highNum ?? null,
    sourceKind: a.sourceKind,
    sourceDetail: a.sourceDetail ?? '',
    sourceUrl: a.sourceUrl ?? '',
    confidence: a.confidence,
    grade: gradeAssumption(a),
    authoredBy: publicAuthor(a.authoredBy),
    createdAt: a.createdAt,
  };
}

function matchesConfidence(grade: EngineConfidence, filterConf: string): boolean {
  if (filterConf === 'all') return true;
  if (filterConf === 'needs-quote') return grade === 'estimated' || grade === 'guessed';
  return grade === filterConf;
}

/** @description Deterministically sort projected assumptions by the allowlisted sort key. */
export function sortRegisterAssumptions(
  rows: readonly ExportedAssumption[],
  sort: RegisterSortKey = 'weakest_first',
): ExportedAssumption[] {
  const copy = [...rows];
  const byKey = (a: ExportedAssumption, b: ExportedAssumption): number =>
    a.key.localeCompare(b.key) || a.domain.localeCompare(b.domain);
  if (sort === 'key_asc') return copy.sort(byKey);
  if (sort === 'domain_asc') {
    return copy.sort((a, b) => a.domain.localeCompare(b.domain) || (GRADE_RANK[a.grade] - GRADE_RANK[b.grade]) || byKey(a, b));
  }
  if (sort === 'newest_desc') {
    return copy.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')) || byKey(a, b));
  }
  return copy.sort((a, b) => (GRADE_RANK[a.grade] - GRADE_RANK[b.grade]) || byKey(a, b));
}

/** @description Filter and sort graded assumption records by confidence, domain, search, and sort key. */
export function filterRegisterAssumptions(
  assumptions: readonly (Assumption & { grade?: EngineConfidence })[],
  filter: RegisterExportFilter,
): ExportedAssumption[] {
  const needle = filter.q.toLowerCase();
  const matched = assumptions.map(projectAssumption).filter((row) => {
    if (!matchesConfidence(row.grade, filter.confidence)) return false;
    if (filter.domain !== 'all' && row.domain.toLowerCase() !== filter.domain) return false;
    if (!needle) return true;
    const hay = `${row.key} ${row.label} ${row.domain} ${row.sourceDetail} ${row.sourceKind}`.toLowerCase();
    return hay.includes(needle);
  });
  return sortRegisterAssumptions(matched, filter.sort ?? 'weakest_first');
}

const CSV_HEADER = [
  'key', 'domain', 'label', 'unit', 'value', 'low', 'high',
  'source_kind', 'source_detail', 'source_url', 'confidence', 'grade', 'authored_by', 'created_at',
].join(',');

/** @description Serialize filtered assumptions into RFC 4180 formula-safe CSV. */
export function assumptionsToCsv(
  assumptions: readonly (Assumption & { grade?: EngineConfidence })[],
  filter: RegisterExportFilter,
): string {
  const rows = filterRegisterAssumptions(assumptions, filter).map((a) => [
    a.key, a.domain, a.label, a.unit, a.value ?? '', a.low ?? '', a.high ?? '',
    a.sourceKind, a.sourceDetail, a.sourceUrl, a.confidence, a.grade, a.authoredBy, a.createdAt,
  ].map(csvCell).join(','));
  return [CSV_HEADER, ...rows].join('\r\n') + '\r\n';
}

function summarizeProjected(rows: readonly ExportedAssumption[]): RegisterSummaryPayload['summary'] {
  const byGrade: Record<EngineConfidence, number> = {
    quoted: 0, observed: 0, benchmarked: 0, estimated: 0, guessed: 0,
  };
  const domains: Record<string, number> = {};
  for (const r of rows) {
    byGrade[r.grade] += 1;
    const dom = r.domain.toLowerCase() || 'other';
    domains[dom] = (domains[dom] || 0) + 1;
  }
  return { needsQuote: byGrade.estimated + byGrade.guessed, byGrade, domains };
}

/** @description Build the owner-free summary envelope for GET/HEAD /ventures/:id/assumptions/summary. */
export function buildAssumptionsSummary(
  ventureName: string,
  assumptions: readonly (Assumption & { grade?: EngineConfidence })[],
  filter: RegisterExportFilter,
): RegisterSummaryPayload {
  const normalized: Required<RegisterExportFilter> = {
    confidence: filter.confidence,
    domain: filter.domain,
    q: filter.q,
    sort: filter.sort ?? 'weakest_first',
  };
  const rows = filterRegisterAssumptions(assumptions, normalized);
  return {
    venture: ventureName,
    filter: normalized,
    total: assumptions.length,
    matched: rows.length,
    summary: summarizeProjected(rows),
    assumptions: rows,
  };
}

/** @description Serialize filtered assumptions into a structured owner-free JSON export payload. */
export function buildAssumptionsJsonExport(
  ventureName: string,
  assumptions: readonly (Assumption & { grade?: EngineConfidence })[],
  filter: RegisterExportFilter,
): RegisterJsonExport {
  return {
    exported: 'oshal.venture-plan.assumptions',
    ...buildAssumptionsSummary(ventureName, assumptions, filter),
  };
}
