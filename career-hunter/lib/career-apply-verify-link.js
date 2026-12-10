/** CHANGE LOG
 * 4 | maintainer@emeraldcoastsystemsgroup.com | 1.82.3: enforce post-send MFA timestamp floor (`sentAfterMs` with 2s clock-skew tolerance), `excludeMessageIds` filtering (up to 32 Gmail message IDs), `atMs` + `messageId` on every `status: 'found'` response, and 4-16 char printable ASCII symbol access-code extraction (`34r?Jq5d6x`, `=$#6UF98e0`, `fPSKe1Fv+Y`, `$ck9yqo8uE`) for Oracle Taleo with zero token/code logging.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | 1.82.2: include Gmail Spam (`includeSpamTrash=true` with `-in:trash` in `q`), add Oracle Taleo (`taleo.net`, `oracle.com`) and optional redirected ATS `targetUrl` resolution (persisting `resolvedFormUrl` on generic wrapper postings so subsequent review/approval packets open on the real ATS origin), and extract deterministic temporary username/code and generated access codes (`tempUsername`, `tempCode`, `accessCode`, `kind: 'access_code' | 'temp_credentials'`) from multi-step ATS sign-in emails with zero token/credential logging.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | 1.82.1: extend Gmail inbox link lookup to detect pre-login vendor magic links and "open/continue your application" links across ATS engines (Eightfold, SmartRecruiters, iCIMS, Oracle, SuccessFactors, Lever, Ashby, Greenhouse, Workday, and custom employer domains) alongside account-verification links, returning `kind` (`verify` | `open_application`) and `openInBrowser` without consuming one-time sign-in tokens server-side.
 * 1 | maintainer@emeraldcoastsystemsgroup.com | 1.82.0: deterministic, no-LLM Gmail lookup and pre-activation of employer account-verification links (such as Workday "Verify your account" emails from myworkday.com / myworkdayjobs.com) for the signed-in owner's own postings and runs, strictly isolated by approved sender domain and exact employer origin, with zero URL/token logging.
 */
'use strict';
const fs=require('node:fs'),path=require('node:path');
const runs=require('./career-apply-runs'),help=require('./career-apply-help'),sites=require('./career-apply-sites');
const codes=require('./career-apply-codes'),board=require('./career-board-state');

