"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MAX_PLAN_SEARCH_LEN = exports.PLAN_FEASIBLE_FILTERS = exports.PLAN_TOPOLOGY_FILTERS = void 0;
exports.hasOverrideHeader = hasOverrideHeader;
exports.scrubRelayText = scrubRelayText;
exports.csvCell = csvCell;
exports.parsePlanExportQuery = parsePlanExportQuery;
exports.planTopology = planTopology;
exports.projectPlanRecord = projectPlanRecord;
exports.filterPlanRows = filterPlanRows;
exports.computePlanCounts = computePlanCounts;
exports.plansToCsv = plansToCsv;
exports.buildPlansJsonExport = buildPlansJsonExport;
exports.plansToMarkdown = plansToMarkdown;
exports.registerPlanExportRoutes = registerPlanExportRoutes;
const plan_store_1 = require("./plan-store");
/** @description Allowlisted topology query values. */
exports.PLAN_TOPOLOGY_FILTERS = ['all', 'corridor', 'tree', 'lattice'];
/** @description Allowlisted feasibility query values. */
exports.PLAN_FEASIBLE_FILTERS = ['all', 'yes', 'no'];
/** @description Maximum search query length accepted by summary/export routes. */
exports.MAX_PLAN_SEARCH_LEN = 100;
const FORMULA_LEAD = /^[\s\u0000-\u001f]*[=+\-@\t\r]/;
const ALLOWED_QUERY_KEYS = new Set(['topology', 'feasible', 'q']);
const OVERRIDE_HEADERS = [
    'x-oshal-owner', 'x-owner', 'x-user-sub', 'x-caller-sub',
    'x-actor-sub', 'x-forwarded-user', 'x-impersonate-user',
];
const CSV_HEADERS = [
    'plan_id', 'title', 'topology', 'transport', 'radios_per_relay', 'feasible',
    'path_length_m', 'hops', 'hop_m', 'relays_needed', 'spares_available',
    'per_hop_margin_db', 'end_to_end_kbps', 'last_verdict', 'tip_outage_s',
    'min_hop_margin_db', 'created_at', 'updated_at',
];
/** @description Return true when request headers attempt to override the authenticated caller. */
function hasOverrideHeader(req) {
    const headers = req && req.headers ? req.headers : {};
    return OVERRIDE_HEADERS.some((name) => {
        const val = headers[name];
        return val !== undefined && String(val).trim() !== '';
    });
}
/** @description Scrub accidental bearer tokens, PSKs, API keys, and embedded URL credentials from exported text. */
function scrubRelayText(value) {
    return String(value === null || value === undefined ? '' : value)
        .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [redacted]')
        .replace(/\b(?:psk|token|api_key|secret)\s*[:=]\s*[^\s,;]+/gi, '[redacted-secret]')
        .replace(/(https?:\/\/)([^/\s:@]+):([^/\s@]+)@/gi, '$1[redacted]@');
}
/**
 * @description Format one RFC 4180 CSV cell while neutralizing spreadsheet formula prefixes.
 * @param value - Cell value.
 * @returns Escaped CSV field text.
 */
