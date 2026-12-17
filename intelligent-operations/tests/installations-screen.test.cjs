'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const {dependency,root,fixture,loadExperience}=require('./fixtures/intake.cjs');

/* The page, in a real browser, over the real shipped assets. */
function installationView(extra={}){
 const now=Date.now(),series={};for(const [key,base]of Object.entries({site_seconds:.3,site_up:1,cpu_used:12,memory_used:40,disk_used:87,http_rate:3.5}))series[key]=Array.from({length:20},(_,i)=>[now-(20-i)*900000,base+(key==='site_up'?0:i/100),base,base+1]);
 series.disk_used=series.disk_used.filter((_,i)=>i<8||i>11);
 return {sourceId:'source-a',name:'customer <b>staging</b>',environment:'customer-staging',state:'reporting',lastHeardAt:new Date(now-32000).toISOString(),ageSeconds:32,lateAfterSeconds:180,silentAfterSeconds:600,firstHeardAt:new Date(now-86400000).toISOString(),reports:1204,silentSince:null,heartbeatEndedAt:null,host:'droplet-1',url:'https://customer.test',health:'degraded',uptimeSeconds:86400,feedError:null,
  checks:[{id:'site',label:'Public site',state:'ok',reading:'Answers in 0.25 s'},{id:'containers',label:'Containers',state:'ok',reading:'3 of 3 running: kernel, postgres, account-runtime'},{id:'disk',label:'Disk',state:'warn',reading:'87% used'},{id:'backup',label:'Nightly backup',state:'bad',reading:'None reported'},{id:'offsite',label:'Off-site copy',state:'unknown',reading:'Not reported here'},{id:'updates',label:'Updates and restarts',state:'unknown',reading:'Not reported'},{id:'monitoring',label:'Its own monitoring',state:'ok',reading:'Reads all 4 of its sources'}],
  firing:[{fingerprint:'f1',alertType:'DiskHigh',severity:'warning',summary:'The disk is over 80% full',startsAt:new Date(now-3600000).toISOString(),deliveryId:'event-a'}],history:{days:1,bucketMinutes:15,since:now-86400000,now,series},...extra};
}
/** A row with no failing check, as the server's assess() calls healthy. */
const well=(extra={})=>installationView({health:'healthy',checks:installationView().checks.map(c=>c.id==='backup'?{...c,state:'ok',reading:'Finished 5 h ago, 12 MB'}:c),...extra});
const late=(extra={})=>installationView({state:'late',ageSeconds:240,...extra});
const silent=(extra={})=>{const silentSince=new Date(Date.now()-3600000).toISOString();return installationView({state:'silent',silentSince,ageSeconds:3600,health:'unknown',...extra});};
const never=(extra={})=>installationView({state:'never',lastHeardAt:null,ageSeconds:null,firstHeardAt:null,reports:0,health:'unknown',host:null,url:null,firing:[],checks:installationView().checks.map(c=>({...c,state:'unknown',reading:'Not reported'})),history:{days:1,bucketMinutes:15,since:Date.now()-86400000,now:Date.now(),series:{}},...extra});
const raised=since=>({fingerprint:'silent-1',alertType:'InstallationSilent',severity:'critical',summary:'customer has stopped reporting',description:"Operations has not received this installation's heartbeat.",service:null,startsAt:since,lastSeenAt:new Date().toISOString(),deliveryId:'event-a'});
const posted=requests=>requests.some(([m,u])=>m==='POST'&&String(u).endsWith('/ingest/mapping'));
const reads=requests=>requests.filter(([,u])=>String(u).includes('/telemetry')).length;
const sureName=/^Delete its history and stop watching/;
/** Both presses of a stop, past the second button's lock on a double press. */
async function pressStop(page,card){await card.getByRole('button',{name:'Stop watching this installation'}).click();const sure=card.getByRole('button',{name:sureName});await sure.waitFor();await page.waitForTimeout(450);await sure.click();}
const readNow=page=>page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
async function page(run,initial,options={}){
 const http=require('node:http'),fs=require('node:fs'),{chromium}=dependency('playwright');let body={streams:[],limits:{},installations:initial,enrollments:options.enrollments||[],watch:options.watch===undefined?{lastTickAt:new Date(Date.now()-40000).toISOString(),ageSeconds:40,overdue:false,graceUntil:null}:options.watch};let status=200,postStatus=null,removeStatus=null,removeError='',revokeStatus=null,offlineStatus=null,tokens=(options.tokens||[]).slice();const requests=[];
 const source={id:'source-a',name:'customer-staging',environment:'customer-staging',source:'urn:ops:a',mapping:{environment:'/data/environment'}};
 const event={id:'event-a',sourceId:'source-a',decision:'validated',receivedAt:new Date().toISOString(),ingestion:'transactional',reasons:[],normalized:{time:new Date().toISOString(),data:{alertType:'DiskHigh',environment:'customer-staging',severity:'warning',status:'firing',resource:{kind:'host',scope:'customer-staging',id:'customer-staging'}}}};
 const server=http.createServer((req,res)=>{const url=new URL(req.url,'http://localhost'),json=(b,s=200)=>{res.writeHead(s,{'Content-Type':'application/json'});res.end(JSON.stringify(b));};requests.push([req.method,url.pathname+url.search]);
  if(url.pathname==='/api/auth/user')return options.account===null?json({error:'Not here'},404):json(options.account||{authenticated:true,subject:'sub-1',displayName:'Test Person'});/* The kernel's own routes the Systems page calls with the person's session: producer tokens (ADR-197), a confirmation and an offline enrolment file (ADR-216), answered as the kernel answers them. */
  if(url.pathname==='/api/v1/producer-tokens'&&req.method==='GET')return json({producerTokens:tokens,limit:64});
  if(/^\/api\/v1\/producer-tokens\/[^/]+\/rotate$/.test(url.pathname)&&req.method==='POST'){const id=decodeURIComponent(url.pathname.split('/')[4]);requests.push(['ROTATE',id]);const held=tokens.find(t=>t.tokenId===id);if(!held)return json({refused:'not_found',detail:'no such producer token'},404);held.rotateRequested=true;return json({tokenId:id,rotateRequested:true});}
  if(url.pathname.startsWith('/api/v1/producer-tokens/')&&req.method==='DELETE'){const id=decodeURIComponent(url.pathname.split('/').pop());requests.push(['REVOKE',id]);if(revokeStatus)return json({refused:'unavailable',detail:'the store did not answer'},revokeStatus);tokens=tokens.filter(t=>t.tokenId!==id);return json({revoked:id});}
  if(url.pathname==='/confirmations'&&req.method==='POST')return json({confirmation:'confirm-1'});
  if(url.pathname==='/api/v1/producer-enrollments/offline'&&req.method==='POST'){let raw='';req.on('data',c=>raw+=c);req.on('end',()=>{requests.push(['OFFLINE',raw,req.headers['x-oshal-confirm']||null]);if(offlineStatus)return json({refused:'invalid_request',detail:'Intelligent Operations did not prepare this installation: that name is taken'},offlineStatus);const asked=JSON.parse(raw);json({swarm:'http://'+req.headers.host,app:asked.app,name:asked.name,code:'oshal_enroll_'+'c'.repeat(64),expiresAt:Date.now()+86400000});});return;}
  if(url.pathname==='/api/tickets')return json({tickets:[]});if(url.pathname==='/api/v1/agent/schedules')return json({schedules:[]});if(url.pathname==='/api/v1/peer-inbox')return json({delegations:[]});
  const prefix='/api/intelligent-operations',route=url.pathname.slice(prefix.length);
  if(url.pathname.startsWith(prefix)&&!route.startsWith('/assets/')&&route!=='/app'){
   if(route==='/telemetry')return status===200?json(body):json({error:'refused'},status);
   if(route.startsWith('/ingest/mapping/')&&req.method==='GET')return json(options.mapped?{sourceId:route.split('/').pop(),source:'urn:ops:a',environment:'customer-staging',resourceKind:'host',idLabel:'instance',scope:'customer-staging'}:{mapped:false});
   if(route==='/sources/remove'&&req.method==='POST'){let raw='';req.on('data',c=>raw+=c);req.on('end',()=>{requests.push(['REMOVE',raw]);if(removeStatus)return json({error:removeError||'refused'},removeStatus);const id=JSON.parse(raw).sourceId;body={...body,installations:body.installations.filter(i=>i.sourceId!==id)};json({removed:true,sourceId:id});});return;}
   if(route==='/ingest/mapping'&&req.method==='POST'){if(postStatus)return json({error:'refused'},postStatus);let raw='';req.on('data',c=>raw+=c);req.on('end',()=>{requests.push(['BODY',raw]);body={...body,installations:[]};json({forgotten:true});});return;}
   if(route==='/records')return json({sources:[source],events:[event],inventory:[],processing:[],attempts:[]});if(route==='/pipeline')return json({policies:[],bindings:[],decisions:[],symptoms:[],evidenceWork:[],correlations:[]});if(route==='/investigations')return json({items:[]});if(route==='/topology')return json(options.graph||{asOf:new Date().toISOString(),assets:[],relationships:[],collections:[]});if(route==='/topology/discovery')return json(options.discovery||{enabled:false});
   if(route==='/pipeline/processing')return json({config:{enabled:false,sourceIds:[],batchSize:10,maxAttempts:8,retrySeconds:30,revision:0},scheduleName:'fixture',jobs:[],limit:200,leaseSeconds:120});if(route==='/executions')return json({items:[]});if(route==='/delegations')return json({items:[]});if(route==='/anomaly')return json({baselines:[],cursors:[],config:{}});return json({error:'Fixture does not implement this action'},404);
  }
  let file;if(route==='/app')file=path.join(root,'experience/index.html');else if(route.startsWith('/assets/')){const name=path.basename(route);file=path.join(root,name==='operations.css'?'ui':'experience',name);if(['replay-scenarios.js','response-artifacts.js','anomaly-detector.js'].includes(name))file=path.join(root,'ui',name);}
  if(file&&fs.existsSync(file)){res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html');return res.end(fs.readFileSync(file));}
  res.writeHead(404);res.end();
 });
 let browser;
 try{await new Promise(r=>server.listen(0,'127.0.0.1',r));browser=await chromium.launch({headless:true,args:['--disable-gpu']});const context=await browser.newContext({viewport:options.viewport||{width:1440,height:1000},...options.context}),tab=await context.newPage();tab.setDefaultTimeout(10000);const errors=[];tab.on('pageerror',e=>errors.push(e.message));
  const origin='http://127.0.0.1:'+server.address().port,base=origin+'/api/intelligent-operations/app';
  /** The page inside a real same-origin iframe, the way the shell hosts it. */
  const framed=async hash=>{await tab.route(origin+'/wrapper',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><html><body style="margin:0;height:100vh"><iframe id="f" src="'+base+hash+'" style="width:100%;height:100%;border:0"></iframe></body></html>'}));await tab.goto(origin+'/wrapper');return (await tab.waitForSelector('#f')).contentFrame();};
  await run({page:tab,context,base,framed,requests,errors,set:next=>{body={...body,...next};},refuse:code=>{status=code;},refusePost:code=>{postStatus=code;},refuseRemove:(code,error)=>{removeStatus=code;removeError=error;},refuseRevoke:code=>{revokeStatus=code;},refuseOffline:code=>{offlineStatus=code;},tokens:()=>tokens});assert.deepEqual(errors,[]);
 }finally{await browser?.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
}
test('Systems proves the installation is watched: heard when, every check in words, what is firing, the charts',async()=>page(async({page,base,requests})=>{
 await page.goto(base+'#systems');const card=page.locator('.installation');await card.waitFor();
 const text=await card.textContent();
 assert.match(text,/customer <b>staging<\/b>/,'a source name is text, never markup');assert.equal(await card.locator('b').count(),0);
 assert.match(text,/droplet-1 · https:\/\/customer\.test/);assert.match(text,/Reporting/);assert.match(await page.locator('.installation-heard').textContent(),/^Heard 3\d s ago$/);assert.match(text,/1,204 reports since/);
 assert.match(await card.locator('tr[data-check=site]').textContent(),/Public site.*Answers in 0\.25 s.*OK/);assert.match(await card.locator('tr[data-check=disk]').textContent(),/87% used.*Warning/);assert.match(await card.locator('tr[data-check=backup]').textContent(),/None reported.*Problem/);assert.match(await card.locator('tr[data-check=updates]').textContent(),/Not reported/);
 assert.match(text,/Firing now/);assert.match(await card.locator('.installation-firing').textContent(),/DiskHigh.*warning.*The disk is over 80% full/);
 assert.equal(await card.locator('.installation-chart svg').count(),6);assert.equal(await card.getByText('Stop watching',{exact:false}).count(),0,'a reporting server offers no way to stop watching it');
 const disk=card.locator('.installation-chart[data-metric=disk_used]');assert.equal((await disk.locator('.installation-line').getAttribute('d')).match(/M/g).length,2,'an hour without reports stays a gap in the line');
 const chart=card.locator('.installation-chart[data-metric=site_seconds]');const box=await chart.locator('svg').boundingBox();await page.mouse.move(box.x+box.width*.5,box.y+box.height*.4);const tip=chart.locator('.installation-tip');await tip.waitFor();assert.match(await tip.textContent(),/\d\.\d\d s.*Low 0\.30 s, high 1\.30 s/);assert.equal(await chart.locator('.installation-hair').getAttribute('visibility'),'visible');
 await page.mouse.move(5,5);assert.equal(await tip.isVisible(),false);
 await chart.focus();await tip.waitFor();const first=await tip.textContent();await page.keyboard.press('ArrowLeft');assert.notEqual(await tip.textContent(),first,'the same values by keyboard');await page.keyboard.press('Escape');assert.equal(await tip.isVisible(),false);
 await card.getByText('Show these charts as a table',{exact:true}).click();await card.locator('details .installation-table tbody tr').first().waitFor();assert.equal(await card.locator('details .installation-table tbody tr').count(),20,'and without hovering at all');
 await page.locator('#installations-range').selectOption('7');await page.waitForFunction(()=>performance.getEntriesByType('resource').some(e=>e.name.includes('/telemetry?days=7')));assert.ok(requests.some(([,u])=>u.endsWith('/telemetry?days=7')));
 await card.locator('.installation-firing button').click();await page.waitForFunction(()=>location.search.includes('event=event-a'));
},[installationView()]));
test('Overview says it at a glance, a tile replaces the amber Live inventory, and the source says when it was heard',async()=>page(async({page,base})=>{
 await page.goto(base+'#overview');const brief=page.locator('#overview-installations');await brief.getByRole('button').waitFor();
 const line=await brief.textContent();assert.match(line,/customer <b>staging<\/b>/);assert.match(line,/Reporting/);assert.match(line,/Heard 3\d s ago/);assert.match(line,/Site: Answers in 0\.25 s · 3 of 3 running · Disk 87% used · 1 firing/);
 const tile=page.locator('.ops-kpi',{hasText:'Installations reporting'});await tile.waitFor();assert.match(await tile.textContent(),/1 of 1/);assert.ok((await tile.getAttribute('class')).includes('good'));assert.equal(await page.locator('.ops-kpi',{hasText:'Live inventory'}).count(),0);
 await page.waitForFunction(()=>document.querySelector('#overview-activity')?.textContent.includes('1,204 reports'));
 await page.goto(base+'#sources');await page.waitForFunction(()=>document.querySelector('#source-detail')?.textContent.includes('Monitoring'));assert.match(await page.locator('#source-detail').textContent(),/Reporting · Heard/);
 await brief.count();
},[well()]));
test('a silent installation says so plainly and can be stopped in two presses; a late one warns; none at all shows no tile',async()=>{
 const silentSince=new Date(Date.now()-3600000).toISOString();
 await page(async({page,base,requests})=>{
  await page.goto(base+'#systems');const card=page.locator('.installation');await card.waitFor();const text=await card.textContent();
  assert.match(text,/Silent/);assert.match(await page.locator('.installation-alarm').textContent(),/Operations has not heard from this installation since .*The server, its monitoring or the path to this Operations is down\. The readings below are the last ones it sent\..*reported at .* that Prometheus stopped/);assert.match(await page.locator('.installation-heard').textContent(),/Heard (1 h|60 min) ago/);
  const stop=card.getByRole('button',{name:'Stop watching this installation'});await stop.click();assert.equal(requests.some(([m])=>m==='POST'),false,'the first press only arms');
  const sure=card.getByRole('button',{name:sureName});await sure.waitFor();await page.waitForTimeout(450);await sure.click();await page.locator('#installations').getByText('No installation has reported under this account',{exact:false}).waitFor();assert.ok(requests.some(([m,u])=>m==='BODY'&&JSON.parse(u).stopWatching===true&&JSON.parse(u).sourceId==='source-a'));
 },[installationView({state:'silent',silentSince,ageSeconds:3600,health:'unknown',heartbeatEndedAt:silentSince})]);
 await page(async({page,base})=>{await page.goto(base+'#overview');const tile=page.locator('.ops-kpi',{hasText:'Installations reporting'});await tile.waitFor();assert.match(await tile.textContent(),/0 of 1.*customer <b>staging<\/b> silent/);assert.ok((await tile.getAttribute('class')).includes('bad'));assert.match(await page.locator('#overview-installations').textContent(),/Silent since/);},[installationView({state:'silent',silentSince,ageSeconds:3600,health:'unknown'})]);
 await page(async({page,base})=>{await page.goto(base+'#systems');await page.locator('.installation-warning').waitFor();assert.match(await page.locator('.installation-warning').textContent(),/over 3 minutes old.*InstallationSilent at 10 minutes/);},[installationView({state:'late',ageSeconds:240})]);
 await page(async({page,base})=>{await page.goto(base+'#systems');await page.locator('#installations').getByText('No installation has reported under this account',{exact:false}).waitFor();await page.goto(base+'#overview');await page.getByText('Needs attention',{exact:true}).waitFor();assert.equal(await page.locator('#overview-installations .installation-row').count(),0);assert.equal(await page.locator('.ops-kpi',{hasText:'Installations reporting'}).count(),0);},[]);
});
test('the page keeps itself current, keeps the frame on a failed read, clears on refusal and fits a phone',async()=>page(async({page,base,requests,set,refuse})=>{
 await page.clock.install();await page.goto(base+'#systems');const heard=page.locator('.installation-heard');await heard.waitFor();
 const before=requests.filter(([,u])=>String(u).includes('/telemetry')).length;
 set({installations:[installationView({ageSeconds:2,reports:1205})]});await page.clock.runFor(30000);await page.waitForFunction(()=>document.querySelector('.installation')?.textContent.includes('1,205 reports'));assert.ok(requests.filter(([,u])=>String(u).includes('/telemetry')).length>before,'read again on its own');
 assert.match(await heard.textContent(),/^Heard \d s ago$/);await page.clock.runFor(10000);assert.match(await page.locator('.installation-heard').textContent(),/^Heard 1\d s ago$/,'the age moves between reads');
 refuse(500);await page.clock.runFor(30000);await page.locator('#installations .installation-warning').waitFor();assert.match(await page.locator('#installations .installation-warning').textContent(),/Could not refresh just now/);assert.equal(await page.locator('.installation').count(),1,'the last readings stay');
 refuse(200);await page.clock.runFor(30000);await page.waitForFunction(()=>!document.querySelector('.installation-warning'));
 for(const width of [390,320]){await page.setViewportSize({width,height:800});const wide=await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth?[]:[...document.querySelectorAll('body *')].filter(e=>!e.closest('nav')&&e.getBoundingClientRect().right>innerWidth+1&&e.getClientRects().length).map(e=>e.tagName+'.'+e.className+' '+Math.round(e.getBoundingClientRect().right)).slice(0,12));assert.deepEqual(wide,[],'no sideways scroll at '+width);}
 await page.setViewportSize({width:1440,height:900});
 refuse(403);await page.clock.runFor(30000);await page.waitForFunction(()=>!document.querySelector('.installation'));assert.equal(await page.locator('#installations').textContent(),'','nothing stays on screen after access is withdrawn');
},[installationView()]));
test('#0 a double click cannot stop watching, in the frame the shell uses and at every size: the second press is its own button away from the first, and the note says what is deleted',async()=>{
 for(const viewport of [{width:1440,height:1000},{width:1440,height:700},{width:390,height:800},{width:320,height:800}])await page(async({page,framed,requests})=>{
  const frame=await framed('#systems');await frame.locator('.installation').waitFor();
  const stop=frame.getByRole('button',{name:'Stop watching this installation'});await stop.scrollIntoViewIfNeeded();await page.waitForTimeout(100);
  const box=await stop.boundingBox();await page.mouse.dblclick(box.x+box.width/2,box.y+box.height/2);
  const sure=frame.getByRole('button',{name:sureName});await sure.waitFor();await page.waitForTimeout(150);
  assert.equal(posted(requests),false,'one double click posts nothing at '+viewport.width+'x'+viewport.height);assert.equal(await frame.locator('.installation').count(),1);assert.match(await frame.locator('.installation').textContent(),/deletes its chart history/,'the note says the history goes');
  const first=await frame.getByRole('button',{name:'Keep watching'}).boundingBox(),second=await sure.boundingBox();assert.ok(second.y>=first.y+first.height+8,'the second press appears away from the first');
  assert.ok(await frame.locator('body').evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'it fits at '+viewport.width);
 },[silent()],{viewport});
});
test('#0 the second press ignores the tail of a double click, a key bounce and a held key; the first turns into the way out',async()=>page(async({page,base,requests})=>{
 await page.clock.install();await page.goto(base+'#systems');const card=page.locator('.installation'),stop=card.getByRole('button',{name:'Stop watching this installation'}),sure=card.getByRole('button',{name:sureName}),keep=card.getByRole('button',{name:'Keep watching'});await stop.waitFor();await page.clock.pauseAt(Date.now()+2000);
 await stop.focus();await page.keyboard.press('Enter');await sure.waitFor();assert.equal(await sure.evaluate(n=>n===document.activeElement),true);await page.keyboard.press('Enter');await page.waitForTimeout(50);assert.equal(posted(requests),false,'Enter, Enter within the lock is a bounce');
 await keep.click();assert.equal(await sure.isVisible(),false,'Keep watching takes the offer back');await stop.focus();
 await page.keyboard.down('Enter');await sure.waitFor();await page.clock.runFor(500);await page.keyboard.down('Enter');await page.keyboard.down('Enter');await page.keyboard.up('Enter');await page.waitForTimeout(50);assert.equal(posted(requests),false,'a held key cannot run on into the second press');
 const box=await sure.boundingBox();await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down({clickCount:2});await page.mouse.up({clickCount:2});await page.waitForTimeout(50);assert.equal(posted(requests),false,'the second click of a double click, past the lock, still does nothing');
 await sure.focus();await page.keyboard.press('Enter');await page.locator('#installations').getByText('No installation has reported under this account',{exact:false}).waitFor();assert.equal(posted(requests),true,'a deliberate second press stops it');
},[silent()]));
test('#0 an armed stop goes away after ten seconds and when the row reports again',async()=>page(async({page,base,set})=>{
 await page.clock.install();await page.goto(base+'#systems');const card=page.locator('.installation'),stop=card.getByRole('button',{name:'Stop watching this installation'}),sure=card.getByRole('button',{name:sureName});
 await stop.click();await sure.waitFor();assert.equal(await sure.evaluate(n=>n===document.activeElement),true,'arming focuses the armed button');await page.clock.runFor(10500);assert.equal(await sure.isVisible(),false,'the offer lasts a few seconds');await stop.waitFor();assert.equal(await stop.evaluate(n=>n===document.activeElement),true,'the focus does not fall to the page');
 await stop.click();await sure.waitFor();await page.clock.pauseAt(await page.evaluate(()=>Date.now()+1000));set({installations:[well()]});await readNow(page);await page.waitForFunction(()=>![...document.querySelectorAll('.installation button')].some(b=>/stop watching|Keep watching/i.test(b.textContent)));
 set({installations:[silent()]});await readNow(page);await stop.waitFor();assert.equal(await sure.isVisible(),false,'silent again, it starts from the first press');
},[silent()]));
test('#16 #25 a silent row titles its alerts Open alerts, lists InstallationSilent first with its event, and never says nothing is firing',async()=>{
 const since=new Date(Date.now()-3600000).toISOString(),other=installationView().firing[0];
 await page(async({page,base})=>{
  await page.goto(base+'#systems');const card=page.locator('.installation');await card.waitFor();
  assert.equal(await card.locator('h4').first().textContent(),'Open alerts');assert.equal(await card.getByText('Nothing is firing',{exact:false}).count(),0);assert.equal(await card.getByText('Firing now',{exact:true}).count(),0);
  const items=card.locator('.installation-firing li');assert.equal(await items.count(),2);assert.match(await items.first().textContent(),/InstallationSilent.*critical.*has stopped reporting/);
  await page.goto(base+'#overview');await page.locator('#overview-installations').getByRole('button').waitFor();assert.match(await page.locator('#overview-installations').textContent(),/Silent since .* · 1 firing when last heard/);
  await page.goto(base+'#systems');await items.first().getByRole('button').click();await page.waitForFunction(()=>location.search.includes('event=event-a'));
 },[silent({firing:[raised(since),other]})]);
 await page(async({page,base})=>{await page.goto(base+'#systems');const card=page.locator('.installation');await card.waitFor();assert.equal(await card.getByText('Nothing is firing',{exact:false}).count(),0,'silent by its age, before any watch raised it');assert.match(await card.textContent(),/No alert was open when it was last heard/);assert.equal(await card.locator('h4').first().textContent(),'Open alerts');},[silent({firing:[]})]);
 await page(async({page,base})=>{await page.goto(base+'#systems');const card=page.locator('.installation');await card.waitFor();assert.equal(await card.locator('h4').first().textContent(),'Firing now');assert.match(await card.textContent(),/Nothing is firing on this installation/);},[well({firing:[]})]);
});
test('#16 #25 #27 the real server code on the real page: four hours of beats, twenty of silence, the watch raises it; the alarm is listed, the silence is drawn as empty space and the caption says last reported',async()=>{
 const {saveIngestMapping,ingestAlertmanager,watchInstallations}=require('../routes/ingest.js'),{installationRecords,watchStatus}=require('../routes/installations.js');
 const f=await fixture(),owner='alice',pool=f.caller(owner),source=loadExperience().sourceDefinition({name:'example-customer-staging',environment:'customer',source:'urn:operations:source:customer'}),sources=[source],MIN=60000,beat={status:'firing',labels:{alertname:'InstallationHeartbeat',severity:'heartbeat',instance:'customer'},annotations:{host:'droplet-1',site_url:'https://customer.test/',site_up:'1',site_seconds:'0.2',kernel_up:'1',postgres_up:'1',disk_used:'50',memory_used:'40',cpu_used:'12',load5:'.5',cpus:'2',http_rate:'3.5',backup_age_hours:'5',offsite_age_hours:'6',containers:'kernel=1 postgres=1'},startsAt:'2026-11-03T10:00:00Z',endsAt:'0001-01-01T00:00:00Z',fingerprint:'beat1'};
 let view,watch;const now=Date.now(),t0=now-24*60*MIN;
 try{await saveIngestMapping(pool,owner,{sourceId:source.id,resourceKind:'host',idLabel:'instance',scope:'customer'},sources);for(let m=0;m<=240;m+=15)await ingestAlertmanager(pool,owner,sources,source.id,{alerts:[beat]},()=>t0+m*MIN);const last=t0+240*MIN;for(let m=1;m<=11;m++)await watchInstallations(pool,owner,sources,()=>last+m*MIN);view=(await installationRecords(pool,owner,sources,1,()=>now))[0];watch=await watchStatus(pool,owner,()=>last+11*MIN);}finally{await f.close();}
 assert.equal(view.state,'silent');assert.equal(view.firing[0].alertType,'InstallationSilent');assert.ok(view.firing[0].deliveryId,'the alarm carries its event');assert.equal(view.lateAfterSeconds,180);assert.equal(view.silentAfterSeconds,600);assert.equal(view.history.now,now);assert.equal(view.history.since,now-86400000);assert.equal(typeof watch.overdue,'boolean');
 await page(async({page,base})=>{
  await page.goto(base+'#systems');const card=page.locator('.installation');await card.waitFor();
  assert.equal(await card.locator('h4').first().textContent(),'Open alerts');assert.equal(await card.getByText('Nothing is firing',{exact:false}).count(),0);assert.match(await card.locator('.installation-firing li').first().textContent(),/InstallationSilent.*critical/);assert.equal(await card.locator('.installation-firing li button').first().isEnabled(),true);
  const c=card.locator('.installation-chart[data-metric=site_up]'),cx=Number(await c.locator('.installation-end').getAttribute('cx')),d=await c.locator('.installation-line').getAttribute('d');assert.ok(cx>40&&cx<80,'the last report sits a sixth of the way along a 24-hour axis, got '+cx);assert.ok(Number(d.slice(1).split(' ')[0])<12,'the line starts where the reports do');assert.match(await c.locator('.installation-chart-note').textContent(),/^Last reported average, /);assert.match(await c.getAttribute('aria-label'),/last reported average/);assert.match(await card.locator('tr[data-check=monitoring]').textContent(),/Its own monitoring/);
 },[view],{watch});
});
test('#22 #31 a server with no heartbeat: the tile warns and names it, no check says Problem, and it can be stopped',async()=>{
 await page(async({page,base,requests})=>{
  await page.goto(base+'#overview');const tile=page.locator('.ops-kpi',{hasText:'Installations reporting'});await tile.waitFor();const cls=await tile.getAttribute('class');assert.ok(cls.includes('warn')&&!cls.includes('good'),cls);assert.match(await tile.textContent(),/0 of 1.*customer <b>staging<\/b> not reporting yet/);assert.match(await page.locator('#overview-installations').textContent(),/Not reporting yet.*No heartbeat yet/);assert.doesNotMatch(await page.locator('#overview-installations').textContent(),/Healthy/);
  await page.goto(base+'#systems');const card=page.locator('.installation');await card.waitFor();assert.equal(await card.getByText('Problem',{exact:true}).count(),0);assert.match(await card.locator('tr[data-check=backup]').textContent(),/Not reported/);assert.match(await card.textContent(),/No alert from this server is open/);await pressStop(page,card);await page.locator('#installations').getByText('No installation has reported under this account',{exact:false}).waitFor();assert.equal(posted(requests),true,'a never row can be removed');
 },[never()]);
 await page(async({page,base})=>{await page.goto(base+'#overview');const tile=page.locator('.ops-kpi',{hasText:'Installations reporting'});await tile.waitFor();const cls=await tile.getAttribute('class');assert.ok(cls.includes('warn')&&!cls.includes('good'),cls);assert.match(await tile.textContent(),/1 of 2.*quiet not reporting yet/);},[well({name:'healthy-one'}),never({sourceId:'source-b',name:'quiet'})]);
});
test('#26 failed reads: the standing follows the age with the server\'s thresholds, Overview warns and the tile leaves green, for any failing status',async()=>{
 for(const code of [500,409])await page(async({page,base,refuse})=>{
  await page.clock.install();await page.goto(base+'#overview');const tile=page.locator('.ops-kpi',{hasText:'Installations reporting'}),badge=page.locator('#overview-installations .installation-state');await tile.waitFor();assert.ok((await tile.getAttribute('class')).includes('good'));
  refuse(code);await page.clock.runFor(30000);await page.locator('#overview-installations .installation-warning').waitFor();assert.match(await page.locator('#overview-installations .installation-warning').textContent(),/Could not refresh just now/);let cls=await tile.getAttribute('class');assert.ok(cls.includes('warn')&&!cls.includes('good'),cls);assert.match(await tile.textContent(),/Could not refresh/);assert.equal(await badge.textContent(),'Reporting','still inside the threshold');
  await page.clock.runFor(150000);await page.waitForFunction(()=>document.querySelector('#overview-installations .installation-state').textContent==='Late');
  await page.clock.runFor(420000);await page.waitForFunction(()=>document.querySelector('#overview-installations .installation-state').textContent==='Silent');cls=await tile.getAttribute('class');assert.ok(cls.includes('bad'),cls);assert.match(await tile.textContent(),/0 of 1.*customer <b>staging<\/b> silent/);
  await page.goto(base+'#systems');const card=page.locator('.installation');await card.waitFor();await page.clock.runFor(30000);assert.match(await card.getAttribute('class'),/silent/);assert.match(await card.locator('.installation-alarm').textContent(),/The last report this page has is from/);assert.equal(await card.locator('h4').first().textContent(),'Open alerts');
 },[well()]);
});
test('#26 a first read that fails has its own words, and a read happens at once on returning to the tab or to a monitoring page',async()=>{
 await page(async({page,base,refuse})=>{await page.goto(base+'#systems');const card=page.locator('.installation');await card.waitFor();assert.match(await card.textContent(),/Nothing is firing on this installation/);refuse(500);await readNow(page);await page.locator('#installations .installation-warning').waitFor();assert.match(await card.textContent(),/Nothing was firing at the last read/,'a failed read cannot say what fires now');assert.doesNotMatch(await card.textContent(),/Nothing is firing/);},[well({firing:[]})]);
 await page(async({page,base,refuse})=>{refuse(500);await page.goto(base+'#systems');const warn=page.locator('#installations .installation-warning');await warn.waitFor();assert.match(await warn.textContent(),/Could not read the monitored installations just now/);assert.doesNotMatch(await warn.textContent(),/earlier read|these readings/);await page.goto(base+'#overview');assert.match(await page.locator('#overview-installations .installation-warning').textContent(),/Could not read the monitored installations/);},[]);
 await page(async({page,base,requests})=>{
  /* And past its answer: a read still out is left to finish, so a move right behind it starts none (the fourth review's pile-up). */
  const grew=async n=>{for(let i=0;i<200&&reads(requests)<=n;i++)await page.waitForTimeout(10);assert.ok(reads(requests)>n,'read at once');await page.waitForTimeout(60);};
  await page.goto(base+'#overview');await page.locator('#overview-installations').getByRole('button').waitFor();
  let n=reads(requests);await page.evaluate(()=>{location.hash='systems';});await grew(n);
  n=reads(requests);await page.evaluate(()=>{location.hash='overview';});await grew(n);
  n=reads(requests);await page.evaluate(()=>{location.hash='sources';});await grew(n);
  n=reads(requests);await readNow(page);await grew(n);
  await page.waitForTimeout(100);n=reads(requests);await page.evaluate(()=>{location.hash='replay';});await page.waitForTimeout(150);assert.equal(reads(requests),n,'no read for a page that does not show it');
  await readNow(page);await page.waitForTimeout(150);assert.equal(reads(requests),n,'returning to the tab on that page reads nothing either');
 },[well()]);
});
test('#26 returning to a tab after an hour raises no false alarm while the read that will settle it is on its way',async()=>page(async({page,base})=>{
 await page.clock.install();await page.goto(base+'#systems');const badge=page.locator('.installation .installation-state'),standing=page.locator('#installations-standing');await badge.waitFor();assert.equal(await badge.textContent(),'Reporting');
 await page.evaluate(()=>{Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>'hidden'});});await page.clock.fastForward(3600000);assert.equal(await badge.textContent(),'Reporting','a hidden tab derives nothing and says nothing');assert.equal(await standing.textContent(),'');
 let release;const held=new Promise(r=>{release=r;});await page.route('**/telemetry*',async route=>{await held;await route.continue();});
 await page.evaluate(()=>{Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>'visible'});document.dispatchEvent(new Event('visibilitychange'));});await page.clock.fastForward(5000);assert.equal(await badge.textContent(),'Reporting','the tick waits for the read it knows is coming');assert.equal(await standing.textContent(),'');
 release();await page.waitForResponse('**/telemetry*');await page.waitForFunction(()=>/^Heard \d+ s ago$/.test(document.querySelector('.installation-heard').textContent));assert.equal(await badge.textContent(),'Reporting');assert.equal(await standing.textContent(),'','the server said it never stopped');
},[well()]));
test('#26 a read that never answers counts as failed at its deadline, and clears when one does',async()=>page(async({page,base,requests})=>{
 await page.clock.install();await page.goto(base+'#systems');await page.locator('.installation').waitFor();let release;const held=new Promise(r=>{release=r;});await page.route('**/telemetry*',async route=>{await held;await route.continue();});
 await readNow(page);await page.clock.fastForward(15000);assert.equal(await page.locator('#installations .installation-warning').count(),0,'a slow read is not yet a failed one');await page.clock.fastForward(6000);await page.locator('#installations .installation-warning').waitFor();assert.match(await page.locator('#installations .installation-warning').textContent(),/Could not refresh just now/);
 release();await page.waitForFunction(()=>!document.querySelector('.installation-warning'));assert.ok(reads(requests)>1);
},[well()]));
test('#27 #39 charts run over the chosen range to the server\'s now, and every time on them is a real range around an average',async()=>{
 const reporting=well();
 await page(async({page,base})=>{
  await page.goto(base+'#systems');const card=page.locator('.installation');await card.waitFor();const c=card.locator('.installation-chart[data-metric=site_up]'),d=await c.locator('.installation-line').getAttribute('d');
  const start=Number(d.slice(1).split(' ')[0]);assert.ok(Math.abs(start-(4+19/24*310))<2,'five hours of points start 19/24 of the way along, got '+start);assert.ok(Math.abs(Number(await c.locator('.installation-end').getAttribute('cx'))-(4+23.75/24*310))<2);
  const h=reporting.history,format=ms=>page.evaluate(v=>new Date(v).toLocaleString([],{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}),ms);assert.deepEqual(await c.locator('.installation-times span').allTextContents(),[await format(h.since),await format(h.now)],'the axis says the range it draws');
 },[reporting]);
 // A bucket whose twenty minutes stay inside one local day: across midnight the screen rightly writes the date on
 // the end time too, which this test's short end time does not expect (it failed from 09:45 to 10:00 UTC, 4 h after
 // local midnight in the gate's time zone).
 let bucket=Math.floor((Date.now()-4*3600000)/900000)*900000;
 if(new Date(bucket).toDateString()!==new Date(bucket+20*60000).toDateString())bucket-=3600000;
 const M=60000,point=(t,v)=>[t,v,v,v],series={site_up:[point(bucket,1),point(bucket+15*M,1)],site_seconds:[point(bucket,.2),point(bucket+15*M,.3)]},view=well({firstHeardAt:new Date(bucket+9*M).toISOString(),lastHeardAt:new Date(bucket+19*M).toISOString(),history:{days:1,bucketMinutes:15,since:bucket+20*M-86400000,now:bucket+20*M,series}});
 await page(async({page,base})=>{
  await page.goto(base+'#systems');const card=page.locator('.installation');await card.waitFor();const c=card.locator('.installation-chart[data-metric=site_seconds]'),text=(ms,clock)=>page.evaluate(([v,short])=>new Date(v).toLocaleString([],short?{hour:'numeric',minute:'2-digit'}:{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}),[ms,clock]);
  const wanted=(await text(bucket+15*M))+' to '+(await text(bucket+19*M,true));assert.equal(await c.locator('.installation-chart-note').textContent(),'Average, '+wanted,'the newest bucket ends at the newest report, not when it opened');assert.match(await c.getAttribute('aria-label'),/latest average 0\.30 s/);
  await c.focus();const tip=c.locator('.installation-tip');await tip.waitFor();await page.keyboard.press('ArrowLeft');const firstRange=(await text(bucket+9*M))+' to '+(await text(bucket+15*M,true));assert.match(await tip.textContent(),/0\.20 s average/);assert.ok((await tip.textContent()).includes(firstRange),'the first bucket opens at the first report, not before it: '+await tip.textContent());
  await card.getByText('Show these charts as a table',{exact:true}).click();await card.locator('details .installation-table tbody tr').first().waitFor();assert.deepEqual(await card.locator('details .installation-table tbody tr td:first-child').allTextContents(),[wanted,firstRange]);
 },[view]);
});
test('#28 the promise of an alarm follows the silence watch',async()=>{
 const lead=page=>page.locator('#installations .installations-title .operator-note').textContent();
 await page(async({page,base})=>{await page.goto(base+'#systems');await page.locator('.installation').waitFor();const text=await lead(page);assert.match(text,/raises InstallationSilent and asks your notification routes to tell you/);assert.match(text,/Silence watch last ran 40 s ago/);assert.doesNotMatch(text,/called silent before/);assert.equal(await page.locator('.installation-watch').count(),0);},[well()]);
 await page(async({page,base})=>{
  await page.goto(base+'#systems');await page.locator('.installation').waitFor();assert.doesNotMatch(await lead(page),/raises InstallationSilent/);assert.match(await page.locator('#installations .installation-watch').textContent(),/last ran 12 min ago.*Nothing will be raised/);assert.doesNotMatch(await page.locator('.installation').textContent(),/raises InstallationSilent/,'the late warning stops promising too');
  await page.goto(base+'#overview');const tile=page.locator('.ops-kpi',{hasText:'Installations reporting'});await tile.waitFor();assert.match(await page.locator('#overview-installations .installation-watch').textContent(),/Nothing will be raised/);assert.ok((await tile.getAttribute('class')).includes('warn'));assert.match(await tile.textContent(),/Silence watch not running/);
 },[late()],{watch:{lastTickAt:new Date(Date.now()-720000).toISOString(),ageSeconds:720,overdue:true,graceUntil:null}});
 await page(async({page,base})=>{await page.goto(base+'#systems');await page.locator('.installation').waitFor();assert.match(await page.locator('#installations .installation-watch').textContent(),/has never run.*Nothing will be raised/);},[well()],{watch:{lastTickAt:null,ageSeconds:null,overdue:true,graceUntil:null}});
 await page(async({page,base})=>{await page.goto(base+'#systems');await page.locator('.installation').waitFor();assert.match(await lead(page),/came back after a gap, so no new alarm is raised before/);},[well()],{watch:{lastTickAt:new Date().toISOString(),ageSeconds:5,overdue:false,graceUntil:new Date(Date.now()+300000).toISOString()}});
 await page(async({page,base})=>{await page.goto(base+'#systems');await page.locator('.installation').waitFor();assert.doesNotMatch(await lead(page),/raises InstallationSilent/);assert.match(await page.locator('#installations .installation-watch').textContent(),/did not say when the silence watch last ran/);await page.goto(base+'#overview');const tile=page.locator('.ops-kpi',{hasText:'Installations reporting'});await tile.waitFor();assert.match(await tile.textContent(),/Silence watch not known/,'a read that cannot say does not claim it stopped');},[well()],{watch:null});
 await page(async({page,base})=>{await page.goto(base+'#systems');await page.locator('#installations').getByText('No installation has reported under this account',{exact:false}).waitFor();assert.equal(await page.locator('.installation-watch').count(),0,'with nothing wired here there is no alarm to warn about');assert.doesNotMatch(await lead(page),/raises InstallationSilent/);},[],{watch:{lastTickAt:null,ageSeconds:null,overdue:true,graceUntil:null}});
});
test('#29 after a refusal the Overview tile leaves with the rest and the status line says why',async()=>{
 await page(async({page,framed,refuse,requests})=>{await page.clock.install();const frame=await framed('#overview');await frame.locator('.ops-kpi',{hasText:'Installations reporting'}).waitFor();refuse(403);await page.clock.runFor(30000);await frame.locator('.ops-kpi').first().waitFor({state:'detached'});assert.equal(await frame.locator('#status').textContent(),'Your current Open Swarm role does not permit this operation.','a 403 inside the frame');const n=reads(requests);await page.clock.runFor(1800000);await page.waitForTimeout(100);assert.equal(reads(requests),n);},[well()]);
 for(const [code,words] of [[401,'Sign in through Open Swarm to continue.'],[403,'Your current Open Swarm role does not permit this operation.']])await page(async({page,base,refuse,requests})=>{
  await page.clock.install();await page.goto(base+'#overview');await page.locator('.ops-kpi',{hasText:'Installations reporting'}).waitFor();
  refuse(code);await page.clock.runFor(30000);await page.waitForFunction(()=>!document.querySelector('.ops-kpi'));assert.equal(await page.locator('#status').textContent(),words);assert.equal(await page.locator('#overview-installations').isVisible(),false);
  const n=reads(requests);await page.clock.runFor(1800000);await page.waitForTimeout(100);assert.equal(reads(requests),n,'nothing reads on after access is withdrawn');assert.equal(await page.locator('.ops-kpi').count(),0);
 },[well()]);
});
test('#30 the Monitoring line on Sources stays current: it moves with the age, is read again on the page, and goes when the installation does',async()=>page(async({page,base,set})=>{
 await page.clock.install();await page.goto(base+'#sources');const line=page.locator('#source-detail dd[data-monitoring]');await line.waitFor();assert.match(await line.textContent(),/^Reporting · Heard 3\d s ago · 1,204 reports$/);
 await page.clock.runFor(10000);assert.match(await line.textContent(),/Heard 4\d s ago/,'the age moves between reads');
 set({installations:[silent({reports:1300})]});await page.clock.runFor(30000);await page.waitForFunction(()=>document.querySelector('#source-detail dd[data-monitoring]').textContent.includes('Silent'));assert.match(await line.textContent(),/^Silent · Heard (1 h|60 min) ago · 1,300 reports$/);
 set({installations:[]});await page.clock.runFor(30000);await page.waitForFunction(()=>document.querySelector('#source-detail dd[data-monitoring]').hidden);assert.equal(await line.textContent(),'');assert.equal(await page.locator('#source-detail').getByText('Monitoring',{exact:true}).isVisible(),false,'its label goes with it');
 set({installations:[well()]});await page.clock.runFor(30000);await line.waitFor();assert.match(await line.textContent(),/^Reporting/,'and a source that starts reporting while the page is open gains it');
},[well()]));
test('#32 "monitored installation" names a heartbeat\'s host only: a Scenario lab host keeps its provider, over the real scenario, real SQL and the real tree',async()=>{
 const {saveScan,readGraph}=require('../routes/topology-store.js'),{installationScan}=require('../routes/installations.js'),{datacenter}=require('../ui/replay-scenarios.js');
 const f=await fixture(),owner='alice',pool=f.caller(owner),scenario=datacenter('demo-abc'),make=loadExperience().sourceDefinition,lab=make({name:'Replay hosts',environment:scenario.environment,source:scenario.sources[0].source}),customer=make({name:'customer-staging',environment:'customer',source:'urn:operations:source:customer'});let graph;
 try{await saveScan(pool,owner,lab,scenario.scan);const at=new Date().toISOString();await saveScan(pool,owner,customer,installationScan(customer,{scope:'customer-droplet',resourceId:'droplet-1',readings:{host:'droplet-1',url:'https://customer.test',containers:{kernel:1}}},'healthy',at));graph=await readGraph(pool,owner,new Date().toISOString());}finally{await f.close();}
 await page(async({page,base})=>{await page.goto(base+'#systems');await page.locator('.resource-tree-item').first().waitFor();const tree=await page.locator('.resource-tree').textContent();assert.ok(tree.includes('dc-east-demo-abc · import'),tree.slice(0,300));assert.doesNotMatch(tree,/dc-east-demo-abc · monitored installation/);assert.ok(tree.includes('customer-droplet · monitored installation'),tree.slice(0,300));},[],{graph});
});
test('#33 a refused or failed stop says so on the card and costs nothing else; the failure survives the next read',async()=>{
 await page(async({page,base,refusePost})=>{
  await page.goto(base+'#systems');const card=page.locator('.installation');await card.waitFor();refusePost(403);await pressStop(page,card);const said=card.locator('.installation-stop [role=alert]');await said.waitFor();assert.match(await said.textContent(),/Your role cannot stop watching/);
  assert.equal(await page.locator('.installation').count(),1,'a reader\'s press keeps the page');assert.doesNotMatch(await page.locator('#systems-status').textContent(),/Reconnect/);assert.equal(await card.getByRole('button',{name:'Stop watching this installation'}).count(),0,'and the page now knows that role cannot write');
  await readNow(page);await page.waitForTimeout(100);assert.match(await said.textContent(),/Your role cannot/);
 },[silent()]);
 await page(async({page,base,refusePost,requests})=>{
  await page.goto(base+'#systems');const card=page.locator('.installation');await card.waitFor();refusePost(500);await pressStop(page,card);const said=card.locator('.installation-stop [role=alert]');await said.waitFor();assert.equal(await said.textContent(),'Could not stop watching (HTTP 500).');assert.equal(await page.getByText('Could not refresh just now',{exact:false}).count(),0,'a failed stop is not a failed read');
  const n=reads(requests);await readNow(page);for(let i=0;i<100&&reads(requests)<=n;i++)await page.waitForTimeout(10);await page.waitForTimeout(100);assert.equal(await said.textContent(),'Could not stop watching (HTTP 500).','the line survives the next read');
  refusePost(null);await pressStop(page,card);await page.locator('#installations').getByText('No installation has reported under this account',{exact:false}).waitFor();
 },[silent()]);
 await page(async({page,base,refusePost,set})=>{await page.goto(base+'#systems');const card=page.locator('.installation');await card.waitFor();refusePost(500);await pressStop(page,card);await card.locator('.installation-stop [role=alert]').waitFor();set({installations:[well()]});await readNow(page);await page.waitForFunction(()=>document.querySelector('.installation .installation-stop [role=alert]').hidden);assert.equal(await card.locator('.installation-stop [role=alert]').textContent(),'','a card reporting again has no stop to have failed');},[silent()]);
 await page(async({page,base,refusePost})=>{await page.goto(base+'#systems');const card=page.locator('.installation');await card.waitFor();refusePost(401);await pressStop(page,card);await page.waitForFunction(()=>!document.querySelector('.installation'));assert.equal(await page.locator('#status').textContent(),'Sign in through Open Swarm to continue.');},[silent()]);
});
test('#34 a poll keeps the focus, the selection, the tooltip, the open table and the page where they were',async()=>page(async({page,base,set})=>{
 await page.clock.install();await page.goto(base+'#systems');const card=page.locator('.installation');await card.waitFor();await page.addStyleTag({content:'#systems{padding-bottom:4000px}'});let reports=1204;
 const poll=async()=>{reports++;set({installations:[well({reports,ageSeconds:2,checks:well().checks.map(c=>c.id==='site'?{...c,reading:'Answers in 0.'+(reports%90+10)+' s'}:c)})]});await page.clock.runFor(30000);await page.waitForFunction(r=>document.querySelector('.installation').textContent.includes(r.toLocaleString()+' reports'),reports);};
 const chart=card.locator('.installation-chart[data-metric=disk_used]');await chart.focus();await page.evaluate(()=>{scrollTo(0,500);window.kept=[...document.querySelectorAll('.installation,.installation-chart,#installations-range,tr[data-check=site],.installation-firing li')];});const before=await page.evaluate(()=>scrollY);await poll();
 assert.equal(await page.evaluate(()=>document.activeElement.dataset.metric),'disk_used','the chart keeps the focus');assert.equal(await page.evaluate(()=>scrollY),before,'the page does not move');assert.equal(await chart.locator('.installation-tip').isVisible(),true,'and its tip stays');assert.equal(await page.evaluate(()=>window.kept.every(n=>n.isConnected)),true,'every keyed element is the same element');
 await page.keyboard.press('ArrowLeft');assert.equal(await chart.locator('.installation-hair').getAttribute('visibility'),'visible');await chart.evaluate(n=>n.blur());
 const pick=page.locator('#installations-range');await pick.focus();await poll();assert.equal(await page.evaluate(()=>document.activeElement.id),'installations-range');await page.keyboard.press('ArrowDown');assert.equal(await pick.inputValue(),'7','the select still answers the keyboard');await pick.selectOption('1');
 const fire=card.locator('.installation-firing button');await fire.focus();await poll();assert.match(await page.evaluate(()=>document.activeElement.textContent),/DiskHigh/);await fire.evaluate(n=>n.blur());
 const box=await card.locator('.installation-chart[data-metric=site_seconds] svg').boundingBox();await page.mouse.move(box.x+box.width*.9,box.y+box.height*.5);await card.locator('.installation-chart[data-metric=site_seconds] .installation-tip').waitFor();await poll();assert.equal(await card.locator('.installation-chart[data-metric=site_seconds] .installation-tip').isVisible(),true,'the tooltip survives under the pointer');await page.mouse.move(5,5);
 const reading=card.locator('tr[data-check=site] td').nth(1),held=await reading.textContent();await reading.evaluate(n=>getSelection().selectAllChildren(n));await poll();assert.equal(await page.evaluate(()=>getSelection().toString()),held,'the selection survives, and its value waits');assert.equal(await reading.textContent(),held);
 await page.evaluate(()=>getSelection().removeAllRanges());await poll();assert.notEqual(await reading.textContent(),held,'then it catches up');
 const standing=card.locator('.installation-state');await standing.evaluate(n=>getSelection().selectAllChildren(n));set({installations:[late({reports:++reports})]});await page.clock.runFor(30000);await page.waitForFunction(()=>document.querySelector('.installation .installation-state').textContent==='Late');await page.evaluate(()=>getSelection().removeAllRanges());assert.match(await card.locator('.installation-warning').first().textContent(),/over 3 minutes old/,'a selection never holds back a standing or a warning');set({installations:[well({reports:++reports,ageSeconds:2})]});await page.clock.runFor(30000);await page.waitForFunction(r=>document.querySelector('.installation').textContent.includes(r.toLocaleString()+' reports'),reports);
 await card.getByText('Show these charts as a table',{exact:true}).click();await card.locator('details .installation-table tbody tr').first().waitFor();await poll();assert.equal(await card.locator('details').evaluate(n=>n.open),true,'the table stays open');assert.equal(await card.locator('details .installation-table').count(),1);
 await page.evaluate(()=>{location.hash='overview';});const row=page.locator('#overview-installations').getByRole('button');await row.focus();await page.evaluate(()=>{window.row=document.activeElement;});await poll();assert.equal(await page.evaluate(()=>document.activeElement===window.row&&window.row.isConnected),true,'an Overview row keeps it too');
},[well()]));
test('#35 the tile arrives with the first installation and leaves with the last, in place, and its screen-reader text says what it shows',async()=>page(async({page,base,set})=>{
 await page.clock.install();await page.goto(base+'#overview');const inventory=page.locator('.ops-kpi',{hasText:'Live inventory'}),tile=page.locator('.ops-kpi',{hasText:'Installations reporting'});await inventory.waitFor();const at=await inventory.evaluate(n=>[...n.parentElement.children].indexOf(n));
 set({installations:[well()]});await page.clock.runFor(30000);await tile.waitFor();assert.equal(await inventory.count(),0);assert.equal(await tile.evaluate(n=>[...n.parentElement.children].indexOf(n)),at,'in the same place');assert.match(await tile.getAttribute('aria-label'),/^Installations reporting: 1 of 1\. customer <b>staging<\/b> heard /);
 set({installations:[silent()]});await page.clock.runFor(30000);await page.waitForFunction(()=>[...document.querySelectorAll('.ops-kpi')].some(n=>n.classList.contains('bad')&&n.textContent.includes('Installations reporting')));assert.equal(await tile.getAttribute('aria-label'),'Installations reporting: 0 of 1. customer <b>staging</b> silent','a screen reader hears what the tile shows');assert.match(await tile.textContent(),/0 of 1/);
 set({installations:[]});await page.clock.runFor(30000);await inventory.waitFor();assert.equal(await tile.count(),0,'the last one gone, Live inventory is back');
},[]));
test('#35 cluster discovery keeps its own tile however many installations report',async()=>page(async({page,base,set})=>{
 await page.clock.install();await page.goto(base+'#overview');await page.locator('#overview-installations').getByRole('button').waitFor();const inventory=page.locator('.ops-kpi',{hasText:'Live inventory'});await inventory.waitFor();assert.equal(await page.locator('.ops-kpi',{hasText:'Installations reporting'}).count(),0);set({installations:[silent()]});await page.clock.runFor(30000);await page.locator('#overview-installations .installation-state',{hasText:'Silent'}).waitFor();assert.equal(await page.locator('.ops-kpi',{hasText:'Installations reporting'}).count(),0);assert.equal(await inventory.count(),1);
},[well()],{discovery:{enabled:true,intervalMinutes:5,lastResult:{state:'saved',observedAt:new Date().toISOString(),assets:3}}}));
test('#36 the Overview line names every failing check, keeps what it knows about stale facts, and marks the row with its health; a blind check is not healthy',async()=>{
 const checks=extra=>well().checks.map(c=>extra[c.id]?{...c,...extra[c.id]}:c);
 await page(async({page,base})=>{
  await page.goto(base+'#overview');const brief=page.locator('#overview-installations');await brief.getByRole('button').waitFor();const text=await brief.textContent();
  assert.match(text,/3 of 3 running; these facts are 15 min old/,'the staleness stays');assert.doesNotMatch(text,/kernel, postgres/);assert.match(text,/Problem: Nightly backup, None reported/);assert.match(text,/Problem: Its own monitoring, Cannot read site/);assert.match(text,/Warning: Containers, 3 of 3/);assert.match(await brief.locator('.installation-health').textContent(),/✕\s*Degraded/);
  const tile=page.locator('.ops-kpi',{hasText:'Installations reporting'});await tile.waitFor();assert.ok(!(await tile.getAttribute('class')).includes('good'),'green would contradict the row');
 },[well({health:'degraded',checks:checks({containers:{state:'warn',reading:'3 of 3 running: kernel, postgres, account-runtime; these facts are 15 min old'},backup:{state:'bad',reading:'None reported'},monitoring:{state:'bad',reading:'Cannot read site: those checks are blind'}})})]);
 await page(async({page,base})=>{
  await page.goto(base+'#overview');const brief=page.locator('#overview-installations');await brief.getByRole('button').waitFor();assert.match(await brief.locator('.installation-health').textContent(),/\?\s*Not all checks report/);assert.doesNotMatch(await brief.textContent(),/Healthy/);
  const tile=page.locator('.ops-kpi',{hasText:'Installations reporting'});await tile.waitFor();const cls=await tile.getAttribute('class');assert.ok(cls.includes('warn')&&!cls.includes('good'),cls);assert.match(await tile.textContent(),/not all checks report/);
 },[well({health:'unknown',checks:checks({site:{state:'unknown',reading:'Not reported'}})})]);
 await page(async({page,base})=>{await page.goto(base+'#overview');const brief=page.locator('#overview-installations');await brief.getByRole('button').waitFor();assert.match(await brief.locator('.installation-health').textContent(),/✓\s*Healthy/);},[well()]);
 const edge=(page,token)=>page.locator('.installation').evaluate((n,t)=>{const probe=document.createElement('i');probe.style.color='var('+t+')';document.body.append(probe);const wanted=getComputedStyle(probe).color;probe.remove();return getComputedStyle(n).borderLeftColor===wanted;},token);
 for(const [health,token] of [['healthy','--ops-good'],['unknown','--ops-warn'],['degraded','--ops-bad']])await page(async({page,base})=>{await page.goto(base+'#systems');await page.locator('.installation').waitFor();assert.equal(await edge(page,token),true,'a '+health+' reporting card is edged '+token);},[well({health})]);
});
test('#37 a lone report between two gaps is drawn as a dot where it happened',async()=>{
 const now=Date.now(),M=900000,point=(t,v)=>[t,v,v,v],at=now-12*M,view=well(),series={...view.history.series,disk_used:[point(now-20*M,50),point(now-19*M,51),point(at,55),point(now-4*M,58),point(now-3*M,59)]};
 await page(async({page,base})=>{await page.goto(base+'#systems');const c=page.locator('.installation-chart[data-metric=disk_used]');await c.waitFor();const dots=c.locator('.installation-dot');assert.equal(await dots.count(),1);assert.ok(Math.abs(Number(await dots.getAttribute('cx'))-(4+(86400000-12*M)/86400000*310))<1,'at its own time');assert.equal((await c.locator('.installation-line').getAttribute('d')).match(/M/g).length,2,'the two runs stay lines');assert.equal(await page.locator('.installation-chart[data-metric=site_up] .installation-dot').count(),0,'an unbroken line has none');},[{...view,history:{...view.history,series}}]);
});
test('#38 tick labels are whole and readable: never cut at 10 s or more, never shrunk, and a quiet kernel\'s rate is not zero',async()=>{
 const flat=(v,now=Date.now())=>Array.from({length:6},(_,i)=>[now-(6-i)*900000,v,v,v]);
 for(const [seconds,top] of [[10.02,'20 s'],[9.9,'10 s']])for(const width of [1440,390,320])await page(async({page,base})=>{
  await page.goto(base+'#systems');const c=page.locator('.installation-chart[data-metric=site_seconds]');await c.waitFor();assert.equal(await c.locator('.installation-tick.top').textContent(),top);
  const problems=await page.evaluate(()=>{const out=[];for(const fig of document.querySelectorAll('.installation-chart')){const f=fig.getBoundingClientRect(),labels=[...fig.querySelectorAll('.installation-tick,.installation-times span')];for(const n of labels){const r=n.getBoundingClientRect(),s=getComputedStyle(n);if(parseFloat(s.fontSize)<11)out.push(n.textContent+' is '+s.fontSize);if(r.left<f.left||r.right>f.right)out.push(n.textContent+' leaves its figure');if(n.scrollWidth>n.clientWidth+1&&s.display!=='inline')out.push(n.textContent+' is cut');if(n.matches('.installation-tick')&&r.right>fig.querySelector('svg').getBoundingClientRect().left)out.push(n.textContent+' sits on the plot');}const [a,b]=fig.querySelectorAll('.installation-times span');if(a.getBoundingClientRect().top===b.getBoundingClientRect().top&&a.getBoundingClientRect().right>b.getBoundingClientRect().left)out.push('the times overlap');}return out;});
  assert.deepEqual(problems,[],'at '+width+' wide');
 },[(()=>{const v=well();return {...v,history:{...v.history,series:{...v.history.series,site_seconds:flat(seconds)}}};})()],{viewport:{width,height:900}});
 await page(async({page,base})=>{await page.goto(base+'#systems');const c=page.locator('.installation-chart[data-metric=http_rate]');await c.waitFor();assert.equal(await c.locator('.installation-tick.top').textContent(),'0.05');assert.equal(await c.locator('.installation-tick.low').textContent(),'0');assert.equal(await c.locator('.installation-chart-value').textContent(),'0.033');await c.focus();assert.match(await c.locator('.installation-tip').textContent(),/0\.033 average/);},[(()=>{const v=well();return {...v,history:{...v.history,series:{...v.history.series,http_rate:flat(.033)}}};})()]);
});
test('#40 on a phone a finger on a chart scrolls the page and a sideways drag reads it; the tip stays inside its figure at every size; a check label breaks only between words',async()=>{
 await page(async({page,base,context})=>{
  await page.goto(base+'#systems');await page.locator('.installation').waitFor();const cdp=await context.newCDPSession(page);
  const plot=page.locator('.installation-chart[data-metric=site_up] svg');await plot.scrollIntoViewIfNeeded();await page.waitForTimeout(150);const b=await plot.boundingBox(),x=Math.round(b.x+b.width/2),y=Math.round(b.y+b.height/2),before=await page.evaluate(()=>Math.round(scrollY));
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});for(let i=1;i<=12;i++){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y-i*15}]});await page.waitForTimeout(16);}await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await page.waitForTimeout(400);
  assert.ok(await page.evaluate(()=>Math.round(scrollY))>before+50,'a swipe that starts on a chart moves the page');
  await plot.scrollIntoViewIfNeeded();await page.waitForTimeout(150);const c=await plot.boundingBox(),px=Math.round(c.x+c.width*.8),py=Math.round(c.y+c.height/2);await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:px,y:py}]});for(let i=1;i<=8;i++){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:px-i*8,y:py}]});await page.waitForTimeout(16);}assert.equal(await page.locator('.installation-chart[data-metric=site_up] .installation-tip').isVisible(),true,'a sideways drag reads the chart');await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await page.waitForTimeout(100);assert.equal(await page.locator('.installation-chart[data-metric=site_up] .installation-tip').isVisible(),false,'and lifting the finger ends it');
 },[well()],{viewport:{width:390,height:800},context:{hasTouch:true,isMobile:true}});
 const wide=(()=>{const v=well(),now=Date.now(),long=Array.from({length:20},(_,i)=>[now-(20-i)*900000,12.34,6.17,24.68]);return {...v,history:{...v.history,series:{...v.history.series,site_seconds:long,http_rate:long}}};})();
 for(const width of [320,360,390,1024,1280,1536])await page(async({page,base})=>{
  await page.goto(base+'#systems');await page.locator('.installation').waitFor();
  const faults=await page.evaluate(()=>{const out=[];for(const fig of document.querySelectorAll('.installation-chart')){const plot=fig.querySelector('svg').getBoundingClientRect(),tip=fig.querySelector('.installation-tip');for(let f=.02;f<1;f+=.07){fig.dispatchEvent(new PointerEvent('pointermove',{clientX:plot.left+plot.width*f,clientY:plot.top+5,bubbles:true}));const t=tip.getBoundingClientRect(),o=fig.getBoundingClientRect();if(t.left<o.left||t.right>o.right)out.push(fig.dataset.metric+' at '+f.toFixed(2)+': '+Math.round(t.left-o.left)+' to '+Math.round(t.right-o.right));if(document.documentElement.scrollWidth>innerWidth)out.push('sideways scroll at '+f.toFixed(2)+': '+document.documentElement.scrollWidth);}fig.dispatchEvent(new PointerEvent('pointerleave'));}return out;});
  assert.deepEqual(faults,[],'at '+width+' wide');
  if(width<400){const lines=await page.evaluate(()=>{const n=document.querySelector('tr[data-check=containers] td'),r=document.createRange();r.selectNodeContents(n);return [...r.getClientRects()].length;});assert.equal(lines,1,'Containers stays one word at '+width);const past=await page.evaluate(()=>{const card=document.querySelector('.installation'),c=card.getBoundingClientRect();return card.querySelector('.installation-checks').getBoundingClientRect().right-(c.right-parseFloat(getComputedStyle(card).paddingRight));});assert.ok(past<=1,'the checks stay inside the card at '+width+', '+past+' px past');await page.getByText('Show these charts as a table',{exact:true}).click();await page.locator('details .installation-table tbody tr').first().waitFor();assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'the open table fits at '+width);}
 },[wide],{viewport:{width,height:800}});
});
test('#41 the arrow keys speak through a live region of the card, and a change of standing is announced in one region that outlives every read',async()=>page(async({page,base,set})=>{
 await page.clock.install();await page.goto(base+'#systems');const card=page.locator('.installation');await card.waitFor();const live=card.locator('.installation-live'),standing=page.locator('#installations-standing');
 assert.equal(await live.count(),1,'one per card');assert.equal(await live.getAttribute('aria-live'),'polite');assert.equal(await live.evaluate(n=>Boolean(n.closest('[role=img]'))),false,'outside the figure, whose children assistive technology does not read');
 const chart=card.locator('.installation-chart[data-metric=site_seconds]');await chart.focus();await page.keyboard.press('ArrowLeft');assert.match(await live.textContent(),/^Site response time: \d\.\d\d s average, .* to .*\. Low 0\.30 s, high 1\.30 s\.$/);const first=await live.textContent();await page.keyboard.press('ArrowLeft');assert.notEqual(await live.textContent(),first,'each press reads its own point');await chart.evaluate(n=>n.blur());
 assert.equal(await standing.getAttribute('role'),'status');assert.equal(await standing.textContent(),'','nothing is said on the first read');await page.evaluate(()=>{window.region=document.getElementById('installations-standing');});
 set({installations:[silent()]});await page.clock.runFor(30000);await page.waitForFunction(()=>document.getElementById('installations-standing').textContent.includes('is now Silent'));assert.equal(await standing.textContent(),'customer <b>staging</b> is now Silent.');assert.equal(await page.evaluate(()=>window.region===document.getElementById('installations-standing')&&window.region.isConnected),true,'the same region');
 set({installations:[well({ageSeconds:2})]});await page.clock.runFor(30000);await page.waitForFunction(()=>document.getElementById('installations-standing').textContent.includes('is now Reporting'));
 set({installations:[well({ageSeconds:0})]});await page.clock.runFor(30000);await page.waitForTimeout(100);assert.equal(await standing.textContent(),'customer <b>staging</b> is now Reporting.','a read that changes nothing says nothing new');
},[well()]));
test('C0 an empty Systems says the records belong to the account that wired them, names that account when the kernel does, and no longer sends a person to reinstall',async()=>{
 const empty=page=>page.locator('.installations-empty');
 await page(async({page,base})=>{await page.goto(base+'#systems');await page.locator('#installations').getByText('No installation has reported under this account (Test Person) yet.',{exact:false}).waitFor();const text=await empty(page).textContent();assert.match(text,/An installation shows only under the account that wired it, so one wired under another account appears there\./);assert.doesNotMatch(text,/Nothing is wired|sign in with that account/,'a read with no rows does not say nothing is wired');assert.doesNotMatch(await page.locator('#installations').textContent(),/Install the monitoring layer|wire it to this Operations/);},[]);
 await page(async({page,base})=>{await page.goto(base+'#systems');await empty(page).waitFor();await page.waitForTimeout(150);assert.match(await empty(page).textContent(),/^No installation has reported under this account yet\. /,'no identity read, no name, the sentence stands');},[],{account:null});
 await page(async({page,base})=>{await page.goto(base+'#systems');await page.locator('#installations').getByText('No installation has reported under this account (alex@example.test) yet.',{exact:false}).waitFor();},[],{account:{authenticated:true,subject:'5f0c1e2a-subject',displayName:'5f0c1e2a-subject',email:'alex@example.test'}});
 await page(async({page,base})=>{await page.goto(base+'#systems');await empty(page).waitFor();await page.waitForTimeout(150);assert.doesNotMatch(await empty(page).textContent(),/5f0c1e2a/,'a subject is not a name');},[],{account:{authenticated:true,subject:'5f0c1e2a-subject',displayName:'5f0c1e2a-subject'}});
});
test('C7 each Recent events row on Overview names its source',async()=>page(async({page,base})=>{
 await page.goto(base+'#overview');const row=page.locator('#overview-attention .operator-catalogue-row',{hasText:'DiskHigh'});await row.waitFor();assert.match(await row.textContent(),/customer-staging · validated · /);
},[well()]));

