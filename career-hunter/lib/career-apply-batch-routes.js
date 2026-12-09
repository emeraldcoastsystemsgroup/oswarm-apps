/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Lane APPLY-BATCH (Roger, 2026-11-21: "i really need to be able to post 200 resumes by monday"): the routes of Fill in several on my Chrome, every one the signed-in person's own, mounted beside the assisted application's. POST /apply-batch approves each job's exact packet as a single approval does (POST /apply-runs, one packet and digest per job) and puts it in his queue; a job already sent, already queued, past the 50 waiting at once, or whose packet changed since he reviewed it is refused with its reason and the others go in. POST /apply-batch/advance reads the job on his computer from the kernel's record and, once it has ended and no other run of his is on the computer, starts the next (bind, then start or Go on); it never starts two. GET /apply-batch reads the queue; /pause, /go-on, /stop, /skip, /next and /clear change it. Skip, Next job and Stop refuse while the job's run is still on his computer, so the page stops it first through the kernel's own ticket cancel, which leaves its Chrome tab open.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | 1.77.6 (Didn't go through on My jobs): a job that was waiting for the person (Needs your answer, a sign-in or account, a check only he can solve) keeps what it waited for when it ends without him. Skip says "Skipped while it waited for you: <its waiting words> Nothing was submitted.", and an advance that finds its run stopped first (its ticket cancelled before the Skip arrived) says "Stopped while it waited for you: ...", as a job ready at Review already keeps Left open. The run's reason says the same, so the words outlast this queue (a new batch replaces an ended one) and the job's page and Didn't go through show them. Any other Skip says what it said.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Career 1.78.0 (design career-self-improving-applications-2026-11-27 part 1): POST /apply-batch/tick, the career-apply-queue schedule's step every minute with no page open: advance, then the questions the job on the computer waits on go into the person's question bank (career-apply-question-bank.js), so later approvals answer them from the record before asking. Each run of the queue is approved with the queue's five-minute wait for the person (career-apply-batch.js WAIT_MS): a job waiting for something only he can give pauses by itself and ends "Stepped past while it waited for you: <its waiting words> Nothing was submitted."; one left at Review that he did not submit is left open, as Next job leaves it. (A package cannot cancel a person's ticket: the page's confirmed cancel is the person's own session's, so the kernel's bound is the server's way past.) A job whose documents are stale (its cover letter dated an earlier day, or its documents written under an older documents revision; never because an earlier Career made them; career-documents-turn.js) is refused with that reason before approval and put in Generate again, his approval press being its confirmation, so it is written before it is approved.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.0 (the coordinator, 2026-11-28: no job is approved unless its résumé and cover letter match the person's own record): before a queued job's first start, the check every approval runs last runs on its packet too (deps.documents); a failure ends its approval with the problems named, written again once in Generate again, or, after that, with Career's documents did not match your record: <problems>; a check that cannot run leaves the job waiting.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.0, Apply for me (the owner, 2026-11-28: "use the oswarm app for jobs, no workarounds"; "please dont let old processes submit half-assed answers"): with the person's Apply for me on, POST /apply-batch/tick also runs its step (career-apply-for-me-step.js) after moving the queue on, and while another Career run of theirs holds their store it answers the kernel's own busy answer (409 career_run_in_progress, which the kernel's scheduler records as a skipped tick) and changes nothing; off, the tick is what it was. approveJobs takes who approved ({by}), kept on each queued job and its run. Before a queued job's first start (startOne) its documents are judged again by the staleness rule, so a packet whose letter is dated an earlier day or whose documents were written under an older documents revision is refused there too, its approval ended and the job put in Generate again; otherwise its questions take the answers the person's Saved answers and record give now (career-apply-routes refreshAnswers): the job keeps its packet and is approved again with those answers when they differ.
 * 6 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.3: the questions the job on the computer waits on are kept with its employer (questionBank.remember), so a list of check boxes among them is found in the order the run asked it and kept for that employer.
 * 7 | maintainer@emeraldcoastsystemsgroup.com | The employer limit at the start (the owner's queue, 2026-11-29: three jobs at one employer waiting while a fourth there was applied, his limit 2, every one put back by Answers to review; the queue started whatever waited). Before it starts a job Career put in line on its own (Apply for me, Answers to review's put-back, or an entry with no marker), the queue counts the person's applications to that employer and this queue's jobs already started there (career-employer-limit atStart); when they fill the limit the job ends skipped with the words naming them, its approval that never started is stopped with them, and the queue goes on to the next job. A job the person approved by hand starts. POST /apply-batch marks its jobs as the person's own (by you); approveJobs keeps every marker on the entry and Apply for me's alone on the run.
 * 9 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.15 (the quality plan of 2026-11-30, item 1: on 11-30 Fill in several had ended and Apply for me was off, yet Answers to review's put-back made a new queue and the every-minute tick started Samsara's job on the owner's Chrome): Applications paused (career-apply-paused.js). While it is on, POST /apply-batch refuses the person's approval with its words before anything is read (approveJobs, which Apply for me and Answers to review's put-backs approve through too), advance and the tick read the job on the computer but start no job and say why (the queue's reason), Go on is refused with the words, and every answer of the queue's routes carries paused ({on, since, words}) for the panel.
 * 8 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.10: the tick hands Apply for me's step which of its ended jobs a question on Answers to review still holds (parts.questionsHeld, career-answers-review-routes heldJobs over the person's own record), so a job that ended while it waited for an answer is chosen again once none holds it (career-apply-for-me-ends.js). Without it no such job is given back.
 * 10 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.40: every approval now has Career read the employer's posting first (lib/career-posting-check.js), so a list of approvals hands each of them one shared allowance of time for those reads (postingAllowance). Once it is spent the rest of the list is approved without a read, so a list of fifty jobs cannot spend the 60 seconds the kernel gives one package call.
 * 11 | maintainer@emeraldcoastsystemsgroup.com | Refuse or skip unapplied postings older than 60 days in approveJobs() and startOne() using career-job-age.js.
 * 12 | maintainer@emeraldcoastsystemsgroup.com | Career 1.82.0: update LEFT_OPEN prompt from `Press I applied` to `Press Mark as submitted`.
 */
'use strict';
const fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto');
const {createChildLogger}=require('@/shared/logger');
const queue=require('./career-submission-queue'),drafts=require('./career-application-draft'),runs=require('./career-apply-runs'),applySync=require('./career-apply-sync');
const batch=require('./career-apply-batch'),postingCheck=require('./career-posting-check'),turn=require('./career-documents-turn'),regenRoutes=require('./career-regenerate-routes'),regen=require('./career-regenerate');
const board=require('./career-board-state'),questionBank=require('./career-apply-question-bank'),forMeStep=require('./career-apply-for-me-step');
const limit=require('./career-employer-limit'),paused=require('./career-apply-paused'),jobAge=require('./career-job-age');
const logger=createChildLogger({module:'career-apply-batch-routes'});
const {MOST,ON_COMPUTER,fail,end,iso,fromRun}=batch;
const HASH=/^[a-f0-9]{64}$/;
const EXPIRED='Your approval of this job ended (an approval lasts 24 hours). Approve it again to fill it in.';
const LEFT_OPEN='Left open in its Chrome window for you to check and submit. Press Mark as submitted on the job when you have.';
/**
 * @description End a job that was waiting for him with what it waited for (its waiting words, as the queue last read them),
 * on the entry and on its stopped run, so the words outlast this queue. @param {string} dir @param {object} entry @param {object|null} run
 * The run as just read. @param {string} how Skipped or Stopped. @param {number} now @returns {void}
 */
function endWaited(dir,entry,run,how,now){
 const waited=batch.words(entry.reason)||'Waiting for you',said=`${how} while it waited for you: ${/[.?!]$/.test(waited)?waited:waited+'.'} Nothing was submitted.`;
 end(entry,'skipped',said,now);
 if(run?.status==='stopped')runs.update(dir,entry.runId,{reason:said});
}
const known=error=>error instanceof queue.SubmissionError||error instanceof drafts.DraftError;
const hostOf=url=>{try{return new URL(url).hostname;}catch{return '';}};

/** Whether Career already sent this job, or pressed Submit for it without the confirmation being seen. */
function sentBefore(dir,postingId){
 return Object.values(runs.read(dir).runs).some(run=>run.postingId===postingId&&(run.status==='submitted'||run.status==='not_seen'&&run.pressedByCareer));
}
function checkBody(body){
 const jobs=body?.jobs;
 if(Object.keys(body||{}).some(key=>!['jobs','approved'].includes(key))||body.approved!==true||!Array.isArray(jobs)||!jobs.length||jobs.length>MOST
   ||jobs.some(job=>Object.keys(job||{}).some(key=>!['postingId','packetDigest'].includes(key))||!Number.isSafeInteger(job.postingId)||job.postingId<1||!HASH.test(job.packetDigest||''))
   ||new Set(jobs.map(job=>job.postingId)).size!==jobs.length)
  fail('invalid_request','Approve from 1 to 50 jobs, each the exact packet you reviewed.',400);
 return jobs;
}
/** A new queue when he has none or the last one ended; else the one he has, going on. */
function current(dir,now){
 const state=batch.read(dir);
 if(state&&!['done','stopped'].includes(state.state))return state;
 return {version:1,id:randomUUID(),state:'running',reason:'',createdAt:iso(now),entries:[]};
}
function entryOf(result,now,by){
 const {run,site}=result;
 return {postingId:run.postingId,runId:run.id,ticketId:run.nativeTicketId||null,title:batch.words(run.title,300),company:batch.words(run.company,300),
  site:batch.words(site?.name||run.site,80),host:hostOf(run.url),state:'waiting',reason:'',active:false,expired:false,approvedAt:iso(now),startedAt:null,endedAt:null,...(by?{by}:{})};
}
/**
 * @description Approve each job's exact packet and queue it, in his order. A job refused keeps the others going.
 * @param {string} dir @param {string} sub @param {object} body {jobs:[{postingId, packetDigest}], approved:true}
 * @param {object} deps {approve} @param {{by?:string}} [how] by: who puts the jobs in line, kept on each entry (batch.BY):
 * 'you' for his own press, 'apply-for-me' (also kept on each run) when his Apply for me setting approves them, or
 * 'answers-to-review' for Answers to review's put-back. Refused with its words while Applications paused is on.
 * @returns {Promise<{queue:object,refused:object[]}>}
 */
async function approveJobs(dir,sub,body,deps,{by}={}){
 const jobs=checkBody(body),refused=[],stale=[];
 // Applications paused: nothing is approved into the queue, by the person's press or by anything of Career's.
 paused.assertOff(dir);
 const answer=await batch.locked(dir,async()=>{
  const now=Date.now(),state=current(dir,now),waiting=new Set(batch.open(state).map(entry=>entry.postingId)),folders=regen.packetFolders(dir),postingAllowance=postingCheck.allowance();
  let room=MOST-waiting.size;
  for(const job of jobs){
   try{
    if(waiting.has(job.postingId))fail('already_queued','This job is already in your queue.');
    if(room<=0)fail('queue_full',`Career holds at most ${MOST} jobs waiting at once. Approve this one when the queue has room.`);
    if(sentBefore(dir,job.postingId))fail('already_submitted','Career already sent this application. A job is filled in only once.');
    const row=deps.posting(job.postingId);
    if(row&&jobAge.isArchivedByAge(row,now))fail(jobAge.ARCHIVED_BY_AGE_CODE,jobAge.ARCHIVED_BY_AGE_MESSAGE,410);
    const why=staleOf(dir,row,folders,now);
    if(why){stale.push(job.postingId);fail('documents_stale',turn.staleWords(why));}
    const result=await deps.approve(dir,sub,{postingId:job.postingId,packetDigest:job.packetDigest,approved:true},{waitMs:batch.WAIT_MS,postingAllowance,...(by===batch.BY.forMe?{by}:{})});
    state.entries=state.entries.filter(entry=>entry.postingId!==job.postingId).concat(entryOf(result,now,by));room-=1;waiting.add(job.postingId);
   }catch(error){if(!known(error))throw error;refused.push({postingId:job.postingId,code:error.code||'refused',why:error.message});}
  }
  if(state.entries.length)Object.assign(state,{state:'running',reason:''});
  state.entries=state.entries.slice(-200);
  if(state.entries.length)batch.write(dir,state,now);
  return {queue:batch.publicQueue(batch.read(dir)),refused};
 },{wait:10000});
 if(stale.length)answer.regenerating=await writeAgain(sub,dir,stale,deps);
 return answer;
}
/** @description Why a job's documents must be written again before it is approved, or '' (career-documents-turn.js). */
function staleOf(dir,row,folders,now){
 if(!row)return '';
 return turn.staleWhy({row,folder:turn.folderOf(row,dir)||folders.get(row.id)||null,receipt:board.readBoardState(dir).jobs[row.id]||null,now});
}
/**
 * @description Put the jobs whose documents are stale in Generate again, so they are written before they are approved;
 * his approval press is the confirmation Generate again asks for. A refusal is logged and named, never thrown.
 * @returns {Promise<{added:number,refused:object[]}>}
 */
async function writeAgain(sub,dir,ids,deps){
 try{const made=await deps.regenerate(ids);return {added:made.added,refused:made.refused};}
 catch(error){logger.error({err:error,jobs:ids.length},'stale documents not put in Generate again');return {added:0,refused:ids.map(postingId=>({postingId,code:'regenerate_unavailable',why:'Generate again is unavailable right now.'}))};}
}
/** Another run of his still on the computer (one started from a job's own page): read again, at most five. */
async function otherOnComputer(dir,deps){
 const live=Object.values(runs.read(dir).runs).filter(run=>ON_COMPUTER.has(run.status)&&run.attempts.at(-1)?.workId).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)).slice(0,5);
 for(const run of live){const now=await deps.sync(run.id);if(ON_COMPUTER.has(now.status))return now;}
 return null;
}
/** Read the job on his computer and record where it is; true when it is still there. */
async function readActive(dir,state,deps,now){
 const entry=state.entries.find(item=>item.active);if(!entry)return false;
 let run=await deps.sync(entry.runId);
 // A start that was not acknowledged is sent again with the same bytes; a refusal keeps the job claimed with its words.
 if(run.status==='approved'&&run.attempt>run.attemptsStarted){
  try{run=await deps.start(entry.runId);}catch(error){if(!known(error))throw error;entry.reason=batch.words(error.message);return true;}
 }
 const seen=fromRun(run),wasReady=entry.state==='ready',waited=entry.state==='needs-you';
 if(!seen.ended){Object.assign(entry,{state:seen.state,reason:seen.reason});return true;}
 if(seen.state==='skipped'&&wasReady)end(entry,'ready',LEFT_OPEN,now);else if(seen.state==='skipped'&&waited)endWaited(dir,entry,run,'Stopped',now);
 // The queue's own wait ended: the run paused by itself, or stopped watching a Review he had not submitted.
 else if(run.status==='paused'&&waited)endWaited(dir,entry,run,'Stepped past',now);
 else if(run.status==='not_seen'&&wasReady&&!run.pressedByCareer)end(entry,'ready',LEFT_OPEN,now);
 else end(entry,seen.state,seen.reason,now);
 return false;
}
/** Revert a claimed job to waiting and pause the queue with the reason. */
function pauseFor(state,entry,reason){Object.assign(entry,{active:false,state:'waiting',reason:'',startedAt:null});Object.assign(state,{state:'paused',reason});}
/**
 * @description Before a job's first start (its approval has not started on the computer): documents that are not today's,
 * by the staleness rule, are refused here as at approval, its approval ended and the job put in Generate again; documents
 * that do not match the person's record (deps.documents, the check every approval runs last) end its approval too, written
 * again once; else its questions take the person's answers as they are now (deps.refresh): the same packet approved again
 * when they differ. A check that could not run leaves the job waiting. @returns {Promise<object|null>} The run to start, or
 * null when the job does not start now.
 */
