
import {
  allocateGarnishments,
  isGarnishmentCode,
  levyExemptCents,
  orderGarnishments,
  type GarnishmentCode,
  type GarnishmentContext,
  type GarnishmentOrder,
} from './payroll-garnish';

export interface GarnishmentWaterfallOrder extends GarnishmentOrder {
  payee?: string;
  caseNumber?: string;
}

export interface GarnishmentWaterfallStep {
  step: number;
  electionId: string;
  code: GarnishmentCode;
  label: string;
  payee: string;
  caseNumber: string;
  priorityRule: string;
  statutoryCapRule: string;
  ceilingBeforeCents: number;
  ceilingAfterPriorCents: number;
  requestedCents: number;
  appliedCents: number;
  shortfallCents: number;
  cumulativeWithheldCents: number;
  cashRemainingCents: number;
  capped: boolean;
  reason: string;
}

export interface GarnishmentWaterfallSummary {
  payDate: string;
  periodsPerYear: number;
  disposableEarningsCents: number;
  disposablePayCents: number;
  healthPremiumCents: number;
  cashAvailableCents: number;
  voluntaryPostTaxCents: number;
  protectedFloorCents: number;
  ordinary25CapCents: number;
  levyExemptCents: number | null;
  orderCount: number;
  totalRequestedCents: number;
  totalWithheldCents: number;
  totalShortfallCents: number;
  readyToApprove: boolean;
  steps: GarnishmentWaterfallStep[];
  warnings: string[];
  refusals: string[];
}

export interface StubGarnishmentItem {
  deductionId: string;
  electionId: string;
  code: GarnishmentCode;
  label: string;
  payee: string;
  caseNumber: string;
  priorityRank: number | null;
  requestedCents: number;
  appliedCents: number;
  arrearsAddedCents: number;
  capped: boolean;
}

const GARN_LABELS: Record<GarnishmentCode, string> = {
  GARN_SUPPORT: 'Child / spousal support',
  GARN_LEVY: 'Federal tax levy (IRS Form 668-W)',
  GARN_STUDENT: 'Federal agency wage garnishment',
  GARN_CREDITOR: 'Creditor garnishment',
};

function floorCents(ctx: GarnishmentContext): number {
  return Math.round((ctx.federalMinWageCents * 30 * 52) / ctx.periodsPerYear);
}

function ordinaryCapCents(ctx: GarnishmentContext): number {
  const d = Math.max(0, ctx.disposableCents);
  const rawFloor = (ctx.federalMinWageCents * 30 * 52) / ctx.periodsPerYear;
  return Math.max(0, Math.floor(Math.min(d * 0.25, d - rawFloor)));
}

function describePriority(o: GarnishmentOrder, all: GarnishmentOrder[]): string {
  const levies = all.filter((x) => x.code === 'GARN_LEVY');
  if (o.code === 'GARN_SUPPORT') {
    if (levies.length && o.enteredOn) {
      const beforeAll = levies.every((l) => l.servedOn && o.enteredOn! < l.servedOn);
      return beforeAll
        ? 'Pre-levy support exempt from levy (26 U.S.C. § 6334(a)(8); 42 U.S.C. § 666(b)(7))'
        : 'Support entered on/after levy follows levy (26 U.S.C. § 6334(a)(8))';
    }
    return 'Support priority over other legal process (42 U.S.C. § 666(b)(7))';
  }
  if (o.code === 'GARN_LEVY') {
    return o.priorityRank
      ? `Federal tax levy — rank #${o.priorityRank} among non-support orders (26 U.S.C. § 6334(a)(8))`
      : 'Federal tax levy (26 U.S.C. § 6334(a)(8))';
  }
  if (o.code === 'GARN_STUDENT') {
    return o.priorityRank
      ? `Federal agency AWG — rank #${o.priorityRank} (31 CFR § 285.11(i)(3)(i))`
      : 'Federal agency AWG behind support (31 CFR § 285.11(i)(3)(i))';
  }
  return o.priorityRank
    ? `Creditor writ — rank #${o.priorityRank} (29 CFR § 870.1(a))`
    : 'Creditor writ behind support (15 U.S.C. § 1673(a))';
}

function describeCap(
  o: GarnishmentOrder,
  ctx: GarnishmentContext,
  withheldBefore: number,
): { rule: string; before: number; after: number } {
  const d = Math.max(0, ctx.disposableCents);
  const rawFloor = (ctx.federalMinWageCents * 30 * 52) / ctx.periodsPerYear;
  if (o.code === 'GARN_SUPPORT') {
    const pct = Math.min(65, o.supportCcpaPct || 0);
    const before = Math.floor((d * pct) / 100);
    return {
      rule: `${pct}% CCPA support cap (15 U.S.C. § 1673(b)(2); 29 CFR § 870.11)`,
      before,
      after: Math.max(0, before - withheldBefore),
    };
  }
  if (o.code === 'GARN_CREDITOR') {
    const before = ordinaryCapCents(ctx);
    return {
      rule: 'Lesser of 25% disposable or excess over 30× min wage (15 U.S.C. § 1673(a))',
      before,
      after: Math.max(0, before - withheldBefore),
    };
  }
  if (o.code === 'GARN_STUDENT') {
    const pay = Math.max(0, d - ctx.healthPremiumCents);
    const base15 = Math.max(0, Math.min(Math.floor(pay * 0.15), Math.floor(pay - rawFloor)));
    const after = withheldBefore > 0 ? Math.max(0, Math.min(base15, Math.floor(pay * 0.25) - withheldBefore)) : base15;
    return {
      rule: '15% disposable pay (after health), 30× min wage, 25% cumulative (31 CFR § 285.11(i))',
      before: base15,
      after,
    };
  }
  const exempt = levyExemptCents(o.levy!, ctx.periodsPerYear, o.servedOn || '');
  const takeHomeBefore = Math.max(0, ctx.cashCents - ctx.voluntaryPostTaxCents);
  return {
    rule: `Take-home pay above IRS Pub 1494 exempt amount (26 U.S.C. § 6334(d))`,
    before: Math.max(0, takeHomeBefore - exempt),
    after: Math.max(0, takeHomeBefore - withheldBefore - exempt),
  };
}

