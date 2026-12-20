
import type { Request, Response, Router } from 'express';
import { listTasks, type PendingTaskStatus, type Pool, type TaskRow, type TaskStatus } from './task-store';

/** @description Allowlisted status query values for task summary and export routes. */
export const TASK_STATUS_FILTERS = ['all', 'draft', 'executing', 'done', 'failed', 'aborted'] as const;
export type TaskStatusFilter = (typeof TASK_STATUS_FILTERS)[number];

/** @description Allowlisted sort query values for task summary and export routes. */
export const TASK_SORT_KEYS = ['updated_desc', 'updated_asc', 'title_asc', 'steps_desc'] as const;
export type TaskSortKey = (typeof TASK_SORT_KEYS)[number];

/** @description Maximum search query length accepted by summary/export routes. */
export const MAX_TASK_SEARCH_LEN = 100;
const EXPORT_LIMIT = 200;
const ALLOWED_TASK_QUERY_KEYS = new Set(['status', 'q', 'sort']);

/** @description Validated filter and sort parameters for task summary and export routes. */
export interface TaskExportFilter {
  status: TaskStatusFilter;
  q: string;
  sort: TaskSortKey;
}

/** @description Owner-free task projection emitted in summary and attachment exports. */
export interface ProjectedTaskRecord {
  taskId: string;
  task: string;
  title: string;
  status: TaskStatus;
  currentStep: number;
  stepsTotal: number;
  rehearsalOk: boolean | null;
  rehearsalDurationS: number | null;
  rehearsalIssues: string[];
  proposedBy: string | null;
  failure: string | null;
  createdAt: string;
  updatedAt: string;
}

/** @description Aggregate task counts across an owner's saved tasks. */
export interface TaskExportSummaryCounts {
  total: number;
  filtered: number;
  byStatus: Record<TaskStatus, number>;
  rehearsalPassed: number;
  rehearsalRefused: number;
}

/** @description Dependencies injected from embodied-routes. */
export interface TaskExportDeps {
  pool: Pool;
  withSub: (req: Request, res: Response) => string | null;
  pendingOutcomes: (sub: string) => PendingTaskStatus[];
  withOutcome: (row: TaskRow, outcomes: PendingTaskStatus[]) => TaskRow;
  logger: { error: (meta: Record<string, unknown>, msg: string) => void };
}

const FORMULA_LEAD = /^[\s\u0000-\u001f]*[=+\-@\t\r]/;
const CSV_HEADERS = [
  'task_id', 'task', 'title', 'status', 'current_step', 'steps_total',
  'rehearsal_ok', 'rehearsal_duration_s', 'proposed_by', 'failure', 'created_at', 'updated_at',
] as const;

/**
 * @description Format a single RFC 4180 CSV field while neutralizing spreadsheet formula prefixes.
 * @param value - Cell value.
 * @returns Escaped CSV field text.
 */
export function csvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = FORMULA_LEAD.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/**
 * @description Parse and validate status, search, and sort filters fail-closed with strict key allowlist.
 * @param query - Express query object.
 * @returns Validated filter or structured 400 refusal.
 */
