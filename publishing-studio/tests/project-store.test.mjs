/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Actual forced-RLS PostgreSQL, genuine Typst output and atomic owner/history/job/retry fences. Grants, delivery pauses and failed acknowledgements are named Source seams.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Verify complete history replay with original CAS, immutable source, asset ownership and switched-document fences.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | get().rendered follows the exact revision's ready render: false before it, true after, false for a newer revision (0.3.7, so the workbench asks for previews only when they exist).
 * 4 | maintainer@emeraldcoastsystemsgroup.com | Measure revision fences between genuine engine exchanges for a one-page PDF.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {fixture} from './fixtures/fixture.mjs';
import {brochure,brochureImage} from './fixtures/brochure.mjs';
import {ownerKey} from '../routes/project-store.mjs';
import {LIMITS,digest,validate} from '../routes/model.mjs';
const requestKey=()=>randomUUID();
const create=store=>store.create({title:'Owned publication',pageCount:4,requestKey:requestKey()});
const editView=(store,id,baseRevision,pageView='single')=>store.save(id,{baseRevision,requestKey:requestKey(),operations:[{op:'set-view',pageView}]});
async function brochureLayout(store,document){const {model,assets}=brochure(),image=assets.get('bleedImage');const uploaded=await store.upload({title:'Owned bleed image',data:image,mime:'image/png',requestKey:requestKey()});const descriptor={id:uploaded.asset.id,bytes:uploaded.asset.bytes,sha256:uploaded.asset.sha256,mime:uploaded.asset.mime};model.assets=[descriptor];model.pages[0].objects[0].assetId=descriptor.id;const operations=[...Object.entries(model.characterStyles).map(([name,values])=>({op:'set-character-style',name,values})),...Object.entries(model.paragraphStyles).map(([name,values])=>({op:'set-paragraph-style',name,values})),{op:'replace-layout',pages:model.pages,masters:model.masters,stories:model.stories,assets:model.assets}];return{saved:await store.save(document,{baseRevision:1,requestKey:requestKey(),operations}),asset:uploaded.asset,image};}

