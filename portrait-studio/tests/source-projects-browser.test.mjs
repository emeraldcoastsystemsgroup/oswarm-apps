/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Chromium -> typed source HTTP -> disposable SQL; exact original PNG, stable crop IDs and assistant conflicts.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Verify narrow source-editor role creates and saves photo sources while paid portrait generation remains hidden.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | UX audit 2026-11-05: the generation notes are Step 3's #notes only (the inspector's copy is gone), so the concurrent-note check opens Step 3 and types there.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | The source title and Save source now open from the source's document menu in the app row, so the proof opens that menu before using them.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | UX audit 2026-11-05 SPLIT: saved photo sources are a row of the Your portraits view (reached by the app row's Your portraits button), and the embedded concierge column is gone, so the handoff proof reads the registered document session the shell Concierge uses: the saved identity, revision and selected crop, with no ask sent by the page itself.
 * 6 | maintainer@emeraldcoastsystemsgroup.com | 1.17.8 (Roger, 2026-11-17, production): the page carries Portrait Studio's own concierge again, the one chat window in the shared editor, so the handoff proof finds exactly one concierge pane and still reads the registered document session it hands over: the saved identity, revision and selected crop, with no ask sent by the page itself.
 * 7 | maintainer@emeraldcoastsystemsgroup.com | Reopen the persisted source from the empty phone document menu and keep Reload saved for an open source.
 */
import{test,before,after}from'node:test';import assert from'node:assert/strict';import Module,{createRequire}from'node:module';import{randomUUID,createHash}from'node:crypto';import{fileURLToPath}from'node:url';import{resolve}from'node:path';
import{fixture,dependencies}from'./fixtures/editor-source-postgres.fixture.mjs';
const root=fileURLToPath(new URL('../',import.meta.url)),platform=process.env.OSHAL_PLATFORM_ROOT,core=process.env.OSHAL_CORE_ROOT;assert.ok(platform&&core,'Canonical UI and existing Sharp runtime roots required');
process.env.NODE_PATH=[resolve(core,'node_modules'),process.env.NODE_PATH].filter(Boolean).join(':');Module._initPaths();
const require=dependencies(),requireCore=createRequire(resolve(core,'package.json')),express=require('express'),{chromium}=require('playwright'),sharp=requireCore('sharp');const{createSourceProjectRoutes}=await import('../routes/source-projects.mjs');const{clientCatalog}=createRequire(import.meta.url)('../routes/portrait-catalog.js');let browser,photo;
before(async()=>{browser=await chromium.launch({headless:true});photo=await sharp({create:{width:800,height:600,channels:3,background:'#4488aa'}}).png().toBuffer();});after(async()=>browser?.close());
async function saveReviewScreens(page,name){const dir=process.env.EDITOR_FOUNDATION_SCREENSHOT_DIR;if(!dir)return;const{mkdir}=await import('node:fs/promises');await mkdir(dir,{recursive:true});await page.screenshot({path:resolve(dir,name+'-desktop.png'),fullPage:true});await page.setViewportSize({width:412,height:915});await page.evaluate(()=>new Promise(requestAnimationFrame));const close=page.getByRole('button',{name:'Close inspector',exact:true});if(!await close.isVisible())await page.locator('.ef-tools').getByRole('button',{name:'Properties',exact:true}).click();await page.screenshot({path:resolve(dir,name+'-phone-properties.png'),fullPage:true});if(await close.isVisible())await close.click();await page.screenshot({path:resolve(dir,name+'-phone-document.png'),fullPage:true});}

