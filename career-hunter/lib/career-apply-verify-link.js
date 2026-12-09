/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | 1.82.0: deterministic, no-LLM Gmail lookup and pre-activation of employer account-verification links (such as Workday "Verify your account" emails from myworkday.com / myworkdayjobs.com) for the signed-in owner's own postings and runs, strictly isolated by approved sender domain and exact employer origin, with zero URL/token logging.
 */
'use strict';
const fs=require('node:fs'),path=require('node:path');
const runs=require('./career-apply-runs'),help=require('./career-apply-help'),sites=require('./career-apply-sites'),codes=require('./career-apply-codes');

const GMAIL='https://gmail.googleapis.com/gmail/v1/users/me/';
const ID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/,MESSAGE=/^[A-Za-z0-9_-]{1,64}$/;
const DEFAULT_LOOKBACK_MS=72*60*60*1000,MIN_LOOKBACK_MS=60*1000,MAX_LOOKBACK_MS=7*24*60*60*1000;
const MAX_LIST=10,MAX_READ=6,MAX_PART_BYTES=64000,TIMEOUT_MS=5500;
const VERIFY_TEXT=/\b(?:verify|activate|confirm)\b[\s\S]{0,80}\b(?:account|email|address|registration|candidate)\b/i;
const VERIFY_PATH=/\/(?:activate|verify|confirm|account[-_]?verification|email[-_]?verification)(?:\/|$|\?)|[?&](?:activate|verify|verification|token|activation)=/i;
const VERIFY_LABEL=/\b(?:verify|activate|confirm)\b[\s\S]{0,40}\b(?:account|email|address|registration)?\b/i;
const JOB_ONLY_PATH=/\/job\/[^/]+$/i;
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
  seen.add(u.href);links.push({href:u.href,label:codes.readable(String(rawLabel||'')).replace(/\s+/g,' ').trim()});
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
/**
 * @description Pick the verification link belonging strictly to `targetOrigin` (or an approved sender wrapper naming this tenant/company).
 * @param {object} message Gmail full-format message. @param {string} targetOrigin Approved HTTPS origin.
 * @param {string[]} senders Approved sender domains. @param {string} company Employer name. @returns {string[]} Matching URLs.
 */
