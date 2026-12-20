'use strict';

const crypto = require('node:crypto');
const { prepareEntry, reversalLines, periodKeyFor } = require('./ledger-entry');
const { linesForEvent } = require('./ledger-posting');
const { CHART_OF_ACCOUNTS, POSTING_RULES } = require('./ledger-seed');

const newId = () => crypto.randomUUID();

/** Run fn inside BEGIN/COMMIT, rolling back on error (same contract as payroll's helper). */
async function withTransaction(pool, fn) {
  if (typeof pool.connect !== 'function') return fn(pool);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* keep the original error */ }
    throw error;
  } finally {
    if (typeof client.release === 'function') client.release();
  }
}

/**
 * Create a book (legal entity) with business lines, the seeded chart and posting rules. Safe to repeat.
 * @param {object} pool
 * @param {string} sub
 * @param {{ slug: string, display_name: string, legal_name: string, business_lines: { slug: string, display_name: string }[] }} input
 */
async function ensureBook(pool, sub, input) {
  return withTransaction(pool, async (q) => {
    const found = await q.query('SELECT id FROM ledger_entities WHERE owner_sub = $1 AND slug = $2', [sub, input.slug]);
    const entityId = found.rows[0]?.id || newId();
    if (!found.rows[0]) {
      await q.query('INSERT INTO ledger_entities (id, owner_sub, slug, display_name, legal_name) VALUES ($1, $2, $3, $4, $5)',
        [entityId, sub, input.slug, input.display_name, input.legal_name]);
    }
    for (const line of input.business_lines) {
      await q.query(`INSERT INTO ledger_business_lines (id, owner_sub, entity_id, slug, display_name) VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (owner_sub, entity_id, slug) DO NOTHING`, [newId(), sub, entityId, line.slug, line.display_name]);
    }
    await seedChart(q, sub, entityId);
    await seedRules(q, sub, entityId);
    return { entity_id: entityId, created: !found.rows[0] };
  });
}

async function seedChart(q, sub, entityId) {
  for (const a of CHART_OF_ACCOUNTS) {
    await q.query(`INSERT INTO ledger_accounts (id, owner_sub, entity_id, code, name, account_type, normal_balance, system_role, tax_line)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT (owner_sub, entity_id, code) DO NOTHING`,
    [newId(), sub, entityId, a.code, a.name, a.account_type, a.normal_balance, a.system_role, a.tax_line]);
  }
}

async function seedRules(q, sub, entityId) {
  for (const r of POSTING_RULES) {
    await q.query(`INSERT INTO ledger_posting_rules (id, owner_sub, entity_id, source_app, event_type, memo, lines_json)
      VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (owner_sub, entity_id, source_app, event_type) DO NOTHING`,
    [newId(), sub, entityId, r.source_app, r.event_type, r.memo, JSON.stringify(r.lines)]);
  }
}

/** Accounts, business lines and posting rules for one book. */
async function loadBook(q, sub, entityId) {
  const entity = (await q.query('SELECT * FROM ledger_entities WHERE owner_sub = $1 AND id = $2', [sub, entityId])).rows[0];
  if (!entity) return null;
  const accounts = (await q.query('SELECT * FROM ledger_accounts WHERE owner_sub = $1 AND entity_id = $2 ORDER BY code', [sub, entityId])).rows;
  const lines = (await q.query('SELECT * FROM ledger_business_lines WHERE owner_sub = $1 AND entity_id = $2 AND status = $3 ORDER BY slug', [sub, entityId, 'active'])).rows;
  const rules = (await q.query('SELECT * FROM ledger_posting_rules WHERE owner_sub = $1 AND entity_id = $2 AND is_active = true', [sub, entityId])).rows
    .map((r) => ({ source_app: r.source_app, event_type: r.event_type, memo: r.memo, lines: JSON.parse(r.lines_json) }));
  return { entity, accounts, businessLines: lines, rules };
}

