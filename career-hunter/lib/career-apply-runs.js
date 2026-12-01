/** CHANGE LOG
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Lane APPLY-I: a run also records who pressed Submit (submittedBy: you or career) and whether Career pressed it once without the employer's confirmation being seen (pressedByCareer).
 * 1 | maintainer@emeraldcoastsystemsgroup.com | 1.70.0 (Fill it in on my Chrome, design APPLY-ORBIT 4.7 and 5.1): the person's own record of each assisted application, apply-runs.json beside the submission queue. One approval binds one job's exact packet for 24 hours; it may start again (Go on) while it lasts, because it never submits, and each start is its own attempt with its own frozen input file (apply-<id>-<attempt>.json) and request digest over the same approved task. A job holds one run at a time; a changed packet needs that run stopped or ended first. Nothing here starts work: the routes publish the input before any kernel call.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | 1.76.12 (the PointClickCare check run, 2026-11-26): the kernel refused the start (the Lever rules of 1.76.10 named a slot it does not take), the run stayed approved, its ticket had ended so Stop was refused, and for a day no corrected approval of that job could be made (run_conflict). An approval that never started is now replaced by a newer approval of other documents and marked stopped; one that started still holds the job.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | A run also records bankedAttempts, the attempts whose end Career read for the answers the person kept on their question cards (career-apply-sync.js banks them itself), so each attempt is read for them once.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.0, Apply for me: an approval may say who made it and why (approve's {by, again}): by 'apply-for-me' when the person's Apply for me setting approved it, kept as approvedBy on the run and on its approved event, the job's history; again 'answers' when the same packet was approved again before its first start with the answers the person's Saved answers and record give now. A person's own press records neither, as before.
 * 6 | maintainer@emeraldcoastsystemsgroup.com | The owner's live data, 2026-11-28: runs Career paused at its five-minute wait for the person ("Paused: Career waited 5 minutes for you to answer its question. Nothing was submitted. Press Go on to start again.") held their jobs until expiresAt, up to a day, with their tickets ended and nothing to stop; after the documents revision moved to 2 every newer approval of those jobs (Apply for me's, with fresh documents) was refused run_conflict, and Go on would have resumed the stale documents. A newer approval of other documents now replaces a holding run that is not on the computer and pressed no Submit (REPLACED: approved, as before, and paused), marking it stopped with its reason and the newer run's id (replacedBy, on the run and on its stopped event), the newer run naming the one it replaced (replaces). Queued, running, waiting and ready (filled, waiting for the person's own Submit) are on the computer and still refuse it with run_conflict, as does any run that pressed Submit.
 * 7 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.10: replaceable is exported, so Apply for me tells a job's form as free by the rule an approval of other documents meets here (a job refused because another run held its form is chosen again once no run holds it that a new approval would not replace; career-apply-for-me-ends.js).
 * 8 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.11 (the lead's read of the owner's store, 2026-11-29 08:15 UTC: 480 of the 500 runs kept, none ever moved out; past 500 every approval that needed a new run was refused "Assisted application history is full.", whoever approved it): old runs never block a new approval. When a new run would take apply-runs.json past KEEP_RUNS (500) runs or ROOM_BYTES (3 MiB), approve() first moves its oldest archivable runs (by last change) to the person's archive in the same store (career-apply-runs-archive.js, one file a job), until it holds KEEP_TO (400) runs and KEEP_TO_BYTES (2 MiB) or none is left to move; apply-runs.json records how many moved and the newest change among them (archived). Never moved: a run that is open or waiting (approved, queued, running, waiting, ready, paused), and a failed or not-seen run while its approval lasts, since Go on may start it; the latest run of any job (its newest approval, its newest change and its newest state, every one tied with it included); every run of a job not applied or later and not ended for good (removed by the person, or its posting closed), read from the person's own job rows (room.rows); a run in which Submit was pressed, by the person or by Career; a run the fill-in queue names (room.queued); a run with a started attempt whose kept answers Career has not banked yet. When the job rows or the queue cannot be read nothing moves. The approval is refused "Assisted application history is full." only past MAX_RUNS (2000), or past MAX_BYTES (4 MiB) when written, as every file of the store stays bounded. listed() (a job's runs) and recent() (the newest runs) read the archive beside apply-runs.json, recent() only when apply-runs.json cannot tell that its own newest runs are all newer than every archived one; find() reads one run from either, read only, for its receipt, pictures and confirmation. get(), update() and every writer still read apply-runs.json alone, so nothing archived is started, changed or bound again. The caller hands its log (room.log; listed, recent and find take one too), so this file still loads with no kernel module, as the suites that require it directly expect.
 */
