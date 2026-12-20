'use strict';

const { buildQuoteOptions, salesTaxCents, revenueRoleFor } = require('./service-compliance');
const { generateRecurringDates, parseIcalTurnovers, hasScheduleConflict, routeCrewDay, addDays } = require('./service-ical');
const { postLedgerEventInTx } = require('./service-ledger-bridge');
const { newId, newToken, withTx, getBusiness, addTimeline, queueMessage, createLead } = require('./service-store');

/** Create a Good/Better/Best quote with trade compliance and anti-splitting check. */
async function createQuote(pool, sub, input) {
  return withTx(pool, async (q) => {
    const biz = await getBusiness(q, sub, input.business);
    if (!biz) return { ok: false, status: 404, error: 'business not found' };
    let openPropertyTotalCents = 0;
    if (input.property_id && biz.trade_pack === 'handyman') {
      const openQ = (await q.query(`SELECT SUM(total_cents) AS s FROM svc_quotes WHERE owner_sub = $1 AND property_id = $2 AND status IN ('draft', 'sent', 'accepted')`,
        [sub, input.property_id])).rows[0];
      openPropertyTotalCents = Number(openQ?.s || 0);
    }
    const category = input.service_category || (biz.trade_pack === 'cleaning' ? 'rental_turnover_cleaning' : 'real_property_repair');
    const priced = buildQuoteOptions(input.options || [], {
      tradePack: biz.trade_pack, compliancePack: biz.compliance_pack, title: input.title,
      serviceCategory: category, depositBps: input.deposit_bps ?? biz.deposit_bps, openPropertyTotalCents,
    });
    if (!priced.ok) return { ok: false, status: 422, errors: priced.errors };
    const id = newId();
    const token = newToken();
    const quoteNo = `Q-${Date.now().toString(36).toUpperCase().slice(-6)}`;
    await q.query(`INSERT INTO svc_quotes (id, owner_sub, business_id, customer_id, property_id, lead_id, quote_number, title, service_category,
      options_json, selected_option_key, subtotal_cents, tax_cents, total_cents, deposit_cents, public_token, status)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)`,
    [id, sub, biz.id, input.customer_id, input.property_id || null, input.lead_id || null, quoteNo, String(input.title || 'Service Quote').slice(0, 160),
      category, JSON.stringify(priced.options), priced.primary.key, priced.primary.subtotal_cents, priced.primary.tax_cents,
      priced.primary.total_cents, priced.primary.deposit_cents, token, input.status === 'sent' ? 'sent' : 'draft']);
    if (input.lead_id) {
      await q.query('UPDATE svc_leads SET status = $1 WHERE owner_sub = $2 AND id = $3', ['quoted', sub, input.lead_id]);
    }
    await addTimeline(q, sub, {
      business_id: biz.id, customer_id: input.customer_id, lead_id: input.lead_id || null,
      channel: 'quote', direction: 'outbound', summary: `Quote ${quoteNo}: ${input.title || 'Service Quote'}`,
    });
    return { ok: true, quote_id: id, quote_number: quoteNo, public_token: token, options: priced.options, primary: priced.primary };
  });
}

