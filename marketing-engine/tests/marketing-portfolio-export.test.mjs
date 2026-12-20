import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const pkgDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const model = require(join(pkgDir, 'routes', 'marketing-portfolio-export-model.js'));

function makeRouter() {
  const routes = [];
  const add = (method) => (routePath, ...handlers) => {
    routes.push({ method, path: routePath, handler: handlers[handlers.length - 1] });
  };
  return { routes, get: add('GET'), head: add('HEAD'), post: add('POST'), put: add('PUT'), patch: add('PATCH'), delete: add('DELETE') };
}

function loadCompiledModule(relPath) {
  const full = join(pkgDir, relPath);
  const src = readFileSync(full, 'utf8');
  const mod = { exports: {} };
  const stubs = {
    express: { Router: () => makeRouter() },
    '@/shared/logger': { createChildLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) },
    '@/shared/services/database': { runRuntimeSchemaBootstrap: async () => {}, buildOwnerRlsPolicyStatements: () => [] },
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

async function invoke(router, method, routePath, { sub = 'owner-a', query = {} } = {}) {
  const entry = router.routes.find((r) => r.method === method && r.path === routePath);
  assert.ok(entry, `route registered: ${method} ${routePath}`);
  const req = { method, path: routePath, params: {}, query, body: {}, headers: {}, oidc: sub ? { user: { sub } } : null };
  const res = {
    statusCode: 200, headers: {}, headersSent: false, body: undefined, ended: false,
    setHeader(k, v) { this.headers[String(k).toLowerCase()] = v; },
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; this.headersSent = true; return this; },
    send(payload) { this.body = payload; this.headersSent = true; return this; },
    end() { this.ended = true; this.headersSent = true; return this; },
  };
  await entry.handler(req, res);
  return res;
}

test('parsePortfolioFilters rejects invalid parameters and caller-supplied scope overrides', () => {
  assert.equal(model.parsePortfolioFilters({ user_sub: 'other' }).error, 'scope_override_forbidden');
  assert.equal(model.parsePortfolioFilters({ tenantId: 't-1' }).error, 'scope_override_forbidden');
  assert.equal(model.parsePortfolioFilters({ owner: 'bob' }).error, 'scope_override_forbidden');
  assert.equal(model.parsePortfolioFilters({ status: 'bogus' }).error, 'invalid_status');
  assert.equal(model.parsePortfolioFilters({ motion: 'viral' }).error, 'invalid_motion');
  assert.equal(model.parsePortfolioFilters({ stage: '9' }).error, 'invalid_stage');
  const parsed = model.parsePortfolioFilters({ status: 'active', motion: 'revenue', stage: '2', q: '  Launch  ' });
  assert.deepEqual(parsed, { ok: true, filters: { status: 'active', motion: 'revenue', stage: 2, q: 'Launch' } });
});

