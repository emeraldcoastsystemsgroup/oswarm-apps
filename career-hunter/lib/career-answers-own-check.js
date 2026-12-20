'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const queue=require('./career-submission-queue'),check=require('./career-answers-check'),kinds=require('./career-answers-kinds');
const FILE='check-answers.json',MOST=200,MAX_BYTES=512*1024,MAX_ANSWER=2000,MAX_QUESTION=300,MAX_JOB=400;
const KEY=/^k:[a-f0-9]{32}$/,ID=/^question:[a-f0-9]{64}$/;
/** What the page and the concierge say once an answer is kept. */
const WORDS='Kept for this job only. This job’s next approval carries it, and Career types it when the job’s form asks this check again. It is not added to your Saved answers, and no other job gets it.';
/** Why a check that changes each time its form opens is never kept. */
const EACH_TIME='This check changes each time the form opens (the characters in a picture, or a robot check), so an answer to it cannot be kept. Answer it on the employer’s form when it asks.';
const fail=(code,message,status=409)=>{throw new queue.SubmissionError(code,message,status);};
/** @description An answer's words: lines kept, other control characters and edge spaces dropped. @param {*} value @returns {string} */
const answerWords=value=>typeof value==='string'?value.replace(/\r\n?/g,'\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g,' ').trim():'';
/** @description One line of words, spaces collapsed, for the job and the check as the card shows them. */
const line=value=>typeof value==='string'?value.replace(/[\u0000-\u001f\u007f]+/g,' ').replace(/\s+/g,' ').trim():'';
/** @description Whether one kept entry is whole: its job, its question's key and exact words (a check), its ids and the person's answer. */
const whole=item=>Number.isSafeInteger(item?.postingId)&&item.postingId>0&&KEY.test(item.key||'')&&typeof item.text==='string'&&check.isCheck(item.text)
 &&Array.isArray(item.ids)&&item.ids.length>0&&item.ids.every(id=>ID.test(id))&&typeof item.value==='string'&&item.value.trim()&&item.value.length<=MAX_ANSWER;
/**
 * @description The person's kept answers to checks, each whole; none when there is no file. A link, a shared or an oversized
 * file is refused, as every file of their store is. @param {string} dir The person's own store. @returns {object[]}
 */
function read(dir){
 const file=path.join(dir,FILE);let stat;
 try{stat=fs.lstatSync(file);}catch(error){if(error.code==='ENOENT')return [];throw error;}
 if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1||stat.size>MAX_BYTES)fail('check_answers_unavailable','Your answers kept for one job’s check could not be read.',503);
 let data;try{data=JSON.parse(fs.readFileSync(file,'utf8'));}catch{fail('check_answers_unavailable','Your answers kept for one job’s check could not be read.',503);}
 return data?.version===1&&Array.isArray(data.answers)?data.answers.filter(whole).slice(-MOST):[];
}
/** @description Write the kept answers whole (a new file renamed into place), the newest MOST. @param {string} dir @param {object[]} list */
function write(dir,list){
 const file=path.join(dir,FILE),temp=file+'.'+crypto.randomUUID()+'.tmp',bytes=JSON.stringify({version:1,answers:list.slice(-MOST)})+'\n';
 try{fs.writeFileSync(temp,bytes,{mode:0o600,flag:'wx'});fs.renameSync(temp,file);}
 finally{try{fs.unlinkSync(temp);}catch(error){if(error.code!=='ENOENT')throw error;}}
}
/**
 * @description Keep the person's own answer to one check on one job's form, for its exact words: the entry for that job and
 * those words is replaced, every other entry stays. The caller holds Answers to review's lock. @param {string} dir
 * @param {{postingId:number,key:string,text:string,ids:string[],value:string}} item @param {number} [now] @returns {object} The entry kept.
 */
