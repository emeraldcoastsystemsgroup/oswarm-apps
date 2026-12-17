'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {resolveContainedRegularFile}=require('../routes/career-resume-preview');

/** The goals' file in the person's own store. */
const FILE='career-goals.json';
/** The zone every daily time is read in: the zone the package's schedules run in. */
const ZONE='America/Chicago';
/** The intervals a goal may wake at, in minutes; the wake schedule itself runs every 15. */
const EVERY=[15,30,60,240];
/** A goal checked within this much of its interval counts as on time: the wake fires every 15 minutes, never on the second. */
const SLACK_MS=3*60000;
/** What a goal keeps of its past checks, newest first. */
const HISTORY=8;
/** The most questions kept, answered and resolved ones included. */
const MOST_QUESTIONS=60;

/** @description A new, empty state. @returns {object} */
function empty(){return {version:1,goals:{},questions:{},alerted:{},emailedOn:null,lastWakeAt:null};}

/** @description The person's saved goal state, or a new one; a damaged file starts again (its goals check again on the next wake). @param {string} dir @returns {object} */
function read(dir){
  const lexical=path.join(dir,FILE);
  if(!fs.existsSync(lexical))return empty();
  try{
    const file=resolveContainedRegularFile(lexical,dir);
    const value=file&&fs.statSync(file).size<=1048576?JSON.parse(fs.readFileSync(file,'utf8')):null;
    if(value?.version===1&&value.goals&&value.questions)return {...empty(),...value};
  }catch{/* a damaged file starts again */}
  return empty();
}

/** @description Writes the state atomically, private to the person, keeping the newest questions. @param {string} dir @param {object} state @returns {void} */
function write(dir,state){
  const keys=Object.keys(state.questions).sort((a,b)=>String(state.questions[b].askedAt).localeCompare(String(state.questions[a].askedAt)));
  for(const key of keys.slice(MOST_QUESTIONS))delete state.questions[key];
  const temp=path.join(dir,'.'+FILE+'.'+crypto.randomUUID()+'.tmp');
  try{fs.writeFileSync(temp,JSON.stringify(state),{mode:0o600,flag:'wx'});fs.renameSync(temp,path.join(dir,FILE));}
  finally{try{fs.unlinkSync(temp);}catch(e){if(e.code!=='ENOENT')throw e;}}
}

/** @description A cadence as the page and Jarvis send it, checked: {every:minutes} or {daily:"HH:MM"} on a quarter hour. @returns {object|null} */
function cadence(value){
  if(!value||typeof value!=='object'||Array.isArray(value))return null;
  const keys=Object.keys(value);
  if(keys.join()==='every'&&EVERY.includes(value.every))return {every:value.every};
  if(keys.join()==='daily'&&typeof value.daily==='string'&&/^(?:[01]\d|2[0-3]):(?:00|15|30|45)$/.test(value.daily))return {daily:value.daily};
  return null;
}

/** @description A cadence in words: "Every 15 minutes", "Every hour", "Daily at 7:00 AM". @returns {string} */
function cadenceWords(value){
  if(value?.daily){const [h,m]=value.daily.split(':').map(Number);return 'Daily at '+((h%12)||12)+':'+String(m).padStart(2,'0')+(h<12?' AM':' PM');}
  const every=value?.every;
  return every===60?'Every hour':every===240?'Every 4 hours':'Every '+every+' minutes';
}

/** @description The zone's offset from UTC at one moment, in milliseconds. @returns {number} */
function offset(ms,zone=ZONE){
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:zone,hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',
    hour:'2-digit',minute:'2-digit',second:'2-digit'}).formatToParts(new Date(ms)).map(p=>[p.type,p.value]));
  return Date.UTC(+parts.year,+parts.month-1,+parts.day,+parts.hour,+parts.minute,+parts.second)-Math.floor(ms/1000)*1000;
}

