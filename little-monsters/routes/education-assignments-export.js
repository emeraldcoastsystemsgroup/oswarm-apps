"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.VALID_ASSIGNMENT_TYPES = exports.VALID_ASSIGNMENT_STATUSES = void 0;
exports.parseAssignmentExportFilters = parseAssignmentExportFilters;
exports.filterEducationAssignments = filterEducationAssignments;
exports.summarizeEducationAssignments = summarizeEducationAssignments;
exports.csvCell = csvCell;
exports.educationAssignmentsToCsv = educationAssignmentsToCsv;
exports.handleAssignmentsExportView = handleAssignmentsExportView;
exports.VALID_ASSIGNMENT_STATUSES = [
    'active', 'pending', 'in_progress', 'submitted', 'completed', 'overdue', 'archived',
];
exports.VALID_ASSIGNMENT_TYPES = [
    'homework', 'quiz', 'exam', 'project', 'reading', 'lab', 'reminder',
];
const CSV_COLUMNS = [
    'assignment_id', 'class_name', 'title', 'assignment_type',
    'status', 'due_date', 'source_lecture_date', 'created_at',
];
/** Validate query filters for Little Monsters assignment summary and CSV export. */
function parseAssignmentExportFilters(query) {
    const classId = String(query.classId ?? '').trim();
    const statusRaw = String(query.status ?? '').trim().toLowerCase();
    if (statusRaw && !exports.VALID_ASSIGNMENT_STATUSES.includes(statusRaw)) {
        return { ok: false, error: 'invalid_status' };
    }
    const typeRaw = String(query.type ?? '').trim().toLowerCase();
    if (typeRaw && !exports.VALID_ASSIGNMENT_TYPES.includes(typeRaw)) {
        return { ok: false, error: 'invalid_type' };
    }
    const q = String(query.q ?? '').trim().slice(0, 120);
    return {
        ok: true,
        filters: {
            classId,
            status: statusRaw,
            type: typeRaw,
            q,
        },
    };
}
/** Filter accessible assignment rows by status, assignment_type, and keyword search. */
function filterEducationAssignments(rows, filters) {
    const needle = filters.q.toLowerCase();
    return rows.filter((row) => {
        const st = String(row.status ?? '').trim().toLowerCase();
        const tp = String(row.assignment_type ?? '').trim().toLowerCase();
        if (filters.classId && String(row.class_id ?? '') !== filters.classId)
            return false;
        if (filters.status && st !== filters.status)
            return false;
        if (filters.type && tp !== filters.type)
            return false;
        if (!needle)
            return true;
        const hay = `${row.title ?? ''} ${row.class_name ?? ''} ${row.description ?? ''} ${tp} ${st}`.toLowerCase();
        return hay.includes(needle);
    });
}
function parseDueMs(raw) {
    if (!raw)
        return null;
    const s = raw instanceof Date ? raw.toISOString() : String(raw);
    const ms = Date.parse(s);
    return Number.isFinite(ms) ? ms : null;
}
/** Summarize counts of overdue, due-within-7-days, completed, class diversity, status, and type. */
function summarizeEducationAssignments(rows, nowMs = Date.now()) {
    const byStatus = {
        active: 0, pending: 0, in_progress: 0, submitted: 0, completed: 0, overdue: 0, archived: 0, other: 0,
    };
    const byType = {
        homework: 0, quiz: 0, exam: 0, project: 0, reading: 0, lab: 0, reminder: 0, other: 0,
    };
    const classes = new Set();
    const sevenDaysMs = 7 * 24 * 3600 * 1000;
    let overdueCount = 0;
    let dueSoonCount = 0;
    let completedCount = 0;
    for (const row of rows) {
        const st = String(row.status ?? '').trim().toLowerCase();
        if (st in byStatus && st !== 'other')
            byStatus[st] += 1;
        else
            byStatus.other += 1;
        const tp = String(row.assignment_type ?? '').trim().toLowerCase();
        if (tp in byType && tp !== 'other')
            byType[tp] += 1;
        else
            byType.other += 1;
        if (row.class_id)
            classes.add(String(row.class_id));
        const isDone = st === 'completed' || st === 'submitted' || st === 'archived';
        if (isDone)
            completedCount += 1;
        const dueMs = parseDueMs(row.due_date);
        if (!isDone && dueMs !== null) {
            if (dueMs < nowMs)
                overdueCount += 1;
            else if (dueMs <= nowMs + sevenDaysMs)
                dueSoonCount += 1;
        }
    }
    return { total: rows.length, overdueCount, dueSoonCount, completedCount, classCount: classes.size, byStatus, byType };
}
/** Format one RFC-4180 CSV cell and neutralize spreadsheet formula prefixes. */
function csvCell(value) {
    if (value === null || value === undefined)
        return '';
    let text = String(value);
    if (/^[\s]*[=+\-@\t\r]/.test(text))
        text = `'${text}`;
    if (/[",\r\n]/.test(text))
        return `"${text.replace(/"/g, '""')}"`;
    return text;
}
function isoValue(raw) {
    if (raw instanceof Date)
        return raw.toISOString();
    return raw == null ? '' : String(raw);
}
function rowToCsvLine(row) {
    const values = {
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
function educationAssignmentsToCsv(rows) {
    const header = CSV_COLUMNS.join(',');
    return `${[header, ...rows.map(rowToCsvLine)].join('\r\n')}\r\n`;
}
async function loadFilteredAssignments(req, res, deps) {
    const parsed = parseAssignmentExportFilters(req.query);
    if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return null;
    }
    const rows = await deps.listActorAssignments(req, parsed.filters.classId);
    return { filters: parsed.filters, rows: filterEducationAssignments(rows, parsed.filters) };
}
function sendCsvResponse(res, rows) {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="little-monsters-assignments.csv"');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(educationAssignmentsToCsv(rows));
}
/** Handle GET/HEAD /assignments?view=summary and ?format=csv on the existing assignments route. */
async function handleAssignmentsExportView(req, res, deps) {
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
    if (format !== 'csv' && view !== 'summary')
        return false;
    try {
        const loaded = await loadFilteredAssignments(req, res, deps);
        if (!loaded)
            return true;
        if (format === 'csv') {
            sendCsvResponse(res, loaded.rows);
            return true;
        }
        res.setHeader('Cache-Control', 'no-store');
        res.json({ filters: loaded.filters, summary: summarizeEducationAssignments(loaded.rows), assignments: loaded.rows });
        return true;
    }
    catch (err) {
        if (deps.sendAccessError(res, err))
            return true;
        deps.logger.error({ err }, format === 'csv' ? 'Failed to export assignments CSV' : 'Failed to summarize assignments');
        res.status(500).json({ error: deps.errorMessage(err) });
        return true;
    }
}
