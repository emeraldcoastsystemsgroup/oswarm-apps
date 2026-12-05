/* CHANGE LOG: 3 | maintainer@emeraldcoastsystemsgroup.com | Guard enabled discovery requiring all four fields (sourceId, namespace, scope, account), refusing discarded source objects on save and during runDiscovery without reading, and per-user isolation of previousSourceUri scan history in PostgreSQL. */
/* CHANGE LOG: 2 | maintainer@emeraldcoastsystemsgroup.com | Guard missing-source discovery hint when exactly one undiscarded source shares the same source URI (from saved scans, discarded store rows, or saved discovery config) without auto-switching, generic fallback on 0 or 2+ matches, and disabling discovery with cleared fields. */
/* CHANGE LOG: 1 | maintainer@emeraldcoastsystemsgroup.com | Guard scheduled live discovery: the server scan builder stays identical to the Systems panel's; the setting is validated and revision-checked; the tick reads through kernel connector.read (reads only, the chosen account and namespace) once per interval even with concurrent ticks, saves a live scan that keeps the collector's routes, and records a refused read without retrying it. */
'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {fixture,loadExperience}=require('./fixtures/intake.cjs'),{scan}=require('../experience/live-cluster.js');
const {liveScan,discoveryConfig,saveDiscoveryConfig,runDiscovery}=require('../routes/discovery.js'),{saveScan,readGraph}=require('../routes/topology-store.js');
const AT='2026-10-23T03:10:00.123456789+00:00';
// Row shapes exactly as crates/oshald/src/kubernetes/list.rs returns them.
const node=(i,extra={})=>({uid:'node-uid-'+i,name:'worker-'+i,ready:'True',pressure:[],unschedulable:false,roles:i?[]:['control-plane'],internalIp:'10.0.0.'+i,capacity:{cpu:'4',memory:'8Gi',pods:'110'},allocatable:{cpu:'4',memory:'8Gi',pods:'110'},kubelet:'v1.37.0',os:'Debian',runtime:'containerd://2.1',architecture:'amd64',...extra});
const pod=(i,nodeName)=>({uid:'pod-uid-'+i,name:'api-'+i,namespace:'operations-demo',phase:'Running',node:nodeName,ready:'True',restarts:0,owner:'ReplicaSet',ownerName:'api-69f6'});
const deployment={uid:'dep-uid-1',name:'api',namespace:'operations-demo',replicas:2,ready:2,available:2,available_condition:'True'};

test('the server scan builder is the Systems panel builder',()=>{
 const nodes=[node(0),node(1,{pressure:['DiskPressure']}),node(2,{ready:'Unknown'})],pods=[pod(1,'worker-1'),pod(2,'gone')];
 for(const args of [['c','operations-demo',nodes,pods,[deployment],AT],['c','operations-demo',nodes,[],[],AT,true],['c','ns',nodes,Array.from({length:400},(_,i)=>pod(i,'worker-'+(i%3))),[deployment],AT]])
  assert.deepEqual(liveScan(...args),scan(...args));
});

