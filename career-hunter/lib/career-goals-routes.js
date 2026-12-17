'use strict';
const {Router}=require('express');
const {callerSub,userPaths,openUserDb}=require('../routes/career-user-store');
const {registerCareerAuthorization}=require('../routes/career-authorization');
const {createCareerToolFileHandler}=require('../routes/career-surface-routes');
const nightly=require('../routes/career-nightly-match');
const titleScore=require('../routes/career-title-score');
const {readResumeIngestState}=require('../routes/career-resume-upload');
const emailUpdates=require('./career-email-updates');
const lifecycle=require('./career-application-lifecycle');
const paused=require('./career-apply-paused');
const batch=require('./career-apply-batch');
const forMe=require('./career-apply-for-me-step');
const answersReview=require('./career-answers-review-routes');
const regenerate=require('./career-regenerate-routes');
const interviewRoutes=require('./career-interview-routes');
const interviewSweep=require('./career-interview-sweep');
const helper=require('./career-interview-helper');
const study=require('./career-interview-study');
const calendar=require('./career-goals-calendar');
const notify=require('./career-goals-notify');
const goals=require('./career-goals');
const store=require('./career-goals-store');

/** How long the mail check may read when a goal runs it: inside the wake's own budget. */
const MAIL_MS=30000;

/** @description Runs a handler with the person's own store; a write the store refuses answers 503 in words. @returns {Function} */
function withPerson(handler){
  return async(req,res)=>{
    res.setHeader('Cache-Control','private, no-store');
    const sub=callerSub(req);if(!sub)return res.status(401).json({error:'unauthorized'});
    try{await handler(req,res,sub,userPaths(sub).userDir);}
    catch(error){if(!res.headersSent)res.status(error?.status||503).json({error:error?.status?error.message:'Goals are unavailable just now. Nothing was lost; try again.'});}
  };
}
/** @description Opens the person's database for writing, runs one step and closes it. @returns {Promise<any>} */
async function withDb(sub,step){const db=openUserDb(sub,false);if(!db)return null;try{return await step(db);}finally{db.close();}}

/** @description The mail check's own record: its mailbox, when it last read mail and its last error. @returns {object} */
function mailState(dir){
  try{const s=emailUpdates.read(dir);return {mailbox:s.mailbox||null,lastCheckedAt:s.lastCheckedAt||null,lastSuccessAt:s.lastSuccessAt||null,error:s.error||null};}
  catch(error){return {mailbox:null,lastCheckedAt:null,lastSuccessAt:null,error:String(error?.message||'The mail check record is unreadable.')};}
}
/** @description The read-only parts of the goals' world: the person's store and the package's own readers. @returns {object} */
function readers(){
  return {paths:userPaths,openDb:sub=>openUserDb(sub),matchReceipt:dir=>nightly.readNightlyMatchReceipt(dir),resumeIngest:readResumeIngestState,
    mailState,paused:dir=>paused.view(dir),applyForMe:dir=>forMe.isOn(dir),
    queue:dir=>{try{return batch.publicQueue(batch.read(dir));}catch{return null;}},
    interviews:sub=>interviewSweep.interviews(sub),helperState:dir=>helper.read(dir),interviewRecord:(dir,id)=>interviewRoutes.read(dir,id),
    studyView:(dir,id,record)=>study.view(dir,id,record),calendarWaiting:dir=>calendar.waiting(dir)};
}
/** @description Everything the goals may read and do, bound to the package's context; Answers to review is read once a wake. @returns {object} */
function depsFor(ctx){
  const counted=new Map();
  return {...readers(),fetch:(...args)=>fetch(...args),intent:(name,input)=>ctx.intent(name,input),
    notify:typeof ctx.notify==='function'?(topic,text)=>ctx.notify(topic,text):null,
    answersWaiting:(sub,dir)=>counted.get(dir)||counted.set(dir,answersReview.waiting(sub,dir)).get(dir),
    startMatching:async sub=>nightly.startNightlyMatching(ctx.pool,sub,await titleScore.readTitleProfile(ctx.pool,sub),()=>titleScore.markTitlePassCursor(ctx.pool,sub)),
    mailCheck:(sub,dir)=>withDb(sub,db=>emailUpdates.check(dir,db,fetch,Date.now(),{deadline:performance.now()+MAIL_MS})),
    lifecycleSync:(sub,dir)=>withDb(sub,db=>lifecycle.view(dir,db)),
    interviewSweep:(sub,dir)=>interviewSweep.sweep(ctx,sub,dir,{read:interviewRoutes.read}),
    setInterviewTime:(sub,id,at)=>withDb(sub,db=>db.prepare("UPDATE user_signals SET interview_at=? WHERE posting_id=? AND status='interview'").run(at,id).changes>0),
    calendarPropose:(env,items)=>calendar.propose(env,items),regenerate:(sub,dir,ids,because)=>regenerate.queueBecause(sub,dir,ids,because),
    sendMail:(subject,text)=>notify.sendToSelf(fetch,subject,text)};
}
/** @description What the page and Jarvis read. @returns {object} */
function stateView(dir){
  return goals.view(store.read(dir),{calendar:calendar.list(dir)});
}
/** @description The context one run of the goals gets. @returns {object} */
function envFor(ctx,sub,dir){return {sub,dir,deps:depsFor(ctx),origin:helper.read(dir).origin||null};}
/** @description Keeps the public address the person opens Career at, for the links in their messages. @returns {void} */
function remember(dir,req){try{helper.rememberOrigin(dir,req);}catch{/* the links fall back to paths */}}