test('buildCampaignPortfolioSummary, CSV formula neutralization, and JSON snapshot omit secrets and user_sub', () => {
  const summary = model.buildCampaignPortfolioSummary({
    campaigns: [
      {
        campaign_id: 'c-1', user_sub: 'owner-a', slug: 'launch-q4', name: '=CMD|calc Launch', product: '+Open Swarm Pro',
        motion: 'revenue', status: 'active', stage: 2, budget_monthly_usd: '250.50', channels: ['linkedin', 'email'],
        updated_at: '2026-12-18T10:00:00Z',
      },
      {
        campaign_id: 'c-2', user_sub: 'owner-a', slug: 'community-notes', name: '@Community Notes', product: 'Open Swarm Core',
        motion: 'adoption', status: 'draft', stage: 0, budget_monthly_usd: '0', channels: ['mastodon'],
        updated_at: '2026-12-17T10:00:00Z',
      },
    ],
    channels: [
      { user_sub: 'owner-a', channel: 'linkedin', enabled: true, standing_authorization: false, daily_cap: 3 },
      { user_sub: 'owner-a', channel: 'email', enabled: true, standing_authorization: false, daily_cap: 0 },
      { user_sub: 'owner-a', channel: 'mastodon', enabled: false, standing_authorization: false, daily_cap: 2 },
    ],
    content: [
      { campaign_id: 'c-1', status: 'draft' },
      { campaign_id: 'c-1', status: 'published' },
      { campaign_id: 'c-1', status: 'published' },
    ],
    proposals: [{ campaign_id: 'c-1', status: 'proposed' }],
    filters: { status: 'all', motion: 'all', stage: null, q: '' },
  });

  assert.equal(summary.totals.totalCampaigns, 2);
  assert.equal(summary.totals.filteredCount, 2);
  assert.equal(summary.totals.totalMonthlyBudgetCents, 25050);
  assert.equal(summary.totals.armedChannelsCount, 1, 'enabled with cap 0 is NOT armed');
  assert.equal(summary.totals.disarmedChannelsCount, 2);
  assert.equal(summary.totals.publishedContentCount, 2);
  assert.equal(summary.totals.pendingProposalsCount, 1);

  const csv = model.renderPortfolioCsv(summary);
  assert.match(csv, /'=CMD\|calc Launch/);
  assert.match(csv, /'\+Open Swarm Pro/);
  assert.match(csv, /'@Community Notes/);
  assert.match(csv, /250\.50/);

  const snap = model.buildPortfolioExportSnapshot(summary, '2026-12-19T12:00:00Z');
  assert.equal(snap.format, 'marketing-portfolio-v1');
  assert.equal(JSON.stringify(snap).includes('user_sub'), false);
});

test('compiled /campaigns/portfolio-summary and GET/HEAD /campaigns/export.{csv,json} enforce 401, 400, headers, and owner isolation', async () => {
  const routesMod = loadCompiledModule('routes/marketing-routes.js');
  const db = {
    campaigns: [
      { campaign_id: 'c-a', user_sub: 'owner-a', slug: 'alpha', name: '=SUM(1,2) Alpha', product: 'Open Swarm', motion: 'revenue', status: 'active', stage: 2, budget_monthly_usd: '125.00', channels: ['email'], updated_at: '2026-12-18T00:00:00Z' },
      { campaign_id: 'c-b', user_sub: 'owner-b', slug: 'secret-b', name: 'Owner B Secret', product: 'Other', motion: 'adoption', status: 'active', stage: 1, budget_monthly_usd: '999.00', channels: ['linkedin'], updated_at: '2026-12-18T00:00:00Z' },
    ],
    channels: [{ user_sub: 'owner-a', channel: 'email', enabled: true, standing_authorization: false, daily_cap: 10 }],
    content: [{ user_sub: 'owner-a', campaign_id: 'c-a', status: 'published' }],
    proposals: [{ user_sub: 'owner-a', campaign_id: 'c-a', status: 'proposed' }],
  };
  const sqlLog = [];
  const pool = {
    async query(sql, params = []) {
      sqlLog.push(sql);
      const sub = params[0];
      if (sql.includes('FROM oshal_marketing_campaigns')) return { rows: db.campaigns.filter((r) => r.user_sub === sub) };
      if (sql.includes('FROM oshal_marketing_channel_authorizations')) return { rows: db.channels.filter((r) => r.user_sub === sub) };
      if (sql.includes('FROM oshal_marketing_content')) return { rows: db.content.filter((r) => r.user_sub === sub) };
      if (sql.includes('FROM oshal_marketing_budget_ledger')) return { rows: db.proposals.filter((r) => r.user_sub === sub) };
      return { rows: [] };
    },
  };
  const router = routesMod.createMarketingRoutes({ pool, appPackageDir: pkgDir });

  assert.equal((await invoke(router, 'GET', '/campaigns/portfolio-summary', { sub: null })).statusCode, 401);
  assert.equal((await invoke(router, 'GET', '/campaigns/export.csv', { sub: null })).statusCode, 401);
  assert.equal((await invoke(router, 'GET', '/campaigns/portfolio-summary', { sub: 'owner-a', query: { user_sub: 'owner-b' } })).statusCode, 400);
  assert.equal((await invoke(router, 'GET', '/campaigns/export.json', { sub: 'owner-a', query: { status: 'invalid' } })).statusCode, 400);

  const summaryRes = await invoke(router, 'GET', '/campaigns/portfolio-summary', { sub: 'owner-a', query: { status: 'active' } });
  assert.equal(summaryRes.statusCode, 200);
  assert.equal(summaryRes.headers['cache-control'], 'private, no-store');
  assert.equal(summaryRes.headers['x-content-type-options'], 'nosniff');
  assert.equal(summaryRes.body.campaigns.length, 1);
  assert.equal(summaryRes.body.totals.totalMonthlyBudgetCents, 12500);
  assert.equal(JSON.stringify(summaryRes.body).includes('Owner B Secret'), false);

  const csvRes = await invoke(router, 'GET', '/campaigns/export.csv', { sub: 'owner-a' });
  assert.equal(csvRes.statusCode, 200);
  assert.equal(csvRes.headers['cache-control'], 'private, no-store');
  assert.equal(csvRes.headers['x-content-type-options'], 'nosniff');
  assert.match(csvRes.headers['content-disposition'], /attachment; filename="marketing-campaigns\.csv"/);
  assert.match(csvRes.body, /"'=SUM\(1,2\) Alpha"/);
  assert.doesNotMatch(csvRes.body, /Owner B Secret/);

  const csvHead = await invoke(router, 'HEAD', '/campaigns/export.csv', { sub: 'owner-a' });
  assert.equal(csvHead.statusCode, 200);
  assert.equal(csvHead.ended, true);
  assert.equal(csvHead.body, undefined);
  assert.ok(Number(csvHead.headers['content-length']) > 0);

  const jsonRes = await invoke(router, 'GET', '/campaigns/export.json', { sub: 'owner-a' });
  assert.equal(jsonRes.statusCode, 200);
  assert.equal(jsonRes.headers['cache-control'], 'private, no-store');
  assert.match(jsonRes.headers['content-disposition'], /attachment; filename="marketing-campaigns\.json"/);
  const parsed = JSON.parse(jsonRes.body);
  assert.equal(parsed.format, 'marketing-portfolio-v1');
  assert.equal(parsed.campaigns.length, 1);
  assert.equal(JSON.stringify(parsed).includes('owner-a'), false);

  const jsonHead = await invoke(router, 'HEAD', '/campaigns/export.json', { sub: 'owner-a' });
  assert.equal(jsonHead.statusCode, 200);
  assert.equal(jsonHead.ended, true);
  assert.equal(sqlLog.some((s) => /\b(INSERT|UPDATE|DELETE)\b/i.test(s)), false, 'zero writes on GET/HEAD');
});
