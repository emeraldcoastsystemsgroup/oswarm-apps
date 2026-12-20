
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG = path.resolve(__dirname, '..');
const TOOLCHAIN = process.env.STORE_CI_TOOLCHAIN || path.resolve(PKG, '../scripts/toolchain/node_modules');
const require = createRequire(import.meta.url);
const { chromium } = require(path.join(TOOLCHAIN, 'playwright'));
const { explainGarnishmentWaterfall } = require(path.join(PKG, 'routes', 'payroll-garnish-waterfall.js'));

const HTML = fs.readFileSync(path.join(PKG, 'tools', 'payroll.html'), 'utf8');

function createServer() {
  let conflictMode = false;
  const emp = {
    employee_id: 'emp-1', first_name: 'Maya', last_name: 'Rivera', comp_type: 'salary',
    annual_salary_cents: 7_800_000, filing_status: 'single', state_code: 'FL', status: 'active',
  };
  const run = {
    run_id: 'run-1', period_start: '2026-06-01', period_end: '2026-06-14', pay_date: '2026-06-19',
    status: 'paid', kind: 'regular', line_count: 1, total_gross_cents: 300_000, total_net_cents: 190_550,
  };
  const garnOrders = [
    { deductionId: 'd1', electionId: 'e1', code: 'GARN_SUPPORT', label: 'Child / spousal support', payee: 'FL SDU <img src=x onerror=window.__xss=1>', caseNumber: 'FL-2026-01', priorityRank: null, requestedCents: 45_000, appliedCents: 45_000, arrearsAddedCents: 0, capped: false },
    { deductionId: 'd2', electionId: 'e2', code: 'GARN_CREDITOR', label: 'Creditor garnishment', payee: 'Harbor Debt LLC', caseNumber: 'CW-442', priorityRank: 1, requestedCents: 30_000, appliedCents: 5_000, arrearsAddedCents: 25_000, capped: true },
  ];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const p = url.pathname;
    const json = (obj) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (p === '/api/payroll/' || p === '/api/payroll') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(HTML); return; }
    if (p === '/api/payroll/my/profile') return json({ selfServiceOnly: false, hasEmployerAccount: true, grants: [] });
    if (p === '/api/payroll/company') return json({ company: { company_name: 'Emerald Payroll', pay_frequency: 'biweekly', state_code: 'FL', tax_year: 2026 }, taxYear: 2026 });
    if (p === '/api/payroll/employees') return json({ employees: [emp] });
    if (p === '/api/payroll/runs') return json({ runs: [run] });
    if (p === '/api/payroll/runs/run-1') return json({
      run,
      lines: [{ employee_id: 'emp-1', first_name: 'Maya', last_name: 'Rivera', comp_type: 'salary', hours: 0, ot_hours: 0, bonus_cents: 0, tips_cents: 0, reimbursement_cents: 0, gross_cents: 300_000, fit_cents: 35_000, ss_cents: 18_600, medicare_cents: 4_350, addl_medicare_cents: 0, state_cents: 0, local_tax_cents: 1_500, er_ss_cents: 18_600, er_medicare_cents: 4_350, futa_cents: 0, suta_cents: 0, net_cents: 190_550, garnishmentOrders: garnOrders }],
      garnishmentSummary: { orderCount: 2, totalRequestedCents: 75_000, totalAppliedCents: 50_000, totalArrearsAddedCents: 25_000 },
    });
    if (p === '/api/payroll/stub/run-1/emp-1') return json({
      company: { company_name: 'Emerald Payroll' }, run, employee: emp,
      line: { gross_cents: 300_000, fit_cents: 35_000, ss_cents: 18_600, medicare_cents: 4_350, addl_medicare_cents: 0, state_cents: 0, local_tax_cents: 1_500, net_cents: 190_550, computed: { regularCents: 300_000, garnishmentCents: 50_000 } },
      ytd: { gross: 300_000, fit: 35_000, ss: 18_600, medicare: 4_350, state: 0, pretax: 0, posttax: 50_000, net: 190_550 },
      garnishments: garnOrders, garnishmentTotalCents: 50_000, localTaxCents: 1_500,
    });
    if (p === '/api/payroll/employees/emp-1/deductions') return json({
      elections: [
        { election_id: 'e1', code: 'GARN_SUPPORT', active: true, amount_cents: 45_000, support_ccpa_pct: 50, served_on: '2025-11-01', entered_on: '2025-10-15', payee: 'FL SDU <img src=x onerror=window.__xss=1>', case_number: 'FL-2026-01', ytd_cents: 45_000, arrears_cents: 0 },
        { election_id: 'e2', code: 'GARN_CREDITOR', active: true, amount_cents: 30_000, served_on: '2026-02-01', priority_rank: 1, payee: 'Harbor Debt LLC', case_number: 'CW-442', ytd_cents: 5_000, arrears_cents: 25_000 },
      ],
    });
    if (p === '/api/payroll/employees/emp-1/orders/preview' && req.method === 'POST') {
      let raw = '';
      req.on('data', (c) => { raw += c; });
      req.on('end', () => {
        const body = JSON.parse(raw || '{}');
        const disp = Number(body.disposableCents || 200_000);
        const orders = conflictMode
          ? [
            { electionId: 'e1', code: 'GARN_STUDENT', label: 'Federal agency wage garnishment', amountCents: 15_000, servedOn: '2026-01-10' },
            { electionId: 'e2', code: 'GARN_CREDITOR', label: 'Creditor garnishment', amountCents: 20_000, servedOn: '2026-02-01' },
          ]
          : [
            { electionId: 'e1', code: 'GARN_SUPPORT', label: 'Child / spousal support', payee: 'FL SDU <img src=x onerror=window.__xss=1>', caseNumber: 'FL-2026-01', amountCents: 45_000, supportCcpaPct: 50, servedOn: '2025-11-01', enteredOn: '2025-10-15' },
            { electionId: 'e2', code: 'GARN_CREDITOR', label: 'Creditor garnishment', payee: 'Harbor Debt LLC', caseNumber: 'CW-442', amountCents: 30_000, servedOn: '2026-02-01', priorityRank: 1 },
          ];
        const waterfall = explainGarnishmentWaterfall(orders, {
          payDate: body.payDate || '2026-06-19', periodsPerYear: 26, federalMinWageCents: 725,
          disposableCents: disp, healthPremiumCents: 0, cashCents: disp, voluntaryPostTaxCents: 0,
        });
        json({ employeeId: 'emp-1', employeeName: 'Maya Rivera', source: 'override', waterfall });
      });
      return;
    }
    if (p === '/api/payroll/self-service/grants') return json({ grants: [] });
    if (p === '/api/payroll/states') return json({ states: ['FL'], catalog: [], unsupported: [] });
    if (p === '/api/payroll/local-taxes') return json({ jurisdictions: [] });
    if (p.endsWith('.css')) { res.writeHead(200, { 'Content-Type': 'text/css' }); res.end(''); return; }
    if (p === '/cockpit/js/app-workflows.js' || p === '/shared/ui/js/jarvis-chat-frame.js') { res.writeHead(200, { 'Content-Type': 'application/javascript' }); res.end('export async function mountConnectedActions(){} export function mountJarvisChat(){return{setHelp(){},setPrompts(){}};}'); return; }
    if (p.endsWith('.js') || p.endsWith('.mjs')) { res.writeHead(200, { 'Content-Type': 'application/javascript' }); res.end(''); return; }
    json({});
  });
  return { server, setConflict(v) { conflictMode = v; } };
}

