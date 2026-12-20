import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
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
  '@/features/personal-data': { isEncrypted: () => false, encryptField: async (_s, v) => v, decryptField: async (_s, v) => v },
  '@/shared/security/explicit-write-confirmation': {
    hasExplicitWriteConfirmation: (b) => !!b && typeof b === 'object' && b.confirm === true,
    confirmationRequiredPayload: (g, a) => ({ error: 'confirmation_required', guard: g, message: a }),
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
    ein_last4: '4321', state_code: 'NY', pay_frequency: 'biweekly', depositor_status: 'monthly',
    suta_rate_pct: 2.7, suta_wage_base_cents: 700_000, futa_credit_reduction_pct: 0,
    workweek_start_day: 0, workweek_start_time: '00:00',
  };
  return {
    async query(rawSql) {
      const sql = String(rawSql).replace(/\s+/g, ' ').trim();
      if (/FROM payroll_company/.test(sql)) return { rows: [{ ...company }] };
      return { rows: [], rowCount: 0 };
    },
  };
}

async function startHarness() {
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

async function assertNoOverflow(page, label) {
  const box = await page.evaluate(() => ({ scrollW: document.documentElement.scrollWidth, innerW: window.innerWidth }));
  assert.ok(box.scrollW <= box.innerW + 2, `${label}: horizontal overflow scrollW=${box.scrollW} > innerW=${box.innerW}`);
}

async function runLocalPreview(page, cfg, expectedText) {
  await page.fill('#lt_jurisdictions', cfg.codes);
  await page.selectOption('#lt_freq', cfg.freq || 'biweekly');
  await page.fill('#lt_wages', cfg.wages || '3000.00');
  await page.fill('#lt_ytd', cfg.ytd || '0.00');
  await page.selectOption('#lt_status', cfg.status || 'single');
  await page.fill('#lt_allow', String(cfg.allow ?? 0));
  await page.fill('#lt_state', cfg.state || '');
  await page.fill('#lt_paydate', cfg.payDate || '2026-07-15');
  await page.locator('#previewLocalTaxBtn').click();
  await page.waitForFunction((exp) => (document.getElementById('localTaxPreviewOut')?.textContent || '').includes(exp), expectedText);
}

async function verifyLocalCatalogAndDownload(page, label) {
  await page.locator('#loadLocalCatalogBtn').click();
  await page.waitForSelector('#localTaxCatalogTable');
  assert.equal(await page.locator('#localTaxCatalogTable tbody tr').count(), 415, `${label}: 415 verified local/transit/OPT/LST/CSF/SDI/PFML rows`);
  const csvVal = await page.locator('#localCatalogCsvText').inputValue();
  assert.match(csvVal, /CA_SDI,California SDI \/ PFL,CA,sdi,1\.3/);
  assert.match(csvVal, /CO_DENVER,"Denver Occupational Privilege Tax \(OPT\), CO",CO,city,flat_monthly/);
  assert.match(csvVal, /PA_LST_52,"Pennsylvania Local Services Tax \(LST \$52\/yr\), PA",PA,city,flat_annual/);
  assert.match(csvVal, /WV_MORGANTOWN,"Morgantown Safe Streets Municipal Service Fee, WV",WV,city,flat_weekly/);
  assert.match(csvVal, /MD_ANNE_ARUNDEL,"Anne Arundel County, MD"/);
  assert.match(csvVal, /IN_MONROE,"Monroe County \(Bloomington\), IN"/);
  assert.match(csvVal, /MI_SAGINAW_RES,"Saginaw Resident City Tax, MI"/);
  assert.match(csvVal, /MO_KANSAS_CITY_RES,"Kansas City Resident Earnings Tax, MO"/);
  assert.match(csvVal, /OR_STT,Oregon Statewide Transit Tax \(STT\),OR,transit,0\.1/);

  // Click >=44px coverage chips: CO (5), IN (92), MI (48), MO (4), DE (3), OR (4), WV (8), KY (41), PA (25), OH (127), AL (17), MD (25).
  for (const [id, expected] of [['#ltCovCoBtn', 5], ['#ltCovInBtn', 92], ['#ltCovMiBtn', 48], ['#ltCovMoBtn', 4], ['#ltCovDeBtn', 3], ['#ltCovOrBtn', 4], ['#ltCovWvBtn', 8], ['#ltCovKyBtn', 41], ['#ltCovPaBtn', 25], ['#ltCovOhBtn', 127], ['#ltCovAlBtn', 17], ['#ltCovMdBtn', 25]]) {
    const chip = page.locator(id);
    const box = await chip.boundingBox();
    assert.ok(box && box.height >= 44, `${label}: ${id} chip height >= 44px (got ${box && box.height})`);
    await chip.click();
    assert.equal(await page.locator('#localTaxCatalogTable tbody tr').count(), expected, `${label}: ${id} row count`);
  }
  await page.fill('#lt_filter_q', 'Anne Arundel');
  assert.equal(await page.locator('#localTaxCatalogTable tbody tr').count(), 1, `${label}: Anne Arundel search`);
  assert.match(await page.locator('#localTaxCatalogTable tbody tr').first().textContent(), /Progressive \(tiered brackets\)/);

  // Filter to KY -> 41 rows and exercise native browser CSV download.
  await page.fill('#lt_filter_q', '');
  await page.selectOption('#lt_filter_state', 'KY');
  assert.equal(await page.locator('#localTaxCatalogTable tbody tr').count(), 41, `${label}: 41 Kentucky cities & counties`);
  const dlBox = await page.locator('#downloadLocalCatalogCsvBtn').boundingBox();
  assert.ok(dlBox && dlBox.height >= 44, `${label}: Download CSV tap target >= 44px (got ${dlBox && dlBox.height})`);
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#downloadLocalCatalogCsvBtn').click()]);
  assert.equal(download.suggestedFilename(), 'payroll-local-taxes-2026-ky.csv');
  const dlPath = await download.path();
  const dlText = fs.readFileSync(dlPath, 'utf8');
  assert.match(dlText, /KY_LOUISVILLE_RES/);
  assert.match(dlText, /KY_BOONE_COUNTY/);
  assert.match(dlText, /KY_ELSMERE/);
  await page.locator('#ltCovAllBtn').click();
}

const PREVIEW_CASES = [
  [{ codes: 'CA_SDI', wages: '5000.00', ytd: '250000.00', state: 'CA' }, '$65.00'],
  [{ codes: 'NY_NYC, NY_PFL, NY_DBL', freq: 'semimonthly', wages: '5000.00', allow: 1, state: 'NY' }, '$188.79'],
  [{ codes: 'MD_ANNE_ARUNDEL', wages: '3000.00', status: 'single', state: 'MD' }, '$79.74'],
  [{ codes: 'MD_ANNE_ARUNDEL', wages: '3000.00', status: 'married', state: 'MD' }, '$77.47'],
  [{ codes: 'MD_FREDERICK', wages: '3000.00', status: 'single', state: 'MD' }, '$76.08'],
  [{ codes: 'PA_PITTSBURGH_RES', wages: '3000.00', state: 'PA' }, '$90.00'],
  [{ codes: 'KY_LOUISVILLE_RES', wages: '3000.00', state: 'KY' }, '$66.00'],
  [{ codes: 'MI_GRAND_RAPIDS_RES', wages: '2000.00', allow: 1, state: 'MI' }, '$29.65'],
  [{ codes: 'MI_SAGINAW_RES', wages: '2000.00', allow: 1, state: 'MI' }, '$29.57'],
  [{ codes: 'MI_GRAYLING_RES', wages: '2000.00', allow: 1, state: 'MI' }, '$18.85'],
  [{ codes: 'IN_MONROE', wages: '2000.00', allow: 0, state: 'IN' }, '$42.80'],
  [{ codes: 'IN_RANDOLPH', wages: '2000.00', allow: 1, state: 'IN' }, '$58.85'],
  [{ codes: 'OH_TOLEDO', wages: '3000.00', state: 'OH' }, '$75.00'],
  [{ codes: 'DE_WILMINGTON_RES', wages: '3000.00', state: 'DE' }, '$37.50'],
  [{ codes: 'MO_KANSAS_CITY_RES', wages: '3000.00', state: 'MO' }, '$30.00'],
  [{ codes: 'OR_STT', wages: '3000.00', state: 'OR' }, '$3.00'],
  [{ codes: 'OR_METRO_SHS', wages: '10000.00', status: 'single', state: 'OR' }, '$50.77'],
  [{ codes: 'OR_MULTNOMAH_PFA', wages: '10000.00', status: 'single', state: 'OR' }, '$83.65'],
  [{ codes: 'AL_BIRMINGHAM', wages: '3000.00', state: 'AL' }, '$30.00'],
  [{ codes: 'OH_MASON', wages: '3000.00', state: 'OH' }, '$33.60'],
  [{ codes: 'KY_COVINGTON', wages: '3000.00', state: 'KY' }, '$73.50'],
  [{ codes: 'CO_DENVER', freq: 'monthly', wages: '500.00', state: 'CO' }, '$5.75'],
  [{ codes: 'PA_LST_52', wages: '3000.00', state: 'PA' }, '$2.00'],
  [{ codes: 'PA_READING_RES', wages: '3000.00', state: 'PA' }, '$108.00'],
  [{ codes: 'OH_UPPER_ARLINGTON', wages: '3000.00', state: 'OH' }, '$75.00'],
  [{ codes: 'OH_BOWLING_GREEN', wages: '3000.00', state: 'OH' }, '$64.50'],
  [{ codes: 'WV_MORGANTOWN', freq: 'biweekly', wages: '2000.00', state: 'WV' }, '$6.00'],
  [{ codes: 'WV_HUNTINGTON', freq: 'biweekly', wages: '2000.00', state: 'WV' }, '$10.00'],
  [{ codes: 'KY_BOONE_COUNTY', wages: '3000.00', ytd: '78494.00', state: 'KY' }, '$8.00'],
  [{ codes: 'KY_ALEXANDRIA, KY_CAMPBELL_COUNTY, KY_CAMPBELL_SENIOR', wages: '3000.00', state: 'KY' }, '$76.50'],
  [{ codes: 'KY_ASHLAND', wages: '3000.00', state: 'KY' }, '$71.25'],
  [{ codes: 'PA_CHESTER_RES', wages: '3000.00', state: 'PA' }, '$112.50'],
  [{ codes: 'OH_SIDNEY', wages: '3000.00', state: 'OH' }, '$52.50'],
  [{ codes: 'OH_MAPLE_HEIGHTS', wages: '3000.00', state: 'OH' }, '$75.00'],
  [{ codes: 'AL_TUSKEGEE, AL_MACON_COUNTY', wages: '3000.00', state: 'AL' }, '$120.00'],
  [{ codes: 'AL_IRONDALE', wages: '3000.00', state: 'AL' }, '$15.00'],
  [{ codes: 'OH_YOUNGSTOWN', wages: '3000.00', state: 'OH' }, '$82.50'],
  [{ codes: 'OH_BEDFORD', wages: '3000.00', state: 'OH' }, '$90.00'],
  [{ codes: 'OH_NORTH_CANTON', wages: '3000.00', state: 'OH' }, '$60.00'],
  [{ codes: 'KY_GEORGETOWN, KY_SCOTT_COUNTY', wages: '3000.00', state: 'KY' }, '$60.00'],
  [{ codes: 'OH_UNMODELLED_VILLAGE', wages: '3000.00', state: 'OH' }, '$0.00 withheld'],
];

async function exerciseViewport(browser, baseUrl, viewport, label) {
  const context = await browser.newContext({ viewport, acceptDownloads: true });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('dialog', async (d) => { errors.push(`unexpected dialog: ${d.type()}`); await d.dismiss(); });

  await page.goto(`${baseUrl}/api/payroll/`, { waitUntil: 'networkidle' });
  await assertNoOverflow(page, `${label} initial`);

  await page.getByRole('button', { name: 'Add employee' }).click();
  await page.fill('#e_first', 'Morgan');
  await page.fill('#e_last', 'Rivera');
  await page.fill('#e_rate', '45');
  for (let i = 0; i < 3; i += 1) await page.locator('#empNextBtn').click();
  await page.selectOption('#e_local_pick', 'MD_ANNE_ARUNDEL');
  await page.selectOption('#e_local_pick', 'KY_LOUISVILLE_RES');
  assert.equal(await page.locator('#e_local_jurisdictions').inputValue(), 'MD_ANNE_ARUNDEL, KY_LOUISVILLE_RES');
  await page.locator('#empCancelBtn').click();

  if (viewport.width < 600) await page.locator('[data-phone-tab="reports"]').click();
  else await page.locator('#tab-reports').click();
  await page.waitForSelector('#localTaxPanel');
  await assertNoOverflow(page, `${label} reports`);

  await verifyLocalCatalogAndDownload(page, label);
  for (const [cfg, expected] of PREVIEW_CASES) await runLocalPreview(page, cfg, expected);

  await assertNoOverflow(page, `${label} after previews`);
  assert.deepEqual(errors, [], `${label} errors: ${errors.join('; ')}`);
  await context.close();
}

test('Payroll 2.4.36 415-jurisdiction local, transit, OPT, LST, CSF, SDI & PFML catalog (8 complete states + 127 OH + 41 KY + 25 PA + 17 AL + OR), coverage chips, CSV download, and previews pass Chromium E2E at 1440x900 and 412x915', async () => {
  const { server, baseUrl } = await startHarness();
  const browser = await chromium.launch({ headless: true });
  try {
    await exerciseViewport(browser, baseUrl, { width: 1440, height: 900 }, 'desktop 1440x900');
    await exerciseViewport(browser, baseUrl, { width: 412, height: 915 }, 'phone 412x915');
  } finally {
    await browser.close();
    server.close();
  }
});
