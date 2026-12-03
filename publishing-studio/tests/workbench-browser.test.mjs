/** Genuine Chromium -> mounted app -> original-owner disposable SQL -> framed Typst.
 * CHANGE LOG: 1 | maintainer@emeraldcoastsystemsgroup.com | Keep the explicit host module seam and prove drafts no longer disable automatic-save chat.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Mount actual shared editor/cards and verify a held approval refreshes the same real SQL publication.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | 0.4.0, the design-standard screen: the same proofs through the controls a person now has (the frame chosen on the page, typing that applies as you type, Arrange's one inspector, Render and check in Share and export, Saved history, the Concierge tab, the phone's Concierge tool), and the fence test's pending buffer is a page setting, since story text no longer waits for Apply. A selection change with unapplied fields is refused in the page, never through a browser dialog.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | The concierge pane is the kernel's one chat window (kernel 00c62f98; Roger, 2026-11-16: every concierge is the core Jarvis chat window, with its model menu). The approval proof asks in the window through the fixture's stand-in kernel (shared-ui.mjs sharedEditor): the person's words alone reach publishing-editor with the saved publication at revision 4 on the context (the old pane's "Current saved document and selection" suffix is gone), the card waits in the window, Approve runs the held operations on the real store and the page shows revision 5 in single view; on a phone the Concierge tool opens the window in a sheet with its composer in view and nothing wider than the screen.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | The concierge each case opens is asserted by its address (the coordinator's rule after Roger's 2026-11-17 02:22Z report, where a concierge opened as another application's): the one chat window, /api/jarvis/?concierge=publishing-studio&bot=publishing-editor, read with scripts/one-chat-window/today-host.mjs windowAddress.
 * 6 | maintainer@emeraldcoastsystemsgroup.com | Keep a draft editable after a text-profile or temporary save refusal and verify the retry writes a real revision.
 * 7 | maintainer@emeraldcoastsystemsgroup.com | A real expired PDF receipt retains the saved page and enables an actual retry.
 * 8 | maintainer@emeraldcoastsystemsgroup.com | Prove a lost render admission reply can be retried against the same job and download real PDF bytes.
 * 9 | maintainer@emeraldcoastsystemsgroup.com | Prove upload refusal retains the saved page and images and accepts a replacement file.
 * 10 | maintainer@emeraldcoastsystemsgroup.com | Recover a durable queued PDF after commit acknowledgement is lost before continuation capture.
 * 11 | maintainer@emeraldcoastsystemsgroup.com | Download the saved PDF from its protected revision URL at phone width.
 * 12 | maintainer@emeraldcoastsystemsgroup.com | Exercise a phone file-picker cancel and a corrected PNG from the same path over the mounted editor.
 * 13 | maintainer@emeraldcoastsystemsgroup.com | Verify real saved layout, page PNG and MP4 browser attachments against the protected revision.
 * 14 | maintainer@emeraldcoastsystemsgroup.com | Recover a dropped automatic attachment with a visible, revision-scoped link.
 * Bot/controller responses are explicit transport seams here, not installed/provider proof.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fixture} from './fixtures/fixture.mjs';
import {brochureImage} from './fixtures/brochure.mjs';
import {requireRuntime} from './fixtures/runtime.mjs';
import {mountSharedEditor,sharedEditor} from './fixtures/shared-ui.mjs';
import {createPublication,openStudio,choose,pick,done} from './fixtures/publishing-ui.mjs';
import {chatWindow,sendInWindow} from '../../scripts/one-chat-window/kernel-window.mjs';
import {windowAddress} from '../../scripts/one-chat-window/today-host.mjs';
/** The window a Concierge opened is Publishing's own concierge, by its address. */
async function publishingConcierge(scope){const where=await windowAddress(scope);assert.deepEqual([where.path,where.app,where.bot],['/api/jarvis/','publishing-studio','publishing-editor'],'the one chat window as Publishing\'s own concierge');}
const {chromium}=requireRuntime('playwright');
test('real page editor saves/reopens drafts, renders exact PDF previews and handles native-shaped approval cards',{timeout:180000},async()=>{
 const proposal={id:'publishing-source-held-'+randomUUID(),app:'publishing-studio',toolName:'publishing-apply-edits',label:'Apply layout change',input:{operationsJson:'[{"op":"set-view","pageView":"single"}]'},mode:'ask',expiresAt:new Date(Date.now()+180000).toISOString()};
 // The concierge's answer carries the card for the turn's own saved publication and revision.
 const {kernel,extend}=sharedEditor({answer:ask=>{proposal.input={...proposal.input,document:ask.context.recordId,baseRevision:ask.context.fields.revision,requestKey:randomUUID()};return{answer:'A layout change is waiting for your approval.',packageToolProposal:proposal};}});
 const f=await fixture({http:true,extend}),browser=await chromium.launch({headless:true});
 const page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true}),errors=[],writes=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(r.method()!=='GET')writes.push(r.url());});
 let approvals=0;
 await page.route('**/api/jarvis/package-tools/proposals/*',r=>r.fulfill({json:proposal}));
 await page.route('**/api/jarvis/package-tools/execute',async r=>{
  approvals++;assert.equal(r.request().headers()['x-oshal-package-tool'],'1');assert.deepEqual(r.request().postDataJSON(),{proposalId:proposal.id});
  // The explicit controller seam dispatches only the held operations to the real owned store.
  const result=await f.context('alice').store.save(proposal.input.document,{baseRevision:proposal.input.baseRevision,requestKey:proposal.input.requestKey,operations:JSON.parse(proposal.input.operationsJson)});
  return r.fulfill({json:{status:200,result}});
 });
 try{
  const created=await createPublication(f,{title:'Browser owned publication',pageCount:2});await openStudio(page,f.url,created.id);
  assert.equal(await page.locator('#page-rail button').count(),2);assert.equal(await page.locator('#spread .page-board > svg').count(),2);
  const otherFrame=page.locator('.page-board').nth(1).locator('.selection-box').first();await otherFrame.scrollIntoViewIfNeeded();const bounds=await otherFrame.boundingBox();assert.ok(bounds);await page.mouse.move(bounds.x+20,bounds.y+20);await page.mouse.down();await page.mouse.move(bounds.x+32,bounds.y+20,{steps:3});await page.mouse.up();assert.ok(Number(await page.locator('#x').inputValue())>36,'drag selects and moves a frame on the other facing page');await page.locator('#undo').click();assert.equal(Number(await page.locator('#x').inputValue()),36);await page.getByRole('button',{name:'Page 1',exact:true}).click();
  await choose(page,'frame1');await page.locator('#story-text').fill('Actual human editor text saved in immutable SQL.');assert.match(await page.locator('#revision').innerText(),/unsaved/);assert.equal(await page.locator('#chat-send').isDisabled(),false);
  assert.match(await page.locator('#spread [data-text-for="frame1"] .pub-text-body').innerText(),/^Actual human editor text/,'what is typed is drawn in its frame at once');
  await page.locator('#undo').click();assert.equal(await page.locator('#save').isDisabled(),true);await page.locator('#redo').click();await page.locator('#save').click();await page.waitForFunction(()=>document.querySelector('#revision').textContent==='Revision 2'&&!document.querySelector('#render').disabled);
  const documents=await (await fetch(f.url+'/api/publishing-studio/documents')).json(),id=documents.documents[0].id;const saved=await (await fetch(f.url+'/api/publishing-studio/documents/'+id)).json();assert.equal(saved.document.model.stories[0].paragraphs[0].runs[0].text,'Actual human editor text saved in immutable SQL.');
  await page.locator('.pub-toolrow').getByRole('button',{name:'Arrange'}).click();const x=page.locator('[data-editor-property="x"]');await x.fill('40');await x.press('Tab');await page.waitForFunction(()=>document.querySelector('#x').value==='40');await page.locator('#save').click();await page.waitForFunction(()=>document.querySelector('#revision').textContent==='Revision 3'&&!document.querySelector('#render').disabled);
  await page.locator('#page-view').selectOption('facing');assert.equal(await page.locator('#spread .page-board > svg').count(),2);await page.locator('#save').click();await page.waitForFunction(()=>document.querySelector('#revision').textContent==='Revision 4'&&!document.querySelector('#render').disabled);
  await pick(page,'#more-menu','Render and check');await page.locator('dialog[open] #render').click();await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('Render ready'),{timeout:90000});await page.waitForFunction(()=>document.querySelectorAll('#spread .page-board > svg > image').length===2);assert.match(await page.locator('#preflight').innerText(),/sourceSha256/);
  const layoutDownload=page.waitForEvent('download');await page.locator('dialog[open] #export-layout').click();assert.match((await layoutDownload).suggestedFilename(),/\.json$/);await done(page);
  const downloaded=page.waitForEvent('download');await page.locator('#export-pdf').click();assert.match((await downloaded).suggestedFilename(),/\.pdf$/);
  await pick(page,'#more-menu','Saved history');await page.locator('dialog[open] #reopen').click();await page.waitForFunction(()=>document.querySelector('#revision').textContent==='Revision 4'&&!document.querySelector('#render').disabled&&document.querySelector('#story-text').value.startsWith('Actual human'));if(await page.locator('dialog[open]').count())await done(page);
  await page.locator('.pub-tab',{hasText:'Concierge'}).click();const chat=await chatWindow(page.locator('.ef-assistant'));await publishingConcierge(page.locator('.ef-assistant'));
  const {ask}=await sendInWindow(chat,'Suggest an edit',locator=>locator.click(),kernel);
  assert.deepEqual([ask.bot,ask.context.app,ask.message],['publishing-editor','publishing-studio','Suggest an edit'],'the person\'s words alone reach Publishing\'s bot');
  assert.equal(ask.context.recordId,ask.context.documentId);assert.ok(ask.context.recordId);assert.equal(ask.context.fields.revision,4);
  const card=chat.locator('.jpt-panel');await card.getByRole('button',{name:'Approve',exact:true}).waitFor();
  assert.equal(kernel.asks.length,1);assert.equal(approvals,0);assert.equal((await f.context('alice').store.get(id)).document.revision,4);assert.equal(await page.locator('#page-view').inputValue(),'facing');
  await card.getByRole('button',{name:'Approve',exact:true}).click();
  // The revision refresh retires this card; the saved document and visible view prove the accepted result.
  await page.waitForFunction(()=>document.querySelector('#revision').textContent==='Revision 5'&&document.querySelector('#page-view').value==='single');
  assert.equal(approvals,1);assert.equal(await card.getByRole('button',{name:'Approve',exact:true}).count(),0);
  const approved=(await f.context('alice').store.get(id)).document;assert.equal(approved.id,id);assert.equal(approved.revision,5);assert.equal(approved.model.pageView,'single');assert.equal(approved.model.stories[0].paragraphs[0].runs[0].text,saved.document.model.stories[0].paragraphs[0].runs[0].text);
  await page.setViewportSize({width:390,height:844});const finish=page.locator('.pub-toolrow').getByRole('button',{name:'Done'});if(await finish.count())await finish.click();await page.locator('.pub-toolrow').getByRole('button',{name:'Concierge',exact:true}).click();
  const phoneChat=await chatWindow(page.locator('dialog[open] .ef-assistant'));await publishingConcierge(page.locator('dialog[open] .ef-assistant'));const composer=phoneChat.locator('.jc-composer');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),JSON.stringify(await page.evaluate(()=>[...document.querySelectorAll('body *')].filter(e=>e.getBoundingClientRect().right>innerWidth+1).slice(0,12).map(e=>({id:e.id,tag:e.tagName,width:e.getBoundingClientRect().width,right:e.getBoundingClientRect().right})))));
  assert.equal(await composer.isVisible(),true,'the window\'s message box is in the sheet');
  // Both boxes are in the page's own coordinates (Playwright measures a framed element against the main viewport).
  const sheet=await page.locator('dialog[open]:has(.ef-assistant)').boundingBox(),box=await composer.boundingBox();
  assert.ok(box.x>=sheet.x-1&&box.x+box.width<=Math.min(sheet.x+sheet.width,390)+1&&box.y+box.height<=Math.min(sheet.y+sheet.height,844)+1,'the window\'s message box is in the sheet and on screen '+JSON.stringify({sheet,box}));
  assert.deepEqual(errors,[]);
  assert.ok(writes.some(p=>p.endsWith('/render')));assert.ok(writes.some(p=>p.endsWith('/revisions')));
 }finally{await browser.close();await f.close();}
});

