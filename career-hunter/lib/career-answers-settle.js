/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.79.1 (the owner, 2026-11-28, watching Answers to review list 29 questions, many his record answers: "there should be a screen for me to fill this information out ... dynamically generated when identified ... don't work around the [app]"): what the person's own Saved answers and record answer one question Answers to review lists, for one job waiting on it, before the question is shown as theirs. Saved answers first, as at approval (career-apply-packet answers: a saved answer under its own id and the ids it also answers, matched against the ids the run looks this question up by), never the answer Answers to review kept for this very question (that is the person's own decision, which refresh gives back or they reopened); then the record rules (career-apply-record-rules settle) on that job's person view (career-apply-record-person). A check that a person is human, a month card and anything the rules leave to the person are never settled. Pure; names no person.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.3 (the owner's Answers to review, 2026-11-28). A saved answer also answers a question in other words that fold to the same (sameWords: case, punctuation and accents aside, "U.S.", "US", "USA" and "United States" alike, and a few words that change nothing, a, an, the, please, currently, presently, legally, kindly), never one that differs in any other word, so "Are you authorized to work in the U.S.?" takes the answer kept for "Are you currently authorized to work in the United States?" and an Eastern-hours question never takes a Pacific one; it is said with the rule saved-answer-same-words. A choice of a list of check boxes takes its list's answer (the job's lists, career-apply-record-groups settleAll, handed in by the caller) before the record rules, with the list it stood in.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.9: an answer from the record carries the rule's own words for where it came from when the rule gives them (why: a pay answer says which range the employer lists it came from, career-apply-salary.js), at most 400 characters, for Answers to review to show.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.15 (the quality plan of 2026-11-30, item 2): a saved answer also answers a question in other words by meaning (career-answers-meaning.js match: the same words once the asking employer and its "us" are one word, or a pair the model judged the same question, each passing the code's checks), said with the rule saved-answer-same-meaning or saved-answer-judged; settle() takes the job's employer, the job and the judgements (ctx) for it. A list question takes a saved answer as the employer's own choice that says it (career-answers-meaning optionFor: the same words, a choice that starts with or holds them, a yes or a no as the list words it, the employer's own site as the list names it), not only a choice of the very same words. Still never the person's decision on this very question, and never an answer they did not give.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.17 (the quality plan of 2026-11-30, item 4, AI question analysis): after Saved answers, a job's lists and the record's rules, a question takes the direct answer Career's reading of the person's record keeps for it (ctx.reading, lib/career-answers-analysis.js reader: one of his own answers states it, checked again against his record as it is now, with the words it came from), said with the rule analysis-direct. Only a reading already kept is read: nothing here asks a model or waits on one, and an inference (a draft he approves on Answers to review) never answers here.
 * 6 | maintainer@emeraldcoastsystemsgroup.com | Career 1.81.0: fast-first-then-smart resolution integrated with lib/career-answers-bucket.js (Step 1 fast checks exact id/also, general answer bucket aliases/same-words/meaning+facet, sameWords, checkbox lists, record rules + record facts, and cached smart matches; Step 2 settleSmart() invokes semantic bucket matching and records matched aliases so the next lookup is instant on the fast path).
 */
'use strict';
const rules=require('./career-apply-record-rules'),kinds=require('./career-answers-kinds'),meaning=require('./career-answers-meaning'),bucket=require('./career-answers-bucket');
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
 const near={employer:person?.job?.company||'',...ctx};
 return fromSaved(question,saved,near)||(person?fromList(question,lists)||fromRecord(question,person)||fromReading(question,person,ctx):null);
}
/**
 * @description The direct answer Career's reading of the person's record keeps for this question (lib/career-answers-analysis.js
 * reader direct: one of his own answers states it, checked again here against his record as it is now), or null. A kept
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
 if(question.kind==='check'||question.kind==='month'||typeof ctx?.smartMatcher!=='function')return null;
 const near={employer:person?.job?.company||'',...ctx};
 const hit=await bucket.smartMatch(near.dir||'',question,near);
 return hit?{value:hit.value.slice(0,MAX_ANSWER),rule:hit.rule,source:'saved',bucketId:hit.bucketId,why:hit.why}:null;
}
module.exports={settle,settleSmart,fromSaved,fromRecord,fromList,fromReading,idsOf,sameWords,canonical};
