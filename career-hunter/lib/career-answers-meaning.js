/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.15 (the owner, 2026-11-30: "i dont think answers are being propagated from posting to posting"; the quality plan of that night, item 2: an answer the person kept was reused only for the same words, so "How did you hear about Sardine?", "...about Form Energy?" and "...about us?" each came to him again, and Socure's "talent hubs" question came back for two of its jobs worded a little apart): the person's own answers reused by meaning across postings, never an answer they did not give. normalised() reads a question as its meaning is compared: folded words, the United States one word, the few words that change nothing left out (career-answers-settle canonical's), a leading list letter or number dropped, and the asking employer, however a form spells it (its words, its words run together, a possessive, a start covering at least half of it) or says it ("us", "our company", "this company"), one word, <employer>. scopeOf() says how far a kept answer carries, from its question's kind: this job only (a written answer and a pay answer, career-apply-written.js), the employers it was given at (a question about the employer itself: it names an employer it was kept at, or says us or our), else every employer (where the person found the job, work authorization, sponsorship and citizenship stay general even when they name the employer). match() finds a kept answer for a new question the person's Saved answers do not answer by id or by the same words, by meaning: the same normalised words, or a pair the model judged the same question (judged, answer-matches.json, which only the engine writes: jobhunter/answer_matches.py), and every match must pass the code's checks before it is given: the answer is the person's for this job (scope), both questions name the asking employer or neither does, they hold the same numbers and the same negations, a written or pay answer never moves, a yes or no goes only to a question that asks one, and a list takes it only as one of the employer's own choices (optionFor: the same words, a choice that starts with or holds them, a yes or a no as the list words it, or the employer's own site as the list names it). A match the checks cannot confirm is no answer: the question stays the person's. wanted() names the pairs worth the model's judgement (the kept questions sharing the most words with it, at most three) and unasked() the ones not asked in the last ten minutes or three times already. Pure but for judged().
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.16 (the quality plan of 2026-11-30, item 3: each question once on Answers to review, grouped by meaning): the structural part of confirmed() is alike(), exported unchanged (both questions name the asking employer or neither does, and they hold the same numbers and the same negations), so the grouping of open questions (career-answers-groups.js) holds two questions together by the same checks a match by meaning passes. confirmed() gives exactly what it gave.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Career 1.81.0: removed the brittle lexical shared(mine, theirs) >= 0.5 gate from wanted() so unmatched general questions with low lexical overlap can still reach semantic matching (still gated by structural alike() and sorted by closest overlap first), and added wantedBuckets() for compact bucket matching (up to 30 buckets per call).
 */
'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const kinds=require('./career-answers-kinds'),written=require('./career-apply-written'),rules=require('./career-apply-record-rules'),{employerKey}=require('./career-apply-for-me');

const FILE='answer-matches.json',MAX_BYTES=512*1024,MOST_JUDGED=1000;
/** The token the asking employer's name and "us" become. */
const EMPLOYER='xemployerx';
/** A pair's key, as the engine keeps its judgement. */
const PAIR=/^m:[a-f0-9]{32}$/;
/** Words that change nothing in a question (career-answers-settle sameWords' list). */
const FILLER=new Set(['a','an','the','please','currently','presently','legally','kindly']);
/** The employer said without its name: us, our, our company, this company. */
const GENERIC=/\b(our|this|the) (company|organization|organisation|firm|business|employer|team)\b|\b(us|our|ours)\b/g;
/** "US" as the country, not the employer: "the US", "in US", and before the words a country takes ("US citizen", "US-based", "US Work Authorization"). */
const US_COUNTRY=/\b(the|in|within|across|outside|throughout) us\b|\bus (citizen|citizens|citizenship|based|person|persons|resident|residents|national|nationals|government|federal|military|territory|territories|work|workers|workforce|location|locations|time|timezone|state|states|only|east|west|mainland|employer|employers)\b/g;
/** Words that turn a question around: one holding them is never the same as one that does not. */
const NEGATIONS=new Set(['not','no','never','neither','nor','without','non','none','unable','cannot']);
/** An answer to where the person found the job that is about one employer: a referral, a recruiter, someone who works there. */
const REFERRAL=/\b(referral|referred|refer|recruiter|recruiters|employee|employees|friend|colleague|coworker|former|current|network|networking|event|career fair|hired)\b/;
/** Questions whose answer is the same at every employer, even when they name it: where the person found the job, authorization, sponsorship, citizenship. */
const GENERAL=/\b(authori[sz]ed|authori[sz]ation|eligible to work|right to work|sponsor|sponsorship|visa|citizen|citizenship)\b/;
/** Words too common to tell two questions apart. */
const COMMON=new Set(['do','does','did','are','is','was','were','have','has','had','will','would','can','could','you','your','yours','of','in','on','to','for','with','at','by','and','or','any','this','that','what','which','how','be','been','if','it','its','we','our','i','me','my','as','from','one','there']);
/** The fewest words two questions share before the model is asked whether they are the same (a share of the larger set). */
const NEAR=0.5,MOST_CANDIDATES=3,ASK_AGAIN_MS=10*60*1000,MAX_ASKS=3,MOST_PAIRS=8;

/** @description The asking employer's words and its words run together (career-apply-for-me employerKey). @param {string} company @returns {{words:string[],joined:string}} */
function employerOf(company){const words=employerKey(String(company||'')).split(' ').filter(Boolean);return {words,joined:words.join('')};}
/** @description How many words from `at` name the employer: its words, run together, possessive or a start of it. @returns {number} 0 for none. */
function employerAt(tokens,at,own){
 if(!own.joined||own.joined.length<3)return 0;
 for(let size=Math.min(4,tokens.length-at);size>=1;size-=1){
  const joined=tokens.slice(at,at+size).join(''),bare=joined.replace(/s$/,'');
  if([joined,bare].includes(own.joined))return size;
  if(size<=2&&bare.length>=5&&own.joined.startsWith(bare)&&bare.length*2>=own.joined.length)return size;
 }
 return 0;
}
/** The normalised words of each question and employer worked out so far; cleared past 5,000. */
const remembered=new Map();
/**
 * @description A question's words as their meaning is compared: folded (career-answers-kinds norm), the United States one
 * word, a leading list letter or number dropped, the asking employer's name and "us"/"our company" one word (EMPLOYER),
 * and the words that change nothing left out. @param {string} text @param {string} company The asking employer. @returns {string}
 */
function normalised(text,company){
 const at=String(text||'')+'\u0000'+String(company||'');if(remembered.has(at))return remembered.get(at);
 if(remembered.size>5000)remembered.clear();
 const found=normalise(text,company);remembered.set(at,found);return found;
}
/** @description normalised() worked out, once per question and employer. @returns {string} */
function normalise(text,company){
 const words=kinds.norm(String(text||'').replace(/^\s*(?:\(?[a-h]\)|[a-h]\.|\(?\d{1,2}\)|\d{1,2}\.)\s+(?=\S)/i,''))
  .replace(/\b(u s a|u s|usa|united states of america|united states)\b/g,'unitedstates')
  .replace(US_COUNTRY,phrase=>phrase.replace(/\bus\b/,'unitedstates')).replace(GENERIC,EMPLOYER);
 const tokens=words.split(' ').filter(Boolean),own=employerOf(company),out=[];
 for(let at=0;at<tokens.length;){const size=employerAt(tokens,at,own);if(size){out.push(EMPLOYER);at+=size;}else{out.push(tokens[at]);at+=1;}}
 return out.filter(word=>!FILLER.has(word)).join(' ');
}
/** @description Whether a question's words name an employer the answer was kept at, or say us or our. @param {object} item @returns {boolean} */
function aboutEmployer(item){
 if(normalised(item.text,'').includes(EMPLOYER))return true;
 return (Array.isArray(item.employers)?item.employers:[]).some(key=>normalised(item.text,key).includes(EMPLOYER));
}
/**
 * @description How far a kept answer carries, from its question's kind: 'job' (a written or pay answer: only the jobs it was
 * given for), 'employer' (a question about the employer itself, or where the person found one job when it was a referral or
 * a recruiter: only the employers it was given at), else 'general'. @param {{text:string,value?:string,id?:string,employers?:string[]}}
 * item A Saved answers entry. @returns {'job'|'employer'|'general'}
 */
function scopeOf(item){
 if(written.perJob(item))return 'job';
 const words=kinds.norm(item?.text);
 if(rules.HEARD.test(words))return REFERRAL.test(kinds.norm(item?.value))?'employer':'general';
 if(GENERAL.test(words))return 'general';
 return aboutEmployer(item)?'employer':'general';
}
/** @description The numbers a question holds, in order. @param {string} words normalised. @returns {string} */
const numbers=words=>(words.match(/\b\d+\b/g)||[]).join(' ');
/** @description The negations a question holds. @param {string} words normalised. @returns {string} */
const negations=words=>words.split(' ').filter(word=>NEGATIONS.has(word)).sort().join(' ');
/** @description The words that tell a question apart: its normalised words less the common ones. @returns {Set<string>} */
const telling=words=>new Set(words.split(' ').filter(word=>word&&!COMMON.has(word)&&word!==EMPLOYER));
/** @description How much two questions share: the telling words both hold, as a share of the larger set. @returns {number} */
function shared(a,b){const x=telling(a),y=telling(b),both=[...x].filter(word=>y.has(word)).length;return x.size&&y.size?both/Math.max(x.size,y.size):0;}
/** @description A pair's key: the two questions as compared, for the asking employer. @param {string} a @param {string} b @returns {string} m:<32 hex> */
const pairKey=(a,b)=>'m:'+crypto.createHash('sha256').update(a+'\n'+b).digest('hex').slice(0,32);
/** @description Whether an answer's words are a plain yes or no. @param {string} value @returns {boolean} */
const yesOrNo=value=>/^(yes|no)\b/.test(kinds.norm(value))&&kinds.norm(value).split(' ').length<=3;
/**
 * @description The employer's own choice for an answer's words, or null: the same words, a choice that starts with them or
 * holds them (career-apply-record-rules pick), a yes or a no as the list words it (polarity), or, for an answer that is the
 * employer's own site, the list's words for that site (ownSiteOption). @param {string} value @param {string[]} options
 * @param {string} [company] The asking employer. @returns {string|null}
 */
function optionFor(value,options,company){
 const list=(Array.isArray(options)?options:[]).filter(option=>typeof option==='string'&&option.trim());if(!list.length)return null;
 const exact=list.find(option=>kinds.norm(option)===kinds.norm(value));if(exact)return exact;
 if(yesOrNo(value)){const at=rules.meaning(list,/^yes\b/.test(kinds.norm(value))?'yes':'no');return at===null?null:list[at];}
 const picked=rules.pick(list,value);if(picked!==null)return list[picked];
 const own=/\b(website|web site|careers?|career site|company site)\b/.test(kinds.norm(value))?rules.ownSiteOption(list,company):null;
 return own===null?null:list[own];
}
/**
 * @description The structural checks two questions' normalised words pass before they count as one question: both name the
 * asking employer or neither does, and they hold the same numbers and the same negations. @param {string} a normalised()
 * @param {string} b normalised() @returns {boolean}
 */
const alike=(a,b)=>a.includes(EMPLOYER)===b.includes(EMPLOYER)&&numbers(a)===numbers(b)&&negations(a)===negations(b);
/**
 * @description The code's checks of a match before it is given: both questions name the asking employer or neither does,
 * they hold the same numbers and the same negations, a box takes a yes or a no exactly when it asks one, and the answer the
 * new question takes (one of its options for a list). @param {object} question {text, options} @param {object} item The kept
 * answer. @param {string} company @returns {string|null} The answer to give, or null when the checks cannot confirm it.
 */
function confirmed(question,item,company){
 const a=normalised(question.text,company),b=normalised(item.text,company);
 if(!alike(a,b))return null;
 const options=Array.isArray(question.options)?question.options:[];
 if(options.length)return optionFor(item.value,options,company);
 // A box takes a yes or a no only when it asks one, and a question that asks one takes only a yes or a no.
 if(yesOrNo(item.value)!==rules.YES_NO_ASKED.test(a))return null;
 return String(item.value||'').trim()||null;
}
/**
 * @description Whether a kept answer may be given to this job by meaning: never a written or pay one; one about an employer
 * itself only at the employers it was given at, or, kept before Career kept them, only when its own words name the asking
 * employer (an "us" or "our" alone cannot say which employer it was). @returns {boolean}
 */
function allowed(item,ctx){
 const scope=item.scope||scopeOf(item);if(scope==='job')return false;
 if(scope!=='employer')return true;
 const company=String(ctx?.employer||'');
 if(Array.isArray(item.employers)&&item.employers.length)return item.employers.includes(employerKey(company));
 return normalised(item.text,company).split(' ').filter(word=>word===EMPLOYER).length>normalised(item.text,'').split(' ').filter(word=>word===EMPLOYER).length;
}
/**
 * @description A kept answer that answers a new question by meaning, with the code's checks passed (confirmed): the same
 * normalised words (rule saved-answer-same-meaning), else a pair the model judged the same question (saved-answer-judged).
 * The person's answer only, never one they did not give; none when nothing is confirmed. @param {object} question {text,
 * options, kind} @param {object[]} saved The Saved answers this job may carry (career-apply-written forJob). @param {{employer?:string,
 * judgements?:Map<string,object>}} ctx @returns {{value:string,rule:string,source:string,id:string}|null}
 */
function match(question,saved,ctx={}){
 if(!question?.text||['check','month','written'].includes(question.kind||kinds.kindOf(question.text,question.options)))return null;
 const company=ctx.employer||'',mine=normalised(question.text,company);if(mine.split(' ').length<3)return null;
 for(const [rule,same] of [['saved-answer-same-meaning',theirs=>theirs===mine],['saved-answer-judged',theirs=>ctx.judgements?.get(pairKey(mine,theirs))?.same===true]]){
  for(const item of (Array.isArray(saved)?saved:[])){
   if(!item?.text||!item.value||!allowed(item,ctx)||!same(normalised(item.text,company)))continue;
   const value=confirmed(question,item,company);if(value)return {value:value.slice(0,2000),rule,source:'saved',id:item.id};
  }
 }
 return null;
}
/**
 * @description The pairs of questions worth the model's judgement for a question nothing answered: the kept answers this job
 * may carry that pass structural checks (alike: same employer presence, numbers, negations), ranked by closest overlap
 * first (no brittle lexical threshold gate), at most MOST_CANDIDATES, none already judged.
 * @param {object} question @param {object[]} saved @param {{employer?:string,judgements?:Map}} ctx @returns {object[]} [{key, a, b, employer}]
 */
function wanted(question,saved,ctx={}){
 if(!question?.text||['check','month','written'].includes(question.kind||kinds.kindOf(question.text,question.options)))return [];
 const company=ctx.employer||'',mine=normalised(question.text,company);if(mine.split(' ').length<3)return [];
 const near=(Array.isArray(saved)?saved:[]).filter(item=>item?.text&&item.value&&allowed(item,ctx)).map(item=>({item,theirs:normalised(item.text,company)}))
  .filter(({theirs})=>theirs!==mine&&alike(mine,theirs)&&!ctx.judgements?.has(pairKey(mine,theirs)))
  .sort((x,y)=>shared(mine,y.theirs)-shared(mine,x.theirs)).slice(0,MOST_CANDIDATES);
 return near.map(({item,theirs})=>({key:pairKey(mine,theirs),a:kinds.clean(question.text),b:kinds.clean(item.text),employer:kinds.clean(company)}));
}
/**
 * @description Compact bucket-matching request for an unmatched general question against up to 30 existing general buckets.
 * @param {object} question @param {object[]} buckets @param {{employer?:string,judgements?:Map}} [ctx] @returns {object|null}
 */
function wantedBuckets(question,buckets,ctx={}){
 if(!question?.text||['check','month','written'].includes(question.kind||kinds.kindOf(question.text,question.options)))return null;
 const company=ctx.employer||'',mine=normalised(question.text,company);if(mine.split(' ').length<3)return null;
 const list=(Array.isArray(buckets)?buckets:[]).filter(b=>b?.bucketId&&b.canonical&&alike(mine,normalised(b.canonical,company)))
  .slice(-30).map(b=>({bucketId:b.bucketId,canonical:kinds.clean(b.canonical)}));
 if(!list.length)return null;
 const key=pairKey(mine,list.map(b=>b.bucketId).join(','));
 if(ctx.judgements?.has(key))return null;
 return {key,text:kinds.clean(question.text),employer:kinds.clean(company),buckets:list};
}
/**
 * @description The pairs to ask the model about now: each once, none asked in the last ten minutes or three times already,
 * at most eight. @param {object[]} pairs wanted()'s. @param {object} asked {pairKey: {at, attempts}} @param {number} now @returns {object[]}
 */
function unasked(pairs,asked,now=Date.now()){
 const seen=new Set(),out=[];
 for(const pair of pairs){
  const before=asked?.[pair.key];if(seen.has(pair.key)||out.length>=MOST_PAIRS)continue;seen.add(pair.key);
  if(before&&((before.attempts||0)>=MAX_ASKS||now-Date.parse(before.at)<ASK_AGAIN_MS))continue;
  out.push(pair);
 }
 return out;
}
/**
 * @description The model's judgements of which pairs of questions are the same, by pair key, from answer-matches.json in the
 * person's store (only the engine writes it). A file that cannot be read gives none. @param {string} dir @returns {Map<string,{same:boolean}>}
 */
function judged(dir){
 const out=new Map();let data;
 try{const file=path.join(dir,FILE),stat=fs.lstatSync(file);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>MAX_BYTES)return out;data=JSON.parse(fs.readFileSync(file,'utf8'));}
 catch{return out;}
 const pairs=data?.version===1&&data.pairs&&typeof data.pairs==='object'&&!Array.isArray(data.pairs)?data.pairs:{};
 for(const [key,item] of Object.entries(pairs).slice(-MOST_JUDGED))if(PAIR.test(key)&&typeof item?.same==='boolean')out.set(key,{same:item.same});
 return out;
}
module.exports={FILE,PAIR,EMPLOYER,NEAR,normalised,scopeOf,optionFor,alike,confirmed,match,wanted,wantedBuckets,unasked,judged,pairKey,shared};
