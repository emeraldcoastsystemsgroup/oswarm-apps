'use strict';

const { sumCents, applyBps, formatDecimal } = require('./ledger-money');
const { INFO_RETURN_THRESHOLDS } = require('./ledger-seed');

/**
 * @typedef {{ account_id: string, debit_cents: number, credit_cents: number, business_line: string, entry_date: string }} PostedLine
 * @typedef {{ id: string, code: string, name: string, account_type: string, normal_balance: 'debit'|'credit', system_role?: string, tax_line?: string }} Account
 */

/**
 * Keep lines that match an optional business line and date window (inclusive).
 * @param {PostedLine[]} lines
 * @param {{ businessLine?: string, from?: string, to?: string }} filter
 */
function selectLines(lines, filter = {}) {
  return lines.filter((l) => (!filter.businessLine || l.business_line === filter.businessLine)
    && (!filter.from || !l.entry_date || l.entry_date >= filter.from)
    && (!filter.to || !l.entry_date || l.entry_date <= filter.to));
}

/**
 * Trial balance: per account totals and a balance on its normal side; proves debits equal credits.
 * @param {PostedLine[]} lines
 * @param {Account[]} accounts
 * @param {{ businessLine?: string, to?: string }} [filter]
 */
function trialBalance(lines, accounts, filter = {}) {
  const chosen = selectLines(lines, filter);
  const rows = accounts.map((account) => {
    const own = chosen.filter((l) => l.account_id === account.id);
    const debit = sumCents(own.map((l) => l.debit_cents || 0));
    const credit = sumCents(own.map((l) => l.credit_cents || 0));
    const balance = account.normal_balance === 'debit' ? debit - credit : credit - debit;
    return { account_id: account.id, code: account.code, name: account.name, account_type: account.account_type, debit_cents: debit, credit_cents: credit, balance_cents: balance };
  }).filter((r) => r.debit_cents || r.credit_cents);
  const totalDebits = sumCents(rows.map((r) => r.debit_cents));
  const totalCredits = sumCents(rows.map((r) => r.credit_cents));
  return { rows, total_debits_cents: totalDebits, total_credits_cents: totalCredits, balanced: totalDebits === totalCredits };
}

/** Sum of normal-side balances for the given account types. */
function totalFor(rows, types) {
  return sumCents(rows.filter((r) => types.includes(r.account_type)).map((r) => r.balance_cents));
}

/**
 * Profit and loss for a date window.
 * @param {PostedLine[]} lines
 * @param {Account[]} accounts
 * @param {{ businessLine?: string, from: string, to: string }} filter
 */
function profitAndLoss(lines, accounts, filter) {
  const { rows } = trialBalance(selectLines(lines, filter), accounts);
  const revenue = totalFor(rows, ['revenue']);
  const cogs = totalFor(rows, ['cogs']);
  const expenses = totalFor(rows, ['expense']);
  return {
    revenue_cents: revenue, cogs_cents: cogs, gross_profit_cents: revenue - cogs,
    expenses_cents: expenses, net_income_cents: revenue - cogs - expenses,
    rows: rows.filter((r) => ['revenue', 'cogs', 'expense'].includes(r.account_type)),
  };
}

/**
 * Balance sheet as of a date. Earnings since the start of the fiscal year are shown inside equity.
 * @param {PostedLine[]} lines
 * @param {Account[]} accounts
 * @param {{ businessLine?: string, asOf: string, fiscalYearStart: string }} filter
 */
function balanceSheet(lines, accounts, filter) {
  const upTo = selectLines(lines, { businessLine: filter.businessLine, to: filter.asOf });
  const { rows } = trialBalance(upTo, accounts);
  const assets = totalFor(rows, ['asset']);
  const liabilities = totalFor(rows, ['liability']);
  const equity = totalFor(rows, ['equity']);
  const earnings = totalFor(rows, ['revenue']) - totalFor(rows, ['cogs', 'expense']);
  return {
    assets_cents: assets, liabilities_cents: liabilities, equity_cents: equity, current_earnings_cents: earnings,
    balanced: assets === liabilities + equity + earnings,
    rows: rows.filter((r) => ['asset', 'liability', 'equity'].includes(r.account_type)),
  };
}

/**
 * Accounts-receivable ageing as of a date.
 * @param {{ id: string, customer_ref: string, due_date: string, total_cents: number }[]} invoices
 * @param {{ invoice_id: string, amount_cents: number, applied_on: string }[]} applications
 * @param {string} asOf YYYY-MM-DD
 */
