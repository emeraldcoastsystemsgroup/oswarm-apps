'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { E, explored, runUntilSettled, surfaceAtHeight } = require('./helpers');

function poseMatrix(roll, pitch, yaw) {
  return E.fromPose({ x: 1, y: 0, z: 0.9, roll, pitch, yaw });
}

test('B2: classifyApproach distinguishes top-down, level, oblique, and upward tool axes', () => {
  assert.equal(E.classifyApproach([0, 0, -1]), 'top-down');
  assert.equal(E.classifyApproach([0.3, 0.2, -0.93]), 'top-down');
  assert.equal(E.classifyApproach([1, 0, 0]), 'level');
  assert.equal(E.classifyApproach([0.96, 0, -0.25]), 'level');
  assert.equal(E.classifyApproach([0.75, 0, -0.66]), 'oblique');
  assert.equal(E.classifyApproach([0.5, 0, 0.5]), 'upward');
});

test('B2: evaluateGraspGeometry validates jaw stroke and approach against discovered extents', () => {
  const base = { x: 0, y: 0, yaw: 0 };
  const Tdown = E.fromPose(E.toolDown(1, 0, 0.9, 0));
  // toolLevel(x, y, z, yaw) points tool Z along (-sin yaw, cos yaw); yaw = -pi/2 points along +x (toward target from base).
  const TlevelForward = E.fromPose(E.toolLevel(1, 0, 0.9, -Math.PI / 2));
  const TlevelBack = E.fromPose(E.toolLevel(1, 0, 0.9, Math.PI / 2));
  // roll = -2.15 rad gives tool Z z-component cos(-2.15) = -0.55 (oblique); roll = 0.3 gives +0.96 (upward).
  const Toblique = poseMatrix(-2.15, 0, -Math.PI / 2);
  const Tupward = poseMatrix(0.3, 0, -Math.PI / 2);

  // Plate (24 cm wide, 2.5 cm rim): top-down rim grasp OK, level side grasp refused (> 85 mm stroke)
  const plate = { size: { l: 0.24, w: 0.24, h: 0.025 }, guess: 'plate' };
  const plateDown = E.evaluateGraspGeometry(Tdown, base, plate, plate.size, 'plate', 0.085);
  assert.equal(plateDown.ok, true);
  assert.equal(plateDown.approach, 'top-down');
  assert.ok(plateDown.jawWidthM <= 0.085);

  const plateSide = E.evaluateGraspGeometry(TlevelForward, base, plate, plate.size, 'plate', 0.085);
  assert.equal(plateSide.ok, false);
  assert.equal(plateSide.approach, 'level');
  assert.match(plateSide.reason, /exceeds gripper stroke 85 mm/);

  // Carton (7 cm wide): valid both top-down and level forward, refused level backward
  const carton = { size: { l: 0.07, w: 0.07, h: 0.22 }, guess: 'carton' };
  assert.equal(E.evaluateGraspGeometry(Tdown, base, carton, carton.size, 'carton', 0.085).ok, true);
  assert.equal(E.evaluateGraspGeometry(TlevelForward, base, carton, carton.size, 'carton', 0.085).ok, true);
  const cartonBack = E.evaluateGraspGeometry(TlevelBack, base, carton, carton.size, 'carton', 0.085);
  assert.equal(cartonBack.ok, false);
  assert.match(cartonBack.reason, /points away from the object/);

  // Oversized unknown block (22 x 22 x 18 cm): refused from both top-down and level
  const bigBox = { size: { l: 0.22, w: 0.22, h: 0.18 }, guess: 'unknown' };
  const bigTop = E.evaluateGraspGeometry(Tdown, base, bigBox, bigBox.size, 'unknown', 0.085);
  assert.equal(bigTop.ok, false);
  assert.match(bigTop.reason, /exceeds gripper stroke 85 mm/);
  const bigLevel = E.evaluateGraspGeometry(TlevelForward, base, bigBox, bigBox.size, 'unknown', 0.085);
  assert.equal(bigLevel.ok, false);
  assert.match(bigLevel.reason, /exceeds gripper stroke 85 mm/);

  // Oblique and upward approaches refused explicitly
  const ob = E.evaluateGraspGeometry(Toblique, base, carton, carton.size, 'carton', 0.085);
  assert.equal(ob.ok, false);
  assert.equal(ob.approach, 'oblique');
  assert.match(ob.reason, /oblique grasp approach/);

  const up = E.evaluateGraspGeometry(Tupward, base, carton, carton.size, 'carton', 0.085);
  assert.equal(up.ok, false);
  assert.equal(up.approach, 'upward');
  assert.match(up.reason, /points upward/);
});

