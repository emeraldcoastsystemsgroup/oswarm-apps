/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.16 (the quality plan of 2026-11-30, item 7, "every build above is judged by these numbers, not by 'fixed'": from 2026-11-29 06:30Z to 11-30 02:45Z 3 of 67 starts went through, 2.0 questions came to the owner per job, and 8.0 hours of the Spark's Chrome went to 3 submissions, measured by hand). What the quality panel on My jobs says, read from the person's own records only, for each of the last seven days and the seven days together, the days of the zone Career dates its letters in (career-documents-turn letterZone): the attempts started (an attempt of a run with its start recorded, from apply-runs.json and its archive, career-apply-runs recent) and how many were submitted (the attempt's end is Submitted, the employer's confirmation seen); the questions sent to the person per job (each distinct question a job's attempts raised for them: its receipt's questions the record did not answer, the run's waiting words, and the questions Answers to review put it back with, career-answers-review back); the wrong answers the shape checks caught before they were typed (the kernel's hand-off words of 1.80.14's checks, "<what> is asked, not "<value>"", kept on the receipt since this version); the hours its Chrome window was held (each attempt from its start to its end, as the run's events record them, or to now while it is on the computer) per submission; and the top reasons attempts ended without a submission, in Career's words (reasonOf, read from the end's own words). A receipt counts only for its own run. Nothing is written; a record that cannot be read is named in `unread` and the rest are counted. GET /apply-quality (register) answers it. Says counts and Career's own labels only, never a question's words or an answer.
 */
