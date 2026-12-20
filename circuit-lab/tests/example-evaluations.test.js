/**
 * Published starter-example evaluation readings (Design Studio BACKLOG B4).
 *
 * Verifies the compiled `routes/example-evaluations.js` and the HTTP handlers
 * `GET /examples` and `GET /examples/:id/evaluation` on the real compiled
 * `routes/circuit-lab-routes.js` in dependency-free plain Node: every published
 * number matches the evaluation note on disk (`docs/evaluations/2026-10-30-hexapod-power.md`),
 * carries explicit example-solve provenance (`isUserSolve: false`), and never
 * invents an evaluation for examples without one.
 *
 */

'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const PKG = path.resolve(__dirname, '..');

function fakeRouter() {
  const routes = new Map();
  const reg = (m) => (p, ...handlers) => { routes.set(`${m} ${p}`, handlers[handlers.length - 1]); };
  return {
    routes,
    get: reg('get'), post: reg('post'), put: reg('put'), patch: reg('patch'), delete: reg('delete'),
    param() {}, use() {},
  };
}

const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'express') return { Router: () => fakeRouter() };
  if (request === '@/shared/logger') return { createChildLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) };
  if (request === '@/shared/services/database') return { buildOwnerRlsPolicyStatements: () => [], runRuntimeSchemaBootstrap: async () => {} };
  return origLoad.call(this, request, parent, isMain);
};
const { findExampleEvaluation, listExampleEvaluations } = require('../routes/example-evaluations.js');
const { createCircuitLabRoutes } = require('../routes/circuit-lab-routes.js');
Module._load = origLoad;

function makeRes() {
  const r = { statusCode: 200, body: null };
  r.status = (n) => { r.statusCode = n; return r; };
  r.json = (o) => { r.body = o; return r; };
  r.send = (o) => { r.body = o; return r; };
  return r;
}

test('hexapod-power evaluation publishes the evaluation note numbers with explicit example-solve provenance', () => {
  const ev = findExampleEvaluation('hexapod-power');
  assert.ok(ev, 'hexapod-power has a published evaluation');
  assert.equal(ev.exampleId, 'hexapod-power');
  assert.equal(ev.scope, 'example-solve');
  assert.equal(ev.isUserSolve, false);
  assert.equal(ev.holds, true);
  assert.equal(ev.solvedOn, '2026-10-30');
  const docPath = path.join(PKG, ev.sourceDoc);
  assert.ok(fs.existsSync(docPath), `cited evaluation note exists at ${ev.sourceDoc}`);
  const doc = fs.readFileSync(docPath, 'utf8');
  assert.match(doc, /5\.000 V/);
  assert.match(doc, /5\.62 A/);
  assert.match(doc, /10\.83 V/);
  assert.match(doc, /10\.64 V/);
  assert.match(doc, /17\.5 min/);

  const reg = ev.report.readings.find((r) => r.id === 'REG1' && r.type === 'regulator');
  assert.ok(reg);
  assert.equal(reg.voltsFinal, 5.0);
  assert.equal(reg.inDropout, false);
  assert.equal(reg.overMax, false);
  assert.equal(reg.ampsMax, 2.7);
  const bat = ev.report.readings.find((r) => r.id === 'B1' && r.type === 'battery');
  assert.ok(bat);
  assert.equal((bat.runtimeHours * 60).toFixed(1), '17.5');
  assert.equal(bat.stanceVolts, 10.83);
  assert.equal(bat.stallMinVolts, 10.64);
  assert.deepEqual(ev.report.warnings, []);
  assert.deepEqual(ev.report.operatingPoints.map((o) => o.nominalVolts), [11.1, 12.6, 9.9]);
  assert.equal(findExampleEvaluation('led-switch'), null);
  assert.equal(findExampleEvaluation('nonexistent'), null);
  assert.equal(listExampleEvaluations().length, 1);
});

test('GET /examples and GET /examples/:id/evaluation serve published readings and 404 honestly otherwise', async () => {
  const fakePool = { query: async () => ({ rows: [], rowCount: 0 }) };
  const fakeEngine = {
    status: () => ({ address: 'fake://engine', connected: true, buildHash: 'test-hash' }),
    refreshStatus: async () => ({ address: 'fake://engine', connected: true, buildHash: 'test-hash' }),
  };
  const router = createCircuitLabRoutes({ pool: fakePool, appPackageDir: PKG }, { engine: fakeEngine, engineBuild: 'test-hash' });

  const listHandler = router.routes.get('get /examples');
  const evalHandler = router.routes.get('get /examples/:id/evaluation');
  assert.ok(listHandler, 'GET /examples must be registered');
  assert.ok(evalHandler, 'GET /examples/:id/evaluation must be registered');

  const listRes = makeRes();
  await listHandler({ params: {}, query: {} }, listRes);
  assert.equal(listRes.statusCode, 200);
  const hex = listRes.body.examples.find((e) => e.id === 'hexapod-power');
  assert.ok(hex && hex.evaluation, 'GET /examples attaches the published evaluation to hexapod-power');
  assert.equal(hex.evaluation.isUserSolve, false);
  assert.equal(hex.evaluation.holds, true);
  const led = listRes.body.examples.find((e) => e.id === 'led-switch');
  assert.equal(led.evaluation, undefined, 'unevaluated examples omit evaluation rather than inventing one');

  const evalRes = makeRes();
  await evalHandler({ params: { id: 'hexapod-power' }, query: {} }, evalRes);
  assert.equal(evalRes.statusCode, 200);
  assert.equal(evalRes.body.exampleId, 'hexapod-power');
  assert.equal(evalRes.body.title, 'Hexapod power (spider-18)');
  assert.equal(evalRes.body.evaluation.scope, 'example-solve');
  assert.equal(evalRes.body.evaluation.isUserSolve, false);
  assert.equal(evalRes.body.evaluation.report.readings.find((r) => r.id === 'REG1').voltsFinal, 5.0);

  const unpubRes = makeRes();
  await evalHandler({ params: { id: 'led-switch' }, query: {} }, unpubRes);
  assert.equal(unpubRes.statusCode, 404);
  assert.equal(unpubRes.body.error, 'evaluation_not_published');

  const missingRes = makeRes();
  await evalHandler({ params: { id: 'no-such-example' }, query: {} }, missingRes);
  assert.equal(missingRes.statusCode, 404);
  assert.equal(missingRes.body.error, 'example_not_found');
});
