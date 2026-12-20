"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MAX_TASK_SEARCH_LEN = exports.TASK_SORT_KEYS = exports.TASK_STATUS_FILTERS = void 0;
exports.csvCell = csvCell;
exports.parseTaskExportQuery = parseTaskExportQuery;
exports.projectTaskRecord = projectTaskRecord;
exports.sortTaskRows = sortTaskRows;
exports.filterTaskRows = filterTaskRows;
exports.computeTaskCounts = computeTaskCounts;
exports.tasksToCsv = tasksToCsv;
exports.buildTasksJsonExport = buildTasksJsonExport;
exports.registerEmbodiedTaskExportRoutes = registerEmbodiedTaskExportRoutes;
const task_store_1 = require("./task-store");
/** @description Allowlisted status query values for task summary and export routes. */
exports.TASK_STATUS_FILTERS = ['all', 'draft', 'executing', 'done', 'failed', 'aborted'];
/** @description Allowlisted sort query values for task summary and export routes. */
exports.TASK_SORT_KEYS = ['updated_desc', 'updated_asc', 'title_asc', 'steps_desc'];
/** @description Maximum search query length accepted by summary/export routes. */
exports.MAX_TASK_SEARCH_LEN = 100;
const EXPORT_LIMIT = 200;
const ALLOWED_TASK_QUERY_KEYS = new Set(['status', 'q', 'sort']);
const FORMULA_LEAD = /^[\s\u0000-\u001f]*[=+\-@\t\r]/;
const CSV_HEADERS = [
    'task_id', 'task', 'title', 'status', 'current_step', 'steps_total',
    'rehearsal_ok', 'rehearsal_duration_s', 'proposed_by', 'failure', 'created_at', 'updated_at',
];
/**
 * @description Format a single RFC 4180 CSV field while neutralizing spreadsheet formula prefixes.
 * @param value - Cell value.
 * @returns Escaped CSV field text.
 */
