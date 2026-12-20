/**
 * Payroll Backlog Item 9 — PTO / Sick Leave Accrual Engine & 1099-NEC Contractor Worksheet.
 *
 * Pure deterministic arithmetic (integer hundredths of an hour for leave, integer cents
 * for contractor payments). Zero LLM involvement and zero outbound transmission.
 *
 * Primary-source citations:
 * - Form 1099-NEC $600 reporting threshold: 26 U.S.C. §6041A(a); IRS Instructions for
 *   Forms 1099-MISC and 1099-NEC.
 * - Backup withholding (24%, always reportable in Box 4 regardless of threshold):
 *   26 U.S.C. §3406(a)(1); IRS Instructions for Form 1099-NEC.
 * - Payment card exclusion (reported by PSE on Form 1099-K, excluded from 1099-NEC Box 1):
 *   26 U.S.C. §6050W; Treas. Reg. §1.6041-1(a)(1)(iv).
 *
 *
 * @module payroll-benefits-1099
 */

export const LEAVE_TYPES = ['pto', 'sick', 'vacation'] as const;
export type LeaveType = typeof LEAVE_TYPES[number];

export const ACCRUAL_METHODS = ['per_hour', 'per_period'] as const;
export type AccrualMethod = typeof ACCRUAL_METHODS[number];

export const CONTRACTOR_PAYMENT_METHODS = ['ach', 'check', 'wire', 'card'] as const;
export type ContractorPaymentMethod = typeof CONTRACTOR_PAYMENT_METHODS[number];

/** Statutory Form 1099-NEC Box 1 reporting threshold ($600.00 = 60,000 cents). */
export const NEC_REPORTING_THRESHOLD_CENTS = 60000;
/** Statutory federal backup withholding rate (24%, 26 U.S.C. §3406). */
export const BACKUP_WITHHOLDING_RATE_PCT = 24;

export interface LeavePolicySnapshot {
  policyId: string;
  employeeId: string;
  leaveType: LeaveType;
  accrualMethod: AccrualMethod;
  /** Hours accrued per worked hour * 10,000 (per_hour) OR hours per period * 10,000 (per_period). */
  rateTenThousandths: number;
  /** Maximum hours accrued in a calendar year, in hundredths (0 = uncapped). */
  annualCapHundredths: number;
  /** Maximum carried balance in hundredths (0 = uncapped). */
  carryoverCapHundredths: number;
  balanceHundredths: number;
  ytdAccruedHundredths: number;
  ytdUsedHundredths: number;
}

export interface LeaveAccrualResult {
  rawAccrualHundredths: number;
  accruedHundredths: number;
  usedHundredths: number;
  cappedByAnnualHundredths: number;
  cappedByBalanceHundredths: number;
  nextBalanceHundredths: number;
  nextYtdAccruedHundredths: number;
  nextYtdUsedHundredths: number;
  overdrawn: boolean;
}

function capAccrual(policy: LeavePolicySnapshot, rawHundredths: number): {
  accrued: number; cappedByAnnual: number; cappedByBalance: number;
} {
  let accrued = Math.max(0, Math.round(rawHundredths));
  let cappedByAnnual = 0;
  let cappedByBalance = 0;
  if (policy.annualCapHundredths > 0) {
    const remainingAnnual = Math.max(0, policy.annualCapHundredths - policy.ytdAccruedHundredths);
    if (accrued > remainingAnnual) { cappedByAnnual = accrued - remainingAnnual; accrued = remainingAnnual; }
  }
  if (policy.carryoverCapHundredths > 0) {
    const room = Math.max(0, policy.carryoverCapHundredths - policy.balanceHundredths);
    if (accrued > room) { cappedByBalance = accrued - room; accrued = room; }
  }
  return { accrued, cappedByAnnual, cappedByBalance };
}

/**
 * @description Compute one pay-run leave accrual + usage step carrying the balance forward.
 * @param policy Current employee leave policy snapshot.
 * @param workedHoursHundredths Regular + overtime hours worked on the pay run (hundredths).
 * @param usedHoursHundredths Leave hours taken on the pay run (hundredths, >= 0).
 * @returns Exact updated balances and cap reductions in hundredths of an hour.
 */
