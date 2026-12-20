"use strict";
/**
 *
 * @module marketing-email-events-model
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
exports.EMAIL_EVENT_TYPES = void 0;
exports.decodeSvixSecret = decodeSvixSecret;
exports.computeSvixSignature = computeSvixSignature;
exports.verifySvixSignature = verifySvixSignature;
exports.parseResendWebhookPayload = parseResendWebhookPayload;
const crypto = __importStar(require("node:crypto"));
const marketing_audience_model_1 = require("./marketing-audience-model");
/** @description Canonical email delivery event types stored in the audit ledger. */
exports.EMAIL_EVENT_TYPES = ['delivered', 'clicked', 'bounced', 'complained', 'delivery_delayed'];
const UUID_SHAPE_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SOFT_BOUNCE_RE = /\b(soft|transient|temporary|mailbox[_\s-]?full|greylist|deferred|rate[_\s-]?limit)\b/i;
const TYPE_ALIASES = {
    'email.delivered': 'delivered',
    delivered: 'delivered',
    'email.clicked': 'clicked',
    clicked: 'clicked',
    'email.bounced': 'bounced',
    bounced: 'bounced',
    bounce: 'bounced',
    'email.complained': 'complained',
    complained: 'complained',
    complaint: 'complained',
    'email.delivery_delayed': 'delivery_delayed',
    delivery_delayed: 'delivery_delayed',
};
/** @description Decode a Svix signing secret (`whsec_<base64>` or UTF-8 string) into raw key bytes. */
function decodeSvixSecret(secret) {
    if (typeof secret !== 'string')
        return null;
    const trimmed = secret.trim();
    if (!trimmed)
        return null;
    if (trimmed.startsWith('whsec_')) {
        const raw = Buffer.from(trimmed.slice(6), 'base64');
        return raw.length > 0 ? raw : null;
    }
    return Buffer.from(trimmed, 'utf8');
}
/**
 * @description Compute the canonical Resend / Svix v1 HMAC-SHA256 webhook signature header value
 * (`v1,<base64>`) over `${svixId}.${svixTimestamp}.${rawBody}`.
 */
function computeSvixSignature(secret, svixId, svixTimestamp, rawBody) {
    const key = decodeSvixSecret(secret);
    if (!key)
        throw new Error('webhook_secret_required');
    const mac = crypto
        .createHmac('sha256', key)
        .update(`${svixId}.${String(svixTimestamp)}.${rawBody}`, 'utf8')
        .digest('base64');
    return `v1,${mac}`;
}
/**
 * @description Verify a Resend / Svix v1 webhook signature in constant time with replay-window
 * enforcement (`toleranceSec`, default 300s). Fails closed on any missing, expired, or invalid input.
 */
