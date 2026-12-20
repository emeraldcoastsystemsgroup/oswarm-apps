import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyOperation,
  createProject,
  exportLayerClipboard,
  LAYER_CLIPBOARD_FORMAT,
  pasteLayerClipboard,
} from '../tools/editor/model.mjs';
import { applyAgentOperations, blankProject, editingContract } from '../tools/editor/agent-tools.mjs';

const OWNED_SRC = '/api/create/project-assets/11111111-1111-4111-8111-111111111111';
const OWNED_SRC_2 = '/api/create/project-assets/22222222-2222-4222-8222-222222222222';

function makeMaskedSourceProject() {
  let doc = createProject({ name: 'Project A', width: 400, height: 300, background: '#ffffff' });
  doc = applyOperation(doc, {
    type: 'add',
    images: { hero: { src: OWNED_SRC, width: 200, height: 200 } },
    layer: {
      id: 'photo-1', type: 'image', name: 'Hero photo', assetId: 'hero',
      x: 50, y: 50, w: 200, h: 200, blendMode: 'multiply',
      glow: { color: '#38bdf8', opacity: 0.7, blur: 10 },
      mask: {
        enabled: true, inverted: false, feather: 2,
        points: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }],
      },
    },
  });
  return doc;
}

test('exportLayerClipboard + pasteLayerClipboard preserves masked image layer and reuses exact owned image across projects', () => {
  const projectA = makeMaskedSourceProject();
  const projectB = createProject({ name: 'Project B', width: 400, height: 300, background: '#ffffff' });

  const clip = exportLayerClipboard(projectA, ['photo-1']);
  assert.equal(clip.format, LAYER_CLIPBOARD_FORMAT);
  assert.equal(clip.layers.length, 1);
  assert.deepEqual(clip.images.hero, { src: OWNED_SRC, width: 200, height: 200 });

  const { project: pasted, pastedRootIds } = pasteLayerClipboard(projectB, clip, { offset: 0 });
  assert.equal(pasted.layers.length, 1);
  assert.equal(pastedRootIds.length, 1);
  const layer = pasted.layers[0];
  assert.notEqual(layer.id, 'photo-1', 'fresh layer ID generated');
  assert.equal(layer.assetId, 'hero');
  assert.deepEqual(pasted.images.hero, { src: OWNED_SRC, width: 200, height: 200 }, 'reuses exact owned image asset');
  assert.deepEqual(layer.mask, projectA.layers[0].mask, 'exact mask preserved');
  assert.equal(layer.blendMode, 'multiply');
  assert.deepEqual(layer.glow, { color: '#38bdf8', opacity: 0.7, blur: 10 });
  assert.equal(layer.x, 50);
  assert.equal(layer.y, 50);
  assert.equal(pasted.version, 4);
});

test('pasteLayerClipboard remaps nested groups, clipped adjustments and asset key collisions cleanly', () => {
  let src = makeMaskedSourceProject();
  src = applyOperation(src, { type: 'add', layer: { id: 'adj-1', type: 'adjustment', name: 'Tint', scope: 'layer', targetId: 'photo-1', hue: 30 } });
  src = applyOperation(src, { type: 'group', ids: ['photo-1', 'adj-1'], id: 'grp-1' });

  // Target project already has a DIFFERENT owned image under key 'hero'
  let dest = createProject({ name: 'Project B', width: 400, height: 300, background: '#ffffff' });
  dest = applyOperation(dest, {
    type: 'add',
    images: { hero: { src: OWNED_SRC_2, width: 100, height: 100 } },
    layer: { id: 'existing', type: 'image', name: 'Other', assetId: 'hero', x: 0, y: 0, w: 100, h: 100 },
  });

  const clip = exportLayerClipboard(src, ['grp-1']);
  const { project: pasted, pastedRootIds } = pasteLayerClipboard(dest, clip, { offset: 16 });
  assert.equal(pastedRootIds.length, 1);
  const newGroup = pasted.layers.find(l => l.id === pastedRootIds[0]);
  assert.equal(newGroup.type, 'group');
  assert.equal(newGroup.children.length, 2);
  assert.ok(newGroup.children.every(cid => !['photo-1', 'adj-1'].includes(cid)));
  const pastedPhoto = pasted.layers.find(l => l.id === newGroup.children[0]);
  const pastedAdj = pasted.layers.find(l => l.id === newGroup.children[1]);
  assert.equal(pastedAdj.targetId, pastedPhoto.id, 'clipped adjustment remapped to pasted photo ID');
  assert.notEqual(pastedPhoto.assetId, 'hero', 'asset key collision allocated fresh key');
  assert.equal(pasted.images[pastedPhoto.assetId].src, OWNED_SRC, 'exact owned source URL preserved');
  assert.equal(pasted.images.hero.src, OWNED_SRC_2, 'existing target asset untouched');
});

test('pasteLayerClipboard and concierge paste refuse foreign/inline image URLs and support valid cross-project paste', () => {
  const projectA = makeMaskedSourceProject();
  const clip = exportLayerClipboard(projectA, ['photo-1']);
  const projectB = blankProject({ title: 'Agent Target', width: 400, height: 300, background: '#ffffff' });

  const pasted = applyAgentOperations(projectB, [{ type: 'paste', layers: clip.layers, images: clip.images, offset: 20 }]);
  assert.equal(pasted.layers.length, 1);
  assert.equal(pasted.layers[0].x, 70);
  assert.deepEqual(pasted.layers[0].mask, projectA.layers[0].mask);
  assert.equal(pasted.images[pasted.layers[0].assetId].src, OWNED_SRC);
  assert.match(editingContract().conventions.copyPaste, /paste/);

  // Reject inline data URL and remote URL
  for (const badSrc of ['data:image/png;base64,AAAA', 'https://example.test/evil.png']) {
    const forged = structuredClone(clip);
    forged.images.hero.src = badSrc;
    assert.throws(() => pasteLayerClipboard(projectB, forged));
    assert.throws(() => applyAgentOperations(projectB, [{ type: 'paste', layers: forged.layers, images: forged.images }]));
  }
});