/** Accept a quote option with signature and automatically create a scheduled job + first visit (OPS-7). */
async function acceptQuote(pool, sub, quoteId, input) {
  return withTx(pool, async (q) => {
    const quote = (await q.query('SELECT * FROM svc_quotes WHERE owner_sub = $1 AND id = $2', [sub, quoteId])).rows[0];
    if (!quote) return { ok: false, status: 404, error: 'quote not found' };
    if (quote.status === 'accepted') return { ok: false, status: 409, error: 'quote already accepted' };
    const options = JSON.parse(quote.options_json);
    const chosen = options.find((o) => o.key === (input.option_key || quote.selected_option_key)) || options[0];
    await q.query(`UPDATE svc_quotes SET status = 'accepted', selected_option_key = $1, subtotal_cents = $2, tax_cents = $3,
      total_cents = $4, deposit_cents = $5, accepted_by_name = $6, accepted_at = now() WHERE owner_sub = $7 AND id = $8`,
    [chosen.key, chosen.subtotal_cents, chosen.tax_cents, chosen.total_cents, chosen.deposit_cents,
      String(input.accepted_by_name || 'Customer').slice(0, 120), sub, quoteId]);
    if (quote.lead_id) await q.query('UPDATE svc_leads SET status = $1 WHERE owner_sub = $2 AND id = $3', ['won', sub, quote.lead_id]);

    const jobId = newId();
    await q.query(`INSERT INTO svc_jobs (id, owner_sub, business_id, customer_id, property_id, quote_id, title, service_category, status, notes)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'scheduled', $9)`,
    [jobId, sub, quote.business_id, quote.customer_id, quote.property_id || null, quote.id, quote.title, quote.service_category,
      `Accepted option: ${chosen.label}`]);
    const visitDate = input.visit_date || addDays(new Date().toISOString().slice(0, 10), 2);
    const visitId = newId();
    await q.query(`INSERT INTO svc_visits (id, owner_sub, business_id, job_id, property_id, visit_date, start_time, duration_minutes, public_token, status)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'scheduled')`,
    [visitId, sub, quote.business_id, jobId, quote.property_id || null, visitDate, input.start_time || '09:00',
      Math.max(30, Number(input.duration_minutes || 120)), newToken()]);
    await addTimeline(q, sub, {
      business_id: quote.business_id, customer_id: quote.customer_id, channel: 'quote', direction: 'inbound',
      summary: `Quote ${quote.quote_number} accepted (${chosen.label}) by ${input.accepted_by_name || 'Customer'}`,
    });
    return { ok: true, quote_id: quoteId, job_id: jobId, visit_id: visitId, chosen_option: chosen };
  });
}

/** Schedule an additional visit (OPS-H2 multi-visit jobs) with drive-buffer conflict checking (OPS-6). */
async function scheduleVisit(pool, sub, input) {
  return withTx(pool, async (q) => {
    const biz = await getBusiness(q, sub, input.business);
    if (!biz) return { ok: false, status: 404, error: 'business not found' };
    const existing = (await q.query('SELECT id, visit_date, start_time, duration_minutes, staff_id, status FROM svc_visits WHERE owner_sub = $1 AND visit_date = $2',
      [sub, input.visit_date])).rows;
    const check = hasScheduleConflict(existing, input, biz.drive_buffer_minutes);
    if (check.conflict && input.allow_overlap !== true) {
      return { ok: false, status: 409, error: `schedule conflict (including ${biz.drive_buffer_minutes}m drive buffer) with visit ${check.withVisitId}` };
    }
    const id = newId();
    const token = newToken();
    await q.query(`INSERT INTO svc_visits (id, owner_sub, business_id, job_id, plan_id, property_id, staff_id, visit_date, start_time, duration_minutes, public_token, status)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'scheduled')`,
    [id, sub, biz.id, input.job_id || null, input.plan_id || null, input.property_id || null, input.staff_id || null,
      input.visit_date, input.start_time || '10:00', Math.max(30, Number(input.duration_minutes || 120)), token]);
    return { ok: true, visit_id: id, public_token: token };
  });
}