function arAging(invoices, applications, asOf) {
  const buckets = { current: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90_plus: 0 };
  const open = [];
  for (const invoice of invoices) {
    const paid = sumCents(applications.filter((a) => a.invoice_id === invoice.id && a.applied_on <= asOf).map((a) => a.amount_cents));
    const balance = invoice.total_cents - paid;
    if (balance <= 0) continue;
    const days = Math.floor((Date.parse(`${asOf}T00:00:00Z`) - Date.parse(`${invoice.due_date}T00:00:00Z`)) / 86_400_000);
    const bucket = days <= 0 ? 'current' : days <= 30 ? 'd1_30' : days <= 60 ? 'd31_60' : days <= 90 ? 'd61_90' : 'd90_plus';
    buckets[bucket] += balance;
    open.push({ invoice_id: invoice.id, customer_ref: invoice.customer_ref, balance_cents: balance, days_past_due: Math.max(days, 0), bucket });
  }
  return { buckets, total_open_cents: sumCents(Object.values(buckets)), open };
}

/**
 * Sales tax collected in a window: the net credit to the sales-tax liability.
 * @param {PostedLine[]} lines
 * @param {Account[]} accounts
 * @param {{ from: string, to: string }} window
 */
function salesTaxCollected(lines, accounts, window) {
  const taxAccount = accounts.find((a) => a.system_role === 'sales_tax_payable');
  if (!taxAccount) return { collected_cents: 0 };
  const own = selectLines(lines, window).filter((l) => l.account_id === taxAccount.id);
  return { collected_cents: sumCents(own.map((l) => (l.credit_cents || 0) - (l.debit_cents || 0))) };
}

/**
 * Earned-budget stage and the advocate's available marketing budget, from the books only.
 * @param {{ collectedRevenueCents: number, netProfitCents: number, marketingSpentCents: number, ownerConditionsMet: boolean }} facts
 * @param {{ stages: { stage: string, min_collected_cents: number, marketing_cap_cents?: number, marketing_share_bps?: number, requires_owner_conditions?: boolean }[] }} policy
 */
function earnedBudget(facts, policy) {
  const reachable = policy.stages.filter((s) => facts.collectedRevenueCents >= s.min_collected_cents
    && (!s.requires_owner_conditions || facts.ownerConditionsMet));
  const stage = reachable[reachable.length - 1] || policy.stages[0];
  const ceiling = stage.marketing_share_bps
    ? Math.max(0, applyBps(Math.max(0, facts.netProfitCents), stage.marketing_share_bps))
    : stage.marketing_cap_cents || 0;
  return {
    stage: stage.stage, ceiling_cents: ceiling,
    available_cents: Math.max(0, ceiling - facts.marketingSpentCents),
    collected_revenue_cents: facts.collectedRevenueCents, net_profit_cents: facts.netProfitCents,
    marketing_spent_cents: facts.marketingSpentCents,
  };
}

/**
 * Chronological General Ledger register for one account with exact integer-cents opening, running, and closing balances.
 * @param {Array<Record<string, any>>} lines
 * @param {Account} account
 * @param {{ businessLine?: string, from?: string, to?: string }} [filter]
 */
function generalLedger(lines, account, filter = {}) {
  const delta = (l) => (account.normal_balance === 'debit'
    ? Number(l.debit_cents || 0) - Number(l.credit_cents || 0)
    : Number(l.credit_cents || 0) - Number(l.debit_cents || 0));
  const own = lines.filter((l) => ((l.account_id && l.account_id === account.id) || l.account_code === account.code)
    && (!filter.businessLine || l.business_line === filter.businessLine));
  const opening = filter.from
    ? sumCents(own.filter((l) => l.entry_date && l.entry_date < filter.from).map(delta))
    : 0;
  const inWindow = own
    .filter((l) => (!filter.from || !l.entry_date || l.entry_date >= filter.from) && (!filter.to || !l.entry_date || l.entry_date <= filter.to))
    .slice()
    .sort((a, b) => String(a.entry_date || '').localeCompare(String(b.entry_date || ''))
      || Number(a.entry_number || 0) - Number(b.entry_number || 0)
      || Number(a.line_no || 0) - Number(b.line_no || 0));
  let running = opening;
  const rows = inWindow.map((l) => {
    const debit = Number(l.debit_cents || 0);
    const credit = Number(l.credit_cents || 0);
    running += delta({ debit_cents: debit, credit_cents: credit });
    return {
      entry_number: l.entry_number ?? null,
      entry_date: l.entry_date || '',
      business_line: l.business_line || '',
      debit_cents: debit,
      credit_cents: credit,
      running_balance_cents: running,
      description: l.description || '',
      memo: l.memo || '',
      source_app: l.source_app || '',
      source_ref_id: l.source_ref_id || '',
    };
  });
  return {
    account: { id: account.id, code: account.code, name: account.name, account_type: account.account_type, normal_balance: account.normal_balance },
    from: filter.from || null,
    to: filter.to || null,
    business_line: filter.businessLine || null,
    opening_balance_cents: opening,
    total_debits_cents: sumCents(rows.map((r) => r.debit_cents)),
    total_credits_cents: sumCents(rows.map((r) => r.credit_cents)),
    closing_balance_cents: running,
    rows,
  };
}

