/**
 * Switchboard Scheduled Publishing Opt-In Policy & Content-Bound Pre-Approvals.
 *
 *
 * @module switchboard-publish-policy
 */

import * as crypto from 'crypto';
import type { Request, Response, Router } from 'express';
import { createChildLogger } from '@/shared/logger';
import type { AppContext } from '@/app/composition/app-context';
import { runRuntimeSchemaBootstrap, buildOwnerRlsPolicyStatements } from '@/shared/services/database';

const logger = createChildLogger({ module: 'switchboard-publish-policy' });

export interface OwnerPublishPolicy {
  deploymentArmed: boolean;
  ownerOptIn: boolean;
  effectiveArmed: boolean;
  armedAt: string | null;
  disarmedAt: string | null;
  updatedAt: string | null;
}

export interface PublishGateDecision {
  allowed: boolean;
  reason: 'allowed' | 'deployment_executor_disabled' | 'owner_opt_in_disabled' | 'post_not_approved';
}

export interface PostApprovalRecord {
  postId: string;
  userSub: string;
  bodySha256: string;
  platform: string;
  approvedAt: string;
}

/** @description True only when the deployment switch SWITCHBOARD_PUBLISH_EXECUTOR is explicitly enabled. */
export function isDeploymentExecutorArmed(env: NodeJS.ProcessEnv = process.env): boolean {
  return ['1', 'true', 'yes'].includes(String(env.SWITCHBOARD_PUBLISH_EXECUTOR || '').trim().toLowerCase());
}

/** @description Deterministic SHA-256 digest binding a pre-approval to the exact platform and post copy. */
export function contentApprovalHash(platform: string, body: string): string {
  const normPlatform = String(platform || '').trim().toLowerCase() === 'twitter' ? 'x' : String(platform || '').trim().toLowerCase();
  const normBody = String(body || '').trim();
  return crypto.createHash('sha256').update(`${normPlatform}\n${normBody}`, 'utf8').digest('hex');
}

/** @description True when a stored approval matches the post's exact current platform and copy. */
export function isApprovalCurrent(approval: PostApprovalRecord | undefined, platform: string, body: string): boolean {
  if (!approval) return false;
  const normPlatform = String(platform || '').trim().toLowerCase() === 'twitter' ? 'x' : String(platform || '').trim().toLowerCase();
  return approval.platform === normPlatform && approval.bodySha256 === contentApprovalHash(platform, body);
}

/**
 * @description Pure fail-closed gate for scheduled publishing. Every flag must be strict boolean `true`.
 */
export function evaluateScheduledPublishGate(input: {
  deploymentArmed: unknown;
  ownerOptIn: unknown;
  approved: unknown;
}): PublishGateDecision {
  if (input.deploymentArmed !== true) return { allowed: false, reason: 'deployment_executor_disabled' };
  if (input.ownerOptIn !== true) return { allowed: false, reason: 'owner_opt_in_disabled' };
  if (input.approved !== true) return { allowed: false, reason: 'post_not_approved' };
  return { allowed: true, reason: 'allowed' };
}

/** @description Ensure the per-owner publish-policy and post-approval tables match migration 004. */
export async function ensurePublishPolicySchema(pool: AppContext['pool']): Promise<void> {
  await runRuntimeSchemaBootstrap({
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
      ...buildOwnerRlsPolicyStatements('oshal_switchboard_publish_policy', 'user_sub'),
      ...buildOwnerRlsPolicyStatements('oshal_switchboard_post_approvals', 'user_sub'),
    ],
    requirements: [
      { table: 'oshal_switchboard_publish_policy', columns: ['user_sub', 'scheduled_publish_opt_in', 'updated_at'] },
      { table: 'oshal_switchboard_post_approvals', columns: ['post_id', 'user_sub', 'body_sha256', 'platform', 'approved_at'] },
    ],
  });
}

function toIso(v: unknown): string | null {
  if (!v) return null;
  if (v instanceof Date) return v.toISOString();
  return String(v);
}