/** Create a recurring cleaning plan and materialize visits for the next 8 weeks (OPS-C1). */
async function createRecurringPlan(pool, sub, input) {
  return withTx(pool, async (q) => {
    const biz = await getBusiness(q, sub, input.business);
    if (!biz) return { ok: false, status: 404, error: 'business not found' };
    const planId = newId();
    await q.query(`INSERT INTO svc_recurring_plans (id, owner_sub, business_id, customer_id, property_id, cadence, start_date, window_start, duration_minutes, price_cents, service_category)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [planId, sub, biz.id, input.customer_id, input.property_id, input.cadence, input.start_date,
      input.window_start || '10:00', Math.max(30, Number(input.duration_minutes || 150)),
      Math.max(0, Math.trunc(Number(input.price_cents || 0))), input.service_category || 'residential_cleaning']);
    const dates = generateRecurringDates({ cadence: input.cadence, start_date: input.start_date }, Number(input.horizon_weeks || 8));
    const visits = [];
    for (const date of dates) {
      const vid = newId();
      await q.query(`INSERT INTO svc_visits (id, owner_sub, business_id, plan_id, property_id, visit_date, start_time, duration_minutes, public_token, status)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'scheduled')`,
      [vid, sub, biz.id, planId, input.property_id, date, input.window_start || '10:00', Math.max(30, Number(input.duration_minutes || 150)), newToken()]);
      visits.push({ id: vid, visit_date: date });
    }
    return { ok: true, plan_id: planId, generated_visits: visits };
  });
}

/** Sync an Airbnb/VRBO iCal text feed into idempotent 10:00 AM turnover visits. */
async function syncPropertyIcal(pool, sub, propertyId, icsText, businessRef) {
  return withTx(pool, async (q) => {
    const biz = (await getBusiness(q, sub, businessRef || 'sample-cleaning'))
      || (await q.query("SELECT * FROM svc_businesses WHERE owner_sub = $1 AND trade_pack = 'cleaning' LIMIT 1", [sub])).rows[0]
      || null;
    if (!biz) return { ok: false, status: 404, error: 'cleaning business not found' };
    const turnovers = parseIcalTurnovers(icsText);
    const created = [];
    let skippedExisting = 0;
    for (const ev of turnovers) {
      const exists = (await q.query('SELECT id FROM svc_visits WHERE owner_sub = $1 AND property_id = $2 AND external_uid = $3', [sub, propertyId, ev.uid])).rows[0];
      if (exists) { skippedExisting += 1; continue; }
      const id = newId();
      await q.query(`INSERT INTO svc_visits (id, owner_sub, business_id, property_id, visit_date, start_time, duration_minutes, external_uid, public_token, status, work_notes)
        VALUES ($1, $2, $3, $4, $5, '10:00', 180, $6, $7, 'scheduled', $8)`,
      [id, sub, biz.id, propertyId, ev.checkout_date, ev.uid, newToken(), `Turnover checkout: ${ev.summary}`]);
      created.push({ id, visit_date: ev.checkout_date, uid: ev.uid });
    }
    return { ok: true, created_count: created.length, skipped_existing: skippedExisting, created };
  });
}

/** Complete a visit checklist, attach photo notes, and optionally open a cross-sell handyman referral (OPS-C2). */
async function completeVisitChecklist(pool, sub, visitId, input) {
  return withTx(pool, async (q) => {
    const visit = (await q.query('SELECT * FROM svc_visits WHERE owner_sub = $1 AND id = $2', [sub, visitId])).rows[0];
    if (!visit) return { ok: false, status: 404, error: 'visit not found' };
    const status = input.skip ? 'skipped' : 'completed';
    await q.query('UPDATE svc_visits SET status = $1, work_notes = $2, checklist_state_json = $3, photo_notes_json = $4 WHERE owner_sub = $5 AND id = $6',
      [status, String(input.work_notes || visit.work_notes || '').slice(0, 1500),
        JSON.stringify(Array.isArray(input.checklist) ? input.checklist : []),
        JSON.stringify(Array.isArray(input.photo_notes) ? input.photo_notes : []), sub, visitId]);
    const issueIds = [];
    for (const issue of (Array.isArray(input.issues) ? input.issues : [])) {
      const iid = newId();
      await q.query(`INSERT INTO svc_issues (id, owner_sub, visit_id, property_id, severity, description, status)
        VALUES ($1, $2, $3, $4, $5, $6, 'open')`,
      [iid, sub, visitId, visit.property_id || null, ['low', 'medium', 'urgent'].includes(issue.severity) ? issue.severity : 'medium',
        String(issue.description || '').slice(0, 800)]);
      issueIds.push(iid);
    }
    return { ok: true, visit_id: visitId, status, public_token: visit.public_token, issue_ids: issueIds };
  });
}

/** Convert an open cleaning damage issue into a Handyman referral lead (cross-sell!). */
async function referIssueToHandyman(pool, sub, issueId) {
  const issue = (await pool.query('SELECT * FROM svc_issues WHERE owner_sub = $1 AND id = $2', [sub, issueId])).rows[0];
  if (!issue) return { ok: false, status: 404, error: 'issue not found' };
  let cust = null;
  if (issue.property_id) {
    cust = (await pool.query('SELECT c.* FROM svc_properties p JOIN svc_customers c ON c.id = p.customer_id WHERE p.owner_sub = $1 AND p.id = $2', [sub, issue.property_id])).rows[0];
  }
  const handyman = (await pool.query("SELECT slug FROM svc_businesses WHERE owner_sub = $1 AND trade_pack = 'handyman' LIMIT 1", [sub])).rows[0];
  const lead = await createLead(pool, sub, {
    business: handyman?.slug || 'sample-handyman', source: 'referral', source_ref: `issue:${issue.id}`,
    full_name: cust?.full_name || 'Rental Owner Referral', phone: cust?.phone, email: cust?.email,
    summary: `Cleaning crew damage flag: ${issue.description.slice(0, 120)}`,
    details: issue.description, urgency: issue.severity === 'urgent' ? 'urgent' : 'this_week',
    sms_opted_in: Boolean(cust?.sms_opted_in),
  });
  if (!lead.ok) return lead;
  await pool.query('UPDATE svc_issues SET status = $1, referral_lead_id = $2 WHERE owner_sub = $3 AND id = $4', ['referred', lead.lead_id, sub, issueId]);
  return { ok: true, issue_id: issueId, referral_lead_id: lead.lead_id };
}

/** Issue an invoice and ATOMICALLY post its double-entry journal entry to business-ledger (OPS-8 + FIN-L4). */
async function issueInvoice(pool, sub, input) {
  return withTx(pool, async (q) => {
    const biz = await getBusiness(q, sub, input.business);
    if (!biz) return { ok: false, status: 404, error: 'business not found' };
    const lines = Array.isArray(input.lines) ? input.lines : [];
    const subtotal = lines.reduce((s, l) => s + Math.max(0, Math.trunc(Number(l.total_cents ?? (Number(l.quantity || 1) * Number(l.unit_cents || 0))))), 0);
    if (subtotal <= 0) return { ok: false, status: 422, error: 'invoice subtotal must be greater than zero' };
    const category = input.service_category || (biz.trade_pack === 'cleaning' ? 'rental_turnover_cleaning' : 'real_property_repair');
    const tax = salesTaxCents(subtotal, category, biz.compliance_pack);
    const total = subtotal + tax;
    const depositApplied = Math.max(0, Math.min(total, Math.trunc(Number(input.deposit_applied_cents || 0))));
    const receivable = total - depositApplied;
    const issueDate = input.issue_date || new Date().toISOString().slice(0, 10);
    const dueDate = input.due_date || addDays(issueDate, 7);
    const invId = newId();
    const invNo = `INV-${Date.now().toString(36).toUpperCase().slice(-6)}`;
    const revenueRole = input.revenue_role || revenueRoleFor(category);
    const token = newToken();

    const posted = await postLedgerEventInTx(q, sub, {
      bookSlug: biz.ledger_book_slug, lineSlug: biz.ledger_line_slug, eventType: 'invoice.issued',
      entryDate: issueDate, idempotencyKey: `svc-ops:inv:${invId}`, memo: `Invoice ${invNo}`,
      amounts: { deposit_applied_cents: depositApplied, receivable_cents: receivable, subtotal_cents: subtotal, tax_cents: tax },
      roles: { revenue_role: revenueRole }, refs: { source_ref_id: invId, customer_ref: input.customer_id, job_ref: input.job_id || undefined },
    });
    if (!posted.ok && !posted.skipped) return { ok: false, status: 422, error: posted.reason };

    await q.query(`INSERT INTO svc_invoices (id, owner_sub, business_id, customer_id, job_id, invoice_number, issue_date, due_date,
      service_category, revenue_role, lines_json, subtotal_cents, tax_cents, deposit_applied_cents, total_cents, balance_cents, public_token, ledger_entry_id, status)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)`,
    [invId, sub, biz.id, input.customer_id, input.job_id || null, invNo, issueDate, dueDate, category, revenueRole,
      JSON.stringify(lines), subtotal, tax, depositApplied, total, receivable, token, posted.entry_id || null, receivable === 0 ? 'paid' : 'issued']);
    await addTimeline(q, sub, {
      business_id: biz.id, customer_id: input.customer_id, channel: 'invoice', direction: 'outbound',
      summary: `Invoice ${invNo} issued ($${(total / 100).toFixed(2)})`,
    });
    return { ok: true, invoice_id: invId, invoice_number: invNo, public_token: token, total_cents: total, tax_cents: tax, balance_cents: receivable, ledger: posted };
  });
}

/** Record an invoice or deposit payment, post ATOMICALLY to business-ledger, and queue a review request when paid in full (OPS-8, OPS-10, FIN-L4). */
async function recordPayment(pool, sub, input) {
  return withTx(pool, async (q) => {
    const biz = await getBusiness(q, sub, input.business);
    if (!biz) return { ok: false, status: 404, error: 'business not found' };
    const gross = Math.trunc(Number(input.gross_cents || 0));
    const fee = Math.max(0, Math.trunc(Number(input.fee_cents || 0)));
    if (gross <= 0 || fee > gross) return { ok: false, status: 422, error: 'valid gross_cents and fee_cents required' };
    const net = gross - fee;
    const paidDate = input.paid_date || new Date().toISOString().slice(0, 10);
    const kind = ['deposit', 'invoice_card', 'invoice_offline'].includes(input.payment_kind) ? input.payment_kind : 'invoice_card';
    const payId = newId();
    const eventType = kind === 'deposit' ? 'deposit.settled' : kind === 'invoice_offline' ? 'payment.offline' : 'payment.settled';
    const amounts = kind === 'invoice_offline' ? { gross_cents: gross } : { gross_cents: gross, fee_cents: fee, net_cents: net };

    const posted = await postLedgerEventInTx(q, sub, {
      bookSlug: biz.ledger_book_slug, lineSlug: biz.ledger_line_slug, eventType, entryDate: paidDate,
      idempotencyKey: `svc-ops:pay:${payId}`, memo: `${kind} received`, amounts,
      refs: { source_ref_id: payId, customer_ref: input.customer_id || undefined },
    });
    if (!posted.ok && !posted.skipped) return { ok: false, status: 422, error: posted.reason };

    await q.query(`INSERT INTO svc_payments (id, owner_sub, business_id, invoice_id, quote_id, payment_kind, paid_date, gross_cents, fee_cents, net_cents, external_ref, ledger_entry_id)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
    [payId, sub, biz.id, input.invoice_id || null, input.quote_id || null, kind, paidDate, gross, fee, net, input.external_ref || null, posted.entry_id || null]);

    let reviewQueued = false;
    if (input.invoice_id) {
      const inv = (await q.query('SELECT * FROM svc_invoices WHERE owner_sub = $1 AND id = $2', [sub, input.invoice_id])).rows[0];
      if (inv) {
        const nextBal = Math.max(0, Number(inv.balance_cents) - gross);
        const nextStatus = nextBal === 0 ? 'paid' : 'partial';
        await q.query('UPDATE svc_invoices SET balance_cents = $1, status = $2 WHERE owner_sub = $3 AND id = $4', [nextBal, nextStatus, sub, inv.id]);
        await addTimeline(q, sub, { business_id: biz.id, customer_id: inv.customer_id, channel: 'payment', direction: 'inbound', summary: `Payment received ($${(gross / 100).toFixed(2)}) on ${inv.invoice_number}` });
        if (nextStatus === 'paid') {
          const cust = (await q.query('SELECT * FROM svc_customers WHERE owner_sub = $1 AND id = $2', [sub, inv.customer_id])).rows[0];
          if (cust?.sms_opted_in && cust.phone) {
            await queueMessage(q, sub, {
              business_id: biz.id, customer_id: cust.id, channel: 'sms', recipient: cust.phone,
              body: `Thanks for choosing ${biz.display_name}! If everything looks great, a quick Google review means the world to a local business. Reply STOP to opt out.`,
            });
            reviewQueued = true;
          }
        }
      }
    }
    return { ok: true, payment_id: payId, ledger: posted, review_queued: reviewQueued };
  });
}

