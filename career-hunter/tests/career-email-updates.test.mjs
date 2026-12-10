/** CHANGE LOG
 * 5 | maintainer@emeraldcoastsystemsgroup.com | 1.80.27: the scripted mailbox answers the check's recruiter-message searches (LinkedIn senders, role words) with no messages, so these cases still count the application pass's own reads exactly.
 * 1 | maintainer@emeraldcoastsystemsgroup.com | An employer's automatic confirmation was recorded as a rejection and its job set to rejected (production, 2026-11-26: "Thank you for applying to <employer>!" three seconds after the application, and "Hello from <employer>! We have your application." five seconds before Career's own record of it). The reader now takes a confirmation as an acknowledgement, a rejection only from a statement, and nothing dated within five minutes of applied_at as a rejection of that application; the next read relabels a stored wrong event and puts its job back. Real SQLite with the engine's schema, the real state files, a scripted mailbox; the employers and the person are made up.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | 1.77.5 (production, 2026-11-27: six applications, all six employers confirmed within two seconds, two confirmations linked to nothing): a Workday-hosted confirmation whose words did not read as one, and a SmartRecruiters-hosted one that named the employer and no job. Both shapes link to the one application at that employer from that hour; two applications there leave the confirmation for review; a confirmation three hours later, and a rejection, interview or offer that names only the employer, link to nothing; the receipt words never turn a rejection into an acknowledgement; and the first check after the change reads again, once, the newest fifty messages it had linked to nothing, in the room its own reading leaves. The mailbox answers 404 for a message it does not hold, as Gmail does for a deleted one, and a fixture message may carry a From header (the reader does not read it).
 * 3 | maintainer@emeraldcoastsystemsgroup.com | 1.80.2 (production, 2026-11-28: an employer's Greenhouse-hosted receipt, "your application has been received!" followed by a "What to Expect" section about the hiring stages, moved its job from applied to interview). Made-up person, employer and role, with the receipt's subject and opening in the words it had and its stages written for this test; receipts in the wording patterns of Lever, Ashby, Workday and SmartRecruiters with stages of their own; real invitations (an invitation to interview, a request to choose a time or share availability, a scheduling link, a calendar invitation with its .ics part, a next step named outside a receipt); a receipt read through the real check and then an invitation two days later. A fixture message may carry other parts whole.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | Use generated Gmail-shaped receipts for bounded scanning, thread ancestry, original-owner choices, and the correction of stored interview labels.
 * 6 | maintainer@emeraldcoastsystemsgroup.com | 1.80.37 (production, 2026-12-01 to 2026-12-04: every 15-minute check ended "Unexpected end of JSON input" and asked the same window again; the kernel's log shows the profile answered 200 and the message list 204 with no body). A stand-in Gmail answers through Responses built the way the kernel's egress fetch builds them, keeps only the fields a `fields` mask names, and answers 204 with no body when the mask leaves nothing. Proved: a window whose list is that answer completes, with the status connected and lastSuccessAt at its end; and from the state production is in (a kept window minutes after a lastSuccessAt three days old) the checks that follow file each of six made-up replies once, read no message twice, join their windows without a gap, and stay within the time budget; the test counts the checks the backlog needs. Only a message list with no body is an empty list: a message whose first full read answers with no body is not read, the check fails with words that say the mailbox could not be read and keeps it queued, and the next check files it once and moves its job; a profile with no body fails the same way and never says the mailbox is the wrong one. `empty` names the profile or messages whose first answer has no body.
 * 7 | maintainer@emeraldcoastsystemsgroup.com | 1.82.0: auto-pair employer-only submission confirmations 1-to-1 across unacknowledged applications without holding confirmations for manual review, disambiguate specific role titles over generic substring titles, match stripped `(Remote)` / `- E3` qualifiers and `@lmco.com` / `LMCO` employer aliases, and heal stored `needsReview` confirmations via `reconcileConfirmations`.
 * 8 | maintainer@emeraldcoastsystemsgroup.com | 1.82.0: match next-round/stage invitations, Teams/Zoom/.ics meeting invitations with DTSTART timestamps, location/program-code disambiguation for employer meeting emails, and automatic promotion of matching recruiter-leads.json entries.
 * 9 | maintainer@emeraldcoastsystemsgroup.com | 1.82.5: verify `lib/career-status-batch.js` records `patch.manualTracking` on `interview` / `offer` / `rejected` status mutations alongside `routes/career-board-routes.js`.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
const require=createRequire(import.meta.url),mail=require('../lib/career-email-updates'),board=require('../lib/career-board-state');
const engine=readFileSync(new URL('../engine/jobhunter/db.py',import.meta.url),'utf8');
const MINUTE=60000,HOUR=3600000,DAY=86400000;
/** The two applications of 2026-11-26, with made-up employers: the first confirmation came three seconds after, the second five seconds before. */
const LANTERN={id:11,company:'Lanternworks',title:'Platform Engineer',status:'applied',applied_at:'2026-11-26T06:10:00.000Z'};
const QUILL={id:12,company:'Quillstone Inc',title:'Staff Software Engineer',status:'applied',applied_at:'2026-11-26 11:02:33'};
const applied=job=>mail.timestamp(job.applied_at);
const b64=text=>Buffer.from(text,'utf8').toString('base64url');
/** One mailbox message as the mail API returns it: a subject, a snippet, plain or HTML parts, and any other parts given whole (a calendar invitation, an attachment). */
function message(id,subject,at,{text='',html='',snippet='',from='',parts:more=[],threadId='t-'+id}={}){
  const parts=[text&&{mimeType:'text/plain',body:{data:b64(text)}},html&&{mimeType:'text/html',body:{data:b64(html)}},...more].filter(Boolean);
  const headers=[{name:'Subject',value:subject},...(from?[{name:'From',value:from}]:[])];
  return {id,threadId,internalDate:String(at),snippet,payload:{mimeType:'multipart/alternative',headers,parts}};
}
/** The same sentence as a mail program writes it in HTML: source lines broken inside it, two words emphasised, a link. */
const CONDITION_IN_HTML='<div>\n<p>Hi there,</p>\n\n<p>We have received your application for the <b>Platform Engineer</b> role at Lanternworks. If you are\n\n  <strong>not selected</strong>\n\n  for this position, continue to keep an eye on our <a href="https://careers.example.test">careers page</a>.</p>\n</div>';
/** The first confirmation: its subject, and the sentence that read as a rejection. The HTML part emphasises two of its words and the snippet carries an apostrophe as the mailbox writes it. */
const lanternConfirmation=at=>message('lantern-confirmation','Thank you for applying to Lanternworks!',at,{
  snippet:'Hi there, We&#39;ve received your application for the Platform Engineer role at Lanternworks. If you&#39;re not selected for this position, continue to keep',
  text:'Hi there,\n\nWe have received your application for the Platform Engineer role at Lanternworks and our team is\nreviewing it. If you are not selected for this position, continue to keep an eye on our careers page.\n\nThe Lanternworks recruiting team',
  html:CONDITION_IN_HTML});
/** The second confirmation: its subject. The body is written for this test with the wording such notices use for people who are not chosen. */
const quillConfirmation=at=>message('quill-confirmation','Hello from Quillstone! We have your application.',at,{
  text:'We have your application for the Staff Software Engineer role at Quillstone Inc. We read every application, and because of the number we receive we will not be able to answer each one. Your application is considered alongside other candidates. Candidates who are not selected will hear from us by email. Should we decide not to move forward, you can apply again in six months.'});
const rejectionAfterThanks=at=>message('lantern-rejection','Thank you for applying to Lanternworks',at,{
  text:'Thank you for applying to Lanternworks and for the time you put into the Platform Engineer application.\n\nAfter careful consideration, we have decided not to move forward with your application at this time, but if another role fits we would be glad to hear from you.'});
/** A message about the first application whose whole text is the given sentences. */
const about=(text,at=applied(LANTERN)+3*DAY,subject='Lanternworks: Platform Engineer')=>message('m',subject,at,{text});
/** Two of the six applications of 2026-11-27, made up: each employer's automatic confirmation came within two seconds and named the employer and no job. */
const HARBOR={id:21,company:'Harborline Inc',title:'Senior Data Engineer',status:'applied',applied_at:'2026-11-27T14:05:10.000Z'};
const BRIGHT={id:22,company:'Brightwater Analytics',title:'Solutions Architect',status:'applied',applied_at:'2026-11-27 14:31:47'};
/** The Workday-hosted confirmation's paragraphs, as it was written. */
const HARBOR_TEXT=['Dear Avery,','Thank you for taking the time to submit an application! We just wanted to confirm that we have received it along with your resume and any supporting materials you\u2019ve shared.',
  'We will be reviewing your submission as the next step in the process and get back to you if we are able to move forward.',
  'Thanks again for taking the time to consider us in your job search. We really appreciate it!','Regards,\nHarborline Talent Acquisition'];
/** It came from the employer's Workday address, in plain text and in the HTML a Workday message carries. */
const harborConfirmation=(at,id='harbor-confirmation')=>message(id,'Thank you for your job application with us!',at,{from:'harborline@myworkday.com',text:HARBOR_TEXT.join('\n\n'),
  html:'<html><body>'+HARBOR_TEXT.map(paragraph=>'<p>'+paragraph.replace('\u2019','&#39;').replace('\n','<br>')+'</p>').join('\n')+'</body></html>'});
/** The SmartRecruiters-hosted confirmation: the employer's name several times, no job. */
const brightConfirmation=(at,id='bright-confirmation')=>message(id,'Thank you for applying to Brightwater Analytics',at,{from:'Brightwater Analytics <notification@brightwater.example>',
  text:'Hi Avery,\n\nThank you for your interest in Brightwater Analytics. We have received your application and will evaluate your resume against the requirements of the role. If your experience is a good match, a member of the Brightwater Analytics recruiting team will contact you.\n\nWe appreciate your interest in Brightwater Analytics.\n\nBrightwater Analytics Talent Acquisition'});

test('an employer confirmation that says what happens to people who are not selected is an acknowledgement',()=>{
  // As they arrived: seconds from the application. And two days later, where only the words decide.
  for(const at of [applied(LANTERN)+3000,applied(LANTERN)+2*DAY]){
    const event=mail.match(lanternConfirmation(at),[LANTERN,QUILL]);
    assert.equal(event.kind,'acknowledged');assert.equal(event.postingId,11);assert.equal(event.needsReview,false);
    assert.equal(event.subject,'Thank you for applying to Lanternworks!');
  }
  for(const at of [applied(QUILL)-5000,applied(QUILL)+2*DAY]){
    const event=mail.match(quillConfirmation(at),[LANTERN,QUILL]);
    assert.equal(event.kind,'acknowledged');assert.equal(event.postingId,12);
  }
  for(const words of ['We have your application.','We’ve received your application.','Your application has been received.','Application submitted!','Thank you for applying.','Thanks for applying!',
    'Thank you for your application to Lanternworks!','Thanks for your application.','Thank you for submitting your application.'])
    assert.equal(mail.match(about(words+' If you are not selected for this position, continue to keep an eye on our careers page.'),[LANTERN]).kind,'acknowledged',words);
});