export function computeRunAccrual(
  policy: LeavePolicySnapshot,
  workedHoursHundredths: number,
  usedHoursHundredths = 0,
): LeaveAccrualResult {
  const worked = Math.max(0, Math.round(workedHoursHundredths));
  const used = Math.max(0, Math.round(usedHoursHundredths));
  const raw = policy.accrualMethod === 'per_hour'
    ? Math.round((worked * policy.rateTenThousandths) / 10000)
    : Math.round(policy.rateTenThousandths / 100);
  const { accrued, cappedByAnnual, cappedByBalance } = capAccrual(policy, raw);
  const nextBalance = policy.balanceHundredths + accrued - used;
  return {
    rawAccrualHundredths: raw,
    accruedHundredths: accrued,
    usedHundredths: used,
    cappedByAnnualHundredths: cappedByAnnual,
    cappedByBalanceHundredths: cappedByBalance,
    nextBalanceHundredths: nextBalance,
    nextYtdAccruedHundredths: policy.ytdAccruedHundredths + accrued,
    nextYtdUsedHundredths: policy.ytdUsedHundredths + used,
    overdrawn: nextBalance < 0,
  };
}

/**
 * @description Apply a manual leave ledger entry (accrual, usage, or signed adjustment).
 * @param policy Current employee leave policy snapshot.
 * @param entryKind Entry kind: accrual, usage, or adjustment.
 * @param hoursHundredths Hours magnitude (signed allowed only for adjustment).
 * @returns Exact delta applied and updated policy balances.
 */
export function applyManualLeaveEntry(
  policy: LeavePolicySnapshot,
  entryKind: 'accrual' | 'usage' | 'adjustment',
  hoursHundredths: number,
): LeaveAccrualResult & { appliedDeltaHundredths: number } {
  const amt = Math.round(hoursHundredths);
  if (entryKind === 'accrual') {
    if (amt <= 0) throw new Error('Accrual hours must be greater than zero.');
    const { accrued, cappedByAnnual, cappedByBalance } = capAccrual(policy, amt);
    const nextBalance = policy.balanceHundredths + accrued;
    return {
      rawAccrualHundredths: amt, accruedHundredths: accrued, usedHundredths: 0,
      cappedByAnnualHundredths: cappedByAnnual, cappedByBalanceHundredths: cappedByBalance,
      nextBalanceHundredths: nextBalance, nextYtdAccruedHundredths: policy.ytdAccruedHundredths + accrued,
      nextYtdUsedHundredths: policy.ytdUsedHundredths, overdrawn: nextBalance < 0,
      appliedDeltaHundredths: accrued,
    };
  }
  if (entryKind === 'usage') {
    if (amt <= 0) throw new Error('Usage hours must be greater than zero.');
    const nextBalance = policy.balanceHundredths - amt;
    return {
      rawAccrualHundredths: 0, accruedHundredths: 0, usedHundredths: amt,
      cappedByAnnualHundredths: 0, cappedByBalanceHundredths: 0,
      nextBalanceHundredths: nextBalance, nextYtdAccruedHundredths: policy.ytdAccruedHundredths,
      nextYtdUsedHundredths: policy.ytdUsedHundredths + amt, overdrawn: nextBalance < 0,
      appliedDeltaHundredths: -amt,
    };
  }
  if (amt === 0) throw new Error('Adjustment hours must be non-zero.');
  const nextBalance = policy.balanceHundredths + amt;
  return {
    rawAccrualHundredths: 0, accruedHundredths: 0, usedHundredths: 0,
    cappedByAnnualHundredths: 0, cappedByBalanceHundredths: 0,
    nextBalanceHundredths: nextBalance, nextYtdAccruedHundredths: policy.ytdAccruedHundredths,
    nextYtdUsedHundredths: policy.ytdUsedHundredths, overdrawn: nextBalance < 0,
    appliedDeltaHundredths: amt,
  };
}

export interface ContractorProfile {
  employeeId: string;
  name: string;
  workerType: string;
  tinLast4: string;
  addressLine1: string;
  city: string;
  stateCode: string;
  postalCode: string;
  status: string;
}

export interface ContractorPaymentRecord {
  paymentId: string;
  employeeId: string;
  taxYear: number;
  paymentDate: string;
  grossCents: number;
  fedBackupWhCents: number;
  method: ContractorPaymentMethod;
  referenceNumber: string;
  description: string;
  voided: boolean;
}

export interface Contractor1099Row {
  employeeId: string;
  name: string;
  tinLast4: string;
  addressComplete: boolean;
  paymentCount: number;
  box1NonemployeeCompCents: number;
  box4FedTaxWithheldCents: number;
  cardExcludedCents: number;
  netPaidCents: number;
  filingRequired: boolean;
  filingReason: string;
  warnings: string[];
}

export interface Contractor1099Worksheet {
  year: number;
  thresholdCents: number;
  backupWithholdingRatePct: number;
  payer: { legalName: string; einLast4: string; payerReady: boolean };
  contractors: Contractor1099Row[];
  summary: {
    totalContractors: number;
    reportableCount: number;
    belowThresholdCount: number;
    totalBox1Cents: number;
    totalBox4Cents: number;
    totalCardExcludedCents: number;
    missingW9Count: number;
  };
  basis: string;
}

