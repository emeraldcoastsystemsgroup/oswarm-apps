import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRegionEditMemoryPool } from './region-edit-memory-pool.mjs';
import { selectionFromCanvas } from '../tools/editor/region-select.mjs';
import { editingContract } from '../tools/editor/agent-tools.mjs';
const pkgRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = resolve(pkgRoot, '..');
if (!process.env.OSHAL_CORE_ROOT) process.env.OSHAL_CORE_ROOT = resolve(repoRoot, 'scripts/toolchain');
const yaml = createRequire(resolve(repoRoot, 'scripts/toolchain/package.json'))('js-yaml');
const { startApi, input, loadCompiled } = await import('./project-api.fixture.mjs');
const { fixtureProvider, noiseImage, rgba, waitForEdit, whenHeld, ANSWER, FIXTURE_PROVIDER_ID, FIXTURE_MODEL } = await import('./region-edit.fixture.mjs');
const { regionMask } = loadCompiled('create-region-edit-composite.js');

const REGION_TOOLS = [
  { name: 'create-region-edit-provider', authMode: 'auto', approval: false, endpoint: 'GET /api/create/region-edit-provider', perms: ['project.view', 'project.read', 'project.generate'] },
  { name: 'create-propose-region-edit', authMode: 'ask', approval: true, endpoint: 'POST /api/create/projects/{input.id}/region-edits', perms: ['project.view', 'project.read', 'project.generate'] },
  { name: 'create-read-region-edit', authMode: 'auto', approval: false, endpoint: 'GET /api/create/projects/{input.id}/region-edits/{input.edit}', perms: ['project.view', 'project.read'] },
  { name: 'create-accept-region-edit', authMode: 'ask', approval: true, endpoint: 'POST /api/create/projects/{input.id}/region-edits/{input.edit}/accept', perms: ['project.view', 'project.change'] },
  { name: 'create-reject-region-edit', authMode: 'ask', approval: true, endpoint: 'POST /api/create/projects/{input.id}/region-edits/{input.edit}/reject', perms: ['project.view', 'project.read', 'project.generate'] },
  { name: 'create-cancel-region-edit', authMode: 'ask', approval: true, endpoint: 'POST /api/create/projects/{input.id}/region-edits/{input.edit}/cancel', perms: ['project.view', 'project.read', 'project.generate'] },
];

async function seedProjectWithPhoto(api, actor = 'alice') {
  const form = new FormData();
  form.append('image', new Blob([await noiseImage(160, 100)], { type: 'image/png' }), 'cup-photo.png');
  const uploaded = await api.call('/project-assets', 'POST', form, actor);
  assert.equal(uploaded.status, 201, JSON.stringify(uploaded.body));
  const asset = uploaded.body.asset;
  const layers = [
    { id: 'photo', type: 'image', name: 'Cup Photo', assetId: 'photo', x: 0, y: 0, w: 320, h: 200 },
    { id: 'title', type: 'text', name: 'Caption', text: 'Morning coffee', x: 12, y: 12, w: 220, h: 40 },
  ];
  const created = await api.call('/projects', 'POST', input('Cup Replacement', { photo: { src: asset.src, width: 160, height: 100 } }, layers), actor);
  assert.equal(created.status, 201, JSON.stringify(created.body));
  return { asset, project: created.body.project };
}

test('manifest, authorization.yaml, persona, and editingContract align for all six CREATE-TOOL-CREATE-09 concierge tools', () => {
  const manifest = yaml.load(readFileSync(resolve(pkgRoot, 'oshal-app.yaml'), 'utf8'));
  const auth = yaml.load(readFileSync(resolve(pkgRoot, 'authorization.yaml'), 'utf8'));
  const persona = yaml.load(readFileSync(resolve(pkgRoot, 'personas/create-editor.yaml'), 'utf8'));
  const contract = editingContract();

  assert.equal(contract.sourceVersion, manifest.version, 'editingContract sourceVersion matches manifest');
  assert.match(contract.conventions.regionEdit, /create-region-edit-provider.*create-propose-region-edit.*maxCostClass/);
  assert.doesNotMatch(persona.perspective, /not a tool granted to you/i);

  for (const spec of REGION_TOOLS) {
    const tool = manifest.tools.find((t) => t.name === spec.name);
    assert.ok(tool, `manifest declares ${spec.name}`);
    assert.equal(tool.executor?.apiEndpoint, spec.endpoint);
    assert.equal(tool.defaultAuthMode, spec.authMode);
    assert.equal(tool.requiresApproval, spec.approval);
    assert.equal(persona.authorizations[spec.name], spec.authMode, `persona authorizes ${spec.name} as ${spec.authMode}`);
    const binding = auth.bindings.tools.find((b) => b.id === spec.name);
    assert.ok(binding, `authorization.yaml binds ${spec.name}`);
    assert.deepEqual(binding.allOf, spec.perms);
  }
  const propose = manifest.tools.find((t) => t.name === 'create-propose-region-edit');
  assert.ok(propose.inputSchema.required.includes('maxCostClass'), 'concierge proposal requires explicit maxCostClass cost consent');
  assert.deepEqual(propose.inputSchema.properties.maxCostClass.enum, ['free', 'paid']);
});

