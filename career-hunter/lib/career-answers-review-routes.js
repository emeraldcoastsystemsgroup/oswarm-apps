'use strict';
const crypto=require('node:crypto');
const {createChildLogger}=require('@/shared/logger');
const queue=require('./career-submission-queue'),drafts=require('./career-application-draft'),packet=require('./career-apply-packet'),runs=require('./career-apply-runs');
const answers=require('./career-apply-answers'),batch=require('./career-apply-batch'),batchRoutes=require('./career-apply-batch-routes'),didnt=require('./career-didnt-go-through'),review=require('./career-answers-review');
const regenRoutes=require('./career-regenerate-routes'),questionBank=require('./career-apply-question-bank'),employerLimit=require('./career-employer-limit'),paused=require('./career-apply-paused');
const analysis=require('./career-answers-analysis'),settle=require('./career-answers-settle'),written=require('./career-apply-written'),kinds=require('./career-answers-kinds');
const ownCheck=require('./career-answers-own-check'),submitChoice=require('./career-apply-submit-choice'),requestScope=require('./career-request-scope'),{employerKey}=require('./career-apply-for-me');
const {runCareerCliAsync}=require('../routes/career-engine-dispatch');
const {nativeEngineRunStatus,tryAcquireRun,releaseRun}=require('../routes/career-engine-runner');
const {createCareerToolFileHandler}=require('../routes/career-surface-routes');
const {openUserDb}=require('../routes/career-user-store'),{applyJobContext}=require('./career-job-context');
const logger=createChildLogger({module:'career-answers-review-routes'});
/** Which forms an approved answer is kept for, as the page's Kept for line shows it. */
const KEPT_FOR=Object.freeze({every:'Every form that asks it',jobs:'Only the jobs listed',employers:'Only forms at the listed employers'});
/** @description Which forms Saved answers give an answer to this question (career-apply-written.js forJob). Pure. */
function keptForOf(question,value,auto){
 if(written.jobOwn({text:question.text})||question.kind==='written'&&!auto)return KEPT_FOR.jobs;
 const employers=[...new Set((question.jobs||[]).map(job=>employerKey(job.company||'')).filter(Boolean))];
 return require('./career-answers-meaning').scopeOf({text:question.text,value,employers})==='employer'?KEPT_FOR.employers:KEPT_FOR.every;
}
/** The most jobs one press or refresh puts back in Fill in several (each is approved again, inside the kernel's 60 seconds a
 * package call has); the rest go back at the next refresh. */
const MOST_BACK=10;
const REPLACED='Put back in Fill in several with your answer. Nothing was submitted.';
const known=error=>error instanceof queue.SubmissionError||error instanceof drafts.DraftError;

/**
 * @description Whether a Career run of the person's holds their store now: the kernel's own runs on the native kernel,
 * else the runner's user-store lease (career-board-routes careerRunInFlight's rule). A status that cannot be read is busy.
 * @param {string} sub @returns {Promise<boolean>}
 */
async function engineBusy(sub){
 let status;
 try{status=await nativeEngineRunStatus();}catch(error){logger.error({err:error},'career run status unavailable for drafting');return true;}
 if(status)return status.runs.length>0;
 const lease=tryAcquireRun(sub,'user-store');if(lease.status!=='ok')return true;
 releaseRun(lease);return false;
}
/**
 * @description Start a background run the kernel keeps alive, unless this request asked the computer to start work: such a
 * request's files are published only when the kept run ends with exit code 0, so its record of the start could be thrown away
 * and the start made again (career-request-scope.js). The next request asks again.
 * @param {Function} start runCareerCliAsync's call. @returns {Promise<object>} Its answer, or {started:false, held:true}.
 */
async function keptAlive(start){
 if(!requestScope.mayKeepAlive())return {started:false,held:true,limitReason:'this request started work on the computer'};
 const answer=await start();if(answer?.started)requestScope.noteKept();
 return answer;
}
/**
 * @description Ask Career's specialist to draft these questions: one background engine run (answers-draft) that writes
 * answer-drafts.json. Nothing starts while another run of the person's holds their store; the next refresh asks again.
 * @param {object} ctx @param {string} sub @param {string} dir @param {object[]} wanted [{key, text, postingId}] @returns {Promise<object|null>}
 */
