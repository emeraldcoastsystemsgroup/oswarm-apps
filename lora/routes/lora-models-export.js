"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.VALID_MODEL_STATUSES = void 0;
exports.parseModelExportFilters = parseModelExportFilters;
exports.filterLoraModels = filterLoraModels;
exports.summarizeLoraModels = summarizeLoraModels;
exports.csvCell = csvCell;
exports.loraModelsToCsv = loraModelsToCsv;
exports.hasOverrideHeader = hasOverrideHeader;
exports.parseStrictModelExportFilters = parseStrictModelExportFilters;
exports.scrubLoraText = scrubLoraText;
exports.buildLoraModelsJsonExport = buildLoraModelsJsonExport;
exports.registerLoraModelsExportRoutes = registerLoraModelsExportRoutes;
exports.VALID_MODEL_STATUSES = ['queued', 'training', 'trained', 'scored', 'failed'];
const CSV_COLUMNS = [
    'subject', 'display_name', 'version', 'status', 'active',
    'overall', 'identity_mean', 'quality_mean', 'min_cell', 'weak_cells',
    'base_model', 'dataset_count', 'network_dim', 'epochs', 'steps',
    'final_loss', 'duration_sec', 'parent_version', 'created_at',
];
function toFiniteNumber(value) {
    if (value === null || value === undefined || value === '')
        return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
}
function round4(value) {
    return Math.round(value * 10000) / 10000;
}
function parseBoolParam(raw) {
    const s = String(raw ?? '').trim().toLowerCase();
    return s === 'true' || s === '1' || s === 'yes';
}
/** Parse and validate query filters for model summary and CSV export. */
function parseModelExportFilters(query) {
    const subject = String(query.subject ?? '').trim();
    const statusRaw = String(query.status ?? '').trim().toLowerCase();
    if (statusRaw && !exports.VALID_MODEL_STATUSES.includes(statusRaw)) {
        return { ok: false, error: 'invalid_status' };
    }
    const minRaw = String(query.minScore ?? '').trim();
    let minScore = null;
    if (minRaw) {
        const parsed = Number(minRaw);
        if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1) {
            return { ok: false, error: 'invalid_min_score' };
        }
        minScore = parsed;
    }
    return {
        ok: true,
        filters: {
            subject,
            status: statusRaw,
            activeOnly: parseBoolParam(query.activeOnly),
            minScore,
        },
    };
}
/** Filter owner model rows by status, active flag, and minimum overall score. */
function filterLoraModels(models, filters) {
    return models.filter((row) => {
        const status = String(row.status ?? '').trim().toLowerCase();
        if (filters.status && status !== filters.status)
            return false;
        if (filters.activeOnly && !row.active)
            return false;
        if (filters.minScore !== null) {
            const score = toFiniteNumber(row.overall);
            if (score === null || score < filters.minScore)
                return false;
        }
        return true;
    });
}
function meanOf(values) {
    if (!values.length)
        return null;
    return round4(values.reduce((acc, n) => acc + n, 0) / values.length);
}
/** Compute aggregate counts, score averages, best version, and total training time. */
function summarizeLoraModels(models, subject) {
    const byStatus = {
        queued: 0, training: 0, trained: 0, scored: 0, failed: 0, other: 0,
    };
    const overalls = [];
    const identities = [];
    const qualities = [];
    let activeCount = 0;
    let totalDurationSec = 0;
    let bestVersion = null;
    for (const row of models) {
        const st = String(row.status ?? '').trim().toLowerCase();
        if (st in byStatus && st !== 'other')
            byStatus[st] += 1;
        else
            byStatus.other += 1;
        if (row.active)
            activeCount += 1;
        const duration = toFiniteNumber(row.duration_sec);
        if (duration !== null && duration >= 0)
            totalDurationSec += duration;
        const ov = toFiniteNumber(row.overall);
        const id = toFiniteNumber(row.identity_mean);
        const ql = toFiniteNumber(row.quality_mean);
        if (id !== null)
            identities.push(id);
        if (ql !== null)
            qualities.push(ql);
        if (ov !== null) {
            overalls.push(ov);
            const ver = Number(row.version);
            if (Number.isInteger(ver) && (!bestVersion || ov > bestVersion.overall)) {
                bestVersion = { subject: row.subject ? String(row.subject) : subject, version: ver, overall: round4(ov) };
            }
        }
    }
    return {
        subject,
        total: models.length,
        scoredCount: overalls.length,
        activeCount,
        byStatus,
        bestVersion,
        averageOverall: meanOf(overalls),
        averageIdentity: meanOf(identities),
        averageQuality: meanOf(qualities),
        totalDurationSec: Math.round(totalDurationSec),
    };
}
/** Format one RFC-4180 CSV cell and neutralize spreadsheet formula prefixes. */
function csvCell(value) {
    if (value === null || value === undefined)
        return '';
    let text = String(value);
    if (/^[\s]*[=+\-@\t\r]/.test(text)) {
        text = `'${text}`;
    }
    if (/[",\r\n]/.test(text)) {
        return `"${text.replace(/"/g, '""')}"`;
    }
    return text;
}
function formatWeakCells(raw) {
    if (!Array.isArray(raw))
        return '';
    return raw
        .map((entry) => {
        if (entry && typeof entry === 'object' && 'value' in entry) {
            return String(entry.value ?? '').trim();
        }
        return String(entry ?? '').trim();
    })
        .filter(Boolean)
        .join('; ');
}
function rowToCsvLine(row) {
    const values = {
        subject: row.subject ?? '',
        display_name: row.display_name ?? '',
        version: row.version ?? '',
        status: row.status ?? '',
        active: row.active ? 'true' : 'false',
        overall: row.overall ?? '',
        identity_mean: row.identity_mean ?? '',
        quality_mean: row.quality_mean ?? '',
        min_cell: row.min_cell ?? '',
        weak_cells: formatWeakCells(row.weak_cells),
        base_model: row.base_model ?? '',
        dataset_count: row.dataset_count ?? '',
        network_dim: row.network_dim ?? '',
        epochs: row.epochs ?? '',
        steps: row.steps ?? '',
        final_loss: row.final_loss ?? '',
        duration_sec: row.duration_sec ?? '',
        parent_version: row.parent_version ?? '',
        created_at: row.created_at instanceof Date ? row.created_at.toISOString() : (row.created_at ?? ''),
    };
    return CSV_COLUMNS.map((col) => csvCell(values[col])).join(',');
}
/** Serialize LoRA model rows to RFC-4180 CSV with CRLF line endings. */
function loraModelsToCsv(models) {
    const header = CSV_COLUMNS.join(',');
    const lines = models.map(rowToCsvLine);
    return `${[header, ...lines].join('\r\n')}\r\n`;
}
const OVERRIDE_HEADERS = [
    'x-oshal-owner', 'x-owner', 'x-user-sub', 'x-caller-sub',
    'x-actor-sub', 'x-forwarded-user', 'x-impersonate-user',
];
const ALLOWED_QUERY_KEYS = new Set(['subject', 'status', 'activeOnly', 'minScore']);
/** Return true when a request carries any caller-impersonation override header. */
function hasOverrideHeader(req) {
    const headers = req && req.headers ? req.headers : {};
    return OVERRIDE_HEADERS.some((name) => {
        const value = headers[name];
        return value !== undefined && String(value).trim() !== '';
    });
}
/** Strictly validate query parameters for JSON export, rejecting unknown or duplicate keys. */
function parseStrictModelExportFilters(query) {
    for (const [key, value] of Object.entries(query || {})) {
        if (!ALLOWED_QUERY_KEYS.has(key))
            return { ok: false, error: 'unsupported_query_param' };
        if (Array.isArray(value))
            return { ok: false, error: 'duplicate_query_param' };
    }
    return parseModelExportFilters(query || {});
}
/** Scrub bearer tokens, Hugging Face token shapes, and worker/callback secrets from exported text. */
function scrubLoraText(value) {
    return String(value ?? '')
        .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [redacted]')
        .replace(/\bhf_[A-Za-z0-9_-]{8,}\b/g, '[redacted-token]')
        .replace(/\b(?:callback_token|worker_token|hf_token|api_key|psk)\s*[:=]\s*[^\s,;]+/gi, '[redacted-secret]');
}
function safeExportFilename(subject, ext = 'csv') {
    const slug = subject.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
    return slug ? `lora-models-${slug}.${ext}` : `lora-models.${ext}`;
}
/** Build an allowlisted, owner- and credential-free structured JSON snapshot of trained LoRA versions. */
function buildLoraModelsJsonExport(models, filters, subject, exportedAt = new Date().toISOString()) {
    return {
        exportedAt,
        subject,
        filters,
        summary: summarizeLoraModels(models, subject),
        models: models.map((row) => ({
            subject: scrubLoraText(row.subject ?? ''),
            displayName: scrubLoraText(row.display_name ?? ''),
            version: toFiniteNumber(row.version),
            status: String(row.status ?? ''),
            active: Boolean(row.active),
            overall: toFiniteNumber(row.overall),
            identityMean: toFiniteNumber(row.identity_mean),
            qualityMean: toFiniteNumber(row.quality_mean),
            minCell: toFiniteNumber(row.min_cell),
            weakCells: formatWeakCells(row.weak_cells).split('; ').filter(Boolean).map(scrubLoraText),
            baseModel: row.base_model ? scrubLoraText(row.base_model) : null,
            datasetCount: toFiniteNumber(row.dataset_count),
            networkDim: toFiniteNumber(row.network_dim),
            epochs: toFiniteNumber(row.epochs),
            steps: toFiniteNumber(row.steps),
            finalLoss: toFiniteNumber(row.final_loss),
            durationSec: toFiniteNumber(row.duration_sec),
            parentVersion: toFiniteNumber(row.parent_version),
            createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : (row.created_at ? String(row.created_at) : null),
        })),
    };
}
async function loadFilteredModels(req, res, deps, strict = false) {
    const sub = deps.callerSub(req);
    if (!sub) {
        res.status(401).json({ error: 'not_authenticated' });
        return null;
    }
    if (strict && hasOverrideHeader(req)) {
        res.status(400).json({ error: 'caller_override_refused' });
        return null;
    }
    const parsed = strict
        ? parseStrictModelExportFilters(req.query)
        : parseModelExportFilters(req.query);
    if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return null;
    }
    const listed = await deps.listOwnerModels(sub, parsed.filters.subject);
    if (!listed) {
        res.status(404).json({ error: 'character not found' });
        return null;
    }
    return {
        filters: parsed.filters,
        subject: listed.subject,
        models: filterLoraModels(listed.models, parsed.filters),
    };
}
function registerLoraModelsSummaryRoute(router, deps) {
    router.get('/models/summary', async (req, res) => {
        try {
            const loaded = await loadFilteredModels(req, res, deps);
            if (!loaded)
                return;
            res.setHeader('Cache-Control', 'no-store');
            res.json({
                filters: loaded.filters,
                summary: summarizeLoraModels(loaded.models, loaded.subject),
                models: loaded.models,
            });
        }
        catch (err) {
            deps.logger.error({ err }, 'summarize models failed');
            res.status(502).json({ error: err.message });
        }
    });
}
function registerLoraModelsCsvRoute(router, deps) {
    router.get('/models/export.csv', async (req, res) => {
        try {
            const loaded = await loadFilteredModels(req, res, deps);
            if (!loaded)
                return;
            const filename = safeExportFilename(loaded.filters.subject, 'csv');
            res.setHeader('Content-Type', 'text/csv; charset=utf-8');
            res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
            res.setHeader('Cache-Control', 'no-store');
            res.setHeader('X-Content-Type-Options', 'nosniff');
            res.send(loraModelsToCsv(loaded.models));
        }
        catch (err) {
            deps.logger.error({ err }, 'export models csv failed');
            res.status(502).json({ error: err.message });
        }
    });
}
function registerLoraModelsJsonRoute(router, deps) {
    router.get('/models/export.json', async (req, res) => {
        try {
            res.setHeader('Cache-Control', 'private, no-store');
            res.setHeader('X-Content-Type-Options', 'nosniff');
            const loaded = await loadFilteredModels(req, res, deps, true);
            if (!loaded)
                return;
            const filename = safeExportFilename(loaded.filters.subject, 'json');
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
            res.send(`${JSON.stringify(buildLoraModelsJsonExport(loaded.models, loaded.filters, loaded.subject), null, 2)}\n`);
        }
        catch (err) {
            deps.logger.error({ err }, 'export models json failed');
            res.status(502).json({ error: err.message });
        }
    });
}
/** Mount owner-scoped GET/HEAD /models/summary, /models/export.csv, and /models/export.json routes. */
function registerLoraModelsExportRoutes(router, deps) {
    registerLoraModelsSummaryRoute(router, deps);
    registerLoraModelsCsvRoute(router, deps);
    registerLoraModelsJsonRoute(router, deps);
}
