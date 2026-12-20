/**
 * Headless Chromium E2E proof for Payroll Backlog Items 8 (Deposit schedule &
 * due dates) and 14 (Bank-holiday calendars) at BOTH 1440x900 desktop AND
 * 412x915 phone:
 *   1. Settings -> Lookback helper ($51,000 across 4 quarters -> Semiweekly -> Apply -> Save).
 *   2. Pay & file -> Federal tax deposits:
 *      - Holiday-shifted Memorial Day semiweekly deposit due Thursday 2026-05-28 (+1 day holiday allowance)
 *      - $100,000 One-Day next-day deposit rule (accumulated 2026-06-18 -> due Monday 2026-06-22 over Juneteenth)
 *      - Quarterly FUTA ($500 cumulative rule: Q1 $300 carries forward, Q2 $350 triggers $650 due 2026-07-31)
 *      - Record EFTPS confirmation via in-page <dialog> (zero browser prompt), verify paid chip + summary + CSV preview
 *      - Remove confirmation and verify status & remaining revert cleanly
 *   3. Settlement -> Banking calendar:
 *      - Check Christmas 2026-12-25 ("Will it fund?" -> shifted to 2026-12-24)
 *      - Dual holiday list ("Show holidays" -> 11 Fed vs 12 IRS + 2026-07-03 divergence)
 *      - Annual payday calendar preview ("Preview year paydays" -> holiday shifts + Fed-open/IRS-holiday badge + CSV)
 *   4. Strictly zero console errors, zero page errors, zero horizontal overflow, and >= 44px touch targets.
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
    encryptField: async (_sub, v) => (v == null ? null : `enc:${v}`),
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

const SUB = 'e2e-deposits-cal-owner';

function makePool() {
  const db = {
    company: {
      user_sub: SUB, company_name: 'Emerald Deposits E2E', pay_frequency: 'biweekly',
      state_code: 'FL', suta_rate_pct: 2.7, suta_wage_base_cents: 700000, futa_credit_reduction_pct: 0,
      shift_pay_date: true, depositor_status: 'monthly', workweek_start_day: 0, workweek_start_time: '00:00',
    },
    paydays: [
      { pay_date: '2026-02-20', liability: '120000', futa: '30000' },      // Q1 FUTA $300 -> carry forward
      { pay_date: '2026-05-22', liability: '450000', futa: '35000' },      // Fri before Memorial Day -> Thu 2026-05-28 (+1d holiday); Q2 FUTA $650 due 2026-07-31
      { pay_date: '2026-06-18', liability: '10500000', futa: '0' },        // $105k One-Day rule -> due Mon 2026-06-22 (Juneteenth Fri 2026-06-19)
    ],
    filings: [],
    audits: [],
  };

  return {
    db,
    async query(rawSql, params = []) {
      const sql = String(rawSql).replace(/\s+/g, ' ').trim();
      if (/^SELECT \* FROM payroll_company/.test(sql)) return { rows: [{ ...db.company }], rowCount: 1 };
      if (/^UPDATE payroll_company/.test(sql)) {
        if (/depositor_status=\$9/.test(sql)) {
          db.company.depositor_status = params[8];
          db.company.workweek_start_day = params[9];
        } else if (/company_name/.test(sql)) {
          db.company.company_name = String(params[1] || db.company.company_name);
        }
        return { rows: [{ ...db.company }], rowCount: 1 };
      }
      if (/^SELECT \* FROM payroll_employees/.test(sql)) return { rows: [], rowCount: 0 };
      if (/^SELECT r\.\*, COALESCE\(t\.n,0\)/.test(sql)) return { rows: [], rowCount: 0 };
      if (/FROM payroll_run_lines/.test(sql)) return { rows: db.paydays.map((p) => ({ ...p })), rowCount: db.paydays.length };
      if (/^SELECT filing_id, period, totals/.test(sql)) {
        const rows = db.filings.filter((f) => f.user_sub === params[0]);
        return { rows: rows.map((f) => ({ ...f })), rowCount: rows.length };
      }
      if (/^INSERT INTO payroll_filings/.test(sql)) {
        const rec = { filing_id: params[0], user_sub: params[1], kind: 'eftps_deposit', period: params[2], totals: params[3], note: params[4], produced_by: params[5], produced_at: '2026-05-28T12:00:00Z' };
        db.filings.push(rec);
        return { rows: [rec], rowCount: 1 };
      }
      if (/^DELETE FROM payroll_filings/.test(sql)) {
        const idx = db.filings.findIndex((f) => f.filing_id === params[0] && f.user_sub === params[1]);
        if (idx < 0) return { rows: [], rowCount: 0 };
        const [removed] = db.filings.splice(idx, 1);
        return { rows: [removed], rowCount: 1 };
      }
      if (/^INSERT INTO payroll_audit/.test(sql)) { db.audits.push(params); return { rows: [], rowCount: 1 }; }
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
    server.listen(0, '127.0.0.1', () => resolve({ server, origin: `http://127.0.0.1:${server.address().port}` }));
  });
}

async function openModule(page, phone, tab) {
  if (!phone) {
    await page.locator(`#tab-${tab}`).click();
    return;
  }
  if (['employees', 'runs', 'stubs', 'reports'].includes(tab)) {
    await page.locator(`[data-phone-tab="${tab}"]`).click();
    return;
  }
  await page.locator('#phoneMoreBtn').click();
  await page.locator(`[data-more-tab="${tab}"]`).click();
}

async function runViewport(browser, viewport, label) {
  const pool = makePool();
  const { server, origin } = await startServer(pool);
  const phone = viewport.width < 600;
  const context = await browser.newContext({ viewport, isMobile: phone, hasTouch: phone });
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  const unexpectedDialogs = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('dialog', async (d) => { unexpectedDialogs.push(d.message()); await d.dismiss(); });

  try {
    await page.goto(`${origin}/api/payroll/`, { waitUntil: 'networkidle' });

    // 1. Settings -> Lookback helper ($51,000 -> Semiweekly -> Save).
    await openModule(page, phone, 'settings');
    await page.locator('#lookbackBox summary').click();
    await page.locator('#lookbackBox').getByRole('button', { name: 'Show the quarters' }).click();
    await page.locator('#lbQ1').waitFor();
    await page.locator('#lbQ1').fill('12000');
    await page.locator('#lbQ2').fill('12000');
    await page.locator('#lbQ3').fill('12000');
    await page.locator('#lbQ4').fill('15000');
    await page.locator('#lbFields').getByRole('button', { name: 'Work it out' }).click();
    await page.locator('#lbOut').getByText(/semiweekly schedule depositor/i).waitFor();
    await page.locator('#lbOut').getByRole('button', { name: 'Use Semiweekly' }).click();
    assert.equal(await page.locator('#c_dep').inputValue(), 'semiweekly');
    await page.locator('#view-settings').getByRole('button', { name: 'Save settings' }).click();
    await page.locator('#msg').filter({ hasText: /Settings saved/ }).waitFor();

    // 2. Pay & file -> Federal tax deposits (holiday shifts + $100k next-day + FUTA + EFTPS confirmation dialog).
    await openModule(page, phone, 'filing');
    await page.locator('#depYear').fill('2026');
    await page.locator('#loadDepBtn').click();
    await page.locator('#depSummary').waitFor();
    const depText = await page.locator('#depTable').innerText();
    assert.match(depText, /2026-05-28/, `${label}: Memorial Day shifts May 22 due date to Thursday May 28`);
    assert.match(depText, /One extra day for a legal holiday/);
    assert.match(depText, /2026-06-22/, `${label}: $105k on Jun 18 rolls past Juneteenth (Jun 19) to Mon Jun 22`);
    const futaText = await page.locator('#futaTable').innerText();
    assert.match(futaText, /carry forward to Q2/i);
    assert.match(futaText, /\$650\.00/);
    assert.match(futaText, /2026-07-31/);

    // Record EFTPS confirmation via in-page native <dialog> (zero browser prompt!).
    await page.locator('#depTable button[data-record-key*="2026-05-22"]').click();
    await page.locator('#depositConfirmDialog[open]').waitFor();
    await page.locator('#dc_conf').fill('2026-EFTPS-55901');
    await page.locator('#dc_date').fill('2026-05-28');
    await page.locator('#dc_saveBtn').click();
    await page.locator('#depTable').getByText('2026-EFTPS-55901').waitFor();
    assert.match(await page.locator('#depSummary').innerText(), /Confirmed paid: \$4,500\.00/);
    assert.match(await page.locator('#depCsvText').inputValue(), /2026-EFTPS-55901/);

    // Remove confirmation and verify paid total drops back to $0.00.
    await page.locator('#depTable a', { hasText: 'remove' }).click();
    await page.locator('#depSummary').filter({ hasText: /Confirmed paid: \$0\.00/ }).waitFor();

    const overflowFiling = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.equal(overflowFiling, 0, `${label}: zero horizontal overflow on Pay & file deposits`);
    const depBtns = await page.locator('#depPanel > .row button').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
    assert.ok(depBtns.every((h) => h >= 44), `${label}: deposit buttons >= 44px`);

    // 3. Settlement -> Banking calendar (Will it fund?, Show holidays, Preview year paydays).
    await openModule(page, phone, 'settle');
    await page.locator('#calDate').fill('2026-12-25');
    await page.locator('#checkPayDateBtn').click();
    await page.locator('#calOut').getByText(/2026-12-24/).waitFor();

    await page.locator('#calYear').fill('2026');
    await page.locator('#loadHolidaysBtn').click();
    await page.locator('#calOut').getByText(/Banks open, deposit deadline still moves/).waitFor();
    assert.match(await page.locator('#calOut').innerText(), /2026-07-03/);

    await page.locator('#previewPaydaysBtn').click();
    await page.locator('#paydayScheduleTable').waitFor();
    const schedText = await page.locator('#paydayScheduleTable').innerText();
    assert.match(schedText, /2026-06-19/);
    assert.match(schedText, /2026-06-18/);
    assert.match(schedText, /2026-05-28/);
    assert.match(schedText, /Fed open \/ IRS holiday/);
    assert.match(await page.locator('#paydayCsvText').inputValue(), /2026-07-03,2026-07-03,no,yes/);

    const overflowSettle = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.equal(overflowSettle, 0, `${label}: zero horizontal overflow on Settlement banking calendar`);
    assert.deepEqual(unexpectedDialogs, [], `${label}: zero native browser confirm/prompt dialogs`);
    assert.deepEqual(consoleErrors, [], `${label}: zero console errors`);
    assert.deepEqual(pageErrors, [], `${label}: zero page errors`);
  } finally {
    await context.close();
    await new Promise((r) => server.close(r));
  }
}

test('Payroll Backlog Items 8 & 14 E2E in real Chromium at 1440x900 desktop and 412x915 phone', async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    await runViewport(browser, { width: 1440, height: 900 }, 'desktop 1440x900');
    await runViewport(browser, { width: 412, height: 915 }, 'phone 412x915');
  } finally {
    await browser.close();
  }
});
