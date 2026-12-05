/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.79.0, Answers to review (the owner, 2026-11-27, about written questions on applications: "there should be an option to have that automated without review but i would like to review them for now.. so when we have those there will need to have an approval page"; design career-self-improving-applications-2026-11-27 part 4): the questions the person's jobs stopped on that only they, or a draft from their record, can answer, kept in their own store (answers-review.json, at most 200). A question is learned from Career's own records with no page open (a run waiting on question cards says them in its waiting words; an ended run's receipt lists the cards nobody answered, each with the id the run looks up; a job skipped, stopped or stepped past while it waited keeps the words) and from the waiting cards the person's own page reads from the kernel. Only a job's latest run counts, and a job applied, removed or gone counts none. Each question is one entry across employers (career-answers-kinds key): its exact words, its kind (written, plain or check), the options its card listed, the ids it is known by, its state (open, answered, skipped) and the answer it was given. What the engine drafted is read from answer-drafts.json, which only the engine writes. view() is read-only and is what GET answers; refresh(), decide() and skip() write under one lock.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Career 1.79.1 (the owner, 2026-11-28: 29 open items, many of them questions his record answers): each question is offered to the person's Saved answers and record first, for each job waiting on it (settledOf over lib/career-answers-settle.js and each job's person view), on refresh and whenever the list is read. A question they settle for every waiting job is shown under Answered automatically with its answer (each job's when they differ) and Change answer, and refresh keeps it answered from the record (how: record); one they settle for some jobs is open only to the others, and only those count as held up. refresh says which jobs it settles: one that ended waiting goes back in Fill in several once every question it waits on is settled or answered (a job a month card holds stays), with the ids its cards named for the question bank, and a card still waiting is said back for the page to answer. A job that went back with the same answer twice and stopped on it again is the person's to answer, for the record's answers too, so the count is kept when a saved answer's question opens again; a record answer a new job's record does not settle opens the question again. A written question nothing settles is drafted (and, with the switch on, answered) for the jobs it holds up only.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Career 1.79.3 (Roger's Chainguard Greenhouse run, 2026-11-27): a code card (the kernel's card for a code a site sent after Career's Submit, `ask.code`) is never learned as a question: its answer is a code, which nothing keeps. The page shows code cards on their own and never hands them in; one handed in anyway is passed over.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.3 (the owner's Answers to review, 2026-11-28: 101 open questions). A list of check boxes is one question: each job keeps its questions in the order its run asked them, with the field kind each one's id names (a receipt's card, or the open cards of a waiting run), and the job's lists are settled once (career-apply-record-groups settleAll), so each choice takes its list's answer; a job that goes back says its lists back with the choices, for the question bank. A question a saved answer answers in other words is settled from it too and said back for the bank. The put-back limit counts only a run that went with the answer: a job that went back twice and stopped again on the question is the person's only when its latest run's packet held an answer to that question (the owner's packets held 200 answers, Saved answers first, and the record's answers to three employers' questions were cut, so nine questions his record answers were his again after two put-backs that never carried them). A packet that cannot be read counts as carried.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | A newer approval now replaces a paused run (career-apply-runs REPLACED), and the newer run became the job's latest with nothing asked, so the questions the paused run raised left Answers to review until the newer run stopped on them again. A job's questions are now its latest run's, or, while that approval has not started on the computer, those of the run it replaced (askingRun, following replaces back through approvals that never started); the put-back limit reads that run's packet. Such a question holds its job only while it is not answered: answered, the newer approval takes the answer before its first start in Fill in several (career-apply-routes refreshAnswers), and the job is not given it back again on each refresh.
 * 6 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.7 (the sent-answers audit, 2026-11-28: an essay kept on one application was sent again on another without the owner's review; he reviews written answers himself): a written answer is sent only for a job the person approved it for. An answer kept here keeps the jobs it was approved or given to (career-apply-answers saveReviewed `jobs`); a written or pay saved answer settles only those jobs (career-apply-written.js forJob), and with Answer written questions without my review off, a written question answered for other jobs is open again when a job it was not approved for waits on it, so the person approves it for that job too; a pay answer the same, whatever the switch.
 * 7 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.8 (the owner, 2026-11-28, Zone 5 Technologies' four questions his record answers): answeredLive() keeps a question the kernel's run met and the person's record or Saved answers answered while the form was open (POST /apply-settle, lib/career-apply-settle.js) as answered automatically from the record (how: record, with where it came from and the rule), so Answered automatically lists it with Change answer though no job waits on it; a question the person answered keeps their answer, and a check or a month card is never kept. The questions kept stay at most 200, and the oldest answered from the record go first, so an open question is never pushed out by them.
 * 8 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.9: an answer the record gives keeps the rule's words for where it came from (why: a pay answer says which range the employer lists, and how Career chose its figure, career-apply-salary.js), each job's when they differ, and the page is given them, so Answered automatically says "From the range <employer> lists ..." under a pay answer (one answered while the form was open, answeredLive, keeps them too); a pay question is marked perJob, since a changed pay answer goes to its own jobs only (1.80.7).
 * 9 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.12 (the owner, 2026-11-29: "What did you get when you cracked the code?.. so i need more context.. i can't update answers if I dont have the context of the question"): each question the page shows carries its context (career-answers-context.js). Each job waiting on it carries its posting's address (the job's row) and its application form's (the address its run was approved for); the words around the question on that employer's form, as the kernel's card (ask.about, kept with the card a page handed in) and the run's receipt (about, kept by career-apply-sync) say them: the form's page, the heading above the question, its group and the field's help words; the field kind its question id names and whether its card took several choices; and the posting's own words where the question appears in it, read from each job's posting text (deps.postings) when the list is read. The question says what its answer box takes (takes), and a receipt that lists a card's options gives the question its options. A check is what career-answers-check.js says, now a challenge to find or crack a hidden code or a puzzle "to continue" too (Lithic's question): a question kept as another kind that is now a check is one when read, an answer the record or a draft gave it dropped; it is never drafted or answered from the record or Saved answers, and decide() takes a person's answer to one only while a job waits on its card on the computer, since only they can do it, on the employer's page.
 * 10 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.15 (the quality plan of 2026-11-30, item 1: Samsara's job stopped on three questions, the owner had answered one of them, and every refresh put the job back for that one, so it stopped on the same three again, four times). A job goes back in Fill in several only when every question its latest run stopped on is settled by the same matching the form's own question to Career uses (lib/career-answers-settle.js, career-answers-meaning.js) or answered and going back with it: a job still waiting on any other question, on a box of one block of its form's history section (the kernel's id for it is the block's, not its words', so only the form can answer it by the block's place), or on a month card stays, and is said so (held: questions_waiting). A job whose newer run stopped on exactly the questions it last went back with is never put back on them again (same_questions): those questions are the person's for that job. Each put-back keeps the job's questions (back, at most 300 jobs). An answer the person approves (decide) and every refresh put back only such jobs (ready, backOf). An answer the person approved here before Career kept an approval's jobs (before 1.80.7), which names none and so went to no job since, is given the jobs it went back to Fill in several with (its put-back count; career-apply-answers attachJobs), so the essays approved for one job answer that job and no other. Every settle hands the matching each job's employer and job and the model's judgements of which questions are the same (career-answers-meaning.js judged), and a refresh names the pairs worth judging (matchable).
 * 11 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.16 (the quality plan of 2026-11-30, item 3, "each question shown once": 61 questions came to the owner across 85 job-question pairs as 120 cards, about 50 by meaning). view() groups the open plain questions by meaning (career-answers-groups.js over 1.80.15's matching and scopes, with the specialist's judgements): one card per question, its lead wording first, every job it holds under it with its own context (a job asked in other words says them, and its posting's words are found by them), the other wordings with their choices (also), and the count of questions waiting is the count of cards. A written or pay question (its answer is each job's), a question about one employer itself across employers, a check and a box of a block of a repeated section are never grouped. decide() takes the group's other wordings (also, at most twenty): each one still waiting and still one question with the approved one gets the answer in its own choices, is kept as the saved answer to its own words with its own jobs, and is answered; one whose list has no such choice, or that changed, is said back (missed) and stays the person's. refresh() names the pairs of open questions worth the specialist's judgement of whether they are one question (career-answers-groups wanted), beside the pairs it already names.
 * 12 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.17 (the quality plan of 2026-11-30, item 4, AI question analysis): every settle also reads Career's kept reading of the person's record (career-answers-analysis.js reader), so a question one of his own answers states outright is answered automatically with the words it came from. A plain question nothing settles shows the reading's inference, when every job it waits on has the same one, as a one-press draft (the answer, the record lines it rests on and how it was read), never typed before he approves it; approved, it is kept in Saved answers like any answer of his and reused by meaning. A refresh names the questions worth reading (analysable: the reading's own unasked(), at most six, none on its never-list), for the routes to ask Career's specialist about in the background.
 * 13 | maintainer@emeraldcoastsystemsgroup.com | Career 1.81.0: integrates the general answer bucket (career-answers-bucket.js) into settling, saving, and refresh draining; preserves verbatim options and multiple flag; adds general canonical question framing and grounded dropdown proposal (preselected option + 1-line reason, null when ungrounded); supports multi-select decisions (values[]).
 */
'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {createChildLogger}=require('@/shared/logger');
const queue=require('./career-submission-queue'),runs=require('./career-apply-runs'),batch=require('./career-apply-batch'),answers=require('./career-apply-answers');
const {cardId}=require('./career-apply-sync'),kinds=require('./career-answers-kinds'),settle=require('./career-answers-settle'),groups=require('./career-apply-record-groups');
const written=require('./career-apply-written'),context=require('./career-answers-context'),meaning=require('./career-answers-meaning'),grouping=require('./career-answers-groups'),analysis=require('./career-answers-analysis'),bucket=require('./career-answers-bucket');
const logger=createChildLogger({module:'career-answers-review'});
const FILE='answers-review.json',DRAFTS='answer-drafts.json',LOCK='answers-review.lock';
const MOST=200,MAX_IDS=16,MAX_JOBS=20,MAX_BYTES=768*1024,MAX_RECEIPT=4*1024*1024,MAX_INPUT=1024*1024,LOCK_MS=60000,MAX_ANSWER=2000;
/** A draft asked for this long ago with nothing back is asked again; a question is drafted at most three times. */
const ASK_AGAIN_MS=10*60*1000,MAX_DRAFT_TRIES=3;
/** How many times the same job goes back with the same saved answer before the question is the person's again. */
const MAX_REUSE=2;
/** How many times at most, even when no run it went back in carried the answer (a packet with no room left for it). */
const MAX_PUT_BACK=MAX_REUSE+2;
/** @description Whether the form kept asking: the job went back MAX_REUSE times and its latest run carried the answer, or MAX_PUT_BACK times whatever it carried. */
const keptAsking=(job,question,reuse,carried)=>!job.live&&((reuse[job.postingId]||0)>=MAX_PUT_BACK||(reuse[job.postingId]||0)>=MAX_REUSE&&carried(job,question));
const GONE=new Set(['applied','interview','offer','rejected','dismissed']);
const ENDED=new Set(['paused','stopped','failed']);
const KEY=/^k:[a-f0-9]{32}$/,ID=/^question:[a-f0-9]{64}$/,CARD=/^apply-[a-f0-9]{32}$/,RUN=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const STATES=new Set(['open','answered','skipped']),HOW=new Set(['approved','edited','own','automatic']);
const fail=(code,message,status=409)=>{throw new queue.SubmissionError(code,message,status);};
const iso=now=>new Date(now).toISOString();
const words=(value,limit=300)=>typeof value==='string'?value.replace(/[\u0000-\u001f\u007f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,limit):'';
/** @description An answer's words: lines kept, other control characters and edge spaces dropped. @param {*} value @returns {string} */
const answerWords=value=>typeof value==='string'?value.replace(/\r\n?/g,'\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g,' ').trim():'';

/** @description One JSON file of the person's store, or null when it is missing; a link, a shared or oversized file is refused. */
function readJson(dir,name,limit){
 const file=path.resolve(dir,name),inside=path.relative(dir,file);
 if(!inside||inside.startsWith('..')||path.isAbsolute(inside))fail('review_unavailable','Answers to review are unavailable.',503);
 let stat;try{stat=fs.lstatSync(file);}catch(error){if(error.code==='ENOENT')return null;throw error;}
 if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1||stat.size>limit)fail('review_unavailable','Answers to review are unavailable.',503);
 return JSON.parse(fs.readFileSync(file,'utf8'));
}
/** @description Whether a stored question is whole. @param {object} item @returns {boolean} */
const valid=item=>KEY.test(item?.key||'')&&kinds.clean(item.text)&&['written','plain','check'].includes(item.kind)&&STATES.has(item.state)
 &&Array.isArray(item.ids)&&Array.isArray(item.options);
/**
 * @description A question kept as another kind that is now a check (career-answers-check.js) is one: an answer the record
 * or a draft gave it is dropped, as nothing of Career's answers a check; the person's own answer stays until a job asks
 * again. @param {object} question @returns {object}
 */
function asCheck(question){
 if(question.kind==='check'||kinds.kindOf(question.text,question.options)!=='check')return question;
 const given=question.state==='answered'&&['record','automatic'].includes(question.answer?.how);
 return {...question,kind:'check',draftAsked:null,...(given?{state:'open',answer:null}:{})};
}
/** The most jobs whose last put-back's questions are kept. */
const MOST_BACKS=300;
/**
 * @description The questions each job last went back with and the run that had stopped on them ({postingId: {keys, run, at}}),
 * the newest kept. @param {*} value @returns {object}
 */
function backsOf(value){
 const valid=([id,item])=>/^\d+$/.test(id)&&Array.isArray(item?.keys)&&item.keys.every(key=>KEY.test(key))&&RUN.test(item.run||'')&&Number.isFinite(Date.parse(item.at));
 const kept=Object.entries(value&&typeof value==='object'&&!Array.isArray(value)?value:{}).filter(valid).sort((a,b)=>String(a[1].at).localeCompare(String(b[1].at)));
 return Object.fromEntries(kept.slice(-MOST_BACKS).map(([id,item])=>[id,{keys:[...new Set(item.keys)].sort().slice(0,40),run:item.run,at:item.at}]));
}
/** The most pairs of questions whose asking for the model's judgement is kept. */
const MOST_MATCHES=300;
/** @description When each pair of questions was last sent for the model's judgement ({pairKey: {at, request, attempts}}), the newest kept. */
function matchesOf(value){
 const valid=([key,item])=>meaning.PAIR.test(key)&&Number.isFinite(Date.parse(item?.at))&&Number.isSafeInteger(item.attempts);
 const kept=Object.entries(value&&typeof value==='object'&&!Array.isArray(value)?value:{}).filter(valid).sort((a,b)=>String(a[1].at).localeCompare(String(b[1].at)));
 return Object.fromEntries(kept.slice(-MOST_MATCHES).map(([key,item])=>[key,{at:item.at,request:words(item.request,80),attempts:item.attempts}]));
}
/** @description The person's questions to review. @param {string} dir Their own store. @returns {{version:number,questions:object[],live:object[],back:object,matches:object}} */
function read(dir){
 const data=readJson(dir,FILE,MAX_BYTES);if(!data)return {version:1,questions:[],live:[],back:{},matches:{}};
 if(data.version!==1||!Array.isArray(data.questions))fail('review_unavailable','Answers to review need repair.',503);
 return {version:1,questions:data.questions.filter(valid).slice(-MOST).map(asCheck),live:(Array.isArray(data.live)?data.live:[]).filter(liveValid).slice(0,50),
  back:backsOf(data.back),matches:matchesOf(data.matches)};
}
/**
 * @description At most MOST questions, in their order: the oldest answered from the record go first (the record answers
 * them again whenever a job asks), then the oldest of the rest. @param {object[]} questions @returns {object[]}
 */
function bounded(questions){
 const out=[...questions];
 for(let at=0;out.length>MOST&&at<out.length;){if(out[at].state==='answered'&&out[at].answer?.how==='record')out.splice(at,1);else at+=1;}
 return out.slice(-MOST);
}
function write(dir,state){
 const file=path.join(dir,FILE),temp=file+'.'+crypto.randomUUID()+'.tmp',bytes=JSON.stringify({version:1,questions:bounded(state.questions),live:state.live.slice(0,50),back:backsOf(state.back),matches:matchesOf(state.matches)})+'\n';
 if(Buffer.byteLength(bytes)>MAX_BYTES)fail('review_full','Answers to review are full. Answer or skip some first.');
 try{fs.writeFileSync(temp,bytes,{mode:0o600,flag:'wx'});fs.renameSync(temp,file);}
 finally{try{fs.unlinkSync(temp);}catch(error){if(error.code!=='ENOENT')throw error;}}
 return state;
}
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
/** Take the lock file, or false while another change holds it (one older than a minute is a crashed holder's). */
function take(file){
 try{fs.closeSync(fs.openSync(file,'wx',0o600));return true;}
 catch(error){
  if(error.code!=='EEXIST')throw error;
  let age=0;try{age=Date.now()-fs.statSync(file).mtimeMs;}catch(gone){if(gone.code==='ENOENT')return take(file);throw gone;}
  if(age<LOCK_MS)return false;
  logger.error({ageMs:Math.round(age)},'answers review lock left by a crashed change; taken over');
  try{fs.unlinkSync(file);}catch(gone){if(gone.code!=='ENOENT')throw gone;}
  return take(file);
 }
}
/** @description Run one change of the person's questions under their lock, waiting up to ten seconds for another. @returns {Promise<*>} */
async function locked(dir,work){
 const file=path.join(dir,LOCK),until=Date.now()+10000;
 while(!take(file)){if(Date.now()>=until)fail('review_busy','Career is saving another answer. Press it again in a moment.');await sleep(120);}
 try{return await work();}
 finally{try{fs.unlinkSync(file);}catch(error){if(error.code!=='ENOENT')logger.error({err:error},'answers review lock could not be released');}}
}
/** @description What the engine drafted, by question key; a file that cannot be read gives none and is logged. @param {string} dir @returns {object} */
function readDrafts(dir){
 let data;try{data=readJson(dir,DRAFTS,MAX_BYTES);}catch(error){logger.error({err:error},'answer drafts unreadable');return {};}
 const out={},drafts=data?.version===1&&data.drafts&&typeof data.drafts==='object'&&!Array.isArray(data.drafts)?data.drafts:{};
 for(const [key,item] of Object.entries(drafts)){
  if(!KEY.test(key)||!item||!['ready','failed'].includes(item.state))continue;
  const roles=(Array.isArray(item.roles)?item.roles:[]).map(role=>({title:words(role?.title,200),org:words(role?.org,200)})).filter(role=>role.title||role.org).slice(0,6);
  out[key]={state:item.state,question:kinds.clean(item.question),text:answerWords(item.text).slice(0,MAX_ANSWER),roles,code:words(item.code,60),why:words(item.why,400),at:words(item.at,40),request:words(item.request,80)};
 }
 return out;
}
/** @description Whether a waiting card a page handed in is whole. @param {object} item @returns {boolean} */
function liveValid(item){return CARD.test(item?.card||'')&&RUN.test(item?.run||'')&&ID.test(item?.id||'')&&KEY.test(item?.key||'')&&Number.isSafeInteger(item?.postingId);}

/**
 * @description The questions the last attempt of an ended run raised and nobody answered, from its receipt, each with
 * the id its card names, the words around it on the form (the kernel's about: its page, the heading above it, its group
 * and its help words) and the options its card listed, when the receipt keeps them; a box of one block of a repeated
 * section (its card's id is the block's, not its words') is scoped. @param {string} dir @param {object} run
 * @returns {{text:string,id:string,about:object|null,options:string[],scoped?:boolean}[]}
 */
function receiptQuestions(dir,run){
 if(typeof run.receiptFile!=='string'||!run.receiptFile)return [];
 let receipt;try{receipt=readJson(dir,run.receiptFile,MAX_RECEIPT);}catch(error){logger.error({err:error,runId:run.id},'apply receipt unreadable for answers to review');return [];}
 if(receipt?.runId!==run.id||!Array.isArray(receipt.attempts))return [];
 const last=receipt.attempts.at(-1);
 return (Array.isArray(last?.questions)?last.questions:[]).filter(item=>kinds.clean(item?.text)&&!kinds.clean(item.answer))
  .map(item=>{const id=kinds.exactId(run.id,item.card,item.text);
   // A card whose id no field kind of its words gives is a box of one block of a repeated section: its id is the block's.
   return {text:kinds.clean(item.text),id,about:context.about(item.about),options:context.options(item.options),...(item.multiple===true?{multiple:true}:{}),...(item.card&&!id?{scoped:true}:{})};}).slice(0,20);
}
/** @description Each job's latest run (its newest approval), by posting id. @param {object[]} all @returns {Map<number,object>} */
function latestRuns(all){
 const latest=new Map(),newer=(a,b)=>String(a.createdAt).localeCompare(String(b.createdAt))||String(a.updatedAt).localeCompare(String(b.updatedAt));
 for(const run of all){const seen=latest.get(run.postingId);if(!seen||newer(run,seen)>0)latest.set(run.postingId,run);}
 return latest;
}
/**
 * @description The run whose questions a job waits on: its latest run, or, while that approval has not started on the
 * computer, the run it replaced (career-apply-runs replaces a paused run, or one that never started, with a newer approval;
 * replaces names it), followed back through approvals that never started. So what a paused run asked stays with its job
 * until the newer approval runs and asks for itself. @param {object} run The job's latest run. @param {Map<string,object>} byId
 * Every run by id. @returns {object} The run.
 */
function askingRun(run,byId){
 let at=run;const seen=new Set();
 while(!at.attempts.some(attempt=>attempt.workId)&&byId.has(at.replaces)&&!seen.has(at.id)){seen.add(at.id);at=byId.get(at.replaces);}
 return at;
}
/**
 * @description What one job's latest run says it stopped on: a run waiting on question cards (live), or one that ended
 * while it waited (its receipt's unanswered cards, else the words its run or queue entry kept). @returns {object[]} [{text, ids, live}]
 */
function asked(dir,run,entry){
 if(run.status==='waiting')return run.live?.reason?.kind==='question'?kinds.waiting(run.live.reason.text).map(text=>{
  const open=kinds.liveIds(run,text);return {text,ids:open.map(one=>one.id),kind:open[0]?.kind||'',live:true,about:null,options:[]};}):[];
 if(!ENDED.has(run.status))return [];
 const cards=receiptQuestions(dir,run);
 if(cards.length)return cards.map(item=>({text:item.text,ids:item.id?[item.id]:[],kind:kinds.kindOfId(item.text,item.id),live:false,about:item.about,options:item.options,
  ...(item.multiple?{multiple:true}:{}),...(item.scoped?{scoped:true}:{})}));
 const said=[...new Set([...kinds.waiting(run.reason),...kinds.waiting(entry?.reason)])];
 return said.map(text=>({text,ids:[],kind:'',live:false,about:null,options:[]}));
}
/**
 * @description The questions the person's jobs wait on now, from Career's own records (no page needed), each with its job:
 * a job's are its latest run's, or, while that approval has not started, the run's it replaced (askingRun; such an item is
 * marked replaced). A source that cannot be read is named in `unread`. @param {string} dir @param {Function} rowsOf Job rows
 * by posting id. @returns {{items:object[],rows:Map<number,object>,latest:Map<number,object>,unread:string[]}} latest: the run
 * each job's questions come from.
 */
function gather(dir,rowsOf){
 const unread=[];let all=[],entries=new Map();
 try{all=Object.values(runs.read(dir).runs);}catch(error){logger.error({err:error},'apply runs unreadable for answers to review');unread.push('runs');}
 try{entries=new Map((batch.read(dir)?.entries||[]).map(entry=>[entry.runId,entry]));}catch(error){logger.error({err:error},'fill-in queue unreadable for answers to review');unread.push('queue');}
 const byId=new Map(all.map(run=>[run.id,run])),newest=latestRuns(all),rows=rowsOf([...newest.keys()]),items=[];
 const latest=new Map([...newest].map(([postingId,run])=>[postingId,askingRun(run,byId)]));
 for(const [postingId,run] of latest){
  const row=rows.get(postingId);if(!row||GONE.has(row.status||'')||Number(row.active)===0)continue;
  const job={postingId,runId:run.id,company:words(row.company,300)||words(run.company,300),title:words(row.title,300)||words(run.title,300),postingUrl:row.url||'',formUrl:run.url||''};
  // The job's questions in the order its run asked them, each with the kind its id names: a list of check boxes is found in it.
  const said=asked(dir,run,entries.get(run.id)),around=said.map(item=>({text:item.text,kind:item.kind||''})),replaced=run!==newest.get(postingId);
  for(const item of said)items.push({text:item.text,ids:item.ids,options:item.options,...(replaced?{replaced}:{}),
   job:{...job,live:item.live,around,field:item.kind||'',...(item.multiple?{multiple:true}:{}),...(item.about?{about:item.about}:{}),...(item.scoped?{scoped:true}:{})}});
 }
 return {items,rows,latest,unread};
}
/**
 * @description The waiting cards a person's own page read from the kernel (GET /api/apply/cards), kept only when the card is
 * one of this person's waiting runs and its id is the one the kernel derives from that run and its question; a month card
 * (it fills the record) is left to the job page, and a code card (its answer is a code, which nothing keeps) is never one. @param {object[]} cards @param {Map<number,object>} latest @returns {object[]}
 */
function ownCards(cards,latest){
 const waitingRuns=new Map([...latest.values()].filter(run=>run.status==='waiting').map(run=>[run.id,run])),out=[];
 for(const card of (Array.isArray(cards)?cards:[]).slice(0,50)){
  const ask=card?.ask||{},run=waitingRuns.get(card?.run),text=kinds.clean(ask.question);
  if(ask.code===true||!run||!CARD.test(card.id||'')||!ID.test(ask.questionId||'')||ask.slot||!text||cardId(run.id,ask.questionId)!==card.id)continue;
  const options=(Array.isArray(ask.options)?ask.options:[]).map(option=>words(option,300)).filter(Boolean).slice(0,100),about=context.about(ask.about);
  out.push({text,ids:[ask.questionId],options,card:card.id,job:{postingId:run.postingId,runId:run.id,company:words(run.company,300),title:words(run.title,300),live:true,
   formUrl:run.url||'',field:kinds.kindOfId(text,ask.questionId),...(ask.multiple===true?{multiple:true}:{}),...(about?{about}:{})}});
 }
 return out;
}
/** @description A new question entry. @returns {object} */
function fresh(text,kind,now){return {key:kinds.key(text),text,kind,options:[],ids:[],state:'open',answer:null,reuse:{},draftAsked:null,firstSeen:iso(now),lastSeen:iso(now)};}
/**
 * @description Keep what was learned in the person's questions: each item under its question's key, its ids and the
 * longest list of options seen. A month question is not kept; the jobs waiting on one are named, as only the job page
 * answers it. A question a replaced run asked (item.replaced) holds its job only while it is not answered: once answered,
 * the newer approval takes the answer before its first start, so the job is not given it back again.
 * Each job's whole set of questions is kept apart from the lists the page shows (asks: every question, however many jobs
 * wait on it), with the jobs that wait on a box of one block of a repeated section (scoped). @param {object} state
 * @param {object[]} items @param {number} now @returns {{jobs:Map<string,object[]>,month:Set<number>,asks:Map<number,object>,scoped:Set<number>}}
 * The jobs waiting on each question, by key; the jobs a month card holds; each job's questions ({keys, live, runId: the run
 * they come from}); the scoped jobs.
 */
function learn(state,items,now){
 const jobs=new Map(),month=new Set(),asks=new Map(),scoped=new Set();
 for(const item of items){
  const kind=kinds.kindOf(item.text,item.options);if(kind==='month'){month.add(item.job.postingId);continue;}
  const key=kinds.key(item.text);let question=state.questions.find(one=>one.key===key);
  if(item.replaced&&question?.state==='answered')continue;
  if(!question){question=fresh(item.text,kind,now);state.questions.push(question);}
  question.ids=[...new Set([...question.ids,...item.ids.filter(id=>ID.test(id))])].slice(0,MAX_IDS);
  if(item.options.length>question.options.length){question.options=item.options;question.kind=kinds.kindOf(question.text,question.options);}
  if(item.job?.multiple===true)question.multiple=true;
  question.lastSeen=iso(now);
  noteAsk(asks,scoped,item,key);
  const list=jobs.get(key)||[];
  const same=list.find(job=>job.postingId===item.job.postingId);
  if(same)merge(same,item);else if(list.length<MAX_JOBS)list.push({...item.job,card:item.card||null});
  jobs.set(key,list);
 }
 return {jobs,month,asks,scoped};
}
/** @description Add one sighting to its job's whole set of questions (learn's asks), and mark a job a block's box holds. */
function noteAsk(asks,scoped,item,key){
 const one=asks.get(item.job.postingId)||{keys:new Set(),live:false,runId:item.job.runId||''};
 one.keys.add(key);one.live=one.live||item.job.live===true;asks.set(item.job.postingId,one);
 if(item.job.scoped)scoped.add(item.job.postingId);
}
/** @description What a second sighting of a job's question adds: the card waiting now, and what the first did not say of its form. */
function merge(job,item){
 job.live=job.live||item.job.live;job.card=job.card||item.card||null;if(item.job.scoped)job.scoped=true;
 for(const name of ['about','field','formUrl','multiple'])if(!job[name]&&item.job[name])job[name]=item.job[name];
}
/** @description The cards a page handed in that still wait, as items. @param {object} state @param {Map<number,object>} latest @returns {object[]} */
function liveItems(state,latest){
 return state.live.filter(item=>latest.get(item.postingId)?.id===item.run&&latest.get(item.postingId).status==='waiting').map(item=>{
  const question=state.questions.find(one=>one.key===item.key),run=latest.get(item.postingId),about=context.about(item.about);
  return question?{text:question.text,ids:[item.id],options:question.options,card:item.card,job:{postingId:item.postingId,runId:item.run,company:words(run.company,300),title:words(run.title,300),live:true,
   formUrl:run.url||'',field:kinds.kindOfId(question.text,item.id),...(about?{about}:{})}}:null;
 }).filter(Boolean);
}
/** @description Each job's posting address from its row, for the jobs a card named (a card's run has only the form's). */
function withPostings(jobs,rows){
 for(const list of jobs.values())for(const job of list)if(!job.postingUrl)job.postingUrl=rows.get(job.postingId)?.url||'';
}
/**
 * @description Everything Career knows of the person's questions now, in memory: what is stored, what their records say
 * they wait on, and the cards a page handed in (each kept with the words around its question on the form). Writes nothing.
 * @param {string} dir @param {Function} rowsOf @param {object[]} [cards] @returns {{state:object,jobs:Map<string,object[]>,month:Set<number>,
 * asks:Map<number,object>,scoped:Set<number>,again:Set<number>,unread:string[]}} again: againOf.
 */
function current(dir,rowsOf,cards=[],now=Date.now()){
 const state=read(dir),seen=gather(dir,rowsOf),handed=ownCards(cards,seen.latest);
 const kept=handed.map(item=>({card:item.card,run:item.job.runId,id:item.ids[0],key:kinds.key(item.text),postingId:item.job.postingId,at:iso(now),...(item.job.about?{about:item.job.about}:{})}));
 state.live=[...kept,...state.live.filter(item=>!kept.some(one=>one.card===item.card))].slice(0,50);
 const {jobs,month,asks,scoped}=learn(state,[...seen.items,...handed,...liveItems(state,seen.latest)],now);
 withPostings(jobs,seen.rows);
 return {state,jobs,month,asks,scoped,again:againOf(state,asks),unread:seen.unread,latest:seen.latest};
}
/**
 * @description The jobs whose newer run stopped on exactly the questions they last went back with (the run they wait on is
 * not the one that had stopped when they went back): the form asked every one again, so those questions are the person's for
 * these jobs and the jobs are never put back on them again. @param {object} state @param {Map<number,object>} asks learn's.
 * @returns {Set<number>}
 */
function againOf(state,asks){
 const out=new Set();
 for(const [postingId,one] of asks){
  const last=state.back?.[postingId];
  if(last&&!one.live&&one.runId&&one.runId!==last.run&&last.keys.join('\n')===[...one.keys].sort().join('\n'))out.add(postingId);
 }
 return out;
}
/**
 * @description The answer ids one run's latest attempt went with (its packet's answers), or null when the packet cannot be read.
 * @param {string} dir @param {object} run @returns {Set<string>|null}
 */
function packetIds(dir,run){
 const n=Array.isArray(run?.attempts)?run.attempts.at(-1)?.n:null;if(!RUN.test(run?.id||'')||!Number.isSafeInteger(n))return null;
 try{const input=readJson(dir,`apply-${run.id}-${n}.json`,MAX_INPUT);return input?new Set((Array.isArray(input.task?.answers)?input.task.answers:[]).map(item=>item?.id).filter(Boolean)):null;}
 catch(error){logger.error({err:error,runId:run.id},'apply packet unreadable for answers to review');return null;}
}
/**
 * @description Whether a job's latest run went with an answer to this question: its packet held one under an id the run looks
 * the question up by. A run that is not the job's latest, or a packet that cannot be read, counts as carried, so the put-back
 * limit holds. @param {string} dir @param {Map<number,object>} latest Each job's latest run. @returns {Function} (job, question) => boolean
 */
function carriedBy(dir,latest){
 const seen=new Map();
 return (job,question)=>{
  const run=latest?.get(job.postingId);if(!run||run.id!==job.runId)return true;
  if(!seen.has(run.id))seen.set(run.id,packetIds(dir,run));
  const held=seen.get(run.id);return !held||settle.idsOf(question).some(id=>held.has(id));
 };
}
/** @description Each job's lists of check boxes, settled once from its questions in their order (none for a job with no order). */
function listsBy(jobs,persons){
 const out=new Map();
 for(const list of jobs.values())for(const job of list)if(!out.has(job.postingId)){
  const person=persons.get(job.postingId);out.set(job.postingId,person&&job.around?.length?groups.settleAll(job.around,person):null);
 }
 return out;
}
/** @description Whether Career offers a question to the record and Saved answers first: an open one, or one the record answered. */
const settleable=question=>question.kind!=='check'&&(question.state==='open'||question.state==='answered'&&question.answer?.how==='record');
/**
 * @description What the person's record and Saved answers settle (lib/career-answers-settle.js), for each question Career
 * offers them and each job waiting on it: a job that went back with the same answer twice and stopped on it again, in a run
 * that went with that answer, is the person's to answer (the form kept asking). A choice of a list of check boxes takes its
 * list's answer (each job's lists settled once). Records that cannot be read settle nothing and are named in `unread`.
 * @param {string} dir @param {object} state @param {Map<string,object[]>} jobs @param {{persons?:Function}} [deps] persons(postingIds)
 * gives each job's person view. @param {string[]} unread @param {Function} [carried] carriedBy(): whether a job's latest run went
 * with the question's answer. @param {{again?:Set<number>,ask?:object[]}} [more] again: the jobs whose newer run stopped on the
 * same questions again (againOf), whose questions are the person's; ask: where the pairs of questions worth the model's
 * judgement are said (career-answers-meaning.js wanted); readings: where each job's inference from Career's reading of the
 * record is said, by question key (noteReading); analyse: where the questions nothing settles or reads yet are said, for a
 * reading. @returns {Promise<Map<string,Map<number,object>>>} By question key, by posting id.
 */
async function settledOf(dir,state,jobs,deps,unread,carried=()=>true,{again=new Set(),ask=null,readings=null,analyse=null,personsOut=null,bucketAsk=null}={}){
 const out=new Map(),wanted=state.questions.filter(question=>settleable(question)&&(jobs.get(question.key)||[]).length);
 if(typeof deps?.persons!=='function'||!wanted.length)return out;
 let saved,persons;
 try{saved=answers.read(dir);persons=await deps.persons([...new Set(wanted.flatMap(question=>jobs.get(question.key).map(job=>job.postingId)))]);}
 catch(error){logger.error({err:error},'the record could not be read; Answers to review settles nothing from it this time');unread.push('record');return out;}
 if(personsOut)for(const [id,person] of persons)personsOut.set(id,person);
 const lists=listsBy(jobs,persons),judgements=meaning.judged(dir),reading=analysis.reader(dir),buckets=bucket.activeBuckets(bucket.read(dir),saved.answers);
 for(const question of wanted){
  const each=new Map(),reuse=question.reuse&&typeof question.reuse==='object'?question.reuse:{};
  for(const job of jobs.get(question.key)){
   // The form kept asking only if the run it stopped in went with the answer; a job that stopped on the same questions again is the person's.
   if(keptAsking(job,question,reuse,carried)||again.has(job.postingId))continue;
   // A written or pay answer settles only a job it was given or approved for, an employer's own question only there (career-apply-written.js).
   // A written or pay answer approved for this job settles it here, though it is this very question's (career-answers-settle ownKey).
   const mine=written.forJob(saved,job.postingId,job.company),ctx={employer:job.company,postingId:job.postingId,judgements,reading,buckets,dir,
    ownKey:question.kind==='written'||written.payAnswer(question),...(typeof deps?.smartMatcher==='function'?{smartMatcher:deps.smartMatcher}:{})};
   const found=typeof deps?.smartMatcher==='function'
    ?await settle.settleSmart(question,persons.get(job.postingId)||null,mine,lists.get(job.postingId),ctx)
    :settle.settle(question,persons.get(job.postingId)||null,mine,lists.get(job.postingId),ctx);
   if(found){each.set(job.postingId,found);continue;}
   if(ask)ask.push(...meaning.wanted(question,mine,ctx));
   if(bucketAsk&&buckets.length&&bucket.isGeneral(question,job.company)){const bm=meaning.wantedBuckets(question,buckets,ctx);if(bm)bucketAsk.push(bm);}
   noteReading(question,job,persons.get(job.postingId),reading,{readings,analyse});
  }
  if(each.size)out.set(question.key,each);
 }
 return out;
}
/**
 * @description For a plain question nothing settles for one job: its inference from Career's reading of the record, said in
 * readings (question key, posting id), else the question said in analyse for a reading. A written question is Career's essay
 * drafts', never a reading. @param {object} question @param {object} job @param {object|null} person @param {object} reading
 * @param {{readings?:Map,analyse?:object[]}} into @returns {void}
 */
function noteReading(question,job,person,reading,{readings,analyse}){
 if(!person||question.kind!=='plain'||!(readings||analyse))return;
 const found=reading.inference({text:question.text,options:question.options,kind:question.kind},person);
 if(found&&readings){const mine=readings.get(question.key)||new Map();mine.set(job.postingId,found);readings.set(question.key,mine);}
 else if(!found&&analyse)analyse.push({question:{text:question.text,options:question.options,kind:question.kind},person,job:{postingId:job.postingId,title:job.title||'',about:job.about||{}}});
}
/**
 * @description The draft a plain question shows from Career's reading of the record: its inference when every job it is shown
 * for has the same one (the answer, the lines it rests on, how it was read), else none. @param {Map<number,object>|undefined}
 * mine The question's readings by posting id. @param {object[]} jobs The jobs it is shown for. @returns {object|null}
 */
function readingOf(mine,jobs){
 const found=jobs.map(job=>mine?.get(job.postingId)).filter(Boolean);
 if(!jobs.length||found.length!==jobs.length||found.some(one=>one.value!==found[0].value))return null;
 return {state:'ready',basis:'inference',text:found[0].value,evidence:found[0].evidence.map(item=>({text:item.text,from:item.from})),reasoning:found[0].reasoning};
}
/** @description The jobs each question holds up: those waiting on it that the record and Saved answers do not settle. @returns {Map<string,object[]>} */
const heldBy=(jobs,settled)=>new Map([...jobs].map(([key,list])=>[key,list.filter(job=>!settled.get(key)?.has(job.postingId))]));
/**
 * @description The record's answer to a question every waiting job's record settles: the first job's, with each job's when
 * they differ (relocation, for one, follows each job's distance), and the rule's words for where it came from (why), each job's
 * when those differ (a pay answer names its own employer's range). @returns {object} The answer as kept.
 */
function recordAnswer(list,mine,now){
 const found=list.map(job=>({postingId:job.postingId,...mine.get(job.postingId)})),first=found[0];
 // A pay answer says which employer's range it came from (why), so two jobs with the same figure from two ranges are each shown.
 const differ=found.some(one=>one.value!==first.value||(one.why||'')!==(first.why||''));
 const each=differ?{each:found.map(one=>({postingId:one.postingId,value:one.value,...(one.why?{why:one.why}:{})}))}:{};
 return {value:first.value,how:'record',source:first.source,rule:first.rule,at:iso(now),roles:[],...(!differ&&first.why?{why:first.why}:{}),...each};
}
/**
 * @description Keep what the record settled: a question it settles for every job waiting on it is answered from the record;
 * one it had answered that a waiting job's record no longer settles is the person's again (its put-back count kept).
 */
function recordSettled(state,jobs,settled,now){
 for(const question of state.questions){
  const list=jobs.get(question.key)||[];if(!settleable(question)||!list.length)continue;
  const mine=settled.get(question.key)||new Map();
  if(list.every(job=>mine.has(job.postingId)))Object.assign(question,{state:'answered',answer:recordAnswer(list,mine,now)});
  else if(question.state==='answered')Object.assign(question,{state:'open',answer:null});
 }
}
/** Answers kept in the question bank under the ids a job's cards named: the record's, bucket hits, and saved answers matched in other words. */
const BANKED=new Set(['saved-answer-same-words','saved-answer-same-meaning','saved-answer-judged','bucket-alias','bucket-same-words','bucket-meaning','bucket-smart']);
/**
 * @description What the record settled asks of the caller besides a put-back: each card still waiting on the computer that
 * the record settles is said back for the page to answer in the person's own session, and each question the record (or a
 * saved answer in other words) answered for a job is said back with the ids its cards named, for the question bank, so
 * whichever approval of that job comes next carries the answer. @returns {{cards:object[],remember:object[]}}
 */
function recordBack(state,jobs,settled){
 const cards=[],remember=[],byJob=new Map();
 for(const [key,list] of jobs)for(const job of list)if(settled.get(key)?.has(job.postingId))byJob.set(job.postingId,[...(byJob.get(job.postingId)||[]),[key,job]]);
 for(const [postingId,mine] of byJob){
  for(const [key,job] of mine)if(job.live&&job.card)cards.push({card:job.card,value:settled.get(key).get(postingId).value,postingId});
  // Each choice of a list of check boxes with the job's lists, so the next approval's packet answers them the same way.
  const items=mine.filter(([key])=>{const found=settled.get(key).get(postingId);return found.source==='record'||BANKED.has(found.rule);}).flatMap(([key])=>{
   const question=state.questions.find(one=>one.key===key),found=settled.get(key).get(postingId);
   return question.ids.map(id=>({id,text:question.text,options:question.options,...(found.lists?{lists:found.lists}:{})}));});
  if(items.length)remember.push({postingId,employer:mine[0][1].company||'',items});
 }
 return {cards,remember};
}
/** What a job held back from Fill in several says, by why. */
const HELD={form:{code:'questions_waiting',why:'It also waits on a box of its form’s history section or a month, which only the form or its page can answer.'},
 same:{code:'same_questions',why:'It stopped on the same questions after Career put it back with these answers, so it waits for you.'}};
/** @description Why a job still waits: the first other question nothing settles. @returns {{code:string,why:string}} */
function waitsOn(state,keys){
 const text=state.questions.find(question=>question.key===keys[0])?.text||'another question';
 return {code:'questions_waiting',why:`It still waits on ${keys.length===1?'another question':keys.length+' other questions'}: ${words(text,160)}`};
}
/**
 * @description The jobs that go back in Fill in several now, and the ones held with why. A job that ended waiting goes back
 * only when every question it waits on (learn's asks) is settled for it (settled: the same matching the form's own question
 * to Career uses) or answered and going back to it (due); never while it waits on a box of one block of a repeated section
 * (scoped), a month card or any question nothing settles, and never on the same questions it last went back with (again).
 * @param {object} state @param {object} seen current()'s {asks, month, scoped, again}. @param {Map} settled settledOf's.
 * @param {Set<string>} due 'key#postingId' for each answer going back to a job. @returns {{ready:object[],held:object[]}}
 * ready [{postingId, keys, run}] (keys: all its questions; run: the run they come from); held [{postingId, code, why}].
 */
function backOf(state,seen,settled,due){
 const ready=[],held=[];
 for(const [postingId,one] of seen.asks){
  if(one.live)continue;
  const keys=[...one.keys].sort(),open=keys.filter(key=>!settled.get(key)?.has(postingId)&&!due.has(key+'#'+postingId));
  if(seen.month.has(postingId)||seen.scoped.has(postingId))held.push({postingId,...HELD.form});
  else if(open.length)held.push({postingId,...waitsOn(state,open)});
  else if(seen.again.has(postingId))held.push({postingId,...HELD.same});
  else ready.push({postingId,keys,run:one.runId});
 }
 return {ready,held};
}
/** @description Each answer going back to a job, as backOf reads it: 'key#postingId'. @param {object[]} work @returns {Set<string>} */
const dueOf=work=>new Set(work.flatMap(item=>item.jobs.map(job=>item.question.key+'#'+job.postingId)));
/** Draft failures that asking again would not change: nothing in the record answers it, or the engine would not draft it. */
const FINAL=new Set(['no_record','not_drafted']);
/**
 * @description The draft of one open written question as the page shows it: ready (its words and the roles it drew on),
 * failed (why, once asking again would not help) or pending (asked, or waiting for Career to be free). @returns {object}
 */
function draftOf(question,drafts){
 const made=drafts[question.key],asked=question.draftAsked,tries=asked?.attempts||0;
 if(made?.state==='ready'&&made.text)return {state:'ready',text:made.text,roles:made.roles,at:made.at};
 const last=!!made&&(!asked||made.request===asked.request);
 if(made?.state==='failed'&&last&&(FINAL.has(made.code)||tries>=MAX_DRAFT_TRIES))return {state:'failed',why:made.why||'Career could not draft this from your record.'};
 return {state:'pending'};
}
/** @description Whether Career asks the engine for this question's draft now. @param {object} question @param {object} drafts @param {number} now @returns {boolean} */
function wantsDraft(question,drafts,now){
 if(question.kind!=='written'||question.state!=='open'||draftOf(question,drafts).state!=='pending')return false;
 const asked=question.draftAsked;if(!asked)return true;
 const back=drafts[question.key]?.request===asked.request;
 return (asked.attempts||0)<MAX_DRAFT_TRIES&&(back||now-Date.parse(asked.at)>ASK_AGAIN_MS);
}
const BOARD='/api/career-hunter/board-native?view=queue&application=';
/** @description One job as the page shows it: its page in Career, its posting and application form, and the words around the question on its form. */
const jobView=job=>({postingId:job.postingId,company:job.company,title:job.title,live:job.live===true,...(job.live&&job.card?{card:job.card}:{}),href:BOARD+job.postingId,
 ...context.links(job),...(job.about?{about:job.about}:{})});
/**
 * @description One question as the page shows it, in the state it is shown in (a question the record answered is shown open
 * to the jobs it does not settle, and answered when it settles them all), with what its answer box takes, and a plain
 * question's draft from Career's reading of the record (readingOf). @param {object} [as] {state, answer, readings} to show. @returns {object}
 */
function questionView(question,jobs,drafts,as={}){
 const state=as.state||question.state,answer=as.answer===undefined?question.answer:as.answer,takes=context.takes(question,jobs);
 const multiple=question.multiple===true||(jobs||[]).some(job=>job.multiple===true),employer=jobs[0]?.company||'';
 const canon=state==='open'&&question.kind==='plain'&&bucket.isGeneral(question,employer)?bucket.canonicalQuestion(question.text,employer):'';
 const shown={key:question.key,text:question.text,kind:question.kind,options:question.options,state,jobs:jobs.map(jobView),lastSeen:question.lastSeen,
  ...(multiple?{multiple:true}:{}),...(canon&&canon!==question.text?{canonical:canon}:{}),...(takes?{takes}:{}),...(written.payAnswer(question)?{perJob:true}:{})};
 if(question.kind==='written'&&state==='open')shown.draft=draftOf(question,drafts);
 // A plain question's draft is Career's reading of the record: an inference, typed only after the person approves it.
 const read=question.kind==='plain'&&state==='open'?readingOf(as.readings,jobs):null;if(read)shown.draft=read;
 if(question.kind==='plain'&&state==='open'&&question.options.length){
  const firstId=jobs[0]?.postingId,inf=as.readings?.get(firstId)||null;
  shown.proposal=bucket.proposalFor(question,{person:as.persons?.get(firstId)||null,buckets:as.buckets||[],reading:inf,employer});
 }
 if(answer)shown.answer={value:answer.value,how:answer.how,at:answer.at,roles:answer.roles||[],...(answer.source?{source:answer.source}:{}),...(answer.why?{why:answer.why}:{}),...(Array.isArray(answer.each)?{each:answer.each}:{})};
 return shown;
}
const newest=(a,b)=>String(b.lastSeen).localeCompare(String(a.lastSeen));
/**
 * @description Where one question goes on the page: open (to the jobs nothing in the record answers it for), answered
 * automatically (Career's draft with the switch on, or the record for every job waiting), or skipped. readings: the
 * question's inferences from Career's reading of the record, by posting id. @returns {[string,object]|null}
 */
function placeOf(question,list,held,mine,drafts,now,readings,extra={}){
 const open=question.kind==='written'?'written':'plain';
 if(settleable(question)&&list.length)return held.length?[open,questionView(question,held,drafts,{state:'open',answer:null,readings,...extra})]
  :['automatic',questionView(question,list,drafts,{state:'answered',answer:recordAnswer(list,mine,now),...extra})];
 if(question.state==='open'&&list.length)return [open,questionView(question,list,drafts,{readings,...extra})];
 if(question.state==='answered'&&['automatic','record'].includes(question.answer?.how))return ['automatic',questionView(question,list,drafts,extra)];
 return question.state==='skipped'&&list.length?['skipped',questionView(question,list,drafts,extra)]:null;
}
/**
 * @description What Answers to review shows, read only: the open written questions with their drafts, the plain questions
 * and checks only the person can answer, the questions answered automatically (from the record and Saved answers, or a
 * draft with the switch on; for a later change) and the skipped ones, each with the jobs waiting on it; the count of open
 * questions and of jobs they hold up; and the switch. Each question is offered to the record first (settledOf), so only what
 * nothing the person recorded answers is open. @param {string} dir The person's store. @param {Function} rowsOf Their job rows
 * by posting id. @param {{persons?:Function}} [deps] Each job's person view, for the record. @returns {Promise<object>}
 */
async function view(dir,rowsOf,deps,now=Date.now()){
 const seen=current(dir,rowsOf,[],now),{state,jobs,unread,latest}=seen,drafts=readDrafts(dir),holding=new Set(),readings=new Map(),persons=new Map();
 const settled=await settledOf(dir,state,jobs,deps,unread,carriedBy(dir,latest),{again:seen.again,readings,personsOut:persons}),held=heldBy(jobs,settled);
 let auto=false,savedList=[];try{const rd=answers.read(dir);auto=rd.written.auto;savedList=rd.answers;}catch(error){logger.error({err:error},'saved answers unreadable for answers to review');unread.push('saved-answers');}
 const buckets=bucket.activeBuckets(bucket.read(dir),savedList);
 const out={auto,count:0,jobs:0,written:[],plain:[],automatic:[],skipped:[],unread};
 for(const question of state.questions){
  const placed=placeOf(question,jobs.get(question.key)||[],held.get(question.key)||[],settled.get(question.key)||new Map(),drafts,now,readings.get(question.key),{persons,buckets});if(!placed)continue;
  out[placed[0]].push(placed[1]);
  if(placed[0]==='written'||placed[0]==='plain')for(const job of placed[1].jobs)holding.add(job.postingId);
 }
 for(const list of [out.written,out.plain,out.automatic,out.skipped])list.sort(newest);
 // A question asked by several jobs in other words is one card: Career's matching by meaning, within its scope.
 out.plain=grouping.grouped(out.plain,meaning.judged(dir));
 out.automatic=out.automatic.slice(0,50);out.count=out.written.length+out.plain.length;out.jobs=holding.size;
 await postingWords([...out.written,...out.plain,...out.automatic],deps);
 return out;
}
/** The most jobs of one question the page says the posting's words for (the page shows the first five). */
const WORDS_JOBS=5;
/**
 * @description Each shown job's posting words where its question appears in the posting (career-answers-context passage),
 * for the first WORDS_JOBS jobs of each question, from the jobs' posting texts (deps.postings: posting id to text); texts
 * that cannot be read give none and are logged. @param {object[]} shown The questions the page shows.
 * @param {{postings?:Function}} [deps] @returns {Promise<void>}
 */
async function postingWords(shown,deps){
 const ids=[...new Set(shown.flatMap(question=>question.jobs.slice(0,WORDS_JOBS).map(job=>job.postingId)))];
 if(typeof deps?.postings!=='function'||!ids.length)return;
 let texts;try{texts=await deps.postings(ids);}catch(error){logger.error({err:error},'posting texts unreadable for answers to review');return;}
 const parsed=new Map(),blocksOf=id=>{if(!parsed.has(id))parsed.set(id,context.blocks(texts?.get(id)));return parsed.get(id);};
 // A job of a group asked in other words is found in its posting by its own words.
 for(const question of shown)for(const job of question.jobs.slice(0,WORDS_JOBS)){const found=context.passage(job.asked||question.text,blocksOf(job.postingId));if(found)job.words=found;}
}
/** @description Every id the run may look a question up by: those its cards named, then those its words take. @returns {string[]} */
const idsOf=question=>[...new Set([...question.ids,...kinds.idsFor(question.text,question.options)])].slice(0,9);
/** @description Keep an answer in Saved answers AND in the general answer bucket when general (checks/written/pay/employer-scoped stay out of the general bucket). */
function saveAnswer(dir,question,value,how,jobs=[],values=null){
 if(question.kind==='check')return;
 const ids=idsOf(question),employers=jobs.map(job=>job.company).filter(Boolean);
 answers.saveReviewed(dir,{ids,text:question.text,value,key:question.key,source:how==='automatic'?'automatic':'review',
  jobs:jobs.map(job=>job.postingId).filter(Number.isSafeInteger),employers});
 try{bucket.save(dir,{text:question.text,ids,key:question.key,value,values,employer:employers[0]||'',basis:'user',kind:question.kind,options:question.options,sourceKey:question.key});}
 catch(error){logger.error({err:error},'general answer bucket write skipped');}
}
/**
 * @description The answered questions a job waits on again: a check, or an answer the person removed from Saved answers,
 * is theirs again; the same answer goes back for a job at most MAX_REUSE times (noteBack counts each) when its latest run
 * carried it, MAX_PUT_BACK times whatever the runs carried, then the question is theirs to answer again (the form kept asking).
 * A written answer goes back only to the jobs it was approved for unless Answer written questions without my review is on, and a
 * pay answer only to those jobs whatever the switch.
 * @param {Map<string,Set<number>>} kept The keys Saved answers still hold, with their approved jobs. @param {Function} [carried] carriedBy().
 * @param {boolean} [auto] Answer written questions without my review. @param {Set<number>} [again] The jobs that stopped on the
 * same questions again after they went back (againOf): those questions are the person's. @returns {object[]}
 */
function reuseDue(state,jobs,kept,carried=()=>true,auto=false,again=new Set(),dir=''){
 const due=[];
 for(const question of state.questions){
  const list=jobs.get(question.key)||[];if(question.state!=='answered'||!question.answer||!list.length)continue;
  // The record's answers are settled again for each job each time (settledOf), never given back from Saved answers.
  if(question.answer.how==='record')continue;
  if(question.kind==='check'||!kept.has(question.key)){
   if(question.kind!=='check'&&!kept.has(question.key)&&dir)try{bucket.removeByKey(dir,question.key);}catch{}
   Object.assign(question,{state:'open',answer:null,reuse:{}});continue;
  }
  const reuse=question.reuse&&typeof question.reuse==='object'?question.reuse:{};
  // The count stays, so the record does not give the same job back again either: the form kept asking.
  if(list.some(job=>keptAsking(job,question,reuse,carried)||again.has(job.postingId))){Object.assign(question,{state:'open',answer:null});continue;}
  // A written answer (unless written answers go without review) and a pay answer go back only to the jobs the person approved
  // them for; another job waiting on one makes it theirs to approve again.
  const approved=kept.get(question.key)||new Set(),perJob=question.kind==='written'&&!auto||written.payAnswer(question);
  if(perJob&&list.some(job=>!approved.has(job.postingId))){Object.assign(question,{state:'open',answer:null});continue;}
  due.push({question,jobs:list,value:question.answer.value,how:question.answer.how});
 }
 return due;
}
/**
 * @description Note the jobs that went back in Fill in several: each is counted once on each question it went back with,
 * and its questions and the run that had stopped on them are kept (back), so a newer run that stops on exactly them again is
 * the person's (againOf). @param {string} dir @param {object[]} list [{postingId, keys, run}] as backOf gives them. @returns {Promise<void>}
 */
async function noteBacks(dir,list,now=Date.now()){
 const went=(Array.isArray(list)?list:[]).filter(item=>Number.isSafeInteger(item?.postingId)&&Array.isArray(item.keys)&&item.keys.length&&RUN.test(item.run||''));
 if(!went.length)return;
 await locked(dir,async()=>{
  const state=read(dir);
  for(const {postingId,keys,run} of went){
   for(const question of state.questions.filter(one=>keys.includes(one.key))){
    question.reuse=question.reuse&&typeof question.reuse==='object'?question.reuse:{};
    question.reuse[postingId]=(question.reuse[postingId]||0)+1;
   }
   state.back={...state.back,[postingId]:{keys:[...new Set(keys)].sort(),run,at:iso(now)}};
  }
  write(dir,state);
 });
}
/** @description The question keys Saved answers still hold, each with the jobs its answer was approved for, or null when they cannot be read (logged). @param {string} dir @returns {Map<string,Set<number>>|null} */
function keptKeys(dir){
 try{return new Map(answers.read(dir).answers.filter(item=>item.key).map(item=>[item.key,new Set(item.jobs||[])]));}
 catch(error){logger.error({err:error},'saved answers unreadable; no answer goes back this time');return null;}
}
/** @description With the switch on, the open written questions whose draft is ready are answered with it, at most five at a time. */
function automatic(state,jobs,drafts,now){
 const due=[];
 for(const question of state.questions){
  const list=jobs.get(question.key)||[],made=drafts[question.key];
  if(due.length>=5||question.state!=='open'||question.kind!=='written'||!list.length||made?.state!=='ready'||!made.text)continue;
  Object.assign(question,{state:'answered',answer:{value:made.text,how:'automatic',at:iso(now),roles:made.roles},reuse:{}});
  due.push({question,jobs:list,value:made.text,how:'automatic'});
 }
 return due;
}
/** @description The job a draft is written for: one with its documents first, as the letter is that job's. @param {object[]} list @returns {number} */
const draftJob=list=>(list.find(job=>!job.live)||list[0]).postingId;
/**
 * @description An answer to a written question the person approved here before Career kept an approval's jobs (1.80.7)
 * names no job, so since then it went to none, not even the job it was written for, and that job asked again. It is given the
 * jobs it went back to Fill in several with (the question's put-back count, which then held only those), through Saved
 * answers' own writer with Undo (career-apply-answers attachJobs). One that cannot be given is logged; it stays as it was.
 * @param {string} dir @param {object} state @returns {number} How many answers were given their jobs.
 */
function attachOrphans(dir,state){
 let given=0,orphans;
 try{orphans=new Set(answers.read(dir).answers.filter(item=>item.key&&item.source==='review'&&!(item.jobs||[]).length).map(item=>item.key));}
 catch(error){logger.error({err:error},'saved answers unreadable; no approved answer is given its jobs this time');return 0;}
 for(const question of state.questions){
  const jobs=Object.keys(question.reuse&&typeof question.reuse==='object'?question.reuse:{}).map(Number).filter(Number.isSafeInteger);
  if(question.kind!=='written'||!jobs.length||!orphans.has(question.key))continue;
  try{if(answers.attachJobs(dir,question.key,jobs))given+=1;}
  catch(error){logger.error({err:error},'an approved written answer was not given its jobs');}
 }
 if(given)logger.info({given},'approved written answers given the jobs they went back with');
 return given;
}
/**
 * @description Learn what the person's jobs wait on now (their records and the cards their page read) and keep it; settle
 * each question the record or Saved answers answer for each job waiting on it (settledOf), keeping it answered from the
 * record when it settles every one; give answered questions back to the jobs that wait on them again; with the switch on,
 * answer written questions with their ready drafts for the jobs nothing settles. Says what the caller does next: the work
 * (each answer and its jobs, for the cards still waiting on the computer), the jobs that go back in Fill in several (back:
 * backOf's ready and held) and the cards the record answers (answerCards), the questions to draft, the pairs of
 * questions worth the model's judgement (matchable) and the questions worth a reading of the record (analysable,
 * career-answers-analysis.js unasked). An approved written answer that names no job is first given the jobs it
 * went back with (attachOrphans). @param {string} dir @param {object[]} cards @param {Function} rowsOf
 * @param {{auto:boolean,deps?:object}} options deps.persons gives each job's person view. @returns {Promise<object>}
 */
async function refresh(dir,cards,rowsOf,{auto,deps},now=Date.now()){
 return locked(dir,async()=>{
  const seen=current(dir,rowsOf,cards,now),{state,jobs,unread,latest}=seen,drafts=readDrafts(dir),carried=carriedBy(dir,latest),ask=[],analyse=[];
  attachOrphans(dir,state);
  const kept=keptKeys(dir),settled=await settledOf(dir,state,jobs,deps,unread,carried,{again:seen.again,ask,analyse}),held=heldBy(jobs,settled);
  recordSettled(state,jobs,settled,now);
  // Saved answers that cannot be read give no answer back this time and change no question.
  const work=[...(kept?reuseDue(state,jobs,kept,carried,auto,seen.again,dir):[]),...(auto&&kept?automatic(state,held,drafts,now):[])];
  for(const item of work)saveAnswer(dir,item.question,item.value,item.how,item.jobs);
  const back=backOf(state,seen,settled,dueOf(work)),record=recordBack(state,jobs,settled);
  // At most three a run: a draft run holds the person's store, and their other changes wait for it.
  const draftable=state.questions.filter(question=>(held.get(question.key)||[]).length&&wantsDraft(question,drafts,now)).slice(0,3)
   .map(question=>({key:question.key,text:question.text,postingId:draftJob(held.get(question.key))}));
  // Open questions that may be one question in other words: the specialist is asked, so Answers to review shows them as one.
  ask.push(...grouping.wanted(state.questions.filter(question=>question.state==='open').map(question=>({...question,jobs:held.get(question.key)||[]})),meaning.judged(dir)));
  if(state.questions.length||state.live.length||fs.existsSync(path.join(dir,FILE)))write(dir,state);
  return {work:work.map(item=>({key:item.question.key,kind:item.question.kind,options:item.question.options,value:item.value,how:item.how,jobs:item.jobs})),
   back,answerCards:record.cards,remember:record.remember,draftable,matchable:meaning.unasked(ask,state.matches,now),analysable:analysis.unasked(analyse,dir,now),unread};
 });
}
/**
 * @description Which jobs waiting on these questions go back in Fill in several now, read only, as a refresh would decide it
 * (backOf over the same settling and answers going back): the jobs an answer just approved reaches. @param {string} dir
 * @param {Function} rowsOf @param {{persons?:Function}} deps @param {{auto:boolean,keys:string[]}} options
 * @returns {Promise<{ready:object[],held:object[]}>} Only the jobs that wait on one of `keys`.
 */
async function ready(dir,rowsOf,deps,{auto,keys},now=Date.now()){
 const seen=current(dir,rowsOf,[],now),{state,jobs,unread,latest}=seen,carried=carriedBy(dir,latest),kept=keptKeys(dir);
 const settled=await settledOf(dir,state,jobs,deps,unread,carried,{again:seen.again});
 const work=kept?reuseDue(state,jobs,kept,carried,auto,seen.again):[],back=backOf(state,seen,settled,dueOf(work));
 const wanted=new Set((Array.isArray(keys)?keys:[]).flatMap(key=>(jobs.get(key)||[]).map(job=>job.postingId)));
 return {ready:back.ready.filter(job=>wanted.has(job.postingId)),held:back.held.filter(job=>wanted.has(job.postingId))};
}
/**
 * @description A question the kernel's run met that the person's record or Saved answers answered while the form was
 * open (POST /apply-settle): kept answered automatically from the record (how: record, with its source and rule), so
 * Answered automatically lists it with its answer and Change answer though no job waits on it. A question the person
 * answered themselves keeps their answer; one set aside (skipped) is answered now; a check and a month card are never kept. A refresh settles it
 * again for any job that waits on it later, as every record answer is. @param {string} dir The person's own store.
 * @param {{text:string,options:string[],ids:string[]}} asked The card's question. @param {{value:string,rule:string,source:string}} found
 * @param {number} [now] @returns {Promise<boolean>} Whether it is kept answered from the record.
 */
async function answeredLive(dir,asked,found,now=Date.now()){
 const text=kinds.clean(asked?.text),options=(Array.isArray(asked?.options)?asked.options:[]).map(option=>words(option,300)).filter(Boolean).slice(0,100);
 const kind=kinds.kindOf(text,options),value=answerWords(found?.value).slice(0,MAX_ANSWER);
 if(!text||!value||kind==='check'||kind==='month')return false;
 return locked(dir,async()=>{
  const state=read(dir),key=kinds.key(text);let question=state.questions.find(one=>one.key===key);
  if(question?.state==='answered'&&question.answer?.how!=='record')return false;
  if(!question){question=fresh(text,kind,now);state.questions.push(question);}
  question.ids=[...new Set([...question.ids,...(asked.ids||[]).filter(id=>ID.test(id))])].slice(0,MAX_IDS);
  if(options.length>question.options.length){question.options=options;question.kind=kinds.kindOf(question.text,options);}
  if(asked?.multiple===true)question.multiple=true;
  Object.assign(question,{state:'answered',lastSeen:iso(now),
   answer:{value,how:'record',source:found.source==='saved'?'saved':'record',rule:words(found.rule,80),at:iso(now),roles:[],...(found.why?{why:words(found.why,400)}:{})}});
  write(dir,state);
  return true;
 });
}
/** @description Say the engine was asked to judge these pairs of questions (one more try each). @param {string} dir @param {string[]} keys @param {string} request */
async function markMatchesAsked(dir,keys,request,now=Date.now()){
 return locked(dir,async()=>{
  const state=read(dir);
  for(const key of keys.filter(one=>meaning.PAIR.test(one)))state.matches={...state.matches,[key]:{at:iso(now),request,attempts:(state.matches[key]?.attempts||0)+1}};
  write(dir,state);
 });
}
/** @description Say the engine was asked to draft these questions (one more try each). @param {string} dir @param {string[]} keys @param {string} request */
async function markAsked(dir,keys,request,now=Date.now()){
 return locked(dir,async()=>{
  const state=read(dir);
  for(const question of state.questions)if(keys.includes(question.key))question.draftAsked={at:iso(now),request,attempts:(question.draftAsked?.attempts||0)+1};
  write(dir,state);
 });
}
/**
 * @description The person's answer to one question: kept as the saved answer to it (a check excepted), the question
 * answered, and the jobs waiting on it now said back so the caller puts them in Fill in several and answers the cards
 * still waiting. The other wordings of its group (also) take it too (decideAlso). @param {string} dir
 * @param {{key:string,value:string,how:string,also?:string[]}} decision @param {Function} rowsOf @returns {Promise<object>}
 * also: each other wording answered, with its own value and jobs; missed: each one not answered, with why.
 */
async function decide(dir,{key,value,values=null,how,also=[]},rowsOf,now=Date.now()){
 return locked(dir,async()=>{
  const {state,jobs}=current(dir,rowsOf,[],now),question=state.questions.find(one=>one.key===key),drafts=readDrafts(dir);
  if(!question)fail('question_not_found','That question is no longer waiting.',404);
  // A check is the person's to do on the employer's page: Career types their answer only into a form waiting on it now.
  if(question.kind==='check'&&!(jobs.get(key)||[]).some(job=>job.live))fail('check_on_page','This checks that a person is applying, so only you can do it, on the employer’s page.');
  const multi=question.multiple===true||Array.isArray(values);
  if(question.options.length){
   if(multi){
    const chosen=Array.isArray(values)?values:value.split(/\s*;\s*/).filter(Boolean);
    if(!chosen.length||!chosen.every(opt=>question.options.includes(opt)))fail('answer_invalid','Choose from the answers the employer listed.',400);
   }else if(!question.options.includes(value))fail('answer_invalid','Choose one of the answers the employer listed.',400);
  }
  saveAnswer(dir,question,value,how,jobs.get(key)||[],Array.isArray(values)?values:null);
  const roles=how==='own'||question.kind!=='written'?[]:drafts[key]?.roles||[];
  Object.assign(question,{state:'answered',answer:{value,how,at:iso(now),roles,...(Array.isArray(values)?{values}:{})},reuse:{}});
  const more=also.length?decideAlso(dir,state,jobs,question,{value,how,also},now):{given:[],missed:[]};
  write(dir,state);
  return {key,kind:question.kind,options:question.options,multiple:question.multiple===true,value,...(Array.isArray(values)?{values}:{}),how,jobs:jobs.get(key)||[],also:more.given,missed:more.missed};
 });
}
/**
 * @description The other wordings of a group the person's answer goes to: each one still waiting (open, or answered from the
 * record) and still one question with the approved one (career-answers-groups together, on their jobs now) takes the answer
 * in its own choices (valueFor), kept as the saved answer to its own words with its own jobs, and is answered. One whose list
 * has no such choice, or that is no longer waiting or no longer the same question, stays as it is and is said back.
 * @param {string} dir @param {object} state @param {Map<string,object[]>} jobs @param {object} lead The approved question.
 * @param {{value:string,how:string,also:string[]}} decision @param {number} now @returns {{given:object[],missed:object[]}}
 */
function decideAlso(dir,state,jobs,lead,{value,how,also},now){
 const given=[],missed=[],judgements=meaning.judged(dir),mine=grouping.describe({...lead,jobs:jobs.get(lead.key)||[]});
 for(const key of also){
  const question=state.questions.find(one=>one.key===key),list=jobs.get(key)||[];
  if(!question||!list.length||!settleable(question)){missed.push({key,why:'It is no longer waiting.'});continue;}
  if(!grouping.together(mine,grouping.describe({...question,jobs:list}),judgements)){missed.push({key,why:'It is no longer the same question.'});continue;}
  const answer=grouping.valueFor(value,question,list[0].company);
  if(!answer){missed.push({key,why:`Its list has no choice that says “${words(value,80)}”.`});continue;}
  saveAnswer(dir,question,answer,how,list);
  Object.assign(question,{state:'answered',answer:{value:answer,how,at:iso(now),roles:[]},reuse:{}});
  given.push({key,kind:question.kind,options:question.options,value:answer,how,jobs:list});
 }
 return {given,missed};
}
/**
 * @description Skip a question for now, or put a skipped one back. @param {string} dir @param {string} key
 * @param {'skipped'|'open'} to @param {Function} rowsOf The person's job rows by posting id.
 */
async function setState(dir,key,to,rowsOf,now=Date.now()){
 return locked(dir,async()=>{
  const {state}=current(dir,rowsOf,[],now),question=state.questions.find(one=>one.key===key);
  if(!question)fail('question_not_found','That question is no longer waiting.',404);
  if(to==='open'&&question.state==='answered'&&question.answer?.how!=='automatic')fail('question_answered','You answered this question. Change it under Saved answers.');
  Object.assign(question,{state:to,lastSeen:iso(now),...(to==='open'?{answer:null,reuse:{}}:{})});
  write(dir,state);
 });
}
/**
 * @description Check a decision a person sends: one answer to one question, and the other wordings of its group it goes to
 * (also: at most twenty question keys, each once, none the question's own). @param {object} body
 * @returns {{key:string,value:string,how:string,also:string[]}}
 */
function checkDecision(body){
 if(!body||typeof body!=='object'||Object.keys(body).some(name=>!['key','value','values','how','also'].includes(name))||!KEY.test(body.key||'')||!HOW.has(body.how)||body.how==='automatic')
  fail('invalid_request','Approve one answer: its question, your answer and how you gave it.',400);
 const also=body.also===undefined?[]:body.also;
 if(!Array.isArray(also)||also.length>grouping.MOST_ALSO||also.some(key=>!KEY.test(key||'')||key===body.key)||new Set(also).size!==also.length)
  fail('invalid_request','Name the other wordings of this question once each.',400);
 let values=null;
 if(body.values!==undefined){
  if(!Array.isArray(body.values)||!body.values.length||body.values.length>40)fail('answer_invalid','Choose at least one option.',400);
  values=[...new Set(body.values.map(answerWords).filter(Boolean))];
  if(!values.length)fail('answer_invalid','Choose at least one option.',400);
 }
 const value=answerWords(body.value!==undefined?body.value:values?values.join('; '):'');
 if(!value||value.length>MAX_ANSWER)fail('answer_invalid','Write an answer of at most 2,000 characters.',400);
 return {key:body.key,value,...(values?{values}:{}),how:body.how,also};
}
module.exports={FILE,DRAFTS,MOST,MAX_ANSWER,MAX_REUSE,read,readDrafts,current,view,refresh,ready,markAsked,markMatchesAsked,noteBacks,decide,setState,answeredLive,checkDecision,draftOf,wantsDraft,answerWords,iso,fail};
