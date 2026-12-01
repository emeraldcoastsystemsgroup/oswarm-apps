/* CHANGE LOG: 1 | maintainer@emeraldcoastsystemsgroup.com | 1.9.13: guard the tick's deadline and its per-item cost through real SQL. On Roger's production kernel (2026-11-30, 23:25-23:39Z) every Operations tick passed 60 s with the runtime to itself: one evaluation or capture took 10-30 s, the tick kept starting them until 25 s, and a tick cut at 60 s loses the item it was on, so the same backlog was started and lost every minute. A tick handed a backlog it cannot finish ends inside its budget with the rest left for the next tick, the backlog drains over ticks with each delivery decided and captured once; a worker evaluation reads its decision once and a pass reads a source's binding and policy once; a capture's write transaction loads neither the deliveries nor the topology, which a pass reads once whatever the number of captures. */
'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {fixture,loadExperience}=require('./fixtures/intake.cjs'),{admit}=require('../routes/intake'),{publishPolicy}=require('../routes/pipeline');
const {saveProcessingConfig,processPending}=require('../routes/processing-worker'),{saveScan}=require('../routes/topology-store'),{installationScan}=require('../routes/installations'),{capturePendingEvidence}=require('../routes/evidence-worker'),{processingTick,pace}=require('../routes/processing-tick'),{example}=require('../ui/source-contract');

const CONTROL=new Set(['BEGIN','COMMIT','ROLLBACK']);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
/** A person with captured evidence on, n admitted host alerts on distinct hosts, an engine that takes `slow` ms per match, and every statement grouped by the transaction it ran in. */
async function setup(f,n,slow=0){
 const owner='tick-'+randomUUID().slice(0,8),groups=[];let current=null,recording=false;
 const pool=f.caller(owner,async(when,q)=>{if(!recording||when!=='before')return;if(q==='BEGIN'){current=[];return;}if(CONTROL.has(q)){if(current)groups.push(current);current=null;return;}(current||(groups.push([q]),null))?.push(q);});
 const source=loadExperience().sourceDefinition({name:'Budget',source:'urn:triagenorth:test:'+randomUUID(),environment:'test'});
 const engine=async(op,_o,input)=>{if(op==='publish')return {revision:input.revision,count:input.rules.length,sealed:true};await sleep(slow);return {revision:input.revision,matches:[policy.policy.rules[0].id],total:1,complete:true};};
 const policy=await publishPolicy(pool,engine,owner,source,{name:'Incident',window:{mode:'sliding',seconds:900},rules:[{name:'Firing',enabled:true,capture:true,query:{term:{status:'firing'}}}]},0);
 await saveProcessingConfig(pool,owner,{enabled:true,captureEvidence:true,sourceIds:[source.id],batchSize:10,maxAttempts:3,retrySeconds:10,expectedRevision:0},[source.id]);
 for(let i=0;i<n;i++){const e=example();e.id=randomUUID();e.source=source.source;e.data={...e.data,environment:'test',resource:{kind:'host',scope:'site',id:'host-'+i}};await admit(pool,owner,source,e);}
 const states=async()=>(await f.inspect.query('SELECT state, record FROM operations_processing WHERE user_sub=$1',[owner])).rows;
 const count=async table=>(await f.inspect.query('SELECT count(*)::int AS n FROM '+table+' WHERE user_sub=$1',[owner])).rows[0].n;
 const record=async run=>{groups.length=0;recording=true;try{return await run();}finally{recording=false;}};
 return {owner,pool,engine,source,states,count,record,groups};
}
/** Budgets fifty times smaller than production's (evaluations end by 20 s, captures by 30 s, an unknown item is 8 s), so the test runs in seconds. */
const LIMITS={evaluation:{end:400,firstBy:240,max:10},capture:{end:600,firstBy:400,max:2},itemMs:160};

