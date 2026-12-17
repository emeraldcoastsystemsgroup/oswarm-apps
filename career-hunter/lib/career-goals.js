'use strict';
const store=require('./career-goals-store');
const checks=require('./career-goals-checks');
const pipeline=require('./career-goals-pipeline');
const interviews=require('./career-goals-interviews');
const notify=require('./career-goals-notify');

/** How long one wake may run before it leaves the rest for the next: inside the kernel's 60-second call. */
const WAKE_MS=45000;
/** A goal is not started with less than this left; it stays due for the next wake. */
const GOAL_NEEDS_MS=5000;

/** The goals, in the order a wake runs them: the morning briefing last, so it reports this wake's checks. */
const CATALOG=[
  {id:'jobs-indexed',name:'Jobs indexed',cadence:{every:60},run:checks.jobsIndexed,
    checks:'The newest job list the nightly pull published is matched to your résumé (keyword match and AI score).',
    acts:'Starts matching a published list left unmatched for 90 minutes.'},
  {id:'job-sources',name:'Find more companies and jobs',cadence:{every:60},run:checks.jobSources,
    checks:'The nightly pull that finds more company job sites and their jobs ran on schedule and did not fail, and what it found.',
    acts:'Nothing: the pull belongs to the installation. A failure goes to your phone.'},
  {id:'indexer',name:'Indexer running',cadence:{every:60},run:checks.indexer,
    checks:'Your résumé is indexed, no re-index is stuck or failed, and matching finished within 30 hours.',
    acts:'Nothing; it tells you what to fix.'},
  {id:'resumes',name:'Résumés up to date',cadence:{daily:'06:30'},run:checks.resumes,answer:checks.answerResumes,
    checks:'When your main résumé was last saved, and that your top matches of the last 30 days have tailored résumés.',
    acts:'Asks first. On your yes it puts those jobs in Generate again; it never sends anything.'},
  {id:'submissions',name:'Applications moving',cadence:{every:60},run:pipeline.submissions,
    checks:'Applications paused, Fill in several, Answers to review and what was sent in the last 7 days.',
    acts:'Never approves, starts or sends an application. It asks you.'},
  {id:'inbox',name:'Inbox matched to applications',cadence:{every:60},run:pipeline.inbox,
    checks:'The mail check is current, new employer emails are filed to their applications, and what waits on To review.',
    acts:'Runs the mail check when it is over an hour old, files the newest emails and closes sure rejections (Undo is on Application tracking).'},
  {id:'interviews',name:'Interviews and prep',cadence:{every:60},run:interviews.check,answer:interviews.answer,
    checks:'Each interview has a time, a prep pack, written study topics and a class in Little Monsters, and is on your calendar.',
    acts:'Runs the interview helper when it missed its sweep, and proposes calendar blocks you approve in Approvals.'},
  {id:'questions',name:'Questions waiting on you',cadence:{every:60},run:pipeline.questions,
    checks:'Every question your goals asked, Answers to review, and calendar blocks waiting for your approval.',
    acts:'Nothing; it lists them.'},
  {id:'morning-briefing',name:'Morning briefing',cadence:{daily:'07:00'},run:notify.briefing,
    checks:'Emails you what every goal found, to your own address only.',
    acts:'Sends one email a day from your own Gmail to you.'},
];
const byId=new Map(CATALOG.map(g=>[g.id,g]));

/** @description A goal's switch and cadence as the person set them, or its defaults. @returns {{enabled:boolean,cadence:object}} */
function settingsOf(state,goal){
  const kept=state.goals[goal.id]||{};
  return {enabled:kept.enabled!==false,cadence:store.cadence(kept.cadence)||goal.cadence};
}
/** @description What the Goals page, Jarvis and the Home card read: every goal, the open questions and the calendar blocks. @returns {object} */
function view(state,{calendar=[],now=Date.now()}={}){
  const goals=CATALOG.map(goal=>{
    const kept=state.goals[goal.id]||{},{enabled,cadence}=settingsOf(state,goal);
    return {id:goal.id,name:goal.name,checks:goal.checks,acts:goal.acts,enabled,cadence,cadenceWords:store.cadenceWords(cadence),
      due:enabled&&store.due(kept,cadence,now),lastCheckAt:kept.lastCheckAt||null,lastResult:kept.lastResult||null,lastDidAt:kept.lastDidAt||null,history:kept.history||[]};
  });
  return {goals,questions:store.openQuestions(state),answered:Object.entries(state.questions).filter(([,q])=>q.answeredAt)
    .map(([key,q])=>({key,...q})).sort((a,b)=>String(b.answeredAt).localeCompare(String(a.answeredAt))).slice(0,10),
    calendar,lastWakeAt:state.lastWakeAt||null,emailedOn:state.emailedOn||null,zone:store.ZONE};
}

