"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.VALID_RIG_SORTS = exports.VALID_BOARDS = void 0;
exports.textCsvCell = textCsvCell;
exports.parseRigFilters = parseRigFilters;
exports.sortRigs = sortRigs;
exports.filterRigs = filterRigs;
exports.summarizeRigs = summarizeRigs;
exports.rigsToJsonPayload = rigsToJsonPayload;
exports.rigsToCsv = rigsToCsv;
exports.runsToCsv = runsToCsv;
exports.registerRigSummaryAndExport = registerRigSummaryAndExport;
exports.registerRigRunsExport = registerRigRunsExport;
const rig_store_1 = require("./rig-store");
exports.VALID_BOARDS = ['pca9685', 'esp32-pwm', 'arduino-pwm', 'serial-bus'];
exports.VALID_RIG_SORTS = ['updated_desc', 'updated_asc', 'title_asc', 'channels_desc', 'runs_desc'];
const FORMULA_PREFIX_RE = /^[\s\u0000]*[=+\-@\t\r]/;
const TEXT_MAX = 240;
const SUMMARY_QUERY_KEYS = new Set(['armed', 'board', 'q', 'sort']);
const RIGS_EXPORT_KEYS = new Set(['format', 'armed', 'board', 'q', 'sort']);
const RUNS_EXPORT_KEYS = new Set(['format']);
/**
 * @description Escape one CSV cell per RFC-4180 and neutralize spreadsheet formula triggers.
 * @param value - Raw cell value.
 * @returns Safe RFC-4180 CSV field.
 */
function textCsvCell(value) {
    const raw = value === null || value === undefined ? '' : String(value);
    const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
    return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
function singleParam(query, key) {
    const raw = query?.[key];
    if (raw === undefined || raw === null)
        return { ok: true, value: '' };
    if (Array.isArray(raw))
        return { ok: false, error: `${key} must be a single value` };
    if (typeof raw !== 'string')
        return { ok: false, error: `${key} must be a string` };
    return { ok: true, value: raw };
}
function checkAllowedKeys(query, allowed) {
    for (const key of Object.keys(query || {})) {
        if (!allowed.has(key))
            return `unsupported query parameter: ${key}`;
    }
    return null;
}
/**
 * @description Validate optional query filters and sort order for rig summary and export endpoints.
 * @param query - Express query map.
 * @param allowedKeys - Strict allowlist of permitted query keys.
 * @returns Parsed filter spec or validation error.
 */
function parseRigFilters(query, allowedKeys = SUMMARY_QUERY_KEYS) {
    const unknown = checkAllowedKeys(query, allowedKeys);
    if (unknown)
        return { ok: false, error: unknown };
    const aRes = singleParam(query, 'armed');
    if (!aRes.ok)
        return aRes;
    const bRes = singleParam(query, 'board');
    if (!bRes.ok)
        return bRes;
    const qRes = singleParam(query, 'q');
    if (!qRes.ok)
        return qRes;
    const sortRes = singleParam(query, 'sort');
    if (!sortRes.ok)
        return sortRes;
    const rawArmed = aRes.value.trim().toLowerCase();
    let armed = null;
    if (rawArmed) {
        if (rawArmed !== 'true' && rawArmed !== 'false')
            return { ok: false, error: 'armed must be true or false' };
        armed = rawArmed === 'true';
    }
    const board = bRes.value.trim().toLowerCase();
    if (board && !exports.VALID_BOARDS.includes(board)) {
        return { ok: false, error: `board must be one of ${exports.VALID_BOARDS.join(', ')}` };
    }
    const q = qRes.value.trim();
    if (q.length > 120)
        return { ok: false, error: 'q must be 120 characters or fewer' };
    const sort = (sortRes.value.trim().toLowerCase() || 'updated_desc');
    if (!exports.VALID_RIG_SORTS.includes(sort)) {
        return { ok: false, error: `sort must be one of ${exports.VALID_RIG_SORTS.join(', ')}` };
    }
    return { ok: true, filters: { armed, board, q, sort } };
}
/**
 * @description Deterministically sort rigs by the validated sort key.
 * @param rigs - Rig rows.
 * @param sort - Validated sort key.
 * @returns New sorted array.
 */
function sortRigs(rigs, sort = 'updated_desc') {
    const copy = [...(Array.isArray(rigs) ? rigs : [])];
    const byUpdatedDesc = (a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || ''))
        || String(a.title || '').localeCompare(String(b.title || ''))
        || String(a.rig_id || '').localeCompare(String(b.rig_id || ''));
    if (sort === 'updated_asc')
        return copy.sort((a, b) => -byUpdatedDesc(a, b));
    if (sort === 'title_asc') {
        return copy.sort((a, b) => String(a.title || '').localeCompare(String(b.title || ''), undefined, { sensitivity: 'base' })
            || byUpdatedDesc(a, b));
    }
    if (sort === 'channels_desc') {
        const ch = (r) => (Array.isArray(r.rig?.channels) ? r.rig.channels.length : 0);
        return copy.sort((a, b) => (ch(b) - ch(a)) || byUpdatedDesc(a, b));
    }
    if (sort === 'runs_desc') {
        return copy.sort((a, b) => ((Number(b.run_count) || 0) - (Number(a.run_count) || 0)) || byUpdatedDesc(a, b));
    }
    return copy.sort(byUpdatedDesc);
}
/**
 * @description Filter and sort caller-owned rigs by armed flag, board kind, text query, and sort order.
 * @param rigs - Caller's rig rows.
 * @param filters - Validated filter spec.
 * @returns Matching sorted rigs.
 */