const SCHEDULE_C_META = {
  'C-1': { order: 1, section: 'income', label: 'Line 1 · Gross receipts or sales' },
  'C-2': { order: 2, section: 'returns', label: 'Line 2 · Returns and allowances' },
  'C-37': { order: 10, section: 'cogs', label: 'Part III Line 37 · Cost of labor (subcontractors)' },
  'C-38': { order: 11, section: 'cogs', label: 'Part III Line 38 · Materials and supplies' },
  'C-8': { order: 20, section: 'expense', label: 'Line 8 · Advertising' },
  'C-9': { order: 21, section: 'expense', label: 'Line 9 · Car and truck expenses' },
  'C-10': { order: 22, section: 'expense', label: 'Line 10 · Commissions and fees' },
  'C-15': { order: 25, section: 'expense', label: 'Line 15 · Insurance (other than health)' },
  'C-22': { order: 30, section: 'expense', label: 'Line 22 · Supplies' },
  'C-23': { order: 31, section: 'expense', label: 'Line 23 · Taxes and licenses' },
  'C-25': { order: 33, section: 'expense', label: 'Line 25 · Utilities & telecom' },
  'C-27a': { order: 36, section: 'expense', label: 'Line 27a · Other expenses (software/hosting)' },
};

function buildScheduleCLines(pnlRows, accounts) {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const groups = new Map();
  for (const r of pnlRows) {
    const acc = byId.get(r.account_id);
    const code = acc?.tax_line && acc.tax_line !== 'balance-sheet' ? acc.tax_line : 'unmapped';
    const meta = SCHEDULE_C_META[code] || { order: 99, section: r.account_type === 'revenue' ? 'income' : r.account_type, label: code === 'unmapped' ? 'Unmapped P&L line' : `Schedule C ${code}` };
    const amount = meta.section === 'returns' ? -r.balance_cents : r.balance_cents;
    const entry = groups.get(code) || { tax_line: code, label: meta.label, section: meta.section, order: meta.order, amount_cents: 0, accounts: [] };
    entry.amount_cents = sumCents([entry.amount_cents, amount]);
    entry.accounts.push({ code: r.code, name: r.name, amount_cents: amount });
    groups.set(code, entry);
  }
  return [...groups.values()]
    .sort((a, b) => a.order - b.order || a.tax_line.localeCompare(b.tax_line))
    .map(({ order: _order, ...rest }) => rest);
}

function computeTaxReserve(netProfitCents, cumulativeLines, accounts, filter, reserveBps) {
  const taxableBase = Math.max(0, netProfitCents);
  const target = applyBps(taxableBase, reserveBps);
  const quarterly = Math.floor((target + 2) / 4);
  const reserveAcc = accounts.find((a) => a.system_role === 'tax_reserve');
  const cumTb = trialBalance(selectLines(cumulativeLines, { businessLine: filter.businessLine, to: filter.to }), accounts);
  const held = reserveAcc ? (cumTb.rows.find((r) => r.account_id === reserveAcc.id)?.balance_cents || 0) : 0;
  const shortfall = Math.max(0, target - held);
  const surplus = Math.max(0, held - target);
  const status = taxableBase === 0 ? 'no_taxable_profit' : (shortfall === 0 ? 'funded' : 'shortfall');
  return {
    reserve_bps: reserveBps,
    taxable_base_cents: taxableBase,
    recommended_reserve_cents: target,
    quarterly_installment_cents: quarterly,
    tax_reserve_account_code: reserveAcc?.code || null,
    tax_reserve_balance_cents: held,
    shortfall_cents: shortfall,
    surplus_cents: surplus,
    status,
    advisory_note: 'Planning estimate only — confirm IRS Schedule C lines and quarterly estimated payments with your CPA.',
  };
}

