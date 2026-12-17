'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const scan=require('./career-email-scan');
const updates=require('./career-email-updates');
const {resolveContainedRegularFile}=require('../routes/career-resume-preview');

/** At most this many threads and messages are read for one job, newest first: an interview's mail is a handful of threads. */
const MAX_THREADS=8,MAX_MESSAGES=20,TEXT_LIMIT=4000,MAX_LINKS=12,FILE_LIMIT=262144;
/** Senders that are a system, not a person the job's people write from: their other mail is not this job's. */
const SYSTEM_SENDER=/(?:no-?reply|do-?not-?reply|notifications?|calendar-notification|mailer|jobs|careers|talent|recruiting|hr|workday|greenhouse|lever|ashby|icims|successfactors|myworkday)@|@(?:gmail|googlemail|outlook|hotmail|yahoo)\./i;
/** A system's address: an applicant tracking site or a mailer writes it, and its message is answered on that site, never by mail. */
const AUTOMATED_SENDER=/(?:no-?reply|do-?not-?reply|donotreply|notifications?|calendar-notification|mailer|system|alerts?|jobs|careers)@|@(?:[a-z0-9-]+\.)*(?:successfactors|myworkday|workday|greenhouse|lever|ashbyhq|icims|smartrecruiters|taleo|eightfold|jobvite)\./i;
/** A sentence that asks the person something: a question to you or about your things, or a request ("I will also need your salary requirements", "please send", "let me know"). */
const ASKS_YOU=/(?:^|[.!?\n])[^.!?\n]*\b(?:you|your)\b[^.!?\n]*\?|\b(?:i|we) (?:will |would )?(?:also |still )?need (?:your|you to)\b|\b(?:please|kindly) (?:send|provide|share|reply|respond|confirm|complete|let (?:me|us) know)\b|\blet (?:me|us) know\b/i;
/** Mail a scheduling system or a calendar writes: it is answered with a link or a calendar, not a reply. */
const AUTOMATED_SUBJECT=/\b(?:confirm(?:ed|ation)?|reminder|invitation|invite|availability|scheduled|rescheduled|canceled|cancelled|accepted|declined)\b/i;
/** Links that are never the person's next step: unsubscribe, privacy, help pages, tracking pixels and calendar help. */
const NOISE=/\/(?:unsubscribe|opt[-_]?out|privacy|terms|legal|help|support|preferences|notifications?)(?:\/|$|\?)|support\.google\.com|calendar\.google\.com\/calendar\/(?:event|r)\?|\/track(?:ing)?\/|\.(?:png|gif|jpe?g)(?:\?|$)/i;

