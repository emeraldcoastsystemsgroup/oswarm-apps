"use strict";
/**
 * Switchboard Scheduled Publishing Opt-In Policy & Content-Bound Pre-Approvals.
 *
 *
 * @module switchboard-publish-policy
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
exports.isDeploymentExecutorArmed = isDeploymentExecutorArmed;
exports.contentApprovalHash = contentApprovalHash;
exports.isApprovalCurrent = isApprovalCurrent;
exports.evaluateScheduledPublishGate = evaluateScheduledPublishGate;
exports.ensurePublishPolicySchema = ensurePublishPolicySchema;
exports.readOwnerPublishPolicy = readOwnerPublishPolicy;
exports.setOwnerPublishPolicy = setOwnerPublishPolicy;
exports.readOptedInOwners = readOptedInOwners;
exports.readPostApprovals = readPostApprovals;
exports.recordPostApproval = recordPostApproval;
exports.clearPostApproval = clearPostApproval;
exports.registerPublishPolicyRoutes = registerPublishPolicyRoutes;
const crypto = __importStar(require("crypto"));
const logger_1 = require("@/shared/logger");
const database_1 = require("@/shared/services/database");
const logger = (0, logger_1.createChildLogger)({ module: 'switchboard-publish-policy' });
/** @description True only when the deployment switch SWITCHBOARD_PUBLISH_EXECUTOR is explicitly enabled. */
function isDeploymentExecutorArmed(env = process.env) {
    return ['1', 'true', 'yes'].includes(String(env.SWITCHBOARD_PUBLISH_EXECUTOR || '').trim().toLowerCase());
}
/** @description Deterministic SHA-256 digest binding a pre-approval to the exact platform and post copy. */
function contentApprovalHash(platform, body) {
    const normPlatform = String(platform || '').trim().toLowerCase() === 'twitter' ? 'x' : String(platform || '').trim().toLowerCase();
    const normBody = String(body || '').trim();
    return crypto.createHash('sha256').update(`${normPlatform}\n${normBody}`, 'utf8').digest('hex');
}
/** @description True when a stored approval matches the post's exact current platform and copy. */
function isApprovalCurrent(approval, platform, body) {
    if (!approval)
        return false;
    const normPlatform = String(platform || '').trim().toLowerCase() === 'twitter' ? 'x' : String(platform || '').trim().toLowerCase();
    return approval.platform === normPlatform && approval.bodySha256 === contentApprovalHash(platform, body);
}
/**
 * @description Pure fail-closed gate for scheduled publishing. Every flag must be strict boolean `true`.
 */