test('pending field drafts and delayed create/render replies cannot overwrite another document',{timeout:120000},async()=>{
 const f=await fixture({http:true,extend:mountSharedEditor}),browser=await chromium.launch({headless:true});const page=await browser.newPage({viewport:{width:1440,height:1000}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const api=async(path,body)=>{const response=await fetch(f.url+'/api/publishing-studio'+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});assert.equal(response.status,200);return response.json();};
 const a=(await api('/documents',{title:'Fence Alpha',pageCount:2,requestKey:randomUUID()})).document;
 const b=(await api('/documents',{title:'Fence Beta',pageCount:2,requestKey:randomUUID()})).document;
 let releaseCreate,releaseRender;const createGate=new Promise(r=>releaseCreate=r),renderGate=new Promise(r=>releaseRender=r);let createArrived,renderArrived;const createSeen=new Promise(r=>createArrived=r),renderSeen=new Promise(r=>renderArrived=r);
 try{
  const direct=await fetch(f.url+'/api/publishing-studio/app?document='+a.id);assert.equal(direct.status,200);assert.equal((await fetch(f.url+'/api/publishing-studio/app?document=foreign')).status,400);
  await page.goto(f.url+'/api/publishing-studio/app?document='+a.id);await page.locator('body[data-editor-foundation=ready]').waitFor();await page.waitForFunction(()=>document.querySelector('#revision').textContent==='Revision 1'&&!document.querySelector('#render').disabled);
  // A page setting typed but not applied is a pending buffer: choosing another page is refused in the page, never by a browser dialog, and keeps it.
  const dialogs=[];page.on('dialog',dialog=>{dialogs.push(dialog.message());void dialog.dismiss();});
  await page.locator('#page-width').fill('420');await page.getByRole('button',{name:'Page 2',exact:true}).click();
  await page.locator('.ef-error').filter({hasText:'Discard field edits'}).waitFor();assert.equal(await page.locator('#page-width').inputValue(),'420');
  await page.locator('.pub-toolrow').getByRole('button',{name:'Styles'}).click();await page.locator('#font-size').fill('12');await page.locator('#character-properties button').click();
  assert.equal(await page.locator('#page-width').inputValue(),'420');assert.equal(await page.locator('#save').isDisabled(),true,'applying a style keeps the separate pending page buffer');
  await pick(page,'.pub-toolrow button:last-child','Page settings');await page.locator('#page-properties > button').click();await page.locator('#save').click();await page.waitForFunction(()=>document.querySelector('#revision').textContent==='Revision 2'&&!document.querySelector('#render').disabled);
  await page.route('**/api/publishing-studio/documents',async route=>{if(route.request().method()!=='POST')return route.continue();const response=await route.fetch();createArrived();await createGate;await route.fulfill({response});});
  const making=pick(page,'#document-menu','New blank Letter page');await createSeen;
  await page.evaluate(()=>{const text=document.querySelector('#story-text');text.value='Attempt during pending create';text.dispatchEvent(new Event('input',{bubbles:true}));});
  assert.equal(await page.locator('#save').isDisabled(),true,'async create locks revision changes instead of accepting then losing them');releaseCreate();await making;await page.waitForFunction(()=>document.querySelector('#document-title').textContent==='Untitled publication');await page.waitForFunction(()=>!document.querySelector('#render').disabled);
  const stillA=await (await fetch(f.url+'/api/publishing-studio/documents/'+a.id)).json();assert.equal(stillA.document.model.pages[0].width,420);assert.equal(stillA.document.model.stories[0].paragraphs[0].runs[0].text,a.model.stories[0].paragraphs[0].runs[0].text);
  await page.locator('#back-to-list').click();await page.getByRole('button',{name:/^Fence Beta/}).click();await page.waitForFunction(()=>document.querySelector('#document-title').textContent==='Fence Beta'&&!document.querySelector('#render').disabled);
  await page.route('**/api/publishing-studio/documents/*/render',async route=>{const response=await route.fetch();renderArrived();await renderGate;await route.fulfill({response});});
  await pick(page,'#more-menu','Render and check');await page.locator('dialog[open] #render').click();await renderSeen;await done(page);
  await page.locator('#back-to-list').click();await page.getByRole('button',{name:/^Fence Alpha/}).click();await page.waitForFunction(()=>document.querySelector('#document-title').textContent==='Fence Alpha'&&!document.querySelector('#render').disabled);releaseRender();
  await page.waitForTimeout(900);assert.equal(await page.locator('#document-title').innerText(),'Fence Alpha');assert.doesNotMatch(await page.locator('#status').textContent(),/^Render ready/);assert.equal(await page.locator('#cancel-render').isDisabled(),true);assert.equal(await page.locator('#preflight').textContent(),'');assert.deepEqual(errors,[]);assert.deepEqual(dialogs,[]);
 }finally{releaseCreate();releaseRender();await browser.close();await f.close();}
});


test('revision save explains refusals and keeps editable text for a successful retry',{timeout:120000},async()=>{
 const f=await fixture({http:true,extend:mountSharedEditor}),browser=await chromium.launch({headless:true});
 const page=await browser.newPage({viewport:{width:1440,height:1000}});
 try{
  const created=await createPublication(f,{title:'Save refusal fixture',pageCount:1});
  await openStudio(page,f.url,created.id);
  await choose(page,'frame1');
  const text=page.locator('#story-text'),save=page.locator('#save'),status=page.locator('#status');
  const unsupported='Starlight — field report';
  await text.fill(unsupported);
  await save.click();
  await status.filter({hasText:/replace symbols.*draft is still here/i}).waitFor();
  assert.equal(await text.inputValue(),unsupported);
  assert.equal((await f.context('alice').store.get(created.id)).document.revision,1);

  const corrected='Starlight - field report';
  await text.fill(corrected);
  await page.route('**/documents/*/revisions',route=>route.fulfill({status:503,json:{error:'publishing_service_unavailable'}}),{times:1});
  await save.click();
  await status.filter({hasText:/temporarily unavailable.*try save revision again/i}).waitFor();
  assert.equal(await text.inputValue(),corrected);
  assert.equal((await f.context('alice').store.get(created.id)).document.revision,1);

  await save.click();
  await status.filter({hasText:'Saved revision 2'}).waitFor();
  const {document}=await f.context('alice').store.get(created.id);
  assert.equal(document.revision,2);
  assert.equal(document.model.stories[0].paragraphs[0].runs[0].text,corrected);
 }finally{await browser.close();await f.close();}
});


test('an expired PDF render explains the timeout and retries the same saved publication', {timeout: 90000}, async () => {
 const f = await fixture({http:true,extend:app=>mountSharedEditor(app,sharedEditor())});
 const browser = await chromium.launch({headless:true});
 let releaseProducer,markRetired;
 const producer = new Promise(resolve=>{releaseProducer=resolve;});
 const retired = new Promise(resolve=>{markRetired=resolve;});
 try{
  const document = await createPublication(f,{title:'Retry PDF after expiry'});
  const page = await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true});
  const starts = [];
  let expiredId;
  f.context('alice').state.hook = async args => {
   if(args.op!=='render'||expiredId)return;
   const result = await f.db.query("UPDATE publishing_jobs SET run_until=NOW()-interval '1 second' WHERE document_id=$1 AND state='rendering' RETURNING id",[document.id]);
   expiredId=result.rows[0]?.id;
   await producer;
  };
  f.context('alice').state.sqlAfter = (sql,params) => {
   if(sql.startsWith("UPDATE publishing_jobs SET state='failed'")&&params[1]===expiredId)markRetired();
  };
  page.on('request',request=>{if(request.method()==='POST'&&request.url().endsWith('/render'))starts.push(request.url());});
  await openStudio(page,f.url,document.id);
  const download=page.getByRole('button',{name:'Download PDF',exact:true});
  await download.click();
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('timed out'),undefined,{timeout:12000});
  const status=await page.locator('#status').innerText();
  assert.match(status,/saved revision is still here.*Download PDF/);
  assert.ok(expiredId);
  assert.equal(starts.length,1);
  assert.equal(await download.isEnabled(),true);
  assert.equal((await f.context('alice').store.get(document.id)).document.revision,1);
  releaseProducer();
  await retired;
  const downloadEvent = page.waitForEvent('download',{timeout:35000});
  await download.click();
  const downloaded=await downloadEvent;
  assert.equal(downloaded.suggestedFilename(),'Retry_PDF_after_expiry.pdf');
  const bytes=await readFile(await downloaded.path());
  assert.equal(bytes.subarray(0,5).toString(),'%PDF-');
  assert.equal(starts.length,2);
  assert.equal((await f.context('alice').store.get(document.id)).document.revision,1);
 }finally{
  releaseProducer();
  await browser.close();
  await f.close();
 }
});