test('photo source saves/reopens exact original bytes and assistant crop edits use immutable typed revisions',async t=>{
 const{pool,admin}=await fixture(t,'portrait_source'),actor={issuer:'https://fixture.example',sub:'photo-person',principalId:'photo-principal',tenantIds:['photo-tenant'],isActive:true};let allowed=true,generations=0;const asks=[];
 const ctx={appPackageDir:root,pool,authorization:{currentActor:()=>actor,authorize:async()=>({allowed})}},app=express();app.use('/api/portrait-studio',createSourceProjectRoutes(ctx));app.post('/api/swarm/bots/:bot/ask',express.json(),(req,res)=>{asks.push({bot:req.params.bot,...req.body});res.status(503).json({error:'fixture_source_ai_unavailable'});});
 app.get('/api/portrait-studio/app',(_q,res)=>res.sendFile(resolve(root,'tools/portrait-studio.html')));for(const [path,file]of[['capture-module','portrait-capture.js'],['face-module','portrait-face.js']])app.get('/api/portrait-studio/'+path,(_q,res)=>res.sendFile(resolve(root,'tools',file)));
 app.get('/api/portrait-studio/permissions',(_q,res)=>res.json({permissions:{view:true,read:true,create:true,change:true,delete:true,export:true},unavailable:{email:true}}));app.get('/api/portrait-studio/catalog',(_q,res)=>res.json(clientCatalog()));app.get('/api/portrait-studio/provider',(_q,res)=>res.json({configured:true,provider:'synthetic-no-generation'}));app.get('/api/portrait-studio/portraits',(_q,res)=>res.json({portraits:[]}));app.post('/api/portrait-studio/portraits',(_q,res)=>{generations++;res.status(503).json({error:'no_provider_in_source_proof'});});app.get('/api/artifacts/picker.js',(_q,res)=>res.type('js').send('window.oshalArtifactPicker=undefined;'));
 app.use('/shared/ui',express.static(resolve(platform,'src/shared/ui')));app.use('/cockpit',express.static(resolve(platform,'src/pages/cockpit')));app.use((_q,res)=>res.status(404).json({error:'outside_source_fixture'}));const server=app.listen(0,'127.0.0.1');await new Promise(done=>server.once('listening',done));const context=await browser.newContext({viewport:{width:1280,height:915}});t.after(async()=>{await context.close();server.closeAllConnections();await new Promise(done=>server.close(done));});
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());page.setDefaultTimeout(8000);const origin='http://127.0.0.1:'+server.address().port,url=origin+'/api/portrait-studio/app',save=()=>page.getByRole('button',{name:'Save source',exact:true}),menu=async()=>{const d=page.locator('#sourceMenu');if(!await d.evaluate(e=>e.open))await d.locator('summary').click();},property=key=>page.locator('[data-editor-property="'+key+'"]');await page.goto(url);await page.locator('#sourceMenu').waitFor({state:'attached'});await page.locator('#fileInput').setInputFiles({name:'Original.png',mimeType:'image/png',buffer:photo});await property('crop-w').waitFor();await menu();await page.getByLabel('Source title',{exact:true}).fill('Owned original crop');await property('crop-w').fill('240');await menu();await save().click();await page.getByText('Saved photo source revision 1.',{exact:true}).waitFor();
 const row=(await admin.query('SELECT * FROM portrait_source_revisions ORDER BY revision')).rows[0],id=row.project_id,model=row.model,asset=model.photos[0],crop=asset.crops[0];assert.equal(crop.w,240);assert.equal(crop.h,300);assert.equal(asset.sha256,createHash('sha256').update(photo).digest('hex'));const content=await context.request.get(origin+'/api/portrait-studio/source-assets/'+asset.assetId+'/content');assert.equal(content.status(),200);assert.deepEqual(await content.body(),photo);
 await page.setViewportSize({width:390,height:844});
 await page.reload();
 await page.locator('#sourceMenu').waitFor({state:'attached'});
 await menu();
 await page.getByRole('button',{name:'Open saved photo sources',exact:true}).click();
 const library=page.getByRole('heading',{name:'Saved photo sources',exact:true});
 await library.waitFor();
 assert.equal(await library.evaluate(heading=>heading===document.activeElement),true);
 await page.getByRole('button',{name:'Owned original crop · revision 1',exact:true}).click();
 await page.getByText('Opened photo source revision 1.',{exact:true}).waitFor();
 await menu();
 const reloadSaved=page.getByRole('button',{name:'Reload saved',exact:true});
 assert.equal(await reloadSaved.isEnabled(),true);
 await reloadSaved.click();
 await page.getByText('Opened photo source revision 1.',{exact:true}).waitFor();
 await page.setViewportSize({width:1280,height:915});
 await property('crop-w').waitFor();
 assert.equal(Number(await property('crop-w').inputValue()),240);
 assert.equal(await page.locator('.ef-concierge').count(),1,'Portrait Studio\'s own concierge, the one chat window, reads the document session');const handed=await page.evaluate(()=>window.__oshalDocumentSession.prepare());assert.equal(asks.length,0);assert.equal(handed.recordId,id);assert.equal(handed.fields.revision,1);assert.deepEqual(handed.selection.ids,[crop.id]);
 const updated=await context.request.post(origin+'/api/portrait-studio/source-projects/'+id+'/edits',{data:{id,baseRevision:1,requestKey:randomUUID(),operations:[{op:'set-crop',id:crop.id,values:{x:10}}]}});assert.equal(updated.status(),200,await updated.text());await page.evaluate(()=>window.__oshalDocumentSession.refresh());assert.equal(Number(await property('crop-x').inputValue()),10);await page.getByRole('button',{name:'Undo crop',exact:true}).click();assert.equal(Number(await property('crop-x').inputValue()),Math.round(crop.x*100000)/100000);await page.getByRole('button',{name:'Redo crop',exact:true}).click();assert.equal(Number(await property('crop-x').inputValue()),10);const stored=(await admin.query('SELECT model FROM portrait_source_revisions WHERE revision=2')).rows[0].model;assert.equal(stored.photos[0].crops[0].id,crop.id);assert.equal(stored.photos[0].assetId,asset.assetId);
 await page.locator('#stepper').getByRole('button',{name:'3 Generate',exact:true}).click();await page.locator('#notes').fill('Keep my concurrent browser note');await page.locator('#notes').press('Tab');const next=await context.request.post(origin+'/api/portrait-studio/source-projects/'+id+'/edits',{data:{baseRevision:2,requestKey:randomUUID(),operations:[{op:'set-crop',id:crop.id,values:{x:20}}]}});assert.equal(next.status(),200);const refusal=await page.evaluate(async()=>{try{await window.__oshalDocumentSession.refresh();return'';}catch(e){return e.message;}});assert.match(refusal,/while you were editing/);assert.equal(await page.locator('#notes').inputValue(),'Keep my concurrent browser note');allowed=false;assert.equal((await context.request.get(origin+'/api/portrait-studio/source-assets/'+asset.assetId+'/content')).status(),403);assert.equal(generations,0);assert.deepEqual(errors,[]);await saveReviewScreens(page,'portrait-studio');
});

