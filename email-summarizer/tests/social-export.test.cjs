'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');

const PKG = path.resolve(__dirname, '..');
const exporter = require(path.join(PKG, 'routes', 'social-export.js'));
const SURFACE = path.join(PKG, 'tools', 'email-social.html');

function makeDb() {
  const futureIso = new Date(Date.now() + 7200e3).toISOString();
  const posts = [
    {
      post_id: 'post_1', user_sub: 'owner-a', status: 'scheduled',
      body: '=SUM(A1:A2) Launch queue post', variants: '{"slack":"+Slack alert"}',
      channels: '["x","slack"]', media_url: 'https://example.invalid/pic.png',
      event_id: 'live_1', scheduled_at: futureIso, sent_at: null, outcomes: '{}',
      created_at: '2026-12-18T10:00:00Z', updated_at: '2026-12-19T08:00:00Z',
    },
    {
      post_id: 'post_2', user_sub: 'owner-a', status: 'sent',
      body: 'Weekly recap, "quoted"', variants: '{}',
      channels: '["linkedin"]', media_url: '', event_id: '',
      scheduled_at: null, sent_at: '2026-12-18T15:00:00Z',
      outcomes: '{"linkedin":{"ok":true,"url":"https://linkedin.invalid/1"}}',
      created_at: '2026-12-18T14:00:00Z', updated_at: '2026-12-18T15:00:00Z',
    },
    {
      post_id: 'post_3', user_sub: 'owner-b', status: 'scheduled',
      body: 'Private Owner B Post', variants: '{}',
      channels: '["x"]', media_url: '', event_id: '',
      scheduled_at: futureIso, sent_at: null, outcomes: '{}',
      created_at: '2026-12-18T11:00:00Z', updated_at: '2026-12-19T07:00:00Z',
    },
  ];
  const events = [
    {
      event_id: 'live_1', user_sub: 'owner-a', title: '@Live Demo Night',
      description: '-Agenda item one', start_at: futureIso,
      destinations: '["youtube","twitch"]', watch_url: 'https://youtube.invalid/live',
      status: 'planned', created_at: '2026-12-18T09:00:00Z',
    },
    {
      event_id: 'live_b', user_sub: 'owner-b', title: 'Owner B Secret Stream',
      description: 'Private', start_at: futureIso,
      destinations: '["twitch"]', watch_url: '', status: 'planned',
      created_at: '2026-12-18T09:30:00Z',
    },
  ];
  return {
    async query(sql, params = []) {
      const s = String(sql).replace(/\s+/g, ' ').trim();
      if (/FROM oshal_email_social_posts/i.test(s)) {
        const sub = params[0];
        let rows = posts.filter((r) => r.user_sub === sub);
        if (s.includes('status = $3') && params[2]) rows = rows.filter((r) => r.status === params[2]);
        return { rows, rowCount: rows.length };
      }
      if (/FROM oshal_email_social_events/i.test(s)) {
        const rows = events.filter((r) => r.user_sub === params[0]);
        return { rows, rowCount: rows.length };
      }
      throw new Error(`unexpected SQL: ${s}`);
    },
  };
}

function loadHandlers(pool) {
  const handlers = new Map();
  const fakeRouter = new Proxy({}, {
    get: (_t, verb) => (route, handler) => {
      handlers.set(`${String(verb).toUpperCase()} ${route}`, handler);
      return fakeRouter;
    },
  });
  const stubs = {
    express: { Router: () => fakeRouter },
    '@/shared/logger': { createChildLogger: () => ({ info() {}, warn() {}, error() {}, debug() {} }) },
  };
  const origLoad = Module._load;
  const deskPath = path.join(PKG, 'routes', 'social-desk.js');
  Module._load = function patched(req, parent, isMain) {
    if (Object.prototype.hasOwnProperty.call(stubs, req)) return stubs[req];
    return origLoad.call(this, req, parent, isMain);
  };
  try {
    delete require.cache[require.resolve(deskPath)];
    const { createSocialDeskRoutes } = require(deskPath);
    createSocialDeskRoutes({ pool, appPackageDir: PKG });
  } finally {
    Module._load = origLoad;
  }
  return handlers;
}

async function invoke(handler, { sub = 'owner-a', method = 'GET', query = {} } = {}) {
  const headers = {};
  const res = {
    statusCode: 200,
    headers,
    body: undefined,
    ended: false,
    setHeader(k, v) { headers[String(k).toLowerCase()] = String(v); return this; },
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
    send(b) { this.body = b; return this; },
    end() { this.ended = true; return this; },
  };
  await handler({ method, oidc: sub ? { user: { sub } } : undefined, params: {}, query, body: {} }, res);
  return res;
}

