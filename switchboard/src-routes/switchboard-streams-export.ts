
import { STATES } from './switchboard-streams-model';

const FORMULA_PREFIX_RE = /^[\s\u0000]*[=+\-@\t\r]/;
const BODY_EXCERPT_MAX = 500;
const BASE_QUERY_KEYS = new Set(['state', 'workspace', 'platform', 'q', 'limit']);

/** Validate Streams summary/export query keys against a strict allowlist, rejecting unknown/array params. */
export function validateStreamsExportQuery(
  query: unknown,
  allowFormat = false,
): { ok: true; format: 'csv' | 'json' } | { ok: false; error: string } {
  const src = query && typeof query === 'object' ? (query as Record<string, unknown>) : {};
  for (const key of Object.keys(src)) {
    if (!BASE_QUERY_KEYS.has(key) && !(allowFormat && key === 'format')) {
      return { ok: false, error: `unsupported query parameter: ${key}` };
    }
    if (Array.isArray(src[key])) {
      return { ok: false, error: `query parameter ${key} must be a single value` };
    }
  }
  if (!allowFormat) return { ok: true, format: 'json' };
  const rawFormat = String(src.format ?? 'csv').trim().toLowerCase() || 'csv';
  if (rawFormat !== 'csv' && rawFormat !== 'json') {
    return { ok: false, error: 'unsupported export format — use csv or json' };
  }
  return { ok: true, format: rawFormat };
}

/** Build a schema-versioned, owner-secret-free JSON export payload of Switchboard Streams posts. */
export function buildStreamPostsJsonExport(
  posts: ExportStreamPost[],
  filters: Record<string, unknown> = {},
  generatedAt?: string,
): {
  schema: 'oshal.switchboard.streams.v1';
  generatedAt: string;
  exported: number;
  filters: { state: string | null; workspace: string | null; platform: string | null; q: string | null };
  summary: StreamPipelineSummary;
  posts: Array<Record<string, unknown>>;
} {
  const safePosts = (Array.isArray(posts) ? posts : []).map((post) => ({
    postId: post.postId ?? null,
    workspaceId: post.workspaceId ?? null,
    title: post.title ?? '',
    body: post.body ?? '',
    state: post.state ?? 'draft',
    tags: Array.isArray(post.tags) ? [...post.tags] : [],
    source: post.source ?? 'manual',
    judgeScore: post.judgeScore ?? null,
    revisionCount: Number(post.revisionCount) || 0,
    scheduledAt: post.scheduledAt ?? null,
    publishedAt: post.publishedAt ?? null,
    updatedAt: post.updatedAt ?? null,
    variants: (Array.isArray(post.variants) ? post.variants : []).map((v) => ({
      platform: v?.platform ?? null,
      status: v?.status ?? 'pending',
    })),
  }));
  return {
    schema: 'oshal.switchboard.streams.v1',
    generatedAt: generatedAt || new Date().toISOString(),
    exported: safePosts.length,
    filters: {
      state: filters.state ? String(filters.state) : null,
      workspace: filters.workspace ? String(filters.workspace) : null,
      platform: filters.platform ? String(filters.platform) : null,
      q: filters.q ? String(filters.q) : null,
    },
    summary: summarizeStreamPipeline(posts),
    posts: safePosts,
  };
}

export interface ExportStreamVariant {
  platform?: unknown;
  status?: unknown;
}

export interface ExportStreamPost {
  postId?: unknown;
  workspaceId?: unknown;
  title?: unknown;
  body?: unknown;
  state?: unknown;
  tags?: unknown;
  source?: unknown;
  judgeScore?: unknown;
  revisionCount?: unknown;
  scheduledAt?: unknown;
  publishedAt?: unknown;
  updatedAt?: unknown;
  variants?: ExportStreamVariant[];
}

export interface StreamPipelineSummary {
  totalPosts: number;
  countsByState: Record<string, number>;
  platformCounts: Record<string, number>;
  scheduledUpcoming: number;
  averageJudgeScore: number | null;
  totalRevisions: number;
}