function filterRigs(rigs, filters) {
    const needle = filters.q.toLowerCase();
    const matched = (Array.isArray(rigs) ? rigs : []).filter((row) => {
        if (filters.armed !== null && Boolean(row.armed) !== filters.armed)
            return false;
        const board = String(row.rig?.controller?.board || '').toLowerCase();
        if (filters.board && board !== filters.board)
            return false;
        if (!needle)
            return true;
        const poseNames = Object.keys(row.poses || {}).join(' ');
        const scenNames = Object.keys(row.scenarios || {}).join(' ');
        const hay = `${row.title || ''} ${row.rig_id || ''} ${board} ${row.rig?.controller?.transport || ''} ${poseNames} ${scenNames}`.toLowerCase();
        return hay.includes(needle);
    });
    return sortRigs(matched, filters.sort);
}
/**
 * @description Compute caller-scoped Animatronics workshop summary metrics.
 * @param rigs - Filtered caller rigs.
 * @returns Aggregate counts across rigs, channels, poses, scenarios, runs, and boards.
 */
function summarizeRigs(rigs) {
    const boards = {};
    let armedCount = 0;
    let totalChannels = 0;
    let totalPoses = 0;
    let totalScenarios = 0;
    let totalRuns = 0;
    const list = Array.isArray(rigs) ? rigs : [];
    for (const row of list) {
        if (row.armed)
            armedCount += 1;
        totalChannels += Array.isArray(row.rig?.channels) ? row.rig.channels.length : 0;
        totalPoses += Object.keys(row.poses || {}).length;
        totalScenarios += Object.keys(row.scenarios || {}).length;
        totalRuns += Number(row.run_count) || 0;
        const board = String(row.rig?.controller?.board || 'unknown').toLowerCase();
        boards[board] = (boards[board] || 0) + 1;
    }
    return {
        totalRigs: list.length,
        armedCount,
        disarmedCount: list.length - armedCount,
        totalChannels,
        totalPoses,
        totalScenarios,
        totalRuns,
        boards,
    };
}
function verdictSummaryOf(report) {
    const v = report && typeof report.verdict === 'object' && report.verdict
        ? report.verdict
        : null;
    return v && typeof v.summary === 'string' ? v.summary.replace(/\s+/g, ' ').trim().slice(0, TEXT_MAX) : '';
}
/**
 * @description Project rigs into a credential-free JSON export payload (no owner_sub or endpoints).
 * @param rigs - Filtered caller rigs.
 * @returns Export payload with summary and projected rigs.
 */
