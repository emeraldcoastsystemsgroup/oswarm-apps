'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const Module = require('node:module');
const { randomUUID } = require('node:crypto');

const e = require(path.resolve(__dirname, '..', 'routes', 'engine', 'index.js'));

function run(specInput, scenarioInput) {
  const spec = e.validateSpec(specInput);
  const plan = e.planChain(spec);
  const scenario = e.validateScenario(scenarioInput, plan);
  return { spec, plan, scenario, result: e.simulate(spec, plan, scenario) };
}

test('B3: omitting lossModel keeps scenario and simulation output byte-for-byte identical', () => {
  const spec = e.validateSpec({ fleetSize: 6, enduranceS: 1800 });
  const plan = e.planChain(spec);
  const scDefault = e.validateScenario({ durationS: 200, events: [{ atS: 60, kind: 'fail', drone: 'r2' }] }, plan);
  const scNull = e.validateScenario({ durationS: 200, events: [{ atS: 60, kind: 'fail', drone: 'r2' }], lossModel: null }, plan);
  const scFalse = e.validateScenario({ durationS: 200, events: [{ atS: 60, kind: 'fail', drone: 'r2' }], lossModel: false }, plan);

  assert.equal('lossModel' in scDefault, false, 'omitted lossModel leaves scenario shape untouched');
  const resDefault = e.simulate(spec, plan, scDefault);
  assert.equal('loss' in resDefault.metrics, false, 'hard-edge run does not attach metrics.loss');
  assert.equal(JSON.stringify(resDefault), JSON.stringify(e.simulate(spec, plan, scNull)));
  assert.equal(JSON.stringify(resDefault), JSON.stringify(e.simulate(spec, plan, scFalse)));
});

test('B3: logistic deliveryProbability and validateLossModel enforce strict bounds naming the field', () => {
  const model = e.validateLossModel({ kind: 'logistic', widthDb: 2.5, midpointDb: 0, seed: 7 });
  assert.deepEqual(model, { kind: 'logistic', widthDb: 2.5, midpointDb: 0, seed: 7 });
  assert.equal(e.deliveryProbability(0, model), 0.5);
  assert.ok(e.deliveryProbability(15, model) > 0.997);
  assert.ok(e.deliveryProbability(-15, model) < 0.003);
  assert.ok(e.deliveryProbability(5, model) > e.deliveryProbability(2, model));
  assert.equal(e.deliveryProbability(Number.NaN, model), 0);

  const spec = e.validateSpec({ fleetSize: 6, enduranceS: 1800 });
  const plan = e.planChain(spec);
  assert.throws(() => e.validateScenario({ lossModel: 'logistic' }, plan), (err) => err.field === 'lossModel');
  assert.throws(() => e.validateScenario({ lossModel: [] }, plan), (err) => err.field === 'lossModel');
  assert.throws(() => e.validateScenario({ lossModel: { kind: 'gilbert' } }, plan), (err) => err.field === 'lossModel.kind');
  assert.throws(() => e.validateScenario({ lossModel: { widthDb: 0.1 } }, plan), (err) => err.field === 'lossModel.widthDb');
  assert.throws(() => e.validateScenario({ lossModel: { widthDb: 25 } }, plan), (err) => err.field === 'lossModel.widthDb');
  assert.throws(() => e.validateScenario({ lossModel: { midpointDb: 25 } }, plan), (err) => err.field === 'lossModel.midpointDb');
  assert.throws(() => e.validateScenario({ lossModel: { seed: -1 } }, plan), (err) => err.field === 'lossModel.seed');
  assert.throws(() => e.validateScenario({ lossModel: { seed: 1.5 } }, plan), (err) => err.field === 'lossModel.seed');
});

