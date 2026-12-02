/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | 0.3.0, the oshal design standard (docs/ux/design-standard.md §3.1, §3.2, §3.3, §4.3, §4.4, §4.8, §4.10, §5.1; Alight Motion and Node Video, REFP CONVENTIONS §5.4; Roger, trial.oswarm.ai, 2026-11-06, F7). With nothing saved Motion opens on a blank composition whose one primary is Add layer, and the first layer saves it as 1920×1080, 10 s, 30 fps; + Add holds Text, Shape, Solid, Photo and Camera or light with Video and Audio greyed; the phone's bottom bar is Layers · Add · Properties · Concierge · More and a sheet stays clear of it; the phone's Back closes an open sheet and stays in the app; with no layer chosen the panel shows the composition's size, frame rate, duration, background and work area and a greyed Motion blur; a diamond on a property row adds a key at the current time and opens its editor; Undo and Redo step back and forth; a saved composition makes the list the first screen with one + New; Delete asks in the page, never in a browser dialog. Real routes over disposable PostgreSQL, the real framed compositor and the kernel's shared editor from OSHAL_PLATFORM_ROOT.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | 0.4.0, RP-MOT-01 & RP-MOT-02: verify live Video… and Audio… menu items in + Add and live Motion blur shutter controls in Composition settings with zero RP-MOT placeholders.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | 0.4.1, RP-ALL-01: verify no duplicate greyed RP-ALL-01 Summarize placeholder is injected beside the kernel's live Summarize prompt chip.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | The concierge pane is the kernel's one chat window (kernel 00c62f98; Roger, 2026-11-16: every concierge is the core Jarvis chat window). The kernel's live Summarize prompt is a starter in that window, so the first case opens the Concierge from the bottom bar once the composition is saved and finds exactly one live Summarize chip there; the page itself still carries no greyed RP-ALL-01 placeholder.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | The concierge each case opens is asserted by its address (the coordinator's rule after Roger's 2026-11-17 02:22Z report, where a concierge opened as another application's): the one chat window, /api/jarvis/?concierge=motion-studio&bot=motion-editor, read with scripts/one-chat-window/today-host.mjs windowAddress.
 * 6 | maintainer@emeraldcoastsystemsgroup.com | Replay the original browser Undo after the source committed and its reply was lost.
 * 7 | maintainer@emeraldcoastsystemsgroup.com | Verify that the phone export uses the saved work area and offers the full composition.
 * 8 | maintainer@emeraldcoastsystemsgroup.com | Keep render receipts with the composition that created them.
 * 9 | maintainer@emeraldcoastsystemsgroup.com | Read actual compositor pixels after adding a solid and text from the quick menu.
 * 10 | maintainer@emeraldcoastsystemsgroup.com | A direct render link reopens the visible Export sheet even after a busy metadata read.
 * 11 | maintainer@emeraldcoastsystemsgroup.com | Explain an expired link while the original composition remains available to reopen.
 * 12 | maintainer@emeraldcoastsystemsgroup.com | Verify that the embedded editor links its ready render to the exact standalone receipt.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {startApplicationFixture,chromium} from '../application-fixture.mjs';
import {chatWindow} from '../../../scripts/one-chat-window/kernel-window.mjs';
import {windowAddress} from '../../../scripts/one-chat-window/today-host.mjs';
const PHONE={viewport:{width:412,height:743},isMobile:true,hasTouch:true,deviceScaleFactor:2};
const overlaps=(a,b)=>Boolean(a&&b&&a.x<b.x+b.width&&b.x<a.x+a.width&&a.y<b.y+b.height&&b.y<a.y+a.height);

async function open(t,options=PHONE){
 const f=await startApplicationFixture(),browser=await chromium.launch({headless:true});t.after(async()=>{await browser.close();await f.close();});
 const page=await (await browser.newContext(options)).newPage(),errors=[],dialogs=[];page.on('pageerror',error=>errors.push(error.message));page.on('dialog',dialog=>{dialogs.push(dialog.type());void dialog.dismiss();});
 t.after(()=>{assert.deepEqual(errors,[]);assert.deepEqual(dialogs,[],'no browser alert, confirm or prompt');});page.setDefaultTimeout(30000);
 await page.goto(f.origin+'/api/motion-studio/app');await page.locator('.ef-shell').waitFor();await page.locator('#status').filter({hasText:'Ready'}).waitFor();
 return{f,page,press:locator=>options.hasTouch?locator.tap():locator.click()};
}
const primaries=page=>page.evaluate(()=>[...document.querySelectorAll('button.primary')].filter(node=>node.getClientRects().length&&!node.closest('[hidden]')).map(node=>node.textContent.trim()));
async function addText(page,press){
 await press(page.getByRole('button',{name:'Add layer',exact:true}));await press(page.getByRole('menuitem',{name:'Text',exact:true}));
 await page.locator('#revision').filter({hasText:'revision 2'}).waitFor({timeout:90000});
}

