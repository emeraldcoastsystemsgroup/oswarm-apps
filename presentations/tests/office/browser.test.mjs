/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Real isolated Office persistence and browser editing: slides, rich text and workbook ranges in Chromium over forced-RLS PostgreSQL.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | 2.19.0, the design standard's layout: Insert is the app row's menu on a desktop and the bottom bar's sheet on a phone; Format is the docked pane on a desktop and the bottom bar's sheet on a phone (closed with Done); Arrange's Send backward is in the selection bar's More; the document menu replaces File and Escape returns focus to its trigger; Objects is a sheet under More that closes on a choice; a saved document's address names it, so a reload reopens it.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Require a real accessible RTF download in the saved Word Export sheet on phone and desktop, excluding unsupported document kinds.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | Verify DOCX downloads use the protected exact saved revision.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | Exercise the original-file download from the export sheet and verify the exact imported bytes and owner scope.
 */
import{test}from'node:test';import assert from'node:assert/strict';import{createRequire}from'node:module';import{randomUUID}from'node:crypto';
import{readFile}from'node:fs/promises';
import{fixture}from'./fixture.mjs';import{inspectOffice}from'../../routes/office-editor/importers.mjs';
import{renderOffice}from'../../routes/office-editor/formats.mjs';
import{initial}from'../../tools/office/model.mjs';
const{chromium}=createRequire(import.meta.url)('playwright');
async function setup(t,kind='pptx',width=1440){const f=await fixture({http:true}),browser=await chromium.launch({headless:true});t.after(async()=>{await browser.close();await f.close();});const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',error=>errors.push(error.message));page.on('dialog',dialog=>dialog.accept());t.after(()=>assert.deepEqual(errors,[]));await page.goto(f.origin+'/api/presentations/editor/app?kind='+kind);try{await page.locator('html[data-office-ready=true]').waitFor();}catch(error){console.error('Office startup diagnostic:',await page.locator('body').innerText(),errors);throw error;}return{f,page};}
const capture=(page,name)=>process.env.OSHAL_OFFICE_SCREENSHOTS?page.screenshot({path:process.env.OSHAL_OFFICE_SCREENSHOTS+'/'+name+'.png',fullPage:true}):Promise.resolve();
const model=page=>page.evaluate(async()=>{const{state}=await import('/api/presentations/editor/assets/state.mjs');return{model:state.model,id:state.id,revision:state.revision,dirty:(await import('/api/presentations/editor/assets/state.mjs')).dirty()};});
/** 2.19.0: on a desktop Format is the docked right pane; on a phone it is the bottom bar's Format sheet. */
async function openProperties(page){if(await page.locator('.ef-inspector').isVisible())return;if(await page.locator('.office-bottom-bar').isVisible()){await page.locator('.office-bottom-bar').getByRole('button',{name:'Format',exact:true}).click();await page.locator('dialog.ds-layer[open] .ef-inspector').waitFor();return;}await page.locator('.office-pane-tabs [data-pane=format]').click();}
/** 2.19.0: Insert is the app row's menu on a desktop and the bottom bar's sheet on a phone. */
async function insertItem(page,label){if(await page.locator('.office-bottom-bar').isVisible())await page.locator('.office-bottom-bar').getByRole('button',{name:'Insert',exact:true}).click();else await page.getByRole('button',{name:'Insert ▾',exact:true}).click();await page.getByRole('menuitem',{name:label,exact:true}).click();await page.locator('dialog.ds-layer[open]').waitFor({state:'detached'});}
const closeSheet=page=>page.locator('dialog.ds-layer[open]').getByRole('button',{name:'Done',exact:true}).click();
async function property(page,key,value){await openProperties(page);const field=page.locator('[data-editor-property="'+key+'"]');await field.fill(value);await field.press('Tab');await page.waitForFunction(key=>!document.querySelector('[data-editor-property="'+key+'"]')?.disabled,key);}
test('RTF is a reachable real saved Word download on phone and desktop without changing the saved revision',async t=>{
 for(const width of[412,1440])await t.test(String(width),async t=>{
  const{page}=await setup(t,'docx',width),editor=page.locator('.office-word-page [contenteditable=true]').first();
  await editor.fill('Résumé 中文 🌍');await page.getByRole('button',{name:'Save',exact:true}).click();
  await page.locator('#save-state').filter({hasText:'Saved · revision 1'}).waitFor();const saved=await model(page);
  await page.locator('#office-export').click();const row=page.locator('.office-export-row').filter({hasText:'Rich text (.rtf)'});
  await capture(page,'rtf-export-'+width);
  const button=row.getByRole('button',{name:'Download Rich text (.rtf)',exact:true});assert.ok((await button.boundingBox()).height>=44);
  const received=page.waitForEvent('download');await button.click();const download=await received;
  assert.match(download.suggestedFilename(),/\.rtf$/);assert.equal(await download.failure(),null);
  const bytes=await new Promise(async(resolve,reject)=>{try{const stream=await download.createReadStream(),chunks=[];for await(const chunk of stream)chunks.push(chunk);resolve(Buffer.concat(chunks));}catch(error){reject(error);}});
  assert.match(bytes.toString('ascii'),/^\{\\rtf1/);assert.ok(bytes.toString('ascii').includes('\\u20013?'));
  assert.equal((await model(page)).revision,saved.revision);assert.equal((await model(page)).dirty,false);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 });
});
test('RTF is absent from presentation and spreadsheet Export sheets',async t=>{
 for(const kind of['pptx','xlsx'])await t.test(kind,async t=>{const{page}=await setup(t,kind);await page.locator('#document-name').click();await page.getByRole('menuitem',{name:'Export…',exact:true}).click();assert.equal(await page.locator('.office-export-row').filter({hasText:'Rich text (.rtf)'}).count(),0);});
});
test('PowerPoint has direct selectable objects, real properties, durable saves and an actual editable PPTX',async t=>{const{f,page}=await setup(t);await insertItem(page,'Rectangle');await property(page,'fill','#e11d48');await property(page,'strokeWidth','3');await property(page,'width','350');await page.getByRole('button',{name:'Save',exact:true}).click();await page.locator('#save-state').filter({hasText:'Saved · revision 1'}).waitFor();const saved=await model(page),rectangle=saved.model.pages[0].objects.find(object=>object.type==='rect');assert.equal(rectangle.fill,'#e11d48');assert.equal(rectangle.strokeWidth,3);assert.equal(rectangle.width,350);await page.reload();await page.locator('html[data-office-ready=true]').waitFor();assert.equal((await model(page)).id,saved.id);await capture(page,'desktop-pptx');await page.getByRole('button',{name:'More',exact:true}).click();await page.getByRole('menuitem',{name:'Objects…',exact:true}).click();await page.locator('[data-select-object="'+rectangle.id+'"]').click();await page.locator('dialog.ds-layer[open]').waitFor({state:'detached'});await property(page,'x','125');await page.getByRole('button',{name:'Undo',exact:true}).click();assert.equal((await model(page)).model.pages[0].objects.find(object=>object.id===rectangle.id).x,rectangle.x);await page.getByRole('button',{name:'Redo',exact:true}).click();await page.getByRole('button',{name:'Save',exact:true}).click();await page.locator('#save-state').filter({hasText:'Saved · revision 2'}).waitFor();const response=await page.request.get(f.origin+'/api/presentations/editor/documents/'+saved.id+'/revisions/2/content?format=pptx');assert.equal(response.status(),200,response.status()===200?undefined:await response.text());const actual=await f.context('alice').store.inspect(await response.body());assert.equal(actual.model.pages[0].objects.find(object=>object.id===rectangle.id).x,125);});
test('Word edits text on the page, preserves formatting and saves the focused draft before shared assistant handoff',async t=>{const{f,page}=await setup(t,'docx');const editor=page.locator('.office-word-page [contenteditable=true]').first();await editor.fill('A directly editable report');await page.locator('[data-editor-property="fontSize"]').fill('20');await page.locator('[data-editor-property="fontSize"]').press('Tab');await page.locator('[data-editor-property="bold"]').check();const context=await page.evaluate(async()=>{const api=await import('/shared/ui/js/document-handoff.js');window.officeHandoff=await api.beginDocumentHandoff();return window.officeHandoff.context;});assert.equal(context.app,'presentations');assert.equal(context.fields.revision,1);const source=(await f.context('alice').store.read(context.recordId)).document,block=source.model.pages[0].blocks[0];assert.equal(block.runs[0].text,'A directly editable report');assert.equal(block.runs[0].style.fontSize,20);assert.equal(block.runs[0].style.bold,true);await f.context('alice').store.save(source.id,{baseRevision:1,requestKey:randomUUID(),operations:[{op:'update-block',page:source.model.pages[0].id,id:block.id,patch:{runs:[{text:'Same document, changed through its actual editing operation',style:block.runs[0].style}]}}]});await page.evaluate(()=>window.officeHandoff.refresh());assert.equal(await page.locator('.office-word-page [contenteditable=true]').first().textContent(),'Same document, changed through its actual editing operation');await page.getByRole('button',{name:'Undo',exact:true}).click();assert.equal(await page.locator('.office-word-page [contenteditable=true]').first().textContent(),'A directly editable report');});
test('Excel calculates editable formulas and range styles, then persists and exports real workbook cells',async t=>{const{f,page}=await setup(t,'xlsx');for(const[key,value]of [['A1','2'],['A2','3'],['B1','=SUM(A1:A2)*2']]){await page.locator('[data-cell="'+key+'"]').click();assert.equal(await page.locator('.ef-inspector').isVisible(),true,'the Format pane is docked on a desktop');await page.locator('#cell-value').fill(value);await page.getByRole('button',{name:'Apply',exact:true}).click();}assert.equal(await page.locator('[data-cell=B1]').textContent(),'10');await page.locator('[data-cell=A1]').click();await page.locator('[data-cell=B2]').click({modifiers:['Shift']});await openProperties(page);await page.locator('[data-editor-property="bold"]').check();await property(page,'fill','#eff6ff');await page.getByRole('button',{name:'Save',exact:true}).click();await page.locator('#save-state').filter({hasText:'Saved · revision 1'}).waitFor();const saved=await model(page),sheet=saved.model.sheets[0];assert.equal(sheet.cells.A1.style.bold,true);assert.equal(sheet.cells.B1.value,'=SUM(A1:A2)*2');const response=await page.request.get(f.origin+'/api/presentations/editor/documents/'+saved.id+'/revisions/1/content?format=xlsx');assert.equal(response.status(),200,response.status()===200?undefined:await response.text());const actual=await inspectOffice(await response.body());assert.equal(actual.model.sheets[0].cells.B1.value,'=SUM(A1:A2)*2');assert.equal(actual.model.sheets[0].cells.B2.style.fill,'#eff6ff');});
test('slide dragging and resize handles commit actual geometry as one undoable edit',async t=>{const{page}=await setup(t);await insertItem(page,'Rectangle');const before=await model(page),item=before.model.pages[0].objects.find(value=>value.type==='rect'),node=page.locator('[data-object="'+item.id+'"]'),box=await node.boundingBox(),board=await page.locator('.office-slide').boundingBox(),scale=board.width/before.model.pageWidth;await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await page.mouse.move(box.x+box.width/2+80,box.y+box.height/2+40,{steps:8});await page.mouse.up();let changed=(await model(page)).model.pages[0].objects.find(value=>value.id===item.id);assert.ok(Math.abs(changed.x-item.x-80/scale)<1);assert.ok(Math.abs(changed.y-item.y-40/scale)<1);await page.getByRole('button',{name:'Undo',exact:true}).click();changed=(await model(page)).model.pages[0].objects.find(value=>value.id===item.id);assert.equal(changed.x,item.x);const handle=await page.getByRole('button',{name:'Resize selected object se',exact:true}).boundingBox();await page.mouse.move(handle.x+handle.width/2,handle.y+handle.height/2);await page.mouse.down();await page.mouse.move(handle.x+handle.width/2+60,handle.y+handle.height/2+30,{steps:6});await page.mouse.up();changed=(await model(page)).model.pages[0].objects.find(value=>value.id===item.id);assert.ok(changed.width>item.width+20);});
test('Word selected text formatting preserves the surrounding run styles',async t=>{const{page}=await setup(t,'docx'),editor=page.locator('.office-word-page [contenteditable=true]').first();await editor.fill('Hello world');await editor.evaluate(node=>{const walker=document.createTreeWalker(node,NodeFilter.SHOW_TEXT);let text;while((text=walker.nextNode())&&!text.textContent.includes('Hello world')){}if(!text)throw Error('Typed text node missing');const range=document.createRange();range.setStart(text,6);range.setEnd(text,11);const selection=getSelection();selection.removeAllRanges();selection.addRange(range);node.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}));});await page.locator('[data-editor-property="bold"]').check();const result=(await model(page)).model.pages[0].blocks[0].runs;assert.equal(result.map(run=>run.text).join(''),'Hello world');assert.equal(result[0].text,'Hello ');assert.equal(result[0].style.bold,false);assert.equal(result[1].text,'world');assert.equal(result[1].style.bold,true);});
test('narrow screens retain readable Word editing, reachable property drawers and guarded invalid drafts',async t=>{const{page}=await setup(t,'docx',412);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.equal(await page.locator('#zoom').inputValue(),'fit');const original=(await model(page)).model,editor=page.locator('.office-word-page [contenteditable=true]').first();const readable=await editor.evaluate(node=>({font:parseFloat(getComputedStyle(node.querySelector('span')??node).fontSize),zoom:getComputedStyle(node.closest('.office-word-page')).zoom,width:node.closest('.office-word-page').getBoundingClientRect().width}));assert.ok(readable.font>=16,JSON.stringify(readable));assert.equal(Number(readable.zoom),1);assert.ok(readable.width>=300&&readable.width<=412,JSON.stringify(readable));await editor.fill('Readable mobile document');assert.equal(await page.locator('.ef-inspector').isVisible(),false);assert.equal(await editor.evaluate(node=>node===document.activeElement),true);await capture(page,'mobile-word');await openProperties(page);const field=page.locator('[data-editor-property="fontSize"]');await field.fill('');await closeSheet(page);await page.getByRole('button',{name:'Save',exact:true}).click();assert.match(await page.locator('.ef-error').textContent(),/finite number/);assert.equal((await model(page)).id,null);await openProperties(page);await field.fill('18');await closeSheet(page);await page.getByRole('button',{name:'Save',exact:true}).click();await page.locator('#save-state').filter({hasText:'Saved · revision 1'}).waitFor();const persisted=(await model(page)).model;assert.equal(persisted.pages[0].blocks[0].runs[0].style.fontSize,18);assert.equal(persisted.pageWidth,original.pageWidth);assert.equal(persisted.pageHeight,original.pageHeight);assert.deepEqual(persisted.margins,original.margins);assert.equal(await page.locator('.ef-inspector').isVisible(),false);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);});
test('range dimensions change the actual grid and saved selection reads use the same authorized revision',async t=>{const{f,page}=await setup(t,'xlsx');await page.locator('[data-cell=A1]').click();await property(page,'columnWidth','50');await property(page,'rowHeight','18');const box=await page.locator('[data-cell=A1]').boundingBox();assert.ok(Math.abs(box.width-50)<2,String(box.width));assert.ok(Math.abs(box.height-18)<2,String(box.height));await page.getByRole('button',{name:'Save',exact:true}).click();await page.locator('#save-state').filter({hasText:'Saved · revision 1'}).waitFor();const saved=await model(page),selection={kind:'cell-range',ids:[saved.model.sheets[0].id+'!A1:A1'],sheet:saved.model.sheets[0].id,from:'A1',to:'A1'},url=f.origin+'/api/presentations/editor/documents/'+saved.id+'/selection-part?revision=1&offset=0&selectionJson='+encodeURIComponent(JSON.stringify(selection)),response=await page.request.get(url);assert.equal(response.status(),200,response.status()===200?undefined:await response.text());const part=await response.json();assert.equal(part.revision,1);assert.equal(JSON.parse(part.text).sheet.columnWidths[0],50);assert.equal((await page.request.get(url,{headers:{'x-office-test-owner':'bob'}})).status(),404);});
test('Office keeps insert and arrange commands in reachable 44px menus with keyboard dismissal',async t=>{
 const {page}=await setup(t);
 assert.equal(await page.getByRole('button',{name:'Rectangle',exact:true}).isVisible(),false);
 assert.equal(await page.getByRole('button',{name:'Bring forward',exact:true}).isVisible(),false);
 await page.getByRole('button',{name:'Insert ▾',exact:true}).click();const rectangle=page.getByRole('menuitem',{name:'Rectangle',exact:true});assert.ok((await rectangle.boundingBox()).height>=44);await rectangle.click();await page.locator('dialog.ds-layer[open]').waitFor({state:'detached'});
 const inserted=(await model(page)).model.pages[0].objects.find(object=>object.type==='rect');await page.locator('.office-selection-bar').getByRole('button',{name:'More for the selection'}).click();await page.getByRole('menuitem',{name:'Send backward',exact:true}).click();assert.equal((await model(page)).model.pages[0].objects[0].id,inserted.id);
 await page.locator('#document-name').click();assert.ok((await page.getByRole('menuitem',{name:'Open a file…',exact:true}).boundingBox()).height>=44);await page.keyboard.press('Escape');await page.locator('dialog.ds-layer[open]').waitFor({state:'detached'});assert.equal(await page.locator('#document-name').evaluate(node=>node===document.activeElement),true);
});

