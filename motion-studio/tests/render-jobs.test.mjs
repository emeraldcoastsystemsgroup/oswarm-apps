/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Prove real native staged render publication, source lineage, retries, original ownership, cancellation and integrity.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Verify the ten-minute budget and legacy timed-out receipt, and the phone size choice in the real browser flow.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Decode all 60 frames of a historical revision after a shorter revision is saved.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | Verify that reopening Export after reload recovers the original render and its bytes.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | Check the exact source link before the recovered Download becomes usable.
 */
import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {readdir,readFile,writeFile,unlink,symlink,link,lstat} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {MotionRenderJobs} from '../routes/render-jobs.mjs';
import {MotionBundleTransfers} from '../routes/bundle-transfers.mjs';
import {MotionProjectStore} from '../routes/project-store.mjs';
import {MotionOwnedBlobs} from '../routes/owned-blobs.mjs';
import {motionEngine} from '../routes/engine-client.mjs';
import {ownedAssets} from '../routes/assets.mjs';
import {startNativeSqlFixture} from './native-sql-fixture.mjs';
const exec=promisify(execFile),hash=b=>createHash('sha256').update(b).digest('hex');let fixture,ctx,store,project;const stores=[];
function source(ctx){let s;s=new MotionProjectStore(ctx,{decodeRaster:async bytes=>{const{data,info}=await fixture.sharp(bytes).png().toBuffer({resolveWithObject:true});return{bytes:data,type:'image/png',width:info.width,height:info.height};},blobs:new MotionOwnedBlobs(ctx,fixture.dataDir),revisionBlobs:new MotionOwnedBlobs(ctx,fixture.dataDir,{purpose:'revision'}),validateDocument:async(document)=>(await motionEngine(ctx,{op:'inspect',document,assets:await ownedAssets(document,s)})).document});stores.push(ctx);return s;}
const service=(c=ctx,s=store)=>new MotionRenderJobs(c,fixture.dataDir,s);
const input=(format='mp4')=>({project:project.id,revision:1,requestKey:randomUUID(),format,compId:String(Object.values(project.document.items).find(i=>i.kind.type==='Comp').id),maxSide:160});
before(async()=>{fixture=await startNativeSqlFixture();ctx=fixture.service('alice');store=source(ctx);const blank=await motionEngine(ctx,{op:'create'}),edited=await motionEngine(ctx,{op:'edit',document:blank.document,commands:[{command:'comp.new',params:{name:'Durable source',width:160,height:90,frameRate:30,duration:.1}},{command:'layer.newSolid',params:{name:'Red',color:'#ff0000',width:160,height:90}}]});project=await store.create({title:'Render source',document:edited.document,requestKey:randomUUID()});});
after(async()=>{if(!fixture)return;fixture.assign('alice','administrator');fixture.allow('alice','project.export');if(project)await store.delete(project.id);for(const c of stores)await c.pool.drain();await fixture?.close();});
async function disk(id){const parent=join(fixture.dataDir,'.motion-render-jobs');for(const key of await readdir(parent)){const p=join(parent,key,id+'.json');try{await lstat(p);return{meta:p,data:join(parent,key,id+'.data')};}catch(e){if(e.code!=='ENOENT')throw e;}}assert.fail('Missing stage');}
async function clear(id){await service().cancel(id);const files=await disk(id);await unlink(files.meta);}
async function bytes(id,size=8192){const pieces=[];let n=0;for(;;){const c=await service().chunk(id,n,size),b=Buffer.from(c.dataBase64,'base64');assert.equal(c.bytes,b.length);assert.equal(c.sha256,hash(b));assert.ok(b.length<=size);pieces.push(b);if(c.complete){assert.equal(c.nextOffset,null);break;}n=c.nextOffset;}return Buffer.concat(pieces);}
test('actual native MP4 completes exactly once with immutable source, bounded verified chunks and decodable red pixels',async()=>{const request=input(),jobs=service(),started=await jobs.begin(request);try{assert.equal(started.render.state,'queued');assert.equal((await jobs.begin(request)).render.id,started.render.id);assert.equal((await jobs.begin(request)).created,false);await assert.rejects(jobs.chunk(started.render.id,0),e=>e.code==='motion_render_not_ready');await assert.rejects(jobs.begin({...request,maxSide:80}),e=>e.code==='motion_render_replay_conflict');await jobs.produce(started.render.id);const ready=await jobs.status(started.render.id);assert.equal(ready.state,'ready');assert.equal(ready.revision,1);assert.equal(ready.frames,3);assert.equal(ready.completedFrames,3);const content=await bytes(ready.id);assert.equal(content.length,ready.bytes);assert.equal(hash(content),ready.sha256);const file=(await disk(ready.id)).data,probe=JSON.parse((await exec('ffprobe',['-v','error','-count_frames','-show_streams','-of','json',file])).stdout);assert.equal(probe.streams[0].nb_read_frames,'3');const rgb=(await exec('ffmpeg',['-v','error','-i',file,'-frames:v','1','-f','rawvideo','-pix_fmt','rgb24','pipe:1'],{encoding:'buffer',maxBuffer:1024*1024})).stdout;assert.ok(rgb[(45*160+80)*3]>245);await assert.rejects(jobs.produce(ready.id),e=>e.code==='motion_render_not_queued');assert.equal((await store.get(project.id)).revision,1);}finally{await clear(started.render.id);}});
test('transparent native sequence is readable only after completion and64KiB artifact fragments preserve full bundle SHA',async()=>{const jobs=service(),started=await jobs.begin(input('png-sequence'));try{await jobs.produce(started.render.id);const ready=await jobs.status(started.render.id),content=await bytes(ready.id,65536);assert.equal(hash(content),ready.sha256);assert.equal(ready.transparent,true);const listing=(await exec('tar',['-tf',(await disk(ready.id)).data])).stdout;assert.match(listing,/render.json/);assert.match(listing,/000000000002.png/);const bundles=new MotionBundleTransfers(ctx,fixture.dataDir),bundle=await bundles.prepareExport(store,project.id,1,randomUUID());try{const part=await bundles.readFragment(store,bundle.id,0);assert.equal(part.sha256,hash(Buffer.from(part.dataBase64,'base64')));assert.equal(part.bytes,Math.min(65536,bundle.bytes));assert.equal(part.totalBytes,bundle.bytes);assert.equal(part.nextOffset,part.complete?null:part.bytes);}finally{await bundles.cancel(bundle.id,'export');}}finally{await clear(started.render.id);}});