function firstLevyExempt(orders: GarnishmentOrder[], ctx: GarnishmentContext): number | null {
  const levy = orders.find((o) => o.code === 'GARN_LEVY' && o.levy && o.servedOn);
  if (!levy || !levy.levy) return null;
  try { return levyExemptCents(levy.levy, ctx.periodsPerYear, levy.servedOn || ''); }
  catch { return null; }
}

/**
 * @description Explain the exact statutory priority waterfall, cumulative federal ceilings,
 * per-order withheld/shortfall amounts, and any 409 approval refusals for an employee's orders.
 */
export function explainGarnishmentWaterfall(
  orders: GarnishmentWaterfallOrder[],
  ctx: GarnishmentContext,
): GarnishmentWaterfallSummary {
  const d = Math.max(0, Math.round(ctx.disposableCents));
  const health = Math.max(0, Math.round(ctx.healthPremiumCents));
  const cash = Math.max(0, Math.round(ctx.cashCents));
  const voluntary = Math.max(0, Math.round(ctx.voluntaryPostTaxCents));
  const alloc = allocateGarnishments(orders, ctx);
  const { ordered } = orderGarnishments(orders);
  const byElection = new Map<string, GarnishmentWaterfallOrder>();
  orders.forEach((o, i) => byElection.set(o.electionId || `idx-${i}`, o));
  let cumWithheld = 0;
  let cashLeft = cash;
  const steps: GarnishmentWaterfallStep[] = alloc.applied.map((row, idx) => {
    const src = (ordered[idx] as GarnishmentWaterfallOrder | undefined)
      || byElection.get(row.electionId || `idx-${idx}`)
      || orders[idx];
    const cap = describeCap(src, ctx, cumWithheld);
    cumWithheld += row.appliedCents;
    cashLeft = Math.max(0, cashLeft - row.appliedCents);
    return {
      step: idx + 1,
      electionId: row.electionId || '',
      code: row.code,
      label: row.label,
      payee: String(src?.payee || ''),
      caseNumber: String(src?.caseNumber || ''),
      priorityRule: describePriority(src, orders),
      statutoryCapRule: cap.rule,
      ceilingBeforeCents: cap.before,
      ceilingAfterPriorCents: cap.after,
      requestedCents: row.requestedCents,
      appliedCents: row.appliedCents,
      shortfallCents: row.shortfallCents,
      cumulativeWithheldCents: cumWithheld,
      cashRemainingCents: cashLeft,
      capped: row.shortfallCents > 0,
      reason: row.reason,
    };
  });
  return {
    payDate: ctx.payDate,
    periodsPerYear: ctx.periodsPerYear,
    disposableEarningsCents: d,
    disposablePayCents: Math.max(0, d - health),
    healthPremiumCents: health,
    cashAvailableCents: cash,
    voluntaryPostTaxCents: voluntary,
    protectedFloorCents: floorCents(ctx),
    ordinary25CapCents: ordinaryCapCents(ctx),
    levyExemptCents: firstLevyExempt(orders, ctx),
    orderCount: orders.length,
    totalRequestedCents: steps.reduce((s, x) => s + x.requestedCents, 0),
    totalWithheldCents: alloc.totalCents,
    totalShortfallCents: steps.reduce((s, x) => s + x.shortfallCents, 0),
    readyToApprove: alloc.refusals.length === 0,
    steps,
    warnings: alloc.warnings,
    refusals: alloc.refusals,
  };
}

/**
 * @description Format stored `payroll_line_deductions` + `payroll_deduction_elections` rows into
 * secret-free per-order garnishment items for pay stubs, pay run lines, and self-service snapshots.
 */
export function formatStubGarnishments(rows: ReadonlyArray<Record<string, unknown>>): {
  items: StubGarnishmentItem[];
  totalRequestedCents: number;
  totalAppliedCents: number;
  totalArrearsAddedCents: number;
} {
  const items: StubGarnishmentItem[] = [];
  for (const r of rows) {
    const code = String(r.code || '');
    if (!isGarnishmentCode(code)) continue;
    const requested = Math.round(Number(r.requested_cents || 0));
    const applied = Math.round(Number(r.applied_cents || 0));
    const arrears = Math.round(Number(r.arrears_added_cents || 0));
    const rankRaw = r.priority_rank;
    items.push({
      deductionId: String(r.deduction_id || ''),
      electionId: String(r.election_id || ''),
      code,
      label: GARN_LABELS[code],
      payee: String(r.payee || ''),
      caseNumber: String(r.case_number || ''),
      priorityRank: rankRaw === null || rankRaw === undefined || rankRaw === '' ? null : Number(rankRaw),
      requestedCents: requested,
      appliedCents: applied,
      arrearsAddedCents: arrears,
      capped: arrears > 0 || (requested > 0 && Math.abs(applied) < requested),
    });
  }
  return {
    items,
    totalRequestedCents: items.reduce((s, x) => s + x.requestedCents, 0),
    totalAppliedCents: items.reduce((s, x) => s + x.appliedCents, 0),
    totalArrearsAddedCents: items.reduce((s, x) => s + x.arrearsAddedCents, 0),
  };
}
