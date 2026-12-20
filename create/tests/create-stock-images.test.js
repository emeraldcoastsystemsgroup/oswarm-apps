import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRegionEditMemoryPool } from './region-edit-memory-pool.mjs';
import { editingContract } from '../tools/editor/agent-tools.mjs';
import { STOCK_CATALOG, STOCK_CATEGORIES, STOCK_LICENSE, getStockItem, renderStockSvg, searchStockCatalog, stockAttribution } from '../tools/editor/stock-catalog.mjs';
import { applyOperation, createProject, exportLayerClipboard, pasteLayerClipboard, resizeProjectDocument, validateProject } from '../tools/editor/model.mjs';

const pkgRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = resolve(pkgRoot, '..');
if (!process.env.OSHAL_CORE_ROOT) process.env.OSHAL_CORE_ROOT = resolve(repoRoot, 'scripts/toolchain');
const requireTool = createRequire(resolve(repoRoot, 'scripts/toolchain/package.json'));
const yaml = requireTool('js-yaml');
const sharp = requireTool('sharp');
const { startApi } = await import('./project-api.fixture.mjs');

test('manifest, authorization.yaml, persona, and editingContract align for CREATE-TOOL-CREATE-22 stock tools', () => {
  const manifest = yaml.load(readFileSync(resolve(pkgRoot, 'oshal-app.yaml'), 'utf8'));
  const auth = yaml.load(readFileSync(resolve(pkgRoot, 'authorization.yaml'), 'utf8'));
  const persona = yaml.load(readFileSync(resolve(pkgRoot, 'personas/create-editor.yaml'), 'utf8'));
  const contract = editingContract();

  assert.equal(contract.sourceVersion, manifest.version);
  assert.match(contract.conventions.stockImages, /create-search-stock.*create-place-stock/);
  assert.equal(persona.authorizations['create-search-stock'], 'auto');
  assert.equal(persona.authorizations['create-place-stock'], 'ask');

  const searchTool = manifest.tools.find((t) => t.name === 'create-search-stock');
  const placeTool = manifest.tools.find((t) => t.name === 'create-place-stock');
  assert.equal(searchTool?.executor?.apiEndpoint, 'GET /api/create/stock');
  assert.equal(searchTool?.requiresApproval, false);
  assert.equal(placeTool?.executor?.apiEndpoint, 'POST /api/create/projects/{input.id}/place-stock');
  assert.equal(placeTool?.requiresApproval, true);
  assert.deepEqual(placeTool?.inputSchema?.required, ['id', 'stockId']);

  assert.deepEqual(auth.bindings.http.find((b) => b.id === 'search-stock')?.allOf, ['project.view']);
  assert.deepEqual(auth.bindings.http.find((b) => b.id === 'stock-preview')?.allOf, ['project.view']);
  assert.deepEqual(auth.bindings.http.find((b) => b.id === 'place-stock')?.allOf, ['project.view', 'project.read', 'project.change']);
  assert.deepEqual(auth.bindings.tools.find((b) => b.id === 'create-search-stock')?.allOf, ['project.view']);
  assert.deepEqual(auth.bindings.tools.find((b) => b.id === 'create-place-stock')?.allOf, ['project.view', 'project.read', 'project.change']);
});

