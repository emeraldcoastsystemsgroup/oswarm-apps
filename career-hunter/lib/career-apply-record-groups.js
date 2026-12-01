/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.3 (the owner's Answers to review, 2026-11-28: "U.S. non-citizen national", "U.S. permanent resident (Green Card holder)", "None of these apply to me", "None of the above" and "Not applicable (i.e., I selected "none of the above" for the prior question)" were each listed as a question of their own): the choices of one "Select all that apply" list of check boxes, read back as one question. The kernel raises a card for each check box with the box's own words (apply_compare.rs question_text names a card by its field's label and uses the field's group only when the label is empty; the add-on reads each check box as its own field), so Career sees a list's choices one by one, in the page's order. groupsOf() finds them again in one job's questions as the page asked them: neighbouring choices (a check box, or words that state rather than ask) that hold a "none" choice end where it ends, and a "Not applicable ... the prior question" choice that quotes the "none" just before it starts the next list. settleAll() answers each list as one question from the person's own record: each ordinary choice by the record rules (career-apply-record-rules settle: a yes ticks it, a no leaves it), "None of the above" yes only when the record says no to every other choice it can see, and "Not applicable ... the prior question" by the list before it, which also makes the list's own "None of these apply to me" a no. A "none" choice beside U.S. person statuses waits for the person when the U.S. citizen choice is not among those seen (the record ticks that one before it is ever raised, so it may be hidden). Pure; names no person.
 */
'use strict';
const rules=require('./career-apply-record-rules');
const {norm}=rules;

/** "None of the above", "None of these apply to me", "I am none of these": the choice that says no other choice applies. */
const NONE=/^(none( of (the above|these|those|them|the options above|the following|the options))?( apply| applies)?( to me)?|i am none of (the above|these)|none apply( to me)?|not any of (the above|these)|i do not fall into any of these( categories)?|neither of the above)$/;
/** "Not applicable (i.e., I selected "none of the above" for the prior question)": the choice the list before it settles. */
const NA_PRIOR=/^(not applicable|n a|na)\b.*\b((prior|previous|preceding|above) question|selected|answered|chose)\b/;
/** Words that ask rather than state: a question of its own, never a list's choice. */
const ASKS=/^(do|does|did|are|is|was|were|have|has|had|will|would|can|could|should|what|which|who|when|where|why|how|please|list|describe|explain|tell|share)\b/;
/** The field kinds a run reports for a choice of a list of check boxes. */
const BOX='checkbox';

/** @description Which list choice these words are: 'none', 'na-prior' or ''. @param {string} text @returns {string} */
function sentinelKind(text){const words=norm(text);return NONE.test(words)?'none':NA_PRIOR.test(words)?'na-prior':'';}
/** @description The words a "Not applicable" choice quotes ("none of the above"), folded; '' when it quotes none. @param {string} text @returns {string} */
const quoted=text=>norm((/[“"‘']([^”"’']{3,60})[”"’']/.exec(String(text||''))||[])[1]||'');
/**
 * @description Whether one of a job's questions is a list's choice: a check box when the run said its kind, else words that
 * state rather than ask (no question mark, no asking word first, at most 25 words). @param {{text:string,kind?:string}} item @returns {boolean}
 */
function isLabel(item){
 const text=String(item?.text||'').trim();if(!text)return false;
 if(item.kind)return item.kind===BOX;
 return !/\?\s*\*?$/.test(text)&&!ASKS.test(norm(text))&&norm(text).split(' ').length<=25;
}
/**
 * @description The lists of check boxes among one job's questions, as the page asked them: runs of neighbouring choices that
 * hold a "none" choice, each ending where its "none" choices end; a "Not applicable ... the prior question" choice that quotes the
 * "none" just before it starts the next list. @param {{text:string,kind?:string}[]} items In the page's order.
 * @returns {{at:number[],labels:string[]}[]}
 */
function groupsOf(items){
 const list=Array.isArray(items)?items:[],out=[];let current=null;
 const close=()=>{
  const kinds=current?current.at.map(i=>sentinelKind(list[i].text)):[];
  if(current&&kinds.some(Boolean)&&(current.at.length>=2||kinds[0]==='na-prior'))out.push({at:current.at,labels:current.at.map(i=>list[i].text)});
  current=null;
 };
 list.forEach((item,i)=>{
  if(!isLabel(item)){close();return;}
  const kind=sentinelKind(item.text),last=current&&list[current.at.at(-1)];
  if(kind==='na-prior'&&last&&sentinelKind(last.text)==='none'&&quoted(item.text)===norm(last.text))close();
  if(!current)current={at:[]};
  current.at.push(i);
  const next=list[i+1];
  if(kind&&!(next&&isLabel(next)&&sentinelKind(next.text)))close();
 });
 close();
 return out;
}
/** @description What the record says of one ordinary choice: true (tick it), false (leave it), or null; with the rule that said it. */
function choiceTruth(text,person){
 const got=rules.settle(text,[],person);if(!rules.answered(got)||typeof got.answer!=='string')return {truth:null,rule:got?.rule||''};
 const words=norm(got.answer);return {truth:words==='yes'?true:words==='no'?false:null,rule:got.rule};
}
/**
 * @description The record's answer to every list of check boxes among one job's questions, each list as one question: an
 * ordinary choice is a yes (ticked) or a no (left) as the record rules say it; "None of ..." is a yes when the record says no
 * to every other choice seen and a no when it says yes to one; "Not applicable ... the prior question" follows the list before
 * it and, when it applies, the list's own "None of ..." is a no. A choice the record cannot settle is left out, for the person.
 * @param {{text:string,kind?:string}[]} items One job's questions in the page's order. @param {object} person That job's person view.
 * @returns {Map<string,{answer:string,rule:string,group:string[],lists:string[][]}>} By the choice's folded words: the answer, the rule,
 * the list the choice stood in and every list of the job, in order (what the question bank keeps for the next approval).
 */
function settleAll(items,person){
 const groups=groupsOf(items),out=new Map(),noneOf=[];
 groups.forEach((group,g)=>{
  const kinds=group.labels.map(sentinelKind),seen=group.labels.map((text,i)=>kinds[i]?null:choiceTruth(text,person));
  const na=kinds.indexOf('na-prior');let prior=null;
  if(na>=0){
   const wanted=quoted(group.labels[na]);
   for(let k=g-1;k>=0&&prior===null;k-=1){
    const at=groups[k].labels.findIndex(text=>sentinelKind(text)==='none'&&(!wanted||norm(text)===wanted));
    if(at>=0)prior=noneOf[k]??null;
   }
  }
  const plain=seen.filter(Boolean),statuses=plain.some(one=>one.rule==='eligibility-us-status'),citizen=plain.some(one=>one.rule==='eligibility-citizen'&&one.truth===true);
  let none=null;
  if(prior===true)none=false;
  else if(plain.some(one=>one.truth===true))none=false;
  // The record ticks the U.S. citizen choice before it is ever raised: beside statuses, a list that does not show it may hide it.
  else if(plain.length&&plain.every(one=>one.truth===false)&&!(statuses&&!citizen))none=true;
  noneOf[g]=none;
  group.labels.forEach((text,i)=>{
   const value=kinds[i]==='none'?none:kinds[i]==='na-prior'?prior:seen[i].truth;
   if(value===true||value===false)out.set(norm(text),{answer:value?'Yes':'No',rule:kinds[i]?'group-'+kinds[i]:'group-'+(seen[i].rule||'choice'),group:group.labels,lists:groups.map(one=>one.labels)});
  });
 });
 return out;
}
/**
 * @description The record's answer to one list choice among a job's questions, or null when it is no list's choice or the record
 * leaves it to the person. @param {string} text The choice's words. @param {object[]} items @param {object} person @returns {object|null}
 */
const answerIn=(text,items,person)=>settleAll(items,person).get(norm(text))||null;
module.exports={NONE,NA_PRIOR,sentinelKind,isLabel,groupsOf,settleAll,answerIn};
