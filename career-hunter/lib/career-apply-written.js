'use strict';
const kinds=require('./career-answers-kinds'),{employerKey}=require('./career-apply-for-me'),check=require('./career-answers-check');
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
 const field=kinds.kindOfId(text,item?.id||'');return !LIST_KINDS.has(field)&&kinds.kindOf(text,[],field)==='written';
}
/** @description Whether a saved answer answers a pay question ("What are your salary expectations?"). @param {{text?:string}} item @returns {boolean} */
const payAnswer=item=>PAY.test(kinds.norm(item?.text));
/** @description Whether a saved answer is per-job regardless of switches: pay or uncertain check-like wording. @param {{text?:string}} item @returns {boolean} */
const jobOwn=item=>payAnswer(item)||check.uncertain(typeof item?.text==='string'?item.text:'');
/** @description Whether a saved answer is the person's for the jobs it was given for only: a written answer or jobOwn. @param {object} item @returns {boolean} */
const perJob=item=>jobOwn(item)||writtenAnswer(item);
/** @description Whether the person explicitly widened an uncertain saved answer on Saved answers. @param {object} item @returns {boolean} */
const widened=item=>item?.widened===true&&!payAnswer(item)&&check.classOf(typeof item?.text==='string'?item.text:'')==='uncertain';
/**
 * @description The Saved answers a run for one job may carry: every answer but a written, pay, or un-widened uncertain one, which only the jobs it
 * was approved or typed for take (a written one also every job while Answer written questions without my review is on), and
 * one to a question about an employer itself, which only the employers it was kept at take.
 * @param {{answers?:object[],written?:{auto?:boolean}}} saved career-apply-answers read(). @param {number} postingId The job.
 * @param {string} [employer] The job's employer. @returns {object[]} The answers, in their order.
 */
function forJob(saved,postingId,employer){
 const auto=saved?.written?.auto===true,list=Array.isArray(saved?.answers)?saved.answers:[];
 const given=item=>Array.isArray(item.jobs)&&item.jobs.includes(postingId),here=typeof employer==='string'?employerKey(employer):null;
 const place=item=>here===null||item.scope!=='employer'||!Array.isArray(item.employers)||!item.employers.length||item.employers.includes(here);
 return list.filter(item=>(jobOwn(item)&&!widened(item)?given(item):!writtenAnswer(item)||auto||given(item))&&place(item));
}
module.exports={writtenAnswer,payAnswer,jobOwn,perJob,widened,forJob};