async function freshStart(dir,entry,run,row,deps,now){
 if(run.status!=='approved'||run.attempts.length!==1||run.attempts[0].workId)return run;
 const why=staleOf(dir,row,regen.packetFolders(dir),now);
 if(why){
  const said=turn.staleWords(why);
  runs.update(dir,run.id,{status:'stopped',reason:said});end(entry,'skipped',said,now);entry.stale=true;
  await writeAgain(null,dir,[entry.postingId],deps);return null;
 }
 // The check every approval runs last (career-documents-check.js), on the packet the job has now: documents that do not
 // match the person's record are written again once, and the approval that would start them ends here.
 try{if(deps.documents)await deps.documents(entry.postingId);}
 catch(error){
  if(!known(error))throw error;
  if(error.code==='documents_unchecked'){logger.error({postingId:entry.postingId},'documents not checked; the job waits');return null;}
  runs.update(dir,run.id,{status:'stopped',reason:error.message});end(entry,error.code==='documents_rewriting'?'skipped':'failed',error.message,now);
  if(error.code==='documents_rewriting')entry.stale=true;
  return null;
 }
 let next=null;try{if(deps.refresh)next=await deps.refresh(run.id);}catch(error){if(!known(error))throw error;end(entry,'failed',error.message,now);return null;}
 if(!next)return run;
 Object.assign(entry,{runId:next.id,ticketId:null});
 return runs.get(dir,next.id);
}
/**
 * @description What the employer limit reads for one advance: the person's applications and their Most applications to one
 * employer, each read once and only when a job Career put in line is about to start. @returns {{applied:object[],setting:object}}
 */