test('mobile shape and cell selection keep the document visible until Properties is requested',async t=>{for(const kind of ['pptx','xlsx'])await t.test(kind,async t=>{const{page}=await setup(t,kind,412);if(kind==='pptx')await insertItem(page,'Rectangle');else await page.locator('[data-cell=A1]').click();assert.equal(await page.locator('.ef-inspector').isVisible(),false);await openProperties(page);assert.equal(await page.locator('.ef-inspector').isVisible(),true);assert.equal(await page.locator('[data-editor-property=fill]').isVisible(),true);await closeSheet(page);assert.equal(await page.locator('.ef-inspector').isVisible(),false);});});

test('MEDIA-OFFICE-PROTECTED-DOWNLOAD-001 uses the exact saved Word revision link',async t=>{
 const {f,page}=await setup(t,'docx');
 const editor=page.locator('.office-word-page [contenteditable=true]').first();
 await editor.fill('Saved label count 14');
 await page.getByRole('button',{name:'Save',exact:true}).click();
 await page.locator('#save-state').filter({hasText:'Saved · revision 1'}).waitFor();
 const saved=await model(page);
 await page.locator('#office-export').click();
 const word=page.locator('.office-export-row').filter({hasText:'Word file (.docx)'}).getByRole('button',{name:'Download',exact:true});
 const [file]=await Promise.all([page.waitForEvent('download',{timeout:20000}),word.click()]);
 const path='/api/presentations/editor/documents/'+saved.id+'/revisions/1/content?format=docx';
 assert.equal(file.url(),f.origin+path);
 assert.match(file.suggestedFilename(),/\.docx$/);
 const stream=await file.createReadStream(),chunks=[];
 for await(const chunk of stream)chunks.push(chunk);
 const received=await inspectOffice(Buffer.concat(chunks));
 assert.match(JSON.stringify(received.model),/Saved label count 14/);
 assert.equal((await model(page)).revision,saved.revision);
});

