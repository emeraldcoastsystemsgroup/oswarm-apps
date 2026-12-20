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
    encryptField: async (_sub, v) => (v === null || v === undefined ? null : `enc:${v}`),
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
  const filings = [];
  const empId = 'emp-fl-1';
  const company = {
    user_sub: 'demo-owner', company_name: 'Emerald Coast Studio LLC', state_code: 'FL',
    pay_frequency: 'biweekly', depositor_status: 'semiweekly', suta_rate_pct: 2.7,
    suta_wage_base_cents: 700_000, futa_credit_reduction_pct: 0, workweek_start_day: 0, workweek_start_time: '00:00',
  };
  const employees = [
    {
      employee_id: empId, user_sub: 'demo-owner', first_name: 'Elena', last_name: 'Vega', name_prefix: 'Ms.',
      occupation: 'Production Lead', address_line1: '100 Gulf Shore Dr', city: 'Tampa', postal_code: '32541',
      birth_date: '1991-04-10', comp_type: 'hourly', hourly_rate_cents: 2_500, annual_salary_cents: 0,
      work_state: 'FL', filing_status: 'single', active: true, ssn_last4: '6789',
    },
    {
      employee_id: 'emp-fl-2', user_sub: 'demo-owner', first_name: 'Marcus', last_name: 'Cole', name_prefix: 'Mr.',
      occupation: 'Technician', address_line1: '200 Harbor Blvd', city: 'Tampa', postal_code: '32541',
      birth_date: '1988-09-12', comp_type: 'hourly', hourly_rate_cents: 2_200, annual_salary_cents: 0,
      work_state: 'FL', filing_status: 'single', active: true, ssn_last4: '4321',
    },
  ];

  return {
    async query(rawSql, params = []) {
      const sql = String(rawSql).replace(/\s+/g, ' ').trim();
      if (/FROM payroll_company/.test(sql)) return { rows: [{ ...company }], rowCount: 1 };
      if (/FROM payroll_employees WHERE employee_id = \$1/.test(sql)) {
        const hit = employees.find((e) => e.employee_id === params[0]);
        return { rows: hit ? [{ ...hit }] : [], rowCount: hit ? 1 : 0 };
      }
      if (/FROM payroll_employees/.test(sql)) return { rows: employees.map((e) => ({ ...e })), rowCount: employees.length };
      if (/FROM payroll_runs WHERE user_sub/.test(sql)) return { rows: [], rowCount: 0 };
      if (/COUNT\(DISTINCT l\.employee_id\)/.test(sql)) return { rows: [{ m1: '2', m2: '2', m3: '2' }], rowCount: 1 };
      if (/SUM\(l\.suta_cents\)/.test(sql)) return { rows: [{ suta: 18_900 }], rowCount: 1 };
      if (/quarter_gross/.test(sql)) {
        return {
          rows: [
            { employee_id: empId, first_name: 'Elena', last_name: 'Vega', ssn_last4: '6789', quarter_gross: 400_000, prior_gross: 0 },
            { employee_id: 'emp-fl-2', first_name: 'Marcus', last_name: 'Cole', ssn_last4: '4321', quarter_gross: 400_000, prior_gross: 400_000 },
          ],
          rowCount: 2,
        };
      }
      if (/SELECT l\.\*, r\.kind, r\.pay_date/.test(sql)) {
        return {
          rows: [{
            run_id: 'run-q2-1', employee_id: empId, kind: 'regular', pay_date: '2026-05-15',
            period_start: '2026-05-01', period_end: '2026-05-14', uses_earning_rows: true,
            gross_cents: 120_000, net_cents: 96_000, fit_cents: 12_000, ss_cents: 7_440,
            medicare_cents: 1_740, addl_medicare_cents: 0, state_cents: 0,
            reimbursement_cents: 0, pretax_cents: 2_820, posttax_cents: 0,
          }],
          rowCount: 1,
        };
      }
      if (/FROM payroll_line_earnings/.test(sql)) {
        return {
          rows: [
            { code: 'REG', hours: 8, rate_cents: 2_500, amount_cents: 20_000, workweek: 1, work_date: '2026-05-04' },
            { code: 'REG', hours: 10, rate_cents: 2_500, amount_cents: 25_000, workweek: 1, work_date: '2026-05-05' },
            { code: 'REG', hours: 10, rate_cents: 2_500, amount_cents: 25_000, workweek: 1, work_date: '2026-05-06' },
            { code: 'REG', hours: 10, rate_cents: 2_500, amount_cents: 25_000, workweek: 1, work_date: '2026-05-07' },
            { code: 'REG', hours: 8, rate_cents: 2_500, amount_cents: 20_000, workweek: 1, work_date: '2026-05-08' },
            { code: 'OTP', hours: 0, rate_cents: 0, amount_cents: 7_500, workweek: 1, work_date: '2026-05-04' },
          ],
          rowCount: 6,
        };
      }
      if (/FROM payroll_line_deductions/.test(sql)) return { rows: [], rowCount: 0 };
      if (/^SELECT filing_id, period, totals/.test(sql)) {
        const owned = filings.filter((f) => f.user_sub === params[0] && f.period === params[1]);
        return { rows: owned.map((f) => ({ ...f })), rowCount: owned.length };
      }
      if (/^INSERT INTO payroll_filings/.test(sql)) {
        const rec = { filing_id: params[0], user_sub: params[1], kind: 'rt6', period: params[2], totals: params[3], note: params[4], produced_by: params[5], produced_at: '2026-08-15T12:00:00Z' };
        filings.push(rec);
        return { rows: [rec], rowCount: 1 };
      }
      if (/^DELETE FROM payroll_filings/.test(sql)) {
        const idx = filings.findIndex((f) => f.filing_id === params[0] && f.user_sub === params[1]);
        if (idx < 0) return { rows: [], rowCount: 0 };
        const [removed] = filings.splice(idx, 1);
        return { rows: [removed], rowCount: 1 };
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

async function openModule(page, phone, name) {
  if (!phone) {
    await page.locator(`#tab-${name}`).click();
    return;
  }
  const direct = page.locator(`#phoneNavBar .phone-nav-btn[data-phone-tab="${name}"]`);
  if (await direct.count()) {
    await direct.click();
    return;
  }
  await page.locator('#phoneMoreBtn').click();
  await page.locator(`[data-more-tab="${name}"]`).click();
}

async function runViewport(browser, viewport, label) {
  const { server, baseUrl } = await startServer();
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  const unexpectedDialogs = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('dialog', (d) => { unexpectedDialogs.push(d.message()); d.dismiss(); });

  try {
    await page.goto(`${baseUrl}/api/payroll/`, { waitUntil: 'networkidle' });
    const phone = viewport.width < 600;

    // 1. Pay & file -> FL RT-6 with late filing date + installment election.
    await openModule(page, phone, 'filing');
    await page.locator('#fYear').fill('2026');
    await page.locator('#fQtr').selectOption('2');
    await page.locator('#rt6FiledOn').fill('2026-08-15');
    await page.locator('#rt6Installment').check();
    await page.locator('#loadRt6Btn').click();

    await page.locator('#rt6Summary').waitFor();
    const summaryText = await page.locator('#rt6Summary').innerText();
    assert.match(summaryText, /\$8,000\.00/, `${label}: gross $8,000.00`);
    assert.match(summaryText, /\$7,000\.00/, `${label}: $7,000 capped taxable`);
    assert.match(summaryText, /\$1,000\.00/, `${label}: $1,000 excess`);

    // Line 1 monthly 12th-of-month table + Q2 3-installment schedule + RT-6A wage detail & CSV.
    const monthlyText = await page.locator('#rt6MonthlyTable').innerText();
    assert.match(monthlyText, /2026-04-12/);
    assert.match(monthlyText, /2026-05-12/);
    assert.match(monthlyText, /2026-06-12/);

    const instText = await page.locator('#rt6InstallmentTable').innerText();
    assert.match(instText, /2026-07-31/);
    assert.match(instText, /2026-10-31/);
    assert.match(instText, /2026-12-31/);
    assert.match(instText, /\$5\.00 annual installment fee/);

    const rt6Csv = await page.locator('#rt6CsvText').inputValue();
    assert.match(rt6Csv, /Vega, Elena/);
    assert.match(rt6Csv, /\*\*\*-\*\*-6789/);

    // Record manual RT-6 filing confirmation via accessible dialog, then remove it cleanly.
    await page.locator('#openRt6RecordBtn').click();
    await page.locator('#rt6RecordDialog').waitFor({ state: 'visible' });
    await page.locator('#rt6_conf').fill('FL-RT6-2026Q2-881');
    await page.locator('#rt6_saveBtn').click();
    await page.locator('#rt6Summary').getByText(/FL-RT6-2026Q2-881/).waitFor();
    await page.locator('#removeRt6FilingBtn').click();
    await page.locator('#openRt6RecordBtn').waitFor();

    const overflowFiling = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.equal(overflowFiling, 0, `${label}: zero horizontal overflow on Pay & file RT-6`);

    // 2. Reports -> FLSA payroll record summary KPI strip + CSV export.
    await openModule(page, phone, 'reports');
    await page.locator('#flsaFrom').fill('2026-01-01');
    await page.locator('#flsaTo').fill('2026-12-31');
    await page.locator('#loadFlsaBtn').click();
    await page.locator('#flsaSummary').waitFor();
    const flsaSummaryText = await page.locator('#flsaSummary').innerText();
    assert.match(flsaSummaryText, /46/, `${label}: 46 total workweek hours`);
    assert.match(flsaSummaryText, /\$75\.00/, `${label}: $75.00 overtime premium`);
    assert.match(flsaSummaryText, /2029-05-15/, `${label}: 3-year keep-until retention date`);
    assert.equal(await page.locator('#copyFlsaCsvBtn').isDisabled(), false);
    const flsaCsv = await page.locator('#flsaCsvText').inputValue();
    assert.match(flsaCsv, /Ms\. Elena Vega/);
    assert.match(flsaCsv, /2026-05-15/);

    const overflowReports = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.equal(overflowReports, 0, `${label}: zero horizontal overflow on Reports FLSA`);
    assert.deepEqual(unexpectedDialogs, [], `${label}: zero native browser prompt/confirm dialogs`);
    assert.deepEqual(consoleErrors, [], `${label}: zero console errors`);
    assert.deepEqual(pageErrors, [], `${label}: zero page errors`);
  } finally {
    await context.close();
    await new Promise((r) => server.close(r));
  }
}

test('Payroll Backlog Items 3 & 16 E2E in real Chromium at 1440x900 desktop and 412x915 phone', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    await runViewport(browser, { width: 1440, height: 900 }, 'desktop 1440x900');
    await runViewport(browser, { width: 412, height: 915 }, 'phone 412x915');
  } finally {
    await browser.close();
  }
});