test('a subject that thanks him for his application is a confirmation the repair can see',()=>{
  assert.equal(mail.reading('Thank you for your application to Lanternworks!','').kind,'acknowledged');
  assert.equal(mail.reading('Thank you for your application to Lanternworks!','Unfortunately we have decided not to move forward with your application.').kind,'rejected','a decision still rejects');
});

test('a rejection is a statement, also when the message opens with thanks',()=>{
  assert.equal(mail.match(rejectionAfterThanks(applied(LANTERN)+3*DAY),[LANTERN]).kind,'rejected');
  for(const text of ['Thank you for applying. We have decided not to move forward with your application.',
    'Thank you for applying. We will not be proceeding.',
    'Thanks for applying! Unfortunately, we have chosen to go ahead with other candidates whose experience is closer to the role.',
    'We have received your application and reviewed it. We regret to inform you that we cannot offer you this role.',
    'Thank you for applying. We won’t be moving forward with your candidacy.',
    'Thank you for applying. You have not been selected for this role.',
    'Thank you for applying. The position has been filled.',
    'Thank you for applying. Your application was unsuccessful on this occasion.',
    'We are not moving forward with your application.','We will not be extending an invitation this time.'])
    assert.equal(mail.match(about(text),[LANTERN]).kind,'rejected',text);
});

test('rejection words inside a condition or about people in general do not count',()=>{
  for(const text of ['If you are not selected for this position, continue to keep an eye on our careers page.',
    'Should we decide not to move forward, we will let you know by email.',
    'In the event that you are not selected, we will keep your details for six months.',
    'Whether or not you are selected, you will hear from us.',
    'Candidates who are not selected will not be contacted.',
    'Unsuccessful applicants will not receive individual feedback.',
    'We keep reading applications until the position has been filled.',
    'You will hear from us when the position has been filled.',
    'Please take it that you were unsuccessful if you have not heard from us in 14 days.',
    'If you have not heard from us in 14 days, please take it that you have not been selected.']){
    assert.equal(mail.match(about(text),[LANTERN]),null,text);
    assert.equal(mail.match(about('Thank you for applying. '+text),[LANTERN]).kind,'acknowledged',text);
  }
  // The condition holds across the source lines and the emphasis of an HTML part, and across a character reference, whose semicolon ends no sentence.
  assert.equal(mail.match(message('m','Lanternworks: Platform Engineer',applied(LANTERN)+3*DAY,{html:CONDITION_IN_HTML.replace('We have received your application for','About')}),[LANTERN]),null);
  assert.equal(mail.match(message('m','Lanternworks: Platform Engineer',applied(LANTERN)+3*DAY,{snippet:'If your application to the Research &amp; Design group isn&#39;t the one, or is not selected, we keep it on file.'}),[LANTERN]),null);
  // A confirmation is not a rejection for words it uses outside any decision.
  assert.equal(mail.match(about('We have your application. It is reviewed alongside other candidates, and we will not be able to answer everyone.'),[LANTERN]).kind,'acknowledged');
  // A sentence after the condition is still read, and so is a clause before it.
  assert.equal(mail.match(about('If you have questions, reply to this message. Unfortunately, we will not be moving forward with your application.'),[LANTERN]).kind,'rejected');
  assert.equal(mail.match(about('Thank you for applying. We will not be moving forward with your application, and we hope you apply again if another role fits.'),[LANTERN]).kind,'rejected');
  assert.equal(mail.match(about('Thank you for applying. We have decided not to proceed but if a role opens we will write.'),[LANTERN]).kind,'rejected');
});

test('a message dated before five minutes after applied_at is not a rejection of that application',()=>{
  // The same real rejection: an acknowledgement for its thanks while it is that early, a rejection from five minutes on.
  for(const [offset,kind] of [[-5000,'acknowledged'],[3000,'acknowledged'],[5*MINUTE-1,'acknowledged'],[5*MINUTE,'rejected'],[3*DAY,'rejected']])
    assert.equal(mail.match(rejectionAfterThanks(applied(LANTERN)+offset),[LANTERN]).kind,kind,String(offset));
  // With no confirmation in it, that early it is no update at all.
  assert.equal(mail.match(about('We will not be proceeding.',applied(LANTERN)+2*MINUTE),[LANTERN]),null);
  assert.equal(mail.match(about('We will not be proceeding.',applied(LANTERN)+6*MINUTE),[LANTERN]).kind,'rejected');
  // Applied to the same job twice: a rejection seconds after the second application is the first one's.
  const first={...LANTERN,id:9,applied_at:'2026-11-01T00:00:00Z'},event=mail.match(rejectionAfterThanks(applied(LANTERN)+3000),[LANTERN,first]);
  assert.equal(event.kind,'rejected');assert.equal(event.postingId,9);assert.deepEqual(event.candidateIds,[9]);
  // Before the application by more than the same five minutes: not this application's mail, as before.
  assert.equal(mail.match(lanternConfirmation(applied(LANTERN)-5*MINUTE-1),[LANTERN]),null);
});

test('a Workday-hosted confirmation that names the employer and no job is linked to the one application there from that hour',()=>{
  const jobs=[LANTERN,QUILL,HARBOR,BRIGHT];
  // As it arrived: two seconds after the application.
  const harbor=mail.match(harborConfirmation(applied(HARBOR)+2000),jobs);
  assert.equal(harbor?.kind,'acknowledged');assert.equal(harbor.postingId,21);assert.equal(harbor.needsReview,false);assert.deepEqual(harbor.candidateIds,[21]);
  assert.equal(harbor.subject,'Thank you for your job application with us!');
  // Its words confirm receipt in the subject alone, the reading the repair makes, and in the body alone.
  assert.equal(mail.reading('Thank you for your job application with us!','').kind,'acknowledged');
  assert.equal(mail.reading('',HARBOR_TEXT.join('\n\n')).kind,'acknowledged');
  // From five minutes before applied_at to an hour after it, and no further: three hours later it is linked to nothing.
  for(const [offset,linked] of [[-5*MINUTE,true],[-5*MINUTE-1,false],[60*MINUTE,true],[60*MINUTE+1,false],[3*60*MINUTE,false]])
    assert.equal(mail.match(harborConfirmation(applied(HARBOR)+offset),jobs)?.postingId??null,linked?21:null,String(offset));
  // An earlier application at the same employer, outside that hour, is not a candidate.
  const earlier={...HARBOR,id:23,title:'Data Engineer II',applied_at:'2026-11-20T09:00:00.000Z'};
  assert.deepEqual(mail.match(harborConfirmation(applied(HARBOR)+2000),[earlier,HARBOR]).candidateIds,[21]);
  // A message that names the job is that job's, as before, whenever it came; the Workday words now say what it is.
  const named=mail.match(message('m','Thank you for your job application with us!',applied(HARBOR)+2*DAY,{text:'Harborline Inc: Senior Data Engineer. Regards, Harborline Talent Acquisition'}),[earlier,HARBOR]);
  assert.equal(named.kind,'acknowledged');assert.equal(named.postingId,21);
});

test('a SmartRecruiters-hosted confirmation that names the employer and no job is linked to the one application there from that hour',()=>{
  const jobs=[LANTERN,QUILL,HARBOR,BRIGHT];
  // As it arrived: within a second of the application, on either side of Career's record of it.
  for(const offset of [-900,900]){
    const bright=mail.match(brightConfirmation(applied(BRIGHT)+offset),jobs);
    assert.equal(bright?.kind,'acknowledged',String(offset));assert.equal(bright.postingId,22);assert.equal(bright.needsReview,false);assert.deepEqual(bright.candidateIds,[22]);
  }
  for(const [offset,linked] of [[-5*MINUTE,true],[-5*MINUTE-1,false],[60*MINUTE,true],[60*MINUTE+1,false],[3*60*MINUTE,false]])
    assert.equal(mail.match(brightConfirmation(applied(BRIGHT)+offset),jobs)?.postingId??null,linked?22:null,String(offset));
});

test('two applications at that employer in that hour auto-pair each confirmation without manual review',()=>{
  const second={...HARBOR,id:24,title:'Analytics Engineer',applied_at:new Date(applied(HARBOR)+10*MINUTE).toISOString()};
  const jobs=[LANTERN,HARBOR,second,BRIGHT];
  const first=mail.match(harborConfirmation(applied(HARBOR)+2000,'harbor-1'),jobs);
  assert.equal(first.kind,'acknowledged');assert.equal(first.postingId,21);assert.equal(first.needsReview,false);
  const next=mail.match(harborConfirmation(applied(second)+2000,'harbor-2'),jobs,false,new Set([21]));
  assert.equal(next.kind,'acknowledged');assert.equal(next.postingId,24);assert.equal(next.needsReview,false);
  // Even if the first application's receipt arrived slightly after the second was submitted, ackedIds pairs the unacknowledged one.
  const delayed=mail.match(harborConfirmation(applied(second)+5000,'harbor-delayed'),jobs,false,new Set([24]));
  assert.equal(delayed.postingId,21);assert.equal(delayed.needsReview,false);
  // An hour and a minute after the first, only the second is in its hour.
  assert.equal(mail.match(harborConfirmation(applied(HARBOR)+61*MINUTE),[HARBOR,second]).postingId,24);
});

