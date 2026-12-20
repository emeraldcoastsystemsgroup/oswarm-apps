import { randomUUID } from 'crypto';

export const VALID_VIDS_STATUSES = ['all', 'queued', 'running', 'done', 'failed', 'cancelled'] as const;
export const VALID_VIDS_ORIENTATIONS = ['all', 'Landscape', 'Portrait', 'Square'] as const;
export const VALID_VIDS_SORTS = ['newest', 'oldest', 'status', 'idea'] as const;

export type VidsStatusFilter = (typeof VALID_VIDS_STATUSES)[number];
export type VidsOrientationFilter = (typeof VALID_VIDS_ORIENTATIONS)[number];
export type VidsSortOrder = (typeof VALID_VIDS_SORTS)[number];

export interface VidsJobRow {
  job_id: string;
  status: string;
  idea: string | null;
  orientation: string | null;
  insert_mode: string | null;
  client_id: string | null;
  created_at: string;
  updated_at?: string | null;
}

export interface VidsJobFilters {
  status: VidsStatusFilter;
  orientation: VidsOrientationFilter;
  q: string;
  sort: VidsSortOrder;
}

export interface VidsJobsSummary {
  total: number;
  matched: number;
  byStatus: Record<'queued' | 'running' | 'done' | 'failed' | 'cancelled', number>;
  byOrientation: Record<'Landscape' | 'Portrait' | 'Square' | 'other', number>;
}

const VALID_STATUS_SET = new Set<string>(VALID_VIDS_STATUSES);
const VALID_SORT_SET = new Set<string>(VALID_VIDS_SORTS);
const ALLOWED_QUERY_KEYS = new Set<string>(['status', 'orientation', 'q', 'sort']);
const ORIENTATION_CANON: Record<string, VidsOrientationFilter> = {
  all: 'all',
  landscape: 'Landscape',
  portrait: 'Portrait',
  square: 'Square',
};
const FORMULA_PREFIX = /^[\t\r ]*[=+\-@]|^[\t\r]/;

/** Validate and normalize status, orientation, keyword, and sort filters for Vids jobs. */
export function parseJobFilters(
  query: Record<string, unknown> | undefined,
): { ok: true; filters: VidsJobFilters } | { ok: false; error: string } {
  const src = query && typeof query === 'object' ? query : {};
  for (const key of Object.keys(src)) {
    if (!ALLOWED_QUERY_KEYS.has(key)) return { ok: false, error: `Unsupported query parameter: ${key}.` };
    if (Array.isArray(src[key])) return { ok: false, error: `Query parameter ${key} must be a single value.` };
  }
  const rawStatus = src.status === undefined || src.status === null || String(src.status).trim() === ''
    ? 'all'
    : String(src.status).trim().toLowerCase();
  if (!VALID_STATUS_SET.has(rawStatus)) {
    return { ok: false, error: `Invalid status filter. Allowed values: ${VALID_VIDS_STATUSES.join(', ')}.` };
  }
  const rawOrientation = src.orientation === undefined || src.orientation === null || String(src.orientation).trim() === ''
    ? 'all'
    : String(src.orientation).trim().toLowerCase();
  const orientation = ORIENTATION_CANON[rawOrientation];
  if (!orientation) {
    return { ok: false, error: `Invalid orientation filter. Allowed values: ${VALID_VIDS_ORIENTATIONS.join(', ')}.` };
  }
  const rawSort = src.sort === undefined || src.sort === null || String(src.sort).trim() === ''
    ? 'newest'
    : String(src.sort).trim().toLowerCase();
  if (!VALID_SORT_SET.has(rawSort)) {
    return { ok: false, error: `Invalid sort order. Allowed values: ${VALID_VIDS_SORTS.join(', ')}.` };
  }
  const q = src.q === undefined || src.q === null ? '' : String(src.q).trim();
  if (q.length > 120) return { ok: false, error: 'Search filter q must be 120 characters or fewer.' };
  return { ok: true, filters: { status: rawStatus as VidsStatusFilter, orientation, q, sort: rawSort as VidsSortOrder } };
}

/** Sort Vids job rows deterministically by newest, oldest, status, or idea. */
export function sortVidsJobs(jobs: VidsJobRow[], sort: VidsSortOrder = 'newest'): VidsJobRow[] {
  const ts = (j: VidsJobRow): number => {
    const ms = Date.parse(String(j.created_at || ''));
    return Number.isFinite(ms) ? ms : 0;
  };
  return [...(Array.isArray(jobs) ? jobs : [])].sort((a, b) => {
    if (sort === 'oldest') return ts(a) - ts(b) || String(a.job_id).localeCompare(String(b.job_id));
    if (sort === 'status') return String(a.status || '').localeCompare(String(b.status || '')) || ts(b) - ts(a);
    if (sort === 'idea') return String(a.idea || '').localeCompare(String(b.idea || '')) || ts(b) - ts(a);
    return ts(b) - ts(a) || String(a.job_id).localeCompare(String(b.job_id));
  });
}

