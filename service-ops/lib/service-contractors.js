'use strict';

const crypto = require('node:crypto');
const { applyBps } = require('./service-compliance');
const { normalizePhone } = require('./service-voicemail');
const { newId, withTx } = require('./service-store');

const THRESHOLD_1099_NEC_2026_CENTS = 200000; // $2,000 federal threshold for 2026+ payments

/** Refuse dispatch unless contractor is active, has W-9 on file, and has unexpired COI insurance. */
function checkContractorEligible(contractor, todayIso) {
  const errors = [];
  if (!contractor) return { ok: false, errors: ['contractor not found'] };
  if (contractor.status !== 'active') errors.push(`contractor status is "${contractor.status}", must be active`);
  if (contractor.w9_on_file !== true) errors.push('W-9 is required on file before dispatching 1099 work');
  if (!contractor.coi_expires_on || String(contractor.coi_expires_on) < todayIso) {
    errors.push('unexpired Certificate of Insurance (COI) is required before dispatching');
  }
  return { ok: errors.length === 0, errors };
}

/** Exact integer-cent contractor payout vs company gross margin split. */
function computePayoutSplit(customerPriceCents, payoutSplitBps = 6500) {
  if (!Number.isSafeInteger(customerPriceCents) || customerPriceCents < 0) throw new RangeError('invalid customerPriceCents');
  const contractorPayoutCents = applyBps(customerPriceCents, payoutSplitBps);
  const companyMarginCents = customerPriceCents - contractorPayoutCents;
  return { customer_price_cents: customerPriceCents, contractor_payout_cents: contractorPayoutCents, company_margin_cents: companyMarginCents };
}

/** Check whether a payout pushes a 1099 contractor over the 2026 $2,000 reporting threshold. */
function check1099Threshold(ytdPaidCents, addCents) {
  const nextYtd = Number(ytdPaidCents || 0) + Number(addCents || 0);
  return { next_ytd_cents: nextYtd, requires_1099_nec: nextYtd >= THRESHOLD_1099_NEC_2026_CENTS, threshold_cents: THRESHOLD_1099_NEC_2026_CENTS };
}