'use strict';
const fs=require('node:fs'),path=require('node:path');
const {createChildLogger}=require('@/shared/logger');
const runs=require('./career-apply-runs'),kinds=require('./career-answers-kinds'),turn=require('./career-documents-turn'),review=require('./career-answers-review');
const logger=createChildLogger({module:'career-apply-quality'});
const DAYS=7,MAX_RECEIPT=4*1024*1024,MOST_REASONS=5;
/** An attempt's ends, as its run's events record them. */
const ENDS=new Set(['paused','stopped','failed','submitted','not_seen']);
/** A run in these states is still on the person's computer. */
const ON=new Set(['queued','running','waiting','ready']);
/** The kernel's words for a value its shape check kept from being typed (apply_compare_shape.rs: "a first name is asked, not "…""). */
const CAUGHT=/^(?:a|an|more than a)\b[^"]* is asked, not "/i;
/**
 * Why an attempt ended without a submission, by the words it ended with (the kernel's and Career's own), the first that says
 * it: [key, label, words]. A queue's "Skipped while it waited for you: …" or "Stepped past …" is read by the words it waited with.
 */
const REASONS=[
 ['question','Waited for your answer to a question',/asks you in Approvals|answer its questions?|needs your answer|did not wait for your answer|put back in fill in several with your answer/i],
 ['choice','The site did not take Career’s choice',/did not take my choice/i],
 ['covered','Something covered a button',/\bcover(?:s|ed)\b/i],
 ['fields','Waited for you to set fields Career handed you',/set the fields|set these yourself/i],
 ['sign-in','Needed you to sign in',/\bsign in\b|\bsign-in\b/i],
 ['code','Needed a code the site sent you',/enter the code|the code the site/i],
 ['check','A check that you are a person',/solve the check|site['’]s check|verify you are human/i],
 ['window-closed','Its Chrome window was closed',/chrome window career opened was closed/i],
 ['form','Career could not find the application form',/cannot find the application form/i],
 ['page','Career could not finish or move on a page',/could not finish this page|cannot find this page['’]s continue|does not know this page|move the application on/i],
 ['bound','Reached a limit of the approved run',/reached a bound/i],
 ['closed','The posting had closed',/no longer open|posting (?:has )?closed/i],
 ['window','You used the mouse, or its window was not in front',/used the mouse|not in front|leave its chrome window|bring its chrome window/i],
 ['off-site','The tab went to another site',/tab went to another site/i],
 ['limit','The employer limits applications',/limits how many applications|limits? the number of applications/i],
 ['you','You stopped it',/^you (?:stopped|skipped|removed)/i],
 ['not-seen','Submit pressed, the confirmation not seen',/pressed submit once|did not see the employer|confirmation was not seen/i],
 ['review','Left at Review for your Submit',/did not press submit|left open|ready: check it/i],
 ['computer','Your computer stopped or did not answer',/your computer|add-on|orbit|type like a person/i],
 ['restart','Career’s run was restarted',/kernel restarted|stopped unexpectedly/i],
 ['ended','The approval ended',/approval (?:for this application )?ended/i],
];
/** Labels for an end whose words say none of the above, by how it ended. */
const BY_END={paused:'Paused before Review',stopped:'Stopped before Review',failed:'Failed before Review',not_seen:'Submit pressed, the confirmation not seen'};

/**
 * @description Why an attempt ended without a submission, in Career's label: the first reason its end words say, read past a
 * queue's own opening ("Skipped while it waited for you:"), else by how it ended. @param {string} words The end's words.
 * @param {string} end How it ended (paused, stopped, failed, not_seen). @returns {{key:string,label:string}}
 */
function reasonOf(words,end){
 const said=String(words||'').replace(/^(?:paused: )+/i,'');
 const found=REASONS.find(([,,shape])=>shape.test(said));
 return found?{key:found[0],label:found[1]}:{key:end||'other',label:BY_END[end]||'Ended before Review'};
}
/** @description The calendar days of the last DAYS days in a zone, today first (YYYY-MM-DD). @param {number} now @param {string} zone @returns {string[]} */
function lastDays(now,zone){
 const [y,m,d]=turn.dayIn(now,zone).split('-').map(Number);
 return Array.from({length:DAYS},(_,n)=>new Date(Date.UTC(y,m-1,d-n)).toISOString().slice(0,10));
}
/** @description The person's runs, from apply-runs.json and its archive; none when they cannot be read (named in unread). */
function readRuns(dir,unread){
 try{return runs.recent(dir,runs.MAX_RUNS,logger);}
 catch(error){logger.error({err:error},'apply runs unreadable for the quality panel');unread.push('runs');return [];}
}
/** @description The questions each job last went back to Fill in several with (Answers to review's back); none when unreadable. */
function readBack(dir,unread){
 try{return review.read(dir).back||{};}
 catch(error){logger.error({err:error},'answers to review unreadable for the quality panel');unread.push('answers');return {};}
}
/** @description A run's own receipt (its runId is the run's), or null: another run's receipt of the same job, a link or a file too large is none. */
function receiptOf(dir,run){
 if(typeof run.receiptFile!=='string'||!run.receiptFile)return null;
 const file=path.resolve(dir,run.receiptFile),inside=path.relative(dir,file);
 if(!inside||inside.startsWith('..')||path.isAbsolute(inside))return null;
 let stat;try{stat=fs.lstatSync(file);}catch{return null;}
 if(!stat.isFile()||stat.isSymbolicLink()||stat.size>MAX_RECEIPT)return null;
 try{const data=JSON.parse(fs.readFileSync(file,'utf8'));return data?.runId===run.id&&Array.isArray(data.attempts)?data:null;}
 catch(error){logger.error({err:error,runId:run.id},'apply receipt unreadable for the quality panel');return null;}
}
/**
 * @description The questions one attempt sent the person, by question key: its receipt's questions the record did not answer
 * (from record:<rule>), and for the run's last attempt the questions its waiting words name and those Answers to review put
 * its job back with after this run. @returns {Set<string>}
 */
function questionsOf(run,kept,back,last){
 const keys=new Set();
 for(const item of Array.isArray(kept?.questions)?kept.questions:[])if(kinds.clean(item?.text)&&!/^record:/.test(String(item.from||'')))keys.add(kinds.key(item.text));
 if(last){
  for(const text of kinds.waiting(run.reason))keys.add(kinds.key(text));
  const went=back?.[run.postingId];if(went?.run===run.id)for(const key of went.keys||[])keys.add(key);
 }
 return keys;
}
/** @description How many values the shape checks kept from being typed in one attempt (its receipt's hand-offs). @returns {number} */
const caughtOf=kept=>(Array.isArray(kept?.handed)?kept.handed:[]).filter(item=>CAUGHT.test(String(item?.words||''))).length;
/** @description The run's status changes in time order, each with its instant. @param {object} run @returns {{at:number,kind:string}[]} */
const eventsOf=run=>(Array.isArray(run.events)?run.events:[]).map(event=>({at:Date.parse(event?.at||''),kind:event?.kind})).filter(event=>Number.isFinite(event.at)).sort((a,b)=>a.at-b.at);
/**
 * @description Each attempt of a run that started on the computer: when, which day, how long its Chrome window was held (to
 * the first end its run's events record after it, before the next attempt; to now while the run is on the computer; else to
 * the run's last change), how it ended, its end words (its receipt's, else the run's own for its last attempt), the questions
 * it sent the person and the values the shape checks caught. @returns {object[]}
 */
function attemptsOf(run,receipt,back,now){
 const started=(Array.isArray(run.attempts)?run.attempts:[]).filter(attempt=>Number.isFinite(Date.parse(attempt?.startedAt||''))).sort((a,b)=>Date.parse(a.startedAt)-Date.parse(b.startedAt));
 const events=eventsOf(run);
 return started.map((attempt,at)=>{
  const start=Date.parse(attempt.startedAt),next=at+1<started.length?Date.parse(started[at+1].startedAt):Infinity,last=at===started.length-1;
  const end=events.find(event=>event.at>=start&&event.at<=next&&ENDS.has(event.kind)),live=!end&&last&&ON.has(run.status);
  const stop=end?end.at:live?Math.min(now,Date.parse(run.expiresAt)||now):(Date.parse(run.updatedAt)||start);
  const kept=receipt?.attempts.find(item=>item?.n===attempt.n)||null;
  return {postingId:run.postingId,start,ms:Math.max(0,stop-start),end:end?end.kind:live?'on':run.status,live,submitted:end?.kind==='submitted',
   words:String(kept?.reason||(last?run.reason:'')||''),questions:questionsOf(run,kept,back,last),caught:caughtOf(kept)};
 });
}
/** @description The top reasons, most first, at most MOST_REASONS. @param {Map<string,object>} seen @returns {object[]} */
const topReasons=seen=>[...seen.values()].sort((a,b)=>b.count-a.count||a.label.localeCompare(b.label)).slice(0,MOST_REASONS);
/**
 * @description The figures of a set of attempts: attempts, submitted, jobs, questions (distinct job and question pairs),
 * caught, chromeMs and the top reasons the ended ones did not go through. @param {object[]} list @returns {object}
 */
function tally(list){
 const jobs=new Set(),pairs=new Set(),reasons=new Map();let submitted=0,chromeMs=0,caught=0;
 for(const one of list){
  jobs.add(one.postingId);chromeMs+=one.ms;caught+=one.caught;if(one.submitted)submitted+=1;
  for(const key of one.questions)pairs.add(one.postingId+'#'+key);
  if(one.submitted||one.live)continue;
  const reason=reasonOf(one.words,one.end),seen=reasons.get(reason.key)||{...reason,count:0};
  seen.count+=1;reasons.set(reason.key,seen);
 }
 return {attempts:list.length,submitted,jobs:jobs.size,questions:pairs.size,caught,chromeMs,reasons:topReasons(reasons)};
}
/**
 * @description What the quality panel says, read only: each of the last seven days (today first) and the seven days together.
 * @param {string} dir The person's own store. @param {{now?:number,zone?:string}} [options] @returns {object}
 * {zone, today, days:[{day, ...tally}], week:{from, to, ...tally}, unread}
 */
function figures(dir,{now=Date.now(),zone=turn.letterZone()}={}){
 const unread=[],all=readRuns(dir,unread),back=readBack(dir,unread),days=lastDays(now,zone),wanted=new Set(days),seen=[];
 for(const run of all){
  if(!(Array.isArray(run.attempts)?run.attempts:[]).some(attempt=>Number.isFinite(Date.parse(attempt?.startedAt||''))&&wanted.has(turn.dayIn(Date.parse(attempt.startedAt),zone))))continue;
  for(const one of attemptsOf(run,receiptOf(dir,run),back,now)){const day=turn.dayIn(one.start,zone);if(wanted.has(day))seen.push({...one,day});}
 }
 return {zone,today:days[0],days:days.map(day=>({day,...tally(seen.filter(one=>one.day===day))})),week:{from:days.at(-1),to:days[0],...tally(seen)},unread};
}
/**
 * @description Mount GET /apply-quality, the signed-in person's own read of the panel's figures, on the assisted application's
 * router. It reads only. @param {import('express').Router} router @param {Function} run The router's own signed-in wrapper.
 * @returns {void}
 */
function register(router,run){
 router.get('/apply-quality',run(async(_req,res,_sub,dir)=>res.json(figures(dir))));
}
module.exports={DAYS,REASONS,reasonOf,lastDays,attemptsOf,tally,figures,register};
