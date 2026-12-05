/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.0 (the coordinator, 2026-11-28: "no job is approved unless its résumé and cover letter match the person's own record"; production 1.79.3 had written "dates for Systems/Network Administrator should read 2000 to 2001" and a résumé that listed one job twice, which the outside apply-all checker check_docs.py caught after Generate again): the check every approval runs last, before the approval is recorded, for Apply for me and the person's own press alike, ported from check_docs.py and made general (every person's own record; no name or figure of one person). It reads the documents through the text they are rendered from, the packet's application.json (generated résumé and letter, and the contact the résumé's header carries) and the letter's own date (CoverLetter.html), against the person's record as it is now (career_db.json): each role's dates as the résumé formats them (career-resume-roles plan), no role listed twice, the letter dated today in its zone (career-documents-turn staleWhy, the existing rule), every years claim the person's own figure (engine jobhunter.documents_check over years_truth, generation's own rule), and the person's name and email on it. A failure sends the job to Generate again once, with the problems named on its line; documents written again that still fail are not approved, and the job is kept as Career's documents did not match your record: <problems>, in the job's board state, for My jobs > Didn't go through. Clean documents clear what was kept.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.39 (the owner on production, 2026-12-04: Approve and start said "Career is writing them again now; approve it once they are new" on every press and nothing was written again). The kernel publishes none of a Career request's store writes when the request answers 400 or above (crates/host-process/src/host/career.rs), so what gate() kept (documentsCheck on the board state, the job in Generate again) went with the 409 it then threw. Each refusal of gate() is now marked kept (error.kept, with error.documents saying writing, mismatch or unwritten), which the apply routes answer under 400. It says writing only when Generate again took the job (documents_unwritten with Generate again's own reason otherwise); an approval pressed again while the job is still in line is answered still writing, with when it began, and queues nothing twice; documents Career wrote again on an earlier day are written again today, not held against the job, since their letter is a day old again. said() is the sentence for the person's own approval: it names the job and says what to press and when. The messages gate() throws keep their shapes for Fill in several and Apply for me (career-apply-for-me-ends.js).
 */
'use strict';
const fs=require('node:fs'),path=require('node:path'),{execFile}=require('node:child_process');
const {createChildLogger}=require('@/shared/logger');
const queue=require('./career-submission-queue'),roles=require('./career-resume-roles'),turn=require('./career-documents-turn'),board=require('./career-board-state'),regen=require('./career-regenerate');
const logger=createChildLogger({module:'career-documents-check'});
const ENGINE_DIR=path.join(__dirname,'..','engine');
/** @description The engine's Python, read when a check runs (the installation's own, else python3 on its path). */
const python=()=>process.env.JOBHUNTER_PYTHON||'python3';
const MONTHS=['january','february','march','april','may','june','july','august','september','october','november','december'];
const MAX_PROBLEMS=8;
const fail=(code,message,status=409)=>{throw new queue.SubmissionError(code,message,status);};
const text=value=>String(value??'').replace(/\s+/g,' ').trim();
/** @description A title or employer as one identity: its words in order, case folded, separators aside (role_hierarchy.anchor). */
const anchor=value=>String(value??'').replace(/[\s,\-\u2010-\u2015/|\u00b7]+/g,' ').trim().toLowerCase();

/** @description One date of a span as written: {y, m} (m null for a year alone), {present:true}, or null. @param {string} value @returns {object|null} */
function dateOf(value){
 const words=text(value).toLowerCase();if(!words)return null;
 if(/\b(present|current|currently|now|today|ongoing)\b/.test(words))return {present:true};
 const named=/\b([a-z]{3,9})\.?,?\s+(\d{4})\b/.exec(words),index=named?MONTHS.findIndex(month=>month.startsWith(named[1].slice(0,3))&&month.startsWith(named[1])):-1;
 if(named&&index>=0)return {y:+named[2],m:index+1};
 const first=/\b(\d{4})[-/.](\d{1,2})\b/.exec(words);if(first&&+first[2]>=1&&+first[2]<=12)return {y:+first[1],m:+first[2]};
 const last=/\b(\d{1,2})[-/.](\d{4})\b/.exec(words);if(last&&+last[1]>=1&&+last[1]<=12)return {y:+last[2],m:+last[1]};
 const year=/\b(19\d{2}|20\d{2})\b/.exec(words);return year?{y:+year[1],m:null}:null;
}
/** @description A span's start and end as written ("Apr 2019 to Present", "2012 – 2015", "2015"). @returns {{start:object|null,end:object|null}} */
function spanOf(value){
 const parts=text(value).split(/\s+(?:to|through|until|till)\s+|\s+-\s+|(?<=\d{4})\s*-\s*(?=\d{4}\b|[A-Za-z])|\s*[\u2010-\u2015]\s*/i).filter(Boolean);
 const start=dateOf(parts[0]);return {start,end:parts.length>1?dateOf(parts[parts.length-1]):start};
}
/** @description Whether two dates agree as far as both say (a month only where both name one). */
function same(a,b){
 if(!a||!b)return !a&&!b;
 if(a.present||b.present)return !!a.present&&!!b.present;
 return a.y===b.y&&(a.m===null||b.m===null||a.m===b.m);
}
/** @description The recorded role a résumé entry is: the same title and employer, else the one role its title and employer, then its employer alone, name. */
function roleOf(item,entries){
 const exact=entries.filter(entry=>anchor(entry.title)===anchor(item.title)&&anchor(entry.org)===anchor(item.org));
 if(exact.length===1)return {entry:exact[0],strict:true};
 const titled=roles.rolesOf(item,entries).filter(entry=>anchor(entry.title)===anchor(item.title));
 if(titled.length===1)return {entry:titled[0],strict:true};
 const any=roles.rolesOf(item,entries);
 return any.length===1?{entry:any[0],strict:false}:null;
}
/**
 * @description Each role's dates as the résumé formats them, and no role listed twice. @param {object} resume The generated
 * résumé. @param {object} careerDb The person's record. @returns {string[]} The problems.
 */
function rolesProblems(resume,careerDb){
 const entries=roles.plan(careerDb||{}),items=(Array.isArray(resume?.experience)?resume.experience:[]).filter(item=>item&&typeof item==='object'&&!Array.isArray(item));
 const problems=[],listed=new Map();
 for(const item of items){
  const found=roleOf(item,entries),key=found?.strict?found.entry.key:'as written:'+anchor(item.title)+'|'+anchor(item.org);
  listed.set(key,[...(listed.get(key)||[]),item]);
  if(!found||!found.entry.span)continue;
  const want=spanOf(found.entry.span),shown=spanOf(item.span);
  if(!same(want.start,shown.start)||!same(want.end,shown.end))problems.push(`résumé: dates for ${text(item.title)||found.entry.title} should read ${found.entry.span}`);
 }
 for(const list of listed.values())if(list.length>1)problems.push(`résumé: job listed ${list.length} times: ${text(list[0].title)}${text(list[0].org)?' at '+text(list[0].org):''}`);
 return problems;
}
/** @description The person's name and email on the résumé (its header is the contact the packet was made with). */
function contactProblems(snapshot,careerDb){
 const own=careerDb?.profile||{},shown=snapshot?.profile||{},fold=value=>text(value).toLowerCase();
 const problems=[];
 if(!fold(shown.name)||!fold(shown.email))return ['résumé: your name or email is missing'];
 if(fold(own.name)&&fold(own.name)!==fold(shown.name))problems.push('résumé: the name on it is not the name in your record');
 if(fold(own.email)&&fold(own.email)!==fold(shown.email))problems.push('résumé: the email on it is not the email in your record');
 return problems;
}
/** @description The letter dated today in its zone (the existing staleness rule), else what it is dated. */
function letterProblems({row,folder,receipt,now}){
 if(turn.staleWhy({row,folder,receipt,now,current:0})!=='letter-day')return [];
 const zone=turn.letterZone(),words=day=>{const [y,m,d]=day.split('-').map(Number);return `${MONTHS[m-1][0].toUpperCase()+MONTHS[m-1].slice(1)} ${d}, ${y}`;};
 const dated=turn.letterDay(folder)||turn.dayIn(turn.madeAt(row,receipt),zone);
 return [`cover letter: dated ${words(dated)}, today is ${words(turn.dayIn(now,zone))}`];
}
/** @description The years claims that are not the person's own figures, from the engine's years_truth (generation's rule). */
function yearsProblems(generated,careerDb){
 return new Promise((resolve,reject)=>{
  const child=execFile(python(),['-m','jobhunter.documents_check'],{env:{...process.env,PYTHONPATH:[ENGINE_DIR,process.env.PYTHONPATH].filter(Boolean).join(path.delimiter),PYTHONIOENCODING:'utf-8'},
   timeout:30000,maxBuffer:1024*1024},(error,stdout)=>{
   let answer=null;try{answer=JSON.parse(String(stdout||'').slice(String(stdout||'').indexOf('{')));}catch{answer=null;}
   if(error||answer?.ok!==true)return reject(Object.assign(Error('the years check did not answer'),{cause:error}));
   resolve(answer.years.map(item=>{
    const where=item.path.startsWith('cover')?'cover letter':'résumé',claim=text(item.from).replace(/\s+(?:of|in|with)$/i,'');
    return `${where}: years claim not your figure: “${claim}”${text(item.to)?` (your record says ${text(item.to)})`:' (your record states none for it)'}`;
   }));
  });
  child.stdin.on('error',()=>{/* the process could not start; its callback refuses */});
  child.stdin.end(JSON.stringify({generated,record:careerDb}));
 });
}
/**
 * @description Every way a job's documents do not match the person's record now. @param {{row:object,folder:string,
 * record:object,careerDb:object,receipt:object|null,now?:number}} input The job's row, its packet folder and application.json,
 * the person's record and the job's preparation receipt. @returns {Promise<string[]>} The problems; none when they match.
 * Throws a 503 refusal when the years cannot be checked, so nothing is approved unchecked.
 */
async function problemsOf({row,folder,record,careerDb,receipt,now=Date.now()}){
 const generated=record?.generated||{};
 let years;
 try{years=await yearsProblems(generated,careerDb||{});}
 catch(error){logger.error({err:error,postingId:row?.id},'years check unavailable');fail('documents_unchecked','Career could not check this job’s documents against your record just now. Try again in a moment.',503);}
 return [...rolesProblems(generated.resume,careerDb),...years,...letterProblems({row,folder,receipt,now}),...contactProblems(record?.profile_snapshot,careerDb)];
}
/** @description The problems as one line, at most eight. */
const listed=problems=>problems.slice(0,MAX_PROBLEMS).join('; ')+(problems.length>MAX_PROBLEMS?`; and ${problems.length-MAX_PROBLEMS} more`:'');
/** @description The words a job whose rewritten documents still do not match carries everywhere it is shown. */
const mismatch=problems=>`Career’s documents did not match your record: ${listed(problems)}.`;
/** @description What Generate again holds of this job now: its entry while it waits or is written, or null. */
function writing(dir,id){
 let state=null;try{state=regen.read(dir);}catch(error){logger.error({err:error,postingId:id},'Generate again unreadable for the documents check');}
 return regen.open(state).find(entry=>entry.postingId===id)||null;
}
/**
 * @description Refuse an approval after the check wrote what it found (its record on the job, the job in Generate
 * again). `kept` tells a route to answer under 400 with the refusal in the body: the kernel drops every store write of a
 * request it answers 400 or above, and these writes are the reason for the words. @param {string} code
 * @param {string} message @param {object} documents What stands: state, queued, since, problems, why.
 */
function refuse(code,message,documents){throw Object.assign(new queue.SubmissionError(code,message),{kept:true,documents});}
/** @description How long ago, in words a status line can carry. @param {number} ms @returns {string} */
function ago(ms){const minutes=Math.floor(Math.max(0,ms)/60000);return minutes<1?'less than a minute ago':minutes===1?'1 minute ago':`${minutes} minutes ago`;}
/**
 * @description The refusal as step 3 · Send says it to the person who pressed Approve and start: it names the job, says
 * Career is writing only when Generate again took the job, and says when to press again. (Fill in several and Apply for
 * me keep the refusal's own words, which their lists read.) @param {object} documents The refusal's `documents`.
 * @param {string} title The job's title as My jobs lists it. @param {number} [now] @returns {string}
 */
function said(documents,title,now=Date.now()){
 const job=text(title)||'this job',what=listed(documents.problems||[]),next='When this page says the documents are new, press Approve and start again.';
 if(documents.state==='mismatch')return `Career wrote the documents for ${job} again and they still do not match your record: ${what}. Go back to step 1 · Tailor and press Generate résumé & cover letter, or correct them in step 2 · Review documents.`;
 if(documents.state==='unwritten')return `Career’s documents for ${job} did not match your record (${what}). Career could not put the job in Generate again: ${documents.why} Go back to step 1 · Tailor and press Generate résumé & cover letter.`;
 if(documents.still)return `Career is still writing the documents for ${job} again; it began ${ago(now-Date.parse(documents.since))}. ${next}`;
 return `Career’s documents for ${job} did not match your record (${what}). Career is writing them again now. ${next}`;
}
/**
 * @description The last check before an approval is recorded. Clean documents clear what an earlier check kept. Documents
 * that fail go into Generate again, with the problems named on the job's line, and the approval is refused until they
 * are new: Career says it is writing them only when Generate again took the job, and while the job is still in line or
 * being written a later check says so and queues nothing more. Documents written again today that still fail are not
 * approved, and the job keeps the words Career's documents did not match your record: <problems> for Didn't go through.
 * A rewrite of an earlier day is not judged by: its letter carries that day's date, so the job is written again.
 * Every refusal here is thrown with `kept` (see refuse): its writes must outlive the request.
 * @param {{dir:string,row:object,folder:string,record:object,careerDb:object,now?:number,regenerate:Function}} input
 * regenerate(ids, because) puts jobs in Generate again with the reason named and answers {added, refused}.
 * @returns {Promise<void>} Throws the refusal.
 */
async function gate({dir,row,folder,record,careerDb,now=Date.now(),regenerate}){
 const id=Number(row.id),saved=board.readBoardState(dir).jobs[id]||{},receipt=saved,kept=saved.documentsCheck||null;
 const problems=await problemsOf({row,folder,record,careerDb,receipt,now});
 if(!problems.length){if(kept)board.updateBoardState(dir,id,{documentsCheck:null});return;}
 const zone=turn.letterZone(),made=turn.madeAt(row,receipt),shown=problems.slice(0,MAX_PROBLEMS),at=new Date(now).toISOString();
 const after=!!kept&&Number.isFinite(made)&&made>Date.parse(kept.at),rewritten=after&&turn.dayIn(made,zone)===turn.dayIn(now,zone);
 if(rewritten){
  board.updateBoardState(dir,id,{documentsCheck:{...kept,final:true,problems:shown,checkedAt:at}});
  logger.info({postingId:id,problems:problems.length},'documents still do not match the record; not approved');
  refuse('documents_mismatch',mismatch(problems),{state:'mismatch',queued:false,problems:shown});
 }
 const words=`Career’s documents did not match your record (${listed(problems)}).`,rewriting=`${words} Career is writing them again now; approve it once they are new.`;
 // Still in line or being written since an earlier check: say so, and queue nothing more.
 if(kept&&!kept.final&&!after&&writing(dir,id))refuse('documents_rewriting',rewriting,{state:'writing',queued:true,still:true,since:kept.at,problems:shown});
 let taken=false,why='';
 try{
  const queued=await regenerate([id],`Writing again: ${listed(problems)}.`),mine=(queued?.refused||[]).find(item=>Number(item.postingId)===id);
  taken=Number(queued?.added)>0||mine?.code==='already_queued';why=taken?'':text(mine?.why);
 }catch(error){logger.error({err:error,postingId:id},'documents that did not match were not put in Generate again');}
 board.updateBoardState(dir,id,{documentsCheck:{at,problems:shown,final:false}});
 logger.info({postingId:id,problems:problems.length,taken},taken?'documents do not match the record; written again once':'documents do not match the record; Generate again did not take the job');
 if(!taken){
  const reason=why||'Generate again is unavailable right now.';
  refuse('documents_unwritten',`${words} Career could not put this job in Generate again: ${reason}`,{state:'unwritten',queued:false,problems:shown,why:reason});
 }
 refuse('documents_rewriting',rewriting,{state:'writing',queued:true,since:at,problems:shown});
}
/** @description The jobs whose documents Career wrote again and which still do not match, as Didn't go through lists them. */
function mismatched(dir){
 return Object.entries(board.readBoardState(dir).jobs||{}).filter(([,job])=>job?.documentsCheck?.final===true)
  .map(([id,job])=>({postingId:Number(id),at:job.documentsCheck.checkedAt||job.documentsCheck.at,what:mismatch(job.documentsCheck.problems||[])}));
}
module.exports={problemsOf,gate,said,mismatched,mismatch,spanOf,rolesProblems,contactProblems};