test('four-part original identity, forced RLS, immutable revisions/assets, CAS and uncertain COMMIT replay',async t=>{
 const f=await fixture();t.after(()=>f.close());const alice=f.context('alice'),bob=f.context('bob');
 const key=(await import('../routes/application.mjs')).editingContract().requestKey,input={title:'Original source',pageCount:4,requestKey:key},first=await alice.store.create(input),document=first.document.id;
 const parallel=(await create(alice.store)).document.id;const simultaneous=await Promise.allSettled([editView(alice.store,parallel,1,'single'),editView(alice.store,parallel,1,'single')]);assert.equal(simultaneous.filter(result=>result.status==='fulfilled').length,1);assert.match(simultaneous.find(result=>result.status==='rejected').reason.message,/publishing_revision_conflict/);assert.equal((await alice.store.get(parallel)).history.length,2);
 assert.equal((await alice.store.create(input)).document.id,document);await assert.rejects(alice.store.create({...input,title:'Different'}),/publishing_request_conflict/);
 for(const change of [{sub:'bob'},{issuer:'different'},{principalId:'another-principal'},{tenantIds:['other-tenant']}]){const old=structuredClone(bob.state.identity);bob.state.identity={...structuredClone(alice.state.identity),...change};const foreign=f.context('bob');assert.deepEqual((await foreign.store.list()).documents,[]);await assert.rejects(foreign.store.get(document),/publishing_document_missing/);bob.state.identity=old;}
 const snapshot=structuredClone(alice.state.identity);alice.state.identity.tenantIds=['changed'];await assert.rejects(alice.store.list(),/publishing_identity_changed/);alice.state.identity=snapshot;
 const saved=await editView(alice.store,document,1);assert.equal(saved.document.revision,2);assert.equal((await alice.store.get(document,1)).document.model.pageView,'facing');await assert.rejects(editView(alice.store,document,1),/publishing_revision_conflict/);
 const restored=await alice.store.save(document,{baseRevision:2,requestKey:requestKey(),restoreRevision:1});assert.equal(restored.document.revision,3);assert.equal(restored.document.model.pageView,'facing');assert.equal((await alice.store.get(document)).history.length,3);
 const ack=requestKey();let once=true;alice.state.sqlAfter=async sql=>{if(sql==='COMMIT'&&once){once=false;throw new Error('fixture_lost_commit_ack');}};await assert.rejects(alice.store.save(document,{baseRevision:3,requestKey:ack,operations:[{op:'set-view',pageView:'single'}]}),/fixture_lost_commit_ack/);alice.state.sqlAfter=null;
 const recovered=await alice.store.save(document,{baseRevision:3,requestKey:ack,operations:[{op:'set-view',pageView:'single'}]});assert.equal(recovered.replayed,true);assert.equal(recovered.document.revision,4);assert.equal((await alice.store.get(document)).history.length,4);
 const uploaded=await alice.store.upload({title:'Image',data:brochureImage(),mime:'image/png',requestKey:requestKey()});assert.match(uploaded.asset.id,/^asset_[a-f0-9]{32}$/);assert.equal((await alice.store.assetContent(uploaded.asset.id)).sha256,digest(brochureImage()));await assert.rejects(bob.store.assetContent(uploaded.asset.id),/publishing_asset_missing/);await assert.rejects(alice.store.upload({title:'Wrong MIME',data:brochureImage(),mime:'image/jpeg',requestKey:requestKey()}),/publishing_asset_mime_mismatch/);
 const client=await f.pool.connect();try{await client.query('BEGIN');await client.query("SELECT set_config('publishing_studio.owner_key',$1,true)",[ownerKey({issuer:bob.state.identity.issuer,sub:bob.state.identity.sub,principalId:bob.state.identity.principalId,tenant:bob.state.identity.tenantIds[0]})]);assert.equal((await client.query('SELECT * FROM publishing_documents')).rows.length,0);await client.query('ROLLBACK');await client.query('BEGIN');await client.query("SELECT set_config('publishing_studio.owner_key',$1,true)",[alice.store.owner]);await assert.rejects(client.query("UPDATE publishing_revisions SET model='{}'::jsonb"),/immutable/);await client.query('ROLLBACK');}finally{client.release();}
 await alice.store.remove(document);await assert.rejects(alice.store.create(input),/publishing_request_deleted/);await alice.store.assetRemove(uploaded.asset.id);assert.equal((await alice.store.assetList()).assets.length,0);
});

test('one-page PDF keeps the revision fence without repeating identical background reads',async t=>{
 const f=await fixture();
 t.after(()=>f.close());
 const alice=f.context('alice');
 const {document}=await alice.store.create({title:'Desk label holder',pageCount:1,requestKey:requestKey()});
 const {job}=await alice.store.begin(document.id,{revision:1,requestKey:requestKey()});
 const exchanges=[];
 let jobReads=0;
 alice.state.sqlHook=async sql=>{if(sql.startsWith('SELECT * FROM publishing_jobs WHERE owner_key=$1 AND id=$2'))jobReads++;};
 alice.state.hook=async args=>{exchanges.push({op:args.op,name:args.name,jobReads});jobReads=0;};
 const ready=await alice.store.produce(job.id);
 alice.state.sqlHook=null;
 alice.state.hook=null;
 assert.equal(ready.state,'ready');
 assert.equal(ready.revision,1);
 assert.equal(exchanges.find(x=>x.op==='open').jobReads,2,'claim plus one source fence before opening the engine');
 assert.equal(exchanges.find(x=>x.op==='status').jobReads,1,'one source fence between render and the first status read');
 const reads=exchanges.filter(x=>x.op==='read');
 assert.deepEqual(new Set(reads.map(x=>x.name)),new Set(['publication.pdf','preview-1.png']));
 for(const [index,read] of reads.entries()){
  const previous=reads[index-1];
  const completedOutput=previous&&previous.name!==read.name;
  assert.equal(read.jobReads,completedOutput?3:2,'preserve both chunk fences and one check across complete outputs');
 }
 const pdf=await alice.store.content(document.id,1,'pdf');
 assert.equal(pdf.data.subarray(0,5).toString(),'%PDF-');
});

