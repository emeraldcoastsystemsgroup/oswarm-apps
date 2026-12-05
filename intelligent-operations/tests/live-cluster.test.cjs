/* CHANGE LOG: 5 | maintainer@emeraldcoastsystemsgroup.com | Assert saved recorded cluster is selected when it is not the first option, and assert unsaved source, cluster, and account choices survive a Systems picker refresh. */
/* CHANGE LOG: 4 | maintainer@emeraldcoastsystemsgroup.com | Guard scheduled discovery form population (account, namespace, recorded cluster, source), missing-source unselected placeholder and status prompt, browser-side validation refusal while enabled, clean disable while fields are missing, and zero overflow at 412x915 and 1366x900. */
/* CHANGE LOG: 3 | maintainer@emeraldcoastsystemsgroup.com | Keep this cluster current: the panel saves scheduled discovery for the selected account, namespace, recorded cluster and source. */
/* CHANGE LOG: 2 | maintainer@emeraldcoastsystemsgroup.com | Open the panel before the graph arrives, so the cluster list must fill when it does (the race the parallel gate exposed). */
/* CHANGE LOG: 1 | maintainer@emeraldcoastsystemsgroup.com | Guard the live cluster explorer: kernel-shaped list reads become a scan the topology validator accepts, in its own live collection, trimmed to the 64 KiB budget and partial when cut; the shipped Systems panel reads through three confirmed connector actions, saves a live scan that keeps the collector's services and routes, and clears on refusal. */
'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {fixture,loadExperience,dependency,root}=require('./fixtures/intake.cjs'),{scan}=require('../experience/live-cluster.js'),{scanDefinition}=require('../routes/topology-model.js'),{saveScan,readGraph}=require('../routes/topology-store.js'),{discoveryConfig}=require('../routes/discovery.js');
const AT='2026-10-22T21:03:11.123456789+00:00';
// Row shapes exactly as crates/oshald/src/kubernetes/list.rs returns them.
const node=(i,extra={})=>({uid:'node-uid-'+i,name:'worker-'+i,ready:'True',pressure:[],unschedulable:false,roles:i?[]:['control-plane'],taints:0,internalIp:'10.0.0.'+i,capacity:{cpu:'20',memory:'127598544Ki',pods:'110'},allocatable:{cpu:'20',memory:'127598544Ki',pods:'110'},kubelet:'v1.37.0',os:'Debian',runtime:'containerd://2.1',architecture:'arm64',providerId:'kind://docker/lab/worker-'+i,...extra});
const pod=(i,nodeName)=>({uid:'pod-uid-'+i,name:'api-'+i,namespace:'operations-demo',phase:'Running',node:nodeName,ready:'True',restarts:i%3,owner:'ReplicaSet',ownerName:'api-69f6',created:'2026-10-22T20:25:16Z',containers:[{name:'api',ready:true,restarts:0,waitingReason:null,terminationReason:null}]});
const deployment={uid:'dep-uid-1',name:'api',namespace:'operations-demo',replicas:2,ready:2,available:2,updated:2,generation:23,observedGeneration:23,available_condition:'True',progressing:'True'};
const source={id:'source-1',source:'https://kubernetes.lab.example/clusters/operations-lab',name:'lab',environment:'lab'};
test('live reads become a valid bounded scan in their own collection, partial when trimmed or truncated',()=>{
 const s=scan('cluster-uid','operations-demo',[node(0),node(1,{pressure:['MemoryPressure']}),node(2,{ready:'Unknown'})],[pod(1,'worker-1'),pod(2,'gone-node')],[deployment],AT);
 assert.equal(s.collectionId,'live:cluster-uid/operations-demo');assert.equal(s.complete,true);
 const def=scanDefinition(s,source);assert.equal(def.assets.length,6);
 const byName=Object.fromEntries(def.assets.map(a=>[a.name,a]));assert.equal(byName['worker-1'].health,'degraded');assert.equal(byName['worker-1'].properties.pressure,'MemoryPressure');assert.equal(byName['worker-2'].health,'unknown');assert.equal(byName['worker-0'].properties.roles,'control-plane');assert.equal(byName['worker-0'].properties.allocatableMemory,'127598544Ki');assert.equal(byName['api'].properties.readyReplicas,2);
 assert.equal('pressure' in byName['worker-0'].properties,false,'absent facts are omitted, never fabricated');
 assert.equal(def.relationships.length,1,'a pod on an unread node gets no invented placement');assert.equal(def.relationships[0].type,'RUNS_ON');
 const nodes=Array.from({length:3},(_,i)=>node(i)),many=Array.from({length:400},(_,i)=>pod(i,'worker-'+(i%3))),big=scan('cluster-uid','operations-demo',nodes,many,[deployment],AT);
 assert.equal(big.complete,false);assert.equal(big.failures[0].kind,'scan-budget');assert.ok(Buffer.byteLength(JSON.stringify(big))<=65536);assert.ok(big.assets.length<404);const bigDef=scanDefinition(big,source);assert.equal(bigDef.complete,false);
 const cut=scan('cluster-uid','operations-demo',nodes,[],[],AT,true);assert.equal(cut.complete,false);assert.equal(cut.failures[0].kind,'list-limit');scanDefinition(cut,source);
});
test('the shipped Systems panel reads through three confirmed actions, saves a live scan that keeps collector routes, and clears on refusal',async()=>{
 const f=await fixture(),express=dependency('express'),{chromium}=dependency('playwright');let browser,server;
 try{const pool=f.caller('alice'),app=express(),proofs=new Set(),effects=[];let denied=false;app.use(express.json({limit:'1mb'}));
  const recorded=loadExperience().sourceDefinition({name:'lab',environment:'lab',source:source.source});
  await saveScan(pool,'alice',recorded,{scanId:'collector-1',collectionId:'cluster-uid/operations-demo',observedAt:'2026-10-22T20:00:00.000Z',complete:true,assets:[{provider:'kubernetes',scope:'cluster-uid',kind:'cluster',nativeId:'cluster-uid',name:'operations-lab',health:'healthy'},{provider:'kubernetes',scope:'cluster-uid',kind:'service',nativeId:'svc-uid-1',name:'api',health:'healthy'},{provider:'kubernetes',scope:'cluster-uid',kind:'pod',nativeId:'pod-uid-1',name:'api-1',health:'healthy'}],relationships:[{from:{provider:'kubernetes',scope:'cluster-uid',kind:'service',nativeId:'svc-uid-1'},to:{provider:'kubernetes',scope:'cluster-uid',kind:'pod',nativeId:'pod-uid-1'},type:'ROUTES_TO',evidence:'EndpointSlice targetRef.uid'}]});
  app.use((req,res,next)=>{if(denied)return res.status(403).json({detail:'denied'});req.oidc={user:{sub:'alice'}};next();});
  app.get('/connectors',(_req,res)=>res.json({connections:[{connector:'kubernetes',account:'primary',status:'connected',shared:false},{connector:'kubernetes',account:'team',status:'connected',shared:true},{connector:'github',account:'primary',status:'connected',shared:false}]}));
  app.post('/confirmations',(_req,res)=>{const id=randomUUID();proofs.add(id);res.json({confirmation:id});});
  app.post('/connectors/kubernetes/actions/:op',(req,res)=>{assert.ok(proofs.delete(req.headers['x-oshal-confirm']),'every read carries a fresh confirmation');assert.equal(req.query.account,'primary');effects.push({op:req.params.op,body:req.body});
   const items={'kubernetes-list-nodes':[node(0),node(1)],'kubernetes-list-pods':[pod(1,'worker-1'),pod(2,'worker-0')],'kubernetes-list-deployments':[deployment]}[req.params.op];res.json({transport:'native_kubernetes',operation:req.params.op,observedAt:AT,namespace:req.body.namespace??null,items,truncated:false,limit:500,executionAuthorized:false});});
  const routes=loadExperience().createOperationsExperienceRoutes({pool,appPackageDir:root,authorization:{registerResource(){}},store:{query:async name=>name==='sources'?[recorded]:[],put:async()=>{}}});app.use('/api/intelligent-operations/topology',(req,_res,next)=>{if(req.method==='GET'&&req.path==='/')setTimeout(next,1500);else next();});app.use('/api/intelligent-operations',routes);
  server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));browser=await chromium.launch({headless:true,args:['--disable-gpu']});const page=await browser.newPage({viewport:{width:1280,height:1000}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:'+server.address().port+'/api/intelligent-operations/app#systems');
  // The panel opens before the first graph arrives: its cluster list must fill when the graph does.
  await page.locator('#live-cluster summary').click();await page.getByText('Your Kubernetes connection is selected',{exact:false}).waitFor();
  assert.deepEqual(await page.locator('#live-account option').evaluateAll(o=>o.map(x=>x.value)),['primary'],'only the person\'s own Kubernetes connections are offered');
  await page.waitForFunction(()=>[...document.querySelectorAll('#live-scope option')].some(o=>o.value==='cluster-uid'));
  await page.locator('#status',{hasText:/^Updated /}).waitFor();await page.getByRole('button',{name:'Read live cluster',exact:true}).click();await page.getByText('Live read at',{exact:false}).waitFor();
  assert.deepEqual(effects.map(e=>e.op),['kubernetes-list-nodes','kubernetes-list-pods','kubernetes-list-deployments']);assert.deepEqual(effects[0].body,{});assert.deepEqual(effects[1].body,{namespace:'operations-demo'});
  await page.locator('#live-results').getByText('Nodes · 2',{exact:true}).waitFor();await page.locator('#live-results').getByText('127598544Ki',{exact:false}).first().waitFor();await page.locator('#live-results').getByText('Pods in operations-demo · 2',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Save as inventory scan',exact:true}).click();await page.getByText('Saved as a complete live inventory scan',{exact:false}).waitFor();
  const graph=await readGraph(pool,'alice');const live=graph.assets.filter(a=>a.kind==='node');assert.equal(live.length,2);assert.equal(live.find(a=>a.name==='worker-0').properties.allocatableCpu,'20');
  assert.ok(graph.assets.some(a=>a.kind==='service'&&a.name==='api'),'the collector\'s services survive a complete live scan');assert.ok(graph.relationships.some(e=>e.type==='ROUTES_TO'),'the collector\'s routes survive');assert.equal(graph.relationships.filter(e=>e.type==='RUNS_ON').length,2);
  await page.locator('#live-discovery-on').check();await page.locator('#live-discovery-interval').selectOption('5');await page.getByRole('button',{name:'Save discovery setting',exact:true}).click();await page.getByText('Saved. On: operations-demo',{exact:false}).waitFor();
  const d=await discoveryConfig(pool,'alice');assert.deepEqual([d.enabled,d.account,d.scope,d.sourceId,d.namespace,d.intervalMinutes],[true,'primary','cluster-uid',recorded.id,'operations-demo',5]);assert.equal(effects.length,3,'saving the setting reads nothing');
  denied=true;await page.getByRole('button',{name:'Read live cluster',exact:true}).click();await page.waitForFunction(()=>document.getElementById('live-results').childElementCount===0);assert.equal(effects.length,3,'a refused session reads nothing');assert.deepEqual(errors,[]);
 }finally{await browser?.close();if(server){server.closeAllConnections();await new Promise(r=>server.close(r));}await f.close();}
});

function discoveryHarness(express,pool,state){
 const app=express();app.use(express.json({limit:'1mb'}));
 app.use((req,_res,next)=>{req.oidc={user:{sub:'alice'}};next();});
 app.get('/connectors',(_req,res)=>res.json({connections:[{connector:'kubernetes',account:'primary',status:'connected',shared:false},{connector:'kubernetes',account:'prod-k8s',status:'connected',shared:false}]}));
 app.post('/api/intelligent-operations/topology/discovery',(req,_res,next)=>{state.posts.push(req.body);next();});
 app.get('/api/intelligent-operations/records',(_req,_res,next)=>{state.loads.records++;next();});
 app.get('/api/intelligent-operations/topology',(_req,_res,next)=>{state.loads.topology++;next();});
 const routes=loadExperience().createOperationsExperienceRoutes({pool,appPackageDir:root,authorization:{registerResource(){}},store:{query:async name=>name==='sources'?state.sources:[],put:async()=>{}}});
 app.use('/api/intelligent-operations',routes);
 return app;
}

async function seedCluster(pool,src,scope,name){
 await saveScan(pool,'alice',src,{scanId:'seed-'+scope,collectionId:scope+'/seed',observedAt:'2026-10-22T20:00:00.000Z',complete:true,assets:[{provider:'kubernetes',scope,kind:'cluster',nativeId:scope,name,health:'healthy'}],relationships:[]});
}

async function openSystemsAt(browser,url,viewport){
 const page=await browser.newPage({viewport}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.goto(url);
 await page.locator('#live-cluster summary').click();
 await page.getByText('Your Kubernetes connection is selected',{exact:false}).waitFor();
 await page.locator('#status',{hasText:/^Updated /}).waitFor();
 return {page,errors};
}

async function assertSavedFormPopulated(page,srcBeta,width){
 await page.waitForFunction(()=>document.querySelectorAll('#live-scope option').length>=2);
 await page.waitForFunction((id)=>[...document.querySelectorAll('#live-source option')].some(o=>o.value===id),srcBeta.id);
 const acctOpts=await page.locator('#live-account option').evaluateAll(o=>o.map(x=>x.value));
 const scopeOpts=await page.locator('#live-scope option').evaluateAll(o=>o.map(x=>x.value));
 const srcOpts=await page.locator('#live-source option').evaluateAll(o=>o.map(x=>x.value));
 assert.ok(acctOpts.length>=2&&acctOpts[0]!=='prod-k8s',width+': saved account is not the first option');
 assert.ok(scopeOpts.length>=2&&scopeOpts[0]!=='cluster-alpha',width+': saved cluster is not the first option');
 assert.ok(srcOpts.length>=2&&srcOpts[0]!==srcBeta.id,width+': saved source is not the first option');
 assert.equal(await page.locator('#live-account').inputValue(),'prod-k8s',width+': saved account populated');
 assert.equal(await page.locator('#live-namespace').inputValue(),'payments-prod',width+': saved namespace populated');
 assert.equal(await page.locator('#live-scope').inputValue(),'cluster-alpha',width+': saved cluster populated');
 assert.equal(await page.locator('#live-source').inputValue(),srcBeta.id,width+': saved source populated');
 assert.equal(await page.locator('#live-discovery-on').isChecked(),true,width+': discovery checked');
 assert.equal(await page.locator('#live-discovery-interval').inputValue(),'60',width+': interval populated');
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>document.documentElement.clientWidth),false,width+': zero horizontal overflow');
}

