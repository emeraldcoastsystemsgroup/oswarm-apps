/** CHANGE LOG
 * 16 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.0 (the coordinator, 2026-11-28: no job is approved unless its résumé and cover letter match the person's own record): approve() runs career-documents-check gate() as its last check, after the packet's digest and before the approval is recorded, for Apply for me and the person's own press (POST /apply-runs, POST /apply-batch and the put-backs of Answers to review all approve through it); a first failure puts the job in Generate again with the problems named (career-regenerate-routes queueBecause) and refuses the approval until the documents are new; documents written again that still fail are refused with Career's documents did not match your record: <problems>. The material of an approval also carries the packet's application.json (packetRecord). checkDocuments() runs the same gate on a job's packet before a job approved into Fill in several first starts.
 * 15 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.0, Apply for me: approve() takes who approved ({by}, 'apply-for-me' when the person's setting approved the job, kept on the run). refreshAnswers() gives a job approved into Fill in several, before its first start, the answers the person's Saved answers and record give its questions now (career-apply-packet withAnswers): the same packet is approved again with them, replacing the approval that never started, when they differ, so a job approved before the person's latest change keeps its packet and never types an answer they no longer give. POST /saved-answers also changes Apply for me ({revision, applyForMe}), with Undo, and GET /saved-answers answers what its last step did. The queue's routes are handed the material, the refresh and the busy check (answers-review engineBusy) for Apply for me's step in the career-apply-queue tick.
 * 14 | maintainer@emeraldcoastsystemsgroup.com | Career 1.79.1: Answers to review is handed each job's person view (career-apply-record-person forJobs, over the same profile, job row and Matching area an approval reads), so it settles from the person's own record what their jobs stopped on.
 * 13 | maintainer@emeraldcoastsystemsgroup.com | Career 1.79.0, Answers to review: its routes (lib/career-answers-review-routes.js: the page GET /answers-to-review-ui, GET /answers-to-review, POST /answers-to-review/refresh, /approve, /skip, /reopen) are mounted on this router with its signed-in wrapper and the approval, the material and the job's row, so an answer puts each job that stopped on it back in Fill in several exactly as an approval there does. POST /saved-answers also switches Answer written questions without my review ({revision, written:{auto}}), with Undo.
 * 7 | maintainer@emeraldcoastsystemsgroup.com | Lane APPLY-BATCH: Fill in several on my Chrome. The approval answers the form's site too ({site}), approve, bind, start, Go on, Career's writers and the job's row are exported, and the queue's routes (lib/career-apply-batch-routes.js: GET/POST /apply-batch, /advance, /pause, /go-on, /stop, /skip, /next, /clear) are mounted on this router with its signed-in wrapper, so each queued job is approved and started exactly as a single one.
 * 8 | maintainer@emeraldcoastsystemsgroup.com | 1.76.3 (Roger's Honeycomb run, 2026-11-25: approved before a Job Apply computer was chosen, the kernel refused the start and failed the run's ticket; Go on then failed with "a failed ticket has no phase to dispatch", Stop could not cancel it, and a new approval of the job was refused for a day): Go on on a run that never started, whose ticket has ended, binds a fresh ticket and starts the same approved input on it.
 * 6 | maintainer@emeraldcoastsystemsgroup.com | Lane APPLY-I: POST /saved-answers also changes How Career fills in a form ({revision, flags}: input, window, submit), with Undo; the packet reads the settings into task.flags.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | 1.72.0: the packet's Word résumé is the parse résumé, the one laid out for an employer's résumé parser: the packet's own Resume_Parse.docx when generation wrote it, else rendered from its application.json by docx_resume.py export-packet --kind parse (the same bytes every time). The executive Resume_ATS.docx stays a download and is no longer uploaded.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | 1.71.0 (lane APPLY-G): the job's row carries its company's engine and token and the posting's engine id, as Career's source recorded them, so a company page that embeds an engine's form is filled at that engine's own address.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | 1.70.0: POST /saved-answers also switches the two Attestations ({revision, attest}) and undoes the last change ({revision, undo}); the packet reads the switches into task.attest.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | 1.70.0: Go on starts an attempt that was published but whose start was refused, instead of refusing it as not paused.
 * 1 | maintainer@emeraldcoastsystemsgroup.com | 1.70.0 (Fill it in on my Chrome, design APPLY-ORBIT 5.1 to 5.4): the routes of an assisted application, every one the signed-in person's own. GET /apply-review/:postingId shows the exact packet (this job's Word and PDF résumé and its cover letter with their versions, the facts that may be typed, the résumé's roles with dates, education, the saved answers, the site and the stop at Review) and changes nothing. POST /apply-runs approves that exact packet and publishes its frozen input before any kernel call; /bind makes the career-apply ticket; /start starts the published attempt on executor orbit-apply-v1; /go-on publishes and starts the next attempt of a paused run while its approval lasts; /sync reads the kernel's record (career-apply-sync.js); /kept takes what the person's page read of the kernel's card route (GET /api/apply/cards `kept`, lane D) and writes it with Career's own writers. GET /apply-runs, /apply-runs/:id/receipt, /picture/:n and /confirmation read what was kept, each picture checked against its digest. GET and POST /saved-answers and the page GET /saved-answers-ui are Saved answers under Settings. A Word résumé is the packet's own Resume_ATS.docx when it has one, else rendered by docx_resume.py, which now gives the same bytes every time.
 * 9 | maintainer@emeraldcoastsystemsgroup.com | 1.76.14: the material of an application carries the generated cover letter's words (application.json generated.cover), for a site whose form takes the letter in a text box.
 * 10 | maintainer@emeraldcoastsystemsgroup.com | The smart build (design apply-smart-design-2026-11-26, 2.0 and 2.4): POST /saved-answers also changes What Career does by itself on an employer's site ({revision, help}: the five switches), with Undo; the packet reads the switches into task.assist. POST /apply-code is the lookup of one verification code in the person's own mailbox (lib/career-apply-codes.js), answered only to the kernel's own run of his approved application: a request without the kernel's mark, such as any browser's, is refused before anything is read.
 * 11 | maintainer@emeraldcoastsystemsgroup.com | 1.77.6: GET /didnt-go-through (lib/career-didnt-go-through.js), the signed-in person's own list of what Career tried to apply to and did not submit, for My jobs' Didn't go through tab, is mounted on this router; it is handed LIMITS.wall_ms, the longest one attempt runs, so a run past its approval and that limit is read as no longer on the computer. It reads only and changes nothing here.
 * 12 | maintainer@emeraldcoastsystemsgroup.com | Career 1.78.0 (design career-self-improving-applications-2026-11-27 parts 1 and 3): the material of an approval carries the answers the person's own record gives the questions their runs met (recordAnswers: career-apply-question-bank.js over career-apply-record-person.js), so the run answers them before asking; the job's row carries its place (location, lat, lon, remote) and generated_at. approve() takes the queue's shorter wait for the person ({waitMs}). POST /apply-runs/:id/record-answers takes the waiting cards the person's own page read for that run, keeps their questions and answers each one a rule of their record settles, for the page to give on the card in their own session (the kernel answers a card only there).
 * 17 | maintainer@emeraldcoastsystemsgroup.com | A newer approval now replaces a paused run (career-apply-runs REPLACED): Go on on a run a newer approval replaced (replacedBy) is refused with run_replaced and its words, before anything is published or started, so a page left open on the paused run cannot resume its old documents.
 * 18 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.7 (the sent-answers audit, 2026-11-28: an essay kept on one application was sent again on another without the owner's review): an approval's packet, the answers taken before a queued job's first start (refreshAnswers) and the record's answers for it carry a written or pay saved answer only for the jobs it was approved or typed for (a written one also every job while Answer written questions without my review is on; career-apply-written.js forJob), so no salary figure kept once is typed on the next form.
 * 19 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.8 (the owner, 2026-11-28, Zone 5 Technologies' four questions his record answers): POST /apply-settle (lib/career-apply-settle.js), the answer the person's own record gives a question their assisted application run meets, asked by the kernel's own run while the form is open (the route the manifest declares as applyCardSettle), answered only to that run: a request without the kernel's mark, such as any browser's, is refused before anything is read. It reads the job's person view with the same profile, job row and Matching area an approval reads.
 * 20 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.9: the job's row also carries its posting's city and state, its words (at most 200,000 characters) and its listed pay (salary minimum, maximum, currency, unit, the employer's words and where they came from), so the record's answer to a pay question is the one best practice gives from the range the employer lists (career-apply-record-person job.pay, career-apply-salary.js).
 * 21 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.10: the queue's routes are handed questionsHeld (career-answers-review-routes heldJobs over the same person views Answers to review settles with), so Apply for me's step chooses again a job that ended while it waited for an answer once no question on Answers to review holds it (career-apply-for-me-ends.js). The person views are one function for both.
 * 22 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.11: every approval (POST /apply-runs, the fill-in queue's, Apply for me's, Answers to review's put-backs and the answers taken before a queued job's first start) hands career-apply-runs the person's job rows, fill-in queue and this log (roomFor: didn't-go-through jobRows, apply-batch.json's run ids), so a new run that would take apply-runs.json past 500 first moves old finished runs of applied or ended jobs to the person's archive instead of being refused "Assisted application history is full.". GET /apply-runs lists a job's runs with its archived ones (?postingId=) and the newest runs with the archive when it must (career-apply-runs listed, recent); a run's receipt, pictures and confirmation are read from either (career-apply-runs find).
 * 23 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.15 (the quality plan of 2026-11-30, item 1): Applications paused (career-apply-paused.js). While it is on, approve() refuses every approval with its words (409 applications_paused) before anything is read: the person's own POST /apply-runs, Fill in several's, Apply for me's and Answers to review's put-backs all approve through it; start() and Go on refuse too, so no approved job is started by anyone or anything. POST /saved-answers also switches it ({revision, paused:{on}}), with Undo. POST /apply-settle reads only and writes nothing (career-apply-settle.js): the kernel asks it as a read, so it never waits on, or meets, a Career run that holds the person's store; what it kept before is kept when the run's end is read (career-apply-sync.js).
 * 24 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.16 (the quality plan of 2026-11-30, item 7): the router also mounts GET /apply-quality, the quality panel's figures on My jobs (career-apply-quality.js register). Nothing else here changed.
 * 25 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.17 (the quality plan of 2026-11-30, item 4, AI question analysis): every approval (a job approved here, by Fill in several or put back by Answers to review) also asks Career's specialist, in the background, to read the person's record for the questions forms ask that nothing they recorded settles at that job (career-answers-review-routes readForApproval: at most six, never while another Career run of theirs holds their store), so the next packet carries what the reading found before the form opens; a failure is logged and the approval stands. Where a direct answer the reading gave while the form was open came from (why, rule analysis-direct) is the reading's own words.
 * 26 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.39 (CHANGELOG.md 274; the owner on production, 2026-12-04: Approve and start said "Career is writing them again now; approve it once they are new" on every press and nothing was written again): a refusal that wrote first is answered 200 {ok:false, refused:true, error, code, documents}, because the kernel publishes none of a Career request's store writes when the request answers 400 or above (crates/host-process/src/host/career.rs). That is the documents check's refusals on POST /apply-runs, whose sentence now names the job (documentsCheck.said, documents.job), and a start refused after Go on bound a ticket or published the next attempt (startAfterWrite). The wrapper's words for a failure it does not know no longer say the approval is kept: nothing of that request is.
 * 27 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.40 (CHANGELOG.md 275; the owner, 2026-12-04: "it opens like 10 jobs in 10 tabs. some of them are no longer there. if they are no longer there then we should archive the job or classify it as closed"): every approval (the person's own Approve and start, Fill in several, Apply for me, Answers to review's put-back: all go through approveAndRead) first has Career read the employer's posting (lib/career-posting-check.js), once the packet is the one reviewed and before the documents check writes anything. A posting the site answers as gone is refused with posting_closed, answered under 400 because the refusal moved the job to Removed; POST /apply-runs says it with the job's name. A read that could not tell changes nothing, and the approval's answer carries posting {read:'unread', said} for the screen. A list of approvals hands in its shared allowance of time for these reads (options.postingAllowance, lib/career-apply-batch-routes.js).
 * 28 | maintainer@emeraldcoastsystemsgroup.com | Refuse approve(), start(), and goOn() for unapplied postings older than 60 days using career-job-age.js.
 * 29 | maintainer@emeraldcoastsystemsgroup.com | Career 1.81.1: supply resumeRtf on every approval packet from Resume_Parse.rtf when present beside the packet, else synthesize deterministic valid {\rtf1...} bytes on the fly from application.json via career-resume-rtf.js.
 * 30 | maintainer@emeraldcoastsystemsgroup.com | Career 1.81.2: treat corpus postings already closed nightly (active = 0) as posting_closed (kept, Moved to Removed) with no second site read in approve(), start(), and goOn(); verify open/closed posting status inside goOn() (both direct and batch) so resumed runs whose posting closed stop without reopening tabs; forward `missing` on profile_incomplete, expose record contact on savedView(), and add POST /apply-contact to save validated name/email via `resume base-patch` and queue document regeneration cleanly.
 * 31 | maintainer@emeraldcoastsystemsgroup.com | Career 1.81.3: stamp and serve today's submission date on unsubmitted cover letters across material(), approve(), checkDocuments(), and refreshAnswers() via career-cover-letter.js without modifying tailored résumés or invoking any LLM, and expose resumeGeneratedAt and coverLetterDate on review packets.
 * 32 | maintainer@emeraldcoastsystemsgroup.com | Career 1.82.0: mount POST /apply-verify-link (lib/career-apply-verify-link.js) for owner-scoped Workday account-verification link lookup and *.myworkdayjobs.com pre-activation from Gmail.
 * 33 | maintainer@emeraldcoastsystemsgroup.com | Career 1.82.2: forward persisted `resolvedFormUrl` from `job-board-state.json` into `material()` so redirected ATS postings open on their real ATS origin, and refuse approving a second posting that duplicates an already-applied requisition (`company_id` + `ats_job_id` or exact URL).
 * 34 | maintainer@emeraldcoastsystemsgroup.com | Career 1.82.15 (the queue paused itself twice on 2026-12-11, "Career could not start the next job": GovCIO's and Leonardo DRS's runs carried a ticket an earlier pause or a kernel restart had left awaiting a person, and the kernel refused their start as deny_tier): a first start refused as deny_tier binds one fresh ticket and starts the same approved bytes on it; a second refusal is the run's, as before.
 * 35 | maintainer@emeraldcoastsystemsgroup.com | Career 1.82.18 (the queue paused itself again on 2026-12-11, "Career could not start the next job": Coinbase's ticket was bound before an Orbit restart, which failed it, and its start answered "a failed ticket has no phase to dispatch"): a first start whose ticket has already ended binds one fresh ticket and starts the same approved bytes on it; a ticket that cannot be read is started as before.
 */
