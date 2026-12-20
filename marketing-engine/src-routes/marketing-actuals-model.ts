/**
 *
 * @module marketing-actuals-model
 */

import { normalizeChannelKey, type BudgetValidationResult } from './marketing-budget-model';

export const ACTUAL_SOURCES = ['manual', 'plaid', 'email', 'sms', 'ads', 'invoice'] as const;
export type ActualSource = typeof ACTUAL_SOURCES[number];

export const RECORDABLE_SOURCES = ['manual', 'plaid', 'ads', 'invoice'] as const;
export type RecordableActualSource = typeof RECORDABLE_SOURCES[number];

/** Default unit costs in micro-dollars (1_000_000 = $1.00): $0.001/email, $0.0079/SMS segment. */
export const DEFAULT_EMAIL_UNIT_COST_MICROS = 1000;
export const DEFAULT_SMS_UNIT_COST_MICROS = 7900;

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const REF_ID_RE = /^[A-Za-z0-9._:@/-]{1,128}$/;
const MAX_CENTS = 100_000_000_00; // $100M safety bound
const MAX_MICROS = 10_000_000; // $10 per single message safety bound

export interface NormalizedActualInput {
  source: RecordableActualSource;
  channel: string;
  amountCents: number;
  occurredOn: string;
  referenceId: string | null;
  note: string;
  evidence: Record<string, unknown>;
}

export interface MessagingUsageActualDraft {
  source: 'email' | 'sms';
  channel: 'email' | 'sms';
  amountCents: number;
  occurredOn: string;
  referenceId: string;
  note: string;
  evidence: {
    kind: 'messaging_usage';
    channel: 'email' | 'sms';
    deliveredCount: number;
    unitCostMicros: number;
    windowKey: string;
    sampleIds: string[];
  };
}

export interface CampaignActualsSummary {
  totalActualCents: number;
  count: number;
  bySource: Record<string, number>;
  byChannel: Record<string, number>;
}

function parsePositiveCents(body: Record<string, unknown>): number | null {
  if (body.amountCents !== undefined && body.amountCents !== null && body.amountCents !== '') {
    const n = Number(body.amountCents);
    return Number.isSafeInteger(n) && n > 0 && n <= MAX_CENTS ? n : null;
  }
  const rawUsd = body.amountUsd ?? body.amount_usd ?? body.amount;
  if (rawUsd === undefined || rawUsd === null || rawUsd === '') return null;
  const usd = Number(String(rawUsd).trim());
  if (!Number.isFinite(usd) || usd <= 0) return null;
  const cents = Math.round(usd * 100);
  return Number.isSafeInteger(cents) && cents > 0 && cents <= MAX_CENTS ? cents : null;
}

