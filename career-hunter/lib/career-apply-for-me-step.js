'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {createChildLogger}=require('@/shared/logger');
const forMe=require('./career-apply-for-me'),country=require('./career-job-country'),answers=require('./career-apply-answers');
const batch=require('./career-apply-batch'),regen=require('./career-regenerate'),board=require('./career-board-state'),turn=require('./career-documents-turn');
const place=require('./career-job-place'),sites=require('./career-apply-sites'),packet=require('./career-apply-packet'),queue=require('./career-submission-queue');
const drafts=require('./career-application-draft'),ends=require('./career-apply-for-me-ends'),paused=require('./career-apply-paused');
const feedback=require('./career-job-feedback'),employerLimit=require('./career-employer-limit');
const {openUserDb}=require('../routes/career-user-store');
const {readJobSearchScope}=require('../routes/career-search-scope');
const {readRemoteOnly}=require('../routes/career-match-prefs');
const {loadAutofillProfile}=require('../routes/career-autofill-routes');
const logger=createChildLogger({module:'career-apply-for-me-step'});
const FILE='apply-for-me.json',LOCK='apply-for-me.lock',MAX_BYTES=1024*1024,LOCK_MS=120000;
/** How many approved jobs Apply for me keeps waiting in Fill in several, so documents and runs take turns under the store. */
const TOP_UP=5;
/** How many of the next chosen jobs may have their documents written ahead. */
const LOOK_AHEAD=40;
/** How many times one job's documents are written again in one run before it is the person's to look at. */
const WRITES=2;
const MOST_LEFT=500;
/** Approval refusals that pass with time or are another part's to settle: never the end of a job for this run. */
const LATER=new Set(['already_queued','queue_full','batch_busy','documents_stale','documents_rewriting','documents_unchecked']);
/** Approval refusals that mean Career is writing the job's documents again (Generate again), so it waits for them. */
const REWRITING=new Set(['documents_stale','documents_rewriting']);
/** The most packets one step reads, so a run of jobs Career cannot approve never keeps the others waiting past the kernel's minute. */
const MOST_READS=25;
/** Approval refusals that mean the job's documents must be written again. */
const DOCUMENTS=new Set(['documents_outdated','packet_unavailable']);
const known=error=>error instanceof queue.SubmissionError||error instanceof drafts.DraftError;
const iso=now=>new Date(now).toISOString();

/** @description A fresh state for the run that began at `since`. */
const fresh=since=>({version:1,since,ended:{},approved:{},writing:{},retried:{},left:[],last:null});
const isMap=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
/**
 * @description What Apply for me kept for the person's current run, or a fresh one when it kept none or kept an earlier
 * run's (switching it on again starts a new run). A record kept before jobs were given back (no retried) reads as none
 * given back yet. @param {string} dir @param {string|null} since @returns {object}
 */
function readState(dir,since){
 const file=path.join(dir,FILE);let stat;
 try{stat=fs.lstatSync(file);}catch(error){if(error.code==='ENOENT')return fresh(since);throw error;}
 if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1||stat.size>MAX_BYTES)throw Object.assign(Error('Apply for me’s record is unavailable.'),{code:'for_me_unavailable'});
 const data=JSON.parse(fs.readFileSync(file,'utf8'));
 const valid=data?.version===1&&['ended','approved','writing'].every(key=>isMap(data[key]))&&Array.isArray(data.left);
 if(!valid||data.since!==since)return fresh(since);
 if(!isMap(data.retried))data.retried={};
 return data;
}
function writeState(dir,state){
 const bytes=JSON.stringify(state)+'\n',file=path.join(dir,FILE),temp=file+'.'+crypto.randomUUID()+'.tmp';
 if(Buffer.byteLength(bytes)>MAX_BYTES)throw Error('Apply for me’s record is too large');
 try{fs.writeFileSync(temp,bytes,{mode:0o600,flag:'wx'});fs.renameSync(temp,file);}
 finally{try{fs.unlinkSync(temp);}catch(error){if(error.code!=='ENOENT')throw error;}}
}
/** @description Take Apply for me's lock file, or false while another step holds it (a lock older than two minutes is a crashed step's). */
function take(dir){
 const file=path.join(dir,LOCK);
 try{fs.closeSync(fs.openSync(file,'wx',0o600));return true;}
 catch(error){
  if(error.code!=='EEXIST')throw error;
  let age=0;try{age=Date.now()-fs.statSync(file).mtimeMs;}catch(gone){if(gone.code==='ENOENT')return take(dir);throw gone;}
  if(age<LOCK_MS)return false;
  logger.error({ageMs:Math.round(age)},'apply for me lock left by a crashed step; taken over');
  fs.rmSync(file,{force:true});return take(dir);
 }
}
/** @description The person's setting, off when Saved answers cannot be read. @param {string} dir @returns {object} */
function settingOf(dir){
 try{return answers.read(dir).applyForMe;}
 catch(error){logger.error({err:error},'saved answers unreadable; apply for me stays off');return forMe.read({});}
}
/** @description Whether the person's Apply for me is on. @param {string|null} dir @returns {boolean} */
const isOn=dir=>!!dir&&settingOf(dir).on===true;
/** How a job Apply for me ended itself in this run (not Fill in several or Generate again, which list their own) is listed. */
const OWN_ENDS={refused:'refused',unwritten:'documents'};
/**
 * @description What Apply for me left out in the person's current run, for Didn't go through: each job its rules left out,
 * each job it ended itself (an approval refused, documents it wrote twice that still could not be approved; one whose cause
 * it waits out says it tries again by itself), and each job it gave back as often as it may (career-apply-for-me-ends.js).
 * None while it is off. @param {string} dir @returns {object[]} [{postingId, code, why, next?, since}]
 */
