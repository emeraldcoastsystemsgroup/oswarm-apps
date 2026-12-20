'use strict';
const rules=require('./career-apply-record-rules'),kinds=require('./career-answers-kinds'),meaning=require('./career-answers-meaning'),bucket=require('./career-answers-bucket'),check=require('./career-answers-check');
const MAX_ANSWER=2000,MAX_WHY=400;
const fold=value=>String(value??'').trim().toLowerCase();
/** Words that change nothing in a question: an article, please, and when the question is asked. */
const FILLER=new Set(['a','an','the','please','currently','presently','legally','kindly']);
/** Folded words already worked out, so comparing every saved answer with every question stays cheap; cleared past 5,000. */
const folded=new Map();
/** @description A question's words as sameWords compares them: folded, the United States one word, filler words left out. @param {string} text @returns {string} */
function canonical(text){
 const raw=String(text??'');if(folded.has(raw))return folded.get(raw);
 if(folded.size>5000)folded.clear();
 const words=kinds.norm(raw).replace(/\b(u s a|u s|usa|united states of america|united states)\b/g,'us').split(' ').filter(word=>word&&!FILLER.has(word)).join(' ');
 folded.set(raw,words);return words;
}
/**
 * @description Whether two questions are the same question in other words: their words, once folded (canonical), are the same
 * and say at least three words. @param {string} a @param {string} b @returns {boolean}
 */
function sameWords(a,b){const x=canonical(a);return x.split(' ').length>=3&&x===canonical(b);}

/** @description Every id the run may look a question up by: those its cards named, then those its words take. @param {object} question @returns {string[]} */
const idsOf=question=>[...new Set([...(question.ids||[]),...kinds.idsFor(question.text,question.options)])];
/**
 * @description The answer Saved answers give this question at approval: one kept under an id the run looks it up by, else one
 * kept for the same question in other words (sameWords), else one that answers it by meaning (career-answers-meaning match,
 * with the code's checks). A list question takes it only as one of the choices the employer listed (optionFor).
 * @param {object} question The question as Answers to review keeps it. @param {object[]} saved Saved answers' list (career-apply-answers read).
 * @param {{employer?:string,judgements?:Map,ownKey?:boolean}} [ctx] The job's employer and the model's judgements; ownKey: the
 * person's own answer to this very question counts too (a written or pay answer, which the caller gives only for its jobs).
 * @returns {{value:string,rule:string,source:string}|null}
 */
function fromSaved(question,saved,ctx={}){
 // The person's own answer to this very question is theirs to give back (Answers to review), except one given per job, which settles its jobs.
 const own=ctx.ownKey===true,ids=new Set(idsOf(question)),list=(Array.isArray(saved)?saved:[]).filter(item=>(own||item?.key!==question.key)&&typeof item?.value==='string'&&item.value.trim());
 let rule='saved-answer',found=list.find(item=>[item.id,...(Array.isArray(item.also)?item.also:[])].some(id=>ids.has(id)));
 if(!found){found=list.find(item=>sameWords(item.text,question.text));rule='saved-answer-same-words';}
 if(found){
  const options=question.options||[],value=options.length?meaning.optionFor(found.value,options,ctx.employer):found.value.trim();
  return value?{value:value.slice(0,MAX_ANSWER),rule,source:'saved'}:null;
 }
 const buckets=Array.isArray(ctx.buckets)?ctx.buckets:ctx.dir?bucket.read(ctx.dir):null;
 if(buckets?.length){
  const hit=bucket.fastLookup(buckets,question,ctx);
  if(hit)return {value:hit.value.slice(0,MAX_ANSWER),rule:hit.rule,source:'saved',bucketId:hit.bucketId,why:hit.why,...(hit.values?{values:hit.values}:{})};
 }
 return meaning.match({...question,options:question.options||[]},list,ctx);
}
/**
 * @description The person's own Saved answer to a question that is not plain: exact id or same folded words, never automatic, never by meaning.
 * @param {object} question @param {object[]} saved @param {{employer?:string,ownKey?:boolean}} ctx @returns {object|null}
 */
function ownWords(question,saved,ctx){
 const ids=new Set(idsOf(question)),list=(Array.isArray(saved)?saved:[]).filter(item=>(ctx.ownKey===true||item?.key!==question.key)&&item?.source!=='automatic'
  &&typeof item?.value==='string'&&item.value.trim());
 const found=list.find(item=>[item.id,...(Array.isArray(item.also)?item.also:[])].some(id=>ids.has(id)))||list.find(item=>sameWords(item.text,question.text));
 const options=question.options||[],value=!found?'':options.length?meaning.optionFor(found.value,options,ctx.employer):found.value.trim();
 return value?{value:value.slice(0,MAX_ANSWER),rule:'saved-answer',source:'saved'}:null;
}
/**
 * @description The answer the person's record gives this question for one job: the rules' option as the employer wrote it,
 * or their words for a box, with the rule's own words for where it came from when it gives them (why: a pay answer names the
 * range it came from). @param {object} question @param {object} person That job's person view. @returns {{value:string,rule:string,source:string,why?:string}|null}
 */