async function assertDirtyChoicesSurviveRefresh(page,state,srcAlpha,width){
 await page.locator('#live-account').selectOption('primary');
 await page.locator('#live-scope').selectOption('cluster-beta');
 await page.locator('#live-source').selectOption(srcAlpha.id);
 const prevRecords=state.loads.records,prevTopo=state.loads.topology;
 await page.locator('#refresh').click();
 const deadline=Date.now()+10000;
 while(state.loads.records<=prevRecords||state.loads.topology<=prevTopo){
  if(Date.now()>deadline)throw Error(width+': Systems refresh did not reload records and topology');
  await new Promise(r=>setTimeout(r,20));
 }
 await page.locator('#status',{hasText:/^Updated /}).waitFor();
 await page.waitForFunction(()=>document.querySelectorAll('#live-scope option').length>=2);
 await page.waitForFunction(()=>document.querySelectorAll('#live-source option').length>=2);
 assert.equal(await page.locator('#live-account').inputValue(),'primary',width+': chosen account survives refresh');
 assert.equal(await page.locator('#live-scope').inputValue(),'cluster-beta',width+': chosen cluster survives refresh');
 assert.equal(await page.locator('#live-source').inputValue(),srcAlpha.id,width+': chosen source survives refresh');
}

async function assertGoneSourceAndValidation(page,state,srcBeta,pool,width){
 await page.waitForFunction(()=>document.querySelectorAll('#live-scope option').length>=2);
 assert.equal(await page.locator('#live-account').inputValue(),'prod-k8s',width+': account populated when source gone');
 assert.equal(await page.locator('#live-namespace').inputValue(),'payments-prod',width+': namespace populated when source gone');
 assert.equal(await page.locator('#live-scope').inputValue(),'cluster-alpha',width+': cluster populated when source gone');
 assert.equal(await page.locator('#live-source').inputValue(),'',width+': gone source leaves picker unselected');
 assert.match(await page.locator('#live-discovery-status').textContent(),/choose a source/i,width+': status prompts to choose a source');
 const beforePosts=state.posts.length;
 await page.getByRole('button',{name:'Save discovery setting',exact:true}).click();
 assert.equal(state.posts.length,beforePosts,width+': refused in browser when source empty');
 assert.match(await page.locator('#live-discovery-status').textContent(),/source/i);
 await page.locator('#live-source').selectOption(srcBeta.id);
 await page.locator('#live-namespace').fill('');
 await page.getByRole('button',{name:'Save discovery setting',exact:true}).click();
 assert.equal(state.posts.length,beforePosts,width+': refused in browser when namespace empty');
 assert.match(await page.locator('#live-discovery-status').textContent(),/namespace/i);
 await page.locator('#live-namespace').fill('payments-prod');
 await page.evaluate(()=>{const s=document.getElementById('live-scope');const o=document.createElement('option');o.value='';s.prepend(o);s.value='';});
 await page.getByRole('button',{name:'Save discovery setting',exact:true}).click();
 assert.equal(state.posts.length,beforePosts,width+': refused in browser when cluster empty');
 assert.match(await page.locator('#live-discovery-status').textContent(),/cluster/i);
 await page.locator('#live-scope').selectOption('cluster-alpha');
 await page.evaluate(()=>{const s=document.getElementById('live-source');if(![...s.options].some(o=>o.value==='')){const o=document.createElement('option');o.value='';s.prepend(o);}s.value='';});
 await page.locator('#live-discovery-on').uncheck();
 await page.getByRole('button',{name:'Save discovery setting',exact:true}).click();
 await page.locator('#live-discovery-status',{hasText:/^Saved\. Off\./}).waitFor();
 assert.equal(state.posts.length,beforePosts+1,width+': disabling discovery with empty source succeeds');
 assert.equal((await discoveryConfig(pool,'alice')).enabled,false,width+': discovery disabled in DB');
 await page.locator('#live-source').selectOption(srcBeta.id);
 await page.locator('#live-discovery-on').check();
 await page.getByRole('button',{name:'Save discovery setting',exact:true}).click();
 await page.locator('#live-discovery-status',{hasText:/^Saved\. On: payments-prod/}).waitFor();
 const repaired=await discoveryConfig(pool,'alice');
 assert.deepEqual([repaired.enabled,repaired.account,repaired.namespace,repaired.scope,repaired.sourceId],[true,'prod-k8s','payments-prod','cluster-alpha',srcBeta.id],width+': repaired discovery saved all four fields');
 assert.doesNotMatch(await page.locator('#live-discovery-status').textContent(),/no longer available/i);
}