test('specific role titles beat generic substring titles, workplace/level qualifiers strip cleanly, and LMCO matches Lockheed Martin',()=>{
  const lmBase={company:'Lockheed Martin',status:'applied'};
  const lmGeneric={...lmBase,id:101,title:'Software Engineer',applied_at:'2026-11-26T18:23:58.000Z'};
  const lmStaff={...lmBase,id:102,title:'Staff Software Engineer',applied_at:'2026-11-27T23:57:55.000Z'};
  const lmSenior={...lmBase,id:103,title:'Software Engineer Senior - E3',applied_at:'2026-11-28T10:33:05.000Z'};
  const lmJobs=[lmGeneric,lmStaff,lmSenior];
  const staffMail=message('lm-staff','Thank you for applying to Lockheed Martin',Date.parse('2026-11-27T23:57:58Z'),{text:'We received your application for Staff Software Engineer at Lockheed Martin.'});
  const staffMatch=mail.match(staffMail,lmJobs);
  assert.equal(staffMatch?.postingId,102);assert.equal(staffMatch?.needsReview,false);
  const lmcoInvite=message('lm-inv','Interview request: Senior Software Engineer',Date.parse('2026-12-05T15:00:00Z'),{from:'Recruiting <talent@lmco.com>',text:'Hi Roger, we would like to schedule an interview with you for the Senior Software Engineer role at LMCO.'});
  const invMatch=mail.match(lmcoInvite,lmJobs);
  assert.equal(invMatch?.kind,'interview');assert.equal(invMatch?.postingId,103);assert.equal(invMatch?.needsReview,false);
  const remoteJob={id:201,company:'Home Depot',title:'Sr. Software Engineer - Agentic AI & MongoDB (Remote)',status:'applied',applied_at:'2026-12-08T01:29:29.000Z'};
  const remoteOther={id:202,company:'Home Depot',title:'Software Engineer II - Backend (Remote)',status:'applied',applied_at:'2026-12-08T01:55:30.000Z'};
  const hdInvite=message('hd-inv','Home Depot Interview Invitation',Date.parse('2026-12-09T14:00:00Z'),{text:'We would like to invite you to interview for Senior Software Engineer - Agentic AI & MongoDB at The Home Depot.'});
  const hdMatch=mail.match(hdInvite,[remoteJob,remoteOther]);
  assert.equal(hdMatch?.kind,'interview');assert.equal(hdMatch?.postingId,201);assert.equal(hdMatch?.needsReview,false);

  // SuccessFactors / Lockheed Martin next-round invitation matches Software Engineer Senior - E3 as interview.
  const sfNextRound=message('lm-sf-1','Lockheed Martin - Req ID: 1234 - Multi-Stage Application Reasonable Accommodations Request',Date.parse('2026-12-07T16:34:36Z'),{
    from:'LM Talent Acquisition Team <system@successfactors.com>',
    text:'Dear Roger, Thank you for your interest in Software Engineer Senior - E3 (1234). We have reviewed your qualifications and would like to invite you to complete the next round of application questions.'});
  const sfMatch=mail.match(sfNextRound,lmJobs);
  assert.equal(sfMatch?.kind,'interview');assert.equal(sfMatch?.postingId,103);assert.equal(sfMatch?.needsReview,false);

  // Teams / .ics meeting invite from @lmco.com mentioning Hurlburt Field / C-130J disambiguates to posting 103 and extracts DTSTART.
  const lmWithCtx=lmJobs.map(j=>j.id===103?{...j,location:'Hurlburt Field, FL',description_head:'C-130J and CV-22 Aircrew Training Devices (ATDs) real-time flight simulator software'}:{...j,location:'Virtual Three, CO',description_head:'EADGE-T Tech Refresh'});
  const icsBody='BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART:20261210T153000Z\r\nSUMMARY:Lockheed Martin Teams Meeting - Hurlburt Field C-130J Simulator Team\r\nEND:VEVENT\r\nEND:VCALENDAR';
  const teamsInvite=message('lm-teams-1','Lockheed Martin Teams Meeting - Hurlburt Field C-130J Simulator Team',Date.parse('2026-12-07T19:00:00Z'),{
    from:'Hiring Manager <manager@lmco.com>',
    text:'We would like to meet with you regarding our Hurlburt Field C-130J Aircrew Training Devices opening. Join Microsoft Teams Meeting: https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc123/0',
    parts:[{mimeType:'text/calendar',filename:'invite.ics',body:{data:b64(icsBody)}}]});
  const teamsMatch=mail.match(teamsInvite,lmWithCtx);
  assert.equal(teamsMatch?.kind,'interview');assert.equal(teamsMatch?.postingId,103);assert.equal(teamsMatch?.needsReview,false);
  assert.equal(teamsMatch?.meetingAt,'2026-12-10T15:30:00.000Z');
});

test('reconcileRecruiterLeads promotes a stored recruiter-leads.json interview invite to application-email-state and bumps status',()=>{
  const person=store([{id:501,company:'Lockheed Martin',title:'Software Engineer Senior - E3',status:'applied',applied_at:'2026-11-28T10:33:05.000Z'}]);
  try{
    writeFileSync(join(person.dir,'recruiter-leads.json'),JSON.stringify({
      version:1,after:'2026-12-08T05:07:04.165Z',seen:['1a2515b70d18261f'],
      leads:[{id:'1a2515b70d18261f',source:'mail',label:'E-mail',name:'LM Talent Acquisition Team',email:'system@successfactors.com',firm:'successfactors',
        subject:'Lockheed Martin - Req ID: 1234 - Multi-Stage Application Reasonable Accommodations Request',
        link:'https://mail.google.com/mail/u/0/#all/1a2515b70d18261f',
        preview:'Dear Roger, Thank you for your interest in Software Engineer Senior - E3 (1234). We have reviewed your qualifications and would like to invite you to complete the next round of application questions.',
        date:'2026-12-07T16:34:36.000Z',state:'new'}]
    }));
    const st=mail.read(person.dir);
    const promoted=mail.reconcileRecruiterLeads(person.dir,person.db,st);
    assert.equal(promoted,1);
    assert.equal(person.status(501),'interview');
    const saved=mail.read(person.dir);
    assert.equal(saved.events.length,1);
    assert.equal(saved.events[0].postingId,501);
    assert.equal(saved.events[0].kind,'interview');
  }finally{person.close();}
});

test('reconcileConfirmations auto-heals stored needsReview confirmations while preserving ambiguous interview prompts',()=>{
  const person=store([{id:301,company:'BAE Systems',title:'ServiceNow Systems Architect',status:'applied',applied_at:'2026-12-05T02:26:42.000Z'}]);
  try{
    person.db.prepare("INSERT INTO corpus.postings_corpus(id,company_id,ats_job_id,title,description,active,target_role,remote,state,posted_date)VALUES(302,301,'req-302','Systems Integration Engineer','',1,0,1,'','2026-11-20')").run();
    person.db.prepare("INSERT INTO user_signals(posting_id,status,applied_at,application_source)VALUES(302,'applied','2026-12-05T02:29:35.000Z','verified-submission')").run();
    const st={version:1,seen:[],events:[
      {messageId:'bae-1',threadId:'t-bae',subject:'BAE Systems - Thank you for your application',date:'2026-12-05T02:29:04.000Z',kind:'acknowledged',postingId:null,candidateIds:[302,301],needsReview:true},
      {messageId:'bae-2',threadId:'t-bae',subject:'BAE Systems - Thank you for your application',date:'2026-12-05T02:31:03.000Z',kind:'acknowledged',postingId:302,candidateIds:[302,301],needsReview:false},
      {messageId:'bae-int',threadId:'t-int',subject:'A conversation about your application',date:'2026-12-06T15:00:00.000Z',kind:'interview',postingId:null,candidateIds:[301,302],needsReview:true},
    ]};
    mail.write(person.dir,st);
    const healed=mail.reconcileConfirmations(person.dir,person.db,st);
    assert.equal(healed,1);
    const after=mail.read(person.dir);
    assert.equal(after.events[0].postingId,301);assert.equal(after.events[0].needsReview,false);
    assert.equal(after.events[2].needsReview,true,'genuine ambiguous interview reply stays for user review');
  }finally{person.close();}
});

test('a rejection, an interview or an offer that names only the employer is linked to nothing',()=>{
  const jobs=[HARBOR,BRIGHT],only=(subject,text,at)=>mail.match(message('m',subject,at,{text,from:'harborline@myworkday.com'}),jobs);
  for(const at of [applied(HARBOR)+2000,applied(HARBOR)+30*MINUTE,applied(HARBOR)+3*DAY]){
    assert.equal(only('Thank you for your job application with us!','Dear Avery, thank you for applying to Harborline. Unfortunately, we have decided not to move forward with your application.\n\nRegards, Harborline Talent Acquisition',at),null,'rejection '+at);
    assert.equal(only('Your application to Harborline','We just wanted to confirm that we have received it. Other candidates were a closer match for this role.\n\nHarborline Talent Acquisition',at),null,'rejection words '+at);
    assert.equal(only('Harborline: next steps','Thank you for applying to Harborline. We would like to schedule an interview with you.',at),null,'interview '+at);
    assert.equal(only('Harborline','We are pleased to offer you the role at Harborline.',at),null,'offer '+at);
  }
  // The receipt words never set rejection words aside: what read as a rejection before reads as one still.
  for(const words of ['Thank you for your job application with us!','We just wanted to confirm that we have received it.','Thank you for taking the time to submit an application!'])
    for(const text of ['Other candidates were a closer match for this role.','The position has been filled.','We will not be extending an invitation this time.','Unfortunately, we have decided not to move forward with your application.']){
      assert.equal(mail.reading(words,text).kind,'rejected',words+' '+text);
      assert.equal(mail.match(about(words+' '+text),[LANTERN]).kind,'rejected',words+' '+text);
    }
});

test('an offer and an interview invitation read as before',()=>{
  const at=applied(LANTERN)+3*DAY;
  assert.equal(mail.match(about('Thank you for applying. We are pleased to offer you the role; your offer letter is attached.',at),[LANTERN]).kind,'offer');
  assert.equal(mail.match(about('Thank you for applying. We would like to schedule an interview with you next week.',at),[LANTERN]).kind,'interview');
  assert.equal(mail.match(about('Interview invitation',at),[LANTERN]).kind,'interview');
  assert.equal(mail.match(about('Your offer of employment',applied(LANTERN)+MINUTE),[LANTERN]).kind,'offer');
  assert.equal(mail.match(about('Our monthly newsletter',at),[LANTERN]),null);
});

/** A made-up person's store: the engine's own schema, the applications (the two of 2026-11-26 unless others are given), and the submission mailbox on the résumé. */
function store(applications=[LANTERN,QUILL]){
  const dir=mkdtempSync(join(tmpdir(),'career-mail-updates-')),db=new DatabaseSync(':memory:');
  db.exec("ATTACH DATABASE ':memory:' AS corpus");
  for(const name of ['CORPUS_SCHEMA','USER_SCHEMA'])db.exec(engine.match(new RegExp(name+'\\s*=\\s*"""([\\s\\S]*?)"""'))[1]);
  for(const job of applications){
    db.prepare('INSERT INTO corpus.companies(id,name)VALUES(?,?)').run(job.id,job.company);
    db.prepare("INSERT INTO corpus.postings_corpus(id,company_id,ats_job_id,title,description,active,target_role,remote,state,posted_date)VALUES(?,?,?,?,'',1,0,1,'','2026-11-20')").run(job.id,job.id,'req-'+job.id,job.title);
    db.prepare("INSERT INTO user_signals(posting_id,status,applied_at,application_source)VALUES(?,?,?,'verified-submission')").run(job.id,job.status,job.applied_at);
  }
  writeFileSync(join(dir,'career_db.json'),JSON.stringify({profile:{email:'applicant@example.test'}}));
  const status=id=>db.prepare('SELECT status FROM user_signals WHERE posting_id=?').get(id).status;
  return {dir,db,status,close(){db.close();rmSync(dir,{recursive:true});}};
}
/** A scripted mailbox: its address, one page of message ids, each message whole, and 404 for a message it does not hold, as the mail API answers for a deleted one. It records every call. */
function mailbox(messages,calls=[]){
  return async(url,options)=>{
    calls.push([url,options]);let data;
    if(url.endsWith('/profile'))data={emailAddress:'applicant@example.test'};
    else if(/from%3Alinkedin\.com|%7Brole%20position/.test(url))data={messages:[]}; // This mailbox holds no recruiter messages (career-recruiter-messages.test.mjs reads those).
    else if(url.includes('/messages/')){
      data=messages.find(m=>m.id===decodeURIComponent(url.split('/messages/')[1].split('?')[0]));
      if(!data)return {ok:false,status:404,json:async()=>({error:{code:404}})};
    }else data={messages:messages.map(m=>({id:m.id,threadId:m.threadId}))};
    return {ok:true,status:200,json:async()=>data};
  };
}
/** An event as the reader stored it before this change: the confirmation's subject and date under the kind "rejected". */
const stored=(job,subject,offset,more={})=>({messageId:'old-'+job.id+'-'+offset,threadId:'t',subject,date:new Date(applied(job)+offset).toISOString(),kind:'rejected',
  postingId:job.id,candidateIds:[job.id],needsReview:false,mailbox:'applicant@example.test',...more});
