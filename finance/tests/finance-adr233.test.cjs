'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROUTES = path.join(__dirname, '..', 'routes');
const dayModel = require(path.join(ROUTES, 'finance-day-model.js'));
const ledgerSync = require(path.join(ROUTES, 'finance-plaid-ledger-sync.js'));

function makeTxn(id, date, amountCents, direction, description, extra = {}) {
  return {
    txnId: id, bookId: 'home', accountId: 'acct-1', importId: 'imp-1', date, amountCents, direction,
    currency: 'USD', description, merchant: extra.merchant || description, category: extra.category || 'Other',
    categorySource: 'rule', kind: 'purchase', review: extra.review || 'new', flags: extra.flags || [],
    note: '', bankRef: '', source: 'import', posture: 'import', sourceLabel: 'Statement', createdAt: date, updatedAt: date,
  };
}

test('findRepeating detects weekly, quarterly, and yearly cadences plus >10% price hikes', () => {
  const txns = [
    // Weekly coffee subscription
    makeTxn('w1', '2026-08-01', 1500, 'out', 'Roaster Box'),
    makeTxn('w2', '2026-08-08', 1500, 'out', 'Roaster Box'),
    makeTxn('w3', '2026-08-15', 1500, 'out', 'Roaster Box'),
    // Monthly streaming with 25% price hike on latest charge (15.00 -> 18.75)
    makeTxn('m1', '2026-06-05', 1500, 'out', 'StreamCo'),
    makeTxn('m2', '2026-07-05', 1500, 'out', 'StreamCo'),
    makeTxn('m3', '2026-08-05', 1500, 'out', 'StreamCo'),
    makeTxn('m4', '2026-09-05', 1875, 'out', 'StreamCo'),
    // Quarterly HOA
    makeTxn('q1', '2026-01-10', 45000, 'out', 'Bayview HOA'),
    makeTxn('q2', '2026-04-10', 45000, 'out', 'Bayview HOA'),
    makeTxn('q3', '2026-07-10', 45000, 'out', 'Bayview HOA'),
    // Yearly domain renewal
    makeTxn('y1', '2025-09-01', 12000, 'out', 'Annual Domain'),
    makeTxn('y2', '2026-09-01', 12000, 'out', 'Annual Domain'),
  ];
  const found = dayModel.findRepeating(txns, 'out');
  const byPayee = new Map(found.map((r) => [r.payee, r]));
  assert.equal(byPayee.get('Roaster Box')?.cadence, 'weekly');
  assert.equal(byPayee.get('StreamCo')?.cadence, 'monthly');
  assert.equal(byPayee.get('StreamCo')?.amountCents, 1875, 'keeps hiked latest charge in series');
  assert.equal(byPayee.get('Bayview HOA')?.cadence, 'quarterly');
  assert.equal(byPayee.get('Annual Domain')?.cadence, 'yearly');
});

test('forecastCashflow90d computes 30/60/90-day balances and detects below-zero trough', () => {
  const accounts = [{
    accountId: 'a1', bookId: 'home', name: 'Checking', institution: 'Harbor', type: 'depository', subtype: 'checking',
    last4: '1234', currency: 'USD', balanceCents: 100000, balanceAsOf: '2026-09-01', source: 'import',
    sourceLabel: 'Harbor statement', posture: 'import', linkId: '', importMap: null, state: 'open', createdAt: '', updatedAt: '',
  }];
  const bills = {
    overdue: [],
    week: [{ dueId: 'd1', billId: 'b1', payee: 'Rent', dueDate: '2026-09-05', amount: { cents: 150000, currency: 'USD', source: 'Rent', kind: 'typed', asOf: '2026-09-01', basis: 'actual' } }],
    later: [],
    paid: [],
  };
  const forecast = dayModel.forecastCashflow90d({
    bookId: 'home', today: '2026-09-01', currency: 'USD', accounts, linked: new Set(),
    transactions: [], bills, goals: [], month: {}, closes: [], streak: 0,
  }, null);
  assert.ok(forecast, 'forecast computed when depository balance exists');
  assert.equal(forecast.d30.cents, -50000);
  assert.equal(forecast.d90.cents, -50000);
  assert.equal(forecast.lowPoint.date, '2026-09-05');
  assert.equal(forecast.lowPoint.dipsBelowZero, true);
});

