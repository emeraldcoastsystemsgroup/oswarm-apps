'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const scan=require('./career-email-scan');
const updates=require('./career-email-updates');
const mail=require('./career-interview-mail');
const {resolveContainedRegularFile}=require('../routes/career-resume-preview');

/** At most this many matched threads and sent replies are read: enough to hear a voice, little enough for one Prepare. */
const MAX_THREADS=12,MAX_SAMPLES=16,SAMPLE_CHARS=1500,ENGINE_LIMIT=30000;
/** The voice is learned again at most once a day. */
const RELEARN_MS=24*3600000;
const FILE='reply-voice.json';
/** A secret as mail states it: the rule the interview helper keeps for its reminders. */
const {SECRET}=require('./career-interview-helper');
/** How a reply opens and closes, as people write them. */
const GREETING=/^(?:hi|hello|hey|dear|good (?:morning|afternoon|evening)|greetings)\b/i;
const SIGN_OFF=/^(?:thanks|thank you|many thanks|best|best regards|kind regards|warm regards|regards|cheers|sincerely|respectfully|very respectfully|v\/r|talk soon|all the best)\b[ ,.!]*$/i;

/** @description A reply's words with every private figure replaced by a marker. @param {string} text @returns {string} */
function scrub(text){
  return String(text||'')
    .replace(/https?:\/\/\S+/gi,'[link]')
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g,'[email]')
    .replace(SECRET,'$1 [withheld]')
    .replace(/\b\d{3}-\d{2}-\d{4}\b|\b\d{9}\b/g,'[withheld]')
    .replace(/(?:\+?1[\s.-]?)?\(?\b\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g,'[phone]')
    .replace(/\$\s?\d[\d,]*(?:\.\d+)?\s?[kK]?/g,'[amount]')
    .replace(/\b\d{5,}\b/g,'[number]');
}
/** @description One sent message's own words: quoted history, a wrapped "On ... wrote:" line and the signature block cut off. @returns {string} */
function ownWords(payload){
  const text=mail.words(payload).replace(/\r/g,'').replace(/[ \t]+/g,' ').replace(/ *\n */g,'\n');
  return text.split(/\n\s*On [^\n]{4,200}(?:\n[^\n]{0,160})?\bwrote:\s*(?:\n|$)|\n-- ?\n|\n_{5,}\n|\nFrom: [^\n]+\nSent: /)[0].replace(/\n{3,}/g,'\n\n').trim();
}
/** @description The address inside a From header, lower case. @returns {string} */
function address(value){const m=String(value||'').match(/<([^>]+)>/);return (m?m[1]:String(value||'')).trim().toLowerCase();}
/** @description The matched threads, newest first. @returns {string[]} */
function threadsOf(state){
  const events=(state.events||[]).filter(e=>e.postingId&&!e.needsReview&&e.threadId).sort((a,b)=>String(b.date).localeCompare(String(a.date)));
  return [...new Set(events.map(e=>String(e.threadId)))].slice(0,MAX_THREADS);
}
/**
 * @description Reads the person's own sent replies on their matched threads.
 * @param {string} dir The person's store. @param {Function} fetcher The egress fetch.
 * @param {{clock?:Function,deadline?:number}} options
 * @returns {Promise<{samples:Array<{id:string,date:string|null,text:string}>,threads:number,error:string|null}>}
 */
