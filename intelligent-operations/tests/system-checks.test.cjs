/* CHANGE LOG: 2 | maintainer@emeraldcoastsystemsgroup.com | Review of kernel PR 567: a check the producer has no read-only route for (no_route) is shown as not monitored with what it needs, unknown and kept on the card, never a problem. */
/* CHANGE LOG: 1 | maintainer@emeraldcoastsystemsgroup.com | 1.9.17 (kernel SYS-7 and MON-1, lane @systems): a row reported by the kernel's fleet check, through the real Alertmanager ingest, real SQL under forced owner policies and the Systems view. Its card holds exactly the checks the fleet check reads, Ready, Version, Store snapshot and Scheduled jobs among them, with their readings in words; a check named in no_answer is a problem with its reason; a droplet's card is unchanged; a five-minute producer is reporting at 5 minutes, late at 8 and silent (InstallationSilent raised) only after 15, while a plain row keeps 3 and 10; hostile or malformed system readings are dropped, never invented. */
'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {fixture,loadExperience}=require('./fixtures/intake.cjs');
const {saveIngestMapping,ingestAlertmanager,watchInstallations}=require('../routes/ingest.js');
const {readingsOf,assess,installationRecords}=require('../routes/installations.js');
const {systemText,cadenceMs}=require('../routes/system-checks.js');

const T0=Date.parse('2026-12-02T03:00:00Z'),MIN=60000;
const FLEET={host:'saas-blue',reports:'ready version store jobs disk memory backup',heartbeat_seconds:'300',ready:'1',readiness:'ready',scheduler_on:'0',
 version:'5b827907ba85a866c27f55be54c801826f889990',production_version:'d9897842388af8e5cbc36ad7676f2abad667b939',behind_commits:'1810',ahead_commits:'0',
 behind_days:'24.5',releases_behind:'1',store_digest:'c247f869ab7b',store_packages:'4',store_drift:'100',store_differ:'calendar career-hunter finance',refused_jobs:'0',
 disk_used:'88',memory_used:'85',backup_age_hours:'3.2'};
const DROPLET={host:'droplet-1',site_url:'https://example.test/health',site_up:'1',site_seconds:'0.25',kernel_up:'1',postgres_up:'1',containers:'kernel=1 postgres=1',disk_used:'41',memory_used:'52',load5:'0.4',cpus:'4',backup_age_hours:'5',backup_bytes:'50000000',targets:'site=1 node=1 postgres=1'};
const beat=annotations=>({status:'firing',labels:{alertname:'InstallationHeartbeat',severity:'heartbeat',instance:annotations.host},annotations:{summary:'alive',...annotations},startsAt:'2026-12-02T00:00:00Z',fingerprint:'beat-'+annotations.host});

/** One person, one source and its mapping over disposable SQL, as enrolment leaves them. */
async function world(name){
 const f=await fixture(),owner='systems-'+randomUUID(),pool=f.caller(owner);
 const slug=name.toLowerCase().replace(/[^a-z0-9]+/g,'-'),source=loadExperience().sourceDefinition({name,environment:slug,source:'urn:operations:source:'+slug}),sources=[source];
 await saveIngestMapping(pool,owner,{sourceId:source.id,resourceKind:'host',idLabel:'instance',scope:name,severityLabel:'severity'},sources);
 return {f,pool,owner,source,sources,
  send:(annotations,at)=>ingestAlertmanager(pool,owner,sources,source.id,{alerts:[beat(annotations)]},()=>at),
  watch:at=>watchInstallations(pool,owner,sources,()=>at),
  view:async at=>(await installationRecords(pool,owner,sources,1,()=>at))[0],
  silences:async()=>(await pool.query('SELECT record FROM operations_deliveries WHERE user_sub=$1',[owner])).rows.map(r=>r.record).filter(d=>d.normalized.data.alertType==='InstallationSilent')};
}
const byId=view=>Object.fromEntries(view.checks.map(c=>[c.id,c]));

test('a system row shows exactly the checks its fleet check reads, in words',async()=>{
 const x=await world('SaaS pair blue');
 try{
  const sent=await x.send(FLEET,T0);assert.equal(sent.heartbeat.recorded,true);
  const view=await x.view(T0+MIN),c=byId(view);
  assert.deepEqual(view.checks.map(k=>k.id),['disk','memory','backup','ready','version','store','jobs'],'no "Not reported by its collector" lines on a system row');
  assert.equal(c.ready.reading,'Ready');
  assert.deepEqual([c.version.state,c.version.reading],['warn','Kernel 5b827907: 1810 commits, 24.5 days, 1 release behind production d9897842']);
  assert.equal(c.store.reading,'c247f869ab7b: 4 packages, 100 differ from production (calendar, career-hunter, finance)');
  assert.equal(c.jobs.reading,'Its scheduler is off');
  assert.equal(view.health,'healthy');
  assert.equal(view.lateAfterSeconds,450);assert.equal(view.silentAfterSeconds,900);
 }finally{await x.f.close();}
});

