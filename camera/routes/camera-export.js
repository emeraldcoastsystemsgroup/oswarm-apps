"use strict";
/**
 * -----------------------------------------------------------------------------
 * @module camera-export
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.rejectClientOverrideHeaders = rejectClientOverrideHeaders;
exports.csvCell = csvCell;
exports.formatIsoTimestamp = formatIsoTimestamp;
exports.parseCapturesFilter = parseCapturesFilter;
exports.parseAuditFilter = parseAuditFilter;
exports.filterCaptures = filterCaptures;
exports.filterAuditRows = filterAuditRows;
exports.summarizeCaptures = summarizeCaptures;
exports.summarizeAudit = summarizeAudit;
exports.capturesToCsv = capturesToCsv;
exports.auditToCsv = auditToCsv;
exports.buildCapturesJsonExport = buildCapturesJsonExport;
exports.summarizeFleet = summarizeFleet;
exports.buildAuditJsonExport = buildAuditJsonExport;
const FORMULA_LEAD = /^[=+\-@\t\r]/;
const OVERRIDE_HEADERS = ['x-user-id', 'x-user-sub', 'x-tenant-id'];
const CAPTURE_KEYS = new Set(['cameraId', 'kind', 'q', 'since']);
const AUDIT_KEYS = new Set(['cameraId', 'outcome', 'op', 'q', 'limit']);
const VALID_KINDS = new Set(['', 'photo', 'video', 'timelapse']);
const VALID_OUTCOMES = new Set(['', 'ok', 'rejected']);
/** Reject untrusted client identity override headers on read-only camera routes. */
function rejectClientOverrideHeaders(req, trustedServiceSub) {
    if (trustedServiceSub)
        return null;
    const headers = (req && req.headers) || {};
    for (const name of OVERRIDE_HEADERS) {
        const raw = headers[name];
        if (raw !== undefined && String(raw).trim() !== '') {
            return {
                ok: false,
                error: 'identity_override_rejected',
                message: 'Caller identity override headers are not permitted.',
            };
        }
    }
    return null;
}
/** Escape a CSV text cell per RFC 4180 and neutralize spreadsheet formula triggers. */
function csvCell(value) {
    let text = value === null || value === undefined ? '' : String(value);
    if (FORMULA_LEAD.test(text))
        text = `'${text}`;
    if (/[",\r\n]/.test(text))
        return `"${text.replace(/"/g, '""')}"`;
    return text;
}
/** Format epoch ms or ISO timestamp safely as an ISO-8601 string. */
function formatIsoTimestamp(value) {
    if (value === null || value === undefined || value === '')
        return '';
    if (value instanceof Date)
        return Number.isFinite(value.getTime()) ? value.toISOString() : '';
    const num = typeof value === 'number' ? value : (/^\d+$/.test(String(value).trim()) ? Number(value) : NaN);
    const dt = Number.isFinite(num) ? new Date(num) : new Date(String(value));
    return Number.isFinite(dt.getTime()) ? dt.toISOString() : String(value);
}
/** Validate query parameters for read-only captures exports. */
function parseCapturesFilter(query, defaultCameraId) {
    const src = query && typeof query === 'object' ? query : {};
    for (const key of Object.keys(src)) {
        if (!CAPTURE_KEYS.has(key)) {
            return { ok: false, error: 'invalid_camera_filter', message: `Unsupported filter parameter: ${key}` };
        }
        if (Array.isArray(src[key])) {
            return { ok: false, error: 'invalid_camera_filter', message: `Filter ${key} must be a single value.` };
        }
    }
    const cameraId = String(src.cameraId || defaultCameraId).trim();
    if (!cameraId || cameraId.length > 64) {
        return { ok: false, error: 'invalid_camera_filter', message: 'cameraId must be 1 to 64 characters.' };
    }
    const kind = String(src.kind || '').trim().toLowerCase();
    if (!VALID_KINDS.has(kind)) {
        return { ok: false, error: 'invalid_camera_filter', message: 'kind must be photo, video, or timelapse.' };
    }
    const q = String(src.q || '').trim();
    if (q.length > 120) {
        return { ok: false, error: 'invalid_camera_filter', message: 'q must be 120 characters or fewer.' };
    }
    let since = 0;
    if (src.since !== undefined && src.since !== null && String(src.since).trim() !== '') {
        const parsed = Number(src.since);
        if (!Number.isInteger(parsed) || parsed < 0) {
            return { ok: false, error: 'invalid_camera_filter', message: 'since must be a non-negative integer.' };
        }
        since = parsed;
    }
    return { ok: true, cameraId, kind: kind, q, since };
}
/** Validate query parameters for read-only command audit routes. */
function parseAuditFilter(query) {
    const src = query && typeof query === 'object' ? query : {};
    for (const key of Object.keys(src)) {
        if (!AUDIT_KEYS.has(key)) {
            return { ok: false, error: 'invalid_camera_filter', message: `Unsupported filter parameter: ${key}` };
        }
        if (Array.isArray(src[key])) {
            return { ok: false, error: 'invalid_camera_filter', message: `Filter ${key} must be a single value.` };
        }
    }
    const cameraId = String(src.cameraId || '').trim();
    if (cameraId.length > 64) {
        return { ok: false, error: 'invalid_camera_filter', message: 'cameraId must be 64 characters or fewer.' };
    }
    const outcome = String(src.outcome || '').trim().toLowerCase();
    if (!VALID_OUTCOMES.has(outcome)) {
        return { ok: false, error: 'invalid_camera_filter', message: 'outcome must be ok or rejected.' };
    }
    const op = String(src.op || '').trim();
    if (op.length > 32) {
        return { ok: false, error: 'invalid_camera_filter', message: 'op must be 32 characters or fewer.' };
    }
    const q = String(src.q || '').trim();
    if (q.length > 120) {
        return { ok: false, error: 'invalid_camera_filter', message: 'q must be 120 characters or fewer.' };
    }
    let limit = 50;
    if (src.limit !== undefined && src.limit !== null && String(src.limit).trim() !== '') {
        const parsed = Number(src.limit);
        if (!Number.isInteger(parsed) || parsed < 1 || parsed > 200) {
            return { ok: false, error: 'invalid_camera_filter', message: 'limit must be an integer between 1 and 200.' };
        }
        limit = parsed;
    }
    return { ok: true, cameraId, outcome: outcome, op, q, limit };
}
/** Filter captures by normalized kind and case-insensitive substring q. */
function filterCaptures(captures, filter) {
    const kind = String(filter.kind || '').trim().toLowerCase();
    const q = String(filter.q || '').trim().toLowerCase();
    return captures.filter((c) => {
        const ck = String(c.kind || 'photo').trim().toLowerCase();
        if (kind && ck !== kind)
            return false;
        if (!q)
            return true;
        return [c.path, ck].map((v) => String(v || '').toLowerCase()).join(' ').includes(q);
    });
}
/** Filter command audit rows by cameraId, outcome, op, and substring q. */
function filterAuditRows(rows, filter) {
    const cam = String(filter.cameraId || '').trim().toLowerCase();
    const outcome = String(filter.outcome || '').trim().toLowerCase();
    const op = String(filter.op || '').trim().toLowerCase();
    const q = String(filter.q || '').trim().toLowerCase();
    return rows.filter((row) => {
        if (cam && String(row.camera_id || '').trim().toLowerCase() !== cam)
            return false;
        if (outcome && String(row.outcome || '').trim().toLowerCase() !== outcome)
            return false;
        if (op && String(row.op || '').trim().toLowerCase() !== op)
            return false;
        if (!q)
            return true;
        return [row.camera_id, row.op, row.outcome].map((v) => String(v || '').toLowerCase()).join(' ').includes(q);
    });
}
/** Summarize captures honestly without fabricating durations for photos or unknown lengths. */
function summarizeCaptures(captures) {
    let photos = 0;
    let videos = 0;
    let timelapses = 0;
    let totalDurationS = 0;
    for (const c of captures) {
        const k = String(c.kind || 'photo').toLowerCase();
        if (k === 'video')
            videos += 1;
        else if (k === 'timelapse')
            timelapses += 1;
        else
            photos += 1;
        const d = Number(c.durationS);
        if (Number.isFinite(d) && d > 0)
            totalDurationS += d;
    }
    return { total: captures.length, photos, videos, timelapses, totalDurationS: Math.round(totalDurationS * 100) / 100 };
}
/** Summarize operator command audit rows by outcome. */
function summarizeAudit(rows) {
    let ok = 0;
    let rejected = 0;
    for (const r of rows) {
        if (String(r.outcome || '').toLowerCase() === 'ok')
            ok += 1;
        else if (String(r.outcome || '').toLowerCase() === 'rejected')
            rejected += 1;
    }
    return { total: rows.length, ok, rejected };
}
/** Format camera captures as formula-safe RFC 4180 CSV with clean numeric duration/size columns. */
function capturesToCsv(cameraId, captures) {
    const lines = ['Timestamp,Camera ID,Kind,Path,Duration (s),Size (bytes)'];
    for (const c of captures) {
        const dur = c.durationS !== null && c.durationS !== undefined && Number.isFinite(Number(c.durationS))
            ? Number(c.durationS).toFixed(2)
            : '';
        const bytes = c.sizeBytes !== null && c.sizeBytes !== undefined && Number.isFinite(Number(c.sizeBytes))
            ? String(Math.max(0, Math.floor(Number(c.sizeBytes))))
            : '';
        lines.push([
            csvCell(formatIsoTimestamp(c.ts)),
            csvCell(cameraId),
            csvCell(c.kind || 'photo'),
            csvCell(c.path || ''),
            dur,
            bytes,
        ].join(','));
    }
    return `${lines.join('\r\n')}\r\n`;
}
/** Format allowlisted command audit rows as formula-safe RFC 4180 CSV (never emits user_sub or raw secrets). */
function auditToCsv(rows) {
    const lines = ['Timestamp,Camera ID,Operation,Outcome'];
    for (const row of rows) {
        lines.push([
            csvCell(formatIsoTimestamp(row.created_at)),
            csvCell(row.camera_id || ''),
            csvCell(row.op || ''),
            csvCell(row.outcome || ''),
        ].join(','));
    }
    return `${lines.join('\r\n')}\r\n`;
}
/** Build a strictly allowlisted JSON export of camera captures (omitting untrusted local thumb URLs). */
function buildCapturesJsonExport(cameraId, captures, filter, exportedAt) {
    return {
        exportedAt: exportedAt || new Date().toISOString(),
        cameraId,
        filter: { kind: filter.kind, q: filter.q, since: filter.since },
        summary: summarizeCaptures(captures),
        captures: captures.map((c) => ({
            seq: Number.isFinite(Number(c.seq)) ? Number(c.seq) : null,
            capturedAt: formatIsoTimestamp(c.ts) || null,
            kind: String(c.kind || 'photo'),
            path: c.path ? String(c.path) : null,
            durationS: c.durationS !== null && c.durationS !== undefined && Number.isFinite(Number(c.durationS)) ? Number(c.durationS) : null,
            sizeBytes: c.sizeBytes !== null && c.sizeBytes !== undefined && Number.isFinite(Number(c.sizeBytes)) ? Math.max(0, Math.floor(Number(c.sizeBytes))) : null,
        })),
    };
}
function finiteNonNeg(value) {
    if (value === null || value === undefined || value === '')
        return null;
    const n = Number(value);
    return Number.isFinite(n) && n >= 0 ? n : null;
}
function allowlistedCameraSummary(item) {
    const t = item.telemetry || null;
    return {
        cameraId: String(item.cameraId || ''),
        kind: String(item.kind || ''),
        online: Boolean(item.online),
        remote: Boolean(item.remote),
        status: t?.status ? String(t.status) : (item.online ? 'online' : 'offline'),
        mode: t?.mode ? String(t.mode) : null,
        recording: Boolean(item.online && t?.recording === true),
        batteryPct: item.online ? finiteNonNeg(t?.batteryPct) : null,
        sdRemainingPhotos: item.online ? finiteNonNeg(t?.sdRemainingPhotos) : null,
        sdRemainingVideoS: item.online ? finiteNonNeg(t?.sdRemainingVideoS) : null,
        model: t?.model ? String(t.model) : null,
        lastSeenAt: formatIsoTimestamp(item.lastSeenMs) || null,
    };
}
/** Summarize camera fleet health and caller audit totals honestly without fabricating telemetry or leaking endpoint URLs. */
function summarizeFleet(fleet, auditRows = [], generatedAt) {
    const cameras = (fleet || []).map(allowlistedCameraSummary);
    let onlineCameras = 0, recordingCameras = 0, simCameras = 0, realCameras = 0;
    let lowestBatteryPct = null;
    let totalSdRemainingPhotos = null;
    let totalSdRemainingVideoS = null;
    for (const cam of cameras) {
        if (cam.online)
            onlineCameras += 1;
        if (cam.recording)
            recordingCameras += 1;
        if (cam.kind.toLowerCase() === 'sim')
            simCameras += 1;
        else if (cam.kind)
            realCameras += 1;
        if (cam.batteryPct !== null)
            lowestBatteryPct = lowestBatteryPct === null ? cam.batteryPct : Math.min(lowestBatteryPct, cam.batteryPct);
        if (cam.sdRemainingPhotos !== null)
            totalSdRemainingPhotos = (totalSdRemainingPhotos ?? 0) + Math.floor(cam.sdRemainingPhotos);
        if (cam.sdRemainingVideoS !== null)
            totalSdRemainingVideoS = (totalSdRemainingVideoS ?? 0) + Math.floor(cam.sdRemainingVideoS);
    }
    return {
        generatedAt: generatedAt || new Date().toISOString(),
        summary: {
            totalCameras: cameras.length,
            onlineCameras,
            offlineCameras: cameras.length - onlineCameras,
            recordingCameras,
            simCameras,
            realCameras,
            lowestBatteryPct,
            totalSdRemainingPhotos,
            totalSdRemainingVideoS,
        },
        audit: summarizeAudit(auditRows || []),
        cameras,
    };
}
/** Build a strictly allowlisted JSON export of operator command audit rows (omitting user_sub and raw secrets). */
function buildAuditJsonExport(rows, filter, exportedAt) {
    return {
        exportedAt: exportedAt || new Date().toISOString(),
        filter: {
            cameraId: filter.cameraId,
            outcome: filter.outcome,
            op: filter.op,
            q: filter.q,
            limit: filter.limit,
        },
        summary: summarizeAudit(rows || []),
        entries: (rows || []).map((row) => ({
            logId: row.log_id ? String(row.log_id) : null,
            cameraId: String(row.camera_id || ''),
            op: String(row.op || ''),
            outcome: String(row.outcome || ''),
            createdAt: formatIsoTimestamp(row.created_at) || null,
        })),
    };
}