function verifyCandidates(message,targetOrigin,senders,company){
 const text=codes.wordsOf(message);
 if(!VERIFY_TEXT.test(text))return [];
 const links=messageLinks(message),originHost=new URL(targetOrigin).hostname.toLowerCase();
 const exact=links.filter(({href,label})=>{
  const u=new URL(href);if(u.origin!==targetOrigin)return false;
  if(VERIFY_PATH.test(u.pathname+u.search))return true;
  return VERIFY_LABEL.test(label)&&!JOB_ONLY_PATH.test(u.pathname)&&u.pathname.length>1;
 });
 if(exact.length)return [...new Set(exact.map(item=>item.href))];
 const tenantSlug=originHost.split('.')[0],normText=text.toLowerCase(),normCompany=String(company||'').trim().toLowerCase();
 const mentionsTenant=(tenantSlug.length>=3&&normText.includes(tenantSlug))||(normCompany.length>=3&&normText.includes(normCompany));
 if(!mentionsTenant)return [];
 const wrapped=links.filter(({href,label})=>{
  const host=new URL(href).hostname.toLowerCase();
  const allowed=senders.some(s=>host===s||host.endsWith('.'+s));
  return allowed&&(VERIFY_LABEL.test(label)||VERIFY_PATH.test(href));
 });
 return [...new Set(wrapped.map(item=>item.href))];
}
function resolveTarget(sub,dir,body,deps){
 const keys=Object.keys(body||{});
 if(!keys.length||keys.some(k=>!['postingId','runId','lookbackMs','activate'].includes(k)))return {error:answer('invalid','Specify postingId or runId.')};
 let postingId=body.postingId===undefined?null:Number(body.postingId),origin='',siteId='',company='',sinceFloor=0;
 if(body.runId!==undefined){
  if(!ID.test(String(body.runId||'')))return {error:answer('invalid','Run ID is invalid.')};
  let saved;try{saved=runs.find(dir,body.runId);}catch{return {error:answer('not_found','That application run was not found.')};}
  postingId=postingId??saved.postingId;origin=String(saved.origin||'');siteId=String(saved.site||'');company=String(saved.company||'');
  const approvedMs=Date.parse(saved.approvedAt||'');if(Number.isFinite(approvedMs))sinceFloor=approvedMs-DEFAULT_LOOKBACK_MS;
 }
 if(!Number.isSafeInteger(postingId)||postingId<1)return {error:answer('invalid','Specify a valid postingId.')};
 const row=deps.posting?.(sub,postingId);
 if(!origin&&row?.url){
  const form=sites.formFor({url:row.url,atsType:row.company_ats_type,atsToken:row.company_ats_token,atsJobId:row.ats_job_id});
  origin=new URL(form.url).origin;siteId=form.site.id;company=company||String(row.company||'');
 }
 if(!origin||!URL.canParse(origin))return {error:answer('not_found','No employer site origin found for this job.')};
 let rulesMail=[];try{if(siteId)rulesMail=sites.siteRules(siteId).mail||[];}catch{rulesMail=[];}
 const applyProf=readJson(path.join(dir,'apply_profile.json'))||{};
 if(!help.read(applyProf).mailCodes)return {error:answer('off','“Read a verification code from my mail” is switched off in Saved answers.')};
 const email=ownerEmail(dir);if(!email)return {error:answer('unavailable','No application email address is saved on your record.')};
 const lookback=Number.isFinite(body.lookbackMs)?Math.min(MAX_LOOKBACK_MS,Math.max(MIN_LOOKBACK_MS,Math.floor(body.lookbackMs))):DEFAULT_LOOKBACK_MS;
 return {postingId,runId:body.runId||null,origin,siteId,company,email,senders:help.senders(origin,rulesMail),
  activate:body.activate!==false,sinceFloor,lookback};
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
async function tryEgressGet(fetcher,url){
 const host=new URL(url).hostname.toLowerCase();
 if(!host.endsWith('.myworkdayjobs.com'))return null;
 try{
  const res=await fetcher(url,{method:'GET',redirect:'manual',signal:AbortSignal.timeout(TIMEOUT_MS)});
  return res.status;
 }catch{return null;}
}
/**
 * @description Look up (and optionally GET-pre-activate on *.myworkdayjobs.com) an account-verification link from the
 * owner's connected Gmail mailbox for one of their own postings or runs. Logs no URL or token.
 */
async function lookup(sub,dir,body,deps={},how={}){
 const now=how.now??Date.now(),fetcher=how.fetcher||fetch,log=how.log||(()=>{});
 const target=resolveTarget(sub,dir,body,deps);
 if(target.error)return target.error;
 const since=Math.max(target.sinceFloor||0,now-target.lookback);
 const api=gmailApi(fetcher);
 const said=(result,extra={})=>{log({postingId:target.postingId,runId:target.runId,origin:target.origin,status:result.status,...extra});return result;};
 try{
  const profile=await api('profile');
  if(String(profile?.emailAddress||'').trim().toLowerCase()!==target.email)
   return said(answer('unavailable','The connected Gmail mailbox is not the email on this application, so Career did not read it.'));
  const query=`after:${Math.floor(since/1000)} from:(${target.senders.join(' OR ')})`;
  const listed=await api(`messages?maxResults=${MAX_LIST}&q=${encodeURIComponent(query)}`);
  const ids=(Array.isArray(listed?.messages)?listed.messages:[]).map(m=>String(m?.id||'')).filter(id=>MESSAGE.test(id)).slice(0,MAX_READ);
  const kept=[];
  for(const id of ids){
   const msg=await api('messages/'+encodeURIComponent(id)+'?format=full'),at=Number(msg?.internalDate),from=codes.sender(msg);
   const allowed=Boolean(from.domain)&&target.senders.some(s=>from.domain===s||from.domain.endsWith('.'+s));
   if(Number.isFinite(at)&&at>=since&&allowed)kept.push({id,at,from,msg});
  }
  kept.sort((a,b)=>b.at-a.at);
  for(const item of kept){
   const found=verifyCandidates(item.msg,target.origin,target.senders,target.company);
   const noted={domain:item.from.domain,at:new Date(item.at).toISOString()};
   if(found.length>1)return said(answer('ambiguous','The newest verification message holds more than one activation link.'),noted);
   if(found.length===1){
    const activatedHttpStatus=target.activate?await tryEgressGet(fetcher,found[0]):null;
    return said({status:'found',url:found[0],origin:target.origin,from:item.from.address,at:item.at,messageId:item.id,activatedHttpStatus},noted);
   }
  }
  return said(answer('none','No account-verification email has arrived for this site yet.'));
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
module.exports={lookup,register,messageLinks,verifyCandidates};
