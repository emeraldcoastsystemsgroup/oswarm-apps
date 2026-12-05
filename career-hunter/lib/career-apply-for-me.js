/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.0, Apply for me (the owner, 2026-11-28: "use the oswarm app for jobs, no workarounds"; "lets limit that sort by fit and date"): the person's own setting and the rules that choose the next jobs, moved out of the outside apply-all driver (apply_all.py approve_more, company_counts, co_key, abroad, job_ready; plan_targets.py) into Career for any person. The setting is kept in apply_profile.json beside the other Saved answers as apply_for_me {on, per_employer, ready, since}: off unless the person switched it on, at most N applications to one employer (2 unless they chose another, 1 to 10), one switch per site family that needs the person's own account (Workday, BrassRing), and since, the moment it was last switched on, which starts a new run. choose() is pure: from the person's saved jobs it keeps the ones not applied, not in Fill in several and not ended in this run; leaves out, each with its reason in words, a closed posting, a job outside the Matching rules (remote, or within the person's distance of home; never one that means moving), a role in another country (career-job-country.js), the same job listed twice at one employer (the best fit is kept; the others are "the same job as ..."), a site whose account the person has not marked ready, and a job past the per-employer limit (submitted plus waiting, employer names folded so "Anduril" and "Anduril Industries" are one); and orders the rest best fit first, the newest posting first among equal fits, so the best fits fill each employer's limit.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.0 (the coordinator, 2026-11-28: TEKsystems postings whose address is the feed's placeholder, https://www.ats.com?jobId=..., 318 in the corpus, whose own job page carries the same placeholder; the site-gaps lane saw such a run end "Career cannot find the application form on this page"): a posting with no real online application is left out, "This posting has no online application.", before its documents could go into Generate again: its address is on a known placeholder host (ats.com), or it is a home page and no job (a bare address with no path and no query), or it is the employer's own home page as Career's source recorded it.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | The employer limit's reason is also what Fill in several and Answers to review say when they hold a job back (career-employer-limit.js): overLimit is exported, and a job that fills the limit may also be named "started in Fill in several" (on the computer, waiting for the person, at Review) or "put back first" (an earlier job of the same put-back).
 * 4 | maintainer@emeraldcoastsystemsgroup.com | Skip unapplied postings older than 60 days in choose() using career-job-age.js.
 */
'use strict';
const queue=require('./career-submission-queue');
const {norm}=require('./career-apply-record-rules');
const country=require('./career-job-country');
const jobAge=require('./career-job-age');

