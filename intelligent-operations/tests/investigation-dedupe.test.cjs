/* CHANGE LOG: 1 | maintainer@emeraldcoastsystemsgroup.com | 1.9.13: guard the per-incident dedupe of automatic investigations through real SQL: the first alert starts one, a repeat of the same alert type, environment and resource id inside the person's window is recorded as deduped and linked to that ticket (no second ticket), a repeat after the window starts a new one, another resource or service is never deduped, the window comes from the worker setting (0 turns it off, a form save keeps it), an investigation started before 1.9.13 is matched through its delivery, and a person can still start deduped evidence by hand. */
'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {fixture,loadExperience}=require('./fixtures/intake.cjs'),{admit}=require('../routes/intake'),{publishPolicy,evaluateDelivery}=require('../routes/pipeline');
const {saveProcessingConfig,processingConfig}=require('../routes/processing-worker'),{capturePendingEvidence}=require('../routes/evidence-worker'),{autoInvestigate,DEDUPE_SECONDS}=require('../routes/auto-investigate'),{investigationRecords,prepareInvestigation}=require('../routes/investigations'),{example}=require('../ui/source-contract');

/** A person whose policy captures every firing alert, and a way to send one with a chosen resource. Scope is part of a symptom but not of the incident, so two scopes of one resource id are two evidences of one incident. */
async function setup(f){
 const owner='dedupe-'+randomUUID().slice(0,8),pool=f.caller(owner),source=loadExperience().sourceDefinition({name:'Dedupe',source:'urn:triagenorth:test:'+randomUUID(),environment:'test'});
 const detection=async(op,_o,input)=>op==='publish'?{revision:input.revision,count:input.rules.length,sealed:true}:{revision:input.revision,matches:[policy.policy.rules[0].id],total:1,complete:true};
 const policy=await publishPolicy(pool,detection,owner,source,{name:'Incident',window:{mode:'sliding',seconds:900},rules:[{name:'Firing',enabled:true,capture:true,query:{term:{status:'firing'}}}]},0);
 const send=async({id='pod-1',scope='cluster-a',alertType='ContainerRestartLoop',environment='test',service=null}={})=>{const event=example();event.id=randomUUID();event.source=source.source;event.data={...event.data,environment,alertType,resource:{kind:'kubernetes-pod',scope,id},...(service?{labels:{service}}:{})};const d=(await admit(pool,owner,source,event)).record;await evaluateDelivery(pool,detection,owner,d.id);};
 let revision=0;const config=async extra=>{const saved=await saveProcessingConfig(pool,owner,{enabled:true,captureEvidence:true,autoInvestigate:true,sourceIds:[source.id],batchSize:10,maxAttempts:3,retrySeconds:10,expectedRevision:revision,...extra},[source.id]);revision=saved.revision;return saved;};
 return {owner,pool,source,send,config,capture:()=>capturePendingEvidence(pool,owner)};
}
function port(){const tickets=new Map(),starts=[];return {tickets,starts,async createTicket(input){const id=randomUUID();tickets.set(id,{ticketId:id,ticketType:input.ticketType,status:'queued',revision:0});return {ticketId:id};},async getTicket(id){return tickets.get(id)||null;},async startTicket(id,input){starts.push({id,input});const t=tickets.get(id);t.status='running';t.revision++;return {status:'queued',ticket:{...t}};}};}
const items=async(ctx,owner)=>(await investigationRecords(ctx,owner)).items;

