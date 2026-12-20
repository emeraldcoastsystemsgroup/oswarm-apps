'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const PKG = path.resolve(__dirname, '../..');
const TOOLS = path.join(PKG, 'tools');
const TOOLCHAIN = process.env.STORE_CI_TOOLCHAIN || path.join(PKG, '..', 'scripts', 'toolchain', 'node_modules');
const express = require(path.join(TOOLCHAIN, 'express'));
const { chromium } = require(path.join(TOOLCHAIN, 'playwright'));

function startFixture() {
  const state = { summary: null };
  const app = express();
  app.get('/api/finance/p/transactions', (_req, res) => res.sendFile(path.join(TOOLS, 'finance-transactions.html')));
  app.get('/api/finance/p/static/:file', (req, res) => res.sendFile(path.join(TOOLS, path.basename(req.params.file))));
  app.get('/api/finance/summary', (_req, res) => res.json(state.summary));
  app.get('/api/finance/ledger/accounts', (_req, res) => res.json({ accounts: [] }));
  app.get('/api/finance/ledger/transactions', (_req, res) => res.json({ month: '2026-11', months: { first: '2026-11', last: '2026-11' }, counts: { total: 0, toReview: 0 }, transactions: [] }));
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => resolve({
      state,
      origin: `http://127.0.0.1:${server.address().port}`,
      close: () => new Promise((done) => { server.closeAllConnections(); server.close(done); }),
    }));
  });
}

function legacyNov5Snapshot() {
  return {
    syncedAt: '2026-11-06T05:55:00.941Z',
    aggregate: {
      sourceEnvironment: 'sandbox',
      currency: 'USD',
      accounts: [
        { name: 'Plaid Checking', institution: 'First Platypus Bank', type: 'depository', balance: 110, currency: 'USD' },
        { name: 'Plaid Saving', institution: 'First Platypus Bank', type: 'depository', balance: 210, currency: 'USD' },
      ],
      recentTransactions: [
        { date: '2026-11-06', name: 'FUN', amount: 89.4, category: 'GENERAL_MERCHANDISE' },
        { date: '2026-11-05', name: 'INTRST PYMNT', amount: -4.22, category: 'TRANSFER_IN' },
        { date: '2026-10-26', name: 'United Airlines', amount: 500, category: 'TRAVEL' },
      ],
    },
  };
}

function post191SnapshotWithMissingCurrency() {
  return {
    syncedAt: '2026-12-19T09:00:00.000Z',
    aggregate: {
      sourceEnvironment: 'sandbox',
      currency: 'USD',
      accounts: [{ name: 'Checking', institution: 'First Platypus Bank', type: 'depository', balance: 500, currency: 'USD' }],
      recentTransactions: [
        { date: '2026-12-18', name: 'Euro Cafe', amount: 19.5, category: 'FOOD_AND_DRINK', currency: 'EUR', institution: 'Euro Bank' },
        { date: '2026-12-17', name: 'No Currency Row', amount: 42, category: 'OTHER', institution: 'First Platypus Bank' },
        { date: '2026-12-16', name: 'Null Currency Row', amount: 15, category: 'OTHER', currency: null, institution: 'First Platypus Bank' },
      ],
    },
  };
}

function mixedLegacySnapshot() {
  return {
    syncedAt: '2026-11-06T05:55:00.941Z',
    aggregate: {
      sourceEnvironment: 'sandbox',
      currency: 'USD',
      accounts: [
        { name: 'US Checking', institution: 'Harbor Bank', type: 'depository', balance: 100, currency: 'USD' },
        { name: 'EU Checking', institution: 'Coastal Bank', type: 'depository', balance: 100, currency: 'EUR' },
      ],
      recentTransactions: [{ date: '2026-11-05', name: 'Mixed Legacy Row', amount: 25, category: 'OTHER' }],
    },
  };
}

async function renderSnapshot(browser, fixture, width, height, summary) {
  fixture.state.summary = summary;
  const phone = width <= 640;
  const context = await browser.newContext({ viewport: { width, height }, locale: 'en-US', isMobile: phone, hasTouch: phone });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  try {
    await page.goto(`${fixture.origin}/api/finance/p/transactions`, { waitUntil: 'load' });
    await page.locator('#frBankActivity[data-state="ready"]').waitFor({ timeout: 10000 });
    const rows = await page.locator('#frBankRows > li').allInnerTexts();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 0, `zero horizontal overflow at ${width}x${height} (got ${overflow}px)`);
    assert.deepEqual(errors, []);
    return rows;
  } finally { await context.close(); }
}

let fixture, browser;
test.before(async () => { fixture = await startFixture(); browser = await chromium.launch({ headless: true }); });
test.after(async () => { await browser?.close(); await fixture?.close(); });

for (const [width, height] of [[1440, 900], [412, 915]]) {
  test(`${width}x${height}: Transactions formats legacy single-currency snapshots and fails closed on missing or mixed currencies`, { timeout: 60000 }, async () => {
    const legacyRows = await renderSnapshot(browser, fixture, width, height, legacyNov5Snapshot());
    assert.equal(legacyRows.length, 3);
    assert.match(legacyRows[0], /FUN[\s\S]*First Platypus Bank[\s\S]*Out\s+USD\s*89\.40/);
    assert.match(legacyRows[1], /INTRST PYMNT[\s\S]*First Platypus Bank[\s\S]*In\s+USD\s*4\.22/);
    assert.match(legacyRows[2], /United Airlines[\s\S]*First Platypus Bank[\s\S]*Out\s+USD\s*500\.00/);
    for (const row of legacyRows) assert.doesNotMatch(row, /Unknown amount|Institution unknown/);

    const post191Rows = await renderSnapshot(browser, fixture, width, height, post191SnapshotWithMissingCurrency());
    assert.match(post191Rows[0], /Euro Cafe[\s\S]*Euro Bank[\s\S]*Out\s+EUR\s*19\.50/);
    assert.match(post191Rows[1], /No Currency Row[\s\S]*First Platypus Bank[\s\S]*Unknown amount or currency/);
    assert.doesNotMatch(post191Rows[1], /USD|\$/);
    assert.match(post191Rows[2], /Null Currency Row[\s\S]*First Platypus Bank[\s\S]*Unknown amount or currency/);
    assert.doesNotMatch(post191Rows[2], /USD|\$/);

    const mixedRows = await renderSnapshot(browser, fixture, width, height, mixedLegacySnapshot());
    assert.match(mixedRows[0], /Mixed Legacy Row[\s\S]*Institution unknown[\s\S]*Unknown amount or currency/);
    assert.doesNotMatch(mixedRows[0], /USD|\$/);
  });
}
