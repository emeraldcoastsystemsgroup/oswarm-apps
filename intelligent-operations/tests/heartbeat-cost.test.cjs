/* CHANGE LOG: 3 | maintainer@emeraldcoastsystemsgroup.com | 1.9.15: open buckets close once an hour at the installation's own moment (nextCloseAt), in one write per day; a row from 1.9.12-1.9.14 (openBucket) keeps its bucket. */
/* CHANGE LOG: 2 | maintainer@emeraldcoastsystemsgroup.com | 1.9.14: a periodic installation scan that repeats the last one is kept two hours and a change two days; scans from before 1.9.14 go as refreshes; the newest always stays. */
/* CHANGE LOG: 1 | maintainer@emeraldcoastsystemsgroup.com | 1.9.12: what a heartbeat costs, counted at the SQL seam. On Roger's production kernel (2026-11-30) Operations' one runtime was past full with heartbeats (16.5 s of SQL each, half dropped at 60 s) and its per-minute tick was refused; the native kernel loads a whole table for each statement, and every beat read and rewrote its day row in operations_installation_days. These cases count the statements of an unchanged beat (1.9.11: eight for a desk with two on the day table, twenty-one with readings), check that a beat after the upgrade writes well-formed rows (the 21:29Z finding: malformed day rows rolled back every later beat), that the chart slot spanning the release keeps every report, and that Disconnect keeps the open bucket. */
'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {fixture,loadExperience}=require('./fixtures/intake.cjs');
const {saveIngestMapping,ingestAlertmanager,stopWatching,watchInstallations}=require('../routes/ingest.js');
const {installationRecords,nextCloseAt,LATE_MS}=require('../routes/installations.js');
const {configureStream,ingestTelemetry}=require('../routes/telemetry-store.js');

const READINGS={host:'droplet-1',site_url:'https://example.test/health',site_up:'1',site_seconds:'0.25',kernel_up:'1',postgres_up:'1',pg_connections:'9',containers:'kernel=1 postgres=1 ',disk_used:'50',memory_used:'40',cpu_used:'12',load5:'0.5',cpus:'2',targets:'kernel=1 node=1 postgres=1 site=1 '};
/** A desk's heartbeat carries no readings, only that its monitoring is alive. */
const deskBeat=()=>({status:'firing',labels:{alertname:'InstallationHeartbeat',severity:'heartbeat',instance:'desk-test',desk:'app-ops'},annotations:{summary:"This desk's monitoring is alive"},startsAt:'2026-11-03T10:00:00Z',endsAt:'0001-01-01T00:00:00Z',fingerprint:'beat000000000002'});
const beat=(extra={})=>({status:'firing',labels:{alertname:'InstallationHeartbeat',severity:'heartbeat',instance:'gsq-test'},annotations:{summary:"This installation's monitoring is alive",...READINGS,...extra},startsAt:'2026-11-03T10:00:00Z',endsAt:'0001-01-01T00:00:00Z',fingerprint:'beat000000000001'});
const T0=Date.parse('2026-11-03T12:00:00Z'),MIN=60000,HEX=/^[0-9a-f]{64}$/;
const CONTROL=new Set(['BEGIN','COMMIT','ROLLBACK']);

/** A person with one mapped source, and every statement their pool runs while recording. */
async function setup(name='gsq-test'){
 const statements=[];let recording=false;
 const f=await fixture(),owner='cost-'+Math.random().toString(16).slice(2),pool=f.caller(owner,async(when,q)=>{if(recording&&when==='before'&&!CONTROL.has(q))statements.push(q.replace(/\s+/g,' ').trim());});
 const source=loadExperience().sourceDefinition({name,environment:name,source:'urn:operations:source:'+name}),sources=[source];
 await saveIngestMapping(pool,owner,{sourceId:source.id,resourceKind:'host',idLabel:'instance',scope:name},sources);
 const send=(alerts,at)=>ingestAlertmanager(pool,owner,sources,source.id,{alerts},()=>at);
 const counted=async run=>{statements.length=0;recording=true;try{await run();}finally{recording=false;}return [...statements];};
 const rows=async table=>(await f.inspect.query('SELECT id, record, jsonb_typeof(record) AS kind FROM '+table+' WHERE user_sub=$1 ORDER BY id',[owner])).rows;
 return {f,pool,owner,source,sources,send,counted,rows,view:async(at,days=1)=>(await installationRecords(pool,owner,sources,days,()=>at))[0],close:()=>f.close()};
}
const touching=(statements,table)=>statements.filter(q=>q.includes(table));

