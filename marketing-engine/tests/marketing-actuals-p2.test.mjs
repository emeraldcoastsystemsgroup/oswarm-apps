import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

const require = createRequire(import.meta.url);
const pkgDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const model = require(join(pkgDir, 'routes', 'marketing-actuals-model.js'));

const CAMP_A = '11111111-1111-4111-8111-111111111111';
const CAMP_B = '22222222-2222-4222-8222-222222222222';

function makeRouter() {
  const routes = [];
  const add = (method) => (routePath, ...handlers) => {
    routes.push({ method, path: routePath, handler: handlers[handlers.length - 1] });
  };
  return { routes, get: add('GET'), post: add('POST'), put: add('PUT'), patch: add('PATCH'), delete: add('DELETE') };
}

function loadCompiledModule(relPath) {
  const full = join(pkgDir, relPath);
  const src = readFileSync(full, 'utf8');
  const mod = { exports: {} };
  const stubs = {
    express: { Router: () => makeRouter() },
    '@/shared/logger': { createChildLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) },
    '@/shared/services/database': {
      runRuntimeSchemaBootstrap: async () => {},
      buildOwnerRlsPolicyStatements: () => [],
    },
    '@/app/connectors/runtime': { loadConnectorSpec: () => null, invokeSpecResource: async () => ({ status: 500, body: { ok: false } }) },
    '@/app/routes/connectors-routes': { getValidAccessToken: async () => null },
    '@/app/routes/connector-tenancy': { resolveConnectionRow: async () => null },
  };
  const cache = new Map();
  const reqStub = (id) => {
    if (id in stubs) return stubs[id];
    if (id.startsWith('./')) {
      const target = join(dirname(full), id.endsWith('.js') ? id : `${id}.js`);
      if (!cache.has(target)) cache.set(target, loadCompiledModule(target.slice(pkgDir.length + 1)));
      return cache.get(target);
    }
    return require(id);
  };
  new Function('require', 'module', 'exports', '__filename', '__dirname', src)(
    reqStub, mod, mod.exports, full, dirname(full),
  );
  return mod.exports;
}

function makeRes() {
  const res = { statusCode: 200, body: null };
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (obj) => { res.body = obj; return res; };
  return res;
}

function createFakeActualsPool() {
  const campaigns = [
    { campaign_id: CAMP_A, user_sub: 'owner-a', name: 'Launch A', slug: 'launch-a', budget_monthly_usd: 500, channels: ['email', 'sms', 'linkedin'], channel_allocations: { email: 20000, linkedin: 30000 }, finance_project_id: null },
    { campaign_id: CAMP_B, user_sub: 'owner-b', name: 'Launch B', slug: 'launch-b', budget_monthly_usd: 500, channels: ['email'], channel_allocations: {}, finance_project_id: null },
  ];
  const actuals = [];
  const emailDeliveries = [
    { delivery_id: 'del-e-1', owner_sub: 'owner-a', campaign_id: CAMP_A, status: 'delivered', created_at: '2026-11-28T10:00:00Z' },
    { delivery_id: 'del-e-2', owner_sub: 'owner-a', campaign_id: CAMP_A, status: 'sent', created_at: '2026-11-28T11:00:00Z' },
    { delivery_id: 'del-e-3', owner_sub: 'owner-a', campaign_id: CAMP_A, status: 'skipped_suppressed', created_at: '2026-11-28T11:05:00Z' },
  ];
  const smsQueue = [
    { sms_id: 'sms-1', owner_sub: 'owner-a', status: 'sent', created_at: '2026-11-28T12:00:00Z' },
    { sms_id: 'sms-2', owner_sub: 'owner-a', status: 'sent', created_at: '2026-11-28T12:05:00Z' },
    { sms_id: 'sms-3', owner_sub: 'owner-a', status: 'held_quiet_hours', created_at: '2026-11-28T23:00:00Z' },
  ];

  const query = async (sql, params = []) => {
    const q = sql.replace(/\s+/g, ' ').trim();
    if (q.includes('FROM oshal_marketing_campaigns WHERE campaign_id = $1 AND user_sub = $2')) {
      return { rows: campaigns.filter((c) => c.campaign_id === params[0] && c.user_sub === params[1]) };
    }
    if (q.startsWith('SELECT actual_id, campaign_id')) {
      return { rows: actuals.filter((a) => a.owner_sub === params[0] && a.campaign_id === params[1]) };
    }
    if (q.startsWith('UPDATE oshal_marketing_campaign_actuals')) {
      const hit = actuals.find((a) => a.owner_sub === params[5] && a.campaign_id === params[6] && a.source === params[7] && a.reference_id === params[8]);
      if (!hit) return { rows: [] };
      hit.channel = params[0]; hit.amount_cents = params[1]; hit.occurred_on = params[2];
      hit.note = params[3]; hit.evidence = JSON.parse(params[4]);
      return { rows: [hit] };
    }
    if (q.startsWith('INSERT INTO oshal_marketing_campaign_actuals')) {
      const row = {
        actual_id: randomUUID(), owner_sub: params[0], campaign_id: params[1], source: params[2],
        channel: params[3], amount_cents: params[4], occurred_on: params[5], reference_id: params[6],
        note: params[7], evidence: JSON.parse(params[8]), created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
      };
      actuals.push(row);
      return { rows: [row] };
    }
    return queryDeletesAndMessaging({ actuals, emailDeliveries, smsQueue }, q, params);
  };
  return { query, actuals, emailDeliveries, smsQueue };
}

