'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { E, explored, runUntilSettled, surfaceAtHeight } = require('./helpers');

test('B12: wheel odometry drifts true rover pose deterministically on drive; odometry: null disables drift', () => {
  const sim = explored();
  assert.equal(sim.roverLocalizationError().positionM, 0, 'starts exact at basePark');
  const start = sim.basePose();
  sim.driveTo({ x: start.x + 1.4, y: start.y, yaw: Math.PI / 2 });
  sim.advance(12000);
  const drift = sim.roverLocalizationError();
  assert.ok(drift.positionM > 0.015 && drift.positionM < 0.15, `expected measurable wheel slip drift (got ${(drift.positionM * 100).toFixed(2)} cm)`);
  assert.ok(drift.yawRad > 0.01, `expected measurable heading/turn drift (got ${(drift.yawRad * 180 / Math.PI).toFixed(2)}°)`);
  assert.ok(Math.abs(sim.unit.base.x - (start.x + 1.4)) < 0.025, 'controller believes it arrived at the goal');

  // Exact-kinematics opt-out preserves zero drift
  const exact = new E.WorldSim({ baseLimits: { ...E.DEFAULT_BASE_LIMITS, odometry: null } });
  exact.scanRover();
  const s0 = exact.basePose();
  exact.driveTo({ x: s0.x + 0.8, y: s0.y, yaw: 0.5 });
  exact.advance(10000);
  assert.ok(exact.roverLocalizationError().positionM < 1e-9, 'odometry: null keeps belief and truth identical');
});

test('B12: base LiDAR sweep registers scan-to-map and pulls drifted or injected rover error under 1.5 cm', () => {
  const sim = explored();
  const start = sim.basePose();
  sim.driveTo({ x: start.x + 1.3, y: start.y, yaw: 0.4 });
  sim.advance(12000);
  const before = sim.roverLocalizationError();
  assert.ok(before.positionM > 0.015, 'drifted before scan');
  sim.scanRover();
  const after = sim.roverLocalizationError();
  assert.equal(sim.roverLocalization.status, 'tracking');
  assert.ok(sim.roverLocalization.registrations >= 1);
  assert.ok(sim.roverLocalization.matched >= 80, `matched ${sim.roverLocalization.matched} anchors`);
  assert.ok(after.positionM < 0.015, `registration pulled belief onto map (residual ${(after.positionM * 100).toFixed(2)} cm)`);
  assert.ok(after.yawRad < 0.01, `heading recovered (residual ${(after.yawRad * 180 / Math.PI).toFixed(2)}°)`);

  // Inject an additional 9 cm / 3° pose error and verify one sweep recovers it
  sim.unit.base = { ...sim.unit.base, x: sim.unit.base.x + 0.06, y: sim.unit.base.y - 0.06, yaw: sim.unit.base.yaw + 0.05 };
  assert.ok(sim.roverLocalizationError().positionM > 0.08);
  sim.scanRover();
  assert.equal(sim.roverLocalization.status, 'tracking');
  assert.ok(sim.roverLocalizationError().positionM < 0.015, `recovered injected error to ${(sim.roverLocalizationError().positionM * 100).toFixed(2)} cm`);
});

test('B12: a lost rover refuses both driveTo and jog and does not corrupt the map with an unplaced sweep', () => {
  const sim = explored();
  sim.driveTo({ x: 2.0, y: 1.0, yaw: 0 });
  sim.advance(10000);
  sim.scanRover();
  assert.equal(sim.roverLocalization.status, 'tracking');

  // Inject an error well outside normal 15 cm capture range
  const mapVerBefore = sim.world.map.version;
  sim.unit.base = { ...sim.unit.base, x: sim.unit.base.x + 0.55, y: sim.unit.base.y + 0.45, yaw: sim.unit.base.yaw + 0.9 };
  sim.scanRover();
  assert.equal(sim.roverLocalization.status, 'lost', 'non-converging sweep declares rover lost');
  assert.equal(sim.world.map.version, mapVerBefore, 'unplaced sweep from a lost rover is NOT integrated into the map');
  assert.throws(() => sim.driveTo({ x: 2.1, y: 1.0, yaw: 0 }), /rover localisation lost/, 'lost rover refuses driveTo');
  assert.throws(() => sim.jog(0.2, 0, 0.5), /rover localisation lost/, 'lost rover refuses manual jog');

  const snap = sim.snapshot();
  assert.equal(snap.unit.localization.status, 'lost');
  assert.ok(snap.unit.localization.errorM > 0.5);
  assert.equal(snap.unit.truth.simOnly, true);
});