test('an unchanged desk heartbeat in the same slot is three statements, all on the config table',async()=>{
 const x=await setup('desk-test');
 try{
  await x.send([deskBeat()],T0);await x.send([deskBeat()],T0+2*MIN);
  const statements=await x.counted(()=>x.send([deskBeat()],T0+4*MIN));
  // 1.9.11 ran eight: mapping, row, row FOR UPDATE, row UPDATE, day row FOR UPDATE, day row UPDATE, old-row move, stream.
  assert.equal(statements.length,3,statements.join('\n'));
  assert.deepEqual(statements.map(q=>q.split(' ')[0]),['SELECT','SELECT','UPDATE'],'the mapping, the row held for the update, the update');
  assert.ok(statements.every(q=>q.includes('operations_processing_config')),statements.join('\n'));
  assert.equal((await x.view(T0+4*MIN)).reports,3,'it is still a report');
 }finally{await x.close();}
});
test('a heartbeat with readings touches no day row and no scan, and feeds its readings in one INSERT',async()=>{
 const x=await setup();
 try{
  await x.send([beat()],T0);await x.send([beat()],T0+MIN);
  const statements=await x.counted(()=>x.send([beat({disk_used:'51'})],T0+2*MIN));
  assert.deepEqual(touching(statements,'operations_installation_days'),[],'the day table waits for the bucket to close');
  assert.deepEqual(touching(statements,'operations_topology_scans'),[],'no scan is due');
  const inserts=statements.filter(q=>/^INSERT INTO operations_telemetry_\d/.test(q));
  assert.equal(inserts.length,1,'eight readings, one INSERT');assert.equal((inserts[0].match(/\(\$1,/g)||[]).length,8,'with eight rows');
  assert.deepEqual(statements.filter(q=>/^SELECT record FROM operations_telemetry_\d/.test(q)),[],'readings stamped with this moment skip the duplicate reads');
  // 1.9.11 ran twenty-one: eight before the feed, then the stream, three duplicate reads, eight INSERTs and the stream's UPDATE.
  assert.ok(statements.length<=7,statements.length+' statements:\n'+statements.join('\n'));
 }finally{await x.close();}
});
test('open buckets close into the day table once an hour, at the installation\'s own moment, in one write',async()=>{
 const x=await setup();
 try{
  // D is this installation's close moment after T0 + 1 h; four reports in the 40 minutes before it touch no day row.
  const D=(nextCloseAt||(()=>T0+2*3600000))(x.source.id,T0+3600000),before=[D-40*MIN,D-39*MIN,D-25*MIN,D-10*MIN];
  for(const at of before){const statements=await x.counted(()=>x.send([beat()],at));assert.deepEqual(touching(statements,'operations_installation_days'),[],'no day row before the close: '+new Date(at).toISOString());}
  const slotOf=ms=>Math.floor(ms/900000);
  const closing=await x.counted(()=>x.send([beat()],D+1000));
  assert.equal(touching(closing,'operations_installation_days').filter(q=>q.startsWith('UPDATE')||q.startsWith('INSERT')).length,1,'every closed bucket of the day in one write');
  assert.equal(closing.filter(q=>q.includes("LIKE 'installation-day:%'")).length,1,'the old-row move runs with the close');
  const day=(await x.rows('operations_installation_days'))[0].record,closed=before.filter(at=>slotOf(at)!==slotOf(D+1000)).length;
  assert.equal(Object.values(day.buckets).reduce((n,b)=>n+b.n,0),closed,'each report before the current slot, once');
  const row=(await x.rows('operations_processing_config')).find(r=>r.id==='installation:'+x.source.id).record;
  assert.equal(row.openBuckets.length,1,'only the current slot stays open');assert.equal(row.nextCloseAt,D+3600000,'and the next close is an hour on');
  const quiet=await x.counted(()=>x.send([beat()],D+20*MIN));assert.deepEqual(touching(quiet,'operations_installation_days'),[],'a new slot before the next close writes nothing there');
 }finally{await x.close();}
});
test('a heartbeat after the upgrade writes well-formed rows, and the slot spanning the release keeps every report',async()=>{
 const x=await setup();
 try{
  // The state 1.9.11 left: the installation's row without open buckets, and today's day row holding two reports of the current slot.
  await x.send([beat()],T0-20*MIN);
  const key='installation:'+x.source.id,row=(await x.rows('operations_processing_config')).find(r=>r.id===key).record;delete row.openBuckets;delete row.nextCloseAt;
  await x.pool.query('UPDATE operations_processing_config SET record=$3 WHERE user_sub=$1 AND id=$2',[x.owner,key,JSON.stringify(row)]);
  const day=new Date(T0).toISOString().slice(0,10),dayId='installation-day:'+x.source.id+':'+day;
  await x.pool.query('DELETE FROM operations_installation_days WHERE user_sub=$1',[x.owner]);
  await x.pool.query('INSERT INTO operations_installation_days(user_sub,id,revision,record) VALUES($1,$2,1,$3)',[x.owner,dayId,JSON.stringify({sourceId:x.source.id,day,buckets:{705:{n:1,m:{disk_used:[70,70,70,1]}},720:{n:2,m:{disk_used:[60,60,120,2]}}}})]);
  await x.send([beat()],T0+MIN);
  const point=(await x.view(T0+MIN)).history.series.disk_used.find(p=>p[0]===T0);
  assert.deepEqual(point,[T0,56.667,50,60],'the day table\'s two reports and the open bucket\'s one make one point');
  await x.send([beat({disk_used:'40'})],T0+16*MIN);await x.send([beat({disk_used:'40'})],nextCloseAt(x.source.id,T0+16*MIN));
  const days=await x.rows('operations_installation_days'),config=await x.rows('operations_processing_config');
  assert.deepEqual(days.map(r=>r.id),[dayId]);
  for(const r of days){
   assert.equal(r.kind,'object','a day row is a JSON object, never a string');
   const m=/^installation-day:([0-9a-f]{64}):(\d{4}-\d{2}-\d{2})$/.exec(r.id);assert.ok(m,r.id);assert.ok(HEX.test(r.record.sourceId));
   assert.equal(r.record.sourceId,m[1]);assert.equal(r.record.day,m[2]);
   for(const [minute,bucket]of Object.entries(r.record.buckets)){
    assert.ok(Number(minute)%15===0&&Number(minute)>=0&&Number(minute)<1440,minute);assert.ok(Number.isInteger(bucket.n)&&bucket.n>0);
    for(const [min,max,,count]of Object.values(bucket.m))assert.ok(min<=max&&Number.isInteger(count)&&count>0);
   }
  }
  assert.deepEqual(days[0].record.buckets['720'],{n:3,m:{disk_used:[50,60,170,3],site_seconds:[0.25,0.25,0.25,1],site_up:[1,1,1,1],memory_used:[40,40,40,1],cpu_used:[12,12,12,1],load5:[0.5,0.5,0.5,1],pg_connections:[9,9,9,1],containers_running:[2,2,2,1]}},'closed into the slot 1.9.11 began');
  assert.deepEqual(days[0].record.buckets['705'],{n:1,m:{disk_used:[70,70,70,1]}},'the earlier slot is untouched');
  const state=config.find(r=>r.id===key);assert.equal(state.kind,'object');assert.equal(state.record.openBucket,undefined,'the 1.9.12 field is gone');
  assert.ok(state.record.openBuckets.length>=1&&state.record.openBuckets.every(b=>b.day===day&&b.minute%15===0&&b.minute!==720&&b.n>=1&&b.m.disk_used[0]===40),JSON.stringify(state.record.openBuckets));
  assert.equal(config.filter(r=>r.id.startsWith('installation-day:')).length,0,'no day row lands in the config table');
  // A first report from a person who never had one is well formed too.
  const fresh=await setup('fresh-test');
  try{await fresh.send([beat()],T0);const rows=await fresh.rows('operations_processing_config');assert.ok(rows.every(r=>r.kind==='object'));assert.equal((await fresh.rows('operations_installation_days')).length,0);}finally{await fresh.close();}
 }finally{await x.close();}
});
test('a row from 1.9.12-1.9.14 keeps its one open bucket, which closes at the hourly moment',async()=>{
 const x=await setup();
 try{
  await x.send([beat()],T0);
  const key='installation:'+x.source.id,day=new Date(T0).toISOString().slice(0,10),row=(await x.rows('operations_processing_config')).find(r=>r.id===key).record;
  delete row.openBuckets;delete row.nextCloseAt;row.openBucket={day,minute:720,n:2,m:{disk_used:[60,60,120,2]}};
  await x.pool.query('UPDATE operations_processing_config SET record=$3 WHERE user_sub=$1 AND id=$2',[x.owner,key,JSON.stringify(row)]);
  await x.send([beat()],T0+MIN);
  assert.deepEqual((await x.view(T0+MIN)).history.series.disk_used.find(p=>p[0]===T0),[T0,56.667,50,60],'its reports are charted');
  await x.send([beat()],T0+15*MIN);await x.send([beat()],nextCloseAt(x.source.id,T0+15*MIN));
  const closed=(await x.rows('operations_installation_days'))[0].record.buckets['720'];assert.equal(closed.n,3);assert.deepEqual(closed.m.disk_used,[50,60,170,3]);
 }finally{await x.close();}
});
test('Systems keeps its standing: reporting, late, and silent then cleared by the next report',async()=>{
 const x=await setup();
 try{
  await x.send([beat()],T0);await x.send([beat()],T0+MIN);
  assert.equal((await x.view(T0+MIN+30000)).state,'reporting');
  assert.equal((await x.view(T0+MIN+LATE_MS)).state,'late');
  for(let m=2;m<11;m++)assert.deepEqual((await watchInstallations(x.pool,x.owner,x.sources,()=>T0+m*MIN)).silenced,[],'minute '+m);
  const raised=await watchInstallations(x.pool,x.owner,x.sources,()=>T0+12*MIN);assert.deepEqual(raised.silenced,['gsq-test'],'InstallationSilent fires once');
  assert.deepEqual((await watchInstallations(x.pool,x.owner,x.sources,()=>T0+13*MIN)).silenced,[]);
  const back=await x.send([beat()],T0+14*MIN);assert.equal(back.heartbeat.silence.minutes,13,'the next report ends it');
  const v=await x.view(T0+14*MIN);assert.equal(v.state,'reporting');assert.equal(v.reports,3);
  assert.deepEqual(v.history.series.disk_used.map(p=>p[0]),[T0],'all three reports chart in their slot');
 }finally{await x.close();}
});
test('Disconnect keeps the open bucket with the rest of the history',async()=>{
 const x=await setup();
 try{
  await x.send([beat()],T0);await x.send([beat({disk_used:'60'})],T0+MIN);
  await stopWatching(x.pool,x.owner,x.sources,x.source.id,()=>T0+2*MIN,{disconnect:true});
  const days=await x.rows('operations_installation_days');assert.equal(days.length,1);
  assert.deepEqual(days[0].record.buckets['720'].m.disk_used,[50,60,110,2]);
 }finally{await x.close();}
});
test('a fresh telemetry batch stores what a checked one stores, and the key still refuses a repeat',async()=>{
 const f=await fixture(),owner='fresh-'+Math.random().toString(16).slice(2),statements=[];let recording=false;
 const pool=f.caller(owner,async(when,q)=>{if(recording&&when==='before'&&!CONTROL.has(q))statements.push(q);});
 try{
  const source=loadExperience().sourceDefinition({name:'bank-test',environment:'bank-test',source:'urn:operations:source:bank-test'});
  await configureStream(pool,owner,source,{resourceKind:'host',idAttribute:'host.id',scopeAttribute:'site.id'},0);
  const batch=at=>({resourceMetrics:[{resource:{attributes:[{key:'host.id',value:{stringValue:'h'}},{key:'site.id',value:{stringValue:'s'}}]},scopeMetrics:[{metrics:['a','b','c'].map(name=>({name,unit:'1',gauge:{dataPoints:[{timeUnixNano:String(BigInt(at)*1000000n),asDouble:1}]}}))}]}]});
  recording=true;const stored=await ingestTelemetry(pool,owner,source,'otlp-metrics',batch(T0),()=>new Date(T0).toISOString(),{fresh:true});recording=false;
  assert.equal(stored.accepted,3);assert.equal(statements.filter(q=>q.startsWith('INSERT')).length,1);
  assert.equal((await f.inspect.query('SELECT count(*)::int AS n FROM operations_telemetry_0 WHERE user_sub=$1',[owner])).rows[0].n,3);
  await assert.rejects(ingestTelemetry(pool,owner,source,'otlp-metrics',batch(T0),()=>new Date(T0).toISOString(),{fresh:true}),'a repeat is refused, never stored twice');
  const checked=await ingestTelemetry(pool,owner,source,'otlp-metrics',batch(T0),()=>new Date(T0).toISOString());assert.equal(checked.duplicates,3,'the checked path still answers a retry');
  assert.equal((await f.inspect.query('SELECT count(*)::int AS n FROM operations_telemetry_0 WHERE user_sub=$1',[owner])).rows[0].n,3);
 }finally{await f.close();}
});
test('a periodic scan that repeats the last one is kept two hours, a change two days, and the newest always stays',async()=>{
 const x=await setup();
 try{
  const HOUR=3600000,scans=async()=>(await x.pool.query("SELECT record->>'scanId' AS id, observed_at FROM operations_topology_scans WHERE user_sub=$1 ORDER BY observed_at",[x.owner])).rows.map(r=>r.id);
  await x.send([beat()],T0);
  // A scan written before 1.9.14 carries no mark.
  await x.pool.query("INSERT INTO operations_topology_scans(user_sub,id,source_uri,collection_id,observed_at,payload_hash,record) VALUES($1,$2,$3,$4,$5,$6,$7)",[x.owner,'f'.repeat(64),x.source.source,'installation:gsq-test',new Date(T0-5*HOUR).toISOString(),'0'.repeat(64),JSON.stringify({scanId:'installation-legacy',collectionId:'installation:gsq-test',observedAt:new Date(T0-5*HOUR).toISOString(),complete:true,failures:[],assets:[],relationships:[]})]);
  for(let i=1;i<=3;i++)await x.send([beat()],T0+i*11*60000);
  await x.send([beat({containers:'kernel=0 postgres=1 '})],T0+40*60000);
  const before=await scans();
  assert.equal(before.filter(id=>id.startsWith('installation-change-')).length,2,'the first scan and the containers change are changes: '+before.join(' '));
  assert.equal(before.filter(id=>/^installation-\d+$/.test(id)).length,3,'the ten-minute repeats are refreshes');
  // Three hours on, with the hourly prune due: the refreshes and the legacy scan are past two hours, the changes are not past two days.
  await x.send([beat({containers:'kernel=0 postgres=1 '})],T0+3*HOUR+40*60000);
  const after=await scans();
  assert.ok(!after.includes('installation-legacy'),'a scan from before 1.9.14 goes as a refresh');
  assert.equal(after.filter(id=>/^installation-\d+$/.test(id)).length,1,'only the newest refresh, the one just written, stays: '+after.join(' '));
  assert.equal(after.filter(id=>id.startsWith('installation-change-')).length,2,'the changes stay for two days');
  await x.send([beat()],T0+3*86400000);
  const later=await scans();assert.equal(later.length,1,'past two days only the newest scan is left: '+later.join(' '));assert.ok(later[0].startsWith('installation-change-'),'and it records the change back');
 }finally{await x.close();}
});