function queryDeletesAndMessaging(store, q, params) {
  if (q.startsWith('DELETE FROM oshal_marketing_campaign_actuals') && q.includes("source = 'plaid'")) {
    const idx = store.actuals.findIndex((a) => a.owner_sub === params[0] && a.campaign_id === params[1] && a.source === 'plaid' && a.reference_id === params[2]);
    if (idx < 0) return { rows: [] };
    const [removed] = store.actuals.splice(idx, 1);
    return { rows: [{ actual_id: removed.actual_id, reference_id: removed.reference_id }] };
  }
  if (q.startsWith('DELETE FROM oshal_marketing_campaign_actuals')) {
    const idx = store.actuals.findIndex((a) => a.owner_sub === params[0] && a.campaign_id === params[1] && a.actual_id === params[2]);
    if (idx < 0) return { rows: [] };
    const [removed] = store.actuals.splice(idx, 1);
    return { rows: [{ actual_id: removed.actual_id, source: removed.source, reference_id: removed.reference_id }] };
  }
  if (q.includes('FROM oshal_marketing_deliveries')) {
    return { rows: store.emailDeliveries.filter((d) => d.owner_sub === params[0] && d.campaign_id === params[1] && ['sent', 'delivered'].includes(d.status)) };
  }
  if (q.includes('FROM oshal_marketing_sms_queue')) {
    return { rows: store.smsQueue.filter((s) => s.owner_sub === params[0] && s.status === 'sent') };
  }
  return { rows: [] };
}

test('pure model: normalizeActualInput enforces evidence, transactionId on plaid tags, and strict integer cents', () => {
  const noEv = model.normalizeActualInput({ source: 'manual', channel: 'linkedin', amountUsd: 45 });
  assert.equal(noEv.ok, false);
  assert.equal(noEv.error, 'actual_evidence_required');

  const noTx = model.normalizeActualInput({ source: 'plaid', channel: 'email', amountCents: 1200 });
  assert.equal(noTx.ok, false);
  assert.equal(noTx.error, 'transaction_id_required');

  const badDate = model.normalizeActualInput({ source: 'manual', channel: 'email', amountCents: 100, occurredOn: '2026-02-30', note: 'bad' });
  assert.equal(badDate.ok, false);
  assert.equal(badDate.error, 'invalid_occurred_on');

  const manual = model.normalizeActualInput({ source: 'manual', channel: 'LinkedIn', amountUsd: '45.50', occurredOn: '2026-11-28', note: 'Sponsored post boost #42' });
  assert.equal(manual.ok, true);
  assert.equal(manual.value.amountCents, 4550);
  assert.equal(manual.value.channel, 'linkedin');
  assert.equal(manual.value.evidence.kind, 'manual_entry');

  const tagged = model.normalizeActualInput({ source: 'plaid', transactionId: 'plaid_tx_99', channel: 'email', amountCents: 2900, merchantName: 'Resend Inc' });
  assert.equal(tagged.ok, true);
  assert.equal(tagged.value.referenceId, 'plaid_tx_99');
  assert.equal(tagged.value.evidence.transactionId, 'plaid_tx_99');
  assert.equal(tagged.value.evidence.merchantName, 'Resend Inc');
});

test('pure model: computeMessagingUsageActuals computes exact integer cents and skips 0-delivery channels', () => {
  const empty = model.computeMessagingUsageActuals({ emailDeliveryIds: [], smsDeliveryIds: [], occurredOn: '2026-11-28' });
  assert.equal(empty.ok, true);
  assert.deepEqual(empty.value.drafts, []);
  assert.deepEqual(empty.value.skippedChannels, ['email', 'sms']);

  const both = model.computeMessagingUsageActuals({
    emailDeliveryIds: Array.from({ length: 250 }, (_, i) => `e-${i}`),
    smsDeliveryIds: Array.from({ length: 100 }, (_, i) => `s-${i}`),
    emailUnitCostMicros: 1000,
    smsUnitCostMicros: 7900,
    occurredOn: '2026-11-28',
    windowKey: '2026-11-28',
  });
  assert.equal(both.ok, true);
  assert.equal(both.value.drafts.length, 2);
  assert.equal(both.value.drafts[0].amountCents, 25, '250 emails * $0.001 = 25 cents');
  assert.equal(both.value.drafts[1].amountCents, 79, '100 SMS * $0.0079 = 79 cents');
  assert.equal(both.value.drafts[0].evidence.deliveredCount, 250);
  assert.equal(both.value.drafts[1].evidence.deliveredCount, 100);

  const badRate = model.computeMessagingUsageActuals({ emailDeliveryIds: ['e-1'], smsDeliveryIds: [], emailUnitCostMicros: -5 });
  assert.equal(badRate.ok, false);
  assert.equal(badRate.error, 'invalid_email_unit_cost');
});

