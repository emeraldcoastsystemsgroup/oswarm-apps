"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.OVERRIDE_HEADERS = void 0;
exports.scrubIdeatorText = scrubIdeatorText;
exports.csvCell = csvCell;
exports.runsToCsv = runsToCsv;
exports.runsToMarkdown = runsToMarkdown;
exports.parseExportFilter = parseExportFilter;
exports.filterRuns = filterRuns;
exports.createReviewRoutes = createReviewRoutes;
const express_1 = require("express");
const path = __importStar(require("path"));
const home_summary_1 = require("./home-summary");
exports.OVERRIDE_HEADERS = [
    'x-oshal-owner', 'x-owner', 'x-owner-sub', 'x-user-sub', 'x-caller-sub', 'x-actor-sub',
    'x-forwarded-user', 'x-impersonate-user', 'x-tenant-owner', 'x-user-id', 'x-remote-user', 'x-auth-user',
];
const STATUS_FILTERS = ['all', 'running', 'review', 'completed'];
const FORMULA_PREFIX = /^[\u0000-\u0020\u00a0\u200b-\u200d\ufeff]*[=+\-@]|^[\t\r]/;
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
const BEARER_SECRET_RE = /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi;
const KV_SECRET_RE = /\b(api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|secret|password|authorization)\s*([:=])\s*([^\s,;]+)/gi;
function scrubIdeatorText(value) {
    return String(value ?? '')
        .replace(BEARER_SECRET_RE, 'Bearer [redacted]')
        .replace(KV_SECRET_RE, '$1$2[redacted]');
}
function csvCell(value) {
    if (value === null || value === undefined)
        return '';
    const raw = scrubIdeatorText(value);
    const formulaRisk = FORMULA_PREFIX.test(raw);
    let text = raw.replace(CONTROL, '').replace(/\r\n|\r|\n/g, ' ');
    if (formulaRisk || FORMULA_PREFIX.test(text))
        text = `'${text}`;
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}
function runsToCsv(runs) {
    const headers = ['Workflow', 'Status', 'Started At', 'Latest Step', 'Redacted Output Excerpt'];
    const rows = runs.map((r) => [r.workflowName, r.status, r.startedAt, r.latestStep, r.excerpt]);
    return [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
function mdCell(value) {
    return scrubIdeatorText(value).replace(CONTROL, '').replace(/\r?\n+/g, ' ').replace(/\|/g, '\\|').trim();
}
function runsToMarkdown(runs, filter) {
    const lines = [
        '# Capability Ideator Discovery Runs Brief',
        '',
        `- **Filter:** status=${mdCell(filter.status)}${filter.q ? `, query=${mdCell(filter.q)}` : ''}`,
        `- **Matching Runs:** ${runs.length}`,
        '',
        '| Workflow | Status | Started At | Latest Step | Excerpt |',
        '| --- | --- | --- | --- | --- |',
        ...(runs.length
            ? runs.map((r) => `| ${mdCell(r.workflowName)} | ${mdCell(r.status)} | ${mdCell(r.startedAt || '-')} | ${mdCell(r.latestStep || '-')} | ${mdCell(r.excerpt || '-')} |`)
            : ['| _none_ | - | - | - | No discovery runs match the active filter |']),
        '',
    ];
    return lines.join('\n');
}
function exportFilterError(message) {
    const err = new Error(message);
    err.code = 'invalid_export_filter';
    return err;
}
function parseExportFilter(query) {
    const raw = query && typeof query === 'object' ? query : {};
    for (const [key, val] of Object.entries(raw)) {
        if (key !== 'status' && key !== 'q')
            throw exportFilterError(`Unsupported export filter parameter: ${key}.`);
        if (Array.isArray(val) || (val !== null && val !== undefined && typeof val === 'object')) {
            throw exportFilterError(`Export filter parameter ${key} must be a single scalar string.`);
        }
    }
    const status = raw.status === undefined || raw.status === '' ? 'all' : String(raw.status).trim().toLowerCase();
    if (!STATUS_FILTERS.includes(status)) {
        throw exportFilterError('Status filter must be all, running, review, or completed.');
    }
    const q = raw.q === undefined ? '' : String(raw.q).replace(CONTROL, '').trim();
    if (q.length > 80)
        throw exportFilterError('Search query must be 80 characters or fewer.');
    return { status: status, q };
}
function filterRuns(runs, filter) {
    const needle = filter.q.toLowerCase();
    return runs.filter((r) => {
        const s = String(r.status || '').toLowerCase();
        if (filter.status === 'running' && s !== 'running')
            return false;
        if (filter.status === 'completed' && s !== 'completed')
            return false;
        if (filter.status === 'review' && !['suspended', 'escalated', 'error'].includes(s))
            return false;
        if (!needle)
            return true;
        return [r.workflowName, r.status, r.latestStep, r.excerpt].join(' ').toLowerCase().includes(needle);
    });
}
function findOverrideHeader(req) {
    const headers = req && typeof req.headers === 'object' && req.headers ? req.headers : {};
    for (const [k, v] of Object.entries(headers)) {
        const lower = k.toLowerCase();
        if (!exports.OVERRIDE_HEADERS.includes(lower))
            continue;
        const text = Array.isArray(v) ? v.join('') : String(v ?? '');
        if (text.trim().length > 0)
            return lower;
    }
    return null;
}
async function authorizeAdminRead(ctx, req, res) {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const override = findOverrideHeader(req);
    if (override) {
        res.status(403).json({ error: 'caller_override_refused', detail: `caller identity header ${override} is not accepted` });
        return null;
    }
    const oidc = req.oidc;
    const sub = oidc?.user?.sub;
    if (!sub || oidc?.isAuthenticated?.() !== true) {
        res.status(401).json({ error: 'not_authenticated' });
        return null;
    }
    if (!(await (0, home_summary_1.isApplicationAdmin)(ctx, req))) {
        res.status(403).json({ error: 'Operator access required' });
        return null;
    }
    return sub;
}
async function loadAdminRuns(ctx, sub, now) {
    const pool = ctx.pool;
    if (!pool || typeof pool.query !== 'function')
        return null;
    try {
        const q = await pool.query({
            text: "SELECT r.workflow_name, r.status, r.started_at, s.node_title, left(s.output_summary::text, 1200) AS excerpt FROM workflow_runs r LEFT JOIN LATERAL (SELECT node_title, output_summary FROM workflow_run_steps s WHERE s.run_id=r.run_id AND s.owner_sub = $1 AND s.created_at<=$2 ORDER BY s.seq DESC LIMIT 1) s ON true WHERE r.owner_sub = $1 AND r.ticket_type='capability-ideation' AND r.started_at<=$2 ORDER BY r.started_at DESC, r.run_id LIMIT 50",
            values: [sub, now],
            query_timeout: 1800,
        });
        return (q?.rows || []).map((v) => ({
            workflowName: scrubIdeatorText(v.workflow_name || 'Capability discovery').replace(CONTROL, '').trim().slice(0, 120),
            status: String(v.status || 'unknown').replace(CONTROL, '').trim().slice(0, 40),
            startedAt: v.started_at ? new Date(String(v.started_at)).toISOString() : '',
            latestStep: v.node_title ? scrubIdeatorText(v.node_title).replace(CONTROL, '').trim().slice(0, 120) : 'No step saved',
            excerpt: v.excerpt ? scrubIdeatorText(v.excerpt).replace(CONTROL, '').trim().slice(0, 600) : '',
        }));
    }
    catch {
        return null;
    }
}
function sendSummary(ctx, headOnly) {
    return async (req, res) => {
        const sub = await authorizeAdminRead(ctx, req, res);
        if (!sub)
            return;
        let filter;
        try {
            filter = parseExportFilter(req.query);
        }
        catch (err) {
            res.status(400).json({ error: err.code || 'invalid_export_filter', message: err.message });
            return;
        }
        const now = new Date();
        const allRuns = await loadAdminRuns(ctx, sub, now);
        if (!allRuns) {
            res.status(503).json({ error: 'summary_unavailable' });
            return;
        }
        const filtered = filterRuns(allRuns, filter);
        const counts = {
            running: allRuns.filter((r) => r.status.toLowerCase() === 'running').length,
            review: allRuns.filter((r) => ['suspended', 'escalated', 'error'].includes(r.status.toLowerCase())).length,
            completed: allRuns.filter((r) => r.status.toLowerCase() === 'completed').length,
        };
        const body = JSON.stringify({ schema: 'capability-ideator-summary.v1', asOf: now.toISOString(), filter, counts, totalRuns: allRuns.length, runs: filtered });
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Length', String(Buffer.byteLength(body, 'utf8')));
        if (headOnly || req.method === 'HEAD') {
            res.status(200).end();
            return;
        }
        res.status(200).send(body);
    };
}
function sendExport(ctx, format, headOnly) {
    return async (req, res) => {
        const sub = await authorizeAdminRead(ctx, req, res);
        if (!sub)
            return;
        let filter;
        try {
            filter = parseExportFilter(req.query);
        }
        catch (err) {
            res.status(400).json({ error: err.code || 'invalid_export_filter', message: err.message });
            return;
        }
        const now = new Date();
        const allRuns = await loadAdminRuns(ctx, sub, now);
        if (!allRuns) {
            res.status(503).json({ error: 'summary_unavailable' });
            return;
        }
        const filtered = filterRuns(allRuns, filter);
        const body = format === 'csv'
            ? runsToCsv(filtered)
            : format === 'md'
                ? runsToMarkdown(filtered, filter)
                : `${JSON.stringify({ schema: 'capability-ideator-runs.v1', generatedAt: now.toISOString(), filter, totalRuns: allRuns.length, runs: filtered }, null, 2)}\n`;
        const filename = `capability-ideator-runs.${format}`;
        const mime = format === 'csv' ? 'text/csv; charset=utf-8' : format === 'md' ? 'text/markdown; charset=utf-8' : 'application/json; charset=utf-8';
        res.setHeader('Content-Type', mime);
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        res.setHeader('Content-Length', String(Buffer.byteLength(body, 'utf8')));
        if (headOnly || req.method === 'HEAD') {
            res.status(200).end();
            return;
        }
        res.status(200).send(body);
    };
}
function createReviewRoutes(ctx) {
    const router = (0, express_1.Router)();
    router.get('/', (_req, res) => {
        res.setHeader('Cache-Control', 'no-store');
        res.sendFile(path.join(ctx.appPackageDir, 'tools/review.html'));
    });
    router.get('/summary', sendSummary(ctx, false));
    if (typeof router.head === 'function')
        router.head('/summary', sendSummary(ctx, true));
    router.get('/export.csv', sendExport(ctx, 'csv', false));
    router.head('/export.csv', sendExport(ctx, 'csv', true));
    router.get('/export.json', sendExport(ctx, 'json', false));
    router.head('/export.json', sendExport(ctx, 'json', true));
    router.get('/export.md', sendExport(ctx, 'md', false));
    router.head('/export.md', sendExport(ctx, 'md', true));
    return router;
}