function leftOf(dir){
 const setting=settingOf(dir);if(!setting.on)return [];
 const state=readState(dir,setting.since),listed=new Set(state.left.map(item=>item.postingId));
 const ended=Object.entries(state.ended).filter(([id,end])=>(OWN_ENDS[end?.state]||end?.capped)&&!listed.has(Number(id)))
  .map(([id,end])=>ends.listed(Number(id),end,OWN_ENDS[end.state]||'refused'));
 return [...state.left,...ended];
}
/** @description What the Saved answers card shows of the last step: when, how many approved, written, waiting and left out. */
function status(dir){
 const setting=settingOf(dir);if(!setting.on)return null;
 try{return readState(dir,setting.since).last;}catch(error){logger.error({err:error},'apply for me record unreadable for its card');return null;}
}
const ROW=`SELECT s.posting_id AS id,s.status,s.ai_fit_score,s.resume_path,s.cover_path,s.generated_at,p.title,p.url,p.location,p.remote,p.lat,p.lon,
 p.posted_date,p.first_seen_at,p.active,p.ats_job_id AS atsJobId,c.name AS company,c.ats_type AS atsType,c.ats_token AS atsToken,c.homepage AS companyHomepage,
 CASE WHEN s.resume_path IS NOT NULL AND s.resume_path<>'' THEN 1 ELSE 0 END AS has_resume,
 CASE WHEN s.cover_path IS NOT NULL AND s.cover_path<>'' THEN 1 ELSE 0 END AS has_cover
 FROM user_signals s JOIN corpus.postings_corpus p ON p.id=s.posting_id LEFT JOIN corpus.companies c ON c.id=p.company_id`;
/** @description The person's saved jobs and every job of theirs sent or later, from their own store. @returns {{saved:object[],applied:object[]}} */
function rowsOf(sub,dir){
 const db=openUserDb(sub);if(!db)return {saved:[],applied:[]};
 try{
  const ids=board.favoriteIds(board.readBoardState(dir),db);
  const saved=ids.length?db.prepare(`${ROW} WHERE s.posting_id IN (SELECT value FROM json_each(?))`).all(JSON.stringify(ids)):[];
  const applied=db.prepare(`SELECT s.posting_id AS id,p.title,c.name AS company,s.applied_at AS appliedAt FROM user_signals s JOIN corpus.postings_corpus p ON p.id=s.posting_id
   LEFT JOIN corpus.companies c ON c.id=p.company_id WHERE s.status IN ('applied','interview','offer','rejected')`).all();
  return {saved:saved.map(row=>({...row,id:Number(row.id)})),applied:applied.map(row=>({...row,id:Number(row.id)}))};
 }finally{try{db.close();}catch(error){logger.error({err:error},'apply for me job database close failed');}}
}
/** @description The form site a job is filled on (the posting's engine, or the one its company page embeds), or null. */
function siteOf(row){
 try{return sites.formFor({url:queue.jobUrl(row.url),atsType:row.atsType,atsToken:row.atsToken,atsJobId:row.atsJobId}).site;}catch{return null;}
}
/** @description The person's Matching rules: their Matching area, remote only, and the country they live in. */
async function rulesOf(sub,dir,pool){
 let home=null;try{home=readJobSearchScope(dir);}catch(error){logger.error({err:error},'matching area unreadable for apply for me');}
 const remoteOnly=await readRemoteOnly(pool,sub);
 let facts={};try{facts=packet.facts(await loadAutofillProfile(sub),{});}catch(error){logger.error({err:error},'record unreadable for the person’s country');}
 return {home,remoteOnly,country:country.countryOf({country:facts['address.country'],stateAbbrev:facts['address.state_abbrev'],home}),excluded:excludedOf(dir)};
}
/**
 * @description The employers the person excluded (their company exclusions, career-job-feedback kind company), by employer
 * key, with the words they excluded each by; none, logged, when they cannot be read. @param {string} dir @returns {Map<string,string>}
 */