test('stock catalog ships 18 CC0 visuals with standalone safe SVG and attribution survives validation, clipboard, and resize', () => {
  assert.equal(STOCK_CATALOG.length, 18);
  assert.equal(STOCK_CATEGORIES.length, 6);
  for (const item of STOCK_CATALOG) {
    assert.equal(getStockItem(item.id)?.id, item.id);
    const svg = renderStockSvg(item.id);
    assert.match(svg, /^<\?xml .*<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
    assert.doesNotMatch(svg.replace('xmlns="http://www.w3.org/2000/svg"', ''), /<script|javascript:|http:\/\/|https:\/\//i, `${item.id} SVG has zero scripts or external URLs`);
  }
  const coast = searchStockCatalog({ query: 'sunrise coastline' });
  assert.equal(coast.length, 1);
  assert.equal(coast[0].id, 'sunrise-coastline');
  assert.equal(coast[0].attribution.licenseCode, 'CC0-1.0');

  const assetSrc = '/api/create/project-assets/00000000-0000-4000-8000-0000000000aa';
  const attr = stockAttribution(STOCK_CATALOG[0]);
  let doc = createProject({ name: 'Attributed', width: 600, height: 400, background: '#ffffff' });
  doc = applyOperation(doc, {
    type: 'add',
    layer: { id: 'stk1', type: 'image', name: 'Sunrise Coastline', assetId: 'a1', x: 0, y: 0, w: 600, h: 400 },
    images: { a1: { src: assetSrc, width: 1200, height: 800, attribution: attr } },
  });
  const validated = validateProject(doc, { assetMode: 'reference' });
  assert.deepEqual(validated.images.a1.attribution, attr);

  // Clipboard cross-project paste preserves attribution
  const clip = exportLayerClipboard(validated, ['stk1']);
  const blank = createProject({ name: 'Target', width: 600, height: 400 });
  const pasted = pasteLayerClipboard(blank, clip);
  const pastedAssetId = pasted.project.layers[0].assetId;
  assert.deepEqual(pasted.project.images[pastedAssetId].attribution, attr);

  // Resize preserves attribution
  const resized = resizeProjectDocument(validated, 1080, 1080);
  assert.deepEqual(resized.images.a1.attribution, attr);

  // Rejects unsafe javascript: licenseUrl and empty required attribution fields
  const badUrl = structuredClone(validated);
  badUrl.images.a1.attribution.licenseUrl = 'javascript:alert(1)';
  assert.throws(() => validateProject(badUrl, { assetMode: 'reference' }), /https URL/);

  // Unattributed images omit attribution key cleanly
  const plain = structuredClone(validated);
  delete plain.images.a1.attribution;
  const plainOut = validateProject(plain, { assetMode: 'reference' });
  assert.equal(Object.hasOwn(plainOut.images.a1, 'attribution'), false);
});

test('GET /stock, GET /stock/:id/preview, and POST /projects/:id/place-stock enforce permissions, owner isolation, attribution persistence, undo, and raster export', async (t) => {
  const pool = createRegionEditMemoryPool();
  const api = await startApi(t, pool);

  // Search all, filter by query & category, reject invalid params
  const allRes = await api.call('/stock', 'GET');
  assert.equal(allRes.status, 200);
  assert.equal(allRes.body.count, 18);
  assert.equal(allRes.body.license.licenseCode, STOCK_LICENSE.licenseCode);

  const qRes = await api.call('/stock?query=mountain&category=landscapes', 'GET');
  assert.equal(qRes.status, 200);
  assert.equal(qRes.body.count, 1);
  assert.equal(qRes.body.items[0].id, 'emerald-mountain-ridge');

  assert.equal((await api.call('/stock?category=nonexistent', 'GET')).status, 400);
  assert.equal((await api.call('/stock?limit=999', 'GET')).status, 400);

  // Sandboxed SVG preview & 404 unknown
  const prevRes = await fetch(`${api.origin}/api/create/stock/sunrise-coastline/preview`, { headers: { 'x-fixture-actor': 'alice' } });
  assert.equal(prevRes.status, 200);
  assert.match(prevRes.headers.get('content-type') || '', /image\/svg\+xml/);
  assert.equal(prevRes.headers.get('content-security-policy'), 'sandbox');
  assert.equal(prevRes.headers.get('x-content-type-options'), 'nosniff');
  assert.match(await prevRes.text(), /<svg /);
  assert.equal((await api.call('/stock/does-not-exist/preview', 'GET')).status, 404);

  // Create owned project and place a stock image via POST /projects/:id/place-stock
  const baseDoc = createProject({ name: 'Poster', width: 640, height: 480, background: '#ffffff' });
  const created = await api.call('/projects', 'POST', { title: 'Poster', document: baseDoc });
  assert.equal(created.status, 201);
  const pid = created.body.project.id;

  const placed = await api.call(`/projects/${pid}/place-stock`, 'POST', {
    id: pid, stockId: 'sunrise-coastline', baseRevision: 1, fit: 'cover',
  });
  assert.equal(placed.status, 201, JSON.stringify(placed.body));
  assert.equal(placed.body.project.revision, 2);
  assert.equal(placed.body.attribution.licenseCode, 'CC0-1.0');
  assert.equal(placed.body.attribution.catalogId, 'sunrise-coastline');
  assert.match(placed.body.asset.src, /^\/api\/create\/project-assets\/[a-f0-9-]{36}$/);

  const savedLayer = placed.body.project.document.layers.find((l) => l.id === placed.body.layerId);
  assert.equal(savedLayer?.name, 'Sunrise Coastline');
  const savedImageMeta = placed.body.project.document.images[savedLayer.assetId];
  assert.deepEqual(savedImageMeta.attribution, placed.body.attribution);

  // Asset bytes are genuine PNG rasterized at exact 1200x800 dimensions
  const assetBytes = Buffer.from(await (await fetch(`${api.origin}${placed.body.asset.src}`, { headers: { 'x-fixture-actor': 'alice' } })).arrayBuffer());
  const meta = await sharp(assetBytes).metadata();
  assert.equal(meta.format, 'png');
  assert.equal(meta.width, 1200);
  assert.equal(meta.height, 800);

  // Stale baseRevision -> 409; unknown stock -> 404; bad id mismatch -> 400
  assert.equal((await api.call(`/projects/${pid}/place-stock`, 'POST', { stockId: 'sunrise-coastline', baseRevision: 1 })).status, 409);
  assert.equal((await api.call(`/projects/${pid}/place-stock`, 'POST', { stockId: 'missing-stock' })).status, 404);
  assert.equal((await api.call(`/projects/${pid}/place-stock`, 'POST', { id: '00000000-0000-4000-8000-000000000009', stockId: 'sunrise-coastline' })).status, 400);

  // Owner isolation: bob cannot place onto alice's project OR read alice's stock asset
  const foreignPlace = await api.call(`/projects/${pid}/place-stock`, 'POST', { stockId: 'sunrise-coastline' }, 'bob');
  assert.equal(foreignPlace.status, 404);
  const foreignAsset = await fetch(`${api.origin}${placed.body.asset.src}`, { headers: { 'x-fixture-actor': 'bob' } });
  assert.equal(foreignAsset.status, 404);

  // Export PNG includes rendered colored stock pixels (not blank white)
  const exp = await fetch(`${api.origin}/api/create/projects/${pid}/export-image?format=png`, { headers: { 'x-fixture-actor': 'alice' } });
  assert.equal(exp.status, 200);
  const expBuf = Buffer.from(await exp.arrayBuffer());
  const { data } = await sharp(expBuf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let nonWhite = 0;
  for (let i = 0; i < data.length; i += 4) if (data[i] < 245 || data[i + 1] < 245 || data[i + 2] < 245) nonWhite++;
  assert.ok(nonWhite > 50000, `expected rich stock artwork pixels in PNG export, got ${nonWhite}`);

  // Single-step undo via revisions/restore brings back revision 1 (zero layers)
  const undone = await api.call(`/projects/${pid}/revisions/restore`, 'POST', { baseRevision: 2 });
  assert.equal(undone.status, 201);
  assert.equal(undone.body.project.document.layers.length, 0);

  // Permission enforcement: missing project.change refused 403
  const roApi = await startApi(t, createRegionEditMemoryPool(), { denied: ['project.change'] });
  const roRes = await roApi.call(`/projects/${pid}/place-stock`, 'POST', { stockId: 'sunrise-coastline' });
  assert.equal(roRes.status, 403);
});