'use strict';
const {Router}=require('express'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {createChildLogger}=require('@/shared/logger');
const queue=require('./career-submission-queue'),drafts=require('./career-application-draft'),docx=require('./career-docx-export');
const packet=require('./career-apply-packet'),runs=require('./career-apply-runs'),answers=require('./career-apply-answers'),applySync=require('./career-apply-sync'),codes=require('./career-apply-codes');
const batchRoutes=require('./career-apply-batch-routes'),didntGoThrough=require('./career-didnt-go-through');
const questionBank=require('./career-apply-question-bank'),recordPerson=require('./career-apply-record-person'),forMeStep=require('./career-apply-for-me-step');
const written=require('./career-apply-written');
const {readJobSearchScope}=require('../routes/career-search-scope');
const {callerSub,userPaths,openUserDb}=require('../routes/career-user-store');
const {loadAutofillProfile}=require('../routes/career-autofill-routes');
const {resolveContainedRegularFile}=require('../routes/career-resume-preview');
const {registerCareerAuthorization}=require('../routes/career-authorization');
const {runCareerCliAwait}=require('../routes/career-engine-dispatch');
const {createCareerToolFileHandler}=require('../routes/career-surface-routes');
const answersReview=require('./career-answers-review-routes'),documentsCheck=require('./career-documents-check'),regenRoutes=require('./career-regenerate-routes');
const applyQuality=require('./career-apply-quality');
const settleLive=require('./career-apply-settle'),batch=require('./career-apply-batch'),paused=require('./career-apply-paused'),rules=require('./career-apply-record-rules');
const analysis=require('./career-answers-analysis'),postingCheck=require('./career-posting-check'),jobAge=require('./career-job-age'),resumeRtf=require('./career-resume-rtf');
const board=require('./career-board-state'),turn=require('./career-documents-turn'),coverLetter=require('./career-cover-letter');
const verifyLink=require('./career-apply-verify-link');
const logger=createChildLogger({module:'career-apply-routes'});
const DONE=['applied','interview','offer','rejected'],MAX_DOCUMENT=350000,MAX_RECORD=4*1024*1024;
const LIMITS={wall_ms:2*60*60*1000,output_tokens:16000,artifact_bytes:12*1024*1024};
const PROMPT='Run only the approved browser-task.json form run on the person’s own Chrome. Enter only the approved values, stop at the employer’s Review page and never press Submit.';
const fail=(code,message,status=409)=>{throw new queue.SubmissionError(code,message,status);};
/** Close a confirmed-inactive or employer-gone posting before approving/starting/resuming, keeping store writes and stopping the run when supplied. */
async function closeOrGate(sub,dir,row,postingFn,onClose){
 if(!row||DONE.includes(row.status))return null;
 if(!row.active){
  postingCheck.close(sub,dir,row.id,Date.now());
  onClose?.(row);
  const error=new queue.SubmissionError('posting_closed',postingCheck.CLOSED,409);error.kept=true;throw error;
 }
 if(!postingFn)return null;
 try{return await postingFn(row);}
 catch(error){if(error?.code==='posting_closed')onClose?.(row);throw error;}
}

function contained(name,dir,limit=MAX_DOCUMENT){
 const file=typeof name==='string'&&name&&resolveContainedRegularFile(name,dir);if(!file)return null;
 const stat=fs.lstatSync(file);if(stat.nlink!==1||stat.size>limit)fail('packet_unavailable','An application document exceeds the size Career can send to your computer.');
 return fs.readFileSync(file);
}
function json(name,dir){const bytes=contained(name,dir,MAX_RECORD);if(!bytes)return null;try{return JSON.parse(bytes.toString('utf8'));}catch{fail('record_unreadable','Your record could not be read.',503);}}
/** This job's Word résumé for upload forms: the packet's own Resume_Parse.docx (what Download gives as Resume (for upload)), else a render of its application.json. */
async function wordResume(folder,dir){
 const own=contained(path.join(folder,'Resume_Parse.docx'),dir);if(own)return own;
 const source=resolveContainedRegularFile(path.join(folder,'application.json'),dir);
 if(!source)fail('packet_unavailable','This job’s Word résumé is unavailable. Generate the documents again.');
 return (await docx.renderPacketArtifact({packetJsonPath:source,kind:'parse',format:'docx'})).bytes;
}
/** This job's RTF résumé for Autofill with Resume: the packet's own Resume_Parse.rtf when present, else synthesized deterministically from application.json. */
function rtfResume(folder,dir,record,careerDb){
 const own=contained(path.join(folder,resumeRtf.FILE_NAME),dir);
 if(own&&own.subarray(0,5).equals(Buffer.from('{\\rtf')))return own;
 return resumeRtf.fromPacket(record||{},careerDb||{});
}
function postingRow(sub,id){
 if(!Number.isSafeInteger(id)||id<1)fail('invalid_posting','Select one job.',400);
 const db=openUserDb(sub);if(!db)fail('no_data','Prepare an application first.',404);
 try{return db.prepare(`SELECT p.id,p.company_id AS companyId,p.title,p.url,p.active,p.posted_date,p.posted_at,p.first_seen_at,p.ats_job_id AS atsJobId,p.location,p.lat,p.lon,p.remote,c.name AS company,c.ats_type AS atsType,c.ats_token AS atsToken,s.status,s.applied_at,s.resume_path,s.cover_path,s.generated_at,
  p.city AS jobCity,p.state AS jobState,substr(p.description,1,200000) AS description,p.salary_min AS salaryMin,p.salary_max AS salaryMax,p.salary_currency AS salaryCurrency,
  p.salary_period AS salaryPeriod,p.salary_raw AS salaryRaw,p.salary_source AS salarySource
  FROM user_signals s JOIN corpus.postings_corpus p ON p.id=s.posting_id JOIN corpus.companies c ON c.id=p.company_id WHERE s.posting_id=?`).get(id);}finally{db.close();}
}
function duplicateSubmittedRow(sub,posting){
 if(!posting?.companyId)return null;
 const atsId=String(posting.atsJobId||'').trim(),url=String(posting.url||'').trim();
 if(!atsId&&!url)return null;
 const db=openUserDb(sub);if(!db)return null;
 try{return db.prepare(`SELECT s.posting_id AS id FROM user_signals s JOIN corpus.postings_corpus p ON p.id=s.posting_id
  WHERE s.posting_id<>? AND s.status IN ('applied','interview','offer') AND p.company_id=?
  AND ((?<>'' AND p.ats_job_id=?) OR (?<>'' AND p.url=?)) LIMIT 1`).get(posting.id,posting.companyId,atsId,atsId,url,url)||null;}
 catch{return null;}
 finally{db.close();}
}
/**
 * @description Everything one approval covers, read by the server from the person's own store: never from the page.
 * @param {string} sub The signed-in person. @param {number} id The job. @returns {Promise<object>} material for career-apply-packet build().
 */
async function material(sub,id){
 const posting=postingRow(sub,id);
 if(!posting||!posting.active)fail('posting_unavailable','This employer posting is unavailable.');
 if(DONE.includes(posting.status)||duplicateSubmittedRow(sub,posting))fail('already_submitted','This application is already recorded.');
 const {userDir}=userPaths(sub);drafts.assertReady(userDir,id,{status:posting.status,has_resume:!!posting.resume_path,has_cover:!!posting.cover_path});
 const resumePdf=contained(posting.resume_path,userDir);if(!resumePdf)fail('packet_unavailable','Generate and review both the résumé and cover letter first.');
 const folder=path.dirname(resolveContainedRegularFile(posting.resume_path,userDir)),record=json(path.join(folder,'application.json'),userDir);
 const saved=answers.read(userDir),profile=await loadAutofillProfile(sub),careerDb=json(path.join(userDir,'career_db.json'),userDir)||{};
 const rawCoverPdf=posting.cover_path?contained(posting.cover_path,userDir):null,savedJob=board.readBoardState(userDir).jobs[id]||null;
 const effectivePosting=savedJob?.resolvedFormUrl?{...posting,resolvedFormUrl:savedJob.resolvedFormUrl}:posting;
 const madeMs=turn.madeAt(posting,savedJob),resumeGeneratedAt=Number.isFinite(madeMs)?new Date(madeMs).toISOString():(posting.generated_at||null);
 const ensured=(rawCoverPdf||record?.generated?.cover)?coverLetter.ensureCurrentCoverLetter({folder,row:posting,receipt:savedJob,record,careerDb,persist:false}):null;
 const cover=ensured?ensured.cover:(record?.generated?.cover||null);
 return {posting:effectivePosting,folder,profile,standing:answers.standingFacts(saved),answers:written.forJob(saved,posting.id,posting.company||''),careerDb,resume:record?.generated?.resume||{},cover,
  attest:saved.attest,flags:saved.flags,help:saved.help,recordAnswers:recordAnswers(userDir,{profile,saved,careerDb,cover,posting:effectivePosting}),
  resumeDocx:await wordResume(folder,userDir),resumeRtf:rtfResume(folder,userDir,record,careerDb),resumePdf,coverPdf:rawCoverPdf?ensured.pdf:null,
  packetRecord:record||{},resumeGeneratedAt,coverLetterDate:rawCoverPdf?ensured.dateWords:null};
}
/** @description The person's Matching area, or none when it is missing or cannot be read. @param {string} dir @returns {object|null} */
function homeOf(dir){try{return readJobSearchScope(dir);}catch(error){logger.error({err:error},'matching area unreadable for answers from the record');return null;}}
/**
 * @description The answers the person's own record gives the questions their runs met (career-apply-question-bank.js), for
 * this job's packet. A bank that cannot be read gives none and is logged: the approval goes on with Saved answers alone.
 * @returns {object[]} [{id, text, value, rule}]
 */
function recordAnswers(dir,{profile,saved,careerDb,cover,posting}){
 try{
  // A written or pay answer is the record's only for the jobs it was given or approved for (career-apply-written.js).
  const mine=written.forJob(saved,posting?.id,posting?.company||''),person=recordPerson.view({profile,standing:saved.standing,saved:mine,attest:saved.attest,careerDb,cover,posting,home:homeOf(dir)});
  return questionBank.answersFor(dir,person,new Set(mine.map(item=>item.id)));
 }catch(error){logger.error({err:error,postingId:posting?.id},'answers from the record unavailable for this packet');return [];}
}
/** Career's own writers for a run: the main résumé's revision-checked edit, the application's row, the job's folder, and where a record answer came from. */
function writers(ctx,sub,dir,run){
 return {
  folder:()=>{try{const row=postingRow(sub,run.postingId),file=row&&resolveContainedRegularFile(row.resume_path,dir);return file?path.dirname(file):null;}
   catch(error){logger.error({err:error,postingId:run.postingId},'apply receipt folder unavailable');return null;}},
  month:async edit=>{
   const file=path.join(dir,'career_db.json'),revision=crypto.createHash('sha256').update(fs.readFileSync(file,'utf8')).digest('hex');
   const result=await runCareerCliAwait(ctx.pool,sub,['resume','base-patch'],{CH_RESUME_DOC:JSON.stringify({revision,edits:[edit]})});
   const start=String(result.out||'').indexOf('{');let parsed=null;try{parsed=start>=0?JSON.parse(String(result.out).slice(start)):null;}catch(error){logger.error({err:error},'apply month write answer unreadable');}
   if(parsed?.ok!==true||!result.ok)logger.error({postingId:run.postingId,error:parsed?.error||result.err},'apply month write refused');
   return parsed?.ok===true&&result.ok===true;
  },
  // Where the record's answer to a question came from (a pay answer's range, the record line a reading quoted), in its own words, for Answers to review.
  why:async(text,rule)=>{
   try{const person=await recordPerson.forJob(sub,dir,run.postingId,{profile:loadAutofillProfile,posting:postingRow,home:homeOf});
    if(rule===analysis.RULE)return analysis.reader(dir).direct({text,options:[]},person)?.why||'';
    const found=rules.settle(text,[],person);
    return found?.rule===rule&&typeof found.why==='string'?found.why:'';}
   catch(error){logger.error({err:error,postingId:run.postingId},'where a record answer came from was not read');return '';}
  },
  recordSubmitted:async(saved,confirmation)=>{
   const db=openUserDb(sub,false);if(!db)throw Error('Career store unavailable');
   try{if(!db.prepare('SELECT posting_id FROM user_signals WHERE posting_id=?').get(saved.postingId))throw Error('Original application row unavailable');
    db.prepare(`UPDATE user_signals SET status=CASE WHEN status IN ('interview','offer','rejected') THEN status ELSE 'applied' END,
     applied_at=COALESCE(applied_at,?),application_source='verified-submission',application_task_id=?,confirmation_path=? WHERE posting_id=?`).run(saved.submittedAt,saved.workId,confirmation,saved.postingId);}
   finally{db.close();}
  }};
}
const isId=value=>/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value||'');
/**
 * @description What a new run's approval reads to tell which old runs may move to the person's archive (career-apply-runs
 * makeRoom): their own job rows (status, and whether the posting is open), the runs their fill-in queue names, and this log.
 * @param {string} sub @param {string} dir @returns {{rows:(ids:number[])=>Map<number,object>,queued:()=>Set<string>,log:object}}
 */
