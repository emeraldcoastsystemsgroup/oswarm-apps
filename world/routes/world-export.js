"use strict";
/**
 * -----------------------------------------------------------------------------
 * @module world-export
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.WORLD_OVERRIDE_HEADERS = void 0;
exports.rejectWorldOverrideHeaders = rejectWorldOverrideHeaders;
exports.csvCell = csvCell;
exports.humanOutlet = humanOutlet;
exports.safeEntitySlug = safeEntitySlug;
exports.parseWorldExportQuery = parseWorldExportQuery;
exports.filterSentimentSources = filterSentimentSources;
exports.sentimentToCsv = sentimentToCsv;
exports.buildSentimentJsonExport = buildSentimentJsonExport;
exports.parseWorldNeighborsExportQuery = parseWorldNeighborsExportQuery;
exports.filterNeighbors = filterNeighbors;
exports.neighborsToCsv = neighborsToCsv;
exports.buildNeighborsJsonExport = buildNeighborsJsonExport;
exports.parseWorldEntitiesExportQuery = parseWorldEntitiesExportQuery;
exports.normalizeWorldEntities = normalizeWorldEntities;
exports.filterWorldEntities = filterWorldEntities;
exports.buildWorldEntitiesSummary = buildWorldEntitiesSummary;
exports.entitiesToCsv = entitiesToCsv;
exports.buildWorldEntitiesJsonExport = buildWorldEntitiesJsonExport;
exports.WORLD_OVERRIDE_HEADERS = [
    'x-user-id',
    'x-user-sub',
    'x-tenant-id',
    'x-forwarded-user',
    'x-remote-user',
    'x-auth-user',
];
const NEIGHBOR_ALLOWED_KEYS = new Set(['id', 'depth', 'type', 'q']);
const NEIGHBOR_TYPE_RE = /^[a-z0-9_-]{1,40}$/;
const ENTITIES_ALLOWED_KEYS = new Set(['kind', 'q', 'limit']);
const ENTITY_KINDS = new Set([
    '',
    'ticker',
    'market',
    'topic',
    'crypto',
    'commodity',
    'outlet',
    'org',
    'person',
    'place',
]);
/** Reject caller-supplied identity or tenant override headers on read-only summary/export endpoints. */
function rejectWorldOverrideHeaders(headers) {
    if (!headers || typeof headers !== 'object')
        return null;
    for (const key of exports.WORLD_OVERRIDE_HEADERS) {
        const raw = headers[key];
        if (raw === undefined || raw === null)
            continue;
        const text = Array.isArray(raw) ? raw.map((v) => String(v || '').trim()).join('') : String(raw).trim();
        if (text.length > 0) {
            return {
                ok: false,
                error: 'identity_override_rejected',
                message: `Caller override header ${key} is not permitted.`,
            };
        }
    }
    return null;
}
const FORMULA_LEAD = /^[=+\-@\t\r]/;
const ALLOWED_KEYS = new Set(['entity', 'days', 'ratingStatus', 'leanBucket', 'q']);
const RATING_STATUSES = new Set(['', 'rated', 'insufficient']);
const LEAN_BUCKETS = new Set(['', 'below', 'near', 'above']);
/** Escape one CSV cell per RFC 4180 and neutralize spreadsheet formula triggers. */
function csvCell(value) {
    let text = value === null || value === undefined ? '' : String(value);
    if (FORMULA_LEAD.test(text))
        text = `'${text}`;
    if (/[",\r\n]/.test(text))
        return `"${text.replace(/"/g, '""')}"`;
    return text;
}
/** Human-readable outlet label matching the dashboard's human() presentation. */
function humanOutlet(raw) {
    const s = String(raw || '').trim();
    if (!/^world:/.test(s))
        return s;
    const parts = s.split(':');
    const kind = parts.length > 2 ? parts[1] : '';
    const rest = parts.length > 2 ? parts.slice(2).join(':') : s;
    if (kind === 'ticker' || kind === 'crypto')
        return rest.toUpperCase();
    return rest.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}
/** Build a safe filename slug from a World entity id such as world:ticker:nvda. */
function safeEntitySlug(entity) {
    const tail = String(entity || '').includes(':') ? String(entity).split(':').slice(2).join('_') : String(entity || '');
    return (tail || entity || 'subject').replace(/[^A-Za-z0-9._-]/g, '_').replace(/_+/g, '_').slice(0, 64) || 'subject';
}
/** Validate query parameters for GET /sentiment/export.{csv,json}, rejecting unknown keys (including token). */
function parseWorldExportQuery(query) {
    const src = query && typeof query === 'object' ? query : {};
    for (const key of Object.keys(src)) {
        if (!ALLOWED_KEYS.has(key)) {
            return { ok: false, error: 'invalid_world_export_query', message: `Unsupported query parameter: ${key}` };
        }
        if (Array.isArray(src[key])) {
            return { ok: false, error: 'invalid_world_export_query', message: `Query ${key} must be a single value.` };
        }
    }
    const entity = String(src.entity || '').trim();
    if (!entity || entity.length > 160 || /[\r\n\0]/.test(entity)) {
        return { ok: false, error: 'entity_required', message: 'A valid entity identifier is required.' };
    }
    let days = 90;
    if (src.days !== undefined && src.days !== '') {
        const parsed = Number(src.days);
        if (!Number.isInteger(parsed) || parsed < 1 || parsed > 3650) {
            return { ok: false, error: 'invalid_world_export_query', message: 'days must be an integer between 1 and 3650.' };
        }
        days = parsed;
    }
    const ratingStatus = String(src.ratingStatus || '').trim().toLowerCase();
    if (!RATING_STATUSES.has(ratingStatus)) {
        return { ok: false, error: 'invalid_world_export_query', message: 'ratingStatus must be rated or insufficient.' };
    }
    const leanBucket = String(src.leanBucket || '').trim().toLowerCase();
    if (!LEAN_BUCKETS.has(leanBucket)) {
        return { ok: false, error: 'invalid_world_export_query', message: 'leanBucket must be below, near, or above.' };
    }
    const q = String(src.q || '').trim();
    if (q.length > 120) {
        return { ok: false, error: 'invalid_world_export_query', message: 'Filter q must be 120 characters or fewer.' };
    }
    return {
        ok: true,
        entity,
        days,
        ratingStatus: ratingStatus,
        leanBucket: leanBucket,
        q,
    };
}
/** Filter observed-rating source rows by rating status, lean bucket, and outlet keyword. */
function filterSentimentSources(rows, filter) {
    const needle = String(filter.q || '').trim().toLowerCase();
    return (rows || []).filter((row) => {
        const status = row.rating?.status === 'rated' ? 'rated' : 'insufficient';
        if (filter.ratingStatus && status !== filter.ratingStatus)
            return false;
        if (filter.leanBucket && String(row.rating?.leanBucket || '').toLowerCase() !== filter.leanBucket)
            return false;
        if (!needle)
            return true;
        const label = humanOutlet(row.outlet || row.source || '').toLowerCase();
        return label.includes(needle) || String(row.outlet || '').toLowerCase().includes(needle);
    });
}
function fmtNum(value, digits) {
    const n = Number(value);
    return value === null || value === undefined || !Number.isFinite(n) ? '' : n.toFixed(digits);
}
function fmtInt(value) {
    const n = Number(value);
    return value === null || value === undefined || !Number.isFinite(n) ? '' : String(Math.floor(n));
}
/** Format filtered observed-rating sentiment rows as formula-safe RFC 4180 CSV; insufficient sources leave lean/reliability blank. */
function sentimentToCsv(sentiment, filter) {
    const rows = filterSentimentSources(sentiment.bySource, filter);
    const lines = ['Source,Rating Status,Lean,Lean Bucket,Reliability,Comparisons,Subjects,First Observed,Last Observed,Points,Sentiment'];
    for (const row of rows) {
        const r = row.rating || {};
        const rated = r.status === 'rated';
        lines.push([
            csvCell(humanOutlet(row.outlet || row.source || '')),
            rated ? 'rated' : 'insufficient',
            rated ? fmtNum(r.lean, 4) : '',
            rated ? csvCell(r.leanBucket || '') : '',
            rated ? fmtNum(r.reliability, 4) : '',
            fmtInt(r.comparisons),
            fmtInt(r.subjects),
            csvCell(r.firstObserved || ''),
            csvCell(r.lastObserved || ''),
            fmtInt(row.points),
            fmtNum(row.value, 4),
        ].join(','));
    }
    return `${lines.join('\r\n')}\r\n`;
}
/** Build an allowlisted JSON sentiment report preserving observed-rating honesty (null for insufficient ratings). */
function buildSentimentJsonExport(filter, sentiment, exportedAt) {
    const rows = filterSentimentSources(sentiment.bySource, filter);
    const ratedCount = rows.filter((row) => row.rating?.status === 'rated').length;
    return {
        exportedAt: exportedAt || new Date().toISOString(),
        entity: filter.entity,
        days: filter.days,
        filter: {
            ratingStatus: filter.ratingStatus || null,
            leanBucket: filter.leanBucket || null,
            q: filter.q || null,
        },
        summary: {
            naive: sentiment.naive ?? null,
            reliabilityWeighted: sentiment.reliabilityWeighted ?? null,
            balanced: sentiment.lean?.balanced ?? null,
            consensus: sentiment.lean?.consensus ?? null,
            byLean: sentiment.lean?.byLean ?? {},
            ratingsMeta: sentiment.ratings ?? null,
            exportedSources: rows.length,
            ratedSources: ratedCount,
            insufficientSources: rows.length - ratedCount,
        },
        bySource: rows.map((row) => {
            const r = row.rating || {};
            const rated = r.status === 'rated';
            return {
                source: humanOutlet(row.outlet || row.source || ''),
                ratingStatus: rated ? 'rated' : 'insufficient',
                lean: rated && Number.isFinite(Number(r.lean)) ? Number(r.lean) : null,
                leanBucket: rated ? (r.leanBucket || null) : null,
                reliability: rated && Number.isFinite(Number(r.reliability)) ? Number(r.reliability) : null,
                comparisons: Number.isFinite(Number(r.comparisons)) ? Number(r.comparisons) : 0,
                subjects: Number.isFinite(Number(r.subjects)) ? Number(r.subjects) : 0,
                firstObserved: r.firstObserved || null,
                lastObserved: r.lastObserved || null,
                points: Number.isFinite(Number(row.points)) ? Number(row.points) : 0,
                sentiment: row.value !== null && row.value !== undefined && Number.isFinite(Number(row.value)) ? Number(row.value) : null,
            };
        }),
    };
}
/** Validate query parameters for GET /neighbors/export.{csv,json}, rejecting unknown keys (including token). */
function parseWorldNeighborsExportQuery(query) {
    const src = query && typeof query === 'object' ? query : {};
    for (const key of Object.keys(src)) {
        if (!NEIGHBOR_ALLOWED_KEYS.has(key)) {
            return { ok: false, error: 'invalid_world_neighbors_query', message: `Unsupported query parameter: ${key}` };
        }
        if (Array.isArray(src[key])) {
            return { ok: false, error: 'invalid_world_neighbors_query', message: `Query ${key} must be a single value.` };
        }
    }
    const id = String(src.id || '').trim();
    if (!id || id.length > 160 || /[\r\n\0]/.test(id)) {
        return { ok: false, error: 'id_required', message: 'A valid entity id is required.' };
    }
    let depth = 1;
    if (src.depth !== undefined && src.depth !== '') {
        const parsed = Number(src.depth);
        if (!Number.isInteger(parsed) || parsed < 1 || parsed > 3) {
            return { ok: false, error: 'invalid_world_neighbors_query', message: 'depth must be an integer between 1 and 3.' };
        }
        depth = parsed;
    }
    const type = String(src.type || '').trim().toLowerCase();
    if (type && !NEIGHBOR_TYPE_RE.test(type)) {
        return { ok: false, error: 'invalid_world_neighbors_query', message: 'type must be a lowercase identifier.' };
    }
    const q = String(src.q || '').trim();
    if (q.length > 120) {
        return { ok: false, error: 'invalid_world_neighbors_query', message: 'Filter q must be 120 characters or fewer.' };
    }
    return { ok: true, id, depth, type, q };
}
/** Normalize, deduplicate, and filter co-mentioned graph neighbors by type and keyword. */
function filterNeighbors(neighbors, filter) {
    const seen = new Map();
    for (const raw of neighbors || []) {
        const id = String(raw?.id || '').trim();
        if (!id)
            continue;
        const parts = id.split(':');
        const type = (parts.length > 1 && parts[1] ? parts[1] : 'other').toLowerCase();
        const label = String(raw?.props?.label || humanOutlet(id)).trim() || id;
        const rawWeight = raw?.weight ?? raw?.props?.weight;
        const weight = rawWeight !== null && rawWeight !== undefined && Number.isFinite(Number(rawWeight)) ? Number(rawWeight) : null;
        const key = `${type}::${label.toLowerCase()}`;
        const prev = seen.get(key);
        if (!prev || ((weight ?? -Infinity) > (prev.weight ?? -Infinity))) {
            seen.set(key, { id, type, label, weight });
        }
    }
    const needle = String(filter.q || '').trim().toLowerCase();
    return [...seen.values()]
        .filter((item) => (!filter.type || item.type === filter.type)
        && (!needle || item.label.toLowerCase().includes(needle) || item.type.includes(needle)))
        .sort((a, b) => a.type.localeCompare(b.type) || a.label.localeCompare(b.label));
}
/** Format filtered co-mentioned neighbors as formula-safe RFC 4180 CSV. */
function neighborsToCsv(neighbors, filter) {
    const rows = filterNeighbors(neighbors, filter);
    const lines = ['Entity,Type,Weight,Canonical Id'];
    for (const row of rows) {
        lines.push([
            csvCell(row.label),
            csvCell(row.type),
            row.weight === null ? '' : fmtNum(row.weight, 4),
            csvCell(row.id),
        ].join(','));
    }
    return `${lines.join('\r\n')}\r\n`;
}
/** Build an allowlisted JSON co-mention graph report with per-type counts. */
function buildNeighborsJsonExport(filter, neighbors, exportedAt) {
    const all = filterNeighbors(neighbors, { type: '', q: '' });
    const rows = filterNeighbors(neighbors, filter);
    const byType = {};
    for (const row of rows)
        byType[row.type] = (byType[row.type] || 0) + 1;
    return {
        exportedAt: exportedAt || new Date().toISOString(),
        id: filter.id,
        depth: filter.depth,
        filter: { type: filter.type || null, q: filter.q || null },
        summary: { totalNeighbors: all.length, exportedNeighbors: rows.length, byType },
        neighbors: rows,
    };
}
/** Validate query parameters for GET/HEAD /entities/{summary,export.csv,export.json}, rejecting unknown keys and arrays. */
function parseWorldEntitiesExportQuery(query) {
    const src = query && typeof query === 'object' ? query : {};
    for (const key of Object.keys(src)) {
        if (!ENTITIES_ALLOWED_KEYS.has(key)) {
            return { ok: false, error: 'invalid_world_entities_query', message: `Unsupported query parameter: ${key}` };
        }
        if (Array.isArray(src[key])) {
            return { ok: false, error: 'invalid_world_entities_query', message: `Query ${key} must be a single value.` };
        }
    }
    const kind = String(src.kind || '').trim().toLowerCase();
    if (!ENTITY_KINDS.has(kind)) {
        return { ok: false, error: 'invalid_world_entities_query', message: 'kind must be a supported asset class.' };
    }
    const q = String(src.q || '').trim();
    if (q.length > 120 || /[\r\n\0]/.test(q)) {
        return { ok: false, error: 'invalid_world_entities_query', message: 'Filter q must be 120 characters or fewer without control characters.' };
    }
    let limit = 200;
    if (src.limit !== undefined && src.limit !== '') {
        const parsed = Number(src.limit);
        if (!Number.isInteger(parsed) || parsed < 1 || parsed > 200) {
            return { ok: false, error: 'invalid_world_entities_query', message: 'limit must be an integer between 1 and 200.' };
        }
        limit = parsed;
    }
    return { ok: true, kind, q, limit };
}
/** Normalize, deduplicate, and deterministically order tracked World subjects. */
function normalizeWorldEntities(entities) {
    const seen = new Map();
    for (const raw of entities || []) {
        const entity = String(raw?.entity || '').trim();
        if (!entity)
            continue;
        const parts = entity.split(':');
        const kind = (parts.length > 2 && parts[1] ? parts[1] : 'other').toLowerCase();
        const label = String(raw?.label || humanOutlet(entity)).trim() || entity;
        const items = raw?.items !== null && raw?.items !== undefined && Number.isFinite(Number(raw.items))
            ? Math.max(0, Math.floor(Number(raw.items)))
            : 0;
        const lastSeen = raw?.lastSeen ? String(raw.lastSeen).trim() || null : null;
        const prev = seen.get(entity);
        if (!prev || items > prev.items) {
            seen.set(entity, { entity, label, kind, items, lastSeen });
        }
    }
    return [...seen.values()].sort((a, b) => (b.items - a.items) || a.label.localeCompare(b.label) || a.entity.localeCompare(b.entity));
}
/** Filter normalized tracked subjects by asset kind and keyword. */
function filterWorldEntities(entities, filter) {
    const needle = String(filter.q || '').trim().toLowerCase();
    return normalizeWorldEntities(entities).filter((row) => ((!filter.kind || row.kind === filter.kind)
        && (!needle
            || row.label.toLowerCase().includes(needle)
            || row.kind.includes(needle)
            || row.entity.toLowerCase().includes(needle))));
}
/** Build an allowlisted JSON summary of tracked subjects by asset class. */
function buildWorldEntitiesSummary(filter, entities, generatedAt) {
    const all = normalizeWorldEntities(entities);
    const rows = filterWorldEntities(entities, filter);
    const byKind = {};
    let totalItems = 0;
    for (const row of rows) {
        byKind[row.kind] = (byKind[row.kind] || 0) + 1;
        totalItems += row.items;
    }
    return {
        schema: 'world-entities-summary.v1',
        generatedAt: generatedAt || new Date().toISOString(),
        filter: { kind: filter.kind || null, q: filter.q || null, limit: filter.limit },
        summary: {
            totalSubjects: all.length,
            filteredSubjects: rows.length,
            totalItems,
            byKind,
        },
        topSubjects: rows.slice(0, 10),
    };
}
/** Format filtered tracked subjects as formula-safe RFC 4180 CSV. */
function entitiesToCsv(entities, filter) {
    const rows = filterWorldEntities(entities, filter);
    const lines = ['Subject,Kind,Items,Last Seen,Canonical Id'];
    for (const row of rows) {
        lines.push([
            csvCell(row.label),
            csvCell(row.kind),
            fmtInt(row.items),
            csvCell(row.lastSeen || ''),
            csvCell(row.entity),
        ].join(','));
    }
    return `${lines.join('\r\n')}\r\n`;
}
/** Build an allowlisted JSON attachment export of filtered tracked subjects. */
function buildWorldEntitiesJsonExport(filter, entities, exportedAt) {
    const all = normalizeWorldEntities(entities);
    const rows = filterWorldEntities(entities, filter);
    const byKind = {};
    let totalItems = 0;
    for (const row of rows) {
        byKind[row.kind] = (byKind[row.kind] || 0) + 1;
        totalItems += row.items;
    }
    return {
        schema: 'world-entities-export.v1',
        exportedAt: exportedAt || new Date().toISOString(),
        filter: { kind: filter.kind || null, q: filter.q || null, limit: filter.limit },
        summary: {
            totalSubjects: all.length,
            exportedSubjects: rows.length,
            totalItems,
            byKind,
        },
        entities: rows,
    };
}
