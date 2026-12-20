'use strict';
const {Router}=require('express');
const {callerSub,userPaths,openUserDb}=require('../routes/career-user-store');
const {registerCareerAuthorization}=require('../routes/career-authorization');
const {createCareerToolFileHandler}=require('../routes/career-surface-routes');
const lifecycle=require('./career-application-lifecycle');
const lifecycleExport=require('./career-application-lifecycle-export');
const backfill=require('./career-application-backfill');

/** How long one backfill step reads the mailbox: inside the kernel's 60-second call. */
const STEP_MS=40000;
const steps=new Set();

/** @description Runs a handler with the person's store and database, closing the database after. @returns {Function} */
function withStore(handler,{write=false}={}){
  return async(req,res)=>{
    res.setHeader('Cache-Control','private, no-store');
    const sub=callerSub(req);if(!sub)return res.status(401).json({error:'unauthorized'});
    // A route that changes records opens the store for writing: openUserDb is read-only by default (1.85.1).
    const db=openUserDb(sub,!write);if(!db)return res.json({applications:{},review:[],archived:[],metrics:null,empty:true});
    try{await handler(req,res,userPaths(sub).userDir,db,sub);}
    catch{if(!res.headersSent)res.status(503).json({error:write?'Career could not change your application records. Nothing was lost; try again.':'Career could not read your application records. Try again.'});}
    finally{try{db.close();}catch{/* closed */}}
  };
}
/** @description Send formula-safe CSV or credential-free JSON attachment for the caller's lifecycle view. @returns {void} */
function sendLifecycleExport(req,res,viewData){
  const filters=lifecycleExport.parseExportFilters(req.query||{});
  if(filters.error)return res.status(400).json({error:filters.error});
  const rows=lifecycleExport.listFilteredApplications(viewData,filters);
  const body=filters.format==='json'
    ?JSON.stringify(lifecycleExport.toJsonReport(viewData,rows,filters),null,2)
    :lifecycleExport.toCsv(rows);
  const contentType=filters.format==='json'?'application/json; charset=utf-8':'text/csv; charset=utf-8';
  const filename=lifecycleExport.exportFilename(filters.format);
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Content-Type',contentType);
  res.setHeader('Content-Disposition',`attachment; filename="${filename}"`);
  res.setHeader('Content-Length',String(Buffer.byteLength(body,'utf8')));
  if(req.method==='HEAD')return res.status(200).end();
  return res.status(200).send(body);
}
function createCareerApplicationLifecycleRoutes(ctx){
  registerCareerAuthorization(ctx);const router=Router();
  router.get('/applications-tracking',createCareerToolFileHandler('career-applications-tracking.html'));
  router.get('/applications/lifecycle',withStore(async(_req,res,dir,db)=>res.json(lifecycle.view(dir,db,{persist:false}))));
  router.get('/applications/lifecycle/export',async(req,res)=>{
    res.setHeader('Cache-Control','private, no-store');
    const sub=callerSub(req);if(!sub)return res.status(401).json({error:'unauthorized'});
    const db=openUserDb(sub,true);
    if(!db)return sendLifecycleExport(req,res,{applications:{},review:[],archived:[],metrics:null});
    try{return sendLifecycleExport(req,res,lifecycle.view(userPaths(sub).userDir,db,{persist:false}));}
    catch{if(!res.headersSent)return res.status(503).json({error:'Career could not export your application records. Try again.'});}
    finally{try{db.close();}catch{/* closed */}}
  });
  router.post('/applications/lifecycle/sync',withStore(async(_req,res,dir,db)=>res.json({ok:true,...lifecycle.view(dir,db)}),{write:true}));
  router.post('/applications/backfill',withStore(async(_req,res,dir,db,sub)=>{
    if(steps.has(sub))return res.status(409).json({error:'The mailbox is being read already. Try again when this step ends.'});
    steps.add(sub);
    try{res.json({ok:true,...await backfill.step(dir,db,fetch,{deadline:performance.now()+STEP_MS})});}
    finally{steps.delete(sub);}
  },{write:true}));
  router.post('/applications/:postingId/undo-close',withStore(async(req,res,dir,db)=>{
    const id=Number(req.params.postingId);
    if(!Number.isSafeInteger(id)||id<1)return res.status(400).json({error:'Choose one application.'});
    if(!lifecycle.undo(dir,db,id))return res.status(404).json({error:'That application is not closed.'});
    res.json({ok:true,...lifecycle.view(dir,db,{persist:false})});
  },{write:true}));
  router.post('/applications/review',withStore(async(req,res,dir,db)=>{
    const {messageId,postingId,dismiss}=req.body||{};
    if(typeof messageId!=='string'||!/^[A-Za-z0-9_-]{4,200}$/.test(messageId)||Object.keys(req.body||{}).some(k=>!['messageId','postingId','dismiss'].includes(k))
      ||dismiss!==undefined&&dismiss!==true||postingId!==undefined&&!Number.isSafeInteger(postingId)||(dismiss===undefined)===(postingId===undefined))
      return res.status(400).json({error:'File the email to one of your applications, or say it is not about one.'});
    const refusal=lifecycle.resolveReview(dir,db,messageId,{postingId,dismiss});
    if(refusal)return res.status(409).json({error:refusal});
    res.json({ok:true,...lifecycle.view(dir,db)});
  },{write:true}));
  return router;
}
module.exports={createCareerApplicationLifecycleRoutes};
