import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const pkgDir = join(here, '..');
const roiModel = require(join(pkgDir, 'routes', 'marketing-roi-model.js'));

function loadCompiledAttribution() {
  const cache = new Map();
  const makeRouter = () => {
    const routes = [];
    const add = (method) => (p, ...h) => routes.push({ method, path: p, handler: h[h.length - 1] });
    return { routes, get: add('GET'), post: add('POST'), put: add('PUT'), patch: add('PATCH'), delete: add('DELETE') };
  };
  const stubs = {
    express: { Router: makeRouter },
    '@/shared/logger': { createChildLogger: () => ({ info() {}, warn() {}, error() {}, debug() {} }) },
    '@/shared/services/database': { runRuntimeSchemaBootstrap: async () => {}, buildOwnerRlsPolicyStatements: () => [] },
    '@/shared/security/explicit-write-confirmation': { hasExplicitWriteConfirmation: () => false, confirmationRequiredPayload: () => ({ error: 'confirmation_required' }) },
    '@/app/connectors/runtime': {},
    '@/app/security/auth-middleware': { getSessionUserSub: (req) => req?.oidc?.user?.sub || null },
  };
  const load = (rel) => {
    const full = join(pkgDir, rel);
    if (cache.has(full)) return cache.get(full);
    const mod = { exports: {} };
    cache.set(full, mod.exports);
    const src = fs.readFileSync(full, 'utf8');
    const req = (id) => {
      if (id in stubs) return stubs[id];
      if (id.startsWith('./')) {
        const t = join(dirname(full), id.endsWith('.js') ? id : `${id}.js`);
        return load(t.slice(pkgDir.length + 1));
      }
      return require(id);
    };
    new Function('require', 'module', 'exports', '__filename', '__dirname', src)(req, mod, mod.exports, full, dirname(full));
    cache.set(full, mod.exports);
    return mod.exports;
  };
  return { makeRouter, mod: load('routes/marketing-attribution.js') };
}

async function invoke(router, method, path, { sub = 'owner-a', query = {} } = {}) {
  const entry = router.routes.find((r) => r.method === method && r.path === path);
  assert.ok(entry, `registered ${method} ${path}`);
  const headers = {};
  const res = {
    statusCode: 200,
    body: undefined,
    headers,
    setHeader(k, v) { headers[k.toLowerCase()] = v; },
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
    send(b) { this.body = b; return this; },
  };
  await entry.handler({ method, path, params: {}, query, body: {}, headers: {}, oidc: sub ? { user: { sub } } : null }, res);
  return res;
}

test('pure ROI model computes exact integer-cent ROAS/CAC, multi-touch split, date window, and honest NO DATA', () => {
  const report = roiModel.buildChannelRoiBreakdown({
    campaigns: [
      { campaign_id: 'c1', slug: 'launch-q4', name: 'Launch Q4', status: 'active' },
      { campaign_id: 'c2', slug: 'nurture-drip', name: 'Nurture Drip', status: 'active' },
      { campaign_id: 'c3', slug: 'idle-camp', name: 'Idle Campaign', status: 'draft' },
    ],
    events: [
      { campaign_slug: 'launch-q4', medium: 'social', source: 'linkedin', event: 'visits', value: 200, ts: '2026-11-10T12:00:00Z' },
      { campaign_slug: 'nurture-drip', medium: 'email', source: 'newsletter', event: 'visits', value: 50, ts: '2026-11-12T12:00:00Z' },
      { campaign_slug: 'launch-q4', medium: 'social', source: 'linkedin', event: 'visits', value: 999, ts: '2026-10-01T12:00:00Z' },
    ],
    actuals: [
      { campaign_id: 'c1', channel: 'social', amount_cents: 5000, occurred_on: '2026-11-10' },
      { campaign_id: 'c2', channel: 'email', amount_cents: 1000, occurred_on: '2026-11-12' },
    ],
    conversions: [
      { contact_id: 'u1', campaign_slug: 'launch-q4', medium: 'social', kind: 'signup', amount_cents: 0, occurred_at: '2026-11-10T13:00:00Z' },
      { contact_id: 'u1', campaign_slug: 'nurture-drip', medium: 'email', kind: 'purchase', amount_cents: 15000, occurred_at: '2026-11-13T14:00:00Z' },
    ],
    deliveries: [
      { campaign_id: 'c2', campaign_slug: 'nurture-drip', status: 'sent', clicked_at: '2026-11-12T15:00:00Z', created_at: '2026-11-12T12:00:00Z' },
      { campaign_id: 'c2', campaign_slug: 'nurture-drip', status: 'sent', clicked_at: null, created_at: '2026-11-12T12:05:00Z' },
    ],
    fromIso: '2026-11-01T00:00:00.000Z',
    toIso: '2026-11-30T23:59:59.999Z',
    fromMs: Date.parse('2026-11-01T00:00:00.000Z'),
    toMs: Date.parse('2026-11-30T23:59:59.999Z'),
  });

  assert.equal(report.totals.spendCents, 6000);
  assert.equal(report.totals.revenueCents, 15000);
  assert.equal(report.totals.netCents, 9000);
  assert.equal(report.totals.roas, 2.5);
  assert.equal(report.totals.cacCents, 3000);
  assert.equal(report.totals.visits, 250, 'October event excluded by November window');
  assert.equal(report.totals.clickRatePct, 50);

  const launch = report.campaigns.find((c) => c.campaignSlug === 'launch-q4');
  const nurture = report.campaigns.find((c) => c.campaignSlug === 'nurture-drip');
  const idle = report.campaigns.find((c) => c.campaignSlug === 'idle-camp');
  assert.equal(launch.firstTouchRevenueCents, 15000, 'first-touch credits launch-q4 for u1 purchase');
  assert.equal(launch.lastTouchRevenueCents, 0);
  assert.equal(nurture.lastTouchRevenueCents, 15000, 'last-touch credits nurture-drip');
  assert.equal(nurture.firstTouchRevenueCents, 0);
  assert.equal(nurture.roas, 15);
  assert.equal(idle.status, 'NO DATA');
  assert.equal(idle.roas, null);
  assert.equal(idle.cacCents, null);
});