export function parseTaskExportQuery(
  query: Record<string, unknown> | undefined,
): TaskExportFilter | { error: string; message: string; allowed?: readonly string[] } {
  for (const key of Object.keys(query || {})) {
    if (!ALLOWED_TASK_QUERY_KEYS.has(key)) {
      return { error: 'invalid_query', message: `unsupported query parameter "${key}"` };
    }
  }
  const rawStatus = query?.status;
  if (Array.isArray(rawStatus) || (rawStatus !== undefined && typeof rawStatus !== 'string')) {
    return { error: 'invalid_status', message: 'status must be a single string value', allowed: TASK_STATUS_FILTERS };
  }
  const status = (rawStatus ?? 'all').trim().toLowerCase() || 'all';
  if (!(TASK_STATUS_FILTERS as readonly string[]).includes(status)) {
    return { error: 'invalid_status', message: `unsupported status filter "${status}"`, allowed: TASK_STATUS_FILTERS };
  }
  const rawQ = query?.q;
  if (Array.isArray(rawQ) || (rawQ !== undefined && typeof rawQ !== 'string')) {
    return { error: 'invalid_query', message: 'q must be a single string value' };
  }
  const q = (rawQ ?? '').trim();
  if (q.length > MAX_TASK_SEARCH_LEN) {
    return { error: 'invalid_query', message: `q must be at most ${MAX_TASK_SEARCH_LEN} characters` };
  }
  const rawSort = query?.sort;
  if (Array.isArray(rawSort) || (rawSort !== undefined && typeof rawSort !== 'string')) {
    return { error: 'invalid_sort', message: 'sort must be a single string value', allowed: TASK_SORT_KEYS };
  }
  const sort = (rawSort ?? 'updated_desc').trim().toLowerCase() || 'updated_desc';
  if (!(TASK_SORT_KEYS as readonly string[]).includes(sort)) {
    return { error: 'invalid_sort', message: `unsupported sort "${sort}"`, allowed: TASK_SORT_KEYS };
  }
  return { status: status as TaskStatusFilter, q, sort: sort as TaskSortKey };
}

function isoTime(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  return value === null || value === undefined ? '' : String(value);
}

/**
 * @description Project one stored task row into an owner-free export/summary record.
 * @param row - Stored task row (owner_sub is intentionally omitted).
 * @returns Owner-free projected record.
 */
export function projectTaskRecord(row: TaskRow): ProjectedTaskRecord {
  const steps = row.plan && Array.isArray(row.plan.steps) ? row.plan.steps.length : 0;
  const rehearsal = row.rehearsal && typeof row.rehearsal === 'object' ? row.rehearsal : null;
  const proposal = row.plan && typeof row.plan === 'object' ? row.plan.proposal : undefined;
  const current = Number(row.current_step);
  return {
    taskId: String(row.task_id ?? ''),
    task: String(row.task ?? ''),
    title: String(row.title ?? ''),
    status: row.status,
    currentStep: Number.isFinite(current) && current >= 0 ? current : 0,
    stepsTotal: steps,
    rehearsalOk: rehearsal ? Boolean(rehearsal.ok) : null,
    rehearsalDurationS: rehearsal && Number.isFinite(Number(rehearsal.durationS)) ? Number(rehearsal.durationS) : null,
    rehearsalIssues: rehearsal && Array.isArray(rehearsal.issues) ? rehearsal.issues.slice(0, 5).map(String) : [],
    proposedBy: proposal && typeof proposal.proposedBy === 'string' ? proposal.proposedBy : null,
    failure: row.failure ?? null,
    createdAt: isoTime(row.created_at),
    updatedAt: isoTime(row.updated_at),
  };
}

/**
 * @description Deterministically sort owner-scoped task rows by the validated sort key.
 * @param rows - Task rows.
 * @param sort - Validated sort key.
 * @returns New sorted array.
 */
export function sortTaskRows(rows: readonly TaskRow[], sort: TaskSortKey = 'updated_desc'): TaskRow[] {
  const copy = [...rows];
  const byUpdatedDesc = (a: TaskRow, b: TaskRow): number =>
    isoTime(b.updated_at).localeCompare(isoTime(a.updated_at))
    || String(a.title || a.task || '').localeCompare(String(b.title || b.task || ''))
    || String(a.task_id || '').localeCompare(String(b.task_id || ''));
  if (sort === 'updated_asc') return copy.sort((a, b) => -byUpdatedDesc(a, b));
  if (sort === 'title_asc') {
    return copy.sort((a, b) =>
      String(a.title || a.task || '').localeCompare(String(b.title || b.task || ''), undefined, { sensitivity: 'base' })
      || byUpdatedDesc(a, b),
    );
  }
  if (sort === 'steps_desc') {
    const stepsOf = (r: TaskRow) => (r.plan && Array.isArray(r.plan.steps) ? r.plan.steps.length : 0);
    return copy.sort((a, b) => (stepsOf(b) - stepsOf(a)) || byUpdatedDesc(a, b));
  }
  return copy.sort(byUpdatedDesc);
}