test('goalProjections calculates required monthly savings to hit target date', () => {
  const proj = dayModel.goalProjections([
    {
      goalId: 'g1', name: 'Emergency Fund', targetDate: '2026-12-01',
      target: { cents: 120000, currency: 'USD', source: 'Goal', kind: 'typed', asOf: '2026-09-01', basis: 'actual' },
      saved: { cents: 30000, currency: 'USD', source: 'Goal', kind: 'typed', asOf: '2026-09-01', basis: 'actual' },
    },
  ], '2026-09-01');
  assert.equal(proj.length, 1);
  assert.equal(proj[0].remainingCents, 90000);
  assert.equal(proj[0].monthsLeft, 4);
  assert.equal(proj[0].requiredMonthlyCents, 22500);
  assert.equal(proj[0].complete, false);
});

test('buildDay enriches live unusual anomalies without requiring pre-saved DB flags', () => {
  const txns = [
    makeTxn('t1', '2026-06-10', 4000, 'out', 'City Power', { review: 'reviewed' }),
    makeTxn('t2', '2026-07-10', 4200, 'out', 'City Power', { review: 'reviewed' }),
    makeTxn('t3', '2026-08-10', 4100, 'out', 'City Power', { review: 'reviewed' }),
    makeTxn('t4', '2026-09-10', 12000, 'out', 'City Power', { review: 'new' }),
  ];
  const day = dayModel.buildDay({
    bookId: 'home', today: '2026-09-12', currency: 'USD',
    accounts: [{ accountId: 'a1', bookId: 'home', name: 'Checking', institution: 'Harbor', type: 'depository', subtype: 'checking', last4: '1111', currency: 'USD', balanceCents: 500000, balanceAsOf: '2026-09-12', source: 'import', sourceLabel: 'Harbor', posture: 'import', linkId: '', importMap: null, state: 'open', createdAt: '', updatedAt: '' }],
    linked: new Set(), transactions: txns,
    bills: { overdue: [], week: [], later: [], paid: [] },
    goals: [], month: {}, closes: [], streak: 0,
  });
  assert.ok(Array.isArray(day.unusual) && day.unusual.length >= 1, 'larger-than-usual detected live');
  assert.equal(day.unusual[0].kind, 'larger-than-usual');
  assert.equal(day.unusual[0].merchant, 'City Power');
});

test('recordNetWorthHistory puts user_sub first and listNetWorthHistory returns chronological order', async () => {
  const calls = [];
  const db = {
    async query(sql, params) {
      calls.push({ sql, params });
      if (/SELECT snapshot_id/.test(sql)) {
        return {
          rows: [
            { snapshot_id: 's2', as_of_date: '2026-09-02', source: 'plaid', currency: 'USD', assets_cents: 200000, liabilities_cents: 50000, net_cents: 150000, accounts_count: 2, recorded_at: '2026-09-02T12:00:00Z' },
            { snapshot_id: 's1', as_of_date: '2026-09-01', source: 'plaid', currency: 'USD', assets_cents: 180000, liabilities_cents: 50000, net_cents: 130000, accounts_count: 2, recorded_at: '2026-09-01T12:00:00Z' },
          ],
          rowCount: 2,
        };
      }
      return { rows: [], rowCount: 1 };
    },
  };
  await ledgerSync.recordNetWorthHistory(db, 'alice', {
    currency: 'USD',
    netWorth: { assets: 2000, liabilities: 500, net: 1500 },
    accounts: [{ name: 'Checking' }, { name: 'Card' }],
  }, 'plaid', '2026-09-02');
  assert.equal(calls[0].params[0], 'alice', 'user_sub is parameter $1');
  const hist = await ledgerSync.listNetWorthHistory(db, 'alice', 30);
  assert.equal(hist.length, 2);
  assert.equal(hist[0].asOfDate, '2026-09-01', 'oldest first for charting');
  assert.equal(hist[1].netCents, 150000);
});
