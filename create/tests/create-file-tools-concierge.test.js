import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyOperation, createProject } from '../tools/editor/model.mjs';
import {
  copyProjectForAgent,
  editingContract,
  exportProjectSvgForAgent,
  importProjectForAgent,
} from '../tools/editor/agent-tools.mjs';

const pkgDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ASSET_ID = '11111111-1111-4111-8111-111111111111';
const ASSET_SRC = `/api/create/project-assets/${ASSET_ID}`;

function sampleVectorAndTextDoc() {
  let doc = createProject({ name: 'Launch Poster', width: 800, height: 600, background: '#0f172a' });
  doc = applyOperation(doc, {
    type: 'add',
    layer: { id: 'card', type: 'rect', shape: 'rounded-rectangle', radius: 24, name: 'Card', x: 60, y: 60, w: 680, h: 480, fill: '#14b8a6' },
  });
  doc = applyOperation(doc, {
    type: 'add',
    layer: { id: 'badge', type: 'rect', shape: 'star', starPoints: 5, innerRadius: 0.45, name: 'Star', x: 600, y: 80, w: 100, h: 100, fill: '#f59e0b' },
  });
  doc = applyOperation(doc, {
    type: 'add',
    layer: { id: 'headline', type: 'text', name: 'Headline', text: 'Autumn Launch 2026', x: 100, y: 120, w: 500, h: 120, fontSize: 48, fontWeight: 700, fill: '#ffffff', align: 'left' },
  });
  return doc;
}

test('copyProjectForAgent preserves layers, masks and owned image refs while applying default or custom titles', () => {
  const withImage = applyOperation(sampleVectorAndTextDoc(), {
    type: 'add',
    layer: { id: 'photo', type: 'image', name: 'Photo', assetId: ASSET_ID, x: 80, y: 260, w: 200, h: 150 },
    images: { [ASSET_ID]: { src: ASSET_SRC, width: 400, height: 300 } },
  });
  const defaultCopy = copyProjectForAgent(withImage);
  assert.equal(defaultCopy.name, 'Launch Poster (copy)');
  assert.deepEqual(defaultCopy.layers, withImage.layers);
  assert.deepEqual(defaultCopy.images, withImage.images);

  const customCopy = copyProjectForAgent(withImage, { title: 'Launch Poster v2' });
  assert.equal(customCopy.name, 'Launch Poster v2');
  assert.throws(() => copyProjectForAgent(withImage, { title: '   ' }), /1 to 160/);
  assert.throws(() => copyProjectForAgent(withImage, { title: 'x'.repeat(161) }), /1 to 160/);
});

test('importProjectForAgent accepts validated object or JSON string and refuses inline/remote assets or bad payloads', () => {
  const doc = sampleVectorAndTextDoc();
  const fromObj = importProjectForAgent(doc, { title: 'Imported Poster' });
  assert.equal(fromObj.name, 'Imported Poster');
  assert.equal(fromObj.layers.length, 3);

  const fromStr = importProjectForAgent(JSON.stringify(doc));
  assert.equal(fromStr.name, 'Launch Poster');
  assert.deepEqual(fromStr.layers, doc.layers);

  assert.throws(() => importProjectForAgent('{not-json'), /valid JSON/);
  assert.throws(() => importProjectForAgent([1, 2, 3]), /JSON object/);
  assert.throws(() => importProjectForAgent({
    ...doc,
    images: { bad: { src: 'https://example.com/x.png', width: 100, height: 100 } },
    layers: [...doc.layers, { id: 'img', type: 'image', name: 'Bad', assetId: 'bad', x: 0, y: 0, w: 100, h: 100 }],
  }), /asset|reference|src|image/i);
  assert.throws(() => importProjectForAgent({
    ...doc,
    images: { inline: { src: 'data:image/png;base64,AA==', width: 100, height: 100 } },
    layers: [...doc.layers, { id: 'img', type: 'image', name: 'Inline', assetId: 'inline', x: 0, y: 0, w: 100, h: 100 }],
  }), /asset|reference|src|image/i);
});

test('exportProjectSvgForAgent exports vector, ready-made shape, and styled text layers in Node and refuses raster/adjustment layers', () => {
  const doc = sampleVectorAndTextDoc();
  const svg = exportProjectSvgForAgent(doc);
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="800" height="600" viewBox="0 0 800 600">/);
  assert.match(svg, /<rect[^>]*rx="24"/);
  assert.match(svg, /<polygon[^>]*fill="#f59e0b"/);
  assert.match(svg, /<text[^>]*>.*Autumn Launch 2026.*<\/text>/);
  assert.match(svg, /data-oshal-text=/);

  const withRaster = applyOperation(doc, {
    type: 'add',
    layer: { id: 'photo', type: 'image', name: 'Photo', assetId: ASSET_ID, x: 0, y: 0, w: 100, h: 100 },
    images: { [ASSET_ID]: { src: ASSET_SRC, width: 100, height: 100 } },
  });
  assert.throws(() => exportProjectSvgForAgent(withRaster), /SVG export cannot retain raster masks or adjustment layers/);
});

test('editingContract, manifest, persona and authorization.yaml wire all four concierge file tools cleanly', () => {
  const manifest = readFileSync(resolve(pkgDir, 'oshal-app.yaml'), 'utf8');
  const manifestVersion = manifest.match(/^version:\s*([^\s#]+)/m)?.[1];
  const contract = editingContract();
  assert.equal(contract.sourceVersion, manifestVersion);
  assert.match(contract.conventions.fileTools, /create-save-copy.*create-delete-project.*create-import-project.*create-export-svg/);

  const persona = readFileSync(resolve(pkgDir, 'personas/create-editor.yaml'), 'utf8');
  const auth = readFileSync(resolve(pkgDir, 'authorization.yaml'), 'utf8');
  for (const [tool, mode, endpoint] of [
    ['create-save-copy', 'ask', 'POST /api/create/projects/{input.id}/copy'],
    ['create-delete-project', 'ask', 'DELETE /api/create/projects/{input.id}'],
    ['create-import-project', 'ask', 'POST /api/create/projects/import'],
    ['create-export-svg', 'auto', 'GET /api/create/projects/{input.id}/export-svg'],
  ]) {
    assert.ok(manifest.includes(`name: ${tool}`), `manifest has ${tool}`);
    assert.ok(manifest.includes(`apiEndpoint: ${endpoint}`), `manifest endpoint for ${tool}`);
    assert.ok(persona.includes(`${tool}: ${mode}`), `persona authorizes ${tool}: ${mode}`);
    assert.ok(auth.includes(`id: ${tool}`), `authorization.yaml binds ${tool}`);
  }
});