test('a busy PDF admission keeps one request key and retrieves the committed output', {timeout: 90000}, async () => {
 const f = await fixture({http:true,extend:mountSharedEditor});
 const browser = await chromium.launch({headless:true});
 try{
  const document = await createPublication(f,{title:'Recover PDF admission'});
  const page = await browser.newPage({acceptDownloads:true});
  const starts = [];
  page.on('request',request=>{if(request.method()==='POST'&&request.url().endsWith('/render'))starts.push(request.postDataJSON());});
  await page.route('**/documents/*/render',async route=>{
   const accepted = await route.fetch();
   assert.equal(accepted.status(),202);
   await route.fulfill({status:503,json:{error:'publishing_service_unavailable'}});
  },{times:1});
  await openStudio(page,f.url,document.id);
  const download = page.getByRole('button',{name:'Download PDF',exact:true});
  await download.click();
  await page.locator('#status').filter({hasText:/could not confirm the PDF render request.*Download PDF/i}).waitFor({timeout:8000});
  assert.equal(starts.length,1);
  const accepted=(await f.db.query('SELECT id FROM publishing_jobs WHERE document_id=$1',[document.id])).rows;
  assert.equal(accepted.length,1);
  const downloadEvent=page.waitForEvent('download',{timeout:35000});
  await download.click();
  const downloaded=await downloadEvent;
  assert.equal(downloaded.suggestedFilename(),'Recover_PDF_admission.pdf');
  assert.match((await readFile(await downloaded.path())).subarray(0,5).toString(),/^%PDF-$/);
  assert.deepEqual(starts,[starts[0],starts[0]]);
  assert.equal(starts[0].revision,1);
  assert.deepEqual((await f.db.query('SELECT id FROM publishing_jobs WHERE document_id=$1',[document.id])).rows,accepted);
  assert.equal((await f.context('alice').store.get(document.id)).document.revision,1);
 }finally{
  await browser.close();
  await f.close();
 }
});

