'use strict';
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const boardState=require('./career-board-state');
const scan=require('./career-email-scan');
const inbound=require('./career-inbound-mail');
const FILE='application-email-state.json';
/** The slack between a message's date and a job's applied_at, in milliseconds. A message up to five minutes before applied_at is still that application's mail; one earlier than five minutes after it cannot be its rejection. */
const SLACK=300000;
/** How long after applied_at an employer's confirmation that names no job is still that application's: an hour. Automatic confirmations come within seconds. */
const RECEIPT_HOUR=3600000;
/** The revision of the reading rules; a state an earlier one wrote reads again, once, up to READ_AGAIN of the messages it linked to nothing. */
const READER_REVISION=2,READ_AGAIN=50;
const INTERVIEW_REVISION=3,RECHECK_PER_RUN=4;
const MAX_THREAD_LINKS=2000;
const STATUS_RANK={applied:0,interview:1,rejected:2,offer:3};
/** Job sites whose own mailers send an employer's replies (Greenhouse, Workday, Lever, Ashby, SmartRecruiters, iCIMS and others). */
const JOB_SITE_MAILERS=/(?:^|\.)(?:greenhouse-mail\.io|greenhouse\.io|myworkday\.com|myworkdayjobs\.com|lever\.co|ashbyhq\.com|smartrecruiters\.com|icims\.com|jobvite\.com|workablemail\.com|workable\.com|bamboohr\.com|recruitee\.com|successfactors\.com|taleo\.net|breezy\.hr|jazzhr\.com|dover\.com|rippling\.com|paylocity\.com|ultipro\.com|ukg\.com)$/i;
const COMPANY_ALIASES={'lockheed martin':['lmco','lockheedmartin'],'bae systems':['baesystems'],'northrop grumman':['ngc','northropgrumman'],
  'general dynamics':['gdit','gdms','generaldynamics'],'booz allen hamilton':['booz allen','boozallen'],'home depot':['the home depot','homedepot']};
const checks=new Map();
/** Offer and interview words, wherever they stand. They count in a subject, and in the body of a message that is not a receipt: a receipt's body uses them about the hiring stages. */
const OFFER=/(?:offer of employment|job offer|offer letter|pleased to offer)/;
/** A subject that names an interview or a meeting together with words that invite to it or confirm it: "Interview Confirmation", "Invitation: Interview with ...", "Your interview is scheduled". Such a message is never a rejection. */
const INVITE_SUBJECT=/\b(?:interviews?|meeting|phone screen|screening call|video call)\b.{0,80}\b(?:confirm(?:ed|ation)?|invit(?:e|ation)|scheduled|reschedul(?:ed|ing))\b|\b(?:invitation|invite|updated invitation|confirmed|confirmation)\b.{0,80}\b(?:interviews?|meeting|phone screen)\b/;
const INTERVIEW=/(?:schedule.{0,30}interview|interview invitation|invite.{0,30}interview|interview availability|interview with|next step.{0,30}interview|(?:teams|zoom|webex|video) meeting|meeting invitation|phone screen|technical screen)/;
/** How much of a message's body, after the subject, is its opening, the part that says what the message is: about its first three sentences. */
const OPENING=400;
/** What an employer asks a person to, in a sentence about it. */
const MEETING='(?:interviews?|conversations?|calls?|chats?|meetings?|screens?|screenings?)';
/** "We would like to", "we are pleased to" and their near forms: an employer saying what it asks of this person now. */
const ASK='(?:(?:would|d) (?:like|love)|(?:am|m|are|re) (?:happy|glad|pleased|delighted|excited|thrilled)) to (?:\\w+ ){0,2}?';
/** An invitation to this person in what a sentence states: asked to an interview or a call, told they are invited or selected for one, asked to choose its time or to share their availability. A description of the hiring process ("a recruiter will reach out to schedule an interview", "next step: interview with the team") uses none of them. */
const INVITED=new RegExp([
  '^let s (?:schedule|set up|arrange|book) (?:a |an |our )?'+MEETING+'\\b',
  ASK+'(?:invite|schedule|set up|arrange|book|line up) (?:you )?(?:\\w+ ){0,3}?'+MEETING+'\\b',
  ASK+'(?:interview you|move you forward|(?:meet|speak|talk|chat|connect) with you)\\b',
  ASK+'(?:invite|move|advance) you (?:to |forward to )?(?:complete |begin |start )?(?:the |our )?next (?:round|stage|step|phase)\\b',
  '\\breviewed your (?:qualifications|application|resume|background) and (?:would|d) (?:like|love) to invite you\\b',
  '(?<!\\b(?:once|when|after|before|soon as) )you (?:are|re|have been|ve been) (?:\\w+ ){0,2}?(?:invited|selected|shortlisted) (?:to|for) (?:\\w+ ){0,3}?'+MEETING+'\\b',
  '(?:please|kindly) (?:(?:use|click|follow|visit|open|tap|go to|log in to|sign in to) (?:\\w+ ){0,5}?to )?(?:self )?(?:schedule|book|select|choose|pick|reserve) (?:\\w+ ){0,4}?(?:'+MEETING+'|times?|slots?)\\b(?! zones?\\b)',
  '(?:please|kindly) (?:share|send|provide|let us know|tell us|confirm|(?:reply|respond)(?: \\w+){0,3}? with) (?:\\w+ ){0,4}?(?:availability|available times|times? that work|dates? and times?)\\b',
  '(?:click|tap|use|follow|press) (?:on )?(?:here|below|(?:the|this) (?:\\w+ )?(?:link|button))(?: below| above| here)? (?:to )?(?:self )?(?:schedule|book|choose|pick|select|reserve) (?:\\w+ ){0,4}?(?:'+MEETING+'|times?|slots?|availability)\\b(?! zones?\\b)',
  '^(?:please )?(?:self )?(?:schedule|book|choose|pick|select|reserve) (?:a|an|your) (?:\\w+ ){0,2}?(?:time|slot)s?\\b(?! zones?\\b)',
].join('|'));
/** An offer of the job made to this person in what a sentence states. "We would like to offer you our thanks" and an interview offered are no offer. */
const OFFERED=new RegExp(ASK+'(?:offer you (?:the |this |a |an |our )?(?:\\w+ ){0,3}?(?:role|position|job|employment)|extend (?:to you |you )?(?:an? |the |this |our )?(?:\\w+ ){0,2}?offer)\\b(?! (?:to |for )?(?:an? |the )?(?:\\w+ )?interview)'
  +'|(?:your|the) (?:\\w+ )?offer letter (?:is )?(?:attached|enclosed)|attached (?:is|please find|you ll find|you will find) (?:your|the) (?:\\w+ )?offer\\b');