function summarizeContractor(
  worker: ContractorProfile,
  rows: ContractorPaymentRecord[],
  payerReady: boolean,
): Contractor1099Row {
  let box1 = 0, box4 = 0, cardExcluded = 0, grossAll = 0;
  for (const p of rows) {
    if (p.voided) continue;
    grossAll += p.grossCents;
    box4 += p.fedBackupWhCents;
    if (p.method === 'card') cardExcluded += p.grossCents;
    else box1 += p.grossCents;
  }
  const activeCount = rows.filter((p) => !p.voided).length;
  const filingRequired = box1 >= NEC_REPORTING_THRESHOLD_CENTS || box4 > 0;
  const filingReason = box4 > 0
    ? 'Backup withholding present (Box 4 > $0 requires 1099-NEC regardless of Box 1 total)'
    : box1 >= NEC_REPORTING_THRESHOLD_CENTS
      ? 'Box 1 meets or exceeds $600 reporting threshold (26 U.S.C. §6041A)'
      : 'Below $600 Box 1 threshold with no backup withholding';
  const addressComplete = Boolean(worker.addressLine1.trim() && worker.city.trim() && worker.postalCode.trim());
  const warnings: string[] = [];
  if (filingRequired && !worker.tinLast4.trim()) warnings.push('Missing W-9 TIN/SSN on contractor profile');
  if (filingRequired && !addressComplete) warnings.push('Missing mailing address on contractor profile');
  if (filingRequired && !payerReady) warnings.push('Missing payer legal name or EIN in Settings');
  if (cardExcluded > 0) warnings.push('Payment-card disbursements excluded from Box 1 (reported on Form 1099-K by PSE)');
  return {
    employeeId: worker.employeeId, name: worker.name, tinLast4: worker.tinLast4, addressComplete,
    paymentCount: activeCount, box1NonemployeeCompCents: box1, box4FedTaxWithheldCents: box4,
    cardExcludedCents: cardExcluded, netPaidCents: grossAll - box4, filingRequired, filingReason, warnings,
  };
}

/**
 * @description Build the annual IRS Form 1099-NEC worksheet from 1099 contractor profiles and payments.
 * @param year Calendar tax year.
 * @param payer Payer legal name and EIN last-4.
 * @param workers All workers (filtered to workerType === '1099').
 * @param payments Contractor payment rows for the tax year.
 * @returns Deterministic 1099-NEC summary and per-contractor worksheet (empty-and-correct on clean company).
 */
export function build1099NecWorksheet(
  year: number,
  payer: { legalName: string; einLast4: string },
  workers: ContractorProfile[],
  payments: ContractorPaymentRecord[],
): Contractor1099Worksheet {
  const payerReady = Boolean(payer.legalName.trim() && payer.einLast4.trim());
  const contractorsOnly = workers.filter((w) => w.workerType === '1099');
  const byEmp = new Map<string, ContractorPaymentRecord[]>();
  for (const p of payments) {
    if (p.taxYear !== year) continue;
    const list = byEmp.get(p.employeeId) || [];
    list.push(p);
    byEmp.set(p.employeeId, list);
  }
  const rows = contractorsOnly.map((w) => summarizeContractor(w, byEmp.get(w.employeeId) || [], payerReady));
  rows.sort((a, b) => b.box1NonemployeeCompCents - a.box1NonemployeeCompCents || a.name.localeCompare(b.name));
  return {
    year, thresholdCents: NEC_REPORTING_THRESHOLD_CENTS, backupWithholdingRatePct: BACKUP_WITHHOLDING_RATE_PCT,
    payer: { legalName: payer.legalName, einLast4: payer.einLast4, payerReady },
    contractors: rows,
    summary: {
      totalContractors: rows.length,
      reportableCount: rows.filter((r) => r.filingRequired).length,
      belowThresholdCount: rows.filter((r) => !r.filingRequired).length,
      totalBox1Cents: rows.reduce((s, r) => s + r.box1NonemployeeCompCents, 0),
      totalBox4Cents: rows.reduce((s, r) => s + r.box4FedTaxWithheldCents, 0),
      totalCardExcludedCents: rows.reduce((s, r) => s + r.cardExcludedCents, 0),
      missingW9Count: rows.filter((r) => r.filingRequired && (!r.tinLast4 || !r.addressComplete)).length,
    },
    basis: 'IRS Form 1099-NEC (26 U.S.C. §6041A $600 threshold; §3406 24% backup withholding; §6050W card/1099-K exclusion). Open Swarm produces this worksheet; you file with the IRS and furnish Copy B.',
  };
}
