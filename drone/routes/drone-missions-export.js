"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.VALID_MISSION_SOURCES = exports.VALID_MISSION_STATUSES = void 0;
exports.classifyMissionPlan = classifyMissionPlan;
exports.parseMissionExportFilters = parseMissionExportFilters;
exports.filterDroneMissions = filterDroneMissions;
exports.summarizeDroneMissions = summarizeDroneMissions;
exports.csvCell = csvCell;
exports.droneMissionsToCsv = droneMissionsToCsv;
exports.buildMissionsJsonExport = buildMissionsJsonExport;
exports.registerDroneMissionsExportRoutes = registerDroneMissionsExportRoutes;
exports.VALID_MISSION_STATUSES = ['draft', 'ready', 'running', 'completed', 'flown', 'aborted', 'failed'];
exports.VALID_MISSION_SOURCES = ['manual', 'concierge', 'drone-relay', 'pattern', 'show'];
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const CSV_COLUMNS = [
    'mission_id', 'name', 'kind', 'status', 'source',
    'drone_count', 'waypoint_count', 'created_at', 'updated_at', 'last_flown_at',
];
/** Inspect a stored single, fleet, or show mission plan to extract kind, drone count, and waypoint/cue count. */
function classifyMissionPlan(plan) {
    const obj = plan && typeof plan === 'object' ? plan : null;
    if (obj && obj.kind === 'show' && Array.isArray(obj.cues)) {
        const first = obj.cues[0];
        const slots = first && Array.isArray(first.slots) ? first.slots.length : 0;
        return { kind: 'show', droneCount: slots, waypointCount: obj.cues.length };
    }
    if (obj && Array.isArray(obj.assignments)) {
        let wps = 0;
        for (const item of obj.assignments) {
            const a = item && typeof item === 'object' ? item : null;
            if (a && Array.isArray(a.waypoints))
                wps += a.waypoints.length;
        }
        return { kind: 'fleet', droneCount: obj.assignments.length, waypointCount: wps };
    }
    const wps = obj && Array.isArray(obj.waypoints) ? obj.waypoints.length : 0;
    return { kind: 'single', droneCount: 1, waypointCount: wps };
}
const ALLOWED_QUERY_KEYS = new Set(['status', 'source', 'q']);
/** Validate query parameters for Drone Ops mission summary and CSV/JSON exports. */
function parseMissionExportFilters(query) {
    const src = query && typeof query === 'object' ? query : {};
    for (const key of Object.keys(src)) {
        if (!ALLOWED_QUERY_KEYS.has(key))
            return { ok: false, error: 'unsupported_query_param' };
        if (Array.isArray(src[key]))
            return { ok: false, error: 'invalid_query_value' };
    }
    const statusRaw = String(src.status ?? '').trim().toLowerCase();
    if (statusRaw && !exports.VALID_MISSION_STATUSES.includes(statusRaw)) {
        return { ok: false, error: 'invalid_status' };
    }
    const sourceRaw = String(src.source ?? '').trim().toLowerCase();
    if (sourceRaw && !exports.VALID_MISSION_SOURCES.includes(sourceRaw)) {
        return { ok: false, error: 'invalid_source' };
    }
    const q = String(src.q ?? '').trim().slice(0, 120);
    return {
        ok: true,
        filters: {
            status: statusRaw,
            source: sourceRaw,
            q,
        },
    };
}
/** Filter saved owner missions by status, source, and keyword search. */
function filterDroneMissions(missions, filters) {
    const needle = filters.q.toLowerCase();
    return missions.filter((row) => {
        const status = String(row.status ?? '').trim().toLowerCase();
        const source = String(row.source ?? '').trim().toLowerCase();
        if (filters.status && status !== filters.status)
            return false;
        if (filters.source && source !== filters.source)
            return false;
        if (!needle)
            return true;
        const shape = classifyMissionPlan(row.plan);
        const hay = `${row.name ?? ''} ${row.mission_id ?? ''} ${status} ${source} ${shape.kind}`.toLowerCase();
        return hay.includes(needle);
    });
}
/** Compute aggregate counts across a filtered set of saved missions. */
function summarizeDroneMissions(missions) {
    const byStatus = {
        draft: 0, ready: 0, running: 0, completed: 0, flown: 0, aborted: 0, failed: 0, other: 0,
    };
    const bySource = {
        manual: 0, concierge: 0, 'drone-relay': 0, pattern: 0, show: 0, other: 0,
    };
    let singleCount = 0;
    let fleetCount = 0;
    let showCount = 0;
    let flownCount = 0;
    let totalWaypoints = 0;
    for (const row of missions) {
        const st = String(row.status ?? '').trim().toLowerCase();
        if (st in byStatus && st !== 'other')
            byStatus[st] += 1;
        else
            byStatus.other += 1;
        const src = String(row.source ?? '').trim().toLowerCase();
        if (src in bySource && src !== 'other')
            bySource[src] += 1;
        else
            bySource.other += 1;
        if (row.last_flown_at)
            flownCount += 1;
        const shape = classifyMissionPlan(row.plan);
        if (shape.kind === 'show')
            showCount += 1;
        else if (shape.kind === 'fleet')
            fleetCount += 1;
        else
            singleCount += 1;
        totalWaypoints += shape.waypointCount;
    }
    return { total: missions.length, singleCount, fleetCount, showCount, flownCount, totalWaypoints, byStatus, bySource };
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
    const shape = classifyMissionPlan(row.plan);
    const values = {
        mission_id: row.mission_id ?? '',
        name: row.name ?? '',
        kind: shape.kind,
        status: row.status ?? '',
        source: row.source ?? '',
        drone_count: shape.droneCount,
        waypoint_count: shape.waypointCount,
        created_at: isoValue(row.created_at),
        updated_at: isoValue(row.updated_at),
        last_flown_at: isoValue(row.last_flown_at),
    };
    return CSV_COLUMNS.map((col) => csvCell(values[col])).join(',');
}
/** Serialize saved drone missions into RFC-4180 CRLF CSV. */
function droneMissionsToCsv(missions) {
    const header = CSV_COLUMNS.join(',');
    return `${[header, ...missions.map(rowToCsvLine)].join('\r\n')}\r\n`;
}
function sanitizeSummaryRow(row) {
    return {
        mission_id: row.mission_id ?? null,
        name: row.name ?? null,
        plan: row.plan ?? null,
        status: row.status ?? null,
        source: row.source ?? null,
        created_at: row.created_at ?? null,
        updated_at: row.updated_at ?? null,
        last_flown_at: row.last_flown_at ?? null,
    };
}
/** Build an allowlisted, owner-secret-free JSON attachment export of saved drone missions. */
function buildMissionsJsonExport(missions, filters, exportedAt) {
    return {
        schema: 'oshal.drone.missions.v1',
        exportedAt: exportedAt || new Date().toISOString(),
        filters: { status: filters.status, source: filters.source, q: filters.q },
        summary: summarizeDroneMissions(missions),
        missions: missions.map((row) => {
            const shape = classifyMissionPlan(row.plan);
            return {
                missionId: String(row.mission_id ?? ''),
                name: String(row.name ?? ''),
                kind: shape.kind,
                status: String(row.status ?? ''),
                source: String(row.source ?? ''),
                droneCount: shape.droneCount,
                waypointCount: shape.waypointCount,
                createdAt: isoValue(row.created_at) || null,
                updatedAt: isoValue(row.updated_at) || null,
                lastFlownAt: isoValue(row.last_flown_at) || null,
                plan: row.plan ?? null,
            };
        }),
    };
}
function sendMissionPayload(req, res, contentType, body, count, attachmentFilename) {
    res.setHeader('Content-Type', contentType);
    if (attachmentFilename) {
        res.setHeader('Content-Disposition', `attachment; filename="${attachmentFilename}"`);
    }
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Export-Count', String(count));
    res.setHeader('Content-Length', String(Buffer.byteLength(body, 'utf8')));
    if (req.method === 'HEAD') {
        res.status(200).end();
        return;
    }
    res.send(body);
}
function mountGetAndHead(router, routePath, handler) {
    router.get(routePath, handler);
    if (typeof router.head === 'function')
        router.head(routePath, handler);
}
/** Mount GET/HEAD /missions/{summary,export.csv,export.json} and GET /ui/missions-export.mjs. */
function registerDroneMissionsExportRoutes(router, deps) {
    router.get('/ui/missions-export.mjs', (_req, res) => {
        const file = node_path_1.default.join(deps.surfaceDir, 'drone-missions-export.mjs');
        if (!node_fs_1.default.existsSync(file)) {
            res.status(404).send('Module not found');
            return;
        }
        res.type('application/javascript; charset=utf-8').send(node_fs_1.default.readFileSync(file, 'utf8'));
    });
    mountGetAndHead(router, '/missions/summary', deps.viewer(async (req, res, sub) => {
        const parsed = parseMissionExportFilters(req.query);
        if (!parsed.ok) {
            res.status(400).json({ error: parsed.error });
            return;
        }
        const filtered = filterDroneMissions(await deps.listOwnerMissions(sub), parsed.filters);
        const safeRows = filtered.map(sanitizeSummaryRow);
        const body = JSON.stringify({ filters: parsed.filters, summary: summarizeDroneMissions(filtered), missions: safeRows });
        sendMissionPayload(req, res, 'application/json; charset=utf-8', body, filtered.length);
    }));
    mountGetAndHead(router, '/missions/export.csv', deps.viewer(async (req, res, sub) => {
        const parsed = parseMissionExportFilters(req.query);
        if (!parsed.ok) {
            res.status(400).json({ error: parsed.error });
            return;
        }
        const filtered = filterDroneMissions(await deps.listOwnerMissions(sub), parsed.filters);
        const body = droneMissionsToCsv(filtered);
        sendMissionPayload(req, res, 'text/csv; charset=utf-8', body, filtered.length, 'drone-missions.csv');
    }));
    mountGetAndHead(router, '/missions/export.json', deps.viewer(async (req, res, sub) => {
        const parsed = parseMissionExportFilters(req.query);
        if (!parsed.ok) {
            res.status(400).json({ error: parsed.error });
            return;
        }
        const filtered = filterDroneMissions(await deps.listOwnerMissions(sub), parsed.filters);
        const body = JSON.stringify(buildMissionsJsonExport(filtered, parsed.filters), null, 2);
        sendMissionPayload(req, res, 'application/json; charset=utf-8', body, filtered.length, 'drone-missions.json');
    }));
}
