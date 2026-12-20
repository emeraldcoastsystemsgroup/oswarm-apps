'use strict';
const runs=require('./career-apply-runs'),firstStart=require('./career-apply-first-start'),lostWork=require('./career-apply-lost-work');
/** The states in which a run's work is on the person's computer: only the page's confirmed cancel of its ticket stops it. */
const ON_COMPUTER=new Set(['queued','running','waiting','ready']);
const PRESS='submit-after-approval';
/** What a run the Stop ended says, by what of it had started and whether it was set to press Submit. */
const ENDED={unstarted:firstStart.WORDS.ended,started:'You stopped it. Nothing was submitted.',pressed:'You stopped it.',
 pressRisk:'You stopped it. It was set to press Submit and had started on your computer, so check the employer’s site to see whether it was sent.',
 lost:'You stopped it. Career had started it on your computer in a step it could not record, so check the employer’s site to see whether it was sent.'};
const newestFirst=(a,b)=>String(b.createdAt).localeCompare(String(a.createdAt));
const started=run=>run.attempts.some(attempt=>attempt.workId);
/** @description Whether a run's work is on the computer now (its last attempt started there). @param {object} run @returns {boolean} */
const onComputer=run=>ON_COMPUTER.has(run.status)&&started(run);
/**
 * @description The runs of a job a Stop acts on: every one that holds the job, and a failed one whose approval lasts (Go on would
 * start it again). @param {object} state apply-runs.json. @param {number} postingId @param {number} now @returns {object[]}
 */
const openRuns=(state,postingId,now)=>Object.values(state.runs).filter(run=>run.postingId===postingId&&run.status!=='not_seen'&&runs.stillOpen(run,now));
/**
 * @description The words a stopped run keeps, by what of it had started: never "Nothing was submitted" for one set to press Submit
 * whose work had started, as nothing the kernel answers shows it ended before Submit. @param {object} run @returns {string}
 */
const endedWords=run=>runs.pressedSubmit(run)?ENDED.pressed:run.lostWork?ENDED.lost:started(run)?(run.submit===PRESS?ENDED.pressRisk:ENDED.started):ENDED.unstarted;
/**
 * @description The Stop of a job: end what is not on the computer, name every ticket the page must cancel (each run on the
 * computer, and each approved, paused or failed run with a bound ticket, whose start or Go on may have queued work a lost
 * answer left unrecorded (a cancel of a ticket with nothing on it does nothing), and each ticket of the job with work on
 * it that no run names, lost), hold the job for the person. @param {string} dir @param {number} postingId @param {string} askedId
 * The run the page held. @param {number} now @param {{ticketId:string}[]} [lost] career-apply-lost-work.js. @returns {object}
 */
function endJob(dir,postingId,askedId,now,lost=[]){
 const open=openRuns(runs.read(dir),postingId,now),ended=[],cancel=[...new Set(lost.filter(one=>one.live).map(one=>one.ticketId))].map(ticketId=>({runId:null,ticketId,started:true,lost:true}));
 for(const run of open){
  if(run.nativeTicketId&&(onComputer(run)||['approved','paused','failed'].includes(run.status)))cancel.push({runId:run.id,ticketId:run.nativeTicketId,started:started(run)});
  if(onComputer(run))continue;
  runs.update(dir,run.id,{status:'stopped',reason:endedWords(run),live:null},now);ended.push(run.id);
 }
 holdNewest(dir,postingId,now);
 const all=Object.values(runs.read(dir).runs).filter(run=>run.postingId===postingId).sort(newestFirst);
 const live=cancel.find(one=>one.runId&&onComputer(runs.get(dir,one.runId)))?.runId,drawn=live||all[0]?.id||askedId;
 return {ok:true,run:runs.publicRun(runs.get(dir,drawn)),asked:askedId,actedOn:[...new Set([...ended,...cancel.map(one=>one.runId).filter(Boolean)])],ended,cancel,
  followed:drawn!==askedId,sent:all.some(runs.pressedSubmit),pressRisk:all.some(run=>run.status==='stopped'&&run.reason===ENDED.pressRisk)||open.some(run=>run.submit===PRESS&&started(run)&&!runs.pressedSubmit(run)),
  lost:lost.filter(one=>one.live||one.risky).length+all.filter(run=>run.lostWork).length};
}
/**
 * @description Work the kernel holds on an approved run's bound ticket that the record does not name: a start whose answer was
 * lost (the call's deadline, or a request whose files were thrown away after the kernel queued the work). It is recorded as
 * the run's attempt, so the Stop names it on the computer and the page's read after its cancel says what the kernel says.
 * @param {string} dir @param {number} postingId @param {object} tickets The package's ticket port. @param {object} log @returns {Promise<void>}
 */
