'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const answerIds=require('./career-apply-answers'),applySync=require('./career-apply-sync'),rules=require('./career-apply-record-rules'),meaning=require('./career-answers-meaning');
const groups=require('./career-apply-record-groups'),settleOf=require('./career-answers-settle'),{employerKey}=require('./career-apply-for-me');
const analysis=require('./career-answers-analysis'),bucket=require('./career-answers-bucket'),check=require('./career-answers-check');
/** The most employers a choice keeps lists for, lists a job holds and choices a list holds. */
const MAX_EMPLOYERS=5,MAX_LISTS=2,MAX_CHOICES=20,MAX_CHOICE=300;
const FILE='apply-questions.json',MOST=500,MAX_BYTES=768*1024,MAX_OPTIONS=100,MAX_TEXT=500,MAX_JOBS=20;
/** The field types a card's question can have (the kernel's FieldKind words), the lists first. */
const KINDS=['select','radio','listbox','prompt','checkbox','text','textarea','date'];
const ID=/^question:[a-f0-9]{64}$/,CARD=/^apply-[a-f0-9]{32}$/;
const ASKS=/asks you in Approvals:\s*([\s\S]*?)\.\s*Career types your answer in for you\.?\s*$/;
const clean=(value,limit=MAX_TEXT)=>typeof value==='string'?value.replace(/[\u0000-\u001f\u007f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,limit):'';

/** @description The person's question bank. @param {string} dir Their store. @returns {{version:number,questions:object[]}} */
function read(dir){
 const file=path.join(dir,FILE);let stat;
 try{stat=fs.lstatSync(file);}catch(error){if(error.code==='ENOENT')return {version:1,questions:[]};throw error;}
 if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1||stat.size>MAX_BYTES)throw Object.assign(Error('The questions Career kept are unavailable.'),{code:'questions_unavailable'});
 const data=JSON.parse(fs.readFileSync(file,'utf8'));
 return {version:1,questions:(Array.isArray(data?.questions)?data.questions:[]).filter(item=>ID.test(item?.id||'')&&clean(item.text)).slice(-MOST)
  .map(item=>({...item,jobs:Array.isArray(item.jobs)?item.jobs:[],options:Array.isArray(item.options)?item.options:[],lists:listsOf(item.lists)}))};
}
/** @description The bank's bytes within MAX_BYTES: the oldest questions' lists go first, then the oldest questions. */
function bounded(questions){
 const kept=questions.slice(-MOST).map(item=>({...item})),size=item=>Buffer.byteLength(JSON.stringify(item))+1,sizes=kept.map(size);
 let total=sizes.reduce((sum,one)=>sum+one,64);
 for(let at=0;total>MAX_BYTES&&at<kept.length;at+=1){
  if(!Object.keys(kept[at].lists||{}).length)continue;
  kept[at].lists={};const now=size(kept[at]);total+=now-sizes[at];sizes[at]=now;
 }
 let first=0;while(total>MAX_BYTES&&first<kept.length){total-=sizes[first];first+=1;}
 return JSON.stringify({version:1,questions:kept.slice(first)})+'\n';
}
function write(dir,state){
 const file=path.join(dir,FILE),temp=file+'.'+crypto.randomUUID()+'.tmp',bytes=bounded(state.questions);
 try{fs.writeFileSync(temp,bytes,{mode:0o600,flag:'wx'});fs.renameSync(temp,file);}
 finally{try{fs.unlinkSync(temp);}catch(error){if(error.code!=='ENOENT')throw error;}}
}
/** @description The lists of check boxes a choice is kept with, by employer: each a list of lists of choices' words, bounded. @param {*} value @returns {object} */
function listsOf(value){
 if(!value||typeof value!=='object'||Array.isArray(value))return {};
 return Object.fromEntries(Object.entries(value).filter(([key])=>clean(key,120)).slice(0,MAX_EMPLOYERS).map(([key,lists])=>[key,(Array.isArray(lists)?lists:[])
  .filter(Array.isArray).slice(-MAX_LISTS).map(list=>list.map(text=>clean(text,MAX_CHOICE)).filter(Boolean).slice(0,MAX_CHOICES)).filter(list=>list.length)]).filter(([,lists])=>lists.length));
}
/** @description The list a choice stands in and the one before it (a "Not applicable ... the prior question" choice reads that one); none when no list holds it. */
function listAround(lists,text){
 const at=(Array.isArray(lists)?lists:[]).findIndex(list=>Array.isArray(list)&&list.some(words=>clean(words,MAX_CHOICE)===clean(text,MAX_CHOICE)));
 return at<0?[]:lists.slice(Math.max(0,at-1),at+1);
}
/**
 * @description The lists of check boxes among one run's questions, in the order it waited on them (each with the kind its id
 * names): what groupsOf finds, as the words of each list. @param {object[]} items [{text, type}] @returns {string[][]}
 */