test('a check the fleet check could not read is a problem with its reason, never a blank',async()=>{
 const x=await world('Bare-metal blue');
 try{
  const {ready,version,behind_commits,...rest}=FLEET;
  await x.send({...rest,no_answer:JSON.stringify({ready:'/readyz did not answer: connection refused',version:'/version answered nothing',backup:'no backup has ever run here',made_up:'x'})},T0);
  const view=await x.view(T0+MIN),c=byId(view);
  assert.deepEqual([c.ready.state,c.ready.reading],['bad','No answer: /readyz did not answer: connection refused']);
  assert.deepEqual([c.version.state,c.version.reading],['bad','No answer: /version answered nothing']);
  assert.deepEqual([c.backup.state,c.backup.reading],['bad','No answer: no backup has ever run here']);
  assert.equal(view.health,'degraded');
  assert.equal(view.checks.some(k=>k.id==='made_up'),false);
 }finally{await x.f.close();}
});

test("a droplet's card is unchanged: no system check appears and its late and silent marks stay 3 and 10 minutes",async()=>{
 const x=await world('gsq-test');
 try{
  await x.send(DROPLET,T0);
  const view=await x.view(T0+MIN);
  assert.deepEqual(view.checks.map(k=>k.id),['site','kernel','postgres','containers','disk','memory','processor','backup','offsite','updates','monitoring']);
  assert.equal(view.lateAfterSeconds,180);assert.equal(view.silentAfterSeconds,600);
  assert.equal((await x.view(T0+4*MIN)).state,'late');
 }finally{await x.f.close();}
});

test('a five-minute producer is reporting at 5 minutes, late at 8, and silent only after 15',async()=>{
 const x=await world('Trial');
 try{
  await x.send(FLEET,T0);
  assert.equal((await x.view(T0+5*MIN)).state,'reporting','between two of its own reports it is not late');
  assert.equal((await x.view(T0+8*MIN)).state,'late');
  for(let m=1;m<=14;m++)assert.deepEqual((await x.watch(T0+m*MIN)).silenced||[],[],'no silence before 15 minutes (minute '+m+')');
  assert.equal((await x.silences()).length,0);
  assert.deepEqual((await x.watch(T0+15*MIN)).silenced,['Trial']);
  assert.equal((await x.view(T0+15*MIN)).state,'silent');
  const back=await x.send(FLEET,T0+17*MIN);assert.equal(back.heartbeat.recorded,true);
  assert.equal((await x.view(T0+17*MIN)).state,'reporting');
 }finally{await x.f.close();}
});

test('a check with no read-only route is shown as not monitored with what it needs, never as a problem or a blank',async()=>{
 const x=await world('G-Squared dev blue');
 try{
  const {store_digest,store_packages,store_drift,store_differ,disk_used,memory_used,backup_age_hours,...rest}=FLEET;
  await x.send({...rest,reports:'ready version jobs',no_route:JSON.stringify({store:'its kernel reports no Store snapshot without a sign-in',disk:'its droplet reports it on its own row',memory:'its droplet reports it on its own row',backup:'its droplet reports it on its own row'})},T0);
  const view=await x.view(T0+MIN),c=byId(view);
  assert.deepEqual(view.checks.map(k=>k.id),['disk','memory','backup','ready','version','store','jobs'],'kept on the card');
  assert.deepEqual([c.store.state,c.store.reading],['unknown','Not monitored: no read-only route (its kernel reports no Store snapshot without a sign-in)']);
  assert.deepEqual([c.disk.state,c.disk.reading],['unknown','Not monitored: no read-only route (its droplet reports it on its own row)']);
  assert.equal(view.health,'healthy','a declared gap is not a problem');
 }finally{await x.f.close();}
});

test('system readings are bounded: a malformed or hostile value is absent, never invented',()=>{
 const r=readingsOf({version:'not-a-commit;rm',production_version:'D9897842',store_digest:'zz',store_label:'../../etc',readiness:'<b>ready</b>',store_differ:'ok-name BAD/name __proto__ fine',
  heartbeat_seconds:'5',behind_commits:'NaN',refused_jobs:'2',no_answer:'{"ready":"x".'+'"'.repeat(5000)});
 assert.equal(r.system?.version,undefined);assert.equal(r.system?.production,undefined,'upper case is not a commit');
 assert.equal(r.system?.digest,undefined);assert.equal(r.system?.label,undefined);assert.equal(r.system?.readiness,undefined);
 assert.deepEqual(r.system.differ,['ok-name','fine']);assert.equal(r.system.noAnswer,undefined,'an oversized no_answer is ignored');
 assert.equal(r.values.behind_commits,undefined);assert.equal(r.values.refused_jobs,2);
 assert.equal(cadenceMs(r.values),0,'under a minute is not a cadence');assert.equal(cadenceMs({heartbeat_seconds:900}),900000);assert.equal(cadenceMs({heartbeat_seconds:901}),0);
 assert.equal(systemText({no_answer:JSON.stringify({ready:'  two\nlines  '})}).noAnswer.ready,'two lines');
 const c=assess(readingsOf({reports:'jobs',refused_jobs:'3'})).checks.find(k=>k.id==='jobs');
 assert.deepEqual([c.state,c.reading],['warn','3 refused in the last 15 minutes']);
});
