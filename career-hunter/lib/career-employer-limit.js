'use strict';
const {createChildLogger}=require('@/shared/logger');
const forMe=require('./career-apply-for-me'),answers=require('./career-apply-answers'),batch=require('./career-apply-batch'),runs=require('./career-apply-runs'),queue=require('./career-submission-queue');
const {openUserDb}=require('../routes/career-user-store');
const logger=createChildLogger({module:'career-employer-limit'});
/** The refusal code of a job its employer's limit holds back. */
const CODE='employer_limit';
const APPLIED=`SELECT s.posting_id AS id,p.title,c.name AS company,s.applied_at AS appliedAt FROM user_signals s JOIN corpus.postings_corpus p ON p.id=s.posting_id
 LEFT JOIN corpus.companies c ON c.id=p.company_id WHERE s.status IN (SELECT value FROM json_each(?)) ORDER BY s.posting_id`;
/** Runs whose application was sent or perhaps sent. */
const SENT_RUNS=new Set(['submitted','not_seen']);
/** Runs still on their way to the employer: approved and not ended, but not paused waiting for the person (a paused run sends nothing until Go on, which is itself held at its start). */
const LIVE_RUNS=new Set([...runs.HOLDING].filter(status=>status!=='paused'));

/**
 * @description The person's applications: every job of theirs sent or later (Apply for me's DONE), with its title, employer
 * and the day it was sent when the store knows it, from their own store. @param {string} sub The signed-in person.
 * @returns {object[]} [{postingId, title, company, appliedAt}]
 */
function applied(sub,dir){
 const db=openUserDb(sub),tried=dir?readOr(()=>attempts(dir),'assisted applications'):[];if(!db)return tried;
 try{return [...db.prepare(APPLIED).all(JSON.stringify([...forMe.DONE])).map(row=>({postingId:Number(row.id),title:row.title||'',company:row.company||'',appliedAt:row.appliedAt||null})),...tried];}
 finally{try{db.close();}catch(error){logger.error({err:error},'employer limit job database close failed');}}
}
/**
 * @description The person's jobs whose assisted application reached the employer's site: a run with an attempt that started
 * (its work id), whatever it ended as, from the current runs and the archive, each job once and dated by its latest start
 * (none known: it counts). @param {string} dir @returns {object[]} [{postingId, title, company, appliedAt, how:'tried'}]
 */
function attempts(dir){
 const out=new Map();
 for(const run of runs.recent(dir,runs.MAX_RUNS*2,logger)){
  const starts=(run.attempts||[]).filter(attempt=>attempt.workId).map(attempt=>Date.parse(attempt.startedAt||''));
  if(!starts.length)continue;
  const at=Math.max(...starts.map(time=>Number.isFinite(time)?time:-Infinity)),known=Number.isFinite(at)?new Date(at).toISOString():null;
  const held=out.get(run.postingId);
  if(!held||(held.appliedAt&&(!known||known>held.appliedAt)))out.set(run.postingId,{postingId:run.postingId,title:run.title||'',company:run.company||'',appliedAt:known,how:'tried'});
 }
 // Oldest first, so the words name the jobs in the order the employer saw them.
 return [...out.values()].sort((a,b)=>String(a.appliedAt||'').localeCompare(String(b.appliedAt||''))||a.postingId-b.postingId);
}
/**
 * @description The person's Apply for me setting the limit reads (Most applications to one employer, the window, the
 * overrides), whether Apply for me is on or off; its defaults (2 in 50 days, no override) when Saved answers cannot be read.
 * @param {string} dir The person's store. @returns {{perEmployer:number,windowDays:number,overrides:object}}
 */
function settingOf(dir){
 try{return answers.read(dir).applyForMe;}
 catch(error){logger.error({err:error},'saved answers unreadable; the employer limit is its default');return forMe.read({});}
}
/**
 * @description The jobs filling each employer's limit, by employer (forMe.employerKey), each job once and `except` never:
 * the person's applications sent within the window and the queue's jobs submitted within it (sent), its other started jobs
 * (started in Fill in several), with `waiting` its jobs waiting in line, `back` the jobs one put-back already sent back
 * (put back first), and `live` the person's assisted applications still running or sent within the window.
 * @param {object[]} sent The person's applications. @param {object[]} entries The queue's entries.
 * @param {{except:number,setting:object,now?:number,waiting?:boolean,back?:object[],live?:object[]}} options
 * @returns {Map<string,object[]>} [{postingId, title, how}]
 */