/** The period row for a key, created open on first use. */
async function periodFor(q, sub, entityId, periodKey) {
  const found = (await q.query('SELECT * FROM ledger_periods WHERE owner_sub = $1 AND entity_id = $2 AND period_key = $3', [sub, entityId, periodKey])).rows[0];
  if (found) return found;
  const row = { id: newId(), period_key: periodKey, status: 'open' };
  await q.query('INSERT INTO ledger_periods (id, owner_sub, entity_id, period_key, status) VALUES ($1, $2, $3, $4, $5)', [row.id, sub, entityId, periodKey, 'open']);
  return row;
}

/**
 * Post a journal entry. Lines name business lines by slug. Idempotent on idempotency_key.
 * @returns {Promise<{ ok: true, entry_id: string, entry_number: number, replayed: boolean } | { ok: false, status: number, errors: string[] }>}
 */
async function postEntry(pool, sub, entityId, input) {
  return withTransaction(pool, async (q) => {
    const prior = (await q.query('SELECT id, entry_number FROM ledger_journal_entries WHERE owner_sub = $1 AND entity_id = $2 AND idempotency_key = $3',
      [sub, entityId, input.idempotency_key])).rows[0];
    if (prior) return { ok: true, entry_id: prior.id, entry_number: Number(prior.entry_number), replayed: true };
    const book = await loadBook(q, sub, entityId);
    if (!book) return { ok: false, status: 404, errors: ['book not found'] };
    const slugToId = new Map(book.businessLines.map((b) => [b.slug, b.id]));
    const period = await periodFor(q, sub, entityId, periodKeyFor(input.entry_date));
    const prepared = prepareEntry({ entry_date: input.entry_date, lines: input.lines }, {
      accounts: book.accounts, businessLines: [...slugToId.keys()], period, role: input.role || 'office', autoBalanceLines: input.autoBalanceLines === true,
    });
    if (!prepared.ok) return { ok: false, status: 422, errors: prepared.errors };
    return insertEntry(q, sub, entityId, input, prepared, slugToId, typeof pool.connect === 'function');
  });
}

async function insertEntry(q, sub, entityId, input, prepared, slugToId, lockable = false) {
  if (lockable) {
    await q.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`${sub}:${entityId}`]);
  }
  const next = (await q.query('SELECT MAX(entry_number) AS n FROM ledger_journal_entries WHERE owner_sub = $1 AND entity_id = $2', [sub, entityId])).rows[0];
  const entryNumber = Number(next?.n || 0) + 1;
  const entryId = newId();
  await q.query(`INSERT INTO ledger_journal_entries (id, owner_sub, entity_id, entry_number, entry_date, period_key, source_app, event_type,
    source_ref_id, idempotency_key, memo, reverses_entry_id, total_cents) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
  [entryId, sub, entityId, entryNumber, input.entry_date, periodKeyFor(input.entry_date), input.source_app || 'manual', input.event_type || null,
    input.source_ref_id || null, input.idempotency_key, String(input.memo || '').slice(0, 500), input.reverses_entry_id || null, prepared.totalCents]);
  let lineNo = 0;
  for (const line of prepared.lines) {
    lineNo += 1;
    await q.query(`INSERT INTO ledger_journal_lines (id, owner_sub, entity_id, entry_id, line_no, entry_date, account_id, business_line_id,
      debit_cents, credit_cents, description, customer_ref, vendor_ref, job_ref) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
    [newId(), sub, entityId, entryId, lineNo, input.entry_date, line.account_id, slugToId.get(line.business_line), line.debit_cents || 0,
      line.credit_cents || 0, String(line.description || '').slice(0, 300), line.customer_ref || null, line.vendor_ref || null, line.job_ref || null]);
  }
  return { ok: true, entry_id: entryId, entry_number: entryNumber, replayed: false };
}

/** Post an application event (deposit, invoice, payment, payout, refund, materials) through the book's posting rules. */
async function postEvent(pool, sub, entityId, event) {
  const book = await loadBook(pool, sub, entityId);
  if (!book) return { ok: false, status: 404, errors: ['book not found'] };
  const byRole = new Map(book.accounts.filter((a) => a.system_role && a.is_active).map((a) => [a.system_role, a.id]));
  const built = linesForEvent(book.rules, event, byRole);
  if (!built.ok) return { ok: false, status: 422, errors: built.errors };
  return postEntry(pool, sub, entityId, {
    entry_date: event.entry_date, lines: built.lines, memo: built.memo, source_app: event.source_app, event_type: event.event_type,
    source_ref_id: event.refs?.source_ref_id, idempotency_key: event.idempotency_key, role: 'system', autoBalanceLines: false,
  });
}

