import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TEMPLATES, createTemplate, createBrandedTemplate } from '../tools/editor/templates.mjs';
import { editingContract, listTemplatesForAgent, templateProjectForAgent } from '../tools/editor/agent-tools.mjs';

const pkgDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const LOGO_SRC = '/api/create/project-assets/22222222-2222-4222-8222-222222222222';
const BRAND_KIT = {
  version: 1,
  name: 'Emerald Studio',
  colors: { primary: '#0f766e', secondary: '#14b8a6', accent: '#f59e0b', dark: '#0f172a', light: '#f8fafc' },
  extras: [],
  fonts: { heading: 'Georgia', body: 'Arial' },
  voice: 'Warm and crisp',
  logo: { src: LOGO_SRC, width: 320, height: 120 },
};

function stripIds(doc) {
  return {
    version: doc.version, name: doc.name, width: doc.width, height: doc.height,
    background: doc.background, images: doc.images,
    layers: doc.layers.map(({ id: _id, ...rest }) => rest),
  };
}

test('listTemplatesForAgent exposes all eight immutable catalog templates', () => {
  const list = listTemplatesForAgent();
  assert.equal(list.length, 8);
  assert.deepEqual(list.map(t => t.id), TEMPLATES.map(t => t.id));
  assert.ok(list.some(t => t.id === 'event-flyer' && t.width === 1080 && t.height === 1350));
});

test('all 8 templates match on-screen createTemplate layer-for-layer (unbranded)', () => {
  for (const meta of TEMPLATES) {
    const onScreen = createTemplate(meta.id);
    const viaAgent = templateProjectForAgent(meta.id, { applyBrand: false });
    assert.deepEqual(stripIds(viaAgent), stripIds(onScreen), `${meta.id} unbranded parity`);
    assert.notDeepEqual(viaAgent.layers.map(l => l.id), onScreen.layers.map(l => l.id), 'fresh layer UUIDs');
  }
});

test('all 8 templates match on-screen createBrandedTemplate layer-for-layer when a personal brand kit exists', () => {
  for (const meta of TEMPLATES) {
    const onScreen = createBrandedTemplate(meta.id, BRAND_KIT);
    const viaAgent = templateProjectForAgent(meta.id, { brandKit: BRAND_KIT });
    assert.deepEqual(stripIds(viaAgent), stripIds(onScreen), `${meta.id} branded parity`);
    assert.ok(Object.values(viaAgent.images).some(img => img.src === LOGO_SRC), `${meta.id} includes owned brand logo`);
  }
});

test('custom title, applyBrand false override, untrusted template ID refusal and manifest/persona bindings', () => {
  const custom = templateProjectForAgent('event-flyer', { title: 'Autumn Meetup Flyer', brandKit: BRAND_KIT });
  assert.equal(custom.name, 'Autumn Meetup Flyer');
  assert.equal(custom.width, 1080);
  assert.equal(custom.height, 1350);

  const unbranded = templateProjectForAgent('event-flyer', { applyBrand: false, brandKit: BRAND_KIT });
  assert.deepEqual(stripIds(unbranded), stripIds(createTemplate('event-flyer')));

  for (const bad of ['', 'missing', '__proto__', 'constructor', 'toString']) {
    assert.throws(() => templateProjectForAgent(bad), /Choose an available image template/);
  }
  assert.throws(() => templateProjectForAgent('event-flyer', { title: 'x'.repeat(161) }), /too long/);

  const manifest = readFileSync(resolve(pkgDir, 'oshal-app.yaml'), 'utf8');
  const manifestVersion = manifest.match(/^version:\s*([^\s#]+)/m)?.[1];
  const contract = editingContract();
  assert.equal(contract.sourceVersion, manifestVersion);
  assert.equal(contract.templates.length, 8);
  assert.match(contract.conventions.templates, /create-list-templates.*create-from-template/);

  const persona = readFileSync(resolve(pkgDir, 'personas/create-editor.yaml'), 'utf8');
  assert.match(manifest, /name: create-list-templates/);
  assert.match(manifest, /apiEndpoint: GET \/api\/create\/templates/);
  assert.match(manifest, /name: create-from-template/);
  assert.match(manifest, /apiEndpoint: POST \/api\/create\/templates\/\{input\.id\}\/projects/);
  assert.match(persona, /create-list-templates: auto/);
  assert.match(persona, /create-from-template: ask/);
});
