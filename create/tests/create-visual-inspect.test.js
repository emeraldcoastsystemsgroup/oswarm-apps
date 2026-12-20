import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRegionEditMemoryPool } from './region-edit-memory-pool.mjs';
import { editingContract } from '../tools/editor/agent-tools.mjs';
import { applyOperation, createProject } from '../tools/editor/model.mjs';
import { contrastRatio, relativeLuminance } from '../tools/editor/visual-inspect.mjs';

const pkgRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = resolve(pkgRoot, '..');
if (!process.env.OSHAL_CORE_ROOT) process.env.OSHAL_CORE_ROOT = resolve(repoRoot, 'scripts/toolchain');
const requireTool = createRequire(resolve(repoRoot, 'scripts/toolchain/package.json'));
const yaml = requireTool('js-yaml');
const sharp = requireTool('sharp');
const { startApi } = await import('./project-api.fixture.mjs');

async function makeSolidPhotoPng(width, height, rgb) {
  return sharp({ create: { width, height, channels: 4, background: { r: rgb[0], g: rgb[1], b: rgb[2], alpha: 1 } } }).png().toBuffer();
}

async function seedPhotoHeadlineProject(api, title, photoRgb, headlineHex, extraLayerPatch = {}) {
  const form = new FormData();
  form.append('image', new Blob([await makeSolidPhotoPng(320, 200, photoRgb)], { type: 'image/png' }), 'photo.png');
  const uploaded = await api.call('/project-assets', 'POST', form);
  assert.equal(uploaded.status, 201);
  const asset = uploaded.body.asset;
  let doc = createProject({ name: title, width: 800, height: 500, background: '#ffffff' });
  doc = applyOperation(doc, {
    type: 'add',
    layer: { id: 'bg-photo', type: 'image', name: 'Hero Photo', assetId: 'hero', x: 0, y: 0, w: 800, h: 500 },
    images: { hero: { src: asset.src, width: 320, height: 200 } },
  });
  doc = applyOperation(doc, {
    type: 'add',
    layer: {
      id: 'headline', type: 'text', name: 'Headline', text: 'Summer Gala',
      x: 80, y: 180, w: 640, h: 90, fontSize: 56, fontWeight: 700, fill: headlineHex, ...extraLayerPatch,
    },
  });
  const created = await api.call('/projects', 'POST', { title, document: doc });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  return created.body.project;
}

test('manifest, authorization.yaml, persona, and editingContract align for CREATE-TOOL-CREATE-28 create-inspect-visual', () => {
  const manifest = yaml.load(readFileSync(resolve(pkgRoot, 'oshal-app.yaml'), 'utf8'));
  const auth = yaml.load(readFileSync(resolve(pkgRoot, 'authorization.yaml'), 'utf8'));
  const persona = yaml.load(readFileSync(resolve(pkgRoot, 'personas/create-editor.yaml'), 'utf8'));
  const contract = editingContract();

  assert.equal(contract.sourceVersion, manifest.version);
  assert.match(contract.conventions.visualInspect, /create-inspect-visual.*consent: true/);
  assert.equal(persona.authorizations['create-inspect-visual'], 'ask');

  const tool = manifest.tools.find((t) => t.name === 'create-inspect-visual');
  assert.equal(tool?.executor?.apiEndpoint, 'POST /api/create/projects/{input.id}/visual-inspect');
  assert.equal(tool?.defaultAuthMode, 'ask');
  assert.equal(tool?.requiresApproval, true);
  assert.deepEqual(tool?.inputSchema?.required, ['id', 'consent']);

  assert.deepEqual(auth.bindings.http.find((b) => b.id === 'visual-inspect')?.allOf, ['project.view', 'project.read']);
  assert.deepEqual(auth.bindings.tools.find((b) => b.id === 'create-inspect-visual')?.allOf, ['project.view', 'project.read']);

  // Verify W3C WCAG 2.1 contrast endpoints (black vs white = 21:1, identical = 1:1)
  assert.equal(Math.round(contrastRatio(relativeLuminance(255, 255, 255), relativeLuminance(0, 0, 0)) * 10) / 10, 21);
  assert.equal(contrastRatio(relativeLuminance(128, 128, 128), relativeLuminance(128, 128, 128)), 1);
});

