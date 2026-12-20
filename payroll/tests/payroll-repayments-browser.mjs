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
  const repayments = [];
  const empId = 'emp-repay-1';
  const company = {
    user_sub: 'demo-owner', company_name: 'Emerald Coast Studio LLC', legal_name: 'Emerald Coast Studio LLC',
    state_code: 'FL', pay_frequency: 'biweekly', depositor_status: 'semiweekly', suta_rate_pct: 2.7,
    suta_wage_base_cents: 700_000, futa_credit_reduction_pct: 0, workweek_start_day: 0, workweek_start_time: '00:00',
  };
  const employees = [{
    employee_id: empId, user_sub: 'demo-owner', first_name: 'Elena', last_name: 'Vega',
    comp_type: 'salary', annual_salary_cents: 8_000_000, hourly_rate_cents: 0,
    work_state: 'FL', filing_status: 'single', active: true, ssn_last4: '6789',
  }];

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
      if (/FROM payroll_repayments WHERE repayment_id = \$1/.test(sql)) {
        const hit = repayments.find((r) => r.repayment_id === params[0] && r.user_sub === params[1]);
        return { rows: hit ? [{ ...hit }] : [], rowCount: hit ? 1 : 0 };
      }
      if (/FROM payroll_repayments rp/.test(sql)) {
        const owned = repayments.filter((r) => r.user_sub === params[0]);
        return { rows: owned.map((r) => ({ ...r, first_name: 'Elena', last_name: 'Vega' })), rowCount: owned.length };
      }
      if (/^INSERT INTO payroll_repayments/.test(sql)) {
        const rec = {
          repayment_id: params[0], user_sub: params[1], employee_id: params[2], kind: params[3],
          original_tax_year: params[4], repayment_date: params[5], gross_repaid_cents: params[6],
          fit_withheld_cents: params[7], ss_wages_cents: params[8], ss_tax_cents: params[9],
          medicare_wages_cents: params[10], medicare_tax_cents: params[11], addl_medicare_tax_cents: params[12],
          fica_statement_obtained: params[13], box1_delta_cents: params[14], box2_delta_cents: params[15],
          box3_delta_cents: params[16], box4_delta_cents: params[17], box5_delta_cents: params[18],
          box6_delta_cents: params[19], employee_repays_cents: params[20], note: params[21],
          recorded_by: params[22], recorded_at: '2026-02-15T12:00:00Z',
        };
        repayments.push(rec);
        return { rows: [rec], rowCount: 1 };
      }
      if (/^DELETE FROM payroll_repayments/.test(sql)) {
        const idx = repayments.findIndex((r) => r.repayment_id === params[0] && r.user_sub === params[1]);
        if (idx < 0) return { rows: [], rowCount: 0 };
        const [removed] = repayments.splice(idx, 1);
        return { rows: [removed], rowCount: 1 };
      }
      if (/SUM\(l\.fit_taxable_cents\)/.test(sql)) {
        return { rows: [{ box1: 8_000_000, box2: 1_200_000, box3: 8_000_000, box4: 496_000, box5: 8_000_000, box6: 116_000 }], rowCount: 1 };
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

async function openFiling(page, phone) {
  if (!phone) {
    await page.locator('#tab-filing').click();
    return;
  }
  await page.locator('#phoneMoreBtn').click();
  await page.locator('[data-more-tab="filing"]').click();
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
    await openFiling(page, phone);

    // 1. Open accessible record repayment dialog, preview prior-year $4,000 repayment (2025 -> 2026).
    await page.locator('#openRepayBtn').click();
    await page.locator('#repayDialog').waitFor({ state: 'visible' });
    await page.locator('#rp_origYear').fill('2025');
    await page.locator('#rp_date').fill('2026-02-15');
    await page.locator('#rp_gross').fill('4000.00');
    await page.locator('#rp_fit').fill('600.00');
    await page.locator('#rp_ficaStmt').check();
    await page.locator('#rp_previewBtn').click();

    await page.locator('#repayPreviewBox').waitFor();
    const prevText = await page.locator('#repayPreviewBox').innerText();
    assert.match(prevText, /Prior-year \(Form W-2c\)/, `${label}: prior-year badge`);
    assert.match(prevText, /Box 1 delta: \$0\.00 \(unchanged/, `${label}: Box 1 unchanged`);
    assert.match(prevText, /IRC § 1341 claim-of-right eligible/, `${label}: claim-of-right notice`);

    // 2. Record prior-year repayment -> inspect table, W-2c worksheet, receipt, and CSV.
    await page.locator('#rp_saveBtn').click();
    await page.locator('#repayTable').waitFor();
    assert.match(await page.locator('#repayTable').innerText(), /Elena Vega/);
    assert.match(await page.locator('#repayTable').innerText(), /Prior-year \(W-2c\)/);

    await page.locator('#repayTable button[data-w2c-id]').first().click();
    await page.locator('#w2cTable').waitFor();
    const w2cText = await page.locator('#w2cTable').innerText();
    assert.match(w2cText, /Box 1.*\$80,000\.00.*\$80,000\.00.*\$0\.00.*unchanged/, `${label}: W-2c Box 1 untouched`);
    assert.match(w2cText, /Box 3.*\$80,000\.00.*\$76,000\.00/, `${label}: W-2c Box 3 reduced by $4,000`);
    assert.match(await page.locator('#repayReceipt').innerText(), /IRC § 1341/);
    assert.match(await page.locator('#repayCsvText').inputValue(), /Elena Vega,prior_year,2025,2026-02-15,4000\.00/);

    // 3. Remove recorded repayment cleanly.
    await page.locator('#repayTable button[data-repay-del]').first().click();
    await page.locator('#repayOut').getByText(/No overpayment repayments recorded/).waitFor();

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

test('Payroll Backlog Item 6 (Overpayment repayment across tax years / W-2c) E2E in real Chromium at 1440x900 desktop and 412x915 phone', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    await runViewport(browser, { width: 1440, height: 900 }, 'desktop 1440x900');
    await runViewport(browser, { width: 412, height: 915 }, 'phone 412x915');
  } finally {
    await browser.close();
  }
});