test('MEDIA-MOTION-FULL-PROFILE-001 renders all 60 frames from the historical source revision', async () => {
  const blank = await motionEngine(ctx, { op: 'create' });
  const edited = await motionEngine(ctx, {
    op: 'edit', document: blank.document, commands: [
      { command: 'comp.new', params: { name: 'Two-second preview', width: 640, height: 360, frameRate: 30, duration: 2 } },
      { command: 'layer.newSolid', params: { name: 'Red', color: '#ff0000', width: 640, height: 360 } },
    ],
  });
  const original = await store.create({ title: 'Saved full preview', document: edited.document, requestKey: randomUUID() });
  let renderId;
  try {
    const latest = await store.save(original.id, {
      baseRevision: original.revision, title: original.title, document: project.document, requestKey: randomUUID(),
    });
    assert.equal(latest.revision, original.revision + 1);
    const comp = Object.values(original.document.items).find((item) => item.kind.type === 'Comp');
    const jobs = service();
    const { render } = await jobs.begin({
      project: original.id, revision: original.revision, compId: String(comp.id),
      requestKey: randomUUID(), format: 'mp4', maxSide: 320,
    });
    renderId = render.id;
    assert.equal(render.frames, 60);
    await assert.rejects(jobs.chunk(renderId, 0), (error) => error.code === 'motion_render_not_ready');
    await jobs.produce(renderId);
    const ready = await jobs.status(renderId);
    assert.equal(ready.state, 'ready');
    assert.equal(ready.revision, original.revision);
    assert.equal(ready.documentSha256, render.documentSha256);
    assert.equal(ready.completedFrames, 60);
    assert.equal((await store.get(original.id)).revision, latest.revision);
    assert.equal(hash(await bytes(renderId)), ready.sha256);
    const file = (await disk(renderId)).data;
    const entries = 'stream=codec_name,width,height,r_frame_rate,duration,nb_read_frames';
    const { stdout } = await exec('ffprobe', ['-v', 'error', '-count_frames', '-show_entries', entries, '-of', 'json', file]);
    assert.deepEqual(JSON.parse(stdout).streams, [{
      codec_name: 'h264', width: 320, height: 180, r_frame_rate: '30/1', duration: '2.000000', nb_read_frames: '60',
    }]);
    await exec('ffmpeg', ['-v', 'error', '-xerror', '-i', file, '-f', 'null', '-']);
  } finally {
    try { if (renderId) await clear(renderId); }
    finally { await store.delete(original.id); }
  }
});
test('foreign owners, current revoked grants and cancellation during native production cannot publish output',async()=>{const jobs=service(),started=await jobs.begin(input('png-sequence')),bob=fixture.service('bob'),other=source(bob);try{await assert.rejects(service(bob,other).status(started.render.id),e=>e.code==='motion_render_not_found');fixture.deny('alice','project.export');await assert.rejects(jobs.status(started.render.id),e=>e.status===403);fixture.allow('alice','project.export');let stopped=false;const intercepted={...ctx,intent:async(name,value)=>{if(name==='engine.exchange'&&!stopped){stopped=true;await service().cancel(started.render.id);}return ctx.intent(name,value);}};await assert.rejects(service(intercepted,source(intercepted)).produce(started.render.id));const status=await jobs.status(started.render.id);assert.equal(status.state,'cancelled');await assert.rejects(jobs.chunk(status.id,0));await assert.rejects(readFile((await disk(status.id)).data),e=>e.code==='ENOENT');}finally{await clear(started.render.id);}});
test('corrupted bytes and hardlinked staged outputs refuse downloads; expired or orphaned jobs never become ready',async()=>{const jobs=service(),started=await jobs.begin(input());try{await jobs.produce(started.render.id);const files=await disk(started.render.id),original=await readFile(files.data);await writeFile(files.data,Buffer.from(original.map((v,i)=>i===0?v^1:v)));await assert.rejects(jobs.chunk(started.render.id,0),e=>e.code==='motion_render_integrity_error');await writeFile(files.data,original);const extra=files.data+'.link';await link(files.data,extra);await assert.rejects(jobs.chunk(started.render.id,0),e=>e.code==='motion_render_unsafe_file');await unlink(extra);const meta=JSON.parse(await readFile(files.meta,'utf8'));meta.state='rendering';delete meta.output;delete meta.chunkHashes;meta.created=Date.now()-310000;meta.runUntil=meta.created+300000;meta.expires=meta.created+3600000;await writeFile(files.meta,JSON.stringify(meta));const timedOut = await jobs.status(meta.id);assert.equal(timedOut.state,'failed');assert.equal(timedOut.error,'motion_export_timeout');meta.created=Date.now()-3601000;meta.runUntil=meta.created+300000;meta.expires=meta.created+3600000;await writeFile(files.meta,JSON.stringify(meta));await assert.rejects(jobs.status(meta.id),e=>e.status===410);meta.created=Date.now();meta.runUntil=meta.created+300000;meta.expires=meta.created+3600000;await writeFile(files.meta,JSON.stringify(meta));await unlink(files.data);await symlink('/etc/passwd',files.data);await assert.rejects(jobs.produce(meta.id),e=>e.code==='motion_render_not_queued');await unlink(files.data);}finally{await clear(started.render.id);}});