const NOW=Date.parse('2026-11-26T12:00:00Z');
/** Read each pending scan window until it has completed. */
async function readAll(person,fetcher,from=NOW){let result,at=from;do{result=await mail.check(person.dir,person.db,fetcher,at);at+=15*MINUTE;}while(result.pending);return result;}

test('the reader keeps both confirmed applications applied, and a later real rejection still closes one',async()=>{
  const person=store(),calls=[];
  try{
    const result=await readAll(person,mailbox([quillConfirmation(applied(QUILL)-5000),lanternConfirmation(applied(LANTERN)+3000)],calls));
    assert.equal(result.status,'connected');
    assert.deepEqual(result.events.map(e=>[e.postingId,e.kind]).sort(),[[11,'acknowledged'],[12,'acknowledged']]);
    assert.equal(person.status(11),'applied');assert.equal(person.status(12),'applied');
    assert.equal(mail.decorate(mail.read(person.dir),{id:11}).emailUpdates[0].kind,'acknowledged');
    await readAll(person,mailbox([rejectionAfterThanks(applied(LANTERN)+3*DAY)],calls),NOW+4*DAY);
    assert.equal(person.status(11),'rejected');assert.equal(person.status(12),'applied');
    assert.deepEqual(mail.decorate(mail.read(person.dir),{id:11}).emailUpdates.map(e=>e.kind),['acknowledged','rejected']);
    assert.ok(calls.every(([,options])=>options.method==='GET'),'the mailbox is only read');
  }finally{person.close();}
});

test('the next read relabels a stored wrong rejection and puts its job back to applied',async()=>{
  const person=store(),calls=[];
  try{
    person.db.exec("UPDATE user_signals SET status='rejected'");
    mail.write(person.dir,{version:1,seen:['old'],events:[stored(LANTERN,'Thank you for applying to Lanternworks!',3000),stored(QUILL,'Hello from Quillstone! We have your application.',-5000)]});
    const result=await mail.check(person.dir,person.db,mailbox([],calls),NOW);
    assert.deepEqual(result.events.map(e=>e.kind),['acknowledged','acknowledged']);
    assert.equal(person.status(11),'applied');assert.equal(person.status(12),'applied');
    const kept=mail.read(person.dir).events;
    assert.deepEqual(kept.map(e=>[e.messageId,e.subject,e.date,e.postingId]),[stored(LANTERN,'Thank you for applying to Lanternworks!',3000),stored(QUILL,'Hello from Quillstone! We have your application.',-5000)].map(e=>[e.messageId,e.subject,e.date,e.postingId]),'only the kind changes');
    assert.equal(mail.decorate(mail.read(person.dir),{id:12}).emailUpdates[0].kind,'acknowledged');
    // Read again: nothing left to put right, and a rejection the person records afterwards is theirs.
    person.db.exec("UPDATE user_signals SET status='rejected' WHERE posting_id=11");
    board.updateBoardState(person.dir,11,{manualTracking:{status:'rejected',recordedAt:new Date(NOW).toISOString()}});
    await mail.check(person.dir,person.db,mailbox([],calls),NOW+15*MINUTE);
    assert.equal(person.status(11),'rejected');assert.equal(person.status(12),'applied');
  }finally{person.close();}
});

test('the repair runs when the mailbox cannot be read',async()=>{
  const person=store();
  try{
    person.db.exec("UPDATE user_signals SET status='rejected' WHERE posting_id=11");
    mail.write(person.dir,{version:1,seen:[],events:[stored(LANTERN,'Thank you for applying to Lanternworks!',3000)]});
    const result=await mail.check(person.dir,person.db,async()=>({ok:false,status:401,json:async()=>({})}),NOW);
    assert.equal(result.status,'unavailable');assert.equal(result.events[0].kind,'acknowledged');assert.equal(person.status(11),'applied');
  }finally{person.close();}
});

test('the repair leaves alone what it cannot show to be the wrong reading',async()=>{
  const person=store();
  try{
    person.db.exec("UPDATE user_signals SET status='rejected'");
    // The person recorded this rejection: the status route writes manualTracking beside the status. The event is still a confirmation.
    board.updateBoardState(person.dir,11,{manualTracking:{status:'rejected',recordedAt:'2026-11-26T09:00:00.000Z'}});
    // A real rejection is stored for this one as well.
    const real=stored(QUILL,'An update on your Quillstone application',9*DAY,{messageId:'real'});
    mail.write(person.dir,{version:1,seen:[],events:[stored(LANTERN,'Thank you for applying to Lanternworks!',3000),stored(QUILL,'Hello from Quillstone! We have your application.',-5000),real]});
    await mail.check(person.dir,person.db,mailbox([]),NOW);
    assert.deepEqual(mail.read(person.dir).events.map(e=>e.kind),['acknowledged','acknowledged','rejected']);
    assert.equal(person.status(11),'rejected','the person set it');assert.equal(person.status(12),'rejected','a real rejection is stored');
    // Not a wrong reading by what is stored: a confirmation subject days later, a subject that is no confirmation, and one that states a rejection.
    const untouched=[stored(LANTERN,'Thank you for applying to Lanternworks!',2*DAY),stored(LANTERN,'Lanternworks: Platform Engineer',3000),
      stored(LANTERN,'Thank you for applying: we will not be moving forward',3000),stored(LANTERN,'Thank you for applying to Lanternworks!',5*MINUTE)];
    board.updateBoardState(person.dir,11,{manualTracking:null});
    mail.write(person.dir,{version:1,seen:[],events:untouched});
    await mail.check(person.dir,person.db,mailbox([]),NOW+15*MINUTE);
    assert.deepEqual(mail.read(person.dir).events,untouched);assert.equal(person.status(11),'rejected');
    // A stored acknowledgement, interview or offer is never relabelled, and a job that is not rejected keeps its status.
    person.db.exec("UPDATE user_signals SET status='interview' WHERE posting_id=12");
    const others=['acknowledged','interview','offer'].map((kind,index)=>stored(QUILL,'Hello from Quillstone! We have your application.',1000+index,{kind}));
    mail.write(person.dir,{version:1,seen:[],events:[...others,stored(QUILL,'Hello from Quillstone! We have your application.',-5000)]});
    await mail.check(person.dir,person.db,mailbox([]),NOW+30*MINUTE);
    assert.deepEqual(mail.read(person.dir).events.map(e=>e.kind),['acknowledged','interview','offer','acknowledged']);assert.equal(person.status(12),'interview');
  }finally{person.close();}
});

test('a job the wrong reading closed goes back to the interview already on record',async()=>{
  const person=store();
  try{
    person.db.exec("UPDATE user_signals SET status='rejected'");
    // The person recorded an interview by hand before the confirmation was read; a later invitation is stored for the other job.
    board.updateBoardState(person.dir,11,{manualTracking:{status:'interview',recordedAt:'2026-11-26T07:00:00.000Z',interviewAt:null}});
    mail.write(person.dir,{version:1,seen:[],events:[stored(LANTERN,'Thank you for applying to Lanternworks!',3000),stored(QUILL,'Hello from Quillstone! We have your application.',-5000),
      stored(QUILL,'Interview invitation from Quillstone',2*DAY,{kind:'interview',messageId:'invite'})]});
    await mail.check(person.dir,person.db,mailbox([]),NOW+3*DAY);
    assert.equal(person.status(11),'interview');assert.equal(person.status(12),'interview');
  }finally{person.close();}
});

test('an event matched to more than one application is relabelled and changes no status',async()=>{
  const person=store();
  try{
    person.db.exec("UPDATE user_signals SET status='rejected' WHERE posting_id=11");
    mail.write(person.dir,{version:1,seen:[],events:[stored(LANTERN,'Thank you for applying!',3000,{postingId:null,candidateIds:[11,12],needsReview:true}),
      stored(QUILL,'Thank you for applying!',3000,{postingId:null,candidateIds:[12,999],needsReview:true,messageId:'unknown-job'})]});
    await mail.check(person.dir,person.db,mailbox([]),NOW);
    // 06:10:03 is before both applications' five minutes; the second event names a job the person has no record of.
    assert.deepEqual(mail.read(person.dir).events.map(e=>e.kind),['acknowledged','rejected']);assert.equal(person.status(11),'rejected');
  }finally{person.close();}
});

/** Message ids the check fetched whole, in order. */
const fetched=calls=>calls.map(([url])=>url).filter(url=>url.includes('/messages/')).map(url=>decodeURIComponent(url.split('/messages/')[1].split('?')[0]));
/** The state the earlier rules wrote after the six applications: the confirmations they linked, and what they read and linked to nothing. */
function earlierState(seen,events,more={}){return {version:1,mailbox:'applicant@example.test',expectedMailbox:'applicant@example.test',status:'connected',
  startedAt:'2026-11-20T00:00:00.000Z',lastSuccessAt:'2026-11-27T14:45:00.000Z',interviewRevision:1,seen,events,...more};}
const LATER=Date.parse('2026-11-27T15:07:00Z');

test('the first check after this change reads again, once, what the earlier rules linked to nothing',async()=>{
  const person=store([LANTERN,QUILL,HARBOR,BRIGHT]),calls=[];
  try{
    const lantern=lanternConfirmation(applied(LANTERN)+3000),harbor=harborConfirmation(applied(HARBOR)+2000),bright=brightConfirmation(applied(BRIGHT)+900);
    const alert=message('job-alert','New jobs for you',applied(HARBOR)-DAY,{text:'Ten new roles match your application profile.'});
    // An interview invitation for the first application, dated after both confirmations, is already stored: what is read again goes in date order before it.
    const invite={...mail.match(about('We would like to schedule an interview with you.',Date.parse('2026-11-27T14:50:00Z')),[LANTERN]),messageId:'invite',mailbox:'applicant@example.test'};
    const linked=[{...mail.match(lantern,[LANTERN]),mailbox:'applicant@example.test'},invite];
    mail.write(person.dir,earlierState(['job-alert','lantern-confirmation','deleted-since','harbor-confirmation','bright-confirmation','invite'],linked));
    const box=[alert,lantern,harbor,bright];
    // The next check has spare time for the four queued re-reads.
    let result=await mail.check(person.dir,person.db,mailbox(box,calls),LATER);
    assert.equal(result.status,'connected');
    assert.deepEqual(fetched(calls),['bright-confirmation','harbor-confirmation','deleted-since','job-alert']);
    let state=mail.read(person.dir);
    assert.deepEqual(state.events.filter(e=>e.kind==='acknowledged').map(e=>[e.messageId,e.postingId,e.needsReview]),
      [['lantern-confirmation',11,false],['harbor-confirmation',21,false],['bright-confirmation',22,false]]);
    assert.deepEqual(state.events.map(e=>e.date),[...state.events.map(e=>e.date)].sort(),'read again in date order among the stored events');
    assert.equal(state.events.at(-1).messageId,'invite');
    assert.equal(mail.decorate(state,{id:21}).emailUpdates[0].kind,'acknowledged');assert.equal(mail.decorate(state,{id:22}).emailUpdates[0].subject,'Thank you for applying to Brightwater Analytics');
    // Then the rest, a message deleted since is passed over, and never again.
    for(let frame=1;frame<6;frame++)result=await mail.check(person.dir,person.db,mailbox(box,calls),LATER+frame*15*MINUTE);
    assert.equal(result.status,'connected');
    assert.deepEqual(fetched(calls),['bright-confirmation','harbor-confirmation','deleted-since','job-alert']);
    state=mail.read(person.dir);
    assert.equal(state.readAgain,undefined);assert.equal(state.events.length,4);
    for(const id of [11,12,21,22])assert.equal(person.status(id),'applied');
    // New mail is read as before: an interview invitation for the Workday application moves it on.
    const next=message('harbor-invite','Harborline: Senior Data Engineer interview',LATER+3*60*MINUTE,{text:'We would like to schedule an interview with you.'});
    await readAll(person,mailbox([...box,next],calls),LATER+4*60*MINUTE);
    assert.deepEqual(fetched(calls).slice(4),['harbor-invite']);assert.equal(person.status(21),'interview');
    assert.ok(calls.every(([,options])=>options.method==='GET'),'the mailbox is only read');
  }finally{person.close();}
});

