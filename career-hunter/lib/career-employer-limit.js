/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | The employer limit before a job goes in line or starts (the owner's Fill in several, 2026-11-29 about 03:00 UTC: his "Most applications to one employer" is 2, yet three jobs at one employer waited in line while a fourth there was applied, and two at another while a third there was sent; Answers to review had put each one back, approving every job that waited on an answered question into the queue without counting its employer, and the queue starts whatever waits). atStart(): before Fill in several starts a job Career put in line on its own, the person's applications to its employer (sent, and anything after it) and this queue's jobs already started there (submitted, on the computer, waiting for the person, at Review; an approval that ran out before it started is not one). forPutBack(): before Answers to review puts a job back, the same plus the jobs waiting there and the jobs this put-back already sent back. The job itself never counts, each job counts once, and the words are Apply for me's (career-apply-for-me overLimit: which jobs fill it). The limit is Apply for me's Most applications to one employer, whether Apply for me is on or off: 2 unless the person chose another.
 */
'use strict';
const {createChildLogger}=require('@/shared/logger');
const forMe=require('./career-apply-for-me'),answers=require('./career-apply-answers'),batch=require('./career-apply-batch');
const {openUserDb}=require('../routes/career-user-store');
const logger=createChildLogger({module:'career-employer-limit'});
/** The refusal code of a job its employer's limit holds back. */
const CODE='employer_limit';
const APPLIED=`SELECT s.posting_id AS id,p.title,c.name AS company FROM user_signals s JOIN corpus.postings_corpus p ON p.id=s.posting_id
 LEFT JOIN corpus.companies c ON c.id=p.company_id WHERE s.status IN (SELECT value FROM json_each(?)) ORDER BY s.posting_id`;

/**
 * @description The person's applications: every job of theirs sent or later (Apply for me's DONE), with its title and
 * employer, from their own store. @param {string} sub The signed-in person. @returns {object[]} [{postingId, title, company}]
 */
function applied(sub){
 const db=openUserDb(sub);if(!db)return [];
 try{return db.prepare(APPLIED).all(JSON.stringify([...forMe.DONE])).map(row=>({postingId:Number(row.id),title:row.title||'',company:row.company||''}));}
 finally{try{db.close();}catch(error){logger.error({err:error},'employer limit job database close failed');}}
}
/**
 * @description The person's Most applications to one employer, whether Apply for me is on or off; its default (2) when
 * Saved answers cannot be read. @param {string} dir The person's store. @returns {{perEmployer:number}}
 */
function settingOf(dir){
 try{return answers.read(dir).applyForMe;}
 catch(error){logger.error({err:error},'saved answers unreadable; the employer limit is its default');return forMe.read({});}
}
/**
 * @description The jobs filling each employer's limit, by employer (forMe.employerKey), each job once and `except` never:
 * the person's applications and the queue's submitted jobs (sent), its other started jobs (started in Fill in several), with
 * `waiting` its jobs waiting in line, and `back`, the jobs one put-back already sent back (put back first).
 * @param {object[]} sent The person's applications. @param {object[]} entries The queue's entries.
 * @param {{except:number,waiting?:boolean,back?:object[]}} options @returns {Map<string,object[]>} [{postingId, title, how}]
 */
function taken(sent,entries,{except,waiting=false,back=[]}){
 const out=new Map(),seen=new Set([except]);
 const add=(job,how)=>{
  const key=forMe.employerKey(job.company);if(!key||seen.has(job.postingId))return;
  seen.add(job.postingId);if(!out.has(key))out.set(key,[]);out.get(key).push({postingId:job.postingId,title:job.title,how});
 };
 for(const job of sent)add(job,'applied');
 for(const entry of entries){
  if(entry.state==='submitted')add(entry,'applied');
  else if(batch.STARTED.has(entry.state)&&!entry.expired)add(entry,'started');
  else if(waiting&&entry.state==='waiting')add(entry,'queued');
 }
 for(const job of back)add(job,'back');
 return out;
}
/**
 * @description Why Fill in several does not start this job now, or null: Career put it in line on its own (batch.careerOwn)
 * and its employer's limit is filled by the person's applications there and this queue's jobs already started there.
 * @param {object} entry The entry about to start. @param {object} state The queue.
 * @param {{applied:object[],setting:object}} reads What the limit reads (read once for an advance, and only when needed).
 * @returns {string|null} The words naming the jobs that fill the limit.
 */
function atStart(entry,state,reads){
 if(!batch.careerOwn(entry))return null;
 return forMe.overLimit(entry,taken(reads.applied,state.entries,{except:entry.postingId}),reads.setting)?.why||null;
}
/**
 * @description The limit for one put-back of Answers to review. why(job): why the job may not go back in Fill in several
 * now, or null, counting the person's applications at its employer, the queue's jobs waiting and started there, and the jobs
 * this put-back already sent back; add(job): one more job sent back. @param {object|null} state The queue.
 * @param {{applied:object[],setting:object}} reads @returns {{why:Function,add:Function}}
 */
function forPutBack(state,reads){
 const back=[],entries=state?.entries||[];
 return {why:job=>forMe.overLimit(job,taken(reads.applied,entries,{except:job.postingId,waiting:true,back}),reads.setting)?.why||null,
  add:job=>{back.push(job);}};
}
module.exports={CODE,applied,settingOf,atStart,forPutBack};