const listsIn=items=>groups.groupsOf((Array.isArray(items)?items:[]).map(item=>({text:clean(item?.text),kind:clean(item?.type,20)}))).map(group=>group.labels);
/** @description The kind whose question id this is for these words, or ''. @param {string} text @param {string} id @returns {string} */
const kindOf=(text,id)=>KINDS.find(kind=>answerIds.questionId(text,kind)===id)||'';
/**
 * @description Keep questions the person's runs met: each by its id, its options the longest list seen, and the jobs it
 * stopped. A choice of a list of check boxes also keeps, for the employer the job is at, the lists its job's choices stood in:
 * an item's own `lists` (Answers to review gives them), else the lists found in the order the items came (a run's waiting
 * questions). @param {string} dir @param {object[]} items [{id, text, type?, options?, lists?}] @param {number} [postingId]
 * @param {string} [employer] The job's employer. @returns {number} How many were added or changed.
 */
function remember(dir,items,postingId,employer){
 const state=read(dir),now=new Date().toISOString(),list=Array.isArray(items)?items:[],key=employerKey(employer||''),seenLists=listsIn(list);let changed=0;
 for(const item of list){
  const id=String(item?.id||''),text=clean(item?.text);if(!ID.test(id)||!text)continue;
  // An id its own words give for no field kind is a box of one block of a repeated section (the kernel scopes its id to
  // the block, "Company name" of the second Employment block): its block's place in the record answers it each time, and
  // nothing kept here by its words, which every block shares, may.
  if(!KINDS.some(kind=>answerIds.questionId(text,kind)===id))continue;
  const options=(Array.isArray(item.options)?item.options:[]).map(option=>clean(option,300)).filter(Boolean).slice(0,MAX_OPTIONS),type=clean(item.type,20)||kindOf(text,id);
  const found=state.questions.find(entry=>entry.id===id),jobs=Number.isSafeInteger(postingId)?[postingId]:[];
  const own=key?listsOf({[key]:listAround(Array.isArray(item.lists)?item.lists:seenLists,text)})[key]||[]:[];
  if(found){
   const more=options.length>found.options.length,job=jobs.some(one=>!found.jobs.includes(one)),lists=own.length&&JSON.stringify(found.lists[key]||[])!==JSON.stringify(own);
   if(!more&&!job&&!lists&&(found.type||!type))continue;
   Object.assign(found,{options:more?options:found.options,type:found.type||type,jobs:[...new Set([...found.jobs,...jobs])].slice(-MAX_JOBS),lastSeen:now,
    lists:lists?listsOf({...found.lists,[key]:own}):found.lists});
  }else state.questions.push({id,text,type,options,jobs,firstSeen:now,lastSeen:now,lists:own.length?{[key]:own}:{}});
  changed+=1;
 }
 if(changed)write(dir,state);
 return changed;
}
/**
 * @description The questions the job on the computer waits on, from the kernel's work record as Career keeps it (run.live:
 * the waiting words, which give the questions' exact words joined by " / ", and the open card ids). A question's id is the
 * one whose card id (the kernel's derivation from this run and that id) is open, so words that only look like a question
 * never enter. @param {object} run Career's run record. @returns {object[]} [{id, text, type}]
 */