/**
 * IRS Schedule C tax summary and integer-cents quarterly tax set-aside status.
 * @param {PostedLine[]} periodLines
 * @param {Account[]} accounts
 * @param {{ businessLine?: string, from?: string, to?: string, reserveBps?: number }} [filter]
 * @param {PostedLine[]|null} [cumulativeLines]
 */
function scheduleCTaxSummary(periodLines, accounts, filter = {}, cumulativeLines = null) {
  const reserveBps = filter.reserveBps === undefined ? 2500 : filter.reserveBps;
  if (!Number.isSafeInteger(reserveBps) || reserveBps < 0 || reserveBps > 6000) {
    throw new RangeError('reserveBps must be an integer between 0 and 6000');
  }
  const pnl = profitAndLoss(periodLines, accounts, filter);
  const taxLines = buildScheduleCLines(pnl.rows, accounts);
  const returnsLine = taxLines.find((t) => t.section === 'returns');
  const returnsCents = returnsLine ? returnsLine.amount_cents : 0;
  const grossReceiptsCents = sumCents([pnl.revenue_cents, returnsCents]);
  return {
    gross_receipts_cents: grossReceiptsCents,
    returns_allowances_cents: returnsCents,
    net_receipts_cents: pnl.revenue_cents,
    cogs_cents: pnl.cogs_cents,
    gross_profit_cents: pnl.gross_profit_cents,
    expenses_cents: pnl.expenses_cents,
    net_profit_cents: pnl.net_income_cents,
    tax_lines: taxLines,
    tax_set_aside: computeTaxReserve(pnl.net_income_cents, cumulativeLines || periodLines, accounts, filter, reserveBps),
  };
}

const FORM_1099_NEC_ADVISORY = 'Worksheet from posted 1099/subcontractor journal lines (integer cents). Collect W-9s and confirm entity exemptions (C-corp, S-corp, card payments) with your CPA before filing IRS Form 1099-NEC.';

function necThresholdForYear(year, thresholds = INFO_RETURN_THRESHOLDS) {
  const probe = `${year}-06-15`;
  const rows = (thresholds || []).filter((t) => t.form === '1099-NEC');
  const match = rows.find((t) => (!t.payments_from || probe >= t.payments_from) && (!t.payments_to || probe <= t.payments_to))
    || rows[rows.length - 1];
  return {
    threshold_cents: Number(match?.threshold_cents || 200000),
    threshold_note: match?.note || 'Federal 1099-NEC threshold.',
  };
}

function collectVendorTotals(lines, subAccIds, subAccCodes, from, to, businessLine) {
  const byVendor = new Map();
  let unassignedCents = 0;
  let unassignedCount = 0;
  for (const l of lines) {
    const matchesAcc = (l.account_id && subAccIds.has(l.account_id)) || (l.account_code && subAccCodes.has(l.account_code));
    if (!matchesAcc) continue;
    if (businessLine && l.business_line !== businessLine) continue;
    if (l.entry_date && (l.entry_date < from || l.entry_date > to)) continue;
    const net = Number(l.debit_cents || 0) - Number(l.credit_cents || 0);
    if (net === 0) continue;
    const vendor = String(l.vendor_ref || '').trim();
    if (!vendor) { unassignedCents += net; unassignedCount += 1; continue; }
    const cur = byVendor.get(vendor) || { vendor_ref: vendor, payment_count: 0, total_cents: 0, first_paid_date: l.entry_date || '', last_paid_date: l.entry_date || '' };
    cur.total_cents += net;
    cur.payment_count += 1;
    if (l.entry_date && (!cur.first_paid_date || l.entry_date < cur.first_paid_date)) cur.first_paid_date = l.entry_date;
    if (l.entry_date && (!cur.last_paid_date || l.entry_date > cur.last_paid_date)) cur.last_paid_date = l.entry_date;
    byVendor.set(vendor, cur);
  }
  return { byVendor, unassignedCents, unassignedCount };
}

/**
 * Deterministic integer-cents IRS Form 1099-NEC subcontractor worksheet for one calendar tax year.
 * @param {Array<Record<string, any>>} lines
 * @param {Account[]} accounts
 * @param {{ year: string, businessLine?: string }} filter
 * @param {Array<Record<string, any>>} [thresholds]
 */
