'use strict';

const MAX_CENTS = 9_000_000_000_000; // stays far inside Number.MAX_SAFE_INTEGER

/**
 * True when the value is a whole number of cents inside the supported range.
 * @param {unknown} value
 * @returns {boolean}
 */
function isCents(value) {
  return Number.isSafeInteger(value) && Math.abs(value) <= MAX_CENTS;
}

/**
 * Parse a decimal dollar string ("12.34", "-5", "1,250.00") into integer cents without floats.
 * @param {string|number} input
 * @returns {number}
 */
function parseCents(input) {
  if (typeof input === 'number') {
    if (!isCents(input)) throw new RangeError('amount must be a whole number of cents');
    return input;
  }
  const text = String(input ?? '').trim().replace(/[$,\s]/g, '');
  const match = /^(-)?(\d+)(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) throw new RangeError(`not a money amount: ${String(input).slice(0, 40)}`);
  const whole = Number(match[2]);
  const fraction = Number((match[3] || '').padEnd(2, '0'));
  const cents = whole * 100 + fraction;
  if (!isCents(cents)) throw new RangeError('amount is out of range');
  return match[1] ? -cents : cents;
}

/**
 * Sum integer cents, refusing anything that is not cents.
 * @param {number[]} values
 * @returns {number}
 */
function sumCents(values) {
  let total = 0;
  for (const value of values) {
    if (!isCents(value)) throw new RangeError('amount must be a whole number of cents');
    total += value;
  }
  if (!isCents(total)) throw new RangeError('total is out of range');
  return total;
}

/**
 * Apply basis points (1 bp = 0.01%) to an amount, rounding half away from zero.
 * @param {number} cents
 * @param {number} bps
 * @returns {number}
 */
function applyBps(cents, bps) {
  if (!isCents(cents) || !Number.isSafeInteger(bps)) throw new RangeError('cents and bps must be integers');
  const product = cents * bps;
  const sign = product < 0 ? -1 : 1;
  return sign * Math.floor((Math.abs(product) + 5000) / 10000);
}

/**
 * Format cents as US dollars for display ("$1,234.56", "-$5.00").
 * @param {number} cents
 * @returns {string}
 */
function formatCents(cents) {
  if (!isCents(cents)) throw new RangeError('amount must be a whole number of cents');
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100).toLocaleString('en-US');
  const fraction = String(abs % 100).padStart(2, '0');
  return `${sign}$${dollars}.${fraction}`;
}

/**
 * Format cents as plain decimal dollars for CSV export ("1234.56", "-5.00").
 * @param {number} cents
 * @returns {string}
 */
function formatDecimal(cents) {
  if (!isCents(cents)) throw new RangeError('amount must be a whole number of cents');
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

module.exports = { MAX_CENTS, isCents, parseCents, sumCents, applyBps, formatCents, formatDecimal };