test('MEDIA-MOTION-RENDER-REOPEN-001 recovers a real detached render after reload and commits verified bytes',async()=>{
 const{createRequire}=await import('node:module'),{resolve}=await import('node:path'),{startBundleHttpFixture}=await import('./bundle-http-fixture.mjs');
 const http=await startBundleHttpFixture({foundation:true}),{chromium}=createRequire(resolve(process.env.STORE_CI_TOOLCHAIN,'package.json'))('playwright');let browser,p;
 try{
  const saved=await http.native.call('/projects',{method:'POST',body:{title:'Human render source',width:160,height:90,frameRate:30,duration:.1,requestKey:randomUUID()}});assert.equal(saved.status,200);p=saved.body.project;
  const edited = await http.native.call('/projects/' + p.id + '/operations', {method:'POST', body:{
   baseRevision:p.revision, requestKey:randomUUID(),
   commands:[{command:'layer.newText',params:{text:'Render source',size:16}}],
  }});
  assert.equal(edited.status,200);
  p = edited.body.project;
  const revision = new RegExp('source revision ' + p.revision);
  browser=await chromium.launch({headless:true,args:['--no-sandbox']});const page=await browser.newPage({viewport:{width:412,height:915}}),errors=[];page.on('pageerror',error=>errors.push(error.message));
  let starts = 0;
  page.on('request', request => {
   if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/motion-studio/render-jobs') starts++;
  });
  await page.addInitScript(() => {
   window.renderWrites = [];
   window.renderClosed = false;
   window.renderAborted = false;
   window.showSaveFilePicker = async () => ({ createWritable: async () => ({
    write: async bytes => window.renderWrites.push([...bytes]),
    close: async () => { window.renderClosed = true; },
    abort: async () => { window.renderAborted = true; },
   }) });
  });
  await page.goto(http.origin+'/api/motion-studio/app?project='+p.id);
  await page.getByRole('button', { name: 'Render', exact: true }).click();
  await page.getByLabel('Output size').selectOption('320');await page.click('#renderStart');try{await page.waitForFunction(()=>document.querySelector('#renderStatus').textContent.includes('Render complete'),{timeout:15000});}catch(error){throw new Error(JSON.stringify({render:await page.locator('#renderStatus').textContent(),uiError:await page.locator('#error').textContent(),status:await page.locator('#status').textContent(),jobs:(await http.native.call('/render-jobs')).body,errors,calls:http.native.calls.slice(-12).map(c=>({fn:c.fn,name:c.args?.name,error:c.args?.message,code:c.args?.code}))}));}
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  const receiptText=await page.locator('#renderReceipt').textContent();assert.match(receiptText,revision);let id=receiptText.match(/^Render ([0-9a-f-]{36})/)[1];
  const ready=await http.native.call('/render-jobs/'+id);assert.equal(ready.status,200);assert.equal(ready.body.render.state,'ready');assert.equal(ready.body.render.maxSide,320);
  const listed=await http.native.call('/render-jobs');assert.equal(listed.body.jobs[0].title,'Human render source');assert.equal((await http.native.call('/render-jobs',{actor:'bob'})).body.jobs.length,0);
  await page.reload();
  await page.getByRole('button', { name: 'Render', exact: true }).click();
  await page.waitForFunction(() => !document.querySelector('#renderDownload').disabled);
  assert.equal(await page.locator('#renderReceipt').textContent(), receiptText);
  assert.equal(starts, 1, 'reopening Export must reuse the original render');
  await page.click('#renderSaveFile');await page.waitForFunction(()=>window.renderClosed);const content=Buffer.from((await page.evaluate(()=>window.renderWrites)).flat());assert.equal(hash(content),ready.body.render.sha256);assert.equal(content.length,ready.body.render.bytes);assert.equal(await page.evaluate(()=>window.renderAborted),false);
  const firstId=id;await page.click('#renderCancel');await page.waitForFunction(()=>document.querySelector('#renderStatus').textContent.includes('Render cancelled'));await page.click('#renderStart');await page.waitForFunction(()=>document.querySelector('#renderStatus').textContent.includes('Render complete'));id=(await page.locator('#renderReceipt').textContent()).match(/^Render ([0-9a-f-]{36})/)[1];assert.notEqual(id,firstId,'confirmed cancellation allows a new render intent');
  let resumeBusy=true;await page.route('**/api/motion-studio/render-jobs/'+id,async route=>{if(resumeBusy){resumeBusy=false;await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'motion_render_busy'})});}else await route.continue();});
  await page.addInitScript(() => {
   window.renderReadyWithoutSource = false;
   new MutationObserver(() => {
    const download = document.getElementById('renderDownload');
    const source = document.getElementById('renderSource');
    if (download && !download.disabled && !source?.hasAttribute('href')) window.renderReadyWithoutSource = true;
   }).observe(document, { subtree:true, childList:true, attributes:true, attributeFilter:['href','disabled'] });
  });
  await page.goto(http.origin+'/api/motion-studio/app?renderJob='+id);
  await page.waitForFunction(() => !document.querySelector('#renderDownload').disabled);
  const href = await page.locator('#renderSource').getAttribute('href');
  const source = new URL(href, http.origin);
  assert.equal(source.searchParams.get('project'), p.id);
  assert.equal(source.searchParams.get('revision'), String(p.revision));
  assert.equal(source.searchParams.get('compId'), ready.body.render.compId);
  assert.equal(await page.evaluate(() => window.renderReadyWithoutSource), false);
  assert.equal(resumeBusy,false,'resume crosses an observed metadata-busy boundary');
  await page.waitForFunction(()=>document.querySelector('#error').hidden);
  assert.deepEqual(errors,[]);
  const statusPattern = '**/api/motion-studio/render-jobs/' + id;
  const elapsedReceipt = {...ready.body.render, id, state:'failed', error:'motion_export_timeout', completedFrames:2};
  await page.unroute(statusPattern);
  await page.route(statusPattern, route => route.fulfill({json:{render:elapsedReceipt}}));
  await page.goto(http.origin + '/api/motion-studio/app?project=' + p.id + '&renderJob=' + id);
  await page.getByText('Rendering stopped after 2 of 3 frames. Choose a shorter work area or retry in a moment.', {exact:true}).waitFor();
  assert.equal(await page.getByRole('button', {name:'Retry render'}).isEnabled(), true);
  assert.equal(await page.getByRole('button', {name:'Download render'}).isDisabled(), true);
  await page.unroute(statusPattern);
  assert.ok(http.native.calls.some(c=>c.fn==='intent'&&c.args.name==='package.keep_run_alive'&&c.args.input.kind==='engine'&&c.args.input.maxSeconds===615));
  assert.ok(http.native.calls.some(c=>c.fn==='package_run_finished'&&c.args.code===0));
  await browser.close();browser=null;await http.native.call('/render-jobs/'+id+'/cancel',{method:'POST',body:{id}});
 }finally{await browser?.close();if(p)await http.native.call('/projects/'+p.id,{method:'DELETE'});await http.close();}
});