/** @description Read one owner's scheduled-publish opt-in policy; absent row defaults fail-closed OFF. */
export async function readOwnerPublishPolicy(
  pool: AppContext['pool'],
  sub: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<OwnerPublishPolicy> {
  const deploymentArmed = isDeploymentExecutorArmed(env);
  const res = await pool.query(
    'SELECT scheduled_publish_opt_in, armed_at, disarmed_at, updated_at FROM oshal_switchboard_publish_policy WHERE user_sub = $1',
    [sub],
  );
  const row = (res.rows[0] || null) as Record<string, unknown> | null;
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
export async function setOwnerPublishPolicy(
  pool: AppContext['pool'],
  sub: string,
  optIn: boolean,
  env: NodeJS.ProcessEnv = process.env,
): Promise<OwnerPublishPolicy> {
  await pool.query(
    `INSERT INTO oshal_switchboard_publish_policy (user_sub, scheduled_publish_opt_in, armed_at, disarmed_at, updated_at)
     VALUES ($1, $2, CASE WHEN $2 THEN now() ELSE NULL END, CASE WHEN $2 THEN NULL ELSE now() END, now())
     ON CONFLICT (user_sub) DO UPDATE SET
       scheduled_publish_opt_in = EXCLUDED.scheduled_publish_opt_in,
       armed_at = CASE WHEN EXCLUDED.scheduled_publish_opt_in THEN now() ELSE oshal_switchboard_publish_policy.armed_at END,
       disarmed_at = CASE WHEN EXCLUDED.scheduled_publish_opt_in THEN oshal_switchboard_publish_policy.disarmed_at ELSE now() END,
       updated_at = now()`,
    [sub, optIn],
  );
  return readOwnerPublishPolicy(pool, sub, env);
}

/** @description Batch-read opted-in owner subjects for the background executor (returns empty set on none). */
export async function readOptedInOwners(pool: AppContext['pool'], subs: readonly string[]): Promise<Set<string>> {
  const unique = [...new Set(subs.filter(Boolean))];
  if (!unique.length) return new Set();
  const res = await pool.query(
    'SELECT user_sub FROM oshal_switchboard_publish_policy WHERE user_sub = ANY($1::text[]) AND scheduled_publish_opt_in = TRUE',
    [unique],
  );
  return new Set((res.rows as Array<{ user_sub: string }>).map((r) => r.user_sub));
}

/** @description Batch-read post pre-approval records keyed by post_id. */
export async function readPostApprovals(pool: AppContext['pool'], postIds: readonly string[]): Promise<Map<string, PostApprovalRecord>> {
  const unique = [...new Set(postIds.filter(Boolean))];
  if (!unique.length) return new Map();
  const res = await pool.query(
    'SELECT post_id, user_sub, body_sha256, platform, approved_at FROM oshal_switchboard_post_approvals WHERE post_id = ANY($1::uuid[])',
    [unique],
  );
  const map = new Map<string, PostApprovalRecord>();
  for (const r of res.rows as Array<Record<string, unknown>>) {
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
export async function recordPostApproval(
  pool: AppContext['pool'],
  sub: string,
  postId: string,
  platform: string,
  body: string,
): Promise<PostApprovalRecord> {
  const normPlatform = String(platform || '').trim().toLowerCase() === 'twitter' ? 'x' : String(platform || '').trim().toLowerCase();
  const hash = contentApprovalHash(normPlatform, body);
  const res = await pool.query(
    `INSERT INTO oshal_switchboard_post_approvals (post_id, user_sub, body_sha256, platform, approved_at)
     VALUES ($1, $2, $3, $4, now())
     ON CONFLICT (post_id) DO UPDATE SET
       user_sub = EXCLUDED.user_sub,
       body_sha256 = EXCLUDED.body_sha256,
       platform = EXCLUDED.platform,
       approved_at = now()
     RETURNING post_id, user_sub, body_sha256, platform, approved_at`,
    [postId, sub, hash, normPlatform],
  );
  const row = res.rows[0] as Record<string, unknown>;
  return {
    postId: String(row?.post_id ?? postId),
    userSub: String(row?.user_sub ?? sub),
    bodySha256: String(row?.body_sha256 ?? hash),
    platform: String(row?.platform ?? normPlatform),
    approvedAt: toIso(row?.approved_at) || new Date().toISOString(),
  };
}

/** @description Clear any stored pre-approval for a post owned by `sub` (called on edit or delete). */
export async function clearPostApproval(pool: AppContext['pool'], sub: string, postId: string): Promise<void> {
  await pool.query('DELETE FROM oshal_switchboard_post_approvals WHERE user_sub = $1 AND post_id = $2', [sub, postId]);
}

function callerSub(req: Request): string | null {
  const u = (req as { oidc?: { user?: { sub?: string } } }).oidc?.user;
  return u?.sub ? String(u.sub) : null;
}

/** @description Mount owner-scoped GET/PUT /publish-policy and instant POST /publish-policy/disarm routes. */
export function registerPublishPolicyRoutes(router: Router, ctx: AppContext): void {
  router.get('/publish-policy', async (req: Request, res: Response) => {
    const sub = callerSub(req);
    if (!sub) { res.status(401).json({ error: 'not_authenticated' }); return; }
    try {
      res.setHeader('Cache-Control', 'no-store');
      res.json(await readOwnerPublishPolicy(ctx.pool, sub));
    } catch (err) {
      logger.error({ err }, 'Read scheduled-publish policy failed');
      res.status(502).json({ error: (err as Error).message });
    }
  });

  router.put('/publish-policy', async (req: Request, res: Response) => {
    const sub = callerSub(req);
    if (!sub) { res.status(401).json({ error: 'not_authenticated' }); return; }
    const body = (req.body || {}) as Record<string, unknown>;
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
    } catch (err) {
      logger.error({ err }, 'Update scheduled-publish policy failed');
      res.status(502).json({ error: (err as Error).message });
    }
  });

  router.post('/publish-policy/disarm', async (req: Request, res: Response) => {
    const sub = callerSub(req);
    if (!sub) { res.status(401).json({ error: 'not_authenticated' }); return; }
    try {
      res.setHeader('Cache-Control', 'no-store');
      res.json(await setOwnerPublishPolicy(ctx.pool, sub, false));
    } catch (err) {
      logger.error({ err }, 'Disarm scheduled-publish policy failed');
      res.status(502).json({ error: (err as Error).message });
    }
  });
}