function evaluateScheduledPublishGate(input) {
    if (input.deploymentArmed !== true)
        return { allowed: false, reason: 'deployment_executor_disabled' };
    if (input.ownerOptIn !== true)
        return { allowed: false, reason: 'owner_opt_in_disabled' };
    if (input.approved !== true)
        return { allowed: false, reason: 'post_not_approved' };
    return { allowed: true, reason: 'allowed' };
}
/** @description Ensure the per-owner publish-policy and post-approval tables match migration 004. */
async function ensurePublishPolicySchema(pool) {
    await (0, database_1.runRuntimeSchemaBootstrap)({
        pool,
        moduleName: 'switchboard publish policy',
        statements: [
            `CREATE TABLE IF NOT EXISTS oshal_switchboard_publish_policy (
        user_sub TEXT PRIMARY KEY,
        scheduled_publish_opt_in BOOLEAN NOT NULL DEFAULT FALSE,
        armed_at TIMESTAMPTZ,
        disarmed_at TIMESTAMPTZ,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`,
            `CREATE TABLE IF NOT EXISTS oshal_switchboard_post_approvals (
        post_id UUID PRIMARY KEY,
        user_sub TEXT NOT NULL,
        body_sha256 TEXT NOT NULL,
        platform TEXT NOT NULL,
        approved_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`,
            `CREATE INDEX IF NOT EXISTS idx_sb_post_approvals_user ON oshal_switchboard_post_approvals (user_sub, approved_at)`,
            ...(0, database_1.buildOwnerRlsPolicyStatements)('oshal_switchboard_publish_policy', 'user_sub'),
            ...(0, database_1.buildOwnerRlsPolicyStatements)('oshal_switchboard_post_approvals', 'user_sub'),
        ],
        requirements: [
            { table: 'oshal_switchboard_publish_policy', columns: ['user_sub', 'scheduled_publish_opt_in', 'updated_at'] },
            { table: 'oshal_switchboard_post_approvals', columns: ['post_id', 'user_sub', 'body_sha256', 'platform', 'approved_at'] },
        ],
    });
}
function toIso(v) {
    if (!v)
        return null;
    if (v instanceof Date)
        return v.toISOString();
    return String(v);
}
/** @description Read one owner's scheduled-publish opt-in policy; absent row defaults fail-closed OFF. */
async function readOwnerPublishPolicy(pool, sub, env = process.env) {
    const deploymentArmed = isDeploymentExecutorArmed(env);
    const res = await pool.query('SELECT scheduled_publish_opt_in, armed_at, disarmed_at, updated_at FROM oshal_switchboard_publish_policy WHERE user_sub = $1', [sub]);
    const row = (res.rows[0] || null);
    const ownerOptIn = row?.scheduled_publish_opt_in === true;
    return {
        deploymentArmed,
        ownerOptIn,
        effectiveArmed: deploymentArmed && ownerOptIn,
        armedAt: toIso(row?.armed_at),
        disarmedAt: toIso(row?.disarmed_at),
        updatedAt: toIso(row?.updated_at),
    };
}
/** @description Persist an owner's explicit opt-in or instant disarm. */
async function setOwnerPublishPolicy(pool, sub, optIn, env = process.env) {
    await pool.query(`INSERT INTO oshal_switchboard_publish_policy (user_sub, scheduled_publish_opt_in, armed_at, disarmed_at, updated_at)
     VALUES ($1, $2, CASE WHEN $2 THEN now() ELSE NULL END, CASE WHEN $2 THEN NULL ELSE now() END, now())
     ON CONFLICT (user_sub) DO UPDATE SET
       scheduled_publish_opt_in = EXCLUDED.scheduled_publish_opt_in,
       armed_at = CASE WHEN EXCLUDED.scheduled_publish_opt_in THEN now() ELSE oshal_switchboard_publish_policy.armed_at END,
       disarmed_at = CASE WHEN EXCLUDED.scheduled_publish_opt_in THEN oshal_switchboard_publish_policy.disarmed_at ELSE now() END,
       updated_at = now()`, [sub, optIn]);
    return readOwnerPublishPolicy(pool, sub, env);
}
/** @description Batch-read opted-in owner subjects for the background executor (returns empty set on none). */
async function readOptedInOwners(pool, subs) {
    const unique = [...new Set(subs.filter(Boolean))];
    if (!unique.length)
        return new Set();
    const res = await pool.query('SELECT user_sub FROM oshal_switchboard_publish_policy WHERE user_sub = ANY($1::text[]) AND scheduled_publish_opt_in = TRUE', [unique]);
    return new Set(res.rows.map((r) => r.user_sub));
}
/** @description Batch-read post pre-approval records keyed by post_id. */
async function readPostApprovals(pool, postIds) {
    const unique = [...new Set(postIds.filter(Boolean))];
    if (!unique.length)
        return new Map();
    const res = await pool.query('SELECT post_id, user_sub, body_sha256, platform, approved_at FROM oshal_switchboard_post_approvals WHERE post_id = ANY($1::uuid[])', [unique]);
    const map = new Map();
    for (const r of res.rows) {
        const postId = String(r.post_id);
        map.set(postId, {
            postId,
            userSub: String(r.user_sub),
            bodySha256: String(r.body_sha256),
            platform: String(r.platform),
            approvedAt: toIso(r.approved_at) || new Date().toISOString(),
        });
    }
    return map;
}
/** @description Record an owner's pre-approval bound to a scheduled post's exact platform and body. */
async function recordPostApproval(pool, sub, postId, platform, body) {
    const normPlatform = String(platform || '').trim().toLowerCase() === 'twitter' ? 'x' : String(platform || '').trim().toLowerCase();
    const hash = contentApprovalHash(normPlatform, body);
    const res = await pool.query(`INSERT INTO oshal_switchboard_post_approvals (post_id, user_sub, body_sha256, platform, approved_at)
     VALUES ($1, $2, $3, $4, now())
     ON CONFLICT (post_id) DO UPDATE SET
       user_sub = EXCLUDED.user_sub,
       body_sha256 = EXCLUDED.body_sha256,
       platform = EXCLUDED.platform,
       approved_at = now()
     RETURNING post_id, user_sub, body_sha256, platform, approved_at`, [postId, sub, hash, normPlatform]);
    const row = res.rows[0];
    return {
        postId: String(row?.post_id ?? postId),
        userSub: String(row?.user_sub ?? sub),
        bodySha256: String(row?.body_sha256 ?? hash),
        platform: String(row?.platform ?? normPlatform),
        approvedAt: toIso(row?.approved_at) || new Date().toISOString(),
    };
}
/** @description Clear any stored pre-approval for a post owned by `sub` (called on edit or delete). */
async function clearPostApproval(pool, sub, postId) {
    await pool.query('DELETE FROM oshal_switchboard_post_approvals WHERE user_sub = $1 AND post_id = $2', [sub, postId]);
}
function callerSub(req) {
    const u = req.oidc?.user;
    return u?.sub ? String(u.sub) : null;
}
/** @description Mount owner-scoped GET/PUT /publish-policy and instant POST /publish-policy/disarm routes. */
function registerPublishPolicyRoutes(router, ctx) {
    router.get('/publish-policy', async (req, res) => {
        const sub = callerSub(req);
        if (!sub) {
            res.status(401).json({ error: 'not_authenticated' });
            return;
        }
        try {
            res.setHeader('Cache-Control', 'no-store');
            res.json(await readOwnerPublishPolicy(ctx.pool, sub));
        }
        catch (err) {
            logger.error({ err }, 'Read scheduled-publish policy failed');
            res.status(502).json({ error: err.message });
        }
    });
    router.put('/publish-policy', async (req, res) => {
        const sub = callerSub(req);
        if (!sub) {
            res.status(401).json({ error: 'not_authenticated' });
            return;
        }
        const body = (req.body || {});
        if (typeof body.ownerOptIn !== 'boolean') {
            res.status(400).json({ error: 'invalid_opt_in', message: 'ownerOptIn must be a strict boolean (true or false)' });
            return;
        }
        if (body.ownerOptIn === true && body.confirm !== true) {
            res.status(428).json({ error: 'confirm_required', message: 'Enabling scheduled publishing requires explicit confirm: true' });
            return;
        }
        try {
            res.setHeader('Cache-Control', 'no-store');
            res.json(await setOwnerPublishPolicy(ctx.pool, sub, body.ownerOptIn));
        }
        catch (err) {
            logger.error({ err }, 'Update scheduled-publish policy failed');
            res.status(502).json({ error: err.message });
        }
    });
    router.post('/publish-policy/disarm', async (req, res) => {
        const sub = callerSub(req);
        if (!sub) {
            res.status(401).json({ error: 'not_authenticated' });
            return;
        }
        try {
            res.setHeader('Cache-Control', 'no-store');
            res.json(await setOwnerPublishPolicy(ctx.pool, sub, false));
        }
        catch (err) {
            logger.error({ err }, 'Disarm scheduled-publish policy failed');
            res.status(502).json({ error: err.message });
        }
    });
}
