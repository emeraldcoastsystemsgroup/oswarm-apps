'use strict';

/**
 * Chart of accounts template. `tax_line` maps to IRS Schedule C (single-member LLC default);
 * an accountant can remap for another return type.
 */
const CHART_OF_ACCOUNTS = [
  ['1000', 'Operating Checking', 'asset', 'operating_cash', 'balance-sheet'],
  ['1010', 'Tax Reserve Savings', 'asset', 'tax_reserve', 'balance-sheet'],
  ['1050', 'Stripe Clearing / Undeposited Funds', 'asset', 'stripe_clearing', 'balance-sheet'],
  ['1100', 'Accounts Receivable', 'asset', 'accounts_receivable', 'balance-sheet'],
  ['1200', 'Prepaid Expenses and Job Supplies', 'asset', 'prepaid_supplies', 'balance-sheet'],
  ['1900', 'Inter-line Clearing (due to / due from)', 'asset', 'interline_clearing', 'balance-sheet'],
  ['2000', 'Accounts Payable', 'liability', 'accounts_payable', 'balance-sheet'],
  ['2100', 'Customer Deposits (Unearned Revenue)', 'liability', 'customer_deposits', 'balance-sheet'],
  ['2200', 'Sales Tax Payable', 'liability', 'sales_tax_payable', 'balance-sheet'],
  ['2300', 'Business Credit Card Payable', 'liability', 'credit_card_payable', 'balance-sheet'],
  ['2400', 'Tips Owed to Crew', 'liability', 'tips_payable', 'balance-sheet'],
  ['3000', 'Owner Contributions', 'equity', 'owner_contributions', 'balance-sheet'],
  ['3100', 'Owner Draws', 'equity', 'owner_draws', 'balance-sheet'],
  ['3200', 'Retained Earnings', 'equity', 'retained_earnings', 'balance-sheet'],
  ['4000', 'Service Revenue - Handyman Labor', 'revenue', 'rev_handyman_labor', 'C-1'],
  ['4010', 'Service Revenue - Materials Billed', 'revenue', 'rev_materials_billed', 'C-1'],
  ['4100', 'Service Revenue - Rental Turnover Cleaning', 'revenue', 'rev_cleaning_turnover', 'C-1'],
  ['4110', 'Service Revenue - Recurring Home Cleaning', 'revenue', 'rev_cleaning_recurring', 'C-1'],
  ['4120', 'Service Revenue - Commercial Cleaning (taxable)', 'revenue', 'rev_cleaning_commercial', 'C-1'],
  ['4900', 'Refunds and Discounts', 'revenue', 'refunds_discounts', 'C-2'],
  ['5000', 'Job Materials', 'cogs', 'cogs_materials', 'C-38'],
  ['5100', 'Cleaning Supplies and Linens', 'cogs', 'cogs_cleaning_supplies', 'C-38'],
  ['5200', 'Subcontractor (1099) Labor', 'cogs', 'cogs_subcontractors', 'C-37'],
  ['5300', 'Payment Processing Fees', 'expense', 'payment_fees', 'C-10'],
  ['6000', 'Telecom, Phone and Text Messaging', 'expense', 'opex_telecom', 'C-25'],
  ['6010', 'Domains, Hosting and Email', 'expense', 'opex_software', 'C-27a'],
  ['6100', 'Advertising, Print and Lead Generation', 'expense', 'opex_advertising', 'C-8'],
  ['6200', 'Vehicle, Fuel and Mileage', 'expense', 'opex_vehicle', 'C-9'],
  ['6300', 'General Liability Insurance', 'expense', 'opex_insurance', 'C-15'],
  ['6400', 'Licenses, Fictitious Name and Business Tax Receipts', 'expense', 'opex_licenses', 'C-23'],
  ['6500', 'Tools and Small Equipment', 'expense', 'opex_tools', 'C-22'],
].map(([code, name, type, system_role, tax_line]) => ({
  code, name, account_type: type, system_role, tax_line,
  normal_balance: ['asset', 'cogs', 'expense'].includes(type) ? 'debit' : 'credit',
}));

