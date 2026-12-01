/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.10 (the lead's read of the owner's store, 2026-11-29 about 07:10 UTC: Apply for me kept 82 of his saved jobs as ended in its run and never chose an ended job again, though most had ended for reasons that no longer held: stepped past while a question waited for him, answered since on Answers to review or from his record, and refused because another run held the job's form; fifteen of them were put back by Answers to review after he answered, skipped at their start because their cover letters were dated the day before, and written again by Generate again, with nothing left to approve them, though the skip's own words promise "approve it once they are new"): which end of a job is final in Apply for me's run, and when a transient one gives its job back to the choice. kindOf() reads an end from its state and Career's own words, so the ends a run kept before this release are read the same way, with no file changed by hand. Final: sent or perhaps sent (submitted, the employer's confirmation not seen, left open at Review, already sent, a receipt already on the page), documents that still did not match the person's record, a posting closed or gone, a site that refuses (the run's tab went to another site, a page asking for payment or bank details), and the person's own Skip or Stop. Transient, each with the check that its cause is gone: stepped past while it waited for an answer (no question on Answers to review holds the job, parts.questionsHeld, which counts a question set aside and a month card as holding it), refused or replaced while another run held the job's form (no run of the person's holds it: career-apply-runs replaceable, the rule a new approval meets), stale documents and documents Career could not write (documents written after the end, today's, and not in Generate again's line), and the employer limit at the start (the limit has room, counted as Fill in several counts at a start: career-employer-limit forPutBack). Any other end (the computer stopped before Review, another wait for the person such as a sign-in, a code, a check or a field, an approval refused for a reason time does not change) stays ended for the run, as before. A job is given back at most RETRIES (3) times in one run, each time with the words why (retried); past that its end is final for the run, with words saying so, and Didn't go through lists it (leftOf).
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.16 (the quality plan of 2026-11-30, item 3: no five-minute hold while the person's alerts are muted, kernel #458): a run the kernel paused at once on a question card because the person's app-attention alerts are muted ("Career did not wait for your answer to its question, because your app-attention alerts are muted.") ended waiting on an answer, as one that waited five minutes did: the job is given back to the choice once no question on Answers to review holds it.
 */
'use strict';
const {createChildLogger}=require('@/shared/logger');
const runs=require('./career-apply-runs'),turn=require('./career-documents-turn'),regen=require('./career-regenerate'),board=require('./career-board-state');
const limit=require('./career-employer-limit'),batch=require('./career-apply-batch');
const logger=createChildLogger({module:'career-apply-for-me-ends'});
/** How many times at most Apply for me gives one job back to its choice after transient ends, in one run. */
const RETRIES=3;
/** The most jobs one read of Answers to review checks: it lists at most 20 jobs under one question. */
const CHECK_JOBS=20;
/** Ends that are final in the run, in Career's own words, each read from its start. */
const FINAL=[
 /^Submitted by /,/^Career already sent this application\b/,/^Already applied\b/,/^This application is already (recorded|submitted)\b/,
 /^Career pressed Submit once\b/,/^Career did not see the employer/,/^Left open in its Chrome window\b/,/^This page already shows an application receipt\b/,
 /^Career['’]s documents did not match your record:/,
 /^The employer['’]s (site says this job|posting) is no longer open\b/,/^This employer posting is unavailable\b/,/^This job is no longer in Career\b/,/^This posting is no longer available\b/,
 /^The run['’]s tab went to another site\b/,/^The page asks for payment or bank details\b/,
 /^You (skipped|stopped|removed) (it|this job)\b/,/^(Skipped|Stopped) while it waited for you\b/,/^Stopped with the queue\b/,/^The queue was stopped before this job\b/,
];
/** Transient ends, in Career's own words, each with the kind of cause checked before the job is chosen again. */
const TRANSIENT=[
 ['answer',/^Stepped past while it waited for you: Needs your answer\b/],['answer',/^Career waited \d+ minutes? for you to answer its questions?\b/],
 ['answer',/^Career did not wait for your answer to its questions?\b/],
 ['form',/^Career is already filling in this job['’]s form with other documents\b/],['form',/^Replaced by a newer approval\b/],['form',/^Put back in Fill in several with your answer\b/],
 ['documents',/Career is writing them again now; approve it once they are new\.$/],
 ['limit',/^Career applies to at most \d+ jobs? at /],
];
/** States an end is final in, whatever its words: sent, or perhaps sent and left with the person. */
const FINAL_STATES=new Set(['submitted','ready','needs-you']);
/** Apply for me's own ends about documents: Generate again could not write them, or they were written twice and still could not be approved. */
const DOCUMENT_STATES=new Set(['documents','unwritten']);
/** The kinds of transient end, each with the words of the check that gave its job back. */
const AGAIN={answer:'no question on Answers to review holds it now',form:'no other run of yours holds its form now',documents:'its documents are new',
 limit:'its employer has room under your limit now'};
/** What Didn't go through says to do about an end of Apply for me's own that it tries again by itself once its cause is gone. */
const WAITS={form:'Nothing to do: Apply for me tries it again by itself once no other run of yours holds its form.',
 documents:'Open the job and press Generate résumé & cover letter, or let Generate again write them; Apply for me tries it again once they are new.'};
/** What Didn't go through says to do about a job Apply for me gave back as often as it may. */
const CAPPED_NEXT='Open the job to see what it needs, or apply to it yourself; Apply for me tries it again the next time you switch it on.';
const iso=now=>new Date(now).toISOString();

/**
 * @description What kind of end a job's end in Apply for me's run is: 'final'; a transient kind ('answer', 'form',
 * 'documents', 'limit') whose cause is checked before the job is chosen again; or 'other', ended for the run as before.
 * Read from the end's state and its words (a "Paused: " the queue put before a run's own words set aside), so an end kept by
 * an earlier Career is read the same way. @param {{state?:string,why?:string}} end @returns {string}
 */
function kindOf(end){
 const said=String(end?.why||'').replace(/^(Paused: )+/,'');
 if(FINAL_STATES.has(end?.state)||FINAL.some(shape=>shape.test(said)))return 'final';
 const found=TRANSIENT.find(([,shape])=>shape.test(said));
 if(found)return found[0];
 return DOCUMENT_STATES.has(end?.state)?'documents':'other';
}
/**
 * @description The jobs among these that no question on Answers to review holds now, read at most CHECK_JOBS at a time; none
 * of a read that cannot tell (questionsHeld answers null or throws), so those jobs wait for the next step.
 * @param {object[]} items [{id}] @param {{questionsHeld?:Function}} input questionsHeld(ids): Promise<Set<number>|null>. @returns {Promise<number[]>}
 */
async function answersGone(items,{questionsHeld}){
 if(!items.length||typeof questionsHeld!=='function')return [];
 const out=[];
 for(let at=0;at<items.length;at+=CHECK_JOBS){
  const ids=items.slice(at,at+CHECK_JOBS).map(item=>item.id);
  let held=null;
  try{held=await questionsHeld(ids);}catch(error){logger.error({err:error,jobs:ids.length},'answers to review unreadable for apply for me');}
  if(held instanceof Set)out.push(...ids.filter(id=>!held.has(id)));
 }
 return out;
}
/**
 * @description The jobs among these whose form no run of the person's holds now: a run that holds the job (approved, on the
 * computer or paused, while its approval lasts) and that a new approval of other documents does not replace (one on the
 * computer, or one that pressed Submit; career-apply-runs replaceable). None when the runs cannot be read.
 * @param {object[]} items [{id}] @param {{dir:string,now:number}} input @returns {number[]}
 */
function formsFree(items,{dir,now}){
 if(!items.length)return [];
 let all;try{all=Object.values(runs.read(dir).runs);}catch(error){logger.error({err:error},'apply runs unreadable for apply for me');return [];}
 const holds=id=>all.some(run=>run.postingId===id&&runs.HOLDING.has(run.status)&&Date.parse(run.expiresAt)>now&&!runs.replaceable(run));
 return items.map(item=>item.id).filter(id=>!holds(id));
}
/**
 * @description The jobs among these whose documents were written after the job ended, are today's (career-documents-turn
 * staleWhy) and are not in Generate again's line now: Generate again, or the person, made them new.
 * @param {object[]} items [{id, end}] @param {{dir:string,jobs:object[],inLine:Set<number>,now:number}} input @returns {number[]}
 */
function documentsNew(items,{dir,jobs,inLine,now}){
 if(!items.length)return [];
 let receipts;try{receipts=board.readBoardState(dir).jobs||{};}catch(error){logger.error({err:error},'board state unreadable for apply for me');return [];}
 const byId=new Map(jobs.map(job=>[job.id,job])),folders=regen.packetFolders(dir);
 return items.filter(({id,end})=>{
  const row=byId.get(id),receipt=receipts[id]||null;
  if(!row||!row.has_resume||!row.has_cover||inLine.has(id))return false;
  return turn.madeAt(row,receipt)>Date.parse(end.at||'')&&turn.staleWhy({row,folder:turn.folderOf(row,dir)||folders.get(id)||null,receipt,now})==='';
 }).map(item=>item.id);
}
/**
 * @description The jobs among these whose employer has room under the person's Most applications to one employer now,
 * counting their applications there and the queue's jobs waiting and started there (career-employer-limit forPutBack).
 * @param {object[]} items [{id}] @param {{jobs:object[],applied:object[],queue:object|null,setting:object}} input @returns {number[]}
 */
function limitRoom(items,{jobs,applied,queue,setting}){
 if(!items.length)return [];
 const as=job=>({postingId:job.id,title:job.title||'',company:job.company||''}),byId=new Map(jobs.map(job=>[job.id,job]));
 const room=limit.forPutBack(queue,{applied:applied.map(as),setting});
 return items.map(item=>byId.get(item.id)).filter(job=>job&&!room.why(as(job))).map(job=>job.id);
}
/** @description The jobs among the due ends whose cause is gone now, each kind checked once. @returns {Promise<Set<number>>} */
async function causesGone(due,input){
 const of=kind=>due.filter(item=>item.kind===kind);
 return new Set([...await answersGone(of('answer'),input),...formsFree(of('form'),input),...documentsNew(of('documents'),input),...limitRoom(of('limit'),input)]);
}
/**
 * @description Give back to Apply for me's choice each job whose transient end's cause is gone: its end leaves the run's
 * ended jobs, and retried keeps how many times it was given back, when, and why in words; its documents may be written again
 * as for any chosen job (its writes start again). A job given back RETRIES times already keeps its end, now final for the
 * run, with the words saying so (capped). Final ends, ends whose cause Career cannot tell, and those whose cause holds stay.
 * @param {object} state Apply for me's record of the run (ended, writing, retried). @param {{dir:string,jobs:object[],
 * applied:object[],queue:object|null,inLine:Set<number>,setting:object,now:number,questionsHeld?:Function}} input What the
 * step read: the saved jobs as it decorated them, the person's applications ({id, title, company}), the queue, Generate
 * again's line, the setting. @returns {Promise<number[]>} The jobs given back.
 */
async function reconsider(state,input){
 const due=Object.entries(state.ended).map(([key,end])=>({id:Number(key),end,kind:kindOf(end)})).filter(item=>Object.hasOwn(AGAIN,item.kind)&&!item.end.capped);
 if(!due.length)return [];
 const gone=await causesGone(due,input),back=[];
 for(const {id,end,kind} of due){
  if(!gone.has(id))continue;
  const tried=state.retried[id]?.count||0;
  if(tried>=RETRIES){
   state.ended[id]={...end,capped:{at:iso(input.now),why:batch.words(`Career tried it again ${RETRIES} times after ends that passed, and it did not go through. The last time: ${end.why}`)}};
   continue;
  }
  state.retried[id]={count:tried+1,at:iso(input.now),kind,why:batch.words(`Tried again because ${AGAIN[kind]}. It had ended: ${end.why}`)};
  delete state.ended[id];delete state.writing[id];back.push(id);
 }
 if(back.length)logger.info({again:back.length},'apply for me gave jobs back whose end passed');
 return back;
}
/**
 * @description Whether an end came after its job was last given back (or it never was), so an end already read once is never
 * read again after the job went back. @param {object} state @param {number|string} id @param {string} at When it ended.
 * @returns {boolean}
 */
const afterRetry=(state,id,at)=>!(Date.parse(at||'')<=Date.parse(state.retried?.[id]?.at||''));
/**
 * @description How Didn't go through lists an end of Apply for me's own: a job given back as often as it may, with the words
 * that say so, from then; one it tries again by itself once its cause is gone, with what to do meanwhile.
 * @param {number} postingId @param {object} end @param {string} code Apply for me's code for the end. @returns {object}
 */
function listed(postingId,end,code){
 if(end.capped)return {postingId,code:'retries',why:end.capped.why,next:CAPPED_NEXT,since:end.capped.at};
 const waits=WAITS[kindOf(end)];
 return {postingId,code,why:end.why,since:end.at,...(waits?{next:waits}:{})};
}
module.exports={RETRIES,CHECK_JOBS,kindOf,reconsider,afterRetry,listed};
