"use strict";
/**
 * Camera Ops Routes — remote camera control surface API (?app=camera)
 *
 * Backs the Camera Ops surface at /cockpit?app=camera. The framework way (clones Drone Ops):
 *  - CONTROL is deterministic code: the CameraService (feature slice) validates every command and
 *    drives the engine — the built-in simulator today, a real GoPro (Open GoPro HTTP) behind the
 *    same CameraProvider interface at a camera node. No LLM in the control loop.
 *  - The BRAIN (camera-operator, Form B inline concierge) interprets natural language ("start
 *    recording", "switch to photo") into ONE validated command; the route executes non-destructive
 *    ops immediately and requires an explicit confirmation for destructive ones (delete-all → 428).
 *  - Every actuating command is audit-logged to camera_command_log under the caller's sub.
 *
 * Cameras are device nodes (like drones): the embedded sim is always present; real cameras join via
 * authenticated camera-node heartbeats. Per-user isolation: the audit log + concierge turns are
 * scoped by the OIDC `sub`; the fleet itself is deployment-level.
 *
 * ---------------------------------------------------------------------------
 * @module camera-routes
 */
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
exports.ensureCameraSchema = ensureCameraSchema;
exports.parseControlEnvelope = parseControlEnvelope;
exports.createCameraRoutes = createCameraRoutes;
const express_1 = require("express");
const path = __importStar(require("path"));
const fs = __importStar(require("fs"));
const crypto_1 = require("crypto");
const logger_1 = require("@/shared/logger");
const database_1 = require("@/shared/services/database");
const authz_1 = require("@/shared/middleware/authz");
const camera_1 = require("@/features/camera");
const concierge_envelope_1 = require("@/app/routes/concierge-envelope");
const agent_management_1 = require("@/features/agent-management");
const inline_bot_execution_1 = require("@/app/routes/inline-bot-execution");
const camera_export_1 = require("./camera-export");
const logger = (0, logger_1.createChildLogger)({ module: 'camera-routes' });
/** The camera-operator agent (Form B inline concierge; registry + persona + this package's manifest). */
const OPERATOR_AGENT_ID = 'b0200000-0000-0000-0000-000000000001';
const botClient = new agent_management_1.BotNodeClient((0, agent_management_1.createRegistryEndpointResolver)());
/** Load-time-only fallback for frameworks predating ctx.appPackageDir (D10). */
const LOAD_TIME_PACKAGE_DIR = process.env.OSHAL_APP_PACKAGE_DIR || '';
/**
 * @description Resolve a surface file from the package's tools/ dir (ctx.appPackageDir, captured
 * at factory time per D10), with the load-time env fallback and a final relative fallback for
 * running the built routes/ next to src-routes/ (tests, local checks).
 * @param appPackageDir - This package's directory from the per-package context.
 * @param fileName - The bundled surface file.
 * @returns The first existing candidate path (or the last candidate for sendFile's 404 path).
 */
function surfaceHtml(appPackageDir, fileName) {
    const candidates = [
        appPackageDir ? path.join(appPackageDir, 'tools', fileName) : '',
        LOAD_TIME_PACKAGE_DIR ? path.join(LOAD_TIME_PACKAGE_DIR, 'tools', fileName) : '',
        path.resolve(__dirname, '../tools', fileName),
    ].filter(Boolean);
    return candidates.find((p) => fs.existsSync(p)) || candidates[candidates.length - 1];
}
/**
 * @description The runtime's own "nothing is configured here" marker, when the camera engine carries
 * one (the native runtime does; the platform engine does not), so the surface can say why its list
 * is empty instead of treating an empty list as a fault.
 * @param engine - The camera engine instance.
 * @returns The marker's fields ({ native, configured, reason, detail }), or no fields.
 */