test('reading again is bounded, gives new mail priority, and records only an acknowledgement',async()=>{
  const person=store([LANTERN,QUILL,HARBOR,BRIGHT]),calls=[];
  try{
    // A rejection of the Workday application, named in full, that the earlier reading linked to nothing (here: the job was recorded after the message was read). Reading it again records nothing and changes no status.
    const rejection=message('harbor-rejection','Harborline: Senior Data Engineer',applied(HARBOR)+3*60*MINUTE,{text:'Unfortunately, we have decided not to move forward with your application.'});
    const old=Array.from({length:58},(_,index)=>'old-'+index);
    mail.write(person.dir,earlierState([...old,'harbor-confirmation','harbor-rejection'],[]));
    // Two new messages wait. The check reads them before it attempts its four queued re-reads.
    const fresh=[brightConfirmation(applied(BRIGHT)+900,'fresh-1'),message('fresh-2','Your weekly digest',LATER-MINUTE,{text:'Application tips.'})];
    const box=[...fresh,harborConfirmation(applied(HARBOR)+2000),rejection];
    await mail.check(person.dir,person.db,mailbox(box,calls),LATER);
    assert.deepEqual(fetched(calls),['fresh-1','fresh-2','harbor-rejection','harbor-confirmation','old-57','old-56']);
    assert.equal(mail.read(person.dir).readAgain.length,46,'four processed from the newest fifty it linked to nothing');
    assert.deepEqual(mail.read(person.dir).events.map(e=>[e.messageId,e.postingId]),[['harbor-confirmation',21],['fresh-1',22]]);
    for(let frame=1;frame<40&&mail.read(person.dir).readAgain;frame++)await mail.check(person.dir,person.db,mailbox(box,calls),LATER+frame*15*MINUTE);
    const again=fetched(calls).slice(2);
    assert.deepEqual(again,['harbor-rejection','harbor-confirmation',...old.slice(-48).reverse()],'newest first, fifty in all, each once');
    const state=mail.read(person.dir);
    assert.deepEqual(state.events.map(e=>[e.messageId,e.kind,e.postingId]),[['harbor-confirmation','acknowledged',21],['fresh-1','acknowledged',22]]);
    assert.equal(person.status(21),'applied');
    // A state this reader starts has nothing to read again.
    const fresher=store([HARBOR]),none=[];
    try{await mail.check(fresher.dir,fresher.db,mailbox([],none),LATER);assert.equal(mail.read(fresher.dir).readAgain,undefined);assert.deepEqual(fetched(none),[]);}finally{fresher.close();}
  }finally{person.close();}
});

