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
const PATCH=['status','reason','nativeTicketId','live','keptCards','bankedAttempts','receiptFile','pictures','confirmationFile','confirmationSha256','confirmationText','submittedAt','changes','attemptWork','submittedBy','pressedByCareer','heldFor','stoppedByYou','lostWork','postingNote','lastSeen'];
const noteOf=value=>typeof value==='string'&&value.trim()?value.trim().slice(0,300):null;
const validSeen=value=>{
 if(value===null)return true;
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 if(typeof value.url!=='string'||value.url.length>300||typeof value.heading!=='string'||value.heading.length>200||!Array.isArray(value.buttons)||value.buttons.length>50)return false;
 return value.buttons.every(b=>b&&typeof b==='object'&&!Array.isArray(b)&&typeof b.label==='string'&&b.label.length<=120&&(!('enabled' in b)||typeof b.enabled==='boolean')&&(!('auto' in b)||(typeof b.auto==='string'&&b.auto.length<=120)));
};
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
 try{const fd=fs.openSync(temp,'wx',0o600);try{fs.writeFileSync(fd,bytes);fs.fsyncSync(fd);}finally{fs.closeSync(fd);}fs.renameSync(temp,file);}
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
/**
 * Who approved a run: the person themselves on the job's page or the concierge's card (you), or Career on its own (its
 * Fill in several queue, Answers to review's put-back, the person's Apply for me setting). Only you may first start from Go on.
 */
const BY=new Set(['you','fill-in-several','answers-to-review','apply-for-me','answers-refresh']),AGAIN=new Set(['answers','stop']);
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
/** @description The answer ids an approval made again changed (career-apply-again.js), each a question id, at most twenty. */
const answersChanged=list=>(Array.isArray(list)?list:[]).filter(id=>typeof id==='string'&&/^question:[a-f0-9]{64}$/.test(id)).slice(0,20);
function applyPostingNote(run,note){
 if(note===undefined)return false;
 if(note){if(run.postingNote===note)return false;run.postingNote=note;return true;}
 if(!('postingNote' in run))return false;delete run.postingNote;return true;
}
/**
 * @description Read-only pre-check that an approval can succeed (valid by/again, no unreplaceable active run, and room
 * within MAX_RUNS even after archivable runs move) without writing to apply-runs.json or the archive.
 * @returns {void}
 */
function assertCanApprove(dir,built,now=Date.now(),{by,again,room}={}){
 if(by!==undefined&&!BY.has(by)||again!==undefined&&!AGAIN.has(again))fail('invalid_run_update','Unsupported approval.');
 const state=read(dir),postingId=built.task.postingId;
 const holding=Object.values(state.runs).find(run=>run.postingId===postingId&&HOLDING.has(run.status)&&Date.parse(run.expiresAt)>now);
 if(holding&&holding.packetDigest===built.packetDigest)return;
 if(holding&&!replaceable(holding))fail('run_conflict','Career is already filling in this job’s form with other documents. Stop it before approving these.');
 const count=Object.keys(state.runs).length;
 if(count>=MAX_RUNS){
  const movable=room?toMove(state,archivable(state,room,now)).length:0;
  if(count-movable>=MAX_RUNS)fail('runs_full','Assisted application history is full.');
 }
}
function approve(dir,built,posting,now=Date.now(),{by,again,changed,room,postingNote}={}){
 if(by!==undefined&&!BY.has(by)||again!==undefined&&!AGAIN.has(again))fail('invalid_run_update','Unsupported approval.');
 const state=read(dir),postingId=built.task.postingId,note=postingNote===undefined?undefined:noteOf(postingNote);
 const holding=Object.values(state.runs).find(run=>run.postingId===postingId&&HOLDING.has(run.status)&&Date.parse(run.expiresAt)>now);
 if(holding&&holding.packetDigest===built.packetDigest){
  const noteChanged=applyPostingNote(holding,note);
  // The person's own approval of the very packet a run holds ends a hold for their card (heldFor) or their Stop (stoppedByYou).
  if(by==='you'&&(holding.heldFor||holding.stoppedByYou)){delete holding.heldFor;delete holding.stoppedByYou;if(holding.approvedBy==='you'){write(dir,state);return {run:holding,deduped:true};}}
  // The person approving on a card the very packet Career approved makes the run theirs (takenOver); nothing else changes.
  if(by==='you'&&holding.approvedBy!=='you'){
   const at=new Date(now).toISOString();
   Object.assign(holding,{approvedBy:'you',updatedAt:at});holding.events.push({at,kind:'approved',by:'you'});holding.events=holding.events.slice(-60);
   write(dir,state);return {run:holding,deduped:true,takenOver:true};
  }
  if(noteChanged)write(dir,state);
  return {run:holding,deduped:true};
 }
 if(holding&&!replaceable(holding))fail('run_conflict','Career is already filling in this job’s form with other documents. Stop it before approving these.');
 if(full(state)){
  const count=Object.keys(state.runs).length;
  if(count>=MAX_RUNS){
   const movable=room?toMove(state,archivable(state,room,now)).length:0;
   if(count-movable>=MAX_RUNS)fail('runs_full','Assisted application history is full.');
  }
  makeRoom(dir,state,room,now);
 }
 if(Object.keys(state.runs).length>=MAX_RUNS)fail('runs_full','Assisted application history is full.');
 const id=crypto.randomUUID(),at=new Date(now).toISOString();
 if(holding)replace(holding,id,at);
 state.runs[id]={id,postingId,url:built.task.url,origin:new URL(built.task.url).origin,site:built.site.id,title:String(posting.title||'').slice(0,300),
  company:String(posting.company||'').slice(0,300),packetDigest:built.packetDigest,submit:String(built.task.flags?.submit||''),status:'approved',reason:'',approvedAt:at,createdAt:at,updatedAt:at,
  expiresAt:new Date(now+DAY).toISOString(),attempts:[],nativeTicketId:null,links:built.links,keptCards:[],...(holding?{replaces:holding.id}:{}),...(note?{postingNote:note}:{}),
  ...(by?{approvedBy:by}:{}),...(again?{approvedAgain:again}:{}),...(answersChanged(changed).length?{changedAnswers:answersChanged(changed)}:{}),
  events:[{at,kind:'approved',...(by?{by}:{}),...(again?{again}:{}),...(answersChanged(changed).length?{changed:answersChanged(changed)}:{})}]};
 write(dir,state);return {run:state.runs[id],deduped:false};
}
const inputFile=(dir,id,n)=>path.join(dir,'apply-'+id+'-'+n+'.json');
/**
 * @description Check a frozen input's serialized byte size before writing any approval or archive state.
 * @param {object} input career-apply-packet input() output. @returns {string} Serialized JSON bytes.
 */