function keep(dir,{postingId,key,text,ids,value},now=Date.now()){
 const entry={postingId,key,text,ids:[...new Set(ids)].filter(id=>ID.test(id)).slice(0,4),value:answerWords(value).slice(0,MAX_ANSWER),at:new Date(now).toISOString()};
 if(!whole(entry))fail('check_answer_invalid','Only your own answer to a check on this job’s form is kept here.',400);
 write(dir,[...read(dir).filter(item=>!(item.postingId===postingId&&item.text===text)),entry]);
 return entry;
}
/**
 * @description The answers one job's packet carries for its checks, by the exact question ids that job's form asked: only
 * the entries kept for this posting, never another's. @param {string} dir @param {number} postingId @returns {object[]} [{id, text, value}]
 */
function forJob(dir,postingId){
 return read(dir).filter(item=>item.postingId===postingId).flatMap(item=>item.ids.map(id=>({id,text:item.text,value:item.value})));
}
/**
 * @description forJob for a packet: a file that cannot be read gives none (logged), so this and every other application
 * goes on, and nothing is typed that cannot be read back. @param {string} dir @param {number} postingId
 * @param {{error:Function}} log @returns {object[]}
 */
function forJobSafe(dir,postingId,log){
 try{return forJob(dir,postingId);}catch(error){log.error({err:error,postingId},'kept answers to checks unreadable; none is given to this packet');return [];}
}
/** @description Each kept answer by job and exact words (`postingId#words`), for Answers to review. @param {string} dir @returns {Map<string,{value:string,at:string,question:string}>} */
function keptOf(dir){return new Map(read(dir).map(item=>[item.postingId+'#'+item.text,{value:item.value,at:item.at,question:item.text}]));}
/**
 * @description Check what the person sends: one job and its name as its card shows it, the check's exact words, and their
 * own answer. @param {object} body @returns {{postingId:number,job:string,question:string,value:string}}
 */
function asked(body){
 if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(name=>!['postingId','job','answer','question'].includes(name)))
  fail('invalid_request','Send one job, its name, the check’s own words and your own answer.',400);
 if(!Number.isSafeInteger(body.postingId)||body.postingId<1)fail('invalid_posting','Select one job.',400);
 const value=answerWords(body.answer),job=line(body.job),question=kinds.clean(body.question);
 if(!value||value.length>MAX_ANSWER)fail('answer_invalid','Write an answer of at most 2,000 characters.',400);
 if(!job||job.length>MAX_JOB)fail('invalid_request','Name the job as its card shows it: the employer, a middle dot and the title.',400);
 if(!question||typeof body.question!=='string'||body.question.length>MAX_QUESTION)fail('invalid_request','Give the check’s own words exactly as the job’s form asked them.',400);
 return {postingId:body.postingId,job,question,value};
}
/**
 * @description The one check this answer is for: among the checks this job's own latest run asked (each with its exact
 * words and ids), the one whose words are exactly these. Refused when the job asked none, when these words are none of
 * them (the words it asked are named), and when the check changes each time its form opens.
 * @param {{text:string,ids:string[]}[]} checks @param {string} question @returns {{text:string,ids:string[]}}
 */
function choose(checks,question){
 if(!checks.length)fail('check_not_waiting','This job is not waiting on a check that a person is applying.',404);
 const found=checks.find(one=>one.text===question);
 if(!found)fail('check_not_asked',`This job’s form did not ask those words. It asked: ${checks.map(one=>`“${one.text}”`).join('; ')}.`,404);
 if(check.human(found.text))fail('check_changes_each_time',EACH_TIME);
 if(!found.ids.length)fail('check_not_waiting','Career cannot tell which field of this job’s form asked that check, so it cannot keep an answer to it.',404);
 return found;
}
/**
 * @description The job as its card names it: the employer, a middle dot and the title, then where it is, or the day it was
 * posted when it says no place, so two postings of one employer with one title read apart. @param {{company?:string,
 * title?:string,location?:string,postedDate?:string}} job @returns {string}
 */
function jobName(job){
 const base=`${line(job.company)||'Employer'} · ${line(job.title)||'Job'}`,where=line(job.location),posted=line(job.postedDate).slice(0,10);
 return where?`${base} · ${where}`:posted?`${base} · posted ${posted}`:base;
}
module.exports={FILE,WORDS,EACH_TIME,read,keep,forJob,forJobSafe,keptOf,asked,choose,jobName};