function taken(sent,entries,{except,setting,now=Date.now(),waiting=false,back=[],live=[]}){
 const out=new Map(),seen=new Set([except]),inWindow=at=>forMe.within({appliedAt:at},setting,now);
 const add=(job,how)=>{
  const key=forMe.employerKey(job.company);if(!key||seen.has(job.postingId))return;
  seen.add(job.postingId);if(!out.has(key))out.set(key,[]);out.get(key).push({postingId:job.postingId,title:job.title,how});
 };
 for(const job of sent)if(inWindow(job.appliedAt))add(job,job.how||'applied');
 for(const entry of entries){
  if(entry.state==='submitted'){if(inWindow(entry.endedAt))add(entry,'applied');}
  else if(batch.STARTED.has(entry.state)&&!entry.expired)add(entry,'started');
  else if(waiting&&entry.state==='waiting')add(entry,'queued');
 }
 for(const job of back)add(job,'back');
 for(const run of live)add(run,run.how);
 return out;
}
/**
 * @description Why Fill in several does not start this job now, or null: its employer's limit is filled by the person's
 * applications there in the window and this queue's jobs already started there. Every job is held to it, the person's own
 * press too. @param {object} entry The entry about to start. @param {object} state The queue.
 * @param {{applied:object[],setting:object}} reads What the limit reads (read once for an advance, and only when needed).
 * @param {number} [now] @returns {string|null} The words naming the jobs that fill the limit.
 */
function atStart(entry,state,reads,now=Date.now()){
 const filled=taken(reads.applied,state.entries,{except:entry.postingId,setting:reads.setting,now});
 return forMe.overLimit(entry,filled,reads.setting)?.why||null;
}
/**
 * @description The limit for one put-back of Answers to review. why(job): why the job may not go back in Fill in several
 * now, or null, counting the person's applications at its employer in the window, the queue's jobs waiting and started
 * there, and the jobs this put-back already sent back; add(job): one more job sent back. @param {object|null} state The queue.
 * @param {{applied:object[],setting:object}} reads @param {number} [now] @returns {{why:Function,add:Function}}
 */
function forPutBack(state,reads,now=Date.now()){
 const back=[],entries=state?.entries||[];
 return {why:job=>forMe.overLimit(job,taken(reads.applied,entries,{except:job.postingId,setting:reads.setting,now,waiting:true,back}),reads.setting)?.why||null,
  add:job=>{back.push(job);}};
}
/**
 * @description The person's assisted applications that fill a limit beside the queue: still running (approved and not
 * ended, its approval not run out, not paused), and sent or perhaps sent (with the day of their last change as the day sent). @param {string} dir @param {number} now
 * @returns {object[]} [{postingId, title, company, how}]
 */
function liveRuns(dir,now){
 return Object.values(runs.read(dir).runs).flatMap(run=>{
  if(LIVE_RUNS.has(run.status)&&Date.parse(run.expiresAt)>now)return [{...run,how:'started'}];
  return SENT_RUNS.has(run.status)?[{...run,appliedAt:run.updatedAt,how:'applied'}]:[];
 });
}
/** @description What read() gives, or none when it cannot be read (logged): the queue's own start check still holds the job. */
function readOr(read,what){
 try{return read();}catch(error){logger.error({err:error},`employer limit: ${what} unreadable; counted without it`);return [];}
}
/**
 * @description Before any approval is recorded (the person's own Approve and start, Fill in several, Apply for me, Answers
 * to review's put-back): refused with 409 employer_limit and the words naming the employer, its limit, the window and the
 * jobs that fill it, when the person's applications there in the window, the queue's jobs waiting and started there and
 * their live assisted applications fill it. The job itself never counts. @param {string} sub @param {string} dir
 * @param {{id:number,title:string,company:string}} posting The job's row. @param {number} [now] @returns {void}
 */
function atApproval(sub,dir,posting,now=Date.now()){
 if(!posting||!forMe.employerKey(posting.company||''))return;
 const setting=settingOf(dir),entries=readOr(()=>batch.read(dir)?.entries||[],'fill-in queue');
 const live=readOr(()=>liveRuns(dir,now),'assisted applications').filter(run=>run.how==='started'||forMe.within(run,setting,now));
 const filled=taken(applied(sub,dir),entries,{except:posting.id,setting,now,waiting:true,live});
 const over=forMe.overLimit({company:posting.company},filled,setting);
 if(over)throw new queue.SubmissionError(CODE,over.why,409);
}
module.exports={CODE,applied,attempts,settingOf,atStart,forPutBack,atApproval};