function excludedOf(dir){
 try{return new Map(feedback.read(dir).filter(rule=>rule.kind==='company').map(rule=>[forMe.employerKey(rule.value),rule.label||rule.value]).filter(([key])=>key));}
 catch(error){logger.error({err:error},'company exclusions unreadable for apply for me');return new Map();}
}
/** @description The jobs whose assisted application reached the employer's site; none, logged, when they cannot be read. */
function triedOf(dir){
 try{return employerLimit.attempts(dir);}catch(error){logger.error({err:error},'assisted applications unreadable for apply for me');return [];}
}
/**
 * @description Keep the jobs that ended in this run: Fill in several's ended jobs (sent or not; an approval that ran out
 * while it waited, and a job sent back to have its documents written, go on), and Generate again's failed jobs among the
 * ones Apply for me put there. An end from before the job was last given back to the choice was read already and is not
 * kept again (ends.afterRetry). @returns {void}
 */
function noteEnded(dir,state,queueNow){
 const since=Date.parse(state.since||'');
 for(const entry of queueNow?.entries||[]){
  if(entry.active||entry.state==='waiting'||entry.expired||entry.stale||!(Date.parse(entry.endedAt||'')>=since)||!ends.afterRetry(state,entry.postingId,entry.endedAt))continue;
  state.ended[entry.postingId]??={at:entry.endedAt,state:entry.state,why:batch.words(entry.reason)};
 }
 let line=null;try{line=regen.read(dir);}catch(error){logger.error({err:error},'generate again unreadable for apply for me');}
 for(const entry of line?.entries||[]){
  const wrote=state.writing[entry.postingId];
  if(!wrote||!['failed','skipped'].includes(entry.state)||!(Date.parse(entry.endedAt||'')>=Date.parse(wrote.at))||/generated this job’s documents yourself/.test(entry.reason||''))continue;
  if(!ends.afterRetry(state,entry.postingId,entry.endedAt))continue;
  state.ended[entry.postingId]??={at:entry.endedAt,state:'documents',why:batch.words(entry.reason)};
 }
}
/** @description Each saved job with its place (from the Matching area's home) and its form site. */
const decorate=(rows,home)=>rows.map(row=>({...place.decorate(row,home),site:siteOf(row)}));
/** @description What each job's documents are: '' when they are today's, else why not ('none', 'letter-day', 'revision'). */
function withDocuments(dir,jobs,now){
 const folders=regen.packetFolders(dir),receipts=board.readBoardState(dir).jobs;
 return jobs.map(job=>({...job,documents:job.has_resume&&job.has_cover
  ?turn.staleWhy({row:job,folder:turn.folderOf(job,dir)||folders.get(job.id)||null,receipt:receipts[job.id]||null,now}):'none'}));
}
/**
 * @description Generate again as Apply for me reads it: the jobs in line now, and why it may not add any (the person paused
 * or stopped it, or it cannot be read). @returns {{inLine:Set<number>,held:string}}
 */
