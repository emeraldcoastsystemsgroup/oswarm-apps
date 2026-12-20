'use strict';

const crypto = require('node:crypto');
const { normalizePhone, parseSmsKeyword, formatVoicemailAlert, inferUrgency, DEFAULT_GREETINGS } = require('./service-voicemail');

const newId = () => crypto.randomUUID();
const newToken = () => crypto.randomBytes(32).toString('hex');

const DEFAULT_BUSINESSES = [
  {
    slug: 'sample-handyman',
    display_name: 'Harborview Handyman',
    trade_pack: 'handyman',
    ledger_book_slug: 'sample-company',
    ledger_line_slug: 'sample-handyman',
    compliance_pack: 'US-LOCAL-STANDARD',
    voicemail_greeting: DEFAULT_GREETINGS.handyman,
    drive_buffer_minutes: 25,
    deposit_bps: 2500,
  },
  {
    slug: 'sample-cleaning',
    display_name: 'Harborview Cleaning',
    trade_pack: 'cleaning',
    ledger_book_slug: 'sample-company',
    ledger_line_slug: 'sample-cleaning',
    compliance_pack: 'US-LOCAL-STANDARD',
    voicemail_greeting: DEFAULT_GREETINGS.cleaning,
    drive_buffer_minutes: 25,
    deposit_bps: 2500,
  },
];

async function withTx(pool, fn) {
  if (typeof pool.connect !== 'function') return fn(pool);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* preserve original error */ }
    throw err;
  } finally {
    if (typeof client.release === 'function') client.release();
  }
}