test('B3: lossy mid-chain-loss fires heartbeat staleness on marginal hops before any drone fails and stays within pinned outage tolerance across 25 seeds', () => {
  const specInput = {
    path: [{ x: 0, y: 0, z: 0 }, { x: 2200, y: 0, z: 0 }],
    requiredMarginDb: 2,
    degradedMarginDb: 0,
    spacingFactor: 0.95,
    fleetSize: 6,
    enduranceS: 1800,
  };
  const failAtS = 120;
  const hard = run(specInput, { durationS: 300, events: [{ atS: failAtS, kind: 'fail', drone: 'r1' }] });
  assert.ok(hard.plan.perHopMarginDb > 2 && hard.plan.perHopMarginDb < 3.5, `marginal per-hop margin (${hard.plan.perHopMarginDb} dB)`);
  assert.deepEqual(hard.result.metrics.gapDetectedAtS, [126], 'hard-edge detects gap only after r1 fails at 120 s');

  const seed1 = run(specInput, {
    durationS: 300,
    events: [{ atS: failAtS, kind: 'fail', drone: 'r1' }],
    lossModel: { kind: 'logistic', widthDb: 2.5, midpointDb: 0, seed: 1 },
  });
  const seed1Repeat = run(specInput, {
    durationS: 300,
    events: [{ atS: failAtS, kind: 'fail', drone: 'r1' }],
    lossModel: { kind: 'logistic', widthDb: 2.5, midpointDb: 0, seed: 1 },
  });
  assert.equal(JSON.stringify(seed1.result), JSON.stringify(seed1Repeat.result), 'seeded lossy simulation is deterministic');
  assert.ok(seed1.result.metrics.loss.stalenessBeforeFailure >= 1, `staleness fired before r1 failed (${seed1.result.metrics.loss.stalenessBeforeFailure})`);
  assert.ok(seed1.result.metrics.gapDetectedAtS.some((t) => t < failAtS), `gap-detected occurred before t=${failAtS}s: ${JSON.stringify(seed1.result.metrics.gapDetectedAtS)}`);
  assert.ok(seed1.result.metrics.loss.framesDropped > 0);
  assert.ok(seed1.result.metrics.loss.deliveryRate > 0.7 && seed1.result.metrics.loss.deliveryRate < 0.98);

  const outages = [];
  let seedsWithPreFailureStaleness = 0;
  for (let seed = 1; seed <= 25; seed += 1) {
    const { result } = run(specInput, {
      durationS: 300,
      events: [{ atS: failAtS, kind: 'fail', drone: 'r1' }],
      lossModel: { kind: 'logistic', widthDb: 2.5, midpointDb: 0, seed },
    });
    outages.push(result.metrics.tipOutageS);
    if (result.metrics.loss.stalenessBeforeFailure > 0) seedsWithPreFailureStaleness += 1;
    assert.ok(
      result.metrics.tipOutageS >= 106 && result.metrics.tipOutageS <= 156,
      `seed ${seed} outage ${result.metrics.tipOutageS} s within pinned tolerance 131 +/- 25 s`,
    );
  }
  const meanOutage = outages.reduce((sum, v) => sum + v, 0) / outages.length;
  assert.ok(Math.abs(meanOutage - 131) <= 6, `25-seed mean outage ${meanOutage.toFixed(1)} s within 131 +/- 6 s`);
  assert.ok(seedsWithPreFailureStaleness >= 15, `majority of seeds trigger pre-failure staleness (${seedsWithPreFailureStaleness}/25)`);

  const healthy = run({ fleetSize: 6, enduranceS: 1800 }, {
    durationS: 300,
    events: [{ atS: 60, kind: 'fail', drone: 'r2' }],
    lossModel: { kind: 'logistic', widthDb: 2.5, midpointDb: 0, seed: 1 },
  });
  assert.equal(healthy.result.metrics.loss.stalenessBeforeFailure, 0, 'well-margined 15.2 dB chain sees zero false staleness');
  assert.ok(healthy.result.metrics.loss.deliveryRate >= 0.99);
});

test('B3: lossModel works on tree and lattice plans and renders in design.md', () => {
  const treeRun = run({
    path: [{ x: 0, y: 0, z: 0 }, { x: 400, y: 0, z: 0 }],
    branches: [[{ x: 800, y: 200, z: 0 }], [{ x: 800, y: -200, z: 0 }]],
    fleetSize: 8,
    enduranceS: 1800,
  }, { durationS: 120, lossModel: { kind: 'logistic', widthDb: 2.5, midpointDb: 0, seed: 3 } });
  assert.ok(treeRun.result.metrics.loss.framesAttempted > 0);
  const md = e.designMarkdown(treeRun.spec, treeRun.plan, treeRun.result);
  assert.match(md, /Loss model: logistic \(width 2\.5 dB, midpoint 0\.0 dB, seed 3\)/);

  const latticeRun = run({
    area: [{ x: 200, y: -150 }, { x: 600, y: -150 }, { x: 600, y: 150 }, { x: 200, y: 150 }],
    fleetSize: 16,
    enduranceS: 1800,
  }, { durationS: 120, lossModel: { kind: 'logistic', widthDb: 2.5, midpointDb: 0, seed: 4 } });
  assert.ok(latticeRun.result.metrics.loss.framesAttempted > 0);
});

