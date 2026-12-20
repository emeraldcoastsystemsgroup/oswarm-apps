'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const Module = require('node:module');
const {PACKAGE, cast, person, memoryRepo, standInKernel, expressHome, snapshot} = require('./support/stand-ins.cjs');
const exportMod = require('../lib/export');

process.env.CAREER_COACHING_QUIET_LOG = '1';
const toolchain = path.dirname(path.dirname(expressHome()));
const express = require(expressHome());
const yaml = require(path.join(toolchain, 'node_modules/js-yaml'));
const catalog = yaml.load(fs.readFileSync(path.join(PACKAGE, 'authorization.yaml'), 'utf8'));

function needs(method, url) {
  const parts = url.split('?')[0].replace(/^\/api\/career-coaching/, '') || '/';
  const binding = catalog.bindings.http.find((b) => b.method === method && b.path.split('/').length === parts.split('/').length
    && b.path.split('/').every((seg, i) => seg === parts.split('/')[i] || seg.startsWith(':')));
  return binding ? binding.allOf : null;
}

async function createServer({now = () => Date.parse('2026-12-19T12:00:00Z'), statusReady = true} = {}) {
  const kernel = standInKernel(), repo = memoryRepo(), people = {...cast(), taylor: person('taylor-seeker', 'Taylor Brooks')};
  if (!statusReady) kernel.statusRead('absent');
  else kernel.enrol(...Object.values(people));
  const roles = {sam: ['seeker'], taylor: ['seeker'], jordan: ['coach'], riley: ['coach']};
  const home = expressHome(), resolve = Module._resolveFilename;
  Module._resolveFilename = function (request, ...rest) { return resolve.call(this, request === 'express' ? home : request, ...rest); };
  let router;
  try {
    router = require(path.join(PACKAGE, 'routes/coaching-routes.js')).createCareerCoachingRoutes(
      {authorization: kernel.authorization, ticketService: kernel.ticketService, intent: (n, i) => kernel.intent(n, i)},
      {repo, now},
    );
  } finally { Module._resolveFilename = resolve; }
  const app = express();
  app.use(express.json());
  app.use('/api/career-coaching', (req, res, next) => {
    const key = req.headers['x-test-actor'];
    const who = people[key];
    const held = new Set((roles[key] || []).flatMap((r) => catalog.roles[r].grants.map((g) => g.permission)));
    const required = needs(req.method, req.originalUrl);
    if (!who || !required || !required.every((p) => held.has(p))) {
      res.status(403).json({error: 'authorization_denied'});
      return;
    }
    kernel.as(who);
    req.principal = {id: who.id, kind: who.kind, subject: who.subject, issuer: who.issuer, tenant: who.tenant, state: who.state};
    req.user = {sub: who.subject, name: who.name, email: who.email, email_verified: true};
    router(req, res, next);
  });
  const server = http.createServer(app);
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const base = `http://127.0.0.1:${server.address().port}`;
  const req = async (actor, method, route, body) => {
    const res = await fetch(base + '/api/career-coaching' + route, {
      method,
      headers: {'x-test-actor': actor, ...(body !== undefined ? {'content-type': 'application/json'} : {})},
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return {status: res.status, headers: res.headers, text: await res.text()};
  };
  return {
    people, kernel, repo, req,
    close: () => new Promise((done) => { server.close(done); server.closeAllConnections(); }),
  };
}

async function share(srv, seekerKey, coachCode, {alias, days = 7, nowMs, applications = true, nextSteps, offerCount = null, interviewing = 2}) {
  const snap = snapshot(nowMs, {applications});
  snap.pipeline.interviewing = interviewing;
  snap.pipeline.offer = offerCount;
  const preview = JSON.parse((await srv.req(seekerKey, 'POST', '/previews', {
    intentId: crypto.randomUUID(), coachCode, days, alias,
    include: {applications, nextSteps: Boolean(nextSteps && nextSteps.length)},
    snapshot: snap, ...(nextSteps ? {nextSteps} : {}),
  })).text).preview;
  const prep = JSON.parse((await srv.req(seekerKey, 'POST', `/previews/${preview.previewId}/prepare`, {})).text);
  srv.kernel.as(srv.people[seekerKey]);
  const tok = srv.kernel.confirmation(prep.ticketId);
  srv.kernel.decide(prep.ticketId, 'approve', tok);
  return JSON.parse((await srv.req(seekerKey, 'POST', `/previews/${preview.previewId}/activate`, {})).text).share;
}

test('csvCell neutralizes spreadsheet formula prefixes and escapes quotes/commas/newlines', () => {
  assert.equal(exportMod.csvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(exportMod.csvCell('+cmd|calc'), "'+cmd|calc");
  assert.equal(exportMod.csvCell('-1+1'), "'-1+1");
  assert.equal(exportMod.csvCell('@evil'), "'@evil");
  assert.equal(exportMod.csvCell('Alpha, "Beta"\nGamma'), '"Alpha, ""Beta"" Gamma"');
  assert.equal(exportMod.csvCell(null), '');
});

test('GET and HEAD /shared-with-me/export.csv and /shares/export.csv enforce filters, formula safety, summary-v1 boundary, and role isolation', async () => {
  const nowMs = Date.parse('2026-12-19T12:00:00Z');
  const srv = await createServer({now: () => nowMs});
  try {
    const code = JSON.parse((await srv.req('jordan', 'POST', '/card', {action: 'publish'})).text).code;
    const s1 = await share(srv, 'sam', code, {
      alias: '=Sam Rivera', days: 1, nowMs, interviewing: 2, offerCount: null,
      nextSteps: [{text: '+Prep system design', due: '2026-12-21', timeZone: 'UTC'}],
    });
    await share(srv, 'taylor', code, {
      alias: 'Taylor Brooks', days: 7, nowMs, applications: false, interviewing: 0, offerCount: 1,
    });

    // Coach CSV GET (all)
    const allGet = await srv.req('jordan', 'GET', '/shared-with-me/export.csv');
    assert.equal(allGet.status, 200);
    assert.match(allGet.headers.get('content-type'), /text\/csv/i);
    assert.equal(allGet.headers.get('content-disposition'), 'attachment; filename="career-coaching-clients.csv"');
    assert.equal(allGet.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(allGet.headers.get('cache-control'), 'private, no-store');
    assert.ok(allGet.text.includes("'=Sam Rivera"), 'formula prefix neutralized in alias');
    assert.ok(allGet.text.includes("'+Prep system design (due 2026-12-21)"), 'formula prefix neutralized in next steps');
    assert.ok(allGet.text.includes('Taylor Brooks'));
    assert.equal(allGet.text.includes('sam-seeker'), false, 'zero seeker subject leakage');
    assert.equal(allGet.text.includes(s1.linkId), false, 'zero internal linkId leakage');

    // Coach CSV HEAD matches Content-Length with empty body
    const allHead = await srv.req('jordan', 'HEAD', '/shared-with-me/export.csv');
    assert.equal(allHead.status, 200);
    assert.equal(allHead.text, '');
    assert.equal(Number(allHead.headers.get('content-length')), Buffer.byteLength(allGet.text, 'utf8'));
    assert.equal(allHead.headers.get('content-disposition'), 'attachment; filename="career-coaching-clients.csv"');

    // Stage and keyword filtering
    const expiring = await srv.req('jordan', 'GET', '/shared-with-me/export.csv?stage=expiring-soon');
    assert.equal(expiring.status, 200);
    assert.ok(expiring.text.includes("'=Sam Rivera"));
    assert.equal(expiring.text.includes('Taylor Brooks'), false);

    const offerOnly = await srv.req('jordan', 'GET', '/shared-with-me/export.csv?stage=offer');
    assert.equal(offerOnly.status, 200);
    assert.ok(offerOnly.text.includes('Taylor Brooks'));
    assert.equal(offerOnly.text.includes("'=Sam Rivera"), false);

    const byEmployer = await srv.req('jordan', 'GET', '/shared-with-me/export.csv?q=Robotics');
    assert.equal(byEmployer.status, 200);
    assert.ok(byEmployer.text.includes("'=Sam Rivera"));
    assert.equal(byEmployer.text.includes('Taylor Brooks'), false);

    // Invalid filter query keys / stages -> 400
    assert.equal((await srv.req('jordan', 'GET', '/shared-with-me/export.csv?stage=bogus')).status, 400);
    assert.equal((await srv.req('jordan', 'GET', '/shared-with-me/export.csv?extra=1')).status, 400);

    // Seeker share audit log CSV GET + HEAD + state filter
    const shareCsv = await srv.req('sam', 'GET', '/shares/export.csv?state=active');
    assert.equal(shareCsv.status, 200);
    assert.equal(shareCsv.headers.get('content-disposition'), 'attachment; filename="career-coaching-shares.csv"');
    assert.ok(shareCsv.text.includes('Jordan Lee'));
    assert.ok(shareCsv.text.includes("'=Sam Rivera"));

    const shareHead = await srv.req('sam', 'HEAD', '/shares/export.csv?state=active');
    assert.equal(shareHead.status, 200);
    assert.equal(shareHead.text, '');
    assert.equal(Number(shareHead.headers.get('content-length')), Buffer.byteLength(shareCsv.text, 'utf8'));

    assert.equal((await srv.req('sam', 'GET', '/shares/export.csv?state=bogus')).status, 400);

    // Cross-role isolation enforced by authorization.yaml bindings
    assert.equal((await srv.req('sam', 'GET', '/shared-with-me/export.csv')).status, 403);
    assert.equal((await srv.req('jordan', 'GET', '/shares/export.csv')).status, 403);
  } finally {
    await srv.close();
  }
});

test('GET and HEAD /shared-with-me/export.csv fail closed with 503 when participant status read is unavailable', async () => {
  const srv = await createServer({statusReady: false});
  try {
    assert.equal((await srv.req('jordan', 'GET', '/shared-with-me/export.csv')).status, 503);
    assert.equal((await srv.req('jordan', 'HEAD', '/shared-with-me/export.csv')).status, 503);
    assert.equal(srv.repo.calls.length, 0, 'zero coaching rows read while status check is unavailable');
  } finally {
    await srv.close();
  }
});