/** Post the reversal of an entry, dated today or the given date. */
async function reverseEntry(pool, sub, entityId, entryId, entryDate, role) {
  const original = (await pool.query('SELECT * FROM ledger_journal_entries WHERE owner_sub = $1 AND entity_id = $2 AND id = $3', [sub, entityId, entryId])).rows[0];
  if (!original) return { ok: false, status: 404, errors: ['entry not found'] };
  const lines = (await pool.query(`SELECT l.*, b.slug AS business_line FROM ledger_journal_lines l JOIN ledger_business_lines b ON b.id = l.business_line_id
    WHERE l.owner_sub = $1 AND l.entry_id = $2 ORDER BY l.line_no`, [sub, entryId])).rows
    .map((l) => ({ ...l, debit_cents: Number(l.debit_cents), credit_cents: Number(l.credit_cents) }));
  return postEntry(pool, sub, entityId, {
    entry_date: entryDate, lines: reversalLines(lines), memo: `Reversal of entry ${original.entry_number}`, source_app: 'manual',
    event_type: 'reversal', idempotency_key: `reversal:${entryId}`, reverses_entry_id: entryId, role, autoBalanceLines: false,
  });
}

/** Change a period's status and record why. */
async function setPeriodStatus(pool, sub, entityId, periodKey, toStatus, reason) {
  return withTransaction(pool, async (q) => {
    const period = await periodFor(q, sub, entityId, periodKey);
    await q.query('UPDATE ledger_periods SET status = $1, changed_at = now() WHERE owner_sub = $2 AND entity_id = $3 AND period_key = $4', [toStatus, sub, entityId, periodKey]);
    await q.query('INSERT INTO ledger_period_audit (id, owner_sub, entity_id, period_key, from_status, to_status, reason) VALUES ($1, $2, $3, $4, $5, $6, $7)',
      [newId(), sub, entityId, periodKey, period.status, toStatus, String(reason).slice(0, 500)]);
    return { ok: true, period_key: periodKey, from: period.status, to: toStatus };
  });
}

/** Debit/credit totals per account and business line for a date window (aggregated in SQL to stay inside row limits). */
async function balances(pool, sub, entityId, filter = {}) {
  const params = [sub, entityId];
  let where = 'l.owner_sub = $1 AND l.entity_id = $2';
  if (filter.from) { params.push(filter.from); where += ` AND l.entry_date >= $${params.length}`; }
  if (filter.to) { params.push(filter.to); where += ` AND l.entry_date <= $${params.length}`; }
  if (filter.businessLine) { params.push(filter.businessLine); where += ` AND b.slug = $${params.length}`; }
  if (filter.accountCode) { params.push(filter.accountCode); where += ` AND a.code = $${params.length}`; }
  const rows = (await pool.query(`SELECT l.account_id, b.slug AS business_line, SUM(l.debit_cents) AS debit_cents, SUM(l.credit_cents) AS credit_cents
    FROM ledger_journal_lines l JOIN ledger_business_lines b ON b.id = l.business_line_id WHERE ${where} GROUP BY l.account_id, b.slug`, params)).rows;
  return rows.map((r) => ({ account_id: r.account_id, business_line: r.business_line, debit_cents: Number(r.debit_cents || 0), credit_cents: Number(r.credit_cents || 0) }));
}

/** List monthly periods and recent status-change audit trail for one book. */
async function listPeriods(pool, sub, entityId) {
  const periods = (await pool.query(
    'SELECT period_key, status, changed_at FROM ledger_periods WHERE owner_sub = $1 AND entity_id = $2 ORDER BY period_key DESC LIMIT 48',
    [sub, entityId],
  )).rows;
  const audit = (await pool.query(
    'SELECT period_key, from_status, to_status, reason, at FROM ledger_period_audit WHERE owner_sub = $1 AND entity_id = $2 ORDER BY at DESC LIMIT 50',
    [sub, entityId],
  )).rows;
  return { periods, audit };
}

