import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import { startApi, emptyPool, input, actors, imageBody } from './project-api.fixture.mjs';

const ID = '00000000-0000-4000-8000-000000000001';

test('missing and inactive verified actors cannot use request identity claims or touch persistence', async t => {
  const pool = emptyPool(), api = await startApi(t, pool);
  for (const actor of ['missing', 'inactive']) {
    const result = await api.call('/projects', 'GET', undefined, actor, { 'x-oshal-caller-sub': 'alice', 'x-owner-issuer': actors.alice.issuer });
    assert.equal(result.status, 401); assert.match(result.headers.get('cache-control'), /no-store/);
  }
  assert.equal(pool.queries.length, 0);
});

test('every named write and export permission is enforced before work', async t => {
  const pool = emptyPool(), api = await startApi(t, pool, { denied: ['project.create', 'project.change', 'project.delete', 'project.export', 'project.generate'] });
  for (const [path, method, body] of [['/projects', 'POST', input()], [`/projects/${ID}/revisions`, 'POST', { ...input(), baseRevision: 1 }],
    [`/projects/${ID}`, 'DELETE', { baseRevision: 1 }], [`/projects/${ID}/export`, 'GET', undefined], ['/project-assets', 'POST', await imageBody()]]) {
    assert.equal((await api.call(path, method, body)).status, 403);
  }
  assert.equal(pool.queries.length, 0); assert.deepEqual(await readdir(api.dataRoot), []);
  assert.deepEqual((await api.call('/permissions')).body.permissions, { view: true, read: true, create: false, change: false, delete: false, export: false, generate: false });
});

test('collections and Home summary query only the verified issuer and subject', async t => {
  const pool = emptyPool(), api = await startApi(t, pool);
  for (const actor of ['alice', 'collision', 'admin']) {
    assert.deepEqual((await api.call('/projects', 'GET', undefined, actor)).body, { projects: [] });
    const query = pool.queries.filter(row => /FROM create_projects/.test(row.sql)).at(-1);
    assert.deepEqual(query.values, [actors[actor].issuer, actors[actor].sub]);
  }
  assert.deepEqual((await api.call('/home-summary')).body, { items: [], metrics: [{ label: 'Image projects', value: '0' }] });
  assert.ok(pool.releases.every(value => value === false));
});

test('foreign and absent project or asset identifiers return the same missing response', async t => {
  const api = await startApi(t, emptyPool());
  for (const path of [`/projects/${ID}`, `/projects/${ID}/revisions`, `/project-assets/${ID}`]) assert.equal((await api.call(path)).status, 404);
});

test('tenant selectors and body identity fields are refused without database work', async t => {
  const pool = emptyPool(), api = await startApi(t, pool);
  assert.equal((await api.call('/projects?tenantId=synthetic')).status, 400);
  assert.equal((await api.call('/projects', 'GET', undefined, 'alice', { 'x-oshal-tenant-id': 'synthetic' })).status, 400);
  assert.equal((await api.call('/projects', 'POST', { ...input(), owner_sub: 'bob' })).status, 400);
  assert.equal(pool.queries.length, 0);
});

test('shared document schema rejects remote, inline and mismatched assets before persistence', async t => {
  const pool = emptyPool(), api = await startApi(t, pool);
  for (const src of ['https://remote.fixture.test/image.png', 'data:image/png;base64,AAAA', '/api/create/project-assets/not-a-uuid']) {
    const body = input('Synthetic image', { image: { src, width: 8, height: 6 } });
    assert.equal((await api.call('/projects', 'POST', body)).status, 400);
  }
  assert.equal((await api.call('/projects', 'POST', { ...input(), title: 'Different name' })).status, 400);
  assert.equal(pool.queries.length, 0);
});

