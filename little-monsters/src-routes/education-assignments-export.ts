export const VALID_ASSIGNMENT_STATUSES = [
  'active', 'pending', 'in_progress', 'submitted', 'completed', 'overdue', 'archived',
] as const;

export const VALID_ASSIGNMENT_TYPES = [
  'homework', 'quiz', 'exam', 'project', 'reading', 'lab', 'reminder',
] as const;

type Request = import('express').Request;
type Response = import('express').Response;

export type AssignmentStatus = (typeof VALID_ASSIGNMENT_STATUSES)[number];
export type AssignmentType = (typeof VALID_ASSIGNMENT_TYPES)[number];

export interface AssignmentExportFilters {
  classId: string;
  status: AssignmentStatus | '';
  type: AssignmentType | '';
  q: string;
}

export interface AssignmentRow {
  assignment_id?: unknown;
  class_id?: unknown;
  class_name?: unknown;
  title?: unknown;
  description?: unknown;
  assignment_type?: unknown;
  due_date?: unknown;
  source_lecture_date?: unknown;
  status?: unknown;
  created_at?: unknown;
}

export interface AssignmentsSummary {
  total: number;
  overdueCount: number;
  dueSoonCount: number;
  completedCount: number;
  classCount: number;
  byStatus: Record<AssignmentStatus | 'other', number>;
  byType: Record<AssignmentType | 'other', number>;
}

export interface AssignmentsExportDeps {
  listActorAssignments: (req: Request, classId: string) => Promise<AssignmentRow[]>;
  sendAccessError: (res: Response, err: unknown) => boolean;
  errorMessage: (err: unknown) => string;
  logger: { error: (meta: Record<string, unknown>, msg: string) => void };
}

const CSV_COLUMNS = [
  'assignment_id', 'class_name', 'title', 'assignment_type',
  'status', 'due_date', 'source_lecture_date', 'created_at',
] as const;

/** Validate query filters for Little Monsters assignment summary and CSV export. */
export function parseAssignmentExportFilters(
  query: Record<string, unknown>,
): { ok: true; filters: AssignmentExportFilters } | { ok: false; error: string } {
  const classId = String(query.classId ?? '').trim();
  const statusRaw = String(query.status ?? '').trim().toLowerCase();
  if (statusRaw && !(VALID_ASSIGNMENT_STATUSES as readonly string[]).includes(statusRaw)) {
    return { ok: false, error: 'invalid_status' };
  }
  const typeRaw = String(query.type ?? '').trim().toLowerCase();
  if (typeRaw && !(VALID_ASSIGNMENT_TYPES as readonly string[]).includes(typeRaw)) {
    return { ok: false, error: 'invalid_type' };
  }
  const q = String(query.q ?? '').trim().slice(0, 120);
  return {
    ok: true,
    filters: {
      classId,
      status: statusRaw as AssignmentStatus | '',
      type: typeRaw as AssignmentType | '',
      q,
    },
  };
}

/** Filter accessible assignment rows by status, assignment_type, and keyword search. */
export function filterEducationAssignments(
  rows: AssignmentRow[],
  filters: AssignmentExportFilters,
): AssignmentRow[] {
  const needle = filters.q.toLowerCase();
  return rows.filter((row) => {
    const st = String(row.status ?? '').trim().toLowerCase();
    const tp = String(row.assignment_type ?? '').trim().toLowerCase();
    if (filters.classId && String(row.class_id ?? '') !== filters.classId) return false;
    if (filters.status && st !== filters.status) return false;
    if (filters.type && tp !== filters.type) return false;
    if (!needle) return true;
    const hay = `${row.title ?? ''} ${row.class_name ?? ''} ${row.description ?? ''} ${tp} ${st}`.toLowerCase();
    return hay.includes(needle);
  });
}

function parseDueMs(raw: unknown): number | null {
  if (!raw) return null;
  const s = raw instanceof Date ? raw.toISOString() : String(raw);
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? ms : null;
}

