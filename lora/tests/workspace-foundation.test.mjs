/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Exercise new-character properties and dataset source controls in the real shared editor without starting training.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | UX audit 2026-11-06: the studio opens on New character step 1 with Create character as its one primary and the other fields under a closed Advanced, Properties never repeats the creation form, the inline Concierge column is gone, the phone opens on the character list with one + New character, the stepper shows one step at a time, and Train/Validate/Improve/Overnight are withheld unless GET /worker reports a GPU worker. The creation case fills the form itself (Properties no longer carries it) and its Subject slug is made from the Name.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | The opens-ready case also proves no saved-source controls (Reload saved source) show before a character is chosen; red on the first stepper commit, where the list painted before the shared editor mounted that panel.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | + New character carries data-ef-floating, so the shell orb rests above it on a phone.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | RP-LORA-01: serve photo-upload.mjs + upload/preview fixture routes and exercise multi-photo upload with crop aspect/zoom and per-photo captions in Step 2 Dataset.
 * 6 | maintainer@emeraldcoastsystemsgroup.com | 1.10.5: LoRA Studio carries its own concierge (the kernel's one Jarvis chat window as lora-director), starting closed at every width so New character step 1 keeps the work area while Today's bar Concierge and the phone's bottom bar open LoRA Studio's own window instead of Create's.
 * 7 | maintainer@emeraldcoastsystemsgroup.com | Keep the required hero image visible, described and focusable on the identity step.
 * 8 | maintainer@emeraldcoastsystemsgroup.com | Verify the native worker availability notice leaves the saved source tools usable.
 * 9 | maintainer@emeraldcoastsystemsgroup.com | Check that staging captions and editing saved captions have distinct unavailable-worker guidance.
 * 10 | maintainer@emeraldcoastsystemsgroup.com | Verify the protected scorecard image action from the phone and report expired cells.
 */
import {test,before,after} from 'node:test';import assert from 'node:assert/strict';import {createRequire} from 'node:module';import {fileURLToPath} from 'node:url';import {resolve} from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url)),core=process.env.OSHAL_CORE_ROOT,platform=process.env.OSHAL_PLATFORM_ROOT;assert.ok(core&&platform,'Matching core and platform roots required.');
const requireCore=createRequire(resolve(core,'package.json')),express=requireCore('express'),{chromium}=requireCore('playwright');let browser;
const PNG_2X2=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFElEQVR42mNk+M9QzwAEjDAGACCKAoFF72hGAAAAAElFTkSuQmCC','base64');
before(async()=>{browser=await chromium.launch({headless:true});});after(async()=>{await browser?.close();});
async function fixture(t,width=1280,metadata=true,worker=null,scorecard=null){
 const app=express(),writes=[],uploads=[],dataset=[],character={subject:'test-character',display_name:'Test character',trigger_word:'testcharacter',hero_image:'hero.png',ident_prompt:'A blue test character',storage_key:'owned-test'};
 app.use(express.json({limit:'8mb'}));
 scorecard?.install(app);
 app.get('/api/lora/ui',(_req,res)=>res.sendFile(resolve(root,'tools/lora.html')));
 app.get('/api/lora/ui/photo-upload.mjs',(_req,res)=>res.type('application/javascript').sendFile(resolve(root,'tools/lora-photo-upload.mjs')));
 app.use('/shared/ui',express.static(resolve(platform,'src/shared/ui')));app.use('/cockpit',express.static(resolve(platform,'src/pages/cockpit')));
 app.get('/api/lora/characters/:subject/editor',(req,res)=>metadata?res.json({subject:req.params.subject,characterId:'11111111-1111-4111-8111-111111111111',displayName:character.display_name,revision:0,canConfigure:true,canExecute:false}):res.status(403).json({error:'Fixture source editor unavailable; saved evidence remains readable.'}));
 app.get('/api/lora/characters',(_req,res)=>res.json({characters:[character]}));app.get('/api/lora/models',(_req,res)=>res.json({models:scorecard?.models??[]}));app.get('/api/lora/dataset',(_req,res)=>res.json({images:dataset}));
 app.post('/api/lora/dataset/upload',(req,res)=>{uploads.push(req.body);const created=(req.body.photos||[]).map((p,idx)=>{const id=`00000000-0000-4000-8000-00000000000${dataset.length+idx+1}`;const bytes=Buffer.from(String(p.dataBase64||'').replace(/^data:[^,]+,/,''),'base64');const row={id,filename:`${p.name||'photo'}.png`,media_type:'image/png',byte_size:bytes.length,caption:p.caption,status:'queued',has_preview:true,caption_revision:0,applied_revision:null,caption_status:'queued',_bytes:bytes};dataset.unshift(row);return{id,filename:row.filename,caption:row.caption,status:'queued'};});res.status(201).json({status:'staged',count:created.length,photos:created,message:`${created.length} photos staged.`});});
 app.get('/api/lora/dataset/:imageId/caption',(req,res)=>{
  const row=dataset.find(item=>item.id===req.params.imageId);
  return row?res.json({image:row}):res.status(404).end();
 });
 app.get('/api/lora/dataset/:imageId/preview',(req,res)=>{const hit=dataset.find(r=>r.id===req.params.imageId);if(!hit)return res.status(404).end();res.type('image/png').send(hit._bytes);});
 if(worker!==null)app.get('/api/lora/worker',(_req,res)=>res.json(typeof worker==='boolean'?{gpuWorker:worker}:worker));
 app.post('/api/lora/characters',(req,res)=>{writes.push(req.body);res.json({subject:character.subject,message:'Fixture character saved; no training.'});});
 app.use((_req,res)=>res.status(404).json({error:'outside_fixture'}));const server=app.listen(0,'127.0.0.1');await new Promise(done=>server.once('listening',done));
 const context=await browser.newContext(width<800?{viewport:{width,height:915},isMobile:true,hasTouch:true}:{viewport:{width,height:900}});t.after(async()=>{await context.close();server.closeAllConnections();await new Promise(done=>server.close(done));});
 const page=await context.newPage(),errors=[];page.setDefaultTimeout(6000);page.on('pageerror',error=>errors.push(error.message));await page.goto('http://127.0.0.1:'+server.address().port+'/api/lora/ui');await page.locator('.ef-shell').waitFor();return{page,writes,uploads,errors};
}
const property=(page,key)=>page.locator('[data-editor-property="'+key+'"]');
async function change(page,key,value){await property(page,key).fill(value);await property(page,key).press('Tab');}
test('typed creation fields feed the existing Create character command and never start training',async t=>{
 const{page,writes,errors}=await fixture(t);const form=page.locator('#characterForm');
 await form.locator('[name=displayName]').fill('New character');await form.locator('[name=identPrompt]').fill('A green new character');
 await form.getByRole('button',{name:'Create character',exact:true}).click();await page.locator('#createResult').filter({hasText:'Fill in Hero image'}).waitFor();
 assert.equal(await page.locator('#characterAdvanced').evaluate(node=>node.open),false);
 assert.equal(await form.locator('[name=heroImage]').evaluate(node=>node===document.activeElement),true);assert.equal(writes.length,0);
 await form.locator('[name=heroImage]').fill('hero-new.png');await form.getByRole('button',{name:'Create character',exact:true}).click();await page.locator('#result').filter({hasText:/saved/i}).waitFor();
 assert.equal(writes.length,1);assert.equal(writes[0].subject,'new-character','a blank Subject slug is made from the Name');assert.equal(writes[0].identPrompt,'A green new character');
 assert.equal(await page.locator('[data-step="dataset"]').getAttribute('aria-current'),'step','a created character continues at 2 Dataset');assert.deepEqual(errors,[]);
});
test('the studio opens ready on New character step 1 with no duplicate form and its own concierge closed',async t=>{
 const{page,errors}=await fixture(t);await page.locator('[data-char-index]').first().waitFor();const form=page.locator('#characterForm');
 assert.equal(await form.isVisible(),true);assert.equal(await page.locator('#newCharacterTitle').textContent(),'New character');
 for(const name of ['displayName','triggerWord','identPrompt','heroImage'])assert.equal(await form.locator('[name='+name+']').isVisible(),true,name+' is on step 1');
 assert.equal(await page.locator('#characterAdvanced').evaluate(node=>node.open),false,'Advanced starts closed');
 assert.match(await form.locator('[name=heroImage]').getAttribute('aria-describedby'),/^heroImageHint$/);
 assert.match(await form.locator('#heroImageHint').innerText(),/already on your training worker/);
 for(const name of ['subject','negativePrompt','identityStructure','identityViolation','baseModel'])assert.equal(await page.locator('#characterAdvanced [name='+name+']').count(),1,name+' is under Advanced');
 assert.equal(await page.locator('.ef-inspector [data-editor-property]').count(),0,'Properties does not repeat the creation form');assert.equal(await page.locator('#sourceEditPanel').isVisible(),false,'no saved-source controls before a character is chosen');
 assert.equal(await page.locator('.ef-concierge').count(),1,'LoRA Studio carries its own concierge');assert.equal(await page.locator('.ef-concierge').isVisible(),false,'the concierge starts closed so New character keeps the work area');
 assert.equal(await page.locator('[data-step="identity"]').getAttribute('aria-current'),'step');for(const step of ['dataset','train','scorecards'])assert.equal(await page.locator('[data-step="'+step+'"]').isDisabled(),true,step+' waits for a character');
 assert.equal(await page.getByText('Select a character',{exact:false}).isVisible(),false);assert.equal(await page.locator('#characterForm label').filter({hasText:/on the worker|UTF-8|GPU worker/}).count(),0,'no worker jargon or byte limits in the labels');assert.deepEqual(errors,[]);
});
test('a phone opens on the character list with one New character, and a tap opens the character',async t=>{
 const{page,writes,errors}=await fixture(t,412);const row=page.locator('[data-home-index]').filter({hasText:'Test character'});await row.waitFor();
 assert.match(await row.textContent(),/0 versions · best score/);assert.equal(await page.locator('#characterForm').isVisible(),false);
 const fab=page.locator('#newCharacterFab');assert.equal(await fab.isVisible(),true);assert.equal(await fab.getAttribute('data-ef-floating'),'','+ New character is marked as the floating control the orb rests above');const box=await fab.boundingBox(),view=page.viewportSize();assert.ok(box.x+box.width>view.width-40&&box.y>view.height/2,'+ New character sits at the bottom right');
 await row.tap();await page.locator('#loraSteps').waitFor();assert.equal(await page.locator('[data-step="dataset"]').getAttribute('aria-current'),'step');assert.equal(await page.locator('#phoneHome').isVisible(),false);
 await page.locator('.ef-tools').getByRole('button',{name:'Properties',exact:true}).click();await property(page,'datasetCaption').waitFor();assert.equal(await property(page,'trigger_word').isDisabled(),true);
 await change(page,'datasetCaption','An owned training image caption');assert.equal(await page.locator('#datasetCaption').inputValue(),'An owned training image caption');
 await page.getByRole('button',{name:'Close inspector',exact:true}).click();await page.locator('.ef-tools').getByRole('button',{name:'Characters',exact:true}).click();await page.locator('#newCharacterBtn').click();
 await page.locator('#characterForm').waitFor();assert.equal(await page.locator('[data-step="identity"]').getAttribute('aria-current'),'step');
 assert.equal(writes.length,0);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);assert.deepEqual(errors,[]);
});
test('Train, Validate, Improve and Overnight are withheld without a GPU worker and offered with one',async t=>{
 for(const worker of [false,null,true]){
  const{page,writes,errors}=await fixture(t,1440,true,worker);await page.locator('[data-char-index]').filter({hasText:'Test character'}).click();await page.locator('[data-step="train"]').click();
  await page.locator('#vers').getByText(/No trained versions yet/).waitFor();const shown=worker===true;
  for(const id of ['trainBtn','valBtn','impBtn','overnightBtn','autoTog'])assert.equal(await page.locator('#'+id).isVisible(),shown,id+(shown?' offered':' withheld')+' with worker='+worker);
  assert.equal(await page.locator('#'+'trainBtn').count(),1,'withheld, not deleted');assert.equal(writes.length,0);assert.deepEqual(errors,[]);
 }
});