async function startDrafts(ctx,sub,dir,wanted){
 if(!wanted.length)return null;
 if(await engineBusy(sub))return {started:false,busy:true};
 const request=crypto.randomUUID(),env={CH_ANSWER_DRAFTS:JSON.stringify({request,questions:wanted})};
 let started;
 try{started=await keptAlive(()=>runCareerCliAsync(ctx.pool,sub,['answers-draft'],env));}
 catch(error){logger.error({err:error},'answer drafts not started');return {started:false};}
 if(!started?.started){logger.info({limitReason:started?.limitReason||null},'answer drafts waiting for the person\'s store');return {started:false,busy:true};}
 await review.markAsked(dir,wanted.map(item=>item.key),request);
 logger.info({questions:wanted.length},'answer drafts asked');
 return {started:true,request};
}
/** @description Replace a run of this job that paused (its attempt ended, nothing submitted) so a new approval can hold the job. @returns {Promise<void>} */
async function replacePaused(dir,postingId,now=Date.now()){
 for(const run of Object.values(runs.read(dir).runs))
  if(run.postingId===postingId&&run.status==='paused'&&Date.parse(run.expiresAt)>now)runs.update(dir,run.id,{status:'stopped',reason:REPLACED});
}
/** The refusal of a job held for the person's own card (career-apply-submit-choice.js), decided before any packet is built. */
const HELD_CODE='waits_for_your_card';
/** @description Whether a refusal cost a packet's build: every one but the employer limit's, the pause's and a hold's, which are decided first. */
const costly=item=>![employerLimit.CODE,paused.CODE,HELD_CODE].includes(item.code);
/** @description Whether a job is held for the person's own card now; unreadable counts as held. */
const isHeld=(dir,postingId)=>Boolean(submitChoice.held(dir,postingId,logger));
/** @description Which of these jobs have a run that names a hold (heldFor), from one read of the runs; unreadable is none (logged). */
function holdsAmong(dir,ids){
 try{const set=new Set(ids);return [...new Set(Object.values(runs.read(dir).runs).filter(run=>run.heldFor&&set.has(run.postingId)).map(run=>run.postingId))];}
 catch(error){logger.error({err:error},'apply runs unreadable for the jobs held for their card');return [];}
}
/**
 * @description The jobs one put-back approves again, in order, each within its employer's limit (career-employer-limit
 * forPutBack): a job whose employer already has as many applications as the person allows, counting those sent, the
 * queue's jobs waiting and started there and the jobs this put-back sends back first, is refused with the words naming
 * them, and its paused run stays as it is. At most `most` packets are built; a job the limit holds back builds none.
 * @returns {Promise<{jobs:object[],refused:object[]}>} jobs [{postingId, packetDigest}]; refused [{postingId, code, why}].
 */
async function withinLimit(sub,dir,state,ids,parts,most,press=()=>true){
 const jobs=[],refused=[];if(!ids.length)return {jobs,refused};
 const limit=employerLimit.forPutBack(state,{applied:employerLimit.applied(sub,dir),setting:employerLimit.settingOf(dir)});
 for(const postingId of ids){
  if(jobs.length+refused.filter(costly).length>=most)break;
  try{
   // A Stop the record missed (its /end refused while Career was busy) is read from the kernel first, and holds the job.
   const stopping=require('./career-apply-stop');await stopping.catchUpStops(dir,postingId,parts.ctx?.ticketService,logger);
   // A paused run whose Go on was started but not recorded is on the computer: it is named, and the job is not put back over it.
   if((await stopping.adoptLostWork(dir,postingId,parts.ctx?.ticketService,logger)).length){refused.push({postingId,code:'on_your_computer',why:ON_COMPUTER_NOW});continue;}
   if(submitChoice.hold(dir,postingId,logger)?.code==='stopped_by_you'){refused.push({postingId,code:'stopped_by_you',why:submitChoice.STOPPED_WORDS});continue;}
   // A job held for the person's own card goes back only by their own approval of it.
   if(isHeld(dir,postingId)){refused.push({postingId,code:HELD_CODE,why:submitChoice.HELD_WORDS});continue;}
   const row=parts.postingRow(sub,postingId),job={postingId,title:row?.title||'',company:row?.company||''},why=limit.why(job);
   if(why){refused.push({postingId,code:employerLimit.CODE,why});continue;}
   // The one rule decides how its form ends (careerMaterial); a press that did not say Career presses Submit stops before it.
   const built=packet.build(await parts.material(sub,postingId,press(postingId)?{}:{submit:submitChoice.STOP}));
   await replacePaused(dir,postingId);jobs.push({postingId,packetDigest:built.packetDigest});limit.add(job);
  }catch(error){if(!known(error))throw error;refused.push({postingId,code:error.code||'refused',why:error.message});}
 }
 return {jobs,refused};
}
/**
 * @description Put jobs back in Fill in several, each approved again with its packet as it is now (the answer just kept
 * is in it), each within its employer's limit (withinLimit). A job already in line or on the computer there is back as it
 * is; a job that cannot be approved, or whose employer's limit is filled, says why and the others go on. The queue keeps
 * them as Answers to review's (by answers-to-review). While Applications paused is on nothing is built or approved and each
 * job says so. Each goes back through the one rule (career-apply-routes.js careerMaterial): Submit only where the person's own
 * last approval of the job said Submit and `press` allows it, never for a job held for their card.
 * @param {{press?:Function}} [how] press(postingId): whether the press that puts the job back allows Submit.
 * @returns {Promise<{back:number[],fresh:number[],refused:object[]}>} fresh: the jobs approved again now.
 */
