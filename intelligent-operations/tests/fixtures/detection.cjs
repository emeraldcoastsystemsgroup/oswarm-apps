'use strict';
const {spawn}=require('node:child_process'),net=require('node:net'),{after}=require('node:test'),{root}=require('./intake.cjs');
const {detectionEngine}=require('../../routes/detection-engine.js');
const SEARCH='http://127.0.0.1:35690',HEX=/^[a-f0-9]{64}$/;
/** Every rule index an engine of this test file was asked to publish, named as engine/percolation.py names it (ops-rules-<scope>-<revision>). The test search is shared by every file and every lane. */
const published=new Set();
/** The close of every engine of this test file that is still running. */
const running=new Set();
/** @description Delete rule indexes from the disposable test search. @param names Index names this file's engines were asked to publish. @returns The deletes the search refused or could not answer, each with its reason; a missing index is not one of them. */
async function dropIndexes(names){
 const failed=[];
 for(const name of names){try{const r=await fetch(SEARCH+'/'+name,{method:'DELETE'});if(!r.ok&&r.status!==404)failed.push(name+': HTTP '+r.status);}catch(error){failed.push(name+': '+error.message);}}
 return failed;
}
// Under node --test (never in a script such as lab/evaluate_recorded.cjs, where a hook would start a test harness) the file
// ends by closing every engine a case left running, then deleting whatever is left, a publish still in flight when its
// engine closed for instance, and fails when it cannot.
if(process.env.NODE_TEST_CONTEXT)after(async()=>{for(const close of [...running])await close();const failed=await dropIndexes([...published]);if(failed.length)throw Error('The detection fixture could not delete '+failed.length+' rule index(es) from the test search: '+failed.slice(0,5).join('; '));});
async function engineFixture(){
 const url=process.env.OSHAL_TEST_SEARCH;if(url!==SEARCH)throw Error('OSHAL_TEST_SEARCH must explicitly name disposable OpenSearch http://127.0.0.1:35690.');
 const child=spawn('python3',['server.py'],{cwd:root+'/engine',env:{...process.env,OPERATIONS_SEARCH_URL:url,OPERATIONS_ENGINE_PORT:'0'},stdio:['ignore','pipe','pipe']});let stderr='';child.stderr.on('data',b=>stderr+=b.toString());
 const port=await new Promise((resolve,reject)=>{let buffer='';const timer=setTimeout(()=>{child.kill();reject(Error('Engine did not start: '+stderr));},10000);child.once('exit',code=>{clearTimeout(timer);reject(Error('Engine exited '+code+': '+stderr));});child.stdout.on('data',bytes=>{buffer+=bytes;if(buffer.includes('\n')){clearTimeout(timer);resolve(JSON.parse(buffer.split('\n')[0]).listening);}});});
 const own=new Set();
 // Recorded before the request leaves: an index the engine creates and then fails to answer for is still this fixture's to delete.
 const record=request=>{const args=request?.args||{};if(request?.cmd==='publish'&&HEX.test(String(args.scope))&&HEX.test(String(args.revision))){const index='ops-rules-'+args.scope+'-'+args.revision;own.add(index);published.add(index);}};
 const intent=async(name,input)=>{if(name!=='engine.exchange')throw Error('Unexpected intent');record(input.request);return new Promise((resolve,reject)=>{
  const socket=net.connect({host:'127.0.0.1',port});let buffer='',hello;
  socket.setTimeout(55000,()=>{socket.destroy();reject(Error('Engine deadline'));});socket.on('error',reject);
  socket.on('data',bytes=>{buffer+=bytes.toString();let end;while((end=buffer.indexOf('\n'))>=0){const row=JSON.parse(buffer.slice(0,end));buffer=buffer.slice(end+1);if(!hello){hello=row;socket.write(JSON.stringify({...input.request,id:1})+'\n');}else{socket.end();resolve({hello,reply:row});}}});
 });};
 // close never throws, so the caller's database fixture still closes after it; a refused delete is retried and reported by the file's hook.
 // It runs once however often it is called, and an engine a signal already ended (exitCode null, signalCode set) is not waited for.
 let closing=null;
 const close=()=>closing||(closing=(async()=>{running.delete(close);child.kill();await new Promise(r=>child.exitCode!==null||child.signalCode!==null?r():child.once('exit',r));await dropIndexes([...own]);})());
 running.add(close);
 return {intent,engine:detectionEngine({appPackageDir:root,intent}),close};
}
module.exports={engineFixture};