async function collect(dir,fetcher=fetch,{clock=()=>performance.now(),deadline}={}){
  const state=updates.read(dir),box=String(state.mailbox||'').toLowerCase(),ids=threadsOf(state),samples=[];
  if(!box||!ids.length)return {samples,threads:0,error:null};
  const api=scan.reader(fetcher,clock,deadline);let error=null,read=0;
  for(const id of ids){
    let thread;
    try{thread=await api('threads/'+encodeURIComponent(id)+'?format=full',true);read++;}
    catch(e){if(e===scan.OUT_OF_TIME)break;error=String(e?.message||'The mailbox could not be read.').slice(0,200);continue;}
    for(const m of thread?.messages||[]){
      const from=(m.payload?.headers||[]).find(h=>String(h.name).toLowerCase()==='from')?.value;
      if((m.labelIds||[]).includes('DRAFT')||address(from)!==box)continue;
      const text=scrub(ownWords(m.payload));
      if(text.split(/\s+/).length<3||samples.some(s=>s.id===String(m.id)))continue;
      const at=Number(m.internalDate);
      samples.push({id:String(m.id),date:Number.isFinite(at)?new Date(at).toISOString():null,text:text.slice(0,SAMPLE_CHARS)});
    }
    if(samples.length>=MAX_SAMPLES)break;
  }
  samples.sort((a,b)=>String(b.date).localeCompare(String(a.date)));
  return {samples:samples.slice(0,MAX_SAMPLES),threads:read,error};
}
/** @description The most common value of a list, and how many held it. @returns {{value:string,count:number}} */
function mode(values){
  const counts=new Map();for(const v of values.filter(Boolean))counts.set(v,(counts.get(v)||0)+1);
  const [value,count]=[...counts].sort((a,b)=>b[1]-a[1])[0]||['',0];return {value,count};
}
/** @description A greeting with the recipient's name as {name}: "Hi Sam," becomes "Hi {name},". @returns {string} */
function greetingOf(text){
  const first=String(text).split('\n').map(l=>l.trim()).find(Boolean)||'';
  if(!GREETING.test(first)||first.split(/\s+/).length>6)return '';
  const [word,...rest]=first.split(/\s+/);
  return [word,...rest.map(w=>/^[A-Z][\w'’.-]*[,!]?$/.test(w)&&!/^(?:Morning|Afternoon|Evening|Team|All)\b/.test(w)?'{name}'+(/[,!]$/.test(w)?w.slice(-1):''):w)].join(' ').replace(/(?:\{name\} )+\{name\}/g,'{name}');
}
/** @description How a reply closes: its sign-off line and the short name line under it. @returns {string} */
function signOffOf(text){
  const lines=String(text).split('\n').map(l=>l.trim()).filter(Boolean),tail=lines.slice(-5);
  const at=tail.findIndex(l=>SIGN_OFF.test(l));
  if(at<0)return '';
  const name=tail[at+1]&&tail[at+1].split(/\s+/).length<=4&&!/[@\[]/.test(tail[at+1])?'\n'+tail[at+1]:'';
  return tail[at]+name;
}
/** @description What can be counted of the replies: length in words, paragraphs, the usual greeting and sign-off. @returns {object} */
function stats(samples){
  const words=samples.map(s=>s.text.split(/\s+/).filter(Boolean).length).sort((a,b)=>a-b);
  const paragraphs=samples.map(s=>s.text.split(/\n\s*\n/).length).sort((a,b)=>a-b);
  const mid=list=>list.length?list[Math.floor((list.length-1)/2)]:null;
  const greeting=mode(samples.map(s=>greetingOf(s.text))),signOff=mode(samples.map(s=>signOffOf(s.text)));
  return {messages:samples.length,words:samples.length?{median:mid(words),shortest:words[0],longest:words.at(-1)}:{},
    paragraphs:mid(paragraphs),greeting:greeting.count>=Math.max(1,samples.length/3)?greeting.value:'',
    signOff:signOff.count>=Math.max(1,samples.length/3)?signOff.value:''};
}
/** @description The kept voice, or null. @param {string} dir @returns {object|null} */
function readSaved(dir){
  const lexical=path.join(dir,FILE);
  if(!fs.existsSync(lexical))return null;
  const file=resolveContainedRegularFile(lexical,dir);
  if(!file||fs.statSync(file).size>65536)return null;
  try{const value=JSON.parse(fs.readFileSync(file,'utf8'));return value?.version===1?value:null;}catch{return null;}
}
/** @description Whether the voice should be read again: never learned, or learned more than a day ago. @returns {boolean} */
function due(dir,now=Date.now()){
  const saved=readSaved(dir),at=Date.parse(saved?.learnedAt||'');
  return !Number.isFinite(at)||now-at>=RELEARN_MS;
}
/** @description The replies as the engine reads them, or '' when they are the ones the voice was learned from. @returns {string} JSON */
function forEngine(collected,saved){
  const samples=(collected?.samples||[]).map(s=>({date:s.date,text:s.text}));
  if(!samples.length)return '';
  const digest=crypto.createHash('sha256').update(collected.samples.map(s=>s.id).sort().join(',')).digest('hex');
  if(saved?.sourceDigest===digest)return '';
  let text=JSON.stringify({digest,stats:stats(collected.samples),samples});
  while(text.length>ENGINE_LIMIT&&samples.length>2){samples.pop();text=JSON.stringify({digest,stats:stats(collected.samples),samples});}
  return text;
}
/** @description What the interview page shows of the voice: the description and the counts, never the replies. @returns {object|null} */
function view(dir){
  const saved=readSaved(dir);
  return saved?{learnedAt:saved.learnedAt||null,messages:saved.messages||0,summary:saved.summary||{},stats:saved.stats||{}}:null;
}
module.exports={collect,scrub,ownWords,stats,greetingOf,signOffOf,readSaved,due,forEngine,view,FILE};
