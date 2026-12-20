'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseCents, formatCents, applyBps, sumCents } = require('../lib/ledger-money');
const { prepareEntry, reversalLines, periodKeyFor } = require('../lib/ledger-entry');
const { linesForEvent } = require('../lib/ledger-posting');
const { CHART_OF_ACCOUNTS, POSTING_RULES, BUDGET_POLICY } = require('../lib/ledger-seed');
const { trialBalance, profitAndLoss, balanceSheet, arAging, salesTaxCollected, earnedBudget, generalLedger, scheduleCTaxSummary } = require('../lib/ledger-reports');

const LINES = ['handyman', 'cleaning'];
const ACCOUNTS = CHART_OF_ACCOUNTS.map((a) => ({ ...a, id: `acct-${a.code}`, is_active: true }));
const BY_ROLE = new Map(ACCOUNTS.map((a) => [a.system_role, a.id]));
const OPEN = { period_key: '2026-12', status: 'open' };
const id = (role) => BY_ROLE.get(role);
const book = (extra = {}) => ({ accounts: ACCOUNTS, businessLines: LINES, period: OPEN, role: 'owner', ...extra });

test('money: parse, format and basis points never use floats', () => {
  assert.equal(parseCents('1,250.5'), 125050);
  assert.equal(parseCents('-$3.20'), -320);
  assert.throws(() => parseCents('12.345'));
  assert.equal(formatCents(125050), '$1,250.50');
  assert.equal(applyBps(23500, 2500), 5875);
  assert.equal(applyBps(101, 5000), 51);
  assert.throws(() => sumCents([1, 0.5]));
});

test('entry: refuses unbalanced, two-sided, unknown business line and inactive account lines', () => {
  const bad = prepareEntry({ entry_date: '2026-12-14', lines: [
    { account_id: id('operating_cash'), debit_cents: 1000, credit_cents: 0, business_line: 'handyman' },
    { account_id: id('owner_contributions'), debit_cents: 0, credit_cents: 900, business_line: 'handyman' },
  ] }, book());
  assert.equal(bad.ok, false);
  assert.match(bad.errors.join(' '), /do not match/);
  const twoSided = prepareEntry({ entry_date: '2026-12-14', lines: [
    { account_id: id('operating_cash'), debit_cents: 10, credit_cents: 10, business_line: 'handyman' },
    { account_id: id('owner_contributions'), debit_cents: 0, credit_cents: 0, business_line: 'pool' },
  ] }, book());
  assert.equal(twoSided.ok, false);
  assert.match(twoSided.errors.join(' '), /either a debit or a credit/);
  assert.match(twoSided.errors.join(' '), /known business line/);
  const inactive = ACCOUNTS.map((a) => (a.code === '1000' ? { ...a, is_active: false } : a));
  const refused = prepareEntry(ownerContribution(), book({ accounts: inactive }));
  assert.match(refused.errors.join(' '), /inactive/);
});

test('entry: closed period refuses everyone; soft lock refuses staff but not the owner', () => {
  const closed = prepareEntry(ownerContribution(), book({ period: { period_key: '2026-11', status: 'closed' } }));
  assert.match(closed.errors.join(' '), /closed/);
  const soft = { period_key: '2026-12', status: 'soft_locked' };
  assert.equal(prepareEntry(ownerContribution(), book({ period: soft, role: 'office' })).ok, false);
  assert.equal(prepareEntry(ownerContribution(), book({ period: soft, role: 'owner' })).ok, true);
  assert.equal(periodKeyFor('2026-12-14'), '2026-12');
});

test('entry: a shared bill must balance per business line, through the clearing account when allowed', () => {
  const shared = { entry_date: '2026-12-14', lines: [
    { account_id: id('opex_telecom'), debit_cents: 1000, credit_cents: 0, business_line: 'handyman' },
    { account_id: id('opex_telecom'), debit_cents: 1000, credit_cents: 0, business_line: 'cleaning' },
    { account_id: id('operating_cash'), debit_cents: 0, credit_cents: 2000, business_line: 'handyman' },
  ] };
  assert.equal(prepareEntry(shared, book()).ok, false);
  const balanced = prepareEntry(shared, book({ autoBalanceLines: true }));
  assert.equal(balanced.ok, true);
  for (const line of LINES) {
    const own = balanced.lines.filter((l) => l.business_line === line);
    assert.equal(sumCents(own.map((l) => l.debit_cents)), sumCents(own.map((l) => l.credit_cents)), line);
  }
  assert.equal(balanced.lines.filter((l) => l.account_id === id('interline_clearing')).length, 2);
});

