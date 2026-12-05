/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.8 (the owner, 2026-11-28: "i dont know why so many of these jobs didnt submit.. litterealy there was the zone 5 technology job.. i didnt have to update anything but a yes or no question that was somthing that should have been on file"): POST /apply-settle, the answer the signed-in person's own record gives a question their assisted application run meets, asked by the kernel's own run while the form is open, before it raises the card (the route this package declares as applyCardSettle). Only the kernel's run is answered (its x-oshal-trigger mark; a browser's request carries none and is refused before anything is read), and only for one of the person's own runs being filled in now: its attempt, its job, and a card whose id is the one the kernel derives from that run and the question's id. The answer is career-answers-settle settle() over that job's person view (career-apply-record-person forJob, the view the packet's record answers are built from) and Saved answers, every one of them counting (the person's own answers in Answers to review too; a written or pay answer only for the jobs it was given for, career-apply-written forJob): the option's exact words for a list, the words for a box, {status:'none'} for anything the record does not answer, a check that a person is human and a month card (it fills the record). An answer is kept in Answers to review as answered automatically from the record (career-answers-review answeredLive), so the person sees and can change it, and in the question bank (career-apply-question-bank remember), so the next approval's packet carries it. Logged: the run, the attempt, the question's id, the status and the rule, never an answer.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.13 (Coinbase's Greenhouse form, 2026-11-29 and 30: its Employment block's Company name, Title, Start date month and End date month waited on cards, and its End date year took the education rule's graduation year): a card may carry its entry, the block of a repeated section its box sits in (the kernel's run reads it: the section's words, the block's place, how many blocks the page shows, the labels of its boxes; one out of its closed shape refuses the card). Such a box of an Employment or Education block is answered by the block's place in the person's own record (career-apply-record-history.js settle), before and instead of Saved answers, whose words every block shares, or is none for the person; a box of any other block takes the record and Saved answers as before, and one the page does not require (the kernel asks the record about it, never the person) only its place. An answer by a block's place is not kept in Answers to review or the question bank: three blocks ask "Company name" in the same words, and an answer kept by words would be given to every block. A card without an entry is answered exactly as before.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.15 (the quality plan of 2026-11-30, item 2: 13 cards reached the owner only because another Career run held his store when the form asked, and the kernel's busy answer stood in for the record's). The answer reads only and writes nothing: the kernel asks the route as a read of the person's published files (kernel host career.rs), so it never waits on, or meets, a document run that holds their store. What it kept before it answered (the answer listed under Answers to review's Answered automatically, the question in the question bank) is kept when Career reads the run's end instead (career-apply-sync.js bookRecordAnswers, from the kernel's own record of each card the record answered, from: record:<rule>), so the person still sees and can change every answer. It also matches by meaning (career-answers-settle with the run's employer, its job and the model's judgements, career-answers-meaning.js), and a Saved answer to a question about another employer itself is never this one's (career-apply-written forJob with the run's company).
 * 4 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.17 (the quality plan of 2026-11-30, item 4): the answer may also be the direct answer Career's reading of the person's record keeps for the question (career-answers-analysis.js reader, the rule analysis-direct, the settle chain's last step): only a reading already kept, checked again against the record as it is now, so the form's question never waits on a model; an inference is never typed here.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | Career 1.81.0: passes the general answer bucket (career-answers-bucket.js read(dir)) to settleOf.settle() on the fast read-only path and preserves card.multiple on cardOf().
 */
'use strict';
const runs=require('./career-apply-runs'),answers=require('./career-apply-answers'),kinds=require('./career-answers-kinds');
const settleOf=require('./career-answers-settle'),meaning=require('./career-answers-meaning'),bucket=require('./career-answers-bucket');
const recordPerson=require('./career-apply-record-person'),codes=require('./career-apply-codes'),{cardId}=require('./career-apply-sync');
const written=require('./career-apply-written'),history=require('./career-apply-record-history'),analysis=require('./career-answers-analysis');

const ID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/,QUESTION=/^question:[a-f0-9]{64}$/,CARD=/^apply-[a-f0-9]{32}$/;
const BODY=['intentId','attempt','postingId','submissionId','card'],CARD_KEYS=['id','question','questionId','kind','options','multiple','required','slot','entry'];
const MAX_QUESTION=2000,MAX_OPTIONS=100,MAX_OPTION=300;
/** The kernel's whole answer when the record has none: its closed shape takes nothing more. */
const NONE=Object.freeze({status:'none'});
/** A rule's name as the kernel takes one: 1 to 64 lower-case letters, digits and dashes. */
const RULE=/^[a-z0-9-]{1,64}$/;
const plain=value=>typeof value==='string'?value.replace(/[\u0000-\u001f\u007f]+/g,' ').replace(/\s+/g,' ').trim():'';

/**
 * @description The card the kernel's run asks about, read in its closed shape: its id, question, question id, field
 * kind, options, whether several may be chosen, whether the page requires it, its slot, and, for a box of one block of a
 * repeated section, its entry (career-apply-record-history entryOf: the section, the block's place, how many, its boxes).
 * An entry out of its shape refuses the card. @param {*} card @returns {object|null}
 */
function cardOf(card){
 if(!card||typeof card!=='object'||Array.isArray(card)||Object.keys(card).some(key=>!CARD_KEYS.includes(key)))return null;
 const text=plain(card.question),options=Array.isArray(card.options)?card.options:null;
 if(!text||text.length>MAX_QUESTION||!options||options.length>MAX_OPTIONS||!options.every(option=>typeof option==='string'&&plain(option)&&option.length<=MAX_OPTION))return null;
 if(!CARD.test(card.id||'')||!QUESTION.test(card.questionId||'')||(card.kind!==undefined&&!kinds.KINDS.includes(card.kind)))return null;
 const entry=card.entry==null?null:history.entryOf(card.entry);if(card.entry!=null&&!entry)return null;
 return {id:card.id,text,questionId:card.questionId,kind:card.kind||'',options:options.map(plain),multiple:card.multiple===true,slot:typeof card.slot==='string'&&card.slot?card.slot:null,
  required:card.required!==false,entry};
}
/**
 * @description What the kernel's run asks, checked against the person's own store: one of their runs being filled in
 * now, of this attempt and this job, and a card whose id the kernel derives from that run and the question's id.
 * @param {string} dir The person's own store. @param {object} body The request. @param {number} now
 * @returns {{run:object,card:object}|{why:string}}
 */
function asked(dir,body,now){
 if(!body||typeof body!=='object'||Object.keys(body).some(key=>!BODY.includes(key))||!ID.test(body.intentId||'')||!Number.isSafeInteger(body.attempt)||body.attempt<1||!Number.isSafeInteger(body.postingId))return {why:'shape'};
 const card=cardOf(body.card);if(!card)return {why:'shape'};
 let run;try{run=runs.get(dir,body.intentId);}catch{return {why:'not-his'};}
 if(!codes.ACTIVE.has(run.status)||run.attempts.at(-1)?.n!==body.attempt||!(Date.parse(run.expiresAt)>now)||run.postingId!==body.postingId)return {why:'not-now'};
 if(cardId(run.id,card.questionId)!==card.id)return {why:'not-its-card'};
 return {run,card};
}
/**
 * @description The answer the person's own record gives the card's question for this job, or none: Saved answers first
 * (every one the job may carry, the person's own answers in Answers to review too, since this is a question of a run and
 * no entry of Answers to review; a written or pay answer only for the jobs it was given for), then the record's rules
 * (career-answers-settle settle). A check that a person is human, a month
 * card and a card with a slot are never answered. @param {string} sub @param {string} dir @param {object} run @param {object} card
 * @param {{profile:Function,posting:Function,home:Function}} deps What forJob reads with. @returns {Promise<object|null>} {value, rule, source}
 */
async function fromRecord(sub,dir,run,card,deps){
 const kind=kinds.kindOf(card.text,card.options);
 if(card.slot||kind==='check'||kind==='month')return null;
 const question={key:null,text:card.text,options:card.options,multiple:card.multiple===true,ids:[card.questionId],kind};
 const person=await recordPerson.forJob(sub,dir,run.postingId,deps);
 // A box of one block of an Employment or Education section: the record's role or school in the block's place, or the
 // person's; never a saved answer by its words, which every block shares. A box the page does not require is asked only so.
 if(card.entry){
  const placed=history.settle({question:card.text,options:card.options,entry:card.entry},person);
  if(placed||!card.required)return placed&&!placed.none?placed:null;
 }
 // A written or pay answer only for the jobs it was given for, an employer's own only there, as every approval's packet.
 // Career's kept reading of the record too (a direct answer only), never a model call while the form waits.
 const ctx={employer:run.company||'',postingId:run.postingId,judgements:meaning.judged(dir),reading:analysis.reader(dir),buckets:bucket.read(dir)};
 return settleOf.settle(question,person,written.forJob(answers.read(dir),run.postingId,run.company||''),null,ctx);
}
/**
 * @description POST /apply-settle's answer: {status:'answered', value, rule} when the person's record or Saved answers
 * answer the card's question, else {status:'none'}. It reads only and writes nothing, so the kernel asks it as a read and it
 * answers while a Career run holds the person's store; the answer is kept under Answers to review and in the question bank
 * when Career reads the run's end (career-apply-sync.js bookRecordAnswers, from the kernel's record of the card). A box of a
 * block is never kept there: its id is the block's. @param {string} sub The signed-in person. @param {string} dir Their own store.
 * @param {object} body {intentId, attempt, postingId, submissionId, card}. @param {object} deps {profile, posting, home,
 * log}: what forJob reads with, and where the outcome is noted. @param {number} [now] @returns {Promise<object>}
 */
async function answer(sub,dir,body,deps,now=Date.now()){
 const log=typeof deps?.log==='function'?deps.log:()=>{},found=asked(dir,body,now);
 if(!found.run){log({status:'none',why:found.why});return NONE;}
 const {run,card}=found,noted=(status,rule='')=>log({run:run.id,attempt:body.attempt,questionId:card.questionId,status,rule});
 const settled=await fromRecord(sub,dir,run,card,deps);
 if(!settled){noted('none');return NONE;}
 const rule=RULE.test(settled.rule||'')?settled.rule:settled.source==='saved'?'saved-answer':'record';
 noted('answered',rule);
 return {status:'answered',value:settled.value,rule};
}
module.exports={answer,asked,cardOf,fromRecord,NONE};