test('a tick handed a backlog it cannot finish ends inside its budget, and the backlog drains over ticks, each delivery decided and captured once',async()=>{
 const f=await fixture();try{
  // Each evaluation takes 150 ms of engine time. The step soft limit alone (2 s here, 25 s on production before 1.9.13) let a tick start item after item until it ran past its deadline.
  const x=await setup(f,9,150),ctx={pool:x.pool};
  const begun=Date.now(),first=await processingTick(ctx,x.engine,x.owner,async()=>[x.source],2000,LIMITS),took=Date.now()-begun;
  assert.ok(first.body.evaluated>=1&&first.body.evaluated<=3,'one to three evaluations, not the nine pending: '+first.body.evaluated);
  assert.ok(took<LIMITS.capture.end+400,'the tick ends within its budget and one item: '+took+' ms');
  assert.ok((await x.states()).some(r=>r.state==='pending'),'the rest waits for the next tick');
  for(let i=0;i<20&&(await x.states()).some(r=>['pending','evidence-pending','evaluating'].includes(r.state));i++)await processingTick(ctx,x.engine,x.owner,async()=>[x.source],2000,LIMITS);
  const rows=await x.states();
  assert.deepEqual([...new Set(rows.map(r=>r.state))],['evidence-captured'],'every delivery decided and captured');
  assert.ok(rows.every(r=>r.record.processing.attempts===1&&r.record.captureProcessing.attempts===1),'none twice, none lost to a cut tick');
  assert.equal(await x.count('operations_filter_decisions'),9);assert.equal(await x.count('operations_telemetry_packets'),9);
 }finally{await f.close();}
});
test('the first item of a step starts even when its estimate overshoots, so a slow backlog still moves',()=>{
 const begun=Date.now(),p=pace('slow-'+randomUUID(),'evaluation',begun,LIMITS);
 p.spent(10000);assert.equal(p.may(0),true,'the first, inside firstBy');assert.equal(p.may(1),false,'a second would not end in time');
 const late=pace('late-'+randomUUID(),'capture',begun-LIMITS.capture.firstBy-1,LIMITS);late.spent(10000);assert.equal(late.may(0),false,'past firstBy nothing starts');
 const fast=pace('fast-'+randomUUID(),'capture',begun,LIMITS);fast.spent(1);assert.equal(fast.may(1),true);assert.equal(fast.may(2),false,'at most max a tick');
});
test('a worker evaluation reads its decision once, and a pass reads a source\'s binding and policy once',async()=>{
 const f=await fixture();try{
  const x=await setup(f,3);
  await x.record(()=>processPending(x.pool,x.engine,x.owner));
  const all=x.groups.flat();
  assert.equal(all.filter(q=>/^SELECT record FROM operations_filter_decisions/.test(q)).length,3,'once per delivery, inside its transaction (1.9.12: twice)');
  assert.equal(all.filter(q=>/FROM operations_policy_bindings WHERE user_sub=\$1 AND id=\$2$/.test(q)).length,1,'the binding once per pass; its revision is still checked under lock in each transaction');
  assert.equal(all.filter(q=>/FROM operations_policies /.test(q)).length,1,'the policy once per pass');
  assert.equal(all.filter(q=>/FOR UPDATE/.test(q)&&/operations_policy_bindings/.test(q)).length,3);
 }finally{await f.close();}
});
test('a capture\'s write transaction loads neither the deliveries nor the topology, and a pass reads the topology once',async()=>{
 const f=await fixture();try{
  const x=await setup(f,4);
  await saveScan(x.pool,x.owner,x.source,installationScan(x.source,{scope:'site',resourceId:'host-0',readings:{}},'healthy',new Date(Date.now()-60000).toISOString()));
  await processPending(x.pool,x.engine,x.owner);
  const result=await x.record(()=>capturePendingEvidence(x.pool,x.owner));assert.equal(result.captured,4);
  const writes=x.groups.filter(g=>g.some(q=>/^(INSERT|UPDATE)/.test(q)));
  assert.equal(writes.length,4,'one write transaction per capture');
  for(const g of writes)assert.deepEqual(g.filter(q=>/operations_(deliveries|topology_scans)/.test(q)),[],'no whole deliveries or topology table in a write transaction');
  assert.equal(x.groups.flat().filter(q=>/operations_topology_scans/.test(q)).length,2,'the topology is read once a pass (index and scans), not twice per capture');
  const packets=(await f.inspect.query('SELECT record FROM operations_telemetry_packets WHERE user_sub=$1',[x.owner])).rows.map(r=>r.record);
  const host0=packets.find(p=>p.resource.id==='host-0');assert.equal(host0.inventory.status,'recorded','the inventory facts still come from the recorded topology');assert.equal(host0.inventory.asset.kind,'host');
  assert.ok(packets.filter(p=>p.resource.id!=='host-0').every(p=>p.inventory.status==='not-in-recorded-inventory'));
  const work=new Map((await f.inspect.query("SELECT id, record->'reduction'->>'workId' AS w FROM operations_processing WHERE user_sub=$1",[x.owner])).rows.map(r=>[r.w,r.id]));
  assert.ok(packets.every(p=>p.deliveryId===work.get(p.id)),'each packet carries its own delivery');
 }finally{await f.close();}
});
