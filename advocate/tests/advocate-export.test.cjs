'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const PKG = path.resolve(__dirname, '..');
const TOOLCHAIN = process.env.STORE_CI_TOOLCHAIN || path.resolve(PKG, '../scripts/toolchain/node_modules');
const yaml = require(path.join(TOOLCHAIN, 'js-yaml'));
const exp = require('../routes/advocate-export');

function loadRouterFactory() {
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
    delete require.cache[require.resolve('../routes/advocate-routes')];
    return require('../routes/advocate-routes').createAdvocateRoutes;
  } finally {
    Module._load = orig;
  }
}

async function invoke(router, method, routePath, { user = { sub: 'owner-a' }, headers = {}, params = {}, query = {}, body = {} } = {}) {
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
  await entry.handler({ method, headers, oidc: user ? { user } : null, params, query, body }, res);
  return out;
}

function makeFixturePool() {
  const charters = [
    { id: 'ch-1', owner_sub: 'owner-a', slug: 'alpha-ops', title: '=CMD("alpha")', goal_statement: '+Goal A', status: 'active', budget_stage: 'stage_0' },
    { id: 'ch-2', owner_sub: 'owner-b', slug: 'beta-secret', title: 'Private Beta', goal_statement: 'Owner B only', status: 'active', budget_stage: 'stage_1' },
  ];
  const gates = [
    { id: 'g-1', owner_sub: 'owner-a', charter_id: 'ch-1', sequence: 0, code: 'G0', name: 'Scope', status: 'approved', scope_allowed_json: '[]', exit_criteria_json: '["Spec signed"]' },
    { id: 'g-2', owner_sub: 'owner-a', charter_id: 'ch-1', sequence: 1, code: 'G1', name: 'Proof', status: 'working', scope_allowed_json: '[]', exit_criteria_json: '["QA passed"]' },
  ];
  const items = [
    { id: 'wi-1', owner_sub: 'owner-a', charter_id: 'ch-1', gate_id: 'g-2', kind: 'evidence', criterion: 'QA passed', title: '=HYPERLINK("bad")', detail: '@detail, "quoted" Bearer replace-with-demo-token-9999', status: 'done' },
    { id: 'wi-2', owner_sub: 'owner-a', charter_id: 'ch-1', gate_id: 'g-2', kind: 'blocker', criterion: null, title: '-Needs cert', detail: 'Pending SSL api_key=replace-with-demo-secret', status: 'open' },
  ];
  const briefs = [
    { id: 'br-1', owner_sub: 'owner-a', charter_id: 'ch-1', gate_id: 'g-2', kind: 'spend', title: '+Domain', recommendation: 'Register domain', one_time_cents: 1500, monthly_cents: 250, options_json: '[]', pros_cons_json: '{}', status: 'pending', decision_note: null, decided_at: null },
  ];
  const requests = [{ id: 'rq-1', owner_sub: 'owner-a', charter_id: 'ch-1', request_kind: 'fix', title: 'Check webhook', detail: 'TLS check', priority: 'high', status: 'open' }];
  return {
    async query(sql, p = []) {
      const s = String(sql).replace(/\s+/g, ' ').trim();
      if (s.startsWith('SELECT * FROM advocate_charters WHERE owner_sub = $1 ORDER BY')) return { rows: charters.filter((c) => c.owner_sub === p[0]) };
      if (s.includes('FROM advocate_charters WHERE owner_sub = $1 AND (id = $2 OR slug = $2)')) return { rows: charters.filter((c) => c.owner_sub === p[0] && (c.id === p[1] || c.slug === p[1])) };
      if (s.includes('FROM advocate_gates')) return { rows: gates.filter((g) => g.owner_sub === p[0] && g.charter_id === p[1]) };
      if (s.includes('FROM advocate_workspace_items')) return { rows: items.filter((i) => i.owner_sub === p[0] && i.charter_id === p[1]) };
      if (s.includes('FROM advocate_briefs')) return { rows: briefs.filter((b) => b.owner_sub === p[0] && b.charter_id === p[1]) };
      if (s.includes('FROM advocate_swarm_requests')) return { rows: requests.filter((r) => r.owner_sub === p[0] && r.charter_id === p[1]) };
      return { rows: [] };
    },
  };
}