function readsFor(dir,deps){
 let applied=null,setting=null;
 return {get applied(){return applied??=deps.applied();},get setting(){return setting??=limit.settingOf(dir);}};
}
/**
 * @description Before a job Career put in line on its own starts (Apply for me, Answers to review's put-back, or an entry with
 * no marker): its employer's limit, counting the person's applications there and this queue's jobs already started there
 * (career-employer-limit atStart). Filled, the job ends skipped with the words naming the jobs that fill it, and an approval
 * that never started is stopped with them, so the job's page and Didn't go through say why; the queue goes on to the next
 * job. A job the person approved by hand is theirs and starts. @returns {boolean} Whether the job was held back.
 */
function pastLimit(dir,state,entry,run,reads,now){
 const why=limit.atStart(entry,state,reads);if(!why)return false;
 end(entry,'skipped',why,now);
 if(run.status==='approved'&&!run.attempts.some(attempt=>attempt.workId))runs.update(dir,run.id,{status:'stopped',reason:batch.words(why)});
 logger.info({postingId:entry.postingId,by:entry.by||null},'a job past its employer limit was not started');
 return true;
}
/** Start one waiting job: refused ones end with their reason; a claimed job is written before the kernel is asked. */
async function startOne(dir,state,entry,deps,now,reads){
 if(paused.on(dir))return false;
 const row=deps.posting(entry.postingId);
 if(!row||batch.DONE.includes(row.status)){end(entry,'skipped',row?'Already applied. Career fills in a job only once.':'This job is no longer in Career.',now);return false;}
 if(jobAge.isArchivedByAge(row,now)){end(entry,'skipped',jobAge.ARCHIVED_BY_AGE_MESSAGE,now);return false;}
 let run;try{run=runs.get(dir,entry.runId);}catch(error){if(error.code!=='run_not_found')throw error;end(entry,'failed','Its approval is no longer kept. Approve it again.',now);return false;}
 if(Date.parse(run.expiresAt)<=now){end(entry,'needs-you',EXPIRED,now);entry.expired=true;return false;}
 if(['submitted','not_seen','stopped'].includes(run.status)){const seen=fromRun(runs.publicRun(run));end(entry,seen.state,seen.reason,now);return false;}
 if(pastLimit(dir,state,entry,run,reads,now))return false;
 run=await freshStart(dir,entry,run,row,deps,now);if(!run)return false;
 Object.assign(entry,{active:true,state:'filling',reason:'Starting on your computer',startedAt:iso(now)});batch.write(dir,state,now);
 try{
  const bound=await deps.bind(entry.runId);entry.ticketId=bound.nativeTicketId||entry.ticketId;
  const started=['paused','failed'].includes(run.status)?await deps.goOn(entry.runId):await deps.start(entry.runId),seen=fromRun(started);
  Object.assign(entry,{state:seen.ended?entry.state:seen.state,reason:seen.ended?entry.reason:seen.reason});
 }catch(error){
  if(!known(error)){logger.error({err:error,postingId:entry.postingId},'apply batch start failed');pauseFor(state,entry,'Career could not start the next job, so it paused the queue. Press Go on to try again.');}
  else if(error.code==='apply_device_unavailable')pauseFor(state,entry,error.message+' Career paused the queue; press Go on when your computer is connected.');
  else if(error.code==='dispatch_unavailable')entry.reason='Starting on your computer';
  else{end(entry,'failed',error.message,now);return false;}
 }
 return true;
}
/**
 * @description Move his queue on: read the job on the computer; once it ended and nothing else of his is on the
 * computer, start the next waiting job within its employer's limit (pastLimit). Starts at most one, and none while
 * Applications paused is on (the queue's reason says so). @param {string} dir
 * @param {object} deps {sync, start, goOn, bind, posting, applied} @returns {Promise<object|null>} The queue, or null when he has none.
 */
