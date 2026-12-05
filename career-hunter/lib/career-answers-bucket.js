/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.81.0: one general answer bucket (answer-bucket.json, 0o600 atomic write, max 400 buckets) keyed by underlying question meaning rather than employer form wording. Provides canonicalQuestion() employer-free general framing, fast-first lookup (alias id/key, alias text, canonical meaning+facet), smart semantic matching via injected or local-model matcher with alias recording for future instant fast-path hits, and grounded proposalFor() choice suggestions with one-line reasons (never inventing when ungrounded). Human checks, month cards, written essays, pay questions, and employer-scoped answers never enter the general bucket.
 */
'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const kinds=require('./career-answers-kinds'),check=require('./career-answers-check'),written=require('./career-apply-written');
const rules=require('./career-apply-record-rules'),facts=require('./career-apply-record-facts'),meaning=require('./career-answers-meaning');

const FILE='answer-bucket.json',MOST=400,MAX_BYTES=768*1024,MAX_ALIASES=64,MAX_ALIAS_TEXTS=40,MAX_TEXT=500,MAX_ANSWER=2000,MAX_SMART_BUCKETS=30;
const BUCKET_ID=/^b:[a-f0-9]{32}$/;
const clean=(value,limit=MAX_TEXT)=>typeof value==='string'?value.replace(/[\u0000-\u001f\u007f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,limit):'';
const cap=text=>text?text[0].toUpperCase()+text.slice(1):'';
const ensureQ=(text,wasQ)=>wasQ&&text&&!/[?]$/.test(text)?text+'?':text;
const escapeRe=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');

/** @description Deterministic bucket id from meaning + facet. @param {string} meaningKey @param {string} facet @returns {string} b:<32hex> */
const bucketIdOf=(meaningKey,facet='')=>'b:'+crypto.createHash('sha256').update(String(meaningKey||'')+'\u0000'+String(facet||'')).digest('hex').slice(0,32);

/** @description Strip employer-specific framing ("At Globex, ...", "for this role at Globex") into general wording. */
function stripEmployerFraming(text,employer){
 let out=clean(text,MAX_TEXT);if(!out)return '';
 const wasQ=/\?\s*$/.test(out);out=out.replace(/\?+\s*$/,'').trim();
 const emp=clean(employer,120),empWords=emp?facts.orgWords(emp):[];
 if(empWords.length){
  const full=escapeRe(emp),core=escapeRe(empWords.join(' '));
  const pat=new RegExp(`(?:${full}|${core})(?:['’]s)?`,'gi');
  out=out.replace(new RegExp(`^(?:at|for|with|regarding|about)\\s+(?:${full}|${core})\\s*[:,\\-–—]?\\s*`,'i'),'');
  out=out.replace(new RegExp(`\\bfor\\s+(?:this|the|a)?\\s*(?:role|position|job|opportunity)\\s+(?:at|with)\\s+(?:${full}|${core})\\b`,'gi'),'for a role');
  out=out.replace(new RegExp(`\\b(?:at|with|for)\\s+(?:${full}|${core})\\b`,'gi'),'').replace(pat,'this employer');
 }
 out=out.replace(/\bfor\s+(?:this|the)\s+(?:role|position|job|opportunity)\b/gi,'for a role')
  .replace(/\s+([,.;?])/g,'$1').replace(/\s{2,}/g,' ').trim();
 return ensureQ(cap(out),wasQ);
}
/**
 * @description Classify a question into its underlying general meaning, facet, and general canonical wording.
 * @param {string} text Form question wording. @param {string} [employer] Asking employer.
 * @returns {{canonical:string,meaning:string,facet:string}}
 */
function frame(text,employer=''){
 const raw=clean(text,MAX_TEXT),q=facts.norm(raw),wasQ=/\?\s*$/.test(raw);
 const yrs=facts.extractYearsField(raw);
 if(yrs.asked){
  const facet=yrs.overall?'total':facts.norm(yrs.field);
  const canonical=yrs.overall?'How many years of professional experience do you have in total?'
   :`How many years have you worked in ${yrs.field.toLowerCase()} in total?`;
  return {canonical,meaning:yrs.overall?'years_experience_total':'years_experience_field',facet};
 }
 if(/\b(ever|previously|formerly|before|in the past|currently)\b.*\b(employed|worked|employee|contractor)\b|\b(former|previous|past|current|existing) employee\b|\bhave you (ever )?worked (for|at)\b|\bbeen an employee of\b/.test(q)){
  const named=facts.namedOrgs(raw);
  const facet=named.length?named.map(w=>w.join(' ')).sort().join('|'):facts.orgWords(employer).join(' ');
  return {canonical:'Have you ever been employed by this employer?',meaning:'prior_employment',facet};
 }
 if(/\brelocat|\b(move|moving) to\b/.test(q)&&!/\b(assistance|package|stipend|reimbursement|expenses?)\b/.test(q))
  return {canonical:'Are you willing to relocate for a role?',meaning:'relocation',facet:''};
 if(rules.HEARD.test(q)){
  const stripped=stripEmployerFraming(raw,employer);
  const canonical=stripped!==raw?ensureQ('How did you hear about this job?',true):ensureQ(raw,wasQ);
  return {canonical,meaning:'heard',facet:''};
 }
 if(/\b(sponsor|sponsorship|sponsored)\b/.test(q))return {canonical:'Will you now or in the future require visa sponsorship?',meaning:'sponsorship',facet:''};
 if(/\b(authori[sz]ed|authori[sz]ation|eligible|right to work|permitted to work)\b/.test(q)&&/\b(work|employ)\b/.test(q)){
  const us=/\b(u s|us|usa|united states)\b/.test(q);
  return {canonical:us?'Are you legally authorized to work in the United States?':stripEmployerFraming(raw,employer),meaning:'work_authorization',facet:us?'us':''};
 }
 const stripped=stripEmployerFraming(raw,employer);
 const normGen=meaning.normalised(stripped,'');
 return {canonical:ensureQ(stripped||raw,wasQ),meaning:'general:'+normGen,facet:''};
}
/** @description General employer-free canonical wording for a question. @param {string} text @param {string} [employer] @returns {string} */
function canonicalQuestion(text,employer=''){return frame(text,employer).canonical;}

const ALWAYS_GENERAL=new Set(['years_experience_field','years_experience_total','relocation','work_authorization','sponsorship']);
/** @description Whether removing a leading "At <Employer>, " wrapper leaves a purely general question with no remaining employer reference. */
function leadingEmployerWrapperOnly(text,employer){
 const emp=clean(employer,120),empWords=emp?facts.orgWords(emp):[];if(!empWords.length)return false;
 const full=escapeRe(emp),core=escapeRe(empWords.join(' '));
 const lead=new RegExp(`^(?:at|for|with)\\s+(?:${full}|${core})\\s*[:,\\-–—]\\s*`,'i');
 if(!lead.test(text))return false;
 const body=text.replace(lead,'');
 return !meaning.normalised(body,employer).includes(meaning.EMPLOYER);
}
/** @description Whether a question belongs in the general answer bucket (never checks, month, written, pay, or employer-scoped). */
function isGeneral(question,employer=''){
 const text=clean(question?.text,MAX_TEXT);if(!text)return false;
 const kind=question?.kind||kinds.kindOf(text,question?.options);
 if(['check','month','written'].includes(kind)||check.isCheck(text)||written.perJob({id:question?.ids?.[0]||question?.id,text}))return false;
 const framed=frame(text,employer);
 if(framed.meaning==='prior_employment')return false;
 if(ALWAYS_GENERAL.has(framed.meaning))return true;
 if(leadingEmployerWrapperOnly(text,employer))return true;
 const scope=meaning.scopeOf({text,value:question?.value||'',employers:employer?[employer]:[]});
 return scope==='general';
}

/** @description Read answer-bucket.json from the person's store; returns empty list when missing. @param {string} dir @returns {object[]} */
function read(dir){
 if(!dir)return [];
 const file=path.join(dir,FILE);let stat;
 try{stat=fs.lstatSync(file);}catch(error){if(error.code==='ENOENT')return [];throw error;}
 if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1||stat.size>MAX_BYTES)return [];
 let data;try{data=JSON.parse(fs.readFileSync(file,'utf8'));}catch{return [];}
 const list=Array.isArray(data?.buckets)?data.buckets:[];
 return list.filter(item=>BUCKET_ID.test(item?.bucketId||'')&&clean(item.canonical)&&typeof item.answer==='string'&&item.answer.trim()).slice(-MOST);
}
/** @description Write answer-bucket.json atomically with 0o600 permissions, bounded to MOST buckets. @param {string} dir @param {object[]} buckets */
function write(dir,buckets){
 const kept=(Array.isArray(buckets)?buckets:[]).slice().sort((a,b)=>String(a.updatedAt||'').localeCompare(String(b.updatedAt||''))).slice(-MOST);
 const bytes=JSON.stringify({version:1,buckets:kept},null,2)+'\n';
 if(Buffer.byteLength(bytes)>MAX_BYTES)throw Object.assign(Error('General answer bucket is full.'),{code:'bucket_full'});
 const file=path.join(dir,FILE),temp=file+'.'+crypto.randomUUID()+'.tmp';
 try{fs.writeFileSync(temp,bytes,{mode:0o600,flag:'wx'});fs.renameSync(temp,file);}
 finally{try{fs.unlinkSync(temp);}catch(error){if(error.code!=='ENOENT')throw error;}}
 return kept;
}
/** @description Save or update one general answer bucket entry; skips non-general questions. @returns {object|null} */
function save(dir,{text,ids=[],key='',value,values=null,employer='',basis='user',rule='',kind='',options=[],sourceKey=''},now=Date.now()){
 const answer=typeof value==='string'?value.trim().slice(0,MAX_ANSWER):'';
 if(!dir||!answer||!isGeneral({text,ids,kind,options,value:answer},employer))return null;
 const {canonical,meaning:mKey,facet}=frame(text,employer),bucketId=bucketIdOf(mKey,facet);
 const list=read(dir),existing=list.find(item=>item.bucketId===bucketId);
 const nextAliases=[...new Set([...(existing?.aliases||[]),...(Array.isArray(ids)?ids:[]),...(key?[key]:[])].filter(Boolean))].slice(-MAX_ALIASES);
 const nextTexts=[...new Set([...(existing?.aliasTexts||[]),clean(text,MAX_TEXT)].filter(Boolean))].slice(-MAX_ALIAS_TEXTS);
 const entry={bucketId,canonical,meaning:mKey,facet,answer,...(Array.isArray(values)&&values.length?{values:values.slice(0,40)}:{}),
  basis:['record','saved','user'].includes(basis)?basis:'user',rule:clean(rule,80),...(sourceKey?{sourceKey}:{}),aliases:nextAliases,aliasTexts:nextTexts,updatedAt:new Date(now).toISOString()};
 if(existing)Object.assign(existing,entry);else list.push(entry);
 write(dir,list);return entry;
}
/** @description Remove any bucket tied to a deleted Saved answers key (keeps answer-bucket.json synced with apply_profile.json deletions). @returns {boolean} */
function removeByKey(dir,key){
 if(!dir||!key)return false;
 const list=read(dir),next=list.filter(item=>item.sourceKey!==key);
 if(next.length===list.length)return false;
 write(dir,next);return true;
}
/** @description Filter out review-synced buckets whose Saved answers entry was deleted from apply_profile.json. */
function activeBuckets(buckets,savedAnswers){
 const keptKeys=new Set((Array.isArray(savedAnswers)?savedAnswers:[]).map(item=>item?.key).filter(Boolean));
 return (Array.isArray(buckets)?buckets:[]).filter(item=>!item?.sourceKey||keptKeys.has(item.sourceKey));
}
/** @description Record a new wording/id alias on an existing bucket so future lookups hit the fast path instantly. @returns {boolean} */
function recordAlias(dir,bucketId,{ids=[],key='',text=''}={},now=Date.now()){
 if(!dir||!BUCKET_ID.test(bucketId||''))return false;
 const list=read(dir),found=list.find(item=>item.bucketId===bucketId);if(!found)return false;
 const nextAliases=[...new Set([...(found.aliases||[]),...(Array.isArray(ids)?ids:[]),...(key?[key]:[])].filter(Boolean))].slice(-MAX_ALIASES);
 const nextTexts=[...new Set([...(found.aliasTexts||[]),...(clean(text)?[clean(text)]:[])].filter(Boolean))].slice(-MAX_ALIAS_TEXTS);
 if(nextAliases.length===(found.aliases||[]).length&&nextTexts.length===(found.aliasTexts||[]).length)return false;
 Object.assign(found,{aliases:nextAliases,aliasTexts:nextTexts,updatedAt:new Date(now).toISOString()});
 write(dir,list);return true;
}