function runtimeAvailability(engine) {
    const marker = engine?.availability;
    return marker && typeof marker === 'object' ? { ...marker } : {};
}
function resolveViewerSub(req) {
    const trustedSub = (0, authz_1.getTrustedServiceUserSub)(req);
    if (trustedSub)
        return trustedSub;
    const oidc = req.oidc;
    if (oidc && typeof oidc.isAuthenticated === 'function' && oidc.isAuthenticated()) {
        const u = oidc.user || {};
        const sub = u.sub || u.oid;
        if (sub)
            return String(sub);
    }
    if (process.env.MOCK_OIDC === 'true')
        return 'demo-viewer';
    throw Object.assign(new Error('Not authenticated'), { status: 401 });
}
// ── Schema ───────────────────────────────────────────────────────────────────
/**
 * @description Lazy-DDL for the camera audit log (owner-RLS applied at the chokepoint so a fresh
 * database is never left policy-less between table creation and any migration run).
 * @param pool - The framework's pg pool.
 * @returns Resolves when the schema is ensured (or validation-only mode has checked it).
 */
async function ensureCameraSchema(pool) {
    await (0, database_1.runRuntimeSchemaBootstrap)({
        pool,
        moduleName: 'camera routes',
        statements: [`
    CREATE TABLE IF NOT EXISTS camera_command_log (
      log_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_sub VARCHAR(255) NOT NULL, camera_id VARCHAR(64) NOT NULL, op VARCHAR(32) NOT NULL,
      detail JSONB, outcome VARCHAR(16) NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
    CREATE INDEX IF NOT EXISTS idx_camera_command_log_user ON camera_command_log (user_sub, created_at DESC);
  `,
            ...(0, database_1.buildOwnerRlsPolicyStatements)('camera_command_log', 'user_sub'),
        ],
        requirements: [
            { table: 'camera_command_log', columns: ['log_id', 'user_sub', 'camera_id', 'op', 'detail', 'outcome', 'created_at'] },
        ],
    });
}
/**
 * @description Build the camera-operator prompt: live telemetry + the command vocabulary + a strict
 * output contract. The concierge emits at most ONE command; the route validates + executes it (a
 * destructive op still needs the human confirm). It never claims an action happened on its own.
 */
function buildOperatorPrompt(o) {
    const t = o.telemetry;
    return [
        'You are the Camera Operator — the control brain of a remote camera system (GoPro and similar). You interpret ONE operator instruction into at most ONE camera command. You never invent media or claim a result you were not told; the system executes and reports back.',
        '',
        `FLEET: ${o.fleetLine}`,
        `SELECTED CAMERA: ${o.cameraId}`,
        `LIVE STATE (${o.cameraId}): status=${t.status} | mode=${t.mode} | recording=${t.recording} | battery=${t.batteryPct ?? '?'}% | preview=${t.previewActive} | model=${t.model}`,
        '',
        'COMMAND VOCABULARY (op → meaning):',
        '- record → start a video recording; stop → stop it; photo → take a still',
        '- setMode {mode: "video"|"photo"|"timelapse"} → switch capture mode',
        '- loadPreset {presetId: <int>} → load a specific preset',
        '- setSetting {setting: <int>, option: <int>} → change one device setting',
        '- startPreview / stopPreview → the low-latency preview feed; keepAlive → hold the link',
        '- connect / disconnect → open/close the camera link',
        '- deleteAll → DESTRUCTIVE: erase all media (the human must confirm separately)',
        '',
        `OPERATOR: ${o.message}`,
        '',
        'Reply with ONLY a JSON object, nothing around it:',
        '{ "say": "your short reply — confirm what you are doing or ask ONE clarifying question", "action": { "op": "record" } }',
        'Set "action" to null when you are only answering a question or lack enough detail. Use exactly one op from the vocabulary. Include op-specific fields (mode/presetId/setting/option) only when that op needs them.',
    ].join('\n');
}
/** Parse the operator reply envelope ({say, action|null}); tolerant of missing fields. */
function parseControlEnvelope(text) {
    const fallbackSay = (text || '').trim();
    const o = (0, concierge_envelope_1.extractEnvelopeJson)(text);
    if (!o)
        return { say: fallbackSay, action: null };
    return { say: (0, concierge_envelope_1.sayOr)(o, fallbackSay), action: o.action ?? null };
}
// ── Router ───────────────────────────────────────────────────────────────────
/**
 * @description Build the /api/camera router (the packaged Camera Ops surface).
 * @param ctx - App context (pool for the audit log, orchestrator for the concierge,
 *              appPackageDir for the bundled surface).
 * @returns The configured Express router.
 */
