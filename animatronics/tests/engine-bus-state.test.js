/**
 *
 * Dependency-free: plain node against routes/engine. Run: node --test "tests/*-*.test.js"
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const E = require(path.join(__dirname, '..', 'routes', 'engine', 'index.js'));

const busRig = () => E.validateRig({
  channels: [
    { id: 'eye-pan', channel: 1, model: 'feetech-sts3215', centerUs: 1500, usPerDeg: 5.56, reversed: false, neutralDeg: 0, minDeg: -60, maxDeg: 60, minUs: 500, maxUs: 2500, maxDegPerS: 270 },
    { id: 'eye-tilt', channel: 2, model: 'feetech-sts3215', centerUs: 1500, usPerDeg: 5.56, reversed: true, neutralDeg: 0, minDeg: -30, maxDeg: 30, minUs: 500, maxUs: 2500, maxDegPerS: 270 },
  ],
  mechanisms: [{ id: 'eyes', kind: 'eye-gimbal', axes: { pan: 'eye-pan', tilt: 'eye-tilt' } }],
  supply: { volts: 7.4, amps: 6, source: 'bench' },
  controller: { board: 'serial-bus', transport: 'web-serial', baud: 115200 },
});

test('12-bit bus position word conversions round-trip accurately', () => {
  assert.equal(E.pulseToBusPos(500, 500, 2500), 0);
  assert.equal(E.pulseToBusPos(1500, 500, 2500), 2048);
  assert.equal(E.pulseToBusPos(2500, 500, 2500), 4095);
  assert.equal(E.pulseToBusPos(100, 500, 2500), 0, 'clamped below minUs');
  assert.equal(E.pulseToBusPos(4000, 500, 2500), 4095, 'clamped above maxUs');
  assert.ok(Math.abs(E.busPosToPulse(2048, 500, 2500) - 1500.24) < 0.5);
  const rig = busRig();
  const pan = rig.channels[0];
  const tilt = rig.channels[1];
  const panPos = E.pulseToBusPos(E.pulseFor(pan, 30), pan.minUs, pan.maxUs);
  assert.ok(Math.abs(E.busPosToDeg(pan, panPos) - 30) < 0.25, 'forward axis round-trips angle');
  const tiltPos = E.pulseToBusPos(E.pulseFor(tilt, 20), tilt.minUs, tilt.maxUs);
  assert.ok(Math.abs(E.busPosToDeg(tilt, tiltPos) - 20) < 0.25, 'reversed axis round-trips angle');
});

test('serial-bus protocol messages round-trip and malformed lines fail closed', () => {
  const cases = [
    [E.encodeBusLimits(1, 1365, 2730), { kind: 'bus-limits', channel: 1, minPos: 1365, maxPos: 2730 }],
    [E.encodeBusFrame(7, [[1, 2048], [2, 2498]]), { kind: 'bus-frame', seq: 7, pairs: [[1, 2048], [2, 2498]] }],
    [E.encodeBusFrame(8, []), { kind: 'bus-frame', seq: 8, pairs: [] }],
    [E.encodeReadState(), { kind: 'query-state', ids: [] }],
    [E.encodeReadState([1, 2]), { kind: 'query-state', ids: [1, 2] }],
    [E.encodeChannelState([{ id: 1, pos: 2048, loadPct: 12.5, tempC: 34 }, { id: 2, pos: 1850, loadPct: -8, tempC: 35.5 }]),
      { kind: 'channel-state', readings: [{ id: 1, pos: 2048, loadPct: 12.5, tempC: 34 }, { id: 2, pos: 1850, loadPct: -8, tempC: 35.5 }] }],
  ];
  for (const [line, expected] of cases) {
    assert.match(line, /\*[0-9A-F]{2}\n$/);
    assert.deepEqual(E.parseLine(line), expected, line);
  }
  const bad = (body, re) => {
    const m = E.parseLine(E.withChecksum(body));
    assert.equal(m.kind, 'invalid', body);
    assert.match(m.reason, re, body);
  };
  bad('P 1 1=4096', /out of range/);
  bad('P 1 254=2048', /out of range/);
  bad('P nope 1=2048', /sequence number/);
  bad('LB 1 3000 1000', /0\.\.4095/);
  bad('LB 1 0 4096', /0\.\.4095/);
  bad('S 255', /bad bus id/);
  bad('STATE', /id=pos:load:temp/);
  bad('STATE 1=4096:10:30', /position/);
  bad('STATE 1=2048:120:30', /out of range/);
  bad('STATE 1=2048:10:190', /out of range/);
  assert.ok(E.describeProtocol().host['P seq id=pos,…']);
  assert.ok(E.describeProtocol().controller['STATE id=pos:load:temp,…']);
});

test('serial-bus rig compiles 12-bit busPositions and emits delta P frames while PWM emits F frames', () => {
  const rig = busRig();
  const c = E.compileSteps(rig, { poses: { RIGHT: { 'eyes.pan': 45 } }, scenarios: {} }, [{ kind: 'move', pose: 'RIGHT', ms: 200, ease: 'linear' }, { kind: 'hold', ms: 600 }]);
  assert.ok(Array.isArray(c.busPositions) && c.busPositions.length === c.pulses.length);
  const busLines = E.frameLinesForBoard('serial-bus', c.outputs, c.pulses, rig.channels, 10);
  assert.equal(busLines.length, c.pulses.length);
  const first = E.parseLine(busLines[0]);
  assert.equal(first.kind, 'bus-frame');
  assert.equal(first.seq, 10);
  assert.equal(first.pairs.length, 2, 'frame 0 sends all bus IDs');
  const second = E.parseLine(busLines[1]);
  assert.equal(second.kind, 'bus-frame');
  assert.deepEqual(second.pairs.map(([id]) => id), [1], 'only moved bus ID 1 is in delta frame');
  const holdFrame = E.parseLine(busLines[20]);
  assert.equal(holdFrame.kind, 'bus-frame');
  assert.deepEqual(holdFrame.pairs, [], 'hold produces empty P heartbeat');
  assert.equal(E.parseLine(busLines[25]).pairs.length, 2, 'keyframe every 25 frames');
  const pwmLines = E.frameLinesForBoard('pca9685', c.outputs, c.pulses, rig.channels, 10);
  assert.equal(E.parseLine(pwmLines[0]).kind, 'frame', 'PWM boards continue emitting F frames');
});

test('channel-state sense normalizes STATE readback, flags overtemp/high-load, and fails closed', () => {
  const rig = busRig();
  const line = E.encodeChannelState([
    { id: 1, pos: 2048, loadPct: 14, tempC: 38 },
    { id: 2, pos: 1850, loadPct: -85, tempC: 42 },
  ]);
  const sense = E.parseChannelStateInput(rig, { line }, '2026-12-19T00:00:00.000Z');
  assert.equal(sense.sense, 'channel-state');
  assert.equal(sense.board, 'serial-bus');
  assert.equal(sense.channels.length, 2);
  assert.equal(sense.channels[0].id, 'eye-pan');
  assert.equal(sense.channels[0].axis, 'eyes.pan');
  assert.equal(sense.channels[0].warn, null);
  assert.equal(sense.channels[1].id, 'eye-tilt');
  assert.equal(sense.channels[1].warn, 'high-load');

  const hot = E.buildChannelStateSense(rig, [{ id: 1, pos: 2048, loadPct: 20, tempC: 68 }]);
  assert.equal(hot.channels[0].warn, 'overtemp');

  assert.throws(() => E.buildChannelStateSense(rig, [{ id: 9, pos: 2048, loadPct: 0, tempC: 30 }]), (e) => e.name === 'ContractError' && e.field === 'readings[0].id');
  assert.throws(() => E.parseChannelStateInput(rig, { line: 'STATE 1=2048:0:30*00' }), (e) => e.name === 'ContractError' && e.field === 'line');
  const pwmRig = E.validateRig({ channels: [rig.channels[0]], mechanisms: [{ id: 'neck', kind: 'neck', axes: { yaw: 'eye-pan' } }], controller: { board: 'pca9685', transport: 'web-serial', baud: 115200 } });
  assert.throws(() => E.buildChannelStateSense(pwmRig, [{ id: 1, pos: 2048, loadPct: 0, tempC: 30 }]), (e) => e.name === 'ContractError' && e.field === 'controller.board');
});

test('reference esp32-serial-bus firmware sketch declares serial-bus board and handles P, LB, S/STATE, E, R', () => {
  const sketch = fs.readFileSync(path.join(__dirname, '..', 'firmware', 'esp32-serial-bus', 'animatronics_serial_bus.ino'), 'utf8');
  assert.match(sketch, /BOARD\s*=\s*"serial-bus"/);
  assert.match(sketch, /case 'P':/);
  assert.match(sketch, /case 'S':/);
  assert.match(sketch, /strncmp\(text,\s*"LB "/);
  assert.match(sketch, /"STATE "/);
  assert.match(sketch, /WATCHDOG_MS\s*=\s*3000/);
  assert.match(sketch, /WritePosEx/);
  assert.match(sketch, /FeedBack/);
});