/** @description Adapt a bucket's stored answer to a form's options (or validate box shape). @returns {string|null} */
function adaptAnswer(bucket,question,employer=''){
 const options=Array.isArray(question?.options)?question.options.filter(o=>typeof o==='string'&&o.trim()):[];
 const val=String(bucket?.answer||'').trim();if(!val)return null;
 if(!options.length){
  const qNorm=meaning.normalised(question.text,employer),yn=/^(yes|no)\b/.test(kinds.norm(val))&&kinds.norm(val).split(' ').length<=3;
  if(yn!==rules.YES_NO_ASKED.test(qNorm))return null;
  return val.slice(0,MAX_ANSWER);
 }
 if(question?.multiple&&Array.isArray(bucket?.values)&&bucket.values.length){
  const mapped=bucket.values.map(v=>meaning.optionFor(v,options,employer)).filter(Boolean);
  return mapped.length===bucket.values.length?[...new Set(mapped)].join('; '):null;
 }
 const direct=meaning.optionFor(val,options,employer);if(direct)return direct;
 if(/^\d+(?:\.\d+)?$/.test(val)){const at=rules.within(options,Number(val));if(at!==null)return options[at];}
 return null;
}
/** @description Structural safety check before applying a bucket to a question (numbers and negations must match). */
function structurallySafe(question,bucket,employer){
 const a=meaning.normalised(question.text,employer),b=meaning.normalised(bucket.canonical,employer);
 const nums=w=>(w.match(/\b\d+\b/g)||[]).join(' '),negs=w=>w.split(' ').filter(x=>['not','no','never','neither','nor','without','non','none','unable','cannot'].includes(x)).sort().join(' ');
 return nums(a)===nums(b)&&negs(a)===negs(b);
}
/**
 * @description Step 1 — Fast (0 ms, 0 model calls) lookup in the general answer bucket:
 * 1) exact alias id/key, 2) exact folded alias text, 3) exact (meaning, facet) key match.
 * @param {string|object[]} dirOrBuckets Store directory or pre-loaded buckets array.
 * @param {object} question {text, options?, ids?, key?, kind?, multiple?}
 * @param {{employer?:string,ownKey?:boolean}} [ctx]
 * @returns {{value:string,values?:string[],rule:string,source:string,bucketId:string,canonical:string,why:string}|null}
 */
