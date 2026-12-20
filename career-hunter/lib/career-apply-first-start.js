'use strict';
const queue=require('./career-submission-queue'),runs=require('./career-apply-runs'),batch=require('./career-apply-batch'),turn=require('./career-documents-turn');
/** Who approved a run on the job's page or the concierge's card (career-apply-runs approvedBy). */
const BY_YOU='you';
const WORDS={
 unmarked:'This approval was made before Career recorded who approved it, so it does not start from here. Review the job and approve it again, then go on.',
 ended:'You ended this approval before it started. Nothing was sent.',
 changedSince:'Answers Career gave by itself changed this application since you approved it, so it does not start from here. Review it and approve it again.',
 notYours:'Career approved this job on its own (in Fill in several, after an answer on Answers to review, or by Apply for me), so it does not start from here. Review the job and approve it yourself on its card, then go on.',
 endedApplied:'You recorded that you applied to this job, so this approval ended. Career fills in a job only once.',
 released:'You approved this job yourself on its card, so it starts when you start it, not in this queue.',
 inQueue:'This job was approved into Fill in several, so it starts there in its turn, after Career checks its documents, answers and employer limit. To start it from here instead, review it and approve it yourself.',
 oneAtATime:'Another application is on your computer now, and Career fills in one at a time. Go on with this one once that one ends.',
 applied:'You already applied to this job. Career fills in a job only once.',
 sent:'Career already sent an application for this job. It fills in a job only once.',
 newer:'This job was approved again after this approval, so this one cannot go on. Go on with the newer one, or review the job again.',
 gone:'This job is no longer in Career.',
};
const fail=(code,message,status=409)=>{throw new queue.SubmissionError(code,message,status);};
/**
 * @description Refuse a run whose job must not be filled in again: no longer in Career, applied to, sent by Career, or
 * approved again since this run. @param {string} dir @param {object} run @param {object|null} row The job's row now.
 * @param {object} log The caller's log (the run list reads the archive too). @returns {void}
 */
function onceOnly(dir,run,row,log){
 if(!row)fail('posting_unavailable',WORDS.gone,404);
 if(applied(row))fail('already_applied',WORDS.applied);
 const others=runs.listed(dir,run.postingId,log).filter(one=>one.id!==run.id);
 if(others.some(one=>one.status==='submitted'||one.status==='not_seen'&&one.pressedByCareer))fail('already_sent',WORDS.sent);
 if(others.some(one=>String(one.createdAt).localeCompare(String(run.createdAt))>0))fail('newer_approval',WORDS.newer);
}
/**
 * @description Refuse a run the person did not approve themselves on a card or the job's page, in words true for it: one
 * from before Career recorded who approved, or one Career approved on its own. @param {object} run @returns {void}
 */
function refuseUnlessYours(run){
 if(run.approvedBy!==BY_YOU)fail('needs_your_approval',run.approvedBy?WORDS.notYours:WORDS.unmarked);
}
/** How an application the person or Career recorded is kept on the job's row (application_source). */
const RECORDED=new Set(['verified-submission','worker-reported','manual-mark']);
/** @description Whether a job's row says it was applied to: its list, when it was applied, or how it was recorded. @param {object} row @returns {boolean} */
const applied=row=>batch.DONE.includes(row.status)||!!row.applied_at||RECORDED.has(row.application_source);
/** @description Whether Fill in several's queue holds this run in line now. @param {string} dir @param {string} id @returns {boolean} */
const inQueue=(dir,id)=>batch.open(batch.read(dir)).some(entry=>entry.runId===id);
/**
 * @description End the queue entry of a run the person has just made their own on a card, so the queue never starts it
 * beside them. A queue busy just now is left as it is (Go on then says the job is in the queue). @param {string} dir
 * @param {string} id @returns {Promise<void>}
 */