test('quick Add text renders visibly over the default solid', { timeout: 180000 }, async t => {
 const { page, press } = await open(t, { viewport: { width: 1440, height: 900 } });
 await page.getByRole('spinbutton', { name: 'Width', exact: true }).fill('320');
 await page.getByRole('spinbutton', { name: 'Height', exact: true }).fill('180');
 await press(page.getByRole('button', { name: 'Add layer', exact: true }));
 await press(page.getByRole('menuitem', { name: 'Solid', exact: true }));
 await page.locator('#revision').filter({ hasText: 'revision 2' }).waitFor();
 await press(page.getByRole('button', { name: 'Add', exact: true }));
 const response = page.waitForResponse(result => result.ok() && /\/revisions\/3\/preview(?:\/|-ticks\/)/.test(result.url()));
 await press(page.getByRole('menuitem', { name: 'Text', exact: true }));
 const { png } = await (await response).json();
 const colors = await page.evaluate(async data => {
  const image = new Image();
  image.src = 'data:image/png;base64,' + data;
  await image.decode();
  const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
  const context = canvas.getContext('2d');
  context.drawImage(image, 0, 0);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
  let solid = 0, text = 0;
  for (let offset = 0; offset < pixels.length; offset += 4) {
   const [red, green, blue, alpha] = pixels.subarray(offset, offset + 4);
   if (alpha === 255 && red === 255 && green === 51 && blue === 102) solid++;
   if (alpha === 255 && red >= 245 && green >= 245 && blue >= 245) text++;
  }
  return { solid, text };
 }, png);
 assert.ok(colors.solid > 100, 'the original solid is still visible');
 assert.ok(colors.text > 10, 'the caption contributes visible white pixels');
 assert.equal(await page.locator('#add input[name=color]').inputValue(), '#ff3366', 'the ordinary color control retains its value');
});