function verifySvixSignature(input) {
    const key = decodeSvixSecret(input?.secret);
    if (!key)
        return { ok: false, reason: 'missing_secret' };
    const id = typeof input?.svixId === 'string' ? input.svixId.trim() : '';
    const tsStr = input?.svixTimestamp !== undefined && input?.svixTimestamp !== null
        ? String(input.svixTimestamp).trim() : '';
    const sigHeader = typeof input?.svixSignature === 'string' ? input.svixSignature.trim() : '';
    if (!id || !tsStr || !sigHeader)
        return { ok: false, reason: 'missing_signature_headers' };
    const tsSec = Number(tsStr);
    if (!Number.isFinite(tsSec) || !Number.isInteger(tsSec))
        return { ok: false, reason: 'invalid_timestamp' };
    const now = input.nowSec ?? Math.floor(Date.now() / 1000);
    const tolerance = input.toleranceSec ?? 300;
    if (Math.abs(now - tsSec) > tolerance)
        return { ok: false, reason: 'timestamp_out_of_tolerance' };
    const expectedB64 = crypto
        .createHmac('sha256', key)
        .update(`${id}.${tsStr}.${input.rawBody}`, 'utf8')
        .digest('base64');
    const expectedBuf = Buffer.from(expectedB64, 'utf8');
    for (const token of sigHeader.split(/\s+/)) {
        const parts = token.split(',');
        if (parts.length !== 2 || parts[0] !== 'v1' || !parts[1])
            continue;
        const candBuf = Buffer.from(parts[1], 'utf8');
        if (candBuf.length === expectedBuf.length && crypto.timingSafeEqual(candBuf, expectedBuf)) {
            return { ok: true };
        }
    }
    return { ok: false, reason: 'signature_mismatch' };
}
function extractFirstRecipient(data, root) {
    const candidates = [];
    if (Array.isArray(data.to))
        candidates.push(...data.to);
    else if (data.to)
        candidates.push(data.to);
    candidates.push(data.email, data.recipient, root.email, root.recipient);
    for (const c of candidates) {
        const norm = (0, marketing_audience_model_1.normalizeEmail)(c);
        if (norm)
            return norm;
    }
    return null;
}
function classifyBounceType(eventType, data, root) {
    if (eventType !== 'bounced')
        return '';
    const bounceObj = (data.bounce && typeof data.bounce === 'object' ? data.bounce : {});
    const raw = String(bounceObj.type ?? bounceObj.subType ?? data.bounce_type ?? data.bounceType ?? root.bounceType ?? root.bounce_type ?? '').trim();
    if (raw && SOFT_BOUNCE_RE.test(raw))
        return 'soft';
    return 'hard';
}
function extractReason(eventType, bounceType, data, root) {
    const bounceObj = (data.bounce && typeof data.bounce === 'object' ? data.bounce : {});
    const raw = String(bounceObj.message ?? data.reason ?? root.reason ?? (eventType === 'bounced' ? `${bounceType}_bounce` : eventType)).trim();
    return raw.slice(0, 240);
}
/**
 * @description Parse and normalize an incoming Resend/Svix delivery-event payload into canonical
 * audit fields and deterministic suppression decision (`shouldSuppress` is true on hard bounce
 * and complaint, false on soft bounce / delivered / clicked / delayed).
 */
function parseResendWebhookPayload(raw, fallbackEventId, nowIso = new Date().toISOString()) {
    const root = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {});
    const data = (root.data && typeof root.data === 'object' && !Array.isArray(root.data)
        ? root.data : {});
    const rawType = String(root.type ?? root.event ?? '').trim().toLowerCase();
    const eventType = TYPE_ALIASES[rawType];
    if (!eventType) {
        return {
            ok: false,
            error: 'unsupported_email_event_type',
            message: 'type must be email.delivered, email.clicked, email.bounced, email.complained, or email.delivery_delayed.',
        };
    }
    const recipientEmail = extractFirstRecipient(data, root);
    const rawHash = typeof (data.recipientHash ?? root.recipientHash) === 'string'
        ? String(data.recipientHash ?? root.recipientHash).trim().toLowerCase() : '';
    const recipientHash = recipientEmail ? (0, marketing_audience_model_1.hashAddress)(recipientEmail) : rawHash;
    if (!recipientHash) {
        return { ok: false, error: 'recipient_required', message: 'Webhook payload must include a valid recipient email.' };
    }
    const bounceType = classifyBounceType(eventType, data, root);
    const rawDelId = String(data.deliveryId ?? data.delivery_id ?? root.deliveryId ?? '').trim();
    const deliveryId = UUID_SHAPE_RE.test(rawDelId) ? rawDelId : null;
    const rawRef = String(data.email_id ?? data.emailId ?? data.providerRef ?? root.providerRef ?? '').trim();
    const providerRef = rawRef ? rawRef.slice(0, 160) : null;
    const rawEvtId = String(root.event_id ?? root.id ?? fallbackEventId ?? '').trim();
    const providerEventId = rawEvtId ? rawEvtId.slice(0, 160) : null;
    const tsMs = Date.parse(String(root.created_at ?? data.created_at ?? root.occurredAt ?? ''));
    const occurredAt = Number.isFinite(tsMs) ? new Date(tsMs).toISOString() : nowIso;
    return {
        ok: true,
        event: {
            provider: 'resend',
            providerEventId,
            providerRef,
            deliveryId,
            eventType,
            bounceType,
            recipientEmail,
            recipientHash,
            shouldSuppress: eventType === 'complained' || (eventType === 'bounced' && bounceType === 'hard'),
            reason: extractReason(eventType, bounceType, data, root),
            occurredAt,
        },
    };
}