test('malformed JSON, stale revision syntax and oversized documents fail with bounded errors', async t => {
  const pool = emptyPool(), api = await startApi(t, pool);
  assert.equal((await api.call(`/projects/${ID}/revisions`, 'POST', { ...input(), baseRevision: '1' })).status, 400);
  const oversized = input(); oversized.document.name = 'x'.repeat(270000);
  assert.equal((await api.call('/projects', 'POST', oversized)).status, 413);
  const response = await fetch(api.origin + '/api/create/projects', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' });
  assert.equal(response.status, 400); assert.equal(pool.queries.length, 0);
});

test('non-raster uploads fail before database or filesystem work', async t => {
  const pool = emptyPool(), api = await startApi(t, pool);
  const form = new FormData(); form.append('image', new Blob(['<svg xmlns="http://www.w3.org/2000/svg"/>'], { type: 'image/svg+xml' }), 'fake.png');
  assert.equal((await api.call('/project-assets', 'POST', form)).status, 400);
  assert.equal(pool.queries.length, 0); assert.deepEqual(await readdir(api.dataRoot), []);
});

test('missing database configuration fails before attempting persistence', async t => {
  const api = await startApi(t, undefined);
  assert.deepEqual((await api.call('/projects')).body, { error: 'project_store_unavailable' });
  assert.equal((await api.call('/projects')).status, 503);
});

test('a failed rollback discards the connection and returns a bounded unavailable response', async t => {
  const released = [], pool = { connect: async () => ({
    query: async sql => { if (sql === 'ROLLBACK' || /FROM create_projects/.test(sql)) throw new Error('synthetic connection failure'); return { rows: [] }; },
    release: discard => released.push(discard),
  }) };
  const api = await startApi(t, pool), result = await api.call('/projects');
  assert.equal(result.status, 503); assert.deepEqual(result.body, { error: 'project_service_unavailable' });
  assert.deepEqual(released, [true]); assert.match(result.headers.get('cache-control'), /no-store/);
});

test('agent edits need both read and change before decoding a body; contract does no private query', async t => {
 for(const permission of ['project.read','project.change']) {
  const pool=emptyPool(),api=await startApi(t,pool,{denied:[permission]});
  assert.equal((await api.call(`/projects/${ID}/operations`,'POST',{id:ID,baseRevision:1,operations:[]})).status,403);
  assert.equal(pool.queries.length,0);
 }
 const pool=emptyPool(),api=await startApi(t,pool);
 const contract=await api.call('/editing-contract');assert.equal(contract.status,200);assert.equal(contract.body.editor,'create');assert.equal(contract.body.sourceVersion,'1.20.31');assert.match(contract.body.conventions.flip,/flipX.*flipY/);assert.match(contract.body.conventions.blendEffects,/multiply.*screen.*glow/);assert.match(contract.body.conventions.colorControls,/hue.*vibrance.*temperature.*sharpen/);assert.match(contract.body.conventions.shapes,/rounded-rectangle.*line.*arrow.*polygon.*star/);assert.match(contract.body.conventions.copyPaste,/paste/);assert.match(contract.body.conventions.resizeFormats,/create-resize-formats/);assert.match(contract.body.conventions.templates,/create-from-template/);assert.match(contract.body.conventions.ownedImages,/create-list-images.*create-place-image/);assert.match(contract.body.conventions.fileTools,/create-save-copy.*create-delete-project.*create-import-project.*create-export-svg/);assert.match(contract.body.conventions.removeBackground,/create-remove-background/);assert.match(contract.body.conventions.autoSelect,/create-select-region.*create-read-region.*create-mask-region/);assert.match(contract.body.conventions.retouch,/create-retouch-image/);assert.match(contract.body.conventions.transformWarp,/create-transform-layer/);assert.match(contract.body.conventions.exports,/create-export-image.*PDF.*PSD/);assert.match(contract.body.conventions.fonts,/create-list-fonts/);assert.match(contract.body.conventions.textStyling,/italic.*underline.*lineHeight.*letterSpacing/);assert.match(contract.body.conventions.canvas,/8192/);assert.equal(pool.queries.length,0);
 assert.equal((await api.call(`/projects/${ID}/operations`,'POST',{id:'00000000-0000-4000-8000-000000000002',baseRevision:1,operations:[]})).status,400);
 assert.equal((await api.call('/agent-projects','POST',{title:'x',owner:'bob'})).status,400);assert.equal(pool.queries.length,0);
});

test('a refused agent project says why, so the concierge can correct the call', async t => {
 const pool=emptyPool(),api=await startApi(t,pool);
 const refused=await api.call('/agent-projects','POST',{title:'Rocket',background:'rocket red'});
 assert.equal(refused.status,400);assert.deepEqual(refused.body,{error:'invalid_project_document',detail:'Use a hex color or transparent'});
 assert.equal(pool.queries.length,0);
});

test('1.20.5 canvas size parity: agent-projects and projects refuse >8192 px or >32MP with identical wording', async t => {
 const pool=emptyPool(),api=await startApi(t,pool);
 const wideAgent=await api.call('/agent-projects','POST',{title:'Too wide',width:8193,height:100});
 const wideDoc=input('Too wide'); wideDoc.document.width=8193; wideDoc.document.height=100;
 const wideEditor=await api.call('/projects','POST',wideDoc);
 assert.equal(wideAgent.status,400); assert.equal(wideEditor.status,400);
 assert.deepEqual(wideAgent.body,wideEditor.body);
 assert.equal(wideAgent.body.detail,'Canvas width is out of range');
 const bigAgent=await api.call('/agent-projects','POST',{title:'Too many pixels',width:8192,height:8192});
 const bigDoc=input('Too many pixels'); bigDoc.document.width=8192; bigDoc.document.height=8192;
 const bigEditor=await api.call('/projects','POST',bigDoc);
 assert.equal(bigAgent.status,400); assert.equal(bigEditor.status,400);
 assert.deepEqual(bigAgent.body,bigEditor.body);
 assert.equal(bigAgent.body.detail,'Canvas dimensions are too large');
 assert.equal(pool.queries.length,0);
});

test('1.20.5 revision restore and apply-brand enforce permissions and input bounds before database writes', async t => {
 for (const permission of ['project.read', 'project.change']) {
  const pool=emptyPool(),api=await startApi(t,pool,{denied:[permission]});
  assert.equal((await api.call(`/projects/${ID}/revisions/restore`,'POST',{id:ID})).status,403);
  assert.equal((await api.call(`/projects/${ID}/apply-brand`,'POST',{id:ID})).status,403);
  assert.equal(pool.queries.length,0);
 }
 const noBrandPool=emptyPool(),noBrandApi=await startApi(t,noBrandPool,{denied:['brand.read']});
 assert.equal((await noBrandApi.call(`/projects/${ID}/apply-brand`,'POST',{id:ID})).status,403);
 assert.equal(noBrandPool.queries.length,0);
 const pool=emptyPool(),api=await startApi(t,pool);
 assert.equal((await api.call(`/projects/${ID}/revisions/restore`,'POST',{id:ID,revision:'bad'})).status,400);
 assert.equal((await api.call(`/projects/${ID}/revisions/restore`,'POST',{id:ID,owner:'bob'})).status,400);
 assert.equal((await api.call(`/projects/${ID}/apply-brand`,'POST',{id:'00000000-0000-4000-8000-000000000002'})).status,400);
 assert.equal((await api.call(`/projects/${ID}/apply-brand`,'POST',{id:ID,owner:'bob'})).status,400);
 assert.equal(pool.queries.length,0);
 assert.equal((await api.call(`/projects/${ID}/revisions/restore`,'POST',{id:ID})).status,503);
 assert.ok(pool.queries.some(row => /BEGIN/.test(row.sql)));
 const noKit=await api.call(`/projects/${ID}/apply-brand`,'POST',{id:ID});
 assert.equal(noKit.status,404); assert.equal(noKit.body.error,'brand_kit_not_found');
});

test('1.20.19 resize-formats enforces read+create permissions and input bounds before database writes', async t => {
 for (const permission of ['project.read', 'project.create']) {
  const pool=emptyPool(),api=await startApi(t,pool,{denied:[permission]});
  assert.equal((await api.call(`/projects/${ID}/resize-formats`,'POST',{id:ID,formats:[{preset:'square'}]})).status,403);
  assert.equal(pool.queries.length,0);
 }
 const pool=emptyPool(),api=await startApi(t,pool);
 assert.equal((await api.call(`/projects/${ID}/resize-formats`,'POST',{id:'00000000-0000-4000-8000-000000000002',formats:[{preset:'square'}]})).status,400);
 assert.equal((await api.call(`/projects/${ID}/resize-formats`,'POST',{id:ID,formats:[]})).status,400);
 assert.equal((await api.call(`/projects/${ID}/resize-formats`,'POST',{id:ID,formats:[{preset:'square'}],owner:'bob'})).status,400);
 assert.equal((await api.call(`/projects/${ID}/resize-formats`,'POST',{id:ID,formats:Array.from({length:9},()=>({preset:'square'}))})).status,400);
 assert.equal(pool.queries.length,0);
});

test('1.20.20 templates routes list all 8 templates without DB and enforce create/bounds before persistence', async t => {
 const noViewPool=emptyPool(),noViewApi=await startApi(t,noViewPool,{denied:['project.view']});
 assert.equal((await noViewApi.call('/templates')).status,403);
 assert.equal(noViewPool.queries.length,0);

 const noCreatePool=emptyPool(),noCreateApi=await startApi(t,noCreatePool,{denied:['project.create']});
 assert.equal((await noCreateApi.call('/templates/event-flyer/projects','POST',{id:'event-flyer'})).status,403);
 assert.equal(noCreatePool.queries.length,0);

 const pool=emptyPool(),api=await startApi(t,pool);
 const list=await api.call('/templates');
 assert.equal(list.status,200);
 assert.equal(list.body.count,8);
 assert.ok(list.body.templates.some(item => item.id==='event-flyer'));
 assert.equal((await api.call('/templates/unknown-design/projects','POST',{id:'unknown-design'})).status,400);
 assert.equal((await api.call('/templates/__proto__/projects','POST',{})).status,400);
 assert.equal((await api.call('/templates/event-flyer/projects','POST',{id:'quote-card'})).status,400);
 assert.equal((await api.call('/templates/event-flyer/projects','POST',{id:'event-flyer',owner:'bob'})).status,400);
 assert.equal((await api.call('/templates/event-flyer/projects','POST',{id:'event-flyer',applyBrand:'yes'})).status,400);
 assert.equal(pool.queries.length,0);
});

test('1.20.22 owned image routes enforce read/change permissions, exact owner queries, and bounds before persistence', async t => {
 const noReadPool=emptyPool(),noReadApi=await startApi(t,noReadPool,{denied:['project.read']});
 assert.equal((await noReadApi.call('/project-assets')).status,403);
 assert.equal((await noReadApi.call(`/projects/${ID}/place-image`,'POST',{id:ID,assetId:ID})).status,403);
 assert.equal(noReadPool.queries.length,0);

 const noChangePool=emptyPool(),noChangeApi=await startApi(t,noChangePool,{denied:['project.change']});
 assert.equal((await noChangeApi.call(`/projects/${ID}/place-image`,'POST',{id:ID,assetId:ID})).status,403);
 assert.equal(noChangePool.queries.length,0);

 const badPool=emptyPool(),badApi=await startApi(t,badPool);
 assert.equal((await badApi.call(`/projects/${ID}/place-image`,'POST',{id:ID,assetId:'not-a-uuid'})).status,400);
 assert.equal((await badApi.call(`/projects/${ID}/place-image`,'POST',{id:ID,assetId:ID,fit:'stretch'})).status,400);
 assert.equal((await badApi.call(`/projects/${ID}/place-image`,'POST',{id:ID,assetId:ID,owner:'bob'})).status,400);
 assert.equal((await badApi.call(`/projects/${ID}/place-image`,'POST',{id:ID,assetId:ID,w:9999})).status,400);
 assert.equal((await badApi.call(`/projects/${ID}/place-image`,'POST',{id:ID,assetId:ID,opacity:2})).status,400);
 assert.equal(badPool.queries.length,0);

 const listPool=emptyPool(),listApi=await startApi(t,listPool);
 const listed=await listApi.call('/project-assets');
 assert.equal(listed.status,200);
 assert.deepEqual(listed.body,{assets:[],count:0});
 assert.ok(listPool.queries.some(q => /FROM create_project_assets WHERE owner_issuer=\$1 AND owner_sub=\$2 ORDER BY created_at DESC/.test(q.sql)));
});

test('1.20.23 file tool routes enforce permissions and bounds before persistence', async t => {
 for (const [perm, path, method, body] of [
  ['project.read', `/projects/${ID}/copy`, 'POST', { id: ID }],
  ['project.create', `/projects/${ID}/copy`, 'POST', { id: ID }],
  ['project.create', '/projects/import', 'POST', { document: { version: 4, name: 'x', width: 100, height: 100, background: '#ffffff', images: {}, layers: [] } }],
  ['project.export', `/projects/${ID}/export-svg`, 'GET', undefined],
  ['project.read', `/projects/${ID}/export-svg`, 'GET', undefined],
  ['project.delete', `/projects/${ID}`, 'DELETE', { id: ID, baseRevision: 1 }],
 ]) {
  const pool=emptyPool(),api=await startApi(t,pool,{denied:[perm]});
  assert.equal((await api.call(path,method,body)).status,403,`${method} ${path} denies without ${perm}`);
  assert.equal(pool.queries.length,0);
 }
 const pool=emptyPool(),api=await startApi(t,pool);
 assert.equal((await api.call(`/projects/${ID}/copy`,'POST',{id:'00000000-0000-4000-8000-000000000002'})).status,400);
 assert.equal((await api.call(`/projects/${ID}/copy`,'POST',{id:ID,owner:'bob'})).status,400);
 assert.equal((await api.call(`/projects/${ID}`,'DELETE',{id:'00000000-0000-4000-8000-000000000002',baseRevision:1})).status,400);
 assert.equal((await api.call('/projects/import','POST',{document:'not-json'})).status,400);
 assert.equal((await api.call('/projects/import','POST',{document:{},owner:'bob'})).status,400);
 assert.equal(pool.queries.length,0);
});

test('1.20.24 remove-background route enforces read/change permissions and bounds before persistence', async t => {
 for (const perm of ['project.read', 'project.change']) {
  const pool=emptyPool(),api=await startApi(t,pool,{denied:[perm]});
  assert.equal((await api.call(`/projects/${ID}/remove-background`,'POST',{id:ID})).status,403,`denies without ${perm}`);
  assert.equal(pool.queries.length,0);
 }
 const pool=emptyPool(),api=await startApi(t,pool);
 assert.equal((await api.call(`/projects/${ID}/remove-background`,'POST',{id:'00000000-0000-4000-8000-000000000002'})).status,400);
 assert.equal((await api.call(`/projects/${ID}/remove-background`,'POST',{id:ID,owner:'bob'})).status,400);
 assert.equal((await api.call(`/projects/${ID}/remove-background`,'POST',{id:ID,tolerance:0})).status,400);
 assert.equal((await api.call(`/projects/${ID}/remove-background`,'POST',{id:ID,tolerance:101})).status,400);
 assert.equal((await api.call(`/projects/${ID}/remove-background`,'POST',{id:ID,feather:-1})).status,400);
 assert.equal((await api.call(`/projects/${ID}/remove-background`,'POST',{id:ID,feather:17})).status,400);
 assert.equal((await api.call(`/projects/${ID}/remove-background`,'POST',{id:ID,layerId:''})).status,400);
 assert.equal(pool.queries.length,0);
});

test('1.20.25 select-region route enforces read permission and bounds before persistence', async t => {
 const noReadPool=emptyPool(),noReadApi=await startApi(t,noReadPool,{denied:['project.read']});
 assert.equal((await noReadApi.call(`/projects/${ID}/select-region`,'POST',{id:ID,mode:'subject'})).status,403);
 assert.equal(noReadPool.queries.length,0);

 const pool=emptyPool(),api=await startApi(t,pool);
 assert.equal((await api.call(`/projects/${ID}/select-region`,'POST',{id:'00000000-0000-4000-8000-000000000002'})).status,400);
 assert.equal((await api.call(`/projects/${ID}/select-region`,'POST',{id:ID,owner:'bob'})).status,400);
 assert.equal((await api.call(`/projects/${ID}/select-region`,'POST',{id:ID,mode:'magic'})).status,400);
 assert.equal((await api.call(`/projects/${ID}/select-region`,'POST',{id:ID,mode:'point'})).status,400);
 assert.equal((await api.call(`/projects/${ID}/select-region`,'POST',{id:ID,mode:'point',x:2,y:0.5,normalized:true})).status,400);
 assert.equal((await api.call(`/projects/${ID}/select-region`,'POST',{id:ID,mode:'subject',tolerance:0})).status,400);
 assert.equal((await api.call(`/projects/${ID}/select-region`,'POST',{id:ID,mode:'subject',tolerance:101})).status,400);
 assert.equal(pool.queries.length,0);
});

test('1.20.26 export-image POST and GET routes enforce read+export permissions and bounds before persistence', async t => {
 for (const perm of ['project.read', 'project.export']) {
  const pool=emptyPool(),api=await startApi(t,pool,{denied:[perm]});
  assert.equal((await api.call(`/projects/${ID}/export-image`,'POST',{id:ID,format:'png'})).status,403);
  assert.equal((await api.call(`/projects/${ID}/export-image?format=png`)).status,403);
  assert.equal(pool.queries.length,0);
 }
 const pool=emptyPool(),api=await startApi(t,pool);
 assert.equal((await api.call(`/projects/${ID}/export-image`,'POST',{id:'00000000-0000-4000-8000-000000000002',format:'png'})).status,400);
 assert.equal((await api.call(`/projects/${ID}/export-image`,'POST',{id:ID,owner:'bob',format:'png'})).status,400);
 assert.equal((await api.call(`/projects/${ID}/export-image`,'POST',{id:ID,format:'bmp'})).status,400);
 assert.equal((await api.call(`/projects/${ID}/export-image`,'POST',{id:ID,format:'jpeg',quality:5})).status,400);
 assert.equal((await api.call(`/projects/${ID}/export-image`,'POST',{id:ID,format:'webp',scale:5})).status,400);
 assert.equal((await api.call(`/projects/${ID}/export-image`,'POST',{id:ID,format:'png',width:9000})).status,400);
 assert.equal((await api.call(`/projects/${ID}/export-image?format=gif`)).status,400);
 assert.equal((await api.call(`/projects/${ID}/export-image?format=png&extra=1`)).status,400);
 assert.equal((await api.call(`/projects/${ID}/export-image?format=jpeg&quality=101`)).status,400);
 assert.equal(pool.queries.length,0);
});

test('1.20.27 retouch route enforces read+change permissions and bounds before persistence', async t => {
 for (const perm of ['project.read', 'project.change']) {
  const pool=emptyPool(),api=await startApi(t,pool,{denied:[perm]});
  assert.equal((await api.call(`/projects/${ID}/retouch`,'POST',{id:ID,action:'heal',points:[{x:10,y:10}]})).status,403);
  assert.equal(pool.queries.length,0);
 }
 const pool=emptyPool(),api=await startApi(t,pool);
 assert.equal((await api.call(`/projects/${ID}/retouch`,'POST',{id:'00000000-0000-4000-8000-000000000002',action:'heal',points:[{x:10,y:10}]})).status,400);
 assert.equal((await api.call(`/projects/${ID}/retouch`,'POST',{id:ID,owner:'bob',action:'heal',points:[{x:10,y:10}]})).status,400);
 assert.equal((await api.call(`/projects/${ID}/retouch`,'POST',{id:ID,action:'smudge',points:[{x:10,y:10}]})).status,400);
 assert.equal((await api.call(`/projects/${ID}/retouch`,'POST',{id:ID,action:'heal',points:[]})).status,400);
 assert.equal((await api.call(`/projects/${ID}/retouch`,'POST',{id:ID,action:'heal',radius:0,points:[{x:10,y:10}]})).status,400);
 assert.equal((await api.call(`/projects/${ID}/retouch`,'POST',{id:ID,action:'heal',radius:129,points:[{x:10,y:10}]})).status,400);
 assert.equal((await api.call(`/projects/${ID}/retouch`,'POST',{id:ID,action:'heal',source:{x:1,y:1},points:[{x:10,y:10}]})).status,400);
 assert.equal((await api.call(`/projects/${ID}/retouch`,'POST',{id:ID,action:'clone',points:[{x:10,y:10}]})).status,400);
 assert.equal((await api.call(`/projects/${ID}/retouch`,'POST',{id:ID,action:'heal',normalized:true,points:[{x:1.5,y:0.5}]})).status,400);
 assert.equal(pool.queries.length,0);
});

test('1.20.28 transform-layer route enforces read+change permissions and bounds before persistence', async t => {
 for (const perm of ['project.read', 'project.change']) {
  const pool=emptyPool(),api=await startApi(t,pool,{denied:[perm]});
  assert.equal((await api.call(`/projects/${ID}/transform-layer`,'POST',{id:ID,skewX:15})).status,403);
  assert.equal(pool.queries.length,0);
 }
 const pool=emptyPool(),api=await startApi(t,pool);
 assert.equal((await api.call(`/projects/${ID}/transform-layer`,'POST',{id:'00000000-0000-4000-8000-000000000002',skewX:15})).status,400);
 assert.equal((await api.call(`/projects/${ID}/transform-layer`,'POST',{id:ID,owner:'bob',skewX:15})).status,400);
 assert.equal((await api.call(`/projects/${ID}/transform-layer`,'POST',{id:ID,skewX:61})).status,400);
 assert.equal((await api.call(`/projects/${ID}/transform-layer`,'POST',{id:ID,skewY:-61})).status,400);
 assert.equal((await api.call(`/projects/${ID}/transform-layer`,'POST',{id:ID,warp:{style:'twist',bend:20}})).status,400);
 assert.equal((await api.call(`/projects/${ID}/transform-layer`,'POST',{id:ID,warp:{style:'arc',bend:120}})).status,400);
 assert.equal((await api.call(`/projects/${ID}/transform-layer`,'POST',{id:ID,perspective:{tl:{x:0.6,y:0}}})).status,400);
 assert.equal((await api.call(`/projects/${ID}/transform-layer`,'POST',{id:ID})).status,400);
 assert.equal(pool.queries.length,0);
});

test('1.20.30 active-region, geometric select-region, and mask-region enforce permissions and bounds before persistence', async t => {
 const noReadPool=emptyPool(),noReadApi=await startApi(t,noReadPool,{denied:['project.read']});
 assert.equal((await noReadApi.call(`/projects/${ID}/active-region`,'GET')).status,403);
 assert.equal((await noReadApi.call(`/projects/${ID}/active-region`,'PUT',{selection:{}})).status,403);
 assert.equal((await noReadApi.call(`/projects/${ID}/active-region`,'DELETE')).status,403);
 assert.equal((await noReadApi.call(`/projects/${ID}/mask-region`,'POST',{id:ID,useActiveRegion:true})).status,403);
 assert.equal(noReadPool.queries.length,0);

 const noChangePool=emptyPool(),noChangeApi=await startApi(t,noChangePool,{denied:['project.change']});
 assert.equal((await noChangeApi.call(`/projects/${ID}/mask-region`,'POST',{id:ID,useActiveRegion:true})).status,403);
 assert.equal(noChangePool.queries.length,0);

 const pool=emptyPool(),api=await startApi(t,pool);
 assert.equal((await api.call('/permissions')).body.activeRegion,true);
 assert.equal((await api.call(`/projects/${ID}/active-region`,'PUT',{selection:{},owner:'bob'})).status,400);
 assert.equal((await api.call(`/projects/${ID}/select-region`,'POST',{id:ID,mode:'box'})).status,400);
 assert.equal((await api.call(`/projects/${ID}/select-region`,'POST',{id:ID,mode:'box',bounds:{x:0,y:0,w:0,h:10}})).status,400);
 assert.equal((await api.call(`/projects/${ID}/select-region`,'POST',{id:ID,mode:'ellipse',bounds:{x:0,y:0,w:1.5,h:0.5},normalized:true})).status,400);
 assert.equal((await api.call(`/projects/${ID}/select-region`,'POST',{id:ID,mode:'lasso',points:[{x:0,y:0},{x:10,y:10}]})).status,400);
 assert.equal((await api.call(`/projects/${ID}/mask-region`,'POST',{id:'00000000-0000-4000-8000-000000000002',useActiveRegion:true})).status,400);
 assert.equal((await api.call(`/projects/${ID}/mask-region`,'POST',{id:ID,owner:'bob',useActiveRegion:true})).status,400);
 assert.equal((await api.call(`/projects/${ID}/mask-region`,'POST',{id:ID,useActiveRegion:true,action:'xor'})).status,400);
 assert.equal((await api.call(`/projects/${ID}/mask-region`,'POST',{id:ID,useActiveRegion:true,feather:65})).status,400);
 assert.equal((await api.call(`/projects/${ID}/mask-region`,'POST',{id:ID,mode:'box',bounds:{x:-1,y:0,w:20,h:20}})).status,400);
 assert.equal(pool.queries.length,0);
});

test('1.20.31 fonts routes enforce permissions, rights confirmation, family name, and binary font validation before persistence', async t => {
 const noReadPool=emptyPool(),noReadApi=await startApi(t,noReadPool,{denied:['project.read']});
 assert.equal((await noReadApi.call('/fonts','GET')).status,403);
 assert.equal((await noReadApi.call(`/fonts/${ID}/file`,'GET')).status,403);
 assert.equal((await noReadApi.call('/fonts','POST',{family:'Acme',dataBase64:'AAAA',rightsConfirmed:true})).status,403);
 assert.equal(noReadPool.queries.length,0);

 const noChangePool=emptyPool(),noChangeApi=await startApi(t,noChangePool,{denied:['project.change']});
 assert.equal((await noChangeApi.call('/fonts','POST',{family:'Acme',dataBase64:'AAAA',rightsConfirmed:true})).status,403);
 assert.equal(noChangePool.queries.length,0);

 const noDelPool=emptyPool(),noDelApi=await startApi(t,noDelPool,{denied:['project.delete']});
 assert.equal((await noDelApi.call(`/fonts/${ID}`,'DELETE')).status,403);
 assert.equal(noDelPool.queries.length,0);

 const pool=emptyPool(),api=await startApi(t,pool);
 assert.equal((await api.call('/permissions')).body.fonts,true);
 const fakeFont = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64');
 const validWoff2 = Buffer.concat([Buffer.from('wOF2'), Buffer.alloc(32)]).toString('base64');
 assert.equal((await api.call('/fonts','POST',{family:'Acme',dataBase64:validWoff2,rightsConfirmed:false})).status,400);
 assert.equal((await api.call('/fonts','POST',{family:'Acme',dataBase64:validWoff2,rightsConfirmed:true,owner:'bob'})).status,400);
 assert.equal((await api.call('/fonts','POST',{family:'Bad;font',dataBase64:validWoff2,rightsConfirmed:true})).status,400);
 assert.equal((await api.call('/fonts','POST',{family:'sans-serif',dataBase64:validWoff2,rightsConfirmed:true})).status,400);
 assert.equal((await api.call('/fonts','POST',{family:'Acme',dataBase64:fakeFont,rightsConfirmed:true})).status,400);
 assert.equal(pool.queries.length,0);
});
