"use strict";
/**
 * Payroll Backlog Item 9 HTTP routes — PTO / Sick Leave Accrual Ledger &
 * Contractor 1099-NEC Payments and Annual Worksheet.
 *
 * Every mutation is explicit-confirm gated (428) and audited in payroll_audit.
 * Every query is user_sub-scoped over tables with FORCE ROW LEVEL SECURITY.
 * Open Swarm computes and records; it transmits nothing.
 *
 *
 * @module payroll-routes-benefits
 */
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerBenefits1099Routes = registerBenefits1099Routes;
const crypto = __importStar(require("crypto"));
const explicit_write_confirmation_1 = require("@/shared/security/explicit-write-confirmation");
const payroll_store_1 = require("./payroll-store");
const payroll_ledger_1 = require("./payroll-ledger");
const payroll_tax_tables_1 = require("./payroll-tax-tables");
const payroll_benefits_1099_1 = require("./payroll-benefits-1099");
function toPolicySnapshot(row) {
    return {
        policyId: String(row.policy_id),
        employeeId: String(row.employee_id),
        leaveType: String(row.leave_type),
        accrualMethod: String(row.accrual_method),
        rateTenThousandths: Number(row.rate_ten_thousandths || 0),
        annualCapHundredths: Number(row.annual_cap_hundredths || 0),
        carryoverCapHundredths: Number(row.carryover_cap_hundredths || 0),
        balanceHundredths: Number(row.balance_hundredths || 0),
        ytdAccruedHundredths: Number(row.ytd_accrued_hundredths || 0),
        ytdUsedHundredths: Number(row.ytd_used_hundredths || 0),
    };
}
function serializePolicy(row) {
    return {
        policyId: String(row.policy_id),
        employeeId: String(row.employee_id),
        employeeName: String(row.employee_name || ''),
        leaveType: String(row.leave_type),
        accrualMethod: String(row.accrual_method),
        rate: Number(row.rate_ten_thousandths || 0) / 10000,
        annualCapHours: Number(row.annual_cap_hundredths || 0) / 100,
        carryoverCapHours: Number(row.carryover_cap_hundredths || 0) / 100,
        balanceHours: Number(row.balance_hundredths || 0) / 100,
        ytdAccruedHours: Number(row.ytd_accrued_hundredths || 0) / 100,
        ytdUsedHours: Number(row.ytd_used_hundredths || 0) / 100,
        active: Boolean(row.active),
    };
}
async function syncEmployeeBalanceCol(pool, sub, employeeId, leaveType, balanceHundredths) {
    if (leaveType === 'pto') {
        await pool.query(`UPDATE payroll_employees SET pto_balance_hours = $3, updated_at = now() WHERE user_sub = $1 AND employee_id = $2`, [sub, employeeId, balanceHundredths / 100]);
    }
    else if (leaveType === 'sick') {
        await pool.query(`UPDATE payroll_employees SET sick_balance_hours = $3, updated_at = now() WHERE user_sub = $1 AND employee_id = $2`, [sub, employeeId, balanceHundredths / 100]);
    }
}
async function handleGetLeave(ctx, res, sub) {
    const polRes = await ctx.pool.query(`SELECT p.*, (e.first_name || ' ' || e.last_name) AS employee_name
       FROM payroll_leave_policies p
       JOIN payroll_employees e ON e.employee_id = p.employee_id AND e.user_sub = p.user_sub
      WHERE p.user_sub = $1
      ORDER BY e.last_name, e.first_name, p.leave_type`, [sub]);
    const ledRes = await ctx.pool.query(`SELECT l.*, (e.first_name || ' ' || e.last_name) AS employee_name
       FROM payroll_leave_ledger l
       JOIN payroll_employees e ON e.employee_id = l.employee_id AND e.user_sub = l.user_sub
      WHERE l.user_sub = $1
      ORDER BY l.entry_date DESC, l.recorded_at DESC
      LIMIT 100`, [sub]);
    const policies = polRes.rows.map(serializePolicy);
    const ledger = (0, payroll_store_1.normalizeRows)(ledRes.rows).map((r) => ({
        entryId: String(r.entry_id), policyId: String(r.policy_id), employeeId: String(r.employee_id),
        employeeName: String(r.employee_name || ''), runId: r.run_id ? String(r.run_id) : null,
        leaveType: String(r.leave_type), entryKind: String(r.entry_kind), entryDate: String(r.entry_date),
        hours: Number(r.hours_hundredths || 0) / 100, balanceAfterHours: Number(r.balance_after_hundredths || 0) / 100,
        note: String(r.note || ''),
    }));
    const totalBalanceHours = Math.round(policies.reduce((s, p) => s + Number(p.balanceHours), 0) * 100) / 100;
    const totalAccruedHours = Math.round(policies.reduce((s, p) => s + Number(p.ytdAccruedHours), 0) * 100) / 100;
    const totalUsedHours = Math.round(policies.reduce((s, p) => s + Number(p.ytdUsedHours), 0) * 100) / 100;
    res.json({ policies, ledger, summary: { policyCount: policies.length, totalBalanceHours, totalAccruedHours, totalUsedHours } });
}
function parsePolicyBody(b) {
    const employeeId = String(b.employeeId || '').trim();
    const leaveType = String(b.leaveType || 'pto').toLowerCase();
    const accrualMethod = String(b.accrualMethod || 'per_hour').toLowerCase();
    const rate = (0, payroll_store_1.num)(b.rate, -1);
    if (!employeeId)
        return { error: 'employee_required', message: 'Choose an employee.', employeeId, leaveType, accrualMethod, rate, annualCapHundredths: 0, carryoverCapHundredths: 0 };
    if (!payroll_benefits_1099_1.LEAVE_TYPES.includes(leaveType))
        return { error: 'invalid_leave_type', message: 'Use pto, sick, or vacation.', employeeId, leaveType, accrualMethod, rate, annualCapHundredths: 0, carryoverCapHundredths: 0 };
    if (!payroll_benefits_1099_1.ACCRUAL_METHODS.includes(accrualMethod))
        return { error: 'invalid_method', message: 'Use per_hour or per_period.', employeeId, leaveType, accrualMethod, rate, annualCapHundredths: 0, carryoverCapHundredths: 0 };
    if (rate < 0 || rate > 80)
        return { error: 'invalid_rate', message: 'Accrual rate must be between 0 and 80.', employeeId, leaveType, accrualMethod, rate, annualCapHundredths: 0, carryoverCapHundredths: 0 };
    return {
        employeeId, leaveType, accrualMethod, rate,
        annualCapHundredths: Math.max(0, Math.round((0, payroll_store_1.num)(b.annualCapHours, 0) * 100)),
        carryoverCapHundredths: Math.max(0, Math.round((0, payroll_store_1.num)(b.carryoverCapHours, 0) * 100)),
        openingBalanceHours: b.openingBalanceHours !== undefined ? (0, payroll_store_1.num)(b.openingBalanceHours, 0) : undefined,
    };
}
async function handleUpsertLeavePolicy(ctx, req, res, sub) {
    if (!(0, explicit_write_confirmation_1.hasExplicitWriteConfirmation)(req.body)) {
        res.status(428).json((0, explicit_write_confirmation_1.confirmationRequiredPayload)('leave-policy-save', 'Saving a leave accrual policy'));
        return;
    }
    const p = parsePolicyBody((req.body ?? {}));
    if (p.error) {
        res.status(400).json({ error: p.error, message: p.message });
        return;
    }
    const emp = (await ctx.pool.query(`SELECT employee_id, first_name, last_name, worker_type FROM payroll_employees WHERE user_sub = $1 AND employee_id = $2`, [sub, p.employeeId])).rows[0];
    if (!emp) {
        res.status(404).json({ error: 'employee_not_found' });
        return;
    }
    if (String(emp.worker_type || 'w2') !== 'w2') {
        res.status(400).json({ error: 'contractor_not_eligible', message: 'Leave accrual policies apply to W-2 employees only, not 1099 contractors.' });
        return;
    }
    const existing = (await ctx.pool.query(`SELECT * FROM payroll_leave_policies WHERE user_sub = $1 AND employee_id = $2 AND leave_type = $3`, [sub, p.employeeId, p.leaveType])).rows[0];
    const policyId = existing ? String(existing.policy_id) : crypto.randomUUID();
    const rateTenThousandths = Math.round(p.rate * 10000);
    const balanceHundredths = p.openingBalanceHours !== undefined
        ? Math.round(p.openingBalanceHours * 100)
        : existing ? Number(existing.balance_hundredths || 0) : 0;
    if (existing) {
        await ctx.pool.query(`UPDATE payroll_leave_policies
          SET accrual_method = $4, rate_ten_thousandths = $5, annual_cap_hundredths = $6,
              carryover_cap_hundredths = $7, balance_hundredths = $8, active = true, updated_at = now()
        WHERE user_sub = $1 AND policy_id = $2 AND employee_id = $3`, [sub, policyId, p.employeeId, p.accrualMethod, rateTenThousandths, p.annualCapHundredths, p.carryoverCapHundredths, balanceHundredths]);
    }
    else {
        await ctx.pool.query(`INSERT INTO payroll_leave_policies
        (policy_id, user_sub, employee_id, leave_type, accrual_method, rate_ten_thousandths,
         annual_cap_hundredths, carryover_cap_hundredths, balance_hundredths, ytd_accrued_hundredths, ytd_used_hundredths, active)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,0,0,true)`, [policyId, sub, p.employeeId, p.leaveType, p.accrualMethod, rateTenThousandths, p.annualCapHundredths, p.carryoverCapHundredths, balanceHundredths]);
    }
    await syncEmployeeBalanceCol(ctx.pool, sub, p.employeeId, p.leaveType, balanceHundredths);
    await (0, payroll_ledger_1.recordAudit)(ctx.pool, sub, 'leave_policy', policyId, existing ? 'update' : 'create', sub, existing || null, { ...p, balanceHundredths });
    res.status(existing ? 200 : 201).json({ policyId, employeeId: p.employeeId, leaveType: p.leaveType, balanceHours: balanceHundredths / 100 });
}
async function handleManualLeaveLedger(ctx, req, res, sub) {
    if (!(0, explicit_write_confirmation_1.hasExplicitWriteConfirmation)(req.body)) {
        res.status(428).json((0, explicit_write_confirmation_1.confirmationRequiredPayload)('leave-ledger-record', 'Recording a leave ledger entry'));
        return;
    }
    const b = (req.body ?? {});
    const policyId = String(b.policyId || '').trim();
    const entryKind = String(b.entryKind || '').toLowerCase();
    const hours = (0, payroll_store_1.num)(b.hours, 0);
    const entryDate = (0, payroll_store_1.isoDate)(b.entryDate) || new Date().toISOString().slice(0, 10);
    if (!policyId) {
        res.status(400).json({ error: 'policy_required', message: 'Choose a leave policy.' });
        return;
    }
    if (!['accrual', 'usage', 'adjustment'].includes(entryKind)) {
        res.status(400).json({ error: 'invalid_entry_kind', message: 'Use accrual, usage, or adjustment.' });
        return;
    }
    const row = (await ctx.pool.query(`SELECT * FROM payroll_leave_policies WHERE user_sub = $1 AND policy_id = $2`, [sub, policyId])).rows[0];
    if (!row) {
        res.status(404).json({ error: 'policy_not_found' });
        return;
    }
    let computed;
    try {
        computed = (0, payroll_benefits_1099_1.applyManualLeaveEntry)(toPolicySnapshot(row), entryKind, Math.round(hours * 100));
    }
    catch (err) {
        res.status(400).json({ error: 'invalid_hours', message: err.message });
        return;
    }
    const entryId = crypto.randomUUID();
    const note = String(b.note || '').trim().slice(0, 240);
    await ctx.pool.query(`INSERT INTO payroll_leave_ledger
      (entry_id, user_sub, policy_id, employee_id, run_id, leave_type, entry_kind, entry_date, hours_hundredths, balance_after_hundredths, note, recorded_by)
     VALUES ($1,$2,$3,$4,NULL,$5,$6,$7,$8,$9,$10,$11)`, [entryId, sub, policyId, row.employee_id, row.leave_type, entryKind, entryDate, computed.appliedDeltaHundredths, computed.nextBalanceHundredths, note, sub]);
    await ctx.pool.query(`UPDATE payroll_leave_policies
        SET balance_hundredths = $3, ytd_accrued_hundredths = $4, ytd_used_hundredths = $5, updated_at = now()
      WHERE user_sub = $1 AND policy_id = $2`, [sub, policyId, computed.nextBalanceHundredths, computed.nextYtdAccruedHundredths, computed.nextYtdUsedHundredths]);
    await syncEmployeeBalanceCol(ctx.pool, sub, String(row.employee_id), String(row.leave_type), computed.nextBalanceHundredths);
    await (0, payroll_ledger_1.recordAudit)(ctx.pool, sub, 'leave_ledger', entryId, 'create', sub, null, { policyId, entryKind, hours, nextBalanceHours: computed.nextBalanceHundredths / 100 });
    res.status(201).json({ entryId, balanceHours: computed.nextBalanceHundredths / 100, overdrawn: computed.overdrawn });
}
async function syncPolicyForRun(ctx, sub, runId, payDate, pol, workedHund, earnRows) {
    const pid = String(pol.policy_id), empId = String(pol.employee_id), leaveType = String(pol.leave_type);
    const codeMatch = leaveType === 'pto' ? ['PTO'] : leaveType === 'sick' ? ['SICK'] : ['VAC', 'VACATION'];
    const usedHund = Math.round(earnRows
        .filter((e) => String(e.employee_id) === empId && codeMatch.includes(String(e.code || '').toUpperCase()))
        .reduce((s, e) => s + (0, payroll_store_1.num)(e.hours, 0), 0) * 100);
    const result = (0, payroll_benefits_1099_1.computeRunAccrual)(toPolicySnapshot(pol), workedHund, usedHund);
    const entryId = crypto.randomUUID();
    const note = `Run ${payDate}: +${(result.accruedHundredths / 100).toFixed(2)}h accrued, -${(result.usedHundredths / 100).toFixed(2)}h used`;
    await ctx.pool.query(`INSERT INTO payroll_leave_ledger
      (entry_id, user_sub, policy_id, employee_id, run_id, leave_type, entry_kind, entry_date, hours_hundredths, balance_after_hundredths, note, recorded_by)
     VALUES ($1,$2,$3,$4,$5,$6,'run_sync',$7,$8,$9,$10,$11)`, [entryId, sub, pid, empId, runId, leaveType, payDate, result.accruedHundredths - result.usedHundredths, result.nextBalanceHundredths, note, sub]);
    await ctx.pool.query(`UPDATE payroll_leave_policies
        SET balance_hundredths = $3, ytd_accrued_hundredths = $4, ytd_used_hundredths = $5, updated_at = now()
      WHERE user_sub = $1 AND policy_id = $2`, [sub, pid, result.nextBalanceHundredths, result.nextYtdAccruedHundredths, result.nextYtdUsedHundredths]);
    await syncEmployeeBalanceCol(ctx.pool, sub, empId, leaveType, result.nextBalanceHundredths);
    return { entryId, policyId: pid, employeeId: empId, leaveType, accruedHours: result.accruedHundredths / 100, usedHours: result.usedHundredths / 100, balanceAfterHours: result.nextBalanceHundredths / 100 };
}
async function handleSyncRunLeave(ctx, req, res, sub) {
    if (!(0, explicit_write_confirmation_1.hasExplicitWriteConfirmation)(req.body)) {
        res.status(428).json((0, explicit_write_confirmation_1.confirmationRequiredPayload)('leave-sync-run', 'Carrying forward leave accruals from a paid run'));
        return;
    }
    const runId = String(req.params.runId || '').trim();
    const run = (await ctx.pool.query(`SELECT * FROM payroll_runs WHERE user_sub = $1 AND run_id = $2`, [sub, runId])).rows[0];
    if (!run) {
        res.status(404).json({ error: 'run_not_found' });
        return;
    }
    if (run.status !== payroll_store_1.RUN_PAID || run.kind === 'void') {
        res.status(400).json({ error: 'run_not_paid', message: 'Only regular or off-cycle paid runs can sync leave accruals.' });
        return;
    }
    const payDate = String((0, payroll_store_1.normalizeDates)(run).pay_date);
    const lines = (await ctx.pool.query(`SELECT employee_id, regular_hours, ot_hours FROM payroll_run_lines WHERE user_sub = $1 AND run_id = $2`, [sub, runId])).rows;
    const earnRows = (await ctx.pool.query(`SELECT employee_id, code, hours FROM payroll_line_earnings WHERE user_sub = $1 AND run_id = $2`, [sub, runId])).rows;
    const policies = (await ctx.pool.query(`SELECT * FROM payroll_leave_policies WHERE user_sub = $1 AND active = true`, [sub])).rows;
    const priorSynced = new Set((await ctx.pool.query(`SELECT policy_id FROM payroll_leave_ledger WHERE user_sub = $1 AND run_id = $2`, [sub, runId])).rows.map((r) => String(r.policy_id)));
    let appliedCount = 0, skippedCount = 0;
    const entries = [];
    for (const line of lines) {
        const empId = String(line.employee_id), workedHund = Math.round(((0, payroll_store_1.num)(line.regular_hours, 0) + (0, payroll_store_1.num)(line.ot_hours, 0)) * 100);
        for (const pol of policies.filter((p) => String(p.employee_id) === empId)) {
            if (priorSynced.has(String(pol.policy_id))) {
                skippedCount++;
                continue;
            }
            entries.push(await syncPolicyForRun(ctx, sub, runId, payDate, pol, workedHund, earnRows));
            appliedCount++;
        }
    }
    await (0, payroll_ledger_1.recordAudit)(ctx.pool, sub, 'leave_sync', runId, 'sync', sub, null, { payDate, appliedCount, skippedCount });
    res.json({ runId, payDate, appliedCount, skippedCount, entries });
}
async function handleGet1099Nec(ctx, req, res, sub) {
    const year = Math.max(2020, Math.min(2099, Math.round((0, payroll_store_1.num)(req.query.year, payroll_tax_tables_1.TAX_YEAR))));
    const company = await (0, payroll_store_1.getCompany)(ctx.pool, sub);
    const empRows = (await ctx.pool.query(`SELECT employee_id, first_name, last_name, worker_type, ssn_last4, address_line1, city, state_code, postal_code, status
       FROM payroll_employees WHERE user_sub = $1 ORDER BY last_name, first_name`, [sub])).rows;
    const payRows = (0, payroll_store_1.normalizeRows)((await ctx.pool.query(`SELECT p.*, (e.first_name || ' ' || e.last_name) AS contractor_name
       FROM payroll_contractor_payments p
       JOIN payroll_employees e ON e.employee_id = p.employee_id AND e.user_sub = p.user_sub
      WHERE p.user_sub = $1 AND p.tax_year = $2
      ORDER BY p.payment_date DESC, p.recorded_at DESC`, [sub, year])).rows);
    const workers = empRows.map((e) => ({
        employeeId: String(e.employee_id), name: `${e.first_name} ${e.last_name}`.trim(),
        workerType: String(e.worker_type || 'w2'), tinLast4: String(e.ssn_last4 || ''),
        addressLine1: String(e.address_line1 || ''), city: String(e.city || ''),
        stateCode: String(e.state_code || ''), postalCode: String(e.postal_code || ''), status: String(e.status || 'active'),
    }));
    const payments = payRows.map((p) => ({
        paymentId: String(p.payment_id), employeeId: String(p.employee_id), taxYear: Number(p.tax_year),
        paymentDate: String(p.payment_date), grossCents: Number(p.gross_cents || 0),
        fedBackupWhCents: Number(p.fed_backup_wh_cents || 0),
        method: String(p.method || 'ach'),
        referenceNumber: String(p.reference_number || ''), description: String(p.description || ''),
        voided: Boolean(p.voided),
    }));
    const worksheet = (0, payroll_benefits_1099_1.build1099NecWorksheet)(year, { legalName: String(company.legal_name || company.company_name || ''), einLast4: String(company.ein_last4 || '') }, workers, payments);
    res.json({
        ...worksheet,
        payments: payRows.map((p) => ({
            paymentId: String(p.payment_id), employeeId: String(p.employee_id), contractorName: String(p.contractor_name || ''),
            taxYear: Number(p.tax_year), paymentDate: String(p.payment_date), grossCents: Number(p.gross_cents || 0),
            fedBackupWhCents: Number(p.fed_backup_wh_cents || 0), method: String(p.method || 'ach'),
            referenceNumber: String(p.reference_number || ''), description: String(p.description || ''), voided: Boolean(p.voided),
        })),
    });
}
async function handleRecordContractorPayment(ctx, req, res, sub) {
    if (!(0, explicit_write_confirmation_1.hasExplicitWriteConfirmation)(req.body)) {
        res.status(428).json((0, explicit_write_confirmation_1.confirmationRequiredPayload)('contractor-payment-record', 'Recording a 1099-NEC contractor payment'));
        return;
    }
    const b = (req.body ?? {});
    const employeeId = String(b.employeeId || '').trim();
    const paymentDate = (0, payroll_store_1.isoDate)(b.paymentDate) || new Date().toISOString().slice(0, 10);
    const taxYear = Number(paymentDate.slice(0, 4));
    const grossCents = (0, payroll_store_1.money)(b.grossCents, 0);
    const fedBackupWhCents = (0, payroll_store_1.money)(b.fedBackupWhCents, 0);
    const method = String(b.method || 'ach').toLowerCase();
    if (!employeeId) {
        res.status(400).json({ error: 'contractor_required', message: 'Choose a 1099 contractor.' });
        return;
    }
    if (grossCents <= 0) {
        res.status(400).json({ error: 'invalid_amount', message: 'Payment amount must be greater than $0.00.' });
        return;
    }
    if (fedBackupWhCents < 0 || fedBackupWhCents > grossCents) {
        res.status(400).json({ error: 'invalid_withholding', message: 'Backup withholding must be between $0.00 and gross payment.' });
        return;
    }
    if (!payroll_benefits_1099_1.CONTRACTOR_PAYMENT_METHODS.includes(method)) {
        res.status(400).json({ error: 'invalid_method', message: 'Use ach, check, wire, or card.' });
        return;
    }
    const emp = (await ctx.pool.query(`SELECT employee_id, first_name, last_name, worker_type FROM payroll_employees WHERE user_sub = $1 AND employee_id = $2`, [sub, employeeId])).rows[0];
    if (!emp) {
        res.status(404).json({ error: 'contractor_not_found' });
        return;
    }
    if (String(emp.worker_type || 'w2') !== '1099') {
        res.status(400).json({ error: 'not_a_contractor', message: 'Contractor payments apply only to workers classified as 1099, not W-2 employees.' });
        return;
    }
    const paymentId = crypto.randomUUID();
    const referenceNumber = String(b.referenceNumber || '').trim().slice(0, 80);
    const description = String(b.description || '').trim().slice(0, 240);
    await ctx.pool.query(`INSERT INTO payroll_contractor_payments
      (payment_id, user_sub, employee_id, tax_year, payment_date, gross_cents, fed_backup_wh_cents, method, reference_number, description, voided, recorded_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,false,$11)`, [paymentId, sub, employeeId, taxYear, paymentDate, grossCents, fedBackupWhCents, method, referenceNumber, description, sub]);
    await (0, payroll_ledger_1.recordAudit)(ctx.pool, sub, 'contractor_payment', paymentId, 'create', sub, null, { employeeId, taxYear, paymentDate, grossCents, fedBackupWhCents, method });
    res.status(201).json({ paymentId, employeeId, taxYear, paymentDate, grossCents, fedBackupWhCents, method, voided: false });
}
async function handleVoidContractorPayment(ctx, req, res, sub) {
    if (!(0, explicit_write_confirmation_1.hasExplicitWriteConfirmation)(req.body)) {
        res.status(428).json((0, explicit_write_confirmation_1.confirmationRequiredPayload)('contractor-payment-void', 'Voiding a 1099-NEC contractor payment'));
        return;
    }
    const paymentId = String(req.params.paymentId || '').trim();
    const existing = (await ctx.pool.query(`SELECT * FROM payroll_contractor_payments WHERE user_sub = $1 AND payment_id = $2`, [sub, paymentId])).rows[0];
    if (!existing) {
        res.status(404).json({ error: 'payment_not_found' });
        return;
    }
    if (existing.voided) {
        res.status(409).json({ error: 'already_voided', message: 'This contractor payment is already voided.' });
        return;
    }
    await ctx.pool.query(`UPDATE payroll_contractor_payments SET voided = true WHERE user_sub = $1 AND payment_id = $2`, [sub, paymentId]);
    await (0, payroll_ledger_1.recordAudit)(ctx.pool, sub, 'contractor_payment', paymentId, 'void', sub, existing, { voided: true });
    res.json({ paymentId, voided: true });
}
/**
 * @description Mount Backlog Item 9 routes (leave accrual policies/ledger & 1099-NEC contractor payments).
 * @param router Parent payroll Express router.
 * @param ctx App context (pool).
 * @param guard Caller auth + schema bootstrap wrapper.
 * @returns void
 */
function registerBenefits1099Routes(router, ctx, guard) {
    router.get('/leave', guard('leave.list', (_req, res, sub) => handleGetLeave(ctx, res, sub)));
    router.post('/leave/policies', guard('leave.policy', (req, res, sub) => handleUpsertLeavePolicy(ctx, req, res, sub)));
    router.post('/leave/ledger', guard('leave.ledger', (req, res, sub) => handleManualLeaveLedger(ctx, req, res, sub)));
    router.post('/leave/sync-run/:runId', guard('leave.sync', (req, res, sub) => handleSyncRunLeave(ctx, req, res, sub)));
    router.get('/contractors/1099-nec', guard('contractors.1099', (req, res, sub) => handleGet1099Nec(ctx, req, res, sub)));
    router.post('/contractors/payments', guard('contractors.pay', (req, res, sub) => handleRecordContractorPayment(ctx, req, res, sub)));
    router.post('/contractors/payments/:paymentId/void', guard('contractors.void', (req, res, sub) => handleVoidContractorPayment(ctx, req, res, sub)));
}
//# sourceMappingURL=payroll-routes-benefits.js.map