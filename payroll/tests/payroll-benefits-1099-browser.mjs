import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');
const platformRoot = process.env.OSHAL_PLATFORM_ROOT || path.resolve(repoRoot, '../oshal-kernel/platform');
const require = createRequire(import.meta.url);
const Module = require('node:module');
const toolchainRequire = createRequire(path.resolve(repoRoot, 'scripts/toolchain/package.json'));
const express = toolchainRequire('express');
const { chromium } = toolchainRequire('playwright');

const STUBS = {
  '@/shared/logger': { createChildLogger: () => ({ error() {}, warn() {}, info() {}, debug() {} }) },
  '@/shared/services/database': { buildOwnerRlsPolicyStatements: () => [], runRuntimeSchemaBootstrap: async () => {} },
  '@/features/personal-data': {
    isEncrypted: (v) => typeof v === 'string' && v.startsWith('enc:'),
    encryptField: async (_sub, v) => (v == null ? null : `enc:${v}`),
    decryptField: async (_sub, v) => (typeof v === 'string' && v.startsWith('enc:') ? v.slice(4) : v),
  },
  '@/shared/security/explicit-write-confirmation': {
    hasExplicitWriteConfirmation: (b) => !!b && typeof b === 'object' && b.confirm === true,
    confirmationRequiredPayload: (guard, action) => ({ error: 'confirmation_required', guard, message: `${action} requires confirm: true.` }),
  },
};
const origLoad = Module._load;
Module._load = function (r, ...rest) {
  if (Object.prototype.hasOwnProperty.call(STUBS, r)) return STUBS[r];
  if (r === 'express') return express;
  return origLoad.call(this, r, ...rest);
};
const { createPayrollRoutes } = require('../routes/payroll-routes.js');

