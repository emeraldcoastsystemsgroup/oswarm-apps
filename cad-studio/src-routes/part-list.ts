
import type { ModelRow } from './model-store';

/** @description Bounds of one list read: a summary page of the largest size stays far inside the kernel's 64 KiB observation. */
export const PART_LIST = Object.freeze({ defaultSummaryLimit: 25, maxSummaryLimit: 50, maxFullLimit: 500, maxQueryChars: 120 });

/** @description What a caller asked of GET /models. */
export interface PartListQuery {
  q: string;
  summary: boolean;
  limit: number | null;
  offset: number;
}

function one(raw: Record<string, unknown>, key: string): string {
  const value = raw[key];
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw new RangeError(`${key} must be given once, as text`);
  return value.trim();
}

function count(text: string, key: string, min: number, max: number): number {
  if (!/^\d+$/.test(text)) throw new RangeError(`${key} must be a whole number from ${min} to ${max}`);
  const value = Number(text);
  if (value < min || value > max) throw new RangeError(`${key} must be a whole number from ${min} to ${max}`);
  return value;
}

/**
 * @description Read q, view, limit and offset from a request's query. A bad value is a RangeError the route answers with 400.
 * @param raw - Express's parsed query.
 * @returns The validated query; with no parameters it is the whole list, full rows, as before.
 */
export function parsePartListQuery(raw: Record<string, unknown>): PartListQuery {
  const q = one(raw, 'q').replace(/\s+/g, ' ');
  if (q.length > PART_LIST.maxQueryChars) throw new RangeError(`q is longer than ${PART_LIST.maxQueryChars} characters`);
  const view = one(raw, 'view');
  if (view !== '' && view !== 'full' && view !== 'summary') throw new RangeError("view must be 'full' or 'summary'");
  const summary = view === 'summary';
  const limitText = one(raw, 'limit'), offsetText = one(raw, 'offset');
  const max = summary ? PART_LIST.maxSummaryLimit : PART_LIST.maxFullLimit;
  const limit = limitText ? count(limitText, 'limit', 1, max) : summary ? PART_LIST.defaultSummaryLimit : null;
  const offset = offsetText ? count(offsetText, 'offset', 0, 1_000_000) : 0;
  return { q, summary, limit, offset };
}

const fold = (text: string): string => text.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Edits (insert, delete, change, or swap two neighbours) between two short words; stops counting past `cap`. */
export function wordEdits(a: string, b: string, cap = 3): number {
  if (Math.abs(a.length - b.length) > cap) return cap + 1;
  const rows: number[][] = [Array.from({ length: b.length + 1 }, (_, j) => j)];
  for (let i = 1; i <= a.length; i++) {
    rows[i] = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let best = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) best = Math.min(best, rows[i - 2][j - 2] + 1);
      rows[i][j] = best;
    }
  }
  return rows[a.length][b.length];
}

/**
 * @description How well a part's name answers the words asked: 3 for each word the name has as a word, 2 for each
 * word inside the name, 1 for each word of 4 or more letters one edit from a word of the name (two edits from 7
 * letters), so "sant clause" finds "Santa Claus" and "center" finds "Centre"; plus 3 when the name holds the whole
 * phrase. A query that is the start of a part's id (8 or more characters) matches that part alone.
 * @param model - The part.
 * @param q - The query, already trimmed.
 * @returns 0 when the part does not match.
 */
export function partMatchScore(model: Pick<ModelRow, 'model_id' | 'title'>, q: string): number {
  const query = fold(q);
  if (!query) return 1;
  if (query.length >= 8 && /^[0-9a-f-]+$/.test(query) && model.model_id.toLowerCase().startsWith(query)) return 100;
  const title = fold(model.title);
  const split = (text: string) => text.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const titleWords = split(title);
  let score = title.includes(query) ? 3 : 0;
  for (const word of split(query).filter((w) => w.length >= 2 || /\d/.test(w))) {
    if (titleWords.includes(word)) score += 3;
    else if (title.includes(word)) score += 2;
    else if (word.length >= 4 && titleWords.some((w) => wordEdits(word, w) <= (word.length >= 7 ? 2 : 1))) score += 1;
  }
  return score;
}

const rounded = (value: unknown, places = 1): number | null => {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const f = 10 ** places;
  return Math.round(n * f) / f;
};

/**
 * @description One compact row per part: what a person or the concierge needs to tell parts apart and pick one.
 * The full part (features, statuses, artifacts) is GET /models/:id.
 */
export function partSummary(model: ModelRow): Record<string, unknown> {
  const report = (model.report ?? {}) as Record<string, unknown>;
  const extents = (report.extentsMm ?? {}) as Record<string, unknown>;
  const size = Array.isArray(extents.size) ? (extents.size as unknown[]).map((v) => rounded(v)) : null;
  return {
    model_id: model.model_id,
    title: model.title,
    state: model.state,
    revision: model.revision,
    base_kind: model.base?.kind ?? null,
    feature_count: Array.isArray(model.features) ? model.features.length : 0,
    size_mm: size,
    volume_mm3: rounded(report.volumeMm3, 0),
    mass_g: rounded(report.massG),
    valid: typeof report.valid === 'boolean' ? report.valid : null,
    failure_reason: model.failure_reason ? String(model.failure_reason).slice(0, 200) : null,
    created_at: model.created_at,
    updated_at: model.updated_at,
  };
}

/** @description The page a query selects: matches best first (newest first among equals, the order the store reads). */
export function selectParts<T extends Pick<ModelRow, 'model_id' | 'title'>>(models: T[], query: PartListQuery): { page: T[]; total: number; nextOffset: number | null } {
  const matched = query.q
    ? models.map((model, index) => ({ model, index, score: partMatchScore(model, query.q) }))
      .filter((row) => row.score > 0)
      .sort((a, b) => b.score - a.score || a.index - b.index)
      .map((row) => row.model)
    : models;
  const end = query.limit === null ? matched.length : query.offset + query.limit;
  const page = matched.slice(query.offset, end);
  return { page, total: matched.length, nextOffset: end < matched.length ? end : null };
}