test('actual four-page output preserves source, export/read distinction and preflight failures publish no outputs',async t=>{
 const f=await fixture();t.after(()=>f.close());const alice=f.context('alice'),bob=f.context('bob');const created=await create(alice.store),document=created.document.id,{saved,asset,image}=await brochureLayout(alice.store,document);assert.equal(saved.document.revision,2);
 await assert.rejects(alice.store.assetRemove(asset.id),/publishing_asset_retained_by_history/);const forged=structuredClone(saved.document.model.assets);forged[0].sha256='0'.repeat(64);await assert.rejects(alice.store.save(document,{baseRevision:2,requestKey:requestKey(),operations:[{op:'replace-layout',pages:saved.document.model.pages,masters:saved.document.model.masters,stories:saved.document.model.stories,assets:forged}]}),/publishing_asset_changed/);
 assert.equal((await alice.store.get(document)).rendered,false,'a saved revision that was never rendered has no previews to ask for');
 const beginInput={revision:2,requestKey:requestKey()},begun=await alice.store.begin(document,beginInput);assert.equal(begun.created,true);let token,namespace;alice.state.hook=async(args,result)=>{if(args.op==='open'){token=result.reply.result.token;namespace=args.namespace;}};alice.state.denied.add('job.manage');const ready=await alice.store.produce(begun.job.id);alice.state.denied.clear();alice.state.hook=null;assert.equal((await alice.ctx.intent('engine.exchange',{request:{cmd:'publishing',args:{op:'status',token,namespace}},timeoutMs:15000})).reply.error,'publishing_stage_missing','render-only role can retire its own successful stage without job.manage');assert.equal(ready.state,'ready');assert.equal(ready.sourceSha256,saved.document.sha256);assert.equal(ready.result.pages,4);assert.equal(ready.result.outputs.length,5);assert.equal((await alice.store.get(document)).document.revision,2,'render does not append a model revision');
 assert.equal((await alice.store.get(document)).rendered,true,'the ready render makes revision 2 previewable');assert.equal((await alice.store.get(document,1)).rendered,false,'revision 1 was never rendered');
 const replay=await alice.store.begin(document,beginInput);assert.equal(replay.created,false);assert.equal(replay.replayed,true);assert.equal(replay.job.state,'ready');assert.equal((await f.db.query('SELECT count(*)::int AS n FROM publishing_jobs')).rows[0].n,1);
 const pdf=await alice.store.content(document,2,'pdf');assert.equal(pdf.data.subarray(0,5).toString(),'%PDF-');assert.equal(digest(pdf.data),ready.result.outputs[0].sha256);assert.ok(pdf.bytes<=4194304);
 const layout=await alice.store.content(document,2,'layout');assert.deepEqual(JSON.parse(layout.data),saved.document.model);assert.equal(layout.sha256,saved.document.sha256);
 const preview=await alice.store.content(document,2,'preview',1,'read');assert.equal(preview.data.subarray(0,8).toString('hex'),'89504e470d0a1a0a');await assert.rejects(bob.store.content(document,2,'pdf'),/publishing_document_missing/);
 for(const action of ['document.create','document.change','document.delete','document.render','document.export','asset.import','asset.delete','job.manage'])alice.state.denied.add(action);
 assert.equal((await alice.store.get(document)).document.revision,2);assert.equal((await alice.store.job(begun.job.id)).state,'ready');assert.equal((await alice.store.content(document,2,'preview',1,'read')).sha256,preview.sha256);await assert.rejects(alice.store.content(document,2,'pdf'),/publishing_permission_denied/);await assert.rejects(alice.store.content(document,2,'pdf',undefined,'read'),/publishing_permission_denied/);await assert.rejects(alice.store.begin(document,{revision:2,requestKey:requestKey()}),/publishing_permission_denied/);await assert.rejects(alice.store.cancel(begun.job.id),/publishing_permission_denied/);alice.state.denied.clear();
 const small=brochureImage(10,10),low=await alice.store.upload({title:'Low DPI',data:small,mime:'image/png',requestKey:requestKey()});const old=saved.document.model,newAsset={id:low.asset.id,bytes:low.asset.bytes,sha256:low.asset.sha256,mime:low.asset.mime},pages=structuredClone(old.pages);pages[0].objects[0].assetId=newAsset.id;await alice.store.save(document,{baseRevision:2,requestKey:requestKey(),operations:[{op:'replace-layout',pages,masters:old.masters,stories:old.stories,assets:[newAsset]}]});assert.equal((await alice.store.get(document)).rendered,false,'a new revision is not covered by an older render');assert.equal((await alice.store.get(document,2)).rendered,true,'the older revision keeps its render');const failed=await alice.store.begin(document,{revision:3,requestKey:requestKey()});const outputCount=(await f.db.query('SELECT count(*)::int AS n FROM publishing_outputs')).rows[0].n;await assert.rejects(alice.store.produce(failed.job.id),/publishing_preflight_failed/);const failure=await alice.store.job(failed.job.id);assert.equal(failure.state,'failed');assert.equal(failure.error,'publishing_preflight_failed');assert.ok(failure.details.issues.some(issue=>issue.code==='publishing_image_resolution'));assert.equal((await f.db.query('SELECT count(*)::int AS n FROM publishing_outputs')).rows[0].n,outputCount);await assert.rejects(alice.store.content(document,3,'pdf'),/publishing_render_required/);assert.equal(digest((await alice.store.assetContent(asset.id)).data),digest(image));
});