test('the tick reads once per interval through connector.read, saves a live scan and records a refusal',async()=>{
 const f=await fixture();
 try{
  const pool=f.caller('alice'),source=loadExperience().sourceDefinition({name:'lab',environment:'lab',source:'https://kubernetes.lab.example/clusters/operations-lab'}),sources=[source];
  await saveScan(pool,'alice',source,{scanId:'collector-1',collectionId:'cluster-uid/operations-demo',observedAt:'2026-10-23T03:00:00.000Z',complete:true,assets:[{provider:'kubernetes',scope:'cluster-uid',kind:'cluster',nativeId:'cluster-uid',name:'operations-lab',health:'healthy'},{provider:'kubernetes',scope:'cluster-uid',kind:'service',nativeId:'svc-1',name:'api',health:'healthy'},{provider:'kubernetes',scope:'cluster-uid',kind:'workload',nativeId:'wl-1',name:'api',health:'healthy'}],relationships:[{from:{provider:'kubernetes',scope:'cluster-uid',kind:'service',nativeId:'svc-1'},to:{provider:'kubernetes',scope:'cluster-uid',kind:'workload',nativeId:'wl-1'},type:'ROUTES_TO',evidence:'collector'}]});
  const calls=[];let refuse=false;
  const ctx={pool,intent:async(name,input)=>{calls.push({name,input});await new Promise(r=>setTimeout(r,5));if(refuse)throw Error('refused: that connection to kubernetes is not yours to use');
   const items={'kubernetes-list-nodes':[node(0),node(1)],'kubernetes-list-pods':[pod(1,'worker-1'),pod(2,'worker-0')],'kubernetes-list-deployments':[deployment]}[input.operation];
   return {transport:'native_kubernetes',operation:input.operation,observedAt:AT,items,truncated:false,limit:500,executionAuthorized:false};}};
  assert.deepEqual(await runDiscovery(ctx,'alice',sources),{enabled:false},'off until the person turns it on');assert.equal(calls.length,0);

  const good={enabled:true,account:'primary',sourceId:source.id,scope:'cluster-uid',namespace:'operations-demo',intervalMinutes:15,expectedRevision:0},ids=[source.id];
  for(const bad of [{...good,intervalMinutes:1},{...good,namespace:'Not A Label'},{...good,sourceId:'someone-else'},{...good,account:''},{...good,execute:true}])
   await assert.rejects(saveDiscoveryConfig(pool,'alice',bad,ids),e=>e.status===400);
  const saved=await saveDiscoveryConfig(pool,'alice',good,ids);assert.equal(saved.revision,1);
  await assert.rejects(saveDiscoveryConfig(pool,'alice',good,ids),e=>e.status===409,'a stale revision is refused');

  let now=Date.parse('2026-10-23T03:10:00Z');const clock=()=>now;
  const [first,second]=await Promise.all([runDiscovery(ctx,'alice',sources,clock),runDiscovery(ctx,'alice',sources,clock)]);
  const ran=[first,second].filter(r=>r.due);assert.equal(ran.length,1,'concurrent ticks read once');assert.equal(ran[0].state,'saved');assert.equal(ran[0].assets,5);
  assert.deepEqual(calls.map(c=>[c.name,c.input.connector,c.input.operation,c.input.account,c.input.input]),[
   ['connector.read','kubernetes','kubernetes-list-nodes','primary',{}],
   ['connector.read','kubernetes','kubernetes-list-pods','primary',{namespace:'operations-demo'}],
   ['connector.read','kubernetes','kubernetes-list-deployments','primary',{namespace:'operations-demo'}]]);
  const graph=await readGraph(pool,'alice');
  assert.equal(graph.assets.filter(a=>a.kind==='node').length,2);assert.equal(graph.relationships.filter(e=>e.type==='RUNS_ON').length,2);
  assert.ok(graph.relationships.some(e=>e.type==='ROUTES_TO'),'the collector\'s routes survive a scheduled live scan');

  now+=5*60000;assert.equal((await runDiscovery(ctx,'alice',sources,clock)).due,false,'not again within the interval');assert.equal(calls.length,3);
  now+=11*60000;refuse=true;const refused=await runDiscovery(ctx,'alice',sources,clock);
  assert.equal(refused.state,'refused');assert.equal(calls.length,4,'a refused read stops at the first call');
  const after=await discoveryConfig(pool,'alice');assert.equal(after.lastResult.state,'refused');assert.match(after.lastResult.error,/not yours/);
  assert.equal((await runDiscovery(ctx,'alice',sources,clock)).due,false,'a refusal waits for the next interval');

  assert.equal((await runDiscovery({pool},'alice',sources,()=>now+3600000)).available,false,'no kernel read port, no read');
  await saveDiscoveryConfig(pool,'alice',{...good,enabled:false,expectedRevision:1},ids);now+=3600000;
  assert.deepEqual(await runDiscovery(ctx,'alice',sources,clock),{enabled:false});assert.equal(calls.length,4);
  assert.deepEqual(await discoveryConfig(pool,'bob'),{enabled:false,account:'primary',sourceId:null,scope:null,namespace:null,intervalMinutes:15,revision:0},'another person sees only their own setting');
 }finally{await f.close();}
});