'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const queue=require('./career-submission-queue'),archive=require('./career-apply-runs-archive');
const FILE='apply-runs.json',KEEP_RUNS=500,KEEP_TO=400,MAX_RUNS=2000,MAX_BYTES=4*1024*1024,ROOM_BYTES=3*1024*1024,KEEP_TO_BYTES=2*1024*1024;
const MAX_INPUT=1024*1024,MAX_ATTEMPTS=12,DAY=24*60*60*1000;
const ID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/,HASH=/^[a-f0-9]{64}$/;
const STATUSES=new Set(['approved','queued','running','waiting','ready','submitted','not_seen','paused','stopped','failed']);
/** A run that holds its job: another approval of different documents waits until it ends, or replaces it (REPLACED). */
const HOLDING=new Set(['approved','queued','running','waiting','ready','paused']);
/**
 * The holding runs a newer approval of other documents replaces, with the reason each is stopped with: none of them is on
 * the computer. Approved: it never started, or its start was refused (its ticket may have ended, so it cannot be stopped).
 * Paused: its last attempt ended at Career's wait for the person and nothing was submitted; Go on would start the old
 * documents again. Queued, running, waiting and ready (filled, waiting for the person's own Submit) are on the computer and
 * hold the job until they end or are stopped.
 */
const REPLACED={approved:'Replaced by a newer approval before it started. Nothing was submitted.',paused:'Replaced by a newer approval while it was paused. Nothing was submitted.'};
/** Whether Submit was pressed in this run, by the person or by Career: such a run is never replaced, whatever it says now. */
const pressedSubmit=run=>Boolean(run.submittedAt||run.submittedBy||run.pressedByCareer||run.confirmationFile);
/** @description Whether a newer approval of other documents replaces this holding run. @param {object} run @returns {boolean} */
const replaceable=run=>Object.hasOwn(REPLACED,run.status)&&!pressedSubmit(run);
const PATCH=['status','reason','nativeTicketId','live','keptCards','bankedAttempts','receiptFile','pictures','confirmationFile','confirmationSha256','confirmationText','submittedAt','changes','attemptWork','submittedBy','pressedByCareer'];
const fail=(code,message,status=409)=>{throw new queue.SubmissionError(code,message,status);};
/**
 * @description Whether one record is a whole run kept under its own id, as apply-runs.json and its archive hold them.
 * @param {string} id @param {object} run @returns {boolean}
 */
const validRun=(id,run)=>ID.test(id)&&run?.id===id&&STATUSES.has(run.status)&&HASH.test(run.packetDigest||'')&&Number.isSafeInteger(run.postingId)
 &&Array.isArray(run.attempts)&&Array.isArray(run.events);

/**
 * @description The person's assisted application records. @param {string} dir Their own store.
 * @returns {{version:number,runs:object,archived?:{runs:number,newest:string}}} archived: what moved to the archive so far.
 */
