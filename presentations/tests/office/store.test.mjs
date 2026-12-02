/** CHANGE LOG
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Require an explicit downloadable representation for the authorized saved TXT revision.
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Exercise real RTF immutable-revision HTTP downloads, original actor rechecks, permission refusal and read-only persistence.
 */
import{test}from'node:test';import assert from'node:assert/strict';import{randomUUID}from'node:crypto';
import{fixture}from'./fixture.mjs';import{initial}from'../../tools/office/model.mjs';import{newObject}from'../../tools/office/operations.mjs';import{renderOffice}from'../../routes/office-editor/formats.mjs';
test('RTF HTTP exports the exact authorized saved revision with real MIME and filename without any writes',async t=>{
 const f=await fixture({http:true});t.after(()=>f.close());const alice=f.context('alice');
 const first=(await alice.store.create({kind:'docx',title:'Owned résumé',requestKey:randomUUID()})).document,page=first.model.pages[0],block=page.blocks[0];
 await alice.store.save(first.id,{baseRevision:1,requestKey:randomUUID(),operations:[{op:'update-block',page:page.id,id:block.id,patch:{runs:[{text:'Second revision',style:block.runs[0].style}]}}]});
 const queries=[];alice.state.sqlHook=async sql=>queries.push(sql);
 const endpoint=f.origin+'/api/presentations/editor/documents/'+first.id;
 const metadata=await fetch(endpoint+'/export?revision=1&format=rtf');assert.equal(metadata.status,200,await metadata.clone().text());
 const info=await metadata.json();assert.equal(info.mime,'text/rtf');assert.equal(info.revision,1);assert.equal(info.status,'ready');
 const response=await fetch(f.origin+info.downloadUrl),bytes=Buffer.from(await response.arrayBuffer());
 assert.equal(response.status,200);assert.equal(response.headers.get('content-type').split(';')[0],'text/rtf');assert.equal(response.headers.get('cache-control'),'private, no-store');
 assert.match(response.headers.get('content-disposition'),/^attachment; filename="Owned r_sum_\.rtf"$/);assert.equal(bytes.length,info.bytes);
 assert.match(bytes.toString('ascii'),/^\{\\rtf1/);assert.match(bytes.toString('ascii'),/Start writing/);assert.doesNotMatch(bytes.toString('ascii'),/Second revision/);
 assert.ok(queries.includes('BEGIN READ ONLY'));assert.ok(queries.every(sql=>!/^\s*(?:INSERT|UPDATE|DELETE|CREATE|ALTER|DROP)\b/i.test(sql)));
 alice.state.sqlHook=null;assert.equal((await alice.store.read(first.id)).document.revision,2);
 assert.equal((await fetch(f.origin+info.downloadUrl,{headers:{'x-office-test-owner':'bob'}})).status,404);
 assert.equal((await fetch(endpoint+'/revisions/99/content?format=rtf')).status,404);
 alice.state.denied.add('document.export');assert.equal((await fetch(f.origin+info.downloadUrl)).status,403);alice.state.denied.clear();
 for(const kind of['pptx','xlsx']){const doc=(await alice.store.create({kind,title:kind,requestKey:randomUUID()})).document;const refused=await fetch(f.origin+'/api/presentations/editor/documents/'+doc.id+'/revisions/1/content?format=rtf');assert.equal(refused.status,400);assert.equal((await refused.json()).error,'office_format_mismatch');}
});
test('RTF refuses permission or original-actor withdrawal at the final post-render authorization boundary',async t=>{
 const f=await fixture();t.after(()=>f.close());const alice=f.context('alice');
 const doc=(await alice.store.create({kind:'docx',title:'Guarded revision',requestKey:randomUUID()})).document;
 const authorize=alice.ctx.authorization.authorize;let count=0;
 alice.ctx.authorization.authorize=async input=>{if(input.permission==='document.export'&&++count===4)alice.state.denied.add('document.export');return authorize(input);};
 await assert.rejects(alice.store.export(doc.id,1,'rtf'),error=>error.code==='office_permission_denied');assert.equal(count,4);
 alice.state.denied.clear();count=0;const identity=alice.state.identity;
 alice.ctx.authorization.authorize=async input=>{if(input.permission==='document.export'&&++count===4)alice.state.identity={...identity,sub:'bob'};return authorize(input);};
 await assert.rejects(alice.store.export(doc.id,1,'rtf'),error=>error.code==='office_identity_changed');assert.equal(count,4);
 alice.state.identity=identity;alice.ctx.authorization.authorize=authorize;
});
test('real original-owned immutable revisions, sealed retries, conflict rejection and grant withdrawal',async t=>{const f=await fixture();t.after(()=>f.close());const alice=f.context('alice'),bob=f.context('bob'),requestKey=randomUUID(),created=await alice.store.create({kind:'pptx',title:'Owned deck',requestKey});const replay=await alice.store.create({kind:'pptx',title:'Owned deck',requestKey});assert.equal(replay.document.id,created.document.id);assert.equal(replay.document.replayed,true);await assert.rejects(bob.store.read(created.document.id),/unavailable/);const page=created.document.model.pages[0].id,object=newObject('rect'),input={baseRevision:1,requestKey:randomUUID(),operations:[{op:'add-object',page,object}]};const saved=await alice.store.save(created.document.id,input);assert.equal(saved.document.revision,2);assert.equal((await alice.store.read(created.document.id,1)).document.model.pages[0].objects.length,1);await assert.rejects(alice.store.save(created.document.id,{...input,requestKey:randomUUID()}),/newer revision/);assert.equal((await alice.store.save(created.document.id,input)).document.revision,2);alice.state.denied.add('document.export');await assert.rejects(alice.store.export(created.document.id,2),/role/);alice.state.denied.clear();alice.state.sqlAfter=async sql=>{if(sql.startsWith('INSERT INTO office_editor_revisions'))alice.state.denied.add('document.change');};await assert.rejects(alice.store.save(created.document.id,{baseRevision:2,requestKey:randomUUID(),operations:[{op:'update-object',page,id:object.id,patch:{fill:'#ff0000'}}]}),/role/);alice.state.sqlAfter=null;alice.state.denied.clear();assert.equal((await alice.store.read(created.document.id)).document.revision,2);assert.equal(Number((await f.db.query('SELECT count(*)::int AS n FROM office_editor_revisions')).rows[0].n),2);});
test('genuine Office import retains byte-exact original across editable revisions and separately guarded exports',async t=>{const f=await fixture();t.after(()=>f.close());const{store}=f.context('alice'),bytes=await renderOffice(initial('docx','Original report')),inspection=await store.inspect(bytes),result=await store.import({data:bytes.toString('base64'),name:'Original report.docx',sha256:inspection.sha256,acceptConversion:true,requestKey:randomUUID()});assert.equal(result.document.revision,1);assert.deepEqual((await store.original(result.document.id)).bytes,bytes);const page=result.document.model.pages[0],block=page.blocks[0];await store.save(result.document.id,{baseRevision:1,requestKey:randomUUID(),operations:[{op:'update-block',page:page.id,id:block.id,patch:{runs:[{text:'Changed in place',style:block.runs[0].style}]}}]});assert.deepEqual((await store.original(result.document.id)).bytes,bytes);const exported=await store.export(result.document.id,2);assert.equal(exported.mime,'application/vnd.openxmlformats-officedocument.wordprocessingml.document');assert.notDeepEqual(exported.bytes,bytes);const inspected=await store.inspect(exported.bytes);assert.equal(inspected.model.pages[0].blocks[0].runs[0].text,'Changed in place');await store.remove(result.document.id,2);await assert.rejects(store.original(result.document.id),/unavailable/);assert.equal(Number((await f.db.query('SELECT count(*)::int AS n FROM office_editor_original_parts')).rows[0].n),0);});
test('only exact original-owned exported bytes can restore hidden editable source without conversion review',async t=>{const f=await fixture();t.after(()=>f.close());const{store}=f.context('alice'),created=await store.create({kind:'pptx',title:'Attested export',requestKey:randomUUID()}),exported=await store.export(created.document.id,1),exact=await store.inspect(exported.bytes);assert.equal(exact.requiresConversion,false);assert.deepEqual(exact.model,created.document.model);assert.equal((await f.context('bob').store.inspect(exported.bytes)).requiresConversion,true);const{dependencies}=await import('../../routes/office-editor/formats.mjs'),zip=await dependencies().Zip.loadAsync(exported.bytes),record=JSON.parse(await zip.file('oshal/office.json').async('string'));record.model.pages[0].objects[0].runs[0].text='Hidden forged text';zip.file('oshal/office.json',JSON.stringify(record));const changed=await store.inspect(await zip.generateAsync({type:'nodebuffer'}));assert.equal(changed.requiresConversion,true);assert.equal(changed.model.pages[0].objects[0].runs[0].text,'Your presentation');assert.ok(changed.findings.some(value=>/no matching original-owned/.test(value.message)));await store.remove(created.document.id,1);assert.equal(Number((await f.db.query('SELECT count(*)::int AS n FROM office_editor_exports')).rows[0].n),0);});

test('MEDIA-OFFICE-PROTECTED-TEXT-DOWNLOAD-002 exports the saved TXT through an explicit attachment response', async t => {
  const f = await fixture({http: true});
  t.after(() => f.close());
  const alice = f.context('alice');
  const doc = (await alice.store.create({kind: 'docx', title: 'Saved text', requestKey: randomUUID()})).document;
  const path = '/api/presentations/editor/documents/' + doc.id;
  const raw = path + '/revisions/1/content?format=txt';

  const receiptResponse = await fetch(f.origin + path + '/export?revision=1&format=txt');
  assert.equal(receiptResponse.status, 200);
  const receipt = await receiptResponse.json();
  assert.equal(receipt.downloadUrl, raw + '&download=1');
  assert.match(receipt.mime, /^text\/plain/);

  const [preview, attachment] = await Promise.all([
    fetch(f.origin + raw),
    fetch(f.origin + receipt.downloadUrl),
  ]);
  assert.equal(preview.status, 200);
  assert.equal(attachment.status, 200);
  assert.match(preview.headers.get('content-type'), /^text\/plain/);
  assert.equal(attachment.headers.get('content-type'), 'application/octet-stream');
  assert.equal(attachment.headers.get('content-disposition'), 'attachment; filename="Saved text.txt"');
  const bytes = Buffer.from(await attachment.arrayBuffer());
  assert.equal(bytes.length, receipt.bytes);
  assert.deepEqual(bytes, Buffer.from(await preview.arrayBuffer()));
  assert.match(bytes.toString('utf8'), /Start writing/);
  assert.equal((await fetch(f.origin + receipt.downloadUrl, {headers: {'x-office-test-owner': 'bob'}})).status, 404);
  alice.state.denied.add('document.export');
  assert.equal((await fetch(f.origin + receipt.downloadUrl)).status, 403);
  assert.equal((await alice.store.read(doc.id)).document.revision, 1);
});
