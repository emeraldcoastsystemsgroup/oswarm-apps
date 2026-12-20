'use strict';

const { isCents, sumCents } = require('./ledger-money');

/**
 * @typedef {{ account_id: string, debit_cents: number, credit_cents: number, business_line: string,
 *   description?: string, customer_ref?: string, vendor_ref?: string, job_ref?: string }} EntryLine
 * @typedef {{ id: string, code: string, system_role?: string|null, is_active: boolean }} Account
 * @typedef {{ period_key: string, status: 'open'|'soft_locked'|'closed' }} Period
 */

/**
 * Check one line's shape. Returns error strings (empty when the line is good).
 * @param {EntryLine} line
 * @param {number} index
 * @param {Map<string, Account>} accounts
 * @param {Set<string>} businessLines
 * @returns {string[]}
 */
function lineErrors(line, index, accounts, businessLines) {
  const where = `line ${index + 1}`;
  const errors = [];
  const debit = line.debit_cents ?? 0;
  const credit = line.credit_cents ?? 0;
  if (!isCents(debit) || !isCents(credit) || debit < 0 || credit < 0) {
    errors.push(`${where}: amounts must be whole, non-negative cents`);
  } else if ((debit > 0) === (credit > 0)) {
    errors.push(`${where}: must be either a debit or a credit, not both or neither`);
  }
  const account = accounts.get(line.account_id);
  if (!account) errors.push(`${where}: account is not in this book`);
  else if (!account.is_active) errors.push(`${where}: account ${account.code} is inactive`);
  if (!line.business_line || !businessLines.has(line.business_line)) {
    errors.push(`${where}: a known business line is required`);
  }
  return errors;
}

/**
 * Debits minus credits for each business line.
 * @param {EntryLine[]} lines
 * @returns {Map<string, number>}
 */
function imbalanceByLine(lines) {
  const totals = new Map();
  for (const line of lines) {
    const prior = totals.get(line.business_line) || 0;
    totals.set(line.business_line, prior + (line.debit_cents || 0) - (line.credit_cents || 0));
  }
  return totals;
}

/**
 * Add balancing lines on the inter-line clearing account so each business line balances on its own.
 * A business line that is short on credits gets a credit (it owes another line); one short on debits gets a debit.
 * @param {EntryLine[]} lines
 * @param {Account} clearing
 * @returns {EntryLine[]}
 */
function balanceAcrossLines(lines, clearing) {
  const out = lines.map((line) => ({ ...line }));
  for (const [businessLine, diff] of imbalanceByLine(lines)) {
    if (diff === 0) continue;
    out.push({
      account_id: clearing.id,
      business_line: businessLine,
      debit_cents: diff < 0 ? -diff : 0,
      credit_cents: diff > 0 ? diff : 0,
      description: diff > 0 ? 'Due to other business line' : 'Due from other business line',
    });
  }
  return out;
}

/**
 * Whether the caller may post into the period. Soft lock stops staff; closed stops everyone.
 * @param {Period|undefined} period
 * @param {'owner'|'accountant'|'office'|'system'} role
 * @returns {string|null}
 */
function periodRefusal(period, role) {
  if (!period) return 'no accounting period exists for this date';
  if (period.status === 'closed') return `period ${period.period_key} is closed`;
  if (period.status === 'soft_locked' && role !== 'owner' && role !== 'accountant') {
    return `period ${period.period_key} is locked for staff entries`;
  }
  return null;
}

/**
 * Validate and (optionally) complete a journal entry. Never mutates its input.
 * @param {{ entry_date: string, lines: EntryLine[], memo?: string }} entry
 * @param {{ accounts: Account[], businessLines: string[], period?: Period,
 *   role?: 'owner'|'accountant'|'office'|'system', autoBalanceLines?: boolean }} book
 * @returns {{ ok: true, lines: EntryLine[], totalCents: number } | { ok: false, errors: string[] }}
 */
function prepareEntry(entry, book) {
  const accounts = new Map(book.accounts.map((a) => [a.id, a]));
  const businessLines = new Set(book.businessLines);
  const lines = Array.isArray(entry?.lines) ? entry.lines : [];
  const errors = [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(entry?.entry_date || ''))) errors.push('entry_date must be YYYY-MM-DD');
  if (lines.length < 2) errors.push('an entry needs at least two lines');
  lines.forEach((line, i) => errors.push(...lineErrors(line, i, accounts, businessLines)));
  const refusal = periodRefusal(book.period, book.role || 'office');
  if (refusal) errors.push(refusal);
  if (errors.length) return { ok: false, errors };
  return finishBalancing(lines, book, accounts);
}

/**
 * Total and per-line balancing step of prepareEntry.
 * @param {EntryLine[]} lines
 * @param {{ autoBalanceLines?: boolean }} book
 * @param {Map<string, Account>} accounts
 */
function finishBalancing(lines, book, accounts) {
  const debits = sumCents(lines.map((l) => l.debit_cents || 0));
  const credits = sumCents(lines.map((l) => l.credit_cents || 0));
  if (debits !== credits) return { ok: false, errors: [`debits ${debits} and credits ${credits} do not match`] };
  let out = lines;
  const unbalanced = [...imbalanceByLine(lines).values()].some((d) => d !== 0);
  if (unbalanced) {
    const clearing = [...accounts.values()].find((a) => a.system_role === 'interline_clearing' && a.is_active);
    if (!book.autoBalanceLines || !clearing) {
      return { ok: false, errors: ['each business line must balance on its own (no inter-line clearing account allowed)'] };
    }
    out = balanceAcrossLines(lines, clearing);
  }
  const total = sumCents(out.map((l) => l.debit_cents || 0));
  return { ok: true, lines: out, totalCents: total };
}

/**
 * The reversing lines for a posted entry (debits and credits swapped), used for corrections and refunds.
 * @param {EntryLine[]} lines
 * @returns {EntryLine[]}
 */
function reversalLines(lines) {
  return lines.map((line) => ({
    ...line,
    debit_cents: line.credit_cents || 0,
    credit_cents: line.debit_cents || 0,
    description: `Reversal: ${line.description || ''}`.trim(),
  }));
}

/**
 * The period key (YYYY-MM) for an entry date.
 * @param {string} entryDate
 * @returns {string}
 */
function periodKeyFor(entryDate) {
  return String(entryDate).slice(0, 7);
}

module.exports = { prepareEntry, reversalLines, periodKeyFor, imbalanceByLine, periodRefusal };
