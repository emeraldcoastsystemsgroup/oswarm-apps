/**
 * -----------------------------------------------------------------------------
 * @module venture-register-export.test
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const exportLib = require('../routes/venture-register-export');

function loadWithLoggerStub(modPath) {
  const orig = Module._load;
  const resolved = require.resolve(modPath);
  delete require.cache[resolved];
  Module._load = function (request, parent, isMain) {
    if (request === '@/shared/logger') {
      return { createChildLogger: () => ({ error() {}, warn() {}, info() {}, debug() {} }) };
    }
    return orig.call(this, request, parent, isMain);
  };
  try {
    return require(resolved);
  } finally {
    Module._load = orig;
  }
}

const docsLib = loadWithLoggerStub('../routes/venture-documents');

function sampleAssumptions() {
  return [
    {
      id: 'a1', ventureId: 'v1', key: 'bom.mcu.unit', domain: 'bom',
      label: '=STM32 controller, "rev B"', unit: 'micros',
      valueNum: 2500000, valueText: null, lowNum: 2100000, highNum: 3200000,
      sourceKind: 'vendor-quote', sourceDetail: 'Shenzhen RFQ #44', sourceUrl: 'https://example.test/q44',
      confidence: 'high', authoredBy: 'user:oidc-sub-secret-1', runId: null, supersededBy: null,
      createdAt: '2026-12-19T10:00:00.000Z', provenance: 'assumed',
    },
    {
      id: 'a2', ventureId: 'v1', key: 'freight.ocean.rate', domain: 'logistics',
      label: '+40ft container freight', unit: 'micros',
      valueNum: 4200000000, valueText: null, lowNum: 3500000000, highNum: 5800000000,
      sourceKind: 'model-estimate', sourceDetail: 'Rough Q4 lane estimate', sourceUrl: null,
      confidence: 'low', authoredBy: 'venture-ops-analyst', runId: 'r1', supersededBy: null,
      createdAt: '2026-12-19T11:00:00.000Z', provenance: 'assumed',
    },
    {
      id: 'a3', ventureId: 'v1', key: 'channel.fba.fee', domain: 'channel',
      label: 'Published FBA pick-pack', unit: 'micros',
      valueNum: 4850000, valueText: null, lowNum: 4500000, highNum: 5100000,
      sourceKind: 'published-source', sourceDetail: 'Rate card 2026', sourceUrl: null,
      confidence: 'high', authoredBy: 'venture-market-analyst', runId: 'r1', supersededBy: null,
      createdAt: '2026-12-19T12:00:00.000Z', provenance: 'assumed',
    },
  ];
}

function loadRegisterDocumentRoutes(storeStub) {
  const orig = Module._load;
  const routePath = require.resolve('../routes/venture-routes-docs');
  delete require.cache[routePath];
  Module._load = function (request, parent, isMain) {
    if (request === '@/shared/logger') {
      return { createChildLogger: () => ({ error() {}, warn() {}, info() {}, debug() {} }) };
    }
    if (request === '@/app/routes/caller-sub') {
      return { callerSub: (req) => req?.oidc?.user?.sub || null };
    }
    if (request === './venture-store') return storeStub;
    if (request === './venture-store-outputs') {
      return { documentHistory: async () => [], getDocument: async () => null, latestModel: async () => null, listDocuments: async () => [] };
    }
    if (request === './venture-run') return { startRun: async () => ({}) };
    return orig.call(this, request, parent, isMain);
  };
  try {
    return require(routePath).registerDocumentRoutes;
  } finally {
    Module._load = orig;
    delete require.cache[routePath];
  }
}

function createMockRouter() {
  const routes = new Map();
  const add = (m) => (p, h) => routes.set(`${m} ${p}`, h);
  return { routes, get: add('GET'), head: add('HEAD'), post: add('POST'), patch: add('PATCH'), put: add('PUT'), delete: add('DELETE') };
}

async function callHandler(handler, req) {
  const res = {
    statusCode: 200,
    headers: {},
    body: null,
    ended: false,
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    status(code) { this.statusCode = code; return this; },
    json(obj) { this.body = obj; return this; },
    send(val) { this.body = val; return this; },
    end() { this.ended = true; return this; },
    type(t) { this.headers['content-type'] = t; return this; },
  };
  await handler(req, res);
  return res;
}

test('csvCell neutralizes formula-leading strings (including leading whitespace) while keeping numeric values intact', () => {
  assert.equal(exportLib.csvCell(-33238730), '-33238730');
  assert.equal(exportLib.csvCell('=SUM(A1:A9)'), "'=SUM(A1:A9)");
  assert.equal(exportLib.csvCell('  =SUM(A1:A9)'), "'  =SUM(A1:A9)");
  assert.equal(exportLib.csvCell('+cmd|"/c calc"'), "\"'+cmd|\"\"/c calc\"\"\"");
  assert.equal(exportLib.csvCell('@admin, "note"'), "\"'@admin, \"\"note\"\"\"");
});

test('renderRegisterCsv neutralizes formula leads in bundle.zip assumption register', () => {
  const csv = docsLib.renderRegisterCsv(sampleAssumptions());
  assert.match(csv, /"'=STM32 controller, ""rev B"""/);
  assert.match(csv, /"'\+40ft container freight"/);
});

test('parseRegisterExportQuery enforces allowlist and fails closed on invalid input and sort', () => {
  assert.deepEqual(exportLib.parseRegisterExportQuery({}), {
    ok: true, filter: { confidence: 'all', domain: 'all', q: '', sort: 'weakest_first' },
  });
  assert.deepEqual(exportLib.parseRegisterExportQuery({ confidence: 'Needs-Quote', domain: 'Logistics', q: '  ocean ', sort: 'KEY_ASC' }), {
    ok: true, filter: { confidence: 'needs-quote', domain: 'logistics', q: 'ocean', sort: 'key_asc' },
  });
  assert.equal(exportLib.parseRegisterExportQuery({ extra: '1' }).ok, false);
  assert.equal(exportLib.parseRegisterExportQuery({ confidence: 'certain' }).ok, false);
  assert.equal(exportLib.parseRegisterExportQuery({ domain: '../etc' }).ok, false);
  assert.equal(exportLib.parseRegisterExportQuery({ sort: 'random' }).ok, false);
  assert.equal(exportLib.parseRegisterExportQuery({ sort: ['key_asc'] }).ok, false);
  assert.equal(exportLib.parseRegisterExportQuery({ q: 'a'.repeat(101) }).ok, false);
  assert.equal(exportLib.parseRegisterExportQuery({ q: ['a', 'b'] }).ok, false);
});

test('sortRegisterAssumptions and buildAssumptionsSummary order deterministically across all 4 sort modes', () => {
  const rows = sampleAssumptions();
  const keysFor = (sort) => exportLib.filterRegisterAssumptions(rows, { confidence: 'all', domain: 'all', q: '', sort }).map((a) => a.key);
  assert.deepEqual(keysFor('weakest_first'), ['freight.ocean.rate', 'channel.fba.fee', 'bom.mcu.unit']);
  assert.deepEqual(keysFor('key_asc'), ['bom.mcu.unit', 'channel.fba.fee', 'freight.ocean.rate']);
  assert.deepEqual(keysFor('domain_asc'), ['bom.mcu.unit', 'channel.fba.fee', 'freight.ocean.rate']);
  assert.deepEqual(keysFor('newest_desc'), ['channel.fba.fee', 'freight.ocean.rate', 'bom.mcu.unit']);
  const summary = exportLib.buildAssumptionsSummary('Pumpkin Prop', rows, { confidence: 'all', domain: 'all', q: '', sort: 'key_asc' });
  assert.equal(summary.total, 3);
  assert.equal(summary.matched, 3);
  assert.equal(summary.summary.needsQuote, 1);
  assert.equal(summary.summary.domains.bom, 1);
});

test('gradeAssumption, filterRegisterAssumptions, CSV and JSON exports redact user subjects and apply engine grades', () => {
  const rows = sampleAssumptions();
  const needsQuote = exportLib.buildAssumptionsJsonExport('Pumpkin Prop', rows, {
    confidence: 'needs-quote', domain: 'all', q: '',
  });
  assert.equal(needsQuote.exported, 'oshal.venture-plan.assumptions');
  assert.equal(needsQuote.total, 3);
  assert.equal(needsQuote.matched, 1);
  assert.equal(needsQuote.summary.needsQuote, 1);
  assert.equal(needsQuote.assumptions[0].key, 'freight.ocean.rate');
  assert.equal(needsQuote.assumptions[0].grade, 'guessed');

  const allJson = exportLib.buildAssumptionsJsonExport('Pumpkin Prop', rows, {
    confidence: 'all', domain: 'all', q: '',
  });
  assert.deepEqual(allJson.assumptions.map((a) => a.key), ['freight.ocean.rate', 'channel.fba.fee', 'bom.mcu.unit']);
  assert.equal(allJson.assumptions.find((a) => a.key === 'bom.mcu.unit').authoredBy, 'owner');
  assert.equal(allJson.assumptions.find((a) => a.key === 'channel.fba.fee').grade, 'benchmarked');
  assert.doesNotMatch(JSON.stringify(allJson), /oidc-sub-secret-1/);

  const csv = exportLib.assumptionsToCsv(rows, { confidence: 'quoted', domain: 'bom', q: 'stm32' });
  const lines = csv.trim().split('\r\n');
  assert.equal(lines.length, 2);
  assert.match(lines[1], /"'=STM32 controller, ""rev B"""/);
  assert.match(lines[1], /,owner,/);
  assert.doesNotMatch(csv, /oidc-sub-secret-1/);
});

test('compiled venture-routes-docs serves 401/400/404/200 GET and HEAD summary, CSV & JSON register exports with owner isolation', async () => {
  const rows = sampleAssumptions();
  const registerDocumentRoutes = loadRegisterDocumentRoutes({
    getVenture: async (_pool, sub, id) => (sub === 'owner-a' && id === 'v1' ? { id: 'v1', name: 'Pumpkin Prop' } : null),
    liveAssumptions: async (_pool, sub, id) => (sub === 'owner-a' && id === 'v1' ? rows : []),
  });
  const router = createMockRouter();
  registerDocumentRoutes(router, {}, {});

  const sumRoute = router.routes.get('GET /ventures/:id/assumptions/summary');
  const sumHead = router.routes.get('HEAD /ventures/:id/assumptions/summary');
  const csvRoute = router.routes.get('GET /ventures/:id/assumptions/export.csv');
  const csvHead = router.routes.get('HEAD /ventures/:id/assumptions/export.csv');
  const jsonRoute = router.routes.get('GET /ventures/:id/assumptions/export.json');
  const jsonHead = router.routes.get('HEAD /ventures/:id/assumptions/export.json');
  assert.ok(sumRoute && sumHead && csvRoute && csvHead && jsonRoute && jsonHead);

  assert.equal((await callHandler(sumRoute, { params: { id: 'v1' }, query: {} })).statusCode, 401);
  assert.equal((await callHandler(csvRoute, { params: { id: 'v1' }, query: {} })).statusCode, 401);
  assert.equal((await callHandler(csvRoute, {
    params: { id: 'v1' }, query: { bad: '1' }, oidc: { user: { sub: 'owner-a' } },
  })).statusCode, 400);
  assert.equal((await callHandler(sumRoute, {
    params: { id: 'v1' }, query: { sort: 'invalid' }, oidc: { user: { sub: 'owner-a' } },
  })).statusCode, 400);
  assert.equal((await callHandler(jsonRoute, {
    params: { id: 'v1' }, query: {}, oidc: { user: { sub: 'owner-b' } },
  })).statusCode, 404);

  const okSum = await callHandler(sumRoute, {
    params: { id: 'v1' }, query: { sort: 'key_asc' }, oidc: { user: { sub: 'owner-a' } },
  });
  assert.equal(okSum.statusCode, 200);
  assert.equal(okSum.headers['cache-control'], 'private, no-store');
  assert.equal(okSum.headers['x-content-type-options'], 'nosniff');
  assert.equal(okSum.headers['content-disposition'], undefined);
  const sumPayload = JSON.parse(okSum.body);
  assert.deepEqual(sumPayload.assumptions.map((a) => a.key), ['bom.mcu.unit', 'channel.fba.fee', 'freight.ocean.rate']);
  assert.doesNotMatch(okSum.body, /oidc-sub-secret-1/);

  const okSumHead = await callHandler(sumHead, {
    method: 'HEAD', params: { id: 'v1' }, query: { sort: 'key_asc' }, oidc: { user: { sub: 'owner-a' } },
  });
  assert.equal(okSumHead.statusCode, 200);
  assert.equal(okSumHead.ended, true);
  assert.equal(okSumHead.body, null);
  assert.equal(Number(okSumHead.headers['content-length']), Buffer.byteLength(okSum.body, 'utf8'));

  const okCsv = await callHandler(csvRoute, {
    params: { id: 'v1' }, query: { confidence: 'needs-quote' }, oidc: { user: { sub: 'owner-a' } },
  });
  assert.equal(okCsv.statusCode, 200);
  assert.equal(okCsv.headers['content-type'], 'text/csv; charset=utf-8');
  assert.equal(okCsv.headers['content-disposition'], 'attachment; filename="pumpkin-prop-assumptions.csv"');
  assert.equal(okCsv.headers['x-content-type-options'], 'nosniff');
  assert.equal(okCsv.headers['cache-control'], 'private, no-store');
  assert.match(okCsv.body, /freight\.ocean\.rate/);
  assert.doesNotMatch(okCsv.body, /bom\.mcu\.unit/);

  const okCsvHead = await callHandler(csvHead, {
    method: 'HEAD', params: { id: 'v1' }, query: { confidence: 'needs-quote' }, oidc: { user: { sub: 'owner-a' } },
  });
  assert.equal(okCsvHead.statusCode, 200);
  assert.equal(okCsvHead.ended, true);
  assert.equal(okCsvHead.body, null);
  assert.equal(Number(okCsvHead.headers['content-length']), Buffer.byteLength(okCsv.body, 'utf8'));

  const okJson = await callHandler(jsonRoute, {
    params: { id: 'v1' }, query: { domain: 'bom', q: 'stm32', sort: 'newest_desc' }, oidc: { user: { sub: 'owner-a' } },
  });
  assert.equal(okJson.statusCode, 200);
  assert.equal(okJson.headers['content-disposition'], 'attachment; filename="pumpkin-prop-assumptions.json"');
  const payload = JSON.parse(okJson.body);
  assert.equal(payload.matched, 1);
  assert.equal(payload.filter.sort, 'newest_desc');
  assert.equal(payload.assumptions[0].key, 'bom.mcu.unit');
  assert.equal(payload.assumptions[0].authoredBy, 'owner');

  const okJsonHead = await callHandler(jsonHead, {
    method: 'HEAD', params: { id: 'v1' }, query: { domain: 'bom', q: 'stm32', sort: 'newest_desc' }, oidc: { user: { sub: 'owner-a' } },
  });
  assert.equal(okJsonHead.statusCode, 200);
  assert.equal(okJsonHead.ended, true);
  assert.equal(okJsonHead.body, null);
  assert.equal(Number(okJsonHead.headers['content-length']), Buffer.byteLength(okJson.body, 'utf8'));
});