/* The second review. */
const split=()=>[...document.querySelectorAll('.installation-checks tbody tr')].flatMap(tr=>{const td=tr.querySelector('td:last-child'),text=[...td.childNodes].find(n=>n.nodeType===3&&n.data.trim());if(!text)return [];const word=text.data.trim(),at=text.data.indexOf(word),r=document.createRange();r.setStart(text,at);r.setEnd(text,at+word.length);return new Set([...r.getClientRects()].map(c=>Math.round(c.top))).size>1?[tr.dataset.check+':'+word]:[];});
test('a page that has not read yet accuses nobody: on any screen showing monitoring it reads, elsewhere it stays quiet, and a computer that wakes reads first',async()=>{
 await page(async({page,base,requests})=>{await page.clock.install();await page.goto(base+'#main');const badge=page.locator('.installation .installation-state');await badge.waitFor();const before=reads(requests);await page.clock.runFor(660000);assert.equal(await badge.textContent(),'Reporting','Skip to content shows Systems under #main');assert.ok(reads(requests)>before,'and that screen keeps reading');},[well()]);
 await page(async({page,base,requests})=>{await page.clock.install();await page.goto(base+'#data');for(let i=0;i<200&&!reads(requests);i++)await page.waitForTimeout(10);await page.waitForTimeout(100);const before=reads(requests);await page.clock.runFor(660000);assert.equal(reads(requests),before,'no reads where nothing shows them');assert.equal(await page.locator('#installations-standing').textContent(),'','and a screen reader hears no false alarm');
  await page.evaluate(()=>{location.hash='#overview';});const badge=page.locator('#overview-installations .installation-state');await badge.waitFor();assert.equal(await badge.textContent(),'Reporting','the way back never shows red while its read is on the way');},[well()]);
 await page(async({page,base,requests})=>{await page.clock.install();await page.goto(base+'#overview');const tile=page.locator('.ops-kpi',{hasText:'Installations reporting'});await tile.waitFor();const before=reads(requests);await page.clock.fastForward(3600000);assert.ok((await tile.getAttribute('class')).includes('good'),'an hour asleep is not an hour of silence');assert.equal(await page.locator('#overview-installations .installation-state').textContent(),'Reporting');await page.clock.runFor(5000);for(let i=0;i<100&&reads(requests)<=before;i++)await page.waitForTimeout(10);assert.ok(reads(requests)>before,'it reads as soon as it wakes');},[well()]);
});
test('nothing is said about now unless it was read just now, and a line says what its number counts',async()=>{
 await page(async({page,base})=>{await page.goto(base+'#systems');const card=page.locator('.installation');await card.waitFor();const text=await card.textContent();assert.match(text,/Firing at its last report/);assert.match(text,/Nothing was firing at its last report\./);assert.doesNotMatch(text,/Nothing is firing/);await page.goto(base+'#overview');await page.locator('#overview-installations .installation-state').waitFor();assert.equal(await page.locator('#overview-installations .installation-health').isVisible(),false,'no Healthy mark on a row nobody has heard from for minutes');},[late({firing:[],health:'healthy'})]);
 await page(async({page,base,refuse})=>{await page.clock.install();await page.goto(base+'#systems');await page.locator('.installation').waitFor();assert.match(await page.locator('.installation').textContent(),/No alert from this server is open\./);refuse(500);await page.clock.runFor(30000);await page.locator('#installations .installation-warning').first().waitFor();const text=await page.locator('.installation').textContent();assert.match(text,/No alert from this server was open at the last read\./);assert.doesNotMatch(text,/is open\./);},[never()]);
 const since=new Date(Date.now()-3600000).toISOString();
 await page(async({page,base})=>{await page.goto(base+'#overview');const row=page.locator('#overview-installations');await row.locator('.installation-state').waitFor();assert.doesNotMatch(await row.textContent(),/firing/,'the alarm is what Silent since already says');},[silent({firing:[raised(since)]})]);
 await page(async({page,base})=>{await page.goto(base+'#overview');const row=page.locator('#overview-installations');await row.locator('.installation-state').waitFor();assert.match(await row.textContent(),/1 firing when last heard/);},[silent({firing:[raised(since),{fingerprint:'f1',alertType:'DiskFull',severity:'critical',summary:'Full',startsAt:since}]})]);
 await page(async({page,base})=>{await page.goto(base+'#systems');const card=page.locator('.installation');await card.waitFor();assert.deepEqual(await card.locator('.installation-chart .operator-note').allTextContents(),Array(6).fill('No report in this range.'),'a silence longer than the range is not "not reported yet"');},[silent({silentSince:new Date(Date.now()-3*86400000).toISOString(),ageSeconds:3*86400,reports:17,firing:[],history:{days:1,bucketMinutes:15,since:Date.now()-86400000,now:Date.now(),series:{}}})]);
 await page(async({page,base})=>{await page.goto(base+'#systems');await page.locator('.installation').waitFor();assert.deepEqual(await page.locator('.installation-chart .operator-note').allTextContents(),Array(6).fill('Not reported yet.'));},[never()]);
 await page(async({page,base})=>{await page.goto(base+'#systems');await page.locator('.installation').waitFor();const lead=await page.locator('.installations-title .operator-note').textContent();assert.match(lead,/so no new alarm is raised before/);assert.doesNotMatch(lead,/no installation is called silent/,'beside a Silent card that sentence is false');},[silent()],{watch:{lastTickAt:new Date().toISOString(),ageSeconds:1,overdue:false,graceUntil:new Date(Date.now()+600000).toISOString()}});
});
test('a refusal stays in view, a poll that takes the buttons away does not move the page, and a selection into the open table survives',async()=>{
 for(const viewport of [{width:1440,height:700},{width:390,height:800}])await page(async({page,base,refusePost})=>{await page.goto(base+'#systems');const card=page.locator('.installation');await card.waitFor();refusePost(403);await card.getByRole('button',{name:'Stop watching this installation'}).scrollIntoViewIfNeeded();await pressStop(page,card);const said=card.locator('.installation-stop [role=alert]');await said.waitFor();await page.waitForTimeout(100);const box=await said.boundingBox(),height=await page.evaluate(()=>innerHeight);assert.ok(box.y>=0&&box.y+box.height<=height,'in view: '+JSON.stringify(box)+' of '+height);assert.ok(await said.evaluate(n=>n===document.activeElement),'and the focus is on it');},[silent()],{viewport});
 for(const viewport of [{width:1440,height:700},{width:390,height:800}])await page(async({page,base,set})=>{await page.goto(base+'#systems');const card=page.locator('.installation');await card.waitFor();const stop=card.getByRole('button',{name:'Stop watching this installation'});await stop.scrollIntoViewIfNeeded();await page.evaluate(()=>document.body.insertAdjacentHTML('beforeend','<div style="height:4000px"></div>'));await stop.click();await page.waitForTimeout(50);/* The premise is a person looking at both buttons, as after a pointer press: the press's own scrolling (Playwright centres, re-aligns on a retry, and the page brings the second button into view) once left the page below the first button, where the second button's arrival aligned it to the top edge and the poll then moved the page by 182 (gate, 2026-11-11 and 2026-11-12). */await card.locator('.installation-stop').evaluate(n=>n.scrollIntoView({block:'center'}));await page.waitForTimeout(50);const y=await page.evaluate(()=>scrollY);assert.ok(y>0,'scrolled down to the stop');set({installations:[well({ageSeconds:2})]});await readNow(page);await page.waitForFunction(()=>document.querySelector('.installation .installation-state').textContent==='Reporting');await page.waitForTimeout(50);const after=await page.evaluate(()=>scrollY),moved=Math.abs(after-y);assert.ok(moved<150,'the row reporting again leaves the page about where it is, only as much as the warning above it took up: moved '+moved+' (from '+y+' to '+after+' at '+viewport.width+'x'+viewport.height+')');},[silent()],{viewport});
 await page(async({page,base,set})=>{await page.goto(base+'#systems');const card=page.locator('.installation');await card.waitFor();await card.getByText('Show these charts as a table',{exact:true}).click();await card.locator('details .installation-table tbody tr').first().waitFor();const held=await page.evaluate(()=>{const from=document.querySelector('.installation-chart-title').firstChild,to=document.querySelector('.installation details tbody td').firstChild,s=getSelection();s.setBaseAndExtent(from,0,to,3);return s.toString().length;});assert.ok(held>10);set({installations:[well({ageSeconds:2,reports:1205})]});await readNow(page);await page.waitForFunction(()=>document.querySelector('.installation').textContent.includes('1,205 reports'));assert.equal(await page.evaluate(()=>getSelection().toString().length),held,'a selection from a caption into the table keeps its table');},[well()]);
});
test('in a short frame a second press where the first one was does nothing, and the button itself still works',async()=>{
 for(const viewport of [{width:320,height:280},{width:390,height:360},{width:412,height:320},{width:1440,height:700}])await page(async({page,base,requests})=>{
  await page.goto(base+'#systems');const card=page.locator('.installation');await card.waitFor();const stop=card.getByRole('button',{name:'Stop watching this installation'});await stop.scrollIntoViewIfNeeded();const box=await stop.boundingBox(),x=box.x+box.width/2,y=box.y+box.height/2;await page.mouse.click(x,y);const sure=card.getByRole('button',{name:sureName});await sure.waitFor();await page.waitForTimeout(600);
  await page.mouse.click(x,y);await page.waitForTimeout(100);assert.equal(posted(requests),false,'a slow tap-tap at '+viewport.width+'x'+viewport.height+' deletes nothing');
  if(await sure.isVisible()){const held=await sure.boundingBox();if(Math.hypot(held.x+held.width/2-x,held.y+held.height/2-y)>=24){await sure.click();await page.waitForFunction(()=>!document.querySelector('.installation'));assert.equal(posted(requests),true,'a press on the button itself still stops');}}
 },[silent()],{viewport});
 await page(async({page,base,requests})=>{await page.goto(base+'#systems');const card=page.locator('.installation');await card.waitFor();await card.getByRole('button',{name:'Stop watching this installation'}).focus();await page.keyboard.press('Enter');const sure=card.getByRole('button',{name:sureName});await sure.waitFor();await page.waitForTimeout(450);await page.keyboard.press('Enter');await page.waitForFunction(()=>!document.querySelector('.installation'));assert.equal(posted(requests),true,'the keyboard has no spot to be near');},[silent()]);
});
test('on a phone a state word stays whole and a long unbroken name wraps inside the card',async()=>{
 const bad=name=>installationView({name,checks:['site','kernel','postgres','containers','disk','backup','offsite','updates'].map(id=>({id,label:id,state:id==='disk'?'warn':'bad',reading:'Reading for this check, long enough to fill its column on a small phone'}))});
 for(const width of [320,360,390,412])await page(async({page,base})=>{await page.goto(base+'#systems');await page.locator('.installation').waitFor();await page.waitForTimeout(60);assert.deepEqual(await page.evaluate(split),[],'at '+width);},[bad('customer-staging')],{viewport:{width,height:800}});
 const long='example-customer_production_droplet_nyc3_primary_01_replica_a';
 for(const width of [320,360])await page(async({page,base})=>{await page.goto(base+'#systems');const card=page.locator('.installation');await card.waitFor();await card.getByRole('button',{name:'Stop watching this installation'}).click();const sure=card.getByRole('button',{name:sureName});await sure.waitFor();const box=await sure.boundingBox();assert.ok(box.x>=0&&box.x+box.width<=width,'the button is on screen at '+width+': '+JSON.stringify(box));assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'and the page does not scroll sideways');},[silent({name:long})],{viewport:{width,height:800}});
});
test('a filter that hides the host keeps the tree\'s label: it comes from the whole inventory, over the real model and tree',async()=>{
 const {installationScan}=require('../routes/installations.js'),make=loadExperience().sourceDefinition,customer=make({name:'customer-staging',environment:'customer',source:'urn:operations:source:customer'}),{saveScan,readGraph}=require('../routes/topology-store.js'),f=await fixture(),pool=f.caller('alice');let graph;
 try{await saveScan(pool,'alice',customer,installationScan(customer,{scope:'customer-droplet',resourceId:'droplet-1',readings:{host:'droplet-1',url:'https://customer.test',containers:{kernel:1,postgres:1}}},'healthy',new Date().toISOString()));graph=await readGraph(pool,'alice',new Date().toISOString());}finally{await f.close();}
 await page(async({page,base})=>{await page.goto(base+'#systems');await page.locator('.resource-tree-item').first().waitFor();assert.ok((await page.locator('.resource-tree').textContent()).includes('customer-droplet · monitored installation'));await page.locator('#systems-search').fill('postgres');await page.locator('#systems-search').dispatchEvent('input');await page.waitForFunction(()=>!document.querySelector('.resource-tree')?.textContent.includes('droplet-1 ')||true);await page.waitForTimeout(200);const tree=await page.locator('.resource-tree').textContent();assert.ok(tree.includes('customer-droplet · monitored installation'),tree.slice(0,200));assert.doesNotMatch(tree,/customer-droplet · import/);},[],{graph});
});

