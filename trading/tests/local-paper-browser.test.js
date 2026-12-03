/** CHANGE LOG
 * 4 | maintainer@emeraldcoastsystemsgroup.com | 1.62.11: Download report inside the cockpit frame (the shell's sandbox) saves the saved report through the app's own GET attachment link, by click and by Enter at desktop and phone width, byte for byte; a report that is gone saves nothing and the page says so; the link serves the owner's own report only, with no-store.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Update expected person-facing report heading to The Open Swarm report (BRAND-4).
 * 2 | maintainer@emeraldcoastsystemsgroup.com | 1.53.5: verify saved-strategy assignment and clearing on local paper account cards across desktop and phone viewports alongside graceful degraded research fallback.
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Actual themed iframe controls on desktop and phone: explicit paper reset, independent account creation and native report presentation.
 */
'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {createRequire}=require('node:module'),req=createRequire(path.resolve(__dirname,'../../scripts/toolchain/package.json'));
const express=req('express'),{chromium}=req('playwright');
const {composeReport}=require('../routes/paper/report');
test('local paper accounts and the report work in the actual desktop and phone iframe',async t=>{
 const app=express();app.use(express.json());const writes=[];let presenter='Test presenter',presenterVideoUrl=null;
 app.get('/api/trading/paper',(_q,r)=>r.json({account:{cash:90000,equity:90000,startingCash:100000},config:{armed:false},ticks:[]}));
 app.get('/api/trading/paper/books',(_q,r)=>r.json({accounts:[]}));
 app.post('/api/trading/paper/books',(q,r)=>{writes.push({action:'create',body:q.body});r.json({ok:true});});
 app.post('/api/trading/paper/reset',(q,r)=>{writes.push({action:'reset',body:q.body});r.json({ok:true});});
 app.get('/api/v1/agent/schedules',(_q,r)=>r.json({schedules:[{id:'paper',app:'intelligent-trades',name:'paper-autopilot',activation:{},status:'active'},{id:'report',app:'intelligent-trades',name:'oshal-daily-report',activation:{},status:'active'}]}));
 app.get('/api/trading/paper/reports',(_q,r)=>r.json({reports:[]}));
 app.post('/api/trading/paper/presenter',(q,r)=>{presenter=q.body.presenterName;presenterVideoUrl=q.body.presenterVideoUrl;r.json({ok:true});});
 app.post('/api/trading/paper/reports',(_q,r)=>r.json({report:composeReport({now:new Date('2026-10-27T21:00:00Z'),presenter,presenterVideoUrl,paper:[],live:['Cash account','Margin account','Retirement account'].map((label,i)=>({label,equity:10000,cash:2000,authority:'off',protectionAuthority:'off',activity:require('../routes/paper/report-activity').brokerActivity({source:'schwab',historyWindowDays:60,readAtMs:1793134800000,orders:[{orderId:'synthetic-'+i,status:i===1?'WORKING':'FILLED',filledQuantity:2,remainingQuantity:i===1?1:0,legs:[{symbol:'SPY',instruction:'BUY'}],executions:[{quantity:2,price:100+i,time:'2026-10-27T14:00:00Z'}]}]},new Date('2026-10-27T21:00:00Z'))})),errors:[]})}));
 const styles=fs.readFileSync(path.join(__dirname,'../tools/trading.html'),'utf8').match(/<style>([\s\S]*?)<\/style>/)[1];
 app.get('/controls.js',(_q,r)=>r.type('js').send(fs.readFileSync(path.join(__dirname,'../tools/ui/native-paper-books.js'),'utf8')));
 app.get('/paper-controls.js',(_q,r)=>r.type('js').send(fs.readFileSync(path.join(__dirname,'../tools/ui/native-paper.js'),'utf8')));
 app.get('/boot.js',(_q,r)=>r.type('js').send(`const $=id=>document.getElementById(id),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const money=v=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(v),spinner=esc,jbody=(method,b)=>({method,headers:{'Content-Type':'application/json'},body:JSON.stringify(b)});
 const api=async(p,init)=>{const r=await fetch('/api/trading'+p,init),b=await r.json();if(!r.ok)throw Error(b.message||b.error);return b;};
 document.getElementById('paper').onclick=()=>renderLocalPaperAccounts();document.getElementById('report').onclick=()=>renderOshalReport();renderLocalPaperAccounts();`));
 app.get('/inner',(_q,r)=>r.send('<!doctype html><meta name="viewport" content="width=device-width"><style>'+styles+'</style><button id="paper">Paper accounts</button><button id="report">Open Swarm report</button><div id="tabbody" data-gen="1"></div><script src="/paper-controls.js"></script><script src="/controls.js"></script><script src="/boot.js"></script>'));
 app.get('/frame',(_q,r)=>r.send('<!doctype html><meta name="viewport" content="width=device-width"><iframe title="Trading" src="/inner" style="border:0;width:100%;height:1500px"></iframe>'));
 const server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});t.after(()=>new Promise(resolve=>server.close(resolve)));
 const browser=await chromium.launch();t.after(()=>browser.close());
 for(const width of [1280,390]){
  const context=await browser.newContext({viewport:{width,height:1100}}),page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await context.addInitScript(()=>{HTMLMediaElement.prototype.play=function(){return Promise.resolve();};HTMLMediaElement.prototype.pause=function(){};window.testVoices=[{localService:false,lang:'en-US'}];window.testSpoken=[];Object.defineProperty(window,'speechSynthesis',{value:{getVoices:()=>window.testVoices,cancel(){},speak:u=>window.testSpoken.push({text:u.text,local:u.voice.localService})}});});
  await page.goto('http://127.0.0.1:'+server.address().port+'/frame');const frame=page.frameLocator('iframe');
  await frame.getByRole('heading',{name:'Local paper accounts',exact:true}).waitFor();
  await frame.getByLabel('Account label').fill('Synthetic local account');await frame.getByRole('button',{name:'Create local paper account',exact:true}).click();
  await frame.getByRole('heading',{name:'Local paper accounts',exact:true}).waitFor();assert.equal(writes.at(-1).body.startingCash,100000);assert.equal(writes.at(-1).body.label,'Synthetic local account');
  const count=writes.length;await frame.getByRole('button',{name:'Archive reference & restart with this cash',exact:true}).click();await frame.getByRole('button',{name:'Cancel paper restart',exact:true}).click();assert.equal(writes.length,count);
  await frame.getByRole('button',{name:'Archive reference & restart with this cash',exact:true}).click();await frame.getByLabel('Starting cash $').fill('200000');await frame.getByRole('button',{name:'Confirm paper restart',exact:true}).click();await frame.getByRole('heading',{name:'Local paper accounts',exact:true}).waitFor();assert.equal(writes.at(-1).action,'reset');assert.equal(writes.at(-1).body.startingCash,100000,'execute the exact reviewed cash value');
  await frame.getByRole('button',{name:'Open Swarm report',exact:true}).click();await frame.getByLabel('Presenter name').fill('Synthetic presenter');await frame.getByText('Presenter visual',{exact:true}).click();await frame.getByLabel('Private clip link').fill('/api/video/editor/media/11111111-2222-3333-4444-555555555555');await frame.getByRole('button',{name:'Refresh report now',exact:true}).click();
  await frame.getByRole('heading',{name:'The Open Swarm report',exact:true}).waitFor();assert.match(await frame.locator('#orContent').innerText(),/Synthetic presenter/);assert.equal(await frame.locator('#orPresenterVideo').getAttribute('muted'),'');assert.match(await frame.locator('#orPresenterVideo').getAttribute('src'),/^\/api\/video\/editor\/media\//);
  await frame.getByRole('button',{name:'Next →',exact:true}).click();assert.match(await frame.locator('#orSlide').innerText(),/All real-account trades/);assert.equal(await frame.getByRole('heading',{name:'All real-account trades today',exact:true}).count(),3);assert.match(await frame.locator('#orContent').innerText(),/partial fill · WORKING/);assert.deepEqual(errors,[]);
  await frame.getByRole('button',{name:'Play briefing',exact:true}).click();assert.match(await frame.locator('#orMsg').innerText(),/No local narration voice/);
  const inner=page.frames().find(f=>f.url().endsWith('/inner'));assert.equal(await inner.evaluate(()=>window.testSpoken.length),0);
  await inner.evaluate(()=>{window.testVoices=[{localService:true,lang:'en-US'}];});
  // Use a plain synthetic utterance so browser-native voice object validation is not involved.
  await inner.evaluate(()=>{window.SpeechSynthesisUtterance=class{constructor(text){this.text=text;}};});
  await frame.getByRole('button',{name:'Play briefing',exact:true}).click();assert.equal(await inner.evaluate(()=>window.testSpoken.length),1);assert.equal(await inner.evaluate(()=>window.testSpoken[0].local),true);
  await context.close();
 }
});
test('local paper account cards assign and clear saved strategies on desktop and phone',async t=>{
 const app=express();app.use(express.json());const writes=[];let assigned=null,armed=false;
 app.get('/api/trading/paper',(_q,r)=>r.json({account:{cash:100000,equity:100000,startingCash:100000},config:{armed:false},ticks:[]}));
 app.get('/api/trading/paper/books',(_q,r)=>r.json({accounts:[{book_ref:'book-1',label:'Paper growth',archived:false,account:{cash:100000,equity:100000,startingCash:100000},config:{armed,posture:'balanced'},strategy:assigned}]}));
 app.get('/api/trading/portfolio/research',(_q,r)=>r.json({strategies:[{id:'strat-1',name:'Daily Quant margin rotation'},{id:'strat-2',name:'Defensive monthly trend'}]}));
 app.post('/api/trading/paper/books/:ref/strategy',(q,r)=>{writes.push({ref:q.params.ref,body:q.body});if(q.body?.strategyId){assigned={strategyId:q.body.strategyId,strategyName:'Daily Quant margin rotation',lastDecisionAsOf:'2026-11-05'};armed=true;}else{assigned=null;}r.json({ok:true});});
 app.get('/api/v1/agent/schedules',(_q,r)=>r.json({schedules:[{id:'paper',app:'intelligent-trades',name:'paper-autopilot',activation:{},status:'active'}]}));
 const styles=fs.readFileSync(path.join(__dirname,'../tools/trading.html'),'utf8').match(/<style>([\s\S]*?)<\/style>/)[1];
 app.get('/controls.js',(_q,r)=>r.type('js').send(fs.readFileSync(path.join(__dirname,'../tools/ui/native-paper-books.js'),'utf8')));
 app.get('/paper-controls.js',(_q,r)=>r.type('js').send(fs.readFileSync(path.join(__dirname,'../tools/ui/native-paper.js'),'utf8')));
 app.get('/boot.js',(_q,r)=>r.type('js').send(`const $=id=>document.getElementById(id),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));const money=v=>'$'+Number(v).toFixed(2),spinner=esc,jbody=(method,b)=>({method,headers:{'Content-Type':'application/json'},body:JSON.stringify(b)});const api=async(p,init)=>{const r=await fetch('/api/trading'+p,init),b=await r.json();if(!r.ok)throw Error(b.message||b.error);return b;};renderLocalPaperAccounts();`));
 app.get('/inner',(_q,r)=>r.send('<!doctype html><meta name="viewport" content="width=device-width"><style>'+styles+'</style><div id="tabbody" data-gen="1"></div><script src="/paper-controls.js"></script><script src="/controls.js"></script><script src="/boot.js"></script>'));
 const server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});t.after(()=>new Promise(resolve=>server.close(resolve)));
 const browser=await chromium.launch();t.after(()=>browser.close());
 for(const width of [1280,390]){
  assigned=null;armed=false;
  const context=await browser.newContext({viewport:{width,height:1000}}),page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:'+server.address().port+'/inner');
  await page.getByRole('heading',{name:'Paper growth',exact:true}).waitFor();
  await page.getByRole('button',{name:'Run strategy',exact:true}).click();
  assert.match(await page.locator('#lpMsg').innerText(),/Choose a saved strategy/);
  await page.locator('[data-lp-strategy="book-1"]').selectOption('strat-1');
  await page.getByRole('button',{name:'Run strategy',exact:true}).click();
  await page.getByRole('button',{name:'Use autopilot rules',exact:true}).waitFor();
  assert.equal(writes.at(-1).body.strategyId,'strat-1');
  assert.match(await page.locator('[data-lp-book="book-1"]').innerText(),/Strategy: Daily Quant margin rotation · targets 2026-11-05/);
  await page.getByRole('button',{name:'Use autopilot rules',exact:true}).click();
  await page.getByRole('button',{name:'Use autopilot rules',exact:true}).waitFor({state:'detached'});
  assert.deepEqual(writes.at(-1).body,{});assert.match(await page.locator('[data-lp-book="book-1"]').innerText(),/Simulation armed · balanced/);
  assert.deepEqual(errors,[]);await context.close();
 }
});
test('Download report inside the cockpit frame saves the saved report through the app\'s own GET link, by click and by Enter, and says so in words when it cannot',async t=>{
 const {checkShellSandbox,cockpitFrame,savedFile}=require('./support/cockpit-frame');checkShellSandbox();
 const {SQL}=require('../routes/paper/report'),{createTradingPaperRoutes}=require('../routes/trading-paper-routes');
 const OWNER='synthetic-report-owner',report={...composeReport({now:new Date('2026-11-20T21:00:00Z'),presenter:'Synthetic desk',paper:[],live:[],errors:['Synthetic saved report. No broker data was read.']}),reportId:'synthetic-saved-report'};
 const {reportId,...payload}=report,row={report_id:reportId,session_date:report.sessionDate,payload:JSON.stringify(payload),created_at:'2026-11-20T21:00:00.000Z'};
 const expected=Buffer.from(JSON.stringify({...JSON.parse(row.payload),reportId},null,2),'utf8'),link='/api/trading/paper/reports/synthetic-saved-report/download';
 const state={sql:[],requests:[],gone:false};
 // The saved report as the paper routes read it: the owner's list, and one report by owner and id.
 const pool={async query(text,values=[]){state.sql.push({text,values});
  if(text===SQL.list)return {rows:values[0]===OWNER?[row]:[]};
  if(text===SQL.get)return {rows:!state.gone&&values[0]===OWNER&&values[1]===reportId?[row]:[]};
  return {rows:[],rowCount:0};}};
 const app=express();
 // The caller as the kernel hands it over; a direct request below names another person, or none, with a fixture header.
 app.use((req,_res,next)=>{state.requests.push(req.method+' '+req.path);const who=req.get('x-fixture-owner');req.oshalCallerSub=who===undefined?OWNER:who==='none'?undefined:who;next();});
 app.get('/fixture/cockpit',(_q,r)=>r.send(cockpitFrame('/api/trading/?view=reports&sub=oshal')));
 app.get('/api/trading/',(_q,r)=>r.sendFile(path.join(__dirname,'../tools/trading.html')));
 app.use('/api/trading/ui',express.static(path.join(__dirname,'../tools/ui')));
 app.get(/^\/shared\/.*\.css$/,(_q,r)=>r.type('css').send(''));app.get(/^\/shared\/.*\.js$/,(_q,r)=>r.type('js').send(''));
 const ACCOUNT={accountId:'synthetic-account-9042',connectionKey:'synthetic-login',accountMasked:'···9042',label:'Synthetic history account',kind:'live',accountType:'cash',notTrading:true,nativeReadOnly:true,equity:1234,cash:1234,positions:[]};
 app.get('/api/trading/accounts',(_q,r)=>r.json({accounts:[ACCOUNT],books:[],nativeReadOnly:true}));
 app.get('/api/trading/summary',(_q,r)=>r.json({accounts:[ACCOUNT]}));
 app.get('/api/v1/agent/schedules',(_q,r)=>r.json({schedules:[]}));
 app.get('/api/trading/paper/reports/videos',(_q,r)=>r.json({videos:[],presenter:{present:false}}));
 app.use('/api/trading/paper',createTradingPaperRoutes({pool},()=>express.Router()));
 const server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();}));
 const base='http://127.0.0.1:'+server.address().port,browser=await chromium.launch();t.after(()=>browser.close());
 for(const [width,how] of [[1280,'click'],[390,'Enter']]){
  const context=await browser.newContext({viewport:{width,height:844}}),page=await context.newPage(),errors=[],writes=[],downloads=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(!['GET','HEAD'].includes(r.method()))writes.push(r.method()+' '+r.url());});page.on('download',d=>downloads.push(d));
  await page.goto(base+'/fixture/cockpit');
  const frame=page.frameLocator('iframe[title="Trading"]'),button=frame.getByRole('button',{name:'Download report',exact:true}),said=frame.locator('#orMsg');
  await button.waitFor({timeout:30000});
  const saving=page.waitForEvent('download',{timeout:15000});
  if(how==='Enter'){await button.focus();await page.keyboard.press('Enter');}else await button.click();
  const saved=await savedFile(await saving);
  assert.equal(saved.url.origin+saved.url.pathname,base+link,'the app\'s own GET attachment link, not a blob in the frame ('+how+' at '+width+')');
  assert.equal(saved.name,'oshal-report-'+report.sessionDate+'.json');
  assert.deepEqual(saved.bytes,expected,'the saved report, byte for byte');assert.deepEqual(JSON.parse(saved.bytes),JSON.parse(JSON.stringify(report)));
  await said.filter({hasText:'Download requested for the report of '+report.sessionDate}).waitFor();
  // A report that is gone is not downloaded, and the page says so instead of reporting a save.
  state.gone=true;await button.click();
  await said.filter({hasText:/^Report not downloaded: /}).waitFor();
  assert.match(await said.innerText(),/This saved report is not available/);
  await page.waitForTimeout(1500);assert.equal(downloads.length,1,'nothing was saved for a report that is gone');state.gone=false;
  assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);await context.close();
 }
 assert.deepEqual(state.sql.filter(q=>!/^\s*SELECT\b/i.test(q.text)),[],'reading and saving the report sends no write');
 assert.ok(state.sql.some(q=>q.text===SQL.get&&q.values[0]===OWNER&&q.values[1]===reportId),'the file is one report read by owner and id');
 assert.ok(state.requests.includes('GET /api/trading/paper/reports/synthetic-saved-report/export'),'the receipt is checked first');
 // The link itself: the owner's own report only, answered as a private attachment that is not stored.
 const get=who=>fetch(base+link,{headers:who===undefined?{}:{'x-fixture-owner':who}});
 const mine=await get();assert.equal(mine.status,200);
 assert.equal(mine.headers.get('content-type'),'application/octet-stream');assert.equal(mine.headers.get('cache-control'),'private, no-store');
 assert.equal(mine.headers.get('content-disposition'),'attachment; filename="oshal-report-'+report.sessionDate+'.json"');
 assert.deepEqual(Buffer.from(await mine.arrayBuffer()),expected);
 const other=await get('someone-else');assert.equal(other.status,404);assert.equal(other.headers.get('content-disposition'),null);assert.doesNotMatch(await other.text(),/Synthetic desk/);
 const none=await get('none');assert.equal(none.status,401);assert.equal(none.headers.get('content-disposition'),null);
 const odd=await fetch(base+'/api/trading/paper/reports/'+encodeURIComponent("synthetic'saved")+'/download');assert.equal(odd.status,404);
});
