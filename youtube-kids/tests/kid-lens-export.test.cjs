/**
 * -----------------------------------------------------------------------------
 * @module kid-lens-export.test
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const {
  parseChannelFilters,
  filterTopChannels,
  csvCell,
  channelsToCsv,
  briefToMarkdown,
  childExportToJsonPayload,
} = require(path.join(ROOT, 'routes', 'kid-lens-export.js'));

const AGG_LEO = {
  totalWatched: 100,
  distinctChannels: 3,
  dateRange: { from: '2026-09-01T00:00:00.000Z', to: '2026-12-18T00:00:00.000Z' },
  topChannels: [
    { channel: 'Science Kids', count: 40, sampleTitles: ['Volcano lab', 'Solar system'] },
    { channel: '=LEGO, "Masters"', count: 15, sampleTitles: ['+Castle build', 'Train bridge'] },
    { channel: 'Origami Club', count: 2, sampleTitles: ['Paper crane'] },
  ],
  monthlyTrend: [{ month: '2026-12', topChannels: [{ channel: 'Science Kids', count: 20 }] }],
};

function loadYoutubeRoutes(pool) {
  const routes = {};
  const add = (m) => (p, ...h) => { routes[`${m} ${p}`] = h[h.length - 1]; };
  const stubs = {
    express: { Router: () => ({ get: add('GET'), post: add('POST'), patch: add('PATCH'), delete: add('DELETE'), use() {} }), raw: () => () => {} },
    '@/shared/logger': { createChildLogger: () => ({ info() {}, warn() {}, error() {}, debug() {} }) },
    '@/shared/services/database': { runRuntimeSchemaBootstrap: async () => {}, buildOwnerRlsPolicyStatements: () => [] },
    '@/shared/artifact-exchange': {},
    '@/features/personal-data': { encryptField: async () => 'sealed', decryptField: async () => '' },
    '@/features/agent-management': { BotNodeClient: class {}, createRegistryEndpointResolver: () => ({}) },
    '@/app/routes/inline-bot-execution': { executeBotOrInline: async () => ({ response: 'brief' }) },
  };
  const origLoad = Module._load;
  Module._load = function patched(request, parent, isMain) {
    if (Object.prototype.hasOwnProperty.call(stubs, request)) return stubs[request];
    return origLoad.call(this, request, parent, isMain);
  };
  try {
    const file = require.resolve(path.join(ROOT, 'routes', 'youtube-kids-routes.js'));
    delete require.cache[file];
    const mod = require(file);
    mod.createYoutubeKidsRoutes({ pool, appPackageDir: ROOT });
    return routes;
  } finally {
    Module._load = origLoad;
  }
}

async function call(routes, key, { sub = 'parent-a', query = {} } = {}) {
  const headers = {};
  const sent = { statusCode: 200, body: undefined, headers };
  const res = {
    setHeader(k, v) { headers[String(k).toLowerCase()] = String(v); },
    status(c) { sent.statusCode = c; return res; },
    json(b) { sent.body = b; return res; },
    send(b) { sent.body = b; return res; },
  };
  const req = { query, body: {}, params: {}, oidc: sub ? { isAuthenticated: () => true, user: { sub } } : undefined };
  await routes[key](req, res);
  return sent;
}

function makeChildrenPool(rowsByParent) {
  return {
    async query(sql, params = []) {
      const s = String(sql).trim();
      assert.doesNotMatch(s, /\b(INSERT|UPDATE|DELETE|CREATE|ALTER|DROP)\b/i, 'export routes remain strictly read-only');
      if (/FROM oshal_youtube_children/i.test(s)) {
        return { rows: rowsByParent[params[0]] || [] };
      }
      return { rows: [] };
    },
  };
}

test('parseChannelFilters, filterTopChannels, channelsToCsv, and briefToMarkdown validate and neutralize formulas', () => {
  assert.deepEqual(parseChannelFilters({}), { q: '', minCount: 1, limit: 30 });
  assert.deepEqual(parseChannelFilters({ q: '  LEGO  ', minCount: '5', limit: '10' }), { q: 'LEGO', minCount: 5, limit: 10 });
  assert.throws(() => parseChannelFilters({ minCount: '0' }), /invalid_minCount/);
  assert.throws(() => parseChannelFilters({ minCount: ['3'] }), /invalid_minCount/);
  assert.throws(() => parseChannelFilters({ q: ['LEGO'] }), /invalid_q/);
  assert.throws(() => parseChannelFilters({ limit: '500' }), /invalid_limit/);
  assert.throws(() => parseChannelFilters({ limit: ['10'] }), /invalid_limit/);

  const filtered = filterTopChannels(AGG_LEO, { q: 'castle', minCount: 5, limit: 10 });
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].channel, '=LEGO, "Masters"');
  assert.equal(filtered[0].sharePct, 15);

  assert.equal(csvCell('=SUM(A1)'), "'=SUM(A1)");
  assert.equal(csvCell('+cmd'), "'+cmd");
  assert.equal(csvCell('-5'), "'-5");
  assert.equal(csvCell('@eval'), "'@eval");
  const csv = channelsToCsv('Leo', filtered);
  assert.equal(
    csv,
    'child,rank,channel,watch_count,share_pct,sample_titles\r\n'
      + 'Leo,1,"\'=LEGO, ""Masters""",15,15.0,\'+Castle build | Train bridge\r\n',
  );

  const md = briefToMarkdown({
    childName: 'Leo',
    totalWatched: 100,
    dateRange: AGG_LEO.dateRange,
    briefAt: '2026-12-18T18:00:00.000Z',
    brief: '## Top interests\n- Science experiments',
  });
  assert.match(md, /^# Kid Lens Parent Brief — Leo\n/);
  assert.match(md, /- Videos watched: 100/);
  assert.match(md, /## Top interests\n- Science experiments/);
});

test('compiled GET /channels, GET /channels/export.csv, and GET /brief/export.md enforce auth, owner isolation, filters, and attachment headers', async () => {
  const pool = makeChildrenPool({
    'parent-a': [
      {
        child_id: 'leo',
        name: 'Leo',
        aggregate: AGG_LEO,
        date_range: AGG_LEO.dateRange,
        total_watched: 100,
        has_data: true,
        has_brief: true,
        brief: '## Top interests\n- Science experiments',
        brief_at: '2026-12-18T18:00:00.000Z',
      },
      {
        child_id: 'mia',
        name: 'Mia',
        aggregate: null,
        date_range: null,
        total_watched: 0,
        has_data: false,
        has_brief: false,
        brief: null,
        brief_at: null,
      },
    ],
    'parent-b': [
      {
        child_id: 'other',
        name: 'Other Kid',
        aggregate: { totalWatched: 10, distinctChannels: 1, topChannels: [{ channel: 'Private Channel', count: 10, sampleTitles: [] }] },
        total_watched: 10,
        has_data: true,
        has_brief: true,
        brief: 'Parent B private brief',
        brief_at: '2026-12-18T18:00:00.000Z',
      },
    ],
  });
  const routes = loadYoutubeRoutes(pool);

  for (const key of ['GET /channels', 'GET /channels/export.csv', 'GET /channels/export.json', 'GET /brief/export.md']) {
    const unauth = await call(routes, key, { sub: null });
    assert.equal(unauth.statusCode, 401, `${key} rejects unauthenticated callers`);
  }

  const badChild = await call(routes, 'GET /channels', { query: { childId: '../etc' } });
  assert.equal(badChild.statusCode, 400);

  const foreignChild = await call(routes, 'GET /channels', { sub: 'parent-a', query: { childId: 'other' } });
  assert.equal(foreignChild.statusCode, 404);

  const chA = await call(routes, 'GET /channels', { sub: 'parent-a', query: { childId: 'leo', minCount: '10' } });
  assert.equal(chA.statusCode, 200);
  assert.equal(chA.headers['cache-control'], 'private, no-store');
  assert.equal(chA.headers['x-content-type-options'], 'nosniff');
  assert.equal(chA.headers['referrer-policy'], 'no-referrer');
  assert.equal(chA.headers['x-robots-tag'], 'noindex, nofollow');
  assert.equal(chA.body.channels.length, 2);
  assert.equal(chA.body.channels[0].channel, 'Science Kids');
  assert.doesNotMatch(JSON.stringify(chA.body), /Private Channel/);

  const csvA = await call(routes, 'GET /channels/export.csv', { sub: 'parent-a', query: { childId: 'leo', q: 'LEGO' } });
  assert.equal(csvA.statusCode, 200);
  assert.equal(csvA.headers['cache-control'], 'private, no-store');
  assert.equal(csvA.headers['x-content-type-options'], 'nosniff');
  assert.equal(csvA.headers['referrer-policy'], 'no-referrer');
  assert.equal(csvA.headers['x-robots-tag'], 'noindex, nofollow');
  assert.match(csvA.headers['content-type'] || '', /^text\/csv/i);
  assert.equal(csvA.headers['content-disposition'], 'attachment; filename="kid-lens-channels.csv"');
  assert.match(csvA.body, /"'=LEGO, ""Masters"""/);
  assert.doesNotMatch(csvA.body, /Science Kids/);

  const jsonA = await call(routes, 'GET /channels/export.json', { sub: 'parent-a', query: { childId: 'leo', minCount: '10' } });
  assert.equal(jsonA.statusCode, 200);
  assert.equal(jsonA.headers['cache-control'], 'private, no-store');
  assert.equal(jsonA.headers['x-content-type-options'], 'nosniff');
  assert.equal(jsonA.headers['referrer-policy'], 'no-referrer');
  assert.equal(jsonA.headers['x-robots-tag'], 'noindex, nofollow');
  assert.match(jsonA.headers['content-type'] || '', /^application\/json/i);
  assert.equal(jsonA.headers['content-disposition'], 'attachment; filename="kid-lens-report.json"');
  assert.doesNotMatch(jsonA.body, /parent-a|parent-b|Private Channel/);
  const parsed = JSON.parse(jsonA.body);
  assert.equal(parsed.childName, 'Leo');
  assert.equal(parsed.channels.length, 2);
  assert.deepEqual(parsed.monthlyTrend, [{ month: '2026-12', count: 20 }]);
  assert.equal(childExportToJsonPayload(null, [], { q: '', minCount: 1, limit: 30 }, '2026-12-19T00:00:00.000Z').hasData, false);

  const noBrief = await call(routes, 'GET /brief/export.md', { sub: 'parent-a', query: { childId: 'mia' } });
  assert.equal(noBrief.statusCode, 404);

  const mdA = await call(routes, 'GET /brief/export.md', { sub: 'parent-a', query: { childId: 'leo' } });
  assert.equal(mdA.statusCode, 200);
  assert.equal(mdA.headers['cache-control'], 'private, no-store');
  assert.equal(mdA.headers['x-content-type-options'], 'nosniff');
  assert.equal(mdA.headers['referrer-policy'], 'no-referrer');
  assert.equal(mdA.headers['x-robots-tag'], 'noindex, nofollow');
  assert.match(mdA.headers['content-type'] || '', /^text\/markdown/i);
  assert.equal(mdA.headers['content-disposition'], 'attachment; filename="kid-lens-brief.md"');
  assert.match(mdA.body, /# Kid Lens Parent Brief — Leo/);
  assert.doesNotMatch(mdA.body, /Parent B private brief/);
});
