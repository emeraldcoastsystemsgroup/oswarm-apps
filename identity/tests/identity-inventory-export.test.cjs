/**
 * -----------------------------------------------------------------------------
 * @module identity-inventory-export.test
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const exportLib = require('../routes/identity-inventory-export');

function sampleInventory() {
  return [
    {
      provider: 'google',
      label: 'alice@example.test',
      account: 'alice@example.test',
      shared: false,
      isDefault: true,
      expiry: '2026-12-25T00:00:00.000Z',
      refreshable: true,
      expired: false,
      expiring: false,
      access_token: 'replace-with-access-credential',
      refresh_token: 'replace-with-refresh-credential',
    },
    {
      provider: 'smartthings',
      label: '=Home Hub, "Main"',
      account: 'ops@home.example.test',
      shared: true,
      isDefault: false,
      expiry: '2026-12-10T00:00:00.000Z',
      refreshable: false,
      expired: true,
      expiring: false,
    },
    {
      provider: 'linkedin',
      label: 'Work Profile',
      account: 'work@corp.example.test',
      shared: false,
      isDefault: false,
      expiry: '2026-12-28T00:00:00.000Z',
      refreshable: false,
      expired: false,
      expiring: true,
    },
  ];
}

function loadCreateIdentityRoutes(accessibleRows) {
  const orig = Module._load;
  const routePath = require.resolve('../routes/identity-routes');
  delete require.cache[routePath];
  const fakeRouter = () => {
    const routes = new Map();
    const add = (m) => (p, h) => routes.set(`${m} ${p}`, h);
    return {
      routes,
      use() {},
      get: add('GET'),
      head: add('HEAD'),
      post: add('POST'),
    };
  };
  Module._load = function (request, parent, isMain) {
    if (request === 'express') return { Router: fakeRouter };
    if (request === './identity-summary') return { createIdentitySummaryRoutes: () => fakeRouter() };
    if (request === '@/shared/logger') {
      return { createChildLogger: () => ({ error() {}, warn() {}, info() {}, debug() {} }) };
    }
    if (request === '@/features/agent-management') {
      return { BotNodeClient: class {}, createRegistryEndpointResolver: () => ({}) };
    }
    if (request === '@/app/routes/connector-tenancy') {
      return {
        accessibleConnections: async (_pool, sub) => (sub === 'owner-a' ? accessibleRows : []),
        isConnectionExpired: (r) => Boolean(r.expired),
        isConnectionExpiring: (r) => Boolean(r.expiring),
      };
    }
    if (request === '@/app/routes/inline-bot-execution') {
      return { executeBotOrInline: async () => ({ response: '' }) };
    }
    return orig.call(this, request, parent, isMain);
  };
  try {
    return require(routePath).createIdentityRoutes;
  } finally {
    Module._load = orig;
    delete require.cache[routePath];
  }
}

async function callRoute(handler, req) {
  const res = {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    status(code) { this.statusCode = code; return this; },
    json(obj) { this.body = obj; return this; },
    send(val) { this.body = val; return this; },
    end(val = '') { this.body = val; return this; },
  };
  await handler(req, res);
  return res;
}

test('csvCell quotes RFC 4180 delimiters and neutralizes spreadsheet formula leads', () => {
  assert.equal(exportLib.csvCell(true), 'true');
  assert.equal(exportLib.csvCell('=SUM(A1:A5)'), "'=SUM(A1:A5)");
  assert.equal(exportLib.csvCell('   =SUM(A1:A5)'), "'   =SUM(A1:A5)");
  assert.equal(exportLib.csvCell('+1+1'), "'+1+1");
  assert.equal(exportLib.csvCell('-cmd|"/c calc"'), "\"'-cmd|\"\"/c calc\"\"\"");
  assert.equal(exportLib.csvCell('@corp, "main"'), "\"'@corp, \"\"main\"\"\"");
});

test('parseInventoryExportQuery enforces strict allowlist and fails closed', () => {
  assert.deepEqual(exportLib.parseInventoryExportQuery({}), {
    ok: true, filter: { status: 'all', scope: 'all', q: '' },
  });
  assert.deepEqual(exportLib.parseInventoryExportQuery({ status: 'Needs-Attention', scope: 'Shared', q: ' smart ' }), {
    ok: true, filter: { status: 'needs-attention', scope: 'shared', q: 'smart' },
  });
  assert.equal(exportLib.parseInventoryExportQuery({ extra: '1' }).ok, false);
  assert.equal(exportLib.parseInventoryExportQuery({ status: 'revoked' }).ok, false);
  assert.equal(exportLib.parseInventoryExportQuery({ scope: 'org' }).ok, false);
  assert.equal(exportLib.parseInventoryExportQuery({ q: 'a'.repeat(101) }).ok, false);
  assert.equal(exportLib.parseInventoryExportQuery({ q: ['a', 'b'] }).ok, false);
});

test('projection redacts raw emails, drops credential fields, and builds formula-safe CSV & JSON exports', () => {
  const rows = sampleInventory();
  const json = exportLib.buildInventoryJsonExport(rows, { status: 'all', scope: 'all', q: '' });
  assert.equal(json.schema, 'oshal.identity.connections.v1');
  assert.equal(json.exported, 'oshal.identity.connections');
  assert.equal(json.redacted, true);
  assert.deepEqual(json.summary, { healthy: 1, expiring: 1, needsAttention: 1 });
  const sum = exportLib.buildInventorySummary(rows, { status: 'all', scope: 'all', q: '' });
  assert.equal(sum.schema, 'oshal.identity.summary.v1');
  assert.deepEqual(sum.summary, { healthy: 1, expiring: 1, needsAttention: 1, personal: 2, shared: 1, providers: 3 });
  assert.equal(json.connections[0].label, '***@example.test');
  assert.equal(json.connections[0].accountDomain, 'example.test');
  const serialized = JSON.stringify(json);
  assert.doesNotMatch(serialized, /alice@example\.test/);
  assert.doesNotMatch(serialized, /ops@home\.example\.test/);
  assert.doesNotMatch(serialized, /replace-with-access-credential/);
  assert.doesNotMatch(serialized, /replace-with-refresh-credential/);

  const csv = exportLib.inventoryToCsv(rows, { status: 'needs-attention', scope: 'shared', q: 'smart' });
  const lines = csv.trim().split('\r\n');
  assert.equal(lines.length, 2);
  assert.match(lines[1], /"'=Home Hub, ""Main"""/);
  assert.match(lines[1], /,home\.example\.test,shared,false,needs-attention,/);
  assert.doesNotMatch(csv, /ops@home\.example\.test/);
});

test('compiled identity-routes serves 401/400/503/200 CSV & JSON exports across legacy and native kernel modes', async () => {
  const prevEgress = process.env.OSHAL_EGRESS;
  try {
    process.env.OSHAL_EGRESS = 'kernel';
    const createIdentityRoutes = loadCreateIdentityRoutes([]);
    const unavailableRouter = createIdentityRoutes({ pool: {} });
    const csvUnavailable = await callRoute(unavailableRouter.routes.get('GET /inventory/export.csv'), {
      oidc: { user: { sub: 'owner-a' } }, query: {},
    });
    assert.equal(csvUnavailable.statusCode, 503);

    const nativeRouter = createIdentityRoutes({
      pool: {},
      intent: async (name) => (name === 'connectors.metadata' ? {
        connections: [
          { provider: 'google', label: 'alice@example.test', shared: false, expires_at_ms: Date.now() + 86400_000, renewable: true, revoked: false },
          { provider: 'smartthings', label: '=Home Hub', shared: true, expires_at_ms: Date.now() - 1000, renewable: false, revoked: false },
        ],
      } : null),
    });

    const csvHandler = nativeRouter.routes.get('GET /inventory/export.csv');
    const headCsvHandler = nativeRouter.routes.get('HEAD /inventory/export.csv');
    const jsonHandler = nativeRouter.routes.get('GET /inventory/export.json');
    const headJsonHandler = nativeRouter.routes.get('HEAD /inventory/export.json');
    const summaryHandler = nativeRouter.routes.get('GET /inventory/summary');
    const headSummaryHandler = nativeRouter.routes.get('HEAD /inventory/summary');

    const unauthCsv = await callRoute(csvHandler, { query: {} });
    assert.equal(unauthCsv.statusCode, 401);
    assert.equal(unauthCsv.headers['cache-control'], 'private, no-store');
    assert.equal(unauthCsv.headers['x-content-type-options'], 'nosniff');
    assert.equal((await callRoute(summaryHandler, { query: {} })).statusCode, 401);
    assert.equal((await callRoute(csvHandler, { oidc: { user: { sub: 'owner-a' } }, query: { bad: '1' } })).statusCode, 400);

    for (const badHeader of ['x-oshal-user-sub', 'x-user-sub', 'x-owner-sub', 'x-forwarded-user', 'x-tenant-id', 'x-act-as']) {
      const spoofed = await callRoute(summaryHandler, {
        oidc: { user: { sub: 'owner-a' } }, headers: { [badHeader]: 'owner-b' }, query: {},
      });
      assert.equal(spoofed.statusCode, 400, `summary rejects ${badHeader}`);
      const spoofedCsv = await callRoute(csvHandler, {
        oidc: { user: { sub: 'owner-a' } }, headers: { [badHeader]: 'owner-b' }, query: {},
      });
      assert.equal(spoofedCsv.statusCode, 400, `export.csv rejects ${badHeader}`);
    }

    const okSummary = await callRoute(summaryHandler, {
      oidc: { user: { sub: 'owner-a' } }, query: {},
    });
    assert.equal(okSummary.statusCode, 200);
    assert.equal(okSummary.headers['cache-control'], 'private, no-store');
    assert.equal(okSummary.headers['x-content-type-options'], 'nosniff');
    assert.equal(okSummary.headers['x-export-count'], '2');
    assert.ok(Number(okSummary.headers['content-length']) > 40);
    const sumData = JSON.parse(okSummary.body);
    assert.equal(sumData.schema, 'oshal.identity.summary.v1');
    assert.deepEqual(sumData.summary, { healthy: 1, expiring: 0, needsAttention: 1, personal: 1, shared: 1, providers: 2 });

    const headSummary = await callRoute(headSummaryHandler, {
      oidc: { user: { sub: 'owner-a' } }, query: {},
    });
    assert.equal(headSummary.statusCode, 200);
    assert.equal(headSummary.headers['x-export-count'], '2');
    assert.equal(headSummary.body, '');

    const okCsv = await callRoute(csvHandler, {
      oidc: { user: { sub: 'owner-a' } }, query: { status: 'needs-attention' },
    });
    assert.equal(okCsv.statusCode, 200);
    assert.equal(okCsv.headers['content-type'], 'text/csv; charset=utf-8');
    assert.equal(okCsv.headers['content-disposition'], 'attachment; filename="identity-connections.csv"');
    assert.equal(okCsv.headers['x-content-type-options'], 'nosniff');
    assert.equal(okCsv.headers['cache-control'], 'private, no-store');
    assert.equal(okCsv.headers['x-export-count'], '1');
    assert.equal(Number(okCsv.headers['content-length']), Buffer.byteLength(okCsv.body, 'utf8'));
    assert.match(okCsv.body, /'=Home Hub/);
    assert.doesNotMatch(okCsv.body, /google/);

    const headCsv = await callRoute(headCsvHandler, {
      oidc: { user: { sub: 'owner-a' } }, query: { status: 'needs-attention' },
    });
    assert.equal(headCsv.statusCode, 200);
    assert.equal(headCsv.headers['x-export-count'], '1');
    assert.equal(headCsv.headers['content-length'], okCsv.headers['content-length']);
    assert.equal(headCsv.body, '');

    const okJson = await callRoute(jsonHandler, {
      oidc: { user: { sub: 'owner-a' } }, query: { q: 'google' },
    });
    assert.equal(okJson.statusCode, 200);
    assert.equal(okJson.headers['content-disposition'], 'attachment; filename="identity-connections.json"');
    assert.equal(okJson.headers['x-export-count'], '1');
    const data = JSON.parse(okJson.body);
    assert.equal(data.schema, 'oshal.identity.connections.v1');
    assert.equal(data.matched, 1);
    assert.equal(data.connections[0].label, '***@example.test');
    assert.doesNotMatch(okJson.body, /alice@example\.test/);

    const headJson = await callRoute(headJsonHandler, {
      oidc: { user: { sub: 'owner-a' } }, query: { q: 'google' },
    });
    assert.equal(headJson.statusCode, 200);
    assert.equal(headJson.headers['x-export-count'], '1');
    assert.equal(headJson.body, '');
  } finally {
    if (prevEgress === undefined) delete process.env.OSHAL_EGRESS;
    else process.env.OSHAL_EGRESS = prevEgress;
  }
});
