/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.7 (the owner, 2026-11-27: he reviews written answers himself "for now"; the sent-answers audit of 2026-11-28: an essay kept on one Replit application was sent again on the next Replit application without his review, and a salary figure he never gave, kept once, was typed on every form that asked): a written answer, and a pay answer, is sent only for a job the person gave or approved it for. writtenAnswer() tells a saved written answer apart (prose, as Answers to review tells questions apart: career-answers-kinds kindOf, never a list's choice) and payAnswer() a saved pay answer (salary, compensation, pay or rate expectations); forJob() gives the Saved answers a run for one job may carry: every other answer, and one of these only for the jobs it was approved for on Answers to review or typed for on a card (career-apply-answers keeps them as `jobs`). A written answer also goes to every job while Answer written questions without my review is on; a pay answer never does. Pure.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.15 (the quality plan of 2026-11-30, item 2): forJob() also takes the job's employer: an answer to a question about an employer itself (its scope, career-answers-meaning.js scopeOf, which Saved answers give with each answer) kept at some employers goes only to those (its employers), so one employer's talent hubs, offices or programs never answer another's. An answer kept before Career kept its employers goes where it went before. Without the employer, every answer goes as before.
 */
'use strict';
const kinds=require('./career-answers-kinds'),{employerKey}=require('./career-apply-for-me');
/** The field kinds a list is: its saved answer is one of the employer's choices, never prose. */
const LIST_KINDS=new Set(['select','radio','listbox','prompt','checkbox']);
/** A pay question: the person's figure for one job, never a default for the next. */
const PAY=/\b(salary|salaries|compensation|pay (expectation|expectations|range|requirement|requirements)|(expected|desired|base) pay|hourly rate|(rate|wage) expectations?)\b/;

/**
 * @description Whether a saved answer answers a written question (prose Career would draft), by its words and the field kind
 * its question id names. @param {{id?:string,text?:string}} item A Saved answers entry. @returns {boolean}
 */
function writtenAnswer(item){
 const text=typeof item?.text==='string'?item.text:'';
 return !LIST_KINDS.has(kinds.kindOfId(text,item?.id||''))&&kinds.kindOf(text,[])==='written';
}
/** @description Whether a saved answer answers a pay question ("What are your salary expectations?"). @param {{text?:string}} item @returns {boolean} */
const payAnswer=item=>PAY.test(kinds.norm(item?.text));
/** @description Whether a saved answer is the person's for the jobs it was given for only: a written answer or a pay answer. @param {object} item @returns {boolean} */
const perJob=item=>payAnswer(item)||writtenAnswer(item);
/**
 * @description The Saved answers a run for one job may carry: every answer but a written or pay one, which only the jobs it
 * was approved or typed for take (a written one also every job while Answer written questions without my review is on), and
 * one to a question about an employer itself, which only the employers it was kept at take.
 * @param {{answers?:object[],written?:{auto?:boolean}}} saved career-apply-answers read(). @param {number} postingId The job.
 * @param {string} [employer] The job's employer. @returns {object[]} The answers, in their order.
 */
function forJob(saved,postingId,employer){
 const auto=saved?.written?.auto===true,list=Array.isArray(saved?.answers)?saved.answers:[];
 const given=item=>Array.isArray(item.jobs)&&item.jobs.includes(postingId),here=typeof employer==='string'?employerKey(employer):null;
 const place=item=>here===null||item.scope!=='employer'||!Array.isArray(item.employers)||!item.employers.length||item.employers.includes(here);
 return list.filter(item=>(payAnswer(item)?given(item):!writtenAnswer(item)||auto||given(item))&&place(item));
}
module.exports={writtenAnswer,payAnswer,perJob,forJob};
