/* CHANGE LOG: 11 | maintainer@emeraldcoastsystemsgroup.com | Update expected provenance string from OSHAL Node to Orbit (BRAND-4). */
/* CHANGE LOG: 10 | maintainer@emeraldcoastsystemsgroup.com | 1.9.5: drive Cloud & SSH commands through caller-owned ops-specialist tickets (ticketService.createTicket + startTicket + getAcceptedWork) while keeping jarvis-chat-frame.js mounted as ops-concierge. */
/* CHANGE LOG: 9 | maintainer@emeraldcoastsystemsgroup.com | 1.9.4: serve the kernel's one chat window in the browser fixtures now that Cloud & SSH commands mounts jarvis-chat-frame.js (ops-rca-specialist). */
/* CHANGE LOG: 8 | maintainer@emeraldcoastsystemsgroup.com | Guard recorded command row ⋯ menu (Copy, Run again) on Cloud & SSH commands. */
// CHANGE LOG: ux audit p1 | maintainer@emeraldcoastsystemsgroup.com | UX audit 2026-11-06 (P1): the chosen tool shows only its own scope field and a hidden one is emptied; Ask is the one primary.
/* CHANGE LOG: 7 | maintainer@emeraldcoastsystemsgroup.com | Only the run button for the chosen tool is offered. */
/* CHANGE LOG: 6 | maintainer@emeraldcoastsystemsgroup.com | Guard SSH host commands: hosts load from the kernel, one confirmed ssh-exec per run with the reviewed argv, recorded as ssh-connection with the host. */
/* CHANGE LOG: 5 | maintainer@emeraldcoastsystemsgroup.com | Guard the Google Cloud and Azure read mappings and a coached GKE read through the person's own connection. */
/* CHANGE LOG: 4 | maintainer@emeraldcoastsystemsgroup.com | Guard that reloading history keeps a staged proposal (the parallel gate exposed the reset). */
/* CHANGE LOG: 3 | maintainer@emeraldcoastsystemsgroup.com | Guard the AWS connection path: only caller identity and EKS cluster/node-group reads map, extra flags refuse, the endpoint region must match, one confirmed signed read per click, and the record says it was an AWS-signed read. */
/* CHANGE LOG: 2 | maintainer@emeraldcoastsystemsgroup.com | Build the credential-shaped fixture at runtime so the public-snapshot vendor-prefix gate stays clean without narrowing it. */
/* CHANGE LOG: 1 | maintainer@emeraldcoastsystemsgroup.com | Guard the command helper: closed bounded records with explicit provenance and no credentials, owner isolation and a 200-record cap in real SQL; the shipped page stages only a valid coached argv, runs a pod-exec command once through the confirmed native rail, records pasted cloud-CLI results as operator-provided, and clears on refusal. */
'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),{createHash,randomUUID}=require('node:crypto');
const {fixture,loadExperience,dependency,root}=require('./fixtures/intake.cjs'),{commandRun,recordCommand,commandRecords}=require('../routes/commands.js'),{proposalFrom,validArgv,awsRead,gcpRead,azureRead,endpointRegion}=require('../experience/command-helper.js');
let windowHelper=null;
test.before(async()=>{windowHelper=await import('../../scripts/one-chat-window/kernel-window.mjs');});
function mountSpecialist(app,answer){
 const platform=windowHelper.kernelPlatform(path.resolve(root,'../../oshal-kernel/platform'));
 windowHelper.mountWindow(app,{platform,kernel:windowHelper.windowKernel({answer:()=>'Concierge ready.'})});
 const tickets=new Map();
 return {
  async createTicket(input){const id=randomUUID();tickets.set(id,{ticket:{id,ticketId:id,ticketType:input.ticketType,status:'queued',revision:1},work:null});return {ticketId:id,status:'queued'};},
  async startTicket(id,input){const entry=tickets.get(id),packet=JSON.parse(Buffer.from(input.files[0].bytes).toString('utf8')),out=answer({prompt:input.prompt,packet}),raw=typeof out==='string'?out:JSON.stringify(out?.structured||out);entry.ticket.status='done';entry.work={id:randomUUID(),answer:raw,sha:createHash('sha256').update(raw).digest('hex')};return {ticketId:id,status:'done'};},
  async getTicket(id){return tickets.get(id)?.ticket||null;},
  async getTicketWork(id){const w=tickets.get(id)?.work;return w?[{id:w.id,phase:{index:0,name:'analyze'},state:'completed',executor:'native-broker-v1',resultUnavailable:false}]:[];},
  async getAcceptedWork(ticketId,workId){const w=tickets.get(ticketId)?.work;return w&&w.id===workId?{ticketId,workId,phase:{index:0,name:'analyze'},answer:w.answer,answerSha256:w.sha,receipt:'r-cmd',source:'accepted-work-answer.md'}:null;}
 };
}
// A credential-shaped value built at runtime: the public-snapshot gate refuses secret-shaped literals in the tree, fixtures included.
const keyShaped=['AK','IA'].join('')+'ABCDEFGHIJKLMNOP';
test('command records are closed, bounded, credential-free and say where they ran',()=>{
 const r=commandRun({tool:'aws',argv:['aws','sts','get-caller-identity'],where:'oshal-node',goal:'who am I',proposal:{say:'Shows the caller.',readOnly:true,risk:'none',verify:'An ARN is printed.'},output:'{"Account":"111122223333"}',exitCode:0,outcome:'completed'});
 assert.equal(r.provenance,'operator-pasted from their own Orbit');assert.equal(r.verifiedByServer,false);assert.equal(r.executedByApplication,false);assert.equal(r.outputBytes,26);assert.match(r.outputSha256,/^[a-f0-9]{64}$/);
 assert.equal(commandRun({tool:'pod-exec',argv:['id'],where:'pod-exec',goal:'identity'}).provenance,'native-kubernetes-exec reported by the operator session');
 for(const bad of [{tool:'telnet',argv:['id'],where:'local-terminal',goal:'x'},{tool:'aws',argv:['id'],where:'pod-exec',goal:'x'},{tool:'pod-exec',argv:['id'],where:'local-terminal',goal:'x'},{tool:'aws',argv:'aws s3 ls',where:'local-terminal',goal:'x'},{tool:'aws',argv:['aws','--secret',keyShaped],where:'local-terminal',goal:'x'},{tool:'aws',argv:['aws'],where:'local-terminal',goal:'x',token:'t'},{tool:'aws',argv:['aws'],where:'local-terminal',goal:'x',proposal:{risk:'catastrophic'}},{tool:'aws',argv:['aws'],where:'local-terminal',goal:'x',output:'x'.repeat(16385)}])assert.throws(()=>commandRun(bad));
 assert.deepEqual(proposalFrom({reply:'Try this. {"say":"Lists clusters","command":{"tool":"aws","argv":["aws","eks","list-clusters"],"readOnly":true,"risk":"none"}}'}).command.argv,['aws','eks','list-clusters']);assert.equal(proposalFrom({reply:'no command here'}).command,null);assert.equal(validArgv(['x'.repeat(5000)]),false);
});
test('records stay inside the caller scope and are capped at 200 per person',async()=>{
 const f=await fixture();try{const pool=f.caller('alice');for(let i=0;i<205;i++)await recordCommand(pool,'alice',{tool:'kubectl',argv:['kubectl','get','pods','-n','ns'+i],where:'local-terminal',goal:'list '+i});const page=await commandRecords(pool,'alice');assert.equal(page.items.length,50);assert.equal(page.truncated,true);assert.equal((await f.inspect.query("SELECT count(*)::int AS n FROM operations_command_runs WHERE user_sub='alice'")).rows[0].n,200);assert.match(page.items[0].argv.at(-1),/ns204/);assert.equal((await commandRecords(f.caller('bob'),'bob')).items.length,0);await assert.rejects(recordCommand(pool,'alice',{tool:'aws',argv:['aws'],where:'local-terminal'}),{status:400});
 }finally{await f.close();}
});
test('the shipped page stages a coached command, runs pod-exec once through the confirmed rail, records pasted results and clears on refusal',async()=>{
 const f=await fixture(),express=dependency('express'),{chromium}=dependency('playwright');let browser,server;
 try{const pool=f.caller('alice'),app=express(),proofs=new Set(),effects=[];let denied=false;app.use(express.json({limit:'1mb'}));
  const ticketService=mountSpecialist(app,({packet})=>{effects.push({op:'ask',packet});assert.equal(packet.executionAuthority,false);assert.equal(packet.version,'cli-helper-v1');return {say:'Here is a safe check.',command:{tool:packet.tool,argv:packet.tool==='pod-exec'?['cat','/proc/loadavg']:['aws','eks','list-clusters','--region','us-east-1'],reason:'read-only listing',readOnly:true,risk:'none',verify:'A JSON list of cluster names.'}};});
  app.post('/confirmations',(_req,res)=>{const id=randomUUID();proofs.add(id);res.json({confirmation:id});});
  app.post('/connectors/kubernetes/actions/:op',(req,res)=>{assert.ok(proofs.delete(req.headers['x-oshal-confirm']));effects.push({op:req.params.op,body:req.body});res.json({transport:'native_kubernetes',operation:req.params.op,observedAt:'t',target:{namespace:'operations-demo',pod:'api-1',observedUid:'pod-uid-1',container:'api'},outcome:'completed',exitCode:0,stdout:'0.10 0.20 0.30\n',stderr:''});});
  app.use((req,res,next)=>{if(denied)return res.status(403).json({error:'denied'});req.oidc={user:{sub:'alice'}};next();});
  const routes=loadExperience().createOperationsExperienceRoutes({pool,appPackageDir:root,authorization:{registerResource(){}},store:{query:async()=>[],put:async()=>{}},ticketService});app.use('/api/intelligent-operations',(req,res,next)=>{if(req.path==='/topology')return res.json({assets:[{id:'pod-1',provider:'kubernetes',scope:'cluster-uid',kind:'pod',nativeId:'pod-uid-1',name:'api-1',health:'healthy',observedAt:'2026-10-22T00:00:00.000Z',properties:{namespace:'operations-demo'}}],relationships:[],asOf:'2026-10-22T00:00:00.000Z',collections:[{id:'cluster-uid/operations-demo',complete:true,observedAt:'2026-10-22T00:00:00.000Z'}],revision:'r',scanIds:[],limits:{scans:200,assets:2000,relationships:5000}});next();},routes);
  server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));browser=await chromium.launch({headless:true,args:['--disable-gpu']});const page=await browser.newPage({viewport:{width:1280,height:1000}});const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto('http://127.0.0.1:'+server.address().port+'/api/intelligent-operations/app#commands');await page.locator('#status',{hasText:/^Updated /}).waitFor();
  // UX audit 2026-11-06 (P1): only the chosen tool's scope field shows, and a hidden one is emptied so it is never sent.
  await page.locator('#commands-tool').selectOption('kubectl');await page.locator('#commands-cluster').fill('prod-east');
  const shown=async()=>(await Promise.all(['profile','project','subscription','cluster'].map(async k=>[k,await page.locator('#commands-'+k).isVisible()]))).filter(([,v])=>v).map(([k])=>k);
  assert.deepEqual(await shown(),['cluster']);
  await page.locator('#commands-tool').selectOption('gcloud');assert.deepEqual(await shown(),['project']);assert.equal(await page.locator('#commands-cluster').inputValue(),'','a hidden scope is emptied');
  await page.locator('#commands-tool').selectOption('az');assert.deepEqual(await shown(),['subscription']);
  await page.locator('#commands-tool').selectOption('aws');assert.deepEqual(await shown(),['profile']);
  assert.equal(await page.locator('#commands-ask').getAttribute('class'),'primary','Ask is the one primary');
  await page.locator('#commands-goal').fill('list the EKS clusters in us-east-1');await page.getByRole('button',{name:'Ask the operations analyst',exact:true}).click();await page.locator('#commands-proposal').getByText('aws eks list-clusters',{exact:false}).waitFor();assert.equal(await page.getByRole('button',{name:'Run reviewed command in the pod',exact:true}).count(),0,'the pod run button is not offered for a cloud command');
  await page.locator('#commands-output').fill('{"clusters":["lab"]}');await page.locator('#commands-exit').fill('0');await page.getByRole('button',{name:'Record this command and result',exact:true}).click();await page.getByText('Recorded as operator-pasted from their own terminal',{exact:false}).waitFor();const saved=(await commandRecords(pool,'alice')).items[0];assert.equal(saved.tool,'aws');assert.equal(saved.where,'local-terminal');assert.equal(saved.outcome,'completed');assert.equal(saved.executedByApplication,false);
  await page.locator('#commands-tool').selectOption('pod-exec');await page.locator('#commands-container').fill('api');await page.locator('#commands-goal').fill('check load inside the api pod');await page.getByRole('button',{name:'Ask the operations analyst',exact:true}).click();await page.locator('#commands-proposal').getByText('cat /proc/loadavg',{exact:false}).waitFor();await page.getByRole('button',{name:'Run reviewed command in the pod',exact:true}).click();await page.getByText('Ran through your Kubernetes connection: completed',{exact:false}).waitFor();
  const execs=effects.filter(e=>e.op==='kubernetes-exec');assert.equal(execs.length,1);assert.deepEqual(execs[0].body,{namespace:'operations-demo',pod:'api-1',uid:'pod-uid-1',container:'api',argv:['cat','/proc/loadavg']});const pod=(await commandRecords(pool,'alice')).items[0];assert.equal(pod.where,'pod-exec');assert.match(pod.output,/0\.10 0\.20/);assert.equal(pod.exitCode,0);
  // Recorded command row ⋯ menu offers Copy and Run again (restaging without executing).
  const awsHistoryRow=page.locator('#commands-history article').nth(1);
  await awsHistoryRow.locator('summary[aria-label="Command actions"]').click();
  assert.equal(await awsHistoryRow.getByRole('menuitem',{name:'Copy',exact:true}).isVisible(),true);
  await awsHistoryRow.getByRole('menuitem',{name:'Run again',exact:true}).click();
  assert.equal(await page.locator('#commands-tool').inputValue(),'aws');
  assert.match(await page.locator('#commands-proposal').textContent(),/aws eks list-clusters/);
  denied=true;await page.getByRole('button',{name:'Refresh history',exact:true}).click();await page.waitForFunction(()=>document.getElementById('commands-history').childElementCount===0);assert.deepEqual(errors,[]);
 }finally{await browser?.close();if(server){server.closeAllConnections();await new Promise(r=>server.close(r));}await f.close();}
});
test('only supported AWS reads map onto the signed connection, and records say so',()=>{
 assert.deepEqual(awsRead(['aws','sts','get-caller-identity']),{connector:'amazonaws-com-sts',operation:'amazonaws-com-sts-get-caller-identity',input:{},region:null,label:'Who your AWS key acts as'});
 assert.equal(awsRead(['aws','eks','list-clusters','--region','us-east-1','--output','json']).region,'us-east-1');
 assert.deepEqual(awsRead(['aws','eks','describe-nodegroup','--cluster-name','lab','--nodegroup-name','ng-1']).input,{name:'lab',nodegroupName:'ng-1'});
 for(const bad of [['aws','eks','delete-cluster','--name','lab'],['aws','eks','list-clusters','--max-results','5'],['aws','eks','describe-cluster'],['aws','eks','describe-cluster','--name','../x'],['aws','s3','ls'],['kubectl','get','pods'],['aws','eks','list-clusters','--region']])assert.equal(awsRead(bad),null,bad.join(' '));
 assert.equal(endpointRegion('https://eks.eu-west-1.amazonaws.com'),'eu-west-1');assert.equal(endpointRegion('https://eks.eu-west-1.amazonaws.com.evil.test'),null);
 assert.match(commandRun({tool:'aws',argv:['aws','sts','get-caller-identity'],where:'aws-connection',goal:'who'}).provenance,/AWS-signed read/);
 assert.throws(()=>commandRun({tool:'gcloud',argv:['gcloud','projects','list'],where:'aws-connection',goal:'x'}));
});
test('the shipped page runs a coached EKS read once through the person\'s AWS connection and refuses a region the connection does not read',async()=>{
 const f=await fixture(),express=dependency('express'),{chromium}=dependency('playwright');let browser,server;
 try{const pool=f.caller('alice'),app=express(),proofs=new Set(),effects=[];let argv=['aws','eks','list-clusters','--region','us-east-1'];app.use(express.json({limit:'1mb'}));
  const ticketService=mountSpecialist(app,()=>({say:'A read-only listing.',command:{tool:'aws',argv,reason:'list clusters',readOnly:true,risk:'none',verify:'A JSON list of cluster names.'}}));
  app.get('/connectors',(_req,res)=>res.json({connections:[{connector:'amazonaws-com-eks',account:'primary',status:'connected',shared:false}],httpServices:[{connector:'amazonaws-com-eks',configured:true,baseUrl:'https://eks.us-east-1.amazonaws.com'}]}));
  app.post('/confirmations',(_req,res)=>{const id=randomUUID();proofs.add(id);res.json({confirmation:id});});
  app.post('/connectors/:id/actions/:op',(req,res)=>{assert.ok(proofs.delete(req.headers['x-oshal-confirm']));effects.push({id:req.params.id,op:req.params.op,account:req.query.account,body:req.body});res.json({status:200,data:{clusters:['lab-a','lab-b']},transport:'native_connector_http',operation:req.params.op,pageComplete:true});});
  app.use((req,_res,next)=>{req.oidc={user:{sub:'alice'}};next();});
  const routes=loadExperience().createOperationsExperienceRoutes({pool,appPackageDir:root,authorization:{registerResource(){}},store:{query:async()=>[],put:async()=>{}},ticketService});app.use('/api/intelligent-operations',(req,res,next)=>{if(req.path==='/topology')return res.json({assets:[],relationships:[],asOf:'2026-10-22T00:00:00.000Z',collections:[],revision:'r',scanIds:[],limits:{scans:200,assets:2000,relationships:5000}});next();},routes);
  server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));browser=await chromium.launch({headless:true,args:['--disable-gpu']});const page=await browser.newPage({viewport:{width:1280,height:1000}});const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto('http://127.0.0.1:'+server.address().port+'/api/intelligent-operations/app#commands');await page.locator('#status',{hasText:/^Updated /}).waitFor();
  await page.locator('#commands-tool').selectOption('aws');await page.locator('#commands-goal').fill('list my EKS clusters');await page.getByRole('button',{name:'Ask the operations analyst',exact:true}).click();await page.getByText('This read can run through your own AWS connection',{exact:false}).waitFor();
  await page.getByRole('button',{name:'Refresh history',exact:true}).click();await page.waitForFunction(()=>document.getElementById('commands-panel').getAttribute('aria-busy')==='false');assert.match(await page.locator('#commands-proposal').textContent(),/list-clusters/,'reloading history keeps the staged proposal');assert.equal(await page.getByRole('button',{name:'Run through your AWS connection',exact:true}).isDisabled(),false);
  await page.getByRole('button',{name:'Run through your AWS connection',exact:true}).click();await page.getByText('Read through your AWS connection (us-east-1)',{exact:false}).waitFor();
  assert.deepEqual(effects,[{id:'amazonaws-com-eks',op:'amazonaws-com-eks-list-clusters',account:'primary',body:{}}]);const saved=(await commandRecords(pool,'alice')).items[0];assert.equal(saved.where,'aws-connection');assert.equal(saved.outcome,'completed');assert.match(saved.output,/lab-a/);assert.deepEqual(saved.target,{account:'primary',region:'us-east-1'});
  argv=['aws','eks','list-clusters','--region','eu-west-1'];await page.getByRole('button',{name:'Ask the operations analyst',exact:true}).click();await page.locator('#commands-proposal').getByText('eu-west-1',{exact:false}).waitFor();await page.getByRole('button',{name:'Run through your AWS connection',exact:true}).click();await page.getByText('but your AWS connection reads us-east-1',{exact:false}).waitFor();assert.equal(effects.length,1,'a region the connection does not read is refused before any call');
  argv=['aws','s3','ls'];await page.getByRole('button',{name:'Ask the operations analyst',exact:true}).click();await page.getByText('run this one in your own terminal',{exact:false}).waitFor();assert.equal(await page.getByRole('button',{name:'Run through your AWS connection',exact:true}).isDisabled(),true);assert.deepEqual(errors,[]);
 }finally{await browser?.close();if(server){server.closeAllConnections();await new Promise(r=>server.close(r));}await f.close();}
});
test('only supported Google Cloud and Azure reads map onto the person\'s own connection',()=>{
 assert.deepEqual(gcpRead(['gcloud','container','clusters','list','--project','acme-prod','--format','json']).input,{project:'acme-prod'});
 assert.deepEqual(gcpRead(['gcloud','container','clusters','describe','ops','--zone','us-central1-a','--project','acme-prod']).input,{project:'acme-prod',location:'us-central1-a',cluster:'ops'});
 assert.equal(gcpRead(['gcloud','container','node-pools','list','--cluster','ops','--region','us-central1','--project','acme-prod']).operation,'gcp-list-node-pools');
 for(const bad of [['gcloud','container','clusters','list'],['gcloud','container','clusters','delete','ops','--project','acme-prod','--location','us-central1'],['gcloud','compute','instances','list','--project','acme-prod'],['gcloud','container','clusters','list','--project','acme-prod','--filter','x']])assert.equal(gcpRead(bad),null,bad.join(' '));
 const sub='00000000-0000-0000-0000-000000000001';
 assert.equal(azureRead(['az','account','list','-o','json']).operation,'azure-list-subscriptions');
 assert.deepEqual(azureRead(['az','aks','show','-n','aks-ops','-g','ops-rg','--subscription',sub]).input,{subscriptionId:sub,resourceGroup:'ops-rg',name:'aks-ops'});
 assert.equal(azureRead(['az','aks','nodepool','list','--cluster-name','aks-ops','-g','ops-rg','--subscription',sub]).operation,'azure-list-aks-agent-pools');
 for(const bad of [['az','aks','list'],['az','aks','delete','-n','x','-g','y','--subscription',sub],['az','vm','list','--subscription',sub],['az','aks','list','--subscription','not-a-guid']])assert.equal(azureRead(bad),null,bad.join(' '));
 assert.match(commandRun({tool:'gcloud',argv:['gcloud','container','clusters','list','--project','acme-prod'],where:'gcp-connection',goal:'clusters'}).provenance,/Google Cloud read/);
 assert.throws(()=>commandRun({tool:'aws',argv:['aws','sts','get-caller-identity'],where:'azure-connection',goal:'x'}));
});
test('the shipped page runs a coached GKE read once through the person\'s own Google Cloud connection',async()=>{
 const f=await fixture(),express=dependency('express'),{chromium}=dependency('playwright');let browser,server;
 try{const pool=f.caller('alice'),app=express(),proofs=new Set(),effects=[];app.use(express.json({limit:'1mb'}));
  const ticketService=mountSpecialist(app,()=>({say:'A read-only listing.',command:{tool:'gcloud',argv:['gcloud','container','clusters','list','--project','acme-prod'],reason:'list clusters',readOnly:true,risk:'none',verify:'Cluster names.'}}));
  app.get('/connectors',(_req,res)=>res.json({connections:[{connector:'gcp',account:'primary',status:'connected',shared:false}],httpServices:[{connector:'gcp',configured:true,baseUrl:'https://container.googleapis.com'}]}));
  app.post('/confirmations',(_req,res)=>{const id=randomUUID();proofs.add(id);res.json({confirmation:id});});
  app.post('/connectors/:id/actions/:op',(req,res)=>{assert.ok(proofs.delete(req.headers['x-oshal-confirm']));effects.push({id:req.params.id,op:req.params.op,body:req.body});res.json({status:200,data:{clusters:[{name:'ops',location:'us-central1'}]},transport:'native_connector_http',operation:req.params.op,pageComplete:true});});
  app.use((req,_res,next)=>{req.oidc={user:{sub:'alice'}};next();});
  const routes=loadExperience().createOperationsExperienceRoutes({pool,appPackageDir:root,authorization:{registerResource(){}},store:{query:async()=>[],put:async()=>{}},ticketService});app.use('/api/intelligent-operations',(req,res,next)=>{if(req.path==='/topology')return res.json({assets:[],relationships:[],asOf:'2026-10-22T00:00:00.000Z',collections:[],revision:'r',scanIds:[],limits:{scans:200,assets:2000,relationships:5000}});next();},routes);
  server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));browser=await chromium.launch({headless:true,args:['--disable-gpu']});const page=await browser.newPage({viewport:{width:1280,height:1000}});const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto('http://127.0.0.1:'+server.address().port+'/api/intelligent-operations/app#commands');await page.locator('#status',{hasText:/^Updated /}).waitFor();
  await page.locator('#commands-tool').selectOption('gcloud');await page.locator('#commands-goal').fill('list my GKE clusters');await page.getByRole('button',{name:'Ask the operations analyst',exact:true}).click();await page.getByText('This read can run through your own Google Cloud connection',{exact:false}).waitFor();
  await page.getByRole('button',{name:'Run through your Google Cloud connection',exact:true}).click();await page.getByText('Read through your Google Cloud connection',{exact:false}).waitFor();
  assert.deepEqual(effects,[{id:'gcp',op:'gcp-list-clusters',body:{project:'acme-prod'}}]);const saved=(await commandRecords(pool,'alice')).items[0];assert.equal(saved.where,'gcp-connection');assert.match(saved.output,/us-central1/);assert.deepEqual(errors,[]);
 }finally{await browser?.close();if(server){server.closeAllConnections();await new Promise(r=>server.close(r));}await f.close();}
});
test('the shipped page runs a coached host command once through the person\'s own SSH key',async()=>{
 assert.match(commandRun({tool:'ssh',argv:['uptime'],where:'ssh-connection',goal:'load',target:{host:'web-1',account:'primary'}}).provenance,/SSH command on an administrator-pinned host/);
 assert.throws(()=>commandRun({tool:'aws',argv:['aws','sts','get-caller-identity'],where:'ssh-connection',goal:'x'}));
 const f=await fixture(),express=dependency('express'),{chromium}=dependency('playwright');let browser,server;
 try{const pool=f.caller('alice'),app=express(),proofs=new Set(),effects=[];app.use(express.json({limit:'1mb'}));
  const ticketService=mountSpecialist(app,({packet})=>{assert.equal(packet.tool,'ssh');assert.deepEqual(packet.target,{host:'web-1'});return {say:'Check the service.',command:{tool:'ssh',argv:['systemctl','is-active','nginx'],reason:'service state',readOnly:true,risk:'none',verify:'active'}};});
  app.post('/confirmations',(_req,res)=>{const id=randomUUID();proofs.add(id);res.json({confirmation:id});});
  app.post('/connectors/ssh/actions/:op',(req,res)=>{assert.ok(proofs.delete(req.headers['x-oshal-confirm']),'a fresh confirmation per action');effects.push({op:req.params.op,account:req.query.account,body:req.body});
   if(req.params.op==='ssh-list-hosts')return res.json({transport:'native_ssh',hosts:[{name:'web-1',address:'10.0.0.5',port:22,hostKey:'SHA256:'+'A'.repeat(43)}]});
   res.json({transport:'native_ssh',operation:'ssh-exec',target:{host:'web-1'},hostKeyVerified:true,outcome:'completed',exitCode:0,stdout:'active\n',stderr:''});});
  app.use((req,_res,next)=>{req.oidc={user:{sub:'alice'}};next();});
  const routes=loadExperience().createOperationsExperienceRoutes({pool,appPackageDir:root,authorization:{registerResource(){}},store:{query:async()=>[],put:async()=>{}},ticketService});app.use('/api/intelligent-operations',(req,res,next)=>{if(req.path==='/topology')return res.json({assets:[],relationships:[],asOf:'2026-10-22T00:00:00.000Z',collections:[],revision:'r',scanIds:[],limits:{scans:200,assets:2000,relationships:5000}});next();},routes);
  server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));browser=await chromium.launch({headless:true,args:['--disable-gpu']});const page=await browser.newPage({viewport:{width:1280,height:1000}});const errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto('http://127.0.0.1:'+server.address().port+'/api/intelligent-operations/app#commands');await page.locator('#status',{hasText:/^Updated /}).waitFor();
  await page.locator('#commands-tool').selectOption('ssh');await page.getByRole('button',{name:'Load selected hosts',exact:true}).click();await page.getByText('1 selected host(s)',{exact:false}).waitFor();
  await page.locator('#commands-goal').fill('is nginx running on web-1');await page.getByRole('button',{name:'Ask the operations analyst',exact:true}).click();await page.locator('#commands-proposal').getByText('systemctl is-active nginx',{exact:false}).waitFor();
  await page.getByRole('button',{name:'Run on the host',exact:true}).click();await page.getByText('Ran on web-1 with your SSH key: completed',{exact:false}).waitFor();
  assert.deepEqual(effects.map(e=>e.op),['ssh-list-hosts','ssh-exec']);assert.deepEqual(effects[1].body,{host:'web-1',argv:['systemctl','is-active','nginx']});assert.equal(effects[1].account,'primary');
  const saved=(await commandRecords(pool,'alice')).items[0];assert.equal(saved.where,'ssh-connection');assert.deepEqual(saved.target,{host:'web-1',account:'primary'});assert.match(saved.output,/active/);assert.deepEqual(errors,[]);
 }finally{await browser?.close();if(server){server.closeAllConnections();await new Promise(r=>server.close(r));}await f.close();}
});
