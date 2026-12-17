'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {chromium}=require(path.resolve(__dirname,'../../scripts/toolchain/node_modules/playwright'));
const UI=path.resolve(__dirname,'../tools/ui'),NOW=new Date('2026-11-12T18:50:00Z');
const FILES=['native-account-status.js','native-account-controls.js','native-account-management.js'];
const STYLES=fs.readFileSync(path.resolve(UI,'../trading.html'),'utf8').match(/<style>([\s\S]*?)<\/style>/)[1];
function fixture(stale){
 const account={accountId:'synthetic-account',connectionKey:'synthetic-connection',strategyId:'synthetic-strategy',label:'Synthetic account',kind:'live',equity:10000,cash:0,constraints:{group:'taxable-cash'}};
 const receipt={...account,observedAt:stale?'2026-10-30T18:49:45Z':'2026-11-12T18:49:45Z',status:'aligned',accountEquity:10000,
  signal:{signalAsOf:'2026-11-11',decisionAsOf:'2026-10-30',evidenceThrough:'2026-10-30',targets:[{symbol:'BIL',weightPct:100}]},
  positions:[{symbol:'ABC',qty:20,marketValue:5000},{symbol:'BIL',qty:50,marketValue:5000}],workingOrders:[],brokerOrders:[],
  automation:stale?{status:'cycle-completed'}:{status:'waiting-for-position-review',deferred:[{blockers:[{message:'Synthetic holding needs review.'}]}]}};
 const watch={...account,enabled:true,automatedTrading:true,authority:{active:true,status:'active'},lastRunAt:receipt.observedAt,lastReceipt:receipt};
 return {account,watch};
}
function boot(stale){
 return `const sample=${JSON.stringify(fixture(stale))},main=document.getElementById('main');
 const esc=value=>String(value==null?'':value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const money=value=>'$'+Number(value).toFixed(2);
 const research={strategies:[{id:'synthetic-strategy',name:'Synthetic monthly strategy',config:{modelVersion:2}}]},schedule={status:'active',nextRunAt:'2026-11-12T18:51:00Z'},windowInfo={latestCompletedSession:'2026-11-11'};
 document.getElementById('roster').innerHTML=nativeAccountRoster({accounts:[sample.account],researchWindow:windowInfo},research,{watches:[sample.watch]},null,schedule);
 main.innerHTML=nativeStrategyPanel(sample.account,research.strategies[0],null,sample.watch,research,{watches:[sample.watch]},schedule,null,true,windowInfo);`;
}
async function server(t){
 const requests=[],app=http.createServer((req,res)=>{
  requests.push(req.method+' '+req.url);const url=new URL(req.url,'http://fixture');
  res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'");
  if(req.method!=='GET'){res.writeHead(405).end();return;}
  if(FILES.includes(url.pathname.slice(1))){res.setHeader('Content-Type','text/javascript; charset=utf-8');res.end(fs.readFileSync(path.join(UI,url.pathname.slice(1))));return;}
  if(url.pathname==='/boot.js'){res.setHeader('Content-Type','text/javascript; charset=utf-8');res.end(boot(url.searchParams.has('stale')));return;}
  res.setHeader('Content-Type','text/html; charset=utf-8');res.end('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>'+STYLES+'</style><div class="page"><div id="roster"></div><main id="main"></main></div>'+FILES.map(file=>'<script src="/'+file+'"></script>').join('')+'<script src="/boot.js'+(url.searchParams.has('stale')?'?stale':'')+'"></script>');
 });
 await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>app.close(resolve)));
 return {base:'http://127.0.0.1:'+app.address().port,requests};
}
test('desktop and phone show the actual dated account outcome and holdings without activating anything',async t=>{
 const h=await server(t),browser=await chromium.launch();t.after(()=>browser.close());
 for(const width of [1440,412]){
  const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(5000);
  await page.clock.setFixedTime(NOW);await page.goto(h.base);const story=page.getByRole('region',{name:'Account activity status'});
  assert.deepEqual(errors,[]);
  await story.waitFor();assert.match(await story.innerText(),/Review blocked/);assert.match(await story.innerText(),/Some positions need review/);
  assert.match(await story.innerText(),/Setting: Armed · Live approval: Active · Schedule: active/);
  assert.equal(await story.locator('time[datetime="2026-11-12T18:49:45Z"]').count(),2);
  const rows=await story.locator('tbody tr').allTextContents();assert.deepEqual(rows,['ABC0.00%50.00%20','BIL100.00%50.00%50']);
  assert.match(await page.locator('#roster').innerText(),/Latest account check/i);assert.match(await page.locator('#roster').innerText(),/Review blocked/);
  assert.equal(await page.getByRole('button',{name:'Live approval is active',exact:true}).isDisabled(),true);
  assert.doesNotMatch(await story.innerText(),/Parked|Live trading is active/);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.deepEqual(errors,[]);
  await page.goto(h.base+'/?stale');await story.waitFor();assert.match(await story.innerText(),/Status unknown/);assert.match(await story.innerText(),/not verified current/);
  assert.equal(await story.locator('time[datetime="2026-10-30T18:49:45Z"]').count(),2);await page.close();
 }
 assert.deepEqual(h.requests.filter(line=>!line.startsWith('GET ')),[]);
});