test('a forced read happens inside the interval, and a long live history still reconstructs from the latest complete scan',async()=>{
 const f=await fixture();
 try{const pool=f.caller('carol'),source=loadExperience().sourceDefinition({name:'lab',environment:'lab',source:'https://kubernetes.lab.example/clusters/operations-lab'}),sources=[source];
  let reads=0;const ctx={pool,intent:async(_name,input)=>{reads++;return {observedAt:new Date().toISOString(),items:input.operation==='kubernetes-list-nodes'?[node(0)]:[],truncated:false};}};
  await saveDiscoveryConfig(pool,'carol',{enabled:true,account:'primary',sourceId:source.id,scope:'cluster-uid',namespace:'operations-demo',intervalMinutes:60,expectedRevision:0},[source.id]);
  assert.equal((await runDiscovery(ctx,'carol',sources)).state,'saved');assert.equal(reads,3);
  assert.equal((await runDiscovery(ctx,'carol',sources)).due,false,'not due within the interval');
  assert.equal((await runDiscovery(ctx,'carol',sources,Date.now,true)).state,'saved','new alerts force a read');assert.equal(reads,6);
  // 250 complete live scans of one collection: far past the 200-scan budget, still one current graph.
  for(let i=0;i<250;i++)await saveScan(pool,'carol',source,liveScan('cluster-uid','history',[node(i%3)],[],[],new Date(Date.UTC(2026,9,23,0,0,i)).toISOString()));
  const graph=await readGraph(pool,'carol');
  assert.ok(graph.assets.some(a=>a.kind==='node'&&a.name==='worker-'+(249%3)));assert.equal(graph.assets.filter(a=>a.kind==='node'&&a.scope==='cluster-uid'&&a.properties).length>=1,true);
  const earlier=await readGraph(pool,'carol',new Date(Date.UTC(2026,9,23,0,0,10)).toISOString());
  assert.ok(earlier.assets.some(a=>a.name==='worker-'+(10%3)),'as of an earlier time, that time\'s scan');
 }finally{await f.close();}
});

test('past the tick deadline discovery reads no more, and answers that it ran out of time',async()=>{
 const {fixture}=require('./fixtures/intake.cjs'),{saveDiscoveryConfig,runDiscovery}=require('../routes/discovery.js'),f=await fixture();
 try{const pool=f.caller('alice'),source={id:'a'.repeat(64),name:'c',source:'urn:operations:source:c',environment:'c'},calls=[];
  await saveDiscoveryConfig(pool,'alice',{enabled:true,sourceId:source.id,account:'default',namespace:'default',scope:'c',intervalMinutes:15,expectedRevision:0},[source.id]);
  const out=await runDiscovery({pool,intent:async(name,input)=>{calls.push(input.operation);await new Promise(r=>setTimeout(r,60));return {items:[],observedAt:new Date().toISOString()};}},'alice',[source],Date.now,true,Date.now()+20);
  assert.equal(out.state,'failed');assert.match(out.error,/ran out of time/);assert.ok(calls.length<3,'stopped between reads: '+calls);
 }finally{await f.close();}
});

test('when the saved source revision is gone, discovery hints the replacement only when exactly one undiscarded source shares its source URI and never auto-switches',async()=>{
 const f=await fixture();
 try{
  const pool=f.caller('alice'),def=loadExperience().sourceDefinition,calls=[];
  const oldSource=def({name:'Prod K8s Old',environment:'prod-v1',source:'urn:operations:source:prod-k8s'});
  const replacement=def({name:'Prod K8s New',environment:'prod-v2',source:'urn:operations:source:prod-k8s'});
  const secondCopy=def({name:'Prod K8s Duplicate',environment:'prod-v3',source:'urn:operations:source:prod-k8s'});
  const unrelated=def({name:'Other Cluster',environment:'staging',source:'urn:operations:source:other'});
  const makeCtx=store=>({pool,store,intent:async(name,input)=>{calls.push({name,input});return {observedAt:AT,items:[],truncated:false};}});
  await saveDiscoveryConfig(pool,'alice',{enabled:true,account:'primary',sourceId:oldSource.id,scope:'cluster-uid',namespace:'operations-demo',intervalMinutes:15,expectedRevision:0},[oldSource.id]);
  await saveScan(pool,'alice',oldSource,liveScan('cluster-uid','operations-demo',[node(0)],[],[],AT));
  let now=Date.parse('2026-10-23T04:00:00Z');
  const oneMatch=await runDiscovery(makeCtx(undefined),'alice',[replacement,unrelated],()=>now,true);
  assert.equal(oneMatch.state,'failed');
  assert.match(oneMatch.error,/the source was saved again as Prod K8s New; choose it in Systems/);
  assert.equal(calls.length,0,'must not read cluster or auto-switch');
  assert.equal((await discoveryConfig(pool,'alice')).sourceId,oldSource.id,'must not auto-switch saved sourceId');
  now+=20*60000;
  const zeroMatch=await runDiscovery(makeCtx(undefined),'alice',[unrelated,{...replacement,discardedAt:'2026-10-23T03:50:00Z'}],()=>now,true);
  assert.equal(zeroMatch.state,'failed');
  assert.equal(zeroMatch.error,'The chosen source revision is no longer saved; choose another in Systems.');
  now+=20*60000;
  const twoMatches=await runDiscovery(makeCtx(undefined),'alice',[replacement,secondCopy,unrelated],()=>now,true);
  assert.equal(twoMatches.state,'failed');
  assert.equal(twoMatches.error,'The chosen source revision is no longer saved; choose another in Systems.');
 }finally{await f.close();}
});

