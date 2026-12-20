'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const PKG = path.resolve(__dirname, '..');
const TOOLCHAIN = process.env.STORE_CI_TOOLCHAIN || path.resolve(PKG, '../scripts/toolchain/node_modules');
const yaml = require(path.join(TOOLCHAIN, 'js-yaml'));
const exp = require('../routes/growth-export');

function loadFactory() {
  const orig = Module._load;
  Module._load = function stubExpress(request, parent, isMain) {
    if (request === 'express') {
      return {
        Router() {
          const stack = [];
          const add = (method) => (p, ...fns) => stack.push({ method, path: p, handler: fns[fns.length - 1] });
          return { stack, get: add('GET'), head: add('HEAD'), post: add('POST'), put: add('PUT'), delete: add('DELETE') };
        },
      };
    }
    return orig.apply(this, arguments);
  };
  try {
    delete require.cache[require.resolve('../routes/growth-routes')];
    return require('../routes/growth-routes').createLocalGrowthRoutes;
  } finally {
    Module._load = orig;
  }
}

async function invoke(router, method, routePath, { sub = 'owner-a', headers = {}, params = {}, query = {}, body = {} } = {}) {
  const entry = router.stack.find((r) => r.method === method && r.path === routePath);
  assert.ok(entry, `missing route ${method} ${routePath}`);
  const out = { statusCode: 200, headers: {}, body: null, ended: false };
  const res = {
    setHeader(k, v) { out.headers[k.toLowerCase()] = v; },
    type(v) { out.headers['content-type'] = v; return this; },
    status(c) { out.statusCode = c; return this; },
    json(b) { out.body = b; return this; },
    send(b) { out.body = b; return this; },
    end() { out.ended = true; return this; },
  };
  await entry.handler({ method, headers, oidc: sub ? { user: { sub } } : null, params, query, body }, res);
  return out;
}

function makeFixturePool() {
  const db = {
    locations: [
      { id: 'loc-1', owner_sub: 'owner-a', business_slug: 'sample-handyman', title: 'Harborview Handyman', verification_status: 'verified', phone_e164: '+15550100199' },
      { id: 'loc-2', owner_sub: 'owner-b', business_slug: 'private-b', title: 'Secret B', verification_status: 'live', phone_e164: '+15550100999' },
    ],
    phones: [
      { id: 'ph-1', owner_sub: 'owner-a', business_slug: 'sample-handyman', area_code: '555', monthly_cents: 115, status: 'published_to_site', assigned_phone_e164: '+15550100199' },
    ],
    campaigns: [
      { id: 'ad-1', owner_sub: 'owner-a', business_slug: 'sample-handyman', channel: 'google_lsa', name: '=CMD("lsa")', objective: '+Leads', utm_campaign: 'lsa-1', daily_cap_cents: 2500, monthly_cap_cents: 50000, spent_cents: 10000, leads_count: 5, booked_count: 2, revenue_cents: 45000, status: 'approved' },
      { id: 'ad-2', owner_sub: 'owner-a', business_slug: 'sample-cleaning', channel: 'meta_local', name: 'Meta Local', objective: 'Hosts', utm_campaign: 'meta-1', daily_cap_cents: 1500, monthly_cap_cents: 30000, spent_cents: 0, leads_count: 0, booked_count: 0, revenue_cents: 0, status: 'pending_approval' },
      { id: 'ad-b', owner_sub: 'owner-b', business_slug: 'private-b', channel: 'google_search', name: 'Owner B Secret Ad', objective: 'Hidden', utm_campaign: 'b-only', daily_cap_cents: 5000, monthly_cap_cents: 100000, spent_cents: 0, leads_count: 0, booked_count: 0, revenue_cents: 0, status: 'approved' },
    ],
    citations: [
      { id: 'cit-1', owner_sub: 'owner-a', business_slug: 'sample-handyman', directory: 'Google Business Profile', status: 'ready', listing_url: '', notes: '@verify, "soon" Bearer replace-with-demo-token-4444' },
      { id: 'cit-b', owner_sub: 'owner-b', business_slug: 'private-b', directory: 'Secret Directory', status: 'live', listing_url: '', notes: 'Owner B' },
    ],
    outreach: [
      { id: 'out-1', owner_sub: 'owner-a', business_slug: 'sample-cleaning', segment: 'str_property_manager', org_name: '-Coastal PM', estimated_units: 25, status: 'draft', draft_subject: '=SUM(1,2)', draft_message: 'Turnover quote api_key=replace-with-demo-secret' },
      { id: 'out-b', owner_sub: 'owner-b', business_slug: 'private-b', segment: 'condo_hoa', org_name: 'Owner B HOA', estimated_units: 99, status: 'draft', draft_subject: 'Secret', draft_message: 'Hidden' },
    ],
  };
  return {
    async query(sql, p = []) {
      const s = String(sql).replace(/\s+/g, ' ').trim();
      if (s.includes('FROM growth_gbp_locations')) return { rows: db.locations.filter((r) => r.owner_sub === p[0]) };
      if (s.includes('FROM growth_phone_orders')) return { rows: db.phones.filter((r) => r.owner_sub === p[0] && (!s.includes("status = 'pending_approval'") || r.status === 'pending_approval')) };
      if (s.includes('FROM growth_ad_campaigns')) return { rows: db.campaigns.filter((r) => r.owner_sub === p[0] && (!s.includes("status = 'pending_approval'") || r.status === 'pending_approval')) };
      if (s.includes('FROM growth_citations')) return { rows: db.citations.filter((r) => r.owner_sub === p[0]) };
      if (s.includes('FROM growth_outreach_targets')) return { rows: db.outreach.filter((r) => r.owner_sub === p[0]) };
      return { rows: [] };
    },
  };
}