test('Systems populates all four saved discovery fields, leaves gone source unselected, validates in browser, and fits 412x915 and 1366x900',async()=>{
 const f=await fixture(),express=dependency('express'),{chromium}=dependency('playwright');let browser,server;
 try{
  const pool=f.caller('alice'),{saveDiscoveryConfig}=require('../routes/discovery.js');
  const srcAlpha=loadExperience().sourceDefinition({name:'Alpha Lab',environment:'alpha',source:'urn:operations:source:alpha'});
  const srcBeta=loadExperience().sourceDefinition({name:'Beta Prod',environment:'beta',source:'urn:operations:source:beta'});
  const goneSource=loadExperience().sourceDefinition({name:'Retired Prod',environment:'prod',source:'urn:operations:source:retired'});
  await seedCluster(pool,srcAlpha,'cluster-alpha','alpha-cluster');
  await seedCluster(pool,srcBeta,'cluster-beta','beta-cluster');
  const state={sources:[srcAlpha,srcBeta],posts:[],loads:{records:0,topology:0}};
  const app=discoveryHarness(express,pool,state);
  server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
  browser=await chromium.launch({headless:true,args:['--disable-gpu']});
  const url='http://127.0.0.1:'+server.address().port+'/api/intelligent-operations/app#systems';
  let rev=0;
  for(const viewport of [{width:412,height:915},{width:1366,height:900}]){
   await saveDiscoveryConfig(pool,'alice',{enabled:true,account:'prod-k8s',namespace:'payments-prod',scope:'cluster-alpha',sourceId:srcBeta.id,intervalMinutes:60,expectedRevision:rev},[srcAlpha.id,srcBeta.id]);
   rev++;
   const pop=await openSystemsAt(browser,url,viewport);
   try{
    await assertSavedFormPopulated(pop.page,srcBeta,viewport.width);
    await assertDirtyChoicesSurviveRefresh(pop.page,state,srcAlpha,viewport.width);
    assert.deepEqual(pop.errors,[]);
   }finally{await pop.page.close();}
   await saveDiscoveryConfig(pool,'alice',{enabled:true,account:'prod-k8s',namespace:'payments-prod',scope:'cluster-alpha',sourceId:goneSource.id,intervalMinutes:60,expectedRevision:rev},[goneSource.id]);
   rev++;
   const gone=await openSystemsAt(browser,url,viewport);
   try{await assertGoneSourceAndValidation(gone.page,state,srcBeta,pool,viewport.width);rev+=2;assert.deepEqual(gone.errors,[]);}finally{await gone.page.close();}
  }
 }finally{await browser?.close();if(server){server.closeAllConnections();await new Promise(r=>server.close(r));}await f.close();}
});
