"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.VALID_RUN_MEDIA = exports.VALID_VEHICLE_STAGES = void 0;
exports.formatRunResultSummary = formatRunResultSummary;
exports.parseVehicleExportFilters = parseVehicleExportFilters;
exports.parseRunExportFilters = parseRunExportFilters;
exports.filterVehiclePortfolioRows = filterVehiclePortfolioRows;
exports.summarizeVehiclePortfolio = summarizeVehiclePortfolio;
exports.filterDisplayableRunRows = filterDisplayableRunRows;
exports.csvCell = csvCell;
exports.vehiclePortfolioToCsv = vehiclePortfolioToCsv;
exports.vehicleRunsToCsv = vehicleRunsToCsv;
exports.hasOverrideHeader = hasOverrideHeader;
exports.scrubOceanText = scrubOceanText;
exports.parseStrictVehicleExportFilters = parseStrictVehicleExportFilters;
exports.parseStrictRunExportFilters = parseStrictRunExportFilters;
exports.buildVehiclePortfolioJsonExport = buildVehiclePortfolioJsonExport;
exports.buildVehicleRunsJsonExport = buildVehicleRunsJsonExport;
exports.registerVehiclePortfolioStaticRoutes = registerVehiclePortfolioStaticRoutes;
exports.registerVehicleRunsExportRoute = registerVehicleRunsExportRoute;
exports.VALID_VEHICLE_STAGES = ['concept', 'sized', 'parts-complete', 'fabricable', 'built'];
exports.VALID_RUN_MEDIA = ['seawater', 'air', 'vacuum'];
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const VEHICLE_CSV_COLUMNS = [
    'vehicle_id', 'name', 'kind', 'stage', 'stop_angle_deg', 'tether_length_m',
    'displayable_runs', 'withheld_runs', 'open_limits', 'created_at', 'updated_at',
];
const RUN_CSV_COLUMNS = [
    'sequence', 'run_id', 'medium_id', 'plant', 'vector_fingerprint',
    'engine_package', 'engine_version', 'routes_build_hash', 'result_summary', 'created_at',
];
function firstQueryValue(raw) {
    if (Array.isArray(raw))
        return typeof raw[0] === 'string' ? raw[0] : '';
    return typeof raw === 'string' ? raw : '';
}
function asNumber(value) {
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
}
/** @description Format one run's concise result summary matching explorer.js runSummary(). */
function formatRunResultSummary(result) {
    const r = result && typeof result === 'object' ? result : {};
    const figures = r.figures;
    if (figures && typeof figures === 'object') {
        const km = asNumber(figures.kmPerYear);
        const kn = asNumber(figures.meanKnots);
        return `${km !== null ? km.toFixed(0) : '—'} km/year, ${kn !== null ? kn.toFixed(2) : '—'} kn`;
    }
    const fall = r.fall;
    if (fall && typeof fall === 'object') {
        const h = asNumber(fall.dropHeightM);
        const t = asNumber(fall.fallTimeS);
        const g = asNumber(fall.gMagnitudeMps2);
        return `fell ${h !== null ? h.toFixed(2) : '—'} m in ${t !== null ? t.toFixed(3) : '—'} s at ${g !== null ? g.toFixed(2) : '—'} m/s^2`;
    }
    return 'recorded';
}
/** @description Parse and validate portfolio filter query parameters. */
function parseVehicleExportFilters(query) {
    const rawStage = firstQueryValue(query.stage).trim().toLowerCase();
    const q = firstQueryValue(query.q).trim();
    if (q.length > 120)
        return { ok: false, error: 'q must be 120 characters or fewer' };
    let stage = null;
    if (rawStage && rawStage !== 'all') {
        if (!exports.VALID_VEHICLE_STAGES.includes(rawStage)) {
            return { ok: false, error: `stage must be one of: ${exports.VALID_VEHICLE_STAGES.join(', ')}` };
        }
        stage = rawStage;
    }
    return { ok: true, filters: { stage, q } };
}
/** @description Parse and validate per-vehicle run export filter query parameters. */
function parseRunExportFilters(query) {
    const rawMedium = firstQueryValue(query.medium).trim().toLowerCase();
    const q = firstQueryValue(query.q).trim();
    if (q.length > 120)
        return { ok: false, error: 'q must be 120 characters or fewer' };
    let medium = null;
    if (rawMedium && rawMedium !== 'all') {
        if (!exports.VALID_RUN_MEDIA.includes(rawMedium)) {
            return { ok: false, error: `medium must be one of: ${exports.VALID_RUN_MEDIA.join(', ')}` };
        }
        medium = rawMedium;
    }
    return { ok: true, filters: { medium, q } };
}
/** @description Filter owner-scoped vehicle portfolio rows by stage and free-text query. */
function filterVehiclePortfolioRows(rows, filters) {
    const needle = filters.q.toLowerCase();
    return rows.filter((row) => {
        if (filters.stage && row.stage !== filters.stage)
            return false;
        if (!needle)
            return true;
        const hay = `${row.vehicleId} ${row.name} ${row.kind} ${row.stage}`.toLowerCase();
        return hay.includes(needle);
    });
}
/** @description Summarize owner-scoped marine vehicles across ADR-160 stages. */
function summarizeVehiclePortfolio(allRows, filteredRows) {
    const byStage = {
        concept: 0, sized: 0, 'parts-complete': 0, fabricable: 0, built: 0,
    };
    let sizedCount = 0;
    let totalDisplayableRuns = 0;
    let openBlockingLimits = 0;
    for (const row of allRows) {
        if (row.stage in byStage)
            byStage[row.stage] += 1;
        if (row.stage !== 'concept')
            sizedCount += 1;
        totalDisplayableRuns += row.displayableRuns;
        openBlockingLimits += row.openBlockingLimits;
    }
    return {
        total: allRows.length,
        filteredCount: filteredRows.length,
        sizedCount,
        totalDisplayableRuns,
        openBlockingLimits,
        byStage,
    };
}
/** @description Filter displayable vehicle runs by medium and free-text query. */
function filterDisplayableRunRows(runs, filters) {
    const needle = filters.q.toLowerCase();
    return runs.filter((run) => {
        if (filters.medium && run.mediumId.toLowerCase() !== filters.medium)
            return false;
        if (!needle)
            return true;
        const hay = `${run.sequence} ${run.mediumId} ${run.plant} ${run.enginePackage} ${run.engineVersion} ${run.resultSummary}`.toLowerCase();
        return hay.includes(needle);
    });
}
/** @description Escape a single RFC-4180 CSV cell with spreadsheet formula neutralization. */
function csvCell(value) {
    const raw = value === null || value === undefined ? '' : String(value);
    const cleaned = raw.replace(/\r\n|\r|\n/g, ' ');
    const safe = /^[=+\-@\t]/.test(cleaned.trimStart()) ? `'${cleaned}` : cleaned;
    return /[",]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
/** @description Serialize filtered marine vehicle portfolio rows to CRLF RFC-4180 CSV. */
function vehiclePortfolioToCsv(rows) {
    const lines = [VEHICLE_CSV_COLUMNS.join(',')];
    for (const row of rows) {
        lines.push([
            row.vehicleId,
            row.name,
            row.kind,
            row.stage,
            row.stopAngleDeg === null ? '' : row.stopAngleDeg.toFixed(1),
            row.tetherLengthM === null ? '' : row.tetherLengthM.toFixed(3),
            row.displayableRuns,
            row.withheldRuns,
            row.openLimits,
            row.createdAt,
            row.updatedAt,
        ].map(csvCell).join(','));
    }
    return `${lines.join('\r\n')}\r\n`;
}
/** @description Serialize filtered displayable vehicle runs to CRLF RFC-4180 CSV. */
function vehicleRunsToCsv(runs) {
    const lines = [RUN_CSV_COLUMNS.join(',')];
    for (const run of runs) {
        lines.push([
            run.sequence,
            run.runId,
            run.mediumId,
            run.plant,
            run.vectorFingerprint,
            run.enginePackage,
            run.engineVersion,
            run.routesBuildHash,
            run.resultSummary,
            run.createdAt,
        ].map(csvCell).join(','));
    }
    return `${lines.join('\r\n')}\r\n`;
}
const OVERRIDE_HEADERS = [
    'x-oshal-owner', 'x-owner', 'x-user-sub', 'x-caller-sub',
    'x-actor-sub', 'x-forwarded-user', 'x-impersonate-user',
];
const ALLOWED_VEHICLE_QUERY_KEYS = new Set(['stage', 'q']);
const ALLOWED_RUN_QUERY_KEYS = new Set(['medium', 'q']);
/** @description Return true when request headers attempt to impersonate another caller. */
function hasOverrideHeader(req) {
    const headers = req && req.headers ? req.headers : {};
    return OVERRIDE_HEADERS.some((name) => {
        const val = headers[name];
        return val !== undefined && String(val).trim() !== '';
    });
}
/** @description Scrub accidental bearer/token strings from exported marine vehicle or run text. */
function scrubOceanText(value) {
    return String(value === null || value === undefined ? '' : value)
        .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [redacted]')
        .replace(/\b(?:token|api_key|secret)\s*[:=]\s*[^\s,;]+/gi, '[redacted-secret]');
}
/** @description Strictly validate vehicle JSON export query params, refusing unknown or duplicate keys. */
function parseStrictVehicleExportFilters(query) {
    for (const [key, val] of Object.entries(query || {})) {
        if (!ALLOWED_VEHICLE_QUERY_KEYS.has(key))
            return { ok: false, error: `unsupported query parameter: ${key}` };
        if (Array.isArray(val))
            return { ok: false, error: `query parameter ${key} must be a single value` };
    }
    return parseVehicleExportFilters(query || {});
}
/** @description Strictly validate run JSON export query params, refusing unknown or duplicate keys. */
function parseStrictRunExportFilters(query) {
    for (const [key, val] of Object.entries(query || {})) {
        if (!ALLOWED_RUN_QUERY_KEYS.has(key))
            return { ok: false, error: `unsupported query parameter: ${key}` };
        if (Array.isArray(val))
            return { ok: false, error: `query parameter ${key} must be a single value` };
    }
    return parseRunExportFilters(query || {});
}
/** @description Build an allowlisted, owner-free JSON export of marine vehicles and stage summary. */
function buildVehiclePortfolioJsonExport(allRows, filteredRows, filters, exportedAt = new Date().toISOString()) {
    return {
        schemaVersion: 1,
        app: 'ocean-lab',
        exportedAt,
        filters,
        summary: summarizeVehiclePortfolio(allRows, filteredRows),
        vehicles: filteredRows.map((row) => ({
            vehicleId: String(row.vehicleId),
            name: scrubOceanText(row.name),
            kind: String(row.kind),
            stage: String(row.stage),
            stopAngleDeg: row.stopAngleDeg,
            tetherLengthM: row.tetherLengthM,
            displayableRuns: row.displayableRuns,
            withheldRuns: row.withheldRuns,
            openLimits: row.openLimits,
            openBlockingLimits: row.openBlockingLimits,
            createdAt: String(row.createdAt),
            updatedAt: String(row.updatedAt),
        })),
    };
}
/** @description Build an allowlisted, owner-free JSON export of ADR-160 D5 displayable vehicle runs. */
function buildVehicleRunsJsonExport(vehicleId, vehicleName, runs, withheldCount, filters, exportedAt = new Date().toISOString()) {
    return {
        schemaVersion: 1,
        app: 'ocean-lab',
        exportedAt,
        vehicleId: String(vehicleId),
        vehicleName: scrubOceanText(vehicleName),
        filters,
        displayableCount: runs.length,
        withheldCount,
        runs: runs.map((r) => ({
            sequence: r.sequence,
            runId: String(r.runId),
            mediumId: String(r.mediumId),
            plant: scrubOceanText(r.plant),
            vectorFingerprint: String(r.vectorFingerprint),
            enginePackage: String(r.enginePackage),
            engineVersion: String(r.engineVersion),
            routesBuildHash: String(r.routesBuildHash),
            resultSummary: scrubOceanText(r.resultSummary),
            createdAt: String(r.createdAt),
        })),
    };
}
function sendPortfolioModule(packageDir, res) {
    const filePath = node_path_1.default.join(packageDir, 'tools', 'explorer-portfolio-export.mjs');
    if (!node_fs_1.default.existsSync(filePath)) {
        res.status(404).json({ error: 'portfolio_export_asset_not_found' });
        return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.type('application/javascript; charset=utf-8').send(node_fs_1.default.readFileSync(filePath, 'utf8'));
}
function registerPortfolioJsonRoute(router, deps) {
    router.get('/export.json', deps.guard('GET /vehicles/export.json', async (req, res, sub) => {
        res.setHeader('Cache-Control', 'private, no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        if (hasOverrideHeader(req)) {
            res.status(400).json({ error: 'caller_override_refused' });
            return;
        }
        const parsed = parseStrictVehicleExportFilters((req.query || {}));
        if (!parsed.ok) {
            res.status(400).json({ error: parsed.error });
            return;
        }
        const allRows = await deps.listPortfolioRows(sub);
        const filtered = filterVehiclePortfolioRows(allRows, parsed.filters);
        res.setHeader('Content-Disposition', 'attachment; filename="ocean-lab-vehicles.json"');
        res.type('application/json; charset=utf-8').send(`${JSON.stringify(buildVehiclePortfolioJsonExport(allRows, filtered, parsed.filters), null, 2)}\n`);
    }));
}
/** @description Register static portfolio routes (MUST mount before GET /:id). */
function registerVehiclePortfolioStaticRoutes(router, deps) {
    router.get('/portfolio-export.mjs', (_req, res) => {
        sendPortfolioModule(deps.packageDir, res);
    });
    router.get('/summary', deps.guard('GET /vehicles/summary', async (req, res, sub) => {
        const parsed = parseVehicleExportFilters((req.query || {}));
        if (!parsed.ok) {
            res.status(400).json({ error: parsed.error });
            return;
        }
        const allRows = await deps.listPortfolioRows(sub);
        const filtered = filterVehiclePortfolioRows(allRows, parsed.filters);
        res.setHeader('Cache-Control', 'no-store');
        res.json({
            ...summarizeVehiclePortfolio(allRows, filtered),
            filters: parsed.filters,
            vehicles: filtered,
        });
    }));
    router.get('/export.csv', deps.guard('GET /vehicles/export.csv', async (req, res, sub) => {
        const parsed = parseVehicleExportFilters((req.query || {}));
        if (!parsed.ok) {
            res.status(400).json({ error: parsed.error });
            return;
        }
        const allRows = await deps.listPortfolioRows(sub);
        const filtered = filterVehiclePortfolioRows(allRows, parsed.filters);
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Disposition', 'attachment; filename="ocean-lab-vehicles.csv"');
        res.type('text/csv; charset=utf-8').send(vehiclePortfolioToCsv(filtered));
    }));
    registerPortfolioJsonRoute(router, deps);
}
/** @description Register per-vehicle displayable runs CSV and JSON export routes (mounts beside /:id/design.md). */
function registerVehicleRunsExportRoute(router, deps) {
    router.get('/:id/runs/export.csv', deps.guard('GET /vehicles/:id/runs/export.csv', async (req, res, sub) => {
        const parsed = parseRunExportFilters((req.query || {}));
        if (!parsed.ok) {
            res.status(400).json({ error: parsed.error });
            return;
        }
        const owned = await deps.loadOwnedRuns(req, res, sub);
        if (!owned)
            return;
        const filtered = filterDisplayableRunRows(owned.runs, parsed.filters);
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('X-Ocean-Lab-Withheld-Runs', String(owned.withheldCount));
        res.setHeader('Content-Disposition', 'attachment; filename="ocean-lab-runs.csv"');
        res.type('text/csv; charset=utf-8').send(vehicleRunsToCsv(filtered));
    }));
    router.get('/:id/runs/export.json', deps.guard('GET /vehicles/:id/runs/export.json', async (req, res, sub) => {
        res.setHeader('Cache-Control', 'private, no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        if (hasOverrideHeader(req)) {
            res.status(400).json({ error: 'caller_override_refused' });
            return;
        }
        const parsed = parseStrictRunExportFilters((req.query || {}));
        if (!parsed.ok) {
            res.status(400).json({ error: parsed.error });
            return;
        }
        const owned = await deps.loadOwnedRuns(req, res, sub);
        if (!owned)
            return;
        const filtered = filterDisplayableRunRows(owned.runs, parsed.filters);
        res.setHeader('X-Ocean-Lab-Withheld-Runs', String(owned.withheldCount));
        res.setHeader('Content-Disposition', 'attachment; filename="ocean-lab-runs.json"');
        const payload = buildVehicleRunsJsonExport(owned.vehicleId, owned.name, filtered, owned.withheldCount, parsed.filters);
        res.type('application/json; charset=utf-8').send(`${JSON.stringify(payload, null, 2)}\n`);
    }));
}
