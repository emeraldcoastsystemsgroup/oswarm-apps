// @ts-nocheck
import fs from 'node:fs';
import path from 'node:path';
import {hash} from './intake';
import {clean,fail} from './topology-model';
/** The exact command that installs or rebuilds the engine; <listen-port> is the loopback port OSHAL_PACKAGE_ENGINES pins for intelligent-operations (default 37420). */
export const INSTALL_HINT='on the kernel host run: sh intelligent-operations/engine/install-engine.sh <listen-port>';
/** Refuse a down or stale engine with the reason and the install command: a 503 whose message the surface renders verbatim and whose installHint the route answers beside the error. */
function refuse(reason){throw Object.assign(Error(reason+' Install or rebuild it: '+INSTALL_HINT+'.'),{status:503,installHint:INSTALL_HINT});}
/** One request through the kernel relay; its failure says whether the engine is down (install it), slow (the deadline) or busy (retry). */
async function exchange(ctx,request,timeoutMs){
 try{return await ctx.intent('engine.exchange',{request,timeoutMs});}
 catch(error){
  const detail=String(error?.message||error).slice(0,80);
  if(/deadline/i.test(detail))fail(503,'The detection engine did not answer within the request deadline.');
  if(/busy/i.test(detail))fail(503,'The detection engine is busy; retry shortly.');
  refuse('The detection engine is not reachable: '+detail+'.');
 }
}
export function detectionEngine(ctx,timeoutMs=55000){
 const expected=JSON.parse(fs.readFileSync(path.join(ctx.appPackageDir,'engine/identity.json'),'utf8'));
 return async(cmd,owner,args={})=>{
  if(!clean(owner))fail(401,'A verified caller is required.');
  if(typeof ctx.intent!=='function')fail(503,'The authorized detection engine relay is unavailable.');
  const response=await exchange(ctx,{cmd,args:{...args,scope:hash(['detection-owner-v1',owner])}},timeoutMs);
  const hello=response?.hello;
  // A hello carrying error is the engine's own busy signal (its slots are taken; the kernel relays it with reply null): retry, never reinstall.
  if(hello?.error!==undefined)fail(503,'The detection engine is busy; retry shortly.');
  if(!hello||hello.protocol!==expected.protocol||hello.engine!==expected.engine||hello.buildHash!==expected.buildHash)refuse('The installed detection engine does not match this package build.');
  if(response.reply?.error)fail(503,response.reply.error.message||'Detection could not complete.');
  if(!response.reply?.result)fail(503,'Detection returned no complete result.');
  return {...response.reply.result,engineBuild:hello.buildHash};
 };
}