/* The third review. */
const firstStop=scope=>scope.getByRole('button',{name:'Stop watching this installation'});
const hold=async page=>{const held=[];await page.route('**/telemetry*',route=>{held.push(route);});return held;};
const until=async(page,done)=>{for(let i=0;i<200&&!done();i++)await page.waitForTimeout(10);assert.ok(done(),'it never came');};
const edge=(page,token)=>page.locator('.installation').evaluate((n,t)=>{const probe=document.createElement('i');probe.style.color='var('+t+')';document.body.append(probe);const wanted=getComputedStyle(probe).color;probe.remove();return getComputedStyle(n).borderLeftColor===wanted;},token);
const restarting=()=>({fingerprint:'c1',alertType:'ContainerRestarting',severity:'critical',service:'kernel',summary:'A container restarts repeatedly',startsAt:new Date(Date.now()-600000).toISOString(),deliveryId:'event-a'});
test('one failed read after an hour asleep says nothing about a server: the badge, the tile and the announcer stay, and Stop is not offered',async()=>page(async({page,base,refuse})=>{
 await page.clock.install();await page.goto(base+'#overview');const tile=page.locator('.ops-kpi',{hasText:'Installations reporting'}),badge=page.locator('#overview-installations .installation-state'),standing=page.locator('#installations-standing');await tile.waitFor();
 refuse(500);await page.clock.fastForward(3600000);await page.locator('#overview-installations .installation-warning').waitFor();
 assert.equal(await badge.textContent(),'Reporting');assert.equal(await standing.textContent(),'','and a screen reader hears no false alarm');const cls=await tile.getAttribute('class');assert.ok(cls.includes('warn')&&!cls.includes('bad'),cls);assert.doesNotMatch(await tile.textContent(),/silent/);
 await page.evaluate(()=>{location.hash='systems';});const card=page.locator('.installation');await card.waitFor();assert.equal(await firstStop(card).count(),0);
 refuse(200);await page.clock.runFor(30000);await page.waitForFunction(()=>!document.querySelector('#installations .installation-warning'));assert.equal(await card.locator('.installation-state').textContent(),'Reporting');assert.equal(await standing.textContent(),'');
},[well()]));
test('a read still out over a sleep moves nothing and says nothing until it answers or its deadline passes',async()=>page(async({page,base})=>{
 await page.clock.install();await page.goto(base+'#systems');const card=page.locator('.installation'),badge=card.locator('.installation-state'),standing=page.locator('#installations-standing');await card.waitFor();
 const held=await hold(page);await readNow(page);await until(page,()=>held.length>0);
 const woke=await page.evaluate(()=>Date.now()+3600000);await page.clock.setSystemTime(woke);await page.clock.runFor(5000);
 assert.equal(await badge.textContent(),'Reporting','no read has failed and none has answered');assert.equal(await standing.textContent(),'');assert.equal(await page.locator('#installations .installation-warning').count(),0);assert.equal(await firstStop(card).count(),0);
 await held[0].continue();await page.waitForFunction(()=>/^Heard \d+ s ago$/.test(document.querySelector('.installation-heard').textContent));assert.equal(await badge.textContent(),'Reporting');
},[well()]));
test('a read that sleeps through its own deadline counts for no more than that deadline',async()=>page(async({page,base})=>{
 await page.clock.install();await page.goto(base+'#systems');const card=page.locator('.installation');await card.waitFor();
 const held=await hold(page);await readNow(page);await until(page,()=>held.length>0);await page.clock.fastForward(3600000);await page.locator('#installations .installation-warning').first().waitFor();
 assert.equal(await card.locator('.installation-state').textContent(),'Reporting');assert.equal(await page.locator('#installations-standing').textContent(),'');
},[well()]));
test('a failing read and then a screen without monitoring, or a hidden tab, moves nothing: the time counts only while reads are being made',async()=>{
 await page(async({page,base,refuse,requests})=>{
  await page.clock.install();await page.goto(base+'#systems');const standing=page.locator('#installations-standing');await page.locator('.installation').waitFor();
  refuse(500);await readNow(page);await page.locator('#installations .installation-warning').first().waitFor();await page.evaluate(()=>{location.hash='data';});await page.waitForTimeout(50);
  const before=reads(requests);await page.clock.runFor(720000);assert.equal(reads(requests),before,'no reads where nothing shows them');assert.equal(await standing.textContent(),'','twelve minutes elsewhere say nothing');
  const held=await hold(page);await page.evaluate(()=>{location.hash='overview';});const badge=page.locator('#overview-installations .installation-state');await badge.waitFor();await until(page,()=>held.length>0);assert.equal(await badge.textContent(),'Reporting','the way back never shows red while its read is on the way');assert.equal(await standing.textContent(),'');
  const tile=page.locator('.ops-kpi',{hasText:'Installations reporting'});if(await tile.count())assert.ok(!(await tile.getAttribute('class')).includes('bad'));
 },[well()]);
 await page(async({page,base,refuse})=>{
  await page.clock.install();await page.goto(base+'#systems');const badge=page.locator('.installation .installation-state');await badge.waitFor();
  refuse(500);await readNow(page);await page.locator('#installations .installation-warning').first().waitFor();await page.evaluate(()=>{Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>'hidden'});});await page.clock.runFor(720000);
  await page.evaluate(()=>{Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>'visible'});});await page.clock.runFor(5000);assert.equal(await badge.textContent(),'Reporting','a hidden tab adds nothing');assert.equal(await page.locator('#installations-standing').textContent(),'');
 },[well()]);
});
test('reads that keep failing still move the standing, by the time they spent failing, and a good read brings it back',async()=>page(async({page,base,refuse})=>{
 await page.clock.install();await page.goto(base+'#systems');const badge=page.locator('.installation .installation-state');await badge.waitFor();
 refuse(500);await readNow(page);await page.locator('#installations .installation-warning').first().waitFor();await page.clock.runFor(140000);assert.equal(await badge.textContent(),'Reporting','32 s old and 140 s of failures');await page.clock.runFor(15000);await page.waitForFunction(()=>document.querySelector('.installation .installation-state').textContent==='Late');
 await page.clock.runFor(425000);await page.waitForFunction(()=>document.querySelector('.installation .installation-state').textContent==='Silent');assert.equal(await page.locator('#installations-standing').textContent(),'customer <b>staging</b> reads as Silent as far as this page can tell; reads are failing.','a person who cannot see the warning hears that it is the reads');
 refuse(200);await page.clock.runFor(30000);await page.waitForFunction(()=>document.querySelector('.installation .installation-state').textContent==='Reporting');
},[well()]));
test('a kernel that answers slower than the poll keeps its answers: every late 200 is taken and nobody turns Late or Silent',async()=>page(async({page,base,set})=>{
 await page.clock.install();await page.goto(base+'#systems');const card=page.locator('.installation'),badge=card.locator('.installation-state');await card.waitFor();
 const held=await hold(page);await readNow(page);await until(page,()=>held.length===1);
 for(let i=1;i<=26;i++){const reports=2000+i;set({installations:[well({reports})]});await page.clock.runFor(30000);await until(page,()=>held.length>=2);await held.shift().continue();await page.waitForFunction(r=>document.querySelector('.installation').textContent.includes(r.toLocaleString()+' reports'),reports);assert.equal(await badge.textContent(),'Reporting','after '+i*30+' s');}
 assert.equal(await page.locator('#installations-standing').textContent(),'');
},[well()]));
test('an answer older than the one on screen is dropped',async()=>page(async({page,base})=>{
 await page.goto(base+'#systems');const card=page.locator('.installation');await card.waitFor();const held=await hold(page),answer=reports=>({json:{streams:[],limits:{},installations:[well({reports})],watch:{lastTickAt:new Date().toISOString(),ageSeconds:1,overdue:false,graceUntil:null}}});
 await page.clock.install();await readNow(page);await until(page,()=>held.length===1);await page.clock.runFor(21000);await readNow(page);await until(page,()=>held.length===2);await held[1].fulfill(answer(2000));await page.waitForFunction(()=>document.querySelector('.installation').textContent.includes('2,000 reports'));
 await held[0].fulfill(answer(1500)).catch(()=>{});await page.waitForTimeout(100);assert.match(await card.textContent(),/2,000 reports/);
},[well()]));
test('a read nobody can answer any more is given up, and a poll leaves a read inside its deadline to finish',async()=>page(async({page,base,requests})=>{
 await page.clock.install();await page.goto(base+'#systems');await page.locator('.installation').waitFor();const failed=[];page.on('requestfailed',r=>{if(r.url().includes('/telemetry'))failed.push(r.url());});
 await page.clock.runFor(25000);await page.waitForTimeout(50);const held=await hold(page);await readNow(page);await until(page,()=>held.length===1);await page.clock.runFor(10000);await page.waitForTimeout(50);assert.equal(held.length,1,'the poll came 5 s into the read and left it to finish');assert.equal(failed.length,0);
 await page.clock.runFor(56000);await until(page,()=>failed.length>0);assert.ok(held.length>=2,'past its deadline the poll reads again');assert.ok(reads(requests)<8,'and no pile: '+reads(requests));
},[well()]));
test('while reads fail the page keeps its 30-second poll, and still recovers',async()=>page(async({page,base,refuse,requests})=>{
 await page.clock.install();await page.goto(base+'#systems');await page.locator('.installation').waitFor();await page.waitForTimeout(50);const before=reads(requests);refuse(500);
 for(let s=5;s<=300;s+=5){await page.clock.fastForward(5000);await page.waitForTimeout(15);}assert.ok(reads(requests)-before<=11,'five minutes of failures, '+(reads(requests)-before)+' reads');
 refuse(200);await page.clock.fastForward(30000);await page.waitForFunction(()=>!document.querySelector('#installations .installation-warning'));
},[well()]));
test('Stop watching follows the server: failed reads never offer it on a healthy server, a late row does not offer it, and a refusal because it was heard again says so',async()=>{
 await page(async({page,base,refuse})=>{
  await page.clock.install();await page.goto(base+'#systems');const card=page.locator('.installation');await card.waitFor();refuse(500);await readNow(page);await page.locator('#installations .installation-warning').first().waitFor();await page.clock.runFor(660000);await page.waitForFunction(()=>document.querySelector('.installation .installation-state').textContent==='Silent');
  assert.equal(await firstStop(card).count(),0,'eleven minutes of failed reads say nothing the server did not say');
 },[well()]);
 await page(async({page,base})=>{await page.goto(base+'#systems');const card=page.locator('.installation');await card.waitFor();assert.equal(await firstStop(card).count(),0,'a late row is one the server may still hear from');},[late()]);
 await page(async({page,base,refuse})=>{await page.clock.install();await page.goto(base+'#systems');const card=page.locator('.installation');await card.waitFor();refuse(500);await readNow(page);await page.locator('#installations .installation-warning').first().waitFor();assert.equal(await firstStop(card).count(),1,'the server itself said silent, and a failed read does not take that back');},[silent()]);
 await page(async({page,base,refusePost,set})=>{
  await page.goto(base+'#systems');const card=page.locator('.installation');await card.waitFor();refusePost(409);await pressStop(page,card);const said=card.locator('.installation-stop [role=alert]');await said.waitFor();assert.match(await said.textContent(),/heard from this installation again, so it stays watched/);assert.equal(await card.count(),1,'nothing was deleted');
  set({installations:[well({ageSeconds:2})]});await readNow(page);await page.waitForFunction(()=>document.querySelector('.installation .installation-state').textContent==='Reporting');assert.equal(await firstStop(card).count(),0);
 },[silent()]);
});
test('under a failed read nothing says now: the heading, Overview\'s count, the health mark and the edge; a late row counts what fired at its last report',async()=>{
 await page(async({page,base,refuse})=>{
  await page.goto(base+'#systems');const card=page.locator('.installation');await card.waitFor();assert.equal(await card.locator('h4').first().textContent(),'Firing now');assert.equal(await edge(page,'--ops-good'),true);
  refuse(500);await readNow(page);await page.locator('#installations .installation-warning').first().waitFor();assert.equal(await card.locator('h4').first().textContent(),'Firing at the last read');assert.equal(await edge(page,'--ops-warn'),true,'a read that failed does not stay edged green');
  await page.evaluate(()=>{location.hash='overview';});const brief=page.locator('#overview-installations');await brief.locator('.installation-state').waitFor();await page.waitForFunction(()=>document.querySelector('#overview-installations .installation-warning'));assert.match(await brief.textContent(),/1 firing at the last read/);assert.equal(await brief.locator('.installation-health').isVisible(),false,'no Healthy under a failed read');
 },[well()]);
 await page(async({page,base,refuse})=>{await page.goto(base+'#systems');const card=page.locator('.installation');await card.waitFor();refuse(500);await readNow(page);await page.locator('#installations .installation-warning').first().waitFor();assert.equal(await card.locator('h4').first().textContent(),'Firing at the last read');assert.match(await card.textContent(),/Nothing was firing at the last read\./);},[well({firing:[]})]);
 await page(async({page,base,refuse})=>{await page.goto(base+'#systems');const card=page.locator('.installation');await card.waitFor();refuse(500);await readNow(page);await page.locator('#installations .installation-warning').first().waitFor();assert.equal(await card.locator('h4').first().textContent(),'Firing at the last read');assert.match(await card.textContent(),/No alert from this server was open at the last read\./);},[never()]);
 await page(async({page,base})=>{await page.goto(base+'#overview');const brief=page.locator('#overview-installations');await brief.locator('.installation-state').waitFor();assert.match(await brief.textContent(),/1 firing at its last report/);assert.equal(await brief.locator('.installation-health').isVisible(),false);},[late()]);
});
test('during the watch\'s grace a Late card names the time of the alarm instead of promising ten minutes',async()=>{
 const watch=graceUntil=>({lastTickAt:new Date().toISOString(),ageSeconds:5,overdue:false,graceUntil}),far=new Date(Date.now()+900000).toISOString();
 await page(async({page,base})=>{await page.goto(base+'#systems');const warn=page.locator('.installation .installation-warning').first();await warn.waitFor();const text=await warn.textContent(),at=await page.evaluate(v=>new Date(v).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'}),far);assert.ok(text.includes('Operations raises InstallationSilent after '+at+", when the watch's grace ends."),text);assert.doesNotMatch(text,/at 10 minutes/);},[late()],{watch:watch(far)});
 await page(async({page,base})=>{await page.goto(base+'#systems');const warn=page.locator('.installation .installation-warning').first();await warn.waitFor();assert.match(await warn.textContent(),/InstallationSilent at 10 minutes/,'a grace over before the row reaches its limit changes nothing');},[late()],{watch:watch(new Date(Date.now()+60000).toISOString())});
});
test('a critical alert firing is not healthy: the tile, the card\'s edge and the mark say so, and Overview names it; a warning changes none of them',async()=>{
 await page(async({page,base})=>{
  await page.goto(base+'#overview');const brief=page.locator('#overview-installations'),tile=page.locator('.ops-kpi',{hasText:'Installations reporting'});await brief.getByRole('button').waitFor();await tile.waitFor();const cls=await tile.getAttribute('class');assert.ok(cls.includes('bad')&&!cls.includes('good'),cls);const detail=await tile.locator('.ops-kpi-detail').textContent();assert.equal(detail,'customer <b>staging</b>: ContainerRestarting (kernel) firing');assert.match(await tile.getAttribute('aria-label'),/ContainerRestarting \(kernel\) firing/);
  assert.match(await brief.locator('.installation-health').textContent(),/✕\s*Critical alert firing/);const text=await brief.textContent();assert.doesNotMatch(text,/Healthy/);assert.match(text,/2 firing, critical: ContainerRestarting \(kernel\)/);
  await page.evaluate(()=>{location.hash='systems';});await page.locator('.installation').waitFor();assert.equal(await edge(page,'--ops-bad'),true);
 },[well({firing:[restarting(),well().firing[0]]})]);
 await page(async({page,base})=>{await page.goto(base+'#overview');const brief=page.locator('#overview-installations'),tile=page.locator('.ops-kpi',{hasText:'Installations reporting'});await brief.getByRole('button').waitFor();await tile.waitFor();assert.ok((await tile.getAttribute('class')).includes('good'));assert.match(await brief.locator('.installation-health').textContent(),/✓\s*Healthy/);assert.doesNotMatch(await brief.textContent(),/critical:/);},[well()]);
 const since=new Date(Date.now()-3600000).toISOString();
 await page(async({page,base})=>{await page.goto(base+'#overview');const tile=page.locator('.ops-kpi',{hasText:'Installations reporting'});await tile.waitFor();assert.doesNotMatch(await tile.textContent(),/InstallationSilent/,'the Silent state already says it');assert.doesNotMatch(await page.locator('#overview-installations').textContent(),/critical:/);},[silent({firing:[raised(since)]})]);
});
test('C0 on Overview too: an account with nothing wired is told whose records these are, and a failed first read keeps its own words',async()=>{
 await page(async({page,base})=>{await page.goto(base+'#overview');const brief=page.locator('#overview-installations'),said=brief.getByText('No installation has reported under this account (Test Person) yet.',{exact:false});await said.waitFor();assert.match(await said.textContent(),/shows only under the account that wired it/);assert.equal(await brief.isVisible(),true);await page.locator('.ops-kpi',{hasText:'Live inventory'}).waitFor();},[]);
 await page(async({page,base,refuse})=>{refuse(500);await page.goto(base+'#overview');const brief=page.locator('#overview-installations');await brief.locator('.installation-warning').waitFor();assert.equal(await brief.getByText('No installation has reported',{exact:false}).count(),0,'a read that failed knows nothing about what is wired');},[]);
 await page(async({page,base,set})=>{await page.goto(base+'#overview');const brief=page.locator('#overview-installations');await brief.getByText('No installation has reported',{exact:false}).waitFor();set({installations:[well()]});await readNow(page);await brief.getByRole('button').waitFor();assert.equal(await brief.getByText('No installation has reported',{exact:false}).count(),0,'and it goes when a server is wired');},[]);
 await page(async({page,base,refuse})=>{await page.clock.install();await page.goto(base+'#overview');const brief=page.locator('#overview-installations');await brief.getByText('No installation has reported',{exact:false}).waitFor();refuse(403);await page.clock.runFor(30000);await page.waitForFunction(()=>document.querySelector('#overview-installations').hidden);assert.equal(await brief.textContent(),'','nothing stays after access is withdrawn');},[]);
});
test('a long unbroken name wraps inside the Overview tile and never scrolls the page sideways',async()=>{
 for(const [length,width] of [[28,390],[43,390],[36,926],[60,320],[80,412],[80,926]])await page(async({page,framed})=>{
  const frame=await framed('#overview'),tile=frame.locator('.ops-kpi',{hasText:'Installations reporting'});await tile.waitFor();await frame.locator('#overview-installations').getByRole('button').waitFor();
  const facts=await tile.evaluate(n=>{const d=n.querySelector('.ops-kpi-detail').getBoundingClientRect(),t=n.getBoundingClientRect();return {tile:n.clientWidth,content:n.scrollWidth,detail:d.right,right:t.right,page:document.documentElement.scrollWidth,room:document.documentElement.clientWidth};});
  assert.ok(facts.content<=facts.tile&&facts.detail<=facts.right,length+' characters at '+width+': '+JSON.stringify(facts));assert.ok(facts.page<=facts.room,length+' characters at '+width+' scrolls sideways: '+JSON.stringify(facts));
 },[late({name:'g'.repeat(length)})],{viewport:{width,height:800}});
});
test('#33 a refusal that empties the page brings its reason into view, down to a phone held sideways',async()=>{
 for(const viewport of [{width:746,height:235},{width:412,height:836},{width:1342,height:745}])await page(async({page,framed,refusePost})=>{
  const frame=await framed('#systems'),card=frame.locator('.installation');await card.waitFor();refusePost(401);await firstStop(card).scrollIntoViewIfNeeded();await firstStop(card).click();const sure=card.getByRole('button',{name:sureName});await sure.waitFor();await page.waitForTimeout(450);await sure.focus();await page.keyboard.press('Enter');await card.waitFor({state:'detached'});
  const said=await frame.locator('#status').evaluate(n=>{const r=n.getBoundingClientRect();return {text:n.textContent,top:r.top,bottom:r.bottom,height:innerHeight};});assert.equal(said.text,'Sign in through Open Swarm to continue.');assert.ok(said.top>=-1&&said.bottom<=said.height+1,'in view at '+viewport.width+'x'+viewport.height+': '+JSON.stringify(said));
 },[silent()],{viewport});
});
test('ten seconds after arming, a person who scrolled away stays where they are, with the focus back on the first button',async()=>{
 for(const viewport of [{width:1342,height:745},{width:412,height:836},{width:320,height:489}])await page(async({page,base})=>{
  await page.clock.install();await page.goto(base+'#systems');const card=page.locator('.installation');await card.waitFor();const stop=firstStop(card);await stop.click();const sure=card.getByRole('button',{name:sureName});await sure.waitFor();await page.evaluate(()=>scrollTo(0,0));await page.clock.runFor(10500);await stop.waitFor();
  assert.equal(await page.evaluate(()=>Math.round(scrollY)),0,'the page stays at '+viewport.width+'x'+viewport.height);assert.equal(await stop.evaluate(n=>n===document.activeElement),true);
 },[silent()],{viewport});
});
test('the chart\'s tip is out of the glass finish and opaque in both themes, so the axis text behind it cannot collide with its own',async()=>{
 for(const tokens of [':root{--bg-primary:#181a20;--bg-card:rgba(24,26,32,.92)}',':root{--bg-primary:#f4f4f6;--bg-card:rgba(255,255,255,.92)}'])await page(async({page,base})=>{
  await page.goto(base+'#systems');const chart=page.locator('.installation-chart[data-metric=site_up]');await chart.waitFor();await page.addStyleTag({content:tokens});await chart.focus();const tip=chart.locator('.installation-tip');await tip.waitFor();const facts=await tip.evaluate(n=>({out:n.hasAttribute('data-no-glass'),background:getComputedStyle(n).backgroundColor}));
  assert.equal(facts.out,true,'the kernel\'s glass layer skips an element that says so');assert.match(facts.background,/^rgb\(\d+, \d+, \d+\)$/,'opaque, under '+tokens);
 },[well()]);
});
test('on a small phone a press on the second button where the first one landed says why it did nothing, and a press away from that spot counts',async()=>{
 const sizes=[[{width:320,height:489},false],[{width:280,height:574},false],[{width:320,height:280},false],[{width:320,height:489},true]];
 for(const [viewport,touch] of sizes)await page(async({page,framed,requests})=>{
  const press=(x,y)=>touch?page.touchscreen.tap(x,y):page.mouse.click(x,y),frame=await framed('#systems'),card=frame.locator('.installation');await card.waitFor();await page.waitForTimeout(100);const stop=firstStop(card);await stop.evaluate(n=>{const r=n.getBoundingClientRect();window.scrollBy(0,r.bottom-innerHeight+6);});await page.waitForTimeout(150);
  const a=await stop.boundingBox(),x=a.x+a.width/2,y=a.y+a.height/2;await press(x,y);const go=card.getByRole('button',{name:sureName});await go.waitFor();await page.waitForTimeout(600);
  const g=await go.boundingBox(),spot=Math.hypot(g.x+g.width/2-x,g.y+g.height/2-y),where=viewport.width+'x'+viewport.height+(touch?' by touch':'');assert.ok(spot<24,'this frame puts its middle inside the spot at '+where+': '+spot);
  await press(g.x+g.width/2,g.y+g.height/2);await page.waitForTimeout(150);assert.equal(posted(requests),false,'nothing is deleted at '+where);
  const warning=card.locator('.installation-stop-sure .operator-note');assert.match(await warning.textContent(),/That press landed where your first one did, so it did nothing/,'and it says why at '+where);const seen=await warning.evaluate(n=>{const r=n.getBoundingClientRect();return r.top>=-1&&r.bottom<=innerHeight+1&&document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)===n;});assert.equal(seen,true,'where it can be read at '+where);const room=await go.evaluate(n=>{const r=n.getBoundingClientRect();return r.bottom<=innerHeight+1;});assert.equal(room,true,'with the button below it in view at '+where);
  await press(x,y);await page.waitForTimeout(150);assert.equal(posted(requests),false,'the spot again is still not a decision at '+where);
  const h=await go.boundingBox(),moved=Math.hypot(h.x+h.width/2-x,h.y+h.height/2-y);assert.ok(moved>=24,'the button came away from the spot at '+where+': '+moved);await press(h.x+h.width/2,h.y+h.height/2);await card.waitFor({state:'detached'});assert.equal(posted(requests),true,'and its middle now stops it at '+where);
 },[silent()],{viewport,context:{hasTouch:touch}});
 await page(async({page,base})=>{await page.goto(base+'#systems');const card=page.locator('.installation');await card.waitFor();await firstStop(card).click();const note=card.locator('.installation-stop-sure .operator-note');await note.waitFor();assert.match(await note.textContent(),/This choice goes away in 10 seconds/,'an ordinary press sees the ordinary words');},[silent()]);
});

/* What a fourth review proved. */
const pressStopClocked=async(page,card)=>{await card.getByRole('button',{name:'Stop watching this installation'}).click();const sure=card.getByRole('button',{name:sureName});await sure.waitFor();await page.clock.runFor(450);await sure.focus();await page.keyboard.press('Enter');};
const clearing=()=>({fingerprint:'c2',alertType:'SiteDown',severity:'critical',service:'health',summary:'The public site does not answer',startsAt:new Date(Date.now()-1200000).toISOString(),deliveryId:'event-a',clearing:true});
const tileOf=page=>page.locator('.ops-kpi',{hasText:'Installations reporting'});
test('an alert reported cleared and being confirmed turns nothing red and says so; beside one really firing, only that one counts',async()=>{
 await page(async({page,base})=>{
  await page.goto(base+'#overview');const brief=page.locator('#overview-installations'),tile=tileOf(page);await brief.getByRole('button').waitFor();await tile.waitFor();assert.ok((await tile.getAttribute('class')).includes('good'),'a healthy server is not red while this is confirmed');assert.match(await brief.locator('.installation-health').textContent(),/✓\s*Healthy/);
  const text=await brief.textContent();assert.match(text,/1 reported cleared, confirming/);assert.doesNotMatch(text,/\d firing|critical:/);
  await page.evaluate(()=>{location.hash='systems';});const card=page.locator('.installation');await card.waitFor();assert.equal(await edge(page,'--ops-good'),true,'nor edged red');assert.equal(await card.locator('h4').first().textContent(),'Reported cleared, being confirmed','and no heading says it is firing');
  const row=card.locator('.installation-firing li');assert.match(await row.textContent(),/SiteDown · health.*reported cleared, confirming/);assert.doesNotMatch(await row.textContent(),/critical/);assert.equal(await row.locator('.operator-badge.attention').count(),0);
 },[well({firing:[clearing()]})]);
 await page(async({page,base,refuse})=>{await page.goto(base+'#systems');const card=page.locator('.installation');await card.waitFor();refuse(500);await readNow(page);await page.locator('#installations .installation-warning').first().waitFor();assert.equal(await card.locator('h4').first().textContent(),'Reported cleared at the last read','nothing says now under a failed read');},[well({firing:[clearing()]})]);
 await page(async({page,base})=>{await page.goto(base+'#systems');const card=page.locator('.installation');await card.waitFor();assert.equal(await card.locator('h4').first().textContent(),'Open alerts');assert.match(await card.locator('.installation-firing').textContent(),/reported cleared, confirming/,'a silent card keeps it, in those words');},[silent({firing:[clearing()]})]);
 await page(async({page,base})=>{
  await page.goto(base+'#overview');const brief=page.locator('#overview-installations'),tile=tileOf(page);await brief.getByRole('button').waitFor();await tile.waitFor();assert.ok((await tile.getAttribute('class')).includes('bad'));assert.equal(await tile.locator('.ops-kpi-detail').textContent(),'customer <b>staging</b>: ContainerRestarting (kernel) firing','the one being confirmed is not named');
  assert.match(await brief.textContent(),/1 firing, critical: ContainerRestarting \(kernel\) · 1 reported cleared, confirming/);
  await page.evaluate(()=>{location.hash='systems';});const card=page.locator('.installation');await card.waitFor();assert.equal(await card.locator('h4').first().textContent(),'Firing now');assert.equal(await card.locator('.installation-firing li .operator-badge.attention').count(),1);
 },[well({firing:[restarting(),clearing()]})]);
});
test('a critical stays on the tile and the edge as a server goes Late, and shows on a server that only sends alerts; a silent one is unchanged',async()=>{
 await page(async({page,base,set})=>{
  await page.clock.install();await page.goto(base+'#overview');const tile=tileOf(page),detail=tile.locator('.ops-kpi-detail');await tile.waitFor();assert.ok((await tile.getAttribute('class')).includes('bad'));assert.match(await detail.textContent(),/ContainerRestarting \(kernel\) firing$/);
  set({installations:[well({state:'late',ageSeconds:240,firing:[restarting()]})]});await page.clock.runFor(30000);await page.waitForFunction(()=>document.querySelector('#overview-installations .installation-state').textContent==='Late');
  assert.ok((await tile.getAttribute('class')).includes('bad'),'red, not amber, while it goes quiet');assert.equal(await detail.textContent(),'customer <b>staging</b> late · customer <b>staging</b>: ContainerRestarting (kernel) firing at its last report');
  await page.evaluate(()=>{location.hash='systems';});await page.locator('.installation').waitFor();assert.equal(await edge(page,'--ops-bad'),true,'the edge follows');
 },[well({firing:[restarting()]})]);
 await page(async({page,base})=>{
  await page.goto(base+'#overview');const tile=tileOf(page);await tile.waitFor();assert.ok((await tile.getAttribute('class')).includes('bad'),'an alerts-only server never went red');assert.equal(await tile.locator('.ops-kpi-detail').textContent(),'customer <b>staging</b> not reporting yet · customer <b>staging</b>: ContainerRestarting (kernel) firing');
  await page.evaluate(()=>{location.hash='systems';});await page.locator('.installation').waitFor();assert.equal(await edge(page,'--ops-bad'),true);
 },[never({firing:[restarting()]})]);
 await page(async({page,base})=>{await page.goto(base+'#systems');await page.locator('.installation').waitFor();assert.equal(await edge(page,'--ops-warn'),true,'a warning does not turn a late card red');},[late()]);
 await page(async({page,base})=>{await page.goto(base+'#overview');const tile=tileOf(page);await tile.waitFor();assert.ok((await tile.getAttribute('class')).includes('bad'));assert.equal(await tile.locator('.ops-kpi-detail').textContent(),'customer <b>staging</b> silent','a silent row says what it said');},[silent({firing:[restarting()]})]);
});
test('with no row the sentence says what the read shows, and names a mapped source waiting for its first report',async()=>{
 await page(async({page,base})=>{
  await page.goto(base+'#overview');const brief=page.locator('#overview-installations').locator('.installations-brief-empty');await page.waitForFunction(()=>document.querySelector('.installations-brief-empty')?.textContent.includes('customer-staging'));
  assert.equal(await brief.textContent(),'No installation has reported under this account (Test Person) yet. customer-staging is wired and waiting for its first report. An installation shows only under the account that wired it, so one wired under another account appears there.');
  await page.evaluate(()=>{location.hash='systems';});await page.locator('.installations-empty').waitFor();assert.match(await page.locator('.installations-empty').textContent(),/customer-staging is wired and waiting for its first report/);
 },[],{mapped:true});
 await page(async({page,base,requests})=>{await page.goto(base+'#overview');await page.locator('.installations-brief-empty').waitFor();await page.waitForTimeout(150);assert.doesNotMatch(await page.locator('.installations-brief-empty').textContent(),/waiting for its first report/,'a source with no mapping is not wired');assert.ok(requests.some(([m,u])=>m==='GET'&&u==='/api/intelligent-operations/ingest/mapping/source-a'));},[]);
 await page(async({page,base,requests})=>{await page.goto(base+'#overview');await page.locator('#overview-installations').getByRole('button').waitFor();await page.waitForTimeout(100);assert.equal(requests.some(([,u])=>String(u).includes('/ingest/mapping/')),false,'a page with rows asks nothing about mappings');},[well()]);
});
test('in the page\'s own tab a refusal and the second press\'s sentence clear the sticky bars; a frame has none to clear',async()=>{
 const covered=locator=>locator.evaluate(n=>{const r=n.getBoundingClientRect(),hit=(x,y)=>{const at=document.elementFromPoint(x,y);return at===n||n.contains(at);};return {top:r.top,clear:hit(r.left+4,r.top+r.height/2)&&hit(r.left+r.width/2,r.top+r.height/2)};});
 for(const viewport of [{width:320,height:568},{width:360,height:640},{width:844,height:390},{width:667,height:375}])await page(async({page,base,refusePost})=>{
  await page.goto(base+'#systems');const card=page.locator('.installation');await card.waitFor();refusePost(401);await firstStop(card).scrollIntoViewIfNeeded();await firstStop(card).click();const sure=card.getByRole('button',{name:sureName});await sure.waitFor();await page.waitForTimeout(450);await sure.focus();await page.keyboard.press('Enter');await card.waitFor({state:'detached'});await page.waitForTimeout(100);
  const status=page.locator('#status');assert.equal(await status.textContent(),'Sign in through Open Swarm to continue.');const seen=await covered(status);assert.ok(seen.clear,'behind the bars at '+viewport.width+'x'+viewport.height+': '+JSON.stringify(seen));
 },[silent()],{viewport});
 for(const viewport of [{width:412,height:915},{width:390,height:844}])await page(async({page,base})=>{
  await page.goto(base+'#systems');const card=page.locator('.installation');await card.waitFor();const stop=firstStop(card);
  // The load/hash handler schedules scrollTo(0,0) in a frame. Settle it before placing the pointer target.
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  await stop.evaluate(n=>{const r=n.getBoundingClientRect();window.scrollBy(0,r.bottom-innerHeight+6);});await page.waitForTimeout(150);const a=await stop.boundingBox();
  assert.ok(a&&a.x>=0&&a.y>=0&&a.x+a.width<=viewport.width&&a.y+a.height<=viewport.height,'the first stop is inside the viewport: '+JSON.stringify(a));
  assert.ok(Math.abs(a.y+a.height-(viewport.height-6))<=2,'the first stop remains near the bottom: '+JSON.stringify(a));
  const x=a.x+a.width/2,y=a.y+a.height/2;
  assert.equal(await stop.evaluate((n,{x,y})=>{const hit=document.elementFromPoint(x,y);return hit===n||n.contains(hit);},{x,y}),true,'the first coordinate press hits Stop watching');
  await page.mouse.click(x,y);const go=card.getByRole('button',{name:sureName});await go.waitFor();await page.waitForTimeout(600);
  await go.evaluate((n,[px,py])=>{const r=n.getBoundingClientRect();window.scrollBy(0,r.top+r.height/2-py);},[x,y]);await page.waitForTimeout(150);const g=await go.boundingBox();if(Math.hypot(g.x+g.width/2-x,g.y+g.height/2-y)>=24)await page.mouse.click(x,y);else await page.mouse.click(g.x+g.width/2,g.y+g.height/2);await page.waitForTimeout(200);
  const warning=card.locator('.installation-stop-sure .operator-note');assert.match(await warning.textContent(),/That press landed where your first one did/);const seen=await covered(warning);assert.ok(seen.clear,'the words at '+viewport.width+'x'+viewport.height+': '+JSON.stringify(seen));const button=await covered(go);assert.ok(button.clear,'the button below them: '+JSON.stringify(button));
 },[silent()],{viewport});
 await page(async({page,framed})=>{const frame=await framed('#systems');await frame.locator('.installation').waitFor();assert.equal(await frame.locator('#status').evaluate(n=>getComputedStyle(n).scrollMarginTop),'0px','no bars in a frame, so no room left for them');},[silent()],{viewport:{width:746,height:235}});
});
test('hash changes and tab returns cannot pile reads up, and a read still comes on returning with nothing out',async()=>page(async({page,base,requests})=>{
 await page.goto(base+'#systems');await page.locator('.installation').waitFor();await page.waitForTimeout(50);const held=await hold(page),before=reads(requests);
 for(let i=0;i<20;i++){await page.evaluate(n=>{location.hash=n%2?'overview':'systems';},i);await page.waitForTimeout(5);}await page.waitForTimeout(100);assert.equal(held.length,1,'twenty moves with a read out start one');
 for(let i=0;i<20;i++)await readNow(page);await page.waitForTimeout(100);assert.equal(held.length,1,'and twenty returns to the tab none more');
 await held[0].continue();await page.waitForFunction(()=>performance.getEntriesByType('resource').filter(e=>e.name.includes('/telemetry')).length>0);await page.unroute('**/telemetry*');await page.waitForTimeout(100);const after=reads(requests);assert.ok(after>=before);
 await page.evaluate(()=>{location.hash='data';});await page.waitForTimeout(30);await page.evaluate(()=>{location.hash='overview';});await until(page,()=>reads(requests)>after);
},[well()]));
test('a refused stop reads at once, and the reason stays beside the new standing; a stop that went through takes the card even if the read after it fails',async()=>{
 await page(async({page,base,refusePost,set,requests})=>{
  await page.clock.install();await page.goto(base+'#systems');const card=page.locator('.installation');await card.waitFor();refusePost(409);set({installations:[well({ageSeconds:2})]});const before=reads(requests);await pressStopClocked(page,card);
  await page.waitForFunction(()=>document.querySelector('.installation .installation-state').textContent==='Reporting');assert.ok(reads(requests)>before,'no 30-second wait beside Silent');assert.match(await card.locator('.installation-stop [role=alert]').textContent(),/heard from this installation again, so it stays watched/,'and the reason does not go with the button');assert.equal(await card.locator('.installation-alarm').count(),0,'nor does the alarm stay');assert.equal(await firstStop(card).count(),0);
  await page.clock.runFor(30000);await page.waitForFunction(()=>!document.querySelector('.installation-stop [role=alert]')||document.querySelector('.installation-stop [role=alert]').hidden);
 },[silent()]);
 await page(async({page,base,refuse,requests})=>{
  await page.goto(base+'#systems');const card=page.locator('.installation');await card.waitFor();refuse(502);await pressStop(page,card);await card.waitFor({state:'detached'});assert.equal(posted(requests),true);await page.locator('#installations .installation-warning').waitFor();assert.match(await page.locator('#installations').textContent(),/Could not read the monitored installations/);assert.equal(await firstStop(page).count(),0,'nothing left to press twice');
 },[silent()]);
 await page(async({page,base,refuse})=>{
  await page.goto(base+'#systems');await page.waitForFunction(()=>document.querySelectorAll('.installation').length===2);refuse(502);const first=page.locator('.installation',{hasText:'customer-first'});await pressStop(page,first);await first.waitFor({state:'detached'});assert.equal(await page.locator('.installation').count(),1,'the other card stays');await page.locator('#installations .installation-warning').first().waitFor();
 },[silent({name:'customer-first',sourceId:'source-a'}),well({name:'customer-second',sourceId:'source-b'})]);
});
test('Refresh records pressed during an outage keeps the rows marked as failed, keeps reading, and the page comes back on its own',async()=>page(async({page,base,refuse,requests})=>{
 await page.clock.install();await page.goto(base+'#overview');const brief=page.locator('#overview-installations');await brief.getByRole('button').waitFor();await tileOf(page).waitFor();
 await page.route('**/api/intelligent-operations/records',route=>route.abort());refuse(502);await page.evaluate(()=>document.getElementById('refresh').click());await brief.locator('.installation-warning').first().waitFor();
 assert.match(await brief.textContent(),/Could not refresh just now/);assert.equal(await brief.getByRole('button').count(),1,'the last rows stay up, marked as failed');assert.match(await brief.textContent(),/customer <b>staging<\/b>/);assert.notEqual(await page.locator('#status').textContent(),'');
 const before=reads(requests);await page.clock.runFor(30000);await until(page,()=>reads(requests)>before);await page.clock.runFor(30000);await until(page,()=>reads(requests)>before+1);
 await page.unroute('**/api/intelligent-operations/records');refuse(200);await page.clock.runFor(30000);await page.waitForFunction(()=>/^Updated /.test(document.getElementById('status').textContent));await tileOf(page).waitFor();await page.waitForFunction(()=>!document.querySelector('#overview-installations .installation-warning'));
 assert.equal(await brief.getByRole('button').count(),1);
},[well()]));
test('a refresh refused for access still clears the installations with the rest, and nothing keeps reading',async()=>page(async({page,base,requests})=>{
 await page.clock.install();await page.goto(base+'#overview');const brief=page.locator('#overview-installations');await brief.getByRole('button').waitFor();
 await page.route('**/api/intelligent-operations/records',route=>route.fulfill({status:403,contentType:'application/json',body:'{"error":"refused"}'}));await page.evaluate(()=>document.getElementById('refresh').click());await page.waitForFunction(()=>document.getElementById('overview-installations').hidden);assert.equal(await brief.textContent(),'');await page.waitForTimeout(50);const before=reads(requests);await page.clock.runFor(120000);await page.waitForTimeout(50);assert.equal(reads(requests),before,'no read after access was withdrawn');
},[well()]));
test('an announcement outside a failing streak still speaks plainly',async()=>page(async({page,base,set})=>{
 await page.clock.install();await page.goto(base+'#systems');const standing=page.locator('#installations-standing');await page.locator('.installation').waitFor();set({installations:[late()]});await page.clock.runFor(30000);await page.waitForFunction(()=>document.getElementById('installations-standing').textContent!=='');assert.equal(await standing.textContent(),'customer <b>staging</b> is now Late.');
},[well()]));
test('Remove this source takes two presses, says what stays, posts confirm true and drops the card; a desk source is never offered',async()=>page(async({page,base,requests})=>{
 await page.goto(base+'#systems');const card=page.locator('.installation[data-source="source-a"]'),desk=page.locator('.installation[data-source="source-desk"]');await card.waitFor();await desk.waitFor();
 assert.equal(await desk.getByRole('button',{name:'Remove this source'}).count(),0,'a desk\'s own source comes back on the next tick, so it is not offered');
 const first=card.getByRole('button',{name:'Remove this source'});assert.equal(await first.isVisible(),true);assert.equal(await card.locator('.installation-remove-sure').isVisible(),false);
 await first.click();const go=card.getByRole('button',{name:'Remove customer <b>staging</b> from Operations'});await go.waitFor();
 assert.match(await card.locator('.installation-remove-sure').textContent(),/alerts sent to it are refused\. Everything it recorded stays\./);
 assert.equal(await card.getByRole('button',{name:'Keep this source'}).isVisible(),true);assert.ok(!requests.some(([m])=>m==='REMOVE'),'the first press posts nothing');
 await go.click();await card.waitFor({state:'detached'});
 assert.deepEqual(requests.filter(([m])=>m==='REMOVE').map(([,b])=>JSON.parse(b)),[{sourceId:'source-a',confirm:true}]);
 const recordReads=()=>requests.filter(([m,u])=>m==='GET'&&u==='/api/intelligent-operations/records').length;for(let i=0;i<50&&recordReads()<2;i++)await page.waitForTimeout(100);
 assert.ok(recordReads()>=2,'the records reload, so Sources drops the source too');
 assert.equal(await desk.isVisible(),true,'the other card stays');
},[well(),well({sourceId:'source-desk',name:'spark/platform-ops',removable:false})]));
/** A producer token as the kernel lists it (never the token itself). */
const token=(tokenId,route,extra={})=>({tokenId,label:'customer alertmanager',app:'intelligent-operations',route,createdAt:Date.now()-86400000,expiresAt:Date.now()+89*86400000,...extra});
test('Removing a source on Systems revokes that source\'s producer tokens at the kernel and no other, and a failed revoke says so and can be retried',async()=>page(async({page,base,requests,refuseRevoke,tokens})=>{
 await page.goto(base+'#systems');const card=page.locator('.installation[data-source="source-a"]');await card.waitFor();
 refuseRevoke(503);
 await card.getByRole('button',{name:'Remove this source'}).click();await card.getByRole('button',{name:/^Remove .* from Operations$/}).click();await card.waitFor({state:'detached'});
 const said=page.locator('#monitor-enroll .monitor-revoke');await said.waitFor();
 assert.match(await said.textContent(),/^Removed customer <b>staging<\/b>\. Its 2 producer tokens could not be revoked \(HTTP 503: the store did not answer\)\. Its reports are refused all the same\.Revoke again$/);
 assert.deepEqual(requests.filter(([m])=>m==='REVOKE').map(([,id])=>id),['producer-token-a','producer-token-a2'],'every token naming the removed source\'s route, and no other');
 refuseRevoke(null);await said.getByRole('button',{name:'Revoke again'}).click();
 await page.waitForFunction(()=>/^Removed .*\. Its 2 producer tokens were revoked\.$/.test(document.querySelector('#monitor-enroll .monitor-revoke')?.textContent||''));
 assert.deepEqual(tokens().map(t=>t.tokenId).sort(),['producer-token-b','producer-token-c'],'the desk\'s token and another application\'s stay');
},[well(),well({sourceId:'source-desk',name:'spark/platform-ops',removable:false})],{tokens:[token('producer-token-a','/ingest/alertmanager/source-a'),token('producer-token-a2','/ingest/otlp/source-a'),token('producer-token-b','/ingest/alertmanager/source-desk'),token('producer-token-c','/ingest/alertmanager/source-a',{app:'another-app'})]}));
const enrolment=(sourceId,name,extra={})=>({sourceId,name,agent:'prometheus',platform:'linux',host:name,version:'0.1.0',preparedAt:new Date(Date.now()-60000).toISOString(),firstPreparedAt:new Date(Date.now()-60000).toISOString(),...extra});
test('Monitor an installation gives this installation\'s install lines with Copy, says how each card was enrolled, and follows a server from approved to collected',async()=>page(async({page,base,tokens})=>{
 const origin=new URL(base).origin;await page.goto(base+'#systems');const panel=page.locator('#monitor-enroll');await panel.getByRole('heading',{name:'Monitor an installation'}).waitFor();
 assert.deepEqual(await panel.locator('.monitor-line code').allTextContents(),['curl -fsSL '+origin+'/monitor/install.sh | sudo bash','curl -fsSL '+origin+'/monitor/install.sh | sudo bash -s -- --agent otel','curl -fsSL '+origin+'/monitor/install.sh | bash -s -- --kubernetes']);
 await panel.getByRole('button',{name:'Copy the line for a kubernetes cluster'}).click();await panel.locator('.monitor-status',{hasText:'Copied.'}).waitFor();
 assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),'curl -fsSL '+origin+'/monitor/install.sh | bash -s -- --kubernetes');
 const line=page.locator('.installation[data-source="source-a"] .installation-enrolment');await line.waitFor();
 assert.match(await line.textContent(),/^Enrolled .+ with the Prometheus stack on droplet-1\. Its producer token expires .+\.$/);
 const waiting=panel.locator('.monitor-waiting li');await waiting.first().waitFor();
 assert.deepEqual((await waiting.allTextContents()).map(t=>t.replace(/Approved .+?(?=; waiting|, but its)/,'Approved …')),['web-7 Approved …; waiting for the server to collect its token.','web-8 Approved …, but its server never collected a token and the code has expired. Run the install line on the server again.'],'a server reporting is not waiting; one that collected nothing for a day is told to start again');
 tokens().push(token('producer-token-w','/ingest/alertmanager/source-w',{createdAt:Date.now()-5000}));await readNow(page);
 await page.waitForFunction(()=>/^web-7 Its token was collected .+; waiting for its first report\.$/.test(document.querySelector('#monitor-enroll .monitor-waiting li')?.textContent||''));
},[well({host:'droplet-1'})],{tokens:[token('producer-token-a','/ingest/alertmanager/source-a')],enrollments:[enrolment('source-a','droplet-1'),enrolment('source-w','web-7'),enrolment('source-x','web-8',{preparedAt:new Date(Date.now()-2*86400000).toISOString()})],context:{permissions:['clipboard-read','clipboard-write']}}));
test('Download an enrolment file confirms, asks the kernel for one, saves oswarm-enrollment.json and never shows its code; a bad name or a refusal is said',async()=>page(async({page,base,requests,refuseOffline})=>{
 const origin=new URL(base).origin;await page.goto(base+'#systems');const panel=page.locator('#monitor-enroll');await panel.getByText('No browser or terminal on the server? Download an enrolment file').click();
 const name=panel.getByLabel('Name of the installation'),go=panel.getByRole('button',{name:'Download an enrolment file'});
 await name.fill('café');await go.click();await panel.locator('.monitor-status',{hasText:'Name the installation in 1 to 80 plain characters'}).waitFor();
 assert.ok(!requests.some(([m])=>m==='OFFLINE'),'a name the kernel would refuse is not sent');
 await name.fill('web-9');const [saved]=await Promise.all([page.waitForEvent('download'),go.click()]);
 assert.equal(saved.suggestedFilename(),'oswarm-enrollment.json');
 const file=JSON.parse(require('node:fs').readFileSync(await saved.path(),'utf8'));
 assert.deepEqual({...file,expiresAt:typeof file.expiresAt},{swarm:origin,app:'intelligent-operations',name:'web-9',code:'oshal_enroll_'+'c'.repeat(64),expiresAt:'number'});
 assert.deepEqual(requests.filter(([m])=>m==='OFFLINE').map(([,b,c])=>[JSON.parse(b),c]),[[{app:'intelligent-operations',name:'web-9'},'confirm-1']],'the person\'s confirmed request, for this application');
 const result=panel.locator('.monitor-file-result');await result.waitFor();
 assert.match(await result.locator('p').first().textContent(),/^Saved oswarm-enrollment\.json for web-9\. Copy it to the server and run this there, beside the file\. It works once, until .+\.$/);
 assert.equal(await result.locator('code').textContent(),'curl -fsSL '+origin+'/monitor/install.sh | sudo bash -s -- --file oswarm-enrollment.json');
 assert.ok(!(await page.locator('body').textContent()).includes('oshal_enroll_'),'the code is only in the file');
 refuseOffline(400);await go.click();
 await panel.locator('.monitor-status',{hasText:'No enrolment file was made: HTTP 400: Intelligent Operations did not prepare this installation: that name is taken.'}).waitFor();
 assert.equal(await result.isVisible(),false,'a refusal leaves no line to run');
},[well()]));
test('Monitor an installation fits a phone: no sideways scroll at 412x915 and every button is a 44px target',async()=>page(async({page,base})=>{
 await page.goto(base+'#systems');const panel=page.locator('#monitor-enroll');await panel.locator('.monitor-line').first().waitFor();await panel.getByText('No browser or terminal on the server? Download an enrolment file').click();
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),'no sideways scroll');
 for(const box of await panel.locator('button').evaluateAll(b=>b.filter(x=>x.offsetParent).map(x=>x.getBoundingClientRect().height)))assert.ok(box>=44,'a '+box+'px button');
 const code=await panel.locator('.monitor-line code').first().boundingBox(),card=await panel.boundingBox();assert.ok(code.x+code.width<=card.x+card.width+1,'the line wraps inside the panel');
},[well()],{viewport:{width:412,height:915}}));
test('A refused removal stays on the card in the server\'s words, and a role that cannot write loses the offer',async()=>page(async({page,base,refuseRemove})=>{
 await page.goto(base+'#systems');const card=page.locator('.installation');await card.waitFor();
 refuseRemove(409,'2 saved sources are named "customer"; remove the one you mean from Systems, or by its id.');
 await card.getByRole('button',{name:'Remove this source'}).click();await card.getByRole('button',{name:/^Remove .* from Operations$/}).click();
 const said=card.locator('.installation-remove [role=alert]');await said.waitFor();assert.equal(await said.textContent(),'Not removed: 2 saved sources are named "customer"; remove the one you mean from Systems, or by its id.');assert.equal(await card.isVisible(),true);
 refuseRemove(403,'refused');await card.getByRole('button',{name:'Remove this source'}).click();await card.getByRole('button',{name:/^Remove .* from Operations$/}).click();
 await page.waitForFunction(()=>document.querySelector('.installation-remove [role=alert]')?.textContent==='Your role cannot remove a source. It stays.');
 assert.equal(await card.getByRole('button',{name:'Remove this source'}).count(),0,'the offer goes with the role');
},[well()]));
/** A token as a kernel that records deliveries lists it (ADR-216 K2). */
const recorded=(tokenId,route,extra={})=>token(tokenId,route,{firstDeliveryAt:Date.now()-3600000,lastDelivery:{at:Date.now()-30000,status:202},rotateRequested:false,successorId:null,retiresAt:null,...extra});
test('Each card shows its producer token\'s last delivery, and Rotate token asks the kernel to rotate the current one and says when the server picks it up',async()=>page(async({page,base,requests,tokens})=>{
 await page.goto(base+'#systems');const card=page.locator('.installation[data-source="source-a"]');await card.waitFor();
 const line=card.locator('.installation-delivery');await line.waitFor();
 assert.match(await line.textContent(),/^Last delivery .+: accepted \(HTTP 202\)\. First accepted .+\. The token it replaced stops working .+\.$/);
 await card.getByRole('button',{name:'Rotate token'}).click();
 await page.waitForFunction(()=>/First accepted .+\. Rotation requested; the server picks it up within 5 minutes\. The token it replaced/.test(document.querySelector('.installation[data-source="source-a"] .installation-delivery')?.textContent||''));
 assert.deepEqual(requests.filter(([m])=>m==='ROTATE').map(([,id])=>id),['producer-token-new'],'the current token, not the one it replaced');
 assert.equal(await card.getByRole('button',{name:'Rotate token'}).count(),0,'asked once; the line says so until the server rotates');
 assert.equal(tokens().find(t=>t.tokenId==='producer-token-new').rotateRequested,true);
},[well()],{tokens:[recorded('producer-token-new','/ingest/otlp/source-a'),recorded('producer-token-old','/ingest/otlp/source-a',{createdAt:Date.now()-90*86400000,successorId:'producer-token-new',retiresAt:Date.now()+600000})]}));
test('Disconnect takes two presses with what goes and what stays said first, revokes the source\'s tokens, stops the watch with its history kept and drops the card; a failed revoke changes nothing',async()=>page(async({page,base,requests,refuseRevoke})=>{
 await page.goto(base+'#systems');const card=page.locator('.installation[data-source="source-a"]');await card.waitFor();
 refuseRevoke(503);
 await card.getByRole('button',{name:'Disconnect',exact:true}).click();
 const note=card.locator('.installation-disconnect-sure .operator-note');await note.waitFor();
 assert.match(await note.textContent(),/revokes this installation's producer token.*raises no InstallationSilent.*Its source, chart history, readings, alerts and investigations stay/);
 await card.getByRole('button',{name:/^Disconnect customer/}).click();
 const said=card.locator('.installation-access [role=alert]');await said.waitFor();
 assert.equal(await said.textContent(),'Not disconnected: its producer token could not be revoked (HTTP 503: the store did not answer). Nothing else changed.');
 assert.equal(posted(requests),false,'the watch was not touched');assert.equal(await card.isVisible(),true);
 refuseRevoke(null);
 await card.getByRole('button',{name:'Disconnect',exact:true}).click();await card.getByRole('button',{name:'Keep it connected'}).waitFor();
 await card.getByRole('button',{name:/^Disconnect customer/}).click();await card.waitFor({state:'detached'});
 assert.deepEqual(requests.filter(([m])=>m==='REVOKE').map(([,id])=>id),['producer-token-a','producer-token-a','producer-token-a2'],'every token naming the source, after the refused first try');
 assert.deepEqual(requests.filter(([m])=>m==='BODY').map(([,b])=>JSON.parse(b)),[{stopWatching:true,sourceId:'source-a',disconnect:true}]);
},[well()],{tokens:[recorded('producer-token-a','/ingest/alertmanager/source-a'),recorded('producer-token-a2','/ingest/alertmanager/source-a',{createdAt:Date.now()-5000}),token('producer-token-b','/ingest/alertmanager/source-desk')]}));
test('A kernel that records no deliveries shows no delivery line and no Rotate token, but still offers Disconnect; a card with no token offers neither',async()=>page(async({page,base})=>{
 await page.goto(base+'#systems');const card=page.locator('.installation[data-source="source-a"]');await card.waitFor();
 await card.getByRole('button',{name:'Disconnect',exact:true}).waitFor();
 assert.equal(await card.locator('.installation-delivery').isVisible(),false);assert.equal(await card.getByRole('button',{name:'Rotate token'}).count(),0);
 const bare=page.locator('.installation[data-source="source-b"]');await bare.waitFor();
 assert.equal(await bare.locator('.installation-access').isVisible(),false,'nothing to rotate or disconnect');
},[well(),well({sourceId:'source-b',name:'customer-other'})],{tokens:[token('producer-token-a','/ingest/alertmanager/source-a')]}));
test('The token controls fit a phone: no sideways scroll at 412x915, every one a 44px target, the confirmation inside the card',async()=>page(async({page,base})=>{
 await page.goto(base+'#systems');const card=page.locator('.installation[data-source="source-a"]');await card.waitFor();
 await card.getByRole('button',{name:'Disconnect',exact:true}).click();await card.getByRole('button',{name:/^Disconnect customer/}).waitFor();
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),'no sideways scroll');
 for(const box of await card.locator('.installation-access button').evaluateAll(b=>b.filter(x=>x.offsetParent).map(x=>x.getBoundingClientRect().height)))assert.ok(box>=44,'a '+box+'px button');
 const sure=await card.locator('.installation-disconnect-sure').boundingBox(),outer=await card.boundingBox();assert.ok(sure.x+sure.width<=outer.x+outer.width+1,'inside the card');
},[well()],{viewport:{width:412,height:915},tokens:[recorded('producer-token-a','/ingest/otlp/source-a')]}));
