/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.11 (the lead's read of the owner's store, 2026-11-29 08:15 UTC: apply-runs.json held 480 of the 500 assisted-application runs Career keeps and never moved one out, so past 500 every approval that needed a new run was refused "Assisted application history is full.", whoever approved it, with Apply for me about to try 54 jobs again and 160 more to apply to): the archive of the person's finished runs, the folder apply-runs-archive beside apply-runs.json in their own store. One file a job, <postingId>.json ({version:1, postingId, runs:{<id>:<run>}}), so a job's page and its receipts read one small file; each run is kept exactly as apply-runs.json held it. A file is a regular file, never a link and with no second name, of at most 4 MiB and 500 runs, written 0600 through a fsynced temporary file renamed over it, as apply-runs.json is: the store copies it with every generation, so a reload or a kernel restart keeps it. Runs a job's file has no room for stay where they are. A file that cannot be read is logged (the caller's log) and left as it is, never written over, and the other jobs' files are still read. Which runs move is career-apply-runs.js's rule; this file only keeps them. Like apply-runs.json's own module it loads with no kernel module, so it takes the log from its caller.
 */
'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const queue=require('./career-submission-queue');
const DIR='apply-runs-archive',MAX_BYTES=4*1024*1024,MAX_PER_JOB=500;
const NAME=/^([1-9][0-9]{0,15})\.json$/;
const fail=(code,message,status=503)=>{throw new queue.SubmissionError(code,message,status);};

/** @description The archive folder of a person's store, or null when there is none. @param {string} dir @returns {string|null} */
function folderOf(dir){
 const folder=path.join(dir,DIR);let stat;
 try{stat=fs.lstatSync(folder);}catch(error){if(error.code==='ENOENT')return null;throw error;}
 if(!stat.isDirectory()||stat.isSymbolicLink())fail('runs_archive_unavailable','Assisted application history is unavailable.');
 return folder;
}
/** @description Make the archive folder, the person's own (0700). @param {string} dir @returns {string} */
function made(dir){const folder=path.join(dir,DIR);fs.mkdirSync(folder,{mode:0o700});return folder;}
/**
 * @description One job's archive file, refused unless it is whole: its own job, each run under its own id and of that job,
 * each passing the same check apply-runs.json's runs pass. @param {string} folder @param {number} postingId
 * @param {(id:string,run:object)=>boolean} valid @returns {{version:number,postingId:number,runs:object}|null} Null when the job has none.
 */
function readJob(folder,postingId,valid){
 const file=path.join(folder,postingId+'.json');let stat;
 try{stat=fs.lstatSync(file);}catch(error){if(error.code==='ENOENT')return null;throw error;}
 if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1||stat.size>MAX_BYTES)fail('runs_archive_unavailable','Assisted application history is unavailable.');
 const data=JSON.parse(fs.readFileSync(file,'utf8'));
 if(data?.version!==1||data.postingId!==postingId||!data.runs||typeof data.runs!=='object'||Array.isArray(data.runs)
   ||Object.entries(data.runs).some(([id,run])=>!valid(id,run)||run.postingId!==postingId))fail('runs_archive_invalid','Assisted application history needs repair.');
 return data;
}
/** @description Write one job's file whole, through a fsynced temporary file renamed over it. @returns {void} */
function writeJob(folder,data){
 const bytes=JSON.stringify(data)+'\n',file=path.join(folder,data.postingId+'.json'),temp=file+'.'+crypto.randomUUID()+'.tmp';
 try{fs.writeFileSync(temp,bytes,{mode:0o600,flag:'wx'});const fd=fs.openSync(temp,'r');try{fs.fsyncSync(fd);}finally{fs.closeSync(fd);}fs.renameSync(temp,file);}
 finally{try{fs.unlinkSync(temp);}catch(error){if(error.code!=='ENOENT')throw error;}}
}
/** @description The bytes one run takes in a file's runs: "<id>":<run>, @param {object} run @returns {number} */
const entryBytes=run=>Buffer.byteLength(JSON.stringify(run))+run.id.length+4;
/**
 * @description Add one job's runs to its file while it has room (MAX_PER_JOB runs, MAX_BYTES), oldest first as given; a
 * run the file already holds is written over, as an archive pass cut off before apply-runs.json was written left it.
 * @param {object} data The job's file. @param {object[]} list Its runs. @returns {string[]} The ids added.
 */