test('POST /projects/:id/visual-inspect flips accurately between legible and illegible photo-behind-headline fixtures, requires consent, and enforces isolation', async (t) => {
  const pool = createRegionEditMemoryPool();
  const api = await startApi(t, pool);

  // Fixture 1 (Legible): White #ffffff headline over deep navy #0f172a photo
  const legible = await seedPhotoHeadlineProject(api, 'Legible Poster', [15, 23, 42], '#ffffff');
  // Fixture 2 (Illegible): Light gray #e5e7eb headline over bright snow #f1f5f9 photo
  const illegible = await seedPhotoHeadlineProject(api, 'Illegible Poster', [241, 245, 249], '#e5e7eb');

  // Strict consent enforcement: missing or false consent refused 400
  const noConsent = await api.call(`/projects/${legible.id}/visual-inspect`, 'POST', { question: 'Is the headline readable over the photo?' });
  assert.equal(noConsent.status, 400);
  assert.equal(noConsent.body.error, 'visual_inspect_consent_required');
  const falseConsent = await api.call(`/projects/${legible.id}/visual-inspect`, 'POST', { consent: false });
  assert.equal(falseConsent.status, 400);

  // Ask the exact Done-When question on the LEGIBLE fixture
  const resLegible = await api.call(`/projects/${legible.id}/visual-inspect`, 'POST', {
    id: legible.id, consent: true, question: 'is the headline readable over the photo?', maxDimension: 400,
  });
  assert.equal(resLegible.status, 200, JSON.stringify(resLegible.body));
  assert.equal(resLegible.body.consentVerified, true);
  assert.equal(resLegible.body.headlineReadable, true);
  assert.equal(resLegible.body.overallReadable, true);
  assert.match(resLegible.body.answer, /^Yes — the headline "Summer Gala" is readable/);
  assert.ok(resLegible.body.textReadability[0].contrastRatio >= 15, `expected high contrast >=15:1, got ${resLegible.body.textReadability[0].contrastRatio}`);
  assert.equal(resLegible.body.textReadability[0].wcagAA, true);
  assert.ok(resLegible.body.renderedDimensions.width <= 400 && resLegible.body.renderedDimensions.height <= 400);
  assert.match(resLegible.body.renderSnapshot.dataUrl, /^data:image\/png;base64,/);
  const decodedMeta = await sharp(Buffer.from(resLegible.body.renderSnapshot.dataUrl.split(',')[1], 'base64')).metadata();
  assert.equal(decodedMeta.format, 'png');
  assert.equal(decodedMeta.width, resLegible.body.renderedDimensions.width);

  // Ask the EXACT SAME question on the ILLEGIBLE fixture — answer MUST flip to No!
  const resIllegible = await api.call(`/projects/${illegible.id}/visual-inspect`, 'POST', {
    id: illegible.id, consent: true, question: 'is the headline readable over the photo?', maxDimension: 400,
  });
  assert.equal(resIllegible.status, 200, JSON.stringify(resIllegible.body));
  assert.equal(resIllegible.body.headlineReadable, false);
  assert.equal(resIllegible.body.overallReadable, false);
  assert.match(resIllegible.body.answer, /^No — the headline "Summer Gala" is not readable/);
  assert.ok(resIllegible.body.textReadability[0].contrastRatio < 1.5, `expected low contrast <1.5:1, got ${resIllegible.body.textReadability[0].contrastRatio}`);
  assert.equal(resIllegible.body.textReadability[0].wcagAA, false);
  assert.equal(resIllegible.body.issues.length, 1);

  // Project revision stays strictly unchanged (inspection never mutates!)
  const afterRead = await api.call(`/projects/${legible.id}`, 'GET');
  assert.equal(afterRead.body.project.revision, 1);

  // Owner isolation & permission enforcement & validation guards
  assert.equal((await api.call(`/projects/${legible.id}/visual-inspect`, 'POST', { consent: true }, 'bob')).status, 404);
  assert.equal((await api.call(`/projects/${legible.id}/visual-inspect`, 'POST', { consent: true, baseRevision: 99 })).status, 409);
  assert.equal((await api.call(`/projects/${legible.id}/visual-inspect`, 'POST', { consent: true, maxDimension: 4096 })).status, 400);

  const noReadApi = await startApi(t, createRegionEditMemoryPool(), { denied: ['project.read'] });
  assert.equal((await noReadApi.call(`/projects/${legible.id}/visual-inspect`, 'POST', { consent: true })).status, 403);
});
