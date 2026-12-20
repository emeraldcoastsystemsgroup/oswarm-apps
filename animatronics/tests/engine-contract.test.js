/**
 *
 * Dependency-free: plain node against routes/engine. Run: node --test "tests/*-*.test.js"
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const E = require(path.join(__dirname, '..', 'routes', 'engine', 'index.js'));

const ch = (over = {}) => ({ id: 'eye-pan', channel: 0, model: 'sg90', minDeg: -30, maxDeg: 30, minUs: 500, maxUs: 2400, usPerDeg: 10.56, ...over });
const rig = (over = {}) => E.validateRig({ channels: [ch(), ch({ id: 'eye-tilt', channel: 1, minDeg: -25, maxDeg: 25 })], mechanisms: [{ id: 'eyes', kind: 'eye-gimbal', axes: { pan: 'eye-pan', tilt: 'eye-tilt' } }], ...over });
const refused = (fn, field) => { try { fn(); } catch (e) { assert.equal(e.name, 'ContractError', e.message); assert.equal(e.field, field, e.message); return e; } assert.fail(`expected a refusal on ${field}`); };

test('a channel takes defaults and the pulse maths follow the calibration', () => {
  const c = E.validateChannel({ id: 'a', channel: 3, model: 'sg90' });
  assert.equal(c.centerUs, 1500); assert.equal(c.usPerDeg, 10); assert.equal(c.reversed, false); assert.equal(c.neutralDeg, 0);
  assert.deepEqual([c.minDeg, c.maxDeg, c.minUs, c.maxUs, c.maxDegPerS], [-45, 45, 500, 2500, 400]);
  assert.equal(E.pulseFor(c, 0), 1500); assert.equal(E.pulseFor(c, 10), 1600); assert.equal(E.pulseFor(c, -45), 1050);
  const r = E.validateChannel({ id: 'a', channel: 3, model: 'sg90', reversed: true, neutralDeg: 5, centerUs: 1450 });
  assert.equal(E.pulseFor(r, 5), 1450); assert.equal(E.pulseFor(r, 15), 1350);
});

test('a rig validates, exposes its axes and the published contract carries its version', () => {
  const r = rig();
  assert.deepEqual([...E.axisMap(r).keys()], ['eyes.pan', 'eyes.tilt']);
  assert.deepEqual(r.supply, { source: 'bench', volts: 6, amps: 3 });
  assert.deepEqual(r.controller, { board: 'pca9685', transport: 'web-serial', baud: 115200 });
  assert.equal(E.validateSupply({ source: 'usb' }).amps, 0.5);
  assert.equal(E.describeRigContract().version, E.CONTRACT_VERSION);
  assert.equal(E.FRAME_HZ, 50);
});

test('every rig refusal names its field', () => {
  refused(() => rig({ channels: [ch(), ch({ channel: 1 })] }), 'rig.channels[1].id');
  refused(() => rig({ channels: [ch(), ch({ id: 'b' })] }), 'rig.channels[1].channel');
  refused(() => rig({ channels: [ch({ channel: 16 })] }), 'rig.channels[0].channel');
  refused(() => E.validateChannel(ch({ minDeg: -120, maxDeg: 120 })), 'channel.minDeg');
  refused(() => E.validateChannel(ch({ neutralDeg: 40 })), 'channel.neutralDeg');
  refused(() => E.validateChannel(ch({ speed: 3 })), 'channel.speed');
  refused(() => E.validateChannel(ch({ minUs: 2400, maxUs: 500 })), 'channel.minUs');
  refused(() => E.validateChannel(ch({ reversed: 'yes' })), 'channel.reversed');
  refused(() => rig({ mechanisms: [{ id: 'eyes', kind: 'eye-gimbal', axes: { pan: 'eye-pan', roll: 'eye-tilt' } }] }), 'rig.mechanisms[0].axes.roll');
  refused(() => rig({ mechanisms: [{ id: 'eyes', kind: 'eye-gimbal', axes: { pan: 'eye-pan' } }] }), 'rig.mechanisms[0].axes.tilt');
  refused(() => rig({ mechanisms: [{ id: 'eyes', kind: 'eye-gimbal', axes: { pan: 'eye-pan', tilt: 'nope' } }] }), 'rig.mechanisms[0].axes.tilt');
  refused(() => rig({ mechanisms: [{ id: 'eyes', kind: 'eye-gimbal', axes: { pan: 'eye-pan', tilt: 'eye-tilt' } }, { id: 'lids', kind: 'eyelids', axes: { upper: 'eye-pan' } }] }), 'rig.mechanisms[1].axes');
  refused(() => rig({ mechanisms: [{ id: 'x', kind: 'blender', axes: {} }] }), 'rig.mechanisms[0].kind');
  refused(() => rig({ controller: { board: 'pca9685', transport: 'carrier-pigeon' } }), 'controller.transport');
  refused(() => rig({ supply: { volts: 5, amps: 3, source: 'sun' } }), 'supply.source');
  refused(() => rig({ extra: 1 }), 'rig.extra');
  const arm = rig({ mechanisms: [{ id: 'arm', kind: 'arm', axes: { shoulder: 'eye-pan', elbow: 'eye-tilt' } }] });
  assert.deepEqual([...E.axisMap(arm).keys()], ['arm.shoulder', 'arm.elbow']);
});

test('poses and scenarios validate against the rig and refuse what is not there', () => {
  const r = rig();
  const poses = E.validatePoses({ LOOK_LEFT: { 'eyes.pan': -25 }, NEUTRAL: { 'eyes.pan': 0, 'eyes.tilt': 0 } }, r);
  assert.equal(poses.LOOK_LEFT['eyes.pan'], -25);
  refused(() => E.validatePoses({ LOOK_LEFT: { 'eyes.pan': -31 } }, r), 'poses.LOOK_LEFT.eyes.pan');
  refused(() => E.validatePoses({ LOOK_LEFT: { 'jaw.open': 1 } }, r), 'poses.LOOK_LEFT.jaw.open');
  refused(() => E.validatePoses({ lookLeft: { 'eyes.pan': 1 } }, r), 'poses.lookLeft');
  refused(() => E.validatePoses({ EMPTY: {} }, r), 'poses.EMPTY');
  const scenarios = E.validateScenarios({ GLANCE: { steps: [{ kind: 'move', pose: 'LOOK_LEFT', ms: 200 }, { kind: 'hold', ms: 100 }, { kind: 'move', pose: 'NEUTRAL', ms: 300, ease: 'out' }] }, TWICE: { steps: [{ kind: 'repeat', times: 2, steps: [{ kind: 'run', scenario: 'GLANCE' }] }] } }, r, poses);
  assert.equal(scenarios.GLANCE.steps[0].ease, 'in-out');
  refused(() => E.validateScenarios({ A: { steps: [{ kind: 'move', pose: 'NOPE', ms: 1 }] } }, r, poses), 'scenarios.A.steps[0].pose');
  refused(() => E.validateScenarios({ A: { steps: [{ kind: 'move', ms: 1 }] } }, r, poses), 'scenarios.A.steps[0]');
  refused(() => E.validateScenarios({ A: { steps: [{ kind: 'move', pose: 'NEUTRAL', ms: 1, ease: 'bounce' }] } }, r, poses), 'scenarios.A.steps[0].ease');
  refused(() => E.validateScenarios({ A: { steps: [{ kind: 'jump', ms: 1 }] } }, r, poses), 'scenarios.A.steps[0].kind');
  refused(() => E.validateScenarios({ A: { steps: [{ kind: 'run', scenario: 'B' }] } }, r, poses), 'scenarios.A.steps[0].scenario');
  refused(() => E.validateScenarios({ A: { steps: [{ kind: 'run', scenario: 'B' }] }, B: { steps: [{ kind: 'run', scenario: 'A' }] } }, r, poses), 'scenarios.A');
  refused(() => E.validateScenarios({ A: { steps: [{ kind: 'repeat', times: 101, steps: [{ kind: 'hold', ms: 1 }] }] } }, r, poses), 'scenarios.A.steps[0].times');
  refused(() => E.validateScenarios({ A: { steps: [{ kind: 'hold', ms: 200000 }] } }, r, poses), 'scenarios.A.steps[0].ms');
  let deep = { kind: 'hold', ms: 1 };
  for (let i = 0; i < 9; i += 1) deep = { kind: 'together', steps: [deep] };
  const e = refused(() => E.validateScenarios({ A: { steps: [deep] } }, r, poses), 'scenarios.A.steps[0]' + '.steps[0]'.repeat(8));
  assert.match(e.message, /deeper than 8/);
  assert.deepEqual(E.describeBehaviourContract().easings, ['linear', 'in', 'out', 'in-out', 'snap']);
  assert.match(E.describeBehaviourContract().steps.talk, /envelopeHz/);
});

test('talk scenario step validates against a jaw rig and refuses invalid envelopes or missing jaw', () => {
  const noJaw = rig();
  const withJaw = E.validateRig({
    channels: [ch(), ch({ id: 'eye-tilt', channel: 1, minDeg: -25, maxDeg: 25 }), ch({ id: 'jaw', channel: 2, minDeg: 0, maxDeg: 35, neutralDeg: 0 })],
    mechanisms: [{ id: 'eyes', kind: 'eye-gimbal', axes: { pan: 'eye-pan', tilt: 'eye-tilt' } }, { id: 'jaw', kind: 'jaw', axes: { open: 'jaw' } }],
  });
  assert.equal(E.jawAxisOf(noJaw), null);
  assert.equal(E.jawAxisOf(withJaw), 'jaw.open');
  const ok = E.validateScenario({ steps: [{ kind: 'talk', envelopeHz: 10, envelope: [0, 0.5, 1, 0] }] }, withJaw, { poses: {}, scenarios: {} });
  assert.deepEqual(ok.steps[0], { kind: 'talk', envelopeHz: 10, envelope: [0, 0.5, 1, 0] });
  const explicit = E.validateScenario({ steps: [{ kind: 'talk', envelopeHz: 10, envelope: [0, 0.5, 0], axis: 'eyes.pan' }] }, noJaw, { poses: {}, scenarios: {} });
  assert.equal(explicit.steps[0].axis, 'eyes.pan');
  refused(() => E.validateScenario({ steps: [{ kind: 'talk', envelopeHz: 10, envelope: [0, 1] }] }, noJaw, { poses: {}, scenarios: {} }), 'scenario.steps[0].axis');
  refused(() => E.validateScenario({ steps: [{ kind: 'talk', envelopeHz: 0, envelope: [0, 1] }] }, withJaw, { poses: {}, scenarios: {} }), 'scenario.steps[0].envelopeHz');
  refused(() => E.validateScenario({ steps: [{ kind: 'talk', envelopeHz: 60, envelope: [0, 1] }] }, withJaw, { poses: {}, scenarios: {} }), 'scenario.steps[0].envelopeHz');
  refused(() => E.validateScenario({ steps: [{ kind: 'talk', envelopeHz: 10, envelope: [] }] }, withJaw, { poses: {}, scenarios: {} }), 'scenario.steps[0].envelope');
  refused(() => E.validateScenario({ steps: [{ kind: 'talk', envelopeHz: 10, envelope: [0, 1.2] }] }, withJaw, { poses: {}, scenarios: {} }), 'scenario.steps[0].envelope[1]');
  refused(() => E.validateScenario({ steps: [{ kind: 'talk', envelopeHz: 10, envelope: [-0.1, 0] }] }, withJaw, { poses: {}, scenarios: {} }), 'scenario.steps[0].envelope[0]');
  refused(() => E.validateScenario({ steps: [{ kind: 'talk', envelopeHz: 10, envelope: [0], axis: 'nope.open' }] }, withJaw, { poses: {}, scenarios: {} }), 'scenario.steps[0].axis');
  refused(() => E.validateScenario({ steps: [{ kind: 'talk', envelopeHz: 10, envelope: [0], extra: 1 }] }, withJaw, { poses: {}, scenarios: {} }), 'scenario.steps[0].extra');
});

test('channel load dynamics validate cleanly, refuse invalid fields, and name Circuit Lab servo companion', () => {
  const loaded = E.validateChannel(ch({ load: { gravityKgCm: 2.4, inertiaKgCm2: 18 } }));
  assert.deepEqual(loaded.load, { inertiaKgCm2: 18, gravityKgCm: 2.4, gravityPeakDeg: 0, deadbandDeg: 0.5 });
  const custom = E.validateChannel(ch({ load: { gravityKgCm: 1.2, inertiaKgCm2: 5, gravityPeakDeg: 15, deadbandDeg: 1 } }));
  assert.deepEqual(custom.load, { inertiaKgCm2: 5, gravityKgCm: 1.2, gravityPeakDeg: 15, deadbandDeg: 1 });
  assert.equal(E.validateChannel(ch()).load, undefined);
  refused(() => E.validateChannel(ch({ load: { gravityKgCm: -1 } })), 'channel.load.gravityKgCm');
  refused(() => E.validateChannel(ch({ load: { inertiaKgCm2: 9999 } })), 'channel.load.inertiaKgCm2');
  refused(() => E.validateChannel(ch({ load: { deadbandDeg: 8 } })), 'channel.load.deadbandDeg');
  refused(() => E.validateChannel(ch({ load: { extra: 1 } })), 'channel.load.extra');
  assert.equal(E.describeRigContract().electricalCompanion.package, 'circuit-lab');
  assert.equal(E.describeRigContract().electricalCompanion.part, 'servo');
});

test('dataExports.servos-catalog matches catalog/servos.json and fits within 16 KiB', () => {
  const fs = require('node:fs');
  const yaml = fs.readFileSync(path.join(__dirname, '..', 'oshal-app.yaml'), 'utf8');
  const m = /^dataExports:\r?\n  servos-catalog:\r?\n    consumers: \[circuit-lab\]\r?\n    value: (\{[^\r\n]*\})$/m.exec(yaml);
  assert.ok(m, 'oshal-app.yaml must declare dataExports.servos-catalog for consumers: [circuit-lab]');
  assert.ok(Buffer.byteLength(m[1], 'utf8') <= 16 * 1024, 'servos-catalog export fits under 16 KiB kernel cap');
  const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'catalog', 'servos.json'), 'utf8'));
  assert.deepEqual(JSON.parse(m[1]), { servos: catalog.servos });
});