async function releaseFromQueue(dir,id){
 await batch.locked(dir,async()=>{
  const state=batch.read(dir),entry=batch.open(state).find(one=>one.runId===id&&!one.active);if(!entry)return;
  batch.end(entry,'skipped',WORDS.released,Date.now());batch.write(dir,state);
 });
}
/**
 * @description Whether another run of the person's is on their computer now, each read again first (at most five).
 * @param {string} dir @param {string} id This run. @param {Function} sync (id) => the run as it is now. @returns {Promise<boolean>}
 */
async function otherOnComputer(dir,id,sync){
 const live=Object.values(runs.read(dir).runs).filter(one=>one.id!==id&&batch.ON_COMPUTER.has(one.status)&&one.attempts.at(-1)?.workId).slice(0,5);
 for(const one of live)if(batch.ON_COMPUTER.has((await sync(one.id)).status))return true;
 return false;
}
/**
 * @description Before an approval's first start from Go on: whether it may start here, and the run that starts (its answers
 * settled now may approve the same packet again under a new run). A stale approval, or one whose documents do not match the
 * person's record, is ended with its words. @param {string} dir @param {object} run The run, approved and never started.
 * @param {{sync:Function,stale:Function,documents:Function,refresh:Function}} deps @param {number} [now] @returns {Promise<string>} The run id to start.
 */
async function firstStart(dir,run,deps,now=Date.now()){
 refuseUnlessYours(run);
 if(inQueue(dir,run.id))fail('starts_in_fill_in_several',WORDS.inQueue);
 if(await otherOnComputer(dir,run.id,deps.sync))fail('another_on_computer',WORDS.oneAtATime);
 const why=deps.stale(run.postingId,now);
 if(why){
  const said=`${turn.staleReason(why)} Career did not start it and ended this approval: generate its documents again, then review and approve it again.`;
  runs.update(dir,run.id,{status:'stopped',reason:said});fail('documents_stale',said);
 }
 try{await deps.documents(run.postingId);}
 catch(error){if(error instanceof queue.SubmissionError&&error.code!=='documents_unchecked')runs.update(dir,run.id,{status:'stopped',reason:error.message});throw error;}
 const next=await deps.refresh(run.id);
 // Answers Career gave by itself changed the packet the person approved (career-apply-again.js): it is no longer theirs to start here.
 if(next&&next.approvedBy!==BY_YOU)fail('needs_your_approval',WORDS.changedSince);
 return next?next.id:run.id;
}
/**
 * @description End every approval of this job that never started, once the person recorded they applied to it (the job's
 * board), so no Go on or queue fills it in again. A record that cannot be changed is logged and left; Go on still refuses it by the
 * job's row. With the package's ticket port and the person, work a lost answer left is named first, so it is not ended unseen.
 * @param {string} dir @param {number} postingId @param {{error:Function}} log @param {{tickets?:object,sub?:string}} [kernel]
 * @returns {Promise<number>} How many ended.
 */
async function endOpenApprovals(dir,postingId,log,{tickets=null,sub=null}={}){
 // Work a lost answer left on a ticket no run names is named first (career-apply-stop.js nameLostWork): the run it names is on the
 // computer, so it is not ended here and the job's page offers Stop for it. Read at call time: those modules read this one.
 if(tickets&&sub){
  try{require('./career-apply-stop').nameLostWork(dir,postingId,await require('./career-apply-lost-work').lostWork(dir,postingId,tickets,sub,log));}
  catch(error){log.error({err:error,postingId},'lost work not named before the approvals of an applied job ended');}
 }
 let ended=0;
 try{
  for(const run of Object.values(runs.read(dir).runs)){
   if(run.postingId!==postingId||run.status!=='approved'||run.attempts.some(attempt=>attempt.workId))continue;
   runs.update(dir,run.id,{status:'stopped',reason:WORDS.endedApplied});ended+=1;
  }
 }catch(error){log.error({err:error,postingId},'approvals of an applied job not ended; Go on still refuses them');}
 return ended;
}
module.exports={BY_YOU,WORDS,applied,refuseUnlessYours,onceOnly,firstStart,releaseFromQueue,endOpenApprovals};
