'use strict';

const crypto = require('node:crypto');

const newId = () => crypto.randomUUID();

/**
 * Post a balanced double-entry event directly into business-ledger tables using an active transaction client `q`.
 * Safe to replay: returns existing entry when `idempotency_key` already exists.
 * @param {object} q Active SQL transaction client
 * @param {string} sub Owner sub
 * @param {{ bookSlug: string, lineSlug: string, eventType: string, entryDate: string, idempotencyKey: string, memo: string, amounts: Record<string, number>, roles?: Record<string, string>, refs?: Record<string, string> }} input
 */
async function postLedgerEventInTx(q, sub, input) {
  const entity = (await q.query('SELECT id FROM ledger_entities WHERE owner_sub = $1 AND slug = $2', [sub, input.bookSlug])).rows[0];
  if (!entity) return { ok: false, skipped: true, reason: `ledger book "${input.bookSlug}" not created yet` };
  const entityId = entity.id;

  const prior = (await q.query('SELECT id, entry_number FROM ledger_journal_entries WHERE owner_sub = $1 AND entity_id = $2 AND idempotency_key = $3',
    [sub, entityId, input.idempotencyKey])).rows[0];
  if (prior) return { ok: true, entry_id: prior.id, entry_number: Number(prior.entry_number), replayed: true };

  const lineRow = (await q.query('SELECT id FROM ledger_business_lines WHERE owner_sub = $1 AND entity_id = $2 AND slug = $3 AND status = $4',
    [sub, entityId, input.lineSlug, 'active'])).rows[0];
  if (!lineRow) return { ok: false, reason: `business line "${input.lineSlug}" not active in book "${input.bookSlug}"` };

  const periodKey = String(input.entryDate).slice(0, 7);
  let period = (await q.query('SELECT id, status FROM ledger_periods WHERE owner_sub = $1 AND entity_id = $2 AND period_key = $3',
    [sub, entityId, periodKey])).rows[0];
  if (!period) {
    await q.query('INSERT INTO ledger_periods (id, owner_sub, entity_id, period_key, status) VALUES ($1, $2, $3, $4, $5)',
      [newId(), sub, entityId, periodKey, 'open']);
    period = { status: 'open' };
  }
  if (period.status === 'closed') return { ok: false, reason: `accounting period ${periodKey} is closed` };

  const ruleRow = (await q.query('SELECT memo, lines_json FROM ledger_posting_rules WHERE owner_sub = $1 AND entity_id = $2 AND source_app = $3 AND event_type = $4 AND is_active = true',
    [sub, entityId, 'service-ops', input.eventType])).rows[0];
  if (!ruleRow) return { ok: false, reason: `no posting rule for service-ops ${input.eventType}` };

  const accounts = (await q.query('SELECT id, system_role FROM ledger_accounts WHERE owner_sub = $1 AND entity_id = $2 AND is_active = true',
    [sub, entityId])).rows;
  const byRole = new Map(accounts.filter((a) => a.system_role).map((a) => [a.system_role, a.id]));
  const built = buildBalancedLines(JSON.parse(ruleRow.lines_json), input, byRole);
  if (!built.ok) return built;

  const next = (await q.query('SELECT MAX(entry_number) AS n FROM ledger_journal_entries WHERE owner_sub = $1 AND entity_id = $2', [sub, entityId])).rows[0];
  const entryNumber = Number(next?.n || 0) + 1;
  const entryId = newId();
  await q.query(`INSERT INTO ledger_journal_entries (id, owner_sub, entity_id, entry_number, entry_date, period_key, source_app, event_type,
    source_ref_id, idempotency_key, memo, reverses_entry_id, total_cents) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
  [entryId, sub, entityId, entryNumber, input.entryDate, periodKey, 'service-ops', input.eventType,
    input.refs?.source_ref_id || null, input.idempotencyKey, String(input.memo || ruleRow.memo || input.eventType).slice(0, 500), null, built.totalCents]);

  let lineNo = 0;
  for (const line of built.lines) {
    lineNo += 1;
    await q.query(`INSERT INTO ledger_journal_lines (id, owner_sub, entity_id, entry_id, line_no, entry_date, account_id, business_line_id,
      debit_cents, credit_cents, description, customer_ref, vendor_ref, job_ref) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
    [newId(), sub, entityId, entryId, lineNo, input.entryDate, line.account_id, lineRow.id, line.debit_cents, line.credit_cents,
      line.description, input.refs?.customer_ref || null, input.refs?.vendor_ref || null, input.refs?.job_ref || null]);
  }
  return { ok: true, entry_id: entryId, entry_number: entryNumber, replayed: false };
}

function buildBalancedLines(templates, input, byRole) {
  const lines = [];
  let dr = 0;
  let cr = 0;
  for (const t of templates) {
    const amount = Number(input.amounts?.[t.amount] ?? 0);
    if (!Number.isSafeInteger(amount) || amount < 0) return { ok: false, reason: `invalid amount "${t.amount}"` };
    if (amount === 0) continue;
    const role = t.role.startsWith('@') ? input.roles?.[t.role.slice(1)] : t.role;
    const accountId = byRole.get(role);
    if (!accountId) return { ok: false, reason: `missing active ledger account for role "${role}"` };
    const debit = t.side === 'debit' ? amount : 0;
    const credit = t.side === 'credit' ? amount : 0;
    dr += debit;
    cr += credit;
    lines.push({ account_id: accountId, debit_cents: debit, credit_cents: credit, description: String(t.description || '').slice(0, 300) });
  }
  if (lines.length < 2 || dr === 0 || dr !== cr) return { ok: false, reason: `unbalanced ledger entry (dr=${dr}, cr=${cr})` };
  return { ok: true, lines, totalCents: dr };
}

module.exports = { postLedgerEventInTx, buildBalancedLines };