test('compiled actuals routes: manual add, idempotent Plaid tag + untag removal, messaging usage sync, and two-owner 404 isolation', async () => {
  const mod = loadCompiledModule('routes/marketing-actuals.js');
  const budgetMod = loadCompiledModule('routes/marketing-budget.js');
  const pool = createFakeActualsPool();
  const ctx = { pool };

  const rManual = makeRes();
  await mod.recordCampaignActual(ctx, 'owner-a', { params: { id: CAMP_A }, body: { source: 'manual', channel: 'linkedin', amountUsd: 120, occurredOn: '2026-11-28', note: 'Invoice #104' } }, rManual);
  assert.equal(rManual.statusCode, 201);
  assert.equal(rManual.body.summary.totalActualCents, 12000);

  const rTag1 = makeRes();
  await mod.recordCampaignActual(ctx, 'owner-a', { params: { id: CAMP_A }, body: { source: 'plaid', transactionId: 'plaid_tx_1', channel: 'email', amountCents: 3500, merchantName: 'Resend', occurredOn: '2026-11-28' } }, rTag1);
  assert.equal(rTag1.statusCode, 201);
  assert.equal(rTag1.body.summary.totalActualCents, 15500);

  const rTagUpdate = makeRes();
  await mod.recordCampaignActual(ctx, 'owner-a', { params: { id: CAMP_A }, body: { source: 'plaid', transactionId: 'plaid_tx_1', channel: 'email', amountCents: 4000, merchantName: 'Resend', occurredOn: '2026-11-28' } }, rTagUpdate);
  assert.equal(rTagUpdate.statusCode, 201);
  assert.equal(rTagUpdate.body.summary.count, 2, 're-tagging same transactionId updates idempotently instead of duplicating');
  assert.equal(rTagUpdate.body.summary.totalActualCents, 16000);

  const rSync = makeRes();
  await mod.syncMessagingUsageActuals(ctx, 'owner-a', { params: { id: CAMP_A }, body: { emailUnitCostMicros: 50000, smsUnitCostMicros: 100000, toDate: '2026-11-28' } }, rSync);
  assert.equal(rSync.statusCode, 200);
  assert.equal(rSync.body.synced, 2, '2 delivered emails + 2 sent SMS produce 2 messaging usage actuals (ignoring skipped/held)');
  assert.equal(rSync.body.summary.bySource.email, 10, '2 emails * $0.05 = 10 cents');
  assert.equal(rSync.body.summary.bySource.sms, 20, '2 SMS * $0.10 = 20 cents');
  assert.equal(rSync.body.summary.totalActualCents, 16030);

  const rBudget = makeRes();
  await budgetMod.getCampaignBudgetSummary(ctx, 'owner-a', { params: { id: CAMP_A } }, rBudget);
  assert.equal(rBudget.statusCode, 200);
  assert.equal(rBudget.body.campaignActuals.totalActualCents, 16030, 'budget-summary surfaces rolled-up campaignActuals');

  const rUntag = makeRes();
  await mod.untagTransactionActual(ctx, 'owner-a', { params: { id: CAMP_A, transactionId: 'plaid_tx_1' } }, rUntag);
  assert.equal(rUntag.statusCode, 200);
  assert.equal(rUntag.body.untagged, true);
  assert.equal(rUntag.body.summary.bySource.plaid, undefined, 'untagging removed the Plaid actual cleanly');
  assert.equal(rUntag.body.summary.totalActualCents, 12030);

  const rForeign = makeRes();
  await mod.listCampaignActuals(ctx, 'owner-b', { params: { id: CAMP_A } }, rForeign);
  assert.equal(rForeign.statusCode, 404, 'foreign owner cannot list another owner campaign actuals');
  const rForeignUntag = makeRes();
  await mod.untagTransactionActual(ctx, 'owner-b', { params: { id: CAMP_A, transactionId: 'plaid_tx_1' } }, rForeignUntag);
  assert.equal(rForeignUntag.statusCode, 404, 'foreign owner cannot untag another owner transaction');
});
