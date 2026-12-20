/**
 * Headless Chromium browser E2E proof for Payroll Backlog Item 7:
 *   1. Employees -> orders displays each garnishment order's live balances (YTD, arrears, levy remaining).
 *   2. Approving a run updates election balances and populates Reports -> Garnishment remittance
 *      with per-pay-date rows (payee, case number, withheld) and totals by order + safe CSV preview.
 *   3. Voiding that paid run restores every election balance to its exact starting cent, removes the
 *      voided run from default remittance, and shows it clearly marked voided ($0 remittable) when
 *      "Include voided runs" is checked.
 *   4. Verified at BOTH 1440x900 desktop AND 412x915 phone with zero console/page errors,
 *      zero horizontal overflow, and >= 44px touch targets.
 *
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const Module = require('node:module');
const here = path.dirname(fileURLToPath(import.meta.url));
const pkgDir = path.resolve(here, '..');
const repoRoot = path.resolve(pkgDir, '..');
const toolchainRequire = createRequire(path.join(repoRoot, 'scripts/toolchain/package.json'));
const express = toolchainRequire('express');
const { chromium } = toolchainRequire('playwright');

const STUBS = {
  express,
  '@/shared/logger': { createChildLogger: () => ({ error() {}, warn() {}, info() {}, debug() {} }) },
  '@/shared/services/database': { buildOwnerRlsPolicyStatements: () => [], runRuntimeSchemaBootstrap: async () => {} },
  '@/features/personal-data': {
    isEncrypted: (v) => typeof v === 'string' && v.startsWith('enc:'),
    encryptField: async (_sub, v) => (v === null || v === undefined ? null : `enc:${v}`),
    decryptField: async (_sub, v) => (typeof v === 'string' && v.startsWith('enc:') ? v.slice(4) : v),
  },
  '@/shared/security/explicit-write-confirmation': {
    hasExplicitWriteConfirmation: (b) => !!b && typeof b === 'object' && b.confirm === true,
    confirmationRequiredPayload: (guard, action) => ({ error: 'confirmation_required', guard, message: `${action} requires confirm: true.` }),
  },
};

const origLoad = Module._load;
Module._load = function (request, ...rest) {
  if (Object.prototype.hasOwnProperty.call(STUBS, request)) return STUBS[request];
  return origLoad.call(this, request, ...rest);
};
const { createPayrollRoutes } = require('../routes/payroll-routes.js');
Module._load = origLoad;

const SUB = 'e2e-remittance-owner';

/** Stateful in-memory DB backing the real compiled payroll router for Chromium E2E. */
function makeBrowserPool() {
  const db = {
    company: {
      user_sub: SUB, company_name: 'Emerald Payroll E2E', pay_frequency: 'biweekly',
      state_code: 'FL', suta_rate_pct: 2.7, suta_wage_base_cents: 700000,
      depositor_status: 'monthly', workweek_start_day: 0, workweek_start_time: '00:00',
    },
    employees: [{
      employee_id: 'emp-e2e-1', user_sub: SUB, first_name: 'Jordan', last_name: 'Vale',
      email: 'jordan@example.test', comp_type: 'hourly', hourly_rate_cents: 2500, annual_salary_cents: 0,
      default_hours: 80, filing_status: 'single', state_code: 'FL', pay_method: 'check', status: 'active',
    }],
    elections: [
      {
        election_id: 'el-e2e-support', user_sub: SUB, employee_id: 'emp-e2e-1', code: 'GARN_SUPPORT',
        amount_cents: 90000, percent_of_gross: null, order_pct: null, support_ccpa_pct: 50,
        served_on: '2026-01-05', entered_on: '2026-01-02', priority_rank: null,
        levy_filing_status: '', levy_dependents: 0, levy_additional_std: 0, levy_statement_on: null,
        payee: 'Florida SDU', case_number: 'FL-2026-88412',
        ytd_cents: 40000, lifetime_cents: 120000, arrears_cents: 15000, active: true,
      },
      {
        election_id: 'el-e2e-levy', user_sub: SUB, employee_id: 'emp-e2e-1', code: 'GARN_LEVY',
        amount_cents: 500000, percent_of_gross: null, order_pct: null, support_ccpa_pct: null,
        served_on: '2026-02-01', entered_on: null, priority_rank: 1,
        levy_filing_status: 'single', levy_dependents: 0, levy_additional_std: 0, levy_statement_on: '2026-02-02',
        payee: 'IRS Cincinnati', case_number: '668W-2026-901',
        ytd_cents: 30000, lifetime_cents: 90000, arrears_cents: 0, active: true,
      },
    ],
    runs: [{
      run_id: 'run-e2e-1', user_sub: SUB, period_start: '2026-06-01', period_end: '2026-06-14',
      pay_date: '2026-06-19', pay_frequency: 'biweekly', status: 'draft', kind: 'regular',
      corrects_run_id: null, approved_by: null, approved_at: null, note: null, created_at: '2026-06-15T12:00:00Z',
    }],
    runLines: [{
      run_id: 'run-e2e-1', employee_id: 'emp-e2e-1', user_sub: SUB, hours: 80, ot_hours: 0,
      bonus_cents: 0, tips_cents: 0, reimbursement_cents: 0, prorate_pct: 100,
      bonus_method: 'aggregate', ot_flsa_qualified: true, bonus_is_discretionary: false,
      uses_earning_rows: false, gross_cents: 200000, fit_cents: 15000, ss_cents: 12400,
      medicare_cents: 2900, addl_medicare_cents: 0, state_cents: 0, pretax_cents: 0,
      posttax_cents: 80000, garnishment_cents: 80000, net_cents: 89700, er_ss_cents: 12400,
      er_medicare_cents: 2900, futa_cents: 0, suta_cents: 0, warnings: [],
    }],
    lineDeductions: [],
    payments: [],
    audits: [],
  };

  return {
    db,
    async query(rawSql, params = []) {
      const sql = String(rawSql).replace(/\s+/g, ' ').trim();
      if (/^SELECT \* FROM payroll_company WHERE user_sub/.test(sql)) return { rows: [db.company], rowCount: 1 };
      if (/^SELECT \* FROM payroll_employees WHERE user_sub = \$1/.test(sql)) return { rows: db.employees.map((e) => ({ ...e })), rowCount: db.employees.length };
      if (/^SELECT \* FROM payroll_employees WHERE employee_id = \$1 AND user_sub = \$2/.test(sql)) {
        const rows = db.employees.filter((e) => e.employee_id === params[0] && e.user_sub === params[1]);
        return { rows: rows.map((e) => ({ ...e })), rowCount: rows.length };
      }
      if (/^SELECT r\.\*, COALESCE\(t\.n,0\)/.test(sql)) {
        const rows = db.runs.filter((r) => r.user_sub === params[0]).map((r) => {
          const ls = db.runLines.filter((l) => l.run_id === r.run_id && l.user_sub === params[0]);
          return {
            ...r, line_count: ls.length,
            total_gross_cents: ls.reduce((s, l) => s + Number(l.gross_cents || 0), 0),
            total_net_cents: ls.reduce((s, l) => s + Number(l.net_cents || 0), 0),
            total_employer_cents: ls.reduce((s, l) => s + Number(l.er_ss_cents || 0) + Number(l.er_medicare_cents || 0), 0),
          };
        });
        return { rows, rowCount: rows.length };
      }
      if (/^SELECT run_id FROM payroll_runs WHERE user_sub = \$1 AND corrects_run_id = \$2/.test(sql)) {
        const found = db.runs.find((r) => r.user_sub === params[0] && r.corrects_run_id === params[1]);
        return { rows: found ? [{ run_id: found.run_id }] : [], rowCount: found ? 1 : 0 };
      }
      if (/^SELECT \* FROM payroll_runs WHERE run_id = \$1 AND user_sub = \$2/.test(sql)) {
        const draftOnly = /status = 'draft'/.test(sql);
        const found = db.runs.filter((r) => r.run_id === params[0] && r.user_sub === params[1] && (!draftOnly || r.status === 'draft'));
        return { rows: found.map((r) => ({ ...r })), rowCount: found.length };
      }
      if (/^SELECT l\.\*, e\.first_name, e\.last_name/.test(sql)) {
        const rows = db.runLines.filter((l) => l.run_id === params[0] && l.user_sub === params[1]).map((l) => {
          const e = db.employees.find((x) => x.employee_id === l.employee_id);
          return { ...l, first_name: e?.first_name || '', last_name: e?.last_name || '', comp_type: e?.comp_type || 'hourly', hourly_rate_cents: e?.hourly_rate_cents || 0 };
        });
        return { rows, rowCount: rows.length };
      }
      if (/^SELECT \* FROM payroll_run_lines WHERE run_id = \$1 AND user_sub = \$2/.test(sql)) {
        const rows = db.runLines.filter((l) => l.run_id === params[0] && l.user_sub === params[1]);
        return { rows: rows.map((l) => ({ ...l })), rowCount: rows.length };
      }
      if (/^SELECT l\.employee_id, e\.first_name, e\.last_name, l\.net_cents/.test(sql)) {
        const bad = db.runLines.filter((l) => l.run_id === params[0] && l.user_sub === params[1] && Number(l.net_cents) < 0);
        return { rows: bad, rowCount: bad.length };
      }
      if (/^SELECT COALESCE\(SUM\(l\.fica_taxable_cents\)/.test(sql)) return { rows: [{ wages: 0, deferral: 0, supplemental: 0 }], rowCount: 1 };
      if (/^SELECT \* FROM payroll_deduction_elections WHERE user_sub=\$1 AND employee_id=\$2 ORDER BY code/.test(sql)) {
        const rows = db.elections.filter((e) => e.user_sub === params[0] && e.employee_id === params[1]);
        return { rows: rows.map((e) => ({ ...e })), rowCount: rows.length };
      }
      if (/^SELECT \* FROM payroll_deduction_elections WHERE user_sub = \$1 AND employee_id = \$2 AND active = true/.test(sql)) {
        const rows = db.elections.filter((e) => e.user_sub === params[0] && e.employee_id === params[1] && e.active);
        return { rows: rows.map((e) => ({ ...e })), rowCount: rows.length };
      }
      if (/^SELECT arrears_cents FROM payroll_deduction_elections/.test(sql)) {
        const byEl = /election_id = \$3/.test(sql);
        const found = db.elections.find((e) => e.user_sub === params[0] && e.employee_id === params[1] && e.active && (byEl ? e.election_id === params[2] : e.code === params[2]));
        return { rows: found ? [{ arrears_cents: found.arrears_cents }] : [], rowCount: found ? 1 : 0 };
      }
      if (/^SELECT \* FROM payroll_deduction_elections WHERE user_sub = \$1 AND employee_id = \$2/.test(sql)) {
        const byEl = /election_id = \$3/.test(sql);
        const found = db.elections.find((e) => e.user_sub === params[0] && e.employee_id === params[1] && (byEl ? e.election_id === params[2] : e.code === params[2]));
        return { rows: found ? [{ ...found }] : [], rowCount: found ? 1 : 0 };
      }
      if (/^INSERT INTO payroll_run_lines \(run_id, employee_id, user_sub, hours, ot_hours/.test(sql) && /SELECT \$1, employee_id/.test(sql)) {
        const [voidRunId, origRunId, sub] = params;
        const orig = db.runLines.filter((l) => l.run_id === origRunId && l.user_sub === sub);
        for (const l of orig) db.runLines.push({ ...l, run_id: voidRunId, gross_cents: -l.gross_cents, net_cents: -l.net_cents });
        return { rows: [], rowCount: orig.length };
      }
      if (/^INSERT INTO payroll_run_lines/.test(sql)) {
        const [runId, empId, sub] = params;
        const idx = db.runLines.findIndex((l) => l.run_id === runId && l.employee_id === empId && l.user_sub === sub);
        const row = {
          ...(idx >= 0 ? db.runLines[idx] : {}),
          run_id: runId, employee_id: empId, user_sub: sub,
          gross_cents: Number(params[12]), fit_cents: Number(params[18]), ss_cents: Number(params[21]),
          medicare_cents: Number(params[22]), state_cents: Number(params[24]), pretax_cents: Number(params[28]),
          posttax_cents: Number(params[29]), net_cents: Number(params[30]), garnishment_cents: Number(params[35]),
        };
        if (idx >= 0) db.runLines[idx] = row; else db.runLines.push(row);
        return { rows: [], rowCount: 1 };
      }
      if (/^DELETE FROM payroll_line_deductions/.test(sql)) {
        db.lineDeductions = db.lineDeductions.filter((d) => !(d.user_sub === params[0] && d.run_id === params[1] && d.employee_id === params[2]));
        return { rows: [], rowCount: 1 };
      }
      if (/^INSERT INTO payroll_line_deductions/.test(sql)) {
        const rec = {
          deduction_id: params[0], user_sub: params[1], run_id: params[2], employee_id: params[3],
          code: params[4], requested_cents: Number(params[5]), applied_cents: Number(params[6]),
          arrears_added_cents: Number(params[7]), reason: params[8], election_id: params[9],
          prior_arrears_cents: params.length > 10 ? params[10] : null,
        };
        db.lineDeductions.push(rec);
        return { rows: [rec], rowCount: 1 };
      }
      if (/^UPDATE payroll_line_deductions SET prior_arrears_cents/.test(sql)) {
        const row = db.lineDeductions.find((d) => d.user_sub === params[0] && d.deduction_id === params[1]);
        if (row) row.prior_arrears_cents = Number(params[2]);
        return { rows: [], rowCount: row ? 1 : 0 };
      }
      if (/^SELECT deduction_id, employee_id, code/.test(sql) && /FROM payroll_line_deductions/.test(sql)) {
        const rows = db.lineDeductions.filter((d) => d.user_sub === params[0] && d.run_id === params[1]);
        return { rows: rows.map((d) => ({ ...d })), rowCount: rows.length };
      }
      if (/^UPDATE payroll_runs SET status = 'paid'/.test(sql)) {
        const run = db.runs.find((r) => r.run_id === params[0] && r.user_sub === params[1] && r.status === 'draft');
        if (!run) return { rows: [], rowCount: 0 };
        run.status = 'paid'; run.approved_by = params[2];
        return { rows: [{ ...run }], rowCount: 1 };
      }
      if (/^UPDATE payroll_deduction_elections SET ytd_cents = ytd_cents \+ \$4/.test(sql)) {
        const byEl = /election_id = \$3/.test(sql);
        const el = db.elections.find((e) => e.user_sub === params[0] && e.employee_id === params[1] && e.active && (byEl ? e.election_id === params[2] : e.code === params[2]));
        if (el) { el.ytd_cents += Number(params[3]); el.lifetime_cents += Number(params[3]); el.arrears_cents = Number(params[4]); }
        return { rows: el ? [{ ...el }] : [], rowCount: el ? 1 : 0 };
      }
      if (/^UPDATE payroll_deduction_elections SET ytd_cents = \$4, lifetime_cents = \$5, arrears_cents = \$6/.test(sql)) {
        const el = db.elections.find((e) => e.user_sub === params[0] && e.employee_id === params[1] && e.election_id === params[2]);
        if (el) { el.ytd_cents = Number(params[3]); el.lifetime_cents = Number(params[4]); el.arrears_cents = Number(params[5]); }
        return { rows: el ? [{ ...el }] : [], rowCount: el ? 1 : 0 };
      }
      if (/^INSERT INTO payroll_runs \(run_id, user_sub/.test(sql) && /'void'/.test(sql)) {
        const voidRun = {
          run_id: params[0], user_sub: params[1], period_start: params[2], period_end: params[3],
          pay_date: params[4], pay_frequency: params[5], status: 'paid', kind: 'void',
          corrects_run_id: params[6], approved_by: params[7], note: params[8], created_at: '2026-06-20T12:00:00Z',
        };
        db.runs.push(voidRun);
        return { rows: [{ ...voidRun }], rowCount: 1 };
      }
      if (/^SELECT l\.employee_id, l\.net_cents, e\.pay_method/.test(sql)) {
        const rows = db.runLines.filter((l) => l.user_sub === params[0] && l.run_id === params[1] && Number(l.net_cents) !== 0)
          .map((l) => ({ employee_id: l.employee_id, net_cents: l.net_cents, pay_method: 'check' }));
        return { rows, rowCount: rows.length };
      }
      if (/^INSERT INTO payroll_payments/.test(sql)) { db.payments.push(params); return { rows: [], rowCount: 1 }; }
      if (/^INSERT INTO payroll_audit/.test(sql)) { db.audits.push(params); return { rows: [], rowCount: 1 }; }
      if (/FROM payroll_line_deductions d JOIN payroll_runs r/.test(sql) && /voided_by_run_id/.test(sql)) {
        const [sub, from, to] = params;
        const rows = [];
        for (const d of db.lineDeductions.filter((x) => x.user_sub === sub)) {
          if (!['GARN_SUPPORT', 'GARN_LEVY', 'GARN_STUDENT', 'GARN_CREDITOR'].includes(d.code)) continue;
          const r = db.runs.find((x) => x.run_id === d.run_id && x.user_sub === sub);
          if (!r || r.status !== 'paid' || r.kind === 'void' || r.pay_date < from || r.pay_date > to) continue;
          const e = db.employees.find((x) => x.employee_id === d.employee_id && x.user_sub === sub);
          const el = db.elections.find((x) => x.election_id === d.election_id && x.user_sub === sub);
          const voidRow = db.runs.find((x) => x.corrects_run_id === r.run_id && x.user_sub === sub && x.kind === 'void');
          rows.push({
            deduction_id: d.deduction_id, run_id: d.run_id, employee_id: d.employee_id, code: d.code,
            requested_cents: d.requested_cents, applied_cents: d.applied_cents, arrears_added_cents: d.arrears_added_cents,
            election_id: d.election_id, pay_date: r.pay_date, period_start: r.period_start, period_end: r.period_end,
            first_name: e?.first_name || '', last_name: e?.last_name || '',
            payee: el?.payee || '', case_number: el?.case_number || '',
            order_amount_cents: el?.amount_cents ?? null, order_ytd_cents: el?.ytd_cents ?? 0,
            order_lifetime_cents: el?.lifetime_cents ?? 0, order_arrears_cents: el?.arrears_cents ?? 0,
            voided_by_run_id: voidRow ? voidRow.run_id : null,
          });
        }
        return { rows, rowCount: rows.length };
      }
      return { rows: [], rowCount: 0 };
    },
  };
}

function startServer(pool) {
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use((req, _res, next) => { req.oidc = { user: { sub: SUB } }; next(); });
  const platformRoot = process.env.OSHAL_PLATFORM_ROOT || '';
  if (platformRoot && fs.existsSync(path.join(platformRoot, 'src/shared/ui'))) {
    app.use('/shared/ui', express.static(path.join(platformRoot, 'src/shared/ui')));
  } else {
    app.get('/shared/ui/css/surface-themes.css', (_req, res) => res.type('text/css').send(''));
    app.get('/shared/ui/css/app-view.css', (_req, res) => res.type('text/css').send(''));
    app.get('/shared/ui/js/surface-theme.js', (_req, res) => res.type('application/javascript').send(''));
    app.get('/shared/ui/js/app-view.js', (_req, res) => res.type('application/javascript').send('window.AppView={active:()=>false,boot:()=>{}};'));
  }
  if (platformRoot && fs.existsSync(path.join(platformRoot, 'src/pages/cockpit/css/themes'))) {
    app.use('/cockpit/css/themes', express.static(path.join(platformRoot, 'src/pages/cockpit/css/themes')));
  }
  app.get('/cockpit/css/themes/:file', (_req, res) => res.type('text/css').send(''));
  app.get('/fonts/codicon.css', (_req, res) => res.type('text/css').send(''));
  app.get('/cockpit/js/app-workflows.js', (_req, res) => res.type('application/javascript').send('export function mountConnectedActions(){return Promise.resolve();}'));
  app.get('/api/trial/status', (_req, res) => res.json({ active: false }));
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  app.use('/api/payroll', createPayrollRoutes({ pool, appPackageDir: pkgDir }));
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, origin: `http://127.0.0.1:${addr.port}` });
    });
  });
}