test('concierge flow: provider cost check -> active drawn region -> propose -> unchanged project -> accept modifies only region pixels', async (t) => {
  const pool = createRegionEditMemoryPool();
  const fixture = fixtureProvider({ costClass: 'paid', costUsd: 0.04 });
  const api = await startApi(t, pool, { regionEdits: { dependencies: fixture.dependencies, settings: { dailyCap: 10, concurrency: 1, timeoutMs: 10000 } } });
  const { asset, project } = await seedProjectWithPhoto(api);

  // 1. Read-only provider cost check (never generates)
  const prov = await api.call('/region-edit-provider');
  assert.equal(prov.status, 200);
  assert.deepEqual(prov.body, { configured: true, provider: FIXTURE_PROVIDER_ID, costClass: 'paid', dailyCap: 10, costConsentVersion: 1 });
  assert.equal(fixture.calls.length, 0);

  // 2. Editor syncs drawn region around the cup -> concierge reads it via create-read-region
  const selection = selectionFromCanvas(project.document, 'photo', [{ x: 80, y: 40 }, { x: 220, y: 40 }, { x: 220, y: 160 }, { x: 80, y: 160 }]);
  assert.equal((await api.call(`/projects/${project.id}/active-region`, 'PUT', { selection })).status, 200);
  const readRegion = await api.call(`/projects/${project.id}/active-region`);
  assert.equal(readRegion.status, 200);
  assert.equal(readRegion.body.active, true);
  assert.equal(readRegion.body.ready, true);

  // 3. Concierge proposes region edit with forwarded { id, sourceRevision, useActiveRegion: true, instruction, maxCostClass }
  const proposed = await api.call(`/projects/${project.id}/region-edits`, 'POST', {
    id: project.id,
    sourceRevision: project.revision,
    useActiveRegion: true,
    instruction: 'Replace this cup with a potted plant',
    maxCostClass: prov.body.costClass,
  });
  assert.equal(proposed.status, 202, JSON.stringify(proposed.body));
  const edit = await waitForEdit(api.call, `/projects/${project.id}/region-edits/${proposed.body.edit.id}`);
  assert.equal(edit.status, 'ready');
  assert.equal(edit.provider, FIXTURE_PROVIDER_ID);
  assert.equal(edit.model, FIXTURE_MODEL);
  assert.equal(edit.costUsd, 0.04);
  assert.ok(edit.resultAsset?.src.startsWith('/api/create/project-assets/'));

  // 4. Project MUST stay completely unchanged at revision 1 until accepted
  const beforeAccept = await api.call(`/projects/${project.id}`);
  assert.equal(beforeAccept.body.project.revision, 1);
  assert.deepEqual(beforeAccept.body.project.document, project.document);

  // 5. Concierge accepts with forwarded { id, edit, baseRevision } -> immutable revision 2
  const accepted = await api.call(`/projects/${project.id}/region-edits/${edit.id}/accept`, 'POST', {
    id: project.id,
    edit: edit.id,
    baseRevision: 1,
  });
  assert.equal(accepted.status, 201, JSON.stringify(accepted.body));
  assert.equal(accepted.body.project.revision, 2);
  const nextPhoto = accepted.body.project.document.layers.find((l) => l.id === 'photo');
  assert.equal(accepted.body.project.document.images[nextPhoto.assetId].src, edit.resultAsset.src);
  assert.deepEqual(accepted.body.project.document.layers.find((l) => l.id === 'title'), project.document.layers.find((l) => l.id === 'title'));

  // 6. Verify pixel-exact containment: outside pixels untouched, inside pixels replaced with ANSWER
  const beforeBytes = Buffer.from(await (await fetch(api.origin + asset.src, { headers: { 'x-fixture-actor': 'alice' } })).arrayBuffer());
  const afterBytes = Buffer.from(await (await fetch(api.origin + edit.resultAsset.src, { headers: { 'x-fixture-actor': 'alice' } })).arrayBuffer());
  const [beforePx, afterPx, mask] = [await rgba(beforeBytes), await rgba(afterBytes), await regionMask(selection)];
  let outsideChanged = 0, insideMatched = 0;
  for (let i = 0; i < mask.length; i++) {
    const a = beforePx.data.subarray(i * 4, i * 4 + 4), b = afterPx.data.subarray(i * 4, i * 4 + 4);
    if (!mask[i] && !a.equals(b)) outsideChanged++;
    if (mask[i] === 255 && Buffer.from(ANSWER).equals(b)) insideMatched++;
  }
  assert.equal(outsideChanged, 0, 'zero pixels changed outside selected region');
  assert.ok(insideMatched > 1000, 'pixels inside region replaced with provider output');
});