const roomFor=(sub,dir)=>({rows:ids=>didntGoThrough.jobRows(sub,ids),queued:()=>new Set((batch.read(dir)?.entries||[]).map(entry=>entry.runId)),log:logger});
/**
 * @description Approve one job's exact packet: the digest the person reviewed must be the packet as it is now. Publishes
 * the first attempt's frozen input; starts nothing. by: 'apply-for-me' when the person's Apply for me setting approves it.
 * Refused with its words while Applications paused is on (career-apply-paused.js). posting: the check of the employer's
 * posting (career-posting-check.js gate), made once the packet is the one reviewed and before anything is written: it
 * refuses a posting the employer's site no longer serves, and what it could not read goes back with the approval.
 * @returns {Promise<object>} {ok, deduped, run, site, posting?}
 */
async function approve(dir,sub,body,{waitMs,by,posting}={}){
 if(Object.keys(body||{}).some(key=>!['postingId','packetDigest','approved'].includes(key)))fail('invalid_request','Only the job and the exact packet you reviewed are accepted.',400);
 // Applications paused: no job is approved, by the person or anything of Career's, before anything else is read.
 paused.assertOff(dir);
 const id=Number(body?.postingId),pre=postingRow(sub,id);
 if(pre&&!pre.active&&!DONE.includes(pre.status))await closeOrGate(sub,dir,pre,null);
 const found=await material(sub,id);
 if(jobAge.isArchivedByAge(found.posting))fail(jobAge.ARCHIVED_BY_AGE_CODE,jobAge.ARCHIVED_BY_AGE_MESSAGE,410);
 const built=packet.build(found);
 if(body.approved!==true||body.packetDigest!==built.packetDigest)fail('packet_review_required','Review this job, its documents and the facts Career may type before approving.',428);
 // Before any document is written again for it: the employer's site still serves the posting, by Career's own read.
 const read=posting?await posting(found.posting):null;
 if(found.posting.cover_path)coverLetter.ensureCurrentCoverLetter({folder:found.folder,row:found.posting,receipt:board.readBoardState(dir).jobs[id]||null,record:found.packetRecord,careerDb:found.careerDb,persist:true});
 // The last check before the approval is recorded: the résumé and cover letter match the person's own record.
 await documentsCheck.gate({dir,row:found.posting,folder:found.folder,record:found.packetRecord,careerDb:found.careerDb,regenerate:rewriter(sub,dir)});
 const {run,deduped}=runs.approve(dir,built,found.posting,Date.now(),{by,room:roomFor(sub,dir)});
 if(!run.attempts.length)runs.publish(dir,run.id,packet.input({id:run.id,attempt:1,expiresAt:Date.parse(run.expiresAt),task:built.task,waitMs}));
 return {ok:true,deduped,run:runs.publicRun(runs.get(dir,run.id)),site:{id:built.site.id,name:built.site.name},...(read?.said?{posting:read}:{})};
}
/** @description Generate again for documents that did not match the person's record, with the problems named. */
const rewriter=(sub,dir)=>(ids,because)=>regenRoutes.queueBecause(sub,dir,ids,because);
/**
 * @description The check every approval runs last (career-documents-check gate), on the packet a job has now, before a
 * job approved into Fill in several first starts. @param {string} dir @param {string} sub @param {number} id The job.
 * @returns {Promise<void>} Throws the refusal when its documents do not match the person's record.
 */