test('genuine producer delivery pauses fence cancel, head changes, grant withdrawal and final SQL rollback',async t=>{
 const f=await fixture();t.after(()=>f.close());const alice=f.context('alice');const document=(await create(alice.store)).document.id;
 async function held(mutation,expected,stage='status'){const revision=(await alice.store.get(document)).document.revision,job=await alice.store.begin(document,{revision,requestKey:requestKey()});let release,entered;const paused=new Promise(resolve=>entered=resolve),resume=new Promise(resolve=>release=resolve);let once=true;alice.state.hook=async(args,result)=>{if(args.op===stage&&(stage!=='status'||result.reply?.result?.state==='ready')&&once){once=false;entered();await resume;}};const production=alice.store.produce(job.job.id);await paused;await mutation(job);release();await assert.rejects(production,expected);alice.state.hook=null;alice.state.denied.clear();return job;}
 const cancelled=await held(job=>alice.store.cancel(job.job.id),/publishing_job_not_active/,'read');assert.equal((await alice.store.job(cancelled.job.id)).state,'cancelled');assert.equal((await f.db.query('SELECT count(*)::int AS n FROM publishing_outputs')).rows[0].n,0);
 const stale=await held(async()=>{await editView(alice.store,document,1);},/publishing_revision_conflict/);assert.equal((await alice.store.job(stale.job.id)).state,'failed');assert.equal((await alice.store.get(document)).document.revision,2);
 const revoked=await held(async()=>{alice.state.denied.add('document.render');},/publishing_permission_denied/);assert.equal((await alice.store.job(revoked.job.id)).state,'failed');
 const failed=await alice.store.begin(document,{revision:2,requestKey:requestKey()}),before=(await f.db.query('SELECT count(*)::int AS n FROM publishing_blobs')).rows[0].n;alice.state.sqlHook=async sql=>{if(sql.startsWith('UPDATE publishing_jobs SET state=\'ready\''))throw new Error('fixture_final_publish_failure');};await assert.rejects(alice.store.produce(failed.job.id),/fixture_final_publish_failure/);alice.state.sqlHook=null;assert.equal((await f.db.query('SELECT count(*)::int AS n FROM publishing_blobs')).rows[0].n,before);assert.equal((await f.db.query('SELECT count(*)::int AS n FROM publishing_outputs')).rows[0].n,0);
 const expiry=await alice.store.begin(document,{revision:2,requestKey:requestKey()});await f.db.query("UPDATE publishing_jobs SET run_until=now()-interval '1 second' WHERE id=$1",[expiry.job.id]);assert.equal((await alice.store.job(expiry.job.id)).error,'publishing_job_expired');await assert.rejects(alice.store.produce(expiry.job.id),/publishing_job_not_active/);
 await held(async job=>{await f.db.query("UPDATE publishing_jobs SET run_until=now()-interval '1 second' WHERE id=$1",[job.job.id]);},/publishing_job_not_active/);
 const abandon=await alice.store.begin(document,{revision:2,requestKey:requestKey()});await alice.store.abandon(abandon.job.id);assert.equal((await alice.store.job(abandon.job.id)).error,'publishing_continuation_unavailable');
 await held(()=>alice.store.remove(document),/publishing_job_missing/);await assert.rejects(alice.store.get(document),/publishing_document_missing/);assert.equal((await f.db.query('SELECT count(*)::int AS n FROM publishing_outputs')).rows[0].n,0);
});

