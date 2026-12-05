/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.40 (CHANGELOG.md 275; the owner, 2026-12-04: "it opens like 10 jobs in 10 tabs. some of them are no longer there. if they are no longer there then we should archive the job or classify it as closed"): the check every approval makes before anything is written or opened. Career reads the employer's posting itself, through the kernel's egress, with the reader the job sheet already uses (lib/career-job-details.js readDescription: one GET to each of at most two admitted addresses, never retried or redirected). When every read answers that the posting is gone (HTTP 404 or 410, or the reader's own closed shape), the approval is refused in words, the job leaves Getting ready for Removed in that person's own store (the corpus is the installation's and is not written) with the note postingCheck on its board state, and no run exists, so no tab opens. The refusal is marked kept, so it is answered under 400 and those writes stay (the kernel drops the writes of a request answered 400 or above). Any other answer (403, 429, a challenge page, no answer in time) closes nothing: the approval goes on as before and its answer carries the words Career could not read the posting just now. A site that answered 429 or did not answer within WAIT_MS is not read again by this check for REST_MS, so a list of approvals costs it one wait, and a site that asks for fewer requests gets them. A list of approvals (Fill in several, Apply for me) shares one allowance of LIST_MS for these reads: once it is spent, the rest of the list is approved without a read, as a posting that could not be read is, so a long list never spends the route's own time (the kernel ends a package call at 60 seconds, and a call that ends that way keeps none of its approvals).
 */
'use strict';
const {createChildLogger}=require('@/shared/logger');
const queue=require('./career-submission-queue'),board=require('./career-board-state'),details=require('./career-job-details');
const {openUserDb}=require('../routes/career-user-store');
const logger=createChildLogger({module:'career-posting-check'});
/** The longest the check waits for one answer of the employer's site. Past it the posting was not read. */
const WAIT_MS=6000;
/** How long this check leaves alone a site that answered "too many requests" or did not answer in time. */
const REST_MS=60*1000;
/** The longest one list of approvals spends on these reads altogether. One more read may begin before it is spent, so a list waits at most LIST_MS and two answers. */
const LIST_MS=20000;
/** The most sites remembered as resting; older ones are forgotten first. */
const MAX_RESTING=200;
/** What a list says of a job the check closed. Apply for me reads its start as final (lib/career-apply-for-me-ends.js). */
const CLOSED='The employer’s posting is no longer open. Career moved this job to Removed and opened nothing.';
/** What the screen says when the read could not tell whether the posting is open. */
const UNREAD='Career could not read the employer’s posting just now, so it did not check that the job is still open.';
/** The job states the check moves to Removed: nothing was sent for them. An applied job is never moved. */
const UNSENT=['new','promoted','generated','deferred'];
/** Site (host) to the time until which this check does not read it. */
const resting=new Map();

/** @description Leave a site alone for REST_MS. @param {string} host @param {number} now @returns {void} */
function rest(host,now){
 for(const [name,until] of resting)if(until<=now)resting.delete(name);
 while(resting.size>=MAX_RESTING)resting.delete(resting.keys().next().value);
 resting.set(host,now+REST_MS);
}
/**
 * @description The kernel's egress, bounded for this check: one answer is waited for at most `waitMs`, and a site that is
 * resting is not asked. A refused call throws, which the reader records as a read that told nothing.
 * @param {{http:{fetch:Function}}} ctx The package context. @param {number} [waitMs] @returns {{http:{fetch:Function}}}
 */
function bounded(ctx,waitMs=WAIT_MS){
 return {http:{fetch:async(url,init)=>{
  const host=new URL(url).host;
  if((resting.get(host)||0)>Date.now())throw Error('This site is resting.');
  let timer,late=false;
  try{
   const response=await Promise.race([ctx.http.fetch(url,init),new Promise((_,reject)=>{timer=setTimeout(()=>{late=true;reject(Error('The site did not answer in time.'));},waitMs);})]);
   if(response.status===429)rest(host,Date.now());
   return response;
  }catch(error){if(late)rest(host,Date.now());throw error;}
  finally{clearTimeout(timer);}
 }}};
}
/**
 * @description Whether the employer's site still serves a posting, by Career's own read: 'open' (a read gave its
 * description), 'closed' (every read answered that it is gone), 'unread' (a read was made and could not tell) or 'none'
 * (Career has no reader for this posting's site). @param {{http:{fetch:Function}}} ctx
 * @param {{id:number,url?:string,atsJobId?:string,atsType?:string,atsToken?:string}} row The job's row (postingRow).
 * @param {{waitMs?:number}} [options] @returns {Promise<{verdict:string,reads:number,reasons:string[]}>}
 */
async function read(ctx,row,{waitMs}={}){
 const found=await details.readDescription(bounded(ctx,waitMs),{id:row.id,url:row.url,ats_job_id:row.atsJobId},{ats_type:row.atsType,ats_token:row.atsToken});
 const reasons=found.reasons||[];
 if(found.description)return {verdict:'open',reads:found.reads,reasons};
 if(!found.reads)return {verdict:'none',reads:0,reasons};
 return {verdict:reasons.length&&reasons.every(reason=>reason==='closed')?'closed':'unread',reads:found.reads,reasons};
}
/**
 * @description Move a job out of Getting ready for a posting the employer's site no longer serves: Removed in the person's
 * own store, with the note that says why. A job already applied to keeps its state. The corpus is never written.
 * @param {string} sub The person. @param {string} dir Their store. @param {number} id The job. @param {number} now
 * @returns {boolean} Whether the job's state changed.
 */
function close(sub,dir,id,now){
 const db=openUserDb(sub,false);if(!db)throw Error('The person’s Career store is unavailable.');
 let moved=0;
 try{moved=db.prepare(`UPDATE user_signals SET status='dismissed' WHERE posting_id=? AND COALESCE(status,'new') IN (${UNSENT.map(()=>'?').join(',')})`).run(id,...UNSENT).changes;}
 finally{db.close();}
 board.updateBoardState(dir,id,{postingCheck:{state:'closed',at:new Date(now).toISOString()}});
 return moved>0;
}
/**
 * @description The time one list of approvals may spend on these reads, shared by its jobs (gate's `allowance`).
 * @param {number} [totalMs] @returns {{left:()=>number,spend:(ms:number)=>void}}
 */
function allowance(totalMs=LIST_MS){let spent=0;return {left:()=>totalMs-spent,spend:ms=>{spent+=Math.max(0,Number(ms)||0);}};}
/**
 * @description The check before an approval. Throws the refusal (posting_closed, kept) when the employer's site answers
 * that the posting is gone, after moving the job to Removed. Otherwise changes nothing but an older closed note that a
 * successful read now contradicts, and says what it read. @param {{http:{fetch:Function}}} ctx
 * @param {{sub:string,dir:string,row:object,now?:number,waitMs?:number,allowance?:{left:Function,spend:Function}}} input
 * The person, their store, the job's row and, for a list of approvals, the list's allowance.
 * @returns {Promise<{read:string,said?:string}>} read: 'open', 'unread' (with the words for the screen) or 'none'.
 */
async function gate(ctx,{sub,dir,row,now=Date.now(),waitMs,allowance:list}){
 const id=Number(row.id),started=Date.now();
 if(list&&list.left()<=0){logger.info({postingId:id,verdict:'unread',reads:0,skipped:'allowance'},'career posting not read: the list spent its time for these reads');return {read:'unread',said:UNREAD};}
 const found=await read(ctx,row,{waitMs});
 list?.spend(Date.now()-started);
 logger.info({postingId:id,verdict:found.verdict,reads:found.reads,reasons:found.reasons,durationMs:Date.now()-started},'career posting checked before an approval');
 if(found.verdict==='closed'){
  close(sub,dir,id,now);
  const error=new queue.SubmissionError('posting_closed',CLOSED,409);error.kept=true;throw error;
 }
 if(found.verdict==='open'&&board.readBoardState(dir).jobs[id]?.postingCheck)board.updateBoardState(dir,id,{postingCheck:null});
 return found.verdict==='unread'?{read:'unread',said:UNREAD}:{read:found.verdict};
}
/** @description The refusal as the person's own approval says it, naming the job. @param {string} title @returns {string} */
const said=title=>`The employer’s posting for ${String(title||'').trim()||'this job'} is no longer open. Career moved the job to Removed and opened nothing.`;
module.exports={gate,read,close,said,allowance,CLOSED,UNREAD,WAIT_MS,REST_MS,LIST_MS,resting};