/** A link that picks or joins a meeting time: a scheduling service, video meeting room, or a calendar's booking page, read as host and path. */
const SCHEDULER=/^(?:[a-z0-9-]+\.)*(?:calendly\.com|goodtime\.io|savvycal\.com|youcanbook\.me|zcal\.co|chilipiper\.com|doodle\.com|cal\.com|calendar\.app\.google|modernloop\.io|hirevue\.com|paradox\.ai|eightfold\.ai)\/|^teams\.microsoft\.com\/l\/meetup-join\/|^(?:[a-z0-9-]+\.)*zoom\.us\/[jw]\/|^(?:[a-z0-9-]+\.)*webex\.com\/(?:meet|wbxmjs)\/|^meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}\b|^calendar\.google\.com\/calendar\/(?:u\/\d+\/)?appointments\b|^outlook\.office(?:365)?\.com\/(?:owa\/calendar\/[^/]+\/bookings|bookwithme|book)\//;
/** The words that confirm an application arrived. */
const CONFIRMS=/(?:application.{0,25}(?:received|submitted|review)|received.{0,25}application|we have your application|thank you for applying|thanks for applying|thank(?:s| you) for (?:your|the|submitting (?:your|an)) application)/;
/** Receipt words of a Workday-hosted confirmation. They read a message as an acknowledgement; unlike CONFIRMS they leave the rejection words counting, so a message that read as a rejection reads as one still. */
const RECEIPT=/(?:thank(?:s| you) for (?:your|the|submitting (?:your|an)) job application|thank(?:s| you) for taking the time to submit (?:an|your) (?:job )?application|confirm(?:s|ing)? (?:that )?we (?:have |ve )?received)\b/;
/** The rejection words as they were. They count in a statement, in a message that does not confirm receipt. */
const REJECTION_WORDS=/(?:not (?:be )?(?:moving|proceeding)|other candidates|not selected|unsuccessful|regret to inform|will not be|position has been filled)/;
/** A stated decision: the only rejection a message that confirms receipt can carry, since a confirmation uses the looser words about everyone. */
const DECISION=new RegExp('(?:regret to inform'
  +'|(?:not|won t|can t|unable to) (?:be |to )?(?:moving|move|proceeding|proceed|progressing|advancing|pursuing|pursue)\\b'
  +'|(?:forward|ahead|proceed|proceeding|go|going|gone|went) with (?:an)?other (?:candidates?|applicants?)'
  +'|(?:pursue|pursuing|selected|chosen|chose|hired) (?:an)?other (?:candidates?|applicants?)'
  +'|(?:unfortunately|regret|sadly)\\b.{0,200}\\b(?:(?:an)?other (?:candidates?|applicants?)|unsuccessful|not (?:been )?(?:selected|successful))'
  +'|(?:was|were|have|has|ve) not (?:been )?selected|(?:been|was|were) unsuccessful|position has been filled)');
/** A clause with one of these is a condition, or speaks of candidates in general; so is the rest of its sentence. */
const CONDITION=new RegExp('\\b(?:if|unless|until|should (?:we|you|your|our|the|it|they)|in the event|in (?:the )?case|whether'
  +'|(?:when|once) (?:the|a|this) (?:position|role|job|vacancy|opening)'
  +'|(?:candidates|applicants|applications|those|individuals|anyone) (?:who |that )?(?:(?:are|were|is|was|have|has|will|do|did) )?not'
  +'|unsuccessful (?:candidates|applicants|applications))\\b');
