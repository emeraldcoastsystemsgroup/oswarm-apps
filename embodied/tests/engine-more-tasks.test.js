'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { E, runUntilSettled, explored, surfaceAtHeight } = require('./helpers');

/** Explore a custom scene from scratch using the real `planExplore` executor. */
function exploreScene(scene, maxScans = 12) {
  const sim = new E.WorldSim({ scene });
  const control = new E.ControlAuthority(sim, () => {});
  control.execute(E.planExplore(sim, maxScans), 'alice');
  assert.equal(runUntilSettled(control, sim, 1800), 'done', control.executor.failure ?? '');
  sim.world.refresh();
  return sim;
}

/** Kitchen scene with two objects placed on a declared floor surface in the open aisle. */
function kitchenWithFloorClutter() {
  const scene = E.kitchenScene();
  const floor = { id: 'floor', name: 'Kitchen floor', z: 0, area: { minX: 0.2, maxX: 4.8, minY: 0.2, maxY: 3.8 }, kind: 'floor' };
  scene.surfaces.push(floor);
  scene.objects.push(
    E.objectOn('floor-mug', 'mug', floor, 1.15, 2.25),
    E.objectOn('floor-bowl', 'bowl', floor, 3.65, 1.35),
  );
  assert.deepEqual(E.validateScene(scene), [], 'floor-clutter scene satisfies every scene rule');
  return scene;
}

test('planFetchObject moves one discovered dish onto the counter while leaving its siblings in the sink', () => {
  const sim = explored(12);
  const basin = surfaceAtHeight(sim, 0.72);
  const counter = surfaceAtHeight(sim, 0.90);
  const basinObjects = sim.world.objectsOn(basin.id);
  const plate = basinObjects.find((o) => o.guess === 'plate');
  assert.ok(plate && basinObjects.length >= 2, `expected at least 2 objects on basin, got ${basinObjects.length}`);

  const plan = E.planFetchObject(sim, plate.id, counter.id);
  assert.equal(plan.task, 'fetch-object');
  assert.ok(plan.steps.some((s) => s.kind === 'wrist.scan'), 'scans with the wrist camera');
  assert.ok(plan.steps.some((s) => s.kind === 'world.expect' && s.surfaceId === counter.id), 'verifies destination');
  assert.ok(plan.steps.some((s) => s.kind === 'world.expect' && s.surfaceId === basin.id), 'verifies source');
  assert.ok(plan.steps.every((s) => s.kind !== 'arm.grasp' || s.objectId === '*'), 'grasps name no hidden id');

  const v = E.validatePlan(sim, plan);
  assert.equal(v.ok, true, JSON.stringify(v.issues));
  assert.deepEqual(E.validatePlan(sim, plan), v, 'rehearsal is deterministic');

  const log = [];
  const control = new E.ControlAuthority(sim, (r) => log.push(r));
  control.execute(plan, 'alice');
  assert.equal(runUntilSettled(control, sim, 1800), 'done', control.executor.failure ?? '');
  assert.equal(log.filter((r) => r.outcome === 'refused' || r.outcome === 'failed').length, 0);

  const onCounter = ['plate-1', 'plate-2'].filter((id) => ['top:counter-right', 'rack'].includes(E.objectById(sim.scene, id).location.surfaceId));
  const stillInSink = ['plate-1', 'plate-2', 'mug-1'].filter((id) => E.objectById(sim.scene, id).location.surfaceId === 'sink');
  assert.equal(onCounter.length, 1, `exactly 1 plate moved to counter (moved: ${onCounter.join(', ')})`);
  assert.equal(stillInSink.length, 2, `2 sibling dishes stayed in the sink (remaining: ${stillInSink.join(', ')})`);
});

