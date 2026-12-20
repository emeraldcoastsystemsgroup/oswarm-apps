"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.VALID_ORBIT_REGIMES = void 0;
exports.parseOrbitElements = parseOrbitElements;
exports.parseCatalogExportFilters = parseCatalogExportFilters;
exports.joinCatalogAndFleet = joinCatalogAndFleet;
exports.filterCatalogRows = filterCatalogRows;
exports.summarizeCatalogRows = summarizeCatalogRows;
exports.csvCell = csvCell;
exports.catalogRowsToCsv = catalogRowsToCsv;
exports.buildCatalogJsonExport = buildCatalogJsonExport;
exports.registerSatCatalogExportRoutes = registerSatCatalogExportRoutes;
exports.VALID_ORBIT_REGIMES = ['leo', 'meo', 'geo', 'heo', 'unknown'];
const fs_1 = __importDefault(require("fs"));
const CSV_COLUMNS = [
    'sat_id', 'name', 'norad_id', 'regime', 'inclination_deg', 'mean_motion_rev_day',
    'fleet_linked', 'fleet_online', 'adcs_mode', 'engine_kind', 'updated_at',
];
function extractTleLine2(entry) {
    if (typeof entry.line2 === 'string' && entry.line2.trim().startsWith('2 '))
        return entry.line2.trim();
    if (typeof entry.tle === 'string') {
        const found = entry.tle.split(/\r?\n/).map((l) => l.trim()).find((l) => l.startsWith('2 '));
        if (found)
            return found;
    }
    return '';
}
/** Parse orbital inclination, mean motion, and regime (LEO/MEO/GEO/HEO) from TLE line 2. */
function parseOrbitElements(entry) {
    const line2 = extractTleLine2(entry);
    if (line2.length < 63)
        return { regime: 'unknown', inclinationDeg: null, meanMotionRevDay: null };
    const inc = Number(line2.slice(8, 16).trim());
    const eccDigits = line2.slice(26, 33).trim();
    const ecc = /^\d+$/.test(eccDigits) ? Number(`0.${eccDigits}`) : null;
    const mm = Number(line2.slice(52, 63).trim());
    const inclinationDeg = Number.isFinite(inc) ? Math.round(inc * 1000) / 1000 : null;
    const meanMotionRevDay = Number.isFinite(mm) && mm > 0 ? Math.round(mm * 10000) / 10000 : null;
    if (meanMotionRevDay === null)
        return { regime: 'unknown', inclinationDeg, meanMotionRevDay: null };
    let regime = 'heo';
    if (meanMotionRevDay >= 11.25)
        regime = 'leo';
    else if (meanMotionRevDay >= 0.9 && meanMotionRevDay <= 1.1 && (ecc === null || ecc < 0.05))
        regime = 'geo';
    else if (meanMotionRevDay >= 1.5)
        regime = 'meo';
    return { regime, inclinationDeg, meanMotionRevDay };
}
function parseOptionalBool(raw) {
    const s = String(raw ?? '').trim().toLowerCase();
    if (!s)
        return { ok: true, value: null };
    if (s === 'true' || s === '1' || s === 'yes')
        return { ok: true, value: true };
    if (s === 'false' || s === '0' || s === 'no')
        return { ok: true, value: false };
    return { ok: false };
}
const ALLOWED_QUERY_KEYS = new Set(['regime', 'linked', 'q']);
/** Validate query parameters for Sat Ops orbit catalog summary and CSV/JSON exports. */
function parseCatalogExportFilters(query) {
    const src = query && typeof query === 'object' ? query : {};
    for (const key of Object.keys(src)) {
        if (!ALLOWED_QUERY_KEYS.has(key))
            return { ok: false, error: 'unsupported_query_param' };
        if (Array.isArray(src[key]))
            return { ok: false, error: 'invalid_query_value' };
    }
    const regimeRaw = String(src.regime ?? '').trim().toLowerCase();
    if (regimeRaw && !exports.VALID_ORBIT_REGIMES.includes(regimeRaw)) {
        return { ok: false, error: 'invalid_regime' };
    }
    const linked = parseOptionalBool(src.linked);
    if (!linked.ok)
        return { ok: false, error: 'invalid_linked' };
    const q = String(src.q ?? '').trim().slice(0, 120);
    return { ok: true, filters: { regime: regimeRaw, linked: linked.value, q } };
}
/** Join orbit catalog entries with attitude fleet nodes by satId. */
function joinCatalogAndFleet(entries, fleet) {
    const byId = new Map();
    for (const node of fleet) {
        if (node && node.satId)
            byId.set(String(node.satId), node);
    }
    return entries.map((entry) => {
        const satId = String(entry.satId ?? '').trim();
        const node = byId.get(satId);
        const orbit = parseOrbitElements(entry);
        const updated = entry.updatedAt instanceof Date ? entry.updatedAt.toISOString() : String(entry.updatedAt ?? '');
        return {
            satId,
            name: String(entry.name ?? ''),
            noradId: entry.satnum != null ? String(entry.satnum) : '',
            regime: orbit.regime,
            inclinationDeg: orbit.inclinationDeg,
            meanMotionRevDay: orbit.meanMotionRevDay,
            fleetLinked: Boolean(node),
            fleetOnline: Boolean(node && node.online === true),
            adcsMode: node && node.telemetry && node.telemetry.mode ? String(node.telemetry.mode) : '',
            engineKind: node && node.engine ? String(node.engine) : '',
            updatedAt: updated,
        };
    });
}
/** Filter joined orbit/fleet rows by regime, fleet linkage, and search keyword. */
function filterCatalogRows(rows, filters) {
    const needle = filters.q.toLowerCase();
    return rows.filter((row) => {
        if (filters.regime && row.regime !== filters.regime)
            return false;
        if (filters.linked !== null && row.fleetLinked !== filters.linked)
            return false;
        if (!needle)
            return true;
        const hay = `${row.satId} ${row.name} ${row.noradId} ${row.regime} ${row.adcsMode} ${row.engineKind}`.toLowerCase();
        return hay.includes(needle);
    });
}
/** Summarize filtered catalog counts, live fleet linkage, regime distribution, and ADCS modes. */
function summarizeCatalogRows(rows) {
    const byRegime = { leo: 0, meo: 0, geo: 0, heo: 0, unknown: 0 };
    const byMode = {};
    let linkedCount = 0;
    let onlineCount = 0;
    for (const row of rows) {
        byRegime[row.regime] += 1;
        if (row.fleetLinked)
            linkedCount += 1;
        if (row.fleetOnline)
            onlineCount += 1;
        if (row.adcsMode)
            byMode[row.adcsMode] = (byMode[row.adcsMode] || 0) + 1;
    }
    return { total: rows.length, linkedCount, onlineCount, byRegime, byMode };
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
function rowToCsvLine(row) {
    const values = {
        sat_id: row.satId,
        name: row.name,
        norad_id: row.noradId,
        regime: row.regime,
        inclination_deg: row.inclinationDeg ?? '',
        mean_motion_rev_day: row.meanMotionRevDay ?? '',
        fleet_linked: row.fleetLinked ? 'true' : 'false',
        fleet_online: row.fleetOnline ? 'true' : 'false',
        adcs_mode: row.adcsMode,
        engine_kind: row.engineKind,
        updated_at: row.updatedAt,
    };
    return CSV_COLUMNS.map((col) => csvCell(values[col])).join(',');
}
/** Serialize joined catalog and fleet rows to RFC-4180 CRLF CSV. */
function catalogRowsToCsv(rows) {
    return `${[CSV_COLUMNS.join(','), ...rows.map(rowToCsvLine)].join('\r\n')}\r\n`;
}
/** Build an allowlisted, credential-free JSON export payload of filtered Sat Ops catalog entries. */
function buildCatalogJsonExport(rows, filters, exportedAt) {
    return {
        schema: 'oshal.sat-ops.catalog.v1',
        exportedAt: exportedAt || new Date().toISOString(),
        filters: { regime: filters.regime, linked: filters.linked, q: filters.q },
        summary: summarizeCatalogRows(rows),
        satellites: rows.map((r) => ({
            satId: r.satId,
            name: r.name,
            noradId: r.noradId,
            regime: r.regime,
            inclinationDeg: r.inclinationDeg,
            meanMotionRevDay: r.meanMotionRevDay,
            fleetLinked: r.fleetLinked,
            fleetOnline: r.fleetOnline,
            adcsMode: r.adcsMode,
            engineKind: r.engineKind,
            updatedAt: r.updatedAt,
        })),
    };
}
function sendBodyWithParity(req, res, contentType, body, count, attachmentFilename) {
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
async function loadFilteredCatalog(req, res, deps) {
    const parsed = parseCatalogExportFilters(req.query);
    if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return null;
    }
    const [entries, fleet] = await Promise.all([deps.listCatalog(), deps.listFleet()]);
    const joined = joinCatalogAndFleet(entries, fleet);
    return { filters: parsed.filters, rows: filterCatalogRows(joined, parsed.filters) };
}
/** Mount GET/HEAD /catalog/{summary,export.csv,export.json} and GET /assets/catalog-export.mjs. */
function registerSatCatalogExportRoutes(router, deps) {
    router.get('/assets/catalog-export.mjs', (_req, res) => {
        const file = deps.resolveToolFile('catalog-export.mjs');
        if (!fs_1.default.existsSync(file)) {
            res.status(404).send('Module not found');
            return;
        }
        res.type('application/javascript; charset=utf-8').send(fs_1.default.readFileSync(file, 'utf8'));
    });
    mountGetAndHead(router, '/catalog/summary', async (req, res) => {
        const loaded = await loadFilteredCatalog(req, res, deps);
        if (!loaded)
            return;
        const body = JSON.stringify({ filters: loaded.filters, summary: summarizeCatalogRows(loaded.rows), satellites: loaded.rows });
        sendBodyWithParity(req, res, 'application/json; charset=utf-8', body, loaded.rows.length);
    });
    mountGetAndHead(router, '/catalog/export.csv', async (req, res) => {
        const loaded = await loadFilteredCatalog(req, res, deps);
        if (!loaded)
            return;
        const body = catalogRowsToCsv(loaded.rows);
        sendBodyWithParity(req, res, 'text/csv; charset=utf-8', body, loaded.rows.length, 'sat-ops-catalog.csv');
    });
    mountGetAndHead(router, '/catalog/export.json', async (req, res) => {
        const loaded = await loadFilteredCatalog(req, res, deps);
        if (!loaded)
            return;
        const body = JSON.stringify(buildCatalogJsonExport(loaded.rows, loaded.filters), null, 2);
        sendBodyWithParity(req, res, 'application/json; charset=utf-8', body, loaded.rows.length, 'sat-ops-catalog.json');
    });
}
