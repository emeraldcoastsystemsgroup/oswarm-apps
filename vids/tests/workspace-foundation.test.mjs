/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Verify the actual rendered Vids surface keeps source drafts on refusal and distinguishes unavailable rendered exports.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | 1.6.5: verify single brief form (#prompt without duplicate Properties), withheld #go with Help disclosure when worker is offline, and retained brief on online worker refusal.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Verify that an unavailable native generator leaves brief editing available without promising worker setup.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | Check finished-export actions against the signed-in person's existing execution permission.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | Exercise retry availability when a worker is registered in the existing phone workspace.
 */
import {test,before,after} from 'node:test';import assert from 'node:assert/strict';import {createRequire} from 'node:module';import {readFileSync} from 'node:fs';import {fileURLToPath} from 'node:url';import {resolve} from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url)),core=process.env.OSHAL_CORE_ROOT,platform=process.env.OSHAL_PLATFORM_ROOT;assert.ok(core&&platform,'Matching core and platform roots required.');
const requireCore=createRequire(resolve(core,'package.json')),express=requireCore('express'),{chromium}=requireCore('playwright');
const source=readFileSync(resolve(root,'routes/vids-routes.js'),'utf8').match(/`(<!doctype html>[\s\S]*?<\/html>)`/i)[1],html=new Function('return `'+source+'`;')();let browser;
before(async()=>{browser=await chromium.launch({headless:true});});after(async()=>{await browser?.close();});
async function fixture(t,{width=1280,worker='online',finished=false,exported=false,workerRuntimeAvailable,queued=false,retryable=false,canManageExports=true,attachAvailable=false}={}){
 const app=express(),writes=[],job={job_id:'11111111-1111-4111-8111-111111111111',idea:'A recorded rendered clip',status:'done',orientation:'Landscape',created_at:new Date().toISOString()};
 const retryJobs=retryable?[
  {...job,job_id:'33333333-3333-4333-8333-333333333333',idea:'A failed render',status:'failed'},
  {...job,job_id:'44444444-4444-4444-8444-444444444444',idea:'A cancelled render',status:'cancelled'},
 ]:[];
 app.use(express.json());app.get('/api/vids/app',(_req,res)=>res.type('html').send(html));app.use('/shared/ui',express.static(resolve(platform,'src/shared/ui')));app.use('/cockpit',express.static(resolve(platform,'src/pages/cockpit')));
 app.get('/api/vids/jobs',(_req,res)=>res.json({workers:workerRuntimeAvailable===false||worker===null?[]:[{name:'Fixture worker',status:worker}],jobs:[...(finished?[job]:[]),...(queued?[{...job,job_id:'22222222-2222-4222-8222-222222222222',idea:'A formerly queued brief',status:'queued'}]:[]),...retryJobs],workerRuntimeAvailable,canManageExports}));
 app.get('/api/vids/jobs/:job/artifact',(_req,res)=>res.json(exported?{artifact:{previewUrl:'/api/vids/jobs/'+job.job_id+'/artifact/video.mp4',publicUrl:null},attach:{available:true}}:{artifact:null,attach:{available:attachAvailable,detail:'No finished export is attached.'}}));
 app.get('/api/vids/jobs/:job/artifact/video.mp4',(_req,res)=>res.type('video/mp4').sendFile(resolve(root,'tests/fixtures/source-preview.mp4')));
 app.post('/api/vids/jobs',(req,res)=>{writes.push(req.body);res.status(503).json({error:'Fixture worker unavailable. Your brief is unchanged.'});});
 app.post('/api/vids/jobs/:job/retry',(req,res)=>{writes.push({retry:req.params.job});res.status(202).json({status:'queued'});});
 app.use((_req,res)=>res.status(404).json({error:'outside_fixture'}));const server=app.listen(0,'127.0.0.1');await new Promise(done=>server.once('listening',done));
 const context=await browser.newContext({viewport:{width,height:915}});t.after(async()=>{await context.close();server.closeAllConnections();await new Promise(done=>server.close(done));});const page=await context.newPage(),errors=[];page.setDefaultTimeout(6000);page.on('pageerror',error=>errors.push(error.message));await page.goto('http://127.0.0.1:'+server.address().port+'/api/vids/app');await page.locator('.ef-shell').waitFor();return{page,writes,errors,setWorker(status){worker=status;}};
}
async function saveReviewScreens(page,name){const dir=process.env.EDITOR_FOUNDATION_SCREENSHOT_DIR;if(!dir)return;const{mkdir}=await import('node:fs/promises');await mkdir(dir,{recursive:true});await page.screenshot({path:resolve(dir,name+'-desktop.png'),fullPage:true});await page.setViewportSize({width:412,height:915});await page.evaluate(()=>new Promise(requestAnimationFrame));await page.screenshot({path:resolve(dir,name+'-phone-document.png'),fullPage:true});}