function createCameraRoutes(ctx) {
    const router = (0, express_1.Router)();
    const pool = ctx.pool;
    const camera = new camera_1.CameraService();
    const appHtml = surfaceHtml(ctx.appPackageDir, 'camera-ops.html');
    const opsToolsJs = surfaceHtml(ctx.appPackageDir, 'camera-ops-tools.js');
    ensureCameraSchema(pool).catch((err) => logger.warn({ err }, 'Camera schema bootstrap deferred — tables may not exist yet'));
    const viewer = (fn) => async (req, res) => {
        let sub;
        try {
            sub = resolveViewerSub(req);
        }
        catch (e) {
            res.status(e.status || 401).json({ error: e.message });
            return;
        }
        try {
            await fn(req, res, sub);
        }
        catch (err) {
            if (err instanceof camera_1.CameraConfirmationRequiredError) {
                res.status(428).json({ error: err.message, confirmationRequired: true });
                return;
            }
            if (err instanceof camera_1.CameraCommandError) {
                res.status(409).json({ error: err.message });
                return;
            }
            logger.error({ err, path: req.path }, 'camera route error');
            res.status(500).json({ error: err.message || 'internal error' });
        }
    };
    const audit = async (sub, cameraId, op, detail, outcome) => {
        await pool.query(`INSERT INTO camera_command_log (user_sub, camera_id, op, detail, outcome) VALUES ($1,$2,$3,$4,$5)`, [sub, cameraId, op, JSON.stringify(detail ?? null), outcome]).catch((err) => logger.error({ err, op }, 'camera audit insert failed'));
    };
    /** One control endpoint: normalize the body into a command, execute (with the confirm gate),
     * audit both outcomes under the caller's sub, and return the camera's fresh telemetry. */
    const control = viewer(async (req, res, sub) => {
        const cameraId = String(req.params.cameraId || req.body?.cameraId || camera_1.DEFAULT_CAMERA_ID);
        const { command, errors } = (0, camera_1.normalizeCameraCommand)(req.body);
        if (!command) {
            res.status(422).json({ error: 'invalid camera command', errors });
            return;
        }
        const confirmed = req.body?.confirm === true;
        try {
            const telemetry = await camera.execute(cameraId, command, { confirmed });
            await audit(sub, cameraId, command.op, { command }, 'ok');
            res.json({ ok: true, telemetry });
        }
        catch (err) {
            if (err instanceof camera_1.CameraCommandError || err instanceof camera_1.CameraConfirmationRequiredError) {
                await audit(sub, cameraId, command.op, { command, error: err.message }, 'rejected');
            }
            throw err;
        }
    });
    // ── Surface + reads ──────────────────────────────────────────────────────
    router.get('/app', (_req, res) => {
        res.sendFile(appHtml, (err) => {
            if (err) {
                logger.error({ err, appHtml }, 'Failed to serve camera-ops.html');
                res.status(404).send('Page not found: camera-ops.html');
            }
        });
    });
    router.get('/ops-tools.js', (_req, res) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'no-store');
        res.sendFile(opsToolsJs, (err) => {
            if (err) {
                logger.error({ err, opsToolsJs }, 'Failed to serve camera-ops-tools.js');
                res.status(404).send('Script not found: camera-ops-tools.js');
            }
        });
    });
    router.get('/fleet', viewer(async (_req, res) => { res.json({ fleet: camera.list(), ...runtimeAvailability(camera) }); }));
    router.get('/state', viewer(async (req, res) => {
        res.json({ telemetry: camera.getTelemetry(String(req.query.cameraId || camera_1.DEFAULT_CAMERA_ID)) });
    }));
    router.get('/events', viewer(async (req, res) => {
        res.json({ events: camera.getEvents(String(req.query.cameraId || camera_1.DEFAULT_CAMERA_ID), Number(req.query.since) || 0) });
    }));
    router.get('/captures', viewer(async (req, res) => {
        res.json({ captures: camera.getCaptures(String(req.query.cameraId || camera_1.DEFAULT_CAMERA_ID), Number(req.query.since) || 0) });
    }));
    // ── Read-only filtered captures, operator audit & fleet summary (1.3.0–1.3.1) ──
    registerCaptureExportRoutes(router, viewer, camera);
    registerFleetSummaryRoute(router, viewer, pool, camera);
    registerAuditRoutes(router, viewer, pool);
    // ── Control (deterministic; validated in CameraService) ────────────────────
    router.post('/control', control);
    router.post('/fleet/:cameraId/control', control);
    // Camera-node heartbeat ingest: a NODE identity, never an operator browser — the swarm service
    // secret is REQUIRED (the surrounding serviceSecretOr(requiresAuth) would also let an OIDC
    // session through, which must not be able to impersonate a camera).
    router.post('/nodes/heartbeat', async (req, res) => {
        if (!(0, authz_1.hasValidServiceSecret)(req)) {
            res.status(401).json({ error: 'camera-node heartbeat requires the swarm service secret' });
            return;
        }
        try {
            const b = (req.body || {});
            if (!b.cameraId || !b.endpointUrl || !b.telemetry) {
                res.status(400).json({ error: 'cameraId, endpointUrl, and telemetry are required' });
                return;
            }
            const ack = camera.ingestHeartbeat({
                cameraId: String(b.cameraId),
                endpointUrl: String(b.endpointUrl),
                engine: b.engine === 'gopro' ? 'gopro' : 'sim',
                telemetry: b.telemetry,
                events: Array.isArray(b.events) ? b.events : [],
                videoUrl: typeof b.videoUrl === 'string' ? b.videoUrl : undefined,
                captures: Array.isArray(b.captures) ? b.captures : [],
            });
            res.json({ ok: true, ack });
        }
        catch (err) {
            if (err instanceof camera_1.CameraCommandError) {
                res.status(409).json({ error: err.message });
                return;
            }
            logger.error({ err }, 'camera heartbeat ingest failed');
            res.status(500).json({ error: err.message || 'internal error' });
        }
    });
    registerChatRoutes(router, viewer, ctx, camera, audit);
    return router;
}
async function loadOperatorAudit(pool, sub, filter) {
    const r = await pool.query(`SELECT log_id, camera_id, op, outcome, created_at FROM camera_command_log WHERE user_sub = $1 ORDER BY created_at DESC LIMIT $2`, [sub, filter.limit]);
    return (0, camera_export_1.filterAuditRows)((r.rows || []), filter);
}
function registerCaptureExportRoutes(router, viewer, camera) {
    router.get('/captures/export.csv', viewer(async (req, res) => {
        const overrideErr = (0, camera_export_1.rejectClientOverrideHeaders)(req, (0, authz_1.getTrustedServiceUserSub)(req));
        if (overrideErr) {
            res.status(400).json({ error: overrideErr.error, message: overrideErr.message });
            return;
        }
        const parsed = (0, camera_export_1.parseCapturesFilter)(req.query, camera_1.DEFAULT_CAMERA_ID);
        if (!parsed.ok) {
            res.status(400).json({ error: parsed.error, message: parsed.message });
            return;
        }
        const list = (0, camera_export_1.filterCaptures)(camera.getCaptures(parsed.cameraId, parsed.since) || [], parsed);
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="camera-captures.csv"');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'no-store');
        res.send((0, camera_export_1.capturesToCsv)(parsed.cameraId, list));
    }));
    router.get('/captures/export.json', viewer(async (req, res) => {
        const overrideErr = (0, camera_export_1.rejectClientOverrideHeaders)(req, (0, authz_1.getTrustedServiceUserSub)(req));
        if (overrideErr) {
            res.status(400).json({ error: overrideErr.error, message: overrideErr.message });
            return;
        }
        const parsed = (0, camera_export_1.parseCapturesFilter)(req.query, camera_1.DEFAULT_CAMERA_ID);
        if (!parsed.ok) {
            res.status(400).json({ error: parsed.error, message: parsed.message });
            return;
        }
        const list = (0, camera_export_1.filterCaptures)(camera.getCaptures(parsed.cameraId, parsed.since) || [], parsed);
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="camera-captures.json"');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'no-store');
        res.send(JSON.stringify((0, camera_export_1.buildCapturesJsonExport)(parsed.cameraId, list, parsed), null, 2));
    }));
}
function registerFleetSummaryRoute(router, viewer, pool, camera) {
    router.get('/fleet/summary', viewer(async (req, res, sub) => {
        const overrideErr = (0, camera_export_1.rejectClientOverrideHeaders)(req, (0, authz_1.getTrustedServiceUserSub)(req));
        if (overrideErr) {
            res.status(400).json({ error: overrideErr.error, message: overrideErr.message });
            return;
        }
        if (Object.keys(req.query || {}).length > 0) {
            res.status(400).json({ error: 'invalid_camera_filter', message: 'GET /fleet/summary does not accept query parameters.' });
            return;
        }
        const r = await pool.query(`SELECT log_id, camera_id, op, outcome, created_at FROM camera_command_log WHERE user_sub = $1 ORDER BY created_at DESC LIMIT 200`, [sub]);
        res.setHeader('Cache-Control', 'private, no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.json({ ...(0, camera_export_1.summarizeFleet)(camera.list(), (r.rows || [])), ...runtimeAvailability(camera) });
    }));
}
function registerAuditRoutes(router, viewer, pool) {
    router.get('/audit', viewer(async (req, res, sub) => {
        const overrideErr = (0, camera_export_1.rejectClientOverrideHeaders)(req, (0, authz_1.getTrustedServiceUserSub)(req));
        if (overrideErr) {
            res.status(400).json({ error: overrideErr.error, message: overrideErr.message });
            return;
        }
        const parsed = (0, camera_export_1.parseAuditFilter)(req.query);
        if (!parsed.ok) {
            res.status(400).json({ error: parsed.error, message: parsed.message });
            return;
        }
        const filtered = await loadOperatorAudit(pool, sub, parsed);
        res.json({
            entries: filtered.map((row) => ({
                logId: row.log_id ? String(row.log_id) : null,
                cameraId: String(row.camera_id || ''),
                op: String(row.op || ''),
                outcome: String(row.outcome || ''),
                createdAt: (0, camera_export_1.formatIsoTimestamp)(row.created_at) || null,
            })),
            summary: (0, camera_export_1.summarizeAudit)(filtered),
        });
    }));
    router.get('/audit/export.csv', viewer(async (req, res, sub) => {
        const overrideErr = (0, camera_export_1.rejectClientOverrideHeaders)(req, (0, authz_1.getTrustedServiceUserSub)(req));
        if (overrideErr) {
            res.status(400).json({ error: overrideErr.error, message: overrideErr.message });
            return;
        }
        const parsed = (0, camera_export_1.parseAuditFilter)(req.query);
        if (!parsed.ok) {
            res.status(400).json({ error: parsed.error, message: parsed.message });
            return;
        }
        const filtered = await loadOperatorAudit(pool, sub, parsed);
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="camera-audit.csv"');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'no-store');
        res.send((0, camera_export_1.auditToCsv)(filtered));
    }));
    router.get('/audit/export.json', viewer(async (req, res, sub) => {
        const overrideErr = (0, camera_export_1.rejectClientOverrideHeaders)(req, (0, authz_1.getTrustedServiceUserSub)(req));
        if (overrideErr) {
            res.status(400).json({ error: overrideErr.error, message: overrideErr.message });
            return;
        }
        const parsed = (0, camera_export_1.parseAuditFilter)(req.query);
        if (!parsed.ok) {
            res.status(400).json({ error: parsed.error, message: parsed.message });
            return;
        }
        const filtered = await loadOperatorAudit(pool, sub, parsed);
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="camera-audit.json"');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'private, no-store');
        res.send(`${JSON.stringify((0, camera_export_1.buildAuditJsonExport)(filtered, parsed), null, 2)}\n`);
    }));
}
/** The selected camera's telemetry, else the default camera's, else null when the runtime has no camera. */
function chatTelemetry(camera, cameraId) {
    for (const id of [cameraId, camera_1.DEFAULT_CAMERA_ID]) {
        try {
            return camera.getTelemetry(id);
        }
        catch { /* the next candidate, then none */ }
    }
    return null;
}
/** Ask this package's own declared camera-operator bot (bot turn), never the platform orchestrator. */
async function askOperator(ctx, sub, prompt) {
    try {
        const result = await (0, inline_bot_execution_1.executeBotOrInline)(ctx, botClient, OPERATOR_AGENT_ID, {
            text: prompt, taskId: `camera-${sub}-${(0, crypto_1.randomUUID)()}`, workspaceFolderId: `camera-${sub}`,
            agentId: OPERATOR_AGENT_ID, agenticMode: false, direct: true, userSub: sub,
        });
        return String(result?.response || '').trim();
    }
    catch (e) {
        logger.error({ e }, 'camera operator bot turn failed');
        return '';
    }
}
/** Execute at most one interpreted command; destructive ops wait for the explicit control confirm. */
async function runChatCommand(camera, audit, sub, cameraId, action) {
    let executed = null;
    let actionErrors = [];
    let confirmNeededOp = null;
    const { command, errors } = (0, camera_1.normalizeCameraCommand)(action);
    if (action && !command)
        actionErrors = errors;
    if (command) {
        try {
            const tele = await camera.execute(cameraId, command);
            await audit(sub, cameraId, command.op, { command, via: 'chat' }, 'ok');
            executed = { op: command.op, telemetry: tele };
        }
        catch (err) {
            if (err instanceof camera_1.CameraConfirmationRequiredError) {
                confirmNeededOp = command.op;
            }
            else if (err instanceof camera_1.CameraCommandError) {
                actionErrors = [err.message];
                await audit(sub, cameraId, command.op, { command, error: err.message }, 'rejected');
            }
            else
                throw err;
        }
    }
    return { executed, actionErrors, confirmNeededOp };
}
/** The honest answer when the runtime has no camera at all: its own reason, no model call, no command. */
function noCameraReply(camera) {
    const availability = runtimeAvailability(camera);
    const detail = availability.detail || 'No camera is registered with this installation.';
    const reply = availability.native === true && availability.configured === false
        ? detail : `${detail} Start a camera node for this installation, then ask again.`;
    return { reply, executed: null,
        actionErrors: [], confirmNeededOp: null, available: false, reason: availability.reason || 'no_camera' };
}
function registerChatRoutes(router, viewer, ctx, camera, audit) {
    router.post('/chat', viewer(async (req, res, sub) => {
        const message = String(req.body?.message || '').trim();
        if (!message) {
            res.status(400).json({ error: 'message is required' });
            return;
        }
        const cameraId = String(req.body?.cameraId || camera_1.DEFAULT_CAMERA_ID);
        // The native runtime marks a whole call failed on any unavailable engine read, caught or not, so an
        // empty fleet is answered before telemetry is touched.
        const telemetry = camera.list().length ? chatTelemetry(camera, cameraId) : null;
        if (!telemetry) {
            res.json(noCameraReply(camera));
            return;
        }
        const fleetLine = camera.list()
            .map((f) => `${f.cameraId} (${f.kind}, ${f.online ? 'online' : 'OFFLINE'}${f.telemetry ? `, ${f.telemetry.mode}, batt ${f.telemetry.batteryPct ?? '?'}%` : ''})`)
            .join('; ');
        const env = parseControlEnvelope(await askOperator(ctx, sub, buildOperatorPrompt({ message, telemetry, cameraId, fleetLine })));
        if (!env.say)
            env.say = "I couldn't reach the camera brain just now — try again in a moment.";
        res.json({ reply: env.say, ...(await runChatCommand(camera, audit, sub, cameraId, env.action)) });
    }));
}
//# sourceMappingURL=camera-routes.js.map