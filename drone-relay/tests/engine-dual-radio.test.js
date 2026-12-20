'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');

const e = require(path.resolve(__dirname, '..', 'routes', 'engine', 'index.js'));

test('omitting radiosPerRelay or passing 1 produces byte-identical spec and plan with no dualRadio key', () => {
  const specDefault = e.validateSpec({});
  const specOne = e.validateSpec({ radiosPerRelay: 1 });
  assert.deepEqual(specOne, specDefault);
  assert.equal('radiosPerRelay' in specDefault, false);

  const planDefault = e.planChain(specDefault);
  const planOne = e.planChain(specOne);
  assert.deepEqual(planOne, planDefault);
  assert.equal('dualRadio' in planDefault, false);
  assert.equal(planDefault.endToEndKbps, 50);
});

test('invalid radiosPerRelay values throw SpecError naming radiosPerRelay', () => {
  for (const bad of [0, 3, -1, 1.5, '2', true, {}]) {
    assert.throws(
      () => e.validateSpec({ radiosPerRelay: bad }),
      (err) => err instanceof e.SpecError && err.field === 'radiosPerRelay',
      `expected SpecError on radiosPerRelay=${JSON.stringify(bad)}`,
    );
  }
});

test('radiosPerRelay: 2 raises multi-hop ESP-NOW corridor throughput with explicit unmeasured provenance', () => {
  const single = e.planChain(e.validateSpec({ tipDataKbps: 150 }));
  assert.equal(single.feasible, false, '150 kbps exceeds single-radio 50 kbps');
  assert.ok(single.reasons.some((r) => /throughput|kbps/i.test(r)));

  const dualSpec = e.validateSpec({ tipDataKbps: 150, radiosPerRelay: 2 });
  assert.equal(dualSpec.radiosPerRelay, 2);
  const dual = e.planChain(dualSpec);
  assert.equal(dual.feasible, true, '2 radios/relay models 212.5 kbps >= 150 kbps');
  assert.equal(dual.endToEndKbps, 212.5);
  assert.ok(dual.dualRadio, 'plan carries dualRadio breakdown');
  assert.equal(dual.dualRadio.radiosPerRelay, 2);
  assert.equal(dual.dualRadio.singleRadioKbps, 50);
  assert.equal(dual.dualRadio.dualRadioKbps, 212.5);
  assert.equal(dual.dualRadio.factor, 0.85);
  assert.equal(dual.dualRadio.gainRatio, 4.25);
  assert.equal(dual.dualRadio.measured, false, 'honestly flags factor as unmeasured until B2/B10 bench');
  assert.match(dual.dualRadio.note, /unmeasured/i);
  assert.ok(dual.warnings.some((w) => /dual-radio/i.test(w) && /bench/i.test(w)), 'emits unmeasured bench warning');
});

test('radiosPerRelay: 2 divides alternating-channel throughput across branches on a tree', () => {
  const baseSpec = {
    path: [{ x: 0, y: 0, z: 0 }, { x: 600, y: 0, z: 0 }],
    branches: [
      [{ x: 1100, y: 0, z: 0 }],
      [{ x: 600, y: 500, z: 0 }],
    ],
    fleetSize: 10,
  };
  const singleTree = e.planChain(e.validateSpec(baseSpec));
  const dualTree = e.planChain(e.validateSpec({ ...baseSpec, radiosPerRelay: 2 }));
  assert.equal(singleTree.endToEndKbps, 20.8);
  assert.equal(dualTree.endToEndKbps, 106.3, '250 * 0.85 / 2 branches = 106.25 -> 106.3 kbps');
  assert.equal(dualTree.dualRadio.measured, false);
  assert.ok(dualTree.dualRadio.gainRatio > 5);
});

test('radiosPerRelay: 2 accelerates a multi-hop lattice and appears honestly in designMarkdown', () => {
  const area = [{ x: 200, y: -200 }, { x: 800, y: -200 }, { x: 800, y: 200 }, { x: 200, y: 200 }];
  const singleLat = e.planChain(e.validateSpec({ area, fleetSize: 16 }));
  const dualLat = e.planChain(e.validateSpec({ area, fleetSize: 16, radiosPerRelay: 2 }));
  assert.ok(dualLat.endToEndKbps > singleLat.endToEndKbps * 4);
  assert.equal(dualLat.dualRadio.measured, false);

  const md = e.designMarkdown(e.validateSpec({ radiosPerRelay: 2 }), e.planChain(e.validateSpec({ radiosPerRelay: 2 })));
  assert.match(md, /2 radios per relay|dual-radio/i);
  assert.match(md, /212\.5 kbps/);
  assert.match(md, /unmeasured/i);
});

test('single-hop corridor with radiosPerRelay: 2 keeps direct link throughput without inflating past 1 hop', () => {
  const spec = e.validateSpec({ path: [{ x: 0, y: 0, z: 0 }, { x: 150, y: 0, z: 0 }], radiosPerRelay: 2 });
  const plan = e.planChain(spec);
  assert.equal(plan.hops, 1);
  assert.equal(plan.endToEndKbps, 250);
  assert.equal(plan.dualRadio.gainRatio, 1);
});

test('DUAL_RADIO_FACTORS covers every catalog transport with explicit unmeasured provenance', () => {
  for (const t of e.TRANSPORTS) {
    const entry = e.DUAL_RADIO_FACTORS[t.id];
    assert.ok(entry, `missing DUAL_RADIO_FACTORS entry for ${t.id}`);
    assert.ok(entry.factor > 0 && entry.factor <= 1);
    assert.equal(entry.measured, false);
    assert.match(entry.source, /bench/i);
  }
});