async function addContractor(pool, sub, input) {
  const phone = normalizePhone(input.phone);
  if (!input.display_name || !phone) return { ok: false, status: 422, error: 'display_name and valid US phone are required' };
  const id = newId();
  const split = Math.max(1000, Math.min(9500, Math.trunc(Number(input.payout_split_bps ?? 6500))));
  const zones = Array.isArray(input.zones) && input.zones.length ? input.zones : ['harborview'];
  const status = ['vetting', 'active', 'paused', 'suspended'].includes(input.status) ? input.status : (input.w9_on_file && input.coi_expires_on ? 'active' : 'vetting');
  await pool.query(`INSERT INTO svc_contractors (id, owner_sub, display_name, trade_pack, phone, email, zones_json, payout_split_bps, w9_on_file, coi_expires_on, status)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
  [id, sub, String(input.display_name).slice(0, 120), ['handyman', 'cleaning', 'both'].includes(input.trade_pack) ? input.trade_pack : 'both',
    phone, input.email ? String(input.email).slice(0, 160) : null, JSON.stringify(zones), split,
    input.w9_on_file === true, input.coi_expires_on || null, status]);
  return { ok: true, contractor: (await pool.query('SELECT * FROM svc_contractors WHERE owner_sub = $1 AND id = $2', [sub, id])).rows[0] };
}

/** Offer a scheduled visit to a vetted, insured local 1099 contractor with exact payout/margin split. */
async function dispatchVisit(pool, sub, visitId, input) {
  const today = new Date().toISOString().slice(0, 10);
  return withTx(pool, async (q) => {
    const visit = (await q.query('SELECT * FROM svc_visits WHERE owner_sub = $1 AND id = $2', [sub, visitId])).rows[0];
    if (!visit) return { ok: false, status: 404, error: 'visit not found' };
    const contractor = (await q.query('SELECT * FROM svc_contractors WHERE owner_sub = $1 AND id = $2', [sub, input.contractor_id])).rows[0];
    const elig = checkContractorEligible(contractor, today);
    if (!elig.ok) return { ok: false, status: 422, errors: elig.errors };
    const split = computePayoutSplit(Math.trunc(Number(input.customer_price_cents || 0)), Number(contractor.payout_split_bps || 6500));
    const id = newId();
    await q.query(`INSERT INTO svc_dispatch_offers (id, owner_sub, visit_id, contractor_id, customer_price_cents, contractor_payout_cents, ecsg_margin_cents, status)
      VALUES ($1, $2, $3, $4, $5, $6, $7, 'offered')`,
    [id, sub, visitId, contractor.id, split.customer_price_cents, split.contractor_payout_cents, split.company_margin_cents]);
    return { ok: true, dispatch_id: id, contractor_name: contractor.display_name, ...split };
  });
}

/** Mark a dispatch offer claimed by the contractor and assign them onto the visit. */
async function claimDispatch(pool, sub, dispatchId) {
  return withTx(pool, async (q) => {
    const offer = (await q.query('SELECT * FROM svc_dispatch_offers WHERE owner_sub = $1 AND id = $2', [sub, dispatchId])).rows[0];
    if (!offer) return { ok: false, status: 404, error: 'dispatch offer not found' };
    if (offer.status !== 'offered') return { ok: false, status: 409, error: `dispatch already ${offer.status}` };
    await q.query(`UPDATE svc_dispatch_offers SET status = 'claimed' WHERE owner_sub = $1 AND id = $2`, [sub, dispatchId]);
    await q.query('UPDATE svc_visits SET work_notes = COALESCE(work_notes, \'\') || $1 WHERE owner_sub = $2 AND id = $3',
      [` [Dispatched 1099: ${offer.contractor_id}]`, sub, offer.visit_id]);
    return { ok: true, dispatch_id: dispatchId, status: 'claimed' };
  });
}

/** Record contractor payout, update YTD 1099-NEC total, and post COGS subcontractor labor atomically into business-ledger. */
async function payoutDispatch(pool, sub, dispatchId, paidDateInput) {
  const paidDate = /^\d{4}-\d{2}-\d{2}$/.test(String(paidDateInput || '')) ? paidDateInput : new Date().toISOString().slice(0, 10);
  return withTx(pool, async (q) => {
    const offer = (await q.query('SELECT * FROM svc_dispatch_offers WHERE owner_sub = $1 AND id = $2', [sub, dispatchId])).rows[0];
    if (!offer) return { ok: false, status: 404, error: 'dispatch offer not found' };
    if (offer.status === 'paid') return { ok: false, status: 409, error: 'dispatch already paid' };
    const contractor = (await q.query('SELECT * FROM svc_contractors WHERE owner_sub = $1 AND id = $2', [sub, offer.contractor_id])).rows[0];
    const visit = (await q.query('SELECT v.*, b.ledger_book_slug, b.ledger_line_slug FROM svc_visits v JOIN svc_businesses b ON b.id = v.business_id WHERE v.owner_sub = $1 AND v.id = $2', [sub, offer.visit_id])).rows[0];
    const payoutCents = Number(offer.contractor_payout_cents || 0);
    let ledgerEntryId = null;

    if (visit && payoutCents > 0) {
      const entity = (await q.query('SELECT id FROM ledger_entities WHERE owner_sub = $1 AND slug = $2', [sub, visit.ledger_book_slug])).rows[0];
      const lineRow = entity ? (await q.query('SELECT id FROM ledger_business_lines WHERE owner_sub = $1 AND entity_id = $2 AND slug = $3', [sub, entity.id, visit.ledger_line_slug])).rows[0] : null;
      if (entity && lineRow) {
        const accounts = (await q.query('SELECT id, system_role FROM ledger_accounts WHERE owner_sub = $1 AND entity_id = $2 AND is_active = true', [sub, entity.id])).rows;
        const cogsSub = accounts.find((a) => a.system_role === 'cogs_subcontractors')?.id;
        const cash = accounts.find((a) => a.system_role === 'operating_cash')?.id;
        if (cogsSub && cash) {
          const next = (await q.query('SELECT MAX(entry_number) AS n FROM ledger_journal_entries WHERE owner_sub = $1 AND entity_id = $2', [sub, entity.id])).rows[0];
          ledgerEntryId = crypto.randomUUID();
          await q.query(`INSERT INTO ledger_journal_entries (id, owner_sub, entity_id, entry_number, entry_date, period_key, source_app, event_type, source_ref_id, idempotency_key, memo, total_cents)
            VALUES ($1, $2, $3, $4, $5, $6, 'service-ops', 'subcontractor.paid', $7, $8, $9, $10)`,
          [ledgerEntryId, sub, entity.id, Number(next?.n || 0) + 1, paidDate, paidDate.slice(0, 7), dispatchId, `svc-ops:sub:${dispatchId}`,
            `1099 payout to ${contractor?.display_name || offer.contractor_id}`, payoutCents]);
          await q.query(`INSERT INTO ledger_journal_lines (id, owner_sub, entity_id, entry_id, line_no, entry_date, account_id, business_line_id, debit_cents, credit_cents, description, vendor_ref)
            VALUES ($1, $2, $3, $4, 1, $5, $6, $7, $8, 0, 'Subcontractor labor', $9)`,
          [crypto.randomUUID(), sub, entity.id, ledgerEntryId, paidDate, cogsSub, lineRow.id, payoutCents, offer.contractor_id]);
          await q.query(`INSERT INTO ledger_journal_lines (id, owner_sub, entity_id, entry_id, line_no, entry_date, account_id, business_line_id, debit_cents, credit_cents, description, vendor_ref)
            VALUES ($1, $2, $3, $4, 2, $5, $6, $7, 0, $8, 'Operating cash payout', $9)`,
          [crypto.randomUUID(), sub, entity.id, ledgerEntryId, paidDate, cash, lineRow.id, payoutCents, offer.contractor_id]);
        }
      }
    }

    const nec = check1099Threshold(contractor?.ytd_paid_cents || 0, payoutCents);
    await q.query('UPDATE svc_contractors SET ytd_paid_cents = $1 WHERE owner_sub = $2 AND id = $3', [nec.next_ytd_cents, sub, offer.contractor_id]);
    await q.query(`UPDATE svc_dispatch_offers SET status = 'paid', paid_date = $1, ledger_entry_id = $2 WHERE owner_sub = $3 AND id = $4`, [paidDate, ledgerEntryId, sub, dispatchId]);
    return { ok: true, dispatch_id: dispatchId, payout_cents: payoutCents, ledger_entry_id: ledgerEntryId, nec_1099: nec };
  });
}

module.exports = {
  THRESHOLD_1099_NEC_2026_CENTS,
  checkContractorEligible,
  computePayoutSplit,
  check1099Threshold,
  addContractor,
  dispatchVisit,
  claimDispatch,
  payoutDispatch,
};