function rigsToJsonPayload(rigs) {
    const list = Array.isArray(rigs) ? rigs : [];
    return {
        generatedAt: new Date().toISOString(),
        exported: list.length,
        summary: summarizeRigs(list),
        rigs: list.map((row) => ({
            rigId: row.rig_id,
            title: row.title,
            armed: Boolean(row.armed),
            board: row.rig?.controller?.board || '',
            transport: row.rig?.controller?.transport || '',
            supply: row.rig?.supply ? { source: row.rig.supply.source, volts: row.rig.supply.volts, amps: row.rig.supply.amps } : null,
            channelCount: Array.isArray(row.rig?.channels) ? row.rig.channels.length : 0,
            poseNames: Object.keys(row.poses || {}),
            scenarioNames: Object.keys(row.scenarios || {}),
            runCount: Number(row.run_count) || 0,
            lastVerdict: verdictSummaryOf(row.last_report) || null,
            updatedAt: row.updated_at,
        })),
    };
}
/**
 * @description Serialize caller-owned rigs as formula-safe RFC-4180 CSV.
 * @param rigs - Filtered caller rigs.
 * @returns UTF-8 CSV payload.
 */
function rigsToCsv(rigs) {
    const header = [
        'rig_id', 'title', 'armed', 'board', 'transport', 'supply_source',
        'supply_volts', 'supply_amps', 'channels', 'poses', 'scenarios',
        'run_count', 'last_verdict', 'updated_at',
    ];
    const lines = [header.join(',')];
    for (const row of Array.isArray(rigs) ? rigs : []) {
        lines.push([
            textCsvCell(row.rig_id),
            textCsvCell(row.title),
            textCsvCell(row.armed ? 'true' : 'false'),
            textCsvCell(row.rig?.controller?.board || ''),
            textCsvCell(row.rig?.controller?.transport || ''),
            textCsvCell(row.rig?.supply?.source || ''),
            textCsvCell(row.rig?.supply?.volts ?? ''),
            textCsvCell(row.rig?.supply?.amps ?? ''),
            textCsvCell(Array.isArray(row.rig?.channels) ? row.rig.channels.length : 0),
            textCsvCell(Object.keys(row.poses || {}).length),
            textCsvCell(Object.keys(row.scenarios || {}).length),
            textCsvCell(Number(row.run_count) || 0),
            textCsvCell(verdictSummaryOf(row.last_report)),
            textCsvCell(row.updated_at || ''),
        ].join(','));
    }
    return `${lines.join('\r\n')}\r\n`;
}
/**
 * @description Serialize one rig's command log runs as formula-safe RFC-4180 CSV.
 * @param rigId - Rig UUID.
 * @param rigTitle - Rig title.
 * @param runs - Command log rows.
 * @returns UTF-8 CSV payload.
 */