/**
 * @description Filter and sort task rows by validated status, search substring, and sort order.
 * @param rows - Owner-scoped task rows.
 * @param filter - Validated export filter.
 * @returns Matching sorted rows.
 */
export function filterTaskRows(rows: readonly TaskRow[], filter: TaskExportFilter): TaskRow[] {
  const needle = filter.q.toLowerCase();
  const matched = rows.filter((row) => {
    if (filter.status !== 'all' && row.status !== filter.status) return false;
    if (!needle) return true;
    const hay = `${row.task_id} ${row.task} ${row.title} ${row.status} ${row.failure ?? ''}`.toLowerCase();
    return hay.includes(needle);
  });
  return sortTaskRows(matched, filter.sort);
}

/**
 * @description Build aggregate status and rehearsal summary counts over saved tasks.
 * @param allRows - All owner tasks fetched.
 * @param filteredRows - Filtered subset matching the active filter.
 * @returns Aggregate counts.
 */
export function computeTaskCounts(allRows: readonly TaskRow[], filteredRows: readonly TaskRow[]): TaskExportSummaryCounts {
  const byStatus: Record<TaskStatus, number> = { draft: 0, executing: 0, done: 0, failed: 0, aborted: 0 };
  let rehearsalPassed = 0;
  let rehearsalRefused = 0;
  for (const row of allRows) {
    if (Object.prototype.hasOwnProperty.call(byStatus, row.status)) byStatus[row.status] += 1;
    if (row.rehearsal && typeof row.rehearsal === 'object') {
      if (row.rehearsal.ok) rehearsalPassed += 1;
      else rehearsalRefused += 1;
    }
  }
  return { total: allRows.length, filtered: filteredRows.length, byStatus, rehearsalPassed, rehearsalRefused };
}

/**
 * @description Serialize projected task records into RFC 4180 CSV with CRLF line endings.
 * @param records - Projected owner-free task records.
 * @returns CSV document text.
 */