test('pure helpers neutralize spreadsheet formulas, enforce query allowlist, and build credential-free JSON', () => {
  assert.equal(exporter.textCsvCell('=1+1'), "'=1+1");
  assert.equal(exporter.textCsvCell(' +SUM(A1)'), "' +SUM(A1)");
  assert.equal(exporter.textCsvCell('-cmd'), "'-cmd");
  assert.equal(exporter.textCsvCell('@mention'), "'@mention");
  assert.equal(exporter.textCsvCell('a, "b"'), '"a, ""b"""');
  assert.deepEqual(exporter.parseStatusFilter('queue'), { ok: true, value: 'queue' });
  assert.equal(exporter.parseStatusFilter('invalid').ok, false);

  assert.equal(exporter.validateSocialExportQuery({ ownerSub: 'owner-b' }, { allowStatus: true }).ok, false);
  assert.equal(exporter.validateSocialExportQuery({ status: ['draft', 'sent'] }, { allowStatus: true }).ok, false);
  assert.equal(exporter.validateSocialExportQuery({ channel: 'bogus' }, { allowChannel: true }).ok, false);
  assert.deepEqual(
    exporter.validateSocialExportQuery({ format: 'json', status: 'queue', channel: 'Slack', q: 'launch' }, { allowFormat: true, allowStatus: true, allowChannel: true }),
    { ok: true, format: 'json', status: 'queue', channel: 'slack', q: 'launch' },
  );

  const proj = exporter.buildSocialPostsJsonExport(
    [{ id: 'p1', status: 'draft', text: 'hi', channels: ['x'], user_sub: 'secret-sub', ownerSub: 'secret-sub' }],
    { status: 'draft', channel: 'x', q: '' },
    '2026-12-19T12:00:00.000Z',
  );
  assert.equal(proj.schema, 'oshal.email-social.posts.v1');
  assert.equal(JSON.stringify(proj).includes('secret-sub'), false);
});

test('GET and HEAD /summary enforce auth, allowlist, owner isolation, and private no-store headers', async () => {
  const handlers = loadHandlers(makeDb());
  const summary = handlers.get('GET /summary');
  const headSummary = handlers.get('HEAD /summary');
  assert.ok(summary && headSummary, 'GET and HEAD /summary mounted');

  assert.equal((await invoke(summary, { sub: null })).statusCode, 401);
  assert.equal((await invoke(summary, { query: { status: 'bogus' } })).statusCode, 400);
  assert.equal((await invoke(summary, { query: { ownerSub: 'owner-b' } })).statusCode, 400);
  assert.equal((await invoke(summary, { query: { channel: 'bogus' } })).statusCode, 400);

  const ok = await invoke(summary, { sub: 'owner-a' });
  assert.equal(ok.statusCode, 200);
  assert.equal(ok.headers['cache-control'], 'private, no-store');
  assert.equal(ok.headers['x-content-type-options'], 'nosniff');
  assert.equal(ok.headers['x-export-count'], '2');
  assert.ok(Number(ok.headers['content-length']) > 20);
  assert.equal(ok.body.totalPosts, 2);
  assert.equal(ok.body.countsByStatus.scheduled, 1);
  assert.equal(ok.body.countsByStatus.sent, 1);
  assert.equal(ok.body.upcomingScheduled, 1);
  assert.equal(ok.body.totalEvents, 1);
  assert.equal(ok.body.upcomingEvents, 1);
  assert.equal(ok.body.destinationCounts.youtube, 1);

  const headOk = await invoke(headSummary, { sub: 'owner-a', method: 'HEAD' });
  assert.equal(headOk.statusCode, 200);
  assert.equal(headOk.ended, true);
  assert.equal(headOk.body, undefined);
  assert.equal(headOk.headers['x-export-count'], '2');
  assert.ok(Number(headOk.headers['content-length']) > 20);

  const other = await invoke(summary, { sub: 'owner-b' });
  assert.equal(other.statusCode, 200);
  assert.equal(other.body.totalPosts, 1);
  assert.equal(other.body.totalEvents, 1);
});