/** Filter and deterministically sort Vids jobs by status, orientation, keyword, and sort order. */
export function filterVidsJobs(jobs: VidsJobRow[], filters: Partial<VidsJobFilters> & Pick<VidsJobFilters, 'status' | 'orientation' | 'q'>): VidsJobRow[] {
  const needle = filters.q.toLowerCase();
  const matched = (Array.isArray(jobs) ? jobs : []).filter((job) => {
    if (filters.status !== 'all' && String(job.status || '').toLowerCase() !== filters.status) return false;
    if (filters.orientation !== 'all' && String(job.orientation || '') !== filters.orientation) return false;
    if (!needle) return true;
    const hay = [
      job.job_id,
      job.status,
      job.idea || '',
      job.orientation || '',
      job.insert_mode || '',
      job.client_id || '',
    ].join(' ').toLowerCase();
    return hay.includes(needle);
  });
  return sortVidsJobs(matched, filters.sort || 'newest');
}

/** Compute per-status and per-orientation summary counts over owner jobs. */
export function summarizeVidsJobs(allJobs: VidsJobRow[], filteredJobs: VidsJobRow[]): VidsJobsSummary {
  const byStatus: VidsJobsSummary['byStatus'] = { queued: 0, running: 0, done: 0, failed: 0, cancelled: 0 };
  const byOrientation: VidsJobsSummary['byOrientation'] = { Landscape: 0, Portrait: 0, Square: 0, other: 0 };
  for (const job of Array.isArray(allJobs) ? allJobs : []) {
    const st = String(job.status || '').toLowerCase();
    if (st in byStatus) byStatus[st as keyof VidsJobsSummary['byStatus']] += 1;
    const ori = String(job.orientation || '');
    if (ori === 'Landscape' || ori === 'Portrait' || ori === 'Square') byOrientation[ori] += 1;
    else byOrientation.other += 1;
  }
  return {
    total: (allJobs || []).length,
    matched: (filteredJobs || []).length,
    byStatus,
    byOrientation,
  };
}

/** RFC-4180 CSV encoder neutralizing spreadsheet formula injection prefixes. */
export function csvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = FORMULA_PREFIX.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Serialize filtered Vids jobs to a formula-safe RFC-4180 CSV document. */
export function vidsJobsToCsv(jobs: VidsJobRow[]): string {
  const header = ['Job ID', 'Status', 'Idea', 'Orientation', 'Mode', 'Worker', 'Created At'].join(',');
  const lines = (Array.isArray(jobs) ? jobs : []).map((job) => [
    csvCell(job.job_id),
    csvCell(job.status),
    csvCell(job.idea || ''),
    csvCell(job.orientation || ''),
    csvCell(job.insert_mode || ''),
    csvCell(job.client_id || ''),
    csvCell(job.created_at || ''),
  ].join(','));
  return [header, ...lines].join('\r\n') + '\r\n';
}

/** Build a strictly allowlisted, credential-free and owner-sub-free JSON export of Vids jobs. */
export function buildVidsJobsExportJson(
  allJobs: VidsJobRow[],
  filteredJobs: VidsJobRow[],
  filters: VidsJobFilters,
  exportedAt?: string,
): Record<string, unknown> {
  return {
    exportedAt: exportedAt || new Date().toISOString(),
    filters,
    summary: summarizeVidsJobs(allJobs, filteredJobs),
    jobs: (Array.isArray(filteredJobs) ? filteredJobs : []).map((job) => ({
      jobId: job.job_id,
      status: job.status,
      idea: job.idea || '',
      orientation: job.orientation || null,
      insertMode: job.insert_mode || null,
      workerId: job.client_id || null,
      createdAt: job.created_at || null,
      updatedAt: job.updated_at || null,
    })),
  };
}

const OWNER_JOBS_SQL = `SELECT job_id, status, idea, orientation, insert_mode, client_id, created_at, updated_at
  FROM vids_jobs WHERE user_sub = $1 ORDER BY created_at DESC LIMIT 200`;

function setPrivateHeaders(res: any, contentType: string, filename?: string): void {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Type', contentType);
  if (filename) res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
}

function sendOrHead(req: any, res: any, sendBody: () => void): void {
  if (String(req?.method || 'GET').toUpperCase() === 'HEAD') {
    if (typeof res.end === 'function') res.status(200).end();
    else res.status(200).send('');
    return;
  }
  sendBody();
}