test('single brief form feeds dispatch when worker is online and a refused generation retains the complete brief',async t=>{
 const{page,writes,errors}=await fixture(t);await page.locator('#go').waitFor({state:'visible'});
 assert.equal(await page.locator('[data-editor-property="prompt"]').count(),0);
 const prompt=page.locator('#prompt');await prompt.fill('Keep this source brief');await prompt.press('Tab');
 assert.equal(await page.locator('#prompt').inputValue(),'Keep this source brief');await page.locator('#go').click();await page.locator('#vidsStatus').filter({hasText:/Fixture worker unavailable/}).waitFor();
 assert.equal(writes.length,1);assert.equal(writes[0].prompt,'Keep this source brief');assert.equal(await page.locator('#prompt').inputValue(),'Keep this source brief');assert.deepEqual(errors,[]);
});
test('an offline worker withholds Generate clip, puts setup in Help, and offers no fake editing on unavailable exports',async t=>{
 const{page,writes,errors}=await fixture(t,{width:412,worker:'offline',finished:true});await page.locator('#wtxt').filter({hasText:'no worker online'}).waitFor();assert.equal(await page.locator('#go').isVisible(),false);assert.equal(await page.locator('#workerHelp').isVisible(),true);
 await page.locator('.ef-tools').getByRole('button',{name:'Navigation',exact:true}).click();await page.locator('[data-select-job]').click();await page.getByRole('button',{name:'Close navigation',exact:true}).click();
 assert.equal(await page.getByRole('button',{name:'Edit or send clip…',exact:true}).count(),0);assert.match(await page.locator('#selectedPreview').textContent(),/no private finished export/i);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);assert.equal(writes.length,0);assert.deepEqual(errors,[]);
});

test('a real rendered MP4 plays as immutable evidence with an explicit clip editing handoff',async t=>{
 const{page,writes,errors}=await fixture(t,{finished:true,exported:true});const video=page.getByLabel('Selected rendered video',{exact:true});await video.waitFor();await video.evaluate(async video=>{video.muted=true;await video.play();});await page.waitForFunction(()=>{const video=document.querySelector('video[aria-label="Selected rendered video"]');return video&&video.readyState>=2&&video.videoWidth===320;});await video.evaluate(video=>{video.pause();video.dataset.retainedProof='yes';});await page.locator('[data-select-job]').first().click();assert.equal(await video.getAttribute('data-retained-proof'),'yes');assert.equal(await video.evaluate(video=>video.duration),1);assert.equal(await page.getByRole('button',{name:'Edit or send clip…',exact:true}).isEnabled(),true);assert.equal(writes.length,0);assert.deepEqual(errors,[]);await saveReviewScreens(page,'vids');
});

