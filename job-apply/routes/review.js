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
exports.createReviewRoutes = createReviewRoutes;
const express_1 = require("express");
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const OVERRIDE_HEADERS = ['x-user-id', 'x-forwarded-user', 'x-remote-user', 'x-auth-user'];
function readManifestVersion(packageDir) {
    try {
        const raw = fs.readFileSync(path.join(packageDir, 'oshal-app.yaml'), 'utf8');
        const match = /^version:\s*([^\s#]+)/m.exec(raw);
        return match?.[1] ?? '0.0.0';
    }
    catch {
        return '0.0.0';
    }
}
function callerSub(req) {
    const oidc = req.oidc;
    if (oidc?.isAuthenticated?.() !== true)
        return null;
    const sub = oidc.user?.sub || oidc.user?.oid;
    return typeof sub === 'string' && sub.trim() ? sub.trim() : null;
}
async function readLedgerSummary(ctx, sub, now) {
    const pool = ctx.pool;
    if (!pool || typeof pool.query !== 'function') {
        return { status: 'unavailable', active: null, reviewNeeded: null, manualMarks: null, verified24h: null, verified5d: null };
    }
    const results = await Promise.allSettled([
        "SELECT count(*) FILTER(WHERE state IN ('claimed','queued_to_worker','acknowledged','running'))::int AS active, count(*) FILTER(WHERE state IN ('failed','unknown_outcome'))::int AS review, count(*) FILTER(WHERE state='manual_mark')::int AS manual FROM apply_runs WHERE owner_sub = $1 AND created_at <= $2 AND updated_at <= $2",
        "SELECT count(DISTINCT posting_id) FILTER(WHERE finished_at > $2::timestamptz - interval '24 hours')::int AS day, count(DISTINCT posting_id)::int AS five FROM apply_runs WHERE owner_sub = $1 AND state = 'submitted_verified' AND confirmation_path IS NOT NULL AND confirmation_sha256 IS NOT NULL AND finished_at <= $2 AND finished_at > $2::timestamptz - interval '120 hours'",
    ].map((text) => pool.query({ text, values: [sub, now], query_timeout: 1800 })));
    const r0 = results[0].status === 'fulfilled' ? results[0].value?.rows?.[0] : null;
    const r1 = results[1].status === 'fulfilled' ? results[1].value?.rows?.[0] : null;
    const okCount = (results[0].status === 'fulfilled' ? 1 : 0) + (results[1].status === 'fulfilled' ? 1 : 0);
    const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : 0);
    return {
        status: okCount === 2 ? 'ok' : okCount === 1 ? 'partial' : 'unavailable',
        active: r0 ? num(r0.active) : null,
        reviewNeeded: r0 ? num(r0.review) : null,
        manualMarks: r0 ? num(r0.manual) : null,
        verified24h: r1 ? num(r1.day) : null,
        verified5d: r1 ? num(r1.five) : null,
    };
}
function createReviewRoutes(ctx) {
    const router = (0, express_1.Router)();
    const packageDir = ctx.appPackageDir;
    const version = readManifestVersion(packageDir);
    const pagePath = path.join(packageDir, 'tools/review.html');
    const sendPage = (_req, res) => {
        res.setHeader('Cache-Control', 'no-store');
        res.sendFile(pagePath);
    };
    router.get('/settings', sendPage);
    router.get('/review', sendPage);
    router.get('/config', (req, res) => {
        res.setHeader('Cache-Control', 'private, no-store');
        const authed = req.oidc?.isAuthenticated?.() === true;
        if (!authed) {
            res.status(401).json({ error: 'unauthorized' });
            return;
        }
        res.json({
            package: 'job-apply',
            version,
            setting: 'job_apply_device',
            settingsUrl: '/cockpit/?app=job-apply&screen=job-apply-settings',
            workersEndpoint: '/api/apply-operator/workers',
            diagnosticsEndpoint: '/api/job-apply/diagnostics.json',
            devicesPageUrl: '/cockpit/tools/devices.html',
            careerUrl: '/cockpit/?app=career-hunter&screen=career-submission-activity',
        });
    });
    const handleDiagnostics = (headOnly) => async (req, res) => {
        res.setHeader('Cache-Control', 'private, no-store');
        const sub = callerSub(req);
        if (!sub) {
            res.status(401).json({ error: 'unauthorized' });
            return;
        }
        if (OVERRIDE_HEADERS.some((h) => req.headers[h] != null)) {
            res.status(400).json({ error: 'caller_override_refused' });
            return;
        }
        if (Object.keys(req.query || {}).length > 0) {
            res.status(400).json({ error: 'invalid_diagnostics_query' });
            return;
        }
        const now = new Date();
        const ledger = await readLedgerSummary(ctx, sub, now);
        const payload = {
            schema: 'job-apply-diagnostics.v1',
            package: 'job-apply',
            version,
            generatedAt: now.toISOString(),
            setting: 'job_apply_device',
            endpoints: {
                settings: '/cockpit/?app=job-apply&screen=job-apply-settings',
                workers: '/api/apply-operator/workers',
                devices: '/cockpit/tools/devices.html',
                career: '/cockpit/?app=career-hunter&screen=career-submission-activity',
            },
            ledger,
        };
        const body = `${JSON.stringify(payload, null, 2)}\n`;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="job-apply-diagnostics.json"');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Length', String(Buffer.byteLength(body, 'utf8')));
        if (headOnly) {
            res.status(200).end();
            return;
        }
        res.status(200).send(body);
    };
    router.get('/diagnostics.json', handleDiagnostics(false));
    router.head('/diagnostics.json', handleDiagnostics(true));
    return router;
}