function read(dir){
 const file=path.join(dir,FILE);let stat;
 try{stat=fs.lstatSync(file);}catch(error){if(error.code==='ENOENT')return {version:1,runs:{}};throw error;}
 if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1||stat.size>MAX_BYTES)fail('runs_unavailable','Assisted application records are unavailable.',503);
 const data=JSON.parse(fs.readFileSync(file,'utf8'));
 if(data?.version!==1||!data.runs||typeof data.runs!=='object'||Array.isArray(data.runs)||Object.entries(data.runs).some(([id,run])=>!validRun(id,run)))
  fail('runs_invalid','Assisted application records need repair.',503);
 return data;
}
function write(dir,state){
 const bytes=JSON.stringify(state)+'\n';if(Buffer.byteLength(bytes)>MAX_BYTES)fail('runs_full','Assisted application history is full.');
 const file=path.join(dir,FILE),temp=file+'.'+crypto.randomUUID()+'.tmp';
 try{fs.writeFileSync(temp,bytes,{mode:0o600,flag:'wx'});const fd=fs.openSync(temp,'r');try{fs.fsyncSync(fd);}finally{fs.closeSync(fd);}fs.renameSync(temp,file);}
 finally{try{fs.unlinkSync(temp);}catch(error){if(error.code!=='ENOENT')throw error;}}
}
/** @description One run, or a 404. @param {string} dir @param {string} id @returns {object} */
function get(dir,id){const run=ID.test(id||'')&&read(dir).runs[id];if(!run)fail('run_not_found','This assisted application was not found.',404);return run;}
function mutate(dir,id,change,now=Date.now()){
 const state=read(dir),run=ID.test(id||'')&&state.runs[id];if(!run)fail('run_not_found','This assisted application was not found.',404);
 const before=run.status;change(run);run.updatedAt=new Date(now).toISOString();
 if(run.status!==before){run.events.push({at:run.updatedAt,kind:run.status});run.events=run.events.slice(-60);}
 write(dir,state);return run;
}
/** Who an approval may name besides the person's own press: their Apply for me setting. */
const BY=new Set(['apply-for-me']),AGAIN=new Set(['answers']);
/**
 * @description Stop a holding run that a newer approval replaces, with its reason, and record the event: the run and its
 * stopped event name the newer run (replacedBy), so the job's history says what replaced it. @param {object} run
 * @param {string} by The newer run's id. @param {string} at When. @returns {void}
 */
function replace(run,by,at){
 const reason=REPLACED[run.status];
 Object.assign(run,{status:'stopped',live:null,reason,replacedBy:by,updatedAt:at});
 run.events.push({at,kind:'stopped',replacedBy:by});run.events=run.events.slice(-60);
}
/** Job statuses after which nothing more is sent for the job: applied or later, and removed by the person. */
const SETTLED=new Set(['applied','interview','offer','rejected','dismissed']);
/** @description Whether a job is applied or ended for good, by its own row: applied or later, removed, or its posting closed. */
const settled=row=>Boolean(row)&&(SETTLED.has(row.status||'')||row.active===0);
/** @description Whether a run may still change: one that holds its job, or a failed or not-seen run whose approval lasts (Go on). */
const stillOpen=(run,now)=>HOLDING.has(run.status)||['failed','not_seen'].includes(run.status)&&!(Date.parse(run.expiresAt)<=now);
/** @description Whether a started attempt of the run waits for Career to bank what the person kept on its cards (career-apply-sync bankEarlier). */
const unbanked=run=>ID.test(run.nativeTicketId||'')&&run.attempts.some(attempt=>ID.test(attempt.workId||'')&&!(run.bankedAttempts||[]).includes(attempt.n));
/** When a run reached its state: its last status change (as Didn't go through reads it). */
const changedAt=run=>{const event=run.events.at(-1);return event&&event.kind===run.status&&event.at?event.at:run.updatedAt;};
/**
 * @description The runs that are a job's latest by any reading, every one tied with it included: its newest approval, its
 * newest change and its newest state. @param {object[]} list One job's runs. @returns {string[]} Their ids.
 */
function latestIds(list){
 const out=[];
 for(const key of [run=>String(run.createdAt),run=>String(run.updatedAt),run=>String(changedAt(run))]){
  const top=list.map(key).sort().at(-1);out.push(...list.filter(run=>key(run)===top).map(run=>run.id));
 }
 return out;
}
const oldestFirst=(a,b)=>String(a.updatedAt).localeCompare(String(b.updatedAt))||String(a.createdAt).localeCompare(String(b.createdAt));
/**
 * @description The runs apply-runs.json may move to the archive, oldest change first: ended, not the latest of their job,
 * no Submit pressed, every kept answer banked, not named by the fill-in queue, and of a job applied or ended for good.
 * @param {object} state apply-runs.json. @param {{rows:(ids:number[])=>Map<number,object>,queued:()=>Set<string>}} room
 * The person's job rows by posting id and the run ids the fill-in queue names. @param {number} now @returns {object[]}
 */