test('source-editor role creates and saves photo sources when paid generation is disabled',async t=>{
 const{pool,admin}=await fixture(t,'portrait_source_editor'),actor={issuer:'https://fixture.example',sub:'source-editor-person',principalId:'source-editor-principal',tenantIds:['photo-tenant'],isActive:true};let generations=0,providerCalls=0;
 const grants=new Set(['portrait.view','portrait.read','portrait.source.create','portrait.change','portrait.export']);
 const ctx={appPackageDir:root,pool,authorization:{currentActor:()=>actor,authorize:async({permission})=>({allowed:grants.has(permission)})}},app=express();
 app.use('/api/portrait-studio',createSourceProjectRoutes(ctx));
 app.get('/api/portrait-studio/app',(_q,res)=>res.sendFile(resolve(root,'tools/portrait-studio.html')));
 for(const [path,file]of[['capture-module','portrait-capture.js'],['face-module','portrait-face.js']])app.get('/api/portrait-studio/'+path,(_q,res)=>res.sendFile(resolve(root,'tools',file)));
 app.get('/api/portrait-studio/permissions',(_q,res)=>res.json({permissions:{view:true,read:true,create:false,'source.create':true,change:true,delete:false,export:true},unavailable:{email:true}}));
 app.get('/api/portrait-studio/catalog',(_q,res)=>res.json(clientCatalog()));
 app.get('/api/portrait-studio/provider',(_q,res)=>{providerCalls++;res.status(403).json({error:'portrait_permission_denied'});});
 app.get('/api/portrait-studio/portraits',(_q,res)=>res.json({portraits:[]}));
 app.post('/api/portrait-studio/portraits',(_q,res)=>{generations++;res.status(403).json({error:'portrait_permission_denied'});});
 app.get('/api/artifacts/picker.js',(_q,res)=>res.type('js').send('window.oshalArtifactPicker=undefined;'));
 app.use('/shared/ui',express.static(resolve(platform,'src/shared/ui')));app.use('/cockpit',express.static(resolve(platform,'src/pages/cockpit')));app.use((_q,res)=>res.status(404).json({error:'outside_source_fixture'}));
 const server=app.listen(0,'127.0.0.1');await new Promise(done=>server.once('listening',done));const context=await browser.newContext({viewport:{width:1280,height:915}});
 t.after(async()=>{await context.close();server.closeAllConnections();await new Promise(done=>server.close(done));});
 const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(8000);
 const origin='http://127.0.0.1:'+server.address().port,save=()=>page.getByRole('button',{name:'Save source',exact:true}),menu=async()=>{const d=page.locator('#sourceMenu');if(!await d.evaluate(e=>e.open))await d.locator('summary').click();},property=key=>page.locator('[data-editor-property="'+key+'"]');
 await page.goto(origin+'/api/portrait-studio/app');await page.locator('#sourceMenu').waitFor({state:'attached'});
 await menu();assert.equal(await page.getByLabel('Source title',{exact:true}).isDisabled(),false);
 assert.equal(await page.locator('#generateBtn').isHidden(),true);
 await page.locator('#fileInput').setInputFiles({name:'SourceOnly.png',mimeType:'image/png',buffer:photo});
 await property('crop-w').waitFor();await menu();await page.getByLabel('Source title',{exact:true}).fill('Source-only project');
 await property('crop-w').fill('220');await menu();await save().click();
 await page.getByText('Saved photo source revision 1.',{exact:true}).waitFor();
 const row=(await admin.query('SELECT * FROM portrait_source_revisions ORDER BY revision')).rows[0];
 assert.equal(row.model.title,'Source-only project');assert.equal(row.model.photos[0].crops[0].w,220);
 assert.equal(await page.locator('#generateBtn').isHidden(),true);
 assert.equal(generations,0);assert.equal(providerCalls,0);assert.deepEqual(errors,[]);
});
