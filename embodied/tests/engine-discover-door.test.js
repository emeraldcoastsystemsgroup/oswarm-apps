'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { E, explored, runUntilSettled } = require('./helpers');

test('B9: discoverDoors infers a door and its hinge line on the opposite edge from a handle protrusion purely from VoxelMap', () => {
  const map = new E.VoxelMap({ minX: 0, maxX: 4, minY: 0, maxY: 4, minZ: 0, maxZ: 2.2 }, 0.05);
  // Carve interior free space first
  map.clearBox([0.2, 0.2, 0.05], [3.8, 3.8, 2.0], 0);
  // Build a vertical panel at x = 2.0..2.05, y = 1.0..1.80 (width 0.80 m, height 1.75 m) facing +x (outward normal [+1, 0])
  map.markPanel([2.0, 1.0], [0, 1], [1, 0], 0.80, 0.05, 1.75, E.OCCUPIED);
  // Place a handle-sized protrusion near the LOW-y edge (y = 1.05..1.10, x = 2.05..2.10, z = 0.95..1.20)
  for (let z = 0.96; z <= 1.20; z += 0.05) {
    const idx = map.index(...map.toCell([2.075, 1.075, z]));
    map.cells[idx] = E.OCCUPIED;
  }

  const doors = E.discoverDoors(map);
  assert.equal(doors.length, 1, `expected 1 synthetic door, got ${doors.length}`);
  const d = doors[0];
  assert.deepEqual(d.outwardNormal, [1, 0]);
  assert.ok(Math.abs(d.width - 0.80) <= 0.10, `expected width ~0.80 m, got ${d.width}`);
  // Handle is near y=1.08, so estimated hinge must sit on the opposite edge near y=1.80!
  assert.ok(Math.abs(d.hinge.y - 1.80) <= 0.10, `expected hinge y ~1.80, got ${d.hinge.y}`);
  assert.ok(Math.abs(d.hinge.x - 2.00) <= 0.10, `expected hinge x ~2.00, got ${d.hinge.x}`);
  assert.equal(d.swing, 1, 'facing +x with closedHeading -pi/2 opens CCW (+1)');

  // A bare vertical panel without a handle protrusion must NOT be classified as a door.
  const bare = new E.VoxelMap({ minX: 0, maxX: 4, minY: 0, maxY: 4, minZ: 0, maxZ: 2.2 }, 0.05);
  bare.clearBox([0.2, 0.2, 0.05], [3.8, 3.8, 2.0], 0);
  bare.markPanel([2.0, 1.0], [0, 1], [1, 0], 0.80, 0.05, 1.75, E.OCCUPIED);
  assert.equal(E.discoverDoors(bare).length, 0, 'plain panel without handle must produce 0 doors');
});

test('B9: exploring the kitchen discovers door-1 with accurate hinge and studio discovers 0 doors', () => {
  const kitchen = explored(12);
  assert.equal(kitchen.world.doors.length, 1, `expected 1 discovered door in kitchen, got ${JSON.stringify(kitchen.world.doors)}`);
  const d = kitchen.world.doors[0];
  assert.equal(d.id, 'door-1');
  assert.ok(Math.hypot(d.hinge.x - 3.7, d.hinge.y - 3.2) <= 0.12, `hinge (${d.hinge.x}, ${d.hinge.y}) close to (3.7, 3.2)`);
  assert.ok(Math.abs(d.width - 0.75) <= 0.10, `width ${d.width} close to 0.75`);
  assert.equal(d.swing, -1);
  assert.ok(Math.abs(d.handlePoint[0] - 4.4) <= 0.12, `handle x ${d.handlePoint[0]} near 4.4`);
  assert.ok(d.handleZ >= 0.9 && d.handleZ <= 1.35, `handle z ${d.handleZ} at mid-height`);

  // Studio scenario has no appliance doors -> 0 false-positive doors discovered.
  const studio = new E.WorldSim({ scenario: 'studio' });
  const ctl = new E.ControlAuthority(studio, () => {});
  ctl.execute(E.planExplore(studio, 10, { droneFirst: true }), 'explorer');
  assert.equal(runUntilSettled(ctl, studio, 900), 'done');
  assert.equal(studio.world.doors.length, 0, `expected 0 doors in studio, got ${JSON.stringify(studio.world.doors)}`);
});

test('B9: planFetchFromAppliance accepts discovered door id door-1 (and discovered destination surface), rehearses, and executes live', () => {
  const sim = explored(12);
  const door = sim.world.door('door-1');
  assert.ok(door, 'door-1 discovered');
  door.label = 'Fridge door';

  // Undiscovered door id refuses cleanly
  assert.throws(() => E.planFetchFromAppliance(sim, 'door-9', 'milk-1', 'island'), /has not been discovered yet/);

  // Draft using discovered door id 'door-1' + 'auto' object + discovered island surface id
  const islandSurf = sim.world.surfaces.find((s) => Math.abs(s.z - 0.9) <= 0.05 && s.centroid[1] < 2.6);
  assert.ok(islandSurf, 'island surface discovered');

  const plan = E.planFetchFromAppliance(sim, 'door-1', 'auto', islandSurf.id);
  assert.match(plan.title, /Fridge door/);
  assert.match(plan.summary.join(' '), /discovered door Fridge door \(estimated hinge/);

  const rehearsal = E.validatePlan(sim, plan);
  assert.equal(rehearsal.ok, true, `rehearsal from door-1 failed: ${rehearsal.failure?.reason}`);

  const auth = new E.ControlAuthority(sim, () => {});
  auth.execute(plan, 'operator');
  assert.equal(runUntilSettled(auth, sim), 'done');
  const milk = sim.scene.objects.find((o) => o.id === 'milk-1');
  assert.equal(milk.location.surfaceId, 'island-top');
  assert.equal(sim.scene.appliances[0].open, false, 'door closed after fetch');
});