function archivable(state,{rows,queued},now){
 const all=Object.values(state.runs),jobs=new Map();
 for(const run of all){if(!jobs.has(run.postingId))jobs.set(run.postingId,[]);jobs.get(run.postingId).push(run);}
 const latest=new Set([...jobs.values()].flatMap(latestIds));
 const ended=all.filter(run=>!latest.has(run.id)&&!stillOpen(run,now)&&!pressedSubmit(run)&&!unbanked(run));
 if(!ended.length)return [];
 const named=queued(),own=rows([...new Set(ended.map(run=>run.postingId))]);
 if(!(named instanceof Set)||!(own instanceof Map))return [];
 return ended.filter(run=>!named.has(run.id)&&settled(own.get(run.postingId))).sort(oldestFirst);
}
/** @description Whether a new run would take apply-runs.json past KEEP_RUNS runs or ROOM_BYTES. @param {object} state @returns {boolean} */
const full=state=>Object.keys(state.runs).length>=KEEP_RUNS||Buffer.byteLength(JSON.stringify(state))>=ROOM_BYTES;
/** @description The oldest archivable runs to move, until KEEP_TO runs and KEEP_TO_BYTES are left. @returns {object[]} */
function toMove(state,list){
 let count=Object.keys(state.runs).length,bytes=Buffer.byteLength(JSON.stringify(state));const out=[];
 for(const run of list){
  if(count<=KEEP_TO&&bytes<=KEEP_TO_BYTES)break;
  out.push(run);count-=1;bytes-=Buffer.byteLength(JSON.stringify(run));
 }
 return out;
}
/** @description The newest change among the archived runs, with these moved now. @returns {string} */
const newestOf=(state,moved)=>moved.map(run=>String(run.updatedAt)).concat(typeof state.archived?.newest==='string'?[state.archived.newest]:[]).sort().at(-1);
/**
 * @description Make room before a new run: move the oldest archivable runs to the person's archive (archivable, toMove),
 * keep in apply-runs.json how many moved so far and the newest change among them (archived), and write it. Nothing moves
 * without the person's job rows, queue and log (room), or when they cannot be read; the archive's own refusal moves nothing.
 * @param {string} dir @param {object} state apply-runs.json as read for this approval.
 * @param {{rows:Function,queued:Function,log:object}|undefined} room @param {number} now @returns {number} How many runs moved.
 */
function makeRoom(dir,state,room,now){
 if(!room)return 0;
 let kept;
 try{kept=new Set(archive.put(dir,toMove(state,archivable(state,room,now)),{valid:validRun,log:room.log}));}
 catch(error){room.log.error({err:error},'old apply runs not moved to the archive; the approval goes on within the hard limit');return 0;}
 if(!kept.size)return 0;
 const moved=[...kept].map(id=>state.runs[id]);
 for(const id of kept)delete state.runs[id];
 state.archived={runs:(Number.isSafeInteger(state.archived?.runs)?state.archived.runs:0)+moved.length,newest:newestOf(state,moved)};
 write(dir,state);
 room.log.info({moved:moved.length,left:Object.keys(state.runs).length},'old finished apply runs moved to the archive');
 return moved.length;
}
/**
 * @description Record one approval of one job's exact packet. The same packet approved again is the same run. A different
 * packet replaces a run that holds the job while none of it is on the computer and no Submit was pressed (REPLACED:
 * approved or paused), and is refused while one is (queued, running, waiting or ready). A new run that would take the
 * record past KEEP_RUNS first makes room (makeRoom); it is refused only past MAX_RUNS. @param {string} dir
 * @param {object} built career-apply-packet build() output. @param {{title:string,company:string}} posting @param {number} [now]
 * @param {{by?:string,again?:string,room?:object}} [how] by: 'apply-for-me' when the person's Apply for me setting approved it; again:
 * 'answers' when the same packet is approved again with the person's answers as they are now. Both are kept on the run and
 * on its approved event, the job's history. room: the person's job rows and fill-in queue, which runs may move (archivable).
 * @returns {{run:object,deduped:boolean}} A run that replaced another names it (replaces).
 */
