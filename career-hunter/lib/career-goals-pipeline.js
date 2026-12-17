'use strict';
const store=require('./career-goals-store');
const {when,count}=require('./career-goals-checks');

const HOUR=3600000;
/** The mail check runs every 15 minutes; one more than this old is run now. */
const MAIL_STALE_MS=HOUR;
/** The time the mail check needs before the call's end to be worth starting. */
const MAIL_NEEDS_MS=25000;
/** Pages a question links to, under the package's mount. */
const PAGES={saved:'/api/career-hunter/saved-answers-ui',answers:'/api/career-hunter/answers-to-review-ui',
  queue:'/api/career-hunter/board-native?view=queue',tracking:'/api/career-hunter/applications-tracking',connections:'/cockpit/?screen=connections'};

/** @description The applications sent in the last seven days, from the person's own rows. @returns {number|null} */
function sentThisWeek(env){
  const db=env.deps.openDb(env.sub);if(!db)return null;
  try{return Number(db.prepare("SELECT count(*) AS n FROM user_signals WHERE applied_at IS NOT NULL AND julianday(applied_at)>=julianday(?)-7")
    .get(new Date(env.now).toISOString()).n);}
  catch{return null;}finally{db.close();}
}
/** @description What waits in the person's application pipeline: the pause, Fill in several and Answers to review. @returns {Promise<object>} */
async function pipelineFacts(env){
  const paused=env.deps.paused(env.dir),queue=env.deps.queue(env.dir);
  const answers=await env.deps.answersWaiting(env.sub,env.dir).catch(()=>null);
  return {paused:{on:paused.on,since:paused.since},queue:queue?.counts||null,answers:answers?{count:answers.count,jobs:answers.jobs}:null,
    applyForMe:env.deps.applyForMe(env.dir),sentThisWeek:sentThisWeek(env)};
}
/** @description The waiting work in words: "2 waiting in Fill in several, 23 questions on Answers to review for 12 jobs". @returns {string} */
function waitingWords(f){
  const parts=[];
  if(f.queue)for(const [key,label] of [['waiting','waiting in Fill in several'],['needsYou','waiting on you in Fill in several'],['ready','ready to send']])
    if(f.queue[key])parts.push(f.queue[key]+' '+label);
  if(f.answers?.count)parts.push(count(f.answers.count,'question')+' on Answers to review for '+count(f.answers.jobs,'job'));
  return parts.join(', ');
}
/** @description Applications moving: reports the pause and what waits, and asks; it never acts on an application. @returns {Promise<object>} */
async function submissions(env){
  const f=await pipelineFacts(env),waiting=waitingWords(f),sent=f.sentThisWeek===null?'':' Sent in the last 7 days: '+f.sentThisWeek+'.';
  if(f.paused.on){
    return {status:'attention',facts:f,summary:'Applications are paused (your switch on Saved answers, since '+when(f.paused.since)+'). Career approves, starts and sends nothing while it is on.'
      +(waiting?' Waiting: '+waiting+'.':'')+sent,
      questions:[{key:'submissions:paused:'+(f.paused.since||''),kind:'open',link:PAGES.saved,
        text:'Applications are paused since '+when(f.paused.since)+'.'+(waiting?' Waiting: '+waiting+'.':'')+' Turn Applications paused off on Saved answers when you want them to move again.'}]};
  }
  const questions=[];
  if(f.queue?.needsYou)questions.push({key:'submissions:needs-you',kind:'open',link:PAGES.queue,
    text:count(f.queue.needsYou,'job')+' in Fill in several '+(f.queue.needsYou===1?'waits':'wait')+' on you. Open Fill in several to answer.'});
  if(f.answers?.count)questions.push({key:'submissions:answers',kind:'open',link:PAGES.answers,
    text:count(f.answers.count,'question')+' from application forms '+(f.answers.count===1?'waits':'wait')+' on you on Answers to review ('+count(f.answers.jobs,'job')+' held).'});
  return {status:questions.length?'attention':'ok',facts:f,questions,
    summary:(waiting?'Waiting: '+waiting+'.':'Nothing waits in Fill in several or on Answers to review.')+sent+(f.applyForMe?' Apply for me is on.':'')};
}

/** @description Runs the mail check now when it is more than an hour old and the call has time for it. @returns {Promise<string|null>} What it did. */
async function freshenMail(env,mail){
  const last=Date.parse(mail.lastSuccessAt||'');
  if(Number.isFinite(last)&&env.now-last<MAIL_STALE_MS)return null;
  if(env.left()<MAIL_NEEDS_MS)return 'The mail check is more than an hour old; there was no time to run it in this check, so the next one does.';
  const result=await env.deps.mailCheck(env.sub,env.dir).catch(error=>({error:String(error?.message||error)}));
  return result?.error?'Ran the mail check now; it answered: '+String(result.error).slice(0,200):'Ran the mail check now (it was more than an hour old).';
}
/** The review list's kinds, as one and as many. */
const REVIEW_KINDS=[['unmatched','email matching no application','emails matching no application'],
  ['unconfirmed','application with no confirmation email seen','applications with no confirmation email seen'],
  ['which','email that could be two applications','emails that could be two applications'],['unsure','reading Career is not sure of','readings Career is not sure of']];
