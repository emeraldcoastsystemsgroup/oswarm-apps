'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const e = require(path.resolve(__dirname, '..', 'routes', 'engine', 'index.js'));

test('B4: omitting legExponents stays byte-identical and invalid legExponents are refused naming the field', () => {
  const baseSpec = e.validateSpec({ fleetSize: 6, enduranceS: 1800 });
  assert.equal('legExponents' in baseSpec, false);
  const basePlan = e.planChain(baseSpec);
  assert.equal('legs' in basePlan, false);

  const twoLegPath = [{ x: 0, y: 0, z: 0 }, { x: 500, y: 0, z: 0 }, { x: 500, y: 500, z: 0 }];
  assert.throws(() => e.validateSpec({ path: twoLegPath, legExponents: 'bad' }), (err) => err.field === 'legExponents');
  assert.throws(() => e.validateSpec({ path: twoLegPath, legExponents: [2.0] }), (err) => err.field === 'legExponents');
  assert.throws(() => e.validateSpec({ path: twoLegPath, legExponents: [2.0, 2.5, 3.0] }), (err) => err.field === 'legExponents');
  assert.throws(() => e.validateSpec({ path: twoLegPath, legExponents: [1.2, 2.5] }), (err) => err.field === 'legExponents[0]');
  assert.throws(() => e.validateSpec({ path: twoLegPath, legExponents: [2.0, 4.5] }), (err) => err.field === 'legExponents[1]');
  assert.throws(() => e.validateSpec({ path: twoLegPath, legExponents: [2.0, null] }), (err) => err.field === 'legExponents[1]');
  assert.throws(() => e.validateSpec({
    path: [{ x: 0, y: 0, z: 0 }, { x: 400, y: 0, z: 0 }],
    branches: [[{ x: 800, y: 200, z: 0 }], [{ x: 800, y: -200, z: 0 }]],
    legExponents: [2.0],
  }), (err) => err.field === 'legExponents');
});

test('B4: uniform legExponents matches scalar placement; mixed open+cluttered legs pack denser relays in the cluttered leg with every hop >= requiredMarginDb', () => {
  const bentPath = [{ x: 0, y: 0, z: 0 }, { x: 600, y: 0, z: 0 }, { x: 600, y: 600, z: 0 }];

  const scalarPlan = e.planChain(e.validateSpec({ path: bentPath, pathLossExponent: 2.2, fleetSize: 12, enduranceS: 1800 }));
  const uniformPlan = e.planChain(e.validateSpec({ path: bentPath, pathLossExponent: 2.2, legExponents: [2.2, 2.2], fleetSize: 12, enduranceS: 1800 }));
  assert.equal(uniformPlan.relaysNeeded, scalarPlan.relaysNeeded);
  uniformPlan.slots.forEach((slot, i) => {
    assert.ok(Math.abs(slot.s - scalarPlan.slots[i].s) < 0.2, `uniform legExponents slot ${i + 1} matches scalar (${slot.s} vs ${scalarPlan.slots[i].s})`);
  });

  const mixedSpec = e.validateSpec({
    title: 'Open field then canopy',
    path: bentPath,
    legExponents: [2.0, 2.7],
    fleetSize: 12,
    enduranceS: 1800,
  });
  const mixedPlan = e.planChain(mixedSpec);
  assert.equal(mixedPlan.feasible, true);
  assert.equal(mixedPlan.legs.length, 2);
  assert.equal(mixedPlan.legs[0].pathLossExponent, 2.0);
  assert.equal(mixedPlan.legs[1].pathLossExponent, 2.7);
  assert.ok(mixedPlan.legs[0].designRangeM > mixedPlan.legs[1].designRangeM * 3, 'open leg has much longer design range than cluttered leg');

  const leg1Slots = mixedPlan.slots.filter((s) => s.legIndex === 1);
  const leg2Slots = mixedPlan.slots.filter((s) => s.legIndex === 2);
  assert.ok(leg2Slots.length > leg1Slots.length * 3, `cluttered leg 2 gets far more relays (${leg2Slots.length}) than open leg 1 (${leg1Slots.length})`);
  assert.ok(mixedPlan.perHopMarginDb >= mixedSpec.requiredMarginDb - 0.1, `worst hop margin ${mixedPlan.perHopMarginDb} dB meets ${mixedSpec.requiredMarginDb} dB`);

  const stops = [0, ...mixedPlan.slots.map((s) => s.s), mixedPlan.pathLengthM];
  for (let i = 1; i < stops.length; i += 1) {
    const a = stops[i - 1], b = stops[i];
    const m = e.hopMarginDb(mixedSpec, mixedPlan, b - a, a, b);
    assert.ok(m >= mixedSpec.requiredMarginDb - 0.1, `hop ${i} [${a.toFixed(1)}..${b.toFixed(1)}] margin ${m} dB >= ${mixedSpec.requiredMarginDb} dB`);
  }
});

test('B4: simulate(), designMarkdown(), and formationDraft() work cleanly end-to-end on a bent per-leg corridor', () => {
  const spec = e.validateSpec({
    title: 'Ridge and woods',
    path: [{ x: 0, y: 0, z: 0 }, { x: 400, y: 0, z: 0 }, { x: 400, y: 400, z: 0 }],
    legExponents: [2.0, 2.5],
    fleetSize: 8,
    enduranceS: 1800,
  });
  const plan = e.planChain(spec);
  assert.equal(plan.feasible, true);
  assert.ok(plan.relaysNeeded <= 6, `relays fit inside 8-drone fleet mission cap (${plan.relaysNeeded})`);

  const sim = e.simulate(spec, plan, e.validateScenario({ durationS: 120 }, plan));
  assert.equal(sim.metrics.verdict, 'held');
  assert.equal(sim.metrics.tipOutageS, 0);
  assert.ok(sim.metrics.minHopMarginDb >= spec.requiredMarginDb - 0.1);
  const finalFrame = sim.frames[sim.frames.length - 1];
  plan.slots.forEach((slot, i) => {
    const drone = finalFrame.drones.find((d) => d.id === `r${i + 1}`);
    assert.ok(Math.abs(drone.s - slot.s) <= 0.5, `weighted elastic rule holds r${i + 1} at planned slot ${slot.s} m (got ${drone.s} m)`);
  });

  const md = e.designMarkdown(spec, plan, sim);
  assert.match(md, /\| leg \| span \(m\) \| length \(m\) \| exponent \| design range \(m\) \| edge \(m\) \|/);
  assert.match(md, /\| 1 \| 0–400 \| 400 \| 2\.0 \|/);
  assert.match(md, /\| 2 \| 400–800 \| 400 \| 2\.5 \|/);

  const out = e.formationDraft(spec, plan, { lat: 30.4213, lon: -87.2169 });
  assert.equal(out.draft.assignments.length, plan.relaysNeeded + 1);
  assert.ok(out.draft.assignments.every((a) => a.plan.waypoints.every((w) => Number.isFinite(w.lat) && Number.isFinite(w.lon))));
});