test('a blank composition opens with Add layer as its one primary; + Add holds live Text, Shape, Solid, Photo, Video, Audio and Camera or light; the first layer saves it',{timeout:180000},async t=>{
 const {page,press}=await open(t);
 const contract=await page.evaluate(()=>({category:document.documentElement.dataset.dsCategory,first:document.documentElement.dataset.dsFirstAction,work:document.querySelector('[data-ds-work]')?.id,text:document.body.innerText}));
 assert.deepEqual([contract.category,contract.first,contract.work],['editor','tap','stage']);
 assert.equal(/Create or open a composition|New composition/.test(contract.text),false,'no "create or open" box and no New composition empty state');
 assert.deepEqual(await primaries(page),['Add layer'],'one primary on the blank composition');
 const bar=await page.evaluate(()=>{const row=document.querySelector('.motion-toolrow'),box=row.getBoundingClientRect();return{labels:[...row.querySelectorAll('.motion-tool')].filter(n=>n.getClientRects().length).map(n=>n.querySelector('.motion-word').textContent),bottom:Math.round(box.bottom),height:Math.round(box.height),rows:new Set([...row.children].filter(n=>n.getClientRects().length).map(n=>Math.round(n.getBoundingClientRect().top))).size,innerHeight};});
 assert.deepEqual(bar.labels,['Layers','Add','Properties','Concierge','More']);assert.equal(bar.bottom,bar.innerHeight,'the bottom bar sits at the bottom');assert.equal(bar.rows,1);assert.ok(bar.height>=44&&bar.height<=64,'bar height '+bar.height);
 assert.equal(await page.locator('.ef-panes').isVisible(),false,'no Navigation / Properties / Concierge band above the work');
 await press(page.getByRole('button',{name:'Add layer',exact:true}));
 const menu=page.locator('dialog[open] [role=menu]');await menu.waitFor();
 assert.deepEqual((await menu.locator('[role=menuitem]').allTextContents()).map(text=>text.trim()),['Text','Shape','Solid','Photo…','Video…','Audio…','Camera or light…']);
 const planned=await menu.locator('[data-ds-not-yet]').count();
 assert.equal(planned,0,'RP-MOT-01 placeholders are replaced by live Video… and Audio…');
 assert.equal(await page.locator('[data-ds-backlog="RP-ALL-01"]').count(),0,'no duplicate greyed RP-ALL-01 Summarize placeholder');
 const sheet=await page.locator('dialog[open]').boundingBox(),row=await page.locator('.motion-toolrow').boundingBox();assert.equal(overlaps(sheet,row),false,'the menu sheet stays clear of the bottom bar '+JSON.stringify({sheet,row}));
 await press(page.getByRole('menuitem',{name:'Text',exact:true}));await page.locator('#revision').filter({hasText:'revision 2'}).waitFor({timeout:90000});
 const saved=await page.evaluate(async()=>{const id=document.getElementById('projects').value,body=JSON.parse(await (await fetch('/api/motion-studio/projects/'+id)).text()),comp=Object.values(body.project.document.items).find(item=>item.kind.type==='Comp').kind;return{width:comp.width,height:comp.height,layers:comp.layers.map(l=>l.name),title:body.project.title};});
 assert.deepEqual(saved,{width:1920,height:1080,layers:['Your caption'],title:'Untitled composition'});
 assert.deepEqual(await primaries(page),['Render'],'with a layer, Render is the one primary');
 assert.equal(await page.locator('#timeline .motion-row-name').filter({hasText:'Your caption'}).isVisible(),true,'the layer is a timeline row');
 assert.equal(await page.locator('#play').isEnabled(),true,'Play is live once there is a layer');
 // RP-ALL-01: the kernel's live Summarize prompt is a starter of the one chat window the Concierge opens.
 await press(page.locator('.motion-toolrow').getByRole('button',{name:'Concierge',exact:true}));await page.locator('dialog[open] .ef-assistant').waitFor({state:'visible'});
 const chat=await chatWindow(page.locator('dialog[open] .ef-assistant'));
 const where=await windowAddress(page.locator('dialog[open] .ef-assistant'));assert.deepEqual([where.path,where.app,where.bot],['/api/jarvis/','motion-studio','motion-editor'],'the bottom bar\'s Concierge opens the one chat window as Motion\'s own concierge');
 await chat.locator('[data-concierge-prompt="Summarize"]').waitFor({state:'visible'});
 assert.equal(await chat.locator('[data-concierge-prompt="Summarize"]').count(),1,'kernel-owned live Summarize prompt is present in the window');
 assert.equal(await page.locator('[data-ds-backlog="RP-ALL-01"]').count(),0,'and no greyed RP-ALL-01 placeholder beside it');
});

test('on a phone the Back button closes an open sheet and stays in the app; with no layer chosen the panel shows the composition and live Motion blur controls',{timeout:180000},async t=>{
 const {page,press}=await open(t);await addText(page,press);
 const before=page.url();await press(page.locator('.motion-tool[data-tool=layers]'));await page.locator('dialog[open]').waitFor();
 await page.goBack();await page.locator('dialog[open]').waitFor({state:'detached'});assert.equal(page.url(),before,'Back closed the sheet, the app stayed');
 await press(page.locator('.motion-tool[data-tool=layers]'));await press(page.getByRole('button',{name:'Composition',exact:true}));await press(page.getByRole('button',{name:'Done',exact:true}));
 await press(page.locator('.motion-tool[data-tool=properties]'));const sheet=page.locator('dialog[open]');await sheet.locator('.motion-comp-settings').waitFor();
 assert.equal((await sheet.locator('.ds-layer-title').textContent()).trim(),'Composition');
 assert.deepEqual(await sheet.locator('.motion-facts dd').allTextContents(),['1920 × 1080','30 fps','10 s','#000000']);
 assert.equal(await sheet.locator('#workArea').isVisible(),true,'the work area is with the composition settings');
 assert.equal(await sheet.locator('#compMotionBlur').isVisible(),true,'Motion blur shutter controls are live in Composition settings');
 assert.equal(await sheet.locator('[data-ds-not-yet]').count(),0,'RP-MOT-02 placeholder is replaced');
 assert.equal(await sheet.evaluate(node=>[...node.querySelectorAll('*')].some(item=>item.children.length===0&&item.textContent.trim()==='No object selected'&&item.getClientRects().length>0)),false,'"No object selected" is never the empty state');
});

