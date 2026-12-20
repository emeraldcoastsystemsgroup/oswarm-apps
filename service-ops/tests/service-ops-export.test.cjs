'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const PKG = path.resolve(__dirname, '..');
const TOOLCHAIN = process.env.STORE_CI_TOOLCHAIN || path.resolve(PKG, '../scripts/toolchain/node_modules');
const yaml = require(path.join(TOOLCHAIN, 'js-yaml'));
const exp = require('../routes/service-ops-export');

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
    delete require.cache[require.resolve('../routes/service-ops-routes')];
    return require('../routes/service-ops-routes').createServiceOpsRoutes;
  } finally {
    Module._load = orig;
  }
}

async function invoke(router, method, routePath, { sub = 'owner-a', params = {}, query = {}, body = {}, headers = {} } = {}) {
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
  await entry.handler({ method, oidc: sub ? { user: { sub } } : null, params, query, body, headers }, res);
  return out;
}

function makePool() {
  const db = {
    businesses: [
      { id: 'b-1', owner_sub: 'owner-a', slug: 'sample-handyman', display_name: 'Harborview Handyman' },
      { id: 'b-b', owner_sub: 'owner-b', slug: 'owner-b-biz', display_name: 'Secret Biz' },
    ],
    visits: [{ id: 'v-1', owner_sub: 'owner-a', visit_date: '2026-12-19', status: 'scheduled' }],
    leads: [
      { id: 'l-1', owner_sub: 'owner-a', business_slug: 'sample-handyman', business_name: 'Harborview Handyman', source: 'voicemail', full_name: '=CMD("caller")', caller_phone: '+15550100199', summary: '+Urgent slider', urgency: 'urgent', status: 'new', estimate_low_cents: 12000, estimate_high_cents: 18000, sla_due_at: '2026-12-19T12:00:00Z' },
      { id: 'l-b', owner_sub: 'owner-b', business_slug: 'owner-b-biz', business_name: 'Secret Biz', source: 'website', full_name: 'Owner B Lead', caller_phone: '+15550100999', summary: 'Hidden', urgency: 'normal', status: 'new' },
    ],
    quotes: [
      { id: 'q-1', owner_sub: 'owner-a', quote_number: 'Q-1001', business_slug: 'sample-handyman', full_name: 'Pat Guest', title: '-Drywall Patch', status: 'accepted', total_cents: 45000, deposit_cents: 11250, public_token: 'replace-with-quote-public-token', valid_until: '2027-01-15' },
      { id: 'q-b', owner_sub: 'owner-b', quote_number: 'Q-9999', business_slug: 'owner-b-biz', full_name: 'Secret', title: 'Private', status: 'draft', total_cents: 99000, deposit_cents: 0, public_token: 'replace-with-owner-b-token' },
    ],
    invoices: [
      { id: 'inv-1', owner_sub: 'owner-a', invoice_number: 'INV-1001', business_slug: 'sample-handyman', business_name: 'Harborview Handyman', full_name: 'Pat Guest', due_date: '2026-12-30', status: 'issued', total_cents: 45000, balance_cents: 33750, public_token: 'replace-with-invoice-public-token' },
    ],
    contractors: [
      { id: 'c-1', owner_sub: 'owner-a', display_name: '@Crew Alpha', trade: 'handyman', status: 'active', w9_on_file: true, coi_expires_on: '2027-06-01', w9_doc_ref: 'vault://w9-secret', coi_doc_ref: 'vault://coi-secret', payout_bps: 6500, ytd_paid_cents: 250000, zones_json: '["harborview","bayshore"]' },
    ],
  };
  return {
    async query(sql, p = []) {
      const s = String(sql).replace(/\s+/g, ' ').trim();
      if (s.includes('FROM svc_businesses')) return { rows: db.businesses.filter((r) => r.owner_sub === p[0]) };
      if (s.includes('FROM svc_visits')) return { rows: db.visits.filter((r) => r.owner_sub === p[0] && r.visit_date === p[1]) };
      if (s.includes('FROM svc_leads')) return { rows: db.leads.filter((r) => r.owner_sub === p[0]) };
      if (s.includes('FROM svc_quotes')) return { rows: db.quotes.filter((r) => r.owner_sub === p[0]) };
      if (s.includes('FROM svc_invoices')) return { rows: db.invoices.filter((r) => r.owner_sub === p[0]) };
      if (s.includes('FROM svc_contractors')) return { rows: db.contractors.filter((r) => r.owner_sub === p[0]) };
      return { rows: [] };
    },
  };
}

