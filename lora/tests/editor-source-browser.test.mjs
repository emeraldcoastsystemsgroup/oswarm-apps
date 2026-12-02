/** Actual caption/editor routes and forced SQL from the backend fixture; recorded worker, no auto-ack or GPU.
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | UX audit 2026-11-06: the studio shows one step at a time, so the identity name is saved from 1 Identity and the dataset caption is chosen in 2 Dataset (a character opened from the list continues at 2 Dataset).
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Verify the compiled route’s import refusal is readable while its unsaved caption remains editable.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Compare saved and worker-confirmed caption evidence in the actual tool route and editor.
 */
import{test,before,after}from'node:test';import assert from'node:assert/strict';import{createRequire}from'node:module';import{resolve}from'node:path';
import{startCaptionFixture}from'./editor-captions.fixture.mjs';
const toolchain=process.env.STORE_CI_TOOLCHAIN,platform=process.env.OSHAL_PLATFORM_ROOT;assert.ok(toolchain&&platform,'Explicit Store toolchain and shared UI roots required.');const require=createRequire(resolve(toolchain,'package.json')),express=require('express'),{chromium}=require('playwright');let browser;
before(async()=>browser=await chromium.launch({headless:true}));after(async()=>browser?.close());
async function saveReviewScreens(page,name){const dir=process.env.EDITOR_FOUNDATION_SCREENSHOT_DIR;if(!dir)return;const{mkdir}=await import('node:fs/promises');await mkdir(dir,{recursive:true});await page.screenshot({path:resolve(dir,name+'-desktop.png'),fullPage:true});await page.setViewportSize({width:412,height:915});await page.evaluate(()=>new Promise(requestAnimationFrame));const close=page.getByRole('button',{name:'Close inspector',exact:true});if(!await close.isVisible())await page.locator('.ef-tools').getByRole('button',{name:'Properties',exact:true}).click();await page.screenshot({path:resolve(dir,name+'-phone-properties.png'),fullPage:true});if(await close.isVisible())await close.click();await page.screenshot({path:resolve(dir,name+'-phone-document.png'),fullPage:true});}
test('APP-LORA-QUEUED-CAPTION-001 and APP-LORA-CAPTION-CONFIRMATION-001: saved identity and caption properties persist while pending worker source stays explicitly unapplied',async t=>{
 const fixture=await startCaptionFixture();t.after(()=>fixture.close());const app=fixture.app;assert.ok(app,'Backend fixture exposes its actual mounted router for UI extension.');
 const setImportStatus = async (status) => {
   const changed = await fixture.pool.query('UPDATE oshal_lora_dataset_images SET status=$2 WHERE id=$1', [fixture.imageId, status]);
   assert.equal(changed.rowCount, 1);
 };
 await setImportStatus('queued');
 await fixture.pool.query(`INSERT INTO oshal_lora_dataset_staging(image_id,content_type,byte_size,sha256,image,expires_at)
   VALUES($1,'image/png',8,$2,$3,NOW()+INTERVAL '10 minutes')`,
   [fixture.imageId, 'fixture', Buffer.from('fixture!')]);
 app.get('/api/lora/ui',(_q,res)=>res.sendFile(resolve(fixture.ctx.appPackageDir,'tools/lora.html')));
 // Named initial-list seams read the same real owned fixture tables; generation/model dispatch is absent.
 app.get('/api/lora/characters',async(_q,res)=>{const rows=(await fixture.ctx.pool.query('SELECT * FROM oshal_lora_characters WHERE owner_sub=$1',['alice'])).rows;res.json({characters:rows});});app.get('/api/lora/models',async(_q,res)=>res.json({models:(await fixture.ctx.pool.query('SELECT * FROM oshal_lora_models WHERE character_id=$1',[fixture.characterId])).rows}));
 app.use('/shared/ui',express.static(resolve(platform,'src/shared/ui')));app.use('/cockpit',express.static(resolve(platform,'src/pages/cockpit')));
 const context=await browser.newContext({viewport:{width:1280,height:915}});t.after(()=>context.close());const page=await context.newPage(),errors=[],writes=[];page.on('pageerror',error=>errors.push(error.message));page.on('request',request=>{if(request.method()!=='GET')writes.push(request.url());});page.on('dialog',dialog=>dialog.accept());page.setDefaultTimeout(10000);await page.goto(fixture.origin+'/api/lora/ui');await page.locator('.ef-shell').waitFor();await page.locator('[data-char-index]').filter({hasText:'Fixture character'}).click();
 const property=key=>page.locator('[data-editor-property="'+key+'"]');await property('display_name').waitFor();assert.equal(await property('trigger_word').isDisabled(),true);await page.locator('[data-step="identity"]').click();await property('display_name').fill('Edited actual identity');await page.locator('#saveIdentityName').click();await page.waitForFunction(()=>document.getElementById('sourceEditStatus').textContent.length>0);assert.match(await page.locator('#sourceEditStatus').textContent(),/Saved identity name revision 1/);const identity=await context.request.get(fixture.origin+'/api/lora/characters/fixture/editor');assert.equal((await identity.json()).displayName,'Edited actual identity');
 const saveCaption = page.locator('#saveSavedCaption');
 const captionDraft = 'A durable caption source, awaiting the worker';
 const dataset = await context.request.get(fixture.origin+'/api/lora/dataset?subject=fixture');
 assert.equal(dataset.status(), 200);
 const [queued] = (await dataset.json()).images;
 const caption = await context.request.get(fixture.origin+'/api/lora/dataset/'+fixture.imageId+'/caption?subject=fixture');
 assert.equal(caption.status(), 200);
 for (const receipt of [queued, (await caption.json()).image]) {
   assert.equal(receipt.status, 'queued');
   assert.equal(receipt.caption_status, 'queued');
   assert.equal(receipt.caption, 'Original caption');
   assert.equal(receipt.caption_revision, 0);
   assert.equal(receipt.applied_caption, null);
   assert.equal(receipt.applied_revision, null);
 }

 await page.locator('[data-step="dataset"]').click();
 await page.locator('[data-dataset-id="' + fixture.imageId + '"]').click();
 await page.locator('#captionReceipt').filter({ hasText: /Source revision 0 · No worker caption confirmed · queued/ }).waitFor();
 assert.equal(await page.locator('#appliedCaption').textContent(), 'Waiting for the original image import.');
 assert.equal(await property('savedCaption').inputValue(), 'Original caption');
 await property('savedCaption').fill(captionDraft);
 const refusal = page.waitForResponse((response) => response.request().method() === 'PATCH' && response.url().endsWith('/caption'));
 await saveCaption.click();
 assert.equal((await refusal).status(), 409);
 await page.locator('#sourceEditStatus').filter({ hasText: /^Wait for the original image import to finish before editing its caption[.]$/ }).waitFor({ timeout: 3000 });
 assert.equal(await property('savedCaption').inputValue(), captionDraft);
 assert.equal(fixture.commands.length, 0);
 assert.equal(fixture.tickets.length, 0);
 await setImportStatus('ready');
 await page.locator('#saveSavedCaption').click();await page.locator('#sourceEditStatus').filter({hasText:'Waiting for the GPU worker'}).waitFor();assert.match(await page.locator('#captionReceipt').textContent(),/Source revision 1 · applied 0 · pending/);assert.equal(await page.locator('#appliedCaption').textContent(),'Original caption');assert.equal(fixture.commands.length,1);assert.equal(fixture.tickets.length,1);for(const id of ['trainBtn','impBtn','overnightBtn'])assert.equal(await page.locator('#'+id).isDisabled(),true,'Pending caption source gates '+id);
 await page.reload();await page.locator('.ef-shell').waitFor();await page.locator('[data-char-index]').filter({hasText:'Edited actual identity'}).click();await page.locator('[data-dataset-id="'+fixture.imageId+'"]').click();assert.equal(await property('savedCaption').inputValue(),'A durable caption source, awaiting the worker');assert.equal(await page.locator('#appliedCaption').textContent(),'Original caption');await page.locator('#retrySavedCaption').click();await page.locator('#sourceEditStatus').filter({hasText:'Waiting for the GPU worker'}).waitFor();assert.equal(fixture.commands.length,2);assert.equal(await page.locator('#appliedCaption').textContent(),'Original caption');
 assert.equal(writes.some(url=>/\/(train|improve|validate)(?:\?|$)/.test(url)),false);assert.deepEqual(errors,[]);await saveReviewScreens(page,'lora');
});