test('a diamond on a property row adds a key at the current time and opens it; Undo and Redo step back and forth; Delete asks in the page',{timeout:180000},async t=>{
 const {page,press}=await open(t,{viewport:{width:1440,height:900}});await addText(page,press);
 const diamond=page.locator('.motion-diamond[data-path="transform/position"]');await diamond.waitFor();assert.equal(await diamond.getAttribute('aria-pressed'),'false');
 await press(diamond);await page.locator('#revision').filter({hasText:'revision 3'}).waitFor();await page.locator('#keyEditor').waitFor();
 assert.equal(await page.locator('#timeline .keyButton').count(),1,'the key is a diamond on the timeline');assert.match(await page.locator('#keySummary').textContent(),/Position/);
 await press(page.getByRole('button',{name:'Undo',exact:true}));await page.locator('#revision').filter({hasText:'revision 4'}).waitFor();assert.equal(await page.locator('#timeline .keyButton').count(),0,'Undo removed the key');
 await press(page.getByRole('button',{name:'Redo',exact:true}));await page.locator('#revision').filter({hasText:'revision 5'}).waitFor();assert.equal(await page.locator('#timeline .keyButton').count(),1,'Redo brought it back');
 assert.equal(await page.getByRole('button',{name:'Redo',exact:true}).isDisabled(),true,'nothing more to redo');
 await press(page.locator('.motion-doc'));await press(page.getByRole('menuitem',{name:'Delete composition',exact:true}));
 const confirm=page.locator('dialog[open].ds-confirm');await confirm.waitFor();await press(confirm.getByRole('button',{name:'Cancel',exact:true}));await confirm.waitFor({state:'detached'});
 assert.match(await page.locator('#revision').textContent(),/revision 5/,'Cancel keeps the composition');
});

test('Motion export sends the saved work area or an explicitly selected full composition', async t => {
 const { page, press } = await open(t);
 await addText(page, press);
 await press(page.locator('.motion-tool[data-tool=layers]'));
 await press(page.getByRole('button', { name: 'Composition', exact: true }));
 await press(page.getByRole('button', { name: 'Done', exact: true }));
 await press(page.locator('.motion-tool[data-tool=properties]'));
 await page.getByLabel('Start (seconds)', { exact: true }).fill('0.5');
 await page.getByLabel('End, exclusive (seconds)', { exact: true }).fill('0.6');
 await press(page.getByRole('button', { name: 'Save work area', exact: true }));
 await page.locator('#revision').filter({ hasText: 'revision 3' }).waitFor();
 await press(page.getByRole('button', { name: 'Done', exact: true }));
 await press(page.getByRole('button', { name: 'Render', exact: true }));
 const dialog = page.locator('dialog[open]');
 const start = dialog.getByRole('button', { name: 'Start render', exact: true });
 await dialog.locator('#renderSize').selectOption('320');
 const matchesStart = request => request.method() === 'POST' && request.url().endsWith('/render-jobs');
 // Observe the browser boundary without claiming that the fixture ran a detached native job.
 await page.route('**/render-jobs', route => route.abort());
 const [limited] = await Promise.all([page.waitForRequest(matchesStart), press(start)]);
 const limitedBody = limited.postDataJSON();
 assert.equal(limitedBody.revision, 3);
 assert.equal(limitedBody.maxSide, 320);
 assert.equal(limitedBody.startTick, '127008000000');
 assert.equal(limitedBody.endTick, '152409600000');
 await page.locator('#error').waitFor();
 const range = dialog.locator('#renderRange');
 assert.equal(await range.inputValue(), 'work-area');
 await range.selectOption('composition');
 const [full] = await Promise.all([page.waitForRequest(matchesStart), press(start)]);
 const fullBody = full.postDataJSON();
 assert.equal(fullBody.project, limitedBody.project);
 assert.equal(fullBody.compId, limitedBody.compId);
 assert.equal(fullBody.revision, limitedBody.revision);
 assert.notEqual(fullBody.requestKey, limitedBody.requestKey);
 assert.equal(Object.hasOwn(fullBody, 'startTick'), false);
 assert.equal(Object.hasOwn(fullBody, 'endTick'), false);
});