/** Mount read-only GET/HEAD /jobs/summary, /jobs/export.csv, and /jobs/export.json on /api/vids. */
export function registerVidsJobExportRoutes(
  router: {
    get: (path: string, handler: (req: any, res: any) => Promise<void>) => void;
    head?: (path: string, handler: (req: any, res: any) => Promise<void>) => void;
  },
  ctx: { pool: { query: (sql: string, params: unknown[]) => Promise<{ rows: VidsJobRow[] }> } },
  deps: { callerSub: (req: any) => string | null },
): void {
  const mount = (routePath: string, handler: (req: any, res: any) => Promise<void>): void => {
    router.get(routePath, handler);
    if (typeof router.head === 'function') router.head(routePath, handler);
  };
  const runScoped = async (
    req: any,
    res: any,
    errorCode: string,
    onRows: (allJobs: VidsJobRow[], jobs: VidsJobRow[], filters: VidsJobFilters) => void,
  ): Promise<void> => {
    const userSub = deps.callerSub(req);
    if (!userSub) { res.status(401).json({ error: 'user_identity_required' }); return; }
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const parsed = parseJobFilters(req.query);
    if (!parsed.ok) { res.status(400).json({ error: 'invalid_job_filter', message: parsed.error }); return; }
    try {
      const allJobs = (await ctx.pool.query(OWNER_JOBS_SQL, [userSub])).rows;
      onRows(allJobs, filterVidsJobs(allJobs, parsed.filters), parsed.filters);
    } catch {
      res.status(503).json({ error: errorCode });
    }
  };
  mount('/jobs/summary', (req, res) => runScoped(req, res, 'jobs_summary_unavailable', (all, jobs, filters) => {
    setPrivateHeaders(res, 'application/json; charset=utf-8');
    sendOrHead(req, res, () => res.json({ jobs, summary: summarizeVidsJobs(all, jobs), filters }));
  }));
  mount('/jobs/export.csv', (req, res) => runScoped(req, res, 'jobs_export_unavailable', (_all, jobs) => {
    setPrivateHeaders(res, 'text/csv; charset=utf-8', 'vids-jobs.csv');
    sendOrHead(req, res, () => res.status(200).send(vidsJobsToCsv(jobs)));
  }));
  mount('/jobs/export.json', (req, res) => runScoped(req, res, 'jobs_export_unavailable', (all, jobs, filters) => {
    setPrivateHeaders(res, 'application/json; charset=utf-8', 'vids-jobs.json');
    sendOrHead(req, res, () => res.status(200).send(JSON.stringify(buildVidsJobsExportJson(all, jobs, filters), null, 2)));
  }));
}

/** Notify a registered Vids worker that an owned job was cancelled. */
export async function notifyVidsWorkerCancel(
  deps: {
    registry: {
      cancelTask?: (targetClientId: string, targetTaskId: string) => Promise<unknown> | unknown;
      listClients: () => Array<{ clientId: string; agentId?: string; status?: string; healthy?: boolean; capabilities?: unknown; tags?: unknown }>;
      enqueueTask: (clientId: string, task: Record<string, unknown>) => Promise<unknown>;
    };
    findVidsWorker: () => { clientId: string; agentId?: string } | null;
    isVidsWorker: (client: { capabilities?: unknown; tags?: unknown }) => boolean;
    fromAgentId: string;
    logger: { warn: (meta: Record<string, unknown>, message: string) => void };
  },
  clientId: string | null,
  jobId: string,
  taskId: string | null,
  userSub: string,
): Promise<boolean> {
  if (!taskId) return false;
  const targetClientId = clientId || deps.findVidsWorker()?.clientId || null;
  if (!targetClientId) return false;
  try {
    if (typeof deps.registry.cancelTask === 'function') {
      await deps.registry.cancelTask(targetClientId, taskId);
      return true;
    }
    const worker = deps.registry.listClients().find((c) => c.clientId === targetClientId && deps.isVidsWorker(c)) ?? deps.findVidsWorker();
    if (!worker) return false;
    await deps.registry.enqueueTask(worker.clientId, {
      taskId: randomUUID(),
      correlationId: randomUUID(),
      fromAgentId: deps.fromAgentId,
      toAgentId: worker.agentId ?? worker.clientId,
      userSub,
      intent: 'mcp.call-tool',
      input: { name: 'vids.cancel', arguments: { jobId, taskId } },
      createdAt: new Date().toISOString(),
    });
    return true;
  } catch (err) {
    deps.logger.warn({ errorType: err instanceof Error ? err.name : 'UnknownError', jobId }, 'Vids worker cancel notification failed');
    return false;
  }
}
