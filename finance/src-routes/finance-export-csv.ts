
export interface ExportableTransaction {
  date?: string;
  description?: string;
  merchant?: string | null;
  category?: string | null;
  accountId?: string;
  direction?: string;
  amountCents?: number;
  currency?: string | null;
  review?: string | null;
  source?: string | null;
  note?: string | null;
}

const ISO_CURRENCY = /^[A-Z]{3}$/;

/** @description Escape a text CSV cell and neutralize leading spreadsheet formula triggers (=, +, -, @, tab, CR). */
export function csvTextCell(value: unknown): string {
  const raw = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** @description Format integer cents with direction as an exact signed decimal string without floating-point arithmetic. */
export function formatSignedCents(amountCents: unknown, direction: unknown): string {
  if (typeof amountCents !== 'number' || !Number.isSafeInteger(amountCents)) return '';
  const abs = Math.abs(amountCents);
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  const sign = direction === 'out' && abs > 0 ? '-' : '';
  return `${sign}${whole}.${frac}`;
}

/** @description Serialize a list of ledger transactions to RFC 4180 CRLF CSV without fabricating missing currencies. */
export function transactionsToCsv(
  transactions: readonly ExportableTransaction[],
  accountNames: ReadonlyMap<string, string>,
): string {
  const header = 'date,description,merchant,category,account,direction,amount,currency,review,source,note';
  const rows = transactions.map((t) => {
    const cur = typeof t.currency === 'string' && ISO_CURRENCY.test(t.currency) ? t.currency : '';
    const account = t.accountId ? (accountNames.get(t.accountId) || '') : '';
    return [
      csvTextCell(t.date || ''),
      csvTextCell(t.description || ''),
      csvTextCell(t.merchant || ''),
      csvTextCell(t.category || ''),
      csvTextCell(account),
      csvTextCell(t.direction || ''),
      formatSignedCents(t.amountCents, t.direction),
      csvTextCell(cur),
      csvTextCell(t.review || ''),
      csvTextCell(t.source || ''),
      csvTextCell(t.note || ''),
    ].join(',');
  });
  return [header, ...rows].join('\r\n') + '\r\n';
}

export interface ExportableRecurringItem {
  payee?: string;
  cadence?: string;
  amount?: { cents?: number | null; value?: number | null; currency?: string | null } | null;
  perYear?: { cents?: number | null; value?: number | null; currency?: string | null } | null;
  lastDate?: string;
  nextDate?: string;
  isNew?: boolean;
  priceWentUp?: boolean;
  hasBill?: boolean;
  review?: { answer?: string; answeredOn?: string } | null;
  chargedAgain?: string | null;
}

/** @description Format non-negative integer cents as an exact decimal string without floating-point arithmetic. */
export function formatUnsignedCents(cents: unknown): string {
  if (typeof cents !== 'number' || !Number.isSafeInteger(cents)) return '';
  const abs = Math.abs(cents);
  return `${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

/** @description Serialize recurring payment series to RFC 4180 CRLF CSV without fabricating missing currencies. */
export function recurringToCsv(items: readonly ExportableRecurringItem[]): string {
  const header = 'payee,cadence,amount,per_year,currency,last_date,next_date,status,is_new,price_went_up,has_bill,charged_again';
  const rows = items.map((item) => {
    const rawCur = item.amount?.currency;
    const cur = typeof rawCur === 'string' && ISO_CURRENCY.test(rawCur) ? rawCur : '';
    const status = item.review?.answer ? item.review.answer : 'unreviewed';
    return [
      csvTextCell(item.payee || ''),
      csvTextCell(item.cadence || ''),
      formatUnsignedCents(item.amount?.cents ?? item.amount?.value),
      formatUnsignedCents(item.perYear?.cents ?? item.perYear?.value),
      csvTextCell(cur),
      csvTextCell(item.lastDate || ''),
      csvTextCell(item.nextDate || ''),
      csvTextCell(status),
      item.isNew ? 'yes' : 'no',
      item.priceWentUp ? 'yes' : 'no',
      item.hasBill ? 'yes' : 'no',
      csvTextCell(item.chargedAgain || ''),
    ].join(',');
  });
  return [header, ...rows].join('\r\n') + '\r\n';
}

export const GOAL_FILTER_STATES = Object.freeze(['all', 'open', 'closed'] as const);
export const GOAL_FILTER_KINDS = Object.freeze(['all', 'save-up', 'pay-down', 'allowance'] as const);

export interface ExportableGoalFigure {
  cents?: number | null;
  value?: number | null;
  currency?: string | null;
  source?: string;
  sourceKind?: string;
  asOf?: string;
  posture?: string;
}

export interface GoalSummaryFigure {
  cents: number;
  currency: string;
  source: string;
  sourceKind: string;
  asOf: string;
  posture: string;
}

export interface ExportableGoal {
  goalId?: string;
  name?: string;
  kind?: string;
  state?: string;
  targetDate?: string | null;
  percent?: number | null;
  done?: boolean;
  saved?: ExportableGoalFigure | null;
  target?: ExportableGoalFigure | null;
  monthly?: ExportableGoalFigure | null;
  setAsideThisMonth?: ExportableGoalFigure | null;
  leftThisMonth?: ExportableGoalFigure | null;
  leftToTarget?: ExportableGoalFigure | null;
  moves?: ReadonlyArray<unknown>;
}

export interface GoalFilterOptions {
  state?: string;
  kind?: string;
  q?: string;
}

export interface GoalProgressSummary {
  totalCount: number;
  openCount: number;
  closedCount: number;
  reachedCount: number;
  withTargetCount: number;
  currency: string | null;
  mixedCurrency: boolean;
  saved: GoalSummaryFigure | null;
  target: GoalSummaryFigure | null;
  leftToTarget: GoalSummaryFigure | null;
  monthlyPlanned: GoalSummaryFigure | null;
  setAsideThisMonth: GoalSummaryFigure | null;
  overallPercent: number | null;
}

function summaryFigure(cents: number, currency: string, asOf: string, source: string, posture: string): GoalSummaryFigure {
  return { cents, currency, source, sourceKind: 'typed', asOf, posture };
}

function figureCents(fig: ExportableGoalFigure | null | undefined): number | null {
  if (!fig) return null;
  const raw = fig.cents !== undefined ? fig.cents : fig.value;
  return typeof raw === 'number' && Number.isSafeInteger(raw) ? raw : null;
}

function figureCurrency(fig: ExportableGoalFigure | null | undefined): string | null {
  const cur = fig?.currency;
  return typeof cur === 'string' && ISO_CURRENCY.test(cur) ? cur : null;
}

/** @description Format signed integer cents as an exact decimal string without floating-point arithmetic. */
export function formatExactCents(cents: unknown): string {
  if (typeof cents !== 'number' || !Number.isSafeInteger(cents)) return '';
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

/** @description Filter goals by state (all/open/closed), kind (all/save-up/pay-down/allowance), and case-insensitive name search. */
export function filterGoalsProgress<T extends ExportableGoal>(goals: readonly T[], filter: GoalFilterOptions = {}): T[] {
  const state = filter.state || 'all';
  const kind = filter.kind || 'all';
  const needle = String(filter.q || '').trim().toLowerCase();
  return goals.filter((g) => (state === 'all' || g.state === state)
    && (kind === 'all' || g.kind === kind)
    && (!needle || String(g.name || '').toLowerCase().includes(needle)));
}

/** @description Summarize goal progress as dated Figures in exact integer cents, withholding cross-currency or unknown-currency totals. */
export function summarizeGoalsProgress(goals: readonly ExportableGoal[], asOf: string = new Date().toISOString().slice(0, 10)): GoalProgressSummary {
  const openCount = goals.filter((g) => g.state === 'open').length;
  const closedCount = goals.filter((g) => g.state === 'closed').length;
  const reachedCount = goals.filter((g) => g.done === true).length;
  const withTarget = goals.filter((g) => figureCents(g.target) !== null);
  const currencies = new Set<string>();
  let missingCurrency = false;
  for (const g of goals) {
    const cur = figureCurrency(g.saved);
    if (!cur) missingCurrency = true;
    else currencies.add(cur);
  }
  const mixedCurrency = currencies.size > 1 || (goals.length > 0 && missingCurrency);
  const singleCurrency = !mixedCurrency && currencies.size === 1 ? [...currencies][0] : null;
  if (!goals.length || !singleCurrency) {
    return {
      totalCount: goals.length, openCount, closedCount, reachedCount, withTargetCount: withTarget.length,
      currency: singleCurrency, mixedCurrency,
      saved: null, target: null, leftToTarget: null,
      monthlyPlanned: null, setAsideThisMonth: null, overallPercent: null,
    };
  }
  const savedTotal = goals.reduce((s, g) => s + (figureCents(g.saved) || 0), 0);
  const monthTotal = goals.reduce((s, g) => s + (figureCents(g.setAsideThisMonth) || 0), 0);
  const targetTotal = withTarget.length ? withTarget.reduce((s, g) => s + (figureCents(g.target) || 0), 0) : null;
  const leftTotal = withTarget.length ? withTarget.reduce((s, g) => s + (figureCents(g.leftToTarget) || 0), 0) : null;
  const withMonthly = goals.filter((g) => figureCents(g.monthly) !== null);
  const monthlyTotal = withMonthly.length ? withMonthly.reduce((s, g) => s + (figureCents(g.monthly) || 0), 0) : null;
  const savedOnTargeted = withTarget.reduce((s, g) => s + (figureCents(g.saved) || 0), 0);
  const overallPercent = targetTotal && targetTotal > 0 ? Math.min(100, Math.max(0, Math.floor((savedOnTargeted / targetTotal) * 100))) : null;
  return {
    totalCount: goals.length, openCount, closedCount, reachedCount, withTargetCount: withTarget.length,
    currency: singleCurrency, mixedCurrency: false,
    saved: summaryFigure(savedTotal, singleCurrency, asOf, 'Set aside in Finance', 'derived'),
    target: targetTotal === null ? null : summaryFigure(targetTotal, singleCurrency, asOf, 'Planned in Finance', 'planned'),
    leftToTarget: leftTotal === null ? null : summaryFigure(leftTotal, singleCurrency, asOf, 'Planned in Finance', 'planned'),
    monthlyPlanned: monthlyTotal === null ? null : summaryFigure(monthlyTotal, singleCurrency, asOf, 'Planned in Finance', 'planned'),
    setAsideThisMonth: summaryFigure(monthTotal, singleCurrency, asOf, 'Set aside in Finance', 'derived'),
    overallPercent,
  };
}

/** @description Serialize goal progress rows to RFC 4180 CRLF CSV with formula neutralization and strict currency honesty. */
export function goalsToCsv(goals: readonly ExportableGoal[]): string {
  const header = 'name,kind,state,currency,saved,target,left_to_target,percent,monthly_plan,set_aside_this_month,target_date,reached,move_count';
  const rows = goals.map((g) => {
    const cur = figureCurrency(g.saved) || '';
    return [
      csvTextCell(g.name || ''),
      csvTextCell(g.kind || ''),
      csvTextCell(g.state || ''),
      csvTextCell(cur),
      formatExactCents(figureCents(g.saved)),
      formatExactCents(figureCents(g.target)),
      formatExactCents(figureCents(g.leftToTarget)),
      typeof g.percent === 'number' && Number.isFinite(g.percent) ? String(g.percent) : '',
      formatExactCents(figureCents(g.monthly)),
      formatExactCents(figureCents(g.setAsideThisMonth)),
      csvTextCell(g.targetDate || ''),
      g.done ? 'yes' : 'no',
      String(Array.isArray(g.moves) ? g.moves.length : 0),
    ].join(',');
  });
  return [header, ...rows].join('\r\n') + '\r\n';
}

/** @description Build a credential-free JSON snapshot of the caller's filtered goals and progress summary. */
export function goalsSnapshotJson(
  bookId: string,
  asOf: string,
  filters: { state: string; kind: string; q: string | null },
  goals: readonly ExportableGoal[],
  summary: GoalProgressSummary,
  note: string,
): Record<string, unknown> {
  return {
    schemaVersion: 'finance.goals.v1',
    book: bookId,
    asOf,
    filters,
    summary,
    goals: goals.map((g) => ({
      goalId: g.goalId || '',
      name: g.name || '',
      kind: g.kind || '',
      state: g.state || '',
      currency: figureCurrency(g.saved),
      saved: g.saved || null,
      target: g.target || null,
      leftToTarget: g.leftToTarget || null,
      monthly: g.monthly || null,
      setAsideThisMonth: g.setAsideThisMonth || null,
      percent: typeof g.percent === 'number' ? g.percent : null,
      targetDate: g.targetDate || null,
      reached: Boolean(g.done),
      moveCount: Array.isArray(g.moves) ? g.moves.length : 0,
    })),
    note,
  };
}
