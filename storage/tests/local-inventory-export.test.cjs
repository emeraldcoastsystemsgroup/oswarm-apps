'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');

const invMod = require(path.join(__dirname, '..', 'routes', 'local-inventory-export.js'));

function makeRouter() {
  const routes = {};
  const add = (m) => (p, f) => { routes[`${m} ${p}`] = f; };
  return { routes, get: add('GET'), post: add('POST'), put: add('PUT'), delete: add('DELETE') };
}

function loadStorageRoutes() {
  const stubs = {
    express: { Router: makeRouter },
    '@/shared/logger': { createChildLogger: () => ({ error() {}, info() {}, warn() {} }) },
    '@/app/routes/connectors-routes': { getValidAccessToken: async () => null },
    '@/app/routes/storage-target': {
      getStoragePrefs: async () => ({ code: { provider: 'oshal-local' }, files: { provider: 'oshal-local' } }),
      setStoragePrefs: async () => undefined,
      ensureStoragePrefsSchema: async () => undefined,
      sanitizeSubfolder: (v) => String(v || ''),
    },
    '@/features/agent-management': { BotNodeClient: class {}, createRegistryEndpointResolver: () => ({}) },
    '@/app/routes/inline-bot-execution': { executeBotOrInline: async () => ({ response: '{}' }) },
  };
  const orig = Module._load;
  Module._load = function (req, ...rest) {
    if (Object.prototype.hasOwnProperty.call(stubs, req)) return stubs[req];
    return orig.call(this, req, ...rest);
  };
  try {
    return require(path.join(__dirname, '..', 'routes', 'storage-routes.js'));
  } finally {
    Module._load = orig;
  }
}

const storageRoutes = loadStorageRoutes();

function makeRes() {
  return {
    statusCode: 200,
    headers: {},
    setHeader(k, v) { this.headers[k] = v; },
    status(n) { this.statusCode = n; return this; },
    json(b) { this.body = b; return this; },
    send(b) { this.sent = b; return this; },
  };
}

test('parseInventoryFilters, filterAndSortLocalFiles, summarizeLocalInventory, and localFilesToCsv validate and neutralize formulas', () => {
  assert.deepEqual(invMod.parseInventoryFilters({}), { ok: true, filters: { q: '', ext: 'all', sort: 'name' } });
  assert.equal(invMod.parseInventoryFilters({ ext: 'exe' }).ok, false);
  assert.equal(invMod.parseInventoryFilters({ sort: 'random' }).ok, false);

  const sample = [
    { name: '=budget.txt', size: 2048 },
    { name: 'deck, "Q4".pdf', size: 5242880 },
    { name: '+diagram.png', size: 102400 },
    { name: 'archive.bin', size: 512 },
  ];
  const bySize = invMod.filterAndSortLocalFiles(sample, { q: '', ext: 'all', sort: 'size-desc' });
  assert.deepEqual(bySize.map((f) => [f.name, f.category]), [
    ['deck, "Q4".pdf', 'documents'],
    ['+diagram.png', 'media'],
    ['=budget.txt', 'notes'],
    ['archive.bin', 'other'],
  ]);
  const notesOnly = invMod.filterAndSortLocalFiles(sample, { q: 'budget', ext: 'notes', sort: 'name' });
  assert.equal(notesOnly.length, 1);

  const summary = invMod.summarizeLocalInventory(sample, notesOnly, 250 * 1024 * 1024);
  assert.equal(summary.totalFiles, 4);
  assert.equal(summary.matchedFiles, 1);
  assert.deepEqual(summary.byCategory, { notes: 1, documents: 1, media: 1, other: 1 });

  const csv = invMod.localFilesToCsv(bySize);
  assert.ok(csv.includes('"\'=budget.txt",notes,2048,2.0 KB,') || csv.includes("'=budget.txt,notes,2048,2.0 KB,"));
  assert.ok(csv.includes('"deck, ""Q4"".pdf",documents,5242880,5.0 MB,'));
  assert.ok(csv.includes("'+diagram.png,media,102400,100.0 KB,"));
});

test('compiled GET /local/summary and GET /local/export.csv enforce auth, caller isolation, filters, and attachment headers', async () => {
  const byCaller = {
    alice: [
      { name: '=plan.txt', size: 1024, downloadUrl: '/api/files/download?provider=oshal-local&path=%3Dplan.txt' },
      { name: 'report.pdf', size: 4096 },
    ],
    bob: [
      { name: 'secret-bob.md', size: 500 },
    ],
  };
  let failStore = false;
  const ctx = {
    pool: { query: async () => ({ rows: [] }) },
    intent: async (name, input) => {
      if (name === 'storage.list') {
        if (failStore) throw new Error('store unavailable');
        return { provider: 'oshal-local', files: byCaller[input.subject] || [] };
      }
      throw new Error(`unexpected intent ${name}`);
    },
  };
  const prevEgress = process.env.OSHAL_EGRESS;
  process.env.OSHAL_EGRESS = 'kernel';
  try {
    const router = storageRoutes.createStorageRoutes(ctx);
    const req = (sub, query = {}) => ({ oidc: sub ? { user: { sub }, isAuthenticated: () => true } : undefined, query });

    // Unauthenticated callers rejected.
    const res401 = makeRes();
    await router.routes['GET /local/summary'](req(null), res401);
    assert.equal(res401.statusCode, 401);
    const csv401 = makeRes();
    await router.routes['GET /local/export.csv'](req(null), csv401);
    assert.equal(csv401.statusCode, 401);

    // Invalid filter rejected with 400.
    const res400 = makeRes();
    await router.routes['GET /local/summary'](req('alice', { ext: 'bad' }), res400);
    assert.equal(res400.statusCode, 400);

    // Caller isolation + filtered summary.
    const aliceSummary = makeRes();
    await router.routes['GET /local/summary'](req('alice', { ext: 'notes' }), aliceSummary);
    assert.equal(aliceSummary.statusCode, 200);
    assert.equal(aliceSummary.headers['Cache-Control'], 'no-store');
    assert.equal(aliceSummary.body.summary.totalFiles, 2);
    assert.equal(aliceSummary.body.summary.matchedFiles, 1);
    assert.deepEqual(aliceSummary.body.files.map((f) => f.name), ['=plan.txt']);

    // Formula-safe CSV export scoped to alice only (never bob's secret).
    const aliceCsv = makeRes();
    await router.routes['GET /local/export.csv'](req('alice', { sort: 'size-desc' }), aliceCsv);
    assert.equal(aliceCsv.statusCode, 200);
    assert.equal(aliceCsv.headers['Content-Type'], 'text/csv; charset=utf-8');
    assert.equal(aliceCsv.headers['Content-Disposition'], 'attachment; filename="open-swarm-local-files.csv"');
    assert.equal(aliceCsv.headers['Cache-Control'], 'no-store');
    assert.equal(aliceCsv.headers['X-Content-Type-Options'], 'nosniff');
    assert.match(aliceCsv.sent, /'=plan\.txt,notes,1024,1\.0 KB,/);
    assert.doesNotMatch(aliceCsv.sent, /secret-bob/);

    // Outage answers 503 with Open Swarm wording.
    failStore = true;
    const outage = makeRes();
    await router.routes['GET /local/export.csv'](req('alice'), outage);
    assert.equal(outage.statusCode, 503);
    assert.match(outage.body.error, /Open Swarm local files/);
  } finally {
    if (prevEgress === undefined) delete process.env.OSHAL_EGRESS;
    else process.env.OSHAL_EGRESS = prevEgress;
  }
});