async function checkDocuments(dir,sub,id){
 const row=postingRow(sub,id),file=row?.resume_path&&resolveContainedRegularFile(row.resume_path,dir);if(!file)return;
 const folder=path.dirname(file),record=json(path.join(folder,'application.json'),dir)||{},careerDb=json(path.join(dir,'career_db.json'),dir)||{};
 if(row.cover_path)coverLetter.ensureCurrentCoverLetter({folder,row,receipt:board.readBoardState(dir).jobs[id]||null,record,careerDb,persist:true});
 await documentsCheck.gate({dir,row,folder,record,careerDb,regenerate:rewriter(sub,dir)});
}
/** @description The letter Career wrote for a job (its packet's application.json), or null when it cannot be read. */
function letterOf(sub,dir,posting){
 try{const file=resolveContainedRegularFile(posting.resume_path,dir);return file?json(path.join(path.dirname(file),'application.json'),dir)?.generated?.cover||null:null;}
 catch(error){logger.error({err:error,postingId:posting.id},'letter unreadable for the answers now');return null;}
}
/**
 * @description Before a job approved into Fill in several first starts: its approved packet with the answers the person's
 * Saved answers and record give its questions now. Everything else stays as approved (career-apply-packet withAnswers).
 * When they are the answers it was approved with nothing changes; else the same packet is approved again with them, under
 * the same approver, which replaces the approval that never started. @param {string} dir @param {string} sub
 * @param {string} id The run. @returns {Promise<object|null>} The new run (publicRun), or null when nothing changed.
 */
