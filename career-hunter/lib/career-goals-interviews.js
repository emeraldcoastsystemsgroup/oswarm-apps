'use strict';
const store=require('./career-goals-store');
const {when,count}=require('./career-goals-checks');

const HOUR=3600000;
/** The helper sweeps every 30 minutes; one quiet this long is run now. */
const SWEEP_STALE_MS=75*60000;
/** The time a helper sweep needs before the call's end to be worth starting. */
const SWEEP_NEEDS_MS=35000;
/** An interview this close with no prep pack goes to the person's phone. */
const SOON_MS=26*HOUR;

/** @description The interview page's address for one job, at the person's public address when Career knows it. @returns {string} */
function pageLink(origin,id){return (String(origin||'').startsWith('https://')?origin:'')+'/api/career-hunter/interview?postingId='+id;}

/** @description A next step in at most 200 characters, cut at a word, with no closing full stop. @returns {string} */
function shortStep(text){
  const clean=String(text).replace(/\s+/g,' ').trim().replace(/[.\s]+$/,'');
  return clean.length<=200?clean:clean.slice(0,199).replace(/\s+\S*$/,'')+'\u2026';
}
/** @description One interview as the goal reads it: its time, prep pack, study and next step. @returns {object} */
function describe(env,item,helperState){
  let record=null;try{record=env.deps.interviewRecord(env.dir,item.id);}catch{record=null;}
  const plan=record?.plan||null,meeting=plan?.interview?.meeting||{};
  let study=null;try{study=plan?env.deps.studyView(env.dir,item.id,record):null;}catch{study=null;}
  const step=plan?.interview?.nextStep||null,entry=helperState.jobs?.[item.id]||{};
  return {...item,interviewAt:item.interviewAt||meeting.start||null,endsAt:meeting.end||null,preparedAt:record?.preparedAt||null,hasPlan:Boolean(plan),
    topics:(study?.topics||[]).map(t=>t.name||t.key),written:study?.counts?.written||0,total:study?.counts?.total||0,sent:study?.sent||null,
    step:step?.action?{action:shortStep(step.action),done:Boolean(entry.stepDone)}:null,link:pageLink(helperState.origin,item.id)};
}
/** @description One interview in one line for the page and the briefing. @returns {string} */
function line(i,now){
  const at=Date.parse(i.interviewAt||''),time=!Number.isFinite(at)?'time not known':(at<now?'was '+when(i.interviewAt):when(i.interviewAt));
  const study=i.total?i.written+' of '+i.total+' study topics written'+(i.sent?', class in Little Monsters':', not yet in Little Monsters'):'no study topics yet';
  return i.title+' at '+i.company+': '+time+'; '+(i.hasPlan?'prep pack ready':'no prep pack yet')+'; '+study
    +(i.step?'; next step: '+i.step.action+(i.step.done?' (done)':''):'')+(i.step&&!i.step.done&&i.step.action.endsWith('\u2026')?'':'.');
}
/** @description The questions one interview needs answered: its time, and sending its study package. @returns {object[]} */
function questionsFor(i,now){
  const out=[],at=Date.parse(i.interviewAt||'');
  if(!Number.isFinite(at))out.push({key:'interviews:time:'+i.id,kind:'when',link:i.link,data:{postingId:i.id},
    text:'When is your interview for '+i.title+' at '+i.company+'? Give the date and time; Career saves it on the job, reminds you and proposes calendar blocks.'});
  if(i.written&&!i.sent&&(!Number.isFinite(at)||at>now))out.push({key:'interviews:study:'+i.id,kind:'open',link:i.link,
    text:'The study package for '+i.title+' at '+i.company+' has '+count(i.written,'topic')+' written. Send it to Little Monsters: open the interview, Study plan, Study in Little Monsters.'});
  return out;
}
/** @description Runs the interview helper's sweep now when it is overdue and the call has time. @returns {Promise<string|null>} */
async function freshenHelper(env,helperState,list){
  if(!list.length)return null;
  const last=Date.parse(helperState.lastSweepAt||'');
  if(Number.isFinite(last)&&env.now-last<SWEEP_STALE_MS)return null;
  if(env.left()<SWEEP_NEEDS_MS)return null;
  const r=await env.deps.interviewSweep(env.sub,env.dir).catch(()=>null);
  return r?'Ran the interview helper now (its last sweep was '+(Number.isFinite(last)?when(helperState.lastSweepAt):'never')+'): '+count(r.notified?.length||0,'reminder')+' sent'
    +(r.prepared?', a fresh prep pack started':'')+'.':'The interview helper could not finish a sweep now; it tries again at its next one.';
}
/** @description Interviews and prep: each interview's time, prep pack, study and next step, and its calendar blocks. @param {object} env @returns {Promise<object>} */
async function check(env){
  const list=env.deps.interviews(env.sub);
  let helperState=env.deps.helperState(env.dir);
  const did=[],ran=await freshenHelper(env,helperState,list);
  if(ran){did.push(ran);helperState=env.deps.helperState(env.dir);}
  if(!list.length)return {status:'ok',did,summary:'No job is at Interviewing.'};
  const items=list.map(item=>describe(env,item,helperState));
  const cal=await env.deps.calendarPropose(env,items);did.push(...cal.did);
  const questions=items.flatMap(i=>questionsFor(i,env.now));
  const bare=items.find(i=>!i.hasPlan&&Date.parse(i.interviewAt||'')>env.now&&Date.parse(i.interviewAt)-env.now<SOON_MS);
  const facts={interviews:items.map(i=>({id:i.id,title:i.title,company:i.company,interviewAt:i.interviewAt,hasPlan:i.hasPlan,written:i.written,total:i.total,sent:Boolean(i.sent)})),
    calendarWaiting:cal.waiting.length,calendarUnread:cal.unread};
  const summary=count(items.length,'interview')+'. '+items.map(i=>line(i,env.now)).join(' ')
    +(cal.waiting.length?' '+count(cal.waiting.length,'calendar block')+(cal.waiting.length===1?' waits':' wait')+' for your approval in Approvals.':'')
    +(cal.unread?' Career could not read your Google Calendar, so it could not see what is already on it.':'');
  if(bare)return {status:'problem',facts,did,questions,summary,alertKey:'interviews:noprep:'+bare.id+':'+bare.interviewAt};
  return {status:questions.length||cal.waiting.length?'attention':'ok',facts,did,questions,summary,details:items.map(i=>line(i,env.now))};
}
/** @description A time the person typed for an interview, read in Chicago: "2026-03-05T10:00" or "2026-03-05 10:00 AM". @returns {string|null} ISO, or null. */
function parseTime(value){
  const m=/^\s*(\d{4}-\d{2}-\d{2})[T ](\d{1,2}):(\d{2})\s*([AaPp][Mm])?\s*$/.exec(String(value||''));
  if(!m)return null;
  let h=Number(m[2]);const min=Number(m[3]),ampm=m[4]?.toLowerCase();
  if(ampm){if(h<1||h>12)return null;h=h%12+(ampm==='pm'?12:0);}
  if(h>23||min>59)return null;
  const at=store.atLocal(m[1],String(h).padStart(2,'0')+':'+String(min).padStart(2,'0'));
  return Number.isFinite(at)?new Date(at).toISOString():null;
}
/** @description What the goal does with an answer: an interview's time is saved on the job. @returns {Promise<string>} What it did. */
async function answer(env,question,value){
  if(question.kind!=='when')return 'Kept.';
  const at=parseTime(value);
  if(!at)throw Object.assign(Error('Give the date and time as 2026-03-05 10:00 AM.'),{status:400});
  const saved=env.deps.setInterviewTime(env.sub,question.data?.postingId,at);
  if(!saved)throw Object.assign(Error('That job is no longer at Interviewing.'),{status:409});
  return 'Saved the interview time: '+when(at)+'.';
}

module.exports={check,answer,describe,line,shortStep,questionsFor,parseTime,pageLink,SWEEP_STALE_MS};