function waiting(run){
 const live=run?.live||{},cards=new Set((Array.isArray(live.cards)?live.cards:[]).filter(id=>CARD.test(id)));
 const asked=ASKS.exec(String(live.reason?.text||''));if(!asked||!cards.size||!run?.id)return [];
 const parts=asked[1].split(' / '),found=[];
 for(let from=0;from<parts.length;from+=1)for(let to=from;to<parts.length;to+=1){
  const text=clean(parts.slice(from,to+1).join(' / '));if(!text)continue;
  for(const kind of KINDS){
   const id=answerIds.questionId(text,kind);
   if(cards.has(applySync.cardId(run.id,id))&&!found.some(item=>item.id===id))found.push({id,text,type:kind});
  }
 }
 return found;
}
/**
 * @description A question that is not plain (it may hide a check): the person's own Saved answer to the same words, as this job
 * may carry it (the person view's saved list is forJob's), else nothing. Never one Career kept by itself, never one by meaning,
 * bucket or rule, so an answer the person gave one job's form is never carried to a form that asked something else.
 * @param {{text:string,options:string[]}} question @param {object} person The job's person view. @returns {{value:string,rule:string}|null}
 */
function ownOnly(question,person){
 const saved=(person.saved||[]).find(item=>item.value&&!item.automatic&&settleOf.sameWords(item.text,question.text));
 const value=!saved?'':question.options.length?meaning.optionFor(saved.value,question.options,person.job?.company||''):saved.value;
 return value?{value,rule:'saved-answer-same-words'}:null;
}
/**
 * @description A plain question's answer from Saved answers or the general answer bucket: one kept in words that fold to the
 * same (sameWords), else the general answer bucket, else one in other words by meaning, with the code's checks. career: Career kept it.
 * @returns {{value:string,rule:string,career?:boolean}|null}
 */
function savedOf(question,person,judgements,buckets){
 const employer=person.job?.company||'',saved=(person.saved||[]).find(item=>item.value&&settleOf.sameWords(item.text,question.text));
 if(saved){const value=question.options.length?meaning.optionFor(saved.value,question.options,employer):saved.value;if(value)return {value,rule:'saved-answer-same-words',...(saved.automatic?{career:true}:{})};}
 if(buckets?.length){const hit=bucket.fastLookup(buckets,{text:question.text,options:question.options,ids:[question.id]},{employer});if(hit)return {value:hit.value,rule:hit.rule};}
 const near=meaning.match({text:question.text,options:question.options},person.saved||[],{employer,judgements});
 return near?{value:near.value,rule:near.rule,...(near.automatic?{career:true}:{})}:null;
}
/**
 * @description The answer one kept question takes for this approval: a saved answer in other words that fold to the same (career-
 * answers-settle sameWords), a list's answer when the question is a choice of a list kept for this employer, else the record
 * rules', else Career's kept direct reading of the record (reading, career-answers-analysis.js) unless the rules leave the
 * question to the person. A "none" choice with no list kept here is never answered alone. career: the answer is Career's own, not
 * the person's (a Saved answer Career kept by itself, reached in the same or other words, or Career's reading of the record).
 * @returns {{value:string,rule:string,career?:boolean}|null}
 */