/** Summarize counts of overdue, due-within-7-days, completed, class diversity, status, and type. */
export function summarizeEducationAssignments(
  rows: AssignmentRow[],
  nowMs: number = Date.now(),
): AssignmentsSummary {
  const byStatus: Record<AssignmentStatus | 'other', number> = {
    active: 0, pending: 0, in_progress: 0, submitted: 0, completed: 0, overdue: 0, archived: 0, other: 0,
  };
  const byType: Record<AssignmentType | 'other', number> = {
    homework: 0, quiz: 0, exam: 0, project: 0, reading: 0, lab: 0, reminder: 0, other: 0,
  };
  const classes = new Set<string>();
  const sevenDaysMs = 7 * 24 * 3600 * 1000;
  let overdueCount = 0;
  let dueSoonCount = 0;
  let completedCount = 0;

  for (const row of rows) {
    const st = String(row.status ?? '').trim().toLowerCase();
    if (st in byStatus && st !== 'other') byStatus[st as AssignmentStatus] += 1;
    else byStatus.other += 1;
    const tp = String(row.assignment_type ?? '').trim().toLowerCase();
    if (tp in byType && tp !== 'other') byType[tp as AssignmentType] += 1;
    else byType.other += 1;
    if (row.class_id) classes.add(String(row.class_id));
    const isDone = st === 'completed' || st === 'submitted' || st === 'archived';
    if (isDone) completedCount += 1;
    const dueMs = parseDueMs(row.due_date);
    if (!isDone && dueMs !== null) {
      if (dueMs < nowMs) overdueCount += 1;
      else if (dueMs <= nowMs + sevenDaysMs) dueSoonCount += 1;
    }
  }

  return { total: rows.length, overdueCount, dueSoonCount, completedCount, classCount: classes.size, byStatus, byType };
}

/** Format one RFC-4180 CSV cell and neutralize spreadsheet formula prefixes. */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (/^[\s]*[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function isoValue(raw: unknown): string {
  if (raw instanceof Date) return raw.toISOString();
  return raw == null ? '' : String(raw);
}

function rowToCsvLine(row: AssignmentRow): string {
  const values: Record<(typeof CSV_COLUMNS)[number], unknown> = {
    assignment_id: row.assignment_id ?? '',
    class_name: row.class_name ?? '',
    title: row.title ?? '',
    assignment_type: row.assignment_type ?? '',
    status: row.status ?? '',
    due_date: isoValue(row.due_date),
    source_lecture_date: isoValue(row.source_lecture_date),
    created_at: isoValue(row.created_at),
  };
  return CSV_COLUMNS.map((col) => csvCell(values[col])).join(',');
}

/** Serialize accessible Little Monsters assignments to RFC-4180 CRLF CSV. */
export function educationAssignmentsToCsv(rows: AssignmentRow[]): string {
  const header = CSV_COLUMNS.join(',');
  return `${[header, ...rows.map(rowToCsvLine)].join('\r\n')}\r\n`;
}

async function loadFilteredAssignments(
  req: Request,
  res: Response,
  deps: AssignmentsExportDeps,
): Promise<{ filters: AssignmentExportFilters; rows: AssignmentRow[] } | null> {
  const parsed = parseAssignmentExportFilters(req.query as Record<string, unknown>);
  if (!parsed.ok) { res.status(400).json({ error: parsed.error }); return null; }
  const rows = await deps.listActorAssignments(req, parsed.filters.classId);
  return { filters: parsed.filters, rows: filterEducationAssignments(rows, parsed.filters) };
}

function sendCsvResponse(res: Response, rows: AssignmentRow[]): void {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="little-monsters-assignments.csv"');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(educationAssignmentsToCsv(rows));
}

/** Handle GET/HEAD /assignments?view=summary and ?format=csv on the existing assignments route. */
export async function handleAssignmentsExportView(
  req: Request,
  res: Response,
  deps: AssignmentsExportDeps,
): Promise<boolean> {
  const format = String(req.query.format ?? '').trim().toLowerCase();
  const view = String(req.query.view ?? '').trim().toLowerCase();
  if (format && format !== 'csv' && format !== 'json') {
    res.status(400).json({ error: 'invalid_format' });
    return true;
  }
  if (view && view !== 'summary') {
    res.status(400).json({ error: 'invalid_view' });
    return true;
  }
  if (format !== 'csv' && view !== 'summary') return false;
  try {
    const loaded = await loadFilteredAssignments(req, res, deps);
    if (!loaded) return true;
    if (format === 'csv') {
      sendCsvResponse(res, loaded.rows);
      return true;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({ filters: loaded.filters, summary: summarizeEducationAssignments(loaded.rows), assignments: loaded.rows });
    return true;
  } catch (err) {
    if (deps.sendAccessError(res, err)) return true;
    deps.logger.error({ err }, format === 'csv' ? 'Failed to export assignments CSV' : 'Failed to summarize assignments');
    res.status(500).json({ error: deps.errorMessage(err) });
    return true;
  }
}