function fastLookup(dirOrBuckets,question,ctx={}){
 const employer=ctx.employer||'';
 if(!isGeneral(question,employer))return null;
 const buckets=Array.isArray(dirOrBuckets)?dirOrBuckets:read(dirOrBuckets);if(!buckets.length)return null;
 const ids=new Set([...(Array.isArray(question.ids)?question.ids:[]),...kinds.idsFor(question.text,question.options),...(question.key?[question.key]:[])]);
 const qFold=kinds.norm(question.text),{meaning:mKey,facet}=frame(question.text,employer);
 const checks=[
  ['bucket-alias',b=>(b.aliases||[]).some(a=>ids.has(a))],
  ['bucket-same-words',b=>(b.aliasTexts||[]).some(t=>kinds.norm(t)===qFold)||kinds.norm(b.canonical)===qFold],
  ['bucket-meaning',b=>b.meaning===mKey&&b.facet===facet&&structurallySafe(question,b,employer)],
 ];
 for(const [rule,pred] of checks){
  for(const b of buckets){
   if(!pred(b))continue;
   const value=adaptAnswer(b,question,employer);if(!value)continue;
   const values=question?.multiple&&Array.isArray(b.values)?b.values.map(v=>meaning.optionFor(v,question.options||[],employer)).filter(Boolean):undefined;
   return {value,rule,source:'saved',bucketId:b.bucketId,canonical:b.canonical,why:`From your general answer (“${b.canonical}”): ${b.answer}`,...(values?.length?{values}:{})};
  }
 }
 return null;
}
/**
 * @description Step 2 — Smart semantic matching against up to 30 general buckets (no lexical overlap gate!).
 * When matched, records the alias onto answer-bucket.json so the next lookup is instant on the fast path.
 * @param {string} dir Store directory. @param {object} question @param {{employer?:string,buckets?:object[],smartMatcher?:Function}} ctx
 * @returns {Promise<object|null>}
 */