function form1099NecWorksheet(lines, accounts, filter, thresholds = INFO_RETURN_THRESHOLDS) {
  const year = String(filter?.year || '').trim();
  if (!/^\d{4}$/.test(year)) throw new RangeError('year must be YYYY');
  const from = `${year}-01-01`;
  const to = `${year}-12-31`;
  const subAccs = accounts.filter((a) => a.system_role === 'cogs_subcontractors' || a.tax_line === 'C-37');
  const subIds = new Set(subAccs.map((a) => a.id).filter(Boolean));
  const subCodes = new Set(subAccs.map((a) => a.code).filter(Boolean));
  const { threshold_cents: thresholdCents, threshold_note: thresholdNote } = necThresholdForYear(year, thresholds);
  const { byVendor, unassignedCents, unassignedCount } = collectVendorTotals(lines, subIds, subCodes, from, to, filter?.businessLine);
  const vendors = [...byVendor.values()]
    .filter((v) => v.total_cents > 0)
    .map((v) => ({
      ...v,
      requires_1099: v.total_cents >= thresholdCents,
      status: v.total_cents >= thresholdCents ? 'filing_required' : 'below_threshold',
      remaining_to_threshold_cents: Math.max(0, thresholdCents - v.total_cents),
    }))
    .sort((a, b) => b.total_cents - a.total_cents || a.vendor_ref.localeCompare(b.vendor_ref));
  const reportable = vendors.filter((v) => v.requires_1099);
  return {
    tax_year: year,
    form: '1099-NEC',
    from,
    to,
    business_line: filter?.businessLine || null,
    threshold_cents: thresholdCents,
    threshold_note: thresholdNote,
    account_codes: subAccs.map((a) => a.code),
    total_paid_cents: sumCents(vendors.map((v) => v.total_cents)) + unassignedCents,
    reportable_vendor_count: reportable.length,
    reportable_total_cents: sumCents(reportable.map((v) => v.total_cents)),
    unassigned_cents: unassignedCents,
    unassigned_line_count: unassignedCount,
    advisory_note: FORM_1099_NEC_ADVISORY,
    vendors,
  };
}

const AR_AGING_BUCKETS = Object.freeze(['all', 'overdue', 'current', 'd1_30', 'd31_60', 'd61_90', 'd90_plus']);

function emptyArBuckets() {
  return { current: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90_plus: 0 };
}