function checkInputBytes(input){
 const bytes=JSON.stringify(input);
 if(Buffer.byteLength(bytes)>MAX_INPUT)fail('packet_too_large','These documents are too large to send to your computer (1 MB in all).');
 return bytes;
}
/**
 * @description Publish one attempt's frozen input before anything starts it. @param {string} dir @param {string} id
 * @param {object} input career-apply-packet input() output. @returns {object} The run.
 */
function publish(dir,id,input){
 const n=input.attempt,name=inputFile(dir,id,n),bytes=checkInputBytes(input);
 return mutate(dir,id,run=>{
  if(run.attempts.some(attempt=>attempt.n===n))return;
  if(n!==run.attempts.length+1||n>MAX_ATTEMPTS)fail('attempt_out_of_order','This application cannot start again now.');
  const temp=name+'.'+crypto.randomUUID()+'.tmp';
  try{fs.writeFileSync(temp,bytes,{mode:0o600,flag:'wx'});fs.renameSync(temp,name);}finally{try{fs.unlinkSync(temp);}catch(error){if(error.code!=='ENOENT')throw error;}}
  run.attempts.push({n,requestDigest:input.requestDigest,workId:null,startedAt:null});
 });
}
/**
 * @description Publish a paused or failed run's next attempt exactly as Go on does: its last attempt's frozen input with the next
 * number, so a Go on whose answer was lost (its work on the run's own ticket) is named by the very bytes it started.
 * @param {string} dir @param {string} id @returns {number} The next attempt's number.
 */
function publishNext(dir,id){
 const last=get(dir,id).attempts.at(-1),{requestDigest,...bound}=snapshot(dir,id,last.n),next={...bound,attempt:last.n+1};
 publish(dir,id,{...next,requestDigest:queue.jsonDigest(next)});
 return last.n+1;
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
 if('heldFor' in patch&&patch.heldFor!==null&&!(typeof patch.heldFor?.at==='string'&&typeof patch.heldFor.question==='string'&&Object.keys(patch.heldFor).length===2))
  fail('invalid_run_update','Unsupported assisted application hold.');
 if('lostWork' in patch&&patch.lostWork!==true)fail('invalid_run_update','Unsupported assisted application work.');
 if('stoppedByYou' in patch&&patch.stoppedByYou!==null&&!(typeof patch.stoppedByYou?.at==='string'&&Object.keys(patch.stoppedByYou).length===1))
  fail('invalid_run_update','Unsupported assisted application stop.');
 if('postingNote' in patch&&patch.postingNote!==null&&typeof patch.postingNote!=='string')
  fail('invalid_run_update','Unsupported assisted application posting note.');
 if('lastSeen' in patch&&!validSeen(patch.lastSeen))
  fail('invalid_run_update','Unsupported assisted application page summary.');
 return mutate(dir,id,run=>{
  if(['submitted','stopped'].includes(run.status)&&patch.status&&patch.status!==run.status)fail('run_finished','This application has ended.');
  if(patch.nativeTicketId&&(!ID.test(patch.nativeTicketId)||run.nativeTicketId&&run.nativeTicketId!==patch.nativeTicketId))fail('native_binding_changed','The application’s ticket changed.');
  const {attemptWork,postingNote,lastSeen,...rest}=patch;
  if('postingNote' in patch)applyPostingNote(run,noteOf(postingNote));
  if('lastSeen' in patch){if(lastSeen===null)delete run.lastSeen;else run.lastSeen=lastSeen;}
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
function listed(dir,postingId,log,{strict=false,state=null}={}){
 // state (1.82.3): apply-runs.json as a caller already read it, so one read serves many jobs.
 const own=Object.values((state||read(dir)).runs).filter(run=>run.postingId===postingId),seen=new Set(own.map(run=>run.id));
 let old=[];
 try{old=archive.forJob(dir,postingId,{valid:validRun}).filter(run=>!seen.has(run.id));}
 // strict (1.82.2): a caller that must not decide without the archive (how the person last approved Submit) is told instead.
 catch(error){if(strict)throw error;log.error({err:error,postingId},'apply runs archive of a job unreadable; its runs are listed without it');}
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
module.exports={HOLDING,REPLACED,KEEP_RUNS,KEEP_TO,MAX_RUNS,replaceable,stillOpen,pressedSubmit,changedAt,read,get,find,listed,recent,assertCanApprove,approve,checkInputBytes,publish,publishNext,snapshot,update,publicRun};