test('request/data/metadata caps refuse atomically, expire only exact own receipts and retain deletion tombstones',async t=>{
 const f=await fixture();t.after(()=>f.close());const alice=f.context('alice'),bob=f.context('bob');const document=(await create(alice.store)).document.id;
 const now=new Date().toISOString();for(let n=1;n<LIMITS.requestCount;n++)await f.db.query('INSERT INTO publishing_requests(owner_key,request_key,fingerprint,resource_id,result,created_at) VALUES($1,$2,$3,$4,$5::jsonb,$6)',[alice.store.owner,requestKey(),'0'.repeat(64),'quota-'+n,'{}',now]);
 await assert.rejects(create(alice.store),/publishing_request_limit/);assert.equal((await alice.store.list()).documents.length,1);assert.equal((await create(bob.store)).document.revision,1);
 await f.db.query('DELETE FROM publishing_requests WHERE owner_key=$1 AND resource_id LIKE $2',[alice.store.owner,'quota-%']);
 for(let n=0;n<8;n++)await f.db.query('INSERT INTO publishing_blobs(id,owner_key,bytes,sha256) VALUES($1,$2,$3,$4)',[randomUUID(),alice.store.owner,4194304,'0'.repeat(64)]);
 await assert.rejects(alice.store.upload({title:'Over data quota',data:brochureImage(),mime:'image/png',requestKey:requestKey()}),/publishing_owner_quota/);assert.equal((await alice.store.assetList()).assets.length,0);
 await f.db.query('DELETE FROM publishing_blobs WHERE owner_key=$1',[alice.store.owner]);
 const expired=requestKey(),foreign=requestKey();await f.db.query("INSERT INTO publishing_requests(owner_key,request_key,fingerprint,resource_id,result,created_at) VALUES($1,$2,$3,'expired','{}'::jsonb,now()-interval '24 hours'),($4,$5,$3,'expired','{}'::jsonb,now()-interval '24 hours')",[alice.store.owner,expired,'0'.repeat(64),bob.store.owner,foreign]);await editView(alice.store,document,1);assert.equal((await f.db.query('SELECT count(*)::int AS n FROM publishing_requests WHERE request_key=$1',[expired])).rows[0].n,0);assert.equal((await f.db.query('SELECT count(*)::int AS n FROM publishing_requests WHERE request_key=$1',[foreign])).rows[0].n,1);
 // Exact JSONB-encoded request budget: eight legal individual receipts leave < one
 // compact pointer's room. Seeded SQL exercises accounting, not a rendered capacity claim.
 await f.db.query('DELETE FROM publishing_requests WHERE owner_key=$1',[alice.store.owner]);
 const padded=JSON.stringify({padding:'x'.repeat(262128)});
 for(let n=0;n<8;n++)await f.db.query('INSERT INTO publishing_requests(owner_key,request_key,fingerprint,resource_id,result) VALUES($1,$2,$3,$4,$5::jsonb)',[alice.store.owner,requestKey(),'0'.repeat(64),'encoded-'+n,padded]);
 const beforeDocuments=(await alice.store.list()).documents.length;await assert.rejects(create(alice.store),/publishing_request_bytes/);assert.equal((await alice.store.list()).documents.length,beforeDocuments);
 await f.db.query('DELETE FROM publishing_requests WHERE owner_key=$1 AND resource_id LIKE $2',[alice.store.owner,'encoded-%']);
 // Validated immutable models seed a near-full metadata account without 26 repeated
 // whole renderer runs; the next actual save must roll back revision, CAS and receipt.
 const large=(await alice.store.get(document)).document.model;large.stories[0].paragraphs=Array.from({length:1024},()=>({style:'body',runs:Array.from({length:24},()=>({text:''}))}));validate(large);
 const sort=v=>Array.isArray(v)?v.map(sort):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,sort(v[k])])):v;
 const largeJson=JSON.stringify(sort(large));assert.ok(Buffer.byteLength(largeJson)<LIMITS.modelBytes);for(let rev=10;rev<36;rev++)await f.db.query('INSERT INTO publishing_revisions(document_id,revision,owner_key,model,sha256) VALUES($1,$2,$3,$4::jsonb,$5)',[document,rev,alice.store.owner,largeJson,digest(largeJson)]);
 const held=(await f.db.query('SELECT sum(octet_length(model::text))::text AS bytes FROM publishing_revisions WHERE owner_key=$1',[alice.store.owner])).rows[0];assert.ok(Number(held.bytes)>LIMITS.ownerMetadataBytes);
 const before=(await f.db.query('SELECT count(*)::int AS n FROM publishing_revisions')).rows[0].n;await assert.rejects(editView(alice.store,document,2),/publishing_metadata_quota/);assert.equal((await f.db.query('SELECT count(*)::int AS n FROM publishing_revisions')).rows[0].n,before);assert.equal((await alice.store.get(document)).document.revision,2);
});