async function advance(dir,deps){
 const answer=await batch.locked(dir,async()=>{
  const now=Date.now(),state=batch.read(dir);if(!state)return null;
  if(await readActive(dir,state,deps,now)||state.state!=='running')return batch.publicQueue(batch.write(dir,state,now));
  const other=state.entries.some(entry=>entry.state==='waiting')&&await otherOnComputer(dir,deps);
  if(other){state.reason=`Waiting for the form Career is filling in for ${batch.words(other.company,120)||'another job'} to end; the next job starts after it.`;return batch.publicQueue(batch.write(dir,state,now));}
  state.reason='';
  // Applications paused: the job on the computer is read as always, and no other starts.
  if(state.entries.some(entry=>entry.state==='waiting')&&paused.on(dir)){state.reason=paused.WORDS;return batch.publicQueue(batch.write(dir,state,now));}
  const reads=readsFor(dir,deps);
  for(const entry of state.entries)if(entry.state==='waiting'&&await startOne(dir,state,entry,deps,now,reads))break;
  if(!state.entries.some(entry=>entry.active||entry.state==='waiting'))Object.assign(state,{state:'done',reason:''});
  return batch.publicQueue(batch.write(dir,state,now));
 });
 return answer?.busy?batch.publicQueue(batch.read(dir)):answer;
}
/** The job a press names: the one on the computer, or (for Skip) one still waiting. */
function named(state,body,{waitingToo}){
 if(Object.keys(body||{}).some(key=>key!=='postingId')||!Number.isSafeInteger(body?.postingId))fail('invalid_request','Name the job.',400);
 const entry=state.entries.find(item=>item.postingId===body.postingId&&(item.active||waitingToo&&item.state==='waiting'));
 if(!entry)fail('batch_job_not_current','That job is not the one Career is on now.');
 return entry;
}
/** Refuse while the job's run is still on his computer; the page stops it through the kernel's own cancel first. */
async function ended(entry,deps){
 const run=await deps.sync(entry.runId);
 if(ON_COMPUTER.has(run.status))fail('run_still_live','Career is still on this job on your computer. Stop it first; Career starts no other until it ends.');
 return run;
}
/** @description A press on the panel: pause, go-on, stop, skip, next or clear. @returns {Promise<object|null>} The queue. */
async function press(dir,name,body,deps){
 const result=await batch.locked(dir,async()=>{
  const now=Date.now(),state=batch.read(dir);if(!state)fail('batch_not_found','You have no fill-in queue.',404);
  const going=!['done','stopped'].includes(state.state);
  if(name==='clear'){if(going)fail('batch_running','Stop the queue before clearing it.');fs.unlinkSync(path.join(dir,batch.FILE));return {cleared:true};}
  if(!going)fail('batch_ended','This queue has ended. Select jobs and approve a new batch.');
  if(name==='go-on')paused.assertOff(dir);
  if(name==='pause'){Object.assign(state,{state:'paused',reason:state.entries.some(entry=>entry.active)?'Paused by you. Career finishes the job on your computer and starts no other until you press Go on.':'Paused by you. Career starts no other job until you press Go on.'});}
  else if(name==='go-on')Object.assign(state,{state:'running',reason:''});
  else if(name==='stop')await stopAll(state,deps,now);
  else{
   const entry=named(state,body,{waitingToo:name==='skip'});
   if(name==='next'&&entry.state!=='ready')fail('batch_job_not_ready','Next job is for a job ready at Review. Use Skip this job.');
   const waited=entry.active&&entry.state==='needs-you',run=entry.active?await ended(entry,deps):null,seen=run&&fromRun(run);
   if(seen&&['submitted','not_seen'].includes(run.status))end(entry,seen.state,seen.reason,now);
   else if(name==='skip'&&waited)endWaited(dir,entry,run,'Skipped',now);
   else end(entry,name==='next'?'ready':'skipped',name==='next'?LEFT_OPEN:'You skipped it. Nothing was submitted.',now);
  }
  batch.write(dir,state,now);return {};
 },{wait:10000});
 if(result.cleared)return null;
 return ['go-on','skip','next'].includes(name)?advance(dir,deps):batch.publicQueue(batch.read(dir));
}
async function stopAll(state,deps,now){
 const active=state.entries.find(entry=>entry.active);
 if(active){
  const run=await ended(active,deps),seen=fromRun(run);
  if(['submitted','not_seen'].includes(run.status))end(active,seen.state,seen.reason,now);
  else if(active.state==='ready')end(active,'ready',LEFT_OPEN,now);else end(active,'skipped','Stopped with the queue. Nothing was submitted.',now);
 }
 for(const entry of state.entries)if(entry.state==='waiting')end(entry,'skipped','The queue was stopped before this job. Nothing was submitted.',now);
 Object.assign(state,{state:'stopped',reason:'You stopped the queue.'});
}
/**
 * @description One step of the career-apply-queue schedule, every minute with no page open: move the queue on (advance),
 * then keep the questions the job on the computer waits on in the person's question bank, so their next approvals answer
 * them from the record before asking. Nothing is answered here: the kernel answers a card only in the person's own session.
 * A tick that finds the queue busy (another change holds its lock) changes nothing; the next minute's tick moves it on.
 * @param {string} dir The person's store. @param {object} deps As advance takes. @returns {Promise<{queue:object|null,learned:number}>}
 */