function fill(data,list){
 const added=[];let count=Object.keys(data.runs).length,bytes=Buffer.byteLength(JSON.stringify(data))+1;
 for(const run of list){
  const before=data.runs[run.id],grow=entryBytes(run)-(before?entryBytes(before):0);
  if(!before&&count>=MAX_PER_JOB||bytes+grow>MAX_BYTES)break;
  data.runs[run.id]=run;added.push(run.id);bytes+=grow;if(!before)count+=1;
 }
 return added;
}
/**
 * @description One job's file as an archive pass reads it, or null when it cannot be read (logged; its runs stay put).
 * @returns {object|null}
 */
function jobFile(folder,postingId,{valid,log}){
 try{return readJob(folder,postingId,valid)||{version:1,postingId,runs:{}};}
 catch(error){log.error({err:error,postingId},'apply runs archive of a job unreadable; its runs stay in apply-runs.json');return null;}
}
/**
 * @description Keep these runs in their jobs' archive files, each beside the runs its job already has there. A run its job's
 * file has no room for, or whose job's file cannot be read, is not kept here and stays in apply-runs.json.
 * @param {string} dir The person's store. @param {object[]} list The runs, oldest first.
 * @param {{valid:(id:string,run:object)=>boolean,log:object}} how The check apply-runs.json's runs pass, and the caller's log.
 * @returns {string[]} The ids now kept in the archive.
 */
function put(dir,list,how){
 if(!list.length)return [];
 const folder=folderOf(dir)||made(dir),jobs=new Map(),kept=[];
 for(const run of list){if(!jobs.has(run.postingId))jobs.set(run.postingId,[]);jobs.get(run.postingId).push(run);}
 for(const [postingId,runs] of jobs){
  const data=jobFile(folder,postingId,how);if(!data)continue;
  const added=fill(data,runs);if(!added.length)continue;
  writeJob(folder,data);kept.push(...added);
 }
 return kept;
}
/**
 * @description One job's archived runs; a file that cannot be read is refused (the caller logs it).
 * @param {string} dir @param {number} postingId @param {{valid:Function}} how @returns {object[]} Its runs, none when it has none.
 */
function forJob(dir,postingId,{valid}){
 if(!Number.isSafeInteger(postingId)||postingId<1)return [];
 const folder=folderOf(dir);if(!folder)return [];
 return Object.values(readJob(folder,postingId,valid)?.runs||{});
}
/** @description Every job that has an archive file, by posting id. @param {string} folder @returns {number[]} */
const jobsIn=folder=>fs.readdirSync(folder).map(name=>NAME.exec(name)).filter(Boolean).map(hit=>Number(hit[1])).filter(Number.isSafeInteger);
/**
 * @description Each job's file in turn, the ones that cannot be read logged and left out. @param {string} folder
 * @param {{valid:Function,log:object}} how @returns {Generator<object>} The files.
 */
function* files(folder,{valid,log}){
 for(const postingId of jobsIn(folder)){
  let data=null;
  try{data=readJob(folder,postingId,valid);}catch(error){log.error({err:error,postingId},'apply runs archive of a job unreadable; left out');}
  if(data)yield data;
 }
}
/**
 * @description Every archived run, each job's file read in turn. @param {string} dir @param {{valid:Function,log:object}} how
 * @returns {object[]}
 */
function all(dir,how){
 const folder=folderOf(dir);if(!folder)return [];
 const out=[];for(const data of files(folder,how))out.push(...Object.values(data.runs));
 return out;
}
/**
 * @description One archived run by its id, or null. @param {string} dir @param {string} id
 * @param {{valid:Function,log:object}} how @returns {object|null}
 */
function find(dir,id,how){
 const folder=folderOf(dir);if(!folder)return null;
 for(const data of files(folder,how))if(Object.hasOwn(data.runs,id))return data.runs[id];
 return null;
}
module.exports={DIR,MAX_BYTES,MAX_PER_JOB,put,forJob,all,find};
