import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TEMPLATES, createTemplate } from '../tools/editor/templates.mjs';
import { RESIZE_FORMAT_PRESETS, resizeProjectDocument, resizeProjectToFormats, validateProject } from '../tools/editor/model.mjs';
import { applyAgentOperations, editingContract, resizeFormatsForAgent } from '../tools/editor/agent-tools.mjs';

const pkgDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ASSET_SRC = '/api/create/project-assets/11111111-1111-4111-8111-111111111111';

function assertAllTextInsideCanvas(doc, label) {
  const texts = doc.layers.filter(l => l.type === 'text');
  assert.ok(texts.length > 0, `${label}: expected text layers`);
  for (const t of texts) {
    assert.ok(t.x >= 0, `${label} [${t.name}] x=${t.x} < 0`);
    assert.ok(t.y >= 0, `${label} [${t.name}] y=${t.y} < 0`);
    assert.ok(t.x + t.w <= doc.width, `${label} [${t.name}] right=${t.x + t.w} > ${doc.width}`);
    assert.ok(t.y + t.h <= doc.height, `${label} [${t.name}] bottom=${t.y + t.h} > ${doc.height}`);
    assert.ok(t.fontSize >= 1 && t.fontSize <= 1024, `${label} [${t.name}] fontSize=${t.fontSize}`);
  }
}

test('all 8 templates resize to square, story and banner with zero text outside canvas', () => {
  assert.equal(TEMPLATES.length, 8);
  const chosen = [{ preset: 'square' }, { preset: 'story' }, { preset: 'banner' }];
  for (const meta of TEMPLATES) {
    const source = createTemplate(meta.id);
    const copies = resizeProjectToFormats(source, chosen, { assetMode: 'reference' });
    assert.equal(copies.length, 3, `${meta.id} produces 3 copies`);
    assert.deepEqual(copies.map(c => [c.width, c.height]), [[1080, 1080], [1080, 1920], [1920, 1080]]);
    for (const copy of copies) {
      const normalized = validateProject(copy, { assetMode: 'reference' });
      assert.equal(normalized.layers.length, source.layers.length);
      assertAllTextInsideCanvas(normalized, `${meta.id} -> ${normalized.width}x${normalized.height}`);
    }
  }
});

test('resizeProjectDocument preserves groups (exact aspect ratio), masks, effects, adjustments and owned image refs', () => {
  const doc = validateProject({
    version: 4, name: 'Campaign', width: 1080, height: 1080, background: '#0f172a',
    images: { hero: { src: ASSET_SRC, width: 400, height: 300 } },
    layers: [
      { id: 'bg', type: 'rect', name: 'Full bg', x: 0, y: 0, w: 1080, h: 1080, fill: '#1e293b' },
      { id: 'photo', type: 'image', name: 'Hero photo', assetId: 'hero', x: 60, y: 60, w: 400, h: 300,
        blendMode: 'multiply', glow: { color: '#38bdf8', opacity: 0.7, blur: 16 },
        mask: { enabled: true, inverted: false, feather: 4, points: [{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 200 }] } },
      { id: 'child-a', type: 'rect', name: 'Badge bg', x: 0, y: 0, w: 120, h: 60, fill: '#f59e0b' },
      { id: 'child-b', type: 'text', name: 'Badge text', text: 'NEW', x: 10, y: 12, w: 100, h: 36, fontSize: 24, fill: '#111827' },
      { id: 'badge-grp', type: 'group', name: 'Badge', x: 700, y: 80, w: 240, h: 120, baseWidth: 120, baseHeight: 60, children: ['child-a', 'child-b'] },
      { id: 'adj', type: 'adjustment', name: 'Warmth', scope: 'stack', temperature: 20 },
      { id: 'title', type: 'text', name: 'Headline', text: 'Big Launch\nToday', x: 80, y: 600, w: 920, h: 240, fontSize: 92, fill: '#ffffff', stroke: '#000000', strokeWidth: 4 },
    ],
  }, { assetMode: 'reference' });

  const banner = resizeProjectDocument(doc, 1920, 1080, { label: 'Banner 1920x1080' });
  assert.equal(banner.width, 1920);
  assert.equal(banner.height, 1080);
  assert.match(banner.name, /Banner 1920x1080/);
  assert.equal(banner.images.hero.src, ASSET_SRC);
  const bg = banner.layers.find(l => l.id === 'bg');
  assert.equal(bg.w, 1920); assert.equal(bg.h, 1080);
  const photo = banner.layers.find(l => l.id === 'photo');
  assert.equal(photo.blendMode, 'multiply');
  assert.equal(photo.mask.points.length, 3);
  const grp = banner.layers.find(l => l.id === 'badge-grp');
  assert.ok(Math.abs(grp.w / grp.baseWidth - grp.h / grp.baseHeight) < 1e-6);
  const title = banner.layers.find(l => l.id === 'title');
  assert.ok(title.x >= 0 && title.y >= 0 && title.x + title.w <= 1920 && title.y + title.h <= 1080);
});

test('concierge applyAgentOperations resize, resizeFormatsForAgent and manifest/persona bindings stay aligned', () => {
  const source = createTemplate('event-flyer');
  const resized = applyAgentOperations(source, [{ type: 'resize', width: 1920, height: 1080, name: 'Event Banner' }]);
  assert.equal(resized.width, 1920);
  assert.equal(resized.height, 1080);
  assert.equal(resized.name, 'Event Banner');
  assertAllTextInsideCanvas(resized, 'concierge resize');

  const multi = resizeFormatsForAgent(source, [{ preset: 'square' }, { width: 1200, height: 400, label: 'Header' }]);
  assert.equal(multi.length, 2);
  assert.equal(multi[0].width, 1080); assert.equal(multi[0].height, 1080);
  assert.equal(multi[1].width, 1200); assert.equal(multi[1].height, 400);
  assertAllTextInsideCanvas(multi[1], 'custom 1200x400');

  assert.throws(() => resizeFormatsForAgent(source, []), /1 to 8/);
  assert.throws(() => resizeFormatsForAgent(source, [{ preset: 'unknown' }]), /Unknown resize format preset/);
  assert.throws(() => resizeProjectDocument(source, 8193, 100), /Target width is out of range/);
  assert.throws(() => resizeProjectDocument(source, 8192, 8192), /Target canvas dimensions are too large/);

  const manifest = readFileSync(resolve(pkgDir, 'oshal-app.yaml'), 'utf8');
  const persona = readFileSync(resolve(pkgDir, 'personas/create-editor.yaml'), 'utf8');
  const manifestVersion = /^version:\s*(\S+)/m.exec(manifest)?.[1];
  const contract = editingContract();
  assert.equal(contract.sourceVersion, manifestVersion);
  assert.equal(contract.resizePresets.length, RESIZE_FORMAT_PRESETS.length);
  assert.ok(contract.operations.resize);
  assert.match(manifest, /name: create-resize-formats/);
  assert.match(manifest, /apiEndpoint: POST \/api\/create\/projects\/\{input\.id\}\/resize-formats/);
  assert.match(persona, /create-resize-formats: ask/);
});
