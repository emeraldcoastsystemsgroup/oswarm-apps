'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { fakePool, admittedPool, callAdmitted, loadRoutes, authed, anon } = require('./shopping-routes-harness');
const { computeBudgetSummary, listItemsToCsv, handoffHistoryToCsv } = require('../routes/shopping-export');

test('computeBudgetSummary computes exact integer-cent budget status and labels handoffs honestly', () => {
  const items = [
    { title: 'Coffee', quantity: 2, unit_price: '8.98', status: 'pending' },
    { title: 'Eggs', quantity: 1, unit_price: null, status: 'pending' },
    { title: 'Bread', quantity: 1, unit_price: '3.50', status: 'done' },
  ];
  const historyRows = [
    { order_ref: 'o-1', retailer: 'walmart', items: [{ title: 'Milk' }], total: '20.00', created_at: '2026-12-02T12:00:00Z' },
    { order_ref: 'o-old', retailer: 'walmart', items: [{ title: 'Old' }], total: '99.00', created_at: '2026-11-10T12:00:00Z' },
  ];

  const unset = computeBudgetSummary({ items, profile: null, historyRows, monthPrefix: '2026-12' });
  assert.equal(unset.status, 'no_budget');
  assert.equal(unset.monthlyBudgetCents, null);
  assert.equal(unset.pendingPricedCents, 1796);
  assert.equal(unset.unpricedLines, 1);
  assert.equal(unset.pendingCount, 2);
  assert.equal(unset.doneCount, 1);
  assert.equal(unset.monthHandoffCents, 2000);
  assert.equal(unset.monthHandoffCount, 1);
  assert.match(unset.note, /not confirmed store purchases/i);

  const within = computeBudgetSummary({ items, profile: { budget_monthly: 50 }, historyRows, monthPrefix: '2026-12' });
  assert.equal(within.status, 'within_budget');
  assert.equal(within.remainingAfterPendingCents, 1204);

  const over = computeBudgetSummary({ items, profile: { budget_monthly: 30 }, historyRows, monthPrefix: '2026-12' });
  assert.equal(over.status, 'over_budget');
  assert.equal(over.remainingAfterPendingCents, -796);
});

test('listItemsToCsv and handoffHistoryToCsv neutralize spreadsheet formula prefixes and keep integer-cent totals', () => {
  const listCsv = listItemsToCsv([
    { title: '=CMD|calc', quantity: 2, status: 'pending', unit_price: '2.50', retailer: 'walmart', product_id: 'p1', reason: '+auto', created_at: '2026-12-10T00:00:00Z' },
    { title: '@Unpriced item', quantity: 1, status: 'done', unit_price: null, retailer: 'walmart' },
  ]);
  assert.match(listCsv, /'=CMD\|calc,2,pending,2\.50,5\.00,walmart,p1,'\+auto/);
  assert.match(listCsv, /'@Unpriced item,1,done,,,walmart/);

  const histCsv = handoffHistoryToCsv([
    { order_ref: '=REF', retailer: '-store', items: [{ title: 'A' }, { title: 'B' }], total: '14.25', handoff_url: 'https://walmart.com/cart', created_at: '2026-12-10T00:00:00Z' },
  ]);
  assert.match(histCsv, /'=REF,'-store,2,14\.25,https:\/\/walmart\.com\/cart/);
});

test('GET /budget, /export/list.csv, and /export/history.csv enforce 401, owner isolation, read-only admission, and CSV headers', async () => {
  const pool = admittedPool(fakePool({
    lists: [
      { list_id: 'l-a', user_sub: 'shopper-a', name: 'My List', status: 'active' },
      { list_id: 'l-b', user_sub: 'shopper-b', name: 'Other', status: 'active' },
    ],
    items: [
      { item_id: 'i-1', list_id: 'l-a', user_sub: 'shopper-a', title: '=SUM(1,2) Milk', quantity: 2, unit_price: '3.00', status: 'pending', retailer: 'walmart' },
      { item_id: 'i-2', list_id: 'l-a', user_sub: 'shopper-a', title: 'Done bread', quantity: 1, unit_price: null, status: 'done', retailer: 'walmart' },
      { item_id: 'i-3', list_id: 'l-b', user_sub: 'shopper-b', title: 'Secret other shopper item', quantity: 1, unit_price: '9.99', status: 'pending', retailer: 'walmart' },
    ],
    profiles: [{ user_sub: 'shopper-a', budget_monthly: 40 }],
    history: [
      { user_sub: 'shopper-a', retailer: 'walmart', order_ref: 'ord-a', items: [{ title: 'Milk' }], total: '12.50', handoff_url: null, created_at: '2026-12-05T10:00:00Z' },
      { user_sub: 'shopper-b', retailer: 'walmart', order_ref: 'ord-b', items: [{ title: 'Secret' }], total: '99.00', handoff_url: null, created_at: '2026-12-05T10:00:00Z' },
    ],
  }));
  const { handlers } = loadRoutes({ pool });

  for (const route of ['/budget', '/export/list.csv', '/export/history.csv']) {
    assert.equal((await callAdmitted(handlers, pool, 'get', route, anon())).statusCode, 401, `${route} requires auth`);
  }

  const budget = await callAdmitted(handlers, pool, 'get', '/budget', authed('shopper-a', { query: { month: '2026-12' } }));
  assert.equal(budget.statusCode, 200);
  assert.equal(budget.body.monthlyBudgetCents, 4000);
  assert.equal(budget.body.pendingPricedCents, 600);
  assert.equal(budget.body.monthHandoffCents, 1250);
  assert.equal(budget.body.remainingAfterPendingCents, 2150);
  assert.equal(budget.body.history.length, 1);
  assert.equal(budget.body.history[0].orderRef, 'ord-a');

  const badStatus = await callAdmitted(handlers, pool, 'get', '/export/list.csv', authed('shopper-a', { query: { status: 'bogus' } }));
  assert.equal(badStatus.statusCode, 400);

  const listCsv = await callAdmitted(handlers, pool, 'get', '/export/list.csv', authed('shopper-a', { query: { status: 'pending' } }));
  assert.equal(listCsv.statusCode, 200);
  assert.equal(listCsv.headers['x-content-type-options'], 'nosniff');
  assert.match(listCsv.headers['content-disposition'], /attachment; filename="shopping-list\.csv"/);
  assert.match(listCsv.body, /"'=SUM\(1,2\) Milk",2,pending,3\.00,6\.00/);
  assert.doesNotMatch(listCsv.body, /Done bread|Secret other shopper item/);

  const histCsv = await callAdmitted(handlers, pool, 'get', '/export/history.csv', authed('shopper-a'));
  assert.equal(histCsv.statusCode, 200);
  assert.equal(histCsv.headers['x-content-type-options'], 'nosniff');
  assert.match(histCsv.body, /ord-a,walmart,1,12\.50/);
  assert.doesNotMatch(histCsv.body, /ord-b/);
  assert.deepEqual(pool.refused, [], 'all new GET routes run purely read-only under native admission');
});
