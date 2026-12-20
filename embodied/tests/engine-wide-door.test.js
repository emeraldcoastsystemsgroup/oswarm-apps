'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const E = require(path.join(__dirname, '..', 'routes', 'engine', 'index.js'));
const { explored } = require('./helpers.js');

test('B8: parseDoorOpenAngle defaults to 50° and refuses out-of-range angles', () => {
  const sim = new E.WorldSim();
  const fridge = sim.scene.appliances.find((a) => a.id === 'fridge');
  assert.equal(E.parseDoorOpenAngle(fridge.door), fridge.door.maxOpen);
  assert.ok(Math.abs(E.parseDoorOpenAngle(fridge.door, 90) - Math.PI / 2) < 1e-6);
  assert.throws(() => E.parseDoorOpenAngle(fridge.door, 20), /between 40 and 90/);
  assert.throws(() => E.parseDoorOpenAngle(fridge.door, 120), /between 40 and 90/);
  assert.throws(() => E.parseDoorOpenAngle(fridge.door, Number.NaN), /finite number/);
});

test('B8: 90° wide door swing rehearses and executes end-to-end with two-stage base repositioning', () => {
  const sim = explored(12);

  const plan = E.planFetchFromAppliance(sim, 'fridge', 'milk-1', 'island', { openAngleDeg: 90 });
  assert.match(plan.title, /90°/);
  assert.ok(plan.summary.some((s) => /two-stage base repositioning/.test(s)), JSON.stringify(plan.summary));
  assert.ok(plan.steps.some((s) => /reposition base for wide 90° swing/.test(s.label)));

  const rehearsal = E.validatePlan(sim, plan);
  assert.equal(rehearsal.ok, true, `90° wide door rehearsal failed: ${JSON.stringify(rehearsal.issues)}`);

  const control = new E.ControlAuthority(sim, () => {});
  control.execute(plan, 'wide-door-test');
  let maxObservedDeg = 0;
  for (let i = 0; i < 6000 && control.executor.state === 'running'; i += 1) {
    control.tick();
    const f = sim.scene.appliances.find((a) => a.id === 'fridge');
    const deg = (f.angle * 180) / Math.PI;
    if (deg > maxObservedDeg) maxObservedDeg = deg;
    if (control.executor.state !== 'running') break;
    sim.advance(200);
  }
  control.tick();
  assert.equal(control.executor.state, 'done', `90° execution failed at step ${control.executor.stepIndex}: ${control.executor.failure}`);
  assert.ok(maxObservedDeg >= 87, `fridge door physically opened to ${maxObservedDeg.toFixed(1)}° (expected >= 87°)`);
  const fridge = sim.scene.appliances.find((a) => a.id === 'fridge');
  assert.ok(fridge.angle <= 0.03, `fridge door shut cleanly (${(fridge.angle * 180 / Math.PI).toFixed(1)}°)`);
  const milk = sim.scene.objects.find((o) => o.id === 'milk-1');
  assert.equal(milk.location.kind, 'surface');
  assert.equal(milk.location.surfaceId, 'island-top');
});

test('B8: 75° wide door swing also rehearses cleanly and default 50° keeps single-standoff flow', () => {
  const sim = explored(12);

  const plan50 = E.planFetchFromAppliance(sim, 'fridge', 'milk-1', 'island');
  assert.ok(!plan50.steps.some((s) => /reposition base for wide/.test(s.label)), 'default 50° uses single standoff');
  assert.equal(E.validatePlan(sim, plan50).ok, true);

  const plan75 = E.planFetchFromAppliance(sim, 'fridge', 'milk-1', 'island', { openAngleDeg: 75 });
  assert.ok(plan75.steps.some((s) => /reposition base for wide 75° swing/.test(s.label)));
  const r75 = E.validatePlan(sim, plan75);
  assert.equal(r75.ok, true, `75° rehearsal failed: ${JSON.stringify(r75.issues)}`);
});