test('declared agent render tools enforce held writes, bounded exact input and current export grants',async()=>{
 const tool=fixture.contract.tools.find(t=>t.name==='motion-start-render');assert.ok(tool.bound);const{createRequire}=await import('node:module'),{resolve}=await import('node:path'),yaml=createRequire(resolve(process.env.STORE_CI_TOOLCHAIN,'package.json'))('js-yaml'),definition=yaml.load(await readFile(fixture.definition,'utf8'));
 for(const[name,mode]of[['motion-start-render','ask'],['motion-cancel-render','ask'],['motion-render-status','auto'],['motion-list-renders','auto'],['motion-read-render-chunk','auto']]){const declared=definition.tools.find(t=>t.name===name);assert.equal(declared.defaultAuthMode,mode);assert.equal(declared.requiresApproval,mode==='ask');}
 const binary=process.env.MOTION_NATIVE_BINARY||'/tmp/oshal-creative-motion-native-target/debug/oshal-motion-native-fixture',valid=input();await exec(binary,['--tool-input',fixture.definition,'motion-start-render',JSON.stringify(valid)]);
 for(const invalid of[{...valid,owner:'bob'},{...valid,requestKey:undefined},{...valid,maxSide:4097},{...valid,format:'transparent-mp4'},{...valid,compId:9}])await assert.rejects(exec(binary,['--tool-input',fixture.definition,'motion-start-render',JSON.stringify(invalid)]));
 fixture.assign('alice','reader');try{const refused=await fixture.call('/render-jobs',{method:'POST',body:valid});assert.equal(refused.status,403);const denied=await fixture.call('/render-jobs');assert.equal(denied.status,403);}finally{fixture.assign('alice','administrator');}
 const jobs=service(),first=await jobs.begin(valid);try{await jobs.cancel(first.render.id);const next=await jobs.begin({...valid,requestKey:randomUUID()});try{assert.equal(next.created,true);assert.equal((await jobs.begin(valid)).render.state,'cancelled');}finally{await clear(next.render.id);}}finally{await clear(first.render.id);}
});