test('advocate export helpers: formula neutralization, filtering, and redaction of owner_sub', () => {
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
  const storeCsv = require('../lib/advocate-store').briefsToCsv([{
    id: 'b-sec', kind: 'spend', status: 'pending', title: '\ufeff=CMD()',
    one_time_cents: 100, monthly_cents: 0, recommendation: ' \u200b+Run Bearer replace-with-demo-token-5555', decision_note: '\u00a0@note',
  }]);
  assert.match(storeCsv, /'\ufeff=CMD\(\)/);
  assert.match(storeCsv, /' \u200b\+Run Bearer \[redacted\]/);
  assert.equal(storeCsv.includes('replace-with-demo-token-5555'), false);
  assert.equal(exp.textCsvCell('plain, "quoted"'), '"plain, ""quoted"""');
  assert.equal(exp.formatUsdCents(1550), '15.50');
  assert.equal(exp.normalizeExportFormat('CSV'), 'csv');
  assert.equal(exp.normalizeExportFormat('json'), 'json');
  assert.equal(exp.normalizeExportFormat('MD'), 'md');
  assert.equal(exp.normalizeExportFormat(['csv']), null);
  assert.equal(exp.normalizeExportFormat('xml'), null);
  const filtered = exp.filterWorkspaceItems(
    [{ kind: 'evidence', status: 'done', title: 'SSL verified' }, { kind: 'blocker', status: 'open', title: 'DNS' }],
    { kind: 'evidence', q: 'ssl' },
  );
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].title, 'SSL verified');
  const payload = exp.workspaceItemsToJsonPayload(
    { id: 'c1', owner_sub: 'secret-owner', slug: 's1', title: 'T1' },
    [{ id: 'i1', owner_sub: 'secret-owner', kind: 'task', status: 'open', gate_id: 'g1', title: 'Do X' }],
    new Map([['g1', 'G1']]),
  );
  assert.equal(JSON.stringify(payload).includes('secret-owner'), false);
});