test('missing-source discovery hint resolves from discarded store rows or saved config sourceUri, and disabling discovery allows cleared fields',async()=>{
 const f=await fixture();
 try{
  const def=loadExperience().sourceDefinition,now=Date.parse('2026-10-23T04:00:00Z'),calls=[];
  const bobPool=f.caller('bob'),bobOld=def({name:'Bob Old',environment:'dev-1',source:'urn:operations:source:bob-k8s'});
  const bobNew=def({name:'Bob Re-enrolled',environment:'dev-2',source:'urn:operations:source:bob-k8s'});
  await saveDiscoveryConfig(bobPool,'bob',{enabled:true,account:'primary',sourceId:bobOld.id,scope:'bob-cluster',namespace:'default',intervalMinutes:15,expectedRevision:0},[bobOld.id]);
  const bobStore={query:async name=>name==='sources'?[{...bobOld,discardedAt:'2026-10-23T03:55:00Z'},bobNew]:[]};
  const bobHit=await runDiscovery({pool:bobPool,store:bobStore,intent:async()=>{calls.push('bob');return {items:[]};}},'bob',[bobNew],()=>now,true);
  assert.equal(bobHit.state,'failed');
  assert.match(bobHit.error,/the source was saved again as Bob Re-enrolled; choose it in Systems/);
  assert.equal((await discoveryConfig(bobPool,'bob')).sourceId,bobOld.id,'bob sourceId not auto-switched');
  const carolPool=f.caller('carol'),carolOld=def({name:'Carol Old',environment:'c-1',source:'urn:operations:source:carol-k8s'});
  const carolNew=def({name:'Carol Fresh',environment:'c-2',source:'urn:operations:source:carol-k8s'});
  await saveDiscoveryConfig(carolPool,'carol',{enabled:true,account:'primary',sourceId:carolOld.id,scope:'carol-cluster',namespace:'default',intervalMinutes:15,expectedRevision:0},[carolOld]);
  const carolHit=await runDiscovery({pool:carolPool,intent:async()=>{calls.push('carol');return {items:[]};}},'carol',[carolNew],()=>now,true);
  assert.equal(carolHit.state,'failed');
  assert.match(carolHit.error,/the source was saved again as Carol Fresh; choose it in Systems/);
  assert.equal(calls.length,0);
  const off=await saveDiscoveryConfig(bobPool,'bob',{enabled:false,account:'primary',sourceId:null,scope:'bob-cluster',namespace:'default',intervalMinutes:15,expectedRevision:1},[bobNew]);
  assert.equal(off.enabled,false);assert.equal(off.sourceId,null);
  await assert.rejects(saveDiscoveryConfig(bobPool,'bob',{enabled:false,account:'primary',sourceId:'bogus',scope:'bob-cluster',namespace:'default',intervalMinutes:15,expectedRevision:2},[bobNew]),e=>e.status===400);
 }finally{await f.close();}
});

test('enabled discovery refuses blank or missing sourceId, namespace, scope, or account with 400',async()=>{
 const f=await fixture();
 try{
  const pool=f.caller('alice'),source=loadExperience().sourceDefinition({name:'Prod K8s',environment:'prod',source:'urn:operations:source:prod'});
  const good={enabled:true,account:'primary',sourceId:source.id,scope:'cluster-uid',namespace:'operations-demo',intervalMinutes:15,expectedRevision:0};
  for(const field of ['sourceId','namespace','scope','account']){
   for(const badVal of ['',null,undefined]){
    const payload={...good};
    if(badVal===undefined)delete payload[field];else payload[field]=badVal;
    await assert.rejects(saveDiscoveryConfig(pool,'alice',payload,[source]),e=>e.status===400,`enabled with ${field}=${String(badVal)} must fail 400`);
   }
  }
 }finally{await f.close();}
});

