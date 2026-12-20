'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const Module = require('node:module');
const {PACKAGE, cast, person, memoryRepo, standInKernel, expressHome, snapshot} = require('../support/stand-ins.cjs');

process.env.CAREER_COACHING_QUIET_LOG = '1';
const toolchain = path.dirname(path.dirname(expressHome()));
const express = require(expressHome());
const {chromium} = require(path.join(toolchain, 'node_modules/playwright'));
const yaml = require(path.join(toolchain, 'node_modules/js-yaml'));
const catalog = yaml.load(fs.readFileSync(path.join(PACKAGE, 'authorization.yaml'), 'utf8'));

function needs(method, url) {
  const parts = url.split('?')[0].replace(/^\/api\/career-coaching/, '') || '/';
  const binding = catalog.bindings.http.find((b) => b.method === method && b.path.split('/').length === parts.split('/').length
    && b.path.split('/').every((seg, i) => seg === parts.split('/')[i] || seg.startsWith(':')));
  return binding ? binding.allOf : null;
}

async function createServer() {
  const kernel = standInKernel(), repo = memoryRepo();
  const people = {...cast(), taylor: person('taylor-seeker', 'Taylor Brooks')};
  kernel.enrol(...Object.values(people));
  const roles = {sam: ['seeker'], taylor: ['seeker'], jordan: ['coach']};
  const state = {who: 'jordan'};
  const home = expressHome(), resolve = Module._resolveFilename;
  Module._resolveFilename = function (request, ...rest) { return resolve.call(this, request === 'express' ? home : request, ...rest); };
  let router;
  try {
    router = require(path.join(PACKAGE, 'routes/coaching-routes.js')).createCareerCoachingRoutes(
      {authorization: kernel.authorization, ticketService: kernel.ticketService, intent: (n, i) => kernel.intent(n, i)},
      {repo},
    );
  } finally { Module._resolveFilename = resolve; }
  const app = express();
  app.use(express.json());
  app.get('/shared/ui/css/surface-themes.css', (_q, r) => r.type('css').send(''));
  app.get('/shared/ui/js/surface-theme.js', (_q, r) => r.type('js').send(''));
  app.use('/api/career-coaching', (req, res, next) => {
    const who = people[state.who];
    const held = new Set((roles[state.who] || []).flatMap((r) => catalog.roles[r].grants.map((g) => g.permission)));
    const required = needs(req.method, req.originalUrl);
    if (!who || !required || !required.every((p) => held.has(p))) { res.status(403).json({error: 'authorization_denied'}); return; }
    kernel.as(who);
    req.principal = {id: who.id, kind: who.kind, subject: who.subject, issuer: who.issuer, tenant: who.tenant, state: who.state};
    req.user = {sub: who.subject, name: who.name, email: who.email, email_verified: true};
    router(req, res, next);
  });
  const listener = http.createServer(app);
  await new Promise((done) => listener.listen(0, '127.0.0.1', done));
  const base = `http://127.0.0.1:${listener.address().port}`;
  const callApi = async (whoKey, method, route, body) => {
    state.who = whoKey;
    const res = await fetch(base + '/api/career-coaching' + route, {
      method,
      headers: body !== undefined ? {'content-type': 'application/json'} : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return {status: res.status, headers: res.headers, text: await res.text()};
  };
  return {
    base, people, kernel, as: (k) => { state.who = k; }, callApi,
    close: () => new Promise((done) => { listener.close(done); listener.closeAllConnections(); }),
  };
}

async function seedShare(srv, seekerKey, code, {alias, days, applications, nextSteps, interviewing, offer}) {
  const snap = snapshot(Date.now(), {applications});
  snap.pipeline.interviewing = interviewing;
  snap.pipeline.offer = offer;
  const preview = JSON.parse((await srv.callApi(seekerKey, 'POST', '/previews', {
    intentId: crypto.randomUUID(), coachCode: code, days, alias,
    include: {applications, nextSteps: Boolean(nextSteps && nextSteps.length)},
    snapshot: snap, ...(nextSteps ? {nextSteps} : {}),
  })).text).preview;
  const prep = JSON.parse((await srv.callApi(seekerKey, 'POST', `/previews/${preview.previewId}/prepare`, {})).text);
  srv.kernel.as(srv.people[seekerKey]);
  const tok = srv.kernel.confirmation(prep.ticketId);
  srv.kernel.decide(prep.ticketId, 'approve', tok);
  await srv.callApi(seekerKey, 'POST', `/previews/${preview.previewId}/activate`, {});
}

let browser;
test.before(async () => { browser = await chromium.launch({headless: true}); });
test.after(async () => { await browser?.close(); });

for (const [label, viewport] of [['412x915', {width: 412, height: 915}], ['1440x900', {width: 1440, height: 900}]]) {
  test(`${label}: coach triage filters & native CSV exports for coach and seeker with >= 44px targets and zero overflow`, async () => {
    const srv = await createServer();
    try {
      const code = JSON.parse((await srv.callApi('jordan', 'POST', '/card', {action: 'publish'})).text).code;
      await seedShare(srv, 'sam', code, {
        alias: 'Sam Rivera', days: 1, applications: true, interviewing: 2, offer: null,
        nextSteps: [{text: 'Rehearse panel Q&A', due: '2026-12-22', timeZone: 'UTC'}],
      });
      await seedShare(srv, 'taylor', code, {
        alias: 'Taylor Brooks', days: 14, applications: false, interviewing: 0, offer: 1,
      });

      const context = await browser.newContext({viewport});
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      try {
        // 1) Coach view: search + stage filter + Clear filter + native CSV link
        srv.as('jordan');
        await page.goto(srv.base + '/api/career-coaching/?view=coach', {waitUntil: 'load'});
        await page.locator('#coach-toolbar').waitFor({state: 'visible'});
        assert.match(await page.locator('#coach-summary-bar').innerText(), /Showing 2 of 2 clients · 1 expiring within 48h/);
        assert.equal(await page.locator('#client-list li.cc-card').count(), 2);

        // Filter by stage = offer -> shows only Taylor Brooks and updates export href
        await page.locator('#coach-stage').selectOption('offer');
        assert.equal(await page.locator('#client-list li.cc-card').count(), 1);
        assert.match(await page.locator('#client-list').innerText(), /Taylor Brooks/);
        assert.equal(await page.locator('#coach-export-csv').getAttribute('href'), '/api/career-coaching/shared-with-me/export.csv?stage=offer');

        // Verify native GET + HEAD download endpoint directly from the exact href on the link
        const coachHref = await page.locator('#coach-export-csv').getAttribute('href');
        const csvRes = await srv.callApi('jordan', 'GET', coachHref.replace('/api/career-coaching', ''));
        assert.equal(csvRes.status, 200);
        assert.ok(csvRes.text.includes('Taylor Brooks'));
        assert.equal(csvRes.text.includes('Sam Rivera'), false);
        const headRes = await srv.callApi('jordan', 'HEAD', coachHref.replace('/api/career-coaching', ''));
        assert.equal(headRes.status, 200);
        assert.equal(headRes.text, '');

        // Search mismatch shows #coach-filter-empty and Clear filter restores all 2
        await page.locator('#coach-search').fill('NonexistentEmployer');
        await page.locator('#coach-filter-empty').waitFor({state: 'visible'});
        await page.locator('#coach-filter-clear').click();
        assert.equal(await page.locator('#client-list li.cc-card').count(), 2);

        const coachMetrics = await page.evaluate(() => ({
          overflowX: document.scrollingElement.scrollWidth > window.innerWidth,
          heights: [...document.querySelectorAll('#coach-toolbar input, #coach-toolbar select, #coach-toolbar a.cc-btn')]
            .map((n) => Math.round(n.getBoundingClientRect().height)),
        }));
        assert.equal(coachMetrics.overflowX, false, `zero horizontal overflow on coach view at ${label}`);
        assert.ok(coachMetrics.heights.length === 3 && coachMetrics.heights.every((h) => h >= 44), `>= 44px coach toolbar controls: ${JSON.stringify(coachMetrics.heights)}`);

        // 2) Seeker view: share filter + native share-log CSV export
        srv.as('sam');
        await page.goto(srv.base + '/api/career-coaching/?view=share', {waitUntil: 'load'});
        await page.locator('#share-toolbar').waitFor({state: 'visible'});
        await page.locator('#share-state-filter').selectOption('active');
        assert.equal(await page.locator('#share-export-csv').getAttribute('href'), '/api/career-coaching/shares/export.csv?state=active');
        const shareHref = await page.locator('#share-export-csv').getAttribute('href');
        const shareCsv = await srv.callApi('sam', 'GET', shareHref.replace('/api/career-coaching', ''));
        assert.equal(shareCsv.status, 200);
        assert.ok(shareCsv.text.includes('Jordan Lee'));

        const seekerMetrics = await page.evaluate(() => ({
          overflowX: document.scrollingElement.scrollWidth > window.innerWidth,
          heights: [...document.querySelectorAll('#share-toolbar select, #share-toolbar a.cc-btn')]
            .map((n) => Math.round(n.getBoundingClientRect().height)),
        }));
        assert.equal(seekerMetrics.overflowX, false, `zero horizontal overflow on seeker view at ${label}`);
        assert.ok(seekerMetrics.heights.length === 2 && seekerMetrics.heights.every((h) => h >= 44), `>= 44px seeker toolbar controls: ${JSON.stringify(seekerMetrics.heights)}`);
        assert.deepEqual(errors, []);
      } finally {
        await context.close();
      }
    } finally {
      await srv.close();
    }
  });
}
