'use strict';
const queue=require('./career-submission-queue');
const {norm}=require('./career-apply-record-rules');
const country=require('./career-job-country');
const jobAge=require('./career-job-age');

const FIELD='apply_for_me',PER_EMPLOYER=2,MOST_PER_EMPLOYER=10;
/** The window the employer limit counts applications in, its bounds, and the most overrides. */
const WINDOW_DAYS=50,MOST_WINDOW_DAYS=365,MOST_OVERRIDES=50,DAY_MS=86_400_000;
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
 const per=perOk(kept.per_employer)?kept.per_employer:PER_EMPLOYER;
 const ready=Object.fromEntries(ACCOUNTS.map(([id])=>[id,kept.ready?.[id]===true]));
 const windowDays=windowOk(kept.window_days)?kept.window_days:WINDOW_DAYS;
 return {on:kept.on===true,perEmployer:per,windowDays,overrides:overridesOf(kept.overrides),ready,since:typeof kept.since==='string'&&Number.isFinite(Date.parse(kept.since))?kept.since:null};
}
/** @description Whether a number is a per-employer limit: a whole number from 1 to 10. */
const perOk=value=>Number.isSafeInteger(value)&&value>=1&&value<=MOST_PER_EMPLOYER;
/** @description Whether a number is a window: a whole number of days from 1 to 365 (never 0: there is no unlimited window). */
const windowOk=value=>Number.isSafeInteger(value)&&value>=1&&value<=MOST_WINDOW_DAYS;
/** @description The overrides as kept: {employerKey: n}, each key an employer (employerKey) and n from 1 to 10, at most 50. */
function overridesOf(kept){
 if(!kept||typeof kept!=='object'||Array.isArray(kept))return {};
 return Object.fromEntries(Object.entries(kept).map(([name,n])=>[employerKey(words(name,120)),n]).filter(([key,n])=>key&&perOk(n)).slice(0,MOST_OVERRIDES));
}
/**
 * @description The overrides after a change from Saved answers: {employer: n} adds or sets the employer's own limit (1 to
 * 10), {employer: null} removes it; at most 50. @param {object} current read().overrides. @param {*} changes @returns {object}
 */
function changeOverrides(current,changes){
 if(!changes||typeof changes!=='object'||Array.isArray(changes)||!Object.keys(changes).length)fail('Name an employer and its number of applications, or remove one.');
 const next={...current};
 for(const [name,n] of Object.entries(changes)){
  const key=employerKey(words(name,120));
  if(!key)fail('Name the employer an override is for.');
  if(n===null){delete next[key];continue;}
  if(!perOk(n))fail(`An override is from 1 to ${MOST_PER_EMPLOYER} applications to one employer.`);
  next[key]=n;
 }
 if(Object.keys(next).length>MOST_OVERRIDES)fail(`At most ${MOST_OVERRIDES} employers have an override.`);
 return next;
}
/**
 * @description The setting as apply_profile.json keeps it after a change from Saved answers: on, the per-employer limit
 * (a whole number from 1 to 10) and the account switches, each only from its choices. Switching it on starts a new run
 * (since is now), so the jobs that ended in an earlier run may be tried again. @param {object} current read() now.
 * @param {object} values Some of {on, perEmployer, ready:{workday, brassring}}. @param {number} [now] @returns {object}
 */
function change(current,values,now=Date.now()){
 if(!values||typeof values!=='object'||Array.isArray(values)||!Object.keys(values).length||Object.keys(values).some(key=>!['on','perEmployer','ready','windowDays','overrides'].includes(key)))
  fail('Change Apply for me, the most applications to one employer, the days they are counted in, an employer\'s override, or which sites have your account ready.');
 if('windowDays' in values&&!windowOk(values.windowDays))fail(`Count applications over 1 to ${MOST_WINDOW_DAYS} days.`);
 const overrides='overrides' in values?changeOverrides(current.overrides||{},values.overrides):current.overrides||{};
 if('on' in values&&typeof values.on!=='boolean')fail('Switch Apply for me on or off.');
 if('perEmployer' in values&&!(Number.isSafeInteger(values.perEmployer)&&values.perEmployer>=1&&values.perEmployer<=MOST_PER_EMPLOYER))
  fail(`Choose from 1 to ${MOST_PER_EMPLOYER} applications to one employer.`);
 const ready=values.ready;
 if('ready' in values&&(!ready||typeof ready!=='object'||Array.isArray(ready)||!Object.keys(ready).length||Object.entries(ready).some(([id,on])=>!ACCOUNTS.some(([known])=>known===id)||typeof on!=='boolean')))
  fail('Mark only Workday or BrassRing ready, on or off.');
 const next={...current,...values,ready:{...current.ready,...(ready||{})}};
 const since=next.on&&!current.on?new Date(now).toISOString():current.since;
 return {on:next.on,per_employer:next.perEmployer,window_days:next.windowDays||WINDOW_DAYS,overrides,ready:next.ready,since};
}
/**
 * @description One employer however its boards spell it (co_key): lower-case words, accents folded, the legal words
 * dropped, so "Acme" and "Acme Industries" are the same employer. @param {string} name @returns {string}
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
/**
 * @description Whether an application counts in the window: sent within the last windowDays days, or on a day Career does not
 * know (it counts, so the limit is never passed for want of a date). @param {{appliedAt?:string}} job
 * @param {{windowDays:number}} setting @param {number} [now] @returns {boolean}
 */