/** Default posting rules for service-ops events (DESIGN-FIN-L1.md section 5). */
const POSTING_RULES = [
  rule('deposit.settled', 'Quote deposit paid online', [
    ['stripe_clearing', 'debit', 'net_cents'], ['payment_fees', 'debit', 'fee_cents'], ['customer_deposits', 'credit', 'gross_cents']]),
  rule('invoice.issued', 'Invoice issued', [
    ['customer_deposits', 'debit', 'deposit_applied_cents'], ['accounts_receivable', 'debit', 'receivable_cents'],
    ['@revenue_role', 'credit', 'subtotal_cents'], ['sales_tax_payable', 'credit', 'tax_cents']]),
  rule('payment.settled', 'Invoice paid online', [
    ['stripe_clearing', 'debit', 'net_cents'], ['payment_fees', 'debit', 'fee_cents'], ['accounts_receivable', 'credit', 'gross_cents']]),
  rule('payment.offline', 'Invoice paid by cash or check', [
    ['operating_cash', 'debit', 'gross_cents'], ['accounts_receivable', 'credit', 'gross_cents']]),
  rule('payout.settled', 'Stripe payout reached the bank', [
    ['operating_cash', 'debit', 'net_cents'], ['stripe_clearing', 'credit', 'net_cents']]),
  rule('refund.issued', 'Refund issued (owner approved)', [
    ['refunds_discounts', 'debit', 'amount_ex_tax_cents'], ['sales_tax_payable', 'debit', 'tax_cents'], ['stripe_clearing', 'credit', 'gross_cents']]),
  rule('materials.purchased', 'Job materials bought (owner approved)', [
    ['cogs_materials', 'debit', 'amount_cents'], ['@paid_from_role', 'credit', 'amount_cents']]),
];

function rule(eventType, memo, lines) {
  return {
    source_app: 'service-ops', event_type: eventType, memo,
    lines: lines.map(([role, side, amount]) => ({ role, side, amount })),
  };
}

/**
 * Default sales tax template by service category, kept as dated data. Rates in basis points.
 * Configure jurisdiction, rates and exemptions for your locality and confirm with your CPA before filing.
 */
const TAX_RATES = [
  { jurisdiction: 'US-LOCAL-STANDARD', category: 'residential_cleaning', state_bps: 0, surtax_bps: 0, effective_from: '2026-01-01', effective_to: null, note: 'Template exempt category: residential home cleaning (verify local tax rules).' },
  { jurisdiction: 'US-LOCAL-STANDARD', category: 'rental_turnover_cleaning', state_bps: 0, surtax_bps: 0, effective_from: '2026-01-01', effective_to: null, note: 'Template exempt category: short-term rental turnover cleaning (verify local tax rules).' },
  { jurisdiction: 'US-LOCAL-STANDARD', category: 'real_property_repair', state_bps: 0, surtax_bps: 0, effective_from: '2026-01-01', effective_to: null, note: 'Template exempt category: real property repair labor; verify local materials tax rules.' },
  { jurisdiction: 'US-LOCAL-STANDARD', category: 'nonresidential_cleaning', state_bps: 600, surtax_bps: 100, effective_from: '2026-01-01', effective_to: '2038-12-31', note: 'Template taxable category: commercial/nonresidential cleaning (NAICS 561720).' },
  { jurisdiction: 'US-LOCAL-STANDARD', category: 'tangible_goods', state_bps: 600, surtax_bps: 100, surtax_item_cap_cents: 500000, effective_from: '2026-01-01', effective_to: '2038-12-31', note: 'Template taxable goods with local surtax cap on the first $5,000 of a single item.' },
];

/** Federal information-return thresholds by payment year (cents). Confirm with the CPA. */
const INFO_RETURN_THRESHOLDS = [
  { form: '1099-NEC', payments_from: '2025-01-01', payments_to: '2025-12-31', threshold_cents: 60000 },
  { form: '1099-NEC', payments_from: '2026-01-01', payments_to: null, threshold_cents: 200000, note: 'Raised by the 2025 federal law; inflation-adjusted from 2027.' },
  { form: '1099-K', payments_from: '2026-01-01', payments_to: null, threshold_cents: 2000000, min_transactions: 201, note: 'More than $20,000 and more than 200 transactions.' },
];

/** Earned-budget stage policy (LAUNCH-PLAN-AND-COSTS.md). */
const BUDGET_POLICY = {
  stages: [
    { stage: 'stage_0', min_collected_cents: 0, marketing_cap_cents: 0 },
    { stage: 'stage_1', min_collected_cents: 1, marketing_cap_cents: 6000 },
    { stage: 'stage_2', min_collected_cents: 100000, marketing_share_bps: 1500, requires_owner_conditions: true },
    { stage: 'stage_3', min_collected_cents: 300000, marketing_share_bps: 1500, requires_owner_conditions: true },
  ],
};

module.exports = { CHART_OF_ACCOUNTS, POSTING_RULES, TAX_RATES, INFO_RETURN_THRESHOLDS, BUDGET_POLICY };