test('complete model undo stays original-owned, immutable, CAS fenced and validates every referenced asset',async t=>{
 const f=await fixture();t.after(()=>f.close());const alice=f.context('alice'),bob=f.context('bob'),first=(await create(alice.store)).document,id=first.id,target=structuredClone(first.model);target.pageView='single';target.characterStyles.accent={...target.characterStyles.default,size:18};target.paragraphStyles.caption={...target.paragraphStyles.body,align:'right'};
 const save=(model,baseRevision)=>alice.store.save(id,{baseRevision,requestKey:requestKey(),operations:[{op:'replace-model',model}]});assert.deepEqual((await save(target,1)).document.model,target);assert.deepEqual((await alice.store.get(id,1)).document.model,first.model);await assert.rejects(save(first.model,1),/publishing_revision_conflict/);
 const foreign=await bob.store.upload({title:'Other owner image',data:brochureImage(),mime:'image/png',requestKey:requestKey()}),invalid=structuredClone(target);invalid.assets=[{id:foreign.asset.id,sha256:foreign.asset.sha256,bytes:foreign.asset.bytes,mime:foreign.asset.mime}];await assert.rejects(save(invalid,2),/publishing_asset_missing/);assert.equal((await alice.store.get(id)).document.revision,2);
 alice.state.denied.add('document.change');await assert.rejects(save(first.model,2));alice.state.denied.clear();const restored=(await save(first.model,2)).document;assert.deepEqual(restored.model,first.model);assert.equal(restored.revision,3);assert.deepEqual((await alice.store.get(id,2)).document.model,target);
});