function csvCell(value) {
    const raw = value === null || value === undefined ? '' : String(value);
    const safe = FORMULA_LEAD.test(raw) ? `'${raw}` : raw;
    return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
/**
 * @description Parse and validate status, search, and sort filters fail-closed with strict key allowlist.
 * @param query - Express query object.
 * @returns Validated filter or structured 400 refusal.
 */
function parseTaskExportQuery(query) {
    for (const key of Object.keys(query || {})) {
        if (!ALLOWED_TASK_QUERY_KEYS.has(key)) {
            return { error: 'invalid_query', message: `unsupported query parameter "${key}"` };
        }
    }
    const rawStatus = query?.status;
    if (Array.isArray(rawStatus) || (rawStatus !== undefined && typeof rawStatus !== 'string')) {
        return { error: 'invalid_status', message: 'status must be a single string value', allowed: exports.TASK_STATUS_FILTERS };
    }
    const status = (rawStatus ?? 'all').trim().toLowerCase() || 'all';
    if (!exports.TASK_STATUS_FILTERS.includes(status)) {
        return { error: 'invalid_status', message: `unsupported status filter "${status}"`, allowed: exports.TASK_STATUS_FILTERS };
    }
    const rawQ = query?.q;
    if (Array.isArray(rawQ) || (rawQ !== undefined && typeof rawQ !== 'string')) {
        return { error: 'invalid_query', message: 'q must be a single string value' };
    }
    const q = (rawQ ?? '').trim();
    if (q.length > exports.MAX_TASK_SEARCH_LEN) {
        return { error: 'invalid_query', message: `q must be at most ${exports.MAX_TASK_SEARCH_LEN} characters` };
    }
    const rawSort = query?.sort;
    if (Array.isArray(rawSort) || (rawSort !== undefined && typeof rawSort !== 'string')) {
        return { error: 'invalid_sort', message: 'sort must be a single string value', allowed: exports.TASK_SORT_KEYS };
    }
    const sort = (rawSort ?? 'updated_desc').trim().toLowerCase() || 'updated_desc';
    if (!exports.TASK_SORT_KEYS.includes(sort)) {
        return { error: 'invalid_sort', message: `unsupported sort "${sort}"`, allowed: exports.TASK_SORT_KEYS };
    }
    return { status: status, q, sort: sort };
}
function isoTime(value) {
    if (value instanceof Date)
        return value.toISOString();
    return value === null || value === undefined ? '' : String(value);
}
/**
 * @description Project one stored task row into an owner-free export/summary record.
 * @param row - Stored task row (owner_sub is intentionally omitted).
 * @returns Owner-free projected record.
 */
function projectTaskRecord(row) {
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
function sortTaskRows(rows, sort = 'updated_desc') {
    const copy = [...rows];
    const byUpdatedDesc = (a, b) => isoTime(b.updated_at).localeCompare(isoTime(a.updated_at))
        || String(a.title || a.task || '').localeCompare(String(b.title || b.task || ''))
        || String(a.task_id || '').localeCompare(String(b.task_id || ''));
    if (sort === 'updated_asc')
        return copy.sort((a, b) => -byUpdatedDesc(a, b));
    if (sort === 'title_asc') {
        return copy.sort((a, b) => String(a.title || a.task || '').localeCompare(String(b.title || b.task || ''), undefined, { sensitivity: 'base' })
            || byUpdatedDesc(a, b));
    }
    if (sort === 'steps_desc') {
        const stepsOf = (r) => (r.plan && Array.isArray(r.plan.steps) ? r.plan.steps.length : 0);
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
function filterTaskRows(rows, filter) {
    const needle = filter.q.toLowerCase();
    const matched = rows.filter((row) => {
        if (filter.status !== 'all' && row.status !== filter.status)
            return false;
        if (!needle)
            return true;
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
function computeTaskCounts(allRows, filteredRows) {
    const byStatus = { draft: 0, executing: 0, done: 0, failed: 0, aborted: 0 };
    let rehearsalPassed = 0;
    let rehearsalRefused = 0;
    for (const row of allRows) {
        if (Object.prototype.hasOwnProperty.call(byStatus, row.status))
            byStatus[row.status] += 1;
        if (row.rehearsal && typeof row.rehearsal === 'object') {
            if (row.rehearsal.ok)
                rehearsalPassed += 1;
            else
                rehearsalRefused += 1;
        }
    }
    return { total: allRows.length, filtered: filteredRows.length, byStatus, rehearsalPassed, rehearsalRefused };
}
/**
 * @description Serialize projected task records into RFC 4180 CSV with CRLF line endings.
 * @param records - Projected owner-free task records.
 * @returns CSV document text.
 */
function tasksToCsv(records) {
    const lines = [CSV_HEADERS.join(',')];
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
function buildTasksJsonExport(allRows, filteredRows, filter, exportedAt = new Date().toISOString()) {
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
function setPrivateNoSniff(res, attachment) {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (attachment)
        res.setHeader('Content-Disposition', `attachment; filename="${attachment}"`);
}
async function loadFiltered(deps, req, res) {
    const sub = deps.withSub(req, res);
    if (!sub)
        return null;
    const parsed = parseTaskExportQuery(req.query);
    if ('error' in parsed) {
        res.status(400).json(parsed);
        return null;
    }
    const outcomes = deps.pendingOutcomes(sub);
    const raw = await (0, task_store_1.listTasks)(deps.pool, sub, EXPORT_LIMIT);
    const allRows = raw.map((row) => deps.withOutcome(row, outcomes));
    return { allRows, filteredRows: filterTaskRows(allRows, parsed), filter: parsed };
}
function sendBodyOrHead(req, res, mime, body, forceHead) {
    res.setHeader('Content-Length', String(Buffer.byteLength(body, 'utf8')));
    res.type(mime);
    if (forceHead || String(req.method || 'GET').toUpperCase() === 'HEAD') {
        if (typeof res.end === 'function')
            res.status(200).end();
        else
            res.status(200).send('');
        return;
    }
    res.send(body);
}
async function handleTaskSummary(deps, req, res, forceHead) {
    try {
        setPrivateNoSniff(res);
        const data = await loadFiltered(deps, req, res);
        if (!data)
            return;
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
    }
    catch (error) {
        deps.logger.error({ err: error }, 'Task summary failed');
        res.status(500).json({ error: 'task_store_failed' });
    }
}
async function handleTaskCsv(deps, req, res, forceHead) {
    try {
        setPrivateNoSniff(res);
        const data = await loadFiltered(deps, req, res);
        if (!data)
            return;
        setPrivateNoSniff(res, 'embodied-tasks.csv');
        sendBodyOrHead(req, res, 'text/csv; charset=utf-8', tasksToCsv(data.filteredRows.map(projectTaskRecord)), forceHead);
    }
    catch (error) {
        deps.logger.error({ err: error }, 'Task CSV export failed');
        res.status(500).json({ error: 'task_store_failed' });
    }
}
async function handleTaskJson(deps, req, res, forceHead) {
    try {
        setPrivateNoSniff(res);
        const data = await loadFiltered(deps, req, res);
        if (!data)
            return;
        setPrivateNoSniff(res, 'embodied-tasks.json');
        const payload = buildTasksJsonExport(data.allRows, data.filteredRows, data.filter);
        sendBodyOrHead(req, res, 'application/json; charset=utf-8', `${JSON.stringify(payload, null, 2)}\n`, forceHead);
    }
    catch (error) {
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
function registerEmbodiedTaskExportRoutes(router, deps) {
    const bind = (route, fn) => {
        router.get(route, (req, res) => fn(deps, req, res, false));
        if (typeof router.head === 'function')
            router.head(route, (req, res) => fn(deps, req, res, true));
    };
    bind('/tasks/summary', handleTaskSummary);
    bind('/tasks/export.csv', handleTaskCsv);
    bind('/tasks/export.json', handleTaskJson);
}