async function adoptLostWork(dir,postingId,tickets,log){
 const adopted=[];if(typeof tickets?.getTicketWork!=='function')return adopted;
 for(const run of Object.values(runs.read(dir).runs).filter(one=>one.postingId===postingId&&['approved','paused','failed'].includes(one.status)&&one.nativeTicketId)){
  const last=run.attempts.at(-1);if(!last||run.status==='approved'&&last.workId)continue;
  let rows=[];try{rows=await tickets.getTicketWork(run.nativeTicketId);}catch(error){log.error({err:error,runId:run.id},'ticket work unread for a Stop');continue;}
  const named=new Set(Object.values(runs.read(dir).runs).flatMap(one=>one.attempts.map(attempt=>attempt.workId)).filter(Boolean)),lost=(Array.isArray(rows)?rows:[]).filter(row=>ID.test(row?.id||'')&&!named.has(row.id)).at(-1);
  if(!lost)continue;
  // A paused or failed run's lost work is a Go on's next attempt: published again as Go on publishes it, then named.
  try{const n=last.workId?runs.publishNext(dir,run.id):last.n;runs.update(dir,run.id,{attemptWork:{n,workId:lost.id},status:'queued',reason:'',live:null});adopted.push({runId:run.id,ticketId:run.nativeTicketId});}
  catch(error){log.error({err:error,runId:run.id},'lost work not named for a Stop; its ticket is still cancelled');}
 }
 return adopted;
}
/**
 * @description Work on a ticket no run names that is still on the computer (career-apply-lost-work.js) is named by the job's newest
 * approval that never started and has no ticket (the start whose binding was lost was most likely its own), so the job page draws
 * it on the computer, with Stop, until the cancel ends it. @param {string} dir @param {number} postingId @param {object[]} lost
 * @returns {object[]} The lost work no run took.
 */
function nameLostWork(dir,postingId,lost){
 const live=lost.find(one=>one.live&&one.workId);if(!live)return lost;
 const run=Object.values(runs.read(dir).runs).filter(one=>one.postingId===postingId&&one.status==='approved'&&!one.nativeTicketId&&one.attempts.at(-1)&&!one.attempts.at(-1).workId).sort(newestFirst)[0];
 if(!run)return lost;
 runs.update(dir,run.id,{nativeTicketId:live.ticketId});
 runs.update(dir,run.id,{attemptWork:{n:run.attempts.at(-1).n,workId:live.workId},status:'queued',reason:'',live:null,lostWork:true});
 return lost.filter(one=>one!==live);
}
const ID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
/**
 * @description Stop the job one run of the person's belongs to (POST /apply-runs/:id/end), after the page or panel cancelled the
 * job's bound tickets in the kernel. Another person's run is not found in this person's store (404). @param {string} dir
 * @param {string} id Any run of the job, archived too. @param {object} log The caller's log. @param {object} [tickets] The
 * package's ticket port, to find work a lost answer left unrecorded (on a run's ticket, or on a ticket no run names).
 * @param {string} [sub] The person. @param {number} [now] @returns {Promise<object>}
 */