test('real native producer retries actual OS metadata contention while delayed status SQL holds no metadata lease',async()=>{
 const{DatabaseSync}=await import('node:sqlite');const jobs=service(),started=await jobs.begin(input('png-sequence'));let db,unlockTimer,held=false,releaseStatus,enteredStatus,settled=false;
 const entered=new Promise(done=>{enteredStatus=done;}),waiting=new Promise(done=>{releaseStatus=done;});
 const delayed=new Proxy(store,{get(target,key){if(key==='reference')return async(...args)=>{const result=await target.reference(...args);enteredStatus();await waiting;return result;};const value=Reflect.get(target,key);return typeof value==='function'?value.bind(target):value;}});
 const status=new MotionRenderJobs(ctx,fixture.dataDir,delayed).status(started.render.id).finally(()=>{settled=true;});
 try{
  await entered;
  const files=await disk(started.render.id),lock=join(files.meta.slice(0,files.meta.lastIndexOf('/')),'.lock.sqlite');
  const intercepted={...ctx,intent:async(name,value)=>{const result=await ctx.intent(name,value);if(name==='engine.exchange'&&!held&&JSON.parse(value.request.args.requestJson).op==='preview'){held=true;db=new DatabaseSync(lock,{allowExtension:false,timeout:0});db.exec('BEGIN EXCLUSIVE');unlockTimer=setTimeout(()=>{db.exec('ROLLBACK');db.close();db=null;},600);}return result;}};
  await service(intercepted,source(intercepted)).produce(started.render.id);
  assert.equal(held,true,'actual first native frame crosses a competing OS lock');assert.equal(settled,false,'slow current source/SQL status check does not hold the metadata lease');
  releaseStatus();await status;const ready=await jobs.status(started.render.id);assert.equal(ready.state,'ready');assert.equal(ready.completedFrames,3);assert.equal(hash(await bytes(ready.id)),ready.sha256);
 }finally{releaseStatus();await status.catch(()=>{});clearTimeout(unlockTimer);if(db){db.exec('ROLLBACK');db.close();}await clear(started.render.id);}
});