/** Seed sample Handyman & Cleaning businesses idempotently under one installation. */
async function ensureBusinesses(pool, sub, list = DEFAULT_BUSINESSES) {
  return withTx(pool, async (q) => {
    const out = [];
    for (const biz of list) {
      const found = (await q.query('SELECT * FROM svc_businesses WHERE owner_sub = $1 AND slug = $2', [sub, biz.slug])).rows[0];
      if (found) { out.push(found); continue; }
      const id = newId();
      await q.query(`INSERT INTO svc_businesses (id, owner_sub, slug, display_name, trade_pack, ledger_book_slug, ledger_line_slug,
        compliance_pack, phone_number, owner_forward_phone, voicemail_greeting, drive_buffer_minutes, deposit_bps)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
      [id, sub, biz.slug, biz.display_name, biz.trade_pack, biz.ledger_book_slug, biz.ledger_line_slug,
        biz.compliance_pack || 'US-LOCAL-STANDARD', biz.phone_number || null, biz.owner_forward_phone || null,
        biz.voicemail_greeting || DEFAULT_GREETINGS[biz.trade_pack] || DEFAULT_GREETINGS.general,
        biz.drive_buffer_minutes ?? 25, biz.deposit_bps ?? 2500]);
      out.push((await q.query('SELECT * FROM svc_businesses WHERE owner_sub = $1 AND id = $2', [sub, id])).rows[0]);
    }
    return out;
  });
}

async function getBusiness(q, sub, idOrSlug) {
  return (await q.query('SELECT * FROM svc_businesses WHERE owner_sub = $1 AND (id = $2 OR slug = $2)', [sub, idOrSlug])).rows[0] || null;
}

async function updateBusinessPhone(pool, sub, idOrSlug, input) {
  const biz = await getBusiness(pool, sub, idOrSlug);
  if (!biz) return { ok: false, status: 404, error: 'business not found' };
  const phone = input.phone_number ? normalizePhone(input.phone_number) : biz.phone_number;
  const forward = input.owner_forward_phone !== undefined ? (normalizePhone(input.owner_forward_phone) || null) : biz.owner_forward_phone;
  const greeting = input.voicemail_greeting ? String(input.voicemail_greeting).slice(0, 600) : biz.voicemail_greeting;
  await pool.query('UPDATE svc_businesses SET phone_number = $1, owner_forward_phone = $2, voicemail_greeting = $3 WHERE owner_sub = $4 AND id = $5',
    [phone, forward, greeting, sub, biz.id]);
  return { ok: true, business: await getBusiness(pool, sub, biz.id) };
}

/** Find or create a customer by phone/email for a business. */
async function upsertCustomer(q, sub, businessId, input) {
  const phone = normalizePhone(input.phone);
  const email = input.email ? String(input.email).trim().toLowerCase() : null;
  if (phone) {
    const existing = (await q.query('SELECT * FROM svc_customers WHERE owner_sub = $1 AND business_id = $2 AND phone = $3', [sub, businessId, phone])).rows[0];
    if (existing) return existing;
  }
  const id = newId();
  const optedIn = input.sms_opted_in === true;
  await q.query(`INSERT INTO svc_customers (id, owner_sub, business_id, full_name, phone, email, contact_pref, sms_opted_in, sms_opt_in_at, notes)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
  [id, sub, businessId, String(input.full_name || 'New Caller').slice(0, 120), phone || null, email,
    ['text', 'call', 'email'].includes(input.contact_pref) ? input.contact_pref : 'text',
    optedIn, optedIn ? new Date().toISOString() : null, input.notes ? String(input.notes).slice(0, 1000) : null]);
  return (await q.query('SELECT * FROM svc_customers WHERE owner_sub = $1 AND id = $2', [sub, id])).rows[0];
}

async function addProperty(pool, sub, input) {
  const id = newId();
  const checklist = Array.isArray(input.checklist) ? input.checklist : [];
  await pool.query(`INSERT INTO svc_properties (id, owner_sub, customer_id, label, address_text, zip_code, zone, property_type, bedrooms, bathrooms_tenths, access_secret_ref, ical_url, checklist_json)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
  [id, sub, input.customer_id, String(input.label || 'Primary property').slice(0, 120), String(input.address_text || '').slice(0, 300),
    input.zip_code ? String(input.zip_code).slice(0, 10) : null, String(input.zone || 'harborview').slice(0, 40),
    ['home', 'condo', 'vacation_rental', 'commercial'].includes(input.property_type) ? input.property_type : 'condo',
    Math.max(0, Math.min(20, Number(input.bedrooms ?? 2))), Math.max(5, Math.min(200, Math.round(Number(input.bathrooms ?? 2) * 10))),
    input.access_secret_ref || null, input.ical_url ? String(input.ical_url).slice(0, 400) : null, JSON.stringify(checklist)]);
  return (await pool.query('SELECT * FROM svc_properties WHERE owner_sub = $1 AND id = $2', [sub, id])).rows[0];
}

async function addTimeline(q, sub, entry) {
  const id = newId();
  await q.query(`INSERT INTO svc_timeline (id, owner_sub, business_id, customer_id, lead_id, channel, direction, summary, body, external_id)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
  [id, sub, entry.business_id, entry.customer_id || null, entry.lead_id || null, entry.channel,
    entry.direction || 'internal', String(entry.summary || '').slice(0, 240),
    entry.body ? String(entry.body).slice(0, 2000) : null, entry.external_id || null]);
  return id;
}

/** Check whether SMS is blocked by STOP opt-out (OPS-4). */
async function isSmsOptedOut(q, sub, businessId, phone) {
  const norm = normalizePhone(phone);
  if (!norm) return true;
  const row = (await q.query('SELECT opted_out FROM svc_comms_opt_outs WHERE owner_sub = $1 AND business_id = $2 AND phone = $3', [sub, businessId, norm])).rows[0];
  return Boolean(row?.opted_out);
}

/** Queue an outbound SMS/email/owner_alert while honoring SMS STOP opt-out deterministically. */
async function queueMessage(q, sub, msg) {
  const id = newId();
  let status = 'queued';
  if (msg.channel === 'sms' && await isSmsOptedOut(q, sub, msg.business_id, msg.recipient)) {
    status = 'blocked_opt_out';
  }
  await q.query(`INSERT INTO svc_outbox (id, owner_sub, business_id, customer_id, channel, recipient, subject, body, status)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
  [id, sub, msg.business_id, msg.customer_id || null, msg.channel, String(msg.recipient || '').slice(0, 160),
    msg.subject ? String(msg.subject).slice(0, 160) : null, String(msg.body || '').slice(0, 2000), status]);
  return { id, status };
}

/** Create a unified lead from any channel (website, call, voicemail, sms, email, referral) with SLA & first-reply queue. */
async function createLead(pool, sub, input) {
  return withTx(pool, async (q) => {
    const biz = await getBusiness(q, sub, input.business);
    if (!biz) return { ok: false, status: 404, error: 'business not found' };
    const customer = await upsertCustomer(q, sub, biz.id, {
      full_name: input.full_name || input.caller_name || 'Prospective Customer',
      phone: input.phone || input.caller_phone,
      email: input.email,
      contact_pref: input.contact_pref || 'text',
      sms_opted_in: input.sms_opted_in === true,
    });
    const leadId = newId();
    const urgency = input.urgency || inferUrgency(`${input.summary || ''} ${input.details || ''}`);
    const slaDue = new Date(Date.now() + (urgency === 'urgent' ? 15 : 60) * 60_000).toISOString();
    await q.query(`INSERT INTO svc_leads (id, owner_sub, business_id, customer_id, source, source_ref, caller_phone, summary, details, estimate_low_cents, estimate_high_cents, urgency, status, sla_due_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
    [leadId, sub, biz.id, customer.id, input.source || 'website', input.source_ref || null,
      normalizePhone(input.phone || input.caller_phone) || null, String(input.summary || 'New quote request').slice(0, 240),
      input.details ? String(input.details).slice(0, 2000) : null,
      Math.max(0, Math.trunc(Number(input.estimate_low_cents || 0))), Math.max(0, Math.trunc(Number(input.estimate_high_cents || 0))),
      urgency, 'new', slaDue]);

    await addTimeline(q, sub, {
      business_id: biz.id, customer_id: customer.id, lead_id: leadId,
      channel: input.source || 'website', direction: 'inbound',
      summary: String(input.summary || 'New lead').slice(0, 240), body: input.details || null,
      external_id: input.external_id || null,
    });

    let firstReply = null;
    if (customer.sms_opted_in && customer.phone) {
      firstReply = await queueMessage(q, sub, {
        business_id: biz.id, customer_id: customer.id, channel: 'sms', recipient: customer.phone,
        body: `Hi ${customer.full_name.split(' ')[0]}, this is ${biz.display_name}. Thanks for reaching out! We are reviewing your request and will send a quote or time options shortly. Reply STOP to opt out.`,
      });
    }
    return { ok: true, lead_id: leadId, customer_id: customer.id, urgency, sla_due_at: slaDue, first_reply: firstReply };
  });
}

/**
 * Ingest a voicemail (from Twilio Recordings poller or manual test): idempotent on recording_sid,
 * creates customer + voicemail lead + timeline entry + instant owner callback alert.
 */
async function ingestVoicemail(pool, sub, input, notifyFn) {
  const biz = await getBusiness(pool, sub, input.business);
  if (!biz) return { ok: false, status: 404, error: 'business not found' };
  const extId = input.recording_sid ? `vm:${input.recording_sid}` : null;
  if (extId) {
    const existing = (await pool.query('SELECT id, lead_id FROM svc_timeline WHERE owner_sub = $1 AND external_id = $2', [sub, extId])).rows[0];
    if (existing) return { ok: true, replayed: true, lead_id: existing.lead_id, timeline_id: existing.id };
  }
  const phone = normalizePhone(input.caller_phone);
  const transcript = String(input.transcript || '').trim();
  const alert = formatVoicemailAlert(biz.display_name, phone || input.caller_phone, transcript, input.duration_sec);
  const leadRes = await createLead(pool, sub, {
    business: biz.id,
    source: 'voicemail',
    source_ref: input.recording_sid || input.recording_url || null,
    external_id: extId,
    caller_name: input.caller_name || (phone ? `Caller ${phone}` : 'Voicemail Caller'),
    caller_phone: phone || input.caller_phone,
    summary: alert.title,
    details: transcript || `Voicemail audio (${input.duration_sec || 0}s): ${input.recording_url || 'pending transcription'}`,
    sms_opted_in: false,
  });
  if (!leadRes.ok) return leadRes;
  await queueMessage(pool, sub, {
    business_id: biz.id, customer_id: leadRes.customer_id, channel: 'owner_alert',
    recipient: 'owner', subject: alert.title, body: alert.body,
  });
  let notified = false;
  if (typeof notifyFn === 'function') {
    try { await notifyFn({ title: alert.title, body: alert.body, topic: 'service-ops-voicemail' }); notified = true; } catch { /* alert stays in outbox */ }
  }
  return { ok: true, replayed: false, lead_id: leadRes.lead_id, customer_id: leadRes.customer_id, alert, notified };
}

/** Handle inbound SMS including mandatory STOP / START keywords (OPS-4). */
async function ingestInboundSms(pool, sub, input) {
  return withTx(pool, async (q) => {
    const biz = await getBusiness(q, sub, input.business);
    if (!biz) return { ok: false, status: 404, error: 'business not found' };
    const phone = normalizePhone(input.from_phone);
    if (!phone) return { ok: false, status: 422, error: 'valid from_phone required' };
    const keyword = parseSmsKeyword(input.body);
    if (keyword === 'opt_out' || keyword === 'opt_in') {
      const optedOut = keyword === 'opt_out';
      await q.query(`INSERT INTO svc_comms_opt_outs (id, owner_sub, business_id, phone, opted_out, reason, changed_at)
        VALUES ($1, $2, $3, $4, $5, $6, now())
        ON CONFLICT (owner_sub, business_id, phone) DO UPDATE SET opted_out = $5, reason = $6, changed_at = now()`,
      [newId(), sub, biz.id, phone, optedOut, optedOut ? 'STOP' : 'START']);
    }
    const customer = await upsertCustomer(q, sub, biz.id, { full_name: input.sender_name || `SMS ${phone}`, phone, sms_opted_in: keyword !== 'opt_out' });
    await addTimeline(q, sub, {
      business_id: biz.id, customer_id: customer.id, channel: 'sms', direction: 'inbound',
      summary: keyword ? `Inbound SMS (${keyword.toUpperCase()})` : 'Inbound SMS message',
      body: String(input.body || '').slice(0, 2000), external_id: input.message_sid ? `sms:${input.message_sid}` : null,
    });
    return { ok: true, customer_id: customer.id, phone, keyword, opted_out: keyword === 'opt_out' };
  });
}

module.exports = {
  DEFAULT_BUSINESSES,
  newId,
  newToken,
  withTx,
  ensureBusinesses,
  getBusiness,
  updateBusinessPhone,
  upsertCustomer,
  addProperty,
  addTimeline,
  isSmsOptedOut,
  queueMessage,
  createLead,
  ingestVoicemail,
  ingestInboundSms,
};