async function refreshAnswers(dir,sub,id){
 const run=runs.get(dir,id);if(run.status!=='approved'||run.attempts.length!==1||run.attempts[0].workId)return null;
 const input=runs.snapshot(dir,id,1),posting=postingRow(sub,run.postingId);if(!posting)return null;
 const saved=answers.read(dir),profile=await loadAutofillProfile(sub),careerDb=json(path.join(dir,'career_db.json'),dir)||{};
 const resumeFile=posting.resume_path&&resolveContainedRegularFile(posting.resume_path,dir),folder=resumeFile?path.dirname(resumeFile):null;
 const receipt=board.readBoardState(dir).jobs[run.postingId]||null;
 let baseTask=input.task,cover=letterOf(sub,dir,posting);
 if(folder&&posting.cover_path&&coverLetter.needsDateRefresh({folder,row:posting,receipt})){
  const ensured=coverLetter.ensureCurrentCoverLetter({folder,row:posting,receipt,record:json(path.join(folder,'application.json'),dir),careerDb,persist:true});
  cover=ensured.cover||cover;
  baseTask={...baseTask,documents:(baseTask.documents||[]).map(doc=>doc.id==='cover-pdf'?{...doc,sha256:queue.digest(ensured.pdf),base64:ensured.pdf.toString('base64')}:doc)};
 }
 const now=packet.withAnswers(baseTask,{answers:written.forJob(saved,run.postingId,posting.company||''),recordAnswers:recordAnswers(dir,{profile,saved,careerDb,cover,posting})});
 if(now.packetDigest===run.packetDigest)return null;
 const {run:next}=runs.approve(dir,{task:now.task,site:{id:run.site},links:run.links,packetDigest:now.packetDigest},{title:run.title,company:run.company},Date.now(),{by:run.approvedBy,again:'answers',room:roomFor(sub,dir)});
 runs.publish(dir,next.id,packet.input({id:next.id,attempt:1,expiresAt:Date.parse(next.expiresAt),task:now.task,waitMs:input.bounds?.waitMs}));
 logger.info({postingId:run.postingId,replaced:run.id,run:next.id},'approved again with the answers as they are now');
 return runs.publicRun(runs.get(dir,next.id));
}
/** @description Bind the run's own career-apply ticket; making it starts nothing. @returns {Promise<object>} */
async function bind(dir,id,tickets,sub){
 const run=runs.get(dir,id);if(run.nativeTicketId)return {ok:true,run:runs.publicRun(run)};
 if(Date.parse(run.expiresAt)<=Date.now())fail('approval_expired','This approval ended. Review the application again.');
 const ticket=await tickets.createTicket({ticketType:'career-apply',ownerSub:sub}),ticketId=ticket?.ticketId||ticket?.id;
 if(!isId(ticketId))fail('ticket_unavailable','The application ticket was not created.',503);
 return {ok:true,run:runs.publicRun(runs.update(dir,id,{nativeTicketId:ticketId}))};
}
/**
 * @description Start the run's latest published attempt with its byte-identical input. An attempt already started is
 * never started again; a lost acknowledgement retries the same bytes. Nothing starts while Applications paused is on.
 * @returns {Promise<object>}
 */