test('an unavailable source editor leaves the existing saved evidence readable and source fields disabled',async t=>{
 const{page,writes,errors}=await fixture(t,1280,false);await page.locator('[data-char-index]').filter({hasText:'Test character'}).click();await page.locator('#sourceEditStatus').filter({hasText:'Read-only saved evidence'}).waitFor();assert.equal(await property(page,'display_name').isDisabled(),true);assert.equal(await property(page,'datasetCaption').isDisabled(),true);await page.locator('[data-step="train"]').click();assert.equal(await page.locator('#vers').getByText(/No trained versions yet/).isVisible(),true);assert.equal(writes.length,0);assert.deepEqual(errors,[]);
});

test('Step 2 Upload photos crops, captions, and saves multiple device photos into the character dataset',async t=>{
 const{page,uploads,errors}=await fixture(t,1440,true,false);
 await page.locator('[data-char-index]').filter({hasText:'Test character'}).click();
 await page.locator('#uploadPhotosBtn').waitFor();
 await page.locator('#uploadPhotosInput').setInputFiles([
  {name:'pose-front.png',mimeType:'image/png',buffer:PNG_2X2},
  {name:'pose-side.png',mimeType:'image/png',buffer:PNG_2X2},
 ]);
 await page.locator('dialog#photoUploadSheet[open]').waitFor();
 await page.locator('[data-crop-aspect="3:4"]').click();
 await page.locator('#photoCaptionInput').fill('testcharacter, studio front pose');
 await page.locator('[data-thumb-index="1"]').click();
 await page.locator('#photoCaptionInput').fill('testcharacter, profile pose');
 await page.locator('#photoUploadSaveBtn').click();
 await page.locator('#datasetRows .lora-ds-thumb').first().waitFor();
 assert.equal(uploads.length,1);
 assert.equal(uploads[0].subject,'test-character');
 assert.equal(uploads[0].photos.length,2);
 assert.equal(await page.locator('#datasetRows .lora-ds-thumb').count(),2);
 assert.match(await page.locator('#datasetRows').textContent(),/studio front pose/);
 assert.match(await page.locator('#datasetRows').textContent(),/profile pose/);
 assert.deepEqual(errors,[]);
});