async function runViewport(viewport, mobile) {
  const fixture = createServer();
  await new Promise((r) => fixture.server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${fixture.server.address().port}`;
  const browser = await chromium.launch({ headless: true });
  const errors = [];
  try {
    const ctx = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(`${origin}/api/payroll/`, { waitUntil: 'load' });
    await page.locator('#empList', { hasText: 'Maya Rivera' }).waitFor({ timeout: 10000 });

    // 1. Open Employees -> Orders and preview multi-order statutory priority waterfall
    await page.locator('#empList a', { hasText: 'orders' }).click();
    await page.locator('#ordersPanel:not([hidden])').waitFor({ timeout: 5000 });
    await page.fill('#o_previewDate', '2026-06-19');
    await page.fill('#o_previewDisposable', '2000');
    await page.click('#o_previewBtn');
    await page.locator('#orderWaterfallTable').waitFor({ timeout: 5000 });
    const wfText = await page.locator('#orderPreviewOut').textContent();
    assert.match(wfText, /Ready for pay run approval/);
    assert.match(wfText, /Child \/ spousal support/);
    assert.match(wfText, /Creditor garnishment/);
    assert.match(wfText, /\$450\.00/);
    assert.match(wfText, /\$50\.00/);
    assert.match(wfText, /\$250\.00/);
    assert.equal(await page.evaluate(() => Boolean(window.__xss)), false, 'zero XSS from payee string');

    // 2. Verify refusal banner when non-support orders lack priority ranks
    fixture.setConflict(true);
    await page.click('#o_previewBtn');
    await page.locator('#orderPreviewOut', { hasText: /Pay run approval would be refused \(HTTP 409\)/ }).waitFor({ timeout: 5000 });
    assert.match(await page.locator('#orderPreviewOut').textContent(), /29 CFR 870\.1\(a\)/);

    if (mobile) {
      for (const sel of ['#o_previewBtn', '#o_previewDate', '#o_previewDisposable']) {
        const box = await page.locator(sel).boundingBox();
        assert.ok(box && Math.round(box.height) >= 44, `phone ${sel} height >= 44px (${box && box.height})`);
      }
    }

    // 3. Open Pay runs and verify per-order garnishment summary appears on the employee row
    await page.click(mobile ? '#phoneNavBar button[data-phone-tab="runs"]' : '#tab-runs');
    await page.locator('#runList a', { hasText: 'open' }).click();
    await page.locator('#runDetail', { hasText: 'Garnishments: Child / spousal support $450.00' }).waitFor({ timeout: 5000 });

    // 4. Open Pay stubs and verify itemized garnishment rows + local tax row render cleanly
    await page.click(mobile ? '#phoneNavBar button[data-phone-tab="stubs"]' : '#tab-stubs');
    await page.click('#stubView');
    await page.locator('#stubGarnRows', { hasText: 'FL-2026-01' }).waitFor({ timeout: 5000 });
    const stubText = await page.locator('#stubPrint').textContent();
    assert.match(stubText, /Local \/ SDI \/ PFML taxes/);
    assert.match(stubText, /Child \/ spousal support/);
    assert.match(stubText, /Creditor garnishment/);
    assert.match(stubText, /arrears \+\$250\.00/);
    assert.equal(await page.evaluate(() => Boolean(window.__xss)), false, 'zero XSS on stub');

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 1, `zero horizontal overflow (delta=${overflow})`);
    assert.deepEqual(errors, [], `zero pageerrors: ${errors.join('; ')}`);
  } finally {
    await browser.close();
    await new Promise((r) => { fixture.server.closeAllConnections(); fixture.server.close(r); });
  }
}

test('desktop 1440x900: Payroll statutory garnishment waterfall preview, pay run breakdown, and itemized pay stub', { timeout: 45000 }, () => runViewport({ width: 1440, height: 900 }, false));
test('phone 412x915: Payroll statutory garnishment waterfall preview and itemized stub meet >= 44px with zero overflow', { timeout: 45000 }, () => runViewport({ width: 412, height: 915 }, true));