async function putBack(sub,dir,ids,parts,most=MOST_BACK,{press=()=>true}={}){
 const wanted=[...new Set(ids)];
 if(paused.on(dir))return {back:[],fresh:[],refused:wanted.map(postingId=>({postingId,code:paused.CODE,why:paused.WORDS}))};
 const state=batch.read(dir),inLine=new Set(batch.open(state).map(entry=>entry.postingId));
 const {jobs,refused}=await withinLimit(sub,dir,state,wanted.filter(id=>!inLine.has(id)),parts,most,press),held=refused.filter(item=>item.code===employerLimit.CODE).length;
 if(held)logger.info({held},'jobs past their employer limit were not put back');
 const already=wanted.filter(id=>inLine.has(id));
 if(!jobs.length)return {back:already,fresh:[],refused};
 // The queue's own approval, with the queue's own helpers: a job whose documents are stale goes to Generate again first.
 const answer=await batchRoutes.approveJobs(dir,sub,{jobs,approved:true},{approve:parts.approve,posting:id=>parts.postingRow(sub,id),
  regenerate:list=>regenRoutes.queueJobs(sub,dir,{jobs:list,confirmed:true})},{by:batch.BY.putBack,submitFor:id=>press(id)?undefined:submitChoice.STOP});
 const out=new Map(answer.refused.map(item=>[item.postingId,item])),fresh=jobs.map(job=>job.postingId).filter(id=>!out.has(id));
 return {back:[...already,...jobs.map(job=>job.postingId).filter(id=>!out.has(id)||out.get(id).code==='already_queued')],fresh,
  refused:[...refused,...answer.refused.filter(item=>item.code!=='already_queued')]};
}
/**
 * @description How each job's form ends if it goes back in Fill in several now, by the one rule (career-apply-submit-choice.js
 * careerEnd) and, for a job already in line, its approval there: 'submit' (Career presses Submit), 'stop' (it stops before
 * Submit), 'held' (it waits for the person's own card) or 'stopped' (the person stopped it; it waits for their approval).
 * Unreadable stops. @param {string} dir @returns {Function} (postingId) => string
 */
function endsFor(dir){
 let setting={},line=new Map(),state=null;
 try{setting=answers.read(dir).flags||{};}catch(error){logger.error({err:error},'how Career fills in a form unreadable; every job stops before Submit');}
 try{line=new Map(batch.open(batch.read(dir)).map(entry=>[entry.postingId,entry]));}catch(error){logger.error({err:error},'fill-in queue unreadable for how jobs end');}
 // One read of the person's runs serves every job of the page; a read that fails is left to each job's own (which then stops).
 try{state=runs.read(dir);}catch(error){logger.error({err:error},'apply runs unreadable for how jobs end');}
 return postingId=>{
  const {end}=submitChoice.careerEnd(dir,postingId,setting,logger,{state});if(end===submitChoice.HELD)return 'held';
  // The person stopped this job: it goes back only when they approve it again themselves.
  if(end===submitChoice.STOPPED)return 'stopped';
  const entry=line.get(postingId);if(!entry)return end===submitChoice.PRESS?'submit':'stop';
  // In line: its approval as it waits there; one of Career's own is held to the rule before it starts (refreshAnswers).
  let run=state?.runs?.[entry.runId]||null;
  if(!run)try{run=runs.get(dir,entry.runId);}catch(error){logger.error({err:error,postingId},'a job in line unreadable for how it ends');return 'stop';}
  return run.submit===submitChoice.PRESS&&(run.approvedBy==='you'||end===submitChoice.PRESS)?'submit':'stop';
 };
}
/** What a job whose work is on the computer says where its put-back is refused. */
const ON_COMPUTER_NOW='This job is on your computer now, so it goes on as it was approved.';
/** What a job held for its own card says where its put-back is refused. */
const HELD_NOW='This job is set to press Submit, so it waits for you to approve it on its own card.';
/**
 * @description Hold a job for the person's own card, on its newest run (heldFor: when and the question whose answer held it),
 * so nothing of Career's approves it again until the person does (career-apply-submit-choice.js heldOf).
 */
async function holdForCard(dir,postingId,question,queued){
 const hold={at:new Date().toISOString(),question:String(question||'').slice(0,300)};
 if(queued){
  const active=await batch.locked(dir,async()=>{
   const state=batch.read(dir),entry=batch.open(state).find(one=>one.postingId===postingId);if(!entry)return false;if(entry.active)return true;
   batch.end(entry,'skipped',HELD_NOW,Date.now());batch.write(dir,state);
   const run=runs.get(dir,entry.runId);if(run.status==='approved'&&!run.attempts.some(attempt=>attempt.workId))runs.update(dir,run.id,{status:'stopped',reason:HELD_NOW});
   return false;
  },{wait:10000});
  if(active===true)return {postingId,code:'on_your_computer',why:ON_COMPUTER_NOW};
 }
 const newest=Object.values(runs.read(dir).runs).filter(run=>run.postingId===postingId).sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt)))[0];
 if(newest&&!newest.heldFor)runs.update(dir,newest.id,{heldFor:hold});
 logger.info({postingId},'a job set to press Submit waits for the person’s own card');
 return {postingId,code:HELD_CODE,why:HELD_NOW};
}
/**
 * @description The jobs held for the person's own card now, with what happens: each by its card name, the question whose answer
 * held it, and that Career presses Submit once the person approves it with Submit on its card (or stops, if they choose that).
 * Read only; a job no longer in Career, applied to or removed is left out. @param {string} sub @param {string} dir @returns {object[]}
 */
