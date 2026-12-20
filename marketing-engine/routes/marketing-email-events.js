"use strict";
/**
 *
 * @module marketing-email-events
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.ensureEmailEventsSchema = ensureEmailEventsSchema;
exports.ingestEmailWebhook = ingestEmailWebhook;
exports.simulateEmailEvent = simulateEmailEvent;
exports.listEmailEvents = listEmailEvents;
exports.registerEmailEventRoutes = registerEmailEventRoutes;
const database_1 = require("@/shared/services/database");
const marketing_email_events_model_1 = require("./marketing-email-events-model");
const marketing_support_1 = require("./marketing-support");
const EMAIL_EVENTS_DDL = [
    `CREATE TABLE IF NOT EXISTS oshal_marketing_email_events (
    event_id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_sub          TEXT NOT NULL,
    delivery_id        UUID REFERENCES oshal_marketing_deliveries (delivery_id) ON DELETE SET NULL,
    provider           TEXT NOT NULL DEFAULT 'resend',
    provider_event_id  TEXT,
    event_type         TEXT NOT NULL CHECK (event_type IN ('delivered','clicked','bounced','complained','delivery_delayed')),
    bounce_type        TEXT NOT NULL DEFAULT '' CHECK (bounce_type IN ('hard','soft','')),
    recipient_hash     TEXT NOT NULL,
    signature_verified BOOLEAN NOT NULL DEFAULT FALSE,
    suppressed         BOOLEAN NOT NULL DEFAULT FALSE,
    revoked_consents   INTEGER NOT NULL DEFAULT 0,
    raw_reason         TEXT NOT NULL DEFAULT '',
    occurred_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
    `CREATE INDEX IF NOT EXISTS idx_oshal_marketing_email_events_owner_created
    ON oshal_marketing_email_events (owner_sub, created_at DESC)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_oshal_marketing_email_events_owner_prov_evt
    ON oshal_marketing_email_events (owner_sub, provider_event_id)
    WHERE provider_event_id IS NOT NULL`,
];
/** @description Ensure 014-marketing-email-events schema + exact-owner FORCE RLS at lazy DDL. */
async function ensureEmailEventsSchema(pool) {
    await (0, database_1.runRuntimeSchemaBootstrap)({
        pool,
        moduleName: 'marketing-email-events',
        statements: [
            ...EMAIL_EVENTS_DDL,
            ...(0, database_1.buildOwnerRlsPolicyStatements)('oshal_marketing_email_events', 'owner_sub'),
        ],
        requirements: [
            {
                table: 'oshal_marketing_email_events',
                columns: ['event_id', 'owner_sub', 'event_type', 'bounce_type', 'recipient_hash', 'signature_verified', 'suppressed'],
            },
        ],
    });
}
function readHeader(req, names) {
    const hdrs = (req.headers ?? {});
    for (const name of names) {
        const direct = typeof req.get === 'function' ? req.get(name) : undefined;
        const raw = direct ?? hdrs[name] ?? hdrs[name.toLowerCase()];
        if (typeof raw === 'string' && raw.trim())
            return raw.trim();
    }
    return '';
}
async function resolveOwnedDeliveryId(pool, sub, ev) {
    if (ev.deliveryId) {
        const hit = await (0, marketing_support_1.safeRows)(pool, 'SELECT delivery_id FROM oshal_marketing_deliveries WHERE owner_sub = $1 AND delivery_id = $2 LIMIT 1', [sub, ev.deliveryId]);
        if (hit[0]?.delivery_id)
            return String(hit[0].delivery_id);
    }
    if (ev.providerRef) {
        const hit = await (0, marketing_support_1.safeRows)(pool, 'SELECT delivery_id FROM oshal_marketing_deliveries WHERE owner_sub = $1 AND provider_ref = $2 ORDER BY created_at DESC LIMIT 1', [sub, ev.providerRef]);
        if (hit[0]?.delivery_id)
            return String(hit[0].delivery_id);
    }
    return null;
}
async function updateDeliveryRow(pool, sub, deliveryId, ev) {
    if (!deliveryId)
        return;
    if (ev.eventType === 'clicked') {
        await pool.query('UPDATE oshal_marketing_deliveries SET clicked_at = COALESCE(clicked_at, $3::timestamptz) WHERE owner_sub = $1 AND delivery_id = $2', [sub, deliveryId, ev.occurredAt]);
    }
    else if (ev.eventType === 'bounced') {
        await pool.query('UPDATE oshal_marketing_deliveries SET bounced_at = COALESCE(bounced_at, $3::timestamptz) WHERE owner_sub = $1 AND delivery_id = $2', [sub, deliveryId, ev.occurredAt]);
    }
    else if (ev.eventType === 'complained') {
        await pool.query('UPDATE oshal_marketing_deliveries SET complained_at = COALESCE(complained_at, $3::timestamptz) WHERE owner_sub = $1 AND delivery_id = $2', [sub, deliveryId, ev.occurredAt]);
    }
    else if (ev.eventType === 'delivered') {
        await pool.query(`UPDATE oshal_marketing_deliveries SET status = 'sent' WHERE owner_sub = $1 AND delivery_id = $2 AND status IN ('queued','pending')`, [sub, deliveryId]);
    }
}
async function applyEmailSuppression(pool, sub, ev) {
    if (!ev.shouldSuppress)
        return { suppressed: false, revokedConsents: 0 };
    const suppReason = ev.eventType === 'complained' ? 'complaint' : 'hard_bounce';
    await (0, marketing_support_1.rows)(pool, `INSERT INTO oshal_marketing_suppressions (owner_sub, channel, address_hash, reason, source)
     VALUES ($1,'email',$2,$3,'email_webhook')
     ON CONFLICT (owner_sub, channel, address_hash)
     DO UPDATE SET reason = EXCLUDED.reason, source = EXCLUDED.source
     RETURNING suppression_id`, [sub, ev.recipientHash, suppReason]);
    const contacts = await (0, marketing_support_1.safeRows)(pool, 'SELECT contact_id FROM oshal_marketing_contacts WHERE owner_sub = $1 AND email_hash = $2', [sub, ev.recipientHash]);
    let revokedConsents = 0;
    const patch = JSON.stringify({ revokedAt: ev.occurredAt, revokedVia: `email_webhook_${suppReason}`, reason: ev.reason });
    for (const c of contacts) {
        const rev = await (0, marketing_support_1.rows)(pool, `UPDATE oshal_marketing_consents
          SET status = 'revoked', evidence = COALESCE(evidence, '{}'::jsonb) || $3::jsonb, updated_at = now()
        WHERE owner_sub = $1 AND contact_id = $2 AND channel = 'email' AND status <> 'revoked'
        RETURNING consent_id`, [sub, c.contact_id, patch]);
        revokedConsents += rev.length;
    }
    await pool.query(`UPDATE oshal_marketing_contacts SET status = 'suppressed', updated_at = now() WHERE owner_sub = $1 AND email_hash = $2`, [sub, ev.recipientHash]);
    return { suppressed: true, revokedConsents };
}
async function processEmailEvent(pool, sub, ev, signatureVerified) {
    if (ev.providerEventId) {
        const dup = await (0, marketing_support_1.safeRows)(pool, 'SELECT * FROM oshal_marketing_email_events WHERE owner_sub = $1 AND provider_event_id = $2 LIMIT 1', [sub, ev.providerEventId]);
        if (dup[0]) {
            return { duplicate: true, event: dup[0], suppressed: Boolean(dup[0].suppressed), revokedConsents: Number(dup[0].revoked_consents || 0), deliveryId: dup[0].delivery_id ? String(dup[0].delivery_id) : null };
        }
    }
    const deliveryId = await resolveOwnedDeliveryId(pool, sub, ev);
    await updateDeliveryRow(pool, sub, deliveryId, ev);
    const { suppressed, revokedConsents } = await applyEmailSuppression(pool, sub, ev);
    const stored = (await (0, marketing_support_1.rows)(pool, `INSERT INTO oshal_marketing_email_events
       (owner_sub, delivery_id, provider, provider_event_id, event_type, bounce_type,
        recipient_hash, signature_verified, suppressed, revoked_consents, raw_reason, occurred_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::timestamptz)
     RETURNING *`, [sub, deliveryId, ev.provider, ev.providerEventId, ev.eventType, ev.bounceType, ev.recipientHash, signatureVerified, suppressed, revokedConsents, ev.reason, ev.occurredAt]))[0];
    return { duplicate: false, event: stored ?? { event_type: ev.eventType, bounce_type: ev.bounceType, suppressed }, suppressed, revokedConsents, deliveryId };
}
/**
 * @description POST /deliveries/email-webhook — fail-closed Resend/Svix HMAC-SHA256 verified
 * delivery-event endpoint. Refuses missing/forged/expired signatures with 401 and zero writes.
 */