test('MEDIA-LORA-NATIVE-WORKER-STATUS-001 names the missing native executor and keeps the dataset available',async t=>{
 const {page,writes,errors}=await fixture(t,1440,true,{gpuWorker:false,workerRuntimeAvailable:false});
 await page.locator('[data-char-index]').filter({hasText:'Test character'}).click();
 await page.locator('[data-step="train"]').click();
 await page.getByText('GPU training and worker sync are unavailable on this installation.',{exact:true}).waitFor({timeout:3000});
 assert.equal(await page.locator('#trainBtn').isVisible(),false);
 await page.locator('[data-step="dataset"]').click();
 assert.equal(await page.getByRole('button',{name:'Upload photos',exact:true}).isVisible(),true);
 assert.equal(await page.locator('#datasetWorkerNotice').isVisible(),true);
 assert.match(await page.locator('#datasetWorkerNotice').textContent(),/initial caption.*after the original finishes importing/);
 assert.equal(await page.locator('#retrySavedCaption').getAttribute('hidden'),'');
 await page.locator('#uploadPhotosInput').setInputFiles({name:'saved-ref.png',mimeType:'image/png',buffer:PNG_2X2});
 await page.locator('#photoCaptionInput').fill('Saved synthetic reference');
 await page.locator('#photoUploadSaveBtn').click();
 await page.locator('#datasetRows [data-worker-status]').filter({hasText:'worker sync unavailable'}).waitFor();
 await page.getByRole('button',{name:'Edit saved-ref.png',exact:true}).click();
 await page.getByText('The original has not finished importing. Worker sync is unavailable, so you can’t save edits to this caption yet.',{exact:true}).waitFor();
 assert.match(await page.locator('#captionReceipt').textContent(),/Source revision 0 · No worker caption confirmed · queued/);
 assert.equal(await page.locator('#editSavedCaption').inputValue(),'Saved synthetic reference');
 assert.equal(writes.length,0);
 assert.deepEqual(errors,[]);
});