function heldList(sub,dir){
 let all=[];try{all=Object.values(runs.read(dir).runs);}catch(error){logger.error({err:error},'apply runs unreadable for the held jobs');return [];}
 const ids=[...new Set(all.filter(run=>run.heldFor).map(run=>run.postingId))].filter(id=>isHeld(dir,id));if(!ids.length)return [];
 const rows=didnt.jobRows(sub,ids),out=[];
 for(const postingId of ids){
  const row=rows.get(postingId);if(!row||['applied','interview','offer','rejected','dismissed'].includes(row.status||'')||Number(row.active)===0)continue;
  const hold=submitChoice.held(dir,postingId,logger);
  out.push({postingId,name:ownCheck.jobName({company:row.company,title:row.title,location:row.location,postedDate:row.postedDate}),href:review.BOARD+postingId,
   question:hold?.question||'',since:hold?.at||'',
   happens:'Waiting for your approval on its own card. Approve it with Submit and Career fills it in and presses Submit once; approve it to stop and Career stops before Submit. Career does not put it back by itself.'});
 }
 return out.slice(0,20);
}
/** @description The jobs in line in Fill in several now (none when the queue cannot be read, logged). @param {string} dir @returns {Set<number>} */
function queuedJobs(dir){
 try{return new Set(batch.open(batch.read(dir)).map(entry=>entry.postingId));}
 catch(error){logger.error({err:error},'fill-in queue unreadable for an approved answer');return new Set();}
}
/** @description The cards still waiting on the computer that one answer answers, for the page to give in the person's own session, each in its own wording's words (plus values[] for multi-select). */
const cardsOf=item=>item.jobs.filter(job=>job.live&&job.card).map(job=>({card:job.card,value:job.value??item.value,postingId:job.postingId,...(Array.isArray(job.values||item.values)?{values:job.values||item.values}:{})}));
/** @description Every job one approval answered: the question's own and each other wording's of its group, each with the value its wording took. */
const jobsOfAll=item=>[...item.jobs.map(job=>({...job,value:item.value})),...(item.also||[]).flatMap(one=>one.jobs.map(job=>({...job,value:one.value})))];
/**
 * @description Carry out one answer the person approved: of the jobs that stopped on it, those whose every question now
 * settles go back in Fill in several (ready, career-answers-review backOf; one already in line there goes with the answer as it
 * is), and each other one says why it stays (held); the
 * cards still waiting are said back for the page to answer (it picks the card's own option with these words, or types them
 * in its box). @param {object} item {kind, value, jobs} @param {{ready:object[],held:object[]}} decided @returns {Promise<object>}
 */
async function carryOut(sub,dir,item,parts,{ready,held},most=MOST_BACK,{stopOnly=false,press=()=>true}={}){
 // A check goes only to a form waiting on it now: a job put back would stop on it again. A job already in line goes with the answer.
 const go=new Map(ready.map(job=>[job.postingId,job])),inLine=queuedJobs(dir);
 let ended=item.kind==='check'?[]:item.jobs.filter(job=>!job.live&&(go.has(job.postingId)||inLine.has(job.postingId))).map(job=>job.postingId);
 // A job the person stopped waits for their own approval: it is never put back, nor held for its card, by an answer here.
 const ends=endsFor(dir),stopped=ended.filter(postingId=>ends(postingId)==='stopped');
 const waits=stopped.map(postingId=>({postingId,code:'stopped_by_you',why:submitChoice.STOPPED_WORDS}));
 ended=ended.filter(postingId=>!stopped.includes(postingId));
 if(stopOnly){
  const pressing=ended.filter(postingId=>ends(postingId)!=='stop');
  for(const postingId of pressing)waits.push(await holdForCard(dir,postingId,item.text,inLine.has(postingId)));
  ended=ended.filter(postingId=>!pressing.includes(postingId));
 }
 const how={press:stopOnly?()=>false:press};
 const {back,fresh,refused:refusedBack}=ended.length&&most>0?await putBack(sub,dir,ended,parts,most,how):{back:[],fresh:[],refused:[]},refused=[...refusedBack,...waits];
 await review.noteBacks(dir,fresh.map(id=>go.get(id)));
 const stays=item.kind==='check'?[]:held.filter(one=>!ended.includes(one.postingId)&&item.jobs.some(job=>!job.live&&job.postingId===one.postingId));
 return {back,refused:[...refused,...stays],answerCards:cardsOf(item)};
}
/**
 * @description Keep each question the record answered for a job in the question bank under the ids its cards named, so
 * whichever approval of that job comes next (a put-back, an approval here, Go on) carries the record's answer in its packet
 * (career-apply-question-bank answersFor). One that cannot be kept is logged; the job then asks again, as before.
 * @param {string} dir @param {object[]} remember [{postingId, items}] from review.refresh. @returns {void}
 */