async function stopJob(dir,id,log,tickets,sub,now){
 const asked=runs.find(dir,id,log);
 await adoptLostWork(dir,asked.postingId,tickets,log);
 const lost=nameLostWork(dir,asked.postingId,sub?await lostWork.lostWork(dir,asked.postingId,tickets,sub,log):[]);
 const answer=endJob(dir,asked.postingId,asked.id,now??Date.now(),lost);
 log.info({postingId:asked.postingId,asked:asked.id,ended:answer.ended.length,cancel:answer.cancel.length},'the person stopped a job');
 return answer;
}
/** @description Mark the job's newest run as stopped by the person, unless it already is. @param {string} dir @param {number} postingId @param {number} now */
function holdNewest(dir,postingId,now){
 const newest=Object.values(runs.read(dir).runs).filter(run=>run.postingId===postingId).sort(newestFirst)[0];
 if(newest&&!newest.stoppedByYou)runs.update(dir,newest.id,{stoppedByYou:{at:new Date(now).toISOString()}},now);
}
/**
 * @description The person's Stop as the kernel shows it: the run's ticket was cancelled (the kernel's confirmed cancel is made
 * only in the person's own session, by the job page, the panel or the Tickets page). The run ends stopped with its words and the
 * job is held for the person, as POST /apply-runs/:id/end holds it; a sync, a start and a Go on that meet the cancelled ticket
 * call this, so the record catches up even when the page's /end was refused while Career was busy. @param {string} dir
 * @param {string} id The run. @param {number} [now] @returns {object} The run.
 */
function kernelStop(dir,id,now=Date.now()){
 const run=runs.get(dir,id);
 const done=['stopped','submitted','not_seen'].includes(run.status)?run:runs.update(dir,id,{status:'stopped',reason:endedWords(run),live:null},now);
 holdNewest(dir,run.postingId,now);
 return runs.get(dir,done.id);
}
/**
 * @description The person's Stop as the kernel shows it and the record does not yet (a Stop whose /end Career refused while busy
 * after the page cancelled the job's tickets): every open run of the job whose ticket the kernel shows cancelled is recorded
 * stopped and the job held (kernelStop), so nothing of Career's approves the job again over it; a cancel older than the
 * person's own newest approval of the job is not (that approval came after the Stop). @param {string} dir
 * @param {number} postingId @param {object} tickets The package's ticket port. @param {{error:Function}} log @returns {Promise<void>}
 */
async function catchUpStops(dir,postingId,tickets,log){
 if(typeof tickets?.getTicket!=='function')return;
 const state=runs.read(dir),own=Object.values(state.runs).filter(one=>one.postingId===postingId&&one.approvedBy==='you').map(one=>String(one.approvedAt||'')).sort().at(-1)||'';
 for(const run of openRuns(state,postingId,Date.now()).filter(one=>one.nativeTicketId)){
  let ticket=null;try{ticket=await tickets.getTicket(run.nativeTicketId);}catch(error){log.error({err:error,runId:run.id},'a ticket unread before an approval');continue;}
  // A cancel the person's own later approval of the job came after is not a Stop of it now (unknown time: it is).
  const at=String(ticket?.updatedAt||'');
  if(String(ticket?.status||ticket?.state||'')!=='cancelled'||at&&own&&at<=own)continue;
  // A run on the computer stays so until its sync reads its work's end (a cancel the kernel accepted may end it later): the job
  // is held now, and the run is not called stopped while its work may still run.
  if(onComputer(run))holdNewest(dir,postingId,Date.now());else kernelStop(dir,run.id);
 }
}
/**
 * @description The queue's Stop of one of its jobs (the person's Stop the queue): every run of the job nothing is on the computer
 * for ends as a Stop on its page ends it (its approval that never started with the queue's words, a paused or failed one as
 * stopped), and the job is held for the person. A run on the computer is the panel's to cancel first (the queue's Stop refuses
 * while one is). @param {string} dir @param {number} postingId @param {string} words @param {number} [now] @returns {void}
 */
function holdForQueueStop(dir,postingId,words,now=Date.now()){
 for(const run of openRuns(runs.read(dir),postingId,now)){
  if(onComputer(run))continue;
  runs.update(dir,run.id,{status:'stopped',reason:started(run)?endedWords(run):words,live:null},now);
 }
 holdNewest(dir,postingId,now);
}
/** @description A job's runs with the one that holds it now first (approved, on the computer or paused), newest of those first. @param {object[]} list @returns {object[]} */
function holdingFirst(list){
 const holds=list.filter(run=>runs.HOLDING.has(run.status)).sort(newestFirst);
 return [...holds,...list.filter(run=>!runs.HOLDING.has(run.status))];
}
module.exports={ON_COMPUTER,ENDED,openRuns,endedWords,stopJob,kernelStop,catchUpStops,adoptLostWork,holdForQueueStop,holdingFirst,nameLostWork};
