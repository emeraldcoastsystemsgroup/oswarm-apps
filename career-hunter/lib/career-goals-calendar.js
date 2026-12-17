'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {resolveContainedRegularFile}=require('../routes/career-resume-preview');
const store=require('./career-goals-store');

const FILE='career-goals-calendar.json',EVENTS='https://www.googleapis.com/calendar/v3/calendars/primary/events';
const MIN=60000,HOUR=60*MIN;
/** A card's id: the approvals list's {postingId} segment, never a number, so it never names an application. */
const ID=/^goal-cal-[a-f0-9]{16}$/;
/** A block is proposed only when it starts at least this far ahead. */
const AHEAD_MS=30*MIN;
/** The most blocks kept, decided ones included (a declined one is remembered so it is not proposed again). */
const MOST=80;

/** @description The saved blocks, or none. @param {string} dir @returns {{version:number,cards:object}} */
function read(dir){
  const lexical=path.join(dir,FILE);
  if(!fs.existsSync(lexical))return {version:1,cards:{}};
  try{const file=resolveContainedRegularFile(lexical,dir),value=file&&JSON.parse(fs.readFileSync(file,'utf8'));if(value?.version===1&&value.cards)return value;}
  catch{/* a damaged file starts again */}
  return {version:1,cards:{}};
}
/** @description Writes the blocks atomically, private to the person, keeping the newest. @returns {void} */
function write(dir,state){
  const ids=Object.keys(state.cards).sort((a,b)=>String(state.cards[b].createdAt).localeCompare(String(state.cards[a].createdAt)));
  for(const id of ids.slice(MOST))delete state.cards[id];
  const temp=path.join(dir,'.'+FILE+'.'+crypto.randomUUID()+'.tmp');
  try{fs.writeFileSync(temp,JSON.stringify(state),{mode:0o600,flag:'wx'});fs.renameSync(temp,path.join(dir,FILE));}
  finally{try{fs.unlinkSync(temp);}catch(e){if(e.code!=='ENOENT')throw e;}}
}
/** @description A block's id from what it is: its kind, its job and its start. @returns {string} */
function cardId(kind,postingId,start){return 'goal-cal-'+crypto.createHash('sha256').update(kind+'|'+postingId+'|'+start).digest('hex').slice(0,16);}
/** @description A span as a person reads it: "Thu, Mar 5, 10:00 AM to 11:00 AM CST". @returns {string} */
function span(start,end){
  const f=o=>new Intl.DateTimeFormat('en-US',{timeZone:store.ZONE,...o});
  return f({weekday:'short',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}).format(new Date(start))+' to '
    +f({hour:'numeric',minute:'2-digit',timeZoneName:'short'}).format(new Date(end));
}

/** @description The events on the person's Google Calendar between two moments, or null when it cannot be read. @returns {Promise<object[]|null>} */
async function busy(fetcher,from,to){
  try{
    const q=new URLSearchParams({timeMin:new Date(from).toISOString(),timeMax:new Date(to).toISOString(),singleEvents:'true',orderBy:'startTime',maxResults:'50'});
    const r=await fetcher(EVENTS+'?'+q,{method:'GET',signal:AbortSignal.timeout(8000)});
    if(!r.ok)return null;
    const items=(await r.json())?.items||[];
    return items.filter(e=>e.status!=='cancelled'&&e.transparency!=='transparent'&&e.start?.dateTime)
      .map(e=>({start:Date.parse(e.start.dateTime),end:Date.parse(e.end?.dateTime||e.start.dateTime),summary:String(e.summary||'(no title)').slice(0,120)}));
  }catch{return null;}
}
/** @description The first event of a list that overlaps a span, or null. @returns {object|null} */
const overlap=(events,start,end)=>(events||[]).find(e=>e.start<end&&e.end>start)||null;

/** @description The prep hour's candidate starts for an interview: the evening before at 6 or 7 PM, noon the day before, two hours before. @returns {number[]} */
function prepSlots(start){
  const day=store.localDate(start-24*HOUR);
  return [store.atLocal(day,'18:00'),store.atLocal(day,'19:00'),store.atLocal(day,'12:00'),start-2*HOUR];
}
/** @description The interview's own block and its prep block, each with its card fields. @returns {object[]} */
function blocksFor(item,events,now){
  const start=Date.parse(item.interviewAt),end=Date.parse(item.endsAt||'')||start+HOUR,name=item.title+' at '+item.company;
  const out=[];if(!(start>now+AHEAD_MS))return out;
  const held=overlap(events,start,end);
  out.push({kind:'interview',start,end,summary:'Interview: '+name,onCalendar:held?held.summary:null});
  const prep=prepSlots(start).find(at=>at>now+AHEAD_MS&&at+HOUR<=start&&(!events||!overlap(events,at,at+HOUR)));
  if(prep)out.push({kind:'prep',start:prep,end:prep+HOUR,summary:'Study and prep: '+name});
  return out;
}
/** @description The event's notes: the prep pack's address, the study topics, and that the person approved it. @returns {string} */
function notes(item,kind,link){
  const topics=(item.topics||[]).slice(0,8).join(', ');
  return (kind==='prep'?'Rehearse out loud and review your prep pack.\n':'')+'Prep pack: '+link+(topics?'\nStudy topics: '+topics:'')
    +'\nAdded by Intelligent Career after you approved it.';
}
/**
 * @description Proposes the blocks the coming interviews need, each once: a known block is left as it is (waiting, added,
 * declined or already on the calendar). @param {object} env The check's context. @param {object[]} items Interviews {id,title,
 * company,interviewAt,endsAt?,topics?,link}. @returns {Promise<{did:string[],waiting:object[],unread:boolean}>}
 */