test('MEDIA-PUBLISHING-PHONE-IMAGE-RETRY-002: the image sheet stays open and accepts a corrected file from the same path', {timeout: 90000}, async () => {
 const f = await fixture({http:true,extend:mountSharedEditor});
 const browser = await chromium.launch();
 const page = await browser.newPage({viewport:{width:1440,height:1000}});
 const imageTool = page.locator('.pub-toolrow').getByRole('button',{name:'Image',exact:true});
 const imageInput = page.getByLabel('A PNG or JPEG from your device');
 const submit = page.getByRole('button',{name:'Upload and place'});
 const status = page.locator('#status');
 const store = f.context('alice').store;
 const scratch = await mkdtemp(join(tmpdir(),'publishing-image-retry-'));
 const imagePath = join(scratch,'damaged.png');
 try {
  const document = await createPublication(f,{title:'Image recovery',size:'letter'});
  await openStudio(page,f.url,document.id);
  await imageTool.click();
  await imageInput.setInputFiles({name:'original.png',mimeType:'image/png',buffer:brochureImage()});
  await submit.click();
  await status.filter({hasText:'Image placed on the page.'}).waitFor();
  await page.locator('#save').click();
  await status.filter({hasText:'Saved revision 2'}).waitFor();
  const original = (await store.get(document.id)).document;
  const assets = (await store.assetList()).assets;
  assert.equal(original.model.pages[0].objects.length,1);
  assert.equal(assets.length,1);

  await openStudio(page,f.url,document.id,2);
  await page.setViewportSize({width:390,height:844});
  await imageTool.click();
  await writeFile(imagePath,'damaged PNG fixture');
  await imageInput.setInputFiles(imagePath);
  const refusal = page.waitForResponse(response => response.url().endsWith('/assets/upload') && response.status() === 400);
  await submit.click();
  assert.equal((await (await refusal).json()).error,'publishing_asset_mime_mismatch');
  const feedback = page.locator('dialog[open] #asset-upload-error');
  await feedback.filter({hasText:/damaged\.png.*choose another png or jpeg/i}).waitFor({timeout:5000});
  assert.equal(await imageInput.getAttribute('aria-invalid'),'true');
  assert.equal(await page.locator('#revision').textContent(),'Revision 2');
  assert.deepEqual((await store.get(document.id)).document,original);
  assert.deepEqual((await store.assetList()).assets,assets);

  // A native file picker may send a bubbling cancel after choosing the same file again.
  await imageInput.dispatchEvent('cancel',{bubbles:true});
  assert.equal(await feedback.isVisible(),true,'a file input cancel keeps the Image sheet open');
  assert.equal(await imageInput.inputValue(),'','the refused selection can be chosen again from its original path');
  await writeFile(imagePath,brochureImage(400,200));
  const chooser = page.waitForEvent('filechooser');
  await imageInput.click();
  await (await chooser).setFiles(imagePath);
  assert.equal(await feedback.isVisible(),false);
  await submit.click();
  await status.filter({hasText:'Image placed on the page.'}).waitFor();
  await pick(page,'#more-menu','Save revision');
  await status.filter({hasText:'Saved revision 3'}).waitFor();
  const saved = (await store.get(document.id)).document;
  const [retained,placed] = saved.model.pages[0].objects;
  assert.equal(saved.model.pages[0].objects.length,2);
  assert.deepEqual(retained,original.model.pages[0].objects[0]);
  assert.notEqual(placed.assetId,retained.assetId);
  await openStudio(page,f.url,document.id,3);
  await imageTool.click();
  const sheet = page.getByRole('dialog',{name:'Image',exact:true});
  await sheet.waitFor();
  await page.keyboard.press('Escape');
  await sheet.waitFor({state:'hidden'});
 } finally {
  await rm(scratch,{recursive:true,force:true});
  await browser.close();
  await f.close();
 }
});

