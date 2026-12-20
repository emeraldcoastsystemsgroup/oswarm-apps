'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');

const exportMod = require(path.join(__dirname, '..', 'routes', 'gcp-projects-export.js'));
const CloudHome = require(path.join(__dirname, '..', 'ui', 'cloud-model.js')).CloudHome;

function loadProjectsRoute() {
  const original = Module._load;
  Module._load = function (request, ...rest) {
    if (request === 'express') {
      return {
        Router: () => {
          const routes = {};
          return {
            routes,
            get: (p, f) => { routes[`GET ${p}`] = f; },
            head: (p, f) => { routes[`HEAD ${p}`] = f; },
          };
        },
      };
    }
    return original.call(this, request, ...rest);
  };
  try {
    return require(path.join(__dirname, '..', 'routes', 'gcp-projects.js'));
  } finally {
    Module._load = original;
  }
}

const route = loadProjectsRoute();

function fakeGoogle(overrides = {}) {
  const calls = [];
  const projects = overrides.projects || [
    { projectId: 'prod-core-1', name: '=CMD("calc")', lifecycleState: 'ACTIVE' },
    { projectId: 'legacy-2', name: 'Legacy App, "v2"', lifecycleState: 'ACTIVE' },
    { projectId: 'sandbox-3', name: '+Sandbox', lifecycleState: 'ACTIVE' },
  ];
  const billing = overrides.billing || {
    'prod-core-1': { billingEnabled: true, billingAccountName: 'billingAccounts/01OPEN-AAA' },
    'legacy-2': { billingEnabled: false, billingAccountName: 'billingAccounts/02CLOSED-BBB' },
    'sandbox-3': { billingEnabled: false, billingAccountName: '' },
  };
  const accounts = overrides.accounts || [
    { name: 'billingAccounts/01OPEN-AAA', displayName: 'Primary Billing', open: true },
    { name: 'billingAccounts/02CLOSED-BBB', displayName: 'Old Billing', open: false },
  ];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, headers: init.headers || {} });
    if (overrides.throwError) throw new Error(overrides.throwError);
    if (url.startsWith('https://cloudresourcemanager.googleapis.com/v1/projects?')) {
      return { status: 200, ok: true, json: async () => ({ projects }) };
    }
    const match = url.match(/\/v1\/projects\/([^/]+)\/billingInfo$/);
    if (match) {
      return { status: 200, ok: true, json: async () => billing[decodeURIComponent(match[1])] || {} };
    }
    if (url.startsWith('https://cloudbilling.googleapis.com/v1/billingAccounts?')) {
      return { status: 200, ok: true, json: async () => ({ billingAccounts: accounts }) };
    }
    return { status: 404, ok: false, json: async () => ({}) };
  };
  return { fetchImpl, calls };
}

async function callExport(fetchImpl, { signedIn = true, kernel = true, query = {}, routeKey = 'GET /export.csv', method = 'GET' } = {}) {
  const before = process.env.OSHAL_EGRESS;
  if (kernel) process.env.OSHAL_EGRESS = 'kernel';
  else delete process.env.OSHAL_EGRESS;
  try {
    const router = route.createGcpProjectsRoutes({}, fetchImpl);
    const res = {
      statusCode: 200,
      headers: {},
      setHeader(k, v) { this.headers[k] = v; },
      status(n) { this.statusCode = n; return this; },
      json(b) { this.body = b; return this; },
      send(b) { this.sent = b; return this; },
      end(b) { this.sent = b === undefined ? '' : b; return this; },
    };
    const req = {
      method,
      oidc: signedIn ? { user: { sub: 'person-a' }, isAuthenticated: () => true } : undefined,
      query,
    };
    await router.routes[routeKey](req, res);
    return res;
  } finally {
    if (before === undefined) delete process.env.OSHAL_EGRESS;
    else process.env.OSHAL_EGRESS = before;
  }
}

