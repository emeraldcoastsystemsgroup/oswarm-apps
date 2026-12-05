/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.79.0, Answers to review (design career-self-improving-applications-2026-11-27 part 4): the routes, every one the signed-in person's own, mounted on the assisted application's router. GET /answers-to-review-ui is the page; GET /answers-to-review reads what it shows and changes nothing (lib/career-answers-review.js view). POST /answers-to-review/refresh takes the waiting cards the person's own page read from the kernel (none from the career-answers-review schedule), keeps what their jobs wait on, gives an answered question back to the jobs that stopped on it again (the same question at another employer), with Answer written questions without my review on uses each ready draft, and asks Career's specialist for the drafts still missing: one background engine run (answers-draft, jobhunter/written_answers.py) whose every model call goes through the Career worker rail on the Career bot with its cost on the person, never while another Career run of theirs holds their store. POST /answers-to-review/approve keeps the person's answer (Approve, Edit then Approve, Write my own) in Saved answers and puts every job that stopped on it back in Fill in several, each approved again with its packet as it is now (a run paused on the question is replaced, as nothing was submitted; a job already in line there is back as it is; a job whose documents are stale goes to Generate again first, as an approval into Fill in several does); a job still waiting on its card is answered by the page in the person's own session (answerCards), since the kernel takes a card's answer only there. /skip and /reopen set a question aside and put it back.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Career 1.79.1: every read of Answers to review and every refresh offers each question to the person's Saved answers and record first, with each waiting job's person view (parts.persons, career-apply-record-person forJobs), so only what nothing they recorded answers is open. A job whose every question they settle goes back in Fill in several exactly as an approval here puts jobs back (putBack, in the room the refresh has left), after each question the record answered is kept in the question bank under the ids its cards named so the new approval's packet carries the answer; each job that went back is counted on those questions, and a card still waiting is answered by the page in the person's own session.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.3: a job the record answers is kept in the question bank with its employer (keepForApproval), so a list of check boxes it stopped on is answered the way its list was at that employer on the next approval.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | The put-back honours the employer limit (the owner, 2026-11-29: his answer to one employer's consent question at 01:14 UTC put three of its jobs back while a fourth there was already applied, his limit 2; his answer to another employer's question at 01:58 put two of its jobs back beside a third sent there; nothing counted their employer). putBack approves a job again only while its employer has fewer applications than the person allows, counting those sent, the queue's jobs waiting and started there and the ones this put-back sends back first (career-employer-limit forPutBack); one past it is not put back, its paused run stays as it is, and it is refused with code employer_limit and the words naming the jobs that fill the limit, which the page shows as "Not put back: <job> (<words>)". Such a refusal builds no packet, so it takes none of the room a press or a refresh has. The jobs it puts back are marked as Answers to review's in the queue (by answers-to-review), so Fill in several holds them to the limit at their start too.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.10: heldJobs(), read only, says which of some jobs a question on Answers to review holds now, as the page shows it (review.view: an open question nothing the person recorded answers for that job, or one they set aside) and a month card, which only the job's page answers (review.current). Apply for me gives a job that ended while it waited for an answer back to its choice once none holds it (career-apply-for-me-ends.js); a read that could not see the person's runs or Fill in several answers null, so it waits.
 * 6 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.12 (the owner, 2026-11-29: "i can't update answers if I dont have the context of the question"): every read the page makes (the list, a refresh, an approval, Skip and Review again) gives Answers to review each job's posting text (postingTexts: the corpus's description, or the person's own saved copy of the employer's text, career-job-context.js; at most 60 jobs, read only), so each question shows the posting's own words where it appears in the posting; heldJobs reads none. An answer to a check puts no job back in Fill in several: only a form waiting on it now takes it (the answerCards), as a job put back would stop on the check again.
 * 7 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.15 (the quality plan of 2026-11-30, items 1 and 2). Applications paused (career-apply-paused.js): while it is on, a put-back builds no packet and puts no job back, for an answer approved here or given back and for a job the record settles, and says so for each job (applications_paused); every answer of these routes carries paused. A job goes back only when every question it waits on settles for it (career-answers-review backOf, ready): an answer approved here puts back only those of its jobs, and says why each other one stays (held); a refresh puts back the ones it finds ready in one put-back, each counted on all its questions and kept with them (noteBacks), so a job is never put back on the same questions twice. A refresh that finds pairs of questions worth judging (matchable) and starts no draft asks Career's specialist which are the same question: one background engine run (answers-match, jobhunter/answer_matches.py), never while another Career run of the person's holds their store, at most eight pairs.
 * 8 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.16 (the quality plan of 2026-11-30, item 3: each question once, grouped by meaning). Approve takes the other wordings of the question's group (also, the keys the card showed): each one still one question with it takes the answer in its own choices (career-answers-review decide), and the jobs of every wording go back in Fill in several once every question each waits on settles, as one approval's do; a card still waiting on the computer is given its own wording's answer (cardsOf: each job's own value). The answer says which wordings took it (also, with their jobs) and which did not and why (missed).
 * 9 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.17 (the quality plan of 2026-11-30, item 4, AI question analysis): a refresh that starts no draft and no judgement of pairs asks Career's specialist to read the person's record for the questions worth it (startAnalysis: analysable, at most six, one background engine run, answers-analyse, jobhunter/answer_analysis.py, the Career worker rail on the local model, never while another Career run of theirs holds their store), each with its job's posting words. readForApproval() does the same when a job is approved, for the questions Career's question bank says forms ask that nothing the person recorded settles (this job's first, then the most asked), so the next packet already carries what the reading found. Nothing here waits on the model: a reading is used only once it is kept and checked (career-answers-analysis.js).
 * 10 | maintainer@emeraldcoastsystemsgroup.com | Career 1.81.0: preserves multi-select values[] on answerCards (cardsOf) so live multi-select dropdown/checkbox cards send {options: [...]} to the kernel.
 */
'use strict';
const crypto=require('node:crypto');
const {createChildLogger}=require('@/shared/logger');
const queue=require('./career-submission-queue'),drafts=require('./career-application-draft'),packet=require('./career-apply-packet'),runs=require('./career-apply-runs');
const answers=require('./career-apply-answers'),batch=require('./career-apply-batch'),batchRoutes=require('./career-apply-batch-routes'),didnt=require('./career-didnt-go-through'),review=require('./career-answers-review');
const regenRoutes=require('./career-regenerate-routes'),questionBank=require('./career-apply-question-bank'),employerLimit=require('./career-employer-limit'),paused=require('./career-apply-paused');
const analysis=require('./career-answers-analysis'),settle=require('./career-answers-settle'),written=require('./career-apply-written'),kinds=require('./career-answers-kinds');
const {runCareerCliAsync}=require('../routes/career-engine-dispatch');
const {nativeEngineRunStatus,tryAcquireRun,releaseRun}=require('../routes/career-engine-runner');
const {createCareerToolFileHandler}=require('../routes/career-surface-routes');
const {openUserDb}=require('../routes/career-user-store'),{applyJobContext}=require('./career-job-context');
const logger=createChildLogger({module:'career-answers-review-routes'});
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
 * @description Ask Career's specialist to draft these questions: one background engine run (answers-draft) that writes
 * answer-drafts.json. Nothing starts while another run of the person's holds their store; the next refresh asks again.
 * @param {object} ctx @param {string} sub @param {string} dir @param {object[]} wanted [{key, text, postingId}] @returns {Promise<object|null>}
 */
async function startDrafts(ctx,sub,dir,wanted){
 if(!wanted.length)return null;
 if(await engineBusy(sub))return {started:false,busy:true};
 const request=crypto.randomUUID(),env={CH_ANSWER_DRAFTS:JSON.stringify({request,questions:wanted})};
 let started;
 try{started=await runCareerCliAsync(ctx.pool,sub,['answers-draft'],env);}
 catch(error){logger.error({err:error},'answer drafts not started');return {started:false};}
 if(!started?.started){logger.info({limitReason:started?.limitReason||null},'answer drafts waiting for the person\'s store');return {started:false,busy:true};}
 await review.markAsked(dir,wanted.map(item=>item.key),request);
 logger.info({questions:wanted.length},'answer drafts asked');
 return {started:true,request};
}
/** @description Replace a run of this job that paused (its attempt ended, nothing submitted) so a new approval can hold the job. */
function replacePaused(dir,postingId,now=Date.now()){
 for(const run of Object.values(runs.read(dir).runs))
  if(run.postingId===postingId&&run.status==='paused'&&Date.parse(run.expiresAt)>now)runs.update(dir,run.id,{status:'stopped',reason:REPLACED});
}
/** @description Whether a refusal cost a packet's build: every one but the employer limit's and the pause's, which are decided first. */
const costly=item=>item.code!==employerLimit.CODE&&item.code!==paused.CODE;
/**
 * @description The jobs one put-back approves again, in order, each within its employer's limit (career-employer-limit
 * forPutBack): a job whose employer already has as many applications as the person allows, counting those sent, the
 * queue's jobs waiting and started there and the jobs this put-back sends back first, is refused with the words naming
 * them, and its paused run stays as it is. At most `most` packets are built; a job the limit holds back builds none.
 * @returns {Promise<{jobs:object[],refused:object[]}>} jobs [{postingId, packetDigest}]; refused [{postingId, code, why}].
 */
async function withinLimit(sub,dir,state,ids,parts,most){
 const jobs=[],refused=[];if(!ids.length)return {jobs,refused};
 const limit=employerLimit.forPutBack(state,{applied:employerLimit.applied(sub),setting:employerLimit.settingOf(dir)});
 for(const postingId of ids){
  if(jobs.length+refused.filter(costly).length>=most)break;
  try{
   const row=parts.postingRow(sub,postingId),job={postingId,title:row?.title||'',company:row?.company||''},why=limit.why(job);
   if(why){refused.push({postingId,code:employerLimit.CODE,why});continue;}
   const built=packet.build(await parts.material(sub,postingId));replacePaused(dir,postingId);jobs.push({postingId,packetDigest:built.packetDigest});limit.add(job);
  }catch(error){if(!known(error))throw error;refused.push({postingId,code:error.code||'refused',why:error.message});}
 }
 return {jobs,refused};
}
/**
 * @description Put jobs back in Fill in several, each approved again with its packet as it is now (the answer just kept
 * is in it), each within its employer's limit (withinLimit). A job already in line or on the computer there is back as it
 * is; a job that cannot be approved, or whose employer's limit is filled, says why and the others go on. The queue keeps
 * them as Answers to review's (by answers-to-review). While Applications paused is on nothing is built or approved and each
 * job says so. @returns {Promise<{back:number[],fresh:number[],refused:object[]}>} fresh: the jobs approved again now.
 */
async function putBack(sub,dir,ids,parts,most=MOST_BACK){
 const wanted=[...new Set(ids)];
 if(paused.on(dir))return {back:[],fresh:[],refused:wanted.map(postingId=>({postingId,code:paused.CODE,why:paused.WORDS}))};
 const state=batch.read(dir),inLine=new Set(batch.open(state).map(entry=>entry.postingId));
 const {jobs,refused}=await withinLimit(sub,dir,state,wanted.filter(id=>!inLine.has(id)),parts,most),held=refused.filter(item=>!costly(item)).length;
 if(held)logger.info({held},'jobs past their employer limit were not put back');
 const already=wanted.filter(id=>inLine.has(id));
 if(!jobs.length)return {back:already,fresh:[],refused};
 // The queue's own approval, with the queue's own helpers: a job whose documents are stale goes to Generate again first.
 const answer=await batchRoutes.approveJobs(dir,sub,{jobs,approved:true},{approve:parts.approve,posting:id=>parts.postingRow(sub,id),
  regenerate:list=>regenRoutes.queueJobs(sub,dir,{jobs:list,confirmed:true})},{by:batch.BY.putBack});
 const out=new Map(answer.refused.map(item=>[item.postingId,item])),fresh=jobs.map(job=>job.postingId).filter(id=>!out.has(id));
 return {back:[...already,...jobs.map(job=>job.postingId).filter(id=>!out.has(id)||out.get(id).code==='already_queued')],fresh,
  refused:[...refused,...answer.refused.filter(item=>item.code!=='already_queued')]};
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
async function carryOut(sub,dir,item,parts,{ready,held},most=MOST_BACK){
 // A check goes only to a form waiting on it now: a job put back would stop on it again. A job already in line goes with the answer.
 const go=new Map(ready.map(job=>[job.postingId,job])),inLine=queuedJobs(dir);
 const ended=item.kind==='check'?[]:item.jobs.filter(job=>!job.live&&(go.has(job.postingId)||inLine.has(job.postingId))).map(job=>job.postingId);
 const {back,fresh,refused}=ended.length&&most>0?await putBack(sub,dir,ended,parts,most):{back:[],fresh:[],refused:[]};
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
 return {...deps,view:async()=>({...await review.view(dir,rowsFor(sub),deps),paused:paused.view(dir)})};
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
 return {...await shownFor(sub,dir,parts).view(),...merged(done),...asked};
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
 try{started=await runCareerCliAsync(ctx.pool,sub,['answers-analyse'],{CH_ANSWER_ANALYSIS:JSON.stringify(ask)});}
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
 try{started=await runCareerCliAsync(ctx.pool,sub,['answers-match'],env);}
 catch(error){logger.error({err:error},'answer matches not started');return {started:false};}
 if(!started?.started){logger.info({limitReason:started?.limitReason||null},'answer matches waiting for the person\'s store');return {started:false,busy:true};}
 await review.markMatchesAsked(dir,pairs.map(pair=>pair.key),request);
 logger.info({pairs:pairs.length},'answer matches asked');
 return {started:true,request};
}
/**
 * @description POST /answers-to-review/approve: keep the person's answer to the question and to the other wordings of its
 * group (also), and put every job that stopped on them back. @returns {Promise<object>}
 */
async function approve(sub,dir,body,parts){
 const decision=review.checkDecision(body),rowsOf=rowsFor(sub),item=await review.decide(dir,decision,rowsOf);
 // Only the jobs whose every other question settles too go back; the others say what they still wait on.
 const keys=[item.key,...item.also.map(one=>one.key)];
 const decided=await review.ready(dir,rowsOf,recordFor(sub,dir,parts),{auto:autoOn(dir),keys});
 const done=await carryOut(sub,dir,{...item,jobs:jobsOfAll(item)},parts,decided);
 logger.info({kind:item.kind,how:item.how,also:item.also.length,missed:item.missed.length,back:done.back.length,refused:done.refused.length,cards:done.answerCards.length},'answer to review approved');
 return {...await shownFor(sub,dir,parts).view(),...done,kept:item.kind!=='check',
  also:item.also.map(one=>({key:one.key,value:one.value,jobs:one.jobs.map(job=>job.postingId)})),missed:item.missed};
}
/**
 * @description Mount Answers to review on the assisted application's router. @param {import('express').Router} router
 * @param {Function} run The router's own signed-in wrapper. @param {object} parts {ctx, approve, material, postingRow, persons}
 * @returns {void}
 */
function register(router,run,parts){
 const {ctx}=parts,one=body=>{if(Object.keys(body||{}).join()!=='key'||!/^k:[a-f0-9]{32}$/.test(body.key))review.fail('invalid_request','Name one question.',400);return body.key;};
 const shown=(sub,dir)=>shownFor(sub,dir,parts).view();
 router.get('/answers-to-review-ui',createCareerToolFileHandler('career-answers-review.html'));
 router.get('/answers-to-review',run(async(_req,res,sub,dir)=>res.json(await shown(sub,dir))));
 router.post('/answers-to-review/refresh',run(async(req,res,sub,dir)=>res.json(await refresh(ctx,sub,dir,req.body||{},parts))));
 router.post('/answers-to-review/approve',run(async(req,res,sub,dir)=>res.json(await approve(sub,dir,req.body||{},parts))));
 router.post('/answers-to-review/skip',run(async(req,res,sub,dir)=>{await review.setState(dir,one(req.body),'skipped',rowsFor(sub));res.json(await shown(sub,dir));}));
 router.post('/answers-to-review/reopen',run(async(req,res,sub,dir)=>{await review.setState(dir,one(req.body),'open',rowsFor(sub));res.json(await shown(sub,dir));}));
}
module.exports={register,refresh,approve,putBack,settleBack,engineBusy,startDrafts,startMatches,startAnalysis,readForApproval,heldJobs,postingTexts};