function keepForApproval(dir,remember){
 for(const item of remember){
  try{questionBank.remember(dir,item.items,item.postingId,item.employer);}
  catch(error){logger.error({err:error,postingId:item.postingId},'a question the record answers was not kept for the next approval');}
 }
}
/**
 * @description Put back in Fill in several the jobs a refresh found ready (every question each waits on settles for it, by
 * the record, Saved answers or an answer going back), as an approval on this page puts jobs back (putBack). Each job that
 * went back now is counted on each of its questions and kept with them (noteBacks), so a form that keeps asking makes them
 * the person's. @param {object[]} ready [{postingId, keys}] from review.refresh. @returns {Promise<{back:number[],refused:object[],answerCards:object[]}>}
 */
async function settleBack(sub,dir,ready,parts,most){
 if(!ready.length||most<=0)return {back:[],refused:[],answerCards:[]};
 const go=new Map(ready.map(job=>[job.postingId,job])),{back,fresh,refused}=await putBack(sub,dir,[...go.keys()],parts,most);
 await review.noteBacks(dir,fresh.map(id=>go.get(id)));
 if(back.length)logger.info({back:back.length,refused:refused.length},'jobs whose every question settles put back in Fill in several');
 return {back,refused,answerCards:[]};
}
/** @description Merge what several answers did. @param {object[]} done @returns {{back:number[],refused:object[],answerCards:object[]}} */
function merged(done){return {back:[...new Set(done.flatMap(one=>one.back))],refused:done.flatMap(one=>one.refused),answerCards:done.flatMap(one=>one.answerCards)};}
/** @description The person's job rows by posting id. @param {string} sub @returns {Function} */
const rowsFor=sub=>ids=>didnt.jobRows(sub,ids);
/** @description Each job's person view, for what the record answers (parts.persons). @returns {{persons:Function}} */
const recordFor=(sub,dir,parts)=>({persons:ids=>parts.persons(sub,dir,ids)});
/** The most jobs whose posting text one read of the page reads. */
const MOST_POSTINGS=60;
const POSTING='SELECT p.*,c.name AS company FROM corpus.postings_corpus p LEFT JOIN corpus.companies c ON c.id=p.company_id WHERE p.id IN ';
/**
 * @description The posting text of each of these jobs, read only: the corpus's description, or the person's own saved copy
 * of the employer's text bound to that listing (career-job-context.js), at most MOST_POSTINGS jobs. A saved copy that cannot
 * be verified is passed over (logged). @param {string} sub @param {string} dir @param {number[]} ids @returns {Map<number,string>}
 */
function postingTexts(sub,dir,ids){
 const wanted=[...new Set(ids)].filter(id=>Number.isSafeInteger(id)&&id>0).slice(0,MOST_POSTINGS),out=new Map();if(!wanted.length)return out;
 const db=openUserDb(sub);if(!db)return out;
 try{
  for(const row of db.prepare(POSTING+'('+wanted.map(()=>'?').join(',')+')').all(...wanted)){
   let known=row;try{known=applyJobContext(dir,{...row,id:Number(row.id)});}catch(error){logger.error({err:error,postingId:row.id},'saved posting text unreadable for answers to review');}
   if(typeof known.description==='string'&&known.description.trim())out.set(Number(row.id),known.description);
  }
 }finally{db.close();}
 return out;
}
/**
 * @description What a read of the page gives Answers to review: each job's person view and its posting text; view() is the
 * page's read with Applications paused beside it. @returns {{persons:Function,postings:Function,view:Function}}
 */
function shownFor(sub,dir,parts){
 const deps={...recordFor(sub,dir,parts),postings:ids=>postingTexts(sub,dir,ids)};
 return {...deps,view:async()=>{
  const shown=await review.view(dir,rowsFor(sub),deps),ends=endsFor(dir);
  // How each listed job ends if it goes back (the page's Approve line), by the rule the put-back decides with.
  for(const question of [...shown.written,...shown.plain,...shown.automatic]){
   for(const job of question.jobs)if(!job.live)job.ends=ends(job.postingId);
   // Which forms Saved answers give an answer to it, by the same rule: the page shows it.
   if(question.kind!=='check')question.keptFor=keptForOf(question,'',shown.auto===true);
  }
  return {...shown,held:heldList(sub,dir),paused:paused.view(dir)};
 }};
}
/**
 * @description Which of these jobs a question on Answers to review holds now, read only: an open question nothing the person
 * recorded answers for that job, or one they set aside (the page's written, plain and skipped lists, review.view), and a
 * month card, which only the job's page answers (review.current). Only these jobs are read, so no question lists more of
 * them than the page does (at most 20 a question). @param {string} sub @param {string} dir @param {{persons:Function}} parts
 * @param {number[]} ids @returns {Promise<Set<number>|null>} Null when the person's runs or Fill in several could not be read.
 */
async function heldJobs(sub,dir,parts,ids){
 const wanted=new Set(ids),rowsOf=list=>didnt.jobRows(sub,list.filter(id=>wanted.has(id)));
 const shown=await review.view(dir,rowsOf,recordFor(sub,dir,parts)),seen=review.current(dir,rowsOf,[]);
 if([...shown.unread,...seen.unread].some(name=>['runs','queue'].includes(name)))return null;
 const held=new Set([...seen.month].filter(id=>wanted.has(id)));
 for(const question of [...shown.written,...shown.plain,...shown.skipped])for(const job of question.jobs)held.add(job.postingId);
 // A job held for the person's own card is held too: only their approval of it puts it back. Only jobs with a hold are read again.
 for(const id of holdsAmong(dir,wanted))if(isHeld(dir,id))held.add(id);
 return held;
}
/** @description Whether Answer written questions without my review is on; off when Saved answers cannot be read. */
function autoOn(dir){try{return answers.read(dir).written.auto;}catch(error){logger.error({err:error},'saved answers unreadable; written questions wait for review');return false;}}
/**
 * @description POST /answers-to-review/refresh: learn, give answers back, use ready drafts when the switch is on, ask for the
 * drafts still missing. @param {object} body {cards?} The waiting cards the person's page read. @returns {Promise<object>}
 */