async function tick(dir,deps){
 const queue=await advance(dir,deps),entry=queue?.current;let learned=0;
 if(entry&&entry.state==='needs-you'){
  try{const run=runs.get(dir,entry.runId);learned=questionBank.remember(dir,questionBank.waiting(run),run.postingId,run.company);}
  catch(error){logger.error({err:error,postingId:entry.postingId},'the waiting questions were not kept');}
 }
 return {queue,learned};
}
/**
 * @description Mount the queue's routes on the assisted application's router. @param {import('express').Router} router
 * @param {Function} run The router's own signed-in wrapper. @param {object} parts {ctx, approve, bind, start, goOn, writers, postingRow,
 * material, refresh, documents, engineBusy, questionsHeld(sub, dir, ids)} @returns {void}
 */
function register(router,run,parts){
 const {ctx}=parts,tickets=ctx.ticketService;
 const deps=(sub,dir)=>({approve:parts.approve,
  sync:id=>applySync.sync(dir,id,tickets,parts.writers(ctx,sub,dir,runs.get(dir,id))),
  start:async id=>(await parts.start(dir,id,tickets,sub)).run,goOn:async id=>(await parts.goOn(dir,id,tickets,sub)).run,
  bind:async id=>(await parts.bind(dir,id,tickets,sub)).run,posting:id=>parts.postingRow(sub,id),applied:()=>limit.applied(sub),
  regenerate:ids=>regenRoutes.queueJobs(sub,dir,{jobs:ids,confirmed:true}),refresh:id=>parts.refresh?parts.refresh(dir,sub,id):null,
  documents:id=>parts.documents?parts.documents(dir,sub,id):null});
 const empty=req=>{if(Object.keys(req.body||{}).length)fail('invalid_request','Press only the queue’s own buttons.',400);};
 router.get('/apply-batch',run(async(_req,res,_sub,dir)=>res.json({queue:batch.publicQueue(batch.read(dir)),paused:paused.view(dir)})));
 // The person's own press: the jobs are theirs, so the employer limit never holds them at their start.
 router.post('/apply-batch',run(async(req,res,sub,dir)=>res.json(await approveJobs(dir,sub,req.body||{},deps(sub,dir),{by:batch.BY.you}))));
 router.post('/apply-batch/advance',run(async(req,res,sub,dir)=>{empty(req);res.json({queue:await advance(dir,deps(sub,dir)),paused:paused.view(dir)});}));
 router.post('/apply-batch/tick',run(async(req,res,sub,dir)=>{
  empty(req);const on=forMeStep.isOn(dir);
  // With Apply for me on, a tick while another Career run holds the person's store gives the kernel's own busy answer.
  if(on&&await parts.engineBusy(sub))return res.status(409).json({error:'career_run_in_progress',code:'career_run_in_progress'});
  const answer=await tick(dir,deps(sub,dir));
  if(on){
   answer.applyForMe=await forMeStep.step(sub,dir,{pool:ctx.pool,material:parts.material,regenerate:deps(sub,dir).regenerate,
    approveJobs:(where,who,body,how)=>approveJobs(where,who,body,deps(who,where),how),
    questionsHeld:ids=>parts.questionsHeld?parts.questionsHeld(sub,dir,ids):null});
   answer.queue=batch.publicQueue(batch.read(dir));
  }
  res.json({...answer,paused:paused.view(dir)});
 }));
 const plain=name=>run(async(req,res,sub,dir)=>{empty(req);res.json({queue:await press(dir,name,{},deps(sub,dir)),paused:paused.view(dir)});});
 const onJob=name=>run(async(req,res,sub,dir)=>res.json({queue:await press(dir,name,req.body||{},deps(sub,dir)),paused:paused.view(dir)}));
 router.post('/apply-batch/pause',plain('pause'));router.post('/apply-batch/go-on',plain('go-on'));
 router.post('/apply-batch/stop',plain('stop'));router.post('/apply-batch/clear',plain('clear'));
 router.post('/apply-batch/skip',onJob('skip'));router.post('/apply-batch/next',onJob('next'));
}
module.exports={register,approveJobs,advance,press,tick};