test('CSV renderer escapes RFC-4180 quotes and neutralizes spreadsheet formula prefixes', () => {
  assert.equal(roiModel.sanitizeCsvCell('=CMD("calc")'), `"'=CMD(""calc"")"`);
  assert.equal(roiModel.sanitizeCsvCell('+123'), "'+123");
  assert.equal(roiModel.sanitizeCsvCell('-5'), "'-5");
  assert.equal(roiModel.sanitizeCsvCell('@SUM(A1)'), "'@SUM(A1)");
  const report = roiModel.buildChannelRoiBreakdown({
    campaigns: [{ campaign_id: 'c1', slug: 'spring', name: '=HYPERLINK("bad","Spring, Sale")', status: 'active' }],
    actuals: [{ campaign_id: 'c1', channel: 'email', amount_cents: 2500, occurred_on: '2026-11-10' }],
    conversions: [{ campaign_slug: 'spring', medium: 'email', kind: 'purchase', amount_cents: 7500, occurred_at: '2026-11-11T00:00:00Z' }],
  });
  const csv = roiModel.renderAttributionRoiCsv(report);
  assert.match(csv, /^scope,key,label,status,/);
  assert.match(csv, /"'=HYPERLINK\(""bad"",""Spring, Sale""\)"/);
  assert.match(csv, /channel,email,email,ok,0,1,0,1,0,,,25\.00,75\.00,50\.00,75\.00,75\.00,3\.00,25\.00,NO DATA/);
  assert.match(csv, /total,all,All recorded,ok,/);
});

test('compiled /attribution/roi and /attribution/roi.csv enforce auth, date validation, and owner isolation', async () => {
  const { makeRouter, mod } = loadCompiledAttribution();
  const router = makeRouter();
  const pool = {
    async query(sql, params = []) {
      const owner = params[0];
      if (owner !== 'owner-a') return { rows: [] };
      if (/FROM oshal_marketing_campaigns/.test(sql)) {
        return { rows: [{ campaign_id: 'c1', slug: 'q4', name: 'Q4 Push', status: 'active' }] };
      }
      if (/FROM oshal_marketing_campaign_actuals/.test(sql)) {
        return { rows: [{ actual_id: 'a1', campaign_id: 'c1', source: 'manual', channel: 'email', amount_cents: 4000, occurred_on: '2026-11-05' }] };
      }
      if (/FROM oshal_marketing_conversions/.test(sql)) {
        return { rows: [{ conversion_id: 'v1', contact_id: null, campaign_slug: 'q4', medium: 'email', source: 'newsletter', kind: 'purchase', amount_cents: 12000, occurred_at: '2026-11-06T10:00:00Z' }] };
      }
      return { rows: [] };
    },
  };
  mod.registerAttributionRoutes(router, { pool });

  assert.equal((await invoke(router, 'GET', '/attribution/roi', { sub: null })).statusCode, 401);
  assert.equal((await invoke(router, 'GET', '/attribution/roi.csv', { sub: null })).statusCode, 401);
  assert.equal((await invoke(router, 'GET', '/attribution/roi', { query: { from: 'not-a-date' } })).statusCode, 400);
  assert.equal((await invoke(router, 'GET', '/attribution/roi', { query: { from: '2026-12-01', to: '2026-11-01' } })).statusCode, 400);

  const ok = await invoke(router, 'GET', '/attribution/roi', { sub: 'owner-a', query: { from: '2026-11-01', to: '2026-11-30' } });
  assert.equal(ok.statusCode, 200);
  assert.equal(ok.body.totals.spendCents, 4000);
  assert.equal(ok.body.totals.revenueCents, 12000);
  assert.equal(ok.body.totals.roas, 3);

  const other = await invoke(router, 'GET', '/attribution/roi', { sub: 'owner-b' });
  assert.equal(other.statusCode, 200);
  assert.equal(other.body.totals.status, 'NO DATA');
  assert.equal(other.body.campaigns.length, 0);

  const csvRes = await invoke(router, 'GET', '/attribution/roi.csv', { sub: 'owner-a' });
  assert.equal(csvRes.statusCode, 200);
  assert.match(csvRes.headers['content-type'], /text\/csv/);
  assert.match(csvRes.headers['content-disposition'], /marketing-attribution-roi\.csv/);
  assert.equal(csvRes.headers['x-content-type-options'], 'nosniff');
  assert.match(csvRes.body, /campaign,q4,Q4 Push,ok,.*40\.00,120\.00,80\.00/);
});