export function tasksToCsv(records: readonly ProjectedTaskRecord[]): string {
  const lines: string[] = [CSV_HEADERS.join(',')];
  for (const r of records) {
    lines.push([
      r.taskId, r.task, r.title, r.status, r.currentStep, r.stepsTotal,
      r.rehearsalOk === null ? '' : r.rehearsalOk ? 'true' : 'false',
      r.rehearsalDurationS === null ? '' : r.rehearsalDurationS,
      r.proposedBy ?? '', r.failure ?? '', r.createdAt, r.updatedAt,
    ].map(csvCell).join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

/**
 * @description Build the owner-free JSON export envelope for saved tasks.
 * @param allRows - All owner rows.
 * @param filteredRows - Rows matching filter.
 * @param filter - Applied filter.
 * @param exportedAt - Export timestamp ISO string.
 * @returns JSON export document.
 */
export function buildTasksJsonExport(
  allRows: readonly TaskRow[],
  filteredRows: readonly TaskRow[],
  filter: TaskExportFilter,
  exportedAt = new Date().toISOString(),
): Record<string, unknown> {
  return {
    schemaVersion: 1,
    app: 'embodied',
    simulated: true,
    exportedAt,
    filter,
    summary: computeTaskCounts(allRows, filteredRows),
    tasks: filteredRows.map(projectTaskRecord),
  };
}

function setPrivateNoSniff(res: Response, attachment?: string): void {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (attachment) res.setHeader('Content-Disposition', `attachment; filename="${attachment}"`);
}

async function loadFiltered(
  deps: TaskExportDeps,
  req: Request,
  res: Response,
): Promise<{ allRows: TaskRow[]; filteredRows: TaskRow[]; filter: TaskExportFilter } | null> {
  const sub = deps.withSub(req, res);
  if (!sub) return null;
  const parsed = parseTaskExportQuery(req.query as Record<string, unknown> | undefined);
  if ('error' in parsed) { res.status(400).json(parsed); return null; }
  const outcomes = deps.pendingOutcomes(sub);
  const raw = await listTasks(deps.pool, sub, EXPORT_LIMIT);
  const allRows = raw.map((row) => deps.withOutcome(row, outcomes));
  return { allRows, filteredRows: filterTaskRows(allRows, parsed), filter: parsed };
}

function sendBodyOrHead(req: Request, res: Response, mime: string, body: string, forceHead: boolean): void {
  res.setHeader('Content-Length', String(Buffer.byteLength(body, 'utf8')));
  res.type(mime);
  if (forceHead || String(req.method || 'GET').toUpperCase() === 'HEAD') {
    if (typeof res.end === 'function') res.status(200).end();
    else res.status(200).send('');
    return;
  }
  res.send(body);
}

async function handleTaskSummary(deps: TaskExportDeps, req: Request, res: Response, forceHead: boolean): Promise<void> {
  try {
    setPrivateNoSniff(res);
    const data = await loadFiltered(deps, req, res);
    if (!data) return;
    const payload = {
      app: 'embodied',
      simulated: true,
      filter: data.filter,
      summary: computeTaskCounts(data.allRows, data.filteredRows),
      tasks: data.filteredRows.map(projectTaskRecord),
    };
    if (forceHead || String(req.method || 'GET').toUpperCase() === 'HEAD') {
      sendBodyOrHead(req, res, 'application/json; charset=utf-8', JSON.stringify(payload), true);
      return;
    }
    res.json(payload);
  } catch (error) {
    deps.logger.error({ err: error }, 'Task summary failed');
    res.status(500).json({ error: 'task_store_failed' });
  }
}

async function handleTaskCsv(deps: TaskExportDeps, req: Request, res: Response, forceHead: boolean): Promise<void> {
  try {
    setPrivateNoSniff(res);
    const data = await loadFiltered(deps, req, res);
    if (!data) return;
    setPrivateNoSniff(res, 'embodied-tasks.csv');
    sendBodyOrHead(req, res, 'text/csv; charset=utf-8', tasksToCsv(data.filteredRows.map(projectTaskRecord)), forceHead);
  } catch (error) {
    deps.logger.error({ err: error }, 'Task CSV export failed');
    res.status(500).json({ error: 'task_store_failed' });
  }
}

async function handleTaskJson(deps: TaskExportDeps, req: Request, res: Response, forceHead: boolean): Promise<void> {
  try {
    setPrivateNoSniff(res);
    const data = await loadFiltered(deps, req, res);
    if (!data) return;
    setPrivateNoSniff(res, 'embodied-tasks.json');
    const payload = buildTasksJsonExport(data.allRows, data.filteredRows, data.filter);
    sendBodyOrHead(req, res, 'application/json; charset=utf-8', `${JSON.stringify(payload, null, 2)}\n`, forceHead);
  } catch (error) {
    deps.logger.error({ err: error }, 'Task JSON export failed');
    res.status(500).json({ error: 'task_store_failed' });
  }
}

/**
 * @description Register owner-scoped saved-task summary and CSV/JSON GET/HEAD export routes.
 * Must be registered BEFORE `GET /tasks/:id` so Express matches static paths first.
 * @param router - Embodied Express router.
 * @param deps - Pool, auth, pending-outcome overlay, and logger dependencies.
 * @returns void
 */
export function registerEmbodiedTaskExportRoutes(router: Router, deps: TaskExportDeps): void {
  const bind = (route: string, fn: (d: TaskExportDeps, req: Request, res: Response, h: boolean) => Promise<void>): void => {
    router.get(route, (req: Request, res: Response) => fn(deps, req, res, false));
    if (typeof router.head === 'function') router.head(route, (req: Request, res: Response) => fn(deps, req, res, true));
  };
  bind('/tasks/summary', handleTaskSummary);
  bind('/tasks/export.csv', handleTaskCsv);
  bind('/tasks/export.json', handleTaskJson);
}
