import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createProject, applyOperation, validateProject } from '../tools/editor/model.mjs';
import { createHistory } from '../tools/editor/history.mjs';
import {
  layersInMarquee,
  multiMovePatches,
  multiResizePatches,
  selectionBounds,
  snapLayerToGuides,
} from '../tools/editor/group-geometry.mjs';

function makeThreeBoxProject() {
  let doc = createProject({ name: 'Multi-select', width: 600, height: 400, background: '#ffffff' });
  doc = applyOperation(doc, { type: 'add', layer: { id: 'a', type: 'rect', name: 'Box A', x: 40, y: 40, w: 60, h: 60, fill: '#ef4444' } });
  doc = applyOperation(doc, { type: 'add', layer: { id: 'b', type: 'rect', name: 'Box B', x: 140, y: 80, w: 60, h: 60, fill: '#2563eb' } });
  doc = applyOperation(doc, { type: 'add', layer: { id: 'c', type: 'rect', name: 'Box C', x: 240, y: 120, w: 60, h: 60, fill: '#16a34a' } });
  doc = applyOperation(doc, { type: 'add', layer: { id: 'locked', type: 'rect', name: 'Locked', x: 100, y: 100, w: 40, h: 40, fill: '#000000', locked: true } });
  doc = applyOperation(doc, { type: 'add', layer: { id: 'hidden', type: 'rect', name: 'Hidden', x: 100, y: 100, w: 40, h: 40, fill: '#000000', visible: false } });
  doc = applyOperation(doc, { type: 'add', layer: { id: 'adj', type: 'adjustment', name: 'Adj', scope: 'stack', exposure: 0.2 } });
  return doc;
}

test('layersInMarquee selects intersecting unlocked visible root layers and skips locked/hidden/adjustment layers', () => {
  const doc = makeThreeBoxProject();
  assert.deepEqual(layersInMarquee(doc, { x: 20, y: 20, w: 300, h: 200 }), ['a', 'b', 'c']);
  assert.deepEqual(layersInMarquee(doc, { x: 30, y: 30, w: 120, h: 80 }), ['a', 'b']);
  assert.deepEqual(layersInMarquee(doc, { x: 400, y: 300, w: 50, h: 50 }), []);
});

test('selectionBounds computes combined axis-aligned world bounds across selected layers', () => {
  const doc = makeThreeBoxProject();
  const bounds = selectionBounds(doc, ['a', 'b', 'c']);
  assert.deepEqual(bounds, { x: 40, y: 40, w: 260, h: 140, ids: ['a', 'b', 'c'] });
  assert.equal(selectionBounds(doc, ['hidden', 'adj']), null);
});

test('multiMovePatches moves all three layers together and commits as one single undo step', () => {
  const doc = makeThreeBoxProject();
  const history = createHistory(doc);
  const patches = multiMovePatches(doc, ['a', 'b', 'c', 'locked', 'adj'], 50, 30);
  assert.equal(patches.length, 3, 'locked and adjustment layers excluded');
  let next = doc;
  for (const p of patches) next = applyOperation(next, { type: 'update', id: p.id, patch: p.patch });
  const committed = history.commit(validateProject(next));
  assert.deepEqual(committed.layers.slice(0, 3).map(l => [l.x, l.y]), [[90, 70], [190, 110], [290, 150]]);

  // Single undo restores ALL THREE layers together!
  const undone = history.undo();
  assert.deepEqual(undone.layers.slice(0, 3).map(l => [l.x, l.y]), [[40, 40], [140, 80], [240, 120]]);
  assert.equal(history.canUndo(), false, 'entire multi-layer move was exactly one undo step');
});

test('multiResizePatches scales all selected layers proportionally around combined top-left anchor', () => {
  const doc = makeThreeBoxProject();
  const bounds = selectionBounds(doc, ['a', 'b', 'c']); // x=40, y=40, w=260, h=140
  const patches = multiResizePatches(doc, ['a', 'b', 'c'], bounds, 520, 280); // 2x in X and Y
  assert.deepEqual(patches, [
    { id: 'a', patch: { x: 40, y: 40, w: 120, h: 120 } },
    { id: 'b', patch: { x: 240, y: 120, w: 120, h: 120 } },
    { id: 'c', patch: { x: 440, y: 200, w: 120, h: 120 } },
  ]);
});

test('snapLayerToGuides with multi-ID array excludes all moving layers and snaps combined box to unselected sibling/guide', () => {
  let doc = makeThreeBoxProject();
  doc = applyOperation(doc, { type: 'add', layer: { id: 'target', type: 'rect', name: 'Target', x: 400, y: 40, w: 50, h: 50, fill: '#9333ea' } });
  // Moving combined box of [a,b,c] (w=260, h=140) so its right edge (x+260) is 3px off target left edge (400) -> x = 140
  const snapped = snapLayerToGuides(doc, ['a', 'b', 'c'], { x: 143, y: 42, w: 260, h: 140 }, { guides: { x: [], y: [] }, smartGuides: true, threshold: 6 });
  assert.equal(snapped.x, 140);
  assert.equal(snapped.y, 40);
  assert.equal(snapped.activeGuides.length, 2);
});