async function ingestEmailWebhook(ctx, sub, req, res) {
    const b = (req.body ?? {});
    const svixId = readHeader(req, ['svix-id', 'webhook-id']);
    const svixTimestamp = readHeader(req, ['svix-timestamp', 'webhook-timestamp']);
    const svixSignature = readHeader(req, ['svix-signature', 'webhook-signature']);
    const rawBody = typeof b.rawBody === 'string'
        ? b.rawBody
        : (typeof req.rawBody === 'string'
            ? String(req.rawBody)
            : JSON.stringify(b));
    const envSecret = (process.env.MARKETING_EMAIL_WEBHOOK_SECRET || process.env.RESEND_WEBHOOK_SECRET || '').trim();
    const secret = envSecret || (typeof b.webhookSecret === 'string' ? b.webhookSecret : '');
    const sig = (0, marketing_email_events_model_1.verifySvixSignature)({ secret, svixId, svixTimestamp, svixSignature, rawBody });
    if (!sig.ok) {
        res.status(401).json({ error: 'invalid_webhook_signature', reason: sig.reason });
        return;
    }
    const payload = typeof b.rawBody === 'string' ? (() => { try {
        return JSON.parse(b.rawBody);
    }
    catch {
        return null;
    } })() : b;
    const parsed = (0, marketing_email_events_model_1.parseResendWebhookPayload)(payload, svixId);
    if (!parsed.ok) {
        res.status(400).json({ error: parsed.error, message: parsed.message });
        return;
    }
    const outcome = await processEmailEvent(ctx.pool, sub, parsed.event, true);
    res.json({ ok: true, signatureVerified: true, ...outcome });
}
/** @description POST /deliveries/email-events/simulate — authenticated Compliance tester. */
async function simulateEmailEvent(ctx, sub, req, res) {
    const parsed = (0, marketing_email_events_model_1.parseResendWebhookPayload)(req.body ?? {}, null);
    if (!parsed.ok) {
        res.status(400).json({ error: parsed.error, message: parsed.message });
        return;
    }
    const outcome = await processEmailEvent(ctx.pool, sub, parsed.event, false);
    res.json({ ok: true, signatureVerified: false, ...outcome });
}
/** @description GET /deliveries/email-events — owner-scoped email delivery event log & counts. */
async function listEmailEvents(ctx, sub, _req, res) {
    const list = await (0, marketing_support_1.safeRows)(ctx.pool, `SELECT event_id, delivery_id, provider, provider_event_id, event_type, bounce_type,
            recipient_hash, signature_verified, suppressed, revoked_consents, raw_reason, occurred_at, created_at
       FROM oshal_marketing_email_events
      WHERE owner_sub = $1
      ORDER BY created_at DESC
      LIMIT 100`, [sub]);
    const counts = { delivered: 0, clicked: 0, bounced: 0, complained: 0, delivery_delayed: 0, suppressed: 0 };
    for (const row of list) {
        const k = String(row.event_type || '');
        if (k in counts)
            counts[k] += 1;
        if (row.suppressed)
            counts.suppressed += 1;
    }
    res.json({ events: list, counts });
}
/** @description Register P1 signed email delivery-event routes under /api/marketing. */
function registerEmailEventRoutes(router, ctx) {
    ensureEmailEventsSchema(ctx.pool).catch((err) => marketing_support_1.logger.error({ err }, 'Failed to ensure marketing-engine email events schema'));
    router.post('/deliveries/email-webhook', (0, marketing_support_1.authed)(ctx, ingestEmailWebhook));
    router.get('/deliveries/email-events', (0, marketing_support_1.authed)(ctx, listEmailEvents));
    router.post('/deliveries/email-events/simulate', (0, marketing_support_1.authed)(ctx, simulateEmailEvent));
}
