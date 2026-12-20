'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {createChildLogger}=require('@/shared/logger');
const logger=createChildLogger({module:'career-apply-sync'});
const queue=require('./career-submission-queue'),runs=require('./career-apply-runs'),answers=require('./career-apply-answers'),packet=require('./career-apply-packet');
const context=require('./career-answers-context');
const EXECUTOR='orbit-apply-v1',ID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/,HASH=/^[a-f0-9]{64}$/;
const PNG=Buffer.from([137,80,78,71,13,10,26,10]),MAX_PICTURE=1024*1024,MAX_PICTURES=24,MAX_ROWS=400;
const OUTCOMES={submitted_by_you:'submitted',submitted_by_career:'submitted',not_seen:'not_seen',submit_not_seen:'not_seen',paused:'paused',stopped:'stopped'};
/** The ends that need the employer's confirmation picture: their own Submit, or Career's one Submit after the person's approval. */
const CONFIRMED=['submitted_by_you','submitted_by_career'];
const PAGE_WORDS={fixed:'fixed',filled:'filled',added:'added',deleted:'removed',answered:'answered'};
/** A run's ends: its latest attempt has ended and Go on, if any, starts another. */
const ENDED=['submitted','not_seen','stopped','failed','paused'];
/** An entered value the person's card answer filled: card:question:<id> (model: when the planner pointed at that answer). */
const CARD_SOURCE=/^(?:model:)?card:(question:[a-f0-9]{64})$/;
/** How many attempts that ended before Career banked by itself one sync reads. */
const EARLIER_PER_SYNC=3;
const REASONS={'sign-in':'Waiting for you to sign in','code':'Waiting for you to enter the code','check':'Waiting for you to solve the check',
 'question':'Needs your answer','field':'Needs you to set a field','errors':'Needs you to fix what the site marked','off-site':'Waiting for you on another site',
 'window':'Paused because you used the mouse. It goes on by itself when you stop, or press Stop.',
 'window-front':'Paused because Career’s Chrome window is not in front. It goes on by itself when you bring it to the front, or press Stop.'};