function approve(dir,built,posting,now=Date.now(),{by,again,room}={}){
 if(by!==undefined&&!BY.has(by)||again!==undefined&&!AGAIN.has(again))fail('invalid_run_update','Unsupported approval.');
 const state=read(dir),postingId=built.task.postingId;
 const holding=Object.values(state.runs).find(run=>run.postingId===postingId&&HOLDING.has(run.status)&&Date.parse(run.expiresAt)>now);
 if(holding&&holding.packetDigest===built.packetDigest)return {run:holding,deduped:true};
 if(holding&&!replaceable(holding))fail('run_conflict','Career is already filling in this job’s form with other documents. Stop it before approving these.');
 if(full(state))makeRoom(dir,state,room,now);
 if(Object.keys(state.runs).length>=MAX_RUNS)fail('runs_full','Assisted application history is full.');
 const id=crypto.randomUUID(),at=new Date(now).toISOString();
 if(holding)replace(holding,id,at);
 state.runs[id]={id,postingId,url:built.task.url,origin:new URL(built.task.url).origin,site:built.site.id,title:String(posting.title||'').slice(0,300),
  company:String(posting.company||'').slice(0,300),packetDigest:built.packetDigest,status:'approved',reason:'',approvedAt:at,createdAt:at,updatedAt:at,
  expiresAt:new Date(now+DAY).toISOString(),attempts:[],nativeTicketId:null,links:built.links,keptCards:[],...(holding?{replaces:holding.id}:{}),
  ...(by?{approvedBy:by}:{}),...(again?{approvedAgain:again}:{}),events:[{at,kind:'approved',...(by?{by}:{}),...(again?{again}:{})}]};
 write(dir,state);return {run:state.runs[id],deduped:false};
}
const inputFile=(dir,id,n)=>path.join(dir,'apply-'+id+'-'+n+'.json');
/**
 * @description Publish one attempt's frozen input before anything starts it. @param {string} dir @param {string} id
 * @param {object} input career-apply-packet input() output. @returns {object} The run.
 */
function publish(dir,id,input){
 const n=input.attempt,name=inputFile(dir,id,n),bytes=JSON.stringify(input);
 if(Buffer.byteLength(bytes)>MAX_INPUT)fail('packet_too_large','These documents are too large to send to your computer (1 MB in all).');
 return mutate(dir,id,run=>{
  if(run.attempts.some(attempt=>attempt.n===n))return;
  if(n!==run.attempts.length+1||n>MAX_ATTEMPTS)fail('attempt_out_of_order','This application cannot start again now.');
  const temp=name+'.'+crypto.randomUUID()+'.tmp';
  try{fs.writeFileSync(temp,bytes,{mode:0o600,flag:'wx'});fs.renameSync(temp,name);}finally{try{fs.unlinkSync(temp);}catch(error){if(error.code!=='ENOENT')throw error;}}
  run.attempts.push({n,requestDigest:input.requestDigest,workId:null,startedAt:null});
 });
}
/**
 * @description One attempt's input exactly as approved, refused when the file or its digest changed.
 * @param {string} dir @param {string} id @param {number} n @returns {object} The input.
 */
function snapshot(dir,id,n){
 const run=get(dir,id),attempt=run.attempts.find(item=>item.n===n),name=inputFile(dir,id,n);
 let stat;try{stat=fs.lstatSync(name);}catch{fail('input_unavailable','The approved input is unavailable.');}
 if(!attempt||!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1||stat.size>MAX_INPUT)fail('input_unavailable','The approved input is unavailable.');
 const input=JSON.parse(fs.readFileSync(name,'utf8')),{requestDigest,...bound}=input;
 if(input.intentId!==id||input.attempt!==n||requestDigest!==attempt.requestDigest||queue.jsonDigest(bound)!==requestDigest)fail('input_changed','The approved input changed.');
 return input;
}
/**
 * @description Change what Career knows about a run. Only the listed fields; a run that ended stays ended.
 * @param {string} dir @param {string} id @param {object} patch @param {number} [now] @returns {object} The run.
 */
