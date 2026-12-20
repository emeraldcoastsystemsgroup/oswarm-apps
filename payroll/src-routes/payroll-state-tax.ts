/**
 * State income-tax withholding — pluggable per state, honest about coverage.
 *
 * THE DESIGN RULE: a state we ship a WRONG table for is worse than a state we
 * openly do not support. So there are exactly four outcomes, and the caller can
 * always tell which one it got — and is WARNED when it is the weak one:
 *
 *   kind 'none'     — no wage income tax. Withholding is a KNOWN zero.
 *   kind 'flat'     — a verified statutory rate (with its deduction/allowances).
 *   kind 'brackets' — a verified progressive schedule.
 *   (no rule)       — no verified table. We fall back to the flat rate the
 *                     operator entered AND emit a warning. If that rate is zero
 *                     the warning is louder still, because silently withholding
 *                     nothing for a state that taxes wages is the single most
 *                     dangerous thing this module could do.
 *
 * Adding a state = one verified entry in payroll-state-tax-tables-{a,b}.ts with
 * its citation. A state we researched and deliberately did NOT ship goes in
 * KNOWN_UNSUPPORTED with the reason, so the decision is not silently re-litigated.
 *
 * SCOPE, stated plainly: this models the ordinary state WITHHOLDING computation
 * for a resident employee. It does NOT model local/city taxes (Indiana counties,
 * Ohio municipalities, PA Act 32 EIT/LST, NYC/Yonkers, Maryland county piggyback,
 * Michigan cities), state disability/paid-leave contributions (CA SDI, NY DBL/PFL,
 * NJ TDI/FLI, WA PFML/Cares, MA/CT/OR/CO PFML), reciprocity between states,
 * multi-state allocation, or state supplemental rates. Those are declared
 * unsupported rather than approximated.
 *
 *
 * @module payroll-state-tax
 */

import {
  FEDERAL_BRACKETS,
  MEDICARE_RATE,
  SS_RATE,
  STANDARD_DEDUCTION_CENTS,
  type FilingStatus,
  type W4LikeProfile,
} from './payroll-tax-tables';
import {
  STATE_NAMES,
  STATE_RULES_A,
  type PhasedDeduction,
  type StateBracket,
  type StateTaxRule,
  type UnsupportedReason,
} from './payroll-state-tax-tables-a';
import { KNOWN_UNSUPPORTED, STATE_RULES_B } from './payroll-state-tax-tables-b';
import { computeCustomStateAnnualTax, STATE_RULES_C } from './payroll-state-tax-tables-c';

/** Optional federal/FICA withholding context passed from computeTaxes for states that subtract FIT or FICA (AL, MA, OR). */
export interface StateWithholdingContext {
  fedWithholdingPeriodCents?: number;
  ficaPeriodCents?: number;
}

/** What the engine carries per employee for state withholding. */
export interface StateTaxProfile {
  /** Two-letter state code, upper case. Empty string when unset. */
  code: string;
  /** Operator-entered flat rate, used when we have no verified table. */
  manualRatePct: number;
  /** State withholding-certificate allowances (e.g. Illinois IL-W-4). */
  allowances: number;
}

/** The outcome of a state computation, including how much to trust it. */
export interface StateWithholdingResult {
  cents: number;
  supported: boolean;
  warnings: string[];
}

/** Catalog entry describing one verified state withholding rule. */
export interface StateCatalogEntry {
  code: string;
  name: string;
  kind: 'none' | 'flat' | 'brackets';
  ratePct: number | null;
  standardDeductionCents: Record<FilingStatus, number> | null;
  marriedSpouseWorksDeductionCents: number | null;
  allowanceValueCents: number;
  allowanceCreditCents: number;
  roundToDollar: boolean;
  note: string;
  source: string;
}

const STATE_RULES: Record<string, StateTaxRule> = { ...STATE_RULES_A, ...STATE_RULES_B, ...STATE_RULES_C };

/** Default annual 2026 federal withholding when standalone callers omit fedWithholdingPeriodCents (used by AL/OR). */
function defaultAnnualFedCents(annualGrossCents: number, w4: W4LikeProfile): number {
  const status: FilingStatus = w4.filingStatus;
  const std = w4.step2 ? STANDARD_DEDUCTION_CENTS[status] / 2 : STANDARD_DEDUCTION_CENTS[status];
  const taxable = Math.max(0, annualGrossCents - std);
  const brackets = FEDERAL_BRACKETS[status] || FEDERAL_BRACKETS.single;
  const divisor = w4.step2 ? 2 : 1;
  let tax = 0, prev = 0;
  for (const b of brackets) {
    const top = b.upToCents === Infinity ? Infinity : b.upToCents / divisor;
    if (taxable <= top) { tax += Math.max(0, taxable - prev) * b.rate; break; }
    tax += (top - prev) * b.rate;
    prev = top;
  }
  return tax;
}

