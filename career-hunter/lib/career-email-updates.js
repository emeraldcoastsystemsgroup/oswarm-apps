/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Read submission-mail updates through native caller-owned Gmail egress, conservatively match submitted jobs, and retain bounded private receipts without sending mail.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | An employer's automatic confirmation was recorded as a rejection and its job set to rejected (production, 2026-11-26: two applications, each confirmed within seconds; one confirmation says what to do "if you are not selected for this position"). The rejection words were tested before the acknowledgement words, anywhere in the text. Now (1) a message that confirms receipt is a rejection only when it states a decision; (2) rejection words count only in what a sentence states: a clause that holds "if", "unless", "until", "should we", "in the event", "in case", "whether" or "when the position", or that speaks of candidates in general, does not count, nor does the rest of its sentence; (3) a message dated earlier than five minutes after a job's applied_at, the slack the matcher already allows before it, is not a rejection of that application. The next check relabels a stored rejection whose subject is a confirmation inside that time, and puts its job back when nothing else says rejected.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | 1.76.16 (Roger's PointClickCare application, 2026-11-26): its confirmation's subject is "Thank you for your application to PointClickCare!", words the receipt pattern did not have (it knew "thank you for applying"), so it was stored as a rejection and the repair could not see it as a confirmation. "Thank you for your application" and its near forms confirm receipt.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | 1.77.5 (production, 2026-11-27: six applications, all six employers confirmed within two seconds, and two confirmations were linked to nothing, because every link needed the job title). A Workday-hosted confirmation ("Thank you for your job application with us!", "We just wanted to confirm that we have received it") read as nothing; a SmartRecruiters-hosted one read as an acknowledgement but named the employer and no job. (1) Those Workday words (RECEIPT) read as an acknowledgement and, unlike CONFIRMS, never set the rejection words aside, so no message that read as a rejection reads otherwise. (2) An acknowledgement that names an employer and no submitted job is linked to the person's one application at that employer dated from an hour before the message to five minutes after it; two or more wait for review. A rejection, an interview and an offer still need the title. (3) A state the earlier rules wrote reads again, once (readerRevision, beside version 1, which the earlier reader requires and the job board reads), the newest fifty messages they read and linked to nothing, in the room a check's own reading leaves of its two messages; it records only acknowledgements, so it changes no status, and passes over a message deleted since.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | 1.80.2 (production, 2026-11-28: an employer's Greenhouse receipt, "Thank you for applying to <employer> - <role>!", opening "your application has been received!" and then a "What to Expect" section about the hiring stages, moved its job from applied to interview). The interview words were tested before the receipt words, anywhere in the text, so a receipt that describes its interviews read as an invitation. Now a message whose subject or opening carries the receipt words (CONFIRMS or RECEIPT) is a receipt, and in a receipt an interview or an offer needs words that ask this person (INVITED, OFFERED: an invitation to interview, a request to choose a time or share availability, an offer made to them) in what a sentence states, a calendar invitation or a link to a scheduling page, or the subject's own words; what its body says about later stages does not count, so a receipt keeps its job applied. In any other message the interview and offer words count anywhere, as before, and so do those signals.
 */
'use strict';
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const boardState=require('./career-board-state');
const FILE='application-email-state.json';
/** The slack between a message's date and a job's applied_at, in milliseconds. A message up to five minutes before applied_at is still that application's mail; one earlier than five minutes after it cannot be its rejection. */
const SLACK=300000;
/** How long after applied_at an employer's confirmation that names no job is still that application's: an hour. Automatic confirmations come within seconds. */
const RECEIPT_HOUR=3600000;
/** The revision of the reading rules; a state an earlier one wrote reads again, once, up to READ_AGAIN of the messages it linked to nothing. */
const READER_REVISION=2,READ_AGAIN=50;
/** Offer and interview words, wherever they stand. They count in a subject, and in the body of a message that is not a receipt: a receipt's body uses them about the hiring stages. */
const OFFER=/(?:offer of employment|job offer|offer letter|pleased to offer)/;
const INTERVIEW=/(?:schedule.{0,30}interview|interview invitation|invite.{0,30}interview|interview availability|interview with|next step.{0,30}interview)/;
/** How much of a message's body, after the subject, is its opening, the part that says what the message is: about its first three sentences. */
const OPENING=400;
/** What an employer asks a person to, in a sentence about it. */
const MEETING='(?:interviews?|conversations?|calls?|chats?|meetings?|screens?|screenings?)';
/** "We would like to", "we are pleased to" and their near forms: an employer saying what it asks of this person now. */
const ASK='(?:(?:would|d) (?:like|love)|(?:am|m|are|re) (?:happy|glad|pleased|delighted|excited|thrilled)) to (?:\\w+ ){0,2}?';
/** An invitation to this person in what a sentence states: asked to an interview or a call, told they are invited or selected for one, asked to choose its time or to share their availability. A description of the hiring process ("a recruiter will reach out to schedule an interview", "next step: interview with the team") uses none of them. */
const INVITED=new RegExp([
  ASK+'(?:invite|schedule|set up|arrange|book|line up) (?:you )?(?:\\w+ ){0,3}?'+MEETING+'\\b',
  ASK+'(?:interview you|move you forward)\\b',
  '(?<!\\b(?:once|when|after|before|soon as) )you (?:are|re|have been|ve been) (?:\\w+ ){0,2}?(?:invited|selected|shortlisted) (?:to|for) (?:\\w+ ){0,3}?'+MEETING+'\\b',
  '(?:please|kindly) (?:(?:use|click|follow|visit|open|tap|go to|log in to|sign in to) (?:\\w+ ){0,5}?to )?(?:self )?(?:schedule|book|select|choose|pick|reserve) (?:\\w+ ){0,4}?(?:'+MEETING+'|times?|slots?)\\b(?! zones?\\b)',
  '(?:please|kindly) (?:share|send|provide|let us know|tell us|confirm|(?:reply|respond)(?: \\w+){0,3}? with) (?:\\w+ ){0,4}?(?:availability|available times|times? that work|dates? and times?)\\b',
  '(?:click|tap|use|follow|press) (?:on )?(?:here|below|(?:the|this) (?:\\w+ )?(?:link|button))(?: below| above| here)? (?:to )?(?:self )?(?:schedule|book|choose|pick|select|reserve) (?:\\w+ ){0,4}?(?:'+MEETING+'|times?|slots?|availability)\\b(?! zones?\\b)',
  '^(?:please )?(?:self )?(?:schedule|book|choose|pick|select|reserve) (?:a|an|your) (?:\\w+ ){0,2}?(?:time|slot)s?\\b(?! zones?\\b)',
].join('|'));
/** An offer of the job made to this person in what a sentence states. "We would like to offer you our thanks" and an interview offered are no offer. */
const OFFERED=new RegExp(ASK+'(?:offer you (?:the |this |a |an |our )?(?:\\w+ ){0,3}?(?:role|position|job|employment)|extend (?:to you |you )?(?:an? |the |this |our )?(?:\\w+ ){0,2}?offer)\\b(?! (?:to |for )?(?:an? |the )?(?:\\w+ )?interview)'
  +'|(?:your|the) (?:\\w+ )?offer letter (?:is )?(?:attached|enclosed)|attached (?:is|please find|you ll find|you will find) (?:your|the) (?:\\w+ )?offer\\b');
/** A link that picks a meeting time: a scheduling service, or a calendar's booking page, read as host and path. */
const SCHEDULER=/^(?:[a-z0-9-]+\.)*(?:calendly\.com|goodtime\.io|savvycal\.com|youcanbook\.me|zcal\.co|chilipiper\.com|doodle\.com|cal\.com|calendar\.app\.google|modernloop\.io)\/|^calendar\.google\.com\/calendar\/(?:u\/\d+\/)?appointments\b|^outlook\.office(?:365)?\.com\/(?:owa\/calendar\/[^/]+\/bookings|bookwithme|book)\//;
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
  state.events=state.events.slice(-300);state.seen=state.seen.slice(-2000);
  try{fs.writeFileSync(temp,JSON.stringify(state)+'\n',{mode:0o600,flag:'wx'});fs.renameSync(temp,file);}
  finally{try{fs.unlinkSync(temp);}catch(e){if(e.code!=='ENOENT')throw e;}}
}
function normal(value){return String(value||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();}
function timestamp(value){return Date.parse(/(?:Z|[+-]\d\d:\d\d)$/.test(value||'')?value:String(value||'').replace(' ','T')+'Z');}
/** @description A message part's text. In HTML the line breaks of the source mean nothing, a tag that ends a block ends the sentence, and a tag inside a sentence is a space, so emphasis does not cut a condition off its words. @param {object} part A payload part. @returns {string} The text of the part and of up to twelve parts inside it. */
function content(part){
  let text='';
  if(part?.body?.data){
    text=Buffer.from(part.body.data,'base64url').toString('utf8').slice(0,24000);
    if(/html/i.test(part.mimeType||'')||/<(?:html|body|div|p|br|table|td)\b/i.test(text))
      text=text.replace(/\s+/g,' ').replace(/<\/?(?:p|div|br|li|ul|ol|tr|td|th|table|h[1-6]|blockquote|hr)\b[^>]*>/gi,'\n\n');
    text=text.replace(/<[^>]*>/g,' ');
  }
  return text+'\n\n'+(part?.parts||[]).slice(0,12).map(content).join('\n\n');
}
/** @description Whether a link opens a page that picks a meeting time. @param {string} link A link as written in a message. @returns {boolean} */
function scheduling(link){
  if(!URL.canParse(link))return false;
  const url=new URL(link);
  return SCHEDULER.test(url.hostname.replace(/^www\./,'')+url.pathname);
}
/** @description Whether a message asks for a meeting by its form: a calendar invitation (a text/calendar or .ics part) or a link to a page that picks a time, in the part or in up to twelve parts inside it. @param {object} part A payload part. @returns {boolean} */
function invitation(part){
  if(/^(?:text\/calendar|application\/ics)\b/i.test(part?.mimeType||'')||/\.ics$/i.test(part?.filename||''))return true;
  const data=part?.body?.data?Buffer.from(part.body.data,'base64url').toString('utf8').slice(0,24000):'';
  return (data.match(/https?:\/\/[^\s"'<>()]+/gi)||[]).some(scheduling)||(part?.parts||[]).slice(0,12).some(invitation);
}
/** @description Mail text without its character references: one that stands for an apostrophe becomes one, any other a space, so the semicolon that ends a reference is never read as the end of a sentence. @param {string} text @returns {string} */
function plain(text){return String(text||'').replace(/&(?:#0*39|#x0*27|#8217|#8216|apos|rsquo|lsquo);/gi,"'").replace(/&#?[a-z0-9]{2,8};/gi,' ');}
/** @description The part of one sentence that states something: its clauses up to the first one that holds a condition. "If you are not selected, keep an eye on our careers page" states nothing; "we will not be moving forward, but if another role fits, apply" states its first clause. @param {string} sentence One sentence as written. @returns {string} The stated part, normalised. */
function statement(sentence){
  const clauses=sentence.split(CLAUSE_END).map(normal),condition=clauses.findIndex(clause=>CONDITION.test(clause));
  return (condition<0?clauses:clauses.slice(0,condition)).filter(Boolean).join(' ');
}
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
  const confirms=CONFIRMS.test(text),asked=invited||INTERVIEW.test(loose)||stated.some(said=>INVITED.test(said));
  const otherwise=asked?'interview':(confirms||RECEIPT.test(text))?'acknowledged':null;
  const rejected=stated.some(said=>DECISION.test(said)||(!confirms&&REJECTION_WORDS.test(said)));
  return {kind:rejected?'rejected':otherwise,otherwise,text};
}
/**
 * @description Matches one mailbox message to the submitted jobs it names (employer and title, dated no earlier than five minutes before applied_at) and reads its kind. A rejection is matched only to applications at least five minutes old when it was sent; when every named application is younger, the message is read without its rejection. An acknowledgement that names no submitted job but names an employer is matched to the applications at that employer whose applied_at is from an hour before the message to five minutes after it, since an employer's automatic confirmation often names the employer and not the job; one is linked, two or more wait for review. A rejection, an interview and an offer need the title.
 * @param {object} message A mail API message with its payload.
 * @param {Array<{id:number,title:string,company:string,applied_at:string}>} jobs The person's submitted jobs.
 * @returns {object|null} The event to store, or null when the message is no update for any of them.
 */
function match(message,jobs){
  const headers=message.payload?.headers||[];
  const header=name=>String(headers.find(h=>h.name.toLowerCase()===name)?.value||'');
  const subject=header('subject').slice(0,500),said=reading(subject,(message.snippet||'')+'\n\n'+content(message.payload),invitation(message.payload)),text=' '+said.text+' ';
  const at=Number(message.internalDate),date=Number.isFinite(at)?new Date(at).toISOString():null;
  let kind=said.kind;
  if(!kind||!date)return null;
  const named=job=>{const company=normal(job.company).replace(/ (?:inc|llc|ltd|corporation|corp)$/,'');return company.length>=3&&text.includes(' '+company+' ');};
  const dated=jobs.filter(job=>Number.isFinite(timestamp(job.applied_at))&&at>=timestamp(job.applied_at)-SLACK);
  let candidates=dated.filter(job=>{const title=normal(job.title);return named(job)&&title.length>=6&&text.includes(' '+title+' ');});
  if(kind==='rejected'){
    const old=candidates.filter(job=>at>=timestamp(job.applied_at)+SLACK);
    if(old.length)candidates=old;else kind=said.otherwise;
  }
  if(!candidates.length&&said.kind==='acknowledged')candidates=dated.filter(job=>at<=timestamp(job.applied_at)+RECEIPT_HOUR&&named(job));
  if(!kind||!candidates.length)return null;
  return {messageId:String(message.id),threadId:String(message.threadId||''),subject,date,kind,
    postingId:candidates.length===1?Number(candidates[0].id):null,
    candidateIds:candidates.map(j=>Number(j.id)),needsReview:candidates.length!==1};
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
  if(!wrong.length)return 0;
  const jobs=boardState.readBoardState(dir).jobs;
  for(const id of new Set(wrong.filter(event=>event.postingId&&!event.needsReview).map(event=>event.postingId))){
    const others=state.events.filter(event=>event.postingId===id&&!event.needsReview&&!wrong.includes(event)).map(event=>event.kind);
    const recorded=jobs[id]?.manualTracking?.status;
    if(row(id)?.status!=='rejected'||recorded==='rejected'||others.includes('rejected'))continue;
    db.prepare("UPDATE user_signals SET status=? WHERE posting_id=? AND status='rejected'").run(recorded==='interview'||others.includes('interview')?'interview':'applied',id);
  }
  for(const event of wrong)event.kind='acknowledged';
  return wrong.length;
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
    const message=await api('messages/'+encodeURIComponent(queue[0])+'?format=full',true),event=message&&match(message,jobs);
    if(event?.kind==='acknowledged'&&!state.events.some(e=>e.messageId===event.messageId)){
      event.mailbox=state.mailbox;state.events.splice(state.events.findLastIndex(e=>e.date<=event.date)+1,0,event);
    }
    queue.shift();
  }
  if(queue.length)state.readAgain=queue;else delete state.readAgain;
}
function expectedMailbox(dir){
  const file=path.join(dir,'career_db.json'),s=fs.lstatSync(file);
  if(!s.isFile()||s.isSymbolicLink()||s.size>20*1024*1024)throw Error('Resume profile unavailable');
  const profile=JSON.parse(fs.readFileSync(file,'utf8'));
  return String(profile.profile?.email||profile.email||'').trim().toLowerCase();
}
function decorate(state,job){return {...job,emailUpdates:state.events.filter(e=>e.postingId===job.id).slice(-5)};}
function publicState(state){return {mailbox:state.mailbox||null,expectedMailbox:state.expectedMailbox||null,lastCheckedAt:state.lastCheckedAt||null,
  lastSuccessAt:state.lastSuccessAt||null,error:state.error||null,status:state.status||'not-checked',
  pending:!!(state.pageToken||state.pendingIds?.length),events:state.events.slice(-50).reverse()};}
async function check(dir,db,fetcher=fetch,now=Date.now()){
  const state=read(dir),checked=new Date(now).toISOString();
  const api=async(url,gone)=>{
    const response=await fetcher('https://gmail.googleapis.com/gmail/v1/users/me/'+url,{method:'GET',signal:AbortSignal.timeout(5500)});
    if(gone&&response.status===404)return null;
    if(!response.ok)throw Error([401,403].includes(response.status)?'Connect the submission Gmail account with mail read access in Connections.':'Submission mailbox unavailable (HTTP '+response.status+').');
    return response.json();
  };
  try{
    repair(dir,db,state);queueReadAgain(state);
    const expected=expectedMailbox(dir);state.expectedMailbox=expected;
    const profile=await api('profile');state.mailbox=String(profile.emailAddress||'').toLowerCase();
    if(!expected||state.mailbox!==expected)throw Error('The connected Gmail mailbox must match the submission email on your resume ('+(expected||'email missing')+').');
    const since=state.startedAt||(state.startedAt=new Date(now-7*86400000).toISOString());
    const jobs=db.prepare(`SELECT s.posting_id AS id,p.title,c.name AS company,s.status,s.applied_at FROM user_signals s
      JOIN corpus.postings_corpus p ON p.id=s.posting_id JOIN corpus.companies c ON c.id=p.company_id
      WHERE s.status IN ('applied','interview','offer','rejected') AND s.applied_at IS NOT NULL
        AND julianday(s.applied_at)>=julianday(?) ORDER BY s.applied_at DESC LIMIT 200`).all(since);
    if(!state.window){state.window={after:Math.floor((state.lastSuccessAt?Date.parse(state.lastSuccessAt)-86400000:now-7*86400000)/1000),before:Math.floor(now/1000)+1};}
    let room=2;
    if(jobs.length){
      if(!state.pendingIds?.length){
        const q='after:'+state.window.after+' before:'+state.window.before+' {application interview "job offer" "offer letter"}';
        const page=await api('messages?maxResults=10&q='+encodeURIComponent(q)+(state.pageToken?'&pageToken='+encodeURIComponent(state.pageToken):''));
        state.pendingIds=(page.messages||[]).map(m=>m.id);state.pageToken=page.nextPageToken||null;
      }
      // Only two messages per bounded native frame. Keep the remaining page durable before advancing.
      for(const id of state.pendingIds.slice(0,2)){
        if(!state.seen.includes(id)){
          const message=await api('messages/'+encodeURIComponent(id)+'?format=full');room--;
          const event=match(message,jobs);
          if(event){
            if(event.postingId&&!event.needsReview){
              const status=event.kind==='acknowledged'?'applied':event.kind;
              const rank={applied:0,interview:1,rejected:2,offer:3};
              const old=jobs.find(j=>j.id===event.postingId);
              const prior=state.events.filter(e=>e.postingId===event.postingId&&!e.needsReview).at(-1);
              if(rank[status]>rank[old.status]&&(!prior||event.date>=prior.date)){
                db.prepare('UPDATE user_signals SET status=? WHERE posting_id=? AND status=?').run(status,event.postingId,old.status);old.status=status;
              }
            }
            event.mailbox=state.mailbox;state.events.push(event);
          }
          state.seen.push(id);
        }
        state.pendingIds.shift();
      }
    }else{state.pendingIds=[];state.pageToken=null;}
    if(!state.pendingIds?.length&&!state.pageToken){state.lastSuccessAt=new Date(state.window.before*1000).toISOString();delete state.window;}
    // Reading again comes after the window is settled, so a failure there never holds the window open.
    if(jobs.length)await readAgain(state,jobs,api,room);
    state.lastCheckedAt=checked;state.status='connected';state.error=null;
  }catch(error){
    state.lastCheckedAt=checked;state.status='unavailable';state.error=String(error.message||'Submission email check failed').slice(0,500);
  }
  write(dir,state);return publicState(state);
}
module.exports={read,write,match,decorate,publicState,check,timestamp,reading,repair};
