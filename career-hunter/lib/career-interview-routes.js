'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{Router}=require('express');
const {callerSub,userPaths,openUserDb}=require('../routes/career-user-store');
const {resolveContainedRegularFile}=require('../routes/career-resume-preview');
const {registerCareerAuthorization}=require('../routes/career-authorization');
const {createCareerToolFileHandler}=require('../routes/career-surface-routes');
const {runCareerCliAsync}=require('../routes/career-engine-dispatch');
const {rejectEngineStart}=require('../routes/career-engine-response');
const {nativeRunInProgress}=require('../routes/career-engine-runner');
const {applyJobContext}=require('./career-job-context');
const emailUpdates=require('./career-email-updates');
const interviewMail=require('./career-interview-mail');
const helper=require('./career-interview-helper');
const interviewSweep=require('./career-interview-sweep');
const replyVoice=require('./career-reply-voice');
const study=require('./career-interview-study');
const studyPackage=require('./career-study-package');
/** How long Prepare waits for the mailbox before it prepares from what is already kept, and for the sent replies after it. */
const MAIL_BUDGET_MS=20000,VOICE_BUDGET_MS=12000;
/** How long the Study plan reads official documentation before the engine writes the material. */
const RESEARCH_BUDGET_MS=30000;
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
function job(sub,id){
  const db=openUserDb(sub);if(!db)return null;
  try{
    const hasSignals=!!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='user_signals'").get();
    const row=hasSignals
      ?db.prepare(`SELECT p.*,c.name AS company,s.status AS user_status,s.applied_at,s.interview_at
        FROM corpus.postings_corpus p JOIN corpus.companies c ON c.id=p.company_id
        LEFT JOIN user_signals s ON s.posting_id=p.id WHERE p.id=?`).get(id)
      :db.prepare(`SELECT p.*,c.name AS company
        FROM corpus.postings_corpus p JOIN corpus.companies c ON c.id=p.company_id WHERE p.id=?`).get(id);
    return row?applyJobContext(userPaths(sub).userDir,row):null;
  }finally{db.close();}
}
function readSubmittedPacket(dir,id){
  const appsDir=path.join(dir,'applications');
  if(!fs.existsSync(appsDir))return null;
  let folderName=null;
  try{folderName=fs.readdirSync(appsDir).filter(name=>name.endsWith('__'+id)).sort().at(-1)||null;}catch{return null;}
  if(!folderName)return null;
  const appFile=resolveContainedRegularFile(path.join(appsDir,folderName,'application.json'),dir);
  if(!appFile)return null;
  try{
    const raw=JSON.parse(fs.readFileSync(appFile,'utf8')),gen=raw?.generated?.resume||{};
    const removed=Array.from(new Set((raw?.claims_check?.problems||[]).filter(p=>p?.action==='removed'&&p?.claim).map(p=>String(p.claim).trim()))).slice(0,10);
    let submittedAt=null,submissionProof=null;
    const recFile=resolveContainedRegularFile(path.join(appsDir,folderName,'apply-receipt.json'),dir);
    if(recFile){
      const rec=JSON.parse(fs.readFileSync(recFile,'utf8')),last=Array.isArray(rec?.attempts)?rec.attempts.at(-1):null;
      submittedAt=last?.endedAt||null;submissionProof=last?.reason||null;
    }
    return {headline:String(gen.headline||'').slice(0,300),summary:String(gen.summary||'').slice(0,1200),
      skills:Array.isArray(gen.skills)?gen.skills.map(s=>String(s).trim()).filter(Boolean).slice(0,12):[],
      claimsRemoved:removed,submittedAt,submissionProof};
  }catch{return null;}
}
function read(dir,id){
  const lexical=path.join(dir,'interviews',id+'.json');
  if(!fs.existsSync(lexical)&&!fs.lstatSync(path.dirname(lexical),{throwIfNoEntry:false})?.isSymbolicLink())return null;
  const file=resolveContainedRegularFile(lexical,dir);
  if(!file)throw Error('Interview record unavailable');
  const stat=fs.lstatSync(file);if(stat.nlink!==1||stat.size>1048576)throw Error('Interview record unavailable');
  const value=JSON.parse(fs.readFileSync(file,'utf8'));
  if(value?.version!==1||value.postingId!==id)throw Error('Interview record unavailable');
  return value;
}
function stale(dir,record,current){
  if(!record?.source)return false;
  const file=resolveContainedRegularFile(path.join(dir,'career_db.json'),dir);
  if(!file||fs.statSync(file).size>16777216)return true;
  const posting=Object.fromEntries(['company','description','title','url'].map(key=>[key,String(current[key]??'')]));
  return hash(fs.readFileSync(file))!==record.source.profile||hash(JSON.stringify(posting))!==record.source.posting;
}
/** @description The kept mail as the page shows it: each message's words, links and calendar time, and the threads that wait on the person. @returns {object|null} */
function mailView(saved){
  if(!saved)return null;
  return {readAt:saved.readAt,error:saved.error||null,awaiting:saved.awaiting||[],
    messages:(saved.messages||[]).map(m=>({messageId:m.messageId,threadId:m.threadId,date:m.date,from:m.from,subject:m.subject,
      fromPerson:m.fromPerson,draft:m.draft===true,text:m.text,links:m.links,calendar:m.calendar}))};
}
/** @description Validates one request body against the keys and shapes its operation allows. @returns {string|null} The refusal, or null. */
function invalidInput(operation,input,id){
  const allowed=operation==='practice'?['postingId','requestId','questionId','answer','planId','seconds']:['postingId','requestId'];
  if(Object.keys(input).some(key=>!allowed.includes(key))||input.postingId!==undefined&&input.postingId!==id
    ||input.requestId!==undefined&&(typeof input.requestId!=='string'||! /^[a-zA-Z0-9-]{8,80}$/.test(input.requestId)))return 'Invalid interview request.';
  if(operation==='practice'&&(typeof input.answer!=='string'||!input.answer.trim()||input.answer.length>8000
    ||! /^q(?:[1-9]|10)$/.test(input.questionId)||! /^[a-f0-9]{32}$/.test(input.planId)
    ||input.seconds!==undefined&&!(Number.isInteger(input.seconds)&&input.seconds>=0&&input.seconds<=1800)))return 'Select a prepared question and enter an answer of at most 8000 characters.';
  return null;
}
/** @description The person's sent replies for the engine, or '' when unchanged or unreadable: the voice is optional. @returns {Promise<string>} */
async function sentReplies(dir){
  try{return replyVoice.forEngine(await replyVoice.collect(dir,fetch,{deadline:performance.now()+VOICE_BUDGET_MS}),replyVoice.readSaved(dir));}
  catch{return '';}
}
/** @description Validates a Study plan request: the topics it names, a topic to add, a request id. @returns {string|null} */
function invalidStudy(input){
  if(Object.keys(input).some(key=>!['keys','add','requestId','postingId'].includes(key)))return 'Invalid study request.';
  if(input.keys!==undefined&&!(Array.isArray(input.keys)&&input.keys.length<=12&&input.keys.every(k=>typeof k==='string'&&/^[a-z0-9][a-z0-9-]{0,59}$/.test(k))))return 'Choose topics from this Study plan.';
  if(input.requestId!==undefined&&(typeof input.requestId!=='string'||! /^[a-zA-Z0-9-]{8,80}$/.test(input.requestId)))return 'Invalid study request.';
  if(input.add!==undefined&&!study.topicName(input.add))return 'Name a topic in at most 60 letters, for example ABAP or Kubernetes.';
  return null;
}
function createCareerInterviewRoutes(ctx){
  registerCareerAuthorization(ctx);const router=Router();
  const run=handler=>async(req,res)=>{
    res.setHeader('Cache-Control','private, no-store');res.setHeader('X-Content-Type-Options','nosniff');
    const sub=callerSub(req),id=Number(req.params.postingId);
    if(!sub)return res.status(401).json({error:'unauthorized'});
    if(!Number.isSafeInteger(id)||id<1||id>999999999999999)return res.status(400).json({error:'Select one job.'});
    try{const current=job(sub,id);if(!current)return res.status(404).json({error:'Job not found.'});
      await handler(req,res,sub,id,current,userPaths(sub).userDir);
    }catch{if(!res.headersSent)res.status(503).json({error:'Interview preparation is unavailable. Your saved practice is retained.'});}
  };
  router.get('/interview',createCareerToolFileHandler('career-interview.html'));
  router.get('/interview/:postingId',run(async(_req,res,_sub,id,current,dir)=>{
    const record=read(dir,id);
    let updates=[];
    try{updates=emailUpdates.decorate(emailUpdates.read(dir),{id}).emailUpdates||[];}catch{updates=[];}
    const packet=readSubmittedPacket(dir,id)||record?.plan?.submittedApplication||null;
    res.json({
      job:{postingId:id,title:current.title,company:current.company},
      application:{
        ...(packet||{skills:[],claimsRemoved:[]}),
        location:current.location||'',
        atsJobId:current.ats_job_id||'',
        status:current.user_status||null,
        appliedAt:current.applied_at||null,
        interviewAt:current.interview_at||null,
        hasSubmittedResume:Boolean(packet),
        emailUpdates:updates,
        applicationUrl:'/api/career-hunter/board-native?application='+id,
        submittedDocsUrl:'/api/career-hunter/board-native?application='+id+'&docs=1',
        resumePreviewUrl:'/api/career-hunter/resume?id='+id+'&kind=resume&submitted=1',
      },
      mail:mailView(interviewMail.readSaved(dir,id)),helper:helper.jobState(dir,id),voice:replyVoice.view(dir),
      study:record?.plan?study.view(dir,id,record):null,
      record,stale:stale(dir,record,current),processing:!!await nativeRunInProgress()});
  }));
  const start=operation=>run(async(req,res,sub,id)=>{
    const input=req.body||{},refusal=invalidInput(operation,input,id);
    if(refusal)return res.status(400).json({error:refusal});
    const requestId=input.requestId||crypto.randomUUID(),dir=userPaths(sub).userDir;
    try{helper.rememberOrigin(dir,req);}catch{/* the reminder link falls back to words */}
    const mail=operation==='prepare'?await interviewMail.collect(dir,id,fetch,{deadline:performance.now()+MAIL_BUDGET_MS}):null;
    const sent=operation==='prepare'&&replyVoice.due(dir)?await sentReplies(dir):'';
    const started=await runCareerCliAsync(ctx.pool,sub,['interview-'+operation],{
      CH_JOB:String(id),CH_REQUEST_ID:requestId,CH_QUESTION_ID:input.questionId||'',CH_ANSWER:input.answer||'',CH_PLAN_ID:input.planId||'',
      CH_SECONDS:input.seconds===undefined?'':String(input.seconds),CH_INTERVIEW_MAIL:mail?interviewMail.forEngine(mail):'',
      CH_START_GATE:helper.startGate(requestId),CH_SENT_MAIL:sent,
    });
    if(rejectEngineStart(res,started,'interview '+operation))return;
    helper.openStartGate(dir,requestId);
    res.status(202).json({ok:true,requestId,postingId:id,status:'preparing',readUrl:'/api/career-hunter/interview/'+id});
  });
  router.post('/interview/:postingId/prepare',start('prepare'));
  router.post('/interview/:postingId/practice',start('practice'));
  router.post('/interview-helper/sweep',async(req,res)=>{
    res.setHeader('Cache-Control','private, no-store');
    const sub=callerSub(req);if(!sub)return res.status(401).json({error:'unauthorized'});
    const preview=req.body?.preview===true;
    try{res.json({ok:true,...await interviewSweep.sweep(ctx,sub,userPaths(sub).userDir,{read,preview})});}
    catch{res.status(503).json({error:'The interview helper could not finish this sweep. It tries again at the next one.'});}
  });
  router.post('/interview/:postingId/study',run(async(req,res,sub,id,_current,dir)=>{
    const input=req.body||{},refusal=invalidStudy(input);if(refusal)return res.status(400).json({error:refusal});
    const record=read(dir,id);if(!record?.plan)return res.status(409).json({error:'Prepare the interview guide first: its topics come from it.'});
    let keys=input.keys;
    if(input.add!==undefined){const added=study.addTopic(dir,id,record,input.add);if(typeof added==='string')return res.status(409).json({error:added});keys=[added.key];}
    const requestId=input.requestId||crypto.randomUUID();
    const begun=await study.start(ctx,sub,dir,id,record,{keys,requestId,fetcher:fetch,deadline:performance.now()+RESEARCH_BUDGET_MS});
    if(!begun)return res.json({ok:true,started:false,study:study.view(dir,id,record)});
    if(rejectEngineStart(res,begun.started,'interview study'))return;
    res.status(202).json({ok:true,started:true,requestId,topics:begun.keys,readUrl:'/api/career-hunter/interview/'+id});
  }));
  router.post('/interview/:postingId/study/remove',run(async(req,res,_sub,id,_current,dir)=>{
    const key=req.body?.key,record=read(dir,id);
    if(typeof key!=='string'||Object.keys(req.body||{}).some(k=>k!=='key'))return res.status(400).json({error:'Choose a topic you added.'});
    if(!record?.plan)return res.status(409).json({error:'Prepare the interview guide first.'});
    const result=study.removeTopic(dir,id,record,key);
    return typeof result==='string'?res.status(409).json({error:result}):res.json({ok:true,study:result});
  }));
  router.post('/interview/:postingId/study/sent',run(async(req,res,_sub,id,_current,dir)=>{
    const input=req.body||{},record=read(dir,id);
    if(Object.keys(input).some(k=>!['classUrl','classId','progressUrl'].includes(k)))return res.status(400).json({error:'Invalid class record.'});
    if(!record?.plan)return res.status(409).json({error:'Prepare the interview guide first.'});
    const result=study.markSent(dir,id,record,input);
    return typeof result==='string'?res.status(400).json({error:result}):res.json({ok:true,study:result});
  }));
  router.get('/interview/:postingId/study-package',run(async(_req,res,_sub,id,current,dir)=>{
    const record=read(dir,id),value=record?.plan?studyPackage.build(dir,id,record,current,{zone:helper.DEFAULT_ZONE}):null;
    if(!value)return res.status(409).json({error:'No study material is written for this interview yet. Write it on the prep pack first.'});
    res.json(value);
  }));
  router.post('/interview/:postingId/step',run(async(req,res,_sub,id,_current,dir)=>{
    const done=req.body?.done;
    if(typeof done!=='boolean'||Object.keys(req.body||{}).some(key=>key!=='done'))return res.status(400).json({error:'Say whether the next step is done.'});
    res.json({ok:true,helper:helper.markStep(dir,id,done)});
  }));
  return router;
}
module.exports={createCareerInterviewRoutes,read,stale};