/** @description The local date in the zone, "2026-03-05". @returns {string} */
function localDate(ms,zone=ZONE){return new Date(ms+offset(ms,zone)).toISOString().slice(0,10);}

/** @description The moment a local date and time in the zone is: "2026-03-05" and "07:00" in Chicago. @returns {number} */
function atLocal(date,time,zone=ZONE){
  const guess=Date.parse(date+'T'+time+':00Z');
  const first=guess-offset(guess,zone);
  return guess-offset(first,zone);
}

/** @description Whether a goal is due at this wake: never checked, its interval passed, or today's time passed since its last check. @returns {boolean} */
function due(goalState,value,now){
  const last=Date.parse(goalState?.lastCheckAt||'');
  if(!Number.isFinite(last))return true;
  if(value?.daily){const today=atLocal(localDate(now),value.daily);return now>=today&&last<today;}
  return now-last>=value.every*60000-SLACK_MS;
}

/** @description One goal's saved entry, made when missing. @returns {object} */
function goal(state,id){return state.goals[id]||(state.goals[id]={history:[]});}

/** @description Keeps one check's result on its goal: last check, last result, what it did, and a short history. @returns {void} */
function record(state,id,result,now){
  const entry=goal(state,id),at=new Date(now).toISOString();
  entry.lastCheckAt=at;
  entry.lastResult={status:result.status,summary:result.summary,details:result.details||[],did:result.did||[],facts:result.facts||{},at};
  if(result.did?.length)entry.lastDidAt=at;
  entry.history=[{at,status:result.status,summary:result.summary,did:result.did||[]},...(entry.history||[])].slice(0,HISTORY);
}

/**
 * @description Keeps the questions one goal asks now: a new one is kept with when it was asked; one it no longer asks is
 * dropped; an answered one is never asked again while its goal still asks it. @param {object} state @param {string} id The goal. @param {object[]} asked
 * The goal's questions now ({key,text,kind,link?,options?}). @returns {object[]} The questions new at this check.
 */
function keepQuestions(state,id,asked,now){
  const at=new Date(now).toISOString(),fresh=[],keys=new Set();
  for(const q of asked||[]){
    keys.add(q.key);
    const kept=state.questions[q.key];
    if(kept){if(!kept.answeredAt){kept.text=q.text;kept.link=q.link||null;kept.data=q.data||null;}continue;}
    state.questions[q.key]={goal:id,text:q.text,kind:q.kind||'open',link:q.link||null,options:q.options||null,data:q.data||null,askedAt:at,urgent:q.urgent===true};
    fresh.push({...state.questions[q.key],key:q.key});
  }
  // A question its goal no longer asks is gone; an answered one that asked for the person's words is remembered, so it is never asked again.
  for(const [key,q] of Object.entries(state.questions))if(q.goal===id&&!keys.has(key)&&!(q.answeredAt&&q.kind!=='open'))delete state.questions[key];
  return fresh;
}

/** @description The questions still waiting on the person, oldest first. @returns {object[]} */
function openQuestions(state){
  return Object.entries(state.questions).filter(([,q])=>!q.answeredAt).map(([key,q])=>({key,...q}))
    .sort((a,b)=>String(a.askedAt).localeCompare(String(b.askedAt)));
}

/** @description Whether an alert (a problem that goes to the person's phone) was already sent; marks it sent when not. @returns {boolean} True when it is new. */
function firstAlert(state,key,now){
  if(!key||state.alerted[key])return false;
  state.alerted[key]=new Date(now).toISOString();
  const keys=Object.keys(state.alerted).sort((a,b)=>String(state.alerted[b]).localeCompare(String(state.alerted[a])));
  for(const old of keys.slice(200))delete state.alerted[old];
  return true;
}

module.exports={FILE,ZONE,EVERY,empty,read,write,cadence,cadenceWords,due,goal,record,keepQuestions,openQuestions,firstAlert,localDate,atLocal,offset};
