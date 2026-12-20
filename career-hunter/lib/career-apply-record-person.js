'use strict';
const fs=require('node:fs'),path=require('node:path');
const {createChildLogger}=require('@/shared/logger');
const packet=require('./career-apply-packet'),answers=require('./career-apply-answers'),place=require('./career-job-place'),written=require('./career-apply-written');
const salary=require('./career-apply-salary');
const logger=createChildLogger({module:'career-apply-record-person'});
const MAX_RECORD=4*1024*1024,MAX_LETTER=1100,MAX_TEXT=40000;
const words=value=>typeof value==='string'||typeof value==='number'?String(value).replace(/\s+/g,' ').trim():'';
const list=value=>Array.isArray(value)?value:[];

/** @description The record's roles with their dates, optional location, deliverables and skills. @param {object} careerDb @returns {object[]} */
const rolesOf=careerDb=>list(careerDb?.roles).filter(role=>role&&typeof role==='object').slice(0,60)
 .map(role=>{
  const deliverables=list(role.deliverables).map(words).filter(Boolean).slice(0,12).map(s=>s.slice(0,300));
  const skills=list(role.skills).map(words).filter(Boolean).slice(0,24).map(s=>s.slice(0,80));
  return {title:words(role.title),org:words(role.org||role.employer),start:words(role.start)||null,end:words(role.end)||null,
   ...(words(role.location)?{location:words(role.location)}:{}),...(deliverables.length?{deliverables}:{}),...(skills.length?{skills}:{})};
 });
/** @description Explicit years-per-skill entries from career_db.json (years_by_skill[]). @param {object} careerDb @returns {{skill:string,years:number}[]} */
const yearsBySkillOf=careerDb=>list(careerDb?.years_by_skill).filter(item=>item&&words(item.skill)&&item.years!==null&&item.years!==''&&Number.isFinite(Number(item.years)))
 .slice(0,60).map(item=>({skill:words(item.skill).slice(0,80),years:Number(item.years)}));
/** @description Every word the record's roles and skills use, for "do you have experience with ...". @param {object} careerDb @returns {string} */
function recordText(careerDb){
 const skills=Array.isArray(careerDb?.skills)?careerDb.skills:Object.values(careerDb?.skills&&typeof careerDb.skills==='object'?careerDb.skills:{}).flatMap(group=>list(group?.items||group));
 const parts=[...list(careerDb?.roles).flatMap(role=>[role?.title,role?.org,...list(role?.deliverables),...list(role?.skills)]),...skills,careerDb?.headline,careerDb?.summary];
 return parts.map(words).filter(Boolean).join(' . ').slice(0,MAX_TEXT);
}
/** @description The first two paragraphs of the job's letter, the words a "why us" box takes. @param {object|null} cover @returns {string} */
function letterOf(cover){
 const paragraphs=list(cover?.paragraphs).map(words).filter(Boolean).slice(0,2);
 const text=paragraphs.join(' ');return text.length<=MAX_LETTER?text:text.slice(0,MAX_LETTER).replace(/\s+\S*$/,'');
}
/**
 * @description The person view for one job. @param {object} input {profile (normalizeAutofillProfile), standing, saved (Saved
 * answers' list), attest, careerDb, cover, posting {id,company,title,location,lat,lon,remote}, home (Matching area or null), today, now (ms)}
 * @returns {object} What career-apply-record-rules.js settle() reads.
 */
/** @description Every string a value holds, however deep (a named-accounts group is lists of names). @param {*} value @returns {string[]} */
const strings=(value,depth=0)=>depth>4?[]:typeof value==='string'?[value]:Array.isArray(value)?value.flatMap(item=>strings(item,depth+1))
 :value&&typeof value==='object'?Object.values(value).flatMap(item=>strings(item,depth+1)):[];