test('Motion Export shows only the selected composition’s render', async t => {
 const { page, press } = await open(t, { viewport: { width: 1400, height: 1000 } });
 await addText(page, press);
 const exportDialog = page.getByRole('dialog', { name: 'Export' });
 const projectMenu = page.getByRole('button', { name: /^Composition:/ });
 const jobId = '00000000-0000-4000-8000-000000000023';
 let source;
 await page.route('**/render-jobs', route => {
  source = route.request().postDataJSON();
  return route.fulfill({ json: { render: {
   id: jobId, project: source.project, revision: source.revision, compId: source.compId,
   documentSha256: 'f'.repeat(64), format: 'mp4', state: 'failed',
   frames: 3, completedFrames: 0, maxSide: 320, error: 'motion_export_timeout',
  } } });
 });
 const openExport = () => press(page.getByRole('button', { name: 'Render', exact: true }));
 const closeExport = () => press(exportDialog.getByRole('button', { name: 'Done', exact: true }));
 await openExport();
 await press(exportDialog.getByRole('button', { name: 'Start render', exact: true }));
 await exportDialog.getByText(new RegExp(jobId)).waitFor();
 assert.match(await exportDialog.getByRole('link', { name: 'Open rendered source revision' }).getAttribute('href'), new RegExp(source.project));
 await closeExport();
 await press(projectMenu);
 await press(page.getByRole('menuitem', { name: 'New', exact: true }));
 await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Independent export');
 await addText(page, press);
 await openExport();
 assert.equal(await exportDialog.getByText(new RegExp(jobId)).count(), 0);
 assert.equal(await exportDialog.getByRole('link', { name: 'Open rendered source revision' }).count(), 0);
 assert.equal(await exportDialog.getByRole('button', { name: 'Start render', exact: true }).isEnabled(), true);
 assert.equal(await exportDialog.getByRole('button', { name: 'Refresh render', exact: true }).isEnabled(), false);
 await closeExport();
 await press(projectMenu);
 await press(page.getByRole('menuitem', { name: 'Open…', exact: true }));
 await press(page.getByRole('button', { name: 'Untitled composition', exact: true }));
 await page.locator('#revision').filter({ hasText: 'Untitled composition · revision 2' }).waitFor();
 await press(page.getByRole('dialog', { name: 'Your compositions' }).getByRole('button', { name: 'Done', exact: true }));
 await openExport();
 await exportDialog.getByText(new RegExp(jobId)).waitFor();
});

test('a direct render link reveals the receipt after a busy metadata read', async t => {
 const { page, press } = await open(t, { viewport: { width: 1400, height: 1000 } });
 await addText(page, press);
 const project = await page.locator('#projects').inputValue();
 const compId = await page.locator('#comps').inputValue();
 const jobId = '00000000-0000-4000-8000-000000000024';
 let reads = 0;
 await page.route('**/render-jobs/' + jobId, route => {
  reads++;
  if (reads === 1) return route.fulfill({ status: 503, json: { error: 'motion_render_busy' } });
  return route.fulfill({ json: { render: {
   id: jobId, project, revision: 2, compId,
   documentSha256: 'f'.repeat(64), sha256: 'e'.repeat(64), bytes: 521,
   format: 'mp4', state: 'ready', frames: 3, completedFrames: 3, maxSide: 320,
  } } });
 });
 await page.goto(new URL('/api/motion-studio/app?renderJob=' + jobId, page.url()).href);
 const exportDialog = page.getByRole('dialog', { name: 'Export' });
 const download = exportDialog.getByRole('button', { name: 'Download render', exact: true });
 await download.waitFor({ state: 'visible' });
 assert.equal(await download.isEnabled(), true);
 assert.ok(reads >= 2, 'one busy read does not lose the linked render');
 assert.match(await page.locator('#revision').textContent(), /Untitled composition · revision 2/);
 assert.equal(await exportDialog.getByRole('link', { name: 'Open rendered source revision' }).getAttribute('href'),
  '/api/motion-studio/app?project=' + project + '&revision=2&compId=' + compId);
});

test('MEDIA-MOTION-COCKPIT-RENDER-002 opens the ready receipt outside the cockpit frame', async t=>{
 const {f,page,press}=await open(t,{viewport:{width:1440,height:900}});
 await addText(page,press);
 const project=await page.locator('#projects').inputValue(),compId=await page.locator('#comps').inputValue();
 const jobId='00000000-0000-4000-8000-000000000026';
 await page.context().route('**/render-jobs/'+jobId,route=>route.fulfill({json:{render:{
  id:jobId,project,revision:2,compId,state:'ready',format:'mp4',bytes:521,
  documentSha256:'f'.repeat(64),sha256:'e'.repeat(64),frames:3,completedFrames:3,maxSide:320,
 }}}));
 const source='/api/motion-studio/app?renderJob='+jobId;
 await page.route('**/render-download-fixture',route=>route.fulfill({contentType:'text/html',
  body:`<!doctype html><iframe title="Motion" width="100%" height="800" sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-downloads" src="${source}"></iframe>`}));
 await page.goto(f.origin+'/render-download-fixture');
 const frame=page.frameLocator('iframe');
 await frame.getByRole('button',{name:'Download render',exact:true}).click();
 const link=frame.getByRole('link',{name:'Open render download in new tab',exact:true});
 assert.equal(await link.getAttribute('href'),source);
 const [standalone]=await Promise.all([page.context().waitForEvent('page'),link.click()]);
 const dialog=standalone.getByRole('dialog',{name:'Export',exact:true});
 await dialog.getByRole('button',{name:'Download render',exact:true}).waitFor();
 assert.match(await standalone.locator('#revision').textContent(),/revision 2/);
 await standalone.close();
});