function generateAgain(dir){
 let line;
 try{line=regen.read(dir);}catch(error){logger.error({err:error},'generate again unreadable for apply for me');return {inLine:new Set(),held:'Career could not read Generate again just now.'};}
 const held=line?.state==='paused'?'Generate again is paused, so Apply for me writes no documents until it goes on.'
  :line?.state==='stopped'?'You stopped Generate again, so Apply for me writes no documents until you clear it.':'';
 return {inLine:new Set(regen.open(line).map(entry=>entry.postingId)),held};
}
/** @description The queue's state as Apply for me reads it: may it take jobs, how many wait, and what is in it. */
function queueView(queueNow){
 const open=batch.open(queueNow);
 const held=queueNow&&queueNow.state==='paused'?'Fill in several is paused, so Apply for me adds no job until it goes on.'
  :queueNow&&queueNow.state==='stopped'?'You stopped Fill in several, so Apply for me adds no job until you clear it or approve one yourself.':'';
 return {held,open,waiting:open.filter(entry=>entry.state==='waiting').length};
}
/**
 * @description Approve fresh jobs' exact packets into Fill in several, in order, until `room` are approved: the queue's own
 * approval, logged by Apply for me. A job whose packet cannot be read is passed over (documents to write again, or the
 * person's to look at, or ended for this run with its words), so it never keeps the next ones waiting.
 */
async function approveFresh(sub,dir,state,list,room,parts,left){
 const jobs=[],writeAgain=[],read=new Set();
 for(const job of list.slice(0,MOST_READS)){
  if(jobs.length>=room)break;
  read.add(job.id);
  try{jobs.push({postingId:job.id,packetDigest:packet.build(await parts.material(sub,job.id)).packetDigest});}
  catch(error){
   // One job whose packet cannot be read for an unknown reason is passed over this step, never the end of the others.
   if(!known(error)){logger.error({err:error,postingId:job.id},'apply for me could not read a job’s packet');continue;}
   if(DOCUMENTS.has(error.code))writeAgain.push(job);
   else if(['documents_need_review','profile_incomplete'].includes(error.code))left.push({postingId:job.id,company:job.company,title:job.title,code:'review',why:batch.words(error.message)});
   else if(!LATER.has(error.code))state.ended[job.id]={at:iso(Date.now()),state:'refused',why:batch.words(error.message)};
  }
 }
 if(!jobs.length)return {approved:[],writeAgain,read};
 const answer=await parts.approveJobs(dir,sub,{jobs,approved:true},{by:'apply-for-me'});
 const refused=new Map(answer.refused.map(item=>[item.postingId,item]));
 for(const item of answer.refused)if(!LATER.has(item.code))state.ended[item.postingId]={at:iso(Date.now()),state:'refused',why:batch.words(item.why)};
 const approved=jobs.map(job=>job.postingId).filter(id=>!refused.has(id));
 const runsOf=new Map((answer.queue?.entries||[]).map(entry=>[entry.postingId,entry.runId]));
 for(const id of approved)state.approved[id]={at:iso(Date.now()),runId:runsOf.get(id)||null};
 for(const item of answer.refused)if(REWRITING.has(item.code))state.writing[item.postingId]={at:iso(Date.now()),tries:(state.writing[item.postingId]?.tries||0)+1};
 return {approved,writeAgain,read};
}
/** @description Put the jobs whose documents are not today's in Generate again, each at most twice in this run. */
async function writeDocuments(sub,dir,state,list,parts,left,inLine){
 const ids=[];
 for(const job of list){
  if(inLine.has(job.id)||ids.includes(job.id))continue;
  const tries=state.writing[job.id]?.tries||0;
  if(tries>=WRITES){state.ended[job.id]={at:iso(Date.now()),state:'unwritten',why:'Career wrote its documents again twice and they still could not be approved. Open the job to see what it needs.'};continue;}
  ids.push(job.id);
 }
 if(!ids.length)return [];
 let made;
 try{made=await parts.regenerate(ids);}
 catch(error){logger.error({err:error,jobs:ids.length},'apply for me could not put jobs in Generate again');return [];}
 const refused=new Map((made.refused||[]).map(item=>[item.postingId,item]));
 for(const id of ids){
  const why=refused.get(id);
  if(!why){state.writing[id]={at:iso(Date.now()),tries:(state.writing[id]?.tries||0)+1};continue;}
  if(!['already_queued','queue_full'].includes(why.code)){const job=list.find(one=>one.id===id);left.push({postingId:id,company:job?.company||'',title:job?.title||'',code:'documents',why:batch.words(why.why)});}
 }
 return ids.filter(id=>!refused.has(id));
}
/** Reasons found only when Career reads a job's packet or writes its documents, which a step that reads none keeps as they were. */
const READ_ONLY=new Set(['review','documents']);
/**
 * @description Keep what was left out, each with the time it was first left out for that reason. What only reading a
 * packet finds stays listed for a job still chosen whose packet this step did not read. @param {Set<number>} still The jobs
 * chosen this step and not read.
 */