async function runViewportScenario(browser, viewport, label) {
  const pool = makeBrowserPool();
  const { server, origin } = await startServer(pool);
  const phone = viewport.width < 600;
  const context = await browser.newContext({ viewport, isMobile: phone, hasTouch: phone });
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => pageErrors.push(e.message));

  try {
    await page.goto(`${origin}/api/payroll/`, { waitUntil: 'networkidle' });
    await page.locator('#empList').getByText('Jordan Vale').waitFor();

    // 1. Open employee orders and verify starting balances render.
    await page.locator('#empList a', { hasText: 'orders' }).click();
    await page.locator('#ordersList').getByText('Florida SDU').waitFor();
    const initialOrdersText = await page.locator('#ordersList').innerText();
    assert.match(initialOrdersText, /YTD \$400\.00/);
    assert.match(initialOrdersText, /arrears \$150\.00/);
    assert.match(initialOrdersText, /YTD \$300\.00/);
    assert.match(initialOrdersText, /remaining \$4,100\.00/);

    // 2. Approve the draft run via Run payroll tab.
    await page.locator(phone ? '[data-phone-tab="runs"]' : '#tab-runs').click();
    await page.locator('#runList a', { hasText: 'open' }).click();
    await page.locator('#runDetail').getByRole('button', { name: 'Approve & record' }).waitFor();
    page.once('dialog', async (d) => d.accept());
    await page.locator('#runDetail').getByRole('button', { name: 'Approve & record' }).click();
    await page.locator('#runDetail .chip.paid').waitFor();

    // 3. Check Reports -> Garnishment remittance shows both orders with payee & case number.
    await page.locator(phone ? '[data-phone-tab="reports"]' : '#tab-reports').click();
    await page.locator('#loadRemitBtn').click();
    await page.locator('#remitSummary').waitFor();
    const paidSchedule = await page.locator('#remitScheduleTable').innerText();
    assert.match(paidSchedule, /2026-06-19/);
    assert.match(paidSchedule, /Florida SDU/);
    assert.match(paidSchedule, /FL-2026-88412/);
    assert.match(paidSchedule, /IRS Cincinnati/);
    assert.match(paidSchedule, /668W-2026-901/);
    assert.equal(await page.locator('#copyRemitCsvBtn').isDisabled(), false);
    const csvText = await page.locator('#remitCsvText').inputValue();
    assert.match(csvText, /2026-06-19,Jordan Vale,Child \/ spousal support,Florida SDU,FL-2026-88412/);
    assert.match(csvText, /2026-06-19,Jordan Vale,Federal tax levy,IRS Cincinnati,668W-2026-901/);

    // Verify zero horizontal overflow & >= 44px button heights on Reports tab.
    const overflowPaid = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.equal(overflowPaid, 0, `${label}: zero horizontal overflow on Reports remittance view`);
    const btnHeights = await page.locator('#remitPanel button').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
    assert.ok(btnHeights.every((h) => h >= 44), `${label}: remittance buttons >= 44px tall (got ${btnHeights.join(', ')})`);

    // 4. Void the paid run and verify balances restored & remittance updated.
    await page.locator(phone ? '[data-phone-tab="runs"]' : '#tab-runs').click();
    await page.locator('#runList a', { hasText: 'open' }).first().click();
    await page.locator('#runDetail').getByRole('button', { name: 'Void this run' }).waitFor();
    const onVoidDialog = async (d) => {
      if (d.type() === 'prompt') await d.accept('Voiding test run');
      else await d.accept();
    };
    page.on('dialog', onVoidDialog);
    const voidDone = page.waitForResponse((res) => res.url().includes('/void') && res.request().method() === 'POST');
    await page.locator('#runDetail').getByRole('button', { name: 'Void this run' }).click();
    const voidRes = await voidDone;
    page.off('dialog', onVoidDialog);
    assert.equal(voidRes.status(), 200);
    await page.locator('#msg').filter({ hasText: /Run voided/ }).waitFor();

    // Check Employees -> orders balances are back at exact starting values.
    await page.locator(phone ? '[data-phone-tab="employees"]' : '#tab-employees').click();
    await page.locator('#empList a', { hasText: 'orders' }).click();
    await page.locator('#ordersList').getByText('YTD $400.00').waitFor();
    const afterVoidOrdersText = await page.locator('#ordersList').innerText();
    assert.match(afterVoidOrdersText, /YTD \$400\.00/);
    assert.match(afterVoidOrdersText, /arrears \$150\.00/);
    assert.match(afterVoidOrdersText, /YTD \$300\.00/);
    assert.match(afterVoidOrdersText, /remaining \$4,100\.00/);

    // Check Reports -> Garnishment remittance excludes voided by default and marks voided when toggled on.
    await page.locator(phone ? '[data-phone-tab="reports"]' : '#tab-reports').click();
    await page.locator('#loadRemitBtn').click();
    await page.locator('#remitEmpty').waitFor();
    assert.match(await page.locator('#remitEmpty').innerText(), /No garnishment withholdings/);

    await page.locator('#remitIncludeVoided').check();
    await page.locator('#loadRemitBtn').click();
    await page.locator('#remitSummary').waitFor();
    assert.match(await page.locator('#remitSummary').innerText(), /Total to remit: \$0\.00/);
    assert.equal(await page.locator('#remitScheduleTable .chip.void').count(), 2);

    const overflowEnd = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.equal(overflowEnd, 0, `${label}: zero horizontal overflow after voided toggle`);
    assert.deepEqual(consoleErrors, [], `${label}: zero console errors`);
    assert.deepEqual(pageErrors, [], `${label}: zero page errors`);
  } finally {
    await context.close();
    await new Promise((r) => server.close(r));
  }
}

test('Payroll Backlog Item 7 E2E in real Chromium at 1440x900 desktop and 412x915 phone', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    await runViewportScenario(browser, { width: 1440, height: 900 }, 'desktop 1440x900');
    await runViewportScenario(browser, { width: 412, height: 915 }, 'phone 412x915');
  } finally {
    await browser.close();
  }
});