test('posting: deposit, invoice, payment, payout and materials tie out to the cent', () => {
  const posted = lifecycle('handyman', 'rev_handyman_labor');
  const tb = trialBalance(posted, ACCOUNTS);
  assert.equal(tb.balanced, true);
  assert.equal(trialBalance(posted, ACCOUNTS, { businessLine: 'handyman' }).balanced, true);
  const pnl = profitAndLoss(posted, ACCOUNTS, { from: '2026-12-01', to: '2026-12-31' });
  assert.deepEqual([pnl.revenue_cents, pnl.cogs_cents, pnl.expenses_cents, pnl.net_income_cents], [30000, 8450, 930, 20620]);
  const bs = balanceSheet(posted, ACCOUNTS, { asOf: '2026-12-31', fiscalYearStart: '2026-01-01' });
  assert.deepEqual([bs.assets_cents, bs.liabilities_cents, bs.current_earnings_cents, bs.balanced], [29070, 8450, 20620, true]);
  const reversed = reversalLines(posted.slice(0, 3));
  assert.equal(sumCents(reversed.map((l) => l.debit_cents)), sumCents(posted.slice(0, 3).map((l) => l.credit_cents)));
});

test('posting: commercial cleaning collects 7% sales tax; a missing role is refused', () => {
  const ok = postEvent('invoice.issued', 'cleaning', { deposit_applied_cents: 0, receivable_cents: 53500, subtotal_cents: 50000, tax_cents: 3500 }, { revenue_role: 'rev_cleaning_commercial' });
  assert.equal(salesTaxCollected(ok, ACCOUNTS, { from: '2026-12-01', to: '2026-12-31' }).collected_cents, 3500);
  const missing = linesForEvent(POSTING_RULES, event('invoice.issued', 'cleaning', { deposit_applied_cents: 0, receivable_cents: 1, subtotal_cents: 1, tax_cents: 0 }), BY_ROLE);
  assert.equal(missing.ok, false);
  assert.match(missing.errors[0], /revenue_role/);
});

test('reports: receivables ageing buckets open balances by days past due', () => {
  const aging = arAging(
    [{ id: 'inv-1', customer_ref: 'c-1', due_date: '2026-12-01', total_cents: 20000 },
      { id: 'inv-2', customer_ref: 'c-2', due_date: '2026-10-01', total_cents: 15000 },
      { id: 'inv-3', customer_ref: 'c-3', due_date: '2026-12-20', total_cents: 9000 }],
    [{ invoice_id: 'inv-1', amount_cents: 5000, applied_on: '2026-12-05' }],
    '2026-12-14');
  assert.deepEqual(aging.buckets, { current: 9000, d1_30: 15000, d31_60: 0, d61_90: 15000, d90_plus: 0 });
  assert.equal(aging.total_open_cents, 39000);
});

test('earned budget: revenue unlocks stages; stage 2 needs the owner conditions too', () => {
  const zero = earnedBudget({ collectedRevenueCents: 0, netProfitCents: 0, marketingSpentCents: 0, ownerConditionsMet: false }, BUDGET_POLICY);
  assert.deepEqual([zero.stage, zero.available_cents], ['stage_0', 0]);
  const notYet = earnedBudget({ collectedRevenueCents: 150000, netProfitCents: 100000, marketingSpentCents: 0, ownerConditionsMet: false }, BUDGET_POLICY);
  assert.deepEqual([notYet.stage, notYet.available_cents], ['stage_1', 6000]);
  const stage2 = earnedBudget({ collectedRevenueCents: 150000, netProfitCents: 100000, marketingSpentCents: 4000, ownerConditionsMet: true }, BUDGET_POLICY);
  assert.deepEqual([stage2.stage, stage2.ceiling_cents, stage2.available_cents], ['stage_2', 15000, 11000]);
});

