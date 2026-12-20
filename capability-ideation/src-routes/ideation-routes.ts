import { Router, type Request, type Response } from 'express';
import type { AppContext } from '@/app/composition/app-context';

export const OVERRIDE_HEADERS: readonly string[] = [
  'x-oshal-owner', 'x-owner', 'x-owner-sub', 'x-user-sub', 'x-caller-sub', 'x-actor-sub',
  'x-forwarded-user', 'x-impersonate-user', 'x-tenant-owner', 'x-user-id', 'x-remote-user', 'x-auth-user',
];

const STATUS_FILTERS = ['all', 'running', 'review', 'completed'] as const;
const FORMULA_PREFIX = /^[\u0000-\u0020\u00a0\u200b-\u200d\ufeff]*[=+\-@]|^[\t\r]/;
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
const BEARER_SECRET_RE = /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi;
const KV_SECRET_RE = /\b(api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|secret|password|authorization)\s*([:=])\s*([^\s,;]+)/gi;

type StatusFilter = (typeof STATUS_FILTERS)[number];

export interface RunFilter {
  status: StatusFilter;
  q: string;
}

export interface IdeationRunRow {
  workflowName: string;
  status: string;
  startedAt: string;
  latestStep: string;
  excerpt: string;
}

export function scrubIdeationText(value: unknown): string {
  return String(value ?? '')
    .replace(BEARER_SECRET_RE, 'Bearer [redacted]')
    .replace(KV_SECRET_RE, '$1$2[redacted]');
}

