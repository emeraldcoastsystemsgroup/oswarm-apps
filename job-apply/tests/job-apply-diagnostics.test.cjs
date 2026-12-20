'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const Module = require('node:module');

const ROOT = path.resolve(__dirname, '..');
const STORE = path.resolve(ROOT, '..');

function findExpress() {
  for (const base of [process.env.STORE_CI_TOOLCHAIN, path.join(STORE, 'scripts/toolchain')].filter(Boolean)) {
    const direct = path.join(base, 'express');
    if (fs.existsSync(direct)) return direct;
    const nested = path.join(base, 'node_modules/express');
    if (fs.existsSync(nested)) return nested;
  }
  throw new Error('express is required from scripts/toolchain/node_modules');
}

async function mountServer({ authed = true, sub = 'person-alpha', pool = null } = {}) {
  const expressHome = findExpress();
  const express = require(expressHome);
  const origResolve = Module._resolveFilename;
  Module._resolveFilename = function (req, ...rest) {
    return origResolve.call(this, req === 'express' ? expressHome : req, ...rest);
  };
  let createReviewRoutes;
  try {
    ({ createReviewRoutes } = require(path.join(ROOT, 'routes/review.js')));
  } finally {
    Module._resolveFilename = origResolve;
  }
  const app = express();
  app.use((req, _res, next) => {
    req.oidc = authed ? { isAuthenticated: () => true, user: { sub } } : { isAuthenticated: () => false };
    next();
  });
  app.use('/api/job-apply', createReviewRoutes({ appPackageDir: ROOT, pool }));
  const server = http.createServer(app);
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return {
    base: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((done) => { server.close(done); server.closeAllConnections(); }),
  };
}

test('GET /config advertises dynamic manifest version and diagnosticsEndpoint', async () => {
  const srv = await mountServer();
  try {
    const res = await fetch(`${srv.base}/api/job-apply/config`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.package, 'job-apply');
    assert.equal(body.version, '1.3.0');
    assert.equal(body.diagnosticsEndpoint, '/api/job-apply/diagnostics.json');
  } finally {
    await srv.close();
  }
});

test('GET and HEAD /diagnostics.json return credential-free attachment with owner-scoped counts and refuse overrides/queries/unauth', async () => {
  const queries = [];
  const pool = {
    async query(q) {
      queries.push(q);
      if (q.text.includes('manual_mark')) {
        return { rows: [{ active: 1, review: 2, manual: 3 }] };
      }
      return { rows: [{ day: 4, five: 6 }] };
    },
  };
  const srv = await mountServer({ sub: 'owner-1', pool });
  try {
    const getRes = await fetch(`${srv.base}/api/job-apply/diagnostics.json`);
    assert.equal(getRes.status, 200);
    assert.match(getRes.headers.get('content-type'), /application\/json/i);
    assert.equal(getRes.headers.get('content-disposition'), 'attachment; filename="job-apply-diagnostics.json"');
    assert.equal(getRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(getRes.headers.get('cache-control'), 'private, no-store');
    const raw = await getRes.text();
    const body = JSON.parse(raw);
    assert.equal(body.schema, 'job-apply-diagnostics.v1');
    assert.equal(body.version, '1.3.0');
    assert.deepEqual(body.ledger, { status: 'ok', active: 1, reviewNeeded: 2, manualMarks: 3, verified24h: 4, verified5d: 6 });
    assert.equal(queries.length, 2);
    assert.ok(queries.every((q) => q.values[0] === 'owner-1'), 'queries strictly scoped to verified caller sub');
    assert.equal(raw.includes('confirmation_path'), false, 'zero private path fields leaked');

    const headRes = await fetch(`${srv.base}/api/job-apply/diagnostics.json`, { method: 'HEAD' });
    assert.equal(headRes.status, 200);
    assert.equal(await headRes.text(), '');
    assert.equal(headRes.headers.get('content-disposition'), 'attachment; filename="job-apply-diagnostics.json"');
    assert.ok(Number(headRes.headers.get('content-length')) > 100);

    // Caller override header refused
    const override = await fetch(`${srv.base}/api/job-apply/diagnostics.json`, { headers: { 'x-user-id': 'other-person' } });
    assert.equal(override.status, 400);

    // Unexpected query param refused
    const badQuery = await fetch(`${srv.base}/api/job-apply/diagnostics.json?owner=other`);
    assert.equal(badQuery.status, 400);
  } finally {
    await srv.close();
  }

  // Unauthenticated refused with 401
  const unauth = await mountServer({ authed: false });
  try {
    assert.equal((await fetch(`${unauth.base}/api/job-apply/diagnostics.json`)).status, 401);
    assert.equal((await fetch(`${unauth.base}/api/job-apply/diagnostics.json`, { method: 'HEAD' })).status, 401);
  } finally {
    await unauth.close();
  }
});