test('concierge reject, cancel, cost-cap refusal, id mismatch, and missing active region leave project unchanged', async (t) => {
  const pool = createRegionEditMemoryPool();
  const fixture = fixtureProvider({ costClass: 'paid', costUsd: 0.04 });
  const api = await startApi(t, pool, { regionEdits: { dependencies: fixture.dependencies, settings: { dailyCap: 10, concurrency: 1, timeoutMs: 10000 } } });
  const { project } = await seedProjectWithPhoto(api);

  // Missing active region when useActiveRegion: true fails with 400 invalid_region_selection
  const noReg = await api.call(`/projects/${project.id}/region-edits`, 'POST', {
    id: project.id, sourceRevision: 1, useActiveRegion: true, instruction: 'Plant', maxCostClass: 'paid',
  });
  assert.equal(noReg.status, 400);
  assert.equal(noReg.body.error, 'invalid_region_selection');

  const selection = selectionFromCanvas(project.document, 'photo', [{ x: 60, y: 40 }, { x: 180, y: 40 }, { x: 180, y: 140 }, { x: 60, y: 140 }]);
  assert.equal((await api.call(`/projects/${project.id}/active-region`, 'PUT', { selection })).status, 200);

  // Mismatched body.id is refused 400 before work
  const badId = await api.call(`/projects/${project.id}/region-edits`, 'POST', {
    id: '00000000-0000-4000-8000-000000000999', sourceRevision: 1, useActiveRegion: true, instruction: 'Plant', maxCostClass: 'paid',
  });
  assert.equal(badId.status, 400);

  // Cost-cap refusal: free maxCostClass against paid provider fails with region_edit_cost_cap_exceeded and zero provider calls
  const capped = await api.call(`/projects/${project.id}/region-edits`, 'POST', {
    id: project.id, sourceRevision: 1, useActiveRegion: true, instruction: 'Plant', maxCostClass: 'free',
  });
  assert.equal(capped.status, 202);
  const failedCap = await waitForEdit(api.call, `/projects/${project.id}/region-edits/${capped.body.edit.id}`);
  assert.equal(failedCap.status, 'failed');
  assert.equal(failedCap.error, 'region_edit_cost_cap_exceeded');
  assert.equal(fixture.calls.length, 0);

  // Reject path with forwarded { id, edit } leaves project untouched
  const p2 = await api.call(`/projects/${project.id}/region-edits`, 'POST', {
    id: project.id, sourceRevision: 1, useActiveRegion: true, instruction: 'Plant', maxCostClass: 'paid',
  });
  const ready = await waitForEdit(api.call, `/projects/${project.id}/region-edits/${p2.body.edit.id}`);
  assert.equal(ready.status, 'ready');
  const rejected = await api.call(`/projects/${project.id}/region-edits/${ready.id}/reject`, 'POST', { id: project.id, edit: ready.id });
  assert.equal(rejected.status, 200);
  assert.equal(rejected.body.edit.status, 'rejected');

  // Cancel path while generating with forwarded { id, edit } leaves project untouched
  fixture.setMode('hold');
  t.after(() => fixture.release());
  const p3 = await api.call(`/projects/${project.id}/region-edits`, 'POST', {
    id: project.id, sourceRevision: 1, useActiveRegion: true, instruction: 'Hold plant', maxCostClass: 'paid',
  });
  await whenHeld(fixture);
  const cancelled = await api.call(`/projects/${project.id}/region-edits/${p3.body.edit.id}/cancel`, 'POST', { id: project.id, edit: p3.body.edit.id });
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.body.edit.status, 'cancelled');
  fixture.release();

  assert.equal((await api.call(`/projects/${project.id}`)).body.project.revision, 1, 'project remained at revision 1 across cap-fail, reject, and cancel');
});