test('advocate export routes: 401 auth, 400 format, portfolio summary, and charters CSV GET/HEAD headers', async () => {
  const router = loadRouterFactory()({ pool: makeFixturePool() });

  assert.equal((await invoke(router, 'GET', '/summary', { user: null })).statusCode, 401);
  assert.equal((await invoke(router, 'GET', '/exports/charters', { user: null })).statusCode, 401);
  assert.equal((await invoke(router, 'GET', '/charters/:id/exports/workspace', { user: null, params: { id: 'ch-1' } })).statusCode, 401);

  const summary = await invoke(router, 'GET', '/summary');
  assert.equal(summary.statusCode, 200);
  assert.equal(summary.body.totals.charters, 1);
  assert.equal(summary.body.totals.gates_approved, 1);
  assert.equal(summary.body.totals.briefs_pending, 1);
  assert.equal(summary.body.totals.pending_one_time_cents, 1500);
  assert.equal(summary.body.totals.autonomous_spend_cap_cents, 0);
  assert.equal(JSON.stringify(summary.body).includes('beta-secret'), false);
  assert.equal(JSON.stringify(summary.body).includes('owner-a'), false);

  assert.equal((await invoke(router, 'GET', '/exports/charters', { query: { format: 'xlsx' } })).statusCode, 400);

  const chCsv = await invoke(router, 'GET', '/exports/charters', { query: { format: 'csv' } });
  assert.equal(chCsv.statusCode, 200);
  assert.equal(chCsv.headers['cache-control'], 'private, no-store');
  assert.equal(chCsv.headers['x-content-type-options'], 'nosniff');
  assert.equal(chCsv.headers['content-disposition'], 'attachment; filename="advocate-charters.csv"');
  assert.equal(Number(chCsv.headers['content-length']), Buffer.byteLength(chCsv.body, 'utf8'));
  assert.match(chCsv.body, /"'=CMD\(""alpha""\)"/);
  assert.match(chCsv.body, /'\+Goal A/);

  const chHead = await invoke(router, 'HEAD', '/exports/charters', { query: { format: 'csv' } });
  assert.equal(chHead.statusCode, 200);
  assert.equal(chHead.ended, true);
  assert.equal(chHead.body, null);
  assert.equal(chHead.headers['cache-control'], 'private, no-store');
  assert.equal(chHead.headers['content-length'], chCsv.headers['content-length']);
});

test('advocate export routes: workspace CSV/JSON filtering, briefs HEAD hardening, and cross-owner 404 isolation', async () => {
  const router = loadRouterFactory()({ pool: makeFixturePool() });

  const wsCsv = await invoke(router, 'GET', '/charters/:id/exports/workspace', { params: { id: 'ch-1' }, query: { format: 'csv', kind: 'evidence' } });
  assert.equal(wsCsv.statusCode, 200);
  assert.equal(wsCsv.headers['content-disposition'], 'attachment; filename="alpha-ops-workspace.csv"');
  assert.match(wsCsv.body, /"'=HYPERLINK\(""bad""\)"/);
  assert.equal(wsCsv.body.includes('Needs cert'), false);

  const wsJson = await invoke(router, 'GET', '/charters/:id/exports/workspace', { params: { id: 'ch-1' }, query: { format: 'json' } });
  assert.equal(wsJson.statusCode, 200);
  const parsed = JSON.parse(wsJson.body);
  assert.equal(parsed.count, 2);
  assert.equal(wsJson.body.includes('owner-a'), false);

  const wsHead = await invoke(router, 'HEAD', '/charters/:id/exports/workspace', { params: { id: 'ch-1' }, query: { format: 'json' } });
  assert.equal(wsHead.statusCode, 200);
  assert.equal(wsHead.ended, true);
  assert.equal(wsHead.body, null);

  const brHead = await invoke(router, 'HEAD', '/charters/:id/export.csv', { params: { id: 'ch-1' } });
  assert.equal(brHead.statusCode, 200);
  assert.equal(brHead.headers['cache-control'], 'private, no-store');
  assert.equal(brHead.ended, true);

  const foreign = await invoke(router, 'GET', '/charters/:id/exports/workspace', { user: { sub: 'owner-b' }, params: { id: 'ch-1' } });
  assert.equal(foreign.statusCode, 404);
});

test('advocate Wave 133: 403 caller-override refusal, strict query pollution rejection, HEAD /summary & Markdown briefs', async () => {
  const router = loadRouterFactory()({ pool: makeFixturePool() });
  for (const hdr of exp.CALLER_OVERRIDE_HEADERS) {
    const r = await invoke(router, 'GET', '/summary', { headers: { [hdr]: 'spoofed-owner' } });
    assert.equal(r.statusCode, 403, `header ${hdr} must return 403`);
    assert.equal(r.body.error, 'caller_override_refused');
    assert.equal(r.headers['cache-control'], 'private, no-store');
    assert.equal(r.headers['x-content-type-options'], 'nosniff');
  }
  assert.equal((await invoke(router, 'GET', '/summary', { query: { bogus: '1' } })).statusCode, 400);
  assert.equal((await invoke(router, 'GET', '/summary', { query: { status: ['active', 'paused'] } })).statusCode, 400);
  assert.equal((await invoke(router, 'GET', '/summary', { query: { q: { nested: 'x' } } })).statusCode, 400);
  assert.equal((await invoke(router, 'GET', '/summary', { query: { status: 'bogus' } })).statusCode, 400);
  assert.equal((await invoke(router, 'GET', '/charters/:id/exports/workspace', { params: { id: 'ch-1' }, query: { kind: ['task', 'note'] } })).statusCode, 400);
  assert.equal((await invoke(router, 'GET', '/charters/:id/export.csv', { params: { id: 'ch-1' }, query: { extra: '1' } })).statusCode, 400);

  const sumGet = await invoke(router, 'GET', '/summary');
  const sumHead = await invoke(router, 'HEAD', '/summary');
  assert.equal(sumGet.headers['cache-control'], 'private, no-store');
  assert.equal(sumGet.headers['x-content-type-options'], 'nosniff');
  assert.equal(sumHead.statusCode, 200);
  assert.equal(sumHead.ended, true);
  assert.equal(sumHead.headers['cache-control'], 'private, no-store');
  assert.ok(Number(sumHead.headers['content-length']) > 10);

  const chMd = await invoke(router, 'GET', '/exports/charters', { query: { format: 'md' } });
  const chMdHead = await invoke(router, 'HEAD', '/exports/charters', { query: { format: 'md' } });
  assert.equal(chMd.statusCode, 200);
  assert.equal(chMd.headers['content-disposition'], 'attachment; filename="advocate-charters.md"');
  assert.match(chMd.headers['content-type'], /text\/markdown/);
  assert.equal(chMdHead.headers['content-length'], chMd.headers['content-length']);
  assert.match(chMd.body, /# Business Advocate Portfolio Brief/);
  assert.equal(chMd.body.includes('owner-a'), false);

  const wsMd = await invoke(router, 'GET', '/charters/:id/exports/workspace', { params: { id: 'ch-1' }, query: { format: 'md' } });
  const wsMdHead = await invoke(router, 'HEAD', '/charters/:id/exports/workspace', { params: { id: 'ch-1' }, query: { format: 'md' } });
  assert.equal(wsMd.statusCode, 200);
  assert.equal(wsMd.headers['content-disposition'], 'attachment; filename="alpha-ops-workspace.md"');
  assert.equal(wsMdHead.headers['content-length'], wsMd.headers['content-length']);
  assert.equal(wsMd.body.includes('replace-with-demo-token-9999'), false);
  assert.equal(wsMd.body.includes('replace-with-demo-secret'), false);
  assert.match(wsMd.body, /\[redacted\]/);
});

test('advocate authorization.yaml: bindings <= 256, read-only export bindings, and zero ambiguous collisions', () => {
  const doc = yaml.load(fs.readFileSync(path.join(PKG, 'authorization.yaml'), 'utf8'));
  const http = doc.bindings.http || [];
  assert.ok(http.length <= 256, `bindings.http must stay <= 256 (got ${http.length})`);
  for (const id of ['summary-read', 'summary-head', 'charters-export-get', 'charters-export-head', 'workspace-export-get', 'workspace-export-head', 'briefs-export-head']) {
    const b = http.find((x) => x.id === id);
    assert.ok(b, `missing binding ${id}`);
    assert.deepEqual(b.allOf, ['advocate.read']);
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