function fromRecord(question,person){
 const result=rules.settle(question.text,question.options,person);if(!rules.answered(result))return null;
 const value=Number.isInteger(result.option)?question.options[result.option]:result.answer;
 const words=typeof value==='string'?value.trim().slice(0,MAX_ANSWER):'';
 const why=typeof result.why==='string'?result.why.trim().slice(0,MAX_WHY):'';
 return words?{value:words,rule:String(result.rule||''),source:'record',...(why?{why}:{})}:null;
}
/**
 * @description The answer a choice of a list of check boxes takes as its list does (Yes ticks it, No leaves it), from the job's
 * lists settled once (career-apply-record-groups settleAll). @param {object} question @param {Map<string,object>|null} lists
 * @returns {{value:string,rule:string,source:string,lists:string[][]}|null}
 */
function fromList(question,lists){
 const found=lists?.get(rules.norm(question.text));
 return found?{value:found.answer,rule:found.rule,source:'record',lists:found.lists||[found.group]}:null;
}
/**
 * @description What the person's Saved answers or record answer one question with for one job, or null when only they can.
 * @param {object} question The question as Answers to review keeps it. @param {object|null} person That job's person view.
 * @param {object[]} saved Saved answers' list. @param {Map<string,object>|null} [lists] That job's lists of check boxes, settled.
 * @param {{employer?:string,postingId?:number,judgements?:Map,reading?:object}} [ctx] For the match by meaning: the job's employer
 * (else the person view's), the job and the model's judgements; reading: Career's kept reading of the record (fromReading).
 * @returns {{value:string,rule:string,source:string}|null}
 */
function settle(question,person,saved,lists=null,ctx={}){
 if(question.kind==='check'||question.kind==='month')return null;
 const near={employer:person?.job?.company||'',...ctx},kind=check.classOf(question.text);
 if(kind!=='plain')return kind==='check'?null:ownWords(question,saved,near)||fromList(question,lists)||(person?fromRecord(question,person):null);
 return fromSaved(question,saved,near)||(person?fromList(question,lists)||fromRecord(question,person)||fromReading(question,person,ctx):null);
}
/**
 * @description The direct answer Career's reading of the person's record keeps for this question (lib/career-answers-analysis.js
 * reader direct: one of their own answers states it, checked again here against the person's record as it is now), or null. A kept
 * reading only: never a model call, never an inference. @param {object} question @param {object} person @param {{reading?:object}} ctx
 * @returns {{value:string,rule:string,source:string,why:string}|null}
 */
function fromReading(question,person,ctx){
 if(typeof ctx?.reading?.direct!=='function')return null;
 const found=ctx.reading.direct({text:question.text,options:question.options||[],kind:question.kind},person);
 return found?{value:String(found.value).slice(0,MAX_ANSWER),rule:found.rule,source:'record',why:String(found.why||'').slice(0,MAX_WHY)}:null;
}
/**
 * @description Fast-first-then-smart settle: runs instant Step 1 (settle()) first; if unresolved and a smartMatcher is
 * provided, runs Step 2 semantic bucket matching (bucket.smartMatch) which records the alias for future fast-path hits.
 */
async function settleSmart(question,person,saved,lists=null,ctx={}){
 const fast=settle(question,person,saved,lists,ctx);if(fast)return fast;
 if(question.kind==='check'||question.kind==='month'||check.classOf(question.text)!=='plain'||typeof ctx?.smartMatcher!=='function')return null;
 const near={employer:person?.job?.company||'',...ctx};
 const hit=await bucket.smartMatch(near.dir||'',question,near);
 return hit?{value:hit.value.slice(0,MAX_ANSWER),rule:hit.rule,source:'saved',bucketId:hit.bucketId,why:hit.why}:null;
}
/**
 * @description Why this question puts its job outside the person's criteria (career-apply-record-rules settle gives {none,
 * outside, why}), or '' when it does not. @param {object} question @param {object|null} person That job's person view. @returns {string}
 */
function outside(question,person){
 if(!person||question.kind==='check'||question.kind==='month')return '';
 const result=rules.settle(question.text,question.options,person);
 return result?.outside===true&&typeof result.why==='string'?result.why.trim().slice(0,MAX_WHY):'';
}
module.exports={outside,settle,settleSmart,fromSaved,ownWords,fromRecord,fromList,fromReading,idsOf,sameWords,canonical};