test('MEDIA-PUBLISHING-PDF-LOCK-001: a committed job without a continuation resumes from Download PDF', {timeout: 90000}, async () => {
 const f = await fixture({http:true,extend:mountSharedEditor});
 const browser = await chromium.launch({headless:true});
 try {
  const title = 'Recover saved PDF admission';
  const document = await createPublication(f,{title});
  const page = await browser.newPage({acceptDownloads:true});
  const starts = [];
  page.on('request', request => {
   if (request.method() === 'POST' && request.url().endsWith('/render')) starts.push(request.postDataJSON());
  });
  const owner = f.context('alice').state;
  let insertedJob = false;
  owner.sqlAfter = (sql) => {
   if (sql.startsWith('INSERT INTO publishing_jobs(')) insertedJob = true;
   if (sql === 'COMMIT' && insertedJob) {
    owner.sqlAfter = null;
    throw new Error('The committed write lost its acknowledgement');
   }
  };
  await openStudio(page,f.url,document.id);
  const download = page.getByRole('button',{name:'Download PDF',exact:true});
  await download.click();
  await page.locator('#status').filter({hasText:/could not confirm the PDF render request.*Download PDF/i}).waitFor({timeout:8000});
  const queued = (await f.db.query('SELECT id,state FROM publishing_jobs WHERE document_id=$1',[document.id])).rows;
  assert.equal(queued.length,1);
  assert.equal(queued[0].state,'queued');
  assert.equal(f.kept.size,0);
  assert.equal(await page.locator('#revision').textContent(),'Revision 1');

  const downloadEvent = page.waitForEvent('download',{timeout:12000});
  await download.click();
  const downloaded = await downloadEvent;
  assert.equal(downloaded.suggestedFilename(),'Recover_saved_PDF_admission.pdf');
  assert.equal((await readFile(await downloaded.path())).subarray(0,5).toString(),'%PDF-');
  assert.deepEqual(starts,[starts[0],starts[0]]);
  assert.equal(starts[0].revision,1);
  const ready = (await f.db.query('SELECT id,state FROM publishing_jobs WHERE document_id=$1',[document.id])).rows;
  assert.deepEqual(ready,[{id:queued[0].id,state:'ready'}]);
 } finally {
  await browser.close();
  await f.close();
 }
});

