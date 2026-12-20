/**
 * Overpayment repayment across tax years (backlog item 6).
 *
 * A wage repayment is NOT a void. Under the constructive-receipt doctrine, the
 * tax year of the repayment relative to the tax year of the overpayment dictates
 * which W-2 boxes move and what amount the employee repays:
 *
 *   1. SAME-YEAR REPAYMENT (originalTaxYear === repaymentTaxYear):
 *      IRS Publication 15 (Circular E, 2026), Section 13 ("Repayment of current
 *      year wages"): the employee repays the NET overpayment (gross minus FIT,
 *      Social Security, Medicare, and Additional Medicare withheld). Current-year
 *      Form W-2 Boxes 1, 2, 3, 4, 5, and 6 are all reduced accordingly; no Form
 *      W-2c is required.
 *
 *   2. PRIOR-YEAR REPAYMENT (originalTaxYear < repaymentTaxYear):
 *      IRS Publication 15 (Circular E, 2026), Section 13 ("Repayment of prior
 *      year wages"); General Instructions for Forms W-2 and W-3 ("Repayments");
 *      Form W-2c Instructions; 26 CFR 31.6413(a)-1; IRC § 1341:
 *      - Box 1 (wages, tips, other compensation) and Box 2 (Federal income tax
 *        withheld) MUST NOT BE ADJUSTED (delta = 0). The employee had
 *        constructive receipt in the original year and claims a deduction or
 *        IRC § 1341 claim-of-right credit (for repayments > $3,000) on their
 *        own return using the employer's repayment receipt.
 *      - Only Boxes 3, 4, 5, and 6 (Social Security wages/tax and regular
 *        Medicare wages/tax) move, via Form W-2c for the original tax year.
 *      - Additional Medicare tax (0.9% over $200,000) withheld in a prior year
 *        cannot be refunded or adjusted by the employer on Form W-2c; the
 *        employee claims it on Form 8959 / Form 1040 (Pub 15 § 13).
 *      - To refund or credit the employee's overcollected FICA share, the
 *        employer must obtain a written employee statement under 26 CFR
 *        31.6413(a)-1 that the employee has not claimed and will not claim a
 *        refund or credit of the overcollected FICA tax.
 *
 *
 * @module payroll-repayments
 */

import { MEDICARE_RATE, SS_RATE } from './payroll-tax-tables';

export type RepaymentKind = 'same_year' | 'prior_year';

/** IRC § 1341 claim-of-right credit threshold: strictly greater than $3,000.00. */
export const CLAIM_OF_RIGHT_THRESHOLD_CENTS = 300_000;

export interface RepaymentInput {
  employeeId: string;
  originalTaxYear: number;
  repaymentDate: string;
  grossRepaidCents: number;
  fitWithheldCents?: number;
  ssWagesCents?: number;
  ssTaxCents?: number;
  medicareWagesCents?: number;
  medicareTaxCents?: number;
  addlMedicareTaxCents?: number;
  ficaStatementObtained?: boolean;
  note?: string;
}

export interface RepaymentComputation {
  kind: RepaymentKind;
  originalTaxYear: number;
  repaymentTaxYear: number;
  repaymentDate: string;
  grossRepaidCents: number;
  fitWithheldCents: number;
  ssWagesCents: number;
  ssTaxCents: number;
  medicareWagesCents: number;
  medicareTaxCents: number;
  addlMedicareTaxCents: number;
  ficaStatementObtained: boolean;
  box1DeltaCents: number;
  box2DeltaCents: number;
  box3DeltaCents: number;
  box4DeltaCents: number;
  box5DeltaCents: number;
  box6DeltaCents: number;
  employeeRepaysCents: number;
  requiresW2c: boolean;
  claimOfRightEligible: boolean;
  citation: string;
  warnings: string[];
  note: string;
}

export interface W2Boxes {
  box1: number;
  box2: number;
  box3: number;
  box4: number;
  box5: number;
  box6: number;
}

export interface W2cBoxRow {
  box: string;
  label: string;
  previouslyReportedCents: number;
  correctInformationCents: number;
  deltaCents: number;
  unchangedByRule: boolean;
}

const WHOLE_CENTS = (v: unknown, label: string, min = 0): number => {
  const n = Number(v ?? 0);
  if (!Number.isInteger(n) || n < min) throw new Error(`${label} must be a whole number of cents${min > 0 ? ' greater than zero' : ' (0 or more)'}.`);
  return n;
};