/** Refuse starting or resuming an unapplied posting that has crossed the 60-day archive limit. */
function assertNotArchivedByAge(sub,postingId){
 if(!sub||!Number.isSafeInteger(postingId)||postingId<1)return;
 const row=postingRow(sub,postingId);
 if(row&&jobAge.isArchivedByAge(row))fail(jobAge.ARCHIVED_BY_AGE_CODE,jobAge.ARCHIVED_BY_AGE_MESSAGE,410);
}
async function start(dir,id,tickets,sub,{rebound=false}={}){
 const run=runs.get(dir,id),attempt=run.attempts.at(-1);
 if(!attempt?.workId){
  paused.assertOff(dir);assertNotArchivedByAge(sub,run.postingId);
  const row=Number.isSafeInteger(run.postingId)&&run.postingId>=1?postingRow(sub,run.postingId):null;
  await closeOrGate(sub,dir,row,null,r=>runs.update(dir,id,{status:'stopped',reason:postingCheck.said(r.title)}));
 }
 if(!attempt)fail('input_unavailable','The approved input is unavailable.');
 if(attempt.workId||['submitted','stopped','not_seen'].includes(run.status))return {ok:true,run:runs.publicRun(run)};
 if(!run.nativeTicketId)fail('ticket_not_bound','Save the application ticket before starting.');
 if(Date.parse(run.expiresAt)<=Date.now())fail('approval_expired','This approval ended. Review the application again.');
 // A ticket that ended before its first start (an Orbit restart fails the tickets bound to that computer: Coinbase's
 // queue start, 2026-12-11, "a failed ticket has no phase to dispatch") gets one fresh ticket for the same approved bytes.
 if(!rebound&&await ticketEnded(tickets,run.nativeTicketId)){runs.update(dir,id,{nativeTicketId:null});await bind(dir,id,tickets,sub);return start(dir,id,tickets,sub,{rebound:true});}
 const bytes=Buffer.from(JSON.stringify(runs.snapshot(dir,id,attempt.n)));let started;
 try{started=await tickets.startTicket(run.nativeTicketId,{executor:applySync.EXECUTOR,prompt:PROMPT,
  files:[{path:'browser-task.json',digest:[...Buffer.from(queue.digest(bytes),'hex')],bytes:[...bytes]}],limits:LIMITS});}
 catch(error){
  if(error?.code==='apply_device_unavailable')fail('apply_device_unavailable',String(error.message||'')||'Your chosen Job Apply device is unavailable.');
  // A first start the kernel refuses as another tier (its ticket left awaiting a person by an earlier pause or a
  // restart: GovCIO's and Leonardo DRS's queue starts, 2026-12-11) gets one fresh ticket for the same approved bytes.
  if(error?.code==='deny_tier'&&!rebound&&!attempt.workId){runs.update(dir,id,{nativeTicketId:null});await bind(dir,id,tickets,sub);return start(dir,id,tickets,sub,{rebound:true});}
  throw error;
 }
 const workId=started?.envelope?.id;if(!isId(workId))fail('dispatch_unavailable','Check this application before starting again; the start was not acknowledged.',503);
 return {ok:true,run:runs.publicRun(runs.update(dir,id,{attemptWork:{n:attempt.n,workId},status:'queued',reason:'',live:null}))};
}
/**
 * @description Whether a run's ticket has ended in the kernel (failed, cancelled or completed), so nothing can be
 * dispatched on it again. A ticket that cannot be read is taken as not ended. @param {object} tickets The ticket port.
 * @param {string} id The ticket. @returns {Promise<boolean>}
 */
async function ticketEnded(tickets,id){
 if(typeof tickets?.getTicket!=='function')return false;
 let ticket;try{ticket=await tickets.getTicket(id);}catch(error){logger.error({err:error,ticketId:id},'apply run ticket read failed');return false;}
 return ['failed','cancelled','completed'].includes(String(ticket?.status||ticket?.state||''));
}
/** What Go on says on a run a newer approval of its job replaced (career-apply-runs REPLACED). */
const REPLACED_RUN='This application was replaced by a newer approval of the job, so it cannot go on. Nothing was submitted. Open the job again to go on with the newer approval.';
/**
 * @description Go on: a paused run (or one whose computer stopped) starts its next attempt over the same approved task,
 * while the approval lasts; an attempt published but not started (its start was refused) is started as it is. Nothing was submitted, so the next attempt only reads and enters again.
 * A run a newer approval replaced never goes on: its documents are not the ones approved last, and none goes on while
 * Applications paused is on. @returns {Promise<object>}
 */
async function goOn(dir,id,tickets,sub,{posting}={}){
 const run=runs.get(dir,id),last=run.attempts.at(-1);
 if(run.replacedBy)fail('run_replaced',REPLACED_RUN);
 paused.assertOff(dir);
 assertNotArchivedByAge(sub,run.postingId);
 const fresh=Boolean(last&&!last.workId&&run.status==='approved');
 if(!fresh&&(!['paused','failed'].includes(run.status)||!last?.workId))fail('run_not_paused','This application is not paused.');
 if(Date.parse(run.expiresAt)<=Date.now())fail('approval_expired','This approval ended. Review the application again.');
 const row=Number.isSafeInteger(run.postingId)&&run.postingId>=1?postingRow(sub,run.postingId):null;
 await closeOrGate(sub,dir,row,posting,r=>runs.update(dir,id,{status:'stopped',reason:postingCheck.said(r.title)}));
 if(fresh){
  // A refused start (no Job Apply computer chosen) fails the run's ticket in the kernel: a fresh ticket carries the same approved input.
  if(run.nativeTicketId&&await ticketEnded(tickets,run.nativeTicketId)){runs.update(dir,id,{nativeTicketId:null});await bind(dir,id,tickets,sub);return startAfterWrite(dir,id,tickets,sub);}
  return start(dir,id,tickets,sub);
 }
 const {requestDigest,...bound}=runs.snapshot(dir,id,last.n),next={...bound,attempt:last.n+1};
 runs.publish(dir,id,{...next,requestDigest:queue.jsonDigest(next)});runs.update(dir,id,{status:'approved',reason:''});
 return startAfterWrite(dir,id,tickets,sub);
}
/**
 * @description Start a run after this request already wrote for it (a fresh ticket bound, or its next attempt published).
 * A start Career refuses then is marked `kept`, so the route answers under 400 and what was written stays: the kernel
 * drops every store write of a request answered 400 or above, and each Go on would bind another ticket for nothing.
 * @returns {Promise<object>}
 */
async function startAfterWrite(dir,id,tickets,sub){
 try{return await start(dir,id,tickets,sub);}
 catch(error){if(error instanceof queue.SubmissionError)error.kept=true;throw error;}
}
function kept(dir,name){
 const file=typeof name==='string'&&resolveContainedRegularFile(path.join(dir,name),dir);
 if(!file||fs.lstatSync(file).nlink!==1)fail('evidence_unavailable','That record is not kept.',404);return file;
}
function sendPicture(res,dir,name,hash){
 const file=kept(dir,name);if(queue.digest(fs.readFileSync(file))!==hash)fail('evidence_changed','This picture changed after Career kept it.');
 res.type('png').sendFile(file);
}
/**
 * @description What an assisted application kept, read only: the run list (a job's runs with its archived ones, or the
 * newest 100), and one run's receipt, pictures and employer's confirmation, from apply-runs.json or the archive.
 * @param {import('express').Router} router @param {Function} run The signed-in wrapper. @returns {void}
 */