async function propose(env,items){
  const upcoming=items.filter(i=>Date.parse(i.interviewAt||'')>env.now+AHEAD_MS);
  const state=read(env.dir),did=[];let unread=false;
  if(!upcoming.length)return {did,waiting:waiting(env.dir),unread};
  const last=Math.max(...upcoming.map(i=>Date.parse(i.interviewAt)))+3*HOUR;
  const events=await busy(env.deps.fetch,env.now,last);unread=events===null;
  for(const item of upcoming)for(const block of blocksFor(item,events,env.now)){
    const id=cardId(block.kind,item.id,new Date(block.start).toISOString());
    if(state.cards[id])continue;
    state.cards[id]={id,kind:block.kind,postingId:item.id,title:block.summary,start:new Date(block.start).toISOString(),end:new Date(block.end).toISOString(),
      description:notes(item,block.kind,item.link),state:block.onCalendar?'on-calendar':'waiting',onCalendar:block.onCalendar,createdAt:new Date(env.now).toISOString()};
    did.push(block.onCalendar?block.summary+' is already on your calendar ('+block.onCalendar+').'
      :'Proposed a calendar block for your approval: '+block.summary+', '+span(block.start,block.end)+'.');
  }
  if(did.length)write(env.dir,state);
  return {did,waiting:waiting(env.dir),unread};
}
/** @description The blocks waiting for the person's approval, soonest first. @returns {object[]} */
function waiting(dir){
  return Object.values(read(dir).cards).filter(c=>c.state==='waiting'&&Date.parse(c.start)>Date.now())
    .sort((a,b)=>a.start.localeCompare(b.start)).map(c=>({...c,summary:c.title+', '+span(Date.parse(c.start),Date.parse(c.end))}));
}
/** @description The waiting blocks as rows of Career's approvals list, each approved or declined at its own id. @returns {object[]} */
function approvals(dir){
  return waiting(dir).map(c=>({id:c.id,category:'Calendar',title:'Add to your calendar: '+c.title,createdAt:c.createdAt,
    summary:span(Date.parse(c.start),Date.parse(c.end))+' on your Google Calendar. Approve adds this one event; nothing else is written.',
    openHref:'/cockpit/?app=intelligent-career&screen=career-hunter--career-goals',openLabel:'Open Goals',
    approve:{method:'POST',path:'/api/career-hunter/applications/'+c.id+'/approve',label:'Add to calendar',body:{}},
    decline:{method:'POST',path:'/api/career-hunter/applications/'+c.id+'/deny',label:'Not this one',body:{}}}));
}
/** @description What a refused calendar write says to the person. @returns {string} */
function refusal(status){
  return [401,403].includes(status)?'Google Calendar did not let Career add the event. Connect Google Calendar in Connections with permission to change events, then approve again.'
    :'Google Calendar did not take the event (HTTP '+status+'). Nothing was added; approve again later.';
}
/**
 * @description Approves or declines one block. Approve writes its one event to the primary Google Calendar; a block already
 * decided answers as it is. @param {string} dir @param {string} id @param {boolean} approve @param {Function} fetcher
 * @returns {Promise<{status:number,body:object}>}
 */
async function decide(dir,id,approve,fetcher){
  const state=read(dir),card=state.cards[id];
  if(!ID.test(id)||!card)return {status:404,body:{error:'That calendar block is no longer waiting.'}};
  if(card.state!=='waiting')return {status:200,body:{ok:true,state:card.state,htmlLink:card.htmlLink||null}};
  if(!approve){card.state='declined';card.decidedAt=new Date().toISOString();write(dir,state);return {status:200,body:{ok:true,state:'declined'}};}
  const r=await fetcher(EVENTS,{method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(15000),
    body:JSON.stringify({summary:card.title,description:card.description,start:{dateTime:card.start,timeZone:store.ZONE},end:{dateTime:card.end,timeZone:store.ZONE},
      reminders:{useDefault:true}})}).catch(()=>null);
  if(!r?.ok)return {status:409,body:{error:refusal(r?.status||0)}};
  const event=await r.json().catch(()=>({}));
  Object.assign(card,{state:'added',decidedAt:new Date().toISOString(),eventId:String(event.id||''),htmlLink:String(event.htmlLink||'')});
  write(dir,state);
  return {status:200,body:{ok:true,state:'added',htmlLink:card.htmlLink||null}};
}
/** @description Every kept block, newest first, for the Goals page. @returns {object[]} */
function list(dir){
  return Object.values(read(dir).cards).sort((a,b)=>b.start.localeCompare(a.start)).slice(0,20)
    .map(c=>({id:c.id,kind:c.kind,title:c.title,state:c.state,when:span(Date.parse(c.start),Date.parse(c.end)),onCalendar:c.onCalendar||null,htmlLink:c.htmlLink||null}));
}

module.exports={FILE,ID,read,write,cardId,span,busy,overlap,prepSlots,blocksFor,propose,waiting,approvals,decide,list};