function buildFixturePool() {
  const company = {
    user_sub: 'demo-owner', company_name: 'Emerald Coast Studio LLC', legal_name: 'Emerald Coast Studio LLC',
    ein_last4: '4321', state_code: 'FL', pay_frequency: 'biweekly', depositor_status: 'semiweekly',
    suta_rate_pct: 2.7, suta_wage_base_cents: 700_000, futa_credit_reduction_pct: 0,
    workweek_start_day: 0, workweek_start_time: '00:00',
  };
  const employees = [
    { employee_id: 'emp-w2', user_sub: 'demo-owner', first_name: 'Elena', last_name: 'Vega', worker_type: 'w2', comp_type: 'hourly', hourly_rate_cents: 3500, annual_salary_cents: 0, work_state: 'FL', state_code: 'FL', filing_status: 'single', status: 'active', ssn_last4: '6789', address_line1: '10 Main St', city: 'Pensacola', postal_code: '32501', pto_balance_hours: 0, sick_balance_hours: 0 },
    { employee_id: 'emp-1099', user_sub: 'demo-owner', first_name: 'Marcus', last_name: 'Chen', worker_type: '1099', comp_type: 'hourly', hourly_rate_cents: 0, annual_salary_cents: 0, work_state: 'FL', state_code: 'FL', filing_status: 'single', status: 'active', ssn_last4: '', address_line1: '22 Bay Blvd', city: 'Pensacola', postal_code: '32501', pto_balance_hours: 0, sick_balance_hours: 0 },
  ];
  const runs = [
    { run_id: 'run-paid-1', user_sub: 'demo-owner', kind: 'regular', status: 'paid', period_start: '2026-01-01', period_end: '2026-01-14', pay_date: '2026-01-16', total_gross_cents: 280000, total_net_cents: 235000, total_employer_tax_cents: 22000, line_count: 1 },
  ];
  const runLines = [{ run_id: 'run-paid-1', user_sub: 'demo-owner', employee_id: 'emp-w2', regular_hours: 80, ot_hours: 0 }];
  const policies = [];
  const ledger = [];
  const contractorPayments = [];

  return {
    async query(rawSql, params = []) {
      const sql = String(rawSql).replace(/\s+/g, ' ').trim();
      if (/FROM payroll_company/.test(sql)) return { rows: [{ ...company }], rowCount: 1 };
      if (/FROM payroll_employees WHERE user_sub = \$1 AND employee_id = \$2/.test(sql)) {
        const hit = employees.find((e) => e.user_sub === params[0] && e.employee_id === params[1]);
        return { rows: hit ? [{ ...hit }] : [] };
      }
      if (/UPDATE payroll_employees SET pto_balance_hours/.test(sql)) {
        const hit = employees.find((e) => e.user_sub === params[0] && e.employee_id === params[1]);
        if (hit) hit.pto_balance_hours = params[2];
        return { rows: [], rowCount: hit ? 1 : 0 };
      }
      if (/FROM payroll_employees/.test(sql)) return { rows: employees.map((e) => ({ ...e })) };
      if (/FROM payroll_runs WHERE user_sub = \$1 AND run_id = \$2/.test(sql)) {
        const hit = runs.find((r) => r.user_sub === params[0] && r.run_id === params[1]);
        return { rows: hit ? [{ ...hit }] : [] };
      }
      if (/FROM payroll_runs/.test(sql)) return { rows: runs.map((r) => ({ ...r })) };
      if (/FROM payroll_run_lines WHERE user_sub = \$1 AND run_id = \$2/.test(sql)) return { rows: runLines };
      if (/FROM payroll_line_earnings/.test(sql)) return { rows: [] };
      if (/FROM payroll_leave_policies p JOIN payroll_employees/.test(sql)) {
        return { rows: policies.map((p) => { const e = employees.find((x) => x.employee_id === p.employee_id); return { ...p, employee_name: `${e.first_name} ${e.last_name}` }; }) };
      }
      if (/FROM payroll_leave_policies WHERE user_sub = \$1 AND employee_id = \$2 AND leave_type = \$3/.test(sql)) {
        const hit = policies.find((p) => p.employee_id === params[1] && p.leave_type === params[2]);
        return { rows: hit ? [{ ...hit }] : [] };
      }
      if (/FROM payroll_leave_policies WHERE user_sub = \$1 AND policy_id = \$2/.test(sql)) {
        const hit = policies.find((p) => p.policy_id === params[1]);
        return { rows: hit ? [{ ...hit }] : [] };
      }
      if (/FROM payroll_leave_policies WHERE user_sub = \$1 AND active = true/.test(sql)) return { rows: policies.map((p) => ({ ...p })) };
      if (/^INSERT INTO payroll_leave_policies/.test(sql)) {
        policies.push({
          policy_id: params[0], user_sub: params[1], employee_id: params[2], leave_type: params[3],
          accrual_method: params[4], rate_ten_thousandths: params[5], annual_cap_hundredths: params[6],
          carryover_cap_hundredths: params[7], balance_hundredths: params[8],
          ytd_accrued_hundredths: 0, ytd_used_hundredths: 0, active: true,
        });
        return { rows: [], rowCount: 1 };
      }
      if (/^UPDATE payroll_leave_policies SET balance_hundredths/.test(sql)) {
        const hit = policies.find((p) => p.policy_id === params[1]);
        if (hit) { hit.balance_hundredths = params[2]; hit.ytd_accrued_hundredths = params[3]; hit.ytd_used_hundredths = params[4]; }
        return { rows: [], rowCount: hit ? 1 : 0 };
      }
      if (/FROM payroll_leave_ledger l JOIN payroll_employees/.test(sql)) {
        return { rows: ledger.map((x) => { const e = employees.find((m) => m.employee_id === x.employee_id); return { ...x, employee_name: `${e.first_name} ${e.last_name}` }; }) };
      }
      if (/SELECT policy_id FROM payroll_leave_ledger WHERE user_sub = \$1 AND run_id = \$2/.test(sql)) {
        return { rows: ledger.filter((x) => x.run_id === params[1]).map((x) => ({ policy_id: x.policy_id })) };
      }
      if (/^INSERT INTO payroll_leave_ledger/.test(sql)) {
        const hasRun = sql.includes('\'run_sync\'');
        ledger.push(hasRun
          ? { entry_id: params[0], user_sub: params[1], policy_id: params[2], employee_id: params[3], run_id: params[4], leave_type: params[5], entry_kind: 'run_sync', entry_date: params[6], hours_hundredths: params[7], balance_after_hundredths: params[8], note: params[9] }
          : { entry_id: params[0], user_sub: params[1], policy_id: params[2], employee_id: params[3], run_id: null, leave_type: params[4], entry_kind: params[5], entry_date: params[6], hours_hundredths: params[7], balance_after_hundredths: params[8], note: params[9] });
        return { rows: [], rowCount: 1 };
      }
      if (/FROM payroll_contractor_payments p JOIN payroll_employees/.test(sql)) {
        return { rows: contractorPayments.filter((p) => p.tax_year === params[1]).map((p) => { const e = employees.find((m) => m.employee_id === p.employee_id); return { ...p, contractor_name: `${e.first_name} ${e.last_name}` }; }) };
      }
      if (/FROM payroll_contractor_payments WHERE user_sub = \$1 AND payment_id = \$2/.test(sql)) {
        const hit = contractorPayments.find((p) => p.payment_id === params[1]);
        return { rows: hit ? [{ ...hit }] : [] };
      }
      if (/^INSERT INTO payroll_contractor_payments/.test(sql)) {
        contractorPayments.push({
          payment_id: params[0], user_sub: params[1], employee_id: params[2], tax_year: params[3],
          payment_date: params[4], gross_cents: params[5], fed_backup_wh_cents: params[6],
          method: params[7], reference_number: params[8], description: params[9], voided: false,
        });
        return { rows: [], rowCount: 1 };
      }
      if (/^UPDATE payroll_contractor_payments SET voided = true/.test(sql)) {
        const hit = contractorPayments.find((p) => p.payment_id === params[1]);
        if (hit) hit.voided = true;
        return { rows: [], rowCount: hit ? 1 : 0 };
      }
      return { rows: [], rowCount: 0 };
    },
  };
}