test('MEDIA-OFFICE-ORIGINAL-DOWNLOAD-003 downloads the exact imported original after editing', async t => {
 const {f,page}=await setup(t,'docx');
 const name='Retained source.docx';
 const mime='application/vnd.openxmlformats-officedocument.wordprocessingml.document';
 const original=await renderOffice(initial('docx','Retained source'));
 await page.locator('#document-name').click();
 const [chooser]=await Promise.all([
  page.waitForEvent('filechooser'),
  page.getByRole('menuitem',{name:'Open a file…',exact:true}).click(),
 ]);
 await chooser.setFiles({name,mimeType:mime,buffer:original});
 const conversion=page.locator('#accept-conversion');
 await page.locator('#import-review[open]').waitFor();
 if(await conversion.isVisible())await conversion.check();
 await page.locator('#confirm-import').click();
 await page.locator('#import-review').waitFor({state:'hidden'});
 await page.locator('.office-word-page [contenteditable=true]').first().fill('Changed editable copy');
 await page.getByRole('button',{name:'Save',exact:true}).click();
 await page.locator('#save-state').filter({hasText:'Saved · revision 2'}).waitFor();
 const saved=await model(page);
 await page.locator('#office-export').click();
 const download=page.locator('.office-export-row').filter({hasText:'Original import'}).getByRole('button',{name:'Download',exact:true});
 const [file]=await Promise.all([page.waitForEvent('download',{timeout:10000}),download.click()]);
 const path=f.origin+'/api/presentations/editor/documents/'+saved.id+'/original';
 assert.equal(file.url(),path+'?download=1');
 assert.equal(file.suggestedFilename(),name);
 assert.deepEqual(await readFile(await file.path()),original);
 const [typed,attachment,other]=await Promise.all([
  page.request.get(path),
  page.request.get(path+'?download=1'),
  page.request.get(path+'?download=1',{headers:{'x-office-test-owner':'bob'}}),
 ]);
 assert.equal(typed.headers()['content-type'],mime);
 assert.equal(attachment.headers()['content-type'],'application/octet-stream');
 assert.deepEqual(await typed.body(),original);
 assert.equal(other.status(),404);
 const alice=f.context('alice');
 alice.state.denied.add('document.export');
 assert.equal((await page.request.get(path+'?download=1')).status(),403);
 const savedAfter=(await alice.store.read(saved.id)).document;
 assert.equal(savedAfter.revision,2);
 assert.match(JSON.stringify(savedAfter.model),/Changed editable copy/);
});