async function refresh(ctx,sub,dir,body,parts){
 if(Object.keys(body).some(key=>key!=='cards')||body.cards!==undefined&&(!Array.isArray(body.cards)||body.cards.length>50))
  review.fail('invalid_request','Send only the waiting question cards your page read.',400);
 const rowsOf=rowsFor(sub),record=recordFor(sub,dir,parts),learned=await review.refresh(dir,body.cards||[],rowsOf,{auto:autoOn(dir),deps:record}),done=[];
 keepForApproval(dir,learned.remember);
 // Only the jobs whose every question settles go back, in one put-back; an answer given back still answers a card waiting now.
 try{done.push(await settleBack(sub,dir,learned.back.ready,parts,MOST_BACK));}
 catch(error){logger.error({err:error},'jobs whose every question settles were not put back');}
 done.push({back:[],refused:[],answerCards:[...learned.work.flatMap(cardsOf),...learned.answerCards]});
 const asked=await startBackground(ctx,sub,dir,learned);
 let view={};
 try{view=await shownFor(sub,dir,parts).view();}catch(error){logger.error({err:error},'answers to review view refresh degraded after write');}
 return {...view,...merged(done),...asked};
}
/**
 * @description The background runs a refresh asks for: the drafts still missing, else (one run at a time) the model's
 * judgement of the pairs of questions worth judging. @returns {Promise<{drafting:boolean,matching:boolean}>}
 */
async function startBackground(ctx,sub,dir,learned){
 const drafting=await startDrafts(ctx,sub,dir,learned.draftable);
 const matching=learned.draftable.length?null:await startMatches(ctx,sub,dir,learned.matchable||[]);
 // One run at a time: a reading of the record waits for the drafts and the judgements of pairs.
 const reading=learned.draftable.length||(learned.matchable||[]).length?null:await startAnalysis(ctx,sub,dir,learned.analysable||[]);
 return {drafting:drafting?.started===true,matching:matching?.started===true,analysing:reading?.started===true};
}
/**
 * @description Ask Career's specialist to read the person's record for these questions: one background engine run
 * (answers-analyse, jobhunter/answer_analysis.py) that writes answer-analysis.json, which the settle chain and Answers to
 * review read once each reading is checked (career-answers-analysis.js reader). Each question carries its job's posting words.
 * Nothing starts while another run of the person's holds their store; the next refresh asks again. @param {object[]} items
 * career-answers-analysis.js unasked()'s. @returns {Promise<object|null>}
 */
async function startAnalysis(ctx,sub,dir,items){
 if(!items.length)return null;
 if(await engineBusy(sub))return {started:false,busy:true};
 const texts=postingTexts(sub,dir,items.map(item=>item.job?.postingId));
 const ask=analysis.request(items.map(item=>({...item,posting:texts.get(item.job?.postingId)||''})),crypto.randomUUID());if(!ask)return null;
 let started;
 try{started=await keptAlive(()=>runCareerCliAsync(ctx.pool,sub,['answers-analyse'],{CH_ANSWER_ANALYSIS:JSON.stringify(ask)}));}
 catch(error){logger.error({err:error},'record reading not started');return {started:false};}
 if(!started?.started){logger.info({limitReason:started?.limitReason||null},'record reading waiting for the person\'s store');return {started:false,busy:true};}
 const asked=new Set(ask.questions.map(question=>question.key));
 try{analysis.markAsked(dir,items.filter(item=>asked.has(item.key)),ask.request);}catch(error){logger.error({err:error},'record reading not marked as asked');}
 logger.info({questions:ask.questions.length},'record reading asked');
 return {started:true,request:ask.request};
}
/** The most of the question bank's questions an approval looks at for a reading. */
const MOST_BANK=60;
/**
 * @description When a job is approved: ask Career's specialist, in the background, to read the record for the questions forms
 * ask (Career's question bank) that nothing the person recorded settles at this job (this job's own first, then the most
 * asked), at most six, so the next packet carries what the reading found before the form opens. Never while another run of
 * theirs holds their store; a failure is logged and the approval stands. @param {object} ctx @param {string} sub @param {string} dir
 * @param {number} postingId The job approved. @param {{persons:Function}} parts @returns {Promise<object|null>}
 */