test('B3: POST /plans/:planId/simulate accepts valid lossModel (200) and refuses invalid lossModel (400 naming field)', async () => {
  const routerFactory = () => {
    const stack = [];
    const params = {};
    const r = {
      stack,
      params,
      param: (name, fn) => { params[name] = fn; return r; },
      use: (p, sub) => {
        if (typeof p === 'function') stack.push({ method: 'USE', path: '', fns: [p] });
        else if (sub?.stack) stack.push(...sub.stack);
        return r;
      },
    };
    for (const m of ['get', 'post', 'put', 'patch', 'delete']) {
      r[m] = (p, ...fns) => { stack.push({ method: m.toUpperCase(), path: p, fns }); return r; };
    }
    return r;
  };
  const origLoad = Module._load;
  Module._load = function patched(request, parent, isMain) {
    if (request === 'express') return { Router: routerFactory };
    if (request === '@/shared/logger') return { createChildLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) };
    return origLoad.call(this, request, parent, isMain);
  };
  let createPlanRoutes;
  try {
    delete require.cache[require.resolve('../routes/plan-routes.js')];
    ({ createPlanRoutes } = require('../routes/plan-routes.js'));
  } finally {
    Module._load = origLoad;
  }

  const planId = randomUUID();
  const spec = e.validateSpec({ path: [{ x: 0, y: 0, z: 0 }, { x: 2200, y: 0, z: 0 }], requiredMarginDb: 2, degradedMarginDb: 0, spacingFactor: 0.95, fleetSize: 6, enduranceS: 1800 });
  const plan = e.planChain(spec);
  let savedRun = null;
  const row = { plan_id: planId, owner_sub: 'alice', title: spec.title, spec, plan, last_sim: null, created_at: '2026-12-19T00:00:00Z', updated_at: '2026-12-19T00:00:00Z' };
  const pool = {
    async query(sql, params) {
      if (/SELECT/i.test(sql)) return { rows: [row], rowCount: 1 };
      if (/UPDATE/i.test(sql)) { savedRun = JSON.parse(params[2]); return { rows: [{ ...row, last_sim: savedRun }], rowCount: 1 }; }
      return { rows: [], rowCount: 0 };
    },
  };
  const router = createPlanRoutes({ pool, callerSub: () => 'alice' });
  const callSim = async (body) => {
    const req = { method: 'POST', path: `/plans/${planId}/simulate`, params: { planId }, body };
    const res = { statusCode: 200, payload: null, headersSent: false, status(c) { this.statusCode = c; return this; }, json(p) { this.payload = p; this.headersSent = true; return this; } };
    for (const layer of router.stack) {
      if (layer.method === 'USE') { await layer.fns[0](req, res, () => {}); if (res.headersSent) return res; }
    }
    await router.params.planId(req, res, () => {}, planId);
    if (res.headersSent) return res;
    const simLayer = router.stack.find((l) => l.method === 'POST' && l.path === '/plans/:planId/simulate');
    await simLayer.fns[0](req, res, () => {});
    return res;
  };

  const bad = await callSim({ durationS: 120, lossModel: { kind: 'logistic', widthDb: 0.01, seed: 1 } });
  assert.equal(bad.statusCode, 400);
  assert.equal(bad.payload.field, 'lossModel.widthDb');

  const ok = await callSim({ durationS: 300, events: [{ atS: 120, kind: 'fail', drone: 'r1' }], lossModel: { kind: 'logistic', widthDb: 2.5, midpointDb: 0, seed: 1 } });
  assert.equal(ok.statusCode, 200);
  assert.ok(ok.payload.run.metrics.loss.stalenessBeforeFailure >= 1);
  assert.ok(savedRun && savedRun.metrics.loss.model.seed === 1);
});