test('MEDIA-LORA-SCORECARD-IMAGE-HANDOFF-004 sends a hosted cell from a phone through its protected source',async t=>{
 const minted=[], types=[];
 let expired=false;
 const scorecard={
  models:[{version:3,status:'scored',overall:0.8}],
  install(app){
   app.get('/api/lora/scorecard',(_req,res)=>res.json({
    scorecard:{cells:[
     {cell:'front | soft',score:0.8},
     {cell:'side | soft',score:0.6,image:'/not-a-hosted-source'},
     {cell:'back | soft',score:0.7},
    ]},
    hostedCells:[0,2],
   }));
   app.get('/api/lora/cell-image',(req,res)=>{
    const {subject,version,cell}=req.query;
    if(subject!=='test-character'||version!=='3'||(cell!=='0'&&(cell!=='2'||expired))) return res.status(404).end();
    res.set('cache-control','private,no-store').type('image/png').send(PNG_2X2);
   });
   app.get('/api/artifacts/send-to.js',(_req,res)=>res.sendFile('src/pages/cockpit/js/components/send-to.js',{root:platform}));
   app.get('/api/artifacts/actions',(req,res)=>{
    types.push(req.query.type);
    res.json({actions:[{app:'create',id:'image-layer',label:'Add image layer in Create',mode:'open'}]});
   });
   app.post('/api/artifacts/handles',(req,res)=>{minted.push(req.body);res.status(201).json({ref:'art_scorecardfixture'});});
   app.get('/cockpit/',(_req,res)=>res.send('<title>Create receiver fixture</title>'));
  },
 };
 const {page,errors}=await fixture(t,390,true,false,scorecard);
 await page.locator('[data-home-index]').filter({hasText:'Test character'}).tap();
 await page.locator('[data-step="scorecards"]').tap();
 const gallery=page.locator('#gallery');
 await gallery.getByText('Scorecard · v3 · 3 cells',{exact:true}).waitFor();
 assert.equal(await gallery.getByText('no hosted image',{exact:true}).count(),1);
 assert.equal(await gallery.getByRole('button',{name:/Send scorecard image/}).count(),2);
 expired=true;
 await gallery.getByRole('button',{name:'Send scorecard image 3 to…',exact:true}).tap();
 await gallery.getByRole('status').filter({hasText:'This scorecard image is no longer available.'}).waitFor();
 assert.deepEqual(types,[]);
 assert.deepEqual(minted,[]);
 await gallery.getByRole('button',{name:'Send scorecard image 1 to…',exact:true}).tap();
 await page.getByRole('button',{name:'Add image layer in Create',exact:true}).tap();
 await page.waitForURL('**/cockpit/?app=create&artifact=art_scorecardfixture&artifactAction=image-layer');
 assert.deepEqual(types,['image/png']);
 assert.deepEqual(minted,[{source:'/api/lora/cell-image?subject=test-character&version=3&cell=0',type:'image/png',name:'lora-v3-cell-1.png'}]);
 assert.deepEqual(errors,[]);
});