function answerOf(question,person,judgements=new Map(),reading=null,buckets=[]){
 const kind=check.classOf(question.text);if(kind==='check')return null;
 // A question that may hide a check takes the person's own answer to its words, else only its list's answer (a list's "none"
 // choice, which the list's other choices settle, each by the record's plain-only rules); never bucket, meaning, rules or a reading.
 const own=kind==='plain'?savedOf(question,person,judgements,buckets):ownOnly(question,person);if(own)return own;
 const lists=question.lists?.[employerKey(person.job?.company||'')];
 if(lists?.length){
  const items=lists.flatMap((words,i)=>[...(i?[{text:'?',kind:'text'}]:[]),...words.map(text=>({text,kind:'checkbox'}))]),found=groups.answerIn(question.text,items,person);
  if(found)return {value:found.answer,rule:found.rule};
 }
 if(kind!=='plain'||groups.sentinelKind(question.text))return null;
 const result=rules.settle(question.text,question.options,person);
 if(rules.answered(result))return {value:Number.isInteger(result.option)?question.options[result.option]:result.answer,rule:result.rule};
 // Career's kept reading of the record: a direct answer only, never one the rules leave to the person.
 const read=result?.none||!reading?null:reading.direct({text:question.text,options:question.options},person);
 return read?{value:read.value,rule:read.rule,career:true}:null;
}
/**
 * @description What the record answers of the questions Career kept, for one job's approval: for each question Saved
 * answers do not answer, the answer it takes as the run takes it (an option's exact words, or the words for a box). The
 * questions that stopped this very job come first, so the packet's room for answers holds them. An option answer needs the
 * options its card listed. @param {string} dir @param {object} person The person view (its postingId is the job).
 * @param {Set<string>} answeredIds The question ids Saved answers already answer. @returns {object[]} [{id, text, value, rule, career?}]
 */
function answersFor(dir,person,answeredIds){
 const all=read(dir).questions,job=person?.postingId,mine=all.filter(question=>Number.isSafeInteger(job)&&question.jobs.includes(job)),out=[],judgements=meaning.judged(dir);
 const reading=analysis.reader(dir),buckets=bucket.read(dir);
 for(const question of [...mine,...all.filter(question=>!mine.includes(question))]){
  if(answeredIds.has(question.id))continue;
  const found=answerOf(question,person,judgements,reading,buckets);if(!found||!clean(found.value,2000))continue;
  out.push({id:question.id,text:question.text,value:String(found.value).trim().slice(0,2000),rule:found.rule,...(found.career?{career:true}:{})});
 }
 return out.slice(0,200);
}
/**
 * @description What the record answers of the cards the person's own page read for one run: each card whose id is the one
 * the kernel derives from this run and its question id is kept in the bank, and answered when a rule settles it (the page
 * then gives that answer on the card, in the person's own session). @param {string} dir @param {object} run Career's run.
 * @param {object[]} cards [{id, questionId, question, options}] as the card route lists them. @param {object} person
 * @returns {object[]} [{card, option?, answer?, rule}]
 */
function cardAnswers(dir,run,cards,person){
 const own=(Array.isArray(cards)?cards:[]).filter(card=>CARD.test(card?.id||'')&&ID.test(card?.questionId||'')&&applySync.cardId(run.id,card.questionId)===card.id&&clean(card.question));
 const items=own.map(card=>({id:card.questionId,text:card.question,options:card.options,type:kindOf(clean(card.question),card.questionId)}));
 remember(dir,items,run.postingId,run.company);
 // A list of check boxes among this run's cards is answered as one question, in the order the cards came.
 const lists=groups.settleAll(items.map(item=>({text:clean(item.text),kind:item.type})),person),out=[];
 for(const card of own){
  const listed=lists.get(rules.norm(card.question));
  if(listed){out.push({card:card.id,answer:listed.answer,rule:listed.rule});continue;}
  // The record's rules settle a plain question only: a card that may hide a check stays the person's.
  if(groups.sentinelKind(card.question)||check.classOf(card.question)!=='plain')continue;
  const options=(Array.isArray(card.options)?card.options:[]).map(option=>clean(option,300)).filter(Boolean),result=rules.settle(card.question,options,person);
  if(!rules.answered(result))continue;
  out.push(Number.isInteger(result.option)?{card:card.id,option:result.option,rule:result.rule}:{card:card.id,answer:result.answer,rule:result.rule});
 }
 return out;
}
module.exports={FILE,KINDS,read,remember,waiting,answersFor,cardAnswers};
