import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createProject, applyOperation } from '../tools/editor/model.mjs';
import {
  addGuidePosition,
  nearestGuide,
  removeGuidePosition,
  rulerTickStep,
  snapLayerToGuides,
} from '../tools/editor/group-geometry.mjs';

function makeProject() {
  let doc = createProject({ name: 'Guides test', width: 600, height: 400, background: '#ffffff' });
  doc = applyOperation(doc, { type: 'add', layer: { id: 'a', type: 'rect', name: 'Box A', x: 50, y: 60, w: 100, h: 80, fill: '#2563eb' } });
  doc = applyOperation(doc, { type: 'add', layer: { id: 'b', type: 'rect', name: 'Box B', x: 300, y: 200, w: 120, h: 60, fill: '#ef4444' } });
  doc = applyOperation(doc, { type: 'add', layer: { id: 'hidden', type: 'rect', name: 'Hidden', x: 200, y: 100, w: 40, h: 40, fill: '#10b981', visible: false } });
  doc = applyOperation(doc, { type: 'add', layer: { id: 'adj', type: 'adjustment', name: 'Adj', scope: 'stack', exposure: 0.2 } });
  return doc;
}

test('rulerTickStep chooses readable major/minor steps across display scales', () => {
  assert.deepEqual(rulerTickStep(1), { major: 100, minor: 20 });
  assert.deepEqual(rulerTickStep(0.5), { major: 200, minor: 40 });
  assert.deepEqual(rulerTickStep(2), { major: 50, minor: 10 });
  assert.deepEqual(rulerTickStep(0.25), { major: 500, minor: 100 });
  assert.deepEqual(rulerTickStep(0), { major: 100, minor: 20 });
});

test('guide list helpers round, bound, deduplicate, sort, remove and hit-test guides', () => {
  let xs = [];
  xs = addGuidePosition(xs, 240.4, 600);
  xs = addGuidePosition(xs, 120.6, 600);
  xs = addGuidePosition(xs, 121, 600);
  xs = addGuidePosition(xs, -5, 600);
  xs = addGuidePosition(xs, 601, 600);
  assert.deepEqual(xs, [121, 240]);

  const removed = removeGuidePosition(xs, 121);
  assert.deepEqual(removed, [240]);

  let capped = [];
  for (let i = 0; i < 80; i++) capped = addGuidePosition(capped, i * 5, 600);
  assert.equal(capped.length, 64);

  const hit = nearestGuide({ x: [120, 300], y: [180] }, { x: 123, y: 50 }, 6);
  assert.deepEqual(hit, { axis: 'x', position: 120 });
  assert.equal(nearestGuide({ x: [120], y: [180] }, { x: 200, y: 200 }, 6), null);
});

test('snapLayerToGuides snaps layer left/center/right and top/middle/bottom to user guides', () => {
  const doc = makeProject();
  const guides = { x: [180], y: [120] };

  // Left edge near 180 and top edge near 120
  const leftTop = snapLayerToGuides(doc, 'b', { x: 184, y: 117, w: 120, h: 60 }, { guides, smartGuides: false, threshold: 6 });
  assert.equal(leftTop.x, 180);
  assert.equal(leftTop.y, 120);
  assert.deepEqual(leftTop.activeGuides, [
    { axis: 'x', position: 180, kind: 'user', from: 0, to: 400 },
    { axis: 'y', position: 120, kind: 'user', from: 0, to: 600 },
  ]);

  // Center X (x + 60) near 180 -> x = 120; bottom edge (y + 60) near 120 -> y = 60
  const centerBottom = snapLayerToGuides(doc, 'b', { x: 123, y: 57, w: 120, h: 60 }, { guides, smartGuides: false, threshold: 6 });
  assert.equal(centerBottom.x, 120);
  assert.equal(centerBottom.y, 60);

  // Right edge (x + 120) near 180 -> x = 60
  const rightEdge = snapLayerToGuides(doc, 'b', { x: 56, y: 250, w: 120, h: 60 }, { guides, smartGuides: false, threshold: 6 });
  assert.equal(rightEdge.x, 60);
  assert.equal(rightEdge.y, 250);
  assert.equal(rightEdge.activeGuides.length, 1);
});

test('snapLayerToGuides snaps to visible sibling layer edges/centers and canvas center with smart guide spans', () => {
  const doc = makeProject();

  // Box A is x: 50..150 (center 100), y: 60..140 (center 100).
  // Move Box B left edge near Box A right edge (150), top near Box A top (60).
  const toSibling = snapLayerToGuides(doc, 'b', { x: 154, y: 63, w: 120, h: 60 }, { guides: { x: [], y: [] }, smartGuides: true, threshold: 6 });
  assert.equal(toSibling.x, 150);
  assert.equal(toSibling.y, 60);
  assert.deepEqual(toSibling.activeGuides, [
    { axis: 'x', position: 150, kind: 'smart', from: 60, to: 140 },
    { axis: 'y', position: 60, kind: 'smart', from: 50, to: 270 },
  ]);

  // Move Box B center near canvas center (300, 200): x + 60 = 300 -> x = 240, y + 30 = 200 -> y = 170
  const toCanvasCenter = snapLayerToGuides(doc, 'b', { x: 243, y: 168, w: 120, h: 60 }, { guides: { x: [], y: [] }, smartGuides: true, threshold: 6 });
  assert.equal(toCanvasCenter.x, 240);
  assert.equal(toCanvasCenter.y, 170);
  assert.equal(toCanvasCenter.activeGuides.every(g => g.kind === 'smart'), true);
});

test('snapLayerToGuides prefers user guide on tie, ignores hidden/adjustment layers and respects smartGuides=false', () => {
  const doc = makeProject();

  // Tie between user guide at x=150 and Box A right edge at x=150 -> user wins
  const tie = snapLayerToGuides(doc, 'b', { x: 152, y: 250, w: 120, h: 60 }, { guides: { x: [150], y: [] }, smartGuides: true, threshold: 6 });
  assert.equal(tie.x, 150);
  assert.equal(tie.activeGuides[0].kind, 'user');

  // Hidden layer sits at x=200..240; moving near 200 must NOT snap
  const ignoreHidden = snapLayerToGuides(doc, 'b', { x: 202, y: 250, w: 120, h: 60 }, { guides: { x: [], y: [] }, smartGuides: true, threshold: 6 });
  assert.equal(ignoreHidden.x, 202);
  assert.deepEqual(ignoreHidden.activeGuides, []);

  // smartGuides: false ignores Box A edge at 150
  const smartOff = snapLayerToGuides(doc, 'b', { x: 152, y: 62, w: 120, h: 60 }, { guides: { x: [], y: [] }, smartGuides: false, threshold: 6 });
  assert.equal(smartOff.x, 152);
  assert.equal(smartOff.y, 62);
  assert.deepEqual(smartOff.activeGuides, []);
});

test('snapLayerToGuides leaves grouped child layers untouched in group-local coordinates', () => {
  let doc = makeProject();
  doc = applyOperation(doc, { type: 'group', ids: ['a', 'b'], id: 'grp' });
  const child = doc.layers.find(l => l.id === 'b');
  const result = snapLayerToGuides(doc, 'b', { x: child.x + 2, y: child.y + 2, w: child.w, h: child.h }, { guides: { x: [150], y: [60] }, smartGuides: true, threshold: 20 });
  assert.equal(result.x, child.x + 2);
  assert.equal(result.y, child.y + 2);
  assert.deepEqual(result.activeGuides, []);
});