test('parseProjectFilters, filterProjects, csvCell, and projectsToCsv validate inputs and neutralize formulas', () => {
  assert.deepEqual(exportMod.parseProjectFilters({}), { ok: true, filters: { status: 'all', q: '', account: '' } });
  assert.deepEqual(exportMod.parseProjectFilters({ status: 'real-billing', q: '  prod  ', account: '01OPEN-AAA' }), {
    ok: true,
    filters: { status: 'real-billing', q: 'prod', account: '01OPEN-AAA' },
  });
  const bad = exportMod.parseProjectFilters({ status: 'paid-ish' });
  assert.equal(bad.ok, false);
  assert.match(bad.error, /Invalid status filter/);
  assert.equal(exportMod.parseProjectFilters({ ownerSub: 'person-b' }).ok, false);
  assert.equal(exportMod.parseProjectFilters({ userSub: 'person-b' }).ok, false);
  assert.equal(exportMod.parseProjectFilters({ status: ['all', 'no-billing'] }).ok, false);

  assert.equal(exportMod.csvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(exportMod.csvCell('  +1+1'), "'  +1+1");
  assert.equal(exportMod.csvCell('-danger'), "'-danger");
  assert.equal(exportMod.csvCell('@sheet'), "'@sheet");
  assert.equal(exportMod.csvCell('Legacy, "v2"'), '"Legacy, ""v2"""');
});

test('compiled GET/HEAD /summary, /export.csv, and /export.json enforce auth, allowlist, kernel egress, and attachments', async () => {
  const { fetchImpl, calls } = fakeGoogle();
  const unauth = await callExport(fetchImpl, { signedIn: false });
  assert.equal(unauth.statusCode, 401);

  const badFilter = await callExport(fetchImpl, { query: { status: 'unknown' } });
  assert.equal(badFilter.statusCode, 400);
  assert.equal(badFilter.body.error, 'invalid_filter');

  const scopeOverride = await callExport(fetchImpl, { query: { ownerSub: 'other' }, routeKey: 'GET /export.json' });
  assert.equal(scopeOverride.statusCode, 400);

  const offKernel = await callExport(fetchImpl, { kernel: false });
  assert.deepEqual([offKernel.statusCode, offKernel.body.error], [503, 'not_on_kernel']);

  const allRes = await callExport(fetchImpl);
  assert.equal(allRes.statusCode, 200);
  assert.equal(allRes.headers['Content-Type'], 'text/csv; charset=utf-8');
  assert.equal(allRes.headers['Content-Disposition'], 'attachment; filename="gcp-projects-billing.csv"');
  assert.equal(allRes.headers['Cache-Control'], 'private, no-store');
  assert.equal(allRes.headers['X-Content-Type-Options'], 'nosniff');
  assert.equal(allRes.headers['X-Export-Count'], '3');
  assert.equal(Number(allRes.headers['Content-Length']), Buffer.byteLength(allRes.sent, 'utf8'));
  assert.ok(allRes.sent.includes('"\'=CMD(""calc"")",prod-core-1,real billing,Primary Billing,01OPEN-AAA,yes,'));
  assert.ok(allRes.sent.includes('"Legacy App, ""v2""",legacy-2,linked to a closed billing account,Old Billing,02CLOSED-BBB,no,'));
  assert.ok(allRes.sent.includes("'+Sandbox,sandbox-3,no billing,,,"));
  assert.ok(calls.every((c) => !('authorization' in c.headers) && !('Authorization' in c.headers)));

  const headCsv = await callExport(fetchImpl, { routeKey: 'HEAD /export.csv', method: 'HEAD' });
  assert.equal(headCsv.statusCode, 200);
  assert.equal(headCsv.sent, '');
  assert.equal(headCsv.headers['Content-Disposition'], 'attachment; filename="gcp-projects-billing.csv"');
  assert.equal(headCsv.headers['X-Export-Count'], '3');

  const sumRes = await callExport(fetchImpl, { routeKey: 'GET /summary', query: { account: '01OPEN-AAA' } });
  assert.equal(sumRes.statusCode, 200);
  assert.equal(sumRes.headers['Cache-Control'], 'private, no-store');
  const sumJson = JSON.parse(sumRes.sent);
  assert.equal(sumJson.summary.totalProjects, 3);
  assert.equal(sumJson.summary.matchedProjects, 1);
  assert.equal(sumJson.summary.realBilling, 1);
  assert.equal(sumJson.summary.openAccounts, 1);
  assert.equal(sumJson.summary.closedAccounts, 1);

  const jsonRes = await callExport(fetchImpl, { routeKey: 'GET /export.json', query: { status: 'real-billing', account: '01OPEN-AAA' } });
  assert.equal(jsonRes.statusCode, 200);
  assert.equal(jsonRes.headers['Content-Disposition'], 'attachment; filename="gcp-projects-billing.json"');
  assert.equal(jsonRes.headers['X-Export-Count'], '1');
  const parsedJson = JSON.parse(jsonRes.sent);
  assert.equal(parsedJson.schema, 'oshal.cloud.gcp-projects.v1');
  assert.equal(parsedJson.projects.length, 1);
  assert.equal(parsedJson.projects[0].projectId, 'prod-core-1');
  assert.equal(jsonRes.sent.includes('person-a'), false);

  const headJson = await callExport(fetchImpl, { routeKey: 'HEAD /export.json', method: 'HEAD', query: { status: 'real-billing', account: '01OPEN-AAA' } });
  assert.equal(headJson.statusCode, 200);
  assert.equal(headJson.sent, '');
  assert.equal(headJson.headers['Content-Length'], jsonRes.headers['Content-Length']);

  const filtered = await callExport(fetchImpl, { query: { status: 'real-billing', q: 'prod-core' } });
  const lines = filtered.sent.trim().split('\r\n');
  assert.equal(lines.length, 2, 'header plus one matching project');
  assert.match(lines[1], /prod-core-1/);

  const notConnected = await callExport(fakeGoogle({ throwError: 'gcp is not connected' }).fetchImpl);
  assert.deepEqual([notConnected.statusCode, notConnected.body.error], [409, 'connect']);
});

test('CloudHome accountsView, filterProjectRows, summarizeProjectRows, and export URLs support accounts and JSON exports', () => {
  const accounts = CloudHome.accountsView({
    billingVisible: true,
    accounts: [
      { id: '02CLOSED', name: 'Old Account', open: false, projects: 2 },
      { id: '01OPEN', name: 'Main Account', open: true, projects: 1 },
      { id: '03OPEN', name: 'Spare Account', open: true, projects: 0 },
    ],
  });
  assert.deepEqual(accounts.map((a) => [a.id, a.label, a.tone]), [
    ['01OPEN', 'Open · 1 project', 'ok'],
    ['03OPEN', 'Open · 0 projects', 'ok'],
    ['02CLOSED', 'Closed · 2 projects', 'warn'],
  ]);
  assert.deepEqual(CloudHome.accountsView({ billingVisible: false, accounts: [{ id: 'x', open: true, projects: 1 }] }), []);

  const view = CloudHome.projectsView(200, {
    billingVisible: true,
    projects: [
      { name: 'Prod API', projectId: 'prod-1', status: 'real billing', billingAccount: '01OPEN', billingAccountName: 'Main Account' },
      { name: 'Archive', projectId: 'arc-2', status: 'linked to a closed billing account', billingAccount: '02CLOSED', billingAccountName: 'Old Account' },
      { name: 'Lab', projectId: 'lab-3', status: 'no billing', billingAccount: null, billingAccountName: null },
    ],
  });
  assert.equal(CloudHome.filterProjectRows(view.rows, 'real-billing', '').length, 1);
  assert.equal(CloudHome.filterProjectRows(view.rows, 'all', 'old account').length, 1);
  assert.equal(CloudHome.filterProjectRows(view.rows, 'all', '', '01OPEN').length, 1);
  assert.deepEqual(CloudHome.summarizeProjectRows(view.rows), { total: 3, realBilling: 1, closedAccount: 1, noBilling: 1, hidden: 0 });
  assert.equal(CloudHome.projectsCsvUrl('all', ''), '/api/cloud/gcp/projects/export.csv');
  assert.equal(CloudHome.projectsCsvUrl('real-billing', 'prod', '01OPEN'), '/api/cloud/gcp/projects/export.csv?status=real-billing&account=01OPEN&q=prod');
  assert.equal(CloudHome.projectsJsonUrl('all', ''), '/api/cloud/gcp/projects/export.json');
  assert.equal(CloudHome.projectsJsonUrl('real-billing', 'prod', '01OPEN'), '/api/cloud/gcp/projects/export.json?status=real-billing&account=01OPEN&q=prod');
});