test('MEDIA-PUBLISHING-ATTACHMENTS-003: the phone downloads protected layout, page PNG and MP4', {timeout:180000}, async () => {
 const f=await fixture({http:true,extend:mountSharedEditor});
 const browser=await chromium.launch({headless:true});
 try {
  const publication=await createPublication(f,{title:'Phone attachments',size:'letter'});
  const page=await browser.newPage({acceptDownloads:true,viewport:{width:390,height:844}});
  await openStudio(page,f.url,publication.id);
  await pick(page,'#document-menu','Share and export…');
  const prefix=`/api/publishing-studio/documents/${publication.id}/revisions/1/content`;
  const formats=[
   ['Download layout','layout','Phone_attachments.json'],
   ['Download page 1 PNG','preview&page=1','Phone_attachments-page-1.png'],
   ['Download MP4','mp4','Phone_attachments.mp4'],
  ];
  for(const [action,query,name] of formats){
   const [file]=await Promise.all([page.waitForEvent('download',{timeout:60000}),
    page.getByRole('button',{name:action,exact:true}).click()]);
   assert.equal(file.url(),f.url+prefix+'?format='+query+'&download=1');
   assert.equal(file.suggestedFilename(),name);
   const content=await page.request.get(f.url+prefix+'?format='+query);
   assert.equal(content.status(),200);
   const expected=await content.body();
   assert.ok(expected.length>0);
   assert.deepEqual(await readFile(await file.path()),expected);
  }
 }finally{
  await browser.close();
  await f.close();
 }
});