async function smartMatch(dir,question,ctx={}){
 const employer=ctx.employer||'';
 if(!isGeneral(question,employer)||typeof ctx.smartMatcher!=='function')return null;
 const buckets=Array.isArray(ctx.buckets)?ctx.buckets:read(dir);if(!buckets.length)return null;
 const candidates=buckets.slice(-MAX_SMART_BUCKETS).map(b=>({bucketId:b.bucketId,canonical:b.canonical,meaning:b.meaning,facet:b.facet}));
 const picked=await ctx.smartMatcher({question:clean(question.text),canonical:canonicalQuestion(question.text,employer),buckets:candidates,employer});
 const id=typeof picked==='string'?picked:picked?.bucketId;if(!BUCKET_ID.test(id||''))return null;
 const matched=buckets.find(b=>b.bucketId===id);if(!matched||!structurallySafe(question,matched,employer))return null;
 const value=adaptAnswer(matched,question,employer);if(!value)return null;
 if(dir)recordAlias(dir,matched.bucketId,{ids:[...(question.ids||[]),...kinds.idsFor(question.text,question.options)],key:question.key||'',text:question.text});
 return {value,rule:'bucket-smart',source:'saved',bucketId:matched.bucketId,canonical:matched.canonical,why:`Matched general answer (“${matched.canonical}”): ${matched.answer}`};
}
/**
 * @description Grounded proposal for an open choice/dropdown question: returns {option, value, reason, basis} ONLY when
 * backed by a general bucket answer, record fact, or verified analysis inference; returns null when ungrounded (never invents).
 * @param {object} question {text, options, kind} @param {{person?:object,buckets?:object[],reading?:object,employer?:string}} ctx
 * @returns {{option:number,value:string,reason:string,basis:'record'|'bucket'|'analysis'}|null}
 */