test('planTidyFloor lifts discovered floor objects at low lift height and places them onto an elevated surface', () => {
  const sim = exploreScene(kitchenWithFloorClutter(), 12);
  const floorItems = E.discoveredFloorObjects(sim);
  assert.ok(floorItems.length >= 2, `discovered floor items: ${JSON.stringify(floorItems.map((o) => [o.id, o.guess, o.supportZ]))}`);
  const counter = surfaceAtHeight(sim, 0.90);
  assert.ok(counter, 'elevated counter discovered');

  const plan = E.planTidyFloor(sim, counter.id);
  assert.equal(plan.task, 'tidy-floor');
  assert.ok(plan.steps.some((s) => s.kind === 'base.lift' && Math.abs(s.z - sim.baseLimits.liftMin) < 1e-6), 'uses low lift for floor pick');
  assert.ok(plan.steps.some((s) => s.kind === 'base.lift' && Math.abs(s.z - E.WORK_LIFT_Z) < 1e-6), 'raises lift clear before carrying to counter');
  assert.ok(plan.steps.every((s) => s.kind !== 'arm.grasp' || s.objectId === '*'), 'grasps name no hidden id');

  const v = E.validatePlan(sim, plan);
  assert.equal(v.ok, true, JSON.stringify(v.issues));
  assert.deepEqual(E.validatePlan(sim, plan), v, 'rehearsal is deterministic');

  const log = [];
  const control = new E.ControlAuthority(sim, (r) => log.push(r));
  control.execute(plan, 'alice');
  assert.equal(runUntilSettled(control, sim, 1800), 'done', control.executor.failure ?? '');
  assert.equal(log.filter((r) => r.outcome === 'refused' || r.outcome === 'failed').length, 0);

  for (const id of ['floor-mug', 'floor-bowl']) {
    const loc = E.objectById(sim.scene, id).location;
    assert.equal(loc.kind, 'surface', `${id} rests on a surface`);
    assert.notEqual(loc.surfaceId, 'floor', `${id} is off the floor (now on ${loc.surfaceId})`);
  }
  sim.world.refresh();
  assert.equal(E.discoveredFloorObjects(sim).length, 0, 'the discovered map shows the floor is clear');
});

test('planTidyFloor also rescues a dropped object whose location kind is floor', () => {
  const scene = E.kitchenScene();
  scene.objects.push({ id: 'dropped-mug', cls: 'mug', pose: { x: 1.15, y: 2.25, z: 0.05, yaw: 0 }, location: { kind: 'floor' } });
  const sim = exploreScene(scene, 12);
  const floorItems = E.discoveredFloorObjects(sim);
  assert.equal(floorItems.length, 1, `expected 1 dropped floor item, got ${floorItems.length}`);
  const counter = surfaceAtHeight(sim, 0.90);

  const plan = E.planTidyFloor(sim, counter.id);
  const v = E.validatePlan(sim, plan);
  assert.equal(v.ok, true, JSON.stringify(v.issues));
  assert.notEqual(v.finalLocations['dropped-mug'], 'floor', 'rehearsal confirms dropped mug leaves the floor');

  const control = new E.ControlAuthority(sim, () => {});
  control.execute(plan, 'alice');
  assert.equal(runUntilSettled(control, sim, 1800), 'done', control.executor.failure ?? '');
  assert.equal(E.objectById(sim.scene, 'dropped-mug').location.kind, 'surface');
});

test('planFetchObject can fetch one floor object while leaving another floor object untouched', () => {
  const sim = exploreScene(kitchenWithFloorClutter(), 12);
  const floorItems = E.discoveredFloorObjects(sim);
  assert.ok(floorItems.length >= 2);
  const counter = surfaceAtHeight(sim, 0.90);

  const plan = E.planFetchObject(sim, floorItems[0].id, counter.id);
  const v = E.validatePlan(sim, plan);
  assert.equal(v.ok, true, JSON.stringify(v.issues));

  const control = new E.ControlAuthority(sim, () => {});
  control.execute(plan, 'alice');
  assert.equal(runUntilSettled(control, sim, 1800), 'done', control.executor.failure ?? '');
  const onFloor = ['floor-mug', 'floor-bowl'].filter((id) => E.objectById(sim.scene, id).location.surfaceId === 'floor');
  assert.equal(onFloor.length, 1, `exactly 1 floor object remains on the floor (remaining: ${onFloor.join(', ')})`);
});

test('planFetchObject and planTidyFloor refuse invalid inputs cleanly without mutating the world', () => {
  const sim = explored(12);
  const basin = surfaceAtHeight(sim, 0.72);
  const counter = surfaceAtHeight(sim, 0.90);
  const floor = surfaceAtHeight(sim, 0.0);
  const plate = sim.world.objectsOn(basin.id)[0];
  assert.ok(floor && E.isFloorSurface(floor), 'floor surface discovered at z ≈ 0');

  assert.throws(() => E.planFetchObject(sim, 'obj-999', counter.id), /no discovered object/);
  assert.throws(() => E.planFetchObject(sim, plate.id, 'surf-999'), /no discovered surface/);
  assert.throws(() => E.planFetchObject(sim, plate.id, basin.id), /already on/);
  assert.throws(() => E.planTidyFloor(sim, 'surf-999'), /no discovered surface/);
  assert.throws(() => E.planTidyFloor(sim, floor.id), /cannot tidy the floor onto a floor surface/);
  assert.throws(() => E.planTidyFloor(sim, counter.id), /nothing discovered on the floor/);
});