const fail=(code,message,status=409)=>{throw new queue.SubmissionError(code,message,status);};
const words=(value,limit=500)=>typeof value==='string'?value.replace(/[\u0000-\u001f\u007f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,limit):'';
const list=(value,limit)=>(Array.isArray(value)?value:[]).filter(item=>item&&typeof item==='object'&&!Array.isArray(item)).slice(0,limit);
/** @description Strip query, fragment, and userinfo from an http(s) page address, bounded to 300 chars. Pure. */
function seenUrl(raw){
 const bare=words(raw,2000).split(/[?#]/)[0].trim();if(!bare)return '';
 try{const u=new URL(bare);if(u.protocol!=='http:'&&u.protocol!=='https:')return '';return `${u.protocol}//${u.hostname.toLowerCase()}${u.port?':'+u.port:''}${u.pathname}`.slice(0,300);}
 catch{return '';}
}
/** @description Sanitize bounded zero-PII WaitSeen evidence ({url, heading, buttons}) from the kernel; never keeps form input values. Pure. */
function seenOf(raw){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
 const url=seenUrl(raw.url),heading=words(raw.heading,200);
 const buttons=list(raw.buttons,50).map(item=>{
  const label=words(item.label,120),auto=words(item.auto,120);
  if(!label&&!auto)return null;
  return {label,...(typeof item.enabled==='boolean'?{enabled:item.enabled}:{}),...(auto?{auto}:{})};
 }).filter(Boolean);
 return url||heading||buttons.length?{url,heading,buttons}:null;
}
/** @description Sanitize one hand-back record including optional bounded WaitSeen evidence. Pure. */
function handBackOf(item){
 const seen=seenOf(item?.seen);
 return {reason:words(item?.reason,40),text:words(item?.text,500),at:words(item?.at,40),endedAt:words(item?.endedAt,40),...(seen?{seen}:{})};
}
/** @description Latest valid WaitSeen entry across a list of hand-backs (handles both newest-first work rows and chronological receipts). Pure. */
function latestSeenOf(items,newestFirst=false){
 const entries=list(items,60);
 let best=null,bestTime=-Infinity;
 for(let i=0;i<entries.length;i+=1){
  const item=entries[i],s=seenOf(item?.seen);if(!s)continue;
  const t=Date.parse(item?.at||'');
  if(Number.isFinite(t)){if(!best||t>bestTime||(t===bestTime&&!newestFirst)){best=s;bestTime=t;}}
  else if(!best||(!Number.isFinite(bestTime)&&!newestFirst)){best=s;}
 }
 return best;
}
/** @description Latest valid WaitSeen across a work row, optional answer data, and the existing run record. Pure. */
const bestSeen=(row,data,run)=>latestSeenOf(data?.handBacks,false)||seenOf(row?.apply?.reason?.seen)||latestSeenOf(row?.apply?.handBacks,true)||seenOf(run?.live?.reason?.seen)||latestSeenOf(run?.live?.handBacks,true)||seenOf(run?.lastSeen)||null;

/**
 * @description One page's line: "My Experience: 2 fixed, 1 added". @param {object} page {label, fixed, filled, added, deleted, answered}
 * @returns {string} The line, or '' for a page nothing was done on.
 */
function pageLine(page){
 const done=Object.entries(PAGE_WORDS).filter(([key])=>Number.isSafeInteger(page?.[key])&&page[key]>0).map(([key,word])=>page[key]+' '+word);
 return words(page?.label,80)&&done.length?words(page.label,80)+': '+done.join(', '):'';
}
/**
 * @description What the job page shows of a run in progress, from the work row's `apply` record.
 * @param {object} row The kernel's work row. @returns {{status:string,live:object}}
 */
function live(row){
 const apply=row.apply&&typeof row.apply==='object'?row.apply:{},state=words(apply.state,40),reason=REASONS[apply.reason?.kind]?apply.reason.kind:null;
 const pages=list(apply.pages,20).map(pageLine).filter(Boolean);
 const status=row.state==='queued'?'queued':state==='ready'?'ready':state==='waiting_for_you'||reason?'waiting':'running';
 const line=status==='queued'?'Waiting for your computer':status==='ready'?'Ready for you to submit':reason?REASONS[reason]
  :state==='opening'?'Opening the form':state==='uploading'?'Uploading your résumé':state==='confirming'?'Career pressed Submit; waiting for the employer’s confirmation'
  :words(apply.page?.label,80)||'Filling in the form';
 const cards=(Array.isArray(apply.cards)?apply.cards:[]).filter(id=>typeof id==='string'&&/^apply-[a-f0-9]{32}$/.test(id)).slice(0,20);
 const seen=seenOf(apply.reason?.seen),handBacks=list(apply.handBacks,20).map(handBackOf).filter(item=>item.reason||item.text||item.seen);
 return {status,live:{line,reason:reason?{kind:reason,text:words(apply.reason.text,2000),...(seen?{seen}:{})}:null,page:words(apply.page?.label,80),pages,ready:words(apply.ready,600)||null,...(cards.length?{cards}:{}),...(handBacks.length?{handBacks}:{})}};
}
const MONTH_NAMES=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
/**
 * @description The month a kept answer gives for a year the record holds: 2012-05, 05/2012, 5, May or May 2012. A
 * value that names another year gives none. @param {*} value The answer. @param {string} year The recorded year. @returns {string|null} YYYY-MM.
 */
function monthOf(value,year){
 const text=words(value,40).toLowerCase(),named=MONTH_NAMES.findIndex(name=>new RegExp('^'+name+'[a-z]*\\.?(?:,?\\s+(\\d{4}))?$').test(text));
 const iso=/^(\d{4})-(\d{1,2})$/.exec(text),us=/^(\d{1,2})\/(\d{4})$/.exec(text),bare=/^(\d{1,2})$/.exec(text);
 const [y,m]=iso?[iso[1],+iso[2]]:us?[us[2],+us[1]]:bare?[year,+bare[1]]:named>=0?[(text.match(/\d{4}/)||[year])[0],named+1]:[null,0];
 return y===year&&m>=1&&m<=12?year+'-'+String(m).padStart(2,'0'):null;
}
/**
 * @description Check one kept month against the role it names: the record must hold that date as a year alone.
 * @param {object} run The run (its private role links). @param {object} item {slot:"role.N.start|end", value}
 * @returns {object|null} The main-résumé edit, or null when the record does not hold a year alone there.
 */
function monthEdit(run,item){
 const slot=/^role\.(\d{1,2})\.(start|end)$/.exec(item.slot||''),link=slot&&run.links?.[Number(slot[1])-1];if(!link)return null;
 const before=link[slot[2]],recorded=packet.recordedDate(before),value=/^\d{4}$/.test(recorded||'')?monthOf(item.value,recorded):null;
 if(!value)return null;
 return {op:'set',field:'role',roleIndex:link.roleIndex,roleTitle:link.title,...(link.org?{roleOrg:link.org}:{}),key:slot[2],before,value,
  summary:(slot[2]==='start'?'Start':'End')+' month you gave on an application card'};
}
/**
 * @description Write back what the person kept on this run's question cards, once per card: an answer goes to Saved
 * answers, a slot's month to the role. Entries of another run are not this run's. @param {string} dir @param {object} run
 * @param {object[]} kept The kernel card route's kept entries. @param {object} writers {month(edit)} @returns {Promise<object[]>} The handled cards.
 */
async function keepCards(dir,run,kept,writers){
 const handled=[...(run.keptCards||[])],seen=new Set(handled.map(item=>item.card));
 for(const item of list(kept,100)){
  if(!/^apply-[a-f0-9]{32}$/.test(item.id||'')||seen.has(item.id)||item.run!==run.id)continue;
  let result='skipped';
  if(item.slot){const edit=monthEdit(run,item);result=edit?(await writers.month(edit)?'kept':'refused'):'skipped';}
  // The job it was answered for: a written or pay answer is sent again only to the jobs it was given or approved for.
  else result=answers.keep(dir,[{...item,postingId:run.postingId,employer:run.company||''}])?'kept':'skipped';
  handled.push({card:item.id,kind:item.slot?'month':'answer',result,at:new Date().toISOString()});seen.add(item.id);
 }
 return handled.slice(-200);
}
/**
 * @description The id the kernel gives the card of one question of one run (crates/api/src/apply_cards.rs card_id):
 * apply- and the first 16 bytes of the SHA-256 of "apply-card", the run and the question id, unit-separated.
 * @param {string} run The approval's run (the input's intentId). @param {string} questionId Career's question id.
 * @returns {string} apply-<32 hex>
 */
const cardId=(run,questionId)=>'apply-'+crypto.createHash('sha256').update(`apply-card\u001f${run}\u001f${questionId}`).digest('hex').slice(0,32);
/**
 * @description What an ended attempt's answer says the person kept on its question cards, in the shape of the kernel
 * card route's kept entries, so keepCards writes it as it writes the job page's. Only a card the person answered with Keep. The
 * answer names a card's question by its words; its id is the question id an entered value was filled from
 * (card:question:<id>) whose card id the kernel derives from this run and that id, else the question id the kernel
 * names with the question (questionId) when it derives this run's card id too: a card of another run never matches,
 * and a card no entered value names and the kernel names no question for (a month, which fills the record) is not taken.
 * @param {object} run The run. @param {object} data The accepted answer's data. @returns {object[]} The kept entries.
 */
function keptOf(run,data){
 const named=new Map();
 for(const item of list(data?.changes,400)){
  const found=CARD_SOURCE.exec(item.from||''),card=found&&cardId(run.id,found[1]);
  if(card&&!named.has(card))named.set(card,{questionId:found[1],at:words(item.at,40)});
 }
 // A kept answer the attempt never typed (it paused waiting on another card) is banked by the
 // question id the kernel names with it, only when that id gives this run's card its own id.
 const own=item=>typeof item.questionId==='string'&&/^question:[a-f0-9]{64}$/.test(item.questionId)&&cardId(run.id,item.questionId)===item.card;
 const idOf=item=>named.get(item.card)||(own(item)?{questionId:item.questionId,at:''}:null);
 return list(data?.questions,100).filter(item=>item.keep===true&&typeof item.answer==='string'&&item.answer.trim()&&idOf(item))
  .map(item=>({id:item.card,run:run.id,questionId:idOf(item).questionId,question:words(item.text,500),value:item.answer,answeredAt:idOf(item).at}));
}
/** @description The attempts whose end Career has read for kept answers. @param {object} run @returns {number[]} */
const bankedOf=run=>Array.isArray(run.bankedAttempts)?run.bankedAttempts:[];
/** @description Those attempts with this one. @param {object} run @param {number} n @returns {number[]} */
const readTo=(run,n)=>[...new Set([...bankedOf(run),n])];
/**
 * @description Bank what the person kept on one ended attempt's cards into Saved answers with Career's own writers
 * (keepCards: once per card, the ledger the job page's Keep shares), and mark the attempt read. A refusal (Saved
 * answers full or unreadable) is logged and leaves the cards for the job page; it never stops the run's end being kept.
 * @param {string} dir The person's store. @param {string} id The run. @param {number} n The attempt. @param {object|null} data
 * The attempt's verified answer data, or null when it has none. @param {object} writers Career's own writers.
 * @returns {Promise<{keptCards:object[],bankedAttempts:number[]}>} The run's patch.
 */
async function bank(dir,id,n,data,writers){
 const run=runs.get(dir,id);let keptCards=run.keptCards||[];
 try{const kept=data?keptOf(run,data):[];if(kept.length)keptCards=await keepCards(dir,run,kept,writers);}
 catch(error){logger.error({err:error,runId:id,attempt:n},'apply run kept answers not banked; left for the job page');}
 if(data&&!bankedOf(run).includes(n))await bookRecordAnswers(dir,run,data,writers);
 return {keptCards,bankedAttempts:readTo(run,n)};
}
/** A card the record answered while the form was open, as the kernel's record says it (apply_evidence.rs question: from record:<rule>). */
const FROM_RECORD=/^record:([a-z0-9-]{1,64})$/;
/**
 * @description What the form's own question to Career kept before it answered, kept now that it reads only: each card of
 * one ended attempt the record or Saved answers answered while the form was open goes under Answers to review's Answered
 * automatically (answeredLive, the person sees and can change it) and into the question bank (remember), by the id its card
 * names (career-answers-kinds exactId). A box of a block (no field kind of its words gives its card's id), a check and a
 * month are never kept. Where an answer came from (a pay answer's range) is the record's own words for it again, from
 * Career's writers (why). Answers to review and the bank are required at call time: they read this module. Never throws.
 * @param {string} dir The person's store. @param {object} run @param {object} data The attempt's verified answer data.
 * @param {{why?:Function}} [writers] Career's own writers. @returns {Promise<number>}
 */
async function bookRecordAnswers(dir,run,data,writers={}){
 let kept=0;
 const kinds=require('./career-answers-kinds'),review=require('./career-answers-review'),questionBank=require('./career-apply-question-bank');
 for(const item of list(data?.questions,100)){
  const rule=FROM_RECORD.exec(item.from||'')?.[1],text=words(item.text,500),value=typeof item.answer==='string'?item.answer.trim():'';
  const id=rule&&text&&value?kinds.exactId(run.id,item.card,text):'';if(!id)continue;
  try{
   const source=rule.startsWith('saved-answer')||rule.startsWith('bucket-')?'saved':'record',why=source==='record'&&typeof writers.why==='function'?await writers.why(text,rule):'';
   const opts=context.options(item.options);
   if(await review.answeredLive(dir,{text,options:opts,ids:[id],...(item.multiple===true?{multiple:true}:{})},{value,rule,source,...(why?{why}:{})}))kept+=1;
   questionBank.remember(dir,[{id,text,options:opts,type:kinds.kindOfId(text,id)}],run.postingId,run.company);
  }catch(error){logger.error({err:error,runId:run.id},'an answer the record gave while the form was open was not kept');}
 }
 return kept;
}
/**
 * @description Read once each attempt of the person's runs that ended before Career banked kept answers itself (its
 * end recorded, its answer never read for them), newest first and at most three a sync, and bank what the person kept on
 * its cards. An answer the kernel no longer gives is not asked for again. Never throws.
 * @param {string} dir The person's store. @param {object} tickets The package ticket port. @param {object} writers
 * Career's own writers. @returns {Promise<void>}
 */
async function bankEarlier(dir,tickets,writers){
 try{
  const due=[];
  for(const run of Object.values(runs.read(dir).runs)){
   if(!ID.test(run.nativeTicketId||''))continue;
   for(const attempt of run.attempts)if(ID.test(attempt.workId||'')&&!bankedOf(run).includes(attempt.n)&&(attempt!==run.attempts.at(-1)||ENDED.includes(run.status)))due.push({run,attempt});
  }
  due.sort((a,b)=>String(b.run.updatedAt).localeCompare(String(a.run.updatedAt))||b.attempt.n-a.attempt.n);
  for(const {run,attempt} of due.slice(0,EARLIER_PER_SYNC)){
   let data=null;
   try{const accepted=await tickets.getAcceptedWork(run.nativeTicketId,attempt.workId);if(accepted)data=acceptedAnswer(run,attempt,accepted).data;}
   catch(error){logger.error({err:error,runId:run.id,attempt:attempt.n},'earlier apply attempt unreadable; its kept answers are left for the job page');}
   runs.update(dir,run.id,await bank(dir,run.id,attempt.n,data,writers));
  }
 }catch(error){logger.error({err:error},'earlier apply attempts not banked');}
}
/** @description Keep one picture's exact bytes, refused unless they are a PNG of the recorded digest. @returns {string} Its file name. */
function keepPicture(dir,name,evidence,hash){
 const bytes=Buffer.from(evidence?.base64||'','base64');
 if(!HASH.test(hash||'')||bytes.length>MAX_PICTURE||bytes.length!==evidence?.byteLength||!bytes.subarray(0,8).equals(PNG)||queue.digest(bytes)!==hash||evidence.sha256!==hash)
  fail('evidence_invalid','A picture from this application could not be verified.');
 const file=path.join(dir,name);
 if(fs.existsSync(file)){const stat=fs.lstatSync(file);if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1||queue.digest(fs.readFileSync(file))!==hash)fail('evidence_changed','A kept picture changed.');}
 else fs.writeFileSync(file,bytes,{mode:0o600,flag:'wx'});
 return name;
}
/**
 * @description Keep every picture an ended attempt reports, each fetched by its exact name and checked against its digest.
 * @returns {Promise<object[]>} [{n, attempt, file, sha256, page, at}]
 */
 async function retainPictures(dir,run,n,data,tickets,workId){
 const kept=[];
 for(const [index,item] of list(data.pictures,MAX_PICTURES).entries()){
  if(!/^(?:page|review|assess)-\d{1,3}\.png$/.test(item.artifact||''))fail('evidence_invalid','A picture from this application could not be verified.');
  const evidence=await tickets.getAcceptedArtifact(run.nativeTicketId,workId,item.artifact);
  if(evidence?.name!==item.artifact)fail('evidence_invalid','A picture from this application could not be verified.');
  const file=keepPicture(dir,'apply-'+run.id+'-a'+n+'-'+item.artifact,evidence,item.sha256);
  kept.push({n:index+1,attempt:n,file,sha256:item.sha256,page:words(item.page,80),at:words(item.at,40)});
 }
 return kept;
}
/** @description A question of an attempt as its receipt keeps it: its words, answer, source and card, the words around it on the form, and the options its card listed. */
function asked(item){
 const about=context.about(item.about),options=context.options(item.options);
 return {text:words(item.text,500),answer:words(item.answer,500),from:words(item.from,120),...(/^apply-[a-f0-9]{32}$/.test(item.card||'')?{card:item.card}:{}),
  ...(about?{about}:{}),...(options.length?{options}:{}),...(item.multiple===true?{multiple:true}:{})};
}
const change=item=>({page:words(item.page,80),label:words(item.label,200),group:words(item.group,120),before:words(item.before,500),after:words(item.after,500),from:words(item.from,120)});
/**
 * @description The receipt of one ended attempt, appended to the job's apply-receipt.json (or the run's own file when the
 * job has no folder). @returns {string} Its path relative to the person's store.
 */
function writeReceipt(dir,run,n,answer,pictures,folder){
 const data=answer.data,input=runs.snapshot(dir,run.id,n);
 const attempt={n,outcome:answer.outcome,endedAt:new Date().toISOString(),reason:words(data.reason,500),
  documents:input.task.documents.map(({id,name,sha256})=>({id,name,sha256})),
  uploads:list(data.uploads,10).map(item=>({document:words(item.document,40),field:words(item.field,200),page:words(item.page,80),name:words(item.name,200),size:Number.isSafeInteger(item.size)?item.size:null,sha256:HASH.test(item.sha256||'')?item.sha256:null})),
  changes:list(data.changes,400).map(change),questions:list(data.questions,100).map(asked),
  handBacks:list(data.handBacks,60).map(handBackOf),
  handed:list(data.handed,60).map(item=>({field:words(item.field,200),words:words(item.words,300)})).filter(item=>item.field||item.words),
  pictures:pictures.map(({file,sha256,page})=>({file,sha256,page})),notes:(Array.isArray(data.notes)?data.notes:[]).slice(0,20).map(note=>words(note,300)).filter(Boolean)};
 const target=folder||dir,name=folder?'apply-receipt.json':'apply-'+run.id+'-receipt.json',file=path.join(target,name);
 let receipt={version:1,runId:run.id,postingId:run.postingId,site:run.site,attempts:[]};
 try{const old=JSON.parse(fs.readFileSync(file,'utf8'));if(old?.runId===run.id&&Array.isArray(old.attempts))receipt=old;}
 catch(error){if(error.code==='ENOENT')receipt.attempts=[];else if(error instanceof SyntaxError)logger.error({err:error,runId:run.id},'apply receipt unreadable; written again from this attempt');else throw error;}
 receipt.attempts=receipt.attempts.filter(item=>item.n!==n).concat(attempt).sort((a,b)=>a.n-b.n);
 fs.writeFileSync(file,JSON.stringify(receipt,null,2)+'\n',{mode:0o600});
 return path.relative(dir,file);
}
/**
 * @description An attempt's accepted answer, refused unless it is this run's intent, this attempt and its request digest.
 * @returns {object} The answer.
 */
function acceptedAnswer(run,attempt,accepted){
 let answer;try{answer=JSON.parse(accepted?.answer);}catch{fail('result_invalid','The application’s result could not be verified.');}
 if(answer?.version!==2||answer.intentId!==run.id||answer.attempt!==attempt.n||answer.requestDigest!==attempt.requestDigest||!OUTCOMES[answer.outcome]
   ||!answer.data||typeof answer.data!=='object')fail('result_mismatch','The application’s result differs from what you approved.');
 if(CONFIRMED.includes(answer.outcome)&&(!HASH.test(answer.data.confirmation?.sha256||'')||answer.data.confirmation.artifact!=='confirmation.png'||!words(answer.data.confirmation.text)))
  fail('result_invalid','The employer’s confirmation is incomplete.');
 return answer;
}
/** @description The patch for an ended attempt: its pictures, receipt, kept cards, and for Submitted by you the verified confirmation. */
async function ended(dir,run,attempt,row,tickets,writers){
 const accepted=await tickets.getAcceptedWork(run.nativeTicketId,row.id);if(!accepted)fail('result_unavailable','The application’s result is not available yet.',503);
 const answer=acceptedAnswer(run,attempt,accepted),data=answer.data,pictures=[...(run.pictures||[]).filter(item=>item.attempt!==attempt.n),...await retainPictures(dir,run,attempt.n,data,tickets,row.id)];
 const lastSeen=bestSeen(row,data,run);
 const patch={status:OUTCOMES[answer.outcome],reason:words(data.reason,500),pictures,live:null,pressedByCareer:answer.outcome==='submit_not_seen',...(lastSeen?{lastSeen}:{})};
 patch.receiptFile=writeReceipt(dir,run,attempt.n,answer,pictures.filter(item=>item.attempt===attempt.n),writers.folder());
 if(CONFIRMED.includes(answer.outcome)){
  patch.submittedBy=answer.outcome==='submitted_by_career'?'career':'you';
  const evidence=await tickets.getAcceptedArtifact(run.nativeTicketId,row.id,'confirmation.png');
  if(evidence?.name!=='confirmation.png')fail('evidence_invalid','The employer’s confirmation could not be verified.');
  patch.confirmationFile=keepPicture(dir,'apply-'+run.id+'-confirmation.png',evidence,data.confirmation.sha256);
  patch.confirmationSha256=data.confirmation.sha256;patch.confirmationText=words(data.confirmation.text);patch.submittedAt=run.submittedAt||new Date().toISOString();
  await writers.recordSubmitted({...run,...patch,workId:row.id},path.join(dir,patch.confirmationFile));
 }
 // What the person kept on this attempt's cards is banked here, after its end is kept, with no page open.
 return {...patch,...await bank(dir,run.id,attempt.n,data,writers)};
}
/** @description Extract the kernel's own words for how a completed ticket without a v2 receipt ended. */
function kernelEndReason(row,ticket,run){
 const raw=[row?.apply?.reason?.text,row?.reason,row?.error,row?.summary,ticket?.reason,ticket?.error,ticket?.summary,ticket?.result,run?.live?.reason?.text,run?.live?.line]
  .map(value=>words(typeof value==='string'?value:'',500)).find(Boolean);
 return raw||'This application ended in the background without a final receipt. Check your Chrome window or the employer’s site before trying again.';
}
/**
 * @description A run whose ticket ended while its work cannot be read (a Stop while the run waited on the person leaves the
 * work completed with no answer, or gone; a kernel-ended completed ticket leaves no v2 receipt): the run ends with its
 * ticket, carrying the kernel's own words, so the job never stays stuck in waiting and can be approved again.
 * @param {string} dir The person's store. @param {string} id The run. @param {object} run The run's record.
 * @param {object} tickets The package ticket port. @param {Error} error What the read said. @param {object|null} [row]
 * @returns {Promise<object|null>} The run as its owner reads it, or null when the ticket has not ended.
 */
async function endedWithTicket(dir,id,run,tickets,error,row=null){
 logger.error({err:error,runId:id,ticketId:run.nativeTicketId},'apply run work read failed');
 const ticket=typeof tickets.getTicket==='function'?await tickets.getTicket(run.nativeTicketId).catch(()=>null):null;
 const state=String(ticket?.status||ticket?.state||''),last=run.attempts.at(-1),bankedAttempts=last?readTo(run,last.n):bankedOf(run),lastSeen=bestSeen(row,null,run);
 if(state==='cancelled'){runs.update(dir,id,{bankedAttempts,...(lastSeen?{lastSeen}:{})});return runs.publicRun(stopping().kernelStop(dir,id));}
 if(state==='failed')return runs.publicRun(runs.update(dir,id,{status:'failed',live:null,reason:'Your computer stopped before the form reached Review. Nothing was submitted.',bankedAttempts,...(lastSeen?{lastSeen}:{})}));
 if(state==='completed')return runs.publicRun(runs.update(dir,id,{status:'failed',live:null,reason:kernelEndReason(row,ticket,run),bankedAttempts,...(lastSeen?{lastSeen}:{})}));
 return null;
}
/**
 * @description Bring a run's record up to what the kernel holds for its current attempt, banking what the person kept
 * on the cards of an attempt that ended, then read the person's earlier ended attempts not yet read for kept answers
 * (bankEarlier). Reads the kernel only; it never starts, repeats or presses anything. @param {string} dir The person's
 * store. @param {string} id The run. @param {object} tickets The package ticket port.
 * @param {{month:Function,recordSubmitted:Function,folder:Function}} writers Career's own writers.
 * @returns {Promise<object>} The run as its owner reads it.
 */
async function sync(dir,id,tickets,writers){
 const now=await syncRun(dir,id,tickets,writers);
 await bankEarlier(dir,tickets,writers);
 return now;
}
async function syncRun(dir,id,tickets,writers){
 const run=runs.get(dir,id),attempt=run.attempts.at(-1);
 // Only the latest attempt is read: one published but not started yet (a Go on whose start was refused) leaves the run
 // as it is, and an attempt that ended (paused included) is read once; Go on starts the next, which moves the run on again.
 if(!run.nativeTicketId||!attempt?.workId||ENDED.includes(run.status))return runs.publicRun(run);
 let rows;
 try{rows=await tickets.getTicketWork(run.nativeTicketId);}
 catch(error){const gone=await endedWithTicket(dir,id,run,tickets,error);if(gone)return gone;throw error;}
 if(!Array.isArray(rows)||rows.length>MAX_ROWS)fail('native_binding_changed','The application has unexpected work references.');
 const row=rows.find(item=>item?.id===attempt.workId);
 if(!row){const gone=await endedWithTicket(dir,id,run,tickets,Error('apply run work missing'));return gone||runs.publicRun(run);}
 if(row.executor!==EXECUTOR)fail('native_binding_changed','The application’s work reference changed.');
 let patch;
 if(row.state==='completed'){
  try{patch=await ended(dir,run,attempt,row,tickets,writers);}
  catch(error){const gone=await endedWithTicket(dir,id,run,tickets,error,row);if(gone)return gone;throw error;}
 }
 // A cancelled work is the person's Stop (the kernel's confirmed cancel is made only in their own session): the run ends with true
 // words (never "Nothing was submitted" for one set to press Submit) and the job is held for them (career-apply-stop.js kernelStop).
 else if(row.state==='cancelled'){const lastSeen=bestSeen(row,null,run);runs.update(dir,id,{bankedAttempts:readTo(run,attempt.n),...(lastSeen?{lastSeen}:{})});return runs.publicRun(stopping().kernelStop(dir,id));}
 else if(['failed','unknown'].includes(row.state)){const lastSeen=bestSeen(row,null,run);patch={status:'failed',live:null,bankedAttempts:readTo(run,attempt.n),...(lastSeen?{lastSeen}:{}),
  reason:'Your computer stopped before the form reached Review. Nothing was submitted.'};}
 else{const now=live(row),lastSeen=bestSeen(row,null,run);patch={status:now.status,live:now.live,...(lastSeen?{lastSeen}:{})};}
 return runs.publicRun(runs.update(dir,id,patch));
}
/** @description The Stop module, read at call time: it reads modules that read this one. */
const stopping=()=>require('./career-apply-stop');
module.exports={EXECUTOR,pageLine,live,seenUrl,seenOf,handBackOf,monthOf,monthEdit,keepCards,cardId,keptOf,acceptedAnswer,sync};