/** @description The review list counted by kind. @returns {{unmatched:number,unconfirmed:number,which:number,unsure:number,total:number,newest:string|null}} */
function reviewCounts(list){
  const out={unmatched:0,unconfirmed:0,which:0,unsure:0,total:list.length,newest:list[0]?.date||null};
  for(const item of list)if(item.type in out)out[item.type]+=1;
  return out;
}
/** @description Inbox matched: the mail check is current, the newest emails are filed and sure rejections closed, and the review list is counted. @returns {Promise<object>} */
async function inbox(env){
  let mail=env.deps.mailState(env.dir);
  const did=[],ran=await freshenMail(env,mail);
  if(ran){did.push(ran);mail=env.deps.mailState(env.dir);}
  const view=await env.deps.lifecycleSync(env.sub,env.dir);
  if(!view)return {status:'unknown',did,summary:'Career has no application records to match mail to yet.'};
  const r=reviewCounts(view.review||[]),m=view.metrics||{},facts={mailbox:mail.mailbox,lastSuccessAt:mail.lastSuccessAt||null,error:mail.error||null,review:r,
    applied:m.applied,confirmed:m.confirmed,closedNow:view.closedNow?.length||0};
  if(view.closedNow?.length)did.push('Closed and archived '+count(view.closedNow.length,'application')+' an employer’s email said is not moving forward (Undo is on Application tracking).');
  const checked='Mail checked '+when(mail.lastSuccessAt)+(mail.mailbox?' ('+mail.mailbox+')':'')+'.';
  const funnel=Number.isSafeInteger(m.applied)?' '+m.applied+' applications, '+m.confirmed+' confirmed by the employer’s email.':'';
  const lines=REVIEW_KINDS.filter(([key])=>r[key]).map(([key,one,many])=>r[key]+' '+(r[key]===1?one:many));
  if(mail.error&&!(env.now-Date.parse(mail.lastSuccessAt||'')<2*HOUR))
    return {status:'problem',facts,did,summary:'The mail check is failing: '+String(mail.error).slice(0,200)+' '+checked,alertKey:'inbox:error:'+String(mail.error).slice(0,80),
      questions:[{key:'inbox:connect',kind:'open',link:PAGES.connections,text:'Career cannot read your mailbox: '+String(mail.error).slice(0,200)+' Reconnect Gmail in Connections.'}]};
  if(!r.total)return {status:'ok',facts,did,summary:checked+funnel+' Nothing waits on the review list.'};
  return {status:'attention',facts,did,summary:checked+funnel+' To review: '+lines.join(', ')+'.',
    questions:[{key:'inbox:review:'+(r.newest||''),kind:'open',link:PAGES.tracking,
      text:r.total+' item'+(r.total===1?'':'s')+' wait on To review in Application tracking ('+lines.join(', ')+'). File each email under its application, or press Not about an application.'}]};
}

/** @description Questions waiting on you: every goal's open question, Answers to review, and the calendar blocks waiting for approval. @returns {Promise<object>} */
async function questions(env){
  const open=store.openQuestions(env.state).filter(q=>q.goal!=='questions');
  const answers=await env.deps.answersWaiting(env.sub,env.dir).catch(()=>null);
  const cards=env.deps.calendarWaiting(env.dir);
  const details=open.map(q=>q.text);
  if(answers?.count&&!open.some(q=>q.key==='submissions:answers'))details.push(count(answers.count,'question')+' on Answers to review.');
  if(cards.length)details.push(count(cards.length,'calendar block')+(cards.length===1?' waits':' wait')+' for your approval in Approvals: '+cards.map(c=>c.summary).join('; ')+'.');
  const facts={open:open.length,answers:answers?.count||0,calendar:cards.length};
  if(!details.length)return {status:'ok',facts,summary:'Nothing waits on you.'};
  return {status:'attention',facts,details,
    summary:count(details.length,'thing')+' wait'+(details.length===1?'s':'')+' on you: '+count(open.length,'question')+' from your goals'
      +(answers?.count?', '+count(answers.count,'question')+' on Answers to review':'')+(cards.length?', '+count(cards.length,'calendar block')+' to approve':'')+'.'};
}

module.exports={submissions,inbox,questions,pipelineFacts,waitingWords,reviewCounts,PAGES,MAIL_STALE_MS};
