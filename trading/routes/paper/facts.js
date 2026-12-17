/**
 *
 * @module paper/facts
 */
'use strict';

const store = require('./store');
const { etParts } = require('./market');
const { nativeHost, realizedOf } = require('./screen');

const round2 = (n) => Math.round(n * 100) / 100;
const dayKey = (d) => String(d instanceof Date ? d.toISOString() : d).slice(0, 10);

/**
 * @description The person's native paper book as one specialist-facts slot, or null when there is none.
 * @param {object} ctx - Route context (the native host has ctx.intent and ctx.pool).
 * @param {string} sub - The ticket owner.
 * @param {Date} now - The clock.
 * @returns {Promise<object|null>} The slot's numbers in the book-facts shape.
 */
async function nativePaperFacts(ctx, sub, now) {
  if (!nativeHost(ctx) || !sub) return null;
  const account = await store.loadAccount(ctx.pool, sub);
  if (!account) return null;
  const today = etParts(now).date;
  const series = await store.equitySeries(ctx.pool, sub);
  const todays = series.filter((r) => dayKey(r.date) === today).pop();
  const prior = series.filter((r) => dayKey(r.date) < today).pop();
  const realized = realizedOf(await store.listOrders(ctx.pool, sub), now).today;
  return {
    present: true,
    equityToday: todays ? round2(todays.equity) : null,
    equityPriorClose: prior ? round2(prior.equity) : null,
    equityRecordedToday: Boolean(todays),
    realizedNet: realized.net, realizedTrades: realized.trades, realizedWins: realized.wins, realizedLosses: realized.losses,
  };
}

module.exports = { nativePaperFacts };