/** Where one clause ends inside a sentence: a comma, colon, bracket or dash, and before "but" or "however". */
const CLAUSE_END=/[,:()\u2013\u2014]|\s-\s|\s(?=(?:but|however)\s)/i;
/** Where one sentence ends: after ! ? or ; then space, after a full stop when no lower-case letter follows, and at a blank line. */
const SENTENCE_END=/(?<=[!?;])\s+|(?<=\.)\s+(?![a-z\s])|\n\s*\n/;
function read(dir){
  const file=path.join(dir,FILE);
  let stat;try{stat=fs.lstatSync(file);}catch(e){if(e.code==='ENOENT')return {version:1,events:[],seen:[]};throw e;}
  if(!stat.isFile()||stat.isSymbolicLink()||stat.size>2*1024*1024)throw Error('Application email state unavailable');
  const state=JSON.parse(fs.readFileSync(file,'utf8'));
  if(state.version!==1||!Array.isArray(state.events)||!Array.isArray(state.seen))throw Error('Application email state invalid');
  return state;
}
function write(dir,state){
  const file=path.join(dir,FILE),temp=file+'.'+crypto.randomUUID()+'.tmp';
  const open=state.events.filter(event=>event.needsReview).slice(-300);
  const remaining=300-open.length;
  const filed=remaining?state.events.filter(event=>!event.needsReview).slice(-remaining):[];
  const retained=new Set([...open,...filed]);
  state.events=state.events.filter(event=>retained.has(event));
  state.seen=state.seen.slice(-2000);
  try{fs.writeFileSync(temp,JSON.stringify(state)+'\n',{mode:0o600,flag:'wx'});fs.renameSync(temp,file);}
  finally{try{fs.unlinkSync(temp);}catch(e){if(e.code!=='ENOENT')throw e;}}
}
function normal(value){return String(value||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();}
function timestamp(value){return Date.parse(/(?:Z|[+-]\d\d:\d\d)$/.test(value||'')?value:String(value||'').replace(' ','T')+'Z');}
/** @description A message part's text. In HTML the line breaks of the source mean nothing, a tag that ends a block ends the sentence, and a tag inside a sentence is a space, so emphasis does not cut a condition off its words. @param {object} part A payload part. @returns {string} The text of the part and of up to twelve parts inside it. */
function content(part,ownOnly=false){
  let text='';
  if(part?.body?.data){
    text=Buffer.from(part.body.data,'base64url').toString('utf8').slice(0,24000);
    if(ownOnly)text=ownText(text);
    if(/html/i.test(part.mimeType||'')||/<(?:html|body|div|p|br|table|td)\b/i.test(text))
      text=text.replace(/\s+/g,' ').replace(/<\/?(?:p|div|br|li|ul|ol|tr|td|th|table|h[1-6]|blockquote|hr)\b[^>]*>/gi,'\n\n');
    text=text.replace(/<[^>]*>/g,' ');
  }
  return text+'\n\n'+(part?.parts||[]).slice(0,12).map(child=>content(child,ownOnly)).join('\n\n');
}
function ownText(text){
  return text.split(/<blockquote\b|<(?:div|section)\b[^>]*class=["'][^"']*gmail_quote|^\s*On .+ wrote:\s*$|^\s*(?:-+\s*(?:Original|Forwarded) Message\s*-+|From:\s.+)\s*$/im)[0]
    .replace(/^\s*>.*$/gm,'');
}
/** @description Whether a link opens a page that picks a meeting time. @param {string} link A link as written in a message. @returns {boolean} */
function scheduling(link){
  if(!URL.canParse(link))return false;
  const url=new URL(link);
  return SCHEDULER.test(url.hostname.replace(/^www\./,'')+url.pathname);
}
/** @description Whether a message asks for a meeting by its form: a calendar invitation (a text/calendar or .ics part) or a link to a page that picks a time, in the part or in up to twelve parts inside it. @param {object} part A payload part. @returns {boolean} */
function invitation(part,ownOnly=false){
  if(calendarPart(part))return 'calendar';
  const raw=part?.body?.data?Buffer.from(part.body.data,'base64url').toString('utf8').slice(0,24000):'';
  const data=ownOnly?ownText(raw):raw;
  if((data.match(/https?:\/\/[^\s"'<>()]+/gi)||[]).some(scheduling))return true;
  const found=(part?.parts||[]).slice(0,12).map(child=>invitation(child,ownOnly));
  return found.includes('calendar')?'calendar':found.includes(true);
}
/** @description Whether one payload part, or a part inside it, is a calendar invitation: a text/calendar or application/ics part, or a file named .ics. @param {object} part @returns {boolean} */
function calendarPart(part){
  if(/^(?:text\/calendar|application\/ics)\b/i.test(part?.mimeType||'')||/\.ics$/i.test(part?.filename||''))return true;
  return (part?.parts||[]).slice(0,12).some(calendarPart);
}
/** @description A wall-clock time in an IANA zone as an instant: the zone's offset at that moment, found by asking Intl and correcting once for a change of offset. @returns {number|null} Milliseconds, or null for an unknown zone. */
function zonedTime(y,mo,d,h,mi,s,zone){
  try{
    const guess=Date.UTC(y,mo-1,d,h,mi,s);
    const offset=at=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:zone,hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'}).formatToParts(at).map(x=>[x.type,x.value]));
      return Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute,+p.second)-at;};
    const first=guess-offset(guess);return guess-offset(first);
  }catch{return null;}
}
/** @description One time property of a calendar file's event (DTSTART, DTEND; never the time zone rules' own DTSTART, which in Google's invitations come first and name 1970) as an ISO instant: UTC when it ends in Z, in its TZID zone when it names one, else read as UTC. @param {string} raw The calendar text. @param {string} name The property. @returns {string|null} */
function icsTime(raw,name){
  const event=String(raw||'').match(/BEGIN:VEVENT[\s\S]*?(?:END:VEVENT|$)/);
  const m=(event?event[0]:String(raw||'')).match(new RegExp('^'+name+'(?:;TZID="?([^:;"\\r\\n]+)"?)?(?:;[^:\\r\\n]+)?:(\\d{4})(\\d{2})(\\d{2})T(\\d{2})(\\d{2})(\\d{2})(Z)?','m'));
  if(!m)return null;
  const parts=m.slice(2,8).map(Number);
  const ms=m[8]||!m[1]?Date.UTC(parts[0],parts[1]-1,parts[2],parts[3],parts[4],parts[5]):zonedTime(...parts,m[1]);
  return Number.isFinite(ms)?new Date(ms).toISOString():null;
}
function calendarStart(part){
  const raw=part?.body?.data?Buffer.from(part.body.data,'base64url').toString('utf8').slice(0,24000):'';
  if(/^(?:text\/calendar|application\/ics)\b/i.test(part?.mimeType||'')||/\.ics$/i.test(part?.filename||'')||/BEGIN:VCALENDAR/i.test(raw)){
    const at=icsTime(raw,'DTSTART');
    if(at)return at;
  }
  for(const child of (part?.parts||[]).slice(0,12)){const found=calendarStart(child);if(found)return found;}
  return null;
}
/** @description Mail text without its character references: one that stands for an apostrophe becomes one, any other a space, so the semicolon that ends a reference is never read as the end of a sentence. @param {string} text @returns {string} */
function plain(text){return String(text||'').replace(/&(?:#0*39|#x0*27|#8217|#8216|apos|rsquo|lsquo);/gi,"'").replace(/&#?[a-z0-9]{2,8};/gi,' ');}
/** @description The part of one sentence that states something: its clauses up to the first one that holds a condition. "If you are not selected, keep an eye on our careers page" states nothing; "we will not be moving forward, but if another role fits, apply" states its first clause. @param {string} sentence One sentence as written. @returns {string} The stated part, normalised. */
function statement(sentence){
  const clauses=sentence.split(CLAUSE_END).map(normal),condition=clauses.findIndex(clause=>CONDITION.test(clause));
  return (condition<0?clauses:clauses.slice(0,condition)).filter(Boolean).join(' ');
}
/** @description The stated part of each sentence of a subject and body (statement()), for readers that test their own words. @returns {string[]} */
function stated(subject,rest){return (plain(subject)+'\n\n'+plain(rest)).split(SENTENCE_END).map(statement);}
/**
 * @description What one message says about an application. A message whose subject or opening (the first OPENING characters of the body) has the receipt words, CONFIRMS or RECEIPT, is the employer's receipt. An offer comes first: an offer made to the person in a statement (OFFERED), or the offer words in the subject, or anywhere in a message that is not a receipt. A rejection needs a statement: a stated decision in a message that confirms receipt, a decision or the older rejection words in one that does not (the RECEIPT words do not count as confirming receipt there). Then an interview: the message's own invitation (a calendar invitation or a scheduling link, which the caller reads), an invitation to the person in a statement (INVITED), or the interview words in the subject, or anywhere in a message that is not a receipt; a receipt's body describing its hiring stages is no invitation. Then a confirmation, by CONFIRMS or RECEIPT.
 * @param {string} subject The subject line.
 * @param {string} rest The snippet and the body; '' reads the subject alone.
 * @param {boolean} [invited] Whether the message carries a calendar invitation or a link that picks a meeting time.
 * @returns {{kind:string|null,otherwise:string|null,text:string}} The kind; the kind with the rejection left out, for a message too early to be one; the normalised text.
 */
function reading(subject,rest,invited=false){
  const raw=plain(subject)+'\n\n'+plain(rest),text=normal(raw),stated=raw.split(SENTENCE_END).map(statement);
  const head=normal(plain(subject)),opening=normal(plain(rest).replace(/\s+/g,' ').slice(0,OPENING));
  const loose=[head,opening].some(part=>CONFIRMS.test(part)||RECEIPT.test(part))?head:text;
  if(OFFER.test(loose)||stated.some(said=>OFFERED.test(said)))return {kind:'offer',otherwise:'offer',text};
  // A receipt's own links (its career site, a status page on Eightfold, Paradox or HireVue) are no invitation: in a receipt
  // only a calendar invitation or words that ask this person count (a receipt once read as an interview).
  const receipt=loose===head&&head!==text,confirms=CONFIRMS.test(text),asked=(invited&&(!receipt||invited==='calendar'))||INTERVIEW.test(loose)||stated.some(said=>INVITED.test(said));
  const otherwise=asked?'interview':(confirms||RECEIPT.test(text))?'acknowledged':null;
  if(invited==='calendar'||INVITE_SUBJECT.test(head))return {kind:'interview',otherwise:'interview',text};
  const rejected=stated.some(said=>DECISION.test(said)||(!confirms&&REJECTION_WORDS.test(said)));
  return {kind:rejected?'rejected':otherwise,otherwise,text};
}
/**
 * @description Matches one mailbox message to the submitted jobs it names (employer and title, dated no earlier than five minutes before applied_at) and reads its kind. A rejection is matched only to applications at least five minutes old when it was sent; when every named application is younger, the message is read without its rejection. An acknowledgement that names no submitted job but names an employer is matched to the applications at that employer whose applied_at is from an hour before the message to five minutes after it, since an employer's automatic confirmation often names the employer and not the job; one is linked, two or more wait for review. A rejection, an interview and an offer need the title.
 * @param {object} message A mail API message with its payload.
 * @param {Array<{id:number,title:string,company:string,applied_at:string}>} jobs The person's submitted jobs.
 * @returns {object|null} The event to store, or null when the message is no update for any of them.
 */
function companyTokens(rawCompany){
  const base=normal(rawCompany).replace(/ (?:inc|llc|ltd|corporation|corp|co|company)$/,'').trim();
  if(base.length<3)return [];
  const out=new Set([base,...(COMPANY_ALIASES[base]||[])]);
  const joined=base.replace(/\s+/g,'');
  if(joined.length>=6)out.add(joined);
  return Array.from(out);
}
function stripTitleQualifiers(raw){
  return String(raw||'').replace(/(?:Multiple Locations|Date Posted:|Job ID:).*$/i,'')
    .replace(/(?:\s*(?:\([^)]{1,40}\)|\[[^\]]{1,40}\]))+\s*$/,'')
    .replace(/(?:\s*(?:[-–—|]\s*(?:remote|hybrid(?:\s+telework)?|on[\s-]?site|us|usa|[eln]\d|level\s+(?:\d+|[ivx]+)|r(?:eq)?[\s-]?\d+[a-z0-9]*)))+\s*$/i,'').trim();
}
function titleVariants(rawTitle,atsJobId){
  const cleaned=String(rawTitle||'').replace(/(?:Multiple Locations|Date Posted:|Job ID:).*$/i,'').trim();
  const stripped=stripTitleQualifiers(cleaned),variants=new Set();
  const add=v=>{const n=normal(v);if(n.length>=6)variants.add(n);};
  for(const src of [cleaned,stripped]){
    add(src);
    const expanded=normal(src).replace(/\bsr\b/g,'senior').replace(/\bstf\b/g,'staff').replace(/\basc\b/g,'associate');
    add(expanded);
    const swapped=expanded.replace(/^(.+?)\s+(senior|staff|principal|lead|associate)$/,'$2 $1');
    if(swapped!==expanded)add(swapped);
  }
  const inlineReq=(String(rawTitle||'').match(/Job ID:\s*([A-Za-z0-9-]{5,24})/i)||[])[1]||'';
  for(const code of [atsJobId,inlineReq]){
    const raw=String(code||'').trim();
    if(/^(?:[a-z]{1,4}\d{4,}[a-z0-9]*|\d{4,}[a-z]{1,4}[a-z0-9]*|\d{6,})$/i.test(raw))add(raw);
  }
  return Array.from(variants).sort((a,b)=>b.length-a.length);
}
function jobContextVariants(job){
  const out=new Set(),loc=normal(String(job.location||'').split(/[,|/]/)[0]);
  if(loc.length>=5&&!/^(?:remote|virtual|hybrid|united states|multiple)/.test(loc))out.add(loc);
  const desc=String(job.description_head||job.description||'');
  for(const m of desc.matchAll(/\b(?:F-35|F-16|F-22|EADGE-T|AEGIS|THAAD|Aircrew Training Devices?)\b/gi)){
    const tok=normal(m[0]);if(tok.length>=4)out.add(tok);
  }
  return Array.from(out).sort((a,b)=>b.length-a.length);
}
function matchCandidatesByTitle(jobs,named,text){
  const hits=[];
  for(const job of jobs){
    if(!named(job))continue;
    const variant=titleVariants(job.title,job.ats_job_id).find(v=>text.includes(' '+v+' '));
    if(variant)hits.push({job,variant});
  }
  if(!hits.length){
    for(const job of jobs){
      if(!named(job))continue;
      const ctxVar=jobContextVariants(job).find(v=>text.includes(' '+v+' '));
      if(ctxVar)hits.push({job,variant:ctxVar});
    }
  }
  if(hits.length<=1)return hits.map(h=>h.job);
  return hits.filter(hit=>{
    const longer=hits.filter(other=>other.variant!==hit.variant&&(' '+other.variant+' ').includes(' '+hit.variant+' '));
    if(!longer.length)return true;
    let masked=text;
    for(const other of longer)masked=masked.split(' '+other.variant+' ').join(' | ');
    return masked.includes(' '+hit.variant+' ');
  }).map(h=>h.job);
}
function pickAcknowledgedPosting(candidates,at,ackedIds){
  const unacked=ackedIds?candidates.filter(job=>!ackedIds.has(Number(job.id))):candidates;
  const pool=unacked.length?unacked:candidates;
  return pool.slice().sort((a,b)=>{
    const ta=timestamp(a.applied_at),tb=timestamp(b.applied_at);
    const aBefore=Number.isFinite(ta)&&ta<=at?0:1,bBefore=Number.isFinite(tb)&&tb<=at?0:1;
    if(aBefore!==bBefore)return aBefore-bBefore;
    const da=Number.isFinite(ta)?Math.abs(at-ta):Infinity,db=Number.isFinite(tb)?Math.abs(at-tb):Infinity;
    return da-db||(ta||0)-(tb||0)||Number(a.id)-Number(b.id);
  })[0];
}
function match(message,jobs,ownOnly=false,ackedIds=null){
  const headers=message.payload?.headers||[];
  const header=name=>String(headers.find(h=>h.name.toLowerCase()===name)?.value||'');
  const subject=header('subject').slice(0,500),from=header('from').slice(0,300);
  const body=content(message.payload,ownOnly);
  const said=reading(ownOnly?'':subject,ownOnly?body:(message.snippet||'')+'\n\n'+body,invitation(message.payload,ownOnly));
  const text=' '+(ownOnly?normal(subject)+' ':'')+said.text+' ';
  const employerText=' '+(from?normal(from)+' ':'')+text;
  const at=Number(message.internalDate),date=Number.isFinite(at)?new Date(at).toISOString():null;
  let kind=said.kind;
  if(!kind||!date)return null;
  const named=job=>companyTokens(job.company).some(token=>employerText.includes(' '+token+' '));
  const dated=jobs.filter(job=>Number.isFinite(timestamp(job.applied_at))&&at>=timestamp(job.applied_at)-SLACK);
  let candidates=matchCandidatesByTitle(dated,named,text);
  if(!candidates.length&&['interview','rejected','offer'].includes(kind)&&!ownOnly){
    const guess=likely(message,from,subject,date,kind,dated.filter(named),at);
    if(guess)return guess;
  }
  if(kind==='rejected'){
    const old=candidates.filter(job=>at>=timestamp(job.applied_at)+SLACK);
    if(old.length)candidates=old;else kind=said.otherwise;
  }
  if(!candidates.length&&said.kind==='acknowledged')candidates=dated.filter(job=>at<=timestamp(job.applied_at)+RECEIPT_HOUR&&named(job));
  if(!kind||!candidates.length)return null;
  const chosen=candidates.length===1?candidates[0]:kind==='acknowledged'?pickAcknowledgedPosting(candidates,at,ackedIds):null;
  const meetingAt=kind==='interview'?calendarStart(message.payload):null;
  return {messageId:String(message.id),threadId:String(message.threadId||''),subject,date,kind,
    ...(meetingAt?{meetingAt}:{}),
    postingId:chosen?Number(chosen.id):null,
    candidateIds:candidates.map(j=>Number(j.id)),needsReview:!chosen};
}

/**
 * @description A decision that names only the employer, kept as a suggestion: the sender is the employer's own address or its job
 * site's mailer and the person has exactly one open application there. It carries no posting, so it changes no status until the
 * person says Yes. A rejection sent before five minutes after that application is no rejection of it. @returns {object|null}
 */
function likely(message,from,subject,date,kind,atEmployer,at){
  const open=atEmployer.filter(job=>['applied','interview'].includes(job.status||'applied'));
  const domain=(String(from).match(/@([A-Za-z0-9.-]+)/)?.[1]||'').toLowerCase();
  if(open.length!==1||!domain)return null;
  const job=open[0],word=normal(job.company).split(' ').find(part=>part.length>=4)||'';
  const own=word&&domain.replace(/[^a-z0-9.]/g,'').split('.').slice(0,-1).some(label=>label.replace(/-/g,'').includes(word));
  if(!own&&!JOB_SITE_MAILERS.test(domain))return null;
  if(kind==='rejected'&&at<timestamp(job.applied_at)+SLACK)return null;
  return {messageId:String(message.id),threadId:String(message.threadId||''),subject,date,kind,postingId:null,
    candidateIds:[Number(job.id)],needsReview:true,suggested:true};
}

function indexThreads(state,mailbox){
  const threads=new Map();
  if(state.threadMailbox===mailbox){
    for(const link of state.threadLinks||[])threads.set(link.threadId,new Set(link.postingIds));
  }
  for(const event of state.events){
    if(!event.threadId||!event.postingId||event.needsReview||(event.mailbox&&event.mailbox!==mailbox))continue;
    rememberThread(threads,event);
  }
  return threads;
}

function rememberThread(threads,event){
  const owners=threads.get(event.threadId)||new Set();
  owners.add(event.postingId);
  threads.delete(event.threadId);
  threads.set(event.threadId,owners);
}

function saveThreads(state,threads,mailbox){
  state.threadMailbox=mailbox;
  state.threadLinks=Array.from(threads).slice(-MAX_THREAD_LINKS).map(([threadId,owners])=>({
    threadId,postingIds:Array.from(owners),
  }));
}

function inThread(message,jobs,owners,ackedIds=null){
  if(!owners?.size)return match(message,jobs,false,ackedIds);
  const subject=String(message.payload?.headers?.find(h=>h.name.toLowerCase()==='subject')?.value||'').slice(0,500);
  // A new message in a known thread (its subject no "Re:") says what it is in its subject as well: "Thank you for applying!" (1.85.0).
  const fresh=!/^(?:re|fw|fwd):/i.test(subject.trim());
  const own=reading(fresh?subject:'',content(message.payload,true),invitation(message.payload,true));
  if(!/^(?:re|fw|fwd):/i.test(subject.trim())&&own.kind==='acknowledged'){
    const receipt=match(message,jobs,false,ackedIds);
    if(receipt)return receipt;
  }
  const direct=match(message,jobs,true,ackedIds);
  const at=Number(message.internalDate),date=new Date(at);
  if(!Number.isFinite(date.getTime()))return null;
  const candidateIds=Array.from(new Set([...owners,...(direct?.candidateIds||[])]))
    .filter(id=>jobs.some(job=>job.id===id&&at>=timestamp(job.applied_at)-SLACK));
  if(!candidateIds.length)return null;
  const singleOwner=owners.size===1&&candidateIds.length===1&&owners.has(candidateIds[0])?candidateIds[0]:null;
  const namedOwner=direct?.postingId&&!direct.needsReview&&candidateIds.includes(direct.postingId)?direct.postingId:null;
  const postingId=singleOwner||namedOwner||null;
  const tooEarly=postingId&&at<timestamp(jobs.find(job=>job.id===postingId).applied_at)+SLACK;
  const kind=(own.kind==='rejected'&&tooEarly?own.otherwise:own.kind)||'reply';
  if(!postingId&&kind==='acknowledged'){
    const pool=jobs.filter(job=>candidateIds.includes(Number(job.id)));
    const chosen=pool.length?pickAcknowledgedPosting(pool,at,ackedIds):null;
    if(chosen)return {messageId:String(message.id),threadId:String(message.threadId),subject,date:date.toISOString(),kind,postingId:Number(chosen.id),candidateIds,needsReview:false};
  }
  return {messageId:String(message.id),threadId:String(message.threadId),subject,date:date.toISOString(),
    kind,postingId,candidateIds,needsReview:!postingId};
}

/** Moves the job up to the event's status when the event is no older than the newest stored event that carries a status of its own. */
function bumpStatus(db,event,job,events){
  if(!job)return;
  const prior=events.filter(row=>row!==event&&row.postingId===job.id&&!row.needsReview&&STATUS_RANK[row.kind]!==undefined)
    .reduce((latest,row)=>row.date>latest?row.date:latest,'');
  const status=event.kind;
  if(STATUS_RANK[status]>STATUS_RANK[job.status]&&event.date>=prior){
    const report=db.prepare('UPDATE user_signals SET status=? WHERE posting_id=? AND status=?').run(status,job.id,job.status);
    if(report.changes)job.status=status;
  }
  if(status==='interview'&&event.meetingAt)recordMeeting(db,event,job.id,events);
}
/** @description Records an invitation's time as the job's interview_at when no later invitation for that job carries one: the newest invitation decides, so a moved interview shows its new time. @returns {void} */
function recordMeeting(db,event,id,events){
  const later=events.some(row=>row!==event&&row.postingId===id&&!row.needsReview&&row.kind==='interview'&&row.meetingAt&&row.date>event.date);
  if(later)return;
  try{db.prepare('UPDATE user_signals SET interview_at=? WHERE posting_id=?').run(event.meetingAt,id);}catch{/* older fixture table without interview_at */}
}

function ackedPostingSet(state){
  return new Set((state.events||[]).filter(e=>!e.needsReview&&e.kind==='acknowledged'&&e.postingId).map(e=>Number(e.postingId)));
}
/** Kinds an email about an application has; one of them that matches no application is kept for the person to see. */
const APPLICATION_KINDS=new Set(['acknowledged','rejected','interview','offer']);
/** @description Keeps an email that reads as being about an application but matches none, so the person sees it (never guessed onto a job). @returns {void} */
function keepUnmatched(state,message){
  const headers=message.payload?.headers||[],subject=String(headers.find(h=>h.name.toLowerCase()==='subject')?.value||'').slice(0,300);
  const said=reading(subject,(message.snippet||'')+'\n\n'+content(message.payload),invitation(message.payload));
  const at=Number(message.internalDate);
  if(!APPLICATION_KINDS.has(said.kind)||!Number.isFinite(at)||/^(?:re|fw|fwd):/i.test(subject.trim()))return;
  // Only mail that speaks of an application, never a mailing (1.85.2).
  if(!require('./career-application-lifecycle').aboutApplication(subject))return;
  const list=(state.unmatched||[]).filter(u=>u.messageId!==String(message.id));
  list.push({messageId:String(message.id),threadId:String(message.threadId||''),subject,date:new Date(at).toISOString(),kind:said.kind,outcome:said.kind});
  state.unmatched=list.slice(-200);
}
/** @description Adds what the application lifecycle reads from the message: its outcome, a rejection's stage, and how sure the reading is. @returns {void} */
function describeEvent(event,message,jobs){
  try{
    const {describe}=require('./career-application-outcome');
    const job=event.postingId?jobs.find(j=>j.id===event.postingId):null;
    Object.assign(event,describe(message,event,job?.status||null));
  }catch{/* the event keeps the check's own reading */}
}
function ingest(state,db,jobs,threads,message){
  const event=inThread(message,jobs,threads.get(String(message.threadId||'')),ackedPostingSet(state));
  if(!event){keepUnmatched(state,message);return false;}
  describeEvent(event,message,jobs);
  event.mailbox=state.mailbox;
  if(event.postingId){
    // An unsure rejection waits on the person's review list and changes no status (1.85.0).
    if(!(event.kind==='rejected'&&event.confidence==='low'))bumpStatus(db,event,jobs.find(job=>job.id===event.postingId),state.events);
    if(event.threadId)rememberThread(threads,event);
  }
  state.events.splice(state.events.findLastIndex(row=>row.date<=event.date)+1,0,event);
  return true;
}
/**
 * @description Puts right what the earlier reading stored. A stored event of kind "rejected" is relabelled "acknowledged" when its subject reads as a confirmation and its date is earlier than five minutes after the applied_at of every job it was matched to. Such an event's job goes back from "rejected" when nothing else says rejected: the person did not record it (the status route writes manualTracking.status in job-board-state.json; this reader never does) and no other event matched to that job alone is a rejection. It goes back to "interview" when the person recorded one or an interview event is stored, otherwise to "applied". The status is written before the events change, so a failed write is tried again at the next check.
 * @param {string} dir The person's store folder.
 * @param {object} db The person's open database.
 * @param {object} state The stored email state; its events are relabelled in place.
 * @returns {number} How many events were relabelled.
 */
function repair(dir,db,state){
  const rows=new Map(),row=id=>rows.has(id)?rows.get(id):rows.set(id,db.prepare('SELECT status,applied_at FROM user_signals WHERE posting_id=?').get(id)).get(id);
  const early=(event,id)=>Date.parse(event.date)<timestamp(row(id)?.applied_at)+SLACK;
  const wrong=state.events.filter(event=>event.kind==='rejected'&&reading(event.subject,'').kind==='acknowledged'
    &&Array.isArray(event.candidateIds)&&event.candidateIds.length&&event.candidateIds.every(id=>early(event,id)));
  const invites=state.events.filter(event=>event.kind==='rejected'&&!wrong.includes(event)&&INVITE_SUBJECT.test(normal(plain(event.subject))));
  if(!wrong.length&&!invites.length)return 0;
  const jobs=boardState.readBoardState(dir).jobs,relabelled=[...wrong,...invites];
  for(const id of new Set(relabelled.filter(event=>event.postingId&&!event.needsReview).map(event=>event.postingId))){
    const others=state.events.filter(event=>event.postingId===id&&!event.needsReview&&!relabelled.includes(event)).map(event=>event.kind);
    const recorded=jobs[id]?.manualTracking?.status,invited=invites.some(event=>event.postingId===id);
    if(row(id)?.status!=='rejected'||recorded==='rejected'||others.includes('rejected'))continue;
    db.prepare("UPDATE user_signals SET status=? WHERE posting_id=? AND status='rejected'").run(invited||recorded==='interview'||others.includes('interview')?'interview':'applied',id);
  }
  for(const event of wrong)event.kind='acknowledged';
  for(const event of invites)event.kind='interview';
  return relabelled.length;
}
/**
 * @description Once, for a state an earlier revision of the reading rules wrote: queues the newest READ_AGAIN messages it read and linked to nothing, newest first, for these rules to read again. A state this revision starts has nothing to read again.
 * @param {object} state The stored email state; changed in place.
 * @returns {void}
 */
function queueReadAgain(state){
  if(state.readerRevision>=READER_REVISION)return;
  const linked=new Set(state.events.map(event=>String(event.messageId)));
  const ids=state.seen.filter(id=>!linked.has(String(id))).slice(-READ_AGAIN).reverse();
  if(ids.length)state.readAgain=ids;
  state.readerRevision=READER_REVISION;
}
/**
 * @description Reads queued messages again in the room the check's own reading left. It records only an acknowledgement, the one reading the newer rules add, placed in date order among the stored events, and changes no job status. A message the mailbox no longer has is passed over; any other failure leaves the message queued for the next check.
 * @param {object} state The stored email state; changed in place.
 * @param {Array<object>} jobs The person's submitted jobs.
 * @param {function} api The check's mailbox reader; api(url,true) answers null for a message the mailbox no longer has.
 * @param {number} room How many messages this check may still read.
 * @returns {Promise<void>}
 */
async function readAgain(state,jobs,api,room){
  const queue=Array.isArray(state.readAgain)?state.readAgain:[];
  while(room-->0&&queue.length){
    const message=await api('messages/'+encodeURIComponent(queue[0])+'?format=full',true),event=message&&match(message,jobs,false,ackedPostingSet(state));
    if(event?.kind==='acknowledged'&&!state.events.some(e=>e.messageId===event.messageId)){
      event.mailbox=state.mailbox;state.events.splice(state.events.findLastIndex(e=>e.date<=event.date)+1,0,event);
    }
    queue.shift();
  }
  if(queue.length)state.readAgain=queue;else delete state.readAgain;
}

function queueInterviews(state){
  if(state.interviewRevision>=INTERVIEW_REVISION)return;
  state.interviewRevision=INTERVIEW_REVISION;
  const ids=state.events.filter(event=>event.kind==='interview').map(event=>event.messageId).reverse();
  if(ids.length)state.interviewsToReview=ids;
}

function correctInterview(dir,db,events,event,kind){
  if(kind!=='acknowledged')return;
  const id=event.needsReview?null:event.postingId;
  const manual=id&&boardState.readBoardState(dir).jobs[id]?.manualTracking?.status;
  const another=id&&events.some(other=>other!==event&&other.postingId===id&&!other.needsReview&&other.kind==='interview');
  if(id&&!another&&(!manual||manual==='applied')){
    db.prepare("UPDATE user_signals SET status='applied' WHERE posting_id=? AND status='interview'").run(id);
  }
  event.kind=kind;
}

async function recheckInterviews(dir,db,state,api){
  const queue=state.interviewsToReview||[];
  for(let count=0;count<RECHECK_PER_RUN&&queue.length;count++){
    const event=state.events.find(row=>row.messageId===queue[0]&&row.kind==='interview');
    if(event&&(!event.mailbox||event.mailbox===state.mailbox)){
      const message=await scan.message(api,event.messageId);
      if(message){
        const reply=/^(?:re|fw|fwd):/i.test(event.subject);
        const words=reading(reply?'':event.subject,content(message.payload,reply),invitation(message.payload,reply));
        correctInterview(dir,db,state.events,event,words.kind);
        const meetingAt=event.kind==='interview'&&!event.needsReview&&event.postingId?calendarStart(message.payload):null;
        if(meetingAt){event.meetingAt=meetingAt;recordMeeting(db,event,event.postingId,state.events);}
      }
    }
    queue.shift();
  }
  if(!queue.length)delete state.interviewsToReview;
}

function application(db,id){
  try{
    return db.prepare(`SELECT s.posting_id AS id,p.title,p.ats_job_id,p.location,substr(p.description,1,2000) AS description_head,c.name AS company,s.status,s.applied_at
      FROM user_signals s JOIN corpus.postings_corpus p ON p.id=s.posting_id JOIN corpus.companies c ON c.id=p.company_id
      WHERE s.posting_id=? AND s.status IN ('applied','interview','offer','rejected') AND s.applied_at IS NOT NULL`).get(id);
  }catch{
    return db.prepare(`SELECT s.posting_id AS id,p.title,c.name AS company,s.status,s.applied_at
      FROM user_signals s JOIN corpus.postings_corpus p ON p.id=s.posting_id JOIN corpus.companies c ON c.id=p.company_id
      WHERE s.posting_id=? AND s.status IN ('applied','interview','offer','rejected') AND s.applied_at IS NOT NULL`).get(id);
  }
}

function reconcileRecruiterLeads(dir,db,state){
  if(!dir||!db)return 0;
  const leadsFile=path.join(dir,inbound.FILE),leadsState=inbound.readLeads(fs,leadsFile);
  if(!leadsState.leads.length)return 0;
  const since=state.startedAt||new Date(Date.now()-30*86400000).toISOString();
  const jobs=liveJobs(db,since,new Map());
  if(!jobs.length)return 0;
  const existing=new Set((state.events||[]).map(e=>String(e.messageId)));
  let promoted=0;
  for(const lead of leadsState.leads){
    if(!lead?.id||existing.has(String(lead.id))||lead.source==='linkedin')continue;
    const at=Date.parse(lead.date||'');
    if(!Number.isFinite(at))continue;
    const from=[lead.name,lead.email?`<${lead.email}>`:''].filter(Boolean).join(' ');
    const synth={id:String(lead.id),threadId:String((String(lead.link||'').match(/#all\/([^/?#]+)/)||[])[1]||lead.id),
      internalDate:String(at),snippet:String(lead.preview||''),
      payload:{headers:[{name:'Subject',value:String(lead.subject||'')},...(from?[{name:'From',value:from}]:[])]}};
    const event=match(synth,jobs,false,ackedPostingSet(state));
    if(event&&(event.kind==='interview'||event.kind==='offer')&&event.postingId){
      event.mailbox=state.mailbox||expectedMailboxSafe(dir);
      bumpStatus(db,event,jobs.find(j=>j.id===event.postingId),state.events);
      state.events.splice(state.events.findLastIndex(row=>row.date<=event.date)+1,0,event);
      existing.add(event.messageId);lead.state='linked';promoted++;
    }
  }
  if(promoted){
    inbound.writeLeads(fs,leadsFile,leadsState);
    if(state.mailbox)saveThreads(state,indexThreads(state,state.mailbox),state.mailbox);
    if(!checks.has(dir)){try{write(dir,state);}catch{/* read-only caller still sees reconciled state */}}
  }
  return promoted;
}
function expectedMailboxSafe(dir){try{return expectedMailbox(dir)||null;}catch{return null;}}

function reconcileConfirmations(dir,db,state){
  const held=(state?.events||[]).filter(event=>event&&event.needsReview&&event.kind==='acknowledged');
  if(!held.length)return 0;
  const acked=ackedPostingSet(state),cache=new Map();
  const jobOf=id=>{if(!db)return {id};if(!cache.has(id))cache.set(id,application(db,id)||null);return cache.get(id);};
  let changed=0;
  for(const event of held.slice().sort((a,b)=>String(a.date||'').localeCompare(String(b.date||'')))){
    const ids=Array.from(new Set((event.candidateIds||[]).map(Number).filter(n=>Number.isSafeInteger(n)&&n>0)));
    const jobs=ids.map(jobOf).filter(Boolean);
    if(!jobs.length){if(db){event.needsReview=false;changed++;}continue;}
    const byTitle=db?matchCandidatesByTitle(jobs,()=>true,' '+normal(plain(event.subject||''))+' '):[];
    const chosen=pickAcknowledgedPosting(byTitle.length?byTitle:jobs,Date.parse(event.date)||0,acked);
    event.postingId=Number(chosen.id);event.needsReview=false;acked.add(event.postingId);changed++;
  }
  if(changed&&state.mailbox)saveThreads(state,indexThreads(state,state.mailbox),state.mailbox);
  if(changed&&dir&&!checks.has(dir)){try{write(dir,state);}catch{/* read-only snapshot still returns reconciled state */}}
  return changed;
}

function reviews(state,db){
  const cache=new Map();
  return state.events.filter(event=>event.needsReview).slice().reverse().map(event=>{
    const choices=[];
    for(const id of new Set(event.candidateIds||[])){
      if(!cache.has(id))cache.set(id,db?application(db,id):null);
      const job=cache.get(id);
      if(job)choices.push({ id:job.id,title:job.title,company:job.company,appliedAt:job.applied_at });
    }
    return {messageId:event.messageId,subject:event.subject,kind:event.kind,suggested:Boolean(event.suggested),choices};
  });
}

function resolve(dir,db,messageId,postingId){
  if(checks.has(dir))return {status:409,error:'Email is being checked. Try again when the check finishes.'};
  if(typeof messageId!=='string'||!messageId||messageId.length>512||!Number.isSafeInteger(postingId)||postingId<1){
    return {status:400,error:'Choose one of the listed applications.'};
  }
  const state=read(dir),event=state.events.find(row=>row.messageId===messageId);
  if(!event)return {status:404,error:'This reply is no longer on your application list.'};
  if(!event.needsReview){
    if(event.postingId===postingId)return {status:200,mail:publicState(state,db)};
    return {status:409,error:'This reply was already filed.'};
  }
  const job=event.candidateIds?.includes(postingId)&&application(db,postingId);
  if(!job)return {status:409,error:'That application is no longer a choice for this reply.'};
  const canReject=event.kind!=='rejected'||Date.parse(event.date)>=timestamp(job.applied_at)+SLACK;
  event.postingId=postingId;event.needsReview=false;
  if(canReject)bumpStatus(db,event,job,state.events);
  if(event.threadId&&event.mailbox===state.mailbox)saveThreads(state,indexThreads(state,state.mailbox),state.mailbox);
  write(dir,state);
  return {status:200,mail:publicState(state,db)};
}
/**
 * @description "Not a reply": set aside a reply held for the person's choice. It stays on record, filed against nothing, and no
 * status changes. @param {string} dir @param {object} db @param {string} messageId @returns {{status:number,mail?:object,error?:string}}
 */
function setAside(dir,db,messageId){
  if(checks.has(dir))return {status:409,error:'Email is being checked. Try again when the check finishes.'};
  if(typeof messageId!=='string'||!messageId||messageId.length>512)return {status:400,error:'Choose a reply.'};
  const state=read(dir),event=state.events.find(row=>row.messageId===messageId);
  if(!event)return {status:404,error:'This reply is no longer on your application list.'};
  if(event.needsReview){event.needsReview=false;event.setAside=true;write(dir,state);}
  return {status:200,mail:publicState(state,db)};
}
function expectedMailbox(dir){
  const file=path.join(dir,'career_db.json'),s=fs.lstatSync(file);
  if(!s.isFile()||s.isSymbolicLink()||s.size>20*1024*1024)throw Error('Resume profile unavailable');
  const profile=JSON.parse(fs.readFileSync(file,'utf8'));
  return String(profile.profile?.email||profile.email||'').trim().toLowerCase();
}
function decorate(state,job){return {...job,emailUpdates:state.events.filter(e=>e.postingId===job.id).slice(-5)};}
/** @description The recruiters in the person's list, by name and their own e-mail address (also one kept as a mailto link); none when the list cannot be read. */
function keptRecruiters(db){
 try{const columns=new Set(db.prepare('PRAGMA main.table_info(recruiter_firms)').all().map(column=>column.name));
  if(!columns.has('contact_name'))return [];
  return db.prepare(`SELECT contact_name, contact_link${columns.has('contact_email')?', contact_email':''} FROM main.recruiter_firms LIMIT 2000`).all().map(row=>({name:String(row.contact_name||'').trim(),
   email:String(row.contact_email||(String(row.contact_link||'').match(/^mailto:([^?\s]+)/i)||[])[1]||'').trim().toLowerCase()})).filter(row=>row.name||row.email);}
 catch{return [];} // A list that cannot be read only leaves its messages unlinked; the check itself goes on.
}
function publicState(state,db){const skipped=Array.isArray(state.skippedMessages)?state.skippedMessages:[];return {mailbox:state.mailbox||null,expectedMailbox:state.expectedMailbox||null,lastCheckedAt:state.lastCheckedAt||null,
  lastSuccessAt:state.lastSuccessAt||null,error:state.error||null,status:state.status||'not-checked',
  pending:!!(state.window||state.pageToken||state.pendingIds?.length),events:state.events.slice(-50).reverse(),reviews:reviews(state,db),
  skippedCount:skipped.length,skippedMessages:skipped.slice(-20)};}

function liveJobs(db,since,threads){
  let jobs;
  try{
    jobs=db.prepare(`SELECT s.posting_id AS id,p.title,p.ats_job_id,p.location,substr(p.description,1,2000) AS description_head,c.name AS company,s.status,s.applied_at FROM user_signals s
      JOIN corpus.postings_corpus p ON p.id=s.posting_id JOIN corpus.companies c ON c.id=p.company_id
      WHERE s.status IN ('applied','interview','offer','rejected') AND s.applied_at IS NOT NULL
        AND julianday(s.applied_at)>=julianday(?) ORDER BY s.applied_at DESC LIMIT 200`).all(since);
  }catch{
    jobs=db.prepare(`SELECT s.posting_id AS id,p.title,c.name AS company,s.status,s.applied_at FROM user_signals s
      JOIN corpus.postings_corpus p ON p.id=s.posting_id JOIN corpus.companies c ON c.id=p.company_id
      WHERE s.status IN ('applied','interview','offer','rejected') AND s.applied_at IS NOT NULL
        AND julianday(s.applied_at)>=julianday(?) ORDER BY s.applied_at DESC LIMIT 200`).all(since);
  }
  const missing=new Set(Array.from(threads.values()).flatMap(ids=>Array.from(ids)));
  for(const row of jobs)missing.delete(row.id);
  for(const id of missing){const row=application(db,id);if(row)jobs.push(row);}
  return jobs;
}

async function runCheck(dir,db,fetcher,now,monotonic,deadline){
  const state=read(dir),checked=new Date(now).toISOString();
  const api=scan.reader(fetcher,monotonic,deadline);
  let connected=false,threads;
  try{
    repair(dir,db,state);reconcileConfirmations(null,db,state);reconcileRecruiterLeads(dir,db,state);queueReadAgain(state);queueInterviews(state);
    const expected=expectedMailbox(dir);state.expectedMailbox=expected;
    const profile=await api('profile');state.mailbox=String(profile.emailAddress||'').toLowerCase();
    if(!expected||state.mailbox!==expected)throw Error('The connected Gmail mailbox must match the submission email on your resume ('+(expected||'email missing')+').');
    connected=true;
    const since=state.startedAt||(state.startedAt=new Date(now-7*86400000).toISOString());
    threads=indexThreads(state,state.mailbox);
    const jobs=liveJobs(db,since,threads);
    await recheckInterviews(dir,db,state,api);
    if(jobs.length){
      const seen=new Set([...state.seen,...state.events.map(event=>event.messageId)]);
      await scan.scan(state,api,now,seen,message=>ingest(state,db,jobs,threads,message),()=>threads.size,id=>threads.has(id));
      await readAgain(state,jobs,api,RECHECK_PER_RUN);
    }else{
      delete state.window;delete state.pendingIds;delete state.pageToken;
    }
    // Replies to applications come first: recruiter messages are read only once this check has caught up with them.
    const skippedIds=new Set((state.skippedMessages||[]).map(entry=>entry&&entry.id).filter(Boolean));
    if(!state.window)await inbound.readSources({dir,fs,path,api,content,mailbox:state.mailbox,now,kept:keptRecruiters(db),skippedIds,isApplicationReply:message=>Boolean(match(message,jobs))});
    state.status='connected';state.error=null;
  }catch(error){
    const pause=error===scan.OUT_OF_TIME;
    state.status=pause&&connected?'connected':'unavailable';
    state.error=pause?(connected?null:'The mail check ran out of time before connecting. Try again.'):String(error.message||'Submission email check failed').slice(0,500);
  }
  state.lastCheckedAt=checked;
  if(threads)saveThreads(state,threads,state.mailbox);
  write(dir,state);
  // The application lifecycle keeps every filed email for good and closes a sure rejection (lib/career-application-lifecycle.js).
  try{require('./career-application-lifecycle').sync(dir,db,{now});}catch{/* the next check tries again */}
  return publicState(state,db);
}

function check(dir,db,fetcher=fetch,now=Date.now(),{clock=()=>performance.now(),deadline}={}){
  if(checks.has(dir))return checks.get(dir);
  const pending=runCheck(dir,db,fetcher,now,clock,deadline).finally(()=>checks.delete(dir));
  checks.set(dir,pending);
  return pending;
}
module.exports={read,write,match,decorate,publicState,check,timestamp,reading,repair,reconcileConfirmations,reconcileRecruiterLeads,resolve,setAside,
  content,ownText,icsTime,calendarPart,scheduling,INVITE_SUBJECT,normal,plain,stated,DECISION,invitation,titleVariants,companyTokens,liveJobs,
  application,bumpStatus,inThread,describeEvent,keepUnmatched};
