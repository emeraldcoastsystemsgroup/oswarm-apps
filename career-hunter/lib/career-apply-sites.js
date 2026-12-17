'use strict';
const fs=require('node:fs'),path=require('node:path'),{validParts}=require('./career-apply-site-parts');

/** The engines Career has rules for, by host, and the generic site, which has none: every other public employer site. */
const SITES=[['workday','Workday',[/(?:^|\.)myworkdayjobs\.com$/,/(?:^|\.)myworkday\.com$/,/(?:^|\.)myworkdaysite\.com$/]],
 ['greenhouse','Greenhouse',[/(?:^|\.)greenhouse\.io$/]],['lever','Lever',[/^jobs(?:\.eu)?\.lever\.co$/]],['ashby','Ashby',[/^jobs\.ashbyhq\.com$/]],
 ['successfactors','SAP SuccessFactors',[/(?:^|\.)successfactors\.(?:com|eu)$/,/(?:^|\.)sapsf\.(?:com|eu|cn)$/]],
 ['brassring','IBM Kenexa BrassRing',[/(?:^|\.)brassring\.com$/]],['amazon','Amazon Jobs',[/^(?:www\.|account\.)?amazon\.jobs$/]],
 ['eightfold','Eightfold',[/(?:^|\.)eightfold\.ai$/]],['smartrecruiters','SmartRecruiters',[/^(?:jobs|careers)\.smartrecruiters\.com$/]],
 ['icims','iCIMS',[/(?:^|\.)icims\.com$/]],['oracle','Oracle Recruiting Cloud',[/^[a-z0-9-]+\.fa(?:\.[a-z0-9-]+)?\.oraclecloud\.com$/]],
 ['taleo','Oracle Taleo',[/(?:^|\.)taleo\.net$/]],['generic','This employer’s own site',[]]];
const NAMED=SITES.filter(([id])=>id!=='generic').map(([id])=>id);
/** The required keys of a site's rules; the optional ones (autofillDocument, skills and ADR-230's parts) are validated separately. No decline wordings. */
const RULE_KEYS=['id','version','document','steps','press','fields','groups','equivalents','signature','upload'];
const OPTIONAL_RULE_KEYS=new Set(['autofillDocument','skills','stepsBar','signin','confirm','blocks','pagedSubmit']);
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
 // An Eightfold careers site on the employer's own address (careers.example.com): its form at /careers/apply.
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
 if(requiredKeys!==wanted||!senders||!autofillOk||!validSkillsRule(own.skills)||!validParts(own)||rules.id!==id||!Number.isSafeInteger(rules.version)||!['docx','pdf'].includes(rules.document))
  throw Error('site rules '+id+' do not match their closed shape');
 const frozen=Object.freeze(rules);rulesCache.set(id,frozen);return frozen;
}
module.exports={SITES,siteFor,formFor,embeddedForm,siteRules,installationHosts};
