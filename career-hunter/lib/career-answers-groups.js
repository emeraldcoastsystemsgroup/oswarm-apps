/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.16 (the quality plan of 2026-11-30, item 3, "each question shown once, with its context": 61 different questions came to the owner across 85 job-question pairs as 120 cards, and by meaning they were about 50 questions; "How did you hear about Sardine?", "...about Form Energy?" and "...about us?" were three cards though one answer of his answers all three). The open questions of Answers to review grouped by meaning, so a question asked by several jobs in other words is one card with every job it holds under it. Two questions are one when their words mean the same by Career's own matching (career-answers-meaning.js, 1.80.15): the same normalised words once each job's own employer and its "us" are one word, or a pair Career's specialist judged the same question (answer-matches.json), with the same structural checks a match by meaning passes (alike: both name the asking employer or neither does, the same numbers, the same negations), at least three words, and the same scope (scopeOf: one answer carries as far as its scope, so a general question groups across employers, a question about the employer itself only with that one employer's, and a written or pay question, whose answer is each job's, never with another question). A check that a person is applying and a box of one block of a form's repeated section (its answer is that block's) are never grouped. The group shows its lead question (the one most jobs wait on, then the one that lists the most choices, then the first key), the other wordings with their jobs and choices (also), and every job with its own context; a job asked in other words says them (asked). An answer approved on the group goes to each wording in that wording's own choices (valueFor, career-answers-meaning optionFor), and a wording whose list has no such choice stays the person's. wanted() names the pairs of open questions worth the specialist's judgement (sharing at least half their telling words, not judged yet). Pure; names no person.
 */
'use strict';
const meaning=require('./career-answers-meaning'),written=require('./career-apply-written'),{employerKey}=require('./career-apply-for-me');
/** The most other wordings one group lists, and the most pairs of open questions one refresh names for judgement. */
const MOST_ALSO=20,MOST_PAIRS=8;
/** The fewest words a question's meaning holds before it is compared with another's (as a match by meaning needs). */
const FEWEST_WORDS=3;

/** @description The employers of a question's jobs, as their names are written. @param {object} question @returns {string[]} */
const companiesOf=question=>[...new Set((question.jobs||[]).map(job=>String(job.company||'')).filter(Boolean))];
/**
 * @description How far one question's answer carries (career-answers-meaning scopeOf): 'job' for a written or pay question,
 * 'employer' for a question about the employer itself, else 'general'. @param {object} question {kind, text, jobs}
 * @returns {'general'|'employer'|'job'}
 */
function scopeOf(question){
 if(question.kind==='written'||written.payAnswer(question))return 'job';
 return meaning.scopeOf({text:question.text,employers:companiesOf(question)});
}
/**
 * @description One question as the grouping compares it: its scope, its meaning for each of its jobs' employers (normalised),
 * its employers as Career keys them, and whether it may be grouped at all (not a check, not a box of a block of a repeated
 * section, three words of meaning at least). @param {object} question @returns {object}
 */
function describe(question){
 const companies=companiesOf(question),forms=new Set((companies.length?companies:['']).map(company=>meaning.normalised(question.text,company)));
 const scoped=(question.jobs||[]).some(job=>job.scoped===true),words=Math.min(...[...forms].map(form=>form.split(' ').filter(Boolean).length));
 return {question,scope:scopeOf(question),forms,employers:new Set(companies.map(company=>employerKey(company)).filter(Boolean)),
  groupable:question.kind!=='check'&&!scoped&&words>=FEWEST_WORDS};
}
/** @description Whether two described questions are asked by one and the same employer, each by a named one. @returns {boolean} */
const oneEmployer=(a,b)=>a.employers.size>0&&b.employers.size>0&&new Set([...a.employers,...b.employers]).size===1;
/** @description Whether the specialist judged two meanings the same question, either way round. @param {Map} judgements @returns {boolean} */
const judgedSame=(x,y,judgements)=>[meaning.pairKey(x,y),meaning.pairKey(y,x)].some(key=>judgements?.get(key)?.same===true);
/**
 * @description Whether two described questions are one question: both groupable, of the same scope and never of a job's own
 * (written or pay), one employer between them when their answer is about the employer itself, and a meaning they share or
 * one the specialist judged the same, passing the same structural checks. @param {object} a describe() @param {object} b
 * describe() @param {Map} [judgements] @returns {boolean}
 */
function together(a,b,judgements){
 if(!a.groupable||!b.groupable||a.scope!==b.scope||a.scope==='job')return false;
 if(a.scope==='employer'&&!oneEmployer(a,b))return false;
 for(const x of a.forms)for(const y of b.forms){
  if(x===y||meaning.alike(x,y)&&judgedSame(x,y,judgements))return true;
 }
 return false;
}
/** @description How one question ranks as a group's lead: the jobs waiting on it, then the choices it lists. */
const rank=question=>[(question.jobs||[]).length,(question.options||[]).length];
/**
 * @description The lead of a group: the question most jobs wait on, then the one that lists the most choices (the person
 * picks among real choices), then the first key, so the same group always leads with the same words. @returns {object}
 */
function leadOf(members){
 return members.reduce((best,one)=>{
  const [a,b]=[rank(one),rank(best)];
  return a[0]>b[0]||a[0]===b[0]&&(a[1]>b[1]||a[1]===b[1]&&one.key<best.key)?one:best;
 });
}
/**
 * @description One card of a group: the lead question with every job of every wording (each once, a job asked in other words
 * saying them), the other wordings with their jobs and choices (also), and its scope. A group of one is the question as it was.
 * @param {object[]} members The questions, in the page's order. @param {string} scope @returns {object}
 */
function cardOf(members,scope){
 if(members.length===1)return members[0];
 const lead=leadOf(members),jobs=[...(lead.jobs||[])],seen=new Set(jobs.map(job=>job.postingId));
 for(const one of members)if(one!==lead)for(const job of one.jobs||[])if(!seen.has(job.postingId)){seen.add(job.postingId);jobs.push({...job,asked:one.text});}
 const also=members.filter(one=>one!==lead).slice(0,MOST_ALSO).map(one=>({key:one.key,text:one.text,options:one.options||[],
  jobs:(one.jobs||[]).map(job=>job.postingId),companies:companiesOf(one)}));
 return {...lead,jobs,also,scope};
}
/**
 * @description The open questions of one list as the page shows them, grouped: each set of questions that are one question
 * (together, transitively) is one card where its first member stood. @param {object[]} list The page's questions, newest
 * first. @param {Map<string,{same:boolean}>} [judgements] The specialist's (career-answers-meaning judged). @returns {object[]}
 */
function grouped(list,judgements){
 const items=(Array.isArray(list)?list:[]).map(describe),parent=items.map((_,at)=>at);
 const root=at=>{while(parent[at]!==at){parent[at]=parent[parent[at]];at=parent[at];}return at;};
 for(let i=0;i<items.length;i+=1)for(let j=i+1;j<items.length;j+=1)if(root(i)!==root(j)&&together(items[i],items[j],judgements))parent[root(j)]=root(i);
 const sets=new Map();
 items.forEach((item,at)=>{const top=root(at);if(!sets.has(top))sets.set(top,[]);sets.get(top).push(item);});
 return [...sets.values()].map(members=>cardOf(members.map(item=>item.question),members[0].scope));
}
/**
 * @description The answer one wording of a group takes: the employer's own choice that says it when the wording lists choices
 * (career-answers-meaning optionFor), else the words; null when its list has no such choice. @param {string} value The
 * answer approved on the group. @param {{options?:string[]}} question The wording. @param {string} [company] Its employer.
 * @returns {string|null}
 */
function valueFor(value,question,company){
 const options=Array.isArray(question?.options)?question.options:[];
 return options.length?meaning.optionFor(value,options,company):String(value||'').trim()||null;
}
/**
 * @description The pairs of open questions worth the specialist's judgement of whether they are the same question: two that
 * could be grouped (together's every rule but the meaning) whose meanings differ but share at least half their telling words
 * (career-answers-meaning shared), not judged yet, the closest first, at most eight. @param {object[]} questions [{text,
 * kind, jobs}] @param {Map} [judgements] @returns {object[]} [{key, a, b, employer}], as the engine's answers-match takes them.
 */
function wanted(questions,judgements){
 const items=(Array.isArray(questions)?questions:[]).filter(question=>(question.jobs||[]).length).map(describe)
  .filter(item=>item.groupable&&item.scope!=='job'),out=[];
 for(let i=0;i<items.length;i+=1)for(let j=i+1;j<items.length;j+=1){
  const a=items[i],b=items[j];
  if(a.scope!==b.scope||a.scope==='employer'&&!oneEmployer(a,b)||together(a,b,judgements))continue;
  const [x,y]=[[...a.forms][0],[...b.forms][0]],near=meaning.shared(x,y);
  if(near<meaning.NEAR||!meaning.alike(x,y)||judgements?.has(meaning.pairKey(x,y))||judgements?.has(meaning.pairKey(y,x)))continue;
  out.push({near,pair:{key:meaning.pairKey(x,y),a:a.question.text,b:b.question.text,employer:companiesOf(a.question)[0]||''}});
 }
 return out.sort((p,q)=>q.near-p.near).slice(0,MOST_PAIRS).map(item=>item.pair);
}
module.exports={MOST_ALSO,scopeOf,describe,together,grouped,valueFor,wanted};