/** Round to whole cents, half-up. */
function cents(v: number): number {
  return Math.round(v);
}

/** Non-negative finite coercion. */
function safe(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

/** Progressive tax over annual taxable income against a state schedule. */
function stateBracketTax(annualCents: number, brackets: StateBracket[], rule?: StateTaxRule): number {
  if (!(annualCents > 0)) return 0;
  let lookup = annualCents;
  if (rule?.midrangeLookupBelowCents && lookup < rule.midrangeLookupBelowCents) {
    lookup = Math.floor(lookup / 10_000) * 10_000 + 5_000;
  }
  const rec = rule?.recaptureBand;
  if (rec && lookup >= rec.startCents && lookup <= rec.endCents) {
    const band = Math.floor((lookup - rec.startCents) / rec.stepCents);
    return Math.max(0, lookup * rec.rate - (rec.baseMinusCents - band * rec.stepMinusCents));
  }
  let tax = 0;
  let prevTop = 0;
  for (const b of brackets) {
    if (lookup <= b.upToCents) {
      if (b.minusAdjustmentCents !== undefined) return Math.max(0, lookup * b.rate - b.minusAdjustmentCents);
      if (b.baseTaxCents !== undefined) return b.baseTaxCents + Math.max(0, lookup - prevTop) * b.rate;
      const slice = lookup - prevTop;
      if (slice > 0) tax += slice * b.rate;
      break;
    }
    const slice = b.upToCents - prevTop;
    if (slice > 0) tax += slice * b.rate;
    prevTop = b.upToCents;
  }
  return tax;
}

/** Resolve the active bracket schedule for a progressive state rule. */
function resolveBrackets(rule: StateTaxRule, w4: W4LikeProfile): StateBracket[] {
  if (w4.filingStatus === 'married' && w4.step2 === true && rule.marriedSpouseWorksBrackets) {
    return rule.marriedSpouseWorksBrackets;
  }
  if (rule.bracketsByStatus) {
    const status: FilingStatus = (w4.filingStatus === 'married' && w4.step2 === true && rule.marriedSpouseWorksUsesSingleBrackets)
      ? 'single' : w4.filingStatus;
    return rule.bracketsByStatus[status] || rule.bracketsByStatus.single;
  }
  return rule.brackets || [];
}

/** Resolve top-income flat-rate recapture override (e.g. NY Method III), or null. */
function topFlatTax(rule: StateTaxRule, w4: W4LikeProfile, annualNetCents: number): number | null {
  if (!rule.topFlatRateByStatus || !(annualNetCents > 0)) return null;
  const status: FilingStatus = (w4.filingStatus === 'married' && w4.step2 === true && rule.marriedSpouseWorksUsesSingleBrackets)
    ? 'single' : w4.filingStatus;
  const tiers = rule.topFlatRateByStatus[status] || rule.topFlatRateByStatus.single;
  let rate: number | null = null;
  for (const tier of tiers) if (annualNetCents >= tier.minCents) rate = tier.rate;
  return rate === null ? null : annualNetCents * rate;
}

/** Check annual gross low-income exemption ceiling (e.g. CA Table 1). */
function isLowIncomeExempt(rule: StateTaxRule, profile: StateTaxProfile, w4: W4LikeProfile, annualGrossCents: number): boolean {
  const lim = rule.lowIncomeExemptionCents;
  if (!lim) return false;
  const spouseWorks = w4.filingStatus === 'married' && w4.step2 === true;
  const singleForAllow = lim.marriedSingleAllowanceUsesSingle && w4.filingStatus === 'married' && safe(profile?.allowances) <= 1;
  const status: FilingStatus = (spouseWorks || singleForAllow) ? 'single' : w4.filingStatus;
  return annualGrossCents <= lim[status];
}

/** Linear phase-out standard deduction: full base up to start, zero at/above end. */
function phasedDeductionCents(p: PhasedDeduction, annualGrossCents: number): number {
  if (annualGrossCents <= p.startCents) return p.baseCents;
  if (annualGrossCents >= p.endCents) return 0;
  return Math.round(p.baseCents * ((p.endCents - annualGrossCents) / (p.endCents - p.startCents)));
}

/** Linear phase-out annual tax credit (e.g. Utah Pub 14 base allowance minus 1.3% over threshold). */
function phasedCreditCents(rule: StateTaxRule, w4: W4LikeProfile, annualGrossCents: number): number {
  if (!rule.phasedCreditByStatus) return 0;
  const spouseWorks = w4.filingStatus === 'married' && w4.step2 === true;
  const status: FilingStatus = (spouseWorks && rule.marriedSpouseWorksUsesSingleBrackets) ? 'single' : w4.filingStatus;
  const c = rule.phasedCreditByStatus[status] || rule.phasedCreditByStatus.single;
  return Math.max(0, c.baseCents - Math.max(0, annualGrossCents - c.thresholdCents) * c.phaseoutRate);
}

/** The annual deduction + allowance shelter for a filer under a rule. */
function shelterCents(
  rule: StateTaxRule,
  profile: StateTaxProfile,
  w4: W4LikeProfile,
  annualGrossCents: number,
  annualFicaCents: number,
): number {
  const spouseWorks = w4.filingStatus === 'married' && w4.step2 === true;
  const allowances = safe(profile?.allowances);
  let deduction = 0;
  if (rule.standardDeductionCents) {
    const singleForAllow = rule.marriedSingleAllowanceUsesSingleStdDed && w4.filingStatus === 'married' && allowances <= 1;
    deduction = (spouseWorks && rule.marriedSpouseWorksDeductionCents !== undefined)
      ? rule.marriedSpouseWorksDeductionCents
      : singleForAllow ? safe(rule.standardDeductionCents.single) : safe(rule.standardDeductionCents[w4.filingStatus]);
  }
  if (rule.phasedDeductionByStatus) {
    const status: FilingStatus = (spouseWorks && rule.marriedSpouseWorksUsesSingleBrackets) ? 'single' : w4.filingStatus;
    const sched = rule.phasedDeductionByStatus[status] || rule.phasedDeductionByStatus.single;
    deduction += phasedDeductionCents(sched, annualGrossCents);
  }
  if (rule.pctStandardDeduction && (!rule.pctStandardDeduction.requiresAllowance || allowances >= 1)) {
    deduction += Math.min(rule.pctStandardDeduction.maxCents, annualGrossCents * rule.pctStandardDeduction.rate);
  }
  if (rule.ficaDeductionCapCents) {
    deduction += Math.min(rule.ficaDeductionCapCents, Math.max(0, annualFicaCents));
  }
  const allowAllowed = rule.allowanceCutoffAnnualCents === undefined || annualGrossCents <= rule.allowanceCutoffAnnualCents;
  const allowBase = allowAllowed && allowances >= 1 ? safe(rule.allowanceBaseWhenClaimedCents) : 0;
  return deduction + allowBase + (allowAllowed ? safe(rule.allowanceValueCents) * allowances : 0);
}

/**
 * @description Report whether a state's withholding comes from a verified table,
 * and how — so a surface tells the operator the truth instead of implying
 * coverage that does not exist.
 * @param code - Two-letter state code (case-insensitive).
 * @returns supported flag, rule kind, and a human-readable note.
 */
export function stateSupport(code: string): { supported: boolean; kind: string; note: string; source: string } {
  const key = String(code || '').toUpperCase();
  const rule = STATE_RULES[key];
  if (rule) return { supported: true, kind: rule.kind, note: rule.note, source: rule.source };
  const known = KNOWN_UNSUPPORTED.find((u) => u.code === key);
  return {
    supported: false,
    kind: 'manual',
    note: known
      ? `Not supported by design: ${known.reason}`
      : 'No verified withholding table for this state — the flat rate entered on the employee is used. Verify it against the state’s withholding publication.',
    source: known ? known.source : 'No verified state withholding publication loaded for this state.',
  };
}

/**
 * @description State income-tax withholding for one pay period, plus whether the
 * result came from a verified table.
 * @param profile - The employee's state code, fallback rate, and allowances.
 * @param taxablePeriodCents - This period's state-taxable wages.
 * @param w4 - Filing status + step2 (states use it for spouse-works deductions).
 * @param periodsPerYear - Pay periods per year.
 * @returns Withholding in cents, a supported flag, and any warnings to surface.
 */
export function stateWithholding(
  profile: StateTaxProfile,
  taxablePeriodCents: number,
  w4: W4LikeProfile,
  periodsPerYear: number,
  taxCtx?: StateWithholdingContext,
): StateWithholdingResult {
  const taxable = safe(taxablePeriodCents);
  const periods = safe(periodsPerYear, 26) || 26;
  const code = String(profile?.code || '').toUpperCase();
  const rule = STATE_RULES[code];

  if (!rule) {
    const rate = Math.min(100, safe(profile?.manualRatePct));
    const warnings = [];
    if (!code) {
      warnings.push('No work state is set on this employee — no state income tax was withheld.');
    } else if (rate === 0) {
      warnings.push(`State ${code} has no verified withholding table AND no manual rate was entered — ZERO state income tax was withheld. If ${code} taxes wages, this check is wrong.`);
    } else {
      warnings.push(`State ${code} has no verified withholding table; the operator-entered rate of ${rate}% was used. Verify it against the state’s withholding publication.`);
    }
    return { cents: cents((taxable * rate) / 100), supported: false, warnings };
  }

  const ruleWarnings = rule.localTaxWarning ? [rule.localTaxWarning] : [];
  if (rule.kind === 'none') return { cents: 0, supported: true, warnings: ruleWarnings };

  const annualGross = taxable * periods;
  const allowances = safe(profile?.allowances);
  if (isLowIncomeExempt(rule, profile, w4, annualGross)) return { cents: 0, supported: true, warnings: ruleWarnings };
  if (rule.lowIncomeWithAllowancesCents && allowances >= 1 && annualGross < rule.lowIncomeWithAllowancesCents) {
    return { cents: 0, supported: true, warnings: ruleWarnings };
  }
  const annualFed = taxCtx?.fedWithholdingPeriodCents !== undefined
    ? safe(taxCtx.fedWithholdingPeriodCents) * periods : defaultAnnualFedCents(annualGross, w4);
  const customAnnual = computeCustomStateAnnualTax(code, annualGross, annualFed, allowances, w4);
  if (customAnnual !== null) {
    const perPeriod = customAnnual / periods;
    return { cents: rule.roundToDollar ? cents(perPeriod / 100) * 100 : cents(perPeriod), supported: true, warnings: ruleWarnings };
  }
  const annualFica = taxCtx?.ficaPeriodCents !== undefined
    ? safe(taxCtx.ficaPeriodCents) * periods : annualGross * (SS_RATE + MEDICARE_RATE);
  const annual = Math.max(0, annualGross - shelterCents(rule, profile, w4, annualGross, annualFica));
  const topOverride = topFlatTax(rule, w4, annual);
  const rawAnnualTax = topOverride !== null
    ? topOverride
    : rule.kind === 'flat'
      ? annual * (safe(rule.ratePct) / 100)
      : stateBracketTax(annual, resolveBrackets(rule, w4), rule);
  const grossAnnualTax = rule.roundAnnualGrossTaxToDollar ? cents(rawAnnualTax / 100) * 100 : rawAnnualTax;
  const hohCredit = w4.filingStatus === 'hoh' ? safe(rule.hohAnnualCreditCents) : 0;
  const credits = safe(rule.allowanceCreditCents) * allowances + phasedCreditCents(rule, w4, annualGross) + hohCredit;
  const perPeriod = Math.max(0, grossAnnualTax - credits) / periods;
  return {
    cents: rule.roundToDollar ? cents(perPeriod / 100) * 100 : cents(perPeriod),
    supported: true,
    warnings: ruleWarnings,
  };
}

/** The states this build computes without an operator-supplied rate. */
export function supportedStates(): string[] {
  return Object.keys(STATE_RULES).sort();
}

/** Full verified state catalog with primary-source citations, sorted by state code. */
export function stateCatalog(): StateCatalogEntry[] {
  return supportedStates().map((code) => {
    const rule = STATE_RULES[code];
    return {
      code,
      name: STATE_NAMES[code] || code,
      kind: rule.kind,
      ratePct: rule.kind === 'flat' ? safe(rule.ratePct) : rule.kind === 'none' ? 0 : null,
      standardDeductionCents: rule.standardDeductionCents ? { ...rule.standardDeductionCents } : null,
      marriedSpouseWorksDeductionCents: rule.marriedSpouseWorksDeductionCents ?? null,
      allowanceValueCents: safe(rule.allowanceValueCents),
      allowanceCreditCents: safe(rule.allowanceCreditCents),
      roundToDollar: rule.roundToDollar === true,
      note: rule.note,
      source: rule.source,
    };
  });
}

/** States researched and deliberately not shipped, with reasons. */
export function unsupportedStates(): UnsupportedReason[] {
  return KNOWN_UNSUPPORTED.slice();
}
