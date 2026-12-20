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
const verifyLink=require('./career-apply-verify-link'),employerLimit=require('./career-employer-limit');
const flagsOf=require('./career-apply-flags'),firstStart=require('./career-apply-first-start'),regen=require('./career-regenerate');
const submitChoice=require('./career-apply-submit-choice'),again=require('./career-apply-again');
const stopJob=require('./career-apply-stop'),requestScope=require('./career-request-scope'),lost=require('./career-apply-lost-work'),ownCheck=require('./career-answers-own-check');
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
 try{return db.prepare(`SELECT p.id,p.company_id AS companyId,p.title,p.url,p.active,p.posted_date,p.posted_date AS postedDate,p.posted_at,p.first_seen_at,p.ats_job_id AS atsJobId,p.location,p.lat,p.lon,p.remote,c.name AS company,c.ats_type AS atsType,c.ats_token AS atsToken,s.status,s.applied_at,s.application_source,s.resume_path,s.cover_path,s.generated_at,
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
 // Applied to by its list, when it was applied, how it was recorded, or a duplicate requisition: moving the row never hides it.
 if(firstStart.applied(posting)||duplicateSubmittedRow(sub,posting))fail('already_submitted','This application is already recorded.');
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
  // How the form ends: as the person's setting says, unless their own last approval of this job stopped before Submit.
  attest:saved.attest,flags:submitChoice.keptStop(userDir,posting.id,logger)?{...saved.flags,submit:submitChoice.STOP}:saved.flags,settingFlags:saved.flags,help:saved.help,
  recordAnswers:recordAnswers(userDir,{profile,saved,careerDb,cover,posting:effectivePosting}),checks:ownCheck.forJobSafe(userDir,posting.id,logger),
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
async function approve(dir,sub,body,{waitMs,by,submit,posting}={}){
 if(Object.keys(body||{}).some(key=>!['postingId','packetDigest','approved','submit','job'].includes(key)))fail('invalid_request','Only the job and the exact packet you reviewed are accepted.',400);
 const mine=by===firstStart.BY_YOU;
 if(body.submit!==undefined&&(!mine||!Object.hasOwn(SUBMITS,body.submit)))fail('invalid_request','Say whether Career stops before Submit or presses it.',400);
 // Applications paused: no job is approved, by the person or anything of Career's, before anything else is read.
 paused.assertOff(dir);
 const answer=await recordApproval(dir,sub,body,{waitMs,by,submit,mine,posting});
 // The person's own card or page approval of the packet a queue run holds: theirs now, started by them, never also by the queue.
 if(answer.release)await firstStart.releaseFromQueue(dir,answer.run.id);
 return {ok:true,deduped:answer.deduped,run:runs.publicRun(runs.get(dir,answer.run.id)),site:answer.site,...(answer.posting?{posting:answer.posting}:{})};
}
/** @description The approval itself: employer limit, posting check, digest, cover date, documents check, and published input. */
async function recordApproval(dir,sub,body,{waitMs,by,submit,mine,posting}){
 const id=Number(body?.postingId),pre=postingRow(sub,id);
 // Every approval, the person's own press too, is held to the employer limit in its window.
 if(pre&&!firstStart.applied(pre))employerLimit.atApproval(sub,dir,pre);
 if(pre&&!pre.active&&!firstStart.applied(pre))await closeOrGate(sub,dir,pre,null);
 // The person's own approval ends as its page says; every approval of Career's own as the one rule says (careerMaterial).
 const found=mine?submitAs(await material(sub,id),SUBMITS[body.submit]):await careerMaterial(sub,id,{submit});
 if(jobAge.isArchivedByAge(found.posting))fail(jobAge.ARCHIVED_BY_AGE_CODE,jobAge.ARCHIVED_BY_AGE_MESSAGE,410);
 if(body.job!==undefined&&body.job!==ownCheck.jobName(found.posting))fail('job_mismatch',`That is not this job. Its card names it ${ownCheck.jobName(found.posting)}.`);
 const built=packet.build(found);
 if(body.approved!==true||body.packetDigest!==built.packetDigest)fail('packet_review_required','Review this job, its documents and the facts Career may type before approving.',428);
 // Before any document is written again for it: the employer's site still serves the posting, by Career's own read.
 const read=posting?await posting(found.posting):null;
 const room=roomFor(sub,dir);
 runs.checkInputBytes(packet.input({id:'00000000-0000-0000-0000-000000000000',attempt:1,expiresAt:Date.now()+86400000,task:built.task,waitMs}));
 runs.assertCanApprove(dir,built,Date.now(),{by,room});
 if(found.posting.cover_path)coverLetter.ensureCurrentCoverLetter({folder:found.folder,row:found.posting,receipt:board.readBoardState(dir).jobs[id]||null,record:found.packetRecord,careerDb:found.careerDb,persist:true});
 // The last check before the approval is recorded: the résumé and cover letter match the person's own record.
 await documentsCheck.gate({dir,row:found.posting,folder:found.folder,record:found.packetRecord,careerDb:found.careerDb,regenerate:rewriter(sub,dir)});
 const postingNote=read?.read==='unread'&&read.said?read.said:(read?.read==='open'?null:undefined);
 const {run,deduped,takenOver}=runs.approve(dir,built,found.posting,Date.now(),{by,room,postingNote});
 if(!run.attempts.length)runs.publish(dir,run.id,packet.input({id:run.id,attempt:1,expiresAt:Date.parse(run.expiresAt),task:built.task,waitMs}));
 return {run,deduped,release:Boolean(takenOver||deduped&&mine),site:{id:built.site.id,name:built.site.name},...(read?.said?{posting:read}:{})};
}
const SUBMITS=Object.freeze({'No, you press Submit yourself':'stop-before-submit','Yes, Career presses it once':'submit-after-approval'});
const SUBMIT_OFF='Your How Career fills in a form setting says Career stops before Submit, so Career does not press Submit for this job. Approve it to stop before Submit, or change that setting on Saved answers.';
/** @description Whether How Career fills in a form says this job's run presses Submit. @param {object} found material() @returns {boolean} */
const submits=(found,flags=found.flags)=>flagsOf.read({[flagsOf.FIELD]:flags}).submit==='submit-after-approval';
/** @description The material an approval builds from, honouring stop-before-submit or submit-after-approval when requested. */
function submitAs(found,submit){
 if(submit==='stop-before-submit')return {...found,flags:{...(found.flags||{}),submit:'stop-before-submit'}};
 if(submit==='submit-after-approval'){
  if(!submits(found,found.settingFlags||found.flags))fail('submit_setting_off',SUBMIT_OFF,409);
  return {...found,flags:{...(found.flags||{}),submit:'submit-after-approval'}};
 }
 return found;
}
/**
 * @description The material an approval Career makes by itself builds from (Answers to review's put-back, Apply for me, and
 * approve() for every approval that is not the person's own): How Career fills in a form as the one rule says for this job
 * (career-apply-submit-choice.js careerEnd), never pressing Submit where the caller asked to stop. A job held for the person's
 * own card or stopped by them is refused, so nothing of Career's approves it.
 */
async function careerMaterial(sub,id,{submit}={}){
 const found=await material(sub,id),{end}=submitChoice.careerEnd(userPaths(sub).userDir,found.posting.id,found.settingFlags,logger);
 if(end===submitChoice.STOPPED)fail('stopped_by_you',submitChoice.STOPPED_WORDS);
 if(end===submitChoice.HELD)fail('waits_for_your_card',submitChoice.HELD_WORDS);
 return submitAs(found,end===submitChoice.PRESS&&submit!==submitChoice.STOP?submitChoice.PRESS:submitChoice.STOP);
}
/**
 * @description What the review of one job says: its exact packet, whether its run would press Submit, the digest of the same
 * packet stopping before Submit, and Applications paused.
 */
async function reviewOf(sub,dir,postingId){
 const found=await material(sub,postingId),shown=packet.review(found),pressing=submits(found),allowed=submits(found,found.settingFlags);
 const kept=allowed&&!pressing,digestOf=submit=>packet.build(submitAs(found,submit)).packetDigest;
 return {...shown,job:ownCheck.jobName(found.posting),submits:pressing,
  submitWords:pressing?'Career checks the Review page and presses Submit once, as How Career fills in a form says, unless you approve it to stop before Submit.'
   :kept?'Career stops before Submit, as you last approved for this job. You press it yourself, unless you approve Submit for this job on its card.'
   :'Career stops before Submit. You press it yourself.',
  fillOnlyDigest:pressing?digestOf('stop-before-submit'):shown.packetDigest,...(allowed?{submitDigest:pressing?shown.packetDigest:digestOf('submit-after-approval')}:{}),
  paused:paused.view(dir)};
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
 const mine=written.forJob(saved,run.postingId,posting.company||''),task=byTheRule(dir,run,baseTask,saved.flags);
 const record=recordAnswers(dir,{profile,saved,careerDb,cover,posting});
 const now=packet.withAnswers(task,{answers:mine,recordAnswers:record,checks:ownCheck.forJobSafe(dir,run.postingId,logger)});
 if(now.packetDigest===run.packetDigest)return null;
 // The person's approval stays theirs only when nothing but answers they gave themselves changed (career-apply-again.js).
 const {theirs,changed}=again.stillTheirs(baseTask,now.task,mine,record),by=run.approvedBy==='you'&&!theirs?'answers-refresh':run.approvedBy;
 const {run:next}=runs.approve(dir,{task:now.task,site:{id:run.site},links:run.links,packetDigest:now.packetDigest},{title:run.title,company:run.company},Date.now(),
  {by,again:task===baseTask?'answers':'stop',changed,room:roomFor(sub,dir)});
 runs.publish(dir,next.id,packet.input({id:next.id,attempt:1,expiresAt:Date.parse(next.expiresAt),task:now.task,waitMs:input.bounds?.waitMs}));
 logger.info({postingId:run.postingId,replaced:run.id,run:next.id},'approved again with the answers as they are now');
 return runs.publicRun(runs.get(dir,next.id));
}
/**
 * @description An approval Career made by itself that waits in line, before its first start: the one rule as it is now
 * (career-apply-submit-choice.js careerEnd). A task that would press Submit the rule no longer gives stops before Submit, and
 * a job held for the person's own card or stopped by them does not start. The person's own approval is left as it is.
 */
function byTheRule(dir,run,task,setting){
 if(run.approvedBy==='you')return task;
 const {end}=submitChoice.careerEnd(dir,run.postingId,setting,logger);
 if(end===submitChoice.STOPPED)fail('stopped_by_you',submitChoice.STOPPED_WORDS);
 if(end===submitChoice.HELD)fail('waits_for_your_card',submitChoice.HELD_WORDS);
 return end!==submitChoice.PRESS&&task.flags?.submit===submitChoice.PRESS?{...task,flags:{...task.flags,submit:submitChoice.STOP}}:task;
}
/** @description Bind the run's own career-apply ticket; making it starts nothing. @returns {Promise<object>} */
async function bind(dir,id,tickets,sub){
 const run=runs.get(dir,id);if(run.nativeTicketId)return {ok:true,run:runs.publicRun(run)};
 if(Date.parse(run.expiresAt)<=Date.now())fail('approval_expired','This approval ended. Review the application again.');
 // A run's own attempt that a lost answer left on a ticket no record names is taken back, not started again.
 const own=lost.ownOf(await refuseLost(dir,run,tickets,sub),run);
 if(own){logger.info({runId:id,ticketId:own.ticketId},'the run takes back its own lost ticket');return {ok:true,run:runs.publicRun(runs.update(dir,id,{nativeTicketId:own.ticketId}))};}
 // A request that makes a ticket keeps no background run alive, so its record of the ticket is published when it answers.
 requestScope.noteStarted();
 // The ticket names its job, so work a lost answer leaves on it is found by the job (career-apply-lost-work.js).
 const ticket=await tickets.createTicket({ticketType:lost.TYPE,ownerSub:sub,description:lost.describe(run.postingId)}),ticketId=ticket?.ticketId||ticket?.id;
 if(!isId(ticketId))fail('ticket_unavailable','The application ticket was not created.',503);
 return {ok:true,run:runs.publicRun(runs.update(dir,id,{nativeTicketId:ticketId}))};
}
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
 // A request that kept a background run alive has its files published only when that run ends well: it starts nothing.
 if(!requestScope.mayStart())fail('career_reading',KEPT_WORDS,409);
 const input=runs.snapshot(dir,id,attempt.n);lastWord(dir,run,input);
 // The kernel's own word on the ticket comes first: cancelled is the person's Stop (never rebound!); work on it this record does
 // not name is this attempt's, started by a request whose answer was lost, so it is kept, never started twice.
 const known=await ticketNow(tickets,run,dir);
 if(known.state==='cancelled')return {ok:true,stopped:'by_you',run:runs.publicRun(stopJob.kernelStop(dir,run.id,Date.now()))};
 if(known.work){logger.info({runId:id,workId:known.work},'work already on the ticket kept as this attempt');return {ok:true,run:runs.publicRun(runs.update(dir,id,{attemptWork:{n:attempt.n,workId:known.work},status:'queued',reason:'',live:null}))};}
 // A ticket that failed or completed before its first start (e.g. an Orbit restart) gets one fresh ticket for the same approved bytes.
 if(!rebound&&['failed','completed'].includes(known.state)){runs.update(dir,id,{nativeTicketId:null});await bind(dir,id,tickets,sub);return start(dir,id,tickets,sub,{rebound:true});}
 await refuseLost(dir,run,tickets,sub);
 const bytes=Buffer.from(JSON.stringify(input));let started;
 requestScope.noteStarted();
 try{started=await tickets.startTicket(run.nativeTicketId,{executor:applySync.EXECUTOR,prompt:PROMPT,
  files:[{path:'browser-task.json',digest:[...Buffer.from(queue.digest(bytes),'hex')],bytes:[...bytes]}],limits:LIMITS});}
 catch(error){
  if(error?.code==='apply_device_unavailable')fail('apply_device_unavailable',String(error.message||'')||'Your chosen Job Apply device is unavailable.');
  if(['deny_tier','source_changed'].includes(error?.code)&&!rebound&&!attempt.workId){runs.update(dir,id,{nativeTicketId:null});await bind(dir,id,tickets,sub);return start(dir,id,tickets,sub,{rebound:true});}
  throw error;
 }
 const workId=started?.envelope?.id;if(!isId(workId))fail('dispatch_unavailable','Check this application before starting again; the start was not acknowledged.',503);
 return {ok:true,run:runs.publicRun(runs.update(dir,id,{attemptWork:{n:attempt.n,workId},status:'queued',reason:'',live:null}))};
}
/** @description Refuse to bind or start a job while work of it runs on a ticket no run names (lost_start / lost_sent). */
async function refuseLost(dir,run,tickets,sub){
 const found=await lost.lostWork(dir,run.postingId,tickets,sub,logger),refused=lost.refusalOf(found,run);
 if(refused)fail(refused.code,refused.words,409);
 return found;
}
/** What a start refused in a request that kept a background run alive says. */
const KEPT_WORDS='Career is reading your record in the background in this same step, so it starts nothing now; it starts at the next step.';
/** @description Last word before asking the computer to start an attempt: holds and Submit authority. */
function lastWord(dir,run,input){
 const held=submitChoice.hold(dir,run.postingId,logger);if(held)fail(held.code,held.words);
 if(input?.task?.flags?.submit===submitChoice.PRESS&&!submitChoice.mayPress(dir,run,answers.read(dir).flags,logger))fail('submit_not_approved',SUBMIT_NOT_APPROVED);
}
const SUBMIT_NOT_APPROVED='Your own last approval of this job did not say Career presses Submit, so Career does not start it pressing Submit. Approve it again on its card or its page.';
/** @description Kernel state of a run's ticket plus any newest unrecorded work id on it. */
async function ticketNow(tickets,run,dir){
 let state='',rows=[];
 try{if(typeof tickets?.getTicket==='function'){const ticket=await tickets.getTicket(run.nativeTicketId);state=String(ticket?.status||ticket?.state||'');}}
 catch(error){logger.error({err:error,ticketId:run.nativeTicketId},'apply run ticket read failed');}
 try{if(typeof tickets?.getTicketWork==='function')rows=await tickets.getTicketWork(run.nativeTicketId);}
 catch(error){logger.error({err:error,ticketId:run.nativeTicketId},'apply run ticket work read failed');}
 const named=new Set([run,...Object.values(runs.read(dir).runs)].flatMap(one=>one.attempts.map(attempt=>attempt.workId)).filter(Boolean));
 const extra=(Array.isArray(rows)?rows:[]).filter(row=>isId(row?.id)&&!named.has(row.id)).at(-1);
 return {state,work:extra?extra.id:null};
}
/** What Go on says on a run a newer approval of its job replaced (career-apply-runs REPLACED). */
const REPLACED_RUN='This application was replaced by a newer approval of the job, so it cannot go on. Nothing was submitted. Open the job again to go on with the newer approval.';
/**
 * @description Go on: a paused run (or one whose computer stopped) starts its next attempt over the same approved task,
 * while the approval lasts; an attempt published but not started is started as it is, its own ticket made first when it has none.
 * Applications paused, a job the person stopped or one waiting for their own card is refused first and the hold stays.
 */
async function goOn(dir,id,tickets,sub,ctxOrOpts,extra={}){
 const opts=ctxOrOpts&&(ctxOrOpts.posting!==undefined||ctxOrOpts.ctx!==undefined||ctxOrOpts.yours!==undefined)?ctxOrOpts:{ctx:ctxOrOpts,...extra};
 const ctx=opts.ctx||(opts.pool||opts.ticketService?opts:null),posting=opts.posting,yours=opts.yours===true;
 paused.assertOff(dir);
 const run=runs.get(dir,id),last=run.attempts.at(-1);
 if(run.replacedBy)fail('run_replaced',REPLACED_RUN);
 const held=submitChoice.hold(dir,run.postingId,logger);if(held)fail(held.code,held.words);
 if(yours)firstStart.refuseUnlessYours(run);
 assertNotArchivedByAge(sub,run.postingId);
 const row=Number.isSafeInteger(run.postingId)&&run.postingId>=1?postingRow(sub,run.postingId):null;
 // One job is filled in once: never after it was applied to or sent, nor from an approval made again since.
 firstStart.onceOnly(dir,run,row,logger);
 // Already on the computer (a second press of Go on, which the writer gate ran after the first): the run as it is, nothing started.
 if(last?.workId&&stopJob.ON_COMPUTER.has(run.status))return {ok:true,run:runs.publicRun(run)};
 const fresh=Boolean(last&&!last.workId&&run.status==='approved');
 if(!fresh&&(!['paused','failed'].includes(run.status)||!last?.workId))fail('run_not_paused','This application is not paused.');
 if(Date.parse(run.expiresAt)<=Date.now())fail('approval_expired','This approval ended. Review the application again.');
 const read=await closeOrGate(sub,dir,row,posting,r=>runs.update(dir,id,{status:'stopped',reason:postingCheck.said(r.title)}));
 if(read?.read==='unread'&&read.said)runs.update(dir,id,{postingNote:read.said});
 else if(read?.read==='open'&&run.postingNote)runs.update(dir,id,{postingNote:null});
 if(fresh)return firstGoOn(dir,runs.get(dir,id),tickets,sub,ctx);
 lastWord(dir,run,runs.snapshot(dir,id,last.n));
 runs.publishNext(dir,id);runs.update(dir,id,{status:'approved',reason:''});
 return startAfterWrite(dir,id,tickets,sub);
}
/** @description Go on of an attempt published and never started: first-start checks, lastWord before binding, then bind/start. */
async function firstGoOn(dir,run,tickets,sub,ctx){
 const startId=run.attempts.length===1?await firstStart.firstStart(dir,run,startChecks(ctx,sub,dir,tickets)):run.id,now=runs.get(dir,startId);
 lastWord(dir,now,runs.snapshot(dir,startId,now.attempts.at(-1).n));
 let wrote=startId!==run.id;
 if(now.nativeTicketId){
  const {state}=await ticketNow(tickets,now,dir);
  if(state==='cancelled')return {ok:true,stopped:'by_you',run:runs.publicRun(stopJob.kernelStop(dir,startId,Date.now()))};
  if(['failed','completed'].includes(state)){runs.update(dir,startId,{nativeTicketId:null});wrote=true;}
 }
 if(!runs.get(dir,startId).nativeTicketId){await bind(dir,startId,tickets,sub);wrote=true;}
 return wrote?startAfterWrite(dir,startId,tickets,sub):start(dir,startId,tickets,sub);
}
/** @description What Go on's first start reads: the person's runs now, a job's staleness, its documents and its answers now. */
function startChecks(ctx,sub,dir,tickets){
 return {sync:id=>applySync.sync(dir,id,tickets,writers(ctx,sub,dir,runs.get(dir,id))),
  stale:(postingId,now)=>batchRoutes.staleOf(dir,postingRow(sub,postingId),regen.packetFolders(dir),now),
  documents:postingId=>checkDocuments(dir,sub,postingId),refresh:id=>refreshAnswers(dir,sub,id)};
}
/** @description The runs Fill in several holds in line now, or null when its queue cannot be read (logged). @param {string} dir @returns {Set<string>|null} */
function inLine(dir){
 try{return new Set(batch.open(batch.read(dir)).map(entry=>entry.runId));}
 catch(error){logger.error({err:error},'fill-in queue unreadable for the run list');return null;}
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
  // One job's runs lead with the run that holds it now, so its page draws the run its Stop and Go on reach (stopJob.holdingFirst).
  const list=(postingId===null?runs.recent(dir,100,logger):stopJob.holdingFirst(runs.listed(dir,postingId,logger))).slice(0,100),line=inLine(dir);
  // An approval that never started says whether Fill in several holds it in line, so its page says what starts it.
  res.json({runs:list.map(one=>({...runs.publicRun(one),...(one.status==='approved'&&line?{inFillInSeveral:line.has(one.id)}:{})})),paused:paused.view(dir)});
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
  const actions=['standing','add','remove','attest','flags','help','written','applyForMe','paused','widen','undo'].filter(key=>key in body);
  if(keys.some(key=>key!=='revision'&&!actions.includes(key))||actions.length!==1)fail('invalid_request','Change your standing answers, attestations, how Career fills in a form, what it does by itself, how it answers written questions, Apply for me or Applications paused, add or remove one saved answer, use one answer on every form that asks its exact words, or undo the last change.',400);
  const action=actions[0],writer={standing:answers.setStanding,add:answers.addOwn,remove:answers.remove,attest:answers.setAttest,flags:answers.setFlags,help:answers.setHelp,written:answers.setWritten,applyForMe:answers.setApplyForMe,paused:answers.setPaused,widen:answers.widen,undo:answers.undo}[action];
  writer(dir,body.revision,body[action]);res.json(savedView(dir));
 }));
}
/**
 * @description POST /apply-code: one verification code from the person's own mailbox, for the kernel's own run of the person's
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
 // A route tool sends its whole input as the body, the run's id included: only that same id is taken, nothing else.
 const empty=req=>{const body=req.body||{},keys=Object.keys(body);if(keys.some(key=>key!=='id')||'id' in body&&body.id!==req.params.id)fail('invalid_request','Select only this application.',400);};
 router.get('/apply-review/:postingId',run(async(req,res,sub,dir)=>res.json(await reviewOf(sub,dir,Number(req.params.postingId)))));
 router.post('/apply-runs',run(async(req,res,sub,dir)=>{
  try{res.json(await approveAndRead(dir,sub,req.body||{},{by:firstStart.BY_YOU}));}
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
 // Stop, on the job's page or the panel, after cancelling the job's bound tickets in the kernel: acts on the job, ends every
 // run not on the computer, names every ticket to cancel, and holds the job until approved again. Applications paused never refuses Stop.
 router.post('/apply-runs/:id/end',run(async(req,res,sub,dir)=>{empty(req);const held=paused.view(dir);
  res.json({...await stopJob.stopJob(dir,req.params.id,logger,ctx.ticketService,sub),paused:held});}));
 // their own word, after checking the window Career kept, that the employer did not get an application Career pressed Submit on.
 router.post('/apply-runs/:id/not-sent',run(async(req,res,_sub,dir)=>{empty(req);const saved=runs.get(dir,req.params.id);
  if(saved.status!=='not_seen'||!saved.pressedByCareer)fail('not_not_seen','Only an application Career pressed Submit on, whose confirmation was not seen, is marked not sent.',409);
  res.json({ok:true,run:runs.publicRun(runs.update(dir,saved.id,{status:'stopped',pressedByCareer:false,reason:'You checked: the employer did not get this application. Nothing was sent. Approve it again to fill it in.'}))});}));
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
  // Every approval reads the kernel first: work a lost answer left on a run's ticket is named, and for Career's own,
  // a Stop the record missed (its /end refused while busy) holds the job.
  await stopJob.adoptLostWork(dir,Number(body?.postingId),ctx.ticketService,logger);
  if(options?.by!==firstStart.BY_YOU)await stopJob.catchUpStops(dir,Number(body?.postingId),ctx.ticketService,logger);
  const answer=await approve(dir,sub,body,{...options,posting:row=>postingCheck.gate(ctx,{sub,dir,row,allowance:options?.postingAllowance})});
  try{await answersReview.readForApproval(ctx,sub,dir,Number(body?.postingId),{persons});}catch(error){logger.error({err:error},'questions not read for an approval');}
  return answer;
 };
 const goOnAndRead=(d,id,tickets,s)=>goOn(d,id,tickets,s,{ctx,posting:row=>postingCheck.gate(ctx,{sub:s,dir:d,row})});
 const run=handler=>async(req,res)=>{
  res.setHeader('Cache-Control','private, no-store');res.setHeader('X-Content-Type-Options','nosniff');
  const sub=callerSub(req);if(!sub)return res.status(401).json({error:'unauthorized'});
  // One request, one scope (career-request-scope.js): what it started on the computer and whether it kept a background run alive.
  try{await requestScope.inRequest(()=>handler(req,res,sub,userPaths(sub).userDir));}
  catch(error){
   const known=error instanceof queue.SubmissionError||error instanceof drafts.DraftError;
   if(!known)logger.error({err:error,path:req.path},'assisted application request failed');
   if(known&&error.kept)return res.json({ok:false,refused:true,error:error.message,code:error.code,...(error.documents?{documents:error.documents}:{})});
   res.status(known?error.status:503).json({error:known?error.message:'Assisted application service unavailable; nothing from this request was saved. Try again.',code:error.code||'apply_unavailable',...(known&&Array.isArray(error.missing)?{missing:error.missing}:{})});
  }
 };
 registerRunRoutes(router,run,ctx,approveAndRead,goOnAndRead);
 registerEvidence(router,run);registerAnswers(router,run);registerCodes(router,run);registerSettle(router,run);
 verifyLink.register(router,run,{posting:postingRow,log:note=>logger.info(note,'apply verify link lookup')});
 batchRoutes.register(router,run,{ctx,approve:approveAndRead,bind,start,goOn:goOnAndRead,writers,postingRow,material:careerMaterial,refresh:refreshAnswers,documents:checkDocuments,engineBusy:answersReview.engineBusy,
  questionsHeld:(sub,dir,ids)=>answersReview.heldJobs(sub,dir,{persons},ids)});
 didntGoThrough.register(router,{wallMs:LIMITS.wall_ms});
 answersReview.register(router,run,{ctx,approve:approveAndRead,material:careerMaterial,postingRow,persons});
 applyQuality.register(router,run);
 return router;
}
module.exports={createCareerApplyRoutes,material,careerMaterial,approve,bind,start,goOn,writers,postingRow,refreshAnswers,checkDocuments};