async function startServer() {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { req.oidc = { user: { sub: 'demo-owner' } }; next(); });
  app.use('/shared/ui', express.static(path.join(platformRoot, 'src/shared/ui')));
  app.use('/cockpit/css/themes', express.static(path.join(platformRoot, 'src/pages/cockpit/css/themes')));
  app.get('/cockpit/css/themes/:file', (_req, res) => res.type('text/css').send(''));
  app.get('/fonts/codicon.css', (_req, res) => res.type('text/css').send(''));
  app.get('/cockpit/js/app-workflows.js', (_req, res) => res.type('application/javascript').send('export async function mountConnectedActions(){return {destroy(){}};}'));
  app.get('/api/trial/status', (_req, res) => res.json({ active: false }));
  app.get('/favicon.ico', (_req, res) => res.sendStatus(204));
  app.use('/api/payroll', createPayrollRoutes({ pool: buildFixturePool(), appPackageDir: path.resolve(__dirname, '..') }));
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, baseUrl: `http://127.0.0.1:${server.address().port}` };
}

async function openTab(page, tab, phone) {
  if (!phone) { await page.locator(`#tab-${tab}`).click(); return; }
  if (tab === 'reports') { await page.locator('[data-phone-tab="reports"]').click(); return; }
  await page.locator('#phoneMoreBtn').click();
  await page.locator(`[data-more-tab="${tab}"]`).click();
}

