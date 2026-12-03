/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Exercise statement preview, duplicate detection, review, plan and undo in signed-in Native.
 */
import assert from 'node:assert/strict';
import { lstat, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const [journal, toolchain] = process.argv.slice(2);
assert.equal((await lstat(journal)).mode & 0o077, 0);
const { origin, actors } = JSON.parse(await readFile(journal, 'utf8'));
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
assert.ok(!['38788', '38798'].includes(new URL(origin).port));
const { chromium } = createRequire(toolchain)('playwright');
const app = '/api/finance';
const today = new Date().toISOString().slice(0, 10);
const month = today.slice(0, 7);
const account = 'Fixture Checking';
const income = 'Fixture Deposit';
const expense = 'Fixture Groceries';
const category = 'Household Fixture';
const fileName = 'synthetic-statement.csv';
const csv = ['Date,Description,Amount,Balance', today + ',' + income + ',100.00,100.00',
  today + ',' + expense + ',-18.25,81.75', ''].join('\n');
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome-stable' });

async function open(name) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'UTC' });
  context.setDefaultTimeout(8500);
  await context.route('**/*', route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    const allowed = url.pathname.startsWith(app + '/ledger/') || url.pathname === app + '/month/plan';
    if (request.method() === 'GET' || (request.method() === 'POST' && allowed)) return route.continue();
    return route.abort();
  });
  const login = await context.request.post(origin + '/sessions', { data: { token: actors[name] }, maxRedirects: 0 });
  assert.equal(login.status(), 201);
  return { page: await context.newPage() };
}

async function screen(actor, name) {
  const { page } = actor;
  await page.goto(origin + '/cockpit/?app=finance&screen=finance-' + name, { waitUntil: 'domcontentloaded' });
  actor.view = page.frameLocator('iframe[src^="/api/finance/p/' + name + '"]');
  await actor.view.getByRole('heading', { level: 1, name: new RegExp('^' + name, 'i') }).waitFor();
}

async function api(actor, path) {
  const frame = actor.view.locator('body');
  const { status, body } = await frame.evaluate(async (_body, url) => {
    const reply = await fetch(url, { cache: 'no-store' });
    return { status: reply.status, body: await reply.json() };
  }, app + path);
  assert.equal(status, 200);
  return body;
}

async function preview(actor, newAccount) {
  const { page, view } = actor;
  if (!(await view.locator('#frImport').isVisible())) await view.getByRole('button', { name: 'Bring in a statement' }).click();
  await view.locator('#frFile').setInputFiles({ name: fileName, mimeType: 'text/csv', buffer: Buffer.from(csv) });
  if (newAccount) {
    await view.locator('#frNewName').fill(account);
    await view.locator('#frNewBank').fill('Fixture Bank');
  } else {
    await view.locator('#frImportAccount').selectOption({ label: account + ' · Fixture Bank' });
  }
  const [reply] = await Promise.all([
    page.waitForResponse(r => new URL(r.url()).pathname === app + '/ledger/imports/preview' && r.request().method() === 'POST'),
    view.getByRole('button', { name: 'Preview', exact: true }).click(),
  ]);
  const body = await reply.json();
  assert.equal(reply.status(), 200, JSON.stringify(body));
  await view.getByText('Preview: nothing is added yet').waitFor();
  return body;
}

async function importStatement(owner) {
  const first = await preview(owner, true);
  assert.deepEqual([first.counts.toAdd, first.counts.duplicate], [2, 0]);
  assert.deepEqual((await api(owner, '/ledger/accounts')).accounts, []);
  assert.deepEqual((await api(owner, '/ledger/transactions?month=' + month)).transactions, []);
  await owner.view.getByRole('button', { name: 'Add 2 transactions', exact: true }).click();
  await owner.view.getByText('Added 2 transactions.', { exact: false }).waitFor();
  await owner.page.reload({ waitUntil: 'domcontentloaded' });
  const imported = (await api(owner, '/ledger/accounts')).accounts;
  const closingBalance = imported.find(row => row.name === account)?.balance?.cents;
  assert.equal(first.closingBalance.cents, 8175);
  assert.equal(closingBalance, 8175);
  const duplicate = await preview(owner, false);
  assert.deepEqual([duplicate.counts.toAdd, duplicate.counts.duplicate], [0, 2]);
  assert.equal(await owner.view.locator('#frPreviewBox button').isEnabled(), false);
  assert.equal((await api(owner, '/ledger/imports')).imports.length, 1);
  return closingBalance;
}