async function readForApproval(ctx,sub,dir,postingId,parts){
 if(!Number.isSafeInteger(postingId)||paused.on(dir))return null;
 const person=(await parts.persons(sub,dir,[postingId])).get(postingId);if(!person)return null;
 const saved=written.forJob(answers.read(dir),postingId,person.job?.company||''),reading=analysis.reader(dir),employer=person.job?.company||'';
 const bank=questionBank.read(dir).questions.sort((a,b)=>Number(b.jobs.includes(postingId))-Number(a.jobs.includes(postingId))||b.jobs.length-a.jobs.length).slice(0,MOST_BANK);
 const open=bank.map(item=>({text:item.text,options:item.options,ids:[item.id],kind:kinds.kindOf(item.text,item.options)}))
  .filter(question=>question.kind==='plain'&&!settle.settle(question,person,saved,null,{employer,postingId,judgements:new Map(),reading})&&!reading.inference(question,person));
 const items=analysis.unasked(open.map(question=>({question,person,job:{postingId,title:person.job?.title||'',about:{}}})),dir);
 return startAnalysis(ctx,sub,dir,items);
}
/**
 * @description Ask Career's specialist whether pairs of questions are the same question: one background engine run
 * (answers-match) that writes answer-matches.json, which the settling reads (career-answers-meaning.js judged). Nothing
 * starts while another run of the person's holds their store; the next refresh asks again. @param {object[]} pairs
 * [{key, a, b, employer}] from review.refresh. @returns {Promise<object|null>}
 */
async function startMatches(ctx,sub,dir,pairs){
 if(!pairs.length)return null;
 if(await engineBusy(sub))return {started:false,busy:true};
 const request=crypto.randomUUID(),env={CH_ANSWER_MATCHES:JSON.stringify({request,pairs})};
 let started;
 try{started=await keptAlive(()=>runCareerCliAsync(ctx.pool,sub,['answers-match'],env));}
 catch(error){logger.error({err:error},'answer matches not started');return {started:false};}
 if(!started?.started){logger.info({limitReason:started?.limitReason||null},'answer matches waiting for the person\'s store');return {started:false,busy:true};}
 await review.markMatchesAsked(dir,pairs.map(pair=>pair.key),request);
 logger.info({pairs:pairs.length},'answer matches asked');
 return {started:true,request};
}
const CONSEQUENCE='What happens to these jobs changed since this card was drawn. Read the lines above Approve again, then approve.';
/**
 * @description The page's Approve must say what the route would do: for each job it lists that is not on the computer, the
 * consequence its drawn line said (ends) is the one the rule gives now (endsFor), and its Kept for line is the one Saved answers
 * would follow (keptForOf). Refused before anything is kept, so the page draws the card again and asks again. A caller that
 * sends no lines claims every job stops before Submit, so it is refused wherever the rule would press Submit or hold the job.
 * @param {string} sub @param {string} dir @param {object} decision checkDecision() @param {object} parts @returns {Promise<void>}
 */
async function asDrawn(sub,dir,decision,parts){
 const view=await shownFor(sub,dir,parts).view(),question=[...view.written,...view.plain,...view.automatic].find(one=>one.key===decision.key);
 if(!question||question.kind==='check')return;
 const listed=new Set(decision.jobs||question.jobs.map(job=>job.postingId)),now={};
 for(const job of question.jobs)if(!job.live&&job.ends&&listed.has(job.postingId))now[job.postingId]=job.ends;
 // A caller that drew no lines claims each job stops before Submit, the one consequence that presses nothing.
 const sent=decision.ends||Object.fromEntries(Object.keys(now).map(id=>[id,'stop']));
 const same=Object.keys(now).length===Object.keys(sent).length&&Object.entries(now).every(([id,end])=>sent[id]===end);
 if(!same)review.fail('consequence_changed',CONSEQUENCE,409);
 if(decision.keptFor!==undefined&&decision.keptFor!==question.keptFor)review.fail('kept_for_mismatch',`Saved answers would keep this answer for: ${question.keptFor}. Read the card again, then approve.`,409);
}
/**
 * @description POST /answers-to-review/approve: keep the person's answer to the question and to the other wordings of its
 * group (also), and put every job that stopped on them back. @returns {Promise<object>}
 */