async function runViewport(browser, viewport, label) {
  const { server, baseUrl } = await startServer();
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const consoleErrors = [], pageErrors = [], unexpectedDialogs = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('dialog', (d) => { unexpectedDialogs.push(d.message()); d.dismiss(); });

  try {
    await page.goto(`${baseUrl}/api/payroll/`, { waitUntil: 'networkidle' });
    const phone = viewport.width < 600;

    // 1. Reports -> Leave accrual policy, sync paid run (80h * 0.05 = +4.00h), record 2.00h usage -> 2.00h balance!
    await openTab(page, 'reports', phone);
    await page.locator('#openLeavePolicyBtn').click();
    await page.locator('#leavePolicyDialog').waitFor({ state: 'visible' });
    await page.locator('#lp_rate').fill('0.05');
    await page.locator('#lp_opening').fill('0');
    await page.locator('#lp_saveBtn').click();
    await page.locator('#leavePolicyTable').waitFor();
    assert.match(await page.locator('#leavePolicyTable').innerText(), /Elena Vega/);

    await page.locator('#syncLeaveRunBtn').click();
    await page.locator('#leaveLedgerTable').waitFor();
    assert.match(await page.locator('#leavePolicyTable').innerText(), /4\.00 h/, `${label}: run sync accrued 4.00 h`);

    await page.locator('#openLeaveEntryBtn').click();
    await page.locator('#leaveEntryDialog').waitFor({ state: 'visible' });
    await page.locator('#le_kind').selectOption('usage');
    await page.locator('#le_hours').fill('2');
    await page.locator('#le_note').fill('Dentist appointment');
    await page.locator('#le_saveBtn').click();
    await page.waitForFunction(() => (document.getElementById('leavePolicyTable')?.innerText || '').includes('2.00 h'));
    assert.match(await page.locator('#leaveCsvText').inputValue(), /Elena Vega,pto,per_hour,0\.05,80,120,4,2,2/);

    // 2. Pay & file -> Contractor 1099-NEC payment ($750 -> reportable + missing W-9 warning -> void -> below $600)!
    await openTab(page, 'filing', phone);
    await page.locator('#openNecPayBtn').click();
    await page.locator('#necPayDialog').waitFor({ state: 'visible' });
    await page.locator('#np_date').fill('2026-04-15');
    await page.locator('#np_gross').fill('750.00');
    await page.locator('#np_ref').fill('INV-401');
    await page.locator('#np_desc').fill('Brand design');
    await page.locator('#np_saveBtn').click();

    await page.locator('#necSummaryTable').waitFor();
    const necText = await page.locator('#necSummaryTable').innerText();
    assert.match(necText, /Marcus Chen/, `${label}: contractor listed`);
    assert.match(necText, /1099-NEC required/, `${label}: $750 crosses $600 threshold`);
    assert.match(necText, /Missing W-9 TIN/, `${label}: missing TIN flagged`);
    assert.match(await page.locator('#necCsvText').inputValue(), /2026,Marcus Chen,MISSING,1,750\.00,0\.00,0\.00,yes/);

    // Void the payment -> status drops to Below $600!
    await page.locator('#necPaymentsTable button[data-nec-void]').first().click();
    await page.waitForFunction(() => (document.getElementById('necSummaryTable')?.innerText || '').includes('Below $600'));
    assert.match(await page.locator('#necPaymentsTable').innerText(), /Voided/, `${label}: payment marked voided`);

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.equal(overflow, 0, `${label}: zero horizontal overflow`);
    assert.deepEqual(unexpectedDialogs, [], `${label}: zero native dialogs`);
    assert.deepEqual(consoleErrors, [], `${label}: zero console errors`);
    assert.deepEqual(pageErrors, [], `${label}: zero page errors`);
  } finally {
    await context.close();
    await new Promise((r) => server.close(r));
  }
}

test('Payroll Backlog Item 9 (Leave Accrual Ledger & Contractor 1099-NEC Worksheet) E2E in real Chromium at 1440x900 desktop and 412x915 phone', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    await runViewport(browser, { width: 1440, height: 900 }, 'desktop 1440x900');
    await runViewport(browser, { width: 412, height: 915 }, 'phone 412x915');
  } finally {
    await browser.close();
  }
});