test('MEDIA-PUBLISHING-PREPARED-DOWNLOAD-004: a prepared link recovers a dropped automatic download', {timeout:30000}, async () => {
 const f=await fixture({http:true,extend:mountSharedEditor});
 const browser=await chromium.launch({headless:true});
 try {
  const publication=await createPublication(f,{title:'Prepared layout',size:'letter'});
  await createPublication(f,{title:'Another publication',size:'letter'});
  const page=await browser.newPage({acceptDownloads:true,viewport:{width:390,height:844}});
  await page.addInitScript(() => {
   const click=HTMLAnchorElement.prototype.click;
   HTMLAnchorElement.prototype.click=function(){
    if(this.hidden&&this.href.includes('/content?format=layout'))return;
    return click.call(this);
   };
  });
  await openStudio(page,f.url,publication.id);
  await pick(page,'#document-menu','Share and export…');
  const sheet=page.getByRole('dialog',{name:'Share and export'});
  const link=sheet.getByRole('link',{name:'Save prepared layout'});
  assert.equal(await link.count(),0);
  await sheet.getByRole('button',{name:'Download layout',exact:true}).click();
  await link.waitFor({timeout:8000});
  const prefix=`/api/publishing-studio/documents/${publication.id}/revisions/1/content`;
  assert.equal(await link.getAttribute('href'),prefix+'?format=layout&download=1');
  await sheet.getByRole('button',{name:'Done',exact:true}).click();
  await pick(page,'#document-menu','Share and export…');
  const [file]=await Promise.all([page.waitForEvent('download',{timeout:8000}),link.click()]);
  assert.equal(file.suggestedFilename(),'Prepared_layout.json');
  const expected=await page.request.get(f.url+prefix+'?format=layout');
  assert.equal(expected.status(),200);
  assert.deepEqual(await readFile(await file.path()),await expected.body());
  await sheet.getByRole('button',{name:'Done',exact:true}).click();
  await page.getByRole('button',{name:'Your publications',exact:true}).click();
  await page.getByRole('button',{name:/Another publication/}).click();
  await pick(page,'#document-menu','Share and export…');
  assert.equal(await link.count(),0,'a different publication cannot use this link');
 }finally{
  await browser.close();
  await f.close();
 }
});

