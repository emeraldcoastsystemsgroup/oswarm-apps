'use strict';

const VALID_TASK_STATUSES = ['all', 'dialing', 'active', 'transferring', 'completed', 'failed', 'cancelled', 'uncertain'];
const VALID_STATUS_SET = new Set(VALID_TASK_STATUSES);
const ALLOWED_FILTER_KEYS = new Set(['status', 'q']);
const OVERRIDE_HEADERS = ['x-oshal-tenant-id', 'x-tenant-id', 'x-oshal-owner', 'x-oshal-principal-id'];
const FORMULA_PREFIX = /^[\t\r ]*[=+\-@]|^[\t\r]/;
const OWNER_RUNS_SQL = 'SELECT id,status,outcome,created_at FROM calling_runs WHERE owner_sub=$1 AND owner_issuer=$2 ORDER BY created_at DESC LIMIT 200';

/** Validate status and keyword query filters for owner call reports. */
function parseTaskFilters(query) {
  const rawStatus = query && query.status !== undefined && query.status !== null && query.status !== ''
    ? String(query.status).trim().toLowerCase()
    : 'all';
  if (!VALID_STATUS_SET.has(rawStatus)) {
    return { ok: false, error: `Invalid status filter. Allowed values: ${VALID_TASK_STATUSES.join(', ')}.` };
  }
  const q = typeof query?.q === 'string' ? query.q.trim().slice(0, 120) : '';
  return { ok: true, filters: { status: rawStatus, q } };
}

/** Filter saved call run rows by status and case-insensitive keyword search. */
function filterCallRuns(runs, filters) {
  const needle = filters.q.toLowerCase();
  return (Array.isArray(runs) ? runs : []).filter((run) => {
    const status = String(run?.status || '').toLowerCase();
    if (filters.status !== 'all' && status !== filters.status) return false;
    if (!needle) return true;
    const hay = [run.id, run.status, run.outcome || '', run.created_at || ''].join(' ').toLowerCase();
    return hay.includes(needle);
  });
}

/** Compute per-status counts and recency metadata across owner call runs. */
function summarizeCallRuns(allRuns, filteredRuns) {
  const byStatus = {};
  for (const s of VALID_TASK_STATUSES) if (s !== 'all') byStatus[s] = 0;
  let lastCreatedAt = null;
  for (const run of Array.isArray(allRuns) ? allRuns : []) {
    const st = String(run?.status || '').toLowerCase();
    if (Object.prototype.hasOwnProperty.call(byStatus, st)) byStatus[st] += 1;
    if (!lastCreatedAt && run?.created_at) lastCreatedAt = String(run.created_at);
  }
  return {
    total: (allRuns || []).length,
    matched: (filteredRuns || []).length,
    byStatus,
    lastCreatedAt,
  };
}

/** RFC-4180 CSV cell encoder neutralizing spreadsheet formula prefixes. */
function csvCell(value) {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = FORMULA_PREFIX.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Serialize filtered call run rows to formula-safe RFC-4180 CSV. */
function callRunsToCsv(runs) {
  const header = ['Run ID', 'Status', 'Outcome', 'Started At'].join(',');
  const lines = (Array.isArray(runs) ? runs : []).map((run) => [
    csvCell(run.id),
    csvCell(run.status),
    csvCell(run.outcome || ''),
    csvCell(run.created_at || ''),
  ].join(','));
  return [header, ...lines].join('\r\n') + '\r\n';
}

/** Reject client-supplied caller identity override headers on read-only export routes. */
function hasOverrideHeader(req) {
  const headers = (req && req.headers) || {};
  return OVERRIDE_HEADERS.some((k) => headers[k] !== undefined && String(headers[k]).trim() !== '');
}

/** Validate status and q strictly, rejecting unexpected query parameters. */
function parseStrictTaskFilters(query) {
  for (const key of Object.keys(query || {})) {
    if (!ALLOWED_FILTER_KEYS.has(key)) {
      return { ok: false, error: `Unsupported query parameter: ${key}.` };
    }
  }
  return parseTaskFilters(query);
}

/** Redact bearer tokens, Twilio SIDs, and international phone numbers from exported text. */
function scrubCallingText(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted]')
    .replace(/\b(?:AC|SK)[0-9a-fA-F]{32}\b/g, '[redacted-sid]')
    .replace(/\+\d{7,15}\b/g, '[redacted-phone]');
}

/** Build a strictly allowlisted, credential-free JSON export of owner call reports. */
function buildCallReportsJsonExport(allRuns, filteredRuns, filters, exportedAt) {
  return {
    exportedAt: exportedAt || new Date().toISOString(),
    filters,
    summary: summarizeCallRuns(allRuns, filteredRuns),
    tasks: (Array.isArray(filteredRuns) ? filteredRuns : []).map((run) => ({
      id: String(run?.id || ''),
      status: String(run?.status || ''),
      outcome: run?.outcome ? scrubCallingText(run.outcome) : null,
      createdAt: run?.created_at ? String(run.created_at) : null,
    })),
  };
}

/** Mount read-only GET /reports/summary, /reports/export.csv, and /reports/export.json on /api/calling-assistant. */
function registerCallReportExportRoutes(router, { ctx, actor, handle }) {
  router.get('/reports/summary', handle(async (req, res) => {
    const a = actor(ctx);
    const parsed = parseTaskFilters(req.query);
    if (!parsed.ok) { res.status(400).json({ error: 'invalid_task_filter', message: parsed.error }); return; }
    const allRuns = (await ctx.pool.query(OWNER_RUNS_SQL, [a.sub, a.issuer])).rows;
    const tasks = filterCallRuns(allRuns, parsed.filters);
    res.json({ tasks, summary: summarizeCallRuns(allRuns, tasks), filters: parsed.filters });
  }));

  router.get('/reports/export.csv', handle(async (req, res) => {
    const a = actor(ctx);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const parsed = parseTaskFilters(req.query);
    if (!parsed.ok) { res.status(400).json({ error: 'invalid_task_filter', message: parsed.error }); return; }
    const allRuns = (await ctx.pool.query(OWNER_RUNS_SQL, [a.sub, a.issuer])).rows;
    const tasks = filterCallRuns(allRuns, parsed.filters);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="calling-reports.csv"');
    res.status(200).send(callRunsToCsv(tasks));
  }));

  router.get('/reports/export.json', handle(async (req, res) => {
    const a = actor(ctx);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (hasOverrideHeader(req)) { res.status(400).json({ error: 'caller_override_refused' }); return; }
    const parsed = parseStrictTaskFilters(req.query);
    if (!parsed.ok) { res.status(400).json({ error: 'invalid_task_filter', message: parsed.error }); return; }
    const allRuns = (await ctx.pool.query(OWNER_RUNS_SQL, [a.sub, a.issuer])).rows;
    const tasks = filterCallRuns(allRuns, parsed.filters);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="calling-reports.json"');
    res.status(200).send(`${JSON.stringify(buildCallReportsJsonExport(allRuns, tasks, parsed.filters), null, 2)}\n`);
  }));
}

module.exports = {
  VALID_TASK_STATUSES,
  parseTaskFilters,
  parseStrictTaskFilters,
  filterCallRuns,
  summarizeCallRuns,
  scrubCallingText,
  buildCallReportsJsonExport,
  csvCell,
  callRunsToCsv,
  registerCallReportExportRoutes,
};
