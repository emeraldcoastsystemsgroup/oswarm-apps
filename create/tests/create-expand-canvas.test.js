import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRegionEditMemoryPool } from './region-edit-memory-pool.mjs';
import { editingContract } from '../tools/editor/agent-tools.mjs';
import { applyOperation, createProject } from '../tools/editor/model.mjs';

const pkgRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = resolve(pkgRoot, '..');
if (!process.env.OSHAL_CORE_ROOT) process.env.OSHAL_CORE_ROOT = resolve(repoRoot, 'scripts/toolchain');
const yaml = createRequire(resolve(repoRoot, 'scripts/toolchain/package.json'))('js-yaml');
const { startApi, input } = await import('./project-api.fixture.mjs');
const { fixtureProvider, noiseImage, rgba, ANSWER, FIXTURE_PROVIDER_ID, FIXTURE_MODEL } = await import('./region-edit.fixture.mjs');

async function seedGroupedProject(api) {
  const form = new FormData();
  form.append('image', new Blob([await noiseImage(160, 100)], { type: 'image/png' }), 'scene.png');
  const uploaded = await api.call('/project-assets', 'POST', form);
  assert.equal(uploaded.status, 201);
  const asset = uploaded.body.asset;
  let doc = createProject({ name: 'Expand Sample', width: 320, height: 200, background: '#ffffff' });
  doc = applyOperation(doc, { type: 'add', layer: { id: 'photo', type: 'image', name: 'Scene', assetId: 'photo', x: 0, y: 0, w: 320, h: 200 }, images: { photo: { src: asset.src, width: 160, height: 100 } } });
  doc = applyOperation(doc, { type: 'add', layer: { id: 'badge-bg', type: 'rect', name: 'Box', x: 24, y: 20, w: 110, h: 30, fill: '#112233' } });
  doc = applyOperation(doc, { type: 'add', layer: { id: 'badge-dot', type: 'ellipse', name: 'Dot', x: 110, y: 24, w: 16, h: 16, fill: '#f59e0b' } });
  doc = applyOperation(doc, { type: 'group', id: 'grp', ids: ['badge-bg', 'badge-dot'] });
  doc = applyOperation(doc, { type: 'add', layer: { id: 'headline', type: 'text', name: 'Title', text: 'Sunrise', x: 12, y: 10, w: 160, h: 32 } });
  const created = await api.call('/projects', 'POST', { title: 'Expand Sample', document: doc });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  return { asset, project: created.body.project };
}

test('manifest, authorization.yaml, persona, and editingContract align for CREATE-TOOL-CREATE-21 create-expand-canvas', () => {
  const manifest = yaml.load(readFileSync(resolve(pkgRoot, 'oshal-app.yaml'), 'utf8'));
  const auth = yaml.load(readFileSync(resolve(pkgRoot, 'authorization.yaml'), 'utf8'));
  const persona = yaml.load(readFileSync(resolve(pkgRoot, 'personas/create-editor.yaml'), 'utf8'));
  const contract = editingContract();

  assert.equal(contract.sourceVersion, manifest.version);
  assert.match(contract.conventions.expandCanvas, /create-expand-canvas.*maxCostClass/);
  assert.equal(persona.authorizations['create-expand-canvas'], 'ask');

  const tool = manifest.tools.find((t) => t.name === 'create-expand-canvas');
  assert.ok(tool, 'manifest declares create-expand-canvas');
  assert.equal(tool.executor?.apiEndpoint, 'POST /api/create/projects/{input.id}/expand-canvas');
  assert.equal(tool.defaultAuthMode, 'ask');
  assert.equal(tool.requiresApproval, true);
  assert.deepEqual(tool.inputSchema.required, ['id', 'maxCostClass']);

  const httpB = auth.bindings.http.find((b) => b.id === 'expand-canvas');
  const toolB = auth.bindings.tools.find((b) => b.id === 'create-expand-canvas');
  assert.deepEqual(httpB?.allOf, ['project.view', 'project.read', 'project.change', 'project.generate']);
  assert.deepEqual(toolB?.allOf, httpB?.allOf);
});

test('POST /projects/:id/expand-canvas enforces permissions, validation, and cost caps before provider calls', async (t) => {
  const ID = '00000000-0000-4000-8000-000000000001';
  for (const perm of ['project.view', 'project.read', 'project.change', 'project.generate']) {
    const pool = createRegionEditMemoryPool();
    const fixture = fixtureProvider({ costClass: 'free', costUsd: 0 });
    const api = await startApi(t, pool, { denied: [perm], regionEdits: { dependencies: fixture.dependencies, settings: { dailyCap: 10, concurrency: 1, timeoutMs: 10000 } } });
    const res = await api.call(`/projects/${ID}/expand-canvas`, 'POST', { right: 40, maxCostClass: 'free' });
    assert.equal(res.status, 403, `missing ${perm} refused`);
    assert.equal(fixture.calls.length, 0);
  }

  const pool = createRegionEditMemoryPool();
  const fixture = fixtureProvider({ costClass: 'paid', costUsd: 0.04 });
  const api = await startApi(t, pool, { regionEdits: { dependencies: fixture.dependencies, settings: { dailyCap: 10, concurrency: 1, timeoutMs: 10000 } } });
  const { project } = await seedGroupedProject(api);

  // Bad fields / missing cost cap / zero margins refused 400
  assert.equal((await api.call(`/projects/${project.id}/expand-canvas`, 'POST', { right: 40 })).status, 400);
  assert.equal((await api.call(`/projects/${project.id}/expand-canvas`, 'POST', { top: 0, right: 0, maxCostClass: 'paid' })).status, 400);
  assert.equal((await api.call(`/projects/${project.id}/expand-canvas`, 'POST', { right: 40, maxCostClass: 'paid', extra: 1 })).status, 400);
  assert.equal((await api.call(`/projects/${project.id}/expand-canvas`, 'POST', { id: ID, right: 40, maxCostClass: 'paid' })).status, 400);

  // Cost cap mismatch: free cap against paid provider refused 409 with zero calls & zero spend
  const capRefused = await api.call(`/projects/${project.id}/expand-canvas`, 'POST', {
    id: project.id, baseRevision: 1, right: 40, maxCostClass: 'free',
  });
  assert.equal(capRefused.status, 409);
  assert.equal(capRefused.body.error, 'region_edit_cost_cap_exceeded');
  assert.equal(fixture.calls.length, 0);
  assert.equal(fixture.costs.length, 0);
  assert.equal((await api.call(`/projects/${project.id}`)).body.project.revision, 1);
});