function registerEvidence(router,run){
 router.get('/apply-runs',run(async(req,res,_sub,dir)=>{
  const postingId=req.query?.postingId===undefined?null:Number(req.query.postingId);
  res.json({runs:(postingId===null?runs.recent(dir,100,logger):runs.listed(dir,postingId,logger)).slice(0,100).map(runs.publicRun)});
 }));
 router.get('/apply-runs/:id/receipt',run(async(req,res,_sub,dir)=>{
  const saved=runs.find(dir,req.params.id,logger);if(!saved.receiptFile)fail('receipt_unavailable','Nothing has been recorded for this application yet.',404);
  const receipt=JSON.parse(fs.readFileSync(kept(dir,saved.receiptFile),'utf8'));if(receipt?.runId!==saved.id)fail('evidence_changed','This receipt changed.');res.json(receipt);
 }));
 router.get('/apply-runs/:id/picture/:attempt/:n',run(async(req,res,_sub,dir)=>{
  const saved=runs.find(dir,req.params.id,logger),picture=(saved.pictures||[]).find(item=>item.attempt===Number(req.params.attempt)&&item.n===Number(req.params.n));
  if(!picture)fail('evidence_unavailable','That picture is not kept.',404);sendPicture(res,dir,picture.file,picture.sha256);
 }));
 router.get('/apply-runs/:id/confirmation',run(async(req,res,_sub,dir)=>{
  const saved=runs.find(dir,req.params.id,logger);if(saved.status!=='submitted'||!saved.confirmationFile)fail('evidence_unavailable','No confirmation is kept.',404);
  sendPicture(res,dir,saved.confirmationFile,saved.confirmationSha256);
 }));
}
/** @description Saved answers as the page reads them, with what Apply for me's last step did and contact from career_db.json. */
const VALID_EMAIL=/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/,CONTACT_BECAUSE='Writing again: your name or email was updated on your record.';
function readContact(dir){
 try{const prof=json(path.join(dir,'career_db.json'),dir)?.profile||{};return {name:String(prof.name||'').trim(),email:String(prof.email||'').trim()};}
 catch{return {name:'',email:''};}
}
function savedView(dir){
 const saved=answers.read(dir);
 return {...saved,applyForMe:{...saved.applyForMe,last:forMeStep.status(dir)},contact:readContact(dir)};
}
function contactEdits(body,current){
 if(!body||typeof body!=='object'||Array.isArray(body))fail('contact_invalid','Give your name, your email, or both, as text.',400);
 const keys=Object.keys(body);
 if(keys.some(key=>!['postingId','name','email'].includes(key))||!['name','email'].some(key=>key in body))fail('contact_invalid','Give your name, your email, or both, as text.',400);
 const postingId=body.postingId===undefined?null:Number(body.postingId);
 if(postingId!==null&&(!Number.isSafeInteger(postingId)||postingId<1))fail('invalid_posting','Select one job.',400);
 const edits=[];
 if('name' in body){
  if(typeof body.name!=='string'||/[\x00-\x1f\x7f]/.test(body.name))fail('contact_invalid','Write your full name.',400);
  const v=body.name.trim();if(!v)fail('contact_invalid','Write your full name.',400);
  if(v.length>120)fail('contact_invalid','That name is too long.',400);
  edits.push({op:'set',field:'name',before:String(current.name||''),value:v});
 }
 if('email' in body){
  if(typeof body.email!=='string'||/[\x00-\x1f\x7f]/.test(body.email))fail('contact_invalid','Write your email.',400);
  const v=body.email.trim();if(!v)fail('contact_invalid','Write your email.',400);
  if(v.length>254)fail('contact_invalid','That email address is too long.',400);
  if(!VALID_EMAIL.test(v))fail('contact_invalid','Give an email address like name@example.com.',400);
  edits.push({op:'set',field:'email',before:String(current.email||''),value:v});
 }
 return {postingId,edits};
}
async function queueAfterContact(sub,dir,postingId,changed,since){
 if(!postingId)return {queued:false};
 const row=postingRow(sub,postingId);
 if(!row||!row.resume_path||DONE.includes(row.status))return {queued:false};
 const file=resolveContainedRegularFile(row.resume_path,dir),folder=file?path.dirname(file):null;
 const rec=folder?json(path.join(folder,'application.json'),dir):null,careerDb=json(path.join(dir,'career_db.json'),dir)||{};
 const needsContact=rec&&documentsCheck.contactProblems(rec.profile_snapshot,careerDb).length>0;
 if(!changed&&!needsContact)return {queued:false};
 try{
  const made=await regenRoutes.queueBecause(sub,dir,[postingId],CONTACT_BECAUSE);
  const mine=(made?.refused||[]).find(item=>Number(item.postingId)===postingId);
  const queued=Number(made?.added)>0||mine?.code==='already_queued';
  return {queued,since,because:CONTACT_BECAUSE,...(!queued&&mine?.why?{refusedWhy:mine.why}:{})};
 }catch(error){logger.error({err:error,postingId},'contact regeneration queueing failed');return {queued:false,refusedWhy:error.message};}
}
async function saveContact(ctx,dir,sub,body){
 const file=path.join(dir,'career_db.json');
 if(!fs.existsSync(file))fail('no_data','Upload or create your main résumé first.',404);
 const rawText=fs.readFileSync(file,'utf8'),revision=crypto.createHash('sha256').update(rawText,'utf8').digest('hex');
 let current={};try{current=JSON.parse(rawText)?.profile||{};}catch{fail('record_unreadable','Your record could not be read.',503);}
 const {postingId,edits}=contactEdits(body,current);
 const result=await runCareerCliAwait(ctx.pool,sub,['resume','base-patch'],{CH_RESUME_DOC:JSON.stringify({revision,edits})});
 const startIdx=String(result.out||'').indexOf('{');let parsed=null;
 try{parsed=startIdx>=0?JSON.parse(String(result.out).slice(startIdx)):null;}catch{parsed=null;}
 if(!result.ok||parsed?.ok!==true){
  if(parsed?.error==='master_changed')fail('master_changed',parsed.message||'Your main résumé changed while saving. Open the job again before saving.');
  fail('contact_invalid',parsed?.message||parsed?.error||'Could not save your name and email.',400);
 }
 const since=new Date().toISOString(),queued=await queueAfterContact(sub,dir,postingId,Boolean(parsed.changed),since);
 return {ok:true,changed:Boolean(parsed.changed),contact:readContact(dir),hold:savedView(dir),...queued};
}
function registerAnswers(router,run){
 router.get('/saved-answers-ui',createCareerToolFileHandler('career-saved-answers.html'));
 router.get('/saved-answers',run(async(_req,res,_sub,dir)=>res.json(savedView(dir))));
 router.post('/saved-answers',run(async(req,res,_sub,dir)=>{
  const body=req.body||{},keys=Object.keys(body);
  const actions=['standing','remove','attest','flags','help','written','applyForMe','paused','undo'].filter(key=>key in body);
  if(keys.some(key=>key!=='revision'&&!actions.includes(key))||actions.length!==1)fail('invalid_request','Change your standing answers, attestations, how Career fills in a form, what it does by itself, how it answers written questions, Apply for me or Applications paused, remove one saved answer, or undo the last change.',400);
  const action=actions[0],writer={standing:answers.setStanding,remove:answers.remove,attest:answers.setAttest,flags:answers.setFlags,help:answers.setHelp,written:answers.setWritten,applyForMe:answers.setApplyForMe,paused:answers.setPaused,undo:answers.undo}[action];
  writer(dir,body.revision,body[action]);res.json(savedView(dir));
 }));
}
/**
 * @description POST /apply-code: one verification code from the person's own mailbox, for the kernel's own run of his
 * approved application only. A browser's request carries no kernel mark and is refused before anything is read. What
 * is logged is the run, the status, the sender's domain and the message's time, never the code.
 * @param {import('express').Router} router @param {Function} run The signed-in wrapper. @returns {void}
 */