/**
 * @description Format a text value for RFC-4180 CSV with spreadsheet formula-injection neutralization.
 * @param value - Text cell value.
 * @returns Escaped RFC-4180 cell string.
 */
export function textCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function numCsvCell(value: unknown): string {
  if (value === null || value === undefined || value === '') return '';
  const n = Number(value);
  return Number.isFinite(n) ? String(n) : '';
}

/**
 * @description Summarize an owner's Switchboard Streams editorial pipeline across states, platforms, and revisions.
 * @param posts - Mapped caller-owned stream posts.
 * @param nowMs - Reference clock in epoch milliseconds.
 * @returns Aggregate pipeline summary counts and averages.
 */
export function summarizeStreamPipeline(posts: ExportStreamPost[], nowMs = Date.now()): StreamPipelineSummary {
  const list = Array.isArray(posts) ? posts : [];
  const countsByState: Record<string, number> = Object.fromEntries((STATES as readonly string[]).map((s) => [s, 0]));
  const platformCounts: Record<string, number> = {};
  let scheduledUpcoming = 0;
  let scoreSum = 0;
  let scoreCount = 0;
  let totalRevisions = 0;

  for (const post of list) {
    const state = String(post.state || 'draft');
    countsByState[state] = (countsByState[state] || 0) + 1;
    totalRevisions += Math.max(0, Number(post.revisionCount) || 0);
    if (post.judgeScore !== null && post.judgeScore !== undefined && post.judgeScore !== '') {
      const score = Number(post.judgeScore);
      if (Number.isFinite(score)) { scoreSum += score; scoreCount += 1; }
    }
    if (state === 'scheduled' && post.scheduledAt) {
      const at = Date.parse(String(post.scheduledAt));
      if (Number.isFinite(at) && at > nowMs) scheduledUpcoming += 1;
    }
    for (const v of Array.isArray(post.variants) ? post.variants : []) {
      const plat = String(v?.platform || '').trim().toLowerCase();
      if (plat) platformCounts[plat] = (platformCounts[plat] || 0) + 1;
    }
  }

  return {
    totalPosts: list.length,
    countsByState,
    platformCounts,
    scheduledUpcoming,
    averageJudgeScore: scoreCount ? Number((scoreSum / scoreCount).toFixed(1)) : null,
    totalRevisions,
  };
}

/**
 * @description Render caller-owned Switchboard Streams posts as formula-safe RFC-4180 CSV.
 * @param posts - Filtered mapped stream posts.
 * @returns UTF-8 CSV payload.
 */
export function streamPostsToCsv(posts: ExportStreamPost[]): string {
  const header = [
    'post_id', 'state', 'title', 'source', 'workspace_id',
    'platforms', 'tags', 'judge_score', 'revision_count',
    'scheduled_at', 'published_at', 'updated_at', 'body_excerpt',
  ];
  const lines = [header.join(',')];
  for (const post of Array.isArray(posts) ? posts : []) {
    const platforms = (Array.isArray(post.variants) ? post.variants : [])
      .map((v) => String(v?.platform || '').trim())
      .filter(Boolean)
      .join(';');
    const tags = (Array.isArray(post.tags) ? post.tags : [])
      .map((t) => String(t || '').trim())
      .filter(Boolean)
      .join(';');
    const excerpt = String(post.body || '').replace(/\s+/g, ' ').trim().slice(0, BODY_EXCERPT_MAX);
    lines.push([
      textCsvCell(post.postId),
      textCsvCell(post.state),
      textCsvCell(post.title),
      textCsvCell(post.source),
      textCsvCell(post.workspaceId || ''),
      textCsvCell(platforms),
      textCsvCell(tags),
      numCsvCell(post.judgeScore),
      numCsvCell(post.revisionCount ?? 0),
      textCsvCell(post.scheduledAt || ''),
      textCsvCell(post.publishedAt || ''),
      textCsvCell(post.updatedAt || ''),
      textCsvCell(excerpt),
    ].join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}
