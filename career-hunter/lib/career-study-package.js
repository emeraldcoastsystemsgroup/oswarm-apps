'use strict';
const study=require('./career-interview-study');

const HOUR=3600000,MINUTE=60000;
/** The package's own ceiling (the contract: under 6 MiB, below the 8 MiB package reply limit). */
const PACKAGE_LIMIT=6*1024*1024;
/** Local hours a study block may start at, and how far ahead blocks are planned with no interview time. */
const SLOT_HOURS=[9,13,19],NO_DATE_DAYS=3,MAX_BLOCKS=10;

/** @description The instant a wall-clock time in a zone names: the zone's offset asked of Intl, corrected once. @returns {number} */
function zoned(y,mo,d,h,zone){
  const guess=Date.UTC(y,mo,d,h);
  const offset=at=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:zone,hourCycle:'h23',year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'numeric'}).formatToParts(at).map(x=>[x.type,x.value]));
    return Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute)-at;};
  const first=guess-offset(guess);return guess-offset(first);
}
/** @description The local date parts of an instant in a zone. @returns {{y:number,mo:number,d:number}} */
function day(at,zone){
  const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:zone,year:'numeric',month:'numeric',day:'numeric'}).formatToParts(at).map(x=>[x.type,x.value]));
  return {y:+p.year,mo:+p.month-1,d:+p.day};
}
/** @description Study slots from now until two hours before the interview (or a few days with no time), at most MAX_BLOCKS. @returns {number[]} */
function slots(now,due,zone){
  const until=Number.isFinite(due)?due-2*HOUR:now+NO_DATE_DAYS*24*HOUR,out=[];
  for(let offset=0;offset<=14&&out.length<MAX_BLOCKS;offset++){
    const {y,mo,d}=day(now+offset*24*HOUR,zone);
    for(const h of SLOT_HOURS){const at=zoned(y,mo,d,h,zone);if(at>=now+30*MINUTE&&at+HOUR<=until&&!out.includes(at))out.push(at);}
  }
  return out.slice(0,MAX_BLOCKS);
}
/**
 * @description Study blocks before the interview: each topic a block (several topics share one when the slots run short),
 * then a half hour to rehearse out loud, 75 minutes before the start.
 * @param {Array<{title:string,drills:Array}>} topics @param {string|null} dueAt @param {number} now @param {string} zone
 * @returns {Array<{startsAt:string,minutes:number,title:string}>}
 */
function schedule(topics,dueAt,now,zone){
  const due=Date.parse(dueAt||''),free=slots(now,due,zone),out=[];
  const per=free.length?Math.ceil(topics.length/free.length):0;
  for(let i=0;per&&i*per<topics.length;i++){
    const group=topics.slice(i*per,(i+1)*per);
    out.push({startsAt:new Date(free[i]).toISOString(),minutes:group.some(t=>t.drills?.length)?60:45,
      title:'Study: '+group.map(t=>t.title).join(', ').slice(0,160)});
  }
  if(Number.isFinite(due)&&due-75*MINUTE>now)out.push({startsAt:new Date(due-75*MINUTE).toISOString(),minutes:30,title:'Rehearse out loud: your stories and questions'});
  return out;
}
/** @description The interview's start: the job's recorded time, else the guide's calendar invitation. @returns {string|null} */
function dueOf(job,record){
  const at=job.interview_at||record?.plan?.interview?.meeting?.start||null;
  return Number.isFinite(Date.parse(at||''))?new Date(Date.parse(at)).toISOString():null;
}
/** @description "Recruiter screen Thu Mar 5, 10:00 AM CST": the stage's own name (short, never more of the mail) and the start. @returns {string} */
function subtitle(record,dueAt,zone){
  const stage=String(record?.plan?.interview?.facts?.stage?.text||'').replace(/\s+/g,' ').trim();
  const when=dueAt?new Intl.DateTimeFormat('en-US',{timeZone:zone,weekday:'short',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'}).format(new Date(dueAt)).replace(/,(?= \d+:)/,','):'';
  return [stage.length<=60?stage:'Interview',when].filter(Boolean).join(' ').slice(0,160)||'Interview preparation';
}
/** @description The notes of every topic as one Markdown file. @returns {string} */
function notesFile(name,topics){
  return ['# '+name+': interview study notes','',...topics.flatMap(t=>['# '+t.title,'',t.notes,''])].join('\n');
}
/**
 * @description The study package of one interview, or null when no topic is written yet.
 * @param {string} dir The person's store. @param {number} id The job. @param {object} record The interview record.
 * @param {{title:string,company:string,interview_at?:string}} job @param {{now?:number,zone:string}} options
 * @returns {object|null}
 */
function build(dir,id,record,job,{now=Date.now(),zone}){
  const notes=study.readNotes(dir,id),order=study.topics(record,study.readMarks(dir,id)).map(t=>t.key);
  const topics=order.map(key=>notes.topics[key]).filter(Boolean).map(({meta:_meta,...topic})=>topic);
  if(!topics.length)return null;
  const name=[job.company,job.title].map(v=>String(v||'').replace(/\s+/g,' ').trim()).filter(Boolean).join(', ').slice(0,160),dueAt=dueOf(job,record);
  const file=Buffer.from(notesFile(name,topics),'utf8');
  const value={version:1,source:{app:'career-hunter',ref:'interview:'+id},
    class:{title:name,subtitle:subtitle(record,dueAt,zone),...(dueAt?{dueAt}:{}),audience:'adult'},topics,
    downloads:[{name:'interview-study-notes-'+id+'.md',mediaType:'text/markdown',contentBase64:file.toString('base64')}],
    schedule:schedule(topics,dueAt,now,zone)};
  if(Buffer.byteLength(JSON.stringify(value))>PACKAGE_LIMIT)value.downloads=[];
  while(Buffer.byteLength(JSON.stringify(value))>PACKAGE_LIMIT&&value.topics.length>1)value.topics.pop();
  return value;
}
module.exports={build,schedule,slots,subtitle,dueOf,PACKAGE_LIMIT};