const FIELD='apply_for_me',PER_EMPLOYER=2,MOST_PER_EMPLOYER=10;
/** Site families whose forms need the person's own account there, each with its own switch: the site id and its name. */
const ACCOUNTS=Object.freeze([['workday','Workday'],['brassring','BrassRing']]);
/** Job statuses that are an application: sent, and anything after it. */
const DONE=new Set(['applied','interview','offer','rejected']);
/** Words a company's name carries that do not tell one employer from another (co_key's list, with a few more). */
const LEGAL=new Set(['inc','incorporated','llc','ltd','limited','corp','corporation','co','company','industries','technologies','technology','group','the','plc','llp','gmbh','holdings','international']);
/** A posting that says the job needs the person to move. */
const MOVE=/\brelocation (is )?(required|mandatory|needed)\b|\bmust (be willing to |be able to )?relocate\b|\brequires? relocation\b|\brelocate to\b/i;
const fail=message=>{throw new queue.SubmissionError('answers_invalid',message,400);};
const words=(value,limit=300)=>typeof value==='string'?value.replace(/[\u0000-\u001f\u007f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,limit):'';

/**
 * @description The person's Apply for me setting as kept in apply_profile.json, each part its default when absent or not
 * one of its choices: off, two jobs at one employer, no account site ready, never switched on.
 * @param {object} raw The parsed apply_profile.json. @returns {{on:boolean,perEmployer:number,ready:object,since:string|null}}
 */
function read(raw){
 const kept=raw&&typeof raw[FIELD]==='object'&&!Array.isArray(raw[FIELD])?raw[FIELD]:{};
 const per=Number.isSafeInteger(kept.per_employer)&&kept.per_employer>=1&&kept.per_employer<=MOST_PER_EMPLOYER?kept.per_employer:PER_EMPLOYER;
 const ready=Object.fromEntries(ACCOUNTS.map(([id])=>[id,kept.ready?.[id]===true]));
 return {on:kept.on===true,perEmployer:per,ready,since:typeof kept.since==='string'&&Number.isFinite(Date.parse(kept.since))?kept.since:null};
}
/**
 * @description The setting as apply_profile.json keeps it after a change from Saved answers: on, the per-employer limit
 * (a whole number from 1 to 10) and the account switches, each only from its choices. Switching it on starts a new run
 * (since is now), so the jobs that ended in an earlier run may be tried again. @param {object} current read() now.
 * @param {object} values Some of {on, perEmployer, ready:{workday, brassring}}. @param {number} [now] @returns {object}
 */
function change(current,values,now=Date.now()){
 if(!values||typeof values!=='object'||Array.isArray(values)||!Object.keys(values).length||Object.keys(values).some(key=>!['on','perEmployer','ready'].includes(key)))
  fail('Change Apply for me, the most applications to one employer, or which sites have your account ready.');
 if('on' in values&&typeof values.on!=='boolean')fail('Switch Apply for me on or off.');
 if('perEmployer' in values&&!(Number.isSafeInteger(values.perEmployer)&&values.perEmployer>=1&&values.perEmployer<=MOST_PER_EMPLOYER))
  fail(`Choose from 1 to ${MOST_PER_EMPLOYER} applications to one employer.`);
 const ready=values.ready;
 if('ready' in values&&(!ready||typeof ready!=='object'||Array.isArray(ready)||!Object.keys(ready).length||Object.entries(ready).some(([id,on])=>!ACCOUNTS.some(([known])=>known===id)||typeof on!=='boolean')))
  fail('Mark only Workday or BrassRing ready, on or off.');
 const next={...current,...values,ready:{...current.ready,...(ready||{})}};
 const since=next.on&&!current.on?new Date(now).toISOString():current.since;
 return {on:next.on,per_employer:next.perEmployer,ready:next.ready,since};
}
/**
 * @description One employer however its boards spell it (co_key): lower-case words, accents folded, the legal words
 * dropped, so "Anduril" and "Anduril Industries" are the same employer. @param {string} name @returns {string}
 */
function employerKey(name){
 const all=norm(name).split(' ').filter(Boolean),kept=all.filter(word=>!LEGAL.has(word));
 return (kept.length?kept:all).join(' ');
}
/** @description One job title's words, for "the same employer with the same title is one job". @param {string} title @returns {string} */
const titleKey=title=>norm(title);
/** @description The day a job was posted, YYYY-MM-DD: its posting date, else when Career first saw it; '' when neither. */
const postedDay=job=>String(job.posted_date||job.first_seen_at||'').slice(0,10);
/** @description Best fit first; among equal fits the newest posting first; then the job's id, so the order is the same every time. */
function byFitThenDate(a,b){
 const fit=value=>Number.isFinite(value)?value:-1,dayA=postedDay(a),dayB=postedDay(b);
 return fit(b.ai_fit_score)-fit(a.ai_fit_score)||(dayA===dayB?0:dayA<dayB?1:-1)||a.id-b.id;
}
/** Hosts a job feed gives as a posting's address when the posting has no application of its own (TEKsystems' feed: https://www.ats.com?jobId=...). */
const PLACEHOLDER_HOSTS=['ats.com'];
const NO_APPLICATION={code:'no-application',why:'This posting has no online application.'};
/** @description An address as one page: its host without www., its path without a trailing slash, and its query. */
function pageOf(value){
 let url;try{url=new URL(String(value||''));}catch{return null;}
 return url.hostname.toLowerCase().replace(/^www\./,'')+url.pathname.replace(/\/+$/,'')+url.search;
}
/**
 * @description Whether a posting has no real online application: its address is on a known placeholder host, or it is a
 * site's bare home page (no path and no query, so no job), or it is the employer's own home page as Career's source
 * recorded it (companyHomepage). @param {{url?:string,companyHomepage?:string}} job @returns {object|null} The reason, or null.
 */
function noApplication(job){
 let url;try{url=new URL(String(job.url||''));}catch{return NO_APPLICATION;}
 const host=url.hostname.toLowerCase();
 if(PLACEHOLDER_HOSTS.some(known=>host===known||host.endsWith('.'+known)))return NO_APPLICATION;
 if(url.pathname.replace(/\/+$/,'')===''&&!url.search)return NO_APPLICATION;
 const home=job.companyHomepage&&pageOf(job.companyHomepage);
 return home&&home===pageOf(job.url)?NO_APPLICATION:null;
}
/** @description The job's place as the Matching rules read it, or null when it is inside them. @returns {object|null} */
function outsideRules(job,{home,remoteOnly}){
 const text=[job.title,job.location].filter(Boolean).join(' ');
 if(MOVE.test(text))return {code:'area',why:'Its posting says the job needs you to move, and Career applies only where you would not have to.'};
 if(job.workplaceType==='remote')return home&&home.includeRemote===false?{code:'area',why:'It is remote, and your Matching area takes local jobs only.'}:null;
 if(remoteOnly)return {code:'area',why:'It is not remote, and your matching takes remote jobs only.'};
 if(!home)return {code:'area',why:'It is not remote, and your Matching area has no home, so Career cannot tell how far it is from you.'};
 if(!Number.isFinite(job.distanceMiles))return {code:'area',why:'It is not remote, and its posting does not say where it is, so Career cannot tell it is within your Matching area.'};
 if(job.distanceMiles>home.radiusMiles)return {code:'area',why:`It is ${Math.round(job.distanceMiles)} miles from ${words(home.near,160)}, past the ${home.radiusMiles} miles of your Matching area, so it would mean moving.`};
 return null;
}
/** @description A role in another country than the person's (the driver's abroad, for any country), or null. */
function abroadWhy(job,{country:home}){
 const found=country.abroad(job,home);if(!found)return null;
 return {code:'abroad',why:`Outside your rules: the role is in ${found.place} (${words(job.location,160)||'its title'}), not ${home.name}.`};
}
/** @description "Title at Company (job N)". */
const named=job=>`${words(job.title)||'this job'} at ${words(job.company)||'this employer'} (job ${job.postingId??job.id})`;
const HOW={applied:'which you already applied to',queued:'which is already in Fill in several',picked:'which Career applies to instead'};
/** @description Whether an earlier job is the same employer and the same title. @returns {object|null} */
function sameJob(job,seen){
 const earlier=seen.get(employerKey(job.company)+'\n'+titleKey(job.title));
 return earlier?{code:'duplicate',why:`The same job as ${named(earlier)}, ${HOW[earlier.how]}.`,same:earlier.postingId??earlier.id}:null;
}
/** @description A site whose form needs the person's own account, while they have not marked it ready. @returns {object|null} */
function heldForAccount(job,setting){
 const family=ACCOUNTS.find(([id])=>id===job.site?.id);
 if(!family||setting.ready[family[0]])return null;
 return {code:'account',site:family[0],why:`Needs your account on ${family[1]}.`,
  next:`Set up your account on ${family[1]}, then switch on “My ${family[1]} account is ready” under Apply for me on Saved answers.`};
}
/** @description The jobs that count against an employer's limit: sent, and waiting in Fill in several. @returns {Map<string,object[]>} */
function counted(applied,queued){
 const out=new Map(),add=(job,how)=>{const key=employerKey(job.company);if(!key)return;if(!out.has(key))out.set(key,[]);out.get(key).push({...job,how});};
 for(const job of applied)add(job,'applied');for(const entry of queued)add(entry,'queued');
 return out;
}
/** How a job that fills an employer's limit is named in the reason. */
const FILLS={applied:'sent',queued:'waiting in Fill in several',picked:'chosen first',started:'started in Fill in several',back:'put back first'};
/**
 * @description Past the per-employer limit, with the jobs that fill it, or null. @param {{company:string}} job
 * @param {Map<string,object[]>} taken The jobs filling each employer's limit ({title, how}), by employerKey. @param {{perEmployer:number}} setting
 * @returns {{code:string,why:string}|null}
 */
function overLimit(job,taken,setting){
 const list=taken.get(employerKey(job.company))||[];if(list.length<setting.perEmployer)return null;
 const which=list.slice(0,3).map(one=>`${words(one.title)} (${FILLS[one.how]})`).join(', ');
 return {code:'limit',why:`Career applies to at most ${setting.perEmployer} ${setting.perEmployer===1?'job':'jobs'} at ${words(job.company)||'one employer'}, and these fill it: ${which}.`};
}
/**
 * @description Choose the next jobs from the person's saved jobs, in the order Career applies: the ones inside their rules,
 * best fit first, the newest posting first among equal fits; and the ones left out, each with its reason in words.
 * @param {{jobs:object[],applied:object[],queued:object[],ended:Set<number>,setting:object,rules:object}} input `jobs`: the
 * saved jobs ({id, title, company, status, active, ai_fit_score, posted_date, first_seen_at, location, workplaceType,
 * distanceMiles, site, url, companyHomepage}); `applied`: every job of theirs sent or later ({id, title, company}); `queued`: Fill in several's
 * jobs not yet ended ({postingId, title, company}); `ended`: the jobs that ended in this run; `rules`: {home, remoteOnly,
 * country}. @returns {{picked:object[],left:object[]}}
 */
function choose({jobs,applied=[],queued=[],ended=new Set(),setting,rules,now=Date.now()}){
 const taken=counted(applied,queued),seen=new Map(),inLine=new Set(queued.map(entry=>entry.postingId)),picked=[],left=[];
 const see=(job,how)=>{const key=employerKey(job.company)+'\n'+titleKey(job.title);if(!seen.has(key))seen.set(key,{...job,how});};
 for(const job of applied)see(job,'applied');for(const entry of queued)see(entry,'queued');
 for(const job of [...jobs].sort(byFitThenDate)){
  if(DONE.has(job.status)||job.status==='dismissed'||inLine.has(job.id)||ended.has(job.id))continue;
  const why=(job.active===0?{code:'closed',why:'The employer’s posting is no longer open.'}:null)
   ||(jobAge.isArchivedByAge(job,now)?{code:'archived',why:jobAge.ARCHIVED_BY_AGE_MESSAGE}:null)
   ||noApplication(job)||outsideRules(job,rules)||abroadWhy(job,rules)
   ||sameJob(job,seen)||heldForAccount(job,setting)||overLimit(job,taken,setting);
  if(why){left.push({postingId:job.id,company:words(job.company),title:words(job.title),...why});continue;}
  see(job,'picked');
  const key=employerKey(job.company);if(key){if(!taken.has(key))taken.set(key,[]);taken.get(key).push({...job,how:'picked'});}
  picked.push(job);
 }
 return {picked,left};
}
module.exports={FIELD,ACCOUNTS,PER_EMPLOYER,MOST_PER_EMPLOYER,DONE,PLACEHOLDER_HOSTS,read,change,employerKey,titleKey,byFitThenDate,noApplication,overLimit,choose};
