/**
 * -----------------------------------------------------------------------------
 * @module recap-history-export.test
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');

const PKG = path.resolve(__dirname, '..');
const {
  CALLER_OVERRIDE_HEADERS,
  hasCallerOverrideHeader,
  parseHistoryFilters,
  summarizeRecapHistory,
  applyHistoryFilters,
  csvCell,
  mdCell,
  historyToCsv,
  historyToMarkdown,
} = require(path.join(PKG, 'routes', 'recap-history.js'));

function loadReviewRouter(pool) {
  const routes = new Map();
  const origLoad = Module._load;
  Module._load = function patched(request, parent, isMain) {
    if (request === 'express') {
      return {
        Router: () => ({
          get(routePath, handler) { routes.set(`GET ${routePath}`, handler); },
          head(routePath, handler) { routes.set(`HEAD ${routePath}`, handler); },
        }),
      };
    }
    return origLoad.call(this, request, parent, isMain);
  };
  try {
    delete require.cache[require.resolve(path.join(PKG, 'routes', 'review.js'))];
    const { createReviewRoutes } = require(path.join(PKG, 'routes', 'review.js'));
    createReviewRoutes({ pool, appPackageDir: PKG });
    return routes;
  } finally {
    Module._load = origLoad;
  }
}

function makeFakePool(rowsByOwner) {
  const calls = [];
  return {
    calls,
    async query(arg) {
      const sql = typeof arg === 'string' ? arg : arg.text;
      const values = typeof arg === 'string' ? [] : (arg.values || []);
      calls.push({ sql, values });
      assert.doesNotMatch(sql, /\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE)\b/i, 'recap history stays strictly read-only');
      assert.match(sql, /user_sub = \$1/, 'query scopes by exact owner user_sub');
      const owner = String(values[0] || '');
      return { rows: rowsByOwner[owner] || [] };
    },
  };
}

function invoke(handler, { method = 'GET', sub = null, query = {}, headers: reqHeaders = {} } = {}) {
  return new Promise((resolve) => {
    const resHeaders = {};
    const req = {
      method,
      query,
      headers: reqHeaders,
      oidc: sub ? { isAuthenticated: () => true, user: { sub } } : undefined,
    };
    const res = {
      statusCode: 200,
      headers: resHeaders,
      body: undefined,
      setHeader(k, v) { resHeaders[String(k).toLowerCase()] = String(v); },
      status(code) { this.statusCode = code; return this; },
      json(payload) { this.body = payload; resolve(this); return this; },
      send(payload) { this.body = payload; resolve(this); return this; },
      end(payload) { this.body = payload ?? ''; resolve(this); return this; },
    };
    handler(req, res);
  });
}

test('parseHistoryFilters validates defaults, bounds, status, date ranges, and rejects unknown or polluted keys', () => {
  assert.deepEqual(parseHistoryFilters({}), { days: 30, from: null, to: null, status: 'all', q: '' });
  assert.deepEqual(parseHistoryFilters({ days: '90', status: 'missed', q: '  NVDA  ' }), {
    days: 90, from: null, to: null, status: 'missed', q: 'NVDA',
  });
  assert.deepEqual(parseHistoryFilters({ from: '2026-10-01', to: '2026-10-31', status: 'recorded' }), {
    days: 30, from: '2026-10-01', to: '2026-10-31', status: 'recorded', q: '',
  });
  assert.throws(() => parseHistoryFilters({ days: '0' }), /invalid_days/);
  assert.throws(() => parseHistoryFilters({ days: '91' }), /invalid_days/);
  assert.throws(() => parseHistoryFilters({ days: 'abc' }), /invalid_days/);
  assert.throws(() => parseHistoryFilters({ status: 'pending' }), /invalid_status/);
  assert.throws(() => parseHistoryFilters({ from: '2026-02-30' }), /invalid_from/);
  assert.throws(() => parseHistoryFilters({ from: '2026-11-10', to: '2026-11-01' }), /invalid_date_range/);
  assert.throws(() => parseHistoryFilters({ from: '2026-01-01', to: '2026-12-31' }), /invalid_date_range/);
  assert.throws(() => parseHistoryFilters({ owner: 'someone-else' }), /unsupported_param_owner/);
  assert.throws(() => parseHistoryFilters({ days: ['30', '7'] }), /invalid_days/);
  assert.throws(() => parseHistoryFilters({ status: { $ne: 'missed' } }), /invalid_status/);
  assert.throws(() => parseHistoryFilters({ q: ['NVDA', 'AAPL'] }), /invalid_q/);
  assert.throws(() => parseHistoryFilters({ from: ['2026-10-01'] }), /invalid_from/);
  assert.throws(() => parseHistoryFilters({ to: { bad: true } }), /invalid_to/);
});

test('summarizeRecapHistory computes exact coverage percentage and recorded streaks', () => {
  assert.deepEqual(summarizeRecapHistory([]), {
    totalSessions: 0,
    recordedCount: 0,
    missedCount: 0,
    coveragePct: null,
    currentRecordedStreak: 0,
    longestRecordedStreak: 0,
    latestRecapAt: null,
  });
  const summary = summarizeRecapHistory([
    { sessionDay: '2026-11-18', status: 'recorded', recapAt: '2026-11-18T22:10:00.000Z', summary: 'Day 5' },
    { sessionDay: '2026-11-17', status: 'recorded', recapAt: '2026-11-17T22:05:00.000Z', summary: 'Day 4' },
    { sessionDay: '2026-11-16', status: 'missed', recapAt: null, summary: '' },
    { sessionDay: '2026-11-13', status: 'recorded', recapAt: '2026-11-13T22:01:00.000Z', summary: 'Day 2' },
    { sessionDay: '2026-11-12', status: 'recorded', recapAt: '2026-11-12T22:00:00.000Z', summary: 'Day 1' },
    { sessionDay: '2026-11-11', status: 'recorded', recapAt: '2026-11-11T22:00:00.000Z', summary: 'Day 0' },
  ]);
  assert.deepEqual(summary, {
    totalSessions: 6,
    recordedCount: 5,
    missedCount: 1,
    coveragePct: 83.3,
    currentRecordedStreak: 2,
    longestRecordedStreak: 3,
    latestRecapAt: '2026-11-18T22:10:00.000Z',
  });
});

test('csvCell and mdCell neutralize leading-whitespace/NUL/NBSP/ZWSP/BOM formulas and Markdown table delimiters', () => {
  assert.equal(csvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(csvCell('+cmd'), "'+cmd");
  assert.equal(csvCell('-100'), "'-100");
  assert.equal(csvCell('@RISK'), "'@RISK");
  assert.equal(csvCell('\tTAB'), "'\tTAB");
  assert.equal(csvCell('  =1+1'), "'  =1+1");
  assert.equal(csvCell('\u0000=CMD()'), "'=CMD()");
  assert.equal(csvCell('\u00A0+2'), "'\u00A0+2");
  assert.equal(csvCell('\u200B@SUM(1,2)'), '"\'\u200B@SUM(1,2)"');
  assert.equal(csvCell('\uFEFF-1+1'), "'\uFEFF-1+1");
  assert.equal(csvCell('\r\n=1+1'), "' =1+1");
  assert.equal(mdCell('A | B\nLine 2\u0000'), 'A \\| B Line 2');

  const csv = historyToCsv([
    {
      sessionDay: '2026-11-18',
      status: 'recorded',
      recapAt: '2026-11-18T22:10:00.000Z',
      summary: '=HYPERLINK("https://example.test"), "NVDA" +2%',
    },
  ]);
  assert.equal(
    csv,
    'session_day,status,recap_at,summary\r\n'
      + '2026-11-18,recorded,2026-11-18T22:10:00.000Z,"\'=HYPERLINK(""https://example.test""), ""NVDA"" +2%"\r\n',
  );
  const md = historyToMarkdown(
    { totalSessions: 1, recordedCount: 1, missedCount: 0, coveragePct: 100, currentRecordedStreak: 1, longestRecordedStreak: 1, latestRecapAt: '2026-11-18T22:10:00.000Z' },
    [{ sessionDay: '2026-11-18', status: 'recorded', recapAt: '2026-11-18T22:10:00.000Z', summary: 'NVDA | +2%\nClose' }],
    { days: 30, from: null, to: null, status: 'all', q: '' },
  );
  assert.match(md, /^# Daily Trade Recap History\n/);
  assert.match(md, /NVDA \\\| \+2% Close/);

  const filtered = applyHistoryFilters(
    [
      { sessionDay: '2026-11-18', status: 'recorded', recapAt: '2026-11-18T22:10:00.000Z', summary: 'NVDA breakout' },
      { sessionDay: '2026-11-17', status: 'missed', recapAt: null, summary: '' },
    ],
    { status: 'recorded', q: 'nvda' },
  );
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].sessionDay, '2026-11-18');
});

test('caller-identity override headers are strictly refused with 403 and zero SQL reads across all endpoints', async () => {
  assert.equal(hasCallerOverrideHeader({ 'X-Caller-Id': 'impersonated' }), true);
  assert.equal(hasCallerOverrideHeader({ 'x-tenant-id': 'other-tenant' }), true);
  assert.equal(hasCallerOverrideHeader({ accept: 'application/json' }), false);

  const pool = makeFakePool({
    'owner-a': [{ session_day: '2026-11-18', recap_at: '2026-11-18T22:10:00.000Z', recap_summary: 'Private note' }],
  });
  const routes = loadReviewRouter(pool);
  const endpoints = ['/history', '/summary', '/export.csv', '/export.json', '/export.md'];

  for (const endpoint of endpoints) {
    for (const method of ['GET', 'HEAD']) {
      const handler = routes.get(`${method} ${endpoint}`);
      assert.ok(handler, `${method} ${endpoint} mounted`);
      for (const headerName of CALLER_OVERRIDE_HEADERS) {
        const res = await invoke(handler, {
          method,
          sub: 'owner-a',
          headers: { [headerName.toUpperCase()]: 'spoofed-owner' },
        });
        assert.equal(res.statusCode, 403, `${method} ${endpoint} refuses ${headerName}`);
        assert.equal(res.headers['cache-control'], 'private, no-store');
        assert.equal(res.headers['x-content-type-options'], 'nosniff');
        if (method === 'GET') assert.equal(res.body.error, 'caller_override_refused');
      }
    }
  }
  assert.equal(pool.calls.length, 0, 'zero SQL queries executed when override headers are refused');
});

test('GET and HEAD on /history, /summary, /export.csv, /export.json, and /export.md enforce auth, owner scope, and Content-Length parity', async () => {
  const pool = makeFakePool({
    'owner-a': [
      { session_day: '2026-11-18', recap_at: '2026-11-18T22:10:00.000Z', recap_summary: '=NVDA rally, net +1.4%' },
      { session_day: '2026-11-17', recap_at: null, recap_summary: null },
      { session_day: '2026-11-14', recap_at: '2026-11-14T22:02:00.000Z', recap_summary: 'Quiet close in index ETFs.' },
    ],
    'owner-b': [
      { session_day: '2026-11-18', recap_at: '2026-11-18T22:15:00.000Z', recap_summary: 'Owner B private note' },
    ],
  });
  const routes = loadReviewRouter(pool);

  for (const endpoint of ['/history', '/summary', '/export.csv', '/export.json', '/export.md']) {
    const unauth = await invoke(routes.get(`GET ${endpoint}`), {});
    assert.equal(unauth.statusCode, 401, `GET ${endpoint} requires auth`);
    assert.equal(unauth.headers['cache-control'], 'private, no-store');
    assert.equal(unauth.headers['x-content-type-options'], 'nosniff');

    const polluted = await invoke(routes.get(`GET ${endpoint}`), { sub: 'owner-a', query: { days: ['30', '7'] } });
    assert.equal(polluted.statusCode, 400, `GET ${endpoint} rejects array pollution`);
    assert.equal(polluted.headers['cache-control'], 'private, no-store');
    assert.equal(polluted.headers['x-content-type-options'], 'nosniff');
  }

  const query = { days: '30', status: 'recorded', q: 'NVDA' };
  for (const [endpoint, expectedMime, expectedDisp] of [
    ['/history', /^application\/json/i, null],
    ['/summary', /^application\/json/i, null],
    ['/export.csv', /^text\/csv/i, 'attachment; filename="daily-trade-recap-history.csv"'],
    ['/export.json', /^application\/json/i, 'attachment; filename="daily-trade-recap-history.json"'],
    ['/export.md', /^text\/markdown/i, 'attachment; filename="daily-trade-recap-history.md"'],
  ]) {
    const getRes = await invoke(routes.get(`GET ${endpoint}`), { method: 'GET', sub: 'owner-a', query });
    const headRes = await invoke(routes.get(`HEAD ${endpoint}`), { method: 'HEAD', sub: 'owner-a', query });
    assert.equal(getRes.statusCode, 200, `GET ${endpoint} returns 200`);
    assert.equal(headRes.statusCode, 200, `HEAD ${endpoint} returns 200`);
    assert.equal(getRes.headers['cache-control'], 'private, no-store');
    assert.equal(headRes.headers['cache-control'], 'private, no-store');
    assert.equal(getRes.headers['x-content-type-options'], 'nosniff');
    assert.equal(headRes.headers['x-content-type-options'], 'nosniff');
    assert.match(getRes.headers['content-type'] || '', expectedMime);
    assert.match(headRes.headers['content-type'] || '', expectedMime);
    if (expectedDisp) {
      assert.equal(getRes.headers['content-disposition'], expectedDisp);
      assert.equal(headRes.headers['content-disposition'], expectedDisp);
    }
    const rawBody = typeof getRes.body === 'string' ? getRes.body : JSON.stringify(getRes.body);
    assert.equal(getRes.headers['content-length'], String(Buffer.byteLength(rawBody, 'utf8')));
    assert.equal(headRes.headers['content-length'], getRes.headers['content-length']);
    assert.equal(headRes.body, '');
    assert.doesNotMatch(rawBody, /Owner B private note/);
    assert.doesNotMatch(rawBody, /owner-a|owner-b|user_sub|token|secret/i);
  }

  const summaryRes = await invoke(routes.get('GET /summary'), { sub: 'owner-a', query });
  const summaryData = typeof summaryRes.body === 'string' ? JSON.parse(summaryRes.body) : summaryRes.body;
  assert.equal(summaryData.schema, 'daily-trade-recap.summary.v1');
  assert.equal(summaryData.summary.totalSessions, 3);
  assert.equal(summaryData.summary.recordedCount, 2);
  assert.equal(summaryData.summary.missedCount, 1);
  assert.equal(summaryData.matchedSessions, 1);

  const jsonExport = JSON.parse((await invoke(routes.get('GET /export.json'), { sub: 'owner-a', query })).body);
  assert.equal(jsonExport.schema, 'daily-trade-recap.history.v1');
  assert.equal(jsonExport.sessions.length, 1);
  assert.equal(jsonExport.sessions[0].sessionDay, '2026-11-18');

  const csvRes = await invoke(routes.get('GET /export.csv'), { sub: 'owner-a', query: { days: '30', status: 'recorded' } });
  assert.match(csvRes.body, /^session_day,status,recap_at,summary\r\n/);
  assert.match(csvRes.body, /"'=NVDA rally, net \+1\.4%"/);
  assert.doesNotMatch(csvRes.body, /2026-11-17/);
});