function registerCodes(router,run){
 router.post('/apply-code',run(async(req,res,_sub,dir)=>{
  if(!codes.fromRun(req))return res.status(403).json({error:'Only Career’s own run of an application you approved reads a code from your mail.',code:'not_the_run'});
  res.json(await codes.lookup(dir,req.body||{},{log:note=>logger.info(note,'apply code lookup')}));
 }));
}
/**
 * @description POST /apply-settle: the answer the person's own record gives a question their assisted application run
 * meets while the form is open, for the kernel's own run of one of their approved applications only. A browser's request
 * carries no kernel mark and is refused before anything is read. What is logged is the run, the question's id, the
 * status and the rule, never the answer.
 * @param {import('express').Router} router @param {Function} run The signed-in wrapper. @returns {void}
 */
function registerSettle(router,run){
 const deps={profile:loadAutofillProfile,posting:postingRow,home:homeOf,log:note=>logger.info(note,'apply card answer from the record'),
  logError:(err,words)=>logger.error({err},words)};
 router.post('/apply-settle',run(async(req,res,sub,dir)=>{
  if(!codes.fromRun(req))return res.status(403).json({error:'Only Career’s own run of an application you approved asks Career for an answer from your record.',code:'not_the_run'});
  res.json(await settleLive.answer(sub,dir,req.body||{},deps));
 }));
}
/**
 * @description The assisted application routes, mounted at /api/career-hunter. Every route answers only the signed-in
 * person and reads or writes only their own store. @param {object} ctx The package context (ticketService, pool).
 * @returns {import('express').Router}
 */
function registerRunRoutes(router,run,ctx,approveAndRead,goOnAndRead){
 const empty=req=>{if(Object.keys(req.body||{}).length)fail('invalid_request','Select only this application.',400);};
 router.get('/apply-review/:postingId',run(async(req,res,sub)=>res.json(packet.review(await material(sub,Number(req.params.postingId))))));
 router.post('/apply-runs',run(async(req,res,sub,dir)=>{
  try{res.json(await approveAndRead(dir,sub,req.body||{}));}
  catch(error){
   if(error?.documents){const job=String(postingRow(sub,Number(req.body?.postingId))?.title||'');error.documents={...error.documents,job};error.message=documentsCheck.said(error.documents,job);}
   if(error?.code==='posting_closed')error.message=postingCheck.said(postingRow(sub,Number(req.body?.postingId))?.title);
   throw error;
  }
 }));
 router.post('/apply-runs/:id/bind',run(async(req,res,sub,dir)=>{empty(req);res.json(await bind(dir,req.params.id,ctx.ticketService,sub));}));
 router.post('/apply-runs/:id/start',run(async(req,res,sub,dir)=>{empty(req);res.json(await start(dir,req.params.id,ctx.ticketService,sub));}));
 router.post('/apply-runs/:id/go-on',run(async(req,res,sub,dir)=>{
  empty(req);
  try{res.json(await goOnAndRead(dir,req.params.id,ctx.ticketService,sub));}
  catch(error){if(error?.code==='posting_closed')error.message=postingCheck.said(postingRow(sub,runs.get(dir,req.params.id).postingId)?.title);throw error;}
 }));
 router.post('/apply-runs/:id/sync',run(async(req,res,sub,dir)=>{empty(req);const saved=runs.get(dir,req.params.id);
  res.json({ok:true,run:await applySync.sync(dir,req.params.id,ctx.ticketService,writers(ctx,sub,dir,saved))});}));
 router.post('/apply-runs/:id/kept',run(async(req,res,sub,dir)=>{
  const body=req.body||{};
  if(Object.keys(body).some(key=>key!=='kept')||!Array.isArray(body.kept)||body.kept.length>100)fail('invalid_request','Send only the answers you kept on this application’s cards.',400);
  const saved=runs.get(dir,req.params.id),keptCards=await applySync.keepCards(dir,saved,body.kept,writers(ctx,sub,dir,saved));
  res.json({ok:true,run:runs.publicRun(runs.update(dir,saved.id,{keptCards}))});
 }));
 router.post('/apply-runs/:id/record-answers',run(async(req,res,sub,dir)=>{
  const body=req.body||{};
  if(Object.keys(body).some(key=>key!=='cards')||!Array.isArray(body.cards)||body.cards.length>50)fail('invalid_request','Send only this application’s waiting question cards.',400);
  const saved=runs.get(dir,req.params.id);
  const person=await recordPerson.forJob(sub,dir,saved.postingId,{profile:loadAutofillProfile,posting:postingRow,home:homeOf});
  res.json({ok:true,answers:questionBank.cardAnswers(dir,saved,body.cards,person)});
 }));
 router.post('/apply-contact',run(async(req,res,sub,dir)=>res.json(await saveContact(ctx,dir,sub,req.body||{}))));
}
function createCareerApplyRoutes(ctx){
 registerCareerAuthorization(ctx);
 const router=Router();
 const persons=(sub,dir,ids)=>recordPerson.forJobs(sub,dir,ids,{profile:loadAutofillProfile,posting:postingRow,home:homeOf});
 const approveAndRead=async(dir,sub,body,options)=>{
  const answer=await approve(dir,sub,body,{...options,posting:row=>postingCheck.gate(ctx,{sub,dir,row,allowance:options?.postingAllowance})});
  try{await answersReview.readForApproval(ctx,sub,dir,Number(body?.postingId),{persons});}catch(error){logger.error({err:error},'questions not read for an approval');}
  return answer;
 };
 const goOnAndRead=(d,id,tickets,s)=>goOn(d,id,tickets,s,{posting:row=>postingCheck.gate(ctx,{sub:s,dir:d,row})});
 const run=handler=>async(req,res)=>{
  res.setHeader('Cache-Control','private, no-store');res.setHeader('X-Content-Type-Options','nosniff');
  const sub=callerSub(req);if(!sub)return res.status(401).json({error:'unauthorized'});
  try{await handler(req,res,sub,userPaths(sub).userDir);}
  catch(error){
   const known=error instanceof queue.SubmissionError||error instanceof drafts.DraftError;
   if(!known)logger.error({err:error,path:req.path},'assisted application request failed');
   if(known&&error.kept)return res.json({ok:false,refused:true,error:error.message,code:error.code,...(error.documents?{documents:error.documents}:{})});
   res.status(known?error.status:503).json({error:known?error.message:'Assisted application service unavailable. Check this application before trying again.',code:error.code||'apply_unavailable',...(known&&Array.isArray(error.missing)?{missing:error.missing}:{})});
  }
 };
 registerRunRoutes(router,run,ctx,approveAndRead,goOnAndRead);
 registerEvidence(router,run);registerAnswers(router,run);registerCodes(router,run);registerSettle(router,run);
 verifyLink.register(router,run,{posting:postingRow,log:note=>logger.info(note,'apply verify link lookup')});
 batchRoutes.register(router,run,{ctx,approve:approveAndRead,bind,start,goOn:goOnAndRead,writers,postingRow,material,refresh:refreshAnswers,documents:checkDocuments,engineBusy:answersReview.engineBusy,
  questionsHeld:(sub,dir,ids)=>answersReview.heldJobs(sub,dir,{persons},ids)});
 didntGoThrough.register(router,{wallMs:LIMITS.wall_ms});
 answersReview.register(router,run,{ctx,approve:approveAndRead,material,postingRow,persons});
 applyQuality.register(router,run);
 return router;
}
module.exports={createCareerApplyRoutes,material,approve,bind,start,goOn,writers,postingRow,refreshAnswers,checkDocuments};