test('discarded source objects are refused on save and treated as missing during runDiscovery without reading',async()=>{
 const f=await fixture();
 try{
  const pool=f.caller('alice'),def=loadExperience().sourceDefinition,calls=[];
  const oldSource=def({name:'Old Prod',environment:'prod-1',source:'urn:operations:source:discard-check'});
  const removed={...oldSource,discardedAt:'2026-10-23T03:50:00Z'};
  const replacement=def({name:'Fresh Prod',environment:'prod-2',source:'urn:operations:source:discard-check'});
  const base={account:'primary',sourceId:oldSource.id,scope:'cluster-uid',namespace:'operations-demo',intervalMinutes:15,expectedRevision:0};
  for(const enabled of [true,false]){
   await assert.rejects(
    saveDiscoveryConfig(pool,'alice',{...base,enabled},[removed,replacement]),
    e=>e.status===400&&e.message==='Choose one of your saved source revisions.',
    `discarded source must be refused when enabled=${enabled}`);
  }
  await saveDiscoveryConfig(pool,'alice',{...base,enabled:true},[oldSource]);
  const ctx={pool,intent:async(name,input)=>{calls.push({name,input});return {observedAt:AT,items:[],truncated:false};}};
  const out=await runDiscovery(ctx,'alice',[removed,replacement],()=>Date.parse('2026-10-23T04:00:00Z'),true);
  assert.equal(out.state,'failed');
  assert.match(out.error,/the source was saved again as Fresh Prod; choose it in Systems/);
  assert.equal(calls.length,0,'runDiscovery must not call ctx.intent for a discarded source');
 }finally{await f.close();}
});

test('another person scan history with the same sourceId gives this person no origin hint in PostgreSQL',async()=>{
 const f=await fixture();
 try{
  const alicePool=f.caller('alice'),bobPool=f.caller('bob'),def=loadExperience().sourceDefinition,calls=[];
  const sharedOrigin='urn:operations:source:shared-origin';
  const oldSource=def({name:'Old Shared',environment:'prod-1',source:sharedOrigin});
  const aliceReplacement=def({name:'Alice Fresh',environment:'prod-2',source:sharedOrigin});
  const bobReplacement=def({name:'Bob Fresh',environment:'prod-3',source:sharedOrigin});
  const generic='The chosen source revision is no longer saved; choose another in Systems.';
  const intent=async(name,input)=>{calls.push({name,input});return {observedAt:AT,items:[],truncated:false};};
  await saveScan(alicePool,'alice',oldSource,liveScan('cluster-uid','operations-demo',[node(0)],[],[],AT));
  await saveDiscoveryConfig(alicePool,'alice',{enabled:true,account:'primary',sourceId:oldSource.id,scope:'cluster-uid',namespace:'operations-demo',intervalMinutes:15,expectedRevision:0},[oldSource.id]);
  await saveDiscoveryConfig(bobPool,'bob',{enabled:true,account:'primary',sourceId:oldSource.id,scope:'cluster-uid',namespace:'operations-demo',intervalMinutes:15,expectedRevision:0},[oldSource.id]);
  let now=Date.parse('2026-10-23T04:00:00Z');
  const aliceHit=await runDiscovery({pool:alicePool,intent},'alice',[aliceReplacement],()=>now,true);
  assert.match(aliceHit.error,/the source was saved again as Alice Fresh; choose it in Systems/);
  const bobRls=await runDiscovery({pool:bobPool,intent},'bob',[bobReplacement],()=>now,true);
  assert.equal(bobRls.state,'failed');assert.equal(bobRls.error,generic);
  now+=20*60000;
  // Also run with f.inspect (superuser pool bypassing RLS) to prove the SQL WHERE user_sub=$1 filter itself isolates scan history.
  const bobSql=await runDiscovery({pool:f.inspect,intent},'bob',[bobReplacement],()=>now,true);
  assert.equal(bobSql.state,'failed');assert.equal(bobSql.error,generic);
  assert.equal(calls.length,0);
 }finally{await f.close();}
});