test('the first alert starts an investigation; a repeat inside the window is deduped and linked, with no second ticket',async()=>{
 const f=await fixture();try{const x=await setup(f),p=port(),ctx={pool:x.pool,ticketService:p};
  await x.config({});await x.send({scope:'cluster-a'});await x.capture();
  const first=await autoInvestigate(ctx,x.owner);assert.equal(first.started,1);assert.equal(first.deduped,0);
  const ticket=p.starts[0].id;
  await x.send({scope:'cluster-b'});await x.capture();
  const second=await autoInvestigate(ctx,x.owner);
  assert.equal(second.started,0);assert.equal(second.deduped,1);assert.deepEqual(second.results.map(r=>[r.state,r.dedupeOf]),[['deduped',ticket]]);
  assert.equal(p.tickets.size,1,'no ticket for the repeat');assert.equal(p.starts.length,1);
  const deduped=(await items(ctx,x.owner)).find(i=>i.state==='deduped');
  assert.equal(deduped.dedupeOf,ticket,'it names the investigation it repeats');assert.equal(deduped.ticketId,undefined);assert.equal(deduped.trigger,'scheduled-tick');
  assert.equal(deduped.alertKey,JSON.stringify(['ContainerRestartLoop','test','pod-1']));
  assert.equal((await autoInvestigate(ctx,x.owner)).results.length,0,'deduped evidence leaves the pending list');
 }finally{await f.close();}
});
test('a repeat after the window starts a new investigation',async()=>{
 const f=await fixture();try{const x=await setup(f),p=port(),ctx={pool:x.pool,ticketService:p};
  await x.config({});assert.equal(DEDUPE_SECONDS,3600,'an hour unless the person says otherwise');
  await x.send({scope:'cluster-a'});await x.capture();assert.equal((await autoInvestigate(ctx,x.owner)).started,1);
  await x.send({scope:'cluster-b'});await x.capture();
  const later=await autoInvestigate(ctx,x.owner,()=>Date.now()+DEDUPE_SECONDS*1000+1000);
  assert.equal(later.started,1);assert.equal(later.deduped,0);assert.equal(p.tickets.size,2);
 }finally{await f.close();}
});
test('another resource, alert type or service is never deduped, and a repeat in one tick finds the first',async()=>{
 const f=await fixture();try{const x=await setup(f),p=port(),ctx={pool:x.pool,ticketService:p};
  await x.config({});
  await x.send({id:'pod-1'});await x.send({id:'pod-2'});await x.capture();
  assert.equal((await autoInvestigate(ctx,x.owner)).started,2,'two resources, two investigations');
  await x.send({id:'pod-1',alertType:'OOMKilled'});await x.capture();
  assert.equal((await autoInvestigate(ctx,x.owner)).started,1,'another alert type is another incident');
  await x.send({id:'pod-1',service:'kernel'});await x.send({id:'pod-1',service:'account-runtime'});await x.capture();
  assert.equal((await autoInvestigate(ctx,x.owner)).started,2,'another service on the same resource is another incident, as intake keeps it its own symptom');
  await x.send({id:'pod-3',scope:'cluster-a'});await x.send({id:'pod-3',scope:'cluster-b'});await x.capture();
  const same=await autoInvestigate(ctx,x.owner);assert.deepEqual(same.results.map(r=>r.state),['started','deduped'],'the second of one tick finds the first');
  assert.equal(p.tickets.size,6);
 }finally{await f.close();}
});
test('the window is the person\'s setting: 0 turns it off, a short one lets a later repeat start, and a form save keeps it',async()=>{
 const f=await fixture();try{const x=await setup(f),p=port(),ctx={pool:x.pool,ticketService:p};
  await assert.rejects(x.config({investigationDedupeSeconds:-1}),{status:400});await assert.rejects(x.config({investigationDedupeSeconds:86401}),{status:400});await assert.rejects(x.config({investigationDedupeSeconds:'60'}),{status:400});
  await x.config({investigationDedupeSeconds:0});
  await x.send({scope:'cluster-a'});await x.send({scope:'cluster-b'});await x.capture();
  assert.equal((await autoInvestigate(ctx,x.owner)).started,2,'off: every evidence starts');
  await x.config({investigationDedupeSeconds:60});
  await x.config({});assert.equal((await processingConfig(x.pool,x.owner)).investigationDedupeSeconds,60,'a save that does not name it keeps it');
  await x.send({scope:'cluster-c'});await x.capture();
  assert.equal((await autoInvestigate(ctx,x.owner,()=>Date.now()+61000)).started,1,'past a 60-second window it starts');
  await x.send({scope:'cluster-d'});await x.capture();
  assert.equal((await autoInvestigate(ctx,x.owner)).deduped,1,'inside it, it does not');
 }finally{await f.close();}
});
test('an investigation started before 1.9.13 is matched through its delivery, and a person can still start deduped evidence',async()=>{
 const f=await fixture();try{const x=await setup(f),p=port(),ctx={pool:x.pool,ticketService:p};
  await x.config({});await x.send({scope:'cluster-a'});await x.capture();await autoInvestigate(ctx,x.owner);
  // 1.9.12 kept no alert key on the row.
  const [row]=(await x.pool.query('SELECT id, record FROM operations_investigations WHERE user_sub=$1',[x.owner])).rows;const {alertKey,...older}=row.record;assert.ok(alertKey);
  await x.pool.query('UPDATE operations_investigations SET record=$3 WHERE user_sub=$1 AND id=$2',[x.owner,row.id,JSON.stringify(older)]);
  await x.send({scope:'cluster-b'});await x.capture();
  const repeat=await autoInvestigate(ctx,x.owner);assert.deepEqual(repeat.results.map(r=>[r.state,r.dedupeOf]),[['deduped',older.ticketId]]);
  const deduped=(await items(ctx,x.owner)).find(i=>i.state==='deduped');
  const prepared=await prepareInvestigation(ctx,x.owner,deduped.id);
  assert.equal(prepared.ticket.status,'queued','the person\'s start opens its own ticket');assert.notEqual(prepared.ticketId,older.ticketId);assert.equal(prepared.dedupedOf,older.ticketId,'and the row keeps what it repeated');
  assert.equal(p.tickets.size,2);
 }finally{await f.close();}
});