/** Validate an ISO YYYY-MM-DD calendar date string (rejects non-existent calendar dates). */
export function normalizeIsoDate(raw: unknown, fallback?: string): string | null {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return fallback ?? new Date().toISOString().slice(0, 10);
  }
  const s = String(raw).trim().slice(0, 10);
  if (!ISO_DATE_RE.test(s)) return null;
  const d = new Date(`${s}T00:00:00.000Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === s ? s : null;
}

/** Validate a reference/transaction id used for idempotent tagging and untagging. */
export function normalizeReferenceId(raw: unknown): string | null {
  if (raw === undefined || raw === null) return null;
  const s = String(raw).trim();
  if (!s) return null;
  return REF_ID_RE.test(s) ? s : null;
}

function buildActualEvidence(
  source: RecordableActualSource,
  body: Record<string, unknown>,
  referenceId: string | null,
  note: string,
  recordedAt: string,
): BudgetValidationResult<Record<string, unknown>> {
  const extra = body.evidence && typeof body.evidence === 'object' && !Array.isArray(body.evidence)
    ? (body.evidence as Record<string, unknown>)
    : {};
  if (source === 'plaid') {
    if (!referenceId) {
      return { ok: false, error: 'transaction_id_required', message: 'Tagged transaction actuals require transactionId.' };
    }
    const merchant = typeof (body.merchantName ?? body.merchant_name ?? extra.merchantName) === 'string'
      ? String(body.merchantName ?? body.merchant_name ?? extra.merchantName).trim().slice(0, 160)
      : '';
    const accountLabel = typeof (body.accountLabel ?? body.account_label ?? extra.accountLabel) === 'string'
      ? String(body.accountLabel ?? body.account_label ?? extra.accountLabel).trim().slice(0, 120)
      : '';
    return {
      ok: true,
      value: { kind: 'transaction_tag', transactionId: referenceId, merchantName: merchant || null, accountLabel: accountLabel || null, note: note || null, taggedAt: recordedAt },
    };
  }
  if (!note && !referenceId && Object.keys(extra).length === 0) {
    return { ok: false, error: 'actual_evidence_required', message: 'Every actual requires a note, referenceId, or structured evidence.' };
  }
  return {
    ok: true,
    value: { ...extra, kind: source === 'manual' ? 'manual_entry' : source, note: note || null, referenceId, recordedAt },
  };
}

/**
 * @description Validate and normalize a manual, tagged transaction (Plaid), invoice, or ads actual.
 */
export function normalizeActualInput(
  raw: unknown,
  opts: { nowIso?: string } = {},
): BudgetValidationResult<NormalizedActualInput> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'invalid_actual_payload', message: 'Actual body must be a JSON object.' };
  }
  const body = raw as Record<string, unknown>;
  const rawSource = typeof body.source === 'string' ? body.source.trim().toLowerCase() : 'manual';
  if (!(RECORDABLE_SOURCES as readonly string[]).includes(rawSource)) {
    return { ok: false, error: 'invalid_actual_source', message: `source must be one of ${RECORDABLE_SOURCES.join(', ')}.` };
  }
  const source = rawSource as RecordableActualSource;
  const channel = normalizeChannelKey(body.channel ?? (source === 'plaid' ? 'general' : ''));
  if (!channel) {
    return { ok: false, error: 'invalid_channel', message: 'channel must be a lowercase slug (e.g. email, linkedin, general).' };
  }
  const amountCents = parsePositiveCents(body);
  if (amountCents === null) {
    return { ok: false, error: 'invalid_amount', message: 'amountCents (or amountUsd) must be a positive amount.' };
  }
  const nowIso = opts.nowIso ?? new Date().toISOString();
  const occurredOn = normalizeIsoDate(body.occurredOn ?? body.occurred_on, nowIso.slice(0, 10));
  if (!occurredOn) {
    return { ok: false, error: 'invalid_occurred_on', message: 'occurredOn must be a valid YYYY-MM-DD date.' };
  }
  const rawRef = body.transactionId ?? body.transaction_id ?? body.referenceId ?? body.reference_id;
  const referenceId = rawRef !== undefined && rawRef !== null && String(rawRef).trim() !== ''
    ? normalizeReferenceId(rawRef)
    : null;
  if (rawRef !== undefined && rawRef !== null && String(rawRef).trim() !== '' && !referenceId) {
    return { ok: false, error: 'invalid_reference_id', message: 'transactionId/referenceId contains invalid characters.' };
  }
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, 400) : '';
  const ev = buildActualEvidence(source, body, referenceId, note, nowIso);
  if (!ev.ok) return ev;
  return {
    ok: true,
    value: { source, channel, amountCents, occurredOn, referenceId, note: note || (source === 'plaid' ? `Tagged transaction ${referenceId}` : ''), evidence: ev.value },
  };
}

function parseUnitCostMicros(raw: unknown, fallback: number): number | null {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 && n <= MAX_MICROS ? n : null;
}

function buildUsageDraft(
  ch: 'email' | 'sms',
  ids: string[],
  micros: number,
  occurredOn: string,
  windowKey: string,
): MessagingUsageActualDraft {
  const unit = ch === 'email' ? 'email' : 'SMS';
  const amountCents = Math.max(1, Math.round((ids.length * micros) / 10_000));
  const unitUsd = (micros / 1_000_000).toFixed(4);
  return {
    source: ch,
    channel: ch,
    amountCents,
    occurredOn,
    referenceId: `${ch}:${windowKey}`,
    note: `${ids.length} delivered ${unit} message${ids.length === 1 ? '' : 's'} at $${unitUsd}/${unit}`,
    evidence: { kind: 'messaging_usage', channel: ch, deliveredCount: ids.length, unitCostMicros: micros, windowKey, sampleIds: ids.slice(0, 25) },
  };
}

/**
 * @description Compute deterministic integer-cent email and SMS usage actual drafts from real
 * delivered ledger rows. Returns zero drafts for channels with 0 delivered messages (never invents spend).
 */
export function computeMessagingUsageActuals(input: {
  emailDeliveryIds: string[];
  smsDeliveryIds: string[];
  emailUnitCostMicros?: unknown;
  smsUnitCostMicros?: unknown;
  occurredOn?: string;
  windowKey?: string;
}): BudgetValidationResult<{ drafts: MessagingUsageActualDraft[]; skippedChannels: Array<'email' | 'sms'> }> {
  const emailMicros = parseUnitCostMicros(input.emailUnitCostMicros, DEFAULT_EMAIL_UNIT_COST_MICROS);
  if (emailMicros === null) return { ok: false, error: 'invalid_email_unit_cost', message: 'emailUnitCostMicros must be a positive integer micro-dollar rate.' };
  const smsMicros = parseUnitCostMicros(input.smsUnitCostMicros, DEFAULT_SMS_UNIT_COST_MICROS);
  if (smsMicros === null) return { ok: false, error: 'invalid_sms_unit_cost', message: 'smsUnitCostMicros must be a positive integer micro-dollar rate.' };
  const occurredOn = normalizeIsoDate(input.occurredOn, new Date().toISOString().slice(0, 10));
  if (!occurredOn) return { ok: false, error: 'invalid_occurred_on', message: 'occurredOn must be YYYY-MM-DD.' };
  const windowKey = normalizeReferenceId(input.windowKey || occurredOn) ?? occurredOn;
  const drafts: MessagingUsageActualDraft[] = [];
  const skippedChannels: Array<'email' | 'sms'> = [];
  for (const [ch, ids, micros] of [['email', input.emailDeliveryIds, emailMicros], ['sms', input.smsDeliveryIds, smsMicros]] as const) {
    if (!ids.length) skippedChannels.push(ch);
    else drafts.push(buildUsageDraft(ch, ids, micros, occurredOn, windowKey));
  }
  return { ok: true, value: { drafts, skippedChannels } };
}

/**
 * @description Roll up owner-scoped campaign actual rows into exact integer-cent totals by source and channel.
 */
export function summarizeCampaignActuals(actualRows: Array<Record<string, unknown>>): CampaignActualsSummary {
  let totalActualCents = 0;
  const bySource: Record<string, number> = {};
  const byChannel: Record<string, number> = {};
  for (const r of actualRows) {
    const cents = Number(r.amount_cents ?? r.amountCents ?? 0);
    if (!Number.isSafeInteger(cents) || cents <= 0) continue;
    totalActualCents += cents;
    const src = typeof r.source === 'string' && r.source ? r.source : 'manual';
    const ch = typeof r.channel === 'string' && r.channel ? r.channel : 'general';
    bySource[src] = (bySource[src] ?? 0) + cents;
    byChannel[ch] = (byChannel[ch] ?? 0) + cents;
  }
  return { totalActualCents, count: actualRows.length, bySource, byChannel };
}
