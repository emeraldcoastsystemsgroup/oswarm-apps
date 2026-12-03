/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Approve and reopen one synthetic Payroll run through the ordinary Cockpit controls.
 */
import assert from 'node:assert/strict';
import {lstat, readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';

const [journal, toolchain] = process.argv.slice(2);
const info = await lstat(journal);
assert.ok(info.isFile() && (info.mode & 0o077) === 0);
const {origin, token, version} = JSON.parse(await readFile(journal, 'utf8'));
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
const port = Number(new URL(origin).port);
assert.ok(port >= 32768 && ![38788, 38798].includes(port), 'Use a disposable Native listener');
assert.equal(version, '2.4.3');
const ready = await fetch(origin + '/readyz', {redirect: 'error'});
assert.ok(ready.ok);
assert.equal((await ready.json()).schedulerEnabled, false);
const {chromium} = createRequire(toolchain)('playwright');
const root = '/api/payroll';
const employeeName = 'Synthetic Approval';
const viewport = {width: 1440, height: 960};
const mutations = new Map([
  ['POST', new RegExp('^' + root + '/(?:employees|runs|runs/[0-9a-f-]{36}/approve)$')],
  ['PUT', new RegExp('^' + root + '/runs/[0-9a-f-]{36}/lines/[0-9a-f-]{36}$')],
]);

async function expectedResponse(page, suffix, method, trigger) {
  const queued = page.waitForResponse(res => new URL(res.url()).pathname.endsWith(suffix)
    && res.request().method() === method);
  queued.catch(() => {});
  await trigger();
  const response = await queued;
  const data = await response.json();
  assert.ok(response.ok(), JSON.stringify({suffix, method, status: response.status(), error: data.error, message: data.message}));
  return data;
}

async function addEmployee(page, app) {
  await app.getByRole('button', {name: 'Add employee', exact: true}).click();
  const form = app.getByRole('dialog', {name: 'Add employee'});
  await form.getByLabel('First name').fill('Synthetic');
  await form.getByLabel('Last name').fill('Approval');
  await form.getByRole('spinbutton', {name: /^Hourly rate/}).fill('20');
  await form.getByLabel('Default hours / period').fill('80');
  const next = form.getByRole('button', {name: 'Next', exact: true});
  for (const step of [2, 3, 4]) {
    await next.click();
    await form.locator('[data-step-pane="' + step + '"]').waitFor();
  }
  await form.getByRole('combobox', {name: /^Work state/}).selectOption('FL');
  const {employee} = await expectedResponse(page, root + '/employees', 'POST',
    () => form.getByRole('button', {name: 'Save', exact: true}).click());
  await app.getByText(employeeName, {exact: true}).first().waitFor();
  return employee.employee_id;
}

async function createRun(page, app, employee) {
  await app.getByRole('tab', {name: 'Run payroll'}).click();
  await app.getByLabel('Period start').fill('2026-11-15');
  await app.getByLabel('Period end').fill('2026-11-28');
  await app.getByRole('tabpanel', {name: 'Run payroll'}).getByLabel('Pay date', {exact: true}).fill('2026-12-04');
  const {run} = await expectedResponse(page, root + '/runs', 'POST',
    () => app.getByRole('button', {name: 'New pay run', exact: true}).click());
  assert.equal(run.status, 'draft');
  const register = app.locator('#runDetail');
  await register.getByText('$1,600.00', {exact: true}).first().waitFor();
  const hours = register.locator('input.cell[data-f=hours]');
  await hours.fill('75');
  await expectedResponse(page, '/lines/' + employee, 'PUT', () => hours.press('Tab'));
  await register.getByText('$1,500.00', {exact: true}).first().waitFor();
  await app.locator('#runList').getByText('$1,500.00', {exact: true}).first().waitFor();
  return run.run_id;
}

async function approveRun(page, app, run) {
  const register = app.locator('#runDetail');
  const approve = register.getByRole('button', {name: 'Approve & record'});
  let confirmationText;
  const handle = async dialog => {
    confirmationText = dialog.message();
    await dialog.accept();
  };
  page.once('dialog', handle);
  try {
    const receipt = await expectedResponse(page, '/runs/' + run + '/approve', 'POST', () => approve.click());
    assert.match(confirmationText, /record it as PAID/);
    assert.match(confirmationText, /Total gross: \$1,500\.00/);
    assert.match(confirmationText, /does not move funds/);
    assert.equal(receipt.run.status, 'paid');
    assert.equal(receipt.run.run_id, run);
    assert.equal(receipt.payments, 1);
    await register.getByText('paid', {exact: true}).waitFor();
    await approve.waitFor({state: 'detached'});
    assert.equal(await register.locator('input.cell').count(), 0);
  } finally {
    page.off('dialog', handle);
  }
}

async function reopenStub(page, app, run, employee) {
  await page.reload({waitUntil: 'domcontentloaded'});
  await app.getByRole('tab', {name: 'Pay stubs'}).click();
  const options = app.locator('#stubRun option[value="' + run + '"]');
  await options.waitFor({state: 'attached'});
  assert.equal(await app.locator('#stubRun').inputValue(), run);
  assert.equal(await app.locator('#stubEmp').inputValue(), employee);
  const data = await expectedResponse(page, '/stub/' + run + '/' + employee, 'GET',
    () => app.getByRole('button', {name: 'View stub', exact: true}).click());
  const stub = app.locator('#stubPrint');
  await stub.getByText('Pay stub — paid', {exact: true}).waitFor();
  await stub.getByText(employeeName, {exact: true}).waitFor();
  await stub.getByText('$1,500.00', {exact: true}).first().waitFor();
  await stub.getByText('Net pay: ' + new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD'})
    .format(Number(data.line.net_cents) / 100), {exact: true}).waitFor();
  const net = Number(data.line.net_cents);
  assert.equal(Number(data.ytd.gross), 150000);
  assert.equal(Number(data.ytd.net), net);
  const yearToDate = stub.getByRole('row').filter({hasText: 'YTD (incl. this check)'});
  await yearToDate.getByText('$1,500.00', {exact: true}).waitFor();
  const formattedNet = new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD'}).format(net / 100);
  await yearToDate.getByText(formattedNet, {exact: true}).waitFor();
  return net;
}

const browser = await chromium.launch({executablePath: process.env.OSHAL_PAYROLL_ACCEPTANCE_CHROME});
try {
  const context = await browser.newContext({viewport});
  context.setDefaultTimeout(18000);
  const accepted = [];
  await context.route('**/*', route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    const method = request.method();
    if (method === 'GET' || method === 'HEAD') return route.continue();
    if (!mutations.get(method)?.test(url.pathname)) return route.abort();
    accepted.push(method + ' ' + url.pathname.replace(/[0-9a-f-]{36}/g, ':id'));
    return route.continue();
  });
  const actor = await context.request.get(origin + '/api/cli-tokens/whoami', {headers: {authorization: 'Bearer ' + token}});
  const identity = await actor.json();
  assert.equal(identity.operator, false);
  assert.match(identity.sub, /^qa-payroll-approval-[0-9a-f]{32}$/);
  assert.equal((await context.request.post(origin + '/sessions', {data: {token}, maxRedirects: 0})).status(), 201);
  const page = await context.newPage();
  const app = page.frameLocator('iframe[src^="/api/payroll"]');
  try {
    await page.goto(origin + '/cockpit/?app=payroll', {waitUntil: 'domcontentloaded'});
    const employee = await addEmployee(page, app);
    const run = await createRun(page, app, employee);
    await approveRun(page, app, run);
    const netCents = await reopenStub(page, app, run, employee);
    const settlement = await context.request.get(origin + root + '/runs/' + run + '/settlement',
      {headers: {authorization: 'Bearer ' + token}, maxRedirects: 0});
    assert.equal(settlement.status(), 200);
    const ledger = await settlement.json();
    assert.equal(ledger.pendingCount, 1);
    assert.equal(ledger.paidCount, 0);
    assert.equal(ledger.payments.length, 1);
    const [check] = ledger.payments;
    assert.equal(check.employee_id, employee);
    assert.equal(check.method, 'check');
    assert.equal(check.status, 'pending');
    assert.equal(Number(check.amount_cents), netCents);
    assert.ok(!check.check_number && !check.ach_trace);
    assert.deepEqual(accepted, ['POST /api/payroll/employees', 'POST /api/payroll/runs',
      'PUT /api/payroll/runs/:id/lines/:id', 'POST /api/payroll/runs/:id/approve']);
    console.log(JSON.stringify({viewport: [viewport.width, viewport.height], run, employee,
      netCents, internalApprovalRequests: 1, coldStubAfterReload: true, mutations: accepted}));
  } catch (error) {
    for (const frame of page.frames()) {
      console.error(JSON.stringify({path: new URL(frame.url()).pathname,
        body: (await frame.locator('body').innerText({timeout: 1500}).catch(() => '')).slice(0, 1800)}));
    }
    throw error;
  }
} finally {
  await browser.close();
}