function update(dir,id,patch,now=Date.now()){
 if(Object.keys(patch).some(key=>!PATCH.includes(key)))fail('invalid_run_update','Unsupported assisted application update.');
 if(patch.status&&!STATUSES.has(patch.status))fail('invalid_run_update','Unsupported assisted application state.');
 return mutate(dir,id,run=>{
  if(['submitted','stopped'].includes(run.status)&&patch.status&&patch.status!==run.status)fail('run_finished','This application has ended.');
  if(patch.nativeTicketId&&(!ID.test(patch.nativeTicketId)||run.nativeTicketId&&run.nativeTicketId!==patch.nativeTicketId))fail('native_binding_changed','The application’s ticket changed.');
  const {attemptWork,...rest}=patch;
  if(attemptWork){const attempt=run.attempts.find(item=>item.n===attemptWork.n);if(!attempt||attempt.workId&&attempt.workId!==attemptWork.workId||!ID.test(attemptWork.workId||''))
   fail('native_binding_changed','The application’s work reference changed.');attempt.workId=attemptWork.workId;attempt.startedAt=attempt.startedAt||new Date(now).toISOString();}
  Object.assign(run,rest);
 },now);
}
/** @description A run as its owner's pages read it: no request digests and no input. @param {object} run @returns {object} */
function publicRun(run){
 const {links,attempts,...rest}=run;
 return {...rest,attempt:attempts.length,attemptsStarted:attempts.filter(item=>item.workId).length,expired:Date.parse(run.expiresAt)<=Date.now()};
}
/** Newest change first, as the run list has always been ordered. */
const newestFirst=(a,b)=>String(b.updatedAt).localeCompare(String(a.updatedAt));
/**
 * @description One job's runs, newest change first: those apply-runs.json holds and those its archive keeps, the record's own
 * copy first when both hold one. An archive file that cannot be read is logged and the record's runs are listed.
 * @param {string} dir @param {number} postingId @param {object} log The caller's log. @returns {object[]}
 */
function listed(dir,postingId,log){
 const own=Object.values(read(dir).runs).filter(run=>run.postingId===postingId),seen=new Set(own.map(run=>run.id));
 let old=[];
 try{old=archive.forJob(dir,postingId,{valid:validRun}).filter(run=>!seen.has(run.id));}
 catch(error){log.error({err:error,postingId},'apply runs archive of a job unreadable; its runs are listed without it');}
 return own.concat(old).sort(newestFirst);
}
/**
 * @description The person's newest runs, newest change first, at most `limit`. The archive is read only when apply-runs.json
 * cannot tell that `limit` of its own runs are newer than every run it moved (archived.newest).
 * @param {string} dir @param {number} limit @param {object} log The caller's log. @returns {object[]}
 */
function recent(dir,limit,log){
 const state=read(dir),own=Object.values(state.runs).sort(newestFirst);
 if(state.archived===undefined)return own.slice(0,limit);
 const through=typeof state.archived?.newest==='string'?state.archived.newest:null;
 if(through!==null&&own.filter(run=>String(run.updatedAt).localeCompare(through)>0).length>=limit)return own.slice(0,limit);
 const seen=new Set(own.map(run=>run.id));
 return own.concat(archive.all(dir,{valid:validRun,log}).filter(run=>!seen.has(run.id))).sort(newestFirst).slice(0,limit);
}
/**
 * @description One run, from apply-runs.json or its archive, to read only: its receipt, pictures and confirmation. Every
 * writer reads get(), which knows apply-runs.json alone. @param {string} dir @param {string} id @param {object} log
 * The caller's log. @returns {object}
 */
function find(dir,id,log){
 if(!ID.test(id||''))fail('run_not_found','This assisted application was not found.',404);
 const run=read(dir).runs[id]||archive.find(dir,id,{valid:validRun,log});
 if(!run)fail('run_not_found','This assisted application was not found.',404);
 return run;
}
module.exports={HOLDING,REPLACED,KEEP_RUNS,KEEP_TO,MAX_RUNS,replaceable,read,get,find,listed,recent,approve,publish,snapshot,update,publicRun};