test('local-growth export helpers: formula neutralization, filtering, and redaction of owner_sub', () => {
  assert.equal(exp.textCsvCell('=1+1'), "'=1+1");
  assert.equal(exp.textCsvCell('+cmd'), "'+cmd");
  assert.equal(exp.textCsvCell('-10'), "'-10");
  assert.equal(exp.textCsvCell('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(exp.textCsvCell('  =1+1'), "'  =1+1");
  assert.equal(exp.textCsvCell('\u0000+cmd'), "'\u0000+cmd");
  assert.equal(exp.textCsvCell('\u00a0-10'), "'\u00a0-10");
  assert.equal(exp.textCsvCell('\u200b@SUM(A1)'), "'\u200b@SUM(A1)");
  assert.equal(exp.textCsvCell('\ufeff=CMD()'), "'\ufeff=CMD()");
  assert.equal(exp.textCsvCell('Bearer replace-with-demo-token-123456').includes('replace-with-demo-token-123456'), false);
  assert.equal(exp.textCsvCell('a, "b"'), '"a, ""b"""');
  assert.equal(exp.normalizeExportFormat('csv'), 'csv');
  assert.equal(exp.normalizeExportFormat('JSON'), 'json');
  assert.equal(exp.normalizeExportFormat('md'), 'md');
  assert.equal(exp.normalizeExportFormat(['csv']), null);
  assert.equal(exp.normalizeExportFormat('pdf'), null);
  const rows = exp.sanitizeCampaignRows([{ id: '1', owner_sub: 'secret-owner', business_slug: 'b', channel: 'google_lsa', name: 'N', spent_cents: 10000, leads_count: 5, booked_count: 2, revenue_cents: 45000, status: 'approved' }]);
  assert.equal(JSON.stringify(rows).includes('secret-owner'), false);
  assert.equal(rows[0].roas_bps, 45000);
  assert.equal(rows[0].recommendation, 'scale_winner');
});

test('local-growth export routes: 401 auth, 400 format, traction summary, and campaigns CSV GET/HEAD headers', async () => {
  const router = loadFactory()({ pool: makeFixturePool() });

  assert.equal((await invoke(router, 'GET', '/summary', { sub: null })).statusCode, 401);
  assert.equal((await invoke(router, 'GET', '/exports/campaigns', { sub: null })).statusCode, 401);
  assert.equal((await invoke(router, 'GET', '/exports/citations', { sub: null })).statusCode, 401);
  assert.equal((await invoke(router, 'GET', '/exports/outreach', { sub: null })).statusCode, 401);

  const summary = await invoke(router, 'GET', '/summary');
  assert.equal(summary.statusCode, 200);
  assert.equal(summary.body.totals.gbp_locations, 1);
  assert.equal(summary.body.totals.gbp_verified, 1);
  assert.equal(summary.body.totals.phones_published, 1);
  assert.equal(summary.body.totals.pending_approvals, 1);
  assert.equal(summary.body.totals.campaigns_total, 2);
  assert.equal(summary.body.totals.outreach_estimated_units, 25);
  assert.equal(JSON.stringify(summary.body).includes('owner-a'), false);
  assert.equal(JSON.stringify(summary.body).includes('Owner B'), false);

  assert.equal((await invoke(router, 'GET', '/exports/campaigns', { query: { format: 'xml' } })).statusCode, 400);

  const adCsv = await invoke(router, 'GET', '/exports/campaigns', { query: { format: 'csv', channel: 'google_lsa' } });
  assert.equal(adCsv.statusCode, 200);
  assert.equal(adCsv.headers['cache-control'], 'private, no-store');
  assert.equal(adCsv.headers['x-content-type-options'], 'nosniff');
  assert.equal(adCsv.headers['content-disposition'], 'attachment; filename="local-growth-campaigns.csv"');
  assert.equal(Number(adCsv.headers['content-length']), Buffer.byteLength(adCsv.body, 'utf8'));
  assert.match(adCsv.body, /"'=CMD\(""lsa""\)"/);
  assert.equal(adCsv.body.includes('Meta Local'), false);
  assert.equal(adCsv.body.includes('Owner B Secret Ad'), false);

  const adHead = await invoke(router, 'HEAD', '/exports/campaigns', { query: { format: 'csv', channel: 'google_lsa' } });
  assert.equal(adHead.statusCode, 200);
  assert.equal(adHead.ended, true);
  assert.equal(adHead.body, null);
  assert.equal(adHead.headers['content-length'], adCsv.headers['content-length']);
});

test('local-growth export routes: citations and outreach CSV/JSON GET/HEAD exports isolate owners and neutralize formulas', async () => {
  const router = loadFactory()({ pool: makeFixturePool() });

  const citCsv = await invoke(router, 'GET', '/exports/citations', { query: { format: 'csv' } });
  assert.equal(citCsv.statusCode, 200);
  assert.equal(citCsv.headers['content-disposition'], 'attachment; filename="local-growth-citations.csv"');
  assert.match(citCsv.body, /"'@verify, ""soon"" Bearer \[redacted\]"/);
  assert.equal(citCsv.body.includes('replace-with-demo-token-4444'), false);
  assert.equal(citCsv.body.includes('Secret Directory'), false);

  const citHead = await invoke(router, 'HEAD', '/exports/citations', { query: { format: 'csv' } });
  assert.equal(citHead.statusCode, 200);
  assert.equal(citHead.ended, true);

  const outCsv = await invoke(router, 'GET', '/exports/outreach', { query: { format: 'csv' } });
  assert.equal(outCsv.statusCode, 200);
  assert.match(outCsv.body, /'-Coastal PM/);
  assert.match(outCsv.body, /"'=SUM\(1,2\)"/);
  assert.equal(outCsv.body.includes('Owner B HOA'), false);

  const outJson = await invoke(router, 'GET', '/exports/outreach', { query: { format: 'json' } });
  assert.equal(outJson.statusCode, 200);
  assert.equal(JSON.parse(outJson.body).count, 1);
  assert.equal(outJson.body.includes('owner-a'), false);

  const outHead = await invoke(router, 'HEAD', '/exports/outreach', { query: { format: 'json' } });
  assert.equal(outHead.statusCode, 200);
  assert.equal(outHead.ended, true);
});

test('local-growth Wave 133: 403 caller-override refusal, strict query pollution rejection, HEAD /summary & Markdown briefs', async () => {
  const router = loadFactory()({ pool: makeFixturePool() });
  for (const hdr of exp.CALLER_OVERRIDE_HEADERS) {
    const r = await invoke(router, 'GET', '/summary', { headers: { [hdr]: 'spoofed-owner' } });
    assert.equal(r.statusCode, 403, `header ${hdr} must return 403`);
    assert.equal(r.body.error, 'caller_override_refused');
    assert.equal(r.headers['cache-control'], 'private, no-store');
    assert.equal(r.headers['x-content-type-options'], 'nosniff');
  }
  assert.equal((await invoke(router, 'GET', '/summary', { query: { bogus: '1' } })).statusCode, 400);
  assert.equal((await invoke(router, 'GET', '/summary', { query: { channel: ['google_lsa', 'meta_local'] } })).statusCode, 400);
  assert.equal((await invoke(router, 'GET', '/summary', { query: { q: { nested: 'x' } } })).statusCode, 400);
  assert.equal((await invoke(router, 'GET', '/summary', { query: { channel: 'bogus_channel' } })).statusCode, 400);
  assert.equal((await invoke(router, 'GET', '/exports/citations', { query: { status: ['ready', 'live'] } })).statusCode, 400);
  assert.equal((await invoke(router, 'GET', '/exports/outreach', { query: { unknown: '1' } })).statusCode, 400);

  const sumGet = await invoke(router, 'GET', '/summary');
  const sumHead = await invoke(router, 'HEAD', '/summary');
  assert.equal(sumGet.headers['cache-control'], 'private, no-store');
  assert.equal(sumGet.headers['x-content-type-options'], 'nosniff');
  assert.equal(sumHead.statusCode, 200);
  assert.equal(sumHead.ended, true);
  assert.equal(sumHead.headers['cache-control'], 'private, no-store');
  assert.ok(Number(sumHead.headers['content-length']) > 10);

  for (const [routePath, filename, heading] of [
    ['/exports/campaigns', 'local-growth-campaigns.md', '# Local Growth Campaigns Brief'],
    ['/exports/citations', 'local-growth-citations.md', '# Local Growth NAP Citations Brief'],
    ['/exports/outreach', 'local-growth-outreach.md', '# Local Growth B2B Outreach Brief'],
  ]) {
    const g = await invoke(router, 'GET', routePath, { query: { format: 'md' } });
    const h = await invoke(router, 'HEAD', routePath, { query: { format: 'md' } });
    assert.equal(g.statusCode, 200);
    assert.equal(g.headers['content-disposition'], `attachment; filename="${filename}"`);
    assert.match(g.headers['content-type'], /text\/markdown/);
    assert.equal(h.headers['content-length'], g.headers['content-length']);
    assert.ok(g.body.includes(heading));
    assert.equal(g.body.includes('owner-a'), false);
    assert.equal(g.body.includes('replace-with-demo-token-4444'), false);
    assert.equal(g.body.includes('replace-with-demo-secret'), false);
  }
});

test('local-growth authorization.yaml: bindings <= 256, read-only export bindings, and zero ambiguous collisions', () => {
  const doc = yaml.load(fs.readFileSync(path.join(PKG, 'authorization.yaml'), 'utf8'));
  const http = doc.bindings.http || [];
  assert.ok(http.length <= 256, `bindings.http must stay <= 256 (got ${http.length})`);
  for (const id of ['summary-read', 'summary-head', 'campaigns-export-get', 'campaigns-export-head', 'citations-export-get', 'citations-export-head', 'outreach-export-get', 'outreach-export-head']) {
    const b = http.find((x) => x.id === id);
    assert.ok(b, `missing binding ${id}`);
    assert.deepEqual(b.allOf, ['growth.read']);
  }
  const split = (p) => String(p).split('/').filter(Boolean);
  for (let i = 0; i < http.length; i += 1) {
    for (let j = i + 1; j < http.length; j += 1) {
      if (http[i].method !== http[j].method) continue;
      const a = split(http[i].path);
      const b = split(http[j].path);
      if (a.length !== b.length) continue;
      const collides = a.every((seg, k) => seg.startsWith(':') || b[k].startsWith(':') || seg === b[k]);
      assert.equal(collides, false, `ambiguous binding collision: ${http[i].method} ${http[i].path} vs ${http[j].path}`);
    }
  }
});