test('service-ops export helpers: formula neutralization and secret/token/owner_sub redaction', () => {
  assert.equal(exp.textCsvCell('=1+1'), "'=1+1");
  assert.equal(exp.textCsvCell('+cmd'), "'+cmd");
  assert.equal(exp.textCsvCell('-10'), "'-10");
  assert.equal(exp.textCsvCell('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(exp.textCsvCell('   =CMD'), "'   =CMD");
  assert.equal(exp.textCsvCell('\n=1+1'), "' =1+1");
  assert.equal(exp.textCsvCell('\u0000  +2+3'), "'  +2+3");
  assert.equal(exp.textCsvCell('\u00a0@SUM(1)'), "'\u00a0@SUM(1)");
  assert.equal(exp.textCsvCell('\u200b-1'), "'\u200b-1");
  assert.equal(exp.textCsvCell('\ufeff=1'), "'\ufeff=1");
  assert.equal(exp.mdCell('a|b`<x>`'), 'a\\|b\\`&lt;x&gt;\\`');
  assert.equal(exp.normalizeExportFormat('csv'), 'csv');
  assert.equal(exp.normalizeExportFormat('JSON'), 'json');
  assert.equal(exp.normalizeExportFormat('MD'), 'md');
  assert.equal(exp.normalizeExportFormat('yaml'), null);
  assert.equal(exp.normalizeExportFormat(['csv', 'json']), null);

  assert.equal(exp.parseExportQuery({ extra: '1' }, 'leads').ok, false);
  assert.equal(exp.parseExportQuery({ status: ['new', 'won'] }, 'leads').ok, false);
  assert.equal(exp.parseExportQuery({ q: { nested: 'x' } }, 'leads').ok, false);
  assert.equal(exp.parseExportQuery({ date: 'not-a-date' }, 'summary').ok, false);
  assert.equal(exp.parseExportQuery({ date: '2026-12-19' }, 'summary').ok, true);

  const q = exp.sanitizeQuote({ id: 'q1', owner_sub: 'sub-secret', quote_number: 'Q-1', public_token: 'replace-with-tok', total_cents: 1000 });
  assert.equal(JSON.stringify(q).includes('sub-secret'), false);
  assert.equal(JSON.stringify(q).includes('replace-with-tok'), false);

  const c = exp.sanitizeContractor({ id: 'c1', owner_sub: 'sub-secret', display_name: 'Crew', w9_on_file: true, coi_expires_on: '2027-01-01', w9_doc_ref: 'vault://w9', ytd_paid_cents: 210000 }, '2026-12-19');
  assert.equal(c.dispatch_eligible, true);
  assert.equal(c.needs_1099_nec, true);
  assert.equal(JSON.stringify(c).includes('vault://w9'), false);
});

test('service-ops routes refuse caller-identity override headers with strict 403 and security headers', async () => {
  let queries = 0;
  const router = loadFactory()({ pool: { async query() { queries += 1; return { rows: [] }; } } });
  for (const header of ['x-user-id', 'X-Forwarded-User', 'x-oshal-tenant-id', 'x-impersonate-user']) {
    for (const [m, p] of [['GET', '/summary'], ['HEAD', '/summary'], ['GET', '/exports/leads'], ['GET', '/today']]) {
      const r = await invoke(router, m, p, { headers: { [header]: 'spoof' } });
      assert.equal(r.statusCode, 403, `${m} ${p} with ${header} must return 403`);
      assert.equal(r.headers['cache-control'], 'private, no-store');
      assert.equal(r.headers['x-content-type-options'], 'nosniff');
      assert.equal(r.body.error, 'caller_override_refused');
    }
  }
  assert.equal(queries, 0, 'refused override requests must never hit SQL');
});

test('service-ops export routes: 401 auth, 400 format, summary rollup, and leads/quotes GET/HEAD headers', async () => {
  const router = loadFactory()({ pool: makePool() });

  assert.equal((await invoke(router, 'GET', '/summary', { sub: null })).statusCode, 401);
  assert.equal((await invoke(router, 'GET', '/exports/leads', { sub: null })).statusCode, 401);
  assert.equal((await invoke(router, 'GET', '/exports/quotes', { sub: null })).statusCode, 401);
  assert.equal((await invoke(router, 'GET', '/exports/unpaid', { sub: null })).statusCode, 401);
  assert.equal((await invoke(router, 'GET', '/exports/contractors', { sub: null })).statusCode, 401);

  const sum = await invoke(router, 'GET', '/summary', { query: { date: '2026-12-19' } });
  assert.equal(sum.statusCode, 200);
  assert.equal(sum.headers['cache-control'], 'private, no-store');
  assert.equal(sum.headers['x-content-type-options'], 'nosniff');
  assert.equal(Number(sum.headers['content-length']), Buffer.byteLength(JSON.stringify(sum.body), 'utf8'));
  assert.equal(sum.body.totals.businesses, 1);
  assert.equal(sum.body.totals.visits_today, 1);
  assert.equal(sum.body.totals.leads_urgent, 1);
  assert.equal(sum.body.totals.unpaid_balance_cents, 33750);
  assert.equal(sum.body.totals.contractors_compliant, 1);
  assert.equal(sum.body.totals.contractors_1099_due, 1);

  const sumHead = await invoke(router, 'HEAD', '/summary', { query: { date: '2026-12-19' } });
  assert.equal(sumHead.statusCode, 200);
  assert.equal(sumHead.ended, true);
  assert.equal(sumHead.headers['content-length'], sum.headers['content-length']);
  assert.equal((await invoke(router, 'GET', '/summary', { query: { bogus: '1' } })).statusCode, 400);
  assert.equal((await invoke(router, 'GET', '/exports/leads', { query: { format: 'xml' } })).statusCode, 400);
  assert.equal((await invoke(router, 'GET', '/exports/leads', { query: { status: ['new', 'won'] } })).statusCode, 400);

  const lCsv = await invoke(router, 'GET', '/exports/leads', { query: { format: 'csv', urgency: 'urgent' } });
  assert.equal(lCsv.statusCode, 200);
  assert.equal(lCsv.headers['cache-control'], 'private, no-store');
  assert.equal(lCsv.headers['x-content-type-options'], 'nosniff');
  assert.equal(lCsv.headers['content-disposition'], 'attachment; filename="service-ops-leads.csv"');
  assert.equal(Number(lCsv.headers['content-length']), Buffer.byteLength(lCsv.body, 'utf8'));
  assert.match(lCsv.body, /"'=CMD\(""caller""\)"/);
  assert.match(lCsv.body, /'\+Urgent slider/);
  assert.equal(lCsv.body.includes('Owner B Lead'), false);

  const lHead = await invoke(router, 'HEAD', '/exports/leads', { query: { format: 'csv', urgency: 'urgent' } });
  assert.equal(lHead.statusCode, 200);
  assert.equal(lHead.ended, true);
  assert.equal(lHead.body, null);
  assert.equal(lHead.headers['content-length'], lCsv.headers['content-length']);
});

test('service-ops export routes: quotes, unpaid invoices, and contractors redact tokens/docs and isolate owners', async () => {
  const router = loadFactory()({ pool: makePool() });

  const qJson = await invoke(router, 'GET', '/exports/quotes', { query: { format: 'json' } });
  assert.equal(qJson.statusCode, 200);
  assert.equal(JSON.parse(qJson.body).count, 1);
  assert.equal(qJson.body.includes('replace-with-quote-public-token'), false);
  assert.equal(qJson.body.includes('owner-a'), false);
  assert.equal(qJson.body.includes('Q-9999'), false);

  const uCsv = await invoke(router, 'GET', '/exports/unpaid', { query: { format: 'csv' } });
  assert.equal(uCsv.statusCode, 200);
  assert.equal(uCsv.headers['content-disposition'], 'attachment; filename="service-ops-unpaid.csv"');
  assert.match(uCsv.body, /INV-1001/);
  assert.equal(uCsv.body.includes('replace-with-invoice-public-token'), false);

  const cCsv = await invoke(router, 'GET', '/exports/contractors', { query: { format: 'csv' } });
  assert.equal(cCsv.statusCode, 200);
  assert.match(cCsv.body, /'@Crew Alpha/);
  assert.match(cCsv.body, /,2500\.00,yes,/);
  assert.equal(cCsv.body.includes('vault://w9-secret'), false);

  for (const p of ['/exports/leads', '/exports/quotes', '/exports/unpaid', '/exports/contractors']) {
    const md = await invoke(router, 'GET', p, { query: { format: 'md' } });
    assert.equal(md.statusCode, 200);
    assert.match(md.headers['content-type'], /^text\/markdown/i);
    assert.equal(md.headers['cache-control'], 'private, no-store');
    assert.equal(md.headers['x-content-type-options'], 'nosniff');
    assert.equal(Number(md.headers['content-length']), Buffer.byteLength(md.body, 'utf8'));
    assert.equal(md.body.includes('replace-with-'), false);
    assert.equal(md.body.includes('vault://'), false);
    assert.equal(md.body.includes('owner-a'), false);
    const h = await invoke(router, 'HEAD', p, { query: { format: 'md' } });
    assert.equal(h.statusCode, 200);
    assert.equal(h.ended, true);
    assert.equal(h.headers['content-length'], md.headers['content-length']);
  }
});

test('service-ops authorization.yaml: bindings <= 256, read-only export bindings, and zero ambiguous collisions', () => {
  const doc = yaml.load(fs.readFileSync(path.join(PKG, 'authorization.yaml'), 'utf8'));
  const http = doc.bindings.http || [];
  assert.ok(http.length <= 256, `bindings.http must stay <= 256 (got ${http.length})`);
  for (const id of ['summary-read', 'summary-head', 'leads-export-get', 'leads-export-head', 'quotes-export-get', 'quotes-export-head', 'unpaid-export-get', 'unpaid-export-head', 'contractors-export-get', 'contractors-export-head']) {
    const b = http.find((x) => x.id === id);
    assert.ok(b, `missing binding ${id}`);
    assert.deepEqual(b.allOf, ['ops.read']);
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