test('B12: manual rover recover runs wide planar relocalisation and restores driving', () => {
  const sim = explored();
  const log = [];
  const control = new E.ControlAuthority(sim, (r) => log.push(r));
  sim.driveTo({ x: 2.0, y: 1.0, yaw: 0 });
  sim.advance(10000);
  sim.scanRover();

  // Push belief 28 cm off (outside normal 15 cm capture, inside 60 cm relocalize window)
  sim.unit.base = { ...sim.unit.base, x: sim.unit.base.x + 0.22, y: sim.unit.base.y + 0.16, yaw: sim.unit.base.yaw + 0.18 };
  sim.scanRover();
  assert.equal(sim.roverLocalization.status, 'lost');

  control.take('alice');
  assert.throws(() => control.manual({ nodeId: E.UNIT_NODE_ID, command: 'jog', params: { v: 0.2, w: 0, seconds: 0.5 } }, 'alice'), /rover localisation lost/);
  const rec = control.manual({ nodeId: E.UNIT_NODE_ID, command: 'recover' }, 'alice');
  assert.equal(rec.ok, true);
  assert.equal(rec.status, 'tracking', 'wide relocalisation restored tracking');
  assert.ok(sim.roverLocalizationError().positionM < 0.02, `relocalised error ${(sim.roverLocalizationError().positionM * 100).toFixed(2)} cm`);
  const jogOk = control.manual({ nodeId: E.UNIT_NODE_ID, command: 'jog', params: { v: 0.1, w: 0, seconds: 0.5 } }, 'alice');
  assert.equal(jogOk.ok, true, 'recovered rover may drive again');
});

test('B12: full clear-surface loop lands every plate with BOTH drone and rover estimating pose', () => {
  const sim = explored(12);
  assert.ok(sim.droneLimits.odometry, 'drone odometry active');
  assert.ok(sim.baseLimits.odometry, 'rover odometry active');
  assert.ok(sim.localization.registrations > 0, 'drone registered during exploration');

  const basin = surfaceAtHeight(sim, 0.72);
  const counter = sim.world.surfaces.find((s) => Math.abs(s.z - 0.9) < 0.03 && s.id !== basin.id);
  assert.ok(basin && counter, 'discovered sink basin and destination counter');
  const plan = E.planClearSurface(sim, basin.id, counter.id);
  const v = E.validatePlan(sim, plan);
  assert.equal(v.ok, true, `rehearsal failed: ${v.issues.join('; ')}`);

  const log = [];
  const control = new E.ControlAuthority(sim, (r) => log.push(r));
  control.execute(plan, 'alice');
  runUntilSettled(control, sim);
  assert.equal(control.executor.state, 'done', control.executor.failure ?? '');
  assert.ok(sim.roverLocalization.registrations >= 4, `rover registered ${sim.roverLocalization.registrations} times during clear-surface`);
  assert.ok(log.some((r) => r.command === 'rover.register' && r.outcome === 'completed'), 'executor logged rover.register sweeps');
  assert.equal(sim.roverLocalization.status, 'tracking');
  assert.ok(sim.roverLocalizationError().positionM < 0.02, `final rover pose error ${(sim.roverLocalizationError().positionM * 100).toFixed(2)} cm`);
  for (const plate of sim.scene.objects.filter((o) => o.cls === 'plate')) {
    assert.equal(plate.location.kind, 'surface', `${plate.id} ended on a surface, not the floor`);
    assert.notEqual(plate.location.surfaceId, 'sink', `${plate.id} moved out of the sink`);
  }
});