/** @description One header of a message. @returns {string} */
function header(message,name){return String((message?.payload?.headers||[]).find(h=>String(h.name).toLowerCase()===name)?.value||'');}
/** @description The address inside a From or To header, lower case. @returns {string} */
function address(value){const m=String(value||'').match(/<([^>]+)>/);return (m?m[1]:String(value||'')).trim().toLowerCase();}
/** @description The links a message's own words carry, without the noise, at most MAX_LINKS, each with what it is for. @returns {Array<{url:string,kind:string}>} */
function links(text){
  const out=new Map();
  for(const raw of String(text||'').match(/https?:\/\/[^\s"'<>()\]]+/gi)||[]){
    const url=unwrap(raw.replace(/&amp;/g,'&').replace(/[.,;:!?]+$/,''));
    if(out.size>=MAX_LINKS||NOISE.test(url)||!URL.canParse(url)||out.has(url))continue;
    out.set(url,{url,kind:updates.scheduling(url)?'meeting':/password|reset|login|sign-?in|account/i.test(url)?'account':'link'});
  }
  return [...out.values()];
}
/** @description A Google redirect link's own target; any other link as it is. @returns {string} */
function unwrap(url){
  try{const u=new URL(url);if(/^(?:www\.)?google\.com$/.test(u.hostname)&&u.pathname==='/url'&&u.searchParams.get('q'))return u.searchParams.get('q');}catch{/* not a link */}
  return url;
}
/** @description A part's decoded data. @returns {string} */
function data(part){return part?.body?.data?Buffer.from(part.body.data,'base64url').toString('utf8').slice(0,60000):'';}
/** @description The words of a message once: its plain part when it has one, else its HTML without tags, quoted history left out. @returns {string} */
function words(payload){
  const plain=[],html=[];
  (function walk(part,depth){
    if(!part||depth>4)return;
    if(/^text\/plain/i.test(part.mimeType||'')&&!part.filename)plain.push(data(part));
    else if(/^text\/html/i.test(part.mimeType||'')&&!part.filename)html.push(data(part));
    for(const child of (part.parts||[]).slice(0,12))walk(child,depth+1);
  })(payload,0);
  const raw=plain.find(Boolean)||html.map(h=>h.replace(/<\/?(?:p|div|br|li|tr|h[1-6]|blockquote)\b[^>]*>/gi,'\n').replace(/<[^>]*>/g,' ')).join('\n');
  return updates.ownText(raw).replace(/&(?:#0*39|#x0*27|apos|rsquo|lsquo);/gi,"'").replace(/&amp;/gi,'&').replace(/&#?[a-z0-9]{2,8};/gi,' ');
}
/** @description Every link a message carries, in its words or behind its HTML links. @returns {string} */
function hrefs(payload){
  const out=[];
  (function walk(part,depth){
    if(!part||depth>4)return;
    if(/^text\/html/i.test(part.mimeType||''))for(const m of data(part).matchAll(/href=["']([^"']+)["']/gi))out.push(m[1]);
    for(const child of (part.parts||[]).slice(0,12))walk(child,depth+1);
  })(payload,0);
  return out.join('\n');
}
/** @description The calendar file inside a payload, as text, or ''. @returns {string} */
function calendarText(part){
  const raw=part?.body?.data?Buffer.from(part.body.data,'base64url').toString('utf8').slice(0,24000):'';
  if(/BEGIN:VCALENDAR/i.test(raw))return raw;
  for(const child of (part?.parts||[]).slice(0,12)){const found=calendarText(child);if(found)return found;}
  return '';
}
/** @description What a calendar invitation says: start, end, minutes, title, place and organizer. @returns {object|null} */
function calendar(payload){
  const whole=calendarText(payload).replace(/\r?\n[ \t]/g,'');
  if(!whole)return null;
  const raw=(whole.match(/BEGIN:VEVENT[\s\S]*?(?:END:VEVENT|$)/)||[whole])[0];
  const field=name=>((raw.match(new RegExp('^'+name+'(?:;[^:\\r\\n]*)?:(.*)$','m'))||[])[1]||'').trim().replace(/\\([,;\\])/g,'$1').slice(0,300);
  const start=updates.icsTime(raw,'DTSTART'),end=updates.icsTime(raw,'DTEND');
  const minutes=start&&end?Math.round((Date.parse(end)-Date.parse(start))/60000):null;
  return {start,end,minutes:minutes>0&&minutes<=600?minutes:null,summary:field('SUMMARY'),location:field('LOCATION'),
    organizer:field('ORGANIZER').replace(/^mailto:/i,'')};
}
/** @description One message as preparation reads it. @returns {object} */
function shape(message,mailbox){
  const from=header(message,'from').slice(0,300),at=Number(message.internalDate);
  const text=words(message.payload).replace(/[ \t]+/g,' ').replace(/ *\n */g,'\n').replace(/\n{3,}/g,'\n\n').trim();
  return {messageId:String(message.id),threadId:String(message.threadId||''),date:Number.isFinite(at)?new Date(at).toISOString():null,
    from,to:header(message,'to').slice(0,300),subject:header(message,'subject').slice(0,300),
    fromPerson:Boolean(mailbox)&&address(from)===mailbox,draft:(message.labelIds||[]).includes('DRAFT'),
    text:text.slice(0,TEXT_LIMIT),links:links(text+'\n'+hrefs(message.payload)),calendar:calendar(message.payload)};
}
/** @description The threads of the events matched to one job, newest first. @returns {string[]} */
function threadsFor(state,id){
  const events=(state.events||[]).filter(e=>Number(e.postingId)===id&&!e.needsReview&&e.threadId).sort((a,b)=>String(b.date).localeCompare(String(a.date)));
  return [...new Set(events.map(e=>e.threadId))].slice(0,MAX_THREADS);
}
/** @description Which threads wait on the person: the newest message is someone else's, asks something or names a next step, and the person has not written since. @returns {Array<{threadId:string,messageId:string,subject:string,from:string,date:string}>} */
function awaiting(messages){
  const byThread=new Map(),drafted=new Set(messages.filter(m=>m.draft).map(m=>m.threadId));
  for(const m of messages.filter(m=>!m.draft))(byThread.get(m.threadId)||byThread.set(m.threadId,[]).get(m.threadId)).push(m);
  const out=[];
  for(const list of byThread.values()){
    const last=list.slice().sort((a,b)=>String(a.date).localeCompare(String(b.date))).at(-1);
    if(!last||last.fromPerson||AUTOMATED_SENDER.test(address(last.from)))continue;
    if(last.calendar||AUTOMATED_SUBJECT.test(last.subject)||last.links.some(l=>l.kind==='meeting')||!ASKS_YOU.test(last.text))continue;
    out.push({threadId:last.threadId,messageId:last.messageId,subject:last.subject,from:last.from,date:last.date,hasDraft:drafted.has(last.threadId)});
  }
  return out;
}
/** @description Reads the job's threads through the mailbox reader. A thread that cannot be read is left out; none read is an error. @returns {Promise<object[]>} */
async function readThreads(api,ids,mailbox){
  const messages=[];
  for(const id of ids){
    const thread=await api('threads/'+encodeURIComponent(id)+'?format=full',true);
    for(const m of (thread?.messages||[]).slice(-8)){await scan.calendars(api,m);messages.push(shape(m,mailbox));}
    if(messages.length>=MAX_MESSAGES)break;
  }
  return messages.sort((a,b)=>String(a.date).localeCompare(String(b.date))).slice(-MAX_MESSAGES);
}
/** @description Threads of the last 60 days from or to the people who wrote about this job (never a system sender): a recruiter's own questions often carry no job title, so the mail check matched them to nothing. @returns {Promise<string[]>} */
async function peopleThreads(api,messages,known){
  const people=[...new Set(messages.filter(m=>!m.fromPerson).map(m=>address(m.from)).filter(a=>/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(a)&&!SYSTEM_SENDER.test(a)))].slice(0,3);
  if(!people.length||known.length>=MAX_THREADS)return [];
  const q=people.map(a=>'from:'+a+' OR to:'+a).join(' OR ')+' newer_than:60d';
  const found=await api('messages?maxResults=20&q='+encodeURIComponent(q));
  return [...new Set((found?.messages||[]).map(m=>String(m.threadId)))].filter(id=>!known.includes(id)).slice(0,MAX_THREADS-known.length);
}
/** @description The interview mail file's path inside the person's store. @returns {string} */
function filePath(dir,id){return path.join(dir,'interviews',id+'-mail.json');}
/** @description The saved interview mail for one job, or null. @returns {object|null} */
function readSaved(dir,id){
  const lexical=filePath(dir,id);
  if(!fs.existsSync(lexical))return null;
  const file=resolveContainedRegularFile(lexical,dir);
  if(!file||fs.statSync(file).size>FILE_LIMIT)return null;
  try{const value=JSON.parse(fs.readFileSync(file,'utf8'));return value?.version===1&&value.postingId===id?value:null;}catch{return null;}
}
/** @description Writes the interview mail atomically, private to the person. @returns {void} */
function save(dir,id,value){
  const folder=path.join(dir,'interviews');fs.mkdirSync(folder,{recursive:true,mode:0o700});
  const text=JSON.stringify(value);
  if(Buffer.byteLength(text)>FILE_LIMIT)throw Error('interview mail too large');
  const temp=path.join(folder,'.'+id+'-mail.'+crypto.randomUUID()+'.tmp');
  try{fs.writeFileSync(temp,text,{mode:0o600,flag:'wx'});fs.renameSync(temp,filePath(dir,id));}
  finally{try{fs.unlinkSync(temp);}catch(e){if(e.code!=='ENOENT')throw e;}}
}
/**
 * @description Reads the mail of one job's interview and keeps it. Messages the check already matched name the threads;
 * the threads give the employer's words, the person's own replies, links and calendar times.
 * @param {string} dir The person's store folder. @param {number} id The job.
 * @param {Function} fetcher The egress fetch. @param {{clock?:Function,deadline?:number}} options
 * @returns {Promise<object>} {version, postingId, readAt, mailbox, messages, awaiting, error}
 */
async function collect(dir,id,fetcher=fetch,{clock=()=>performance.now(),deadline}={}){
  const state=updates.read(dir),ids=threadsFor(state,id),readAt=new Date().toISOString();
  const mailbox=String(state.mailbox||'').toLowerCase();
  if(!ids.length)return {version:1,postingId:id,readAt,mailbox,messages:[],awaiting:[],error:null};
  try{
    const api=scan.reader(fetcher,clock,deadline);
    let messages=await readThreads(api,ids,mailbox);
    const more=await peopleThreads(api,messages,ids);
    if(more.length)messages=[...messages,...await readThreads(api,more,mailbox)].sort((a,b)=>String(a.date).localeCompare(String(b.date))).slice(-MAX_MESSAGES);
    const value={version:1,postingId:id,readAt,mailbox,messages,awaiting:awaiting(messages),error:null};
    save(dir,id,value);return value;
  }catch(error){
    const kept=readSaved(dir,id);
    const words=error===scan.OUT_OF_TIME?'The mailbox did not answer in time.':String(error?.message||'The mailbox could not be read.').slice(0,300);
    return {...(kept||{version:1,postingId:id,messages:[],awaiting:[]}),readAt,error:words};
  }
}
/** @description The mail as the engine reads it: each message's words cut so the whole stays inside one environment value. @returns {string} JSON */
function forEngine(value,limit=60000){
  const messages=(value?.messages||[]).map(m=>({...m,text:m.text.slice(0,2500)}));
  let text=JSON.stringify({messages,awaiting:value?.awaiting||[]});
  while(text.length>limit&&messages.length){messages.shift();text=JSON.stringify({messages,awaiting:value?.awaiting||[]});}
  return text;
}
module.exports={collect,readSaved,forEngine,awaiting,links,calendar,shape,threadsFor,words,peopleThreads};
