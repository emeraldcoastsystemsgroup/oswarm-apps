'use strict';
const crypto=require('node:crypto');
const {openUserDb}=require('../routes/career-user-store');
const {runCareerCliAsync}=require('../routes/career-engine-dispatch');
const emailUpdates=require('./career-email-updates');
const interviewMail=require('./career-interview-mail');
const helper=require('./career-interview-helper');
const study=require('./career-interview-study');
const replyVoice=require('./career-reply-voice');

const MAX_JOBS=10,MAIL_BUDGET_MS=30000,STUDY_AGAIN_MS=6*3600000;

/** @description The person's interviews, the soonest first, those with no time after. @returns {Array<{id:number,title:string,company:string,interviewAt:string|null}>} */
function interviews(sub){
  const db=openUserDb(sub);if(!db)return [];
  try{
    return db.prepare(`SELECT s.posting_id AS id,p.title,c.name AS company,s.interview_at AS interviewAt FROM user_signals s
      JOIN corpus.postings_corpus p ON p.id=s.posting_id JOIN corpus.companies c ON c.id=p.company_id
      WHERE s.status='interview' ORDER BY s.interview_at IS NULL, s.interview_at LIMIT ?`).all(MAX_JOBS)
      .map(row=>({...row,id:Number(row.id),title:String(row.title||'').trim()}));
  }finally{db.close();}
}
/** @description The newest message the mail check matched to one job, or null. @returns {object|null} */
function newestEvent(state,id){
  return (state.events||[]).filter(e=>Number(e.postingId)===id&&!e.needsReview).sort((a,b)=>String(a.date).localeCompare(String(b.date))).at(-1)||null;
}
/** @description Reads one interview's mail again when the check matched newer mail than was read, inside what is left of the sweep's budget. @returns {Promise<object|null>} */
async function freshMail(dir,id,newest,fetcher,deadline){
  const kept=interviewMail.readSaved(dir,id);
  if(!newest||kept&&!kept.error&&kept.messages?.some(m=>m.messageId===newest.messageId))return kept;
  if(performance.now()>deadline-2000)return kept;
  return interviewMail.collect(dir,id,fetcher,{deadline});
}
/** @description Starts one interview guide in the background with the interview's mail. @returns {Promise<boolean>} Whether it started. */
async function startGuide(ctx,sub,dir,id,mail,fetcher,deadline){
  const requestId='helper-'+crypto.randomUUID();
  const started=await runCareerCliAsync(ctx.pool,sub,['interview-prepare'],{CH_JOB:String(id),CH_REQUEST_ID:requestId,
    CH_QUESTION_ID:'',CH_ANSWER:'',CH_PLAN_ID:'',CH_SECONDS:'',CH_INTERVIEW_MAIL:mail?interviewMail.forEngine(mail):'',
    CH_START_GATE:helper.startGate(requestId),CH_SENT_MAIL:await sentReplies(dir,fetcher,deadline)});
  if(started?.started)helper.openStartGate(dir,requestId);
  return Boolean(started?.started);
}
/** @description The person's sent replies for a run the sweep starts, when their voice is a day old and time is left; else ''. @returns {Promise<string>} */
async function sentReplies(dir,fetcher,deadline){
  if(!replyVoice.due(dir)||performance.now()>deadline-8000)return '';
  try{return replyVoice.forEngine(await replyVoice.collect(dir,fetcher,{deadline:deadline-4000}),replyVoice.readSaved(dir));}catch{return '';}
}
/** @description Writes the study material one interview's topics still lack, at most once in six hours an interview. @returns {Promise<boolean>} Whether a run started. */
async function startStudy(ctx,sub,dir,item,record,entry,now,fetcher,deadline){
  if(!record?.plan||now-Date.parse(entry.studyAt||0)<STUDY_AGAIN_MS||performance.now()>deadline-10000)return false;
  if(!study.view(dir,item.id,record).topics.some(t=>!t.written))return false;
  const begun=await study.start(ctx,sub,dir,item.id,record,{requestId:'helper-'+crypto.randomUUID(),fetcher,deadline:deadline-3000,
    sent:await sentReplies(dir,fetcher,deadline)});
  if(!begun?.started?.started)return false;
  entry.studyAt=new Date(now).toISOString();return true;
}
/** @description Sends the due reminders for one interview and records each as sent; a failed send is tried at the next sweep. @returns {Promise<string[]>} The keys sent. */
async function remind(ctx,state,entry,item,now,zone,preview){
  const sent=[];
  if(preview)return helper.due(item,entry,now,zone,helper.pageLink(state,item.id)).map(r=>({key:r.key,text:r.text}));
  if(typeof ctx.notify!=='function')return sent;
  for(const reminder of helper.due(item,entry,now,zone,helper.pageLink(state,item.id))){
    try{await ctx.notify(helper.TOPIC,reminder.text);}catch{continue;}
    const at=new Date(now).toISOString();
    entry.sent[reminder.key]=at;if(reminder.also)entry.sent[reminder.also]=at;
    sent.push(reminder.key);
  }
  return sent;
}
/**
 * @description One sweep over the person's interviews.
 * @param {object} ctx The package context (pool, notify). @param {string} sub The person. @param {string} dir Their store.
 * @param {{now?:number,fetcher?:Function,read:Function,zone?:string,preview?:boolean}} options read(dir,id) gives the saved interview record; preview says what would be sent and started, and sends, starts and records nothing.
 * @returns {Promise<{interviews:number,notified:string[],prepared:number|null,wouldSend?:object[]}>}
 */
async function sweep(ctx,sub,dir,{now=Date.now(),fetcher=fetch,read,zone=helper.DEFAULT_ZONE,preview=false}={}){
  const state=helper.read(dir),mailState=emailUpdates.read(dir),deadline=performance.now()+MAIL_BUDGET_MS;
  const notified=[],wouldSend=[];let prepared=null,studied=null;
  const list=interviews(sub);
  for(const item of list){
    const entry=helper.job(state,item.id),newest=newestEvent(mailState,item.id);
    const mail=await freshMail(dir,item.id,newest,fetcher,deadline).catch(()=>null);
    let record=null;try{record=read(dir,item.id);}catch{record=null;}
    // The guide's calendar invitation gives the time until the mail check records it as interview_at.
    const view={...item,interviewAt:item.interviewAt||record?.plan?.interview?.meeting?.start||null,plan:record?.plan,awaiting:mail?.awaiting||[],stepDone:entry.stepDone};
    const due=helper.guideDue(record,newest,entry,now);
    if(preview){wouldSend.push(...(await remind(ctx,state,entry,view,now,zone,true)).map(r=>({postingId:item.id,guideDue:due,...r})));continue;}
    if(prepared===null&&due&&await startGuide(ctx,sub,dir,item.id,mail,fetcher,deadline).catch(()=>false)){
      prepared=item.id;entry.preparedFor=newest?.messageId||null;entry.preparedAt=new Date(now).toISOString();
    }else if(prepared===null&&studied===null&&!due&&await startStudy(ctx,sub,dir,item,record,entry,now,fetcher,deadline).catch(()=>false))studied=item.id;
    notified.push(...(await remind(ctx,state,entry,view,now,zone)).map(key=>item.id+':'+key));
  }
  if(preview)return {interviews:list.length,notified,prepared,wouldSend,preview:true};
  state.lastSweepAt=new Date(now).toISOString();
  helper.write(dir,state);
  return {interviews:list.length,notified,prepared,studied};
}
module.exports={sweep,interviews};