test('B2: WorldSim.grasp refuses side-level and oblique grasps on a wide plate and accepts top-down', () => {
  const sim = explored(12);
  const basin = surfaceAtHeight(sim, 0.72);
  assert.ok(basin, 'sink basin discovered');
  const plate = sim.scene.objects.find((o) => o.cls === 'plate');
  assert.ok(plate, 'plate exists in scene');

  // Drive rover to a standoff facing the sink and lift the mast so the arm reaches the plate.
  const stand = E.findStandoff(sim, { x: plate.pose.x, y: plate.pose.y }, sim.basePose());
  assert.ok(stand, 'standoff near plate');
  sim.driveTo(stand);
  for (let i = 0; i < 600 && !sim.isSettled(); i += 1) sim.advance(100);
  sim.setLift(E.WORK_LIFT_Z);
  for (let i = 0; i < 400 && !sim.isSettled(); i += 1) sim.advance(100);

  // Approach the plate with a LEVEL side tool orientation pointing from base toward plate — 24 cm plate exceeds 85 mm stroke.
  const p = [plate.pose.x, plate.pose.y, plate.pose.z];
  const facingYaw = Math.atan2(p[1] - sim.basePose().y, p[0] - sim.basePose().x);
  sim.moveArmToWorldPose(E.toolLevel(p[0], p[1], p[2], facingYaw - Math.PI / 2), 0, 0.16);
  for (let i = 0; i < 400 && !sim.isSettled(); i += 1) sim.advance(100);

  const badCheck = sim.graspCheck();
  assert.equal(badCheck.ok, false);
  assert.equal(badCheck.approach, 'level');
  assert.match(badCheck.reason, /exceeds gripper stroke 85 mm/);
  assert.throws(() => sim.grasp(), /level grasp span .* exceeds gripper stroke 85 mm/);
  assert.equal(sim.unit.gripper.holding, null, 'refused grasp must leave gripper empty');

  // Tilt obliquely (~-50 deg) at the same plate -> refused on oblique approach.
  sim.moveArmToWorldPose({ x: p[0], y: p[1], z: p[2], roll: -2.15, pitch: 0, yaw: facingYaw - Math.PI / 2 }, 0, 0.16);
  for (let i = 0; i < 400 && !sim.isSettled(); i += 1) sim.advance(100);
  assert.equal(sim.graspCheck().approach, 'oblique');
  assert.throws(() => sim.grasp(), /oblique grasp approach/);

  // Re-orient tool vertically (top-down) at the same plate -> graspCheck ok and grasp succeeds.
  sim.moveArmToWorldPose(E.toolDown(p[0], p[1], p[2], facingYaw), 0, 0.16);
  for (let i = 0; i < 400 && !sim.isSettled(); i += 1) sim.advance(100);

  const goodCheck = sim.graspCheck();
  assert.equal(goodCheck.ok, true);
  assert.equal(goodCheck.approach, 'top-down');
  assert.ok(goodCheck.jawWidthM <= 0.085);

  const held = sim.grasp();
  assert.equal(held, plate.id);
  assert.ok(sim.unit.gripper.width <= 0.085, 'closed jaw width respects 85 mm stroke');
});

test('B2: planners check discovered extent against 85 mm stroke before drafting picks', () => {
  const sim = explored(12);
  const basin = surfaceAtHeight(sim, 0.72);
  const counter = sim.world.surfaces.find((s) => s.id !== basin.id && s.z > 0.75);
  assert.ok(basin && counter);
  basin.closeLookDone = true;

  // Inject a discovered oversized object (24 x 24 x 20 cm unknown crate) resting on the sink.
  const [cx, cy] = basin.centroid;
  const giant = {
    id: 'obj-giant',
    centroid: [cx, cy, basin.z + 0.1],
    min: [cx - 0.12, cy - 0.12, basin.z],
    max: [cx + 0.12, cy + 0.12, basin.z + 0.2],
    size: { l: 0.24, w: 0.24, h: 0.2 },
    surfaceId: basin.id,
    supportZ: basin.z,
    guess: 'unknown',
    voxels: 40,
    firstSeenScan: 1,
    lastSeenScan: 1,
    label: null,
  };
  sim.world.objects.push(giant);

  // planFetchObject refuses the oversized object cleanly with stroke reason.
  assert.throws(
    () => E.planFetchObject(sim, 'obj-giant', counter.id),
    /exceeds gripper stroke 85 mm/,
  );

  // planClearSurface skips obj-giant with stroke refusal while planning the graspable plates.
  const plan = E.planClearSurface(sim, basin.id, counter.id);
  const summaryText = plan.summary.join(' ');
  assert.match(summaryText, /obj-giant/, `expected obj-giant in summary: ${summaryText}`);
  assert.match(summaryText, /exceeds gripper stroke 85 mm/, `expected stroke refusal in summary: ${summaryText}`);
  assert.ok(plan.steps.some((s) => s.kind === 'arm.grasp'), 'graspable dishes on the same surface are still planned');
  const rehearsal = E.validatePlan(sim, plan);
  assert.equal(rehearsal.ok, true, `rehearsal should pass after skipping ungraspable item: ${rehearsal.failure?.reason}`);

  // Confirm the remaining graspable plates execute to completion under B2 checks.
  const auth = new E.ControlAuthority(sim, () => {});
  auth.execute(plan, 'operator');
  assert.equal(runUntilSettled(auth, sim), 'done');
});