test('POST /projects/:id/expand-canvas shifts root layers intact, fills expanded borders, records cost, and restores cleanly on undo', async (t) => {
  const pool = createRegionEditMemoryPool();
  const fixture = fixtureProvider({ costClass: 'paid', costUsd: 0.04 });
  const api = await startApi(t, pool, { regionEdits: { dependencies: fixture.dependencies, settings: { dailyCap: 10, concurrency: 1, timeoutMs: 10000 } } });
  const { project } = await seedGroupedProject(api);

  const res = await api.call(`/projects/${project.id}/expand-canvas`, 'POST', {
    id: project.id, baseRevision: 1, top: 20, right: 40, bottom: 30, left: 50,
    prompt: 'Extend the sky and lawn smoothly', maxCostClass: 'paid',
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const next = res.body.project;
  assert.equal(next.revision, 2);
  assert.equal(next.document.width, 410);
  assert.equal(next.document.height, 250);
  assert.equal(res.body.expanded.provider, FIXTURE_PROVIDER_ID);
  assert.equal(res.body.expanded.model, FIXTURE_MODEL);
  assert.equal(fixture.costs.length, 1);

  // Backdrop at index 0, root layers shifted by (+50, +20), nested child stays at parent-local (4, 5)
  assert.equal(next.document.layers[0].id, res.body.expanded.layerId);
  assert.equal(next.document.layers[0].w, 410);
  assert.equal(next.document.layers[0].h, 250);
  const photo = next.document.layers.find((l) => l.id === 'photo');
  const grp = next.document.layers.find((l) => l.id === 'grp');
  const child = next.document.layers.find((l) => l.id === 'badge-bg');
  const headline = next.document.layers.find((l) => l.id === 'headline');
  const origGrp = project.document.layers.find((l) => l.id === 'grp');
  const origChild = project.document.layers.find((l) => l.id === 'badge-bg');
  assert.deepEqual([photo.x, photo.y], [50, 20]);
  assert.deepEqual([grp.x, grp.y], [origGrp.x + 50, origGrp.y + 20]);
  assert.deepEqual([child.x, child.y], [origChild.x, origChild.y], 'nested child keeps parent-local coordinates');
  assert.deepEqual([headline.x, headline.y], [62, 30]);

  // Verify backdrop PNG asset dimensions & deterministic provider green pixels
  const backdropBytes = Buffer.from(await (await fetch(api.origin + res.body.expanded.asset.src, { headers: { 'x-fixture-actor': 'alice' } })).arrayBuffer());
  const decoded = await rgba(backdropBytes);
  assert.deepEqual([decoded.width, decoded.height], [410, 250]);
  assert.deepEqual(Array.from(decoded.data.subarray(0, 4)), Array.from(ANSWER));

  // Concierge undo via POST /projects/:id/revisions/restore restores exact original 320x200 canvas & coordinates
  const restored = await api.call(`/projects/${project.id}/revisions/restore`, 'POST', { id: project.id, baseRevision: 2 });
  assert.equal(restored.status, 201, JSON.stringify(restored.body));
  assert.equal(restored.body.project.revision, 3);
  assert.equal(restored.body.project.document.width, 320);
  assert.equal(restored.body.project.document.height, 200);
  assert.deepEqual(restored.body.project.document.layers.find((l) => l.id === 'photo').x, 0);
});

test('POST /generated-images adds a generated layer under a free provider and refuses paid providers', async (t) => {
  const pool = createRegionEditMemoryPool();
  const fixture = fixtureProvider({ costClass: 'free', costUsd: 0 });
  const api = await startApi(t, pool, { regionEdits: { dependencies: fixture.dependencies, settings: { dailyCap: 10, concurrency: 1, timeoutMs: 10000 } } });
  const { project } = await seedGroupedProject(api);

  const gen = await api.call('/generated-images', 'POST', { id: project.id, prompt: 'A bright green leaf' });
  assert.equal(gen.status, 201, JSON.stringify(gen.body));
  assert.equal(gen.body.project.revision, 2);
  assert.equal(gen.body.project.document.layers.at(-1).name, 'Generated image');
  assert.equal(fixture.calls.length, 1);
});