function within(job,setting,now=Date.now()){
 const at=Date.parse(job?.appliedAt||'');
 return !Number.isFinite(at)||at>=now-(setting?.windowDays||WINDOW_DAYS)*DAY_MS;
}
/** @description An employer's own limit: its override, else Most applications to one employer. @returns {number} */
const limitFor=(company,setting)=>setting.overrides?.[employerKey(company)]??setting.perEmployer;
/**
 * @description The jobs that count against an employer's limit: sent within the window, tried on the employer's site within
 * it (an assisted application that reached the site, sent or not), and waiting in Fill in several; each job once.
 * @returns {Map<string,object[]>}
 */
function counted(applied,queued,setting,now,tried=[]){
 const out=new Map(),seen=new Set();
 const add=(job,how)=>{const key=employerKey(job.company),id=job.id??job.postingId;if(!key||seen.has(id))return;seen.add(id);if(!out.has(key))out.set(key,[]);out.get(key).push({...job,how});};
 for(const job of applied)if(within(job,setting,now))add(job,'applied');
 for(const job of tried)if(within(job,setting,now))add(job,'tried');
 for(const entry of queued)add(entry,'queued');
 return out;
}
/** @description A job at an employer the person excluded (rules.excluded: employer key to the words they excluded it by), or null. */
function excludedWhy(job,{excluded}={}){
 const said=excluded instanceof Map?excluded.get(employerKey(job.company)):null;
 return said?{code:'excluded',why:`You excluded ${words(said,160)}.`}:null;
}
/** How a job that fills an employer's limit is named in the reason. */
const FILLS={applied:'sent',queued:'waiting in Fill in several',picked:'chosen first',started:'started in Fill in several',back:'put back first',tried:'tried on its site'};
/**
 * @description Past the per-employer limit, with the jobs that fill it, or null. @param {{company:string}} job
 * @param {Map<string,object[]>} taken The jobs filling each employer's limit ({title, how}), by employerKey. @param {{perEmployer:number}} setting
 * @returns {{code:string,why:string}|null}
 */
function overLimit(job,taken,setting){
 // The job itself never counts: going on with its own application is not another one.
 const own=job.postingId??job.id,most=limitFor(job.company,setting),list=(taken.get(employerKey(job.company))||[]).filter(one=>own===undefined||(one.postingId??one.id)!==own);
 if(list.length<most)return null;
 const which=list.slice(0,3).map(one=>`${words(one.title)} (${FILLS[one.how]})`).join(', ');
 const set=employerKey(job.company) in (setting.overrides||{})?' (your override for it)':'';
 return {code:'limit',why:`Career applies to at most ${most} ${most===1?'job':'jobs'} at ${words(job.company)||'one employer'} in ${setting.windowDays||WINDOW_DAYS} days${set}, and these fill it: ${which}.`};
}
/**
 * @description Choose the next jobs from the person's saved jobs, in the order Career applies: the ones inside their rules,
 * best fit first, the newest posting first among equal fits; and the ones left out, each with its reason in words.
 * @param {{jobs:object[],applied:object[],queued:object[],ended:Set<number>,setting:object,rules:object}} input `jobs`: the
 * saved jobs ({id, title, company, status, active, ai_fit_score, posted_date, first_seen_at, location, workplaceType,
 * distanceMiles, site, url, companyHomepage}); `applied`: every job of theirs sent or later ({id, title, company, appliedAt}); `queued`: Fill in several's
 * jobs not yet ended ({postingId, title, company}); `tried`: their jobs whose assisted application reached the employer's site
 * ({postingId, title, company, appliedAt: when it last did}); `ended`: the jobs that ended in this run; `rules`: {home, remoteOnly,
 * country, excluded: Map of employer key to the words they excluded it by}. @returns {{picked:object[],left:object[]}}
 */
function choose({jobs,applied=[],queued=[],tried=[],ended=new Set(),setting,rules,now=Date.now()}){
 const taken=counted(applied,queued,setting,now,tried),seen=new Map(),inLine=new Set(queued.map(entry=>entry.postingId)),picked=[],left=[];
 const see=(job,how)=>{const key=employerKey(job.company)+'\n'+titleKey(job.title);if(!seen.has(key))seen.set(key,{...job,how});};
 for(const job of applied)see(job,'applied');for(const entry of queued)see(entry,'queued');
 for(const job of [...jobs].sort(byFitThenDate)){
  if(DONE.has(job.status)||job.status==='dismissed'||inLine.has(job.id)||ended.has(job.id))continue;
  const why=(job.active===0?{code:'closed',why:'The employer’s posting is no longer open.'}:null)
   ||(jobAge.isArchivedByAge(job,now)?{code:'archived',why:jobAge.ARCHIVED_BY_AGE_MESSAGE}:null)
   ||excludedWhy(job,rules)||noApplication(job)||outsideRules(job,rules)||abroadWhy(job,rules)
   ||sameJob(job,seen)||heldForAccount(job,setting)||overLimit(job,taken,setting);
  if(why){left.push({postingId:job.id,company:words(job.company),title:words(job.title),...why});continue;}
  see(job,'picked');
  const key=employerKey(job.company);if(key){if(!taken.has(key))taken.set(key,[]);taken.get(key).push({...job,how:'picked'});}
  picked.push(job);
 }
 return {picked,left};
}
module.exports={FIELD,ACCOUNTS,PER_EMPLOYER,MOST_PER_EMPLOYER,WINDOW_DAYS,MOST_WINDOW_DAYS,MOST_OVERRIDES,within,limitFor,DONE,PLACEHOLDER_HOSTS,read,change,employerKey,titleKey,byFitThenDate,noApplication,overLimit,choose};