export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const raw = scrubIdeationText(value);
  const formulaRisk = FORMULA_PREFIX.test(raw);
  let text = raw.replace(CONTROL, '').replace(/\r\n|\r|\n/g, ' ');
  if (formulaRisk || FORMULA_PREFIX.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function runsToCsv(runs: IdeationRunRow[]): string {
  const headers = ['Workflow', 'Status', 'Started At', 'Latest Step', 'Redacted Output Excerpt'];
  const rows = runs.map((r) => [r.workflowName, r.status, r.startedAt, r.latestStep, r.excerpt]);
  return [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

function mdCell(value: unknown): string {
  return scrubIdeationText(value).replace(CONTROL, '').replace(/\r?\n+/g, ' ').replace(/\|/g, '\\|').trim();
}

export function runsToMarkdown(runs: IdeationRunRow[], filter: RunFilter): string {
  const lines = [
    '# Capability Ideation Discovery Runs Brief',
    '',
    `- **Filter:** status=${mdCell(filter.status)}${filter.q ? `, query=${mdCell(filter.q)}` : ''}`,
    `- **Matching Runs:** ${runs.length}`,
    '',
    '| Workflow | Status | Started At | Latest Step | Excerpt |',
    '| --- | --- | --- | --- | --- |',
    ...(runs.length
      ? runs.map((r) => `| ${mdCell(r.workflowName)} | ${mdCell(r.status)} | ${mdCell(r.startedAt || '-')} | ${mdCell(r.latestStep || '-')} | ${mdCell(r.excerpt || '-')} |`)
      : ['| _none_ | - | - | - | No discovery runs match the active filter |']),
    '',
  ];
  return lines.join('\n');
}

function filterError(message: string): Error & { status?: number; code?: string } {
  const err = new Error(message) as Error & { status?: number; code?: string };
  err.status = 400;
  err.code = 'invalid_filter';
  return err;
}

export function parseRunFilter(query: unknown): RunFilter {
  const raw = query && typeof query === 'object' ? (query as Record<string, unknown>) : {};
  for (const [key, val] of Object.entries(raw)) {
    if (key !== 'status' && key !== 'q') throw filterError(`Unsupported filter parameter: ${key}.`);
    if (Array.isArray(val) || (val !== null && val !== undefined && typeof val === 'object')) {
      throw filterError(`Filter parameter ${key} must be a single scalar string.`);
    }
  }
  const st = raw.status === undefined || raw.status === '' ? 'all' : String(raw.status).trim().toLowerCase();
  if (!(STATUS_FILTERS as readonly string[]).includes(st)) {
    throw filterError('Status filter must be all, running, review, or completed.');
  }
  const q = raw.q === undefined ? '' : String(raw.q).replace(CONTROL, '').trim();
  if (q.length > 80) throw filterError('Search query must be 80 characters or fewer.');
  return { status: st as StatusFilter, q };
}

export function filterRuns(runs: IdeationRunRow[], filter: RunFilter): IdeationRunRow[] {
  const needle = filter.q.toLowerCase();
  return runs.filter((r) => {
    const s = String(r.status || '').toLowerCase();
    if (filter.status === 'running' && s !== 'running') return false;
    if (filter.status === 'completed' && s !== 'completed') return false;
    if (filter.status === 'review' && !['suspended', 'escalated', 'error'].includes(s)) return false;
    if (!needle) return true;
    return [r.workflowName, r.status, r.latestStep, r.excerpt].join(' ').toLowerCase().includes(needle);
  });
}

function callerSub(req: Request): string | null {
  const oidc = (req as { oidc?: { isAuthenticated?: () => boolean; user?: { sub?: string; oid?: string } } }).oidc;
  if (oidc?.isAuthenticated?.() !== true) return null;
  const sub = oidc.user?.sub || oidc.user?.oid;
  return typeof sub === 'string' && sub.trim() ? sub.trim() : null;
}

function hasOverrideHeader(req: Request): string | null {
  const headers = req && typeof req.headers === 'object' && req.headers ? req.headers : {};
  for (const [k, v] of Object.entries(headers)) {
    const lower = k.toLowerCase();
    if (!OVERRIDE_HEADERS.includes(lower)) continue;
    const text = Array.isArray(v) ? v.join('') : String(v ?? '');
    if (text.trim().length > 0) return lower;
  }
  return null;
}

function guardRead(req: Request, res: Response): string | null {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const override = hasOverrideHeader(req);
  if (override) {
    res.status(403).json({ error: 'caller_override_refused', detail: `caller identity header ${override} is not accepted` });
    return null;
  }
  const sub = callerSub(req);
  if (!sub) {
    res.status(401).json({ error: 'unauthorized' });
    return null;
  }
  return sub;
}

async function readOwnerRuns(ctx: AppContext, sub: string, now: Date) {
  const pool = (ctx as { pool?: { query?: (q: unknown) => Promise<{ rows?: Array<Record<string, unknown>> }> } }).pool;
  if (!pool || typeof pool.query !== 'function') {
    return { ledgerStatus: 'unavailable' as const, counts: { running: 0, review: 0, completed: 0 }, runs: [] as IdeationRunRow[] };
  }
  const queries = [
    "SELECT count(*) FILTER(WHERE status='running')::int AS running, count(*) FILTER(WHERE status IN ('suspended','escalated','error'))::int AS review, count(*) FILTER(WHERE status='completed' AND finished_at>$2::timestamptz-interval '120 hours' AND finished_at<=$2)::int AS completed FROM workflow_runs WHERE owner_sub = $1 AND ticket_type='capability-ideation' AND started_at<=$2",
    "SELECT r.workflow_name, r.status, r.started_at, s.node_title, left(s.output_summary::text, 1200) AS excerpt FROM workflow_runs r LEFT JOIN LATERAL (SELECT node_title, output_summary FROM workflow_run_steps s WHERE s.run_id=r.run_id AND s.owner_sub = $1 AND s.created_at<=$2 ORDER BY s.seq DESC LIMIT 1) s ON true WHERE r.owner_sub = $1 AND r.ticket_type='capability-ideation' AND r.started_at<=$2 ORDER BY r.started_at DESC, r.run_id LIMIT 50",
  ];
  const results = await Promise.allSettled(queries.map((text) => pool.query!({ text, values: [sub, now], query_timeout: 1800 })));
  const ok0 = results[0].status === 'fulfilled', ok1 = results[1].status === 'fulfilled';
  const cRow = ok0 ? results[0].value?.rows?.[0] : null;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : 0);
  const runs: IdeationRunRow[] = ok1
    ? (results[1].value?.rows || []).map((v) => ({
        workflowName: scrubIdeationText(v.workflow_name || 'Capability Ideation').replace(CONTROL, '').trim().slice(0, 120),
        status: String(v.status || 'unknown').replace(CONTROL, '').trim().slice(0, 40),
        startedAt: v.started_at ? new Date(String(v.started_at)).toISOString() : '',
        latestStep: v.node_title ? scrubIdeationText(v.node_title).replace(CONTROL, '').trim().slice(0, 120) : 'No step saved',
        excerpt: v.excerpt ? scrubIdeationText(v.excerpt).replace(CONTROL, '').trim().slice(0, 600) : '',
      }))
    : [];
  const ledgerStatus = ok0 && ok1 ? ('ok' as const) : ok0 || ok1 ? ('partial' as const) : ('unavailable' as const);
  return { ledgerStatus, counts: { running: num(cRow?.running), review: num(cRow?.review), completed: num(cRow?.completed) }, runs };
}

function sendSummaryResponse(ctx: AppContext, headOnly: boolean) {
  return async (req: Request, res: Response) => {
    const sub = guardRead(req, res);
    if (!sub) return;
    let filter: RunFilter;
    try { filter = parseRunFilter(req.query); }
    catch (err) { res.status(400).json({ error: (err as { code?: string }).code || 'invalid_filter', message: (err as Error).message }); return; }
    const now = new Date();
    const data = await readOwnerRuns(ctx, sub, now);
    const filtered = filterRuns(data.runs, filter);
    const payload = {
      schema: 'capability-ideation-summary.v1',
      asOf: now.toISOString(),
      ledgerStatus: data.ledgerStatus,
      metrics: [
        { id: 'running', label: 'Discovery runs active', value: String(data.counts.running) },
        { id: 'review', label: 'Runs needing review', value: String(data.counts.review) },
        { id: 'completed', label: 'Runs completed / 5d', value: String(data.counts.completed) },
      ],
      totalRuns: data.runs.length,
      runs: filtered,
    };
    const json = JSON.stringify(payload);
    const code = data.ledgerStatus === 'unavailable' ? 503 : 200;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Length', String(Buffer.byteLength(json, 'utf8')));
    if (headOnly || req.method === 'HEAD') { res.status(code).end(); return; }
    res.status(code).send(json);
  };
}

function sendExportResponse(ctx: AppContext, format: 'csv' | 'json' | 'md', headOnly: boolean) {
  return async (req: Request, res: Response) => {
    const sub = guardRead(req, res);
    if (!sub) return;
    let filter: RunFilter;
    try { filter = parseRunFilter(req.query); }
    catch (err) { res.status(400).json({ error: (err as { code?: string }).code || 'invalid_filter', message: (err as Error).message }); return; }
    const now = new Date();
    const data = await readOwnerRuns(ctx, sub, now);
    if (data.ledgerStatus === 'unavailable') {
      res.status(503).json({ error: 'summary_unavailable', message: 'Saved discovery runs are unavailable right now.' });
      return;
    }
    const filtered = filterRuns(data.runs, filter);
    const body = format === 'csv'
      ? runsToCsv(filtered)
      : format === 'md'
        ? runsToMarkdown(filtered, filter)
        : `${JSON.stringify({ schema: 'capability-ideation-runs.v1', generatedAt: now.toISOString(), filter, counts: data.counts, runs: filtered }, null, 2)}\n`;
    const filename = `capability-ideation-runs.${format}`;
    const mime = format === 'csv' ? 'text/csv; charset=utf-8' : format === 'md' ? 'text/markdown; charset=utf-8' : 'application/json; charset=utf-8';
    res.setHeader('Content-Type', mime);
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', String(Buffer.byteLength(body, 'utf8')));
    if (headOnly || req.method === 'HEAD') { res.status(200).end(); return; }
    res.status(200).send(body);
  };
}

export function createIdeationRoutes(ctx: AppContext): Router {
  const router = Router();
  router.get('/summary', sendSummaryResponse(ctx, false));
  if (typeof router.head === 'function') router.head('/summary', sendSummaryResponse(ctx, true));
  router.get('/runs/export.csv', sendExportResponse(ctx, 'csv', false));
  router.head('/runs/export.csv', sendExportResponse(ctx, 'csv', true));
  router.get('/runs/export.json', sendExportResponse(ctx, 'json', false));
  router.head('/runs/export.json', sendExportResponse(ctx, 'json', true));
  router.get('/runs/export.md', sendExportResponse(ctx, 'md', false));
  router.head('/runs/export.md', sendExportResponse(ctx, 'md', true));
  return router;
}