function proposalFor(question,ctx={}){
 const options=Array.isArray(question?.options)?question.options.filter(o=>typeof o==='string'&&o.trim()):[];
 if(!options.length||question?.kind==='check'||check.isCheck(question?.text))return null;
 const employer=ctx.employer||ctx.person?.job?.company||'';
 const fromBucket=fastLookup(ctx.buckets||[],question,{employer});
 if(fromBucket){
  const idx=options.indexOf(fromBucket.value);
  if(idx>=0)return {option:idx,value:options[idx],reason:fromBucket.why,basis:'bucket'};
 }
 if(ctx.person){
  const rec=rules.settle(question.text,options,ctx.person);
  if(rules.answered(rec)){
   const idx=Number.isInteger(rec.option)?rec.option:options.findIndex(o=>kinds.norm(o)===kinds.norm(rec.answer));
   if(idx>=0)return {option:idx,value:options[idx],reason:clean(rec.why,200)||`From your record (${rec.rule})`,basis:'record'};
  }
 }
 const inf=ctx.reading;
 if(inf&&typeof inf.value==='string'&&inf.value.trim()){
  const mapped=meaning.optionFor(inf.value,options,employer),idx=mapped?options.indexOf(mapped):-1;
  if(idx>=0){
   const why=clean(inf.reasoning||inf.evidence?.[0]?.text||'',200)||'From your record';
   return {option:idx,value:options[idx],reason:why,basis:'analysis'};
  }
 }
 return null;
}
/** @description Merge general saved answers from apply_profile.json into an in-memory bucket list (read-only). */
function withSaved(buckets,saved=[]){
 const out=[...(Array.isArray(buckets)?buckets:[])],seen=new Set(out.map(b=>b.bucketId));
 for(const item of Array.isArray(saved)?saved:[]){
  if(!item?.text||!item.value||!isGeneral({text:item.text,ids:[item.id],value:item.value}))continue;
  const {canonical,meaning:mKey,facet}=frame(item.text,''),id=bucketIdOf(mKey,facet);
  if(seen.has(id))continue;seen.add(id);
  out.push({bucketId:id,canonical,meaning:mKey,facet,answer:item.value,basis:'saved',rule:'saved-answer',
   aliases:[item.id,...(Array.isArray(item.also)?item.also:[]),...(item.key?[item.key]:[])].filter(Boolean),
   aliasTexts:[clean(item.text)],updatedAt:item.savedAt||''});
 }
 return out;
}

module.exports={FILE,MOST,MAX_SMART_BUCKETS,BUCKET_ID,bucketIdOf,frame,canonicalQuestion,stripEmployerFraming,isGeneral,
 read,write,save,removeByKey,activeBuckets,recordAlias,fastLookup,smartMatch,proposalFor,withSaved,adaptAnswer};