function runsToCsv(rigId, rigTitle, runs) {
    const header = ['rig_id', 'rig_title', 'run', 'kind', 'scenario', 'frames', 'verdict', 'created_at'];
    const lines = [header.join(',')];
    for (const r of Array.isArray(runs) ? runs : []) {
        lines.push([
            textCsvCell(rigId),
            textCsvCell(rigTitle),
            textCsvCell(r.run),
            textCsvCell(r.kind),
            textCsvCell(r.scenario || ''),
            textCsvCell(r.frames ?? 0),
            textCsvCell(r.verdict || ''),
            textCsvCell(r.created_at || ''),
        ].join(','));
    }
    return `${lines.join('\r\n')}\r\n`;
}
function sendAttachment(res, format, baseName, body, isHead) {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', format === 'csv' ? 'text/csv; charset=utf-8' : 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${baseName}.${format}"`);
    res.setHeader('Content-Length', String(Buffer.byteLength(body, 'utf8')));
    if (isHead) {
        res.status(200).end();
        return;
    }
    res.status(200).send(body);
}
async function sendRigsExport(pool, req, res, forceHead) {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (!req.propSub) {
        res.status(401).json({ error: 'not_authenticated' });
        return;
    }
    const fmtRes = singleParam(req.query, 'format');
    if (!fmtRes.ok) {
        res.status(400).json({ error: 'unsupported_format', message: fmtRes.error });
        return;
    }
    const format = fmtRes.value.trim().toLowerCase() || 'csv';
    if (format !== 'csv' && format !== 'json') {
        res.status(400).json({ error: 'unsupported_format', message: 'Use format=csv or format=json.' });
        return;
    }
    const parsed = parseRigFilters(req.query, RIGS_EXPORT_KEYS);
    if (!parsed.ok) {
        res.status(400).json({ error: 'invalid_filter', message: parsed.error });
        return;
    }
    try {
        const filtered = filterRigs(await (0, rig_store_1.listRigs)(pool, req.propSub), parsed.filters);
        const body = format === 'csv'
            ? rigsToCsv(filtered)
            : JSON.stringify({ ...rigsToJsonPayload(filtered), filters: parsed.filters }, null, 2);
        sendAttachment(res, format, 'animatronics-rigs', body, forceHead || req.method === 'HEAD');
    }
    catch {
        res.status(500).json({ error: 'export_failed' });
    }
}
async function sendRunsExport(pool, req, res, forceHead) {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (!req.propSub) {
        res.status(401).json({ error: 'not_authenticated' });
        return;
    }
    const unknown = checkAllowedKeys(req.query, RUNS_EXPORT_KEYS);
    if (unknown) {
        res.status(400).json({ error: 'invalid_filter', message: unknown });
        return;
    }
    const fmtRes = singleParam(req.query, 'format');
    if (!fmtRes.ok) {
        res.status(400).json({ error: 'unsupported_format', message: fmtRes.error });
        return;
    }
    const format = fmtRes.value.trim().toLowerCase() || 'csv';
    if (format !== 'csv' && format !== 'json') {
        res.status(400).json({ error: 'unsupported_format', message: 'Use format=csv or format=json.' });
        return;
    }
    const row = req.propRig;
    try {
        const runs = await (0, rig_store_1.listRuns)(pool, req.propSub, row.rig_id);
        const body = format === 'csv'
            ? runsToCsv(row.rig_id, row.title, runs)
            : JSON.stringify({ generatedAt: new Date().toISOString(), rigId: row.rig_id, title: row.title, exported: runs.length, runs }, null, 2);
        sendAttachment(res, format, 'animatronics-runs', body, forceHead || req.method === 'HEAD');
    }
    catch {
        res.status(500).json({ error: 'runs_export_failed' });
    }
}
async function sendRigsSummary(pool, req, res, forceHead) {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (!req.propSub) {
        res.status(401).json({ error: 'not_authenticated' });
        return;
    }
    const parsed = parseRigFilters(req.query, SUMMARY_QUERY_KEYS);
    if (!parsed.ok) {
        res.status(400).json({ error: 'invalid_filter', message: parsed.error });
        return;
    }
    try {
        const filtered = filterRigs(await (0, rig_store_1.listRigs)(pool, req.propSub), parsed.filters);
        const payload = { generatedAt: new Date().toISOString(), filters: parsed.filters, ...summarizeRigs(filtered) };
        if (forceHead || req.method === 'HEAD') {
            const body = JSON.stringify(payload);
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.setHeader('Content-Length', String(Buffer.byteLength(body, 'utf8')));
            res.status(200).end();
            return;
        }
        res.json(payload);
    }
    catch {
        res.status(500).json({ error: 'summary_failed' });
    }
}
/**
 * @description Register owner-scoped GET/HEAD /summary and GET/HEAD /rigs/export BEFORE /rigs/:rigId.
 * @param router - Rig Express router.
 * @param pool - Owner-RLS database pool.
 */
function registerRigSummaryAndExport(router, pool) {
    if (typeof router.head === 'function')
        router.head('/summary', (req, res) => sendRigsSummary(pool, req, res, true));
    router.get('/summary', (req, res) => sendRigsSummary(pool, req, res, false));
    if (typeof router.head === 'function')
        router.head('/rigs/export', (req, res) => sendRigsExport(pool, req, res, true));
    router.get('/rigs/export', (req, res) => sendRigsExport(pool, req, res, false));
}
/**
 * @description Register owner-scoped GET/HEAD /rigs/:rigId/runs/export beside /rigs/:rigId/runs.
 * @param router - Rig Express router.
 * @param pool - Owner-RLS database pool.
 */
function registerRigRunsExport(router, pool) {
    if (typeof router.head === 'function')
        router.head('/rigs/:rigId/runs/export', (req, res) => sendRunsExport(pool, req, res, true));
    router.get('/rigs/:rigId/runs/export', (req, res) => sendRunsExport(pool, req, res, false));
}