const GMAIL='https://gmail.googleapis.com/gmail/v1/users/me/';
const ID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/,MESSAGE=/^[A-Za-z0-9_-]{1,64}$/;
const DEFAULT_LOOKBACK_MS=72*60*60*1000,MIN_LOOKBACK_MS=60*1000,MAX_LOOKBACK_MS=7*24*60*60*1000;
const MAX_LIST=10,MAX_READ=6,MAX_PART_BYTES=64000,TIMEOUT_MS=5500;
const SITE_SENDERS=Object.freeze({
 workday:['myworkday.com','myworkdayjobs.com'],
 taleo:['taleo.net','oracle.com'],
 smartrecruiters:['smartrecruiters.com'],
 eightfold:['eightfold.ai'],
 icims:['icims.com','icims.eu'],
 oracle:['oraclecloud.com','oracle.com'],
 successfactors:['successfactors.com','sapsf.com'],
 lever:['lever.co','hire.lever.co'],
 ashby:['ashbyhq.com'],
 greenhouse:['greenhouse-mail.io','greenhouse.io'],
});
const VERIFY_TEXT=/\b(?:verify|activate|confirm)\b[\s\S]{0,80}\b(?:account|email|address|registration|candidate)\b/i;
const VERIFY_PATH=/\/(?:activate|verify|confirm|account[-_]?verification|email[-_]?verification)(?:\/|$|\?)|[?&](?:activate|verify|verification|activation)=/i;
const VERIFY_LABEL=/\b(?:verify|activate|confirm)\b[\s\S]{0,40}\b(?:account|email|address|registration)?\b/i;
const MAGIC_TEXT=/\b(?:magic\s+link|sign[- ]?in\s+link|log[- ]?in\s+link|create\s+a?\s*user\s*name(?:\s+and\s+password)?|(?:temporary|temp)\s+(?:user\s*(?:name|id)?|login|password|passcode|code|pin)|(?:set|reset|create|establish)\s+(?:up\s+)?(?:your\s+|a\s+)?(?:password|user\s*name|account|credentials)|(?:use|click|open|follow|select)\s+(?:this|the|below)\s+link[\s\S]{0,64}\b(?:sign\s*in|log\s*in|open|continue|complete|resume|access|start|apply|password|account|user\s*name)|(?:sign\s*in|log\s*in|continue|open|complete|resume|access)\s+(?:to\s+)?(?:your\s+)?(?:application|applying|candidate\s+profile|candidate\s+account|candidate\s+portal))\b/i;
const MAGIC_PATH=/\/(?:magic[-_]?link|sign[-_]?in|login(?:\.jsf)?|auth|sso|continue|resume|candidate[-_]?portal|apply|accessmanagement|applyasguest|resetpassword|passwordreset|forgotpassword|changepassword|setpassword|registration)(?:\/|$|\?)|[?&](?:magic|magic_token|auth|auth_token|login_token|ott|jwt|session|ticket|token|code|key|guest_email)=/i;
const MAGIC_LABEL=/\b(?:sign\s*in|log\s*in|magic\s+link|create\s+(?:a\s+)?user\s*name|(?:set|reset|change|create)\s+(?:your\s+|a\s+)?password|access\s+(?:your\s+)?(?:application|account|profile)|open\s+(?:your\s+)?application|continue\s+(?:your\s+)?application|complete\s+(?:your\s+)?application|resume\s+(?:your\s+)?application|start\s+(?:your\s+)?application)\b/i;
const IGNORE_PATH=/\/(?:unsubscribe|opt[-_]?out|privacy|terms|legal|help|support|preferences|notifications)(?:\/|$|\?)|[?&](?:unsubscribe|optout)=/i;
const IGNORE_LABEL=/\b(?:unsubscribe|opt\s*out|privacy|terms|preferences|manage\s+notifications|help\s+center|view\s+in\s+browser)\b/i;
const JOB_ONLY_PATH=/\/job\/[^/]+$/i;
const TEMP_USER_RE=/\b(?:temporary\s+user\s*(?:name|id)|temp\s+user\s*(?:name|id)|user\s*name|login\s*id)\s*(?:is|:|-)\s*([A-Za-z0-9._@+-]{3,80})(?=\s|$|[.,;])/i;
const TEMP_CODE_RE=/\b(?:temporary\s+(?:password|passcode|code|pin)|temp\s+(?:password|passcode|code|pin)|one[- ]?time\s+(?:password|passcode))\s*(?:is|:|-)\s*([^\s<>"',;]{4,48})(?=\s|$|[.,;])/i;
const ACCESS_CODE_RE=/\b(?:generated\s+access\s+code|access\s+code|verification\s+code|security\s+code|one[- ]?time\s+(?:access\s+)?code)\s*(?:is|:|-)\s*([\x21-\x7e]{4,18})(?=\s|$|[<>])/gi;
const DURATION_RE=/^\d+(?:s|sec|secs|m|min|mins|h|hr|hrs|d|day|days)$/i;
const CONNECT='Connect the Gmail account you apply with, with mail read access, in Connections.';
const answer=(status,why)=>({status,why});

function readJson(file){
 try{const s=fs.lstatSync(file);if(!s.isFile()||s.isSymbolicLink()||s.nlink!==1||s.size>4*1024*1024)return null;return JSON.parse(fs.readFileSync(file,'utf8'));}
 catch{return null;}
}
function ownerEmail(dir){
 const profile=readJson(path.join(dir,'career_db.json'))?.profile||{};
 const applyProf=readJson(path.join(dir,'apply_profile.json'))||{};
 return String(profile.email||applyProf.email||'').trim().toLowerCase();
}
function decodeHtmlEntities(raw){
 return String(raw||'').replace(/&amp;/gi,'&').replace(/&#x([0-9a-f]{1,4});/gi,(_,h)=>String.fromCharCode(parseInt(h,16)))
  .replace(/&#(\d{1,5});/g,(_,d)=>String.fromCharCode(Number(d)));
}
function partList(part,depth=0){
 if(!part||depth>4)return [];
 return [part,...(Array.isArray(part.parts)?part.parts.slice(0,12).flatMap(item=>partList(item,depth+1)):[])].slice(0,24);
}
function partBody(part){
 return part?.body?.data?Buffer.from(String(part.body.data),'base64url').toString('utf8').slice(0,MAX_PART_BYTES):'';
}
/**
 * @description Extract `{href, label}` HTTPS links from a Gmail message's HTML and plain-text parts.
 * @param {object} message Gmail full-format message. @returns {{href:string,label:string}[]}
 */
function messageLinks(message){
 const all=partList(message.payload),links=[],seen=new Set();
 const add=(rawHref,rawLabel)=>{
  const href=decodeHtmlEntities(rawHref).trim().replace(/[)>.,;'"`]+$/,'');
  if(!/^https:\/\//i.test(href)||href.length>2048||!URL.canParse(href))return;
  const u=new URL(href);if(u.username||u.password||seen.has(u.href))return;
  const label=codes.readable(String(rawLabel||'')).replace(/\s+/g,' ').trim();
  if(IGNORE_PATH.test(u.pathname+u.search)||IGNORE_LABEL.test(label))return;
  seen.add(u.href);links.push({href:u.href,label});
 };
 for(const p of all.filter(item=>String(item.mimeType||'').toLowerCase()==='text/html')){
  const html=partBody(p);
  for(const m of html.matchAll(/<a\b[^>]*?\bhref\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a>/gi))add(m[1]||m[2]||m[3],m[4]);
  for(const m of html.matchAll(/https:\/\/[^\s"'<>]+/gi))add(m[0],'');
 }
 for(const p of all.filter(item=>String(item.mimeType||'').toLowerCase()==='text/plain')){
  for(const m of partBody(p).matchAll(/https:\/\/[^\s<>()]+/gi))add(m[0],'');
 }
 return links;
}
function classifyLink(u,label,isVerifyMail,isMagicMail){
 const pathAndQuery=u.pathname+u.search;
 if(isVerifyMail&&(VERIFY_PATH.test(pathAndQuery)||(VERIFY_LABEL.test(label)&&!JOB_ONLY_PATH.test(u.pathname)&&u.pathname.length>1)))return 'verify';
 if(isMagicMail&&(MAGIC_PATH.test(pathAndQuery)||(MAGIC_LABEL.test(label)&&u.pathname.length>1)))return 'open_application';
 return '';
}
function cleanAccessCode(raw){
 let token=String(raw||'').trim();
 if(/[.,;]$/.test(token)&&(token.length!==10||/^[A-Za-z0-9]+[.,;]$/.test(token))){
  token=token.replace(/[.,;]+$/,'');
 }
 if(token.length<4||token.length>16||!/^[\x21-\x7e]{4,16}$/.test(token))return '';
 if(/^https?:\/\//i.test(token)||DURATION_RE.test(token))return '';
 if(!(/\d/.test(token)||token.replace(/[^A-Z]/g,'').length>=6))return '';
 return token;
}
/**
 * @description Deterministically extract temporary username, temporary password/code, or generated access code from
 * an ATS email's readable text without invoking any model. Never logged.
 * @param {string} text `codes.wordsOf(message)` output. @returns {{tempUsername:string,tempCode:string,accessCode:string}}
 */
function extractTempCredentials(text){
 const clean=String(text||'');
 const tempUsername=TEMP_USER_RE.exec(clean)?.[1]?.trim()||'';
 const tempCode=TEMP_CODE_RE.exec(clean)?.[1]?.trim()||'';
 let accessCode='';
 for(const m of clean.matchAll(ACCESS_CODE_RE)){
  const candidate=cleanAccessCode(m[1]);
  if(candidate){accessCode=candidate;break;}
 }
 if(!accessCode&&!tempCode&&/\b(?:access|verification|security)\s+code\b/i.test(clean)){
  const cands=codes.candidates(clean);
  if(cands.length===1)accessCode=cands[0];
 }
 return {tempUsername,tempCode,accessCode};
}
/**
 * @description Pick verification or pre-login magic application links belonging strictly to `targetOrigins` (or an approved sender wrapper naming this tenant/company).
 * @param {object} message @param {string|string[]} targetOrigins @param {string[]} senders @param {string} company
 * @returns {{href:string,kind:'verify'|'open_application'}[]}
 */
function linkEntries(message,targetOrigins,senders,company){
 const origins=(Array.isArray(targetOrigins)?targetOrigins:[targetOrigins]).filter(Boolean);
 if(!origins.length)return [];
 const text=codes.wordsOf(message),isVerify=VERIFY_TEXT.test(text),isMagic=MAGIC_TEXT.test(text);
 if(!isVerify&&!isMagic)return [];
 const links=messageLinks(message),originSet=new Set(origins),byHref=new Map();
 for(const {href,label} of links){
  const u=new URL(href);if(!originSet.has(u.origin))continue;
  const kind=classifyLink(u,label,isVerify,isMagic);
  if(kind&&!byHref.has(href))byHref.set(href,{href,kind});
 }
 if(!byHref.size&&isMagic){
  const sameOrigin=links.filter(({href})=>{const u=new URL(href);return originSet.has(u.origin)&&u.pathname.length>1&&!JOB_ONLY_PATH.test(u.pathname);});
  if(sameOrigin.length===1)return [{href:sameOrigin[0].href,kind:'open_application'}];
 }
 if(byHref.size)return [...byHref.values()];
 const slugs=origins.map(o=>new URL(o).hostname.toLowerCase().split('.')[0]).filter(s=>s.length>=3);
 const normText=text.toLowerCase(),normCompany=String(company||'').trim().toLowerCase();
 const mentionsTenant=slugs.some(slug=>normText.includes(slug))||(normCompany.length>=3&&normText.includes(normCompany));
 if(!mentionsTenant)return [];
 for(const {href,label} of links){
  const u=new URL(href),host=u.hostname.toLowerCase();
  if(!senders.some(s=>host===s||host.endsWith('.'+s)))continue;
  const kind=classifyLink(u,label,isVerify,isMagic);
  if(kind&&!byHref.has(href))byHref.set(href,{href,kind});
 }
 return [...byHref.values()];
}
function verifyCandidates(message,targetOrigin,senders,company){
 return linkEntries(message,targetOrigin,senders,company).map(item=>item.href);
}
function validateAtsTarget(raw){
 const value=typeof raw==='string'?raw.trim():'';
 if(!value||value.length>2048||!URL.canParse(value))return null;
 const u=new URL(value);
 if(u.protocol!=='https:'||u.username||u.password)return null;
 const atsSite=sites.siteFor(u.href);
 if(!atsSite)return null;
 const form=sites.formFor({url:u.href});
 return {url:form.url,origin:new URL(form.url).origin,siteId:form.site.id};
}
function siteMailFor(siteId){
 let rulesMail=[];try{if(siteId)rulesMail=sites.siteRules(siteId).mail||[];}catch{rulesMail=[];}
 return [...rulesMail,...(SITE_SENDERS[siteId]||[])];
}
function parseTimingFilters(body){
 let sentAfterMs=null,excludeIds=new Set();
 if(body.sentAfterMs!==undefined&&body.sentAfterMs!==null){
  if(typeof body.sentAfterMs!=='number'||!Number.isFinite(body.sentAfterMs)||body.sentAfterMs<=0)
   return {error:answer('invalid','sentAfterMs must be a positive timestamp in milliseconds.')};
  sentAfterMs=Math.floor(body.sentAfterMs);
 }
 if(body.excludeMessageIds!==undefined&&body.excludeMessageIds!==null){
  if(!Array.isArray(body.excludeMessageIds)||body.excludeMessageIds.length>32||body.excludeMessageIds.some(id=>typeof id!=='string'||!MESSAGE.test(id)))
   return {error:answer('invalid','excludeMessageIds must be an array of up to 32 Gmail message IDs.')};
  excludeIds=new Set(body.excludeMessageIds);
 }
 return {sentAfterMs,excludeIds};
}
function resolveTarget(sub,dir,body,deps){
 const keys=Object.keys(body||{});
 if(!keys.length||keys.some(k=>!['postingId','runId','lookbackMs','activate','targetUrl','sentAfterMs','excludeMessageIds'].includes(k)))
  return {error:answer('invalid','Specify postingId or runId.')};
 const filters=parseTimingFilters(body);
 if(filters.error)return filters;
 let explicitTarget=null;
 if(body.targetUrl!==undefined){
  explicitTarget=validateAtsTarget(body.targetUrl);
  if(!explicitTarget)return {error:answer('invalid','targetUrl must be an HTTPS URL on a supported ATS form site.')};
 }
 let postingId=body.postingId===undefined?null:Number(body.postingId),origin='',siteId='',company='',sinceFloor=0;
 if(body.runId!==undefined){
  if(!ID.test(String(body.runId||'')))return {error:answer('invalid','Run ID is invalid.')};
  let saved;try{saved=runs.find(dir,body.runId);}catch{return {error:answer('not_found','That application run was not found.')};}
  postingId=postingId??saved.postingId;origin=String(saved.origin||'');siteId=String(saved.site||'');company=String(saved.company||'');
  const approvedMs=Date.parse(saved.approvedAt||'');if(Number.isFinite(approvedMs))sinceFloor=approvedMs-DEFAULT_LOOKBACK_MS;
 }
 if(filters.sentAfterMs!==null)sinceFloor=Math.max(sinceFloor,Math.max(0,filters.sentAfterMs-2000));
 if(!Number.isSafeInteger(postingId)||postingId<1)return {error:answer('invalid','Specify a valid postingId.')};
 let savedBoard=null;try{savedBoard=board.readBoardState(dir).jobs[postingId]||null;}catch{savedBoard=null;}
 const row=deps.posting?.(sub,postingId);
 if(!origin&&row?.url){
  const form=sites.formFor({url:row.url,atsType:row.company_ats_type||row.atsType,atsToken:row.company_ats_token||row.atsToken,
   atsJobId:row.ats_job_id||row.atsJobId,resolvedFormUrl:savedBoard?.resolvedFormUrl});
  origin=new URL(form.url).origin;siteId=form.site.id;company=company||String(row.company||'');
 }
 if(!origin&&explicitTarget){origin=explicitTarget.origin;siteId=explicitTarget.siteId;}
 if(!origin||!URL.canParse(origin))return {error:answer('not_found','No employer site origin found for this job.')};
 if(explicitTarget&&(!siteId||siteId==='generic')&&row?.url){
  try{board.updateBoardState(dir,postingId,{resolvedFormUrl:explicitTarget.url});}catch{/* optional board decoration */}
 }
 const applyProf=readJson(path.join(dir,'apply_profile.json'))||{};
 if(!help.read(applyProf).mailCodes)return {error:answer('off','“Read a verification code from my mail” is switched off in Saved answers.')};
 const email=ownerEmail(dir);if(!email)return {error:answer('unavailable','No application email address is saved on your record.')};
 const origins=[...new Set([explicitTarget?.origin,origin].filter(Boolean))];
 const mailList=[...siteMailFor(siteId),...(explicitTarget?siteMailFor(explicitTarget.siteId):[])];
 const senders=[...new Set(origins.flatMap(o=>help.senders(o,mailList)))].slice(0,10);
 const lookback=Number.isFinite(body.lookbackMs)?Math.min(MAX_LOOKBACK_MS,Math.max(MIN_LOOKBACK_MS,Math.floor(body.lookbackMs))):DEFAULT_LOOKBACK_MS;
 return {postingId,runId:body.runId||null,origin:origins[0],origins,siteId:explicitTarget?.siteId||siteId,company,email,senders,
  activate:body.activate!==false,sinceFloor,lookback,sentAfterMs:filters.sentAfterMs,excludeIds:filters.excludeIds};
}
function gmailApi(fetcher){
 return async apiPath=>{
  let response;
  try{response=await fetcher(GMAIL+apiPath,{method:'GET',signal:AbortSignal.timeout(TIMEOUT_MS)});}
  catch{throw Object.assign(Error('mailbox unreachable'),{why:'Your mailbox could not be read. '+CONNECT});}
  if(!response.ok)throw Object.assign(Error('mailbox refused'),{why:[401,403].includes(response.status)?CONNECT:`Your mailbox could not be read (HTTP ${response.status}).`});
  if(response.status!==204&&response.status!==205&&response.body!==null)return response.json();
  if(/^messages\?/.test(apiPath))return {};
  throw Object.assign(Error('mailbox empty'),{why:'Your mailbox could not be read: Gmail sent an empty answer.'});
 };
}
async function tryEgressGet(fetcher,url,kind){
 if(kind!=='verify')return null;
 const u=new URL(url),host=u.hostname.toLowerCase();
 if(!host.endsWith('.myworkdayjobs.com')||!VERIFY_PATH.test(u.pathname+u.search))return null;
 try{
  const res=await fetcher(url,{method:'GET',redirect:'manual',signal:AbortSignal.timeout(TIMEOUT_MS)});
  return res.status;
 }catch{return null;}
}
/**
 * @description Look up an employer account-verification link, pre-login magic/account-setup link, temporary credentials,
 * or generated access code from the owner's connected Gmail mailbox (including Spam, excluding Trash) for one of their
 * own postings or runs. Never pre-fetches one-time magic login links and never logs URLs, tokens, or codes.
 */
async function lookup(sub,dir,body,deps={},how={}){
 const now=how.now??Date.now(),fetcher=how.fetcher||fetch,log=how.log||(()=>{});
 const target=resolveTarget(sub,dir,body,deps);
 if(target.error)return target.error;
 const since=Math.max(target.sinceFloor||0,now-target.lookback);
 const minAt=target.sentAfterMs?Math.max(0,Math.floor(target.sentAfterMs)-2000):since;
 const api=gmailApi(fetcher);
 const said=(result,extra={})=>{log({postingId:target.postingId,runId:target.runId,origin:target.origin,status:result.status,...extra});return result;};
 try{
  const profile=await api('profile');
  if(String(profile?.emailAddress||'').trim().toLowerCase()!==target.email)
   return said(answer('unavailable','The connected Gmail mailbox is not the email on this application, so Career did not read it.'));
  const query=`after:${Math.floor(since/1000)} -in:trash from:(${target.senders.join(' OR ')})`;
  const listed=await api(`messages?maxResults=${MAX_LIST}&includeSpamTrash=true&q=${encodeURIComponent(query)}`);
  const ids=(Array.isArray(listed?.messages)?listed.messages:[]).map(m=>String(m?.id||'')).filter(id=>MESSAGE.test(id)&&!target.excludeIds.has(id)).slice(0,MAX_READ);
  const kept=[];
  for(const id of ids){
   const msg=await api('messages/'+encodeURIComponent(id)+'?format=full'),at=Number(msg?.internalDate),from=codes.sender(msg);
   const allowed=Boolean(from.domain)&&target.senders.some(s=>from.domain===s||from.domain.endsWith('.'+s));
   if(Number.isFinite(at)&&at>=minAt&&at>=since&&allowed&&!target.excludeIds.has(id))kept.push({id,at,from,msg});
  }
  kept.sort((a,b)=>b.at-a.at);
  for(const item of kept){
   const found=linkEntries(item.msg,target.origins,target.senders,target.company);
   const creds=extractTempCredentials(codes.wordsOf(item.msg));
   const credFields={...(creds.tempUsername?{tempUsername:creds.tempUsername}:{}),...(creds.tempCode?{tempCode:creds.tempCode}:{}),...(creds.accessCode?{accessCode:creds.accessCode}:{})};
   const noted={domain:item.from.domain,at:new Date(item.at).toISOString()};
   if(found.length>1)return said(answer('ambiguous','The newest verification message holds more than one activation link.'),noted);
   if(found.length===1){
    const {href,kind}=found[0];
    const activatedHttpStatus=target.activate?await tryEgressGet(fetcher,href,kind):null;
    const openInBrowser=kind==='open_application'||activatedHttpStatus===null;
    return said({status:'found',kind,openInBrowser,url:href,origin:new URL(href).origin,from:item.from.address,at:item.at,atMs:item.at,messageId:item.id,activatedHttpStatus,...credFields},noted);
   }
   if(creds.accessCode||(creds.tempUsername&&creds.tempCode)){
    const kind=creds.accessCode&&!creds.tempCode?'access_code':'temp_credentials';
    return said({status:'found',kind,openInBrowser:false,url:null,origin:target.origin,from:item.from.address,at:item.at,atMs:item.at,messageId:item.id,activatedHttpStatus:null,...credFields},noted);
   }
  }
  return said(answer('none','No account-verification or sign-in link email has arrived for this site yet.'));
 }catch(error){return said(answer('unavailable',String(error?.why||'Your mailbox could not be read.')));}
}
function register(router,run,deps){
 router.post('/apply-verify-link',run(async(req,res,sub,dir)=>{
  const out=await lookup(sub,dir,req.body||{},deps,{log:deps.log});
  if(out.status==='invalid')return res.status(400).json({error:out.why,code:'invalid_request'});
  if(out.status==='not_found')return res.status(404).json({error:out.why,code:'not_found'});
  res.json(out);
 }));
}
module.exports={lookup,register,messageLinks,verifyCandidates,linkEntries,extractTempCredentials};
