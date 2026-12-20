"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.CALLER_OVERRIDE_HEADERS = exports.PRINT_SUMMARY_SCHEMA = exports.PRINT_EXPORT_SCHEMA = exports.VALID_PRINT_SOURCES = exports.VALID_PRINT_STATES = void 0;
exports.resolveIntakeSource = resolveIntakeSource;
exports.findCallerOverrideHeader = findCallerOverrideHeader;
exports.parsePrintExportFilters = parsePrintExportFilters;
exports.filterPrintDocuments = filterPrintDocuments;
exports.summarizePrintDocuments = summarizePrintDocuments;
exports.csvCell = csvCell;
exports.printDocumentsToCsv = printDocumentsToCsv;
exports.buildPrintJsonExport = buildPrintJsonExport;
exports.registerPrintExportRoutes = registerPrintExportRoutes;
exports.VALID_PRINT_STATES = [
    'awaiting_approval',
    'ingested',
    'partially_ingested',
    'rejected',
    'failed',
];
exports.VALID_PRINT_SOURCES = ['printer', 'artifact', 'direct'];
exports.PRINT_EXPORT_SCHEMA = 'oshal.print-ingest.documents.v1';
exports.PRINT_SUMMARY_SCHEMA = 'oshal.print-ingest.summary.v1';
exports.CALLER_OVERRIDE_HEADERS = [
    'x-oshal-user-sub',
    'x-user-sub',
    'x-owner-sub',
    'x-forwarded-user',
    'x-tenant-id',
    'x-act-as',
];
const ALLOWED_QUERY_KEYS = new Set(['state', 'source', 'q']);
const node_fs_1 = __importDefault(require("node:fs"));
const CSV_COLUMNS = [
    'intake_id', 'title', 'state', 'source', 'originating_computer', 'printer_name',
    'text_chars', 'destinations_filed', 'destinations_failed', 'created_at', 'decided_at',
];
/** Normalize the intake source label from an untrusted sidecar payload. */
function resolveIntakeSource(sidecar) {
    if (!sidecar || typeof sidecar !== 'object')
        return 'direct';
    if (sidecar.source === 'printer')
        return 'printer';
    if (sidecar.source === 'artifact' || sidecar.artifactRef)
        return 'artifact';
    return 'direct';
}
/** Detect any caller-override header attempting to spoof owner or tenant scope. */
function findCallerOverrideHeader(headers) {
    if (!headers || typeof headers !== 'object')
        return null;
    const lowered = new Map();
    for (const [key, val] of Object.entries(headers))
        lowered.set(key.toLowerCase(), val);
    for (const forbidden of exports.CALLER_OVERRIDE_HEADERS) {
        const val = lowered.get(forbidden);
        if (typeof val === 'string' && val.trim().length > 0)
            return forbidden;
        if (Array.isArray(val) && val.some((entry) => typeof entry === 'string' && entry.trim().length > 0)) {
            return forbidden;
        }
    }
    return null;
}
/** Parse and strictly validate allowlisted query parameters for inbox summary and exports. */
function parsePrintExportFilters(query) {
    if (query && typeof query === 'object') {
        for (const [key, val] of Object.entries(query)) {
            if (!ALLOWED_QUERY_KEYS.has(key))
                return { ok: false, error: 'unsupported_query_param' };
            if (Array.isArray(val))
                return { ok: false, error: 'invalid_query_param' };
        }
    }
    const stateRaw = String(query?.state ?? '').trim().toLowerCase();
    if (stateRaw && !exports.VALID_PRINT_STATES.includes(stateRaw)) {
        return { ok: false, error: 'invalid_state' };
    }
    const sourceRaw = String(query?.source ?? '').trim().toLowerCase();
    if (sourceRaw && !exports.VALID_PRINT_SOURCES.includes(sourceRaw)) {
        return { ok: false, error: 'invalid_source' };
    }
    const q = String(query?.q ?? '').trim().slice(0, 120);
    return {
        ok: true,
        filters: {
            state: stateRaw,
            source: sourceRaw,
            q,
        },
    };
}
/** Filter presented intake documents by state, source, and keyword search. */
function filterPrintDocuments(docs, filters) {
    const needle = filters.q.toLowerCase();
    return docs.filter((doc) => {
        const st = String(doc.state ?? '').trim().toLowerCase();
        const src = resolveIntakeSource(doc.sidecar);
        if (filters.state && st !== filters.state)
            return false;
        if (filters.source && src !== filters.source)
            return false;
        if (!needle)
            return true;
        const sc = doc.sidecar || {};
        const labels = Array.isArray(doc.fanout) ? doc.fanout.map((c) => String(c.label ?? '')).join(' ') : '';
        const hay = `${doc.title ?? ''} ${doc.intakeId ?? ''} ${st} ${src} ${sc.printerName ?? ''} ${sc.originatingComputer ?? ''} ${labels}`.toLowerCase();
        return hay.includes(needle);
    });
}
/** Compute aggregate counts, character totals, and filed copy totals for the owner's inbox. */
function summarizePrintDocuments(docs) {
    const byState = {
        awaiting_approval: 0, ingested: 0, partially_ingested: 0, rejected: 0, failed: 0, other: 0,
    };
    const bySource = { printer: 0, artifact: 0, direct: 0 };
    let totalChars = 0;
    let totalFiledCopies = 0;
    for (const doc of docs) {
        const st = String(doc.state ?? '').trim().toLowerCase();
        if (st in byState && st !== 'other')
            byState[st] += 1;
        else
            byState.other += 1;
        bySource[resolveIntakeSource(doc.sidecar)] += 1;
        const chars = Number(doc.textChars);
        if (Number.isFinite(chars) && chars > 0)
            totalChars += Math.round(chars);
        if (Array.isArray(doc.fanout)) {
            totalFiledCopies += doc.fanout.filter((c) => c && c.ok === true).length;
        }
    }
    return {
        total: docs.length,
        awaitingCount: byState.awaiting_approval,
        filedCount: byState.ingested,
        partialOrFailedCount: byState.partially_ingested + byState.failed,
        rejectedCount: byState.rejected,
        printerSourceCount: bySource.printer,
        totalChars,
        totalFiledCopies,
        byState,
        bySource,
    };
}
/** Format one RFC-4180 CSV cell and neutralize leading whitespace/NUL spreadsheet formula prefixes. */
function csvCell(value) {
    if (value === null || value === undefined)
        return '';
    let text = String(value);
    if (/^[\s\u0000]*[=+\-@\t\r]/.test(text))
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
function fanoutNames(doc, okFlag) {
    if (!Array.isArray(doc.fanout))
        return '';
    return doc.fanout
        .filter((c) => Boolean(c && c.ok) === okFlag)
        .map((c) => String(c.label ?? '').trim())
        .filter(Boolean)
        .join('; ');
}
function rowToCsvLine(doc) {
    const sc = doc.sidecar || {};
    const values = {
        intake_id: doc.intakeId ?? '',
        title: doc.title ?? '',
        state: doc.state ?? '',
        source: resolveIntakeSource(sc),
        originating_computer: sc.originatingComputer ?? '',
        printer_name: sc.printerName ?? '',
        text_chars: doc.textChars ?? '',
        destinations_filed: fanoutNames(doc, true),
        destinations_failed: fanoutNames(doc, false),
        created_at: isoValue(doc.createdAt),
        decided_at: isoValue(doc.decidedAt),
    };
    return CSV_COLUMNS.map((col) => csvCell(values[col])).join(',');
}
/** Serialize presented Print Inbox records to RFC-4180 CRLF CSV. */
function printDocumentsToCsv(docs) {
    const header = CSV_COLUMNS.join(',');
    return `${[header, ...docs.map(rowToCsvLine)].join('\r\n')}\r\n`;
}
/** Build a schema-versioned, credential-free JSON projection of Print Inbox filing metadata. */
function buildPrintJsonExport(docs, filters, generatedAt = new Date().toISOString()) {
    return {
        schema: exports.PRINT_EXPORT_SCHEMA,
        generatedAt,
        filters,
        summary: summarizePrintDocuments(docs),
        documents: docs.map((doc) => {
            const sc = doc.sidecar || {};
            return {
                intakeId: String(doc.intakeId ?? ''),
                title: String(doc.title ?? ''),
                state: String(doc.state ?? ''),
                source: resolveIntakeSource(sc),
                originatingComputer: String(sc.originatingComputer ?? ''),
                printerName: String(sc.printerName ?? ''),
                textChars: Number.isFinite(Number(doc.textChars)) ? Math.round(Number(doc.textChars)) : 0,
                destinationsFiled: fanoutNames(doc, true) ? fanoutNames(doc, true).split('; ') : [],
                destinationsFailed: fanoutNames(doc, false) ? fanoutNames(doc, false).split('; ') : [],
                createdAt: isoValue(doc.createdAt),
                decidedAt: isoValue(doc.decidedAt),
            };
        }),
    };
}
function guardPrintExportRead(req, res, deps) {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const sub = deps.callerSub(req);
    if (!sub) {
        res.status(401).json({ error: 'unauthenticated' });
        return null;
    }
    const override = findCallerOverrideHeader(req.headers);
    if (override) {
        res.status(400).json({ error: 'caller_override_header_rejected', header: override });
        return null;
    }
    const parsed = parsePrintExportFilters(req.query);
    if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return null;
    }
    return { sub, filters: parsed.filters };
}
function createSummaryHandler(deps, headOnly) {
    return async (req, res) => {
        const guard = guardPrintExportRead(req, res, deps);
        if (!guard)
            return;
        const filtered = filterPrintDocuments(await deps.listOwnerDocuments(guard.sub), guard.filters);
        const body = JSON.stringify({
            schema: exports.PRINT_SUMMARY_SCHEMA,
            filters: guard.filters,
            summary: summarizePrintDocuments(filtered),
            documents: filtered,
        });
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('X-Export-Count', String(filtered.length));
        res.setHeader('Content-Length', String(Buffer.byteLength(body, 'utf8')));
        if (headOnly) {
            res.status(200).end();
            return;
        }
        res.status(200).send(body);
    };
}
function createExportHandler(deps, kind, headOnly) {
    return async (req, res) => {
        const guard = guardPrintExportRead(req, res, deps);
        if (!guard)
            return;
        const filtered = filterPrintDocuments(await deps.listOwnerDocuments(guard.sub), guard.filters);
        const body = kind === 'csv'
            ? printDocumentsToCsv(filtered)
            : JSON.stringify(buildPrintJsonExport(filtered, guard.filters), null, 2);
        res.setHeader('Content-Type', kind === 'csv' ? 'text/csv; charset=utf-8' : 'application/json; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="print-inbox.${kind}"`);
        res.setHeader('X-Export-Count', String(filtered.length));
        res.setHeader('Content-Length', String(Buffer.byteLength(body, 'utf8')));
        if (headOnly) {
            res.status(200).end();
            return;
        }
        res.status(200).send(body);
    };
}
/** Mount owner-scoped GET/HEAD /documents/summary, /documents/export.{csv,json}, and GET /ui/inbox-export.mjs. */
function registerPrintExportRoutes(router, deps) {
    router.get('/ui/inbox-export.mjs', (_req, res) => {
        const file = deps.resolveUiFile('inbox-export.mjs');
        if (!file || !node_fs_1.default.existsSync(file)) {
            res.status(404).send('module not installed');
            return;
        }
        res.setHeader('Cache-Control', 'private, no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.type('application/javascript; charset=utf-8').send(node_fs_1.default.readFileSync(file, 'utf8'));
    });
    if (typeof router.head === 'function') {
        router.head('/documents/summary', createSummaryHandler(deps, true));
        router.head('/documents/export.csv', createExportHandler(deps, 'csv', true));
        router.head('/documents/export.json', createExportHandler(deps, 'json', true));
    }
    router.get('/documents/summary', createSummaryHandler(deps, false));
    router.get('/documents/export.csv', createExportHandler(deps, 'csv', false));
    router.get('/documents/export.json', createExportHandler(deps, 'json', false));
}