/** Plan a day's crew routes along the service corridor (OPS-C3). */
async function planDayRoutes(pool, sub, visitDate, businessRef) {
  const biz = businessRef ? await getBusiness(pool, sub, businessRef) : null;
  const params = [sub, visitDate];
  let sql = `SELECT v.id, v.visit_date, v.start_time, v.duration_minutes, v.staff_id, v.status, p.label AS property_label, p.address_text, p.zone
    FROM svc_visits v LEFT JOIN svc_properties p ON p.id = v.property_id
    WHERE v.owner_sub = $1 AND v.visit_date = $2 AND v.status NOT IN ('skipped', 'cancelled')`;
  if (biz) { params.push(biz.id); sql += ` AND v.business_id = $${params.length}`; }
  const visits = (await pool.query(sql, params)).rows;
  const staff = (await pool.query('SELECT id, display_name FROM svc_staff WHERE owner_sub = $1 AND active = true ORDER BY display_name', [sub])).rows;
  return { visit_date: visitDate, routes: routeCrewDay(visits, staff.map((s) => s.id)), staff };
}

module.exports = {
  createQuote,
  acceptQuote,
  scheduleVisit,
  createRecurringPlan,
  syncPropertyIcal,
  completeVisitChecklist,
  referIssueToHandyman,
  issueInvoice,
  recordPayment,
  planDayRoutes,
};
