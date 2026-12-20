'use strict';
const runs=require('./career-apply-runs');
/** The ticket type of a run's ticket (career-apply-routes bind). */
const TYPE='career-apply';
/** How many of the person's newest tickets are read: a lost ticket is among the newest, as its work was just started. */
const NEWEST=50;
/** The states of a ticket's work that have ended (career-apply-sync reads the same), and the outcomes that sent nothing. */
const ENDED=new Set(['completed','cancelled','failed','unknown']),UNSENT=new Set(['paused','stopped']);
/** The ended states that say nothing of whether the form was sent: a cancel accepted at any point, or an end the kernel cannot tell. */
const UNTOLD=new Set(['cancelled','unknown']);
/** What a start or bind refused for lost work says. */
const WORDS={live:'Career started this job on your computer in a step it could not record, and that form may still be filling in there, so Career does not start it again. Press Stop on the job’s page to stop it, then approve or go on again.',
 sent:'Career filled in this job on your computer in a step it could not record, and it may have been sent. Check the employer’s site; Career does not fill it in again unless you approve it again yourself on its page.'};
/** @description The words a run's ticket names its job with (its description). @param {number} postingId @returns {string} */
const describe=postingId=>`Career application for job ${postingId}`;
/**
 * @description What a completed work's accepted answer says: its run and attempt, and whether the form may have been sent (it
 * pressed or reached Submit, or the answer cannot be read). @returns {Promise<{intentId:string|null,attempt:number|null,risky:boolean}>}
 */
async function answerOf(tickets,ticketId,workId,log){
 if(typeof tickets?.getAcceptedWork!=='function')return {intentId:null,attempt:null,risky:true};
 try{
  const answer=JSON.parse((await tickets.getAcceptedWork(ticketId,workId))?.answer||'{}');
  return {intentId:typeof answer?.intentId==='string'?answer.intentId:null,attempt:Number.isSafeInteger(answer?.attempt)?answer.attempt:null,risky:!UNSENT.has(answer?.outcome)};
 }catch(error){log.error({err:error,ticketId},'a lost work’s answer unread; it may have been sent');return {intentId:null,attempt:null,risky:true};}
}
/**
 * @description One unnamed ticket's newest work as lost work ({live, risky, intentId, attempt}), or null when it has none or
 * it failed before Review. A completed one says, from its accepted answer, whose attempt it was. @returns {Promise<object|null>}
 */
async function lostOn(row,tickets,log){
 const ticketId=String(row.ticketId||row.id),at=String(row.createdAt||'');let work=[];
 try{work=await tickets.getTicketWork(ticketId);}catch(error){log.error({err:error,ticketId},'a lost ticket’s work unread');return {ticketId,workId:null,live:true,risky:true,at};}
 const newest=(Array.isArray(work)?work:[]).filter(one=>one?.id).at(-1);if(!newest)return null;
 const state=String(newest.state||''),workId=String(newest.id);
 if(!ENDED.has(state))return {ticketId,workId,live:true,risky:true,at};
 if(state==='completed')return {ticketId,workId,live:false,at,...await answerOf(tickets,ticketId,workId,log)};
 return UNTOLD.has(state)?{ticketId,workId,live:false,risky:true,at}:null;
}
/**
 * @description The person's lost work of this job: on their tickets of the job that no run of theirs names. A risky one older
 * than the person's own newest approval of the job is left out (they approved it again knowing). @param {string} dir
 * @param {number} postingId @param {object} tickets The package's ticket port. @param {string} sub The person. @param {{error:Function}} log
 * @returns {Promise<{ticketId:string,workId:string|null,live:boolean}[]>}
 */
async function lostWork(dir,postingId,tickets,sub,log){
 if(typeof tickets?.listTickets!=='function'||typeof tickets?.getTicketWork!=='function')return [];
 let rows=[];
 try{rows=await tickets.listTickets({ticketType:TYPE,ownerSub:sub,limit:NEWEST});}
 catch(error){log.error({err:error,postingId},'the person’s application tickets unread; no lost work found');return [];}
 const all=runs.listed(dir,postingId,log),named=new Set(all.map(run=>run.nativeTicketId).filter(Boolean));
 const ownSince=all.filter(run=>run.approvedBy==='you').map(run=>String(run.approvedAt||'')).sort().at(-1)||'';
 const found=[];
 for(const row of (Array.isArray(rows)?rows:[]).filter(one=>one?.description===describe(postingId)&&!named.has(String(one.ticketId||one.id)))){
  const lost=await lostOn(row,tickets,log);
  if(lost&&(lost.live||lost.intentId||(lost.risky&&(!ownSince||lost.at>ownSince))))found.push(lost);
 }
 return found;
}
/**
 * @description A run's own lost attempt: completed work whose accepted answer is this run's latest attempt, so the run can take
 * its ticket and read its end instead of starting the attempt again. @param {object[]} found lostWork() @param {object} run
 * @returns {object|null}
 */
const ownOf=(found,run)=>found.find(one=>!one.live&&one.intentId===run.id&&one.attempt===run.attempts.at(-1)?.n)||null;
/**
 * @description The refusal of a bind or start for lost work of the job (a run's own lost attempt aside), or null.
 * @returns {{code:string,words:string}|null}
 */
function refusalOf(found,run=null){
 const others=found.filter(one=>!(run&&ownOf([one],run)));
 return others.some(one=>one.live)?{code:'lost_start',words:WORDS.live}:others.some(one=>one.risky)?{code:'lost_sent',words:WORDS.sent}:null;
}
module.exports={TYPE,WORDS,describe,lostWork,ownOf,refusalOf};