test('MEDIA-PUBLISHING-PDF-DOWNLOAD-001: the phone downloads the exact protected saved revision', {timeout:90000}, async () => {
 const f=await fixture({http:true,extend:mountSharedEditor});
 const browser=await chromium.launch({headless:true});
 try {
  const title='Phone PDF download';
  const document=await createPublication(f,{title,size:'letter'});
  const page=await browser.newPage({acceptDownloads:true,viewport:{width:390,height:844}});
  await openStudio(page,f.url,document.id);
  await page.getByRole('button',{name:'Image',exact:true}).click();
  await page.getByLabel('A PNG or JPEG from your device').setInputFiles({
   name:'phone-proof.png',mimeType:'image/png',buffer:brochureImage()
  });
  await page.getByRole('button',{name:'Upload and place',exact:true}).click();
  await page.locator('#status').filter({hasText:'Image placed on the page.'}).waitFor();
  await page.getByRole('button',{name:'Done',exact:true}).click();
  await page.getByRole('toolbar',{name:'Publication'}).getByRole('button',{name:'More',exact:true}).last().click();
  await page.getByRole('menuitem',{name:'Save revision',exact:true}).click();
  await page.locator('#status').filter({hasText:'Saved revision 2'}).waitFor();
  await openStudio(page,f.url,document.id,2);
  const download=page.getByRole('button',{name:'Download PDF',exact:true});
  const activity=[];
  page.on('pageerror',error=>activity.push(error.message));
  page.on('response',response=>{
   if(/\/(render|jobs|export|content)(\?|$|\/)/.test(response.url())){
    activity.push(response.request().method()+' '+new URL(response.url()).pathname+' '+response.status());
   }
  });
  const [file]=await Promise.all([page.waitForEvent('download',{timeout:15000}),download.click()])
   .catch(async error=>{throw new Error((await page.locator('#status').textContent())+' '+JSON.stringify(activity),{cause:error});});
  const path='/api/publishing-studio/documents/'+document.id+'/revisions/2/content?format=pdf';
  assert.equal(file.url(),f.url+path);
  assert.equal(file.suggestedFilename(),'Phone_PDF_download.pdf');
  const response=await page.request.get(f.url+path);
  assert.equal(response.status(),200);
  assert.match(response.headers()['content-type'],/^application\/pdf/);
  assert.deepEqual(await readFile(await file.path()),await response.body());
  assert.equal(await page.locator('#revision').textContent(),'Revision 2');
 } finally {
  await browser.close();
  await f.close();
 }
});