/** @description A calendar block's approve or decline; any other id goes on to the application routes. @returns {Function} */
function calendarDecision(approve){
  return async(req,res,next)=>{
    if(!calendar.ID.test(String(req.params.postingId||'')))return next();
    res.setHeader('Cache-Control','private, no-store');
    const sub=callerSub(req);if(!sub)return res.status(401).json({error:'unauthorized'});
    try{const r=await calendar.decide(userPaths(sub).userDir,req.params.postingId,approve,fetch);res.status(r.status).json(r.body);}
    catch{if(!res.headersSent)res.status(503).json({error:'The calendar block could not be decided just now. Nothing was written; try again.'});}
  };
}
function createCareerGoalsRoutes(ctx){
  registerCareerAuthorization(ctx);const router=Router();
  router.get('/goals',createCareerToolFileHandler('career-goals.html'));
  router.get('/goals/state',withPerson(async(_req,res,_sub,dir)=>res.json(stateView(dir))));
  router.post('/goals/wake',withPerson(async(_req,res,sub,dir)=>{
    const out=await goals.wake(envFor(ctx,sub,dir));
    res.json({ok:true,ran:out.ran.map(r=>({id:r.id,status:r.status})),left:out.left,phoned:out.phoned,report:out.report});
  }));
  router.post('/goals/run-all',withPerson(async(req,res,sub,dir)=>{
    remember(dir,req);const out=await goals.wake(envFor(ctx,sub,dir),{force:true});
    res.json({ok:true,ran:out.ran,left:out.left,...stateView(dir)});
  }));
  router.post('/goals/answer',withPerson(async(req,res,sub,dir)=>{
    const {key,answer}=req.body||{};
    if(typeof key!=='string'||key.length>200||Object.keys(req.body||{}).some(k=>!['key','answer'].includes(k)))return res.status(400).json({error:'Name one question and give your answer.'});
    remember(dir,req);const out=await goals.answer(envFor(ctx,sub,dir),key,answer);
    res.json({ok:true,did:out.did,...stateView(dir)});
  }));
  router.post('/goals/:id/run',withPerson(async(req,res,sub,dir)=>{
    if(!goals.CATALOG.some(g=>g.id===req.params.id))return res.status(404).json({error:'There is no goal by that name.'});
    remember(dir,req);const out=await goals.wake(envFor(ctx,sub,dir),{only:[req.params.id]});
    res.json({ok:true,ran:out.ran,...stateView(dir)});
  }));
  router.post('/goals/:id/settings',withPerson(async(req,res,_sub,dir)=>{
    const body=req.body||{};
    if(Object.keys(body).some(k=>!['enabled','cadence','id'].includes(k)))return res.status(400).json({error:'Send enabled, cadence or both.'});
    const result=goals.setGoal(dir,req.params.id,{enabled:body.enabled,cadence:body.cadence});
    if(typeof result==='string')return res.status(400).json({error:result});
    res.json({ok:true,...stateView(dir)});
  }));
  router.post('/applications/:postingId/approve',calendarDecision(true));
  router.post('/applications/:postingId/deny',calendarDecision(false));
  return router;
}
module.exports={createCareerGoalsRoutes,depsFor,readers,stateView};