function csvCell(value) {
    const raw = value === null || value === undefined ? '' : String(value);
    const safe = FORMULA_LEAD.test(raw) ? `'${raw}` : raw;
    return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
/**
 * @description Parse and validate topology, feasibility, and search filters fail-closed.
 * @param query - Express query object.
 * @returns Validated filter or structured 400 refusal.
 */
function parsePlanExportQuery(query) {
    for (const key of Object.keys(query || {})) {
        if (!ALLOWED_QUERY_KEYS.has(key)) {
            return { error: 'unsupported_query_param', message: `unsupported query parameter "${key}"` };
        }
    }
    const rawTopo = query?.topology;
    if (Array.isArray(rawTopo) || (rawTopo !== undefined && typeof rawTopo !== 'string')) {
        return { error: 'invalid_topology', message: 'topology must be a single string value', allowed: exports.PLAN_TOPOLOGY_FILTERS };
    }
    const topology = (rawTopo ?? 'all').trim().toLowerCase() || 'all';
    if (!exports.PLAN_TOPOLOGY_FILTERS.includes(topology)) {
        return { error: 'invalid_topology', message: `unsupported topology filter "${topology}"`, allowed: exports.PLAN_TOPOLOGY_FILTERS };
    }
    const rawFeas = query?.feasible;
    if (Array.isArray(rawFeas) || (rawFeas !== undefined && typeof rawFeas !== 'string')) {
        return { error: 'invalid_feasible', message: 'feasible must be a single string value', allowed: exports.PLAN_FEASIBLE_FILTERS };
    }
    const feasible = (rawFeas ?? 'all').trim().toLowerCase() || 'all';
    if (!exports.PLAN_FEASIBLE_FILTERS.includes(feasible)) {
        return { error: 'invalid_feasible', message: `unsupported feasible filter "${feasible}"`, allowed: exports.PLAN_FEASIBLE_FILTERS };
    }
    const rawQ = query?.q;
    if (Array.isArray(rawQ) || (rawQ !== undefined && typeof rawQ !== 'string')) {
        return { error: 'invalid_query', message: 'q must be a single string value' };
    }
    const q = (rawQ ?? '').trim();
    if (q.length > exports.MAX_PLAN_SEARCH_LEN) {
        return { error: 'invalid_query', message: `q must be at most ${exports.MAX_PLAN_SEARCH_LEN} characters` };
    }
    return { topology: topology, feasible: feasible, q };
}
/** @description Determine a saved plan's topology shape from its sized plan object. */
function planTopology(row) {
    const plan = row.plan;
    if (plan && plan.lattice)
        return 'lattice';
    if (plan && plan.tree)
        return 'tree';
    return 'corridor';
}
function finiteOrNull(value) {
    if (value === null || value === undefined || value === '')
        return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
}
function isoTime(value) {
    if (value instanceof Date)
        return value.toISOString();
    return value === null || value === undefined ? '' : String(value);
}
/**
 * @description Project one stored plan row into an owner-free export/summary record.
 * @param row - Stored plan list row (owner_sub is intentionally omitted).
 * @returns Owner-free projected record.
 */
function projectPlanRecord(row) {
    const plan = (row.plan ?? {});
    const spec = (row.spec ?? {});
    const transportObj = plan.transport && typeof plan.transport === 'object' ? plan.transport : null;
    const metrics = row.last_metrics && typeof row.last_metrics === 'object' ? row.last_metrics : null;
    return {
        planId: String(row.plan_id ?? ''),
        title: scrubRelayText(row.title ?? ''),
        topology: planTopology(row),
        transport: typeof spec.transport === 'string' ? spec.transport : '',
        transportName: transportObj && typeof transportObj.name === 'string' ? transportObj.name : '',
        radiosPerRelay: spec.radiosPerRelay === 2 ? 2 : 1,
        feasible: plan.feasible === true,
        pathLengthM: finiteOrNull(plan.pathLengthM),
        hops: finiteOrNull(plan.hops),
        hopM: finiteOrNull(plan.hopM),
        relaysNeeded: finiteOrNull(plan.relaysNeeded),
        sparesAvailable: finiteOrNull(plan.sparesAvailable),
        perHopMarginDb: finiteOrNull(plan.perHopMarginDb),
        endToEndKbps: finiteOrNull(plan.endToEndKbps),
        lastVerdict: metrics && typeof metrics.verdict === 'string' ? metrics.verdict : null,
        tipOutageS: metrics ? finiteOrNull(metrics.tipOutageS) : null,
        minHopMarginDb: metrics ? finiteOrNull(metrics.minHopMarginDb) : null,
        createdAt: isoTime(row.created_at),
        updatedAt: isoTime(row.updated_at),
    };
}
/**
 * @description Filter owner-scoped plan rows by validated topology, feasibility, and search text.
 * @param rows - Owner-scoped plan list rows.
 * @param filter - Validated export filter.
 * @returns Matching rows in original order.
 */
function filterPlanRows(rows, filter) {
    const needle = filter.q.toLowerCase();
    return rows.filter((row) => {
        const topo = planTopology(row);
        if (filter.topology !== 'all' && topo !== filter.topology)
            return false;
        const ok = Boolean(row.plan && row.plan.feasible === true);
        if (filter.feasible === 'yes' && !ok)
            return false;
        if (filter.feasible === 'no' && ok)
            return false;
        if (!needle)
            return true;
        const verdict = row.last_metrics && typeof row.last_metrics.verdict === 'string' ? row.last_metrics.verdict : '';
        const transport = row.spec && typeof row.spec.transport === 'string' ? row.spec.transport : '';
        const hay = `${row.plan_id} ${row.title} ${topo} ${transport} ${verdict}`.toLowerCase();
        return hay.includes(needle);
    });
}
/**
 * @description Compute aggregate counts over an owner's saved relay plans.
 * @param allRows - All owner rows.
 * @param filteredRows - Rows matching the active filter.
 * @returns Aggregate summary counts.
 */
function computePlanCounts(allRows, filteredRows) {
    const byTopology = { corridor: 0, tree: 0, lattice: 0 };
    const byVerdict = { held: 0, restored: 0, degraded: 0, lost: 0, unrun: 0 };
    let feasibleCount = 0;
    for (const row of allRows) {
        byTopology[planTopology(row)] += 1;
        if (row.plan && row.plan.feasible === true)
            feasibleCount += 1;
        const v = row.last_metrics && typeof row.last_metrics.verdict === 'string' ? row.last_metrics.verdict : null;
        if (v === 'held' || v === 'restored' || v === 'degraded' || v === 'lost')
            byVerdict[v] += 1;
        else
            byVerdict.unrun += 1;
    }
    return {
        total: allRows.length,
        filtered: filteredRows.length,
        feasibleCount,
        infeasibleCount: allRows.length - feasibleCount,
        byTopology,
        byVerdict,
    };
}
/**
 * @description Serialize projected plan records into RFC 4180 CSV with CRLF line endings.
 * @param records - Projected owner-free plan records.
 * @returns CSV document text.
 */
function plansToCsv(records) {
    const lines = [CSV_HEADERS.join(',')];
    for (const r of records) {
        lines.push([
            r.planId, r.title, r.topology, r.transport, r.radiosPerRelay, r.feasible ? 'true' : 'false',
            r.pathLengthM ?? '', r.hops ?? '', r.hopM ?? '', r.relaysNeeded ?? '', r.sparesAvailable ?? '',
            r.perHopMarginDb ?? '', r.endToEndKbps ?? '', r.lastVerdict ?? '', r.tipOutageS ?? '',
            r.minHopMarginDb ?? '', r.createdAt, r.updatedAt,
        ].map(csvCell).join(','));
    }
    return `${lines.join('\r\n')}\r\n`;
}
/**
 * @description Build the owner-free JSON export envelope for saved relay plans.
 * @param allRows - All owner plan rows.
 * @param filteredRows - Filtered plan rows.
 * @param filter - Applied filter.
 * @param exportedAt - ISO export timestamp.
 * @returns JSON export document.
 */
function buildPlansJsonExport(allRows, filteredRows, filter, exportedAt = new Date().toISOString()) {
    return {
        schemaVersion: 1,
        app: 'drone-relay',
        simulated: true,
        exportedAt,
        filter,
        summary: computePlanCounts(allRows, filteredRows),
        plans: filteredRows.map(projectPlanRecord),
    };
}
function mdCell(value) {
    return String(value === null || value === undefined ? '—' : value)
        .replace(/\r\n|\r|\n/g, ' ')
        .replace(/\|/g, '\\|')
        .trim() || '—';
}
/**
 * @description Build an owner-free Markdown fleet readiness brief over matching saved relay plans.
 * @param allRows - All owner plan rows.
 * @param filteredRows - Filtered plan rows.
 * @param filter - Applied filter.
 * @param exportedAt - ISO export timestamp.
 * @returns Markdown brief document.
 */
function plansToMarkdown(allRows, filteredRows, filter, exportedAt = new Date().toISOString()) {
    const summary = computePlanCounts(allRows, filteredRows);
    const records = filteredRows.map(projectPlanRecord);
    const lines = [
        '# Drone Relay — Saved Chains Brief',
        '',
        `- Exported: ${exportedAt}`,
        '- Posture: simulated only — nothing here flies',
        `- Filter: topology=${filter.topology}, feasible=${filter.feasible}${filter.q ? `, q=${scrubRelayText(filter.q)}` : ''}`,
        `- Summary: ${summary.filtered} of ${summary.total} chains shown (${summary.feasibleCount} feasible, ${summary.infeasibleCount} infeasible; corridors=${summary.byTopology.corridor}, trees=${summary.byTopology.tree}, lattices=${summary.byTopology.lattice})`,
        '',
        '| Chain | Shape | Radio | Radios | Feasible | Relays | Hop (m) | Margin (dB) | Last Verdict |',
        '| --- | --- | --- | ---: | --- | ---: | ---: | ---: | --- |',
    ];
    if (!records.length) {
        lines.push('| _No matching chains_ | — | — | — | — | — | — | — | — |');
    }
    else {
        for (const r of records) {
            lines.push(`| ${mdCell(r.title)} | ${r.topology} | ${mdCell(r.transportName || r.transport)} | ${r.radiosPerRelay} | ${r.feasible ? 'yes' : 'no'} | ${r.relaysNeeded ?? '—'} | ${r.hopM !== null ? r.hopM.toFixed(0) : '—'} | ${r.perHopMarginDb !== null ? r.perHopMarginDb.toFixed(1) : '—'} | ${mdCell(r.lastVerdict ?? 'unrun')} |`);
        }
    }
    return `${lines.join('\n')}\n`;
}
function setPrivateNoSniff(res, attachment) {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (attachment)
        res.setHeader('Content-Disposition', `attachment; filename="${attachment}"`);
}
async function loadFiltered(pool, req, res) {
    if (hasOverrideHeader(req)) {
        res.status(400).json({ error: 'caller_override_refused', message: 'caller override headers are not permitted' });
        return null;
    }
    const parsed = parsePlanExportQuery(req.query);
    if ('error' in parsed) {
        res.status(400).json(parsed);
        return null;
    }
    const allRows = await (0, plan_store_1.listPlans)(pool, req.relaySub);
    return { allRows, filteredRows: filterPlanRows(allRows, parsed), filter: parsed };
}
/**
 * @description Register owner-scoped plan summary and CSV/JSON/Markdown attachment export routes.
 * Must be registered BEFORE `/plans/:planId` so Express matches static paths first.
 * @param router - Plan router (already guarded by callerSub middleware).
 * @param pool - Owner-scoped database pool.
 * @returns void
 */
function registerPlanExportRoutes(router, pool) {
    router.get('/plans/summary', async (req, res) => {
        const data = await loadFiltered(pool, req, res);
        if (!data)
            return;
        setPrivateNoSniff(res);
        res.json({
            app: 'drone-relay',
            simulated: true,
            filter: data.filter,
            summary: computePlanCounts(data.allRows, data.filteredRows),
            plans: data.filteredRows.map(projectPlanRecord),
        });
    });
    router.get('/plans/export.csv', async (req, res) => {
        const data = await loadFiltered(pool, req, res);
        if (!data)
            return;
        setPrivateNoSniff(res, 'drone-relay-plans.csv');
        res.type('text/csv; charset=utf-8').send(plansToCsv(data.filteredRows.map(projectPlanRecord)));
    });
    router.get('/plans/export.json', async (req, res) => {
        const data = await loadFiltered(pool, req, res);
        if (!data)
            return;
        setPrivateNoSniff(res, 'drone-relay-plans.json');
        const payload = buildPlansJsonExport(data.allRows, data.filteredRows, data.filter);
        res.type('application/json; charset=utf-8').send(`${JSON.stringify(payload, null, 2)}\n`);
    });
    router.get('/plans/export.md', async (req, res) => {
        const data = await loadFiltered(pool, req, res);
        if (!data)
            return;
        setPrivateNoSniff(res, 'drone-relay-plans.md');
        res.type('text/markdown; charset=utf-8').send(plansToMarkdown(data.allRows, data.filteredRows, data.filter));
    });
}
//# sourceMappingURL=plan-export.js.map