test('reports: balance sheet retains SQL-aggregated rows without entry_date', () => {
  const aggregated = [
    { account_id: id('stripe_clearing'), business_line: 'handyman', debit_cents: 43635, credit_cents: 0 },
    { account_id: id('payment_fees'), business_line: 'handyman', debit_cents: 1365, credit_cents: 0 },
    { account_id: id('rev_handyman_labor'), business_line: 'handyman', debit_cents: 0, credit_cents: 45000 },
  ];
  const bs = balanceSheet(aggregated, ACCOUNTS, { asOf: '2026-12-31' });
  assert.equal(bs.balanced, true);
  assert.equal(bs.assets_cents, 43635);
  assert.equal(bs.current_earnings_cents, 43635);
});

test('reports: generalLedger computes opening, running, and closing cents for debit-normal and credit-normal accounts', () => {
  const cash = ACCOUNTS.find((a) => a.system_role === 'operating_cash');
  const rev = ACCOUNTS.find((a) => a.system_role === 'rev_handyman_labor');
  const lines = [
    { entry_number: 1, line_no: 1, entry_date: '2026-11-28', account_id: cash.id, account_code: cash.code, business_line: 'handyman', debit_cents: 100000, credit_cents: 0, description: 'Opening deposit' },
    { entry_number: 1, line_no: 2, entry_date: '2026-11-28', account_id: rev.id, account_code: rev.code, business_line: 'handyman', debit_cents: 0, credit_cents: 100000, description: 'Nov job' },
    { entry_number: 2, line_no: 1, entry_date: '2026-12-05', account_id: cash.id, account_code: cash.code, business_line: 'handyman', debit_cents: 0, credit_cents: 25050, description: 'Supply purchase' },
    { entry_number: 3, line_no: 1, entry_date: '2026-12-10', account_id: cash.id, account_code: cash.code, business_line: 'handyman', debit_cents: 40025, credit_cents: 0, description: 'Dec job payment' },
    { entry_number: 3, line_no: 2, entry_date: '2026-12-10', account_id: rev.id, account_code: rev.code, business_line: 'handyman', debit_cents: 0, credit_cents: 40025, description: 'Dec job revenue' },
    { entry_number: 4, line_no: 1, entry_date: '2026-12-11', account_id: cash.id, account_code: cash.code, business_line: 'cleaning', debit_cents: 50000, credit_cents: 0, description: 'Cleaning line' },
  ];
  const cashGl = generalLedger(lines, cash, { from: '2026-12-01', to: '2026-12-31', businessLine: 'handyman' });
  assert.equal(cashGl.opening_balance_cents, 100000);
  assert.equal(cashGl.rows.length, 2);
  assert.deepEqual(cashGl.rows.map((r) => r.running_balance_cents), [74950, 114975]);
  assert.equal(cashGl.total_debits_cents, 40025);
  assert.equal(cashGl.total_credits_cents, 25050);
  assert.equal(cashGl.closing_balance_cents, 114975);
  assert.equal(cashGl.opening_balance_cents + cashGl.total_debits_cents - cashGl.total_credits_cents, cashGl.closing_balance_cents);

  const revGl = generalLedger(lines, rev, { from: '2026-12-01', to: '2026-12-31', businessLine: 'handyman' });
  assert.equal(revGl.opening_balance_cents, 100000);
  assert.equal(revGl.rows.length, 1);
  assert.equal(revGl.rows[0].running_balance_cents, 140025);
  assert.equal(revGl.closing_balance_cents, 140025);
  assert.equal(revGl.opening_balance_cents + revGl.total_credits_cents - revGl.total_debits_cents, revGl.closing_balance_cents);
});