test('the person\'s own status change still records itself, which is how the repair knows a rejection is theirs',()=>{
  const route=readFileSync(new URL('../routes/career-board-routes.js',import.meta.url),'utf8');
  assert.match(route,/\['interview', 'offer', 'rejected'\]\.includes\(status\)\)\s*patch\.manualTracking = \{ status, recordedAt:/);
  const batchWriter=readFileSync(new URL('../lib/career-status-batch.js',import.meta.url),'utf8');
  assert.match(batchWriter,/TRACKED_STATUS\s*=\s*new Set\(\['interview', 'offer', 'rejected'\]\)[\s\S]*?if \(TRACKED_STATUS\.has\(status\)\)\s*\{\s*patch\.manualTracking = \{\s*status,\s*recordedAt:/);
  const writers=['lib','routes'].flatMap(folder=>require('node:fs').readdirSync(new URL('../'+folder+'/',import.meta.url)).filter(name=>name.endsWith('.js')).map(name=>folder+'/'+name))
    .filter(file=>/UPDATE user_signals SET status=(?:\?|@status)/.test(readFileSync(new URL('../'+file,import.meta.url),'utf8')));
  assert.deepEqual(writers.sort(),['lib/career-email-updates.js','lib/career-manual-submission.js','lib/career-status-batch.js','routes/career-board-routes.js'],'another file now writes a job status of its caller\'s choosing: if it can write "rejected", repair() in lib/career-email-updates.js must be able to tell that write from the mail reader\'s own');
});

/** 1.80.2: the application of 2026-11-28, made up. The employer's Greenhouse-hosted receipt came seconds after it. */
const LARK={id:31,company:'Larkmoor Robotics',title:'Platform Engineer',status:'applied',applied_at:'2026-11-28T09:05:57.000Z'};
/** The receipt's opening in the words it had, for a made-up person, employer and role. */
const LARK_OPENING='Thank you for your interest in the Platform Engineer role at Larkmoor Robotics - your application has been received! ✅';
/** Its "What to Expect" section, written for this test in the words such a section uses about the hiring stages. */
const LARK_STAGES=['At Larkmoor Robotics, we take great care in hiring the best people, and we want you to know what comes next.',
  'Application review: our recruiting team reads every application we receive. This can take up to two weeks.',
  'Recruiter screen: if your experience aligns with the role, a recruiter will reach out to schedule a 30-minute phone interview.',
  'Hiring manager interview: you will interview with the hiring manager to talk through your experience.',
  'Technical interview: next step, interview with two engineers from the team about systems you have built.',
  'Final interviews: we will invite you to a virtual onsite, where you will meet the team and interview with cross-functional partners.',
  'Throughout the process our recruiting coordinator sends a calendar invitation for each interview.'];
/** The receipt as Greenhouse sends it, in plain text and HTML with the snippet the mailbox gives; `stages` replaces its "What to Expect" section. */
function larkReceipt(at,{id='lark-receipt',stages=LARK_STAGES}={}){
  return message(id,'Thank you for applying to Larkmoor Robotics - Platform Engineer!',at,{from:'Larkmoor Robotics <no-reply@us.greenhouse-mail.io>',
    snippet:'Hi Avery, '+LARK_OPENING+' What to Expect At Larkmoor Robotics, we take great care in hiring the…',
    text:['Hi Avery,',LARK_OPENING,'What to Expect',...stages,'The Larkmoor Robotics Recruiting Team'].join('\n\n'),
    html:'<div><p>Hi Avery,</p><p>'+LARK_OPENING+'</p><h3>What to Expect</h3><ul>'+stages.map(stage=>'<li>'+stage.replace(/^([^:]+):/,'<strong>$1:</strong>')+'</li>').join('')
      +'</ul><p>The Larkmoor Robotics Recruiting Team</p></div>'});
}
/** Receipts in the wording other engines use, each with a paragraph about its own stages. */
const OTHER_RECEIPTS=[
  ['Lever','Thanks for applying to Larkmoor Robotics','Hi Avery,\n\nThank you for your application to Larkmoor Robotics for the Platform Engineer position. We’ve received your application and our team will review it shortly.\n\nWhat happens next? If there is a fit, our talent team will reach out to set up an interview. Our interview process usually includes a recruiter call, a technical interview with two engineers and a final interview with the hiring manager.'],
  ['Ashby','Thank you for your application to Larkmoor Robotics','Hi Avery,\n\nThanks for applying to the Platform Engineer role at Larkmoor Robotics! We have received your application.\n\nHere is what to expect. Our team reviews every application. Next step: interview with a member of our recruiting team, followed by a technical interview with the team.'],
  ['Workday','Thank you for your job application with us!','Dear Avery,\n\nThank you for taking the time to submit an application for Platform Engineer at Larkmoor Robotics! We just wanted to confirm that we have received it.\n\nNext steps: our recruiting team will review your qualifications. Selected candidates will be invited to schedule an interview with the hiring team.'],
  ['SmartRecruiters','Thank you for applying to Larkmoor Robotics','Hi Avery,\n\nThank you for your interest in Larkmoor Robotics. We have received your application for Platform Engineer. If your experience is a good match, a member of our recruiting team will contact you to schedule an interview. Interviews are held by video with the hiring team.'],
  ['the opening alone','Larkmoor Robotics - Platform Engineer','Hi Avery,\n\nYour application was submitted.\n\n'+LARK_STAGES.join('\n\n')]];
/** Sentences a receipt's stages section may hold that use the interview and offer words about later stages. */
const STAGE_WORDS=['Shortlisted candidates are invited to interview within two weeks.','You’ll be invited to interview if selected.',
  'When you are invited to interview, you’ll receive a calendar invite.','Once you have been selected for an interview, our coordinator will reach out.',
  'Please be patient as we schedule interviews over the coming weeks.','We aim to schedule interviews within two weeks of the posting closing.',
  'Should your profile match, we would like to invite you to interview.','Step 3: Schedule your technical interview.',
  'In the meantime, use the link below to view your application status.','Final step: an offer letter and a background check.',
  'Larkmoor Robotics never asks for payment and never extends a job offer without an interview.','Any offer of employment depends on a background check.'];
/** A calendar invitation as Google Calendar sends it for the named event: its own text, the text/calendar part and the invite.ics attachment, and no interview words. */
const larkCalendarInvitation=(at,event='Larkmoor Robotics | Platform Engineer - Recruiter Screen')=>message('lark-calendar','Invitation: '+event+' @ Tue Dec 1, 2026 10am - 10:30am (CST)',at,{
  text:'You have been invited by recruiting@larkmoor.example to the following event: '+event+'.',
  parts:[{mimeType:'text/calendar',body:{data:b64('BEGIN:VCALENDAR\r\nMETHOD:REQUEST\r\nBEGIN:VEVENT\r\nSUMMARY:'+event+'\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n')}},
    {mimeType:'application/ics',filename:'invite.ics',body:{attachmentId:'invite-ics',size:612}}]});
/** Real invitations in the wording patterns of the engines: an invitation to interview, a next step named outside a receipt, a request to choose a time or share availability, a scheduling link, a calendar invitation. */
const INVITATIONS=[
  ['Greenhouse',()=>message('i','Interview invitation: Platform Engineer at Larkmoor Robotics',0,{text:'Hi Avery,\n\nWe’d like to invite you to interview for the Platform Engineer role at Larkmoor Robotics. Please use the link below to select a time that works for you.'})],
  ['an invitation that opens with thanks',()=>message('i','Larkmoor Robotics - Platform Engineer',0,{text:'Hi Avery,\n\nThank you for applying for the Platform Engineer role at Larkmoor Robotics. We have reviewed your application and we would like to invite you to interview with our team.'})],
  ['Lever',()=>message('i','Next steps with Larkmoor Robotics',0,{text:'Hi Avery,\n\nNext step: interview with Priya, our engineering manager, for the Platform Engineer role at Larkmoor Robotics.'})],
  ['Lever, after thanks',()=>message('i','Next steps with Larkmoor Robotics',0,{text:'Hi Avery,\n\nThank you for applying for the Platform Engineer position at Larkmoor Robotics. Next step: interview with Priya, our engineering manager. Please share your availability for next week.'})],
  ['Ashby, a scheduling link',()=>message('i','Larkmoor Robotics - Platform Engineer',0,{text:'Hi Avery,\n\nThanks for your time so far. The team would love to meet you: https://calendly.com/larkmoor-recruiting/30min'})],
  ['a scheduling link in HTML',()=>message('i','Larkmoor Robotics: Platform Engineer',0,{html:'<p>Hi Avery,</p><p>The team is ready for the next conversation. Find a slot <a href="https://larkmoor.goodtime.io/booking/7f3a?tz=America%2FChicago&amp;src=email">here</a>.</p>'})],
  ['a calendar invitation',()=>larkCalendarInvitation(0)],
  ['Workday',()=>message('i','Larkmoor Robotics: Platform Engineer',0,{text:'Dear Avery,\n\nThank you for your job application with us! Please share your availability for a 30-minute call with the hiring manager next week.'})],
  ['SmartRecruiters',()=>message('i','Larkmoor Robotics - Platform Engineer',0,{text:'Hi Avery,\n\nGood news: you have been selected for a phone screen with our recruiting team. Please reply with a few times that work for you.'})]];
/** The same message, dated. */
const dated=(make,at)=>({...make(),internalDate:String(at)});

test('an employer\'s receipt whose "What to Expect" section describes its interviews keeps the job applied',()=>{
  // As it arrived (09:06 UTC, seconds after the application), and two days later, where only the words decide.
  for(const at of [applied(LARK)+3000,applied(LARK)+2*DAY]){
    const event=mail.match(larkReceipt(at),[LANTERN,LARK]);
    assert.equal(event?.kind,'acknowledged',String(at));assert.equal(event.postingId,31);assert.equal(event.needsReview,false);
    assert.equal(event.subject,'Thank you for applying to Larkmoor Robotics - Platform Engineer!');
  }
  // Its subject alone and its opening alone each say it is a receipt.
  assert.equal(mail.reading('Thank you for applying to Larkmoor Robotics - Platform Engineer!','').kind,'acknowledged');
  assert.equal(mail.reading('Larkmoor Robotics',['Hi Avery,',LARK_OPENING,'What to Expect',...LARK_STAGES].join('\n\n')).kind,'acknowledged');
  // However much its stages section says about interviews and the offer, in the words such sections use.
  for(const line of STAGE_WORDS)
    assert.equal(mail.match(larkReceipt(applied(LARK)+3000,{stages:[...LARK_STAGES,line]}),[LARK])?.kind,'acknowledged',line);
  // The other engines' receipts, each with a paragraph about its own stages.
  for(const [engine,subject,text] of OTHER_RECEIPTS)
    assert.equal(mail.match(message('r',subject,applied(LARK)+2000,{text}),[LARK])?.kind,'acknowledged',engine);
  // A receipt is still a rejection when it states a decision.
  assert.equal(mail.match(larkReceipt(applied(LARK)+2*DAY,{stages:['After careful consideration, we have decided not to move forward with your application.']}),[LARK]).kind,'rejected');
});

test('a real interview invitation still moves the job to interview',async()=>{
  const at=applied(LARK)+2*DAY;
  for(const [engine,make] of INVITATIONS){
    const event=mail.match(dated(make,at),[LANTERN,LARK]);
    assert.equal(event?.kind,'interview',engine);assert.equal(event.postingId,31,engine);
  }
  // In a receipt the subject's own words still count, and a receipt that asks to interview is an invitation.
  assert.equal(mail.match(message('i','Interview invitation: Platform Engineer at Larkmoor Robotics',at,{text:'Hi Avery,\n\nThank you for applying! The team enjoyed reading about your work.'}),[LARK]).kind,'interview');
  assert.equal(mail.match(larkReceipt(at,{stages:['We would like to schedule an interview with you next week. Please use the link below to choose a time.']}),[LARK]).kind,'interview');
  // Receipt words after the opening do not make a message a receipt: its interview words count as before.
  assert.equal(mail.match(message('i','Larkmoor Robotics - Platform Engineer',at,{text:'Hi Avery,\n\nNext step: interview with Priya, our engineering manager. '+'She leads the platform team and has been at Larkmoor Robotics for six years. '.repeat(6)+'We received your application on November 20.'}),[LARK]).kind,'interview');
  // A link that is no scheduling page, and an invitation that names only the employer, move nothing.
  assert.equal(mail.match(message('i','Larkmoor Robotics - Platform Engineer',at,{text:'Hi Avery, read about our teams: https://larkmoor.example/careers/interview-schedule-tips'}),[LARK]),null);
  assert.equal(mail.match(larkCalendarInvitation(at,'Larkmoor Robotics Recruiter Screen'),[LARK]),null);
  // Through the real check: the job moves to interview.
  const person=store([LARK]);
  try{await readAll(person,mailbox([larkCalendarInvitation(at)]),at+HOUR);assert.equal(person.status(31),'interview');}finally{person.close();}
});

test('a receipt followed later by an invitation moves the job to interview only on the invitation',async()=>{
  const person=store([LARK]),calls=[];
  try{
    const receipt=larkReceipt(applied(LARK)+3000);
    let result=await readAll(person,mailbox([receipt],calls),applied(LARK)+10*MINUTE);
    assert.equal(result.status,'connected');
    assert.equal(person.status(31),'applied','the receipt keeps the job applied');
    assert.deepEqual(result.events.map(e=>[e.messageId,e.kind,e.postingId]),[['lark-receipt','acknowledged',31]]);
    // Two days later the employer asks Avery to interview; the mailbox lists it first, beside the receipt it already read.
    const invitation=message('lark-invitation','Interview invitation: Platform Engineer at Larkmoor Robotics',applied(LARK)+2*DAY,{
      text:'Hi Avery,\n\nWe’d like to invite you to interview for the Platform Engineer role at Larkmoor Robotics. Please use the link below to select a time that works for you.'});
    result=await readAll(person,mailbox([invitation,receipt],calls),applied(LARK)+2*DAY+HOUR);
    assert.equal(person.status(31),'interview','the invitation moves it');
    assert.deepEqual(mail.decorate(mail.read(person.dir),{id:31}).emailUpdates.map(e=>[e.messageId,e.kind]),[['lark-receipt','acknowledged'],['lark-invitation','interview']]);
    assert.deepEqual(fetched(calls),['lark-receipt','lark-invitation'],'each message is read once');
    assert.ok(calls.every(([,options])=>options.method==='GET'),'the mailbox is only read');
  }finally{person.close();}
});

test('an offer made to the person is an offer, in a receipt too; an interview offered and thanks offered are not',()=>{
  assert.equal(mail.match(about('Thank you for applying. We are delighted to extend you a formal offer for the Platform Engineer role.'),[LANTERN]).kind,'offer');
  assert.equal(mail.match(about('We would like to offer you the Platform Engineer position, starting in January.'),[LANTERN]).kind,'offer');
  assert.equal(mail.match(about('Thank you for applying. We are pleased to offer you an interview; please select a time below.'),[LANTERN]).kind,'interview');
  assert.equal(mail.match(about('Thank you for applying. We would like to offer you our sincere thanks for your time. Unfortunately, we have decided to move forward with other candidates.'),[LANTERN]).kind,'rejected');
});

function recordedMailbox(records,{latency=0}={}){
  const reads=[],windows=[],requests=[];
  let elapsed=0;
  const byId=new Map(records.map(record=>[record.mail.id,record.mail]));
  async function fetcher(target,options){
    const url=new URL(target),page=url.searchParams,part=url.pathname.split('/').at(-1);
    requests.push([options.method,options.timeoutMs]);
    elapsed+=Math.min(latency,options.timeoutMs);
    if(latency>options.timeoutMs)throw Error('Simulated gateway deadline');
    const ok=data=>({ok:true,status:200,json:async()=>data});
    if(part==='profile')return ok({emailAddress:'applicant@example.test'});
    if(part!=='messages'){reads.push(part);return ok(byId.get(part));}
    const q=page.get('q');
    if(!/before:\d+/.test(q))return ok({messages:[]}); // The recruiter-message searches: this mailbox holds none.
    const after=Number(/after:(\d+)/.exec(q)[1]),before=Number(/before:(\d+)/.exec(q)[1]);
    const search=q.includes('{application ');
    windows.push({after,before,search});
    const listed=records.filter(({mail,keyword})=>Number(mail.internalDate)>after*1000
      &&Number(mail.internalDate)<before*1000&&(!search||keyword));
    const first=Number(page.get('pageToken')||0),next=first+Number(page.get('maxResults'));
    return ok({messages:listed.slice(first,next).map(({mail})=>({id:mail.id,threadId:mail.threadId})),
      nextPageToken:next<listed.length?String(next):undefined});
  }
  return {fetcher,reads,windows,requests,clock:()=>elapsed};
}

test('mail scan resumes a durable window and reads 200 keyword matches within three runs',async()=>{
  const person=store([LANTERN]),at=applied(LANTERN)+30*MINUTE;
  const known=Array.from({length:130},(_,index)=>message('seen-'+index,'Seen',at));
  const fresh=Array.from({length:200},(_,index)=>message('new-'+index,'Lanternworks Platform Engineer',at+index,
    {text:'We have received your application for Platform Engineer at Lanternworks.'}));
  const fixture=recordedMailbox([...known,...fresh].map(mail=>({mail,keyword:true})),{latency:450});
  try{
    mail.write(person.dir,earlierState(known.map(row=>row.id),[],
      {lastSuccessAt:new Date(at-1000).toISOString(),readerRevision:2}));
    let answer;
    for(let run=0;run<3;run++){
      const start=fixture.clock();
      answer=await mail.check(person.dir,person.db,fixture.fetcher,at+MINUTE+run*15*MINUTE,{clock:fixture.clock});
      assert.equal(answer.status,'connected');
      assert.ok(fixture.clock()-start<=42050);
      if(!answer.pending)break;
    }
    assert.equal(answer.pending,false);
    assert.deepEqual(fixture.reads,fresh.map(row=>row.id),'skip old IDs; read every new message once');
    assert.equal(mail.read(person.dir).events.length,200);
    assert.equal(new Set(fixture.windows.map(row=>row.before)).size,1,'resume the same upper boundary');
    assert.ok(fixture.requests.every(([method,ms])=>method==='GET'&&ms>=100&&ms<=5500));
    const next=mail.read(person.dir);
    fixture.windows.length=0;
    await mail.check(person.dir,person.db,fixture.fetcher,at+HOUR,{clock:fixture.clock});
    assert.equal(fixture.windows[0].after,Math.floor(Date.parse(next.lastSuccessAt)/1000)-1);
    assert.equal(fixture.reads.length,200);
  }finally{person.close();}
});

test('only the linked thread admission opens titleless replies and quoted words cannot move a job',async()=>{
  const person=store(),at=applied(QUILL)+40*MINUTE,threadId='thread-lantern';
  try{
    const first=message('linked','Lanternworks Platform Engineer',at-10*MINUTE,
      {text:'We have received your application for Platform Engineer at Lanternworks.',threadId});
    await mail.check(person.dir,person.db,recordedMailbox([{mail:first,keyword:true}]).fetcher,at-5*MINUTE);
    const quoted=message('quoted','Re: Interview invitation',at,{threadId,text:'Thanks for the update.\n\nOn Tuesday someone wrote:\n> We regret to inform you that you were not selected.',
      html:'<p>Thanks for the update.</p><div class="gmail_quote"><p>We regret to inform you.</p><a href="https://calendly.com/any/slot">Schedule</a></div>'});
    const invite=message('invite-new','Re: Your application',at+10000,{threadId,text:'Let’s set up a call next week.'});
    const unrelated=message('other','A personal note',at+20000,{text:'Let’s set up a call next week.'});
    const fixture=recordedMailbox([quoted,invite,unrelated].map(mail=>({mail,keyword:false})));
    await mail.check(person.dir,person.db,fixture.fetcher,at+MINUTE);
    assert.deepEqual(fixture.reads,['quoted','invite-new'],'no unrelated message body was read');
    const state=mail.read(person.dir);
    assert.deepEqual(state.events.map(event=>[event.messageId,event.kind,event.postingId]),
      [['linked','acknowledged',11],['quoted','reply',11],['invite-new','interview',11]]);
    assert.equal(person.status(11),'interview');
    assert.equal(person.status(12),'applied');
  }finally{person.close();}
});

test('newest-first discovery files a reply after its earlier message establishes the thread',async()=>{
  const person=store([LANTERN]),at=applied(LANTERN)+40*MINUTE,threadId='newest-first';
  try{
    const receipt=message('receipt','Lanternworks Platform Engineer',at-MINUTE,
      {threadId,text:'We have received your application for Platform Engineer at Lanternworks.'});
    const reply=message('reply','Re: Your application',at,
      {threadId,text:'Let’s set up a call next week.'});
    const fixture=recordedMailbox([reply,receipt].map(mail=>({mail,keyword:true})));
    await mail.check(person.dir,person.db,fixture.fetcher,at+MINUTE);
    assert.deepEqual(fixture.reads,['reply','receipt','reply']);
    assert.deepEqual(mail.read(person.dir).events.map(event=>[event.messageId,event.postingId]),[['receipt',11],['reply',11]]);
    assert.equal(person.status(11),'interview');
  }finally{person.close();}
});

test('a thread with two application owners waits for an explicit stored owner choice',async()=>{
  const person=store(),other=store(),at=applied(QUILL)+40*MINUTE,threadId='shared-thread';
  try{
    const linked=[LANTERN,QUILL].map(job=>stored(job,'Confirmed for '+job.title,MINUTE,{threadId,kind:'acknowledged'}));
    mail.write(person.dir,earlierState(linked.map(e=>e.messageId),linked,
      {lastSuccessAt:new Date(at-MINUTE).toISOString(),readerRevision:2}));
    const reply=message('ambiguous','Re: My application',at,{threadId,text:'We would like to schedule an interview with you.'});
    const result=await mail.check(person.dir,person.db,recordedMailbox([{mail:reply,keyword:false}]).fetcher,at+MINUTE);
    assert.deepEqual(result.reviews[0].choices.map(job=>job.id),[11,12]);
    assert.equal(person.status(11),'applied');
    assert.equal(person.status(12),'applied');
    assert.equal(mail.resolve(other.dir,other.db,reply.id,11).status,404);
    assert.equal(mail.resolve(person.dir,person.db,reply.id,13).status,409);
    const saved=mail.resolve(person.dir,person.db,reply.id,12);
    assert.equal(saved.status,200);
    assert.deepEqual(saved.mail.reviews,[]);
    assert.equal(person.status(11),'applied');
    assert.equal(person.status(12),'interview');
    assert.equal(mail.resolve(person.dir,person.db,reply.id,12).status,200);
    assert.equal(mail.resolve(person.dir,person.db,reply.id,11).status,409);
    assert.equal(other.status(12),'applied');
  }finally{person.close();other.close();}
});

test('re-reading historical interview labels corrects receipts without granting a new status',async()=>{
  const person=store([{...LANTERN,status:'interview'},{...QUILL,status:'interview'},{...LARK,status:'interview'}]);
  const at=applied(LARK)+HOUR;
  try{
    const receipt=message('receipt-old','Thank you for applying to Lanternworks!',at,
      {text:'We received your application. Our interview with the hiring team is one of the stages.'});
    const genuine=message('genuine-old','Interview invitation',at,{text:'Please share your availability for a call.'});
    const stronger=message('stronger-old','Decision from Larkmoor Robotics',at,{text:'We are pleased to offer you the role.'});
    const events=[receipt,genuine,stronger].map((row,index)=>stored([LANTERN,QUILL,LARK][index],row.payload.headers[0].value,HOUR,
      {messageId:row.id,kind:'interview'}));
    mail.write(person.dir,earlierState(events.map(event=>event.messageId),events,
      {interviewRevision:0,readerRevision:2,lastSuccessAt:new Date(at+MINUTE).toISOString()}));
    const fixture=recordedMailbox([receipt,genuine,stronger].map(mail=>({mail,keyword:true})));
    await mail.check(person.dir,person.db,fixture.fetcher,at+2*MINUTE);
    assert.equal(person.status(11),'applied');
    assert.equal(person.status(12),'interview');
    assert.equal(person.status(31),'interview');
    assert.deepEqual(mail.read(person.dir).events.map(event=>event.kind),['acknowledged','interview','interview']);
    await mail.check(person.dir,person.db,fixture.fetcher,at+3*MINUTE);
    assert.deepEqual(fixture.reads,['stronger-old','genuine-old','receipt-old'],'migration reads historical events once');
  }finally{person.close();}
});

/** 1.80.37: the mailbox's profile, as Gmail answers it. */
const PROFILE={emailAddress:'applicant@example.test',messagesTotal:4210,threadsTotal:3175,historyId:'918273'};
const PROFILE_BYTES=Buffer.byteLength(JSON.stringify(PROFILE));
/** A response as a `fields` mask leaves it: only the top-level fields the mask names. */
function masked(data,fields){
  if(!fields)return data;
  const names=[];let depth=0,name='';
  for(const char of fields+','){
    if(char===','&&!depth){names.push(name.replace(/\(.*$/s,''));name='';continue;}
    if(char==='(')depth++;else if(char===')')depth--;
    name+=char;
  }
  return Object.fromEntries(Object.entries(data).filter(([key])=>names.includes(key)));
}
/**
 * 1.80.37: a stand-in Gmail behind the package's fetch. It answers through Responses built the way the kernel's egress
 * fetch builds them (an answer with no bytes, or a 204, has a null body), keeps only the fields a `fields` mask names,
 * and answers 204 with no body when the mask leaves nothing, which is what production's log shows for every check's
 * message list from 2026-12-01. It lists newest first by after:, before:, maxResults and pageToken, lists for the search
 * stage only the records marked `keyword`, and holds no recruiter messages. Each call costs `latency` of the check's
 * clock. `empty` names the profile or messages whose first answer has no body. It records every call (its kind, status
 * and bytes), each window asked and each message read.
 * 7 | maintainer@emeraldcoastsystemsgroup.com | 1.82.0: auto-pair employer-only submission confirmations 1-to-1 across unacknowledged applications without holding confirmations for manual review, disambiguate specific role titles over generic substring titles, match stripped `(Remote)` / `- E3` qualifiers and `@lmco.com` / `LMCO` employer aliases, and heal stored `needsReview` confirmations via `reconcileConfirmations`.
 * 8 | maintainer@emeraldcoastsystemsgroup.com | 1.82.0: match next-round/stage invitations, Teams/Zoom/.ics meeting invitations with DTSTART timestamps, location/program-code disambiguation for employer meeting emails, and automatic promotion of matching recruiter-leads.json entries.
 * 9 | maintainer@emeraldcoastsystemsgroup.com | 1.82.5: verify `lib/career-status-batch.js` records `patch.manualTracking` on `interview` / `offer` / `rejected` status mutations alongside `routes/career-board-routes.js`.
 */
function maskedMailbox(records,{latency=0,empty=[]}={}){
  const calls=[],windows=[],reads=[],byId=new Map(records.map(({mail})=>[mail.id,mail])),once=new Set(empty);
  let elapsed=0;
  const answer=(kind,data,status=200)=>{
    const text=Object.keys(data).length?JSON.stringify(data):'';
    calls.push({kind,status:text?status:204,bytes:Buffer.byteLength(text)});
    return text?new Response(text,{status,headers:{'content-type':'application/json; charset=UTF-8'}}):new Response(null,{status:204});
  };
  async function fetcher(target,options){
    elapsed+=Math.min(latency,options.timeoutMs);
    if(latency>options.timeoutMs)throw Error('Simulated gateway deadline');
    const url=new URL(target),asked=url.searchParams,part=url.pathname.split('/').at(-1);
    if(part==='profile')return answer('profile',once.delete(part)?{}:PROFILE);
    if(part!=='messages'){
      reads.push(part);
      if(once.delete(part))return answer('message',{});
      return byId.has(part)?answer('message',byId.get(part)):answer('message',{error:{code:404}},404);
    }
    const q=asked.get('q'),after=Number(/after:(\d+)/.exec(q)[1]),before=Number(/before:(\d+)/.exec(q)?.[1]||0);
    const search=q.includes('{application '),kind=!before?'recruiters':search?'search':'threads';
    if(before)windows.push({after,before,search});
    const listed=!before?[]:records.filter(({mail,keyword})=>Number(mail.internalDate)>after*1000&&Number(mail.internalDate)<before*1000&&(!search||keyword))
      .map(({mail})=>mail).sort((a,b)=>Number(b.internalDate)-Number(a.internalDate));
    const first=Number(asked.get('pageToken')||0),next=first+Number(asked.get('maxResults'));
    // Gmail leaves out an empty list and the last page's token.
    const full={...(listed.length>first?{messages:listed.slice(first,next).map(mail=>({id:mail.id,threadId:mail.threadId}))}:{}),
      ...(next<listed.length?{nextPageToken:String(next)}:{}),resultSizeEstimate:listed.length};
    return answer(kind,masked(full,asked.get('fields')));
  }
  return {fetcher,calls,windows,reads,clock:()=>elapsed};
}

test('a message list answered 204 with no body is an empty window: the check completes it and asks the next one',async()=>{
  // Production's error is what parsing that answer throws.
  await assert.rejects(new Response(null,{status:204}).json(),{name:'SyntaxError',message:'Unexpected end of JSON input'});
  const person=store([LANTERN]),box=maskedMailbox([]);
  const last=Date.parse('2026-12-01T20:52:03.000Z'),first=Date.parse('2026-12-01T21:07:00.000Z');
  try{
    mail.write(person.dir,earlierState([],[],{lastSuccessAt:new Date(last).toISOString(),readerRevision:2}));
    const checks=[];
    for(const at of [first,first+15*MINUTE]){
      const from=box.calls.length,result=await mail.check(person.dir,person.db,box.fetcher,at,{clock:box.clock});
      checks.push({status:result.status,error:result.error,pending:result.pending,lastSuccessAt:result.lastSuccessAt,
        window:mail.read(person.dir).window??null,calls:box.calls.slice(from).map(call=>call.kind+' '+call.status+' '+call.bytes)});
    }
    const kept={after:Math.floor(last/1000)-1,before:Math.floor(first/1000)+1},next={after:kept.before-1,before:Math.floor((first+15*MINUTE)/1000)+1};
    // The profile, the empty message list, then the recruiter-message searches, whose lists are empty the same way.
    const calls=['profile 200 '+PROFILE_BYTES,'search 204 0','recruiters 204 0','recruiters 204 0'];
    assert.deepEqual(checks,[
      {status:'connected',error:null,pending:false,lastSuccessAt:new Date(kept.before*1000).toISOString(),window:null,calls},
      {status:'connected',error:null,pending:false,lastSuccessAt:new Date(next.before*1000).toISOString(),window:null,calls}]);
    assert.deepEqual(box.windows,[{...kept,search:true},{...next,search:true}],'each window is asked once, the second from where the first ended');
  }finally{person.close();}
});

/** 1.80.37: five made-up applications from the days before the last check that succeeded. */
const ALDER={id:41,company:'Alderpoint Systems',title:'Cloud Security Engineer',status:'applied',applied_at:'2026-12-01T15:00:00.000Z'};
const BIRCH={id:42,company:'Birchfield Labs',title:'Site Reliability Engineer',status:'applied',applied_at:'2026-12-01T16:30:00.000Z'};
const CEDAR={id:43,company:'Cedarline Health',title:'Data Platform Engineer',status:'applied',applied_at:'2026-11-30T14:00:00.000Z'};
const DUNMORE={id:44,company:'Dunmore Freight',title:'DevOps Engineer',status:'applied',applied_at:'2026-11-29T13:00:00.000Z'};
const ELM={id:45,company:'Elmstead Bank',title:'Platform Reliability Lead',status:'applied',applied_at:'2026-12-01T19:40:00.000Z'};

test('from the state production is in, the checks that follow catch three days up and file each reply once',async t=>{
  const jobs=[ALDER,BIRCH,CEDAR,DUNMORE,ELM],person=store(jobs);
  const last=Date.parse('2026-12-01T20:52:03.000Z'),failedAt=Date.parse('2026-12-01T21:07:00.000Z'),now=Date.parse('2026-12-04T15:00:00.000Z');
  // The window the first failed check opened, as startWindow and scan left it when the list call threw.
  const kept={after:Math.floor(last/1000)-1,before:Math.floor(failedAt/1000)+1,stage:'search',legacyPage:false};
  const thread='thread-dunmore',joined=kept.before*1000;
  // Six replies. Two are where the windows meet: one in the second both windows cover, one at the first instant only the next covers.
  const replies=[
    {mail:message('dunmore-reply','Re: Next steps',joined-600,{threadId:thread,text:'Thanks for your note. We have your materials and will be in touch.'}),keyword:false},
    {mail:message('birch-invite','Interview invitation: Site Reliability Engineer at Birchfield Labs',joined,{text:'Hi Avery,\n\nWe would like to invite you to interview for the Site Reliability Engineer role at Birchfield Labs.'}),keyword:true},
    {mail:message('elm-receipt','Thank you for applying to Elmstead Bank',Date.parse('2026-12-02T08:00:00Z'),{text:'We have received your application for the Platform Reliability Lead role at Elmstead Bank.'}),keyword:true},
    {mail:message('alder-receipt','Thank you for applying to Alderpoint Systems - Cloud Security Engineer!',Date.parse('2026-12-02T14:00:00Z'),{text:'Your application for Cloud Security Engineer at Alderpoint Systems has been received.'}),keyword:true},
    {mail:message('cedar-rejection','Your application to Cedarline Health',Date.parse('2026-12-03T09:12:00Z'),{text:'Thank you for applying for the Data Platform Engineer role at Cedarline Health. After careful consideration, we have decided not to move forward with your application.'}),keyword:true},
    {mail:message('dunmore-invite','Re: Next steps',Date.parse('2026-12-04T10:30:00Z'),{threadId:thread,text:'Let’s set up a call next week.'}),keyword:false}];
  // The rest of the mailbox: a message every ten minutes (144 a day), a third of them with the search words and naming
  // no application. The kept window holds none with those words, as its 204 shows.
  const other=[];
  for(let at=kept.after*1000+MINUTE,index=0;at<now;at+=10*MINUTE,index++)
    other.push({mail:message('other-'+index,'Weekly roundup '+index,at,{text:index%3===2?'Five tips for your next application.':'News from the neighbourhood.'}),keyword:index%3===2&&at>=joined});
  const box=maskedMailbox([...replies,...other],{latency:450});
  try{
    // An application the earlier checks linked by its thread, and the state production answers: pending, unavailable.
    const receipt={...stored(DUNMORE,'Thank you for applying to Dunmore Freight',2000,{kind:'acknowledged',threadId:thread}),messageId:'dunmore-receipt'};
    mail.write(person.dir,earlierState(['dunmore-receipt'],[receipt],{lastSuccessAt:new Date(last).toISOString(),readerRevision:2,window:kept,
      status:'unavailable',error:'Unexpected end of JSON input',lastCheckedAt:'2026-12-04T14:45:00.000Z'}));
    assert.equal(mail.publicState(mail.read(person.dir),null).pending,true);
    // The 15-minute checks, until the window that covers the first of them has been read.
    const checks=[];
    for(let at=now;checks.length<20;at+=15*MINUTE){
      const start=box.clock(),result=await mail.check(person.dir,person.db,box.fetcher,at,{clock:box.clock});
      checks.push({status:result.status,error:result.error,spent:box.clock()-start});
      if(!result.pending&&Date.parse(result.lastSuccessAt)>=now)break;
    }
    const state=mail.read(person.dir),filed=id=>state.events.filter(event=>event.messageId===id).length;
    assert.deepEqual({
      checks:[...new Set(checks.map(check=>check.status+' '+check.error))],caughtUp:!state.window&&Date.parse(state.lastSuccessAt)>=now,
      filed:Object.fromEntries(replies.map(({mail})=>[mail.id,filed(mail.id)])),jobs:Object.fromEntries(jobs.map(job=>[job.id,person.status(job.id)])),
    },{
      checks:['connected null'],caughtUp:true,
      filed:{'dunmore-reply':1,'birch-invite':1,'elm-receipt':1,'alder-receipt':1,'cedar-rejection':1,'dunmore-invite':1},
      jobs:{41:'applied',42:'interview',43:'rejected',44:'interview',45:'applied'},
    });
    assert.equal(new Set(state.events.map(event=>event.messageId)).size,state.events.length,'no message is filed twice');
    assert.equal(new Set(box.reads).size,box.reads.length,'no message is read twice');
    const asked=[...new Map(box.windows.map(window=>[window.after+'-'+window.before,[window.after,window.before]])).values()];
    assert.deepEqual(asked,[[kept.after,kept.before],[kept.before-1,Math.floor((now+15*MINUTE)/1000)+1]],'the kept window, then one from where it ended to the check that opened it');
    assert.equal(state.lastSuccessAt,new Date(asked[1][1]*1000).toISOString());
    assert.ok(checks.every(check=>check.spent<=42000),JSON.stringify(checks.map(check=>check.spent)));
    const kinds=Object.entries(Object.groupBy(box.calls,call=>call.kind)).map(([kind,rows])=>kind+' '+rows.length).join(', ');
    t.diagnostic(`backlog of ${other.length+replies.length} messages: ${checks.length} checks (${checks.map(check=>check.spent+' ms').join(', ')}), ${box.calls.length} Gmail calls (${kinds})`);
    // A check has 42 s; at 450 ms a Gmail call that is 93 calls, one of them the profile. The kept window takes the first
    // check. The three days take 144 calls: in the search stage two lists (100 a page) and a read of each of the 136
    // messages with the search words, in the thread stage five lists and a read of the one reply in a known thread. That
    // is two checks more.
    assert.deepEqual([checks.length,box.calls.length,box.reads.length],[3,154,138]);
    // The next check reads nothing already read and files nothing again.
    const events=state.events.length,reads=box.reads.length;
    const next=await mail.check(person.dir,person.db,box.fetcher,now+checks.length*15*MINUTE,{clock:box.clock});
    assert.deepEqual([next.status,mail.read(person.dir).events.length,box.reads.length],['connected',events,reads]);
  }finally{person.close();}
});

/** The words a check ends with when Gmail sent the profile or one message with no body. */
const UNREAD='The submission mailbox could not be read: Gmail sent an empty answer (HTTP 204). The next check tries again.';

test('a message whose full read answers with no body is not read: the check fails, keeps it queued, and the next check files it once',async()=>{
  const person=store([BIRCH]),last=Date.parse('2026-12-04T09:00:00.000Z');
  const invite=message('birch-invite','Interview invitation: Site Reliability Engineer at Birchfield Labs',last+5*MINUTE,
    {text:'Hi Avery,\n\nWe would like to invite you to interview for the Site Reliability Engineer role at Birchfield Labs.'});
  // Its first full read answers 204 with no body; every later one whole.
  const box=maskedMailbox([{mail:invite,keyword:true}],{empty:['birch-invite']});
  try{
    mail.write(person.dir,earlierState([],[],{lastSuccessAt:new Date(last).toISOString(),readerRevision:2}));
    const checks=[];
    for(const at of [last+15*MINUTE,last+30*MINUTE,last+45*MINUTE]){
      const result=await mail.check(person.dir,person.db,box.fetcher,at,{clock:box.clock}),state=mail.read(person.dir);
      checks.push({status:result.status,error:result.error,pending:result.pending,queued:(state.pendingIds||[]).map(row=>row.id),
        seen:state.seen.includes('birch-invite'),filed:state.events.filter(event=>event.messageId==='birch-invite').length});
    }
    assert.deepEqual({checks,reads:box.reads,job:person.status(42)},{checks:[
      {status:'unavailable',error:UNREAD,pending:true,queued:['birch-invite'],seen:false,filed:0},
      {status:'connected',error:null,pending:false,queued:[],seen:true,filed:1},
      {status:'connected',error:null,pending:false,queued:[],seen:true,filed:1}],
    reads:['birch-invite','birch-invite'],job:'interview'});
  }finally{person.close();}
});

test('a profile answered with no body is a mailbox that could not be read, never the wrong mailbox',async()=>{
  const person=store([LANTERN]),last=Date.parse('2026-12-04T09:00:00.000Z'),box=maskedMailbox([],{empty:['profile']});
  try{
    mail.write(person.dir,earlierState([],[],{lastSuccessAt:new Date(last).toISOString(),readerRevision:2}));
    const checks=[];
    for(const at of [last+15*MINUTE,last+30*MINUTE]){
      const from=box.calls.length,result=await mail.check(person.dir,person.db,box.fetcher,at,{clock:box.clock});
      checks.push({status:result.status,error:result.error,lastSuccessAt:result.lastSuccessAt,calls:box.calls.slice(from).map(call=>call.kind+' '+call.status)});
    }
    const end=Math.floor((last+30*MINUTE)/1000)+1;
    assert.deepEqual(checks,[
      {status:'unavailable',error:UNREAD,lastSuccessAt:new Date(last).toISOString(),calls:['profile 204']},
      {status:'connected',error:null,lastSuccessAt:new Date(end*1000).toISOString(),calls:['profile 200','search 204','recruiters 204','recruiters 204']}]);
  }finally{person.close();}
});
