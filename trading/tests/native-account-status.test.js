'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const Status=require('../tools/ui/native-account-status');
const NOW=Date.parse('2026-11-12T18:50:00Z');
function fixture(){
 const account={accountId:'fixture-account',connectionKey:'fixture-connection',strategyId:'fixture-strategy',label:'Synthetic brokerage',kind:'live'};
 const receipt={...account,observedAt:'2026-11-12T18:49:45Z',accountEquity:10000,reportedCash:0,status:'aligned',
  positions:[{symbol:'BIL',qty:100,marketValue:10000}],workingOrders:[],brokerOrders:[],
  signal:{signalAsOf:'2026-11-11',decisionAsOf:'2026-10-30',evidenceThrough:'2026-10-30',targets:[{symbol:'BIL',weightPct:100}]}};
 const watch={...account,enabled:true,automatedTrading:true,authority:{active:true,status:'active'},lastRunAt:receipt.observedAt,lastReceipt:receipt};
 return {account,watch,schedule:{status:'active',nextRunAt:'2026-11-12T18:51:00Z'},latestSession:'2026-11-11',now:NOW};
}
test('a current monthly decision can be old while its completed-session check is current',()=>{
 const f=fixture(),model=Status.live(f);
 assert.equal(model.label,'Aligned');assert.equal(model.receiptFresh,true);
 assert.equal(model.decisionAsOf,'2026-10-30');assert.equal(model.signalAsOf,'2026-11-11');
 assert.deepEqual(model.comparison,[{symbol:'BIL',targetPct:100,heldPct:100,quantity:100}]);
 const html=Status.html(model);assert.match(html,/Target weight/);assert.match(html,/Held weight/);
 assert.match(html,/2026-11-12T18:49:45Z/);assert.match(html,/Setting: Armed · Live approval: Active · Schedule: active/);
 assert.doesNotMatch(html,/Parked|profit.*\$/i);
});
test('armed, monitoring and approval-required are distinct from verified execution',()=>{
 const f=fixture();delete f.watch.lastReceipt;
 assert.equal(Status.live(f).label,'Armed');
 f.watch.automatedTrading=false;f.watch.authority={active:false,status:'not-enabled'};
 assert.equal(Status.live(f).label,'Monitoring');
 f.watch.automatedTrading=true;f.watch.authority={active:false,status:'expired'};
 assert.equal(Status.live(f).label,'Review blocked');assert.match(Status.live(f).detail,/expired/);
});
test('the actual latest failure cannot be hidden by a previous aligned receipt or an active schedule',()=>{
 const f=fixture();f.watch.lastError='Connected account roster could not be read';
 f.watch.lastRunAt='2026-11-12T18:49:59Z';
 const model=Status.live(f);assert.equal(model.label,'Review blocked');assert.match(model.detail,/roster could not be read/);
 assert.match(Status.html(model),/2026-11-12T18:49:59Z/);assert.match(Status.html(model),/2026-11-12T18:49:45Z/);
 f.watch.lastRunAt='2026-11-12T18:48:00Z';assert.equal(Status.live(f).label,'Aligned','an older failure cannot replace the newer successful receipt');
});
test('a live receipt retains position review blockers and the exact targets alongside actual holdings',()=>{
 const f=fixture();f.watch.lastReceipt.automation={status:'waiting-for-position-review',deferred:[{blockers:[{message:'Synthetic holding needs review.'}]}]};
 f.watch.lastReceipt.positions=[{symbol:'ABC',qty:20,marketValue:5000},{symbol:'BIL',qty:50,marketValue:5000}];
 const model=Status.live(f);assert.equal(model.label,'Review blocked');assert.match(model.detail,/positions need review/);
 assert.deepEqual(model.reasons,['Synthetic holding needs review.']);
 assert.deepEqual(model.comparison,[{symbol:'ABC',targetPct:0,heldPct:50,quantity:20},{symbol:'BIL',targetPct:100,heldPct:50,quantity:50}]);
});
test('broker orders pending are not fills; a quiet aligned check is not a claim of trading or parking',()=>{
 const f=fixture();f.watch.lastReceipt.workingOrders=[{orderId:'fixture-order',status:'WORKING'}];
 assert.equal(Status.live(f).label,'Order pending');assert.match(Status.live(f).detail,/not a confirmed fill/);
 f.watch.lastReceipt.workingOrders=[];assert.equal(Status.live(f).label,'Aligned');
});
test('a completed cycle with mismatched holdings does not establish alignment',()=>{
 const f=fixture();f.watch.lastReceipt.positions[0].marketValue=5000;
 for(const [status,label] of [['cycle-completed','Cycle complete'],['cycle-completed-with-exceptions','Cycle complete with exceptions']]){
  f.watch.lastReceipt.automation={status};const model=Status.live(f);
  assert.equal(model.label,label);assert.equal(model.comparison[0].heldPct,50);assert.doesNotMatch(Status.html(model),/Aligned/);
 }
});
test('calendar proof and a strict boolean approval are required for a current outcome',()=>{
 const f=fixture();delete f.latestSession;assert.equal(Status.live(f).label,'Status unknown');assert.equal(Status.live(f).receiptFresh,false);
 f.latestSession='2026-11-11';for(const active of ['false','true',1]){
  f.watch.authority.active=active;assert.equal(Status.live(f).label,'Review blocked');assert.notEqual(Status.live(f).approval,'Active');
 }
});
test('malformed receipt arrays fail closed rather than crash the account page',()=>{
 for(const change of [
  r=>{r.positions={symbol:'ABC'};},r=>{r.signal.targets=[null];},r=>{r.workingOrders='orders';},
  r=>{r.automation={status:'aligned',blockers:{message:'bad shape'}};},
  r=>{r.automation={status:'aligned',deferred:[null]};},r=>{r.proposal={blockers:'bad shape'};},
 ]){
  const f=fixture();change(f.watch.lastReceipt);const model=Status.live(f);
  assert.equal(model.label,'Status unknown');assert.doesNotThrow(()=>Status.html(model));
 }
});
test('paused configuration and inactive schedules do not read as running',()=>{
 const f=fixture();f.watch.enabled=false;assert.equal(Status.live(f).label,'Paused');
 f.watch.enabled=true;f.schedule.status='suspended';f.schedule.reason='owner_paused';
 assert.equal(Status.live(f).label,'Paused');assert.match(Status.live(f).detail,/owner_paused/);
 f.schedule=null;assert.equal(Status.live(f).label,'Status unknown');
});
test('stale, future and missing check timestamps and signal sessions never establish a current outcome',()=>{
 for(const observedAt of ['2026-11-12T18:00:00Z','2026-11-12T19:00:00Z',null,'invalid']){
  const f=fixture();f.watch.lastReceipt.observedAt=observedAt;
  assert.equal(Status.live(f).label,'Status unknown');assert.equal(Status.live(f).receiptFresh,false);
 }
 for(const signalAsOf of ['2026-10-30',null]){
  const f=fixture();f.watch.lastReceipt.signal.signalAsOf=signalAsOf;
  assert.equal(Status.live(f).label,'Status unknown');
 }
});
test('wrong account, connection or strategy receipts cannot provide targets or a successful outcome',()=>{
 for(const patch of [{accountId:'other'},{connectionKey:'other'},{strategyId:'other'}]){
  const f=fixture();Object.assign(f.watch.lastReceipt,patch);
  const model=Status.live(f);assert.equal(model.label,'Status unknown');assert.deepEqual(model.comparison,[]);
 }
 const f=fixture();f.watch.accountId='other';assert.deepEqual(Status.live(f).comparison,[]);
 f.watch.accountId=f.account.accountId;f.account.strategyId='replacement';assert.equal(Status.live(f).label,'Review blocked');
 f.account.strategyId=null;assert.equal(Status.live(f).label,'Review blocked');
});
test('unknown values and missing configuration are retained as unknown rather than zero or stopped',()=>{
 const f=fixture();delete f.watch.lastReceipt.accountEquity;delete f.watch.lastReceipt.positions;
 f.watch.lastReceipt.signal.targets[0].weightPct=null;
 assert.deepEqual(Status.live(f).comparison,[{symbol:'BIL',targetPct:null,heldPct:null,quantity:null}]);
 assert.match(Status.html(Status.live(f)),/<td>Unknown<\/td>/);
 delete f.watch.enabled;assert.equal(Status.live(f).label,'Status unknown');
 assert.equal(Status.live().label,'Status unknown');
});
test('account status rendering escapes source strings and performs no I/O',()=>{
 const f=fixture();f.watch.lastError='<img src=x onerror=bad>';const model=Status.live(f);
 const before=JSON.stringify(f),html=Status.html(model);assert.match(html,/&lt;img/);assert.doesNotMatch(html,/<img/);
 assert.equal(JSON.stringify(f),before);assert.match(Status.html(model,{compact:true}),/Last check/);
});
test('the shipped account dashboard keeps the actual failure and last-check date on its tile',async()=>{
 const f=fixture(),tile={...f.account,nativeReadOnly:true},reads=[];let painted;
 f.watch.lastError='Synthetic account source unavailable';
 const context=vm.createContext({NativeAccountStatus:Status,ACCT_TILES:[tile],stale:()=>false,$:()=>({}),
  sameNativeAccount:(a,b)=>a.accountId===b.accountId&&a.connectionKey===b.connectionKey,
  nativeProtectionLabel:()=> 'Unavailable',paperScheduleRow:async()=>f.schedule,paintTiles:tiles=>{painted=tiles;},
  api:async route=>{reads.push(route);if(route==='/portfolio')return{accounts:[f.account],researchWindow:{latestCompletedSession:f.latestSession}};
   if(route==='/portfolio/management')return{watches:[f.watch]};return{policies:[]};}});
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../tools/ui/native-account-details.js'),'utf8')+'\nglobalThis.run=loadNativeDashboardState;',context);
 await context.run(1);assert.match(painted[0].executionLabel,/Review blocked.*Synthetic account source unavailable.*Last check/);
 assert.deepEqual(reads,['/portfolio','/portfolio/management','/portfolio/backstops']);
});