async function reviewTransaction(owner) {
  await screen(owner, 'transactions');
  const row = owner.view.locator('#frList li').filter({ hasText: expense });
  await row.getByLabel('Category for ' + expense, { exact: true }).fill(category);
  await row.getByRole('button', { name: 'Save category' }).click();
  await owner.view.getByText('Category saved.', { exact: true }).waitFor();
  await row.getByRole('button', { name: 'Looked at', exact: true }).click();
  await owner.view.getByText('Marked as looked at.', { exact: true }).waitFor();
  await owner.page.reload({ waitUntil: 'domcontentloaded' });
  await row.getByText(expense, { exact: true }).waitFor();
  const ledger = (await api(owner, '/ledger/transactions?month=' + month)).transactions;
  assert.equal(ledger.length, 2);
  const line = ledger.find(item => item.description === expense);
  assert.deepEqual([line.category, line.amount.cents, line.direction], [category, 1825, 'out']);
  assert.notEqual(line.review, 'new');
  assert.equal(await row.getByRole('button', { name: 'Looked at', exact: true }).count(), 0);
}

async function plan(owner) {
  await screen(owner, 'spending');
  const { view } = owner;
  await view.getByText('Set a plan to see it', { exact: true }).waitFor();
  await view.getByRole('button', { name: "Set this month's plan", exact: true }).click();
  await view.locator('#frElse').fill('50.00');
  await view.getByRole('button', { name: 'Save the plan', exact: true }).click();
  await view.getByText('Plan saved.', { exact: true }).waitFor();
  await owner.page.reload({ waitUntil: 'domcontentloaded' });
  await view.getByText('$31.75', { exact: true }).waitFor();
  const row = (await api(owner, '/month?month=' + month + '&today=' + today)).month;
  assert.deepEqual([row.in.cents, row.out.cents, row.left.cents], [10000, 1825, 3175]);
  return row.left.cents;
}

async function undo(owner) {
  await screen(owner, 'accounts');
  const row = owner.view.locator('#frImports li').filter({ hasText: fileName });
  await row.getByRole('button', { name: 'Undo', exact: true }).click();
  const confirm = row.getByRole('button', { name: 'Take its 2 transactions out?', exact: true });
  assert.equal((await api(owner, '/ledger/transactions?month=' + month)).transactions.length, 2);
  await confirm.click();
  await owner.view.getByText('Undone: 2 transactions taken out.', { exact: true }).waitFor();
  await screen(owner, 'transactions');
  await owner.view.getByText(/No transactions this month in your statement and manual records/).waitFor();
  assert.deepEqual((await api(owner, '/ledger/transactions?month=' + month)).transactions, []);
}

async function workflow(owner, other) {
  await screen(owner, 'accounts');
  const closingBalanceCents = await importStatement(owner);
  await reviewTransaction(owner);
  const leftCents = await plan(owner);
  await screen(other, 'transactions');
  assert.deepEqual((await api(other, '/ledger/transactions?month=' + month)).transactions, []);
  assert.deepEqual((await api(other, '/ledger/accounts')).accounts, []);
  await undo(owner);
  return { previewWritesNoTransactions: true, imported: 2, closingBalanceCents,
    duplicateBlocked: 2, categoryReopened: true, reviewedAfterReload: true, savedPlanLeftCents: leftCents,
    separatePersonEmpty: true, undoneAfterConfirmation: 2, reopenedTransactionsAfterUndo: 0 };
}

try {
  const [owner, other] = await Promise.all([open('owner'), open('other')]);
  try {
    console.log(JSON.stringify(await workflow(owner, other)));
  } catch (error) {
    for (const actor of [owner, other]) {
      for (const frame of actor.page.frames()) {
        if (frame.url().includes(app)) {
          const caption = await frame.locator('body').innerText({ timeout: 1000 }).catch(() => '');
          console.error(JSON.stringify({ route: new URL(frame.url()).pathname, caption: caption.slice(0, 1800) }));
        }
      }
    }
    throw error;
  }
} finally {
  await browser.close();
}
