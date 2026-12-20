'use strict';

const { isCents } = require('./ledger-money');

/**
 * @typedef {{ role: string, side: 'debit'|'credit', amount: string, description?: string }} LineTemplate
 * @typedef {{ source_app: string, event_type: string, lines: LineTemplate[], memo?: string }} PostingRule
 * @typedef {{ source_app: string, event_type: string, entry_date: string, business_line: string,
 *   idempotency_key: string, amounts: Record<string, number>, roles?: Record<string, string>,
 *   refs?: { customer_ref?: string, vendor_ref?: string, job_ref?: string, source_ref_id?: string }, memo?: string }} LedgerEvent
 */

const EVENT_FIELD = /^[a-z][a-z0-9_]{0,63}$/;

/**
 * Find the rule for an event.
 * @param {PostingRule[]} rules
 * @param {LedgerEvent} event
 * @returns {PostingRule|undefined}
 */
function findRule(rules, event) {
  return rules.find((r) => r.source_app === event.source_app && r.event_type === event.event_type);
}

/**
 * Resolve a template role: a literal system role, or "@name" taken from event.roles.name.
 * @param {string} role
 * @param {LedgerEvent} event
 * @returns {string}
 */
function resolveRole(role, event) {
  if (!role.startsWith('@')) return role;
  const key = role.slice(1);
  const value = event.roles?.[key];
  if (!value) throw new Error(`event is missing role "${key}"`);
  return value;
}

/**
 * Check the event's shape before any line is built.
 * @param {LedgerEvent} event
 * @returns {string[]}
 */
function eventErrors(event) {
  const errors = [];
  if (!event || typeof event !== 'object') return ['event is required'];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(event.entry_date || ''))) errors.push('entry_date must be YYYY-MM-DD');
  if (!event.business_line) errors.push('business_line is required');
  if (!/^[\w:.-]{8,200}$/.test(String(event.idempotency_key || ''))) errors.push('idempotency_key is required (8-200 safe characters)');
  for (const [field, value] of Object.entries(event.amounts || {})) {
    if (!EVENT_FIELD.test(field)) errors.push(`amount field "${field}" is not a valid name`);
    else if (!isCents(value) || value < 0) errors.push(`amount "${field}" must be whole, non-negative cents`);
  }
  return errors;
}

/**
 * Build journal lines for an event from its rule.
 * @param {PostingRule[]} rules
 * @param {LedgerEvent} event
 * @param {Map<string, string>} accountIdByRole system_role -> account id for this book
 * @returns {{ ok: true, lines: object[], memo: string } | { ok: false, errors: string[] }}
 */
function linesForEvent(rules, event, accountIdByRole) {
  const errors = eventErrors(event);
  if (errors.length) return { ok: false, errors };
  const rule = findRule(rules, event);
  if (!rule) return { ok: false, errors: [`no posting rule for ${event.source_app} ${event.event_type}`] };
  const lines = [];
  try {
    for (const template of rule.lines) {
      const line = buildLine(template, event, accountIdByRole);
      if (line) lines.push(line);
    }
  } catch (error) {
    return { ok: false, errors: [error.message] };
  }
  return { ok: true, lines, memo: event.memo || rule.memo || `${event.source_app} ${event.event_type}` };
}

/**
 * One journal line from one template, or null when its amount is zero.
 * @param {LineTemplate} template
 * @param {LedgerEvent} event
 * @param {Map<string, string>} accountIdByRole
 */
function buildLine(template, event, accountIdByRole) {
  if (!Object.prototype.hasOwnProperty.call(event.amounts || {}, template.amount)) {
    throw new Error(`event is missing amount "${template.amount}"`);
  }
  const amount = event.amounts[template.amount];
  if (amount === 0) return null;
  const role = resolveRole(template.role, event);
  const accountId = accountIdByRole.get(role);
  if (!accountId) throw new Error(`no active account has system role "${role}"`);
  return {
    account_id: accountId,
    business_line: event.business_line,
    debit_cents: template.side === 'debit' ? amount : 0,
    credit_cents: template.side === 'credit' ? amount : 0,
    description: template.description || '',
    customer_ref: event.refs?.customer_ref || null,
    vendor_ref: event.refs?.vendor_ref || null,
    job_ref: event.refs?.job_ref || null,
  };
}

module.exports = { findRule, linesForEvent, eventErrors };
