'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const e = require(path.resolve(__dirname, '..', 'routes', 'engine', 'index.js'));

test('B2: cameraRotationFromEulerDeg produces proper orthonormal matrices for every canonical view and tilt', () => {
  for (const view of e.VIEW_NAMES) {
    const r0 = e.cameraRotationFromEulerDeg(view, 0, 0, 0);
    const nearest0 = e.nearestCanonicalView({ positionMm: { x: 0, y: 0, z: 0 }, rotation: r0 });
    assert.equal(nearest0.view, view);
    assert.ok(nearest0.angleDeg < 1e-6, `${view} zero-tilt angle ${nearest0.angleDeg}`);

    const tilted = e.cameraRotationFromEulerDeg(view, 4, -3, 2);
    const nearestT = e.nearestCanonicalView({ positionMm: { x: 0, y: 0, z: 0 }, rotation: tilted });
    assert.equal(nearestT.view, view, `${view} small tilt stays in ${view}`);
    assert.ok(nearestT.angleDeg > 4 && nearestT.angleDeg < 6, `${view} tilted angle ${nearestT.angleDeg}`);
  }
  assert.throws(() => e.cameraRotationFromEulerDeg('diagonal', 0, 0, 0), /view must be one of/);
  assert.throws(() => e.cameraRotationFromEulerDeg('top', NaN, 0, 0), /finite numbers/);
});

test('B2: parsePerspectiveDepthHeader parses Euler and explicit-rotation uploads and decodes f32le + png16 cleanly', () => {
  const eulerHeader = e.parsePerspectiveDepthHeader({
    format: 'f32le', width: '160', height: '120', mmPerPx: '0.5', depthKind: 'range',
    fx: '420', fy: '420', posX: '6', posY: '-8', posZ: '150',
    view: 'top', pitchDeg: '3', yawDeg: '-2', rollDeg: '0',
    targetWidth: '120', targetHeight: '120', maxLeanDeg: '40',
  });
  assert.equal(eulerHeader.projection, 'perspective');
  assert.equal(eulerHeader.depthKind, 'range');
  assert.deepEqual(eulerHeader.intrinsics, { fx: 420, fy: 420, cx: 80, cy: 60 });
  assert.deepEqual(eulerHeader.pose.positionMm, { x: 6, y: -8, z: 150 });
  assert.equal(eulerHeader.target.view, 'top');
  assert.equal(eulerHeader.target.width, 120);
  assert.equal(eulerHeader.target.maxLeanDeg, 40);

  const rot = e.cameraRotationFromEulerDeg('top', 2, -2, 0);
  const autoHeader = e.parsePerspectiveDepthHeader({
    format: 'png16', mmPerPx: '0.5', depthScale: '0.01', fx: '500', fy: '500',
    posePositionMm: JSON.stringify([0, 0, 150]), poseRotation: rot.join(','), view: 'auto',
  }, { width: 80, height: 80 });
  assert.equal(autoHeader.target.view, undefined, 'auto leaves target view unset for nearestCanonicalView');
  assert.equal(autoHeader.width, 80);
  assert.equal(autoHeader.depthScale, 0.01);

  // Decode float32 + uint16 perspective frames and verify NaN / 0 handling
  const f32 = Buffer.alloc(4 * 4 * 4);
  for (let i = 0; i < 16; i += 1) f32.writeFloatLE(i === 0 ? NaN : 100 + i, i * 4);
  const smallH = e.parsePerspectiveDepthHeader({
    format: 'f32le', width: '4', height: '4', mmPerPx: '1', fx: '10', fy: '10',
    posX: '0', posY: '0', posZ: '150', view: 'top',
  });
  const imgF = e.perspectiveImageFromFloat32(new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength), smallH);
  assert.ok(Number.isNaN(imgF.data[0]));
  assert.equal(imgF.data[1], 101);

  const u16 = Uint16Array.from([0, 1000, 2000, 3000]);
  const u16H = e.parsePerspectiveDepthHeader({
    format: 'png16', mmPerPx: '1', depthScale: '0.1', fx: '10', fy: '10',
    posX: '0', posY: '0', posZ: '150', view: 'top',
  }, { width: 2, height: 2 });
  const imgU = e.perspectiveImageFromUint16(u16, u16H);
  assert.ok(Number.isNaN(imgU.data[0]));
  assert.ok(Math.abs(imgU.data[1] - 100) < 1e-5);
});

test('B2: parsePerspectiveDepthHeader and decoders fail closed with RangeError naming the bad field', () => {
  const base = { format: 'f32le', width: '4', height: '4', mmPerPx: '1', fx: '10', fy: '10', posX: '0', posY: '0', posZ: '150', view: 'top' };
  assert.throws(() => e.parsePerspectiveDepthHeader({ ...base, format: 'jpg' }), /format must be one of/);
  assert.throws(() => e.parsePerspectiveDepthHeader({ ...base, fx: '0' }), /fx and fy must be positive/);
  assert.throws(() => e.parsePerspectiveDepthHeader({ ...base, depthKind: 'planar' }), /depthKind must be/);
  assert.throws(() => e.parsePerspectiveDepthHeader({ ...base, posZ: 'abc' }), /posZ must be a finite number/);
  assert.throws(() => e.parsePerspectiveDepthHeader({ ...base, posePositionMm: '[1,2]' }), /posePositionMm/);
  assert.throws(() => e.parsePerspectiveDepthHeader({ ...base, poseRotation: '1,2,3' }), /poseRotation must be nine/);
  assert.throws(() => e.parsePerspectiveDepthHeader({ ...base, view: 'auto' }), /requires poseRotation .* or a canonical view/);
  assert.throws(() => e.parsePerspectiveDepthHeader({ ...base, width: '5' }, { width: 4, height: 4 }), /but the image is 4x4/);
  const h = e.parsePerspectiveDepthHeader(base);
  assert.throws(() => e.perspectiveImageFromFloat32(new Uint8Array(8), h), /64 bytes, not 8/);
  assert.throws(() => e.perspectiveImageFromUint16(new Uint16Array(3), h), /16 samples, not 3/);
  assert.deepEqual(e.DEPTH_UPLOAD_LIMITS.projections, ['orthographic', 'perspective']);
  assert.deepEqual(e.DEPTH_UPLOAD_LIMITS.depthKinds, ['z', 'range']);
});