test('current export revocation during actual metadata contention stops retry and locally cleans only the producer output',async()=>{
 const{DatabaseSync}=await import('node:sqlite');const jobs=service(),started=await jobs.begin(input('png-sequence'));let db,unlockTimer,revokeTimer,held=false;
 try{
  const files=await disk(started.render.id),lock=join(files.meta.slice(0,files.meta.lastIndexOf('/')),'.lock.sqlite');
  const intercepted={...ctx,intent:async(name,value)=>{const result=await ctx.intent(name,value);if(name==='engine.exchange'&&!held&&JSON.parse(value.request.args.requestJson).op==='preview'){held=true;db=new DatabaseSync(lock,{allowExtension:false,timeout:0});db.exec('BEGIN EXCLUSIVE');revokeTimer=setTimeout(()=>fixture.deny('alice','project.export'),100);unlockTimer=setTimeout(()=>{db.exec('ROLLBACK');db.close();db=null;},500);}return result;}};
  await assert.rejects(service(intercepted,source(intercepted)).produce(started.render.id),e=>e.status===403);assert.equal(held,true);fixture.allow('alice','project.export');const failed=await jobs.status(started.render.id);assert.equal(failed.state,'failed');assert.equal(failed.error,'motion_permission_denied');await assert.rejects(readFile(files.data),e=>e.code==='ENOENT');assert.equal((await store.get(project.id)).revision,1);
 }finally{fixture.allow('alice','project.export');clearTimeout(unlockTimer);clearTimeout(revokeTimer);if(db){db.exec('ROLLBACK');db.close();}await clear(started.render.id);}
});

