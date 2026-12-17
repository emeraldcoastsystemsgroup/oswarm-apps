'use strict';
const scan=require('./career-email-scan');
const updates=require('./career-email-updates');
const lifecycle=require('./career-application-lifecycle');

const DAY=86400;
/** What the search asks for: mail about an application, its answer or its next step. */
const TERMS=' -in:sent -in:drafts -in:chats {application applying applied candidacy interview "job offer" "offer letter" "next steps" assessment "your interest" "your candidacy" position}';
const PAGE=100,MAX_SEEN=20000;

/** @description The person's applications as the mail check's matcher reads them. @returns {Array<object>} */
function jobs(db){
  return lifecycle.applications(db).map(a=>({id:a.id,title:a.title,ats_job_id:a.ats_job_id,company:a.company,status:a.status,applied_at:a.applied_at}));
}
/** @description The threads the lifecycle already filed, each with the applications it belongs to. @returns {Map<string,Set<number>>} */
function threadsOf(state){
  const out=new Map();
  for(const m of Object.values(state.messages))if(m.threadId&&m.postingId)(out.get(m.threadId)||out.set(m.threadId,new Set()).get(m.threadId)).add(m.postingId);
  return out;
}
/** @description Where the backfill stands, started on its first call. @returns {object} */
function begin(state,list,now){
  if(state.backfill)return state.backfill;
  const first=Math.min(...list.map(j=>updates.timestamp(j.applied_at)).filter(Number.isFinite));
  const after=Math.floor((Number.isFinite(first)?first:now-90*DAY*1000)/1000)-2*DAY;
  return state.backfill={startedAt:new Date(now).toISOString(),after,before:Math.floor(now/1000)+1,pageToken:null,pending:[],
    read:0,filed:0,unmatched:0,statusChanged:0,done:false,seen:[]};
}
/** @description Files one message: to its application, or as unmatched. @returns {'filed'|'unmatched'|'none'} */
function file(state,db,list,threads,full,bf){
  const event=updates.inThread(full,list,threads.get(String(full.threadId||'')),null);
  if(!event){
    const loose={unmatched:[]};updates.keepUnmatched(loose,full);
    const u=loose.unmatched[0];if(!u)return 'none';
    state.messages[u.messageId]=lifecycle.record({...u,candidateIds:[]},'backfill');return 'unmatched';
  }
  updates.describeEvent(event,full,list);
  const kept=state.messages[event.messageId];
  state.messages[event.messageId]={...lifecycle.record(event,'backfill'),...(state.assigned[event.messageId]?{postingId:state.assigned[event.messageId]}:{})};
  if(event.postingId&&!kept){
    const job=list.find(j=>j.id===event.postingId),before=job?.status;
    const others=Object.entries(state.messages).map(([id,m])=>({...m,messageId:id})).filter(m=>m.messageId!==event.messageId);
    if(job&&!(event.kind==='rejected'&&event.confidence==='low'))updates.bumpStatus(db,event,job,others);
    if(job&&job.status!==before)bf.statusChanged++;
    if(event.threadId)(threads.get(event.threadId)||threads.set(event.threadId,new Set()).get(event.threadId)).add(event.postingId);
  }
  return event.postingId?'filed':'unmatched';
}
/**
 * @description One step of the backfill, within the call's time.
 * @param {string} dir The person's store. @param {object} db Their open database. @param {Function} fetcher The egress fetch.
 * @param {{clock?:Function,deadline:number,now?:number}} options
 * @returns {Promise<object>} Progress: done, read, filed, unmatched, status changes, and the lifecycle's counts once done.
 */
async function step(dir,db,fetcher=fetch,{clock=()=>performance.now(),deadline,now=Date.now()}={}){
  const state=lifecycle.read(dir),list=jobs(db),bf=begin(state,list,now),threads=threadsOf(state),seen=new Set(bf.seen);
  const api=scan.reader(fetcher,clock,deadline);let error=null;
  try{
    const expected=String(updates.read(dir).expectedMailbox||'').toLowerCase(),profile=await api('profile');
    if(expected&&String(profile.emailAddress||'').toLowerCase()!==expected)throw Error('The connected Gmail mailbox is not the one on your résumé ('+expected+').');
    while(!bf.done){
      if(!bf.pending.length){
        const q='after:'+bf.after+' before:'+bf.before+TERMS;
        const page=await api('messages?maxResults='+PAGE+'&q='+encodeURIComponent(q)+'&fields=nextPageToken%2Cmessages(id%2CthreadId)'+(bf.pageToken?'&pageToken='+encodeURIComponent(bf.pageToken):''));
        bf.pending=(page.messages||[]).map(m=>String(m.id));bf.pageToken=page.nextPageToken||null;
        if(!bf.pending.length&&!bf.pageToken){bf.done=true;bf.finishedAt=new Date(now).toISOString();break;}
      }
      const id=bf.pending[0];
      if(!seen.has(id)||!state.messages[id]?.confidence&&state.messages[id]){
        const full=await scan.message(api,id);
        if(full){const filed=file(state,db,list,threads,full,bf);if(filed==='filed')bf.filed++;else if(filed==='unmatched')bf.unmatched++;}
        bf.read++;seen.add(id);
      }
      bf.pending.shift();
      if(!bf.pending.length&&!bf.pageToken){bf.done=true;bf.finishedAt=new Date(now).toISOString();}
    }
  }catch(e){if(e!==scan.OUT_OF_TIME)error=String(e?.message||'The mailbox could not be read.').slice(0,300);}
  bf.seen=[...seen].slice(-MAX_SEEN);bf.lastStepAt=new Date(now).toISOString();bf.error=error;
  lifecycle.write(dir,state);
  const synced=lifecycle.view(dir,db,{now});
  return {done:bf.done,read:bf.read,filed:bf.filed,unmatched:bf.unmatched,statusChanged:bf.statusChanged,error,
    closedNow:synced.closedNow,counts:counts(synced)};
}
/** @description The counts the person is told after a backfill. @returns {object} */
function counts(v){
  const types=t=>v.review.filter(r=>r.type===t).length;
  return {applications:v.metrics.applied,confirmed:v.metrics.confirmed,unconfirmed:types('unconfirmed'),rejected:v.metrics.rejected,
    archived:v.archived.length,interviews:v.metrics.interview,offers:v.metrics.offer,review:v.review.length,
    reviewByType:{unsure:types('unsure'),which:types('which'),unmatched:types('unmatched'),unconfirmed:types('unconfirmed')}};
}
module.exports={step,counts,TERMS};
