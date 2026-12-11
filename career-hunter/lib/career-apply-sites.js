/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | 1.71.0 (lane APPLY-G, Roger 2026-11-21: "there is more than workday ... are you fixing all posts or just workday"): which form an assisted application fills, moved out of career-apply-packet.js and widened past Workday, Greenhouse, Lever and Ashby. Seven more engines are named by their own hosts (SAP SuccessFactors, IBM Kenexa BrassRing, Amazon's own portal, Eightfold, SmartRecruiters, iCIMS, Oracle Recruiting Cloud and Oracle Taleo), each with its rules in lib/apply-profiles. A company careers page that embeds Greenhouse, Lever, Ashby or SmartRecruiters is resolved, from the company's engine and token and the posting's own engine id that Career's source already recorded (else the page's gh_jid or ashby_jid), to the engine's own form address, the address the company's frame loads, so the run fills it in that engine's careful rules on one approved origin (the add-on reads the top frame only, and a run is approved for one origin). An iCIMS posting is opened at its in_iframe address and an amazon.jobs posting at its application on account.amazon.jobs, for the same reason. Any other public HTTPS employer site is no longer refused: it is the generic site, filled in Career's careful general rules (lib/apply-profiles/generic.json): only exact labels take his record's facts, everything else is his saved answer or a card, pages are moved with Next or Continue, and the run stops before any button that sends the application.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | 1.76.9 (the Temporal check run, 2026-11-26): an Ashby posting on Ashby's own host was opened at its posting address, whose Overview tab has no form; with "Application" no longer an opening word (1.76.8) the run filled nothing and said Ready. The run now opens the posting's /application address, as an embedded Ashby form already did.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | 1.76.11 (the Eightfold site lane, Lockheed Martin's real pages, 2026-11-26): an Eightfold posting is opened at its form's address (/careers/apply with the posting's pid and domain); the posting page holds file fields of its own, so the kernel refuses Apply Now there.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | 1.79.2 (the owner's apply-all run, 2026-11-27: Samsara, Alloy and Anduril stopped as "the run's tab went to another site"; Form Energy's form was "Page not found"). Greenhouse answers boards.greenhouse.io with a 301 to job-boards.greenhouse.io, another origin, and a board's job page on job-boards answers a 302 to the company's own careers page when the company set one, so every embedded form and every posting on boards.greenhouse.io left its approved origin before anything was read. A Greenhouse form, embedded or on Greenhouse's own host, is opened at https://job-boards.greenhouse.io/embed/job_app?for=<board>&token=<id>, which answers the form itself (the same fields and Submit application as the job page) and never redirects. Nine Ashby boards (Form Energy, Saronic, Cursor and others, 614 of Career's open Ashby postings) turned their jobs.ashbyhq.com pages off, which then answer 404; the address their own careers page frames, the application with embed=js, still answers the form. Every Ashby form is opened there.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | 1.79.3 (Roger's Chainguard Greenhouse run, 2026-11-27: after Career's Submit, Greenhouse emailed its security code from no-reply@us.greenhouse-mail.io, and a code may come only from the approved site's own domain, greenhouse.io, so the lookup could never take it): a site's profile may name its job site's own sending domains beside its rules, `mail` (plain host names, ten at most), which the packet keeps out of the rules the kernel reads and adds to the approved senders. Greenhouse's is greenhouse-mail.io. Every other key of a profile is as closed as before.
 * 6 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.7 (the owner, 2026-11-28: his submitted applications answered "Prefer not to say" to pronouns, "I don't wish to answer" to transgender and "Prefer not to disclose" to LGBTQ+, from: decline in their receipts): a site's rules no longer carry decline wordings (`decline` is gone from every profile and from the closed shape). The kernel's self-identification planner chose the site's decline option for any such question with no saved answer, card or standing fact; with none listed it asks the person for a required one and leaves an optional one blank.
 * 7 | maintainer@emeraldcoastsystemsgroup.com | Career 1.81.1: allow optional autofillDocument ('rtf'|'docx'|'pdf') and skills ({page, heading, label, max}) inside a site profile's closed shape while keeping decline refused.
 * 8 | maintainer@emeraldcoastsystemsgroup.com | Career 1.82.2: allow a generic corporate wrapper posting with a persisted `resolvedFormUrl` on one of Career's named ATS engines (such as `careers.unitedhealthgroup.com` redirecting to `uhg.taleo.net`) to open directly on that engine's single approved origin with its rules and mail senders.
 * 9 | maintainer@emeraldcoastsystemsgroup.com | 1.82.9 (Roger's Leonardo DRS, Atos and Syntax runs, 2026-12-11: "Career found more than one Submit button: Apply now; Apply now"): a SuccessFactors career site on the employer's own address (the source's ats type successfactors; 49 employers, about 28,000 open jobs) is filled in SuccessFactors' rules from its posting, and formFor says follow 'successfactors': the kernel lets the run follow the posting's Apply to SuccessFactors' own site once, before anything is typed, where Career's sign-in and account steps work. Before, such a posting was the generic site and the run never left the posting.
 * 10 | maintainer@emeraldcoastsystemsgroup.com | 1.82.10 (Roger's GovCIO and Viasat runs, 2026-12-11: "The run's tab went to another site"): a Jibe careers site on the employer's own address (source ats type jibe, about 20,000 jobs) takes the application on iCIMS, so it is filled in iCIMS's rules from its posting with follow 'icims', which the kernel lets the run follow (oshal-kernel apply_follow.rs `Icims`).
 * 11 | maintainer@emeraldcoastsystemsgroup.com | 1.82.13 (CACI's two runs, 2026-12-11: its posting's Eightfold "Upload resume" widget, which matches a résumé to jobs, read as a form's file field, so the run never pressed Apply Now and left "Upload resume" to him): an Eightfold job page on any host (/careers/job/<10 to 20 digits>) is opened at its own form, /careers/apply?pid=<the same digits> on that host, in Eightfold's rules.
 */
'use strict';
const fs=require('node:fs'),path=require('node:path');

/** The engines Career has rules for, by host, and the generic site, which has none: every other public employer site. */
const SITES=[['workday','Workday',[/(?:^|\.)myworkdayjobs\.com$/,/(?:^|\.)myworkday\.com$/,/(?:^|\.)myworkdaysite\.com$/]],
 ['greenhouse','Greenhouse',[/(?:^|\.)greenhouse\.io$/]],['lever','Lever',[/^jobs(?:\.eu)?\.lever\.co$/]],['ashby','Ashby',[/^jobs\.ashbyhq\.com$/]],
 ['successfactors','SAP SuccessFactors',[/(?:^|\.)successfactors\.(?:com|eu)$/,/(?:^|\.)sapsf\.(?:com|eu|cn)$/]],
 ['brassring','IBM Kenexa BrassRing',[/(?:^|\.)brassring\.com$/]],['amazon','Amazon Jobs',[/^(?:www\.|account\.)?amazon\.jobs$/]],
 ['eightfold','Eightfold',[/(?:^|\.)eightfold\.ai$/]],['smartrecruiters','SmartRecruiters',[/^(?:jobs|careers)\.smartrecruiters\.com$/]],
 ['icims','iCIMS',[/(?:^|\.)icims\.com$/]],['oracle','Oracle Recruiting Cloud',[/^[a-z0-9-]+\.fa(?:\.[a-z0-9-]+)?\.oraclecloud\.com$/]],
 ['taleo','Oracle Taleo',[/(?:^|\.)taleo\.net$/]],['generic','This employer’s own site',[]]];
const NAMED=SITES.filter(([id])=>id!=='generic').map(([id])=>id);
/** The required keys of a site's rules; optional autofillDocument and skills are validated separately. No decline wordings. */
const RULE_KEYS=['id','version','document','steps','press','fields','groups','equivalents','signature','upload'];
const OPTIONAL_RULE_KEYS=new Set(['autofillDocument','skills']);
/** The most sending domains a profile names beside its rules (`mail`, kept out of the rules the kernel reads). */
const MAX_MAIL=10;
const HOST=/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const TOKEN=/^[a-z0-9][a-z0-9_.-]{0,79}$/i,NUMBER=/^\d{1,20}$/,UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,SHORT=/^[a-z0-9-]{1,80}$/i;
/** How each embeddable engine's own form address is made from the company's token and the posting's engine id. */
/**
 * @description Greenhouse's own form for one posting: the embed address on job-boards.greenhouse.io, the one Greenhouse
 * address that answers the form itself. boards.greenhouse.io answers a 301 to job-boards (another origin), and a board's
 * job page answers a 302 to the company's careers page when the company set one; a run is approved for one origin.
 * @param {string} board The board's token. @param {string} id The posting's number. @returns {string}
 */
const greenhouseForm=(board,id)=>`https://job-boards.greenhouse.io/embed/job_app?for=${encodeURIComponent(board)}&token=${id}`;
const EMBEDS={
 greenhouse:{id:NUMBER,param:'gh_jid',url:greenhouseForm},
 lever:{id:UUID,param:null,url:(token,id)=>`https://jobs.lever.co/${encodeURIComponent(token)}/${id}/apply`},
 ashby:{id:UUID,param:'ashby_jid',url:(token,id)=>`https://jobs.ashbyhq.com/${encodeURIComponent(token)}/${id}/application?embed=js`},
 smartrecruiters:{id:SHORT,param:null,url:(token,id)=>`https://jobs.smartrecruiters.com/${encodeURIComponent(token)}/${id}`}};
const rulesCache=new Map();

/**
 * @description The exact hosts this installation says use an engine's form (package setting CAREER_APPLY_SITE_HOSTS),
 * for an employer whose own careers address fronts that engine's form. @returns {Record<string,string[]>} Engine id to
 * hosts; {} when the setting is absent. Throws when it is malformed, never half read.
 */
function installationHosts(){
 const raw=process.env.CAREER_APPLY_SITE_HOSTS;if(!raw)return {};
 let value;try{value=JSON.parse(raw);}catch{throw Error('CAREER_APPLY_SITE_HOSTS is not JSON');}
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.entries(value).some(([id,hosts])=>!NAMED.includes(id)
   ||!Array.isArray(hosts)||hosts.length>50||hosts.some(host=>typeof host!=='string'||!HOST.test(host))))
  throw Error(`CAREER_APPLY_SITE_HOSTS must be {"<${NAMED.join('|')}>":["host.name",...]}`);
 return value;
}
/** @description One site's id and name. @param {string} id @returns {{id:string,name:string}} */
const site=id=>{const found=SITES.find(([known])=>known===id);return {id:found[0],name:found[1]};};
/**
 * @description Which engine an address is on, by this installation's named hosts, else the engines' own hosts.
 * @param {string} url An https address. @returns {{id:string,name:string}|null} The engine, or null for none Career names.
 */
function siteFor(url){
 if(!URL.canParse(url))return null;
 const host=new URL(url).hostname.toLowerCase(),named=Object.entries(installationHosts()).find(([,hosts])=>hosts.includes(host));
 const found=named?named[0]:SITES.find(([id,,hosts])=>id!=='generic'&&hosts.some(pattern=>pattern.test(host)))?.[0];
 return found?site(found):null;
}
/**
 * @description The engine form a company careers page embeds, at the engine's own address: the company's engine and
 * token from Career's source, and the posting's engine id from that source, else from the page's own gh_jid or ashby_jid.
 * @param {object} posting {url, atsType, atsToken, atsJobId}. @returns {string|null} The engine's form address, or null.
 */
function embeddedForm(posting){
 const embed=EMBEDS[String(posting?.atsType||'').toLowerCase()],token=String(posting?.atsToken||'').trim();
 if(!embed||!TOKEN.test(token))return null;
 const own=String(posting.atsJobId??'').trim(),param=embed.param&&new URL(posting.url).searchParams.get(embed.param);
 const id=embed.id.test(own)?own:param&&embed.id.test(param)?param:null;
 return id?embed.url(token,id):null;
}
/** @description An iCIMS posting's own frame address (in_iframe=1): the page around it holds no form fields. @param {string} url @returns {string} */
function icimsFrame(url){
 const address=new URL(url);if(address.searchParams.get('in_iframe')!=='1')address.searchParams.set('in_iframe','1');
 return address.href;
}
/**
 * @description An amazon.jobs posting's application, which Amazon keeps on its account host: Apply on the posting leaves
 * www.amazon.jobs for account.amazon.jobs, and a run is approved for one origin. @param {string} url @returns {string}
 */
function amazonApplication(url){
 const address=new URL(url),id=/\/jobs\/(\d{1,20})(?:\/|$)/.exec(address.pathname)?.[1];
 return ['www.amazon.jobs','amazon.jobs'].includes(address.hostname)&&id?`https://account.amazon.jobs/jobs/${id}/apply`:url;
}
/**
 * @description An Ashby posting's own application tab, at the address a company's careers page frames (embed=js). The
 * posting's address opens its Overview, and the only way in from there is a tab named Application, a word the
 * application page shows too (so it cannot be an opening word). A board whose jobs.ashbyhq.com pages are turned off
 * answers 404 everywhere but at embed=js, which answers the same form on every board.
 * @param {string} url The posting, /<board>/<posting id>, or its /application. @returns {string} Its application with
 * embed=js; any other path as it is.
 */
function ashbyApplication(url){
 const address=new URL(url),parts=address.pathname.split('/').filter(Boolean);
 if(!(parts.length===2||parts.length===3&&parts[2]==='application')||!UUID.test(parts[1]))return url;
 address.pathname=`/${parts[0]}/${parts[1]}/application`;address.searchParams.set('embed','js');return address.href;
}
/**
 * @description A posting on Greenhouse's own host (a board's job page, on boards.greenhouse.io or job-boards, or an
 * embed address) at Greenhouse's own form ([greenhouseForm]). @param {string} url @returns {string} Any other path as it is.
 */
function greenhouseApplication(url){
 const address=new URL(url),parts=address.pathname.split('/').filter(Boolean);
 if(!/^(?:job-)?boards\.greenhouse\.io$/.test(address.hostname))return url;
 const [board,id]=parts.length===3&&parts[1]==='jobs'?[parts[0],parts[2]]
  :parts.join('/')==='embed/job_app'?[address.searchParams.get('for'),address.searchParams.get('token')]:[];
 return TOKEN.test(board||'')&&NUMBER.test(id||'')?greenhouseForm(board,id):url;
}
/**
 * @description An Eightfold posting's own application form. The posting's address (/careers?pid=...) shows the job,
 * and its Apply Now is refused there because that page already holds file fields; the form is /careers/apply with
 * the same pid and domain. @param {string} url The posting. @returns {string} Its form's address; any other path as it is.
 */
function eightfoldApplication(url){
 const address=new URL(url),job=EIGHTFOLD_JOB.exec(address.pathname);
 if(job){address.pathname='/careers/apply';address.search='';address.searchParams.set('pid',job[1]);return address.href;}
 if(address.pathname.replace(/\/+$/,'')!=='/careers'||!/^\d{1,20}$/.test(address.searchParams.get('pid')||''))return url;
 address.pathname='/careers/apply';return address.href;
}
/** An Eightfold job's own page on any host (searchcareers.caci.com/careers/job/1443154568454): its pid is 10 to 20 digits. */
const EIGHTFOLD_JOB=/^\/careers\/job\/(\d{10,20})\/?$/;
/** @description Where an engine's own form opens, when it is not the posting's address. @param {string} id @param {string} url @returns {string} */
const ownForm=(id,url)=>({icims:icimsFrame,amazon:amazonApplication,ashby:ashbyApplication,eightfold:eightfoldApplication,greenhouse:greenhouseApplication}[id]||(same=>same))(url);
/**
 * @description The form an assisted application fills and the rules it is filled in: the posting's own engine; else the
 * engine the company's page embeds, at that engine's own address; else the generic site at the posting's address.
 * @param {object} posting {url (a public https address), atsType, atsToken, atsJobId}.
 * @returns {{url:string,site:{id:string,name:string,embeddedOn?:string},follow?:string}} follow: the engine whose own site
 * the posting's Apply leads to, which the kernel lets the run follow (oshal-kernel apply_follow.rs).
 */
function formFor(posting){
 const own=siteFor(posting.url);
 if(own)return {url:ownForm(own.id,posting.url),site:own};
 const embedded=embeddedForm(posting),engine=embedded&&siteFor(embedded);
 if(engine)return {url:embedded,site:{...engine,embeddedOn:new URL(posting.url).hostname}};
 // A SuccessFactors career site on the employer's own address (careers.leonardodrs.com): the run opens the posting and
 // the kernel lets it follow the posting's Apply to SuccessFactors' own site (task.follow), where the account steps work.
 if(String(posting?.atsType||'').toLowerCase()==='successfactors')
  return {url:posting.url,site:{...site('successfactors'),embeddedOn:new URL(posting.url).hostname},follow:'successfactors'};
 // An Eightfold careers site on the employer's own address (CACI's searchcareers.caci.com): its form at /careers/apply.
 if(EIGHTFOLD_JOB.test(new URL(posting.url).pathname))
  return {url:eightfoldApplication(posting.url),site:{...site('eightfold'),embeddedOn:new URL(posting.url).hostname}};
 // A Jibe careers site (careers.govcio.com/jobs/<id>) takes the application on iCIMS: its Apply Now leads there.
 if(String(posting?.atsType||'').toLowerCase()==='jibe')
  return {url:posting.url,site:{...site('icims'),embeddedOn:new URL(posting.url).hostname},follow:'icims'};
 const rawResolved=typeof posting?.resolvedFormUrl==='string'?posting.resolvedFormUrl.trim():'';
 if(rawResolved&&URL.canParse(rawResolved)){
  const u=new URL(rawResolved),redirected=u.protocol==='https:'&&!u.username&&!u.password?siteFor(u.href):null;
  if(redirected)return {url:ownForm(redirected.id,u.href),site:{...redirected,embeddedOn:new URL(posting.url).hostname}};
 }
 return {url:posting.url,site:site('generic')};
}
/**
 * @description One site's rules (Appendix B), read from lib/apply-profiles and checked for their closed shape, with
 * the job site's own sending domains (`mail`) when its profile names them.
 * @param {string} id The site. @returns {object} The rules, frozen. Throws for a site Career does not know.
 */
function validSkillsRule(skills){
 if(skills===undefined)return true;
 if(!skills||typeof skills!=='object'||Array.isArray(skills))return false;
 const keys=Object.keys(skills).sort().join();
 if(keys!=='heading,label,max,page')return false;
 return typeof skills.page==='string'&&skills.page.length>0&&typeof skills.heading==='string'&&skills.heading.length>0
  &&Array.isArray(skills.label)&&skills.label.length>0&&skills.label.every(v=>typeof v==='string'&&v.length>0)
  &&Number.isSafeInteger(skills.max)&&skills.max>=1&&skills.max<=50;
}
function siteRules(id){
 if(rulesCache.has(id))return rulesCache.get(id);
 if(!SITES.some(([known])=>known===id))throw Object.assign(Error('Career has no rules for this form site.'),{code:'site_unsupported'});
 const rules=JSON.parse(fs.readFileSync(path.join(__dirname,'apply-profiles',id+'.json'),'utf8'));
 const {mail,...own}=rules;
 const requiredKeys=Object.keys(own).filter(key=>!OPTIONAL_RULE_KEYS.has(key)).sort().join(),wanted=[...RULE_KEYS].sort().join();
 const senders=mail===undefined||(Array.isArray(mail)&&mail.length<=MAX_MAIL&&mail.every(host=>typeof host==='string'&&HOST.test(host)));
 const autofillOk=own.autofillDocument===undefined||['rtf','docx','pdf'].includes(own.autofillDocument);
 if(requiredKeys!==wanted||!senders||!autofillOk||!validSkillsRule(own.skills)||rules.id!==id||!Number.isSafeInteger(rules.version)||!['docx','pdf'].includes(rules.document))
  throw Error('site rules '+id+' do not match their closed shape');
 const frozen=Object.freeze(rules);rulesCache.set(id,frozen);return frozen;
}
module.exports={SITES,siteFor,formFor,embeddedForm,siteRules,installationHosts};