test('an expired render link explains how to return to the saved composition', async t => {
 const { page, press } = await open(t, { viewport: { width: 1440, height: 900 } });
 await addText(page, press);
 const linkedId = '00000000-0000-4000-8000-000000000025';
 const link = new URL('/api/motion-studio/app?renderJob=' + linkedId, page.url()).href;
 const alert = page.locator('#error');
 const cases = [
  [410, 'motion_render_expired', 'This render has expired.'],
  [404, 'motion_render_not_found', 'This render link is unavailable.'],
 ];
 for (const [status, code, prefix] of cases) {
  await page.route('**/render-jobs/' + linkedId, route => route.fulfill({ status, json: { error: code } }), { times: 1 });
  await page.goto(link);
  await alert.filter({ hasText: prefix + ' Open the saved composition and start a new render.' }).waitFor();
  assert.equal((await alert.textContent()).includes(code), false);
  assert.equal(await page.getByRole('dialog', { name: 'Export' }).isVisible(), false);
 }
 await press(page.getByRole('region', { name: 'Your compositions' }).getByRole('button', { name: 'Untitled composition', exact: true }));
 await page.locator('#revision').filter({ hasText: 'revision 2' }).waitFor();
 assert.equal(await page.getByRole('button', { name: 'Render', exact: true }).isEnabled(), true);
});

test('with a composition saved the first screen is the list, newest first, with one + New that opens a blank composition',{timeout:180000},async t=>{
 const {page,press}=await open(t);await addText(page,press);
 await page.reload();await page.locator('.ef-shell').waitFor();const home=page.locator('.motion-home');await home.waitFor();
 assert.deepEqual((await home.locator('.motion-home-row').allTextContents()).map(text=>text.trim()),['Untitled composition']);
 assert.deepEqual(await primaries(page),['+ New'],'one + New on the list');
 await press(page.getByRole('button',{name:'+ New',exact:true}));await home.waitFor({state:'hidden'});assert.deepEqual(await primaries(page),['Add layer']);
 await press(page.locator('.motion-doc'));await press(page.getByRole('menuitem',{name:'Open…',exact:true}));await press(page.locator('dialog[open] .motion-home-row').first());
 await page.locator('#revision').filter({hasText:'revision 2'}).waitFor();assert.equal(await page.locator('#timeline .motion-row-name').count(),1);
});

test('a lost Undo reply keeps one restore key and recovers the actual saved revision',{timeout:90000},async t=>{
 const {page,press}=await open(t,{viewport:{width:1440,height:900}});
 await addText(page,press);
 const diamond=page.locator('.motion-diamond[data-path="transform/position"]');
 await press(diamond);
 await page.locator('#revision').filter({hasText:'revision 3'}).waitFor();
 const requests=[];
 page.on('request',request=>{if(request.method()==='POST'&&request.url().endsWith('/restore'))requests.push(request.postDataJSON());});
 await page.route('**/projects/*/restore',async route=>{
  const response=await route.fetch();
  assert.equal(response.ok(),true);
  await route.abort('failed');
 },{times:1});
 const undo=page.getByRole('button',{name:'Undo',exact:true});
 await press(undo);
 await page.locator('#error').filter({hasText:/could not confirm Undo.*same request/i}).waitFor({timeout:5000});
 assert.equal(requests.length,1);
 assert.match(await page.locator('#revision').textContent(),/revision 3/);
 await press(undo);
 await page.locator('#revision').filter({hasText:'revision 4'}).waitFor({timeout:15000});
 assert.deepEqual(requests,[requests[0],requests[0]]);
 assert.equal(requests[0].baseRevision,3);
 assert.equal(requests[0].revision,2);
 assert.equal(await page.locator('#timeline .keyButton').count(),0);
 assert.equal(await page.getByRole('button',{name:'Redo',exact:true}).isEnabled(),true);
});