function keepLeft(state,left,still,now){
 const before=new Map(state.left.map(item=>[item.postingId,item])),found=new Set(left.map(item=>item.postingId));
 const kept=state.left.filter(item=>READ_ONLY.has(item.code)&&still.has(item.postingId)&&!found.has(item.postingId));
 state.left=[...left,...kept].slice(0,MOST_LEFT).map(item=>{const was=before.get(item.postingId);return {...item,since:was&&was.code===item.code?was.since:iso(now)};});
}
/**
 * @description One step of Apply for me for the person, inside the career-apply-queue tick: give back the jobs whose
 * transient end passed, choose, write documents ahead, approve what is ready. @param {string} sub @param {string} dir The
 * person's store. @param {object} parts {material, approveJobs(dir, sub, body, {by}), regenerate(ids), pool, questionsHeld(ids)
 * (the jobs among ids a question on Answers to review holds, or null when it cannot tell)} @returns {Promise<object>} What
 * this step did, as the card shows it; {on, paused, note} while Applications paused is on, when it did nothing.
 */
async function step(sub,dir,parts){
 const setting=settingOf(dir);if(!setting.on)return {on:false};
 // Applications paused: Apply for me chooses, approves and writes nothing, and keeps its run's record as it is.
 if(paused.on(dir))return {on:true,paused:true,note:paused.WORDS};
 if(!take(dir))return {on:true,busy:true};
 try{
  const now=Date.now(),state=readState(dir,setting.since),queueNow=batch.read(dir),view=queueView(queueNow);
  noteEnded(dir,state,queueNow);
  const rules=await rulesOf(sub,dir,parts.pool),{saved,applied}=rowsOf(sub,dir),documents=generateAgain(dir),inLine=documents.inLine,jobs=decorate(saved,rules.home);
  // A transient end whose cause is gone gives its job back to the choice, at most three times in the run (career-apply-for-me-ends.js).
  const tried=triedOf(dir);
  const again=await ends.reconsider(state,{dir,jobs,applied,tried,queue:queueNow,inLine,setting,now,questionsHeld:parts.questionsHeld});
  const {picked,left}=forMe.choose({jobs,applied,tried,queued:view.open,ended:new Set(Object.keys(state.ended).map(Number)),setting,rules});
  const ahead=withDocuments(dir,picked.slice(0,LOOK_AHEAD),now),ready=ahead.filter(job=>job.documents===''&&!inLine.has(job.id));
  const room=view.held?0:Math.max(0,Math.min(TOP_UP-view.waiting,batch.MOST-view.open.length));
  const {approved,writeAgain,read}=room?await approveFresh(sub,dir,state,ready,room,parts,left):{approved:[],writeAgain:[],read:new Set()};
  const writing=documents.held?[]:await writeDocuments(sub,dir,state,[...ahead.filter(job=>job.documents!==''),...writeAgain],parts,left,inLine);
  keepLeft(state,left,new Set(picked.map(job=>job.id).filter(id=>!read.has(id)&&!writing.includes(id))),now);
  const chosen=new Set(picked.map(job=>job.id)),written=[...new Set([...inLine,...writing])].filter(id=>chosen.has(id)).length;
  // What the card says: approved in this run, documents being written for chosen jobs now, waiting now, left out now.
  state.last={at:iso(now),approved:Object.keys(state.approved).length,writing:written,waiting:view.waiting+approved.length,left:state.left.length,note:[view.held,documents.held].filter(Boolean).join(' ')};
  writeState(dir,state);
  logger.info({approved:approved.length,writing:writing.length,left:state.left.length,again:again.length,held:!!state.last.note},'apply for me step');
  return {on:true,...state.last,approvedIds:approved,writingIds:writing,againIds:again};
 }finally{fs.rmSync(path.join(dir,LOCK),{force:true});}
}
module.exports={FILE,TOP_UP,LOOK_AHEAD,WRITES,step,isOn,leftOf,status,readState};
