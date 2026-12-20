import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const pkgDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const model = require(join(pkgDir, 'routes', 'marketing-ads-model.js'));

const CAMP_A = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
const CAMP_B = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';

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
    '@/shared/security/explicit-write-confirmation': {
      hasExplicitWriteConfirmation: (b) => b?.confirm === true,
      confirmationRequiredPayload: (g, a) => ({ error: 'confirmation_required', guard: g, action: a }),
    },
    '@/app/connectors/runtime': { loadConnectorSpec: () => null, resolveConnectorActionCreds: async () => null, runConnectorAction: async () => ({ status: 500, body: { ok: false } }) },
    '@/app/routes/connectors-routes': { getValidAccessToken: async () => null },
    '@/app/routes/connector-tenancy': { resolveConnectionRow: async () => null },
    '@/app/routes/inline-bot-execution': { executeBotOrInline: async () => ({ success: false }) },
    '@/features/agent-management': { BotNodeClient: class {}, createRegistryEndpointResolver: () => ({}) },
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
  new Function('require', 'module', 'exports', '__filename', '__dirname', src)(reqStub, mod, mod.exports, full, dirname(full));
  return mod.exports;
}

async function callRoute(router, method, routePath, { sub = 'owner-a', params = {}, body = {} } = {}) {
  const entry = router.routes.find((r) => r.method === method && r.path === routePath);
  assert.ok(entry, `route registered: ${method} ${routePath}`);
  const req = { method, path: routePath, params, query: {}, body, headers: {}, oidc: sub ? { user: { sub } } : null };
  const res = {
    statusCode: 200,
    body: undefined,
    status(c) { this.statusCode = c; return this; },
    json(p) { this.body = p; return this; },
  };
  await entry.handler(req, res);
  return res;
}

