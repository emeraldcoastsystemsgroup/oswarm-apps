'use strict';
/** The most changed answer ids a run keeps. */
const MOST=20;
/**
 * @description The answer ids an approved task and the same task now differ in: added, removed, or given another value.
 * @param {object[]} before The approved task's answers. @param {object[]} after Its answers now. @returns {string[]}
 */
function changedAnswers(before,after){
 const was=new Map((before||[]).map(item=>[item.id,item.value])),now=new Map((after||[]).map(item=>[item.id,item.value]));
 return [...new Set([...was.keys(),...now.keys()])].filter(id=>was.get(id)!==now.get(id)).slice(0,MOST);
}
/**
 * @description A task apart from its answers, its documents by their ids, names, kinds and digests. The run's own id
 * (submissionId, written into each attempt's input) is the binding, not the packet. @param {object} task @returns {string}
 */
function apart(task){
 const {answers:_answers,submissionId:_run,documents=[],...rest}=task||{};
 return JSON.stringify({...rest,documents:documents.map(({id,name,type,sha256})=>({id,name,type,sha256}))});
}
/**
 * @description Whether the approval made again stays the person's (approvedBy you): the same task apart from its answers,
 * and every changed answer one whose source the person wrote or approved. Career's own are a Saved answer it kept by itself,
 * and an answer the question bank gives through one (in the same words or by meaning) or from Career's reading of the
 * record (record items marked career). @param {object} before The approved task. @param {object} after The task now.
 * @param {object[]} saved The Saved answers this job takes (career-apply-written.js forJob), with their source.
 * @param {object[]} [record] The question bank's answers for this job (career-apply-question-bank.js answersFor).
 * @returns {{theirs:boolean,changed:string[]}}
 */
function stillTheirs(before,after,saved,record=[]){
 const changed=changedAnswers(before?.answers,after?.answers);
 const automatic=new Set([...(saved||[]).filter(item=>item?.source==='automatic').flatMap(item=>[item.id,...(Array.isArray(item.also)?item.also:[])]),
  ...(record||[]).filter(item=>item?.career===true).map(item=>item.id)]);
 return {theirs:apart(before)===apart(after)&&!changed.some(id=>automatic.has(id)),changed};
}
module.exports={MOST,changedAnswers,stillTheirs};
