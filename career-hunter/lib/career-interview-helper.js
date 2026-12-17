'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {resolveContainedRegularFile}=require('../routes/career-resume-preview');

const FILE='interview-helper.json',HOUR=3600000,DAY=24*HOUR;
/** The topic the kernel routes a person's Career alerts by; the person chooses where it goes (Telegram, email) in their notification settings. */
const TOPIC='app-attention';
/** When a reminder goes: the day before (inside 26 hours, more than 2.5 hours ahead) and shortly before (inside 2.5 hours). */
const DAY_BEFORE=26*HOUR,SOON=2.5*HOUR;
/** A next step is mentioned at most once a day, three times; a waiting reply once, and once more a day later. */
const STEP_EVERY=DAY,STEP_TIMES=3,REPLY_AGAIN=DAY;
/** The zone a reminder states times in when the person's record names none: the zone the package's schedules run in. */
const DEFAULT_ZONE='America/Chicago';

/** @description The helper's saved state, or a new one. @param {string} dir The person's store. @returns {object} */
function read(dir){
  const lexical=path.join(dir,FILE);
  if(!fs.existsSync(lexical))return {version:1,jobs:{},origin:null};
  const file=resolveContainedRegularFile(lexical,dir);
  try{const value=file&&JSON.parse(fs.readFileSync(file,'utf8'));if(value?.version===1&&value.jobs)return value;}catch{/* a damaged file starts again */}
  return {version:1,jobs:{},origin:null};
}
/** @description Writes the helper's state atomically, private to the person. @returns {void} */
function write(dir,state){
  for(const id of Object.keys(state.jobs).slice(0,-50))delete state.jobs[id];
  const temp=path.join(dir,'.'+FILE+'.'+crypto.randomUUID()+'.tmp');
  try{fs.writeFileSync(temp,JSON.stringify(state),{mode:0o600,flag:'wx'});fs.renameSync(temp,path.join(dir,FILE));}
  finally{try{fs.unlinkSync(temp);}catch(e){if(e.code!=='ENOENT')throw e;}}
}
/** @description One job's helper record. @returns {object} */
function job(state,id){return state.jobs[id]||(state.jobs[id]={sent:{},stepDone:false});}
/** @description What the interview page shows of the helper for one job. @returns {object} */
function jobState(dir,id){
  const entry=read(dir).jobs[id]||{sent:{}};
  return {stepDone:Boolean(entry.stepDone),stepDoneAt:entry.stepDoneAt||null,
    reminders:Object.entries(entry.sent||{}).map(([key,at])=>({kind:key.split(':')[0],at})).sort((a,b)=>String(b.at).localeCompare(String(a.at))).slice(0,8)};
}
/** @description Marks one job's next step done, or not done again. @returns {object} The job's helper view. */
function markStep(dir,id,done){
  const state=read(dir),entry=job(state,id);
  entry.stepDone=done;entry.stepDoneAt=done?new Date().toISOString():null;
  write(dir,state);return jobState(dir,id);
}
/** @description Keeps the public address the person opens Career at, so a reminder can link to the page from their phone. Only an https origin is kept: a loopback address opens nowhere else. @returns {void} */
function rememberOrigin(dir,req){
  const host=String(req.get?.('x-forwarded-host')||req.get?.('host')||'').split(',')[0].trim();
  const proto=String(req.get?.('x-forwarded-proto')||'https').split(',')[0].trim();
  if(!/^[a-z0-9.-]+\.[a-z]{2,}(?::\d+)?$/i.test(host)||proto==='http'||/^(?:127\.|localhost)/.test(host))return;
  const origin='https://'+host,state=read(dir);
  if(state.origin!==origin){state.origin=origin;write(dir,state);}
}
/** @description A time as a person reads it, in their zone: "Thu, Mar 5, 10:00 AM CST". @returns {string} */
function when(iso,zone){
  try{return new Intl.DateTimeFormat('en-US',{timeZone:zone,weekday:'short',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'}).format(new Date(iso));}
  catch{return new Date(iso).toUTCString();}
}
/** @description Where a reminder sends the person: the interview page at the address they use, or the words to find it. @returns {string} */
function pageLink(state,id){
  return String(state.origin||'').startsWith('https://')?state.origin+'/api/career-hunter/interview?postingId='+id
    :'Open Career, Interviews, then the job.';
}
/** What names a secret in mail: a code, a password or a PIN. */
const SECRET_NAME='(?:(?:access|pc|verification|security|confirmation|one[- ]time|pass|login|candidate)\\s*(?:code|number|key)|passcode|password|passphrase|pin(?:\\s*(?:code|number))?)';
/** A secret as mail states it: its name, then ":" or "=" and any value, or its name ("is" may follow) and a quoted value or
 * one that holds a digit or a symbol ("access code 123456", "PC Code AB1", "password is 'Sample!'"). A plain word after the
 * name is no secret: "your password reset email" and "a password is required" stay as written. */
const SECRET=new RegExp('\\b('+SECRET_NAME+')\\b(?:\\s*[:=]\\s*[\'"\u2018\u201c]?[A-Za-z0-9!@#$%^&*_-][A-Za-z0-9!@#$%^&*._-]*[A-Za-z0-9!@#$%^&*_-][\'"\u2019\u201d]?'
  +'|\\s+(?:is\\s+)?(?:[\'"\u2018\u201c][^\'"\u2019\u201d\\s]{2,40}[\'"\u2019\u201d]|(?=[A-Za-z0-9!@#$%^&*._-]*[\\d!@#$%^&*])[A-Za-z0-9!@#$%^&*_-][A-Za-z0-9!@#$%^&*._-]*[A-Za-z0-9!@#$%^&*_-]))','gi');
/** @description What a next step says, fit for a message: codes and passwords left in the email, at most 240 characters. @param {string} text @returns {string} */
function safeStep(text){
  return String(text||'').replace(SECRET,'$1 (in the employer\u2019s email)').replace(/\b\d{3}-\d{2}-\d{4}\b/g,'(number in the email)').replace(/\b\d{5,}\b/g,'(number in the email)').replace(/[.\s]+$/,'').slice(0,240);
}
/** @description The reminders one interview is due, each with the key that keeps it from going twice. @param {object} item {id,title,company,interviewAt,plan,awaiting,stepDone} @returns {Array<{key:string,text:string}>} */
function due(item,entry,now,zone,link){
  const out=[],name=item.title+' at '+item.company,at=Date.parse(item.interviewAt||'');
  if(Number.isFinite(at)&&at>now){
    const left=at-now,soonKey='soon:'+item.interviewAt,dayKey='day:'+item.interviewAt;
    if(left<=SOON&&!entry.sent[soonKey])out.push({key:soonKey,also:dayKey,text:'Your interview for '+name+' starts at '+when(item.interviewAt,zone)+'. Your prep pack: '+link});
    else if(left<=DAY_BEFORE&&left>SOON&&!entry.sent[dayKey])out.push({key:dayKey,text:'Reminder: interview for '+name+' on '+when(item.interviewAt,zone)+'. Review your prep pack and rehearse out loud: '+link});
  }
  for(const wait of item.awaiting||[]){
    const first='reply:'+wait.messageId,again='reply-again:'+wait.messageId;
    const who=String(wait.from||'The employer').replace(/\s*<[^>]+>/,'').trim()||'The employer';
    const draft=wait.hasDraft?' Your reply is drafted in Gmail and not sent yet.':' A draft from your record is on the interview page.';
    if(!entry.sent[first])out.push({key:first,text:who+' wrote about '+name+' ("'+wait.subject+'") and is waiting for your reply.'+draft+' '+link});
    else if(!entry.sent[again]&&now-Date.parse(entry.sent[first])>=REPLY_AGAIN)out.push({key:again,text:'Still waiting on your reply to '+who+' about '+name+': '+link});
  }
  // A reply the employer waits on is the next step: one message, not two.
  const step=item.plan?.interview?.nextStep;
  if(step?.action&&!item.stepDone&&!Number.isFinite(at)&&!(item.awaiting||[]).length){
    const times=Object.keys(entry.sent).filter(key=>key.startsWith('step:')).sort();
    const last=Date.parse(entry.sent[times.at(-1)]||'');
    if(times.length<STEP_TIMES&&!(now-last<STEP_EVERY))
      out.push({key:'step:'+times.length,text:'Next step for '+name+': '+safeStep(step.action)+(step.deadline?' (by '+step.deadline+')':'')+(step.link?' '+step.link:'')+'. Prep pack: '+link});
  }
  return out;
}
/** @description The file name that tells the engine its run was kept (interview_prep._await_start); the route and the sweep open it. @returns {string} */
function startGate(requestId){return '.interview-start-'+requestId;}
/** @description Opens the start gate once the kernel kept the run: before that, the engine's first model call would hold this request until the kernel's call limit. @returns {void} */
function openStartGate(dir,requestId){
  try{fs.writeFileSync(path.join(dir,startGate(requestId)),'',{mode:0o600,flag:'wx'});}catch{/* the engine proceeds after its own wait */}
}
/** A fresh guide is started for the same new message at most once in this long. */
const PREPARE_AGAIN_AFTER=6*HOUR;
/** @description Whether the sweep should start a fresh guide: none yet, or mail newer than the guide, not started for that mail in the last six hours. @returns {boolean} */
function guideDue(record,newest,entry,now){
  if(!newest)return !record?.plan;
  const stale=!record?.plan||String(newest.date)>String(record.preparedAt||'');
  const started=entry.preparedFor===newest.messageId&&now-Date.parse(entry.preparedAt||0)<PREPARE_AGAIN_AFTER;
  return stale&&!started;
}
module.exports={SECRET,safeStep,guideDue,startGate,openStartGate,read,write,job,jobState,markStep,rememberOrigin,due,when,pageLink,TOPIC,DEFAULT_ZONE,FILE};