/** @description The employers, clients and accounts the record names besides its roles: its employers, named accounts and project ledger. */
function orgsText(careerDb){
 const parts=[...list(careerDb?.employers).map(item=>item?.name),...strings(careerDb?.named_accounts),...list(careerDb?.project_ledger).flatMap(item=>[item?.job,item?.project])];
 return parts.map(words).filter(Boolean).join(' . ').slice(0,MAX_TEXT);
}
/** @description The pay the job's posting lists (career-apply-salary listed), or null when its row was read without it. @param {object} posting @returns {object|null} */
const payOf=posting=>'description' in posting||'salarySource' in posting?salary.listed(posting):null;
function view({profile,standing,saved,attest,careerDb,cover,posting,home,today,now}){
 const facts=packet.facts(profile||{},standing||{}),roles=rolesOf(careerDb),current=roles.find(role=>!role.end)||roles[0];
 if(words(current?.org))facts['work.employer']=words(current.org);
 const job=posting?place.decorate({title:posting.title,location:posting.location,remote:posting.remote,lat:posting.lat,lon:posting.lon},home||null):null;
 return {facts,standing:standing||{},saved:list(saved).map(item=>({text:words(item.text),value:words(item.value),...(item.source==='automatic'?{automatic:true}:{})})),ownPay:list(saved).some(item=>written.payAnswer(item)&&!!words(item.value)),attest:{terms:attest?.terms===true,selfIdSignature:attest?.selfIdSignature===true},
  roles,yearsBySkill:yearsBySkillOf(careerDb),...(careerDb?.career_years!==null&&careerDb?.career_years!==''&&Number.isFinite(Number(careerDb?.career_years))?{careerYears:Number(careerDb.career_years)}:{}),
  education:packet.education(careerDb||{}),recordText:recordText(careerDb),orgsText:orgsText(careerDb),currentTitle:words(current?.title),
  home:home?{near:words(home.near),radiusMiles:Number(home.radiusMiles),includeRemote:home.includeRemote===true}:null,
  postingId:Number.isSafeInteger(posting?.id)?posting.id:null,
  job:job?{company:words(posting.company),title:words(posting.title),location:job.location,workplaceType:job.workplaceType,distanceMiles:job.distanceMiles,officeMiles:place.officeMiles(posting,home||null),
   place:{city:words(posting.jobCity),stateAbbrev:words(posting.jobState)},pay:payOf(posting)}:null,
  country:facts['address.country']||'',state:facts['address.state']||'',stateAbbrev:facts['address.state_abbrev']||'',city:facts['address.city']||'',
  letter:letterOf(cover),today:today||new Date().toISOString().slice(0,10),now:Number.isFinite(now)?now:Date.now()};
}
/** @description One of the person's JSON files, or null when it is missing; a link or an oversized file is refused. */
function readJson(file){
 let stat;try{stat=fs.lstatSync(file);}catch(error){if(error.code==='ENOENT')return null;throw error;}
 if(!stat.isFile()||stat.isSymbolicLink()||stat.size>MAX_RECORD)throw Object.assign(Error('A record file is unavailable.'),{code:'record_unavailable'});
 return JSON.parse(fs.readFileSync(file,'utf8'));
}
/** @description The letter Career wrote for one job (its folder's application.json), or null; one outside the store is never read. */
function letterFor(dir,row){
 try{const folder=row?.resume_path&&path.dirname(path.resolve(dir,row.resume_path));
  if(folder&&path.resolve(folder).startsWith(path.resolve(dir)+path.sep))return readJson(path.join(folder,'application.json'))?.generated?.cover||null;}
 catch(error){logger.error({err:error,postingId:row?.id},'letter unreadable for answers from the record');}
 return null;
}
/** @description What every job of the person shares: Saved answers, the record and the Matching area, each empty (logged) when unreadable. */
function shared(dir,deps){
 const saved=answers.read(dir);let careerDb=null,home=null;
 try{careerDb=readJson(path.join(dir,'career_db.json'));}catch(error){logger.error({err:error},'record unreadable for answers from the record');}
 try{home=deps.home(dir);}catch(error){logger.error({err:error},'matching area unreadable for answers from the record');}
 return {saved,careerDb,home};
}
/**
 * @description The person view for one of the signed-in person's jobs, read from their own store. A file that cannot be
 * read leaves its part empty (logged), so a rule that needs it settles nothing rather than guessing.
 * @param {string} sub The signed-in person. @param {string} dir Their store. @param {number} postingId The job.
 * @param {{profile:Function,posting:Function,home:Function}} deps loadAutofillProfile, the job's row, the Matching area.
 * @returns {Promise<object>} The view.
 */
async function forJob(sub,dir,postingId,deps){
 const {saved,careerDb,home}=shared(dir,deps),row=deps.posting(sub,postingId)||null;
 return view({profile:await deps.profile(sub),standing:saved.standing,saved:written.forJob(saved,postingId,row?.company||''),attest:saved.attest,careerDb,cover:letterFor(dir,row),posting:row,home});
}
/**
 * @description The person views for several of the signed-in person's jobs (Answers to review settles each question for
 * each job waiting on it), what they share read once. A job whose row cannot be read has no view (logged), so nothing is
 * settled for it. @param {string} sub @param {string} dir @param {number[]} postingIds @param {object} deps As forJob takes.
 * @returns {Promise<Map<number,object>>} The view of each job, by posting id.
 */
async function forJobs(sub,dir,postingIds,deps){
 const out=new Map(),ids=[...new Set(postingIds)].filter(Number.isSafeInteger);if(!ids.length)return out;
 const {saved,careerDb,home}=shared(dir,deps),profile=await deps.profile(sub);
 for(const postingId of ids){
  let row;try{row=deps.posting(sub,postingId)||null;}catch(error){logger.error({err:error,postingId},'job unreadable for answers from the record');continue;}
  if(row)out.set(postingId,view({profile,standing:saved.standing,saved:written.forJob(saved,postingId,row.company||''),attest:saved.attest,careerDb,cover:letterFor(dir,row),posting:row,home}));
 }
 return out;
}
module.exports={view,forJob,forJobs,recordText,orgsText,letterOf,rolesOf};