test('MEDIA-VIDS-NATIVE-WORKER-STATUS-001 keeps brief editing and saved video available on a native installation without generation', async t => {
  const {page, writes, errors} = await fixture(t, {width:390, workerRuntimeAvailable:false, finished:true, exported:true, queued:true});
  await page.getByRole('status').filter({hasText:'Video generation is unavailable on this installation.'}).waitFor();
  await page.getByLabel('Selected rendered video', {exact:true}).waitFor();
  assert.equal(await page.locator('#workerHelp').isVisible(), false);
  assert.equal(await page.locator('#go').isVisible(), false);
  assert.equal(await page.locator('#brandIntroBtn').isVisible(), false);
  assert.equal(await page.locator('#storyToggleBtn').isVisible(), false);
  await page.locator('#prompt').fill('Continue editing the saved brief');
  assert.equal(await page.locator('#prompt').inputValue(), 'Continue editing the saved brief');
  await page.locator('.ef-tools').getByRole('button',{name:'Navigation',exact:true}).click();
  const stalled = page.getByRole('row').filter({hasText:'A formerly queued brief'});
  assert.equal(await stalled.locator('.st').textContent(), 'Generation unavailable');
  assert.equal(writes.length, 0);
  assert.deepEqual(errors, []);
});

test('MEDIA-VIDS-FINISHED-EXPORT-PERMISSION-001 source editors get useful finished export guidance on a phone', async t => {
  const {page,writes,errors}=await fixture(t,{width:390,finished:true,attachAvailable:true,canManageExports:false});
  await page.locator('.ef-tools').getByRole('button',{name:'Properties',exact:true}).click();
  const actions=page.locator('#selectedExportActions');
  await actions.getByText('A Vids administrator can attach the finished MP4.',{exact:true}).waitFor({timeout:2000});
  assert.equal(await page.getByLabel('Attach finished MP4',{exact:true}).count(),0);
  assert.equal(writes.length,0);
  assert.deepEqual(errors,[]);
});

test('MEDIA-VIDS-OFFLINE-RETRY-001 requires a registered worker and preserves queued retries while it is offline', async t => {
  const {page,writes,errors,setWorker}=await fixture(t,{width:390,worker:null,retryable:true});
  await page.getByText('no worker registered',{exact:true}).waitFor();
  await page.locator('.ef-tools').getByRole('button',{name:'Properties',exact:true}).click();
  const actions=page.locator('#selectedExportActions');
  await actions.getByText('Retry after a Vids worker is registered.',{exact:true}).waitFor({timeout:1000});
  assert.equal(await page.locator('[data-job-action="retry"]').count(),0);
  assert.deepEqual(writes,[]);
  await page.getByRole('button',{name:'Close inspector',exact:true}).click();
  await page.locator('.ef-tools').getByRole('button',{name:'Navigation',exact:true}).click();
  await page.getByRole('row',{name:/A cancelled render/}).getByRole('button',{name:'Open',exact:true}).click();
  await page.getByRole('button',{name:'Close navigation',exact:true}).click();
  await page.locator('.ef-tools').getByRole('button',{name:'Properties',exact:true}).click();
  await actions.getByText('Retry after a Vids worker is registered.',{exact:true}).waitFor();
  setWorker('offline');
  await page.getByText('no worker online',{exact:true}).waitFor();
  assert.equal(await page.locator('#go').isVisible(),false);
  const retry=actions.getByRole('button',{name:'Retry',exact:true});
  await retry.waitFor();
  await retry.click();
  await page.getByRole('status').filter({hasText:'Retry job queued.'}).waitFor();
  assert.deepEqual(writes,[{retry:'44444444-4444-4444-8444-444444444444'}]);
  assert.deepEqual(errors,[]);
});

test('a source editor can still open the already attached private clip in another editor', async t => {
  const {page,writes,errors}=await fixture(t,{finished:true,exported:true,canManageExports:false});
  await page.getByLabel('Selected rendered video',{exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Edit or send clip…',exact:true}).isEnabled(),true);
  assert.equal(await page.getByRole('button',{name:'Publish',exact:true}).count(),0);
  assert.equal(await page.getByRole('button',{name:'Remove',exact:true}).count(),0);
  assert.equal(writes.length,0);
  assert.deepEqual(errors,[]);
});

test('an authorized administrator can attach a finished MP4 when storage is ready', async t => {
  const {page,errors}=await fixture(t,{finished:true,attachAvailable:true});
  await page.locator('#selectedExportActions').getByLabel('Attach finished MP4',{exact:true}).waitFor();
  assert.deepEqual(errors,[]);
});