test('current cancellation during slow post-read source validation refuses cached chunk bytes',async()=>{
 const jobs=service(),started=await jobs.begin(input());let entered,release,count=0;const gate=new Promise(done=>{entered=done;}),wait=new Promise(done=>{release=done;});
 try{await jobs.produce(started.render.id);const delayed=new Proxy(store,{get(target,key){if(key==='reference')return async(...args)=>{const v=await target.reference(...args);if(++count===2){entered();await wait;}return v;};const v=Reflect.get(target,key);return typeof v==='function'?v.bind(target):v;}});const read=new MotionRenderJobs(ctx,fixture.dataDir,delayed).chunk(started.render.id,0);await gate;await jobs.cancel(started.render.id);release();await assert.rejects(read,e=>e.code==='motion_export_cancelled');assert.equal((await jobs.status(started.render.id)).state,'cancelled');}finally{release();await clear(started.render.id);}
});

test('current cancellation during producer post-publication source validation cannot report a successful output',async()=>{
 const jobs=service(),started=await jobs.begin(input());let entered,release,paused=false;const gate=new Promise(done=>{entered=done;}),wait=new Promise(done=>{release=done;});
 try{const files=await disk(started.render.id),delayed=new Proxy(store,{get(target,key){if(key==='reference')return async(...args)=>{const v=await target.reference(...args);if(!paused&&JSON.parse(await readFile(files.meta,'utf8')).state==='ready'){paused=true;entered();await wait;}return v;};const v=Reflect.get(target,key);return typeof v==='function'?v.bind(target):v;}});const produce=new MotionRenderJobs(ctx,fixture.dataDir,delayed).produce(started.render.id);await gate;await jobs.cancel(started.render.id);release();await assert.rejects(produce,e=>e.code==='motion_export_cancelled');assert.equal((await jobs.status(started.render.id)).state,'cancelled');await assert.rejects(readFile(files.data),e=>e.code==='ENOENT');}finally{release();await clear(started.render.id);}
});

test('rejected newly queued source acknowledgements and keep admission release capacity without abandoning a replayed job',async()=>{
 const failures=[];
 try{
  for(let n=0;n<3;n++){const delayed=new Proxy(store,{get(target,key){if(key==='reference')return async(...args)=>{const v=await target.reference(...args);fixture.deny('alice','project.export');return v;};const v=Reflect.get(target,key);return typeof v==='function'?v.bind(target):v;}});await assert.rejects(new MotionRenderJobs(ctx,fixture.dataDir,delayed).begin(input()),e=>e.status===403);fixture.allow('alice','project.export');}
  const listed=await service().list();for(const r of listed){assert.equal(r.state,'failed');failures.push(r.id);}
  assert.equal(failures.length,3,'rejected queue acknowledgements do not count as active capacity');
  const jobs=service(),request=input(),created=await jobs.begin(request);failures.push(created.render.id);await jobs.abandonQueued();assert.equal((await jobs.status(created.render.id)).state,'failed');
  const replay=service();assert.equal((await replay.begin(request)).created,false);assert.deepEqual(await replay.abandonQueued(),{abandoned:false});
  fixture.beforeIntent(async(actor,name)=>{if(actor==='alice'&&name==='package.keep_run_alive'){fixture.deny('alice','project.export');throw new Error('controlled keep admission refusal');}});
  const response=await fixture.call('/render-jobs',{method:'POST',body:input()});assert.equal(response.status,403);fixture.beforeIntent(null);fixture.allow('alice','project.export');
  const final=await service().list();for(const r of final){assert.equal(r.state,'failed');if(!failures.includes(r.id))failures.push(r.id);}assert.equal(final.length,5);
 }finally{fixture.beforeIntent(null);fixture.allow('alice','project.export');for(const id of failures)await clear(id);}
});