/** @description Runs one goal's check; a check that throws is kept as unknown with its words, never as a pass. @returns {Promise<object>} */
async function runOne(env,goal){
  try{
    const result=await goal.run(env);
    return result&&typeof result.status==='string'?result:{status:'unknown',summary:'The check gave no answer.'};
  }catch(error){
    return {status:'unknown',summary:'The check could not finish: '+String(error?.message||error).slice(0,200)+' It runs again at its next wake.'};
  }
}
/** @description Records one goal's result and its questions, and what of it is new for the person. @returns {object} The change, or null when nothing is new. */
function settle(env,goal,result){
  const before=env.state.goals[goal.id]?.lastResult?.status||null;
  store.record(env.state,goal.id,result,env.now);
  const fresh=store.keepQuestions(env.state,goal.id,result.questions||[],env.now);
  const alert=result.status==='problem'&&store.firstAlert(env.state,result.alertKey,env.now);
  if(before===result.status&&!result.did?.length&&!fresh.length&&!alert)return {quiet:true,alert:false,fresh};
  return {id:goal.id,name:goal.name,status:result.status,summary:result.summary,did:result.did||[],fresh,alert};
}
/**
 * @description One wake: runs the due goals (or the ones named, at once), keeps what they found, and tells the person what is
 * new. @param {object} env {sub,dir,deps,now?,origin?} @param {{only?:string[],force?:boolean}} [options]
 * @returns {Promise<{ran:object[],left:string[],report:object[],phoned:boolean}>}
 */
async function wake(env,{only=null,force=false}={}){
  const started=performance.now(),now=env.now??Date.now(),state=store.read(env.dir);
  const ctx={...env,now,state,catalog:CATALOG,memo:new Map(),left:()=>WAKE_MS-(performance.now()-started)};
  const ran=[],left=[],changes=[],problems=[],fresh=[];
  for(const goal of CATALOG){
    const {enabled,cadence}=settingsOf(state,goal);
    if(only?!only.includes(goal.id):!enabled||!(force||store.due(state.goals[goal.id],cadence,now)))continue;
    if(ctx.left()<GOAL_NEEDS_MS){left.push(goal.id);continue;}
    const result=await runOne(ctx,goal),change=settle(ctx,goal,result);
    ran.push({id:goal.id,status:result.status,summary:result.summary,did:result.did||[]});
    fresh.push(...change.fresh);
    if(change.alert)problems.push({name:goal.name,summary:result.summary});
    if(!change.quiet)changes.push(change);
  }
  state.lastWakeAt=new Date(now).toISOString();
  const phoned=await notify.phone(env.deps,notify.phoneText(problems,fresh,env.origin));
  store.write(env.dir,state);
  return {ran,left,report:notify.report(changes,env.origin),phoned};
}

/** @description Changes one goal's switch or cadence. @returns {object|string} The state, or why not. */
function setGoal(dir,id,{enabled,cadence}){
  const goal=byId.get(id);if(!goal)return 'There is no goal named '+String(id).slice(0,40)+'.';
  if(enabled!==undefined&&typeof enabled!=='boolean')return 'Say on or off.';
  const value=cadence===undefined?undefined:store.cadence(cadence);
  if(cadence!==undefined&&!value)return 'Choose every 15, 30 or 60 minutes, every 4 hours, or once a day at a quarter hour (for example 07:00).';
  if(enabled===undefined&&cadence===undefined)return 'Say on or off, or a new cadence.';
  const state=store.read(dir),entry=store.goal(state,id);
  if(enabled!==undefined)entry.enabled=enabled;
  if(value)entry.cadence=value;
  store.write(dir,state);return state;
}

/** @description The answer a question takes, checked by its kind. @returns {string|null} The answer, or null. */
function cleanAnswer(question,value){
  const text=typeof value==='string'?value.replace(/\s+/g,' ').trim():'';
  if(question.kind==='yes-no')return ['yes','no'].includes(text.toLowerCase())?text.toLowerCase():null;
  if(question.kind==='open')return text&&text.length<=200?text:'done';
  return text&&text.length<=1000?text:null;
}
/**
 * @description Answers one open question: its goal does what the answer asks, and the question is never asked again.
 * @param {object} env {sub,dir,deps} @param {string} key @param {string} value @returns {Promise<{state:object,did:string}>}
 */
async function answer(env,key,value){
  const state=store.read(env.dir),q=state.questions[key];
  if(!q||q.answeredAt)throw Object.assign(Error('That question is no longer waiting.'),{status:404});
  const clean=cleanAnswer(q,value);
  if(clean===null)throw Object.assign(Error(q.kind==='yes-no'?'Answer yes or no.':'Write an answer of at most 1,000 characters.'),{status:400});
  const goal=byId.get(q.goal),ctx={...env,now:env.now??Date.now(),state};
  const did=goal?.answer?await goal.answer(ctx,q,clean):'Kept.';
  Object.assign(q,{answeredAt:new Date(ctx.now).toISOString(),answer:clean.slice(0,1000),did});
  store.write(env.dir,state);
  return {state,did};
}

module.exports={CATALOG,WAKE_MS,settingsOf,view,wake,setGoal,answer,cleanAnswer,runOne};
