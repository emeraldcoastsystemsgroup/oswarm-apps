'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const boardState=require('./career-board-state');
const updates=require('./career-email-updates');

const FILE='application-lifecycle.json',LIMIT=8*1024*1024,MINUTE=60000,HOUR=60*MINUTE;
/** The confirmation window: an acknowledgement from five minutes before the submission (clocks differ) to 72 hours after. */
const BEFORE=5*MINUTE,WINDOW=72*HOUR;
/** What an outcome is called on the page. */
const OUTCOMES=new Set(['rejected','interview','assessment','offer','on-hold','reply']);
const OUTCOME_RANK={reply:0,'on-hold':1,assessment:2,interview:3,rejected:4,offer:5};

/** @description The lifecycle store, or a new one. @param {string} dir @returns {object} */
function read(dir){
  const file=path.join(dir,FILE);
  try{
    const st=fs.lstatSync(file);
    if(!st.isFile()||st.isSymbolicLink()||st.size>LIMIT)throw Error('Application history unavailable');
    const value=JSON.parse(fs.readFileSync(file,'utf8'));
    if(value?.version===1&&value.messages&&typeof value.messages==='object')return {closed:{},undone:{},dismissed:{},assigned:{},...value};
  }catch(e){if(e.code!=='ENOENT')throw e;}
  return {version:1,messages:{},closed:{},undone:{},dismissed:{},assigned:{}};
}
/** @description Keeps the store atomically, private to the person. @returns {void} */
function write(dir,state){
  const file=path.join(dir,FILE),temp=file+'.'+crypto.randomUUID()+'.tmp',text=JSON.stringify(state);
  if(Buffer.byteLength(text)>LIMIT)throw Error('Application history is full');
  try{fs.writeFileSync(temp,text,{mode:0o600,flag:'wx'});fs.renameSync(temp,file);}
  finally{try{fs.unlinkSync(temp);}catch(e){if(e.code!=='ENOENT')throw e;}}
}
/** @description A stored time as milliseconds: SQLite's "YYYY-MM-DD HH:MM:SS" is UTC. @returns {number} */
function ms(value){return updates.timestamp(String(value||''));}
/** @description Every application of the person: each job with a submission time, closed ones included. @returns {Array<object>} */
function applications(db){
  const sql=columns=>`SELECT s.posting_id AS id,p.title,${columns}c.name AS company,s.status,s.applied_at,s.interview_at,s.application_source
    FROM user_signals s JOIN corpus.postings_corpus p ON p.id=s.posting_id JOIN corpus.companies c ON c.id=p.company_id
    WHERE s.applied_at IS NOT NULL AND s.status IN ('applied','interview','offer','rejected') ORDER BY s.applied_at LIMIT 5000`;
  try{return db.prepare(sql('p.ats_job_id,p.url,s.closed_at,s.outcome,')).all().map(r=>({...r,id:Number(r.id)}));}
  catch{return db.prepare(sql('')).all().map(r=>({...r,id:Number(r.id)}));}
}
/** @description A message as the lifecycle keeps it. @returns {object} */
function record(event,source){
  return {postingId:event.needsReview?null:(event.postingId||null),candidateIds:(event.candidateIds||[]).map(Number).slice(0,10),
    kind:event.kind||null,outcome:event.outcome||(OUTCOMES.has(event.kind)?event.kind:event.kind||'unknown'),stage:event.stage||null,
    confidence:event.confidence||null,why:event.why||'',date:event.date,subject:String(event.subject||'').slice(0,300),
    threadId:String(event.threadId||''),source};
}
/** @description Keeps the check's events and unmatched messages the lifecycle has not seen, or has seen with less read. @returns {number} How many were added. */
function absorb(state,mail){
  let added=0;
  for(const event of mail.events||[]){
    const id=String(event.messageId),kept=state.messages[id];
    if(kept&&(kept.confidence||!event.confidence))continue;
    state.messages[id]={...record(event,kept?.source||'check'),...(state.assigned[id]?{postingId:state.assigned[id]}:{})};added++;
  }
  for(const loose of mail.unmatched||[]){
    const id=String(loose.messageId);
    if(state.messages[id])continue;
    state.messages[id]=record({...loose,postingId:null,candidateIds:[]},'check');added++;
  }
  return added;
}
/** @description The requisition numbers an email's subject names: "Remote-1000001", "Req ID: 1234", "R10001". @returns {string[]} */
function requisitions(subject){
  return [...new Set((String(subject||'').match(/(?:\breq(?:uisition)?\.?\s*(?:id|#|no\.?)?\s*:?\s*|[-#]\s*|\b)([A-Z]{0,2}\d{4,9})\b/gi)||[])
    .map(m=>m.replace(/^.*?([A-Z]{0,2}\d{4,9})$/i,'$1').toUpperCase()).filter(r=>/\d{5,}|^[A-Z]{1,2}\d{4,}$/.test(r)))];
}
/** @description The applications an email's subject names: by a requisition number one of them is known by, else by title. @returns {number[]} */
function named(message,apps,reqIndex){
  for(const req of requisitions(message.subject)){const owner=reqIndex.get(req);if(owner)return [owner];}
  const text=' '+updates.normal(updates.plain(message.subject))+' ',out=[];
  for(const app of apps){
    if(ms(message.date)<ms(app.applied_at)-BEFORE)continue;
    if(updates.titleVariants(app.title,app.ats_job_id).some(v=>text.includes(' '+v+' ')))out.push(app.id);
  }
  return out;
}
/** @description Moves an email filed by employer or thread to the one application its own subject names. @returns {number} How many moved. */
function rematch(state,apps){
  const byId=new Map(apps.map(a=>[a.id,a])),reqIndex=new Map();
  for(const m of Object.values(state.messages)){
    const app=m.postingId&&byId.get(m.postingId);if(!app)continue;
    const text=' '+updates.normal(updates.plain(m.subject))+' ';
    if(updates.titleVariants(app.title,app.ats_job_id).some(v=>text.includes(' '+v+' ')))for(const r of requisitions(m.subject))reqIndex.set(r,app.id);
  }
  let moved=0;
  for(const [id,m] of Object.entries(state.messages)){
    if(state.assigned[id]||/^(?:re|fw|fwd):/i.test(m.subject.trim()))continue;
    const names=named(m,apps,reqIndex);
    const target=names.length===1&&byId.get(names[0]),current=m.postingId&&byId.get(m.postingId);
    // Moved only within the same employer (a filed email), or to one of the applications the check could not choose between.
    const fits=target&&target.id!==m.postingId&&(current?updates.normal(current.company)===updates.normal(target.company):m.candidateIds.includes(target.id));
    if(fits){m.postingId=target.id;m.rematched=true;moved++;}
  }
  return moved;
}
/** @description The confirmation of one application: the first acknowledgement in its window. @returns {object|null} */
function confirmation(app,mine){
  const at=ms(app.applied_at);
  const acks=mine.filter(m=>m.outcome==='acknowledged'||m.kind==='acknowledged').filter(m=>{const t=ms(m.date);return t>=at-BEFORE&&t<=at+WINDOW;})
    .sort((a,b)=>String(a.date).localeCompare(String(b.date)));
  const first=acks[0];
  return first?{at:first.date,messageId:first.id,subject:first.subject,delayMin:Math.max(0,Math.round((ms(first.date)-at)/MINUTE))}:null;
}
/**
 * @description One application's lifecycle: confirmation, outcome, close.
 * @param {object} app The application row. @param {Array<object>} mine Its messages (with id). @param {object} state The store. @param {number} now
 * @returns {object}
 */
function lifecycleOf(app,mine,state,now){
  const confirmed=confirmation(app,mine),at=ms(app.applied_at);
  const outcomes=mine.filter(m=>OUTCOMES.has(m.outcome)&&m.confidence!=='low'&&!state.dismissed[m.id]).sort((a,b)=>String(a.date).localeCompare(String(b.date)));
  const latest=outcomes.at(-1)||null,firstResponse=outcomes[0]||null;
  return {id:app.id,title:app.title,company:app.company,status:app.status,submittedAt:Number.isFinite(at)?new Date(at).toISOString():null,
    source:app.application_source||null,site:site(app.url),
    confirmation:confirmed,confirmState:confirmed?'confirmed':now-at>WINDOW?'missing':'waiting',
    outcome:latest?{kind:latest.outcome,stage:latest.stage,at:latest.date,messageId:latest.id,subject:latest.subject}:null,
    respondedAt:firstResponse?.date||null,responseDays:firstResponse?Math.round((ms(firstResponse.date)-at)/(24*HOUR)*10)/10:null,
    interviewed:app.status==='interview'||app.status==='offer'||Boolean(app.interview_at)||mine.some(m=>m.outcome==='interview'&&m.confidence!=='low'),
    closed:state.closed[app.id]?{...state.closed[app.id],priorBoard:undefined}:null,
    messages:mine.length};
}
/** @description The applicant tracking site a posting's address is on, or its host. @returns {string} */
function site(url){
  let host='';try{host=new URL(String(url||'')).hostname.toLowerCase();}catch{return 'unknown';}
  const known=[['myworkdayjobs','Workday'],['workday','Workday'],['greenhouse','Greenhouse'],['lever.co','Lever'],['ashbyhq','Ashby'],['icims','iCIMS'],
    ['successfactors','SuccessFactors'],['taleo','Taleo'],['smartrecruiters','SmartRecruiters'],['oraclecloud','Oracle'],['eightfold','Eightfold'],['brassring','BrassRing'],['jobvite','Jobvite']];
  return (known.find(([k])=>host.includes(k))||[0,host.replace(/^www\./,'')])[1];
}
/** @description Closes and archives one application on a sure rejection: its reason, stage and email kept, and what it was before for Undo. @returns {void} */
function close(dir,db,state,app,message,now,auto=true){
  const board=boardState.readBoardState(dir),prior=board.jobs[app.id]||null;
  boardState.archiveBoardStateIds(dir,[app.id],new Date(now).toISOString());
  state.closed[app.id]={at:new Date(now).toISOString(),reason:'Not moving forward',stage:message.stage||'application',messageId:message.id,
    subject:message.subject,emailAt:message.date,auto,priorBoard:prior,priorStatus:app.status};
  try{db.prepare("UPDATE user_signals SET status='rejected',closed_at=?,outcome='not_selected' WHERE posting_id=?").run(new Date(now).toISOString(),app.id);}
  catch{db.prepare("UPDATE user_signals SET status='rejected' WHERE posting_id=?").run(app.id);}
}
/** @description Undoes a close: the application back in its list with the status and saved details it had, and never closed again for that email. @returns {boolean} */
function undo(dir,db,id){
  const state=read(dir),closed=state.closed[id];
  if(!closed)return false;
  const board=boardState.readBoardState(dir);
  if(closed.priorBoard)board.jobs[id]=closed.priorBoard;else delete board.jobs[id];
  boardState.writeBoardStateFile(dir,board);
  // Undo puts back an open status only: applied, interview or offer, never "rejected" (the mail check's repair() reads that as the person's own).
  const back="status=CASE ? WHEN 'interview' THEN 'interview' WHEN 'offer' THEN 'offer' ELSE 'applied' END";
  try{db.prepare('UPDATE user_signals SET '+back+',closed_at=NULL,outcome=NULL WHERE posting_id=?').run(closed.priorStatus||'applied',id);}
  catch{db.prepare('UPDATE user_signals SET '+back+' WHERE posting_id=?').run(closed.priorStatus||'applied',id);}
  state.undone[id]=closed.messageId;delete state.closed[id];write(dir,state);return true;
}
/** @description The messages of each application, each with its id. @returns {Map<number,Array<object>>} */
function byApplication(state){
  const out=new Map();
  for(const [id,m] of Object.entries(state.messages)){if(!m.postingId)continue;(out.get(m.postingId)||out.set(m.postingId,[]).get(m.postingId)).push({...m,id});}
  return out;
}
/**
 * @description Brings the lifecycle up to date: the check's new emails kept, misfiled ones moved, sure rejections closed and archived.
 * @param {string} dir The person's store. @param {object} db Their open database. @param {{now?:number,close?:boolean,persist?:boolean}} options
 * persist false (a read) writes nothing and closes nothing: it shows what the store holds with the check's newest emails.
 * @returns {{state:object,apps:Array<object>,lifecycles:Array<object>,closedNow:number[],moved:number}}
 */
function sync(dir,db,{now=Date.now(),close:closing=true,persist=true}={}){
  const state=read(dir);let mail={events:[]};
  try{mail=updates.read(dir);}catch{/* the store's own history still answers */}
  const added=absorb(state,mail),apps=applications(db),moved=rematch(state,apps),mine=byApplication(state),closedNow=[];
  const lifecycles=apps.map(app=>lifecycleOf(app,mine.get(app.id)||[],state,now));
  for(const life of lifecycles){
    const sure=(mine.get(life.id)||[]).filter(m=>m.outcome==='rejected'&&m.confidence==='high'&&!state.dismissed[m.id]).sort((a,b)=>String(a.date).localeCompare(String(b.date))).at(-1);
    const later=sure&&(mine.get(life.id)||[]).some(m=>['interview','offer','assessment'].includes(m.outcome)&&m.confidence!=='low'&&String(m.date)>String(sure.date));
    if(!persist||!closing||!sure||later||state.closed[life.id]||state.undone[life.id]===sure.id)continue;
    close(dir,db,state,apps.find(a=>a.id===life.id),sure,now);closedNow.push(life.id);
    life.closed={...state.closed[life.id],priorBoard:undefined};life.status='rejected';
  }
  if(persist&&(added||moved||closedNow.length||!fs.existsSync(path.join(dir,FILE))))write(dir,state);
  if(persist)fixEvents(dir,state);
  return {state,apps,lifecycles,closedNow,moved};
}
/** @description Writes a moved email's new application, and a re-read email's newer reading, back into the mail check's own list, so its job rows agree. @returns {void} */
function fixEvents(dir,state){
  try{
    const mail=updates.read(dir);let changed=false;
    for(const e of mail.events){
      const m=state.messages[String(e.messageId)];if(!m)continue;
      if(m.rematched&&e.postingId!==m.postingId){e.postingId=m.postingId;e.needsReview=false;changed=true;}
      // A message read again under the newer rules (the backfill) gives the check's list its newer reading too.
      if(m.source==='backfill'&&m.confidence&&m.kind&&m.kind!==e.kind){e.kind=m.kind;changed=true;}
    }
    if(changed)updates.write(dir,mail);
  }catch{/* the lifecycle holds the right filing either way */}
}
/** @description The middle of a list of numbers, or null. @returns {number|null} */
function median(list){const v=list.filter(Number.isFinite).sort((a,b)=>a-b);return v.length?v[Math.floor((v.length-1)/2)]:null;}
/** @description Funnel counts and rates of a group of applications. @returns {object} */
function funnel(list){
  const n=list.length,pct=x=>n?Math.round(x/n*100):0,count=f=>list.filter(f).length;
  const c={applied:n,confirmed:count(l=>l.confirmState==='confirmed'),responded:count(l=>l.respondedAt),interview:count(l=>l.interviewed),
    rejected:count(l=>l.status==='rejected'),offer:count(l=>l.status==='offer'||l.outcome?.kind==='offer')};
  return {...c,rates:{confirmed:pct(c.confirmed),responded:pct(c.responded),interview:pct(c.interview),rejected:pct(c.rejected),offer:pct(c.offer)}};
}
/** @description Rates by one key, the largest groups first. @returns {Array<object>} */
function groups(lifecycles,key){
  const map=new Map();for(const l of lifecycles){const k=l[key]||'unknown';(map.get(k)||map.set(k,[]).get(k)).push(l);}
  return [...map].map(([name,list])=>({name,...funnel(list)})).sort((a,b)=>b.applied-a.applied||a.name.localeCompare(b.name)).slice(0,40);
}
/** @description The metrics over every application, closed and archived ones included. @returns {object} */
function metrics(lifecycles){
  return {...funnel(lifecycles),
    minutesToConfirmation:median(lifecycles.map(l=>l.confirmation?.delayMin)),daysToResponse:median(lifecycles.map(l=>l.responseDays)),
    byEmployer:groups(lifecycles,'company'),bySite:groups(lifecycles,'site'),bySource:groups(lifecycles,'source')};
}
/** A subject that speaks of a person's application: its words, and not a mailing's (apply now, a deadline to enroll, a newsletter). */
const ABOUT_APPLICATION=/\b(?:application|applying|applied|candidacy|candidate|interview(?:s|ing)?|your interest|offer letter|job offer|position|requisition|req\b|req id|next steps?)\b/i;
const MAILING=/\b(?:apply now|apply today|deadline|enroll|enrollment|coverage|newsletter|webinar|sale|discount|qualify for|talent network|job alert|jobs? for you|recommended jobs|new jobs)\b/i;
/** @description Whether an email that matches no application is worth showing: its subject speaks of an application, and it is no mailing. @param {string} subject @returns {boolean} */
function aboutApplication(subject){return ABOUT_APPLICATION.test(String(subject||''))&&!MAILING.test(String(subject||''));}
/** @description The review list: unsure readings, emails that could be two applications or none, and applications with no confirmation seen. @returns {Array<object>} */
function review(state,lifecycles){
  const out=[];
  for(const [id,m] of Object.entries(state.messages)){
    if(state.dismissed[id]||state.assigned[id])continue;
    const loose=!m.postingId&&['acknowledged','rejected','interview','offer','assessment'].includes(m.outcome||m.kind)&&aboutApplication(m.subject);
    if(m.postingId&&m.confidence==='low')out.push({type:'unsure',messageId:id,subject:m.subject,date:m.date,postingId:m.postingId,outcome:m.outcome,why:m.why||'The reading is not sure'});
    else if(!m.postingId&&m.candidateIds.length>1)out.push({type:'which',messageId:id,subject:m.subject,date:m.date,candidateIds:m.candidateIds,outcome:m.outcome,why:'It could be more than one of your applications'});
    else if(loose)out.push({type:'unmatched',messageId:id,subject:m.subject,date:m.date,outcome:m.outcome,why:'It matches none of your applications'});
  }
  for(const l of lifecycles)if(l.confirmState==='missing'&&l.status==='applied'&&!l.closed)
    out.push({type:'unconfirmed',postingId:l.id,title:l.title,company:l.company,date:l.submittedAt,why:'No confirmation email seen: the submission may not have gone through'});
  return out.sort((a,b)=>String(b.date).localeCompare(String(a.date)));
}
/**
 * @description What the Applications page shows: each application's lifecycle, the metrics, the review list and the archived ones.
 * @param {string} dir @param {object} db @param {{now?:number}} options @returns {object}
 */
function view(dir,db,options={}){
  const {state,lifecycles,closedNow,moved}=sync(dir,db,options);
  const byId=Object.fromEntries(lifecycles.map(l=>[l.id,{title:l.title,company:l.company,status:l.status,site:l.site,source:l.source,confirmState:l.confirmState,confirmation:l.confirmation,outcome:l.outcome,responseDays:l.responseDays,closed:l.closed,submittedAt:l.submittedAt,messages:l.messages}]));
  return {applications:byId,metrics:metrics(lifecycles),review:review(state,lifecycles),
    archived:lifecycles.filter(l=>l.closed).sort((a,b)=>String(b.closed.at).localeCompare(String(a.closed.at))),
    backfill:state.backfill?{...state.backfill,seen:undefined}:null,closedNow,moved,messages:Object.keys(state.messages).length};
}
/** @description Files a review item: to one application, or as not about an application. @returns {string|null} The refusal, or null. */
function resolveReview(dir,db,messageId,{postingId,dismiss}){
  const state=read(dir),m=state.messages[messageId];
  if(!m)return 'That email is no longer on your review list.';
  if(dismiss===true){state.dismissed[messageId]=new Date().toISOString();write(dir,state);return null;}
  if(!applications(db).some(a=>a.id===postingId))return 'Choose one of your applications.';
  state.assigned[messageId]=postingId;m.postingId=postingId;m.confidence='high';write(dir,state);return null;
}
module.exports={aboutApplication,read,write,sync,view,undo,close,metrics,review,requisitions,rematch,confirmation,lifecycleOf,applications,resolveReview,record,absorb,site,FILE,WINDOW};
