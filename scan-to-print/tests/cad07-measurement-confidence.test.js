'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

const { reconstructFromSilhouettes } = require('../routes/engine/pipeline.js');
const { buildMeasurementConfidence } = require('../routes/engine/grid/measurement-confidence.js');

function rectMask(w, h, uPx, vPx) {
  const data = new Uint8Array(w * h);
  const x0 = Math.floor((w - uPx) / 2), y0 = Math.floor((h - vPx) / 2);
  for (let y = y0; y < y0 + vPx; y += 1) {
    for (let x = x0; x < x0 + uPx; x += 1) data[y * w + x] = 1;
  }
  return { width: w, height: h, data };
}

test('CAD-07: 3-view consistent box reports 50% coverage, names unseen back/left/bottom views, and reports quantization band', () => {
  const views = [
    { view: 'front', mask: rectMask(200, 200, 120, 60) },
    { view: 'right', mask: rectMask(200, 200, 80, 60) },
    { view: 'top', mask: rectMask(200, 200, 120, 80) },
  ];
  const res = reconstructFromSilhouettes(views, [{ axis: 'x', mm: 60 }], { resolution: 48, smoothIterations: 0 });
  const c = res.report.confidence;
  assert.equal(c.level, 'high');
  assert.equal(c.requiresReview, false);
  assert.equal(c.manufacturingAccuracyClaimed, false);
  assert.equal(c.coverage.coveragePct, 50);
  assert.deepEqual([...c.coverage.unseenViews].sort(), ['back', 'bottom', 'left']);
  assert.ok(c.coverage.unseenDetails.some((d) => /back, left, bottom|Unseen canonical views/i.test(d)));
  assert.equal(c.uncertainty.voxelSpacingIsNotAccuracy, true);
  assert.ok(c.uncertainty.quantizationBandMm > 0);
  assert.match(c.uncertainty.note, /voxel spacing is not measurement accuracy/i);
});

test('CAD-07: 6-view full coverage reports 100% coverage with zero unseen canonical views', () => {
  const views = [
    { view: 'front', mask: rectMask(200, 200, 120, 60) },
    { view: 'back', mask: rectMask(200, 200, 120, 60) },
    { view: 'right', mask: rectMask(200, 200, 80, 60) },
    { view: 'left', mask: rectMask(200, 200, 80, 60) },
    { view: 'top', mask: rectMask(200, 200, 120, 80) },
    { view: 'bottom', mask: rectMask(200, 200, 120, 80) },
  ];
  const res = reconstructFromSilhouettes(views, [{ axis: 'x', mm: 60 }], { resolution: 48, smoothIterations: 0 });
  const c = res.report.confidence;
  assert.equal(c.coverage.coveragePct, 100);
  assert.deepEqual(c.coverage.unseenViews, []);
  assert.equal(c.level, 'high');
});

test('CAD-07: 1-view silhouette flags assumed axis depth and review-required', () => {
  const views = [{ view: 'front', mask: rectMask(200, 200, 120, 60) }];
  const res = reconstructFromSilhouettes(views, [{ axis: 'x', mm: 60 }], { resolution: 48, smoothIterations: 0 });
  const c = res.report.confidence;
  assert.equal(c.level, 'review-required');
  assert.equal(c.requiresReview, true);
  assert.equal(c.scale.hasAssumedAxis, true);
  assert.equal(c.coverage.coveragePct, 17);
  assert.ok(c.coverage.unseenDetails.some((d) => /Assumed depth/i.test(d)));
});

test('CAD-07: conflicting 60x40x30 silhouettes with 80x40x30 ruler entries report review-required, scale error, and axis mismatch', () => {
  const views = [
    { view: 'front', mask: rectMask(200, 200, 120, 60) },
    { view: 'right', mask: rectMask(200, 200, 80, 60) },
    { view: 'top', mask: rectMask(200, 200, 120, 80) },
  ];
  const res = reconstructFromSilhouettes(
    views,
    [{ axis: 'x', mm: 80 }, { axis: 'y', mm: 40 }, { axis: 'z', mm: 30 }],
    { resolution: 48, smoothIterations: 0 },
  );
  const c = res.report.confidence;
  assert.equal(c.level, 'review-required');
  assert.equal(c.requiresReview, true);
  assert.equal(c.manufacturingAccuracyClaimed, false);
  assert.ok(c.scale.maxAxisMismatchMm > 5, `expected > 5 mm mismatch, got ${c.scale.maxAxisMismatchMm}`);
  assert.ok(c.scale.worstResidualPct >= 10, `expected >= 10% scale residual, got ${c.scale.worstResidualPct}`);
});

test('CAD-07: pointcloud with sealedBase explicitly discloses unmeasured underside and moderate confidence', () => {
  const c = buildMeasurementConfidence({
    lane: 'pointcloud',
    viewsUsed: [],
    sources: { x: 'known', y: 'known', z: 'known' },
    voxelMm: 1.0,
    smoothIterations: 1,
    reconciliation: { requiresReview: false, axes: [], viewResiduals: [], summary: 'ok', conflictingViews: [], nominalMm: { x: 60, y: 40, z: 30 }, actualMeshMm: { x: 60, y: 40, z: 30 }, requestedMm: {}, manufacturingAccuracyClaimed: false, loopNote: '' },
    sealedBase: true,
    mirrored: false,
  });
  assert.equal(c.level, 'moderate');
  assert.equal(c.coverage.coveragePct, 83);
  assert.deepEqual(c.coverage.unseenViews, ['bottom']);
  assert.ok(c.coverage.unseenDetails.some((d) => /Underside was not scanned/i.test(d)));
});
