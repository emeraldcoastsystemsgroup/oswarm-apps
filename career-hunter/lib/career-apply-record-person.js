/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.78.0 (answers from the person's record, design career-self-improving-applications-2026-11-27 part 3): the person view career-apply-record-rules.js answers from, built only from the signed-in person's own store for one job: the facts an approval may type (career-apply-packet.js facts, with this employer and the current one), the record's roles and education with their dates, the words the roles and skills use, the standing answers, every saved answer, the Attestations switches, the Matching area (home, radius, remote), the job's company, place and distance from home, and the first two paragraphs of the letter Career wrote for this job. view() is pure; forJob() reads the files. Nothing here is written, and nothing is named for one person.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Career 1.79.1 (Answers to review settles what the record answers): forJobs() gives the view of several of the person's jobs, reading what they share (Saved answers, the record, the Matching area, the profile) once and each job's row and letter apart; a job whose row cannot be read has no view, so nothing is settled for it. forJob() reads the same parts the same way.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.3: the view also says which job it is (postingId: the question bank puts the questions that stopped this job first), the miles from home to the posting's own place even when the job is remote (job.officeMiles, career-job-place officeMiles: its city point or the nearest city its place words name, where its office is, for office days and relocation), the moment it was made (now: today's date where the person lives), and the employers, clients and accounts the record names besides its roles (orgsText: the record's employers, named accounts and project ledger, so a question about having worked at an employer the record names only as a client stays the person's).
 * 4 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.7: the view's saved answers are those this job may carry (career-apply-written.js forJob): a written or pay answer only for a job it was approved or typed for, so no rule copies it into another job's answers in other words.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.9 (a pay question answered from the range the employer lists, the owner's rule of 2026-11-28): the job carries the pay its posting lists (job.pay, career-apply-salary.js listed(): the posting's own words, else the row's listed range, and whether it says pay depends on location), but only when the row was read with them (career-apply-routes postingRow's description and salary columns), so a view built without them never reads as a posting that lists nothing; the job's own city and state (job.place, the corpus row's), for a job that is not remote; and whether the person gave their own pay answer for this job (ownPay: a pay answer among the Saved answers this job carries).
 * 6 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.13 (an Employment block's boxes answered from the role in its place, career-apply-record-history.js): a role also carries its location where the record has one (Work history's location, '' when none), so a Location box of its block is answered only from it; a role without one is exactly as before.
 * 7 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.15 (the quality plan of 2026-11-30, item 2): the view's saved answers are also those of this job's employer (career-apply-written forJob with the job's company): an answer to a question about one employer itself is never another employer's.
 * 8 | maintainer@emeraldcoastsystemsgroup.com | Career 1.81.0: roles carry deliverables and skills (bounded) and the person view carries yearsBySkill (career_db.json years_by_skill[]) and careerYears so career-apply-record-facts.js can derive years-in-field and prior-employment answers directly from the record.
 */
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
 return {facts,standing:standing||{},saved:list(saved).map(item=>({text:words(item.text),value:words(item.value)})),ownPay:list(saved).some(item=>written.payAnswer(item)&&!!words(item.value)),attest:{terms:attest?.terms===true,selfIdSignature:attest?.selfIdSignature===true},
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