/** @description Classify an overpayment repayment as same-year or prior-year; refuse future-year dates. */
export function classifyRepayment(originalTaxYear: number, repaymentDate: string): { kind: RepaymentKind; repaymentTaxYear: number } {
  const orig = Math.trunc(Number(originalTaxYear));
  if (!Number.isInteger(orig) || orig < 2000 || orig > 2099) throw new Error('originalTaxYear must be a four-digit tax year (2000-2099).');
  const date = String(repaymentDate || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('repaymentDate must be a YYYY-MM-DD date.');
  const repaymentTaxYear = Number(date.slice(0, 4));
  if (repaymentTaxYear < orig) {
    throw new Error(`Repayment date ${date} cannot be earlier than the original overpayment tax year ${orig}.`);
  }
  return { kind: repaymentTaxYear === orig ? 'same_year' : 'prior_year', repaymentTaxYear };
}

/**
 * @description Validate and compute exact IRS Pub 15 § 13 / Form W-2c box adjustments and
 * employee repayment amount. Prior-year repayments strictly hold Box 1 and Box 2 at delta 0.
 */
export function computeRepayment(raw: Record<string, unknown>): RepaymentComputation {
  const employeeId = String(raw.employeeId || '').trim();
  if (!employeeId) throw new Error('employeeId is required.');
  const originalTaxYear = Math.trunc(Number(raw.originalTaxYear));
  const repaymentDate = String(raw.repaymentDate || '').trim();
  const { kind, repaymentTaxYear } = classifyRepayment(originalTaxYear, repaymentDate);
  const grossRepaidCents = WHOLE_CENTS(raw.grossRepaidCents, 'grossRepaidCents', 1);
  const fitWithheldCents = WHOLE_CENTS(raw.fitWithheldCents ?? 0, 'fitWithheldCents');
  const ssWagesCents = WHOLE_CENTS(raw.ssWagesCents ?? grossRepaidCents, 'ssWagesCents');
  const ssTaxCents = WHOLE_CENTS(raw.ssTaxCents ?? Math.round(ssWagesCents * SS_RATE), 'ssTaxCents');
  const medicareWagesCents = WHOLE_CENTS(raw.medicareWagesCents ?? grossRepaidCents, 'medicareWagesCents');
  const medicareTaxCents = WHOLE_CENTS(raw.medicareTaxCents ?? Math.round(medicareWagesCents * MEDICARE_RATE), 'medicareTaxCents');
  const addlMedicareTaxCents = WHOLE_CENTS(raw.addlMedicareTaxCents ?? 0, 'addlMedicareTaxCents');
  const ficaStatementObtained = Boolean(raw.ficaStatementObtained);
  const note = String(raw.note || '').trim().slice(0, 300);
  if (ssWagesCents > grossRepaidCents || medicareWagesCents > grossRepaidCents) {
    throw new Error('FICA wage adjustments cannot exceed the gross overpayment repaid.');
  }
  return kind === 'same_year'
    ? sameYearResult({ originalTaxYear, repaymentTaxYear, repaymentDate, grossRepaidCents, fitWithheldCents, ssWagesCents, ssTaxCents, medicareWagesCents, medicareTaxCents, addlMedicareTaxCents, ficaStatementObtained, note })
    : priorYearResult({ originalTaxYear, repaymentTaxYear, repaymentDate, grossRepaidCents, fitWithheldCents, ssWagesCents, ssTaxCents, medicareWagesCents, medicareTaxCents, addlMedicareTaxCents, ficaStatementObtained, note });
}

interface ParsedFields {
  originalTaxYear: number; repaymentTaxYear: number; repaymentDate: string;
  grossRepaidCents: number; fitWithheldCents: number; ssWagesCents: number; ssTaxCents: number;
  medicareWagesCents: number; medicareTaxCents: number; addlMedicareTaxCents: number;
  ficaStatementObtained: boolean; note: string;
}

function sameYearResult(p: ParsedFields): RepaymentComputation {
  const totalWithheld = p.fitWithheldCents + p.ssTaxCents + p.medicareTaxCents + p.addlMedicareTaxCents;
  const employeeRepaysCents = Math.max(0, p.grossRepaidCents - totalWithheld);
  return {
    kind: 'same_year', ...p,
    box1DeltaCents: -p.grossRepaidCents,
    box2DeltaCents: -p.fitWithheldCents,
    box3DeltaCents: -p.ssWagesCents,
    box4DeltaCents: -p.ssTaxCents,
    box5DeltaCents: -p.medicareWagesCents,
    box6DeltaCents: -(p.medicareTaxCents + p.addlMedicareTaxCents),
    employeeRepaysCents,
    requiresW2c: false,
    claimOfRightEligible: false,
    citation: 'IRS Publication 15 (2026), Section 13 (Repayment of current year wages): employee repays net wages; current-year Form W-2 Boxes 1-6 are reduced directly and no Form W-2c is required.',
    warnings: [],
  };
}

function priorYearResult(p: ParsedFields): RepaymentComputation {
  const warnings: string[] = [];
  if (!p.ficaStatementObtained) {
    warnings.push('Written employee FICA non-claim statement (26 CFR 31.6413(a)-1) is not yet on file: collect it before refunding or crediting the employee share of Social Security and Medicare tax.');
  }
  if (p.addlMedicareTaxCents > 0) {
    warnings.push('Prior-year Additional Medicare tax (0.9%) cannot be adjusted or refunded by the employer on Form W-2c (IRS Pub 15, Section 13); the employee claims it directly on Form 8959 / Form 1040.');
  }
  const ficaCredit = p.ficaStatementObtained ? p.ssTaxCents + p.medicareTaxCents : 0;
  const employeeRepaysCents = Math.max(0, p.grossRepaidCents - ficaCredit);
  return {
    kind: 'prior_year', ...p,
    // Constructive receipt: Box 1 and Box 2 NEVER move on a prior-year repayment.
    box1DeltaCents: 0,
    box2DeltaCents: 0,
    box3DeltaCents: -p.ssWagesCents,
    box4DeltaCents: -p.ssTaxCents,
    box5DeltaCents: -p.medicareWagesCents,
    box6DeltaCents: -p.medicareTaxCents,
    employeeRepaysCents,
    requiresW2c: true,
    claimOfRightEligible: p.grossRepaidCents > CLAIM_OF_RIGHT_THRESHOLD_CENTS,
    citation: 'IRS Publication 15 (2026), Section 13 (Repayment of prior year wages); General Instructions for Forms W-2 and W-3 (Repayments); Form W-2c Instructions; IRC § 1341: Box 1 and Box 2 are NOT adjusted (constructive receipt); file Form W-2c for the prior tax year adjusting Boxes 3-6 only and issue a repayment receipt.',
    warnings,
  };
}

/**
 * @description Build a Form W-2c correction worksheet and employee repayment receipt for one
 * recorded repayment against the employee's previously reported boxes for `originalTaxYear`.
 */
export function buildW2cWorksheet(
  employeeName: string, companyName: string, prev: W2Boxes, rep: RepaymentComputation,
) {
  const clamp = (base: number, delta: number) => Math.max(0, base + delta);
  const prior = rep.kind === 'prior_year';
  const rows: W2cBoxRow[] = [
    { box: '1', label: 'Wages, tips, other compensation', previouslyReportedCents: prev.box1, correctInformationCents: clamp(prev.box1, rep.box1DeltaCents), deltaCents: rep.box1DeltaCents, unchangedByRule: prior },
    { box: '2', label: 'Federal income tax withheld', previouslyReportedCents: prev.box2, correctInformationCents: clamp(prev.box2, rep.box2DeltaCents), deltaCents: rep.box2DeltaCents, unchangedByRule: prior },
    { box: '3', label: 'Social Security wages', previouslyReportedCents: prev.box3, correctInformationCents: clamp(prev.box3, rep.box3DeltaCents), deltaCents: rep.box3DeltaCents, unchangedByRule: false },
    { box: '4', label: 'Social Security tax withheld', previouslyReportedCents: prev.box4, correctInformationCents: clamp(prev.box4, rep.box4DeltaCents), deltaCents: rep.box4DeltaCents, unchangedByRule: false },
    { box: '5', label: 'Medicare wages and tips', previouslyReportedCents: prev.box5, correctInformationCents: clamp(prev.box5, rep.box5DeltaCents), deltaCents: rep.box5DeltaCents, unchangedByRule: false },
    { box: '6', label: 'Medicare tax withheld', previouslyReportedCents: prev.box6, correctInformationCents: clamp(prev.box6, rep.box6DeltaCents), deltaCents: rep.box6DeltaCents, unchangedByRule: false },
  ];
  const receipt = prior
    ? `${companyName} acknowledges receipt of $${(rep.grossRepaidCents / 100).toFixed(2)} gross prior-year wage repayment from ${employeeName} on ${rep.repaymentDate} for tax year ${rep.originalTaxYear}. Per IRS Publication 15 Section 13, Form W-2 Box 1 and Box 2 for ${rep.originalTaxYear} are not adjusted; Form W-2c adjusts Boxes 3-6 only.${rep.claimOfRightEligible ? ' Because the gross repayment exceeds $3,000, the employee may evaluate an IRC § 1341 claim-of-right credit or deduction on their current-year Form 1040.' : ' Keep this receipt for your personal income tax records.'}`
    : `${companyName} acknowledges same-year net wage repayment of $${(rep.employeeRepaysCents / 100).toFixed(2)} (gross $${(rep.grossRepaidCents / 100).toFixed(2)}) from ${employeeName} on ${rep.repaymentDate} for tax year ${rep.originalTaxYear}. Current-year Form W-2 Boxes 1-6 reflect this adjustment directly; no Form W-2c is required.`;
  return {
    form: prior ? `Form W-2c Worksheet (Tax Year ${rep.originalTaxYear})` : `Same-Year W-2 Adjustment Summary (Tax Year ${rep.originalTaxYear})`,
    employeeName, companyName, kind: rep.kind, originalTaxYear: rep.originalTaxYear,
    repaymentDate: rep.repaymentDate, requiresW2c: rep.requiresW2c,
    claimOfRightEligible: rep.claimOfRightEligible, employeeRepaysCents: rep.employeeRepaysCents,
    rows, citation: rep.citation, warnings: rep.warnings, receipt,
    caveat: 'This is a worksheet, not a filed Form W-2c. Open Swarm computes the correction; you or your filing service file Form W-2c / W-3c with the SSA and Form 941-X with the IRS.',
  };
}