test('reports: scheduleCTaxSummary rolls up IRS Schedule C lines, C-2 refunds, and 1010 tax set-aside reserve status', () => {
  const posted = [
    ...lifecycle('handyman', 'rev_handyman_labor'),
    ...postEvent('refund.issued', 'handyman', { amount_ex_tax_cents: 2000, tax_cents: 0, gross_cents: 2000 }),
  ];
  const pnl = profitAndLoss(posted, ACCOUNTS, { from: '2026-12-01', to: '2026-12-31' });
  const sc = scheduleCTaxSummary(posted, ACCOUNTS, { from: '2026-12-01', to: '2026-12-31', reserveBps: 2500 });
  assert.equal(sc.gross_receipts_cents, 30000);
  assert.equal(sc.returns_allowances_cents, 2000);
  assert.equal(sc.net_receipts_cents, 28000);
  assert.equal(sc.cogs_cents, 8450);
  assert.equal(sc.expenses_cents, 930);
  assert.equal(sc.net_profit_cents, pnl.net_income_cents);
  assert.equal(sc.net_profit_cents, 18620);
  assert.deepEqual(sc.tax_lines.map((t) => [t.tax_line, t.amount_cents]), [
    ['C-1', 30000], ['C-2', 2000], ['C-38', 8450], ['C-10', 930],
  ]);
  assert.equal(sc.tax_set_aside.recommended_reserve_cents, 4655);
  assert.equal(sc.tax_set_aside.quarterly_installment_cents, 1164);
  assert.equal(sc.tax_set_aside.tax_reserve_balance_cents, 0);
  assert.equal(sc.tax_set_aside.shortfall_cents, 4655);
  assert.equal(sc.tax_set_aside.status, 'shortfall');

  const withReserve = [
    ...posted,
    { account_id: id('tax_reserve'), debit_cents: 5000, credit_cents: 0, business_line: 'handyman', entry_date: '2026-12-15' },
    { account_id: id('operating_cash'), debit_cents: 0, credit_cents: 5000, business_line: 'handyman', entry_date: '2026-12-15' },
  ];
  const funded = scheduleCTaxSummary(posted, ACCOUNTS, { from: '2026-12-01', to: '2026-12-31', reserveBps: 2500 }, withReserve);
  assert.equal(funded.tax_set_aside.tax_reserve_balance_cents, 5000);
  assert.equal(funded.tax_set_aside.shortfall_cents, 0);
  assert.equal(funded.tax_set_aside.surplus_cents, 345);
  assert.equal(funded.tax_set_aside.status, 'funded');

  const loss = scheduleCTaxSummary([{ account_id: id('opex_advertising'), debit_cents: 4000, credit_cents: 0, business_line: 'handyman', entry_date: '2026-12-05' }], ACCOUNTS, { from: '2026-12-01', to: '2026-12-31' });
  assert.equal(loss.tax_set_aside.status, 'no_taxable_profit');
  assert.equal(loss.tax_set_aside.recommended_reserve_cents, 0);
  assert.throws(() => scheduleCTaxSummary(posted, ACCOUNTS, { reserveBps: 7000 }), /0 and 6000/);
});

function ownerContribution() {
  return { entry_date: '2026-12-14', lines: [
    { account_id: id('operating_cash'), debit_cents: 50000, credit_cents: 0, business_line: 'handyman' },
    { account_id: id('owner_contributions'), debit_cents: 0, credit_cents: 50000, business_line: 'handyman' },
  ] };
}

function event(eventType, businessLine, amounts, roles = {}) {
  return { source_app: 'service-ops', event_type: eventType, entry_date: '2026-12-14', business_line: businessLine,
    idempotency_key: `service-ops:test:${eventType}:${businessLine}`, amounts, roles, refs: { customer_ref: 'cust-test-1' } };
}

function postEvent(eventType, businessLine, amounts, roles) {
  const built = linesForEvent(POSTING_RULES, event(eventType, businessLine, amounts, roles), BY_ROLE);
  assert.equal(built.ok, true, JSON.stringify(built.errors));
  const prepared = prepareEntry({ entry_date: '2026-12-14', lines: built.lines }, book({ role: 'system' }));
  assert.equal(prepared.ok, true, JSON.stringify(prepared.errors));
  return prepared.lines.map((l) => ({ ...l, entry_date: '2026-12-14' }));
}

function lifecycle(businessLine, revenueRole) {
  return [
    ...postEvent('deposit.settled', businessLine, { gross_cents: 10000, fee_cents: 320, net_cents: 9680 }),
    ...postEvent('invoice.issued', businessLine, { deposit_applied_cents: 10000, receivable_cents: 20000, subtotal_cents: 30000, tax_cents: 0 }, { revenue_role: revenueRole }),
    ...postEvent('payment.settled', businessLine, { gross_cents: 20000, fee_cents: 610, net_cents: 19390 }),
    ...postEvent('payout.settled', businessLine, { net_cents: 29070 }),
    ...postEvent('materials.purchased', businessLine, { amount_cents: 8450 }, { paid_from_role: 'credit_card_payable' }),
  ];
}