function createStatefulAdsPool() {
  const campaigns = [
    { user_sub: 'owner-a', campaign_id: CAMP_A, name: 'Q4 Search' },
    { user_sub: 'owner-b', campaign_id: CAMP_B, name: 'Owner B Launch' },
  ];
  const actuals = [];
  const spendDaily = [];
  const proposals = [];
  const ledger = [];
  let seq = 1;
  let writeCount = 0;

  const pool = {
    get writeCount() { return writeCount; },
    actuals,
    spendDaily,
    proposals,
    ledger,
    async query(sql, p = []) {
      const s = sql.replace(/\s+/g, ' ').trim();
      if (s.startsWith('SELECT campaign_id FROM oshal_marketing_campaigns')) {
        const hit = campaigns.filter((c) => c.user_sub === p[0] && c.campaign_id === p[1]);
        return { rows: hit, rowCount: hit.length };
      }
      if (s.startsWith('INSERT INTO oshal_marketing_campaign_actuals')) {
        writeCount += 1;
        const idx = actuals.findIndex((a) => a.owner_sub === p[0] && a.campaign_id === p[1] && a.source === 'ads' && a.reference_id === p[5]);
        const row = {
          actual_id: idx >= 0 ? actuals[idx].actual_id : `act-${seq++}`,
          owner_sub: p[0], campaign_id: p[1], source: 'ads', channel: p[2], amount_cents: p[3],
          occurred_on: p[4], reference_id: p[5], note: p[6], evidence: JSON.parse(p[7]),
        };
        if (idx >= 0) actuals[idx] = row; else actuals.push(row);
        return { rows: [{ actual_id: row.actual_id }], rowCount: 1 };
      }
      if (s.startsWith('INSERT INTO oshal_marketing_ad_spend_daily')) {
        writeCount += 1;
        const idx = spendDaily.findIndex((r) => r.owner_sub === p[0] && r.platform === p[2] && r.external_campaign_ref === p[3] && r.spend_date === p[4]);
        const row = {
          spend_id: idx >= 0 ? spendDaily[idx].spend_id : `sp-${seq++}`,
          owner_sub: p[0], campaign_id: p[1], platform: p[2], external_campaign_ref: p[3],
          spend_date: p[4], spend_cents: p[5], impressions: p[6], clicks: p[7], conversions: p[8],
          currency: p[9], actual_id: p[10], evidence: JSON.parse(p[11]),
        };
        if (idx >= 0) spendDaily[idx] = row; else spendDaily.push(row);
        return { rows: [row], rowCount: 1 };
      }
      if (s.startsWith('SELECT spend_id, campaign_id, platform')) {
        const rows = spendDaily.filter((r) => r.owner_sub === p[0]);
        return { rows, rowCount: rows.length };
      }
      if (s.startsWith('INSERT INTO oshal_marketing_ad_budget_proposals')) {
        writeCount += 1;
        const row = {
          proposal_id: `prop-${seq++}`, owner_sub: p[0], campaign_id: p[1], platform: p[2],
          external_campaign_ref: p[3], cycle_month: p[4], current_daily_cents: p[5],
          proposed_daily_cents: p[6], rationale: p[7], status: 'proposed', proposed_by: p[8],
          decided_by: null, decided_at: null, rejected_reason: '', applied_at: null, apply_receipt: null,
        };
        proposals.push(row);
        return { rows: [row], rowCount: 1 };
      }
      if (s.startsWith('SELECT proposal_id, campaign_id, platform')) {
        const rows = proposals.filter((r) => r.owner_sub === p[0]);
        return { rows, rowCount: rows.length };
      }
      if (s.startsWith('SELECT * FROM oshal_marketing_ad_budget_proposals WHERE owner_sub = $1 AND proposal_id = $2')) {
        const rows = proposals.filter((r) => r.owner_sub === p[0] && r.proposal_id === p[1]);
        return { rows, rowCount: rows.length };
      }
      if (s.startsWith('UPDATE oshal_marketing_ad_budget_proposals SET status = $3, decided_by')) {
        writeCount += 1;
        const row = proposals.find((r) => r.owner_sub === p[0] && r.proposal_id === p[1]);
        if (!row) return { rows: [], rowCount: 0 };
        row.status = p[2]; row.decided_by = p[3]; row.decided_at = new Date().toISOString(); row.rejected_reason = p[4];
        return { rows: [row], rowCount: 1 };
      }
      if (s.startsWith("UPDATE oshal_marketing_ad_budget_proposals SET status = 'applied'")) {
        writeCount += 1;
        const row = proposals.find((r) => r.owner_sub === p[0] && r.proposal_id === p[1]);
        if (!row) return { rows: [], rowCount: 0 };
        row.status = 'applied'; row.applied_at = new Date().toISOString(); row.apply_receipt = JSON.parse(p[2]);
        return { rows: [row], rowCount: 1 };
      }
      if (s.startsWith('INSERT INTO oshal_marketing_budget_ledger')) {
        writeCount += 1;
        const row = { entry_id: `led-${seq++}`, user_sub: p[0], campaign_id: p[1], channel: p[2], old_value: p[3], new_value: p[4], status: 'applied' };
        ledger.push(row);
        return { rows: [row], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
  };
  return pool;
}

test('P6 model: validation, apply gate, write-intent hash, and integer-cent rollups', () => {
  const sp = model.normalizeAdSpendInput({
    campaignId: CAMP_A, platform: 'google-ads', externalCampaignRef: 'gads-01',
    spendDate: '2026-12-18', spendUsd: '45.50', impressions: 1200, clicks: 35, conversions: 2,
  });
  assert.equal(sp.ok, true);
  assert.equal(sp.value.platform, 'google_ads');
  assert.equal(sp.value.spendCents, 4550);
  assert.equal(sp.value.actualReferenceId, 'ads:google_ads:gads-01:2026-12-18');

  assert.equal(model.normalizeAdSpendInput({ campaignId: CAMP_A, platform: 'tiktok', externalCampaignRef: 'x', spendCents: 100 }).ok, false);
  assert.equal(model.normalizeAdBudgetProposalInput({ campaignId: CAMP_A, platform: 'meta_ads', externalCampaignRef: 'm1', cycleMonth: '2026-12', currentDailyCents: 5000, proposedDailyCents: 5000, rationale: 'same' }).error, 'unchanged_daily_budget');

  // Strict apply gate: proposed & rejected & applied -> 409, approved without confirm -> 428, approved+confirm -> ok
  assert.equal(model.evaluateAdBudgetApplyGate({ status: 'proposed' }, true).status, 409);
  assert.equal(model.evaluateAdBudgetApplyGate({ status: 'rejected' }, true).status, 409);
  assert.equal(model.evaluateAdBudgetApplyGate({ status: 'applied' }, true).status, 409);
  assert.equal(model.evaluateAdBudgetApplyGate({ status: 'approved' }, false).status, 428);
  assert.equal(model.evaluateAdBudgetApplyGate({ status: 'approved' }, true).ok, true);

  const r1 = model.buildAdWriteIntentReceipt({ proposal_id: 'p1', platform: 'google_ads', external_campaign_ref: 'g1', cycle_month: '2026-12', current_daily_cents: 5000, proposed_daily_cents: 7500 }, { nowIso: '2026-12-19T00:00:00Z' });
  const r2 = model.buildAdWriteIntentReceipt({ proposal_id: 'p1', platform: 'google_ads', external_campaign_ref: 'g1', cycle_month: '2026-12', current_daily_cents: 5000, proposed_daily_cents: 7500 }, { nowIso: '2026-12-19T01:00:00Z' });
  assert.equal(r1.intentHash, r2.intentHash);
  assert.equal(r1.deltaDailyCents, 2500);
  assert.equal(r1.dryRun, true);

  const sum = model.summarizeAdPlatformSpend(
    [{ platform: 'google_ads', spend_cents: 4500, impressions: 1000, clicks: 30, conversions: 0 }],
    [{ platform: 'google_ads', status: 'applied', cycle_month: '2026-11' }, { platform: 'meta_ads', status: 'applied', cycle_month: '2026-10' }],
  );
  const gads = sum.platforms.find((p) => p.platform === 'google_ads');
  assert.equal(gads.cpcCents, 150);
  assert.equal(gads.cpaCents, null, 'zero conversions produces null CPA (NO DATA)');
  assert.deepEqual(sum.appliedCycles, ['2026-10', '2026-11']);
});

test('P6 routes: idempotent daily spend mirrors to campaign actuals, unapproved apply is 409 with zero writes, 3 monthly cycles apply cleanly, and owners are isolated', async () => {
  const adsMod = loadCompiledModule('routes/marketing-ads.js');
  const pool = createStatefulAdsPool();
  const router = makeRouter();
  adsMod.registerAdsRoutes(router, { pool });

  // 1. Daily ad spend mirrors idempotently into oshal_marketing_campaign_actuals with source='ads'
  const sp1 = await callRoute(router, 'POST', '/ads/spend', {
    sub: 'owner-a',
    body: { campaignId: CAMP_A, platform: 'google_ads', externalCampaignRef: 'gads-search-01', spendDate: '2026-12-18', spendUsd: '42.00', impressions: 900, clicks: 28, conversions: 2 },
  });
  assert.equal(sp1.statusCode, 201);
  assert.equal(pool.actuals.length, 1);
  assert.equal(pool.actuals[0].source, 'ads');
  assert.equal(pool.actuals[0].amount_cents, 4200);
  assert.equal(pool.actuals[0].reference_id, 'ads:google_ads:gads-search-01:2026-12-18');

  // Re-ingesting same day updates in place with zero duplicate actual rows
  const sp2 = await callRoute(router, 'POST', '/ads/spend', {
    sub: 'owner-a',
    body: { campaignId: CAMP_A, platform: 'google_ads', externalCampaignRef: 'gads-search-01', spendDate: '2026-12-18', spendUsd: '45.00', impressions: 950, clicks: 30, conversions: 3 },
  });
  assert.equal(sp2.statusCode, 201);
  assert.equal(pool.actuals.length, 1);
  assert.equal(pool.actuals[0].amount_cents, 4500);

  // 2. Unapproved proposal CANNOT write: 409 proposal_not_approved with ZERO database writes
  const draft = await callRoute(router, 'POST', '/ads/proposals', {
    sub: 'owner-a',
    body: { campaignId: CAMP_A, platform: 'google_ads', externalCampaignRef: 'gads-search-01', cycleMonth: '2026-10', currentDailyUsd: '50.00', proposedDailyUsd: '65.00', rationale: 'October reallocation toward search' },
  });
  assert.equal(draft.statusCode, 201);
  const prop1Id = draft.body.proposal.proposal_id;

  const writesBefore = pool.writeCount;
  const blockedApply = await callRoute(router, 'POST', '/ads/proposals/:proposalId/apply', {
    sub: 'owner-a', params: { proposalId: prop1Id }, body: { confirm: true },
  });
  assert.equal(blockedApply.statusCode, 409);
  assert.equal(blockedApply.body.error, 'proposal_not_approved');
  assert.equal(pool.writeCount, writesBefore, 'unapproved apply must perform ZERO writes');

  // Approve requires confirm:true (428) -> approve with confirm:true -> apply requires confirm:true (428) -> apply with confirm:true succeeds
  const noConfApprove = await callRoute(router, 'POST', '/ads/proposals/:proposalId/decide', {
    sub: 'owner-a', params: { proposalId: prop1Id }, body: { decision: 'approve' },
  });
  assert.equal(noConfApprove.statusCode, 428);

  const okApprove = await callRoute(router, 'POST', '/ads/proposals/:proposalId/decide', {
    sub: 'owner-a', params: { proposalId: prop1Id }, body: { decision: 'approve', confirm: true },
  });
  assert.equal(okApprove.statusCode, 200);
  assert.equal(okApprove.body.proposal.status, 'approved');

  const noConfApply = await callRoute(router, 'POST', '/ads/proposals/:proposalId/apply', {
    sub: 'owner-a', params: { proposalId: prop1Id }, body: {},
  });
  assert.equal(noConfApply.statusCode, 428);

  const okApply1 = await callRoute(router, 'POST', '/ads/proposals/:proposalId/apply', {
    sub: 'owner-a', params: { proposalId: prop1Id }, body: { confirm: true },
  });
  assert.equal(okApply1.statusCode, 200);
  assert.equal(okApply1.body.proposal.status, 'applied');
  assert.equal(okApply1.body.writeIntent.deltaDailyCents, 1500);
  assert.equal(pool.ledger.length, 1);

  // Re-applying an applied proposal is refused with 409
  const replayApply = await callRoute(router, 'POST', '/ads/proposals/:proposalId/apply', {
    sub: 'owner-a', params: { proposalId: prop1Id }, body: { confirm: true },
  });
  assert.equal(replayApply.statusCode, 409);
  assert.equal(replayApply.body.error, 'proposal_already_applied');

  // 3. Rejected proposal also refuses apply with 409 and ZERO writes
  const rejDraft = await callRoute(router, 'POST', '/ads/proposals', {
    sub: 'owner-a',
    body: { campaignId: CAMP_A, platform: 'meta_ads', externalCampaignRef: 'meta-retarget', cycleMonth: '2026-10', currentDailyUsd: '30.00', proposedDailyUsd: '90.00', rationale: 'Aggressive test' },
  });
  const rejId = rejDraft.body.proposal.proposal_id;
  await callRoute(router, 'POST', '/ads/proposals/:proposalId/decide', { sub: 'owner-a', params: { proposalId: rejId }, body: { decision: 'reject', reason: 'Too high' } });
  const writesBeforeRej = pool.writeCount;
  const rejApply = await callRoute(router, 'POST', '/ads/proposals/:proposalId/apply', { sub: 'owner-a', params: { proposalId: rejId }, body: { confirm: true } });
  assert.equal(rejApply.statusCode, 409);
  assert.equal(rejApply.body.error, 'proposal_rejected');
  assert.equal(pool.writeCount, writesBeforeRej);

  // 4. Complete 2 more monthly cycles (2026-11 and 2026-12) so 3 monthly reallocation cycles are recorded
  for (const [cycle, plat, ref, cur, next] of [
    ['2026-11', 'linkedin_ads', 'li-abm-01', '40.00', '55.00'],
    ['2026-12', 'microsoft_ads', 'ms-brand-01', '25.00', '35.00'],
  ]) {
    const p = await callRoute(router, 'POST', '/ads/proposals', {
      sub: 'owner-a',
      body: { campaignId: CAMP_A, platform: plat, externalCampaignRef: ref, cycleMonth: cycle, currentDailyUsd: cur, proposedDailyUsd: next, rationale: `Cycle ${cycle} shift` },
    });
    const pid = p.body.proposal.proposal_id;
    await callRoute(router, 'POST', '/ads/proposals/:proposalId/decide', { sub: 'owner-a', params: { proposalId: pid }, body: { decision: 'approve', confirm: true } });
    const app = await callRoute(router, 'POST', '/ads/proposals/:proposalId/apply', { sub: 'owner-a', params: { proposalId: pid }, body: { confirm: true } });
    assert.equal(app.statusCode, 200);
  }

  const summaryA = await callRoute(router, 'GET', '/ads/summary', { sub: 'owner-a' });
  assert.equal(summaryA.statusCode, 200);
  assert.deepEqual(summaryA.body.appliedCycles, ['2026-10', '2026-11', '2026-12']);
  assert.equal(summaryA.body.totals.appliedProposals, 3);
  assert.equal(summaryA.body.totals.spendCents, 4500);

  // 5. Two-owner isolation: Owner B sees 0 spend, 0 proposals, and gets 404 on Owner A's campaign & proposal
  const summaryB = await callRoute(router, 'GET', '/ads/summary', { sub: 'owner-b' });
  assert.equal(summaryB.body.totals.spendCents, 0);
  assert.equal(summaryB.body.proposals.length, 0);
  const crossSpend = await callRoute(router, 'POST', '/ads/spend', {
    sub: 'owner-b',
    body: { campaignId: CAMP_A, platform: 'google_ads', externalCampaignRef: 'x', spendDate: '2026-12-18', spendUsd: '10.00' },
  });
  assert.equal(crossSpend.statusCode, 404);
  const crossApply = await callRoute(router, 'POST', '/ads/proposals/:proposalId/apply', {
    sub: 'owner-b', params: { proposalId: prop1Id }, body: { confirm: true },
  });
  assert.equal(crossApply.statusCode, 404);
});

test('P6 migration 015 enforces ENABLE + FORCE ROW LEVEL SECURITY with exact-owner policy on both tables', () => {
  const sql = readFileSync(join(pkgDir, 'migrations', '015-marketing-ads-proposals.sql'), 'utf8');
  for (const tbl of ['oshal_marketing_ad_spend_daily', 'oshal_marketing_ad_budget_proposals']) {
    assert.match(sql, new RegExp(`ALTER TABLE ${tbl} ENABLE ROW LEVEL SECURITY`));
    assert.match(sql, new RegExp(`ALTER TABLE ${tbl} FORCE ROW LEVEL SECURITY`));
    assert.match(sql, new RegExp(`CREATE POLICY ${tbl}_exact_owner ON ${tbl}`));
  }
  assert.match(sql, /current_setting\('oshal\.current_sub', true\)/);
  assert.doesNotMatch(sql, /is_operator/i, 'exact-owner tables must carry zero operator bypass');
});