async function approve(sub,dir,body,parts,{stopOnly=false,page=false}={}){
 const decision=review.checkDecision(body),rowsOf=rowsFor(sub);
 if(page)await asDrawn(sub,dir,decision,parts);
 const item=await review.decide(dir,decision,rowsOf);
 // Only the jobs whose every other question settles too go back; the others say what they still wait on.
 const keys=[item.key,...item.also.map(one=>one.key)];
 const said=new Set(decision.ends?Object.entries(decision.ends).filter(([,end])=>end==='submit').map(([id])=>Number(id)):decision.submits||[]);
 const allJobs=jobsOfAll(item);
 let done={back:[],refused:[],answerCards:cardsOf({...item,jobs:allJobs})};
 try{
  const decided=await review.ready(dir,rowsOf,recordFor(sub,dir,parts),{auto:autoOn(dir),keys});
  done=await carryOut(sub,dir,{...item,jobs:allJobs},parts,decided,MOST_BACK,{stopOnly,press:postingId=>said.has(postingId)});
 }catch(error){
  logger.error({err:error,key:item.key},'post-approval put-back degraded after answer was saved');
  done.refused=allJobs.filter(job=>!job.live).map(job=>({postingId:job.postingId,code:'put_back_unavailable',why:'Your answer was saved, but putting this job back in line failed. Try again shortly.'}));
 }
 let view={};
 try{view=await shownFor(sub,dir,parts).view();}catch(error){logger.error({err:error,key:item.key},'answers to review view degraded after answer was saved');}
 logger.info({kind:item.kind,how:item.how,also:item.also.length,missed:item.missed.length,back:done.back.length,refused:done.refused.length,cards:done.answerCards.length},'answer to review approved');
 return {...view,...done,kept:item.kind!=='check',
  also:item.also.map(one=>({key:one.key,value:one.value,jobs:one.jobs.map(job=>job.postingId)})),missed:item.missed};
}
/**
 * @description POST /answers-to-review/check-answer: the person's own answer to a check one of their jobs stopped on, kept for
 * that job only and for the exact words its own latest run asked (career-answers-own-check.js): the job's next approval carries
 * it under those words' own question ids, nothing else does, and no job is put back by it (the job stays held until the person
 * approves it themselves). The job and the check come from the person's own runs, so only a job of theirs that asked a check
 * takes one; its name must be the one its card shows, and the words must be exactly the ones its form asked. Career never
 * drafts or guesses it: the words are the person's.
 * @param {string} sub @param {string} dir @param {object} body {postingId, job, question, answer}
 * @returns {Promise<object>} {ok, kept: {postingId, job, question, value}, words}
 */
async function keepCheck(sub,dir,body,{now=Date.now()}={}){
 const asked=ownCheck.asked(body);
 return review.locked(dir,async()=>{
  const {state,jobs}=review.current(dir,rowsFor(sub),[],now),checks=[];
  for(const one of state.questions.filter(item=>item.kind==='check')){
   const mine=(jobs.get(one.key)||[]).find(item=>item.postingId===asked.postingId);
   for(const said of mine?.checks||[])checks.push({...said,question:one,job:mine});
  }
  const found=ownCheck.choose(checks,asked.question),{job,question}=found;
  if(ownCheck.jobName(job)!==asked.job)review.fail('job_mismatch',`That is not this job. Its card names it ${ownCheck.jobName(job)}.`,409);
  if(question.options.length&&!question.options.includes(asked.value))review.fail('answer_invalid','Choose one of the answers the employer listed.',400);
  const kept=ownCheck.keep(dir,{postingId:asked.postingId,key:question.key,text:found.text,ids:found.ids,value:asked.value},now);
  logger.info({postingId:asked.postingId},'the person kept their own answer to a check for one job');
  return {ok:true,kept:{postingId:kept.postingId,job:ownCheck.jobName(job),question:kept.text,value:kept.value},words:ownCheck.WORDS};
 });
}
/**
 * @description Mount Answers to review on the assisted application's router. @param {import('express').Router} router
 * @param {Function} run The router's own signed-in wrapper. @param {object} parts {ctx, approve, material, postingRow, persons}
 * @returns {void}
 */
/** The parts register() was given: the Goals agent counts Answers to review with the same record reads as the page. */
let registered=null;
/**
 * @description How many questions wait on Answers to review and how many jobs they hold, as the page counts them; read only.
 * Null until the routes are registered. @param {string} sub @param {string} dir @returns {Promise<{count:number,jobs:number}|null>}
 */
async function waiting(sub,dir){
 if(!registered)return null;
 const shown=await review.view(dir,rowsFor(sub),recordFor(sub,dir,registered));
 return {count:shown.count,jobs:shown.jobs};
}
function register(router,run,parts){
 registered=parts;
 const {ctx}=parts,one=body=>{if(Object.keys(body||{}).join()!=='key'||!/^k:[a-f0-9]{32}$/.test(body.key))review.fail('invalid_request','Name one question.',400);return body.key;};
 const shown=(sub,dir)=>shownFor(sub,dir,parts).view();
 router.get('/answers-to-review-ui',createCareerToolFileHandler('career-answers-review.html'));
 router.get('/answers-to-review',run(async(_req,res,sub,dir)=>res.json(await shown(sub,dir))));
 router.post('/answers-to-review/refresh',run(async(req,res,sub,dir)=>res.json(await refresh(ctx,sub,dir,req.body||{},parts))));
 router.post('/answers-to-review/approve',run(async(req,res,sub,dir)=>res.json(await approve(sub,dir,req.body||{},parts,{page:true}))));
 router.post('/answers-to-review/check-answer',run(async(req,res,sub,dir)=>res.json(await keepCheck(sub,dir,req.body||{}))));
 router.post('/answers-to-review/skip',run(async(req,res,sub,dir)=>{await review.setState(dir,one(req.body),'skipped',rowsFor(sub));res.json(await shown(sub,dir));}));
 router.post('/answers-to-review/reopen',run(async(req,res,sub,dir)=>{await review.setState(dir,one(req.body),'open',rowsFor(sub));res.json(await shown(sub,dir));}));
}
module.exports={register,waiting,refresh,approve,keepCheck,putBack,settleBack,engineBusy,startDrafts,startMatches,startAnalysis,readForApproval,heldJobs,heldList,endsFor,keptForOf,postingTexts};