/** Post categorized bank/statement rows into double-entry books against the cash account (idempotent per row). */
async function reconcileBankRows(pool, sub, entityId, rows, role = 'owner') {
  const book = await loadBook(pool, sub, entityId);
  if (!book) return { ok: false, status: 404, errors: ['book not found'] };
  const cash = book.accounts.find((a) => a.system_role === 'operating_cash' || a.code === '1000');
  if (!cash) return { ok: false, status: 422, errors: ['operating cash account (1000) not found'] };
  const byCode = new Map(book.accounts.map((a) => [a.code, a]));
  const posted = [];
  const errors = [];
  for (let i = 0; i < rows.length; i += 1) {
    const r = rows[i] || {};
    const cents = Math.round(Number(r.amount_cents));
    const offset = byCode.get(String(r.account_code || '')) || book.accounts.find((a) => a.id === r.account_id);
    if (!Number.isInteger(cents) || cents === 0 || !offset || offset.id === cash.id || !/^\d{4}-\d{2}-\d{2}$/.test(String(r.entry_date || ''))) {
      errors.push(`row ${i + 1}: valid entry_date, non-zero integer amount_cents and non-cash account_code are required`);
      continue;
    }
    const line = String(r.business_line || book.businessLines[0]?.slug || '');
    const abs = Math.abs(cents);
    const lines = cents > 0
      ? [{ account_id: cash.id, business_line: line, debit_cents: abs, description: r.memo || 'Bank inflow' },
         { account_id: offset.id, business_line: line, credit_cents: abs, description: r.memo || 'Bank inflow' }]
      : [{ account_id: offset.id, business_line: line, debit_cents: abs, description: r.memo || 'Bank outflow' },
         { account_id: cash.id, business_line: line, credit_cents: abs, description: r.memo || 'Bank outflow' }];
    const res = await postEntry(pool, sub, entityId, {
      entry_date: r.entry_date, lines, memo: String(r.memo || 'Bank reconciliation').slice(0, 500),
      source_app: 'finance-reconcile', event_type: 'bank.reconcile', source_ref_id: r.source_ref_id || null,
      idempotency_key: String(r.idempotency_key || `bank:${r.entry_date}:${cents}:${offset.code}:${i}`), role, autoBalanceLines: false,
    });
    if (res.ok) posted.push(res);
    else errors.push(`row ${i + 1}: ${(res.errors || []).join('; ')}`);
  }
  return errors.length && !posted.length ? { ok: false, status: 422, errors } : { ok: true, posted_count: posted.length, entries: posted, errors };
}

/** Bounded posted journal lines for accountant CSV export (FIN-L6). */
async function exportJournalLines(pool, sub, entityId, filter = {}) {
  const params = [sub, entityId];
  let where = 'l.owner_sub = $1 AND l.entity_id = $2';
  if (filter.from) { params.push(filter.from); where += ` AND l.entry_date >= $${params.length}`; }
  if (filter.to) { params.push(filter.to); where += ` AND l.entry_date <= $${params.length}`; }
  if (filter.businessLine) { params.push(filter.businessLine); where += ` AND b.slug = $${params.length}`; }
  if (filter.accountCode) { params.push(filter.accountCode); where += ` AND a.code = $${params.length}`; }
  const sql = `SELECT e.entry_number, l.entry_date, b.slug AS business_line, a.code AS account_code, a.name AS account_name,
    a.tax_line, l.debit_cents, l.credit_cents, l.description, e.memo, e.source_app, e.source_ref_id, l.vendor_ref
    FROM ledger_journal_lines l
    JOIN ledger_journal_entries e ON e.id = l.entry_id
    JOIN ledger_accounts a ON a.id = l.account_id
    JOIN ledger_business_lines b ON b.id = l.business_line_id
    WHERE ${where} ORDER BY e.entry_number ASC, l.line_no ASC LIMIT 5001`;
  const raw = (await pool.query(sql, params)).rows;
  const rows = raw.slice(0, 5000);
  rows.truncated = raw.length > 5000;
  return rows;
}

module.exports = { withTransaction, ensureBook, loadBook, postEntry, postEvent, reverseEntry, setPeriodStatus, listPeriods, reconcileBankRows, balances, exportJournalLines };