function csvSafeCell(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/**
 * Filter and summarize an arAging() report by bucket, customer/invoice query, and minimum open cents.
 * @param {{ as_of?: string, business_line?: string|null, buckets: Record<string, number>, total_open_cents: number, open: Array<Record<string, any>> }} report
 * @param {{ bucket?: string, q?: string, minBalanceCents?: number|null }} [filter]
 */
function filterArAging(report, filter = {}) {
  const bucket = filter.bucket || 'all';
  if (!AR_AGING_BUCKETS.includes(bucket)) throw new RangeError('invalid AR aging bucket');
  const minBalance = filter.minBalanceCents === undefined || filter.minBalanceCents === null ? null : Number(filter.minBalanceCents);
  if (minBalance !== null && (!Number.isSafeInteger(minBalance) || minBalance < 0)) throw new RangeError('invalid min_balance_cents');
  const q = String(filter.q || '').trim().slice(0, 80);
  const needle = q.toLowerCase();
  const allOpen = Array.isArray(report.open) ? report.open : [];
  const overdueRows = allOpen.filter((r) => r.bucket !== 'current');
  const filtered = allOpen
    .filter((r) => (bucket === 'all' || (bucket === 'overdue' ? r.bucket !== 'current' : r.bucket === bucket))
      && (!needle || String(r.customer_ref || '').toLowerCase().includes(needle) || String(r.invoice_id || '').toLowerCase().includes(needle))
      && (minBalance === null || Number(r.balance_cents || 0) >= minBalance))
    .slice()
    .sort((a, b) => Number(b.days_past_due || 0) - Number(a.days_past_due || 0) || Number(b.balance_cents || 0) - Number(a.balance_cents || 0) || String(a.invoice_id || '').localeCompare(String(b.invoice_id || '')));
  const filteredBuckets = emptyArBuckets();
  for (const row of filtered) if (Object.prototype.hasOwnProperty.call(filteredBuckets, row.bucket)) filteredBuckets[row.bucket] += Number(row.balance_cents || 0);
  return {
    ...report,
    total_open_count: allOpen.length,
    overdue_count: overdueRows.length,
    overdue_total_cents: sumCents(overdueRows.map((r) => Number(r.balance_cents || 0))),
    filtered_count: filtered.length,
    filtered_total_cents: sumCents(filtered.map((r) => Number(r.balance_cents || 0))),
    filtered_buckets: filteredBuckets,
    filters: { bucket, q: q || null, min_balance_cents: minBalance },
    open: filtered,
  };
}

/**
 * Serialize a filtered AR aging report to RFC 4180 CRLF CSV with spreadsheet formula neutralization.
 * @param {Record<string, any>} report
 */
function arAgingToCsv(report) {
  const header = 'as_of,business_line,invoice_id,customer_ref,bucket,days_past_due,balance';
  const asOf = report.as_of || '';
  const line = report.business_line || '';
  const rows = (report.open || []).map((r) => [
    asOf, line, r.invoice_id, r.customer_ref, r.bucket, Number(r.days_past_due || 0), formatDecimal(Number(r.balance_cents || 0)),
  ].map(csvSafeCell).join(','));
  const fb = report.filtered_buckets || report.buckets || emptyArBuckets();
  for (const [key, label, cents] of [
    ['BUCKET_CURRENT', 'Current', fb.current || 0],
    ['BUCKET_1_30', '1-30 days', fb.d1_30 || 0],
    ['BUCKET_31_60', '31-60 days', fb.d31_60 || 0],
    ['BUCKET_61_90', '61-90 days', fb.d61_90 || 0],
    ['BUCKET_90_PLUS', '90+ days', fb.d90_plus || 0],
    ['FILTERED_TOTAL', 'Filtered open AR total', Number(report.filtered_total_cents ?? report.total_open_cents ?? 0)],
    ['OVERDUE_TOTAL', 'Overdue AR total', Number(report.overdue_total_cents || 0)],
    ['TOTAL_OPEN', 'Whole-book open AR total', Number(report.total_open_cents || 0)],
  ]) {
    rows.push([asOf, line, key, label, 'summary', '', formatDecimal(cents)].map(csvSafeCell).join(','));
  }
  return [header, ...rows].join('\r\n') + '\r\n';
}

/**
 * Build a credential-free JSON export payload for an AR aging report (never includes owner_sub or secrets).
 * @param {{ id: string, slug: string, display_name: string, legal_name: string }} entity
 * @param {Record<string, any>} report
 * @param {{ exportedAt?: string, truncated?: boolean }} [meta]
 */
function arAgingSnapshotJson(entity, report, meta = {}) {
  return {
    schema_version: 'business-ledger.ar-aging.v1',
    exported_at: meta.exportedAt || new Date().toISOString(),
    book: { id: entity.id, slug: entity.slug, display_name: entity.display_name, legal_name: entity.legal_name },
    as_of: report.as_of || null,
    business_line: report.business_line || null,
    filters: report.filters || { bucket: 'all', q: null, min_balance_cents: null },
    summary: {
      total_open_cents: Number(report.total_open_cents || 0),
      total_open_count: Number(report.total_open_count ?? (report.open || []).length),
      overdue_total_cents: Number(report.overdue_total_cents || 0),
      overdue_count: Number(report.overdue_count || 0),
      filtered_total_cents: Number(report.filtered_total_cents ?? report.total_open_cents ?? 0),
      filtered_count: Number(report.filtered_count ?? (report.open || []).length),
      buckets: report.buckets || emptyArBuckets(),
      filtered_buckets: report.filtered_buckets || report.buckets || emptyArBuckets(),
    },
    open: (report.open || []).map((r) => ({
      invoice_id: r.invoice_id,
      customer_ref: r.customer_ref,
      bucket: r.bucket,
      days_past_due: Number(r.days_past_due || 0),
      balance_cents: Number(r.balance_cents || 0),
    })),
    truncated: Boolean(meta.truncated),
  };
}

module.exports = {
  selectLines, trialBalance, profitAndLoss, balanceSheet, arAging, filterArAging, arAgingToCsv, arAgingSnapshotJson, AR_AGING_BUCKETS,
  salesTaxCollected, earnedBudget, generalLedger, scheduleCTaxSummary, form1099NecWorksheet, necThresholdForYear,
};