test('GET and HEAD /posts/export and /events/export return formula-safe CSV and schema-versioned JSON attachments', async () => {
  const handlers = loadHandlers(makeDb());
  const getPosts = handlers.get('GET /posts/export');
  const headPosts = handlers.get('HEAD /posts/export');
  const getEvents = handlers.get('GET /events/export');
  const headEvents = handlers.get('HEAD /events/export');
  assert.ok(getPosts && headPosts && getEvents && headEvents);

  assert.equal((await invoke(getPosts, { sub: null })).statusCode, 401);
  assert.equal((await invoke(getPosts, { query: { format: 'xml' } })).statusCode, 400);
  assert.equal((await invoke(getPosts, { query: { status: 'nope' } })).statusCode, 400);
  assert.equal((await invoke(getPosts, { query: { ownerSub: 'owner-b' } })).statusCode, 400);
  assert.equal((await invoke(getEvents, { query: { ownerSub: 'owner-b' } })).statusCode, 400);

  const csvRes = await invoke(getPosts, { sub: 'owner-a', query: { format: 'csv', status: 'queue', channel: 'slack' } });
  assert.equal(csvRes.statusCode, 200);
  assert.equal(csvRes.headers['cache-control'], 'private, no-store');
  assert.equal(csvRes.headers['x-content-type-options'], 'nosniff');
  assert.equal(csvRes.headers['x-export-count'], '1');
  assert.equal(csvRes.headers['content-disposition'], 'attachment; filename="social-posts.csv"');
  const csv = String(csvRes.body);
  assert.ok(csv.startsWith('post_id,status,channels,scheduled_at,'));
  assert.ok(csv.includes("'=SUM(A1:A2) Launch queue post"), 'formula post neutralized');
  assert.ok(!csv.includes('Weekly recap'), 'queue filter excludes sent posts');
  assert.ok(!csv.includes('Private Owner B Post'), 'owner isolation preserved');

  const headRes = await invoke(headPosts, { sub: 'owner-a', method: 'HEAD', query: { format: 'csv', status: 'queue', channel: 'slack' } });
  assert.equal(headRes.statusCode, 200);
  assert.equal(headRes.ended, true);
  assert.equal(headRes.body, undefined);
  assert.equal(headRes.headers['x-export-count'], '1');
  assert.equal(Number(headRes.headers['content-length']), Buffer.byteLength(csv, 'utf8'));

  const jsonRes = await invoke(getPosts, { sub: 'owner-a', query: { format: 'json', status: 'queue' } });
  assert.equal(jsonRes.statusCode, 200);
  assert.equal(jsonRes.headers['x-export-count'], '1');
  const parsedPosts = JSON.parse(String(jsonRes.body));
  assert.equal(parsedPosts.schema, 'oshal.email-social.posts.v1');
  assert.equal(parsedPosts.exported, 1);
  assert.equal(JSON.stringify(parsedPosts).includes('owner-a'), false);

  const evCsv = await invoke(getEvents, { sub: 'owner-a', query: { format: 'csv' } });
  assert.equal(evCsv.statusCode, 200);
  assert.equal(evCsv.headers['x-export-count'], '1');
  assert.equal(evCsv.headers['content-disposition'], 'attachment; filename="social-events.csv"');
  assert.ok(String(evCsv.body).includes("'@Live Demo Night"));
  assert.ok(String(evCsv.body).includes("'-Agenda item one"));
  assert.ok(!String(evCsv.body).includes('Owner B Secret Stream'));

  const evJson = await invoke(getEvents, { sub: 'owner-a', query: { format: 'json' } });
  assert.equal(evJson.statusCode, 200);
  const parsedEv = JSON.parse(String(evJson.body));
  assert.equal(parsedEv.schema, 'oshal.email-social.events.v1');
  assert.equal(JSON.stringify(parsedEv).includes('owner-a'), false);

  const evHead = await invoke(headEvents, { sub: 'owner-a', method: 'HEAD', query: { format: 'json' } });
  assert.equal(evHead.statusCode, 200);
  assert.equal(evHead.ended, true);
  assert.equal(evHead.headers['x-export-count'], '1');
  assert.equal(evHead.headers['content-disposition'], 'attachment; filename="social-events.json"');
});

test('Social desk surface exposes filter, channel, summary chips, skip-link, and native Export CSV/JSON controls without object URLs', () => {
  const html = fs.readFileSync(SURFACE, 'utf8');
  assert.ok(html.includes('exportPostsCsv'));
  assert.ok(html.includes('exportPostsJson'));
  assert.ok(html.includes('deskFilterChannel'));
  assert.ok(html.includes('deskSummaryChips'));
  assert.ok(html.includes('deskClearFilter'));
  assert.ok(html.includes('class="skip-link"'));
  assert.ok(html.includes('/posts/export'));
  assert.doesNotMatch(html, /URL\.createObjectURL/);
});
