'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const store=require('./career-goals-store');

const HOUR=3600000,DAY=24*HOUR;
/** A published list unmatched this long after it appeared is behind: nightly matching checks every 30 minutes. */
const MATCH_GRACE_MS=90*60000;
/** A shared pull older than this (it runs nightly) is late. */
const PULL_LATE_MS=30*HOUR;
/** Matching that last finished this long ago means the indexer is not keeping up. */
const MATCH_STALE_MS=30*HOUR;
/** A main résumé not saved for this long gets one question about what is new. */
const RESUME_STALE_MS=60*DAY;
/** A top match: an AI fit at least this high, posted in the last 30 days, still open and not removed. */
const TOP_FIT=80,TOP_DAYS=30,TOP_MOST=10;

/** @description A moment as a person reads it in Chicago: "Thu, Mar 5, 10:00 AM CST". @returns {string} */
function when(iso){
  const at=Date.parse(iso||'');if(!Number.isFinite(at))return 'an unknown time';
  return new Intl.DateTimeFormat('en-US',{timeZone:store.ZONE,weekday:'short',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'}).format(new Date(at));
}
/** @description A short stable digest of a list, for a question's key. @returns {string} */
const digest=list=>crypto.createHash('sha256').update(JSON.stringify(list)).digest('hex').slice(0,12);
/** @description A count with its noun: "1 job", "3 jobs". @returns {string} */
const count=(n,noun,many=noun+'s')=>n+' '+(n===1?noun:many);

/** @description The published job list's version and its publication time, or null when none is published. @returns {{version:string,at:number}|null} */
function publication(corpusDb){
  try{const stat=fs.statSync(corpusDb);return stat.isFile()&&stat.size>0?{version:Math.trunc(stat.mtimeMs)+':'+stat.size,at:stat.mtimeMs}:null;}
  catch{return null;}
}
/** @description The words a matching start answered with, as what the goal did. @returns {string} */
function startWords(result){
  if(result?.started)return 'Started matching the new job list to your résumé.';
  return {'up-to-date':'Matching was already up to date.','daily-cooldown':'This list was matched once already today.',
    'score-in-flight':'Matching is running now.','busy':'Career is busy with another run; matching tries again at the next check.',
    'no-title-profile':'Matching needs the job titles you want (Settings).','native-scheduler-required':'Matching runs only on the installation.'}[result?.reason]
    ||'Matching could not start ('+String(result?.reason||'unknown')+'); it tries again at the next check.';
}

/** @description Jobs indexed: the newest published list is matched to the résumé; one left behind is matched now. @param {object} env @returns {Promise<object>} */
async function jobsIndexed(env){
  const {corpusDb}=env.deps.paths(env.sub),pub=publication(corpusDb);
  if(!pub)return {status:'unknown',summary:'No shared job list is published yet, so there is nothing to match.'};
  let receipt=null;try{receipt=env.deps.matchReceipt(env.dir);}catch{receipt=null;}
  const facts={publishedAt:new Date(pub.at).toISOString(),matchedAt:receipt?.completedAt||null};
  const counts=receipt&&Number.isSafeInteger(receipt.keywordMatched)?' ('+receipt.keywordMatched+' matched by keyword, '+receipt.scored+' scored)':'';
  if(receipt?.corpusVersion===pub.version)
    return {status:'ok',summary:'The job list published '+when(facts.publishedAt)+' is matched to your résumé'+counts+'.',facts};
  const behind=env.now-pub.at;
  if(behind<MATCH_GRACE_MS)
    return {status:'ok',summary:'A new job list was published '+when(facts.publishedAt)+'; nightly matching picks it up within the hour.',facts};
  const did=[],result=await env.deps.startMatching(env.sub).catch(()=>({started:false,reason:'error'}));
  did.push(startWords(result));
  const settled=['up-to-date','daily-cooldown'].includes(result?.reason);
  return {status:settled||result?.started?'ok':'attention',facts,did,
    summary:settled?'The job list published '+when(facts.publishedAt)+' is matched to your résumé.'
      :'The job list published '+when(facts.publishedAt)+' was not matched yet'+(receipt?'; the last match finished '+when(receipt.completedAt):'')+'.',
    questions:result?.reason==='no-title-profile'?[{key:'jobs-indexed:titles',kind:'open',link:'/api/career-hunter/settings',
      text:'Career has no job titles to match the job list against. Add the titles you want on Settings, under Job titles.'}]:[]};
}

/** @description The shared pull's observation, read through the kernel, or null when the kernel offers none. @returns {Promise<object|null>} */
async function pullStatus(env){
  try{const value=await env.deps.intent('career.corpus_status',{});return value&&typeof value==='object'&&value.observationAvailable===true?value:null;}
  catch{return null;}
}
/** @description Job sources: the installation's nightly pull, which finds more companies and their jobs, ran on time and did not fail. @returns {Promise<object>} */
async function jobSources(env){
  const pull=await pullStatus(env);
  if(!pull)return {status:'unknown',summary:'The installation did not say how its nightly job pull went.'};
  const pub=pull.lastPublication||{},c=pub.counts||{},s=pub.sources||{};
  const facts={status:pull.status,lastFinishedAt:pull.lastFinishedAt||null,lastPublishedAt:pull.lastPublishedAt||null,nextRunAt:pull.nextRunAt||null,counts:c,sources:s};
  const found=Number.isSafeInteger(c.new)?' It found '+c.new+' new jobs, refreshed '+c.refreshed+' and closed '+c.closed
    +(Number.isSafeInteger(s.confirmed)?', from '+s.confirmed+' confirmed company job sites ('+s.unconfirmed+' more waiting to be confirmed)':'')+'.':'';
  const next=pull.nextRunAt?' Next run '+when(pull.nextRunAt)+'.':'';
  if(pull.status==='running')return {status:'ok',summary:'The nightly job pull is running now (started '+when(pull.lastStartedAt)+').'+next,facts};
  if(pull.status==='disabled')return {status:'problem',summary:'The nightly job pull is switched off on this installation, so no new jobs or companies arrive.',facts,alertKey:'sources:disabled'};
  if(pull.status==='failed'||pull.lastOk===false)
    return {status:'problem',summary:'The last nightly job pull failed ('+when(pull.lastFinishedAt)+'). The jobs from '+when(pull.lastPublishedAt)+' are still shown.'+next,facts,
      alertKey:'sources:failed:'+(pull.lastFinishedAt||'')};
  const age=env.now-Date.parse(pull.lastPublishedAt||'');
  if(!(age<PULL_LATE_MS))return {status:'problem',summary:'The newest job list is from '+when(pull.lastPublishedAt)+', more than 30 hours ago.'+next,facts,
    alertKey:'sources:late:'+(pull.lastPublishedAt||'')};
  return {status:'ok',summary:'The nightly job pull finished '+when(pull.lastFinishedAt)+'.'+found+next,facts};
}

/** @description The day the main résumé last changed: the newest backup Career keeps before each change (backups/career_db.<YYYYMMDD-HHMMSS>.json), or null when none is kept. The file's own time says nothing: the kernel publishes every write as a new copy of the store. @returns {string|null} ISO. */
function lastChange(dir){
  try{
    const stamps=fs.readdirSync(path.join(dir,'backups')).map(name=>/^career_db\.(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})/.exec(name)).filter(Boolean)
      .map(m=>Date.UTC(+m[1],+m[2]-1,+m[3],+m[4],+m[5],+m[6])).filter(Number.isFinite);
    return stamps.length?new Date(Math.max(...stamps)).toISOString():null;
  }catch{return null;}
}
/** @description The résumé as Career indexed it: roles, name and the day it last changed. @returns {{roles:number,name:string,savedAt:string|null}} */
function resumeOf(dir){
  try{
    const data=JSON.parse(fs.readFileSync(path.join(dir,'career_db.json'),'utf8'));
    return {roles:Array.isArray(data.roles)?data.roles.length:0,name:String(data.profile?.name||''),savedAt:lastChange(dir)};
  }catch{return {roles:0,name:'',savedAt:null};}
}
/** @description A day as a person reads it: "Thu, Mar 5". @returns {string} */
function day(iso){return new Intl.DateTimeFormat('en-US',{timeZone:store.ZONE,weekday:'short',month:'short',day:'numeric'}).format(new Date(iso));}
/** @description Indexer: the résumé is indexed, no re-index is stuck or failed, and matching finished within 30 hours. @returns {Promise<object>} */
async function indexer(env){
  const resume=resumeOf(env.dir),ingest=await env.deps.resumeIngest(env.sub).catch(()=>({state:'unknown'}));
  let receipt=null;try{receipt=env.deps.matchReceipt(env.dir);}catch{receipt=null;}
  const facts={roles:resume.roles,ingest:ingest?.state||'unknown',matchedAt:receipt?.completedAt||null};
  if(!resume.roles)return {status:'problem',summary:'Your résumé is not indexed: Career has no roles from it. Upload it on My résumé.',facts,alertKey:'indexer:no-resume',
    questions:[{key:'indexer:resume',kind:'open',link:'/api/career-hunter/resume-studio',text:'Career has no indexed résumé to match jobs against. Upload your résumé on My résumé.'}]};
  if(ingest?.state==='failed')return {status:'attention',facts,summary:'The last re-index of your résumé did not finish. The '+count(resume.roles,'role')
    +' indexed before it are still used; upload the résumé again on My résumé to re-index it.'};
  const started=Number(ingest?.startedAt)||0;
  if(ingest?.state==='pending'&&started&&env.now-started>HOUR)return {status:'attention',summary:'Re-indexing your résumé has been waiting more than an hour.',facts};
  const age=env.now-Date.parse(receipt?.completedAt||'');
  if(!(age<MATCH_STALE_MS))return {status:'attention',facts,
    summary:resume.roles+' roles of your résumé are indexed, but matching last finished '+(receipt?when(receipt.completedAt):'never')+'.'};
  return {status:'ok',facts,summary:resume.roles+' roles of your résumé are indexed'+(ingest?.state==='pending'?' (re-indexing now)':'')+'; matching last finished '+when(receipt.completedAt)+'.'};
}

/** @description The top matches of the last 30 days with no tailored résumé, best first. @returns {object[]} */
function untailored(env){
  const db=env.deps.openDb(env.sub);if(!db)return [];
  try{
    return db.prepare(`SELECT s.posting_id AS id,p.title,c.name AS company,s.ai_fit_score AS fit FROM user_signals s
      JOIN corpus.postings_corpus p ON p.id=s.posting_id JOIN corpus.companies c ON c.id=p.company_id
      WHERE s.ai_fit_score>=? AND s.status='new' AND s.resume_path IS NULL AND p.active=1
        AND COALESCE(p.posted_date,substr(p.first_seen_at,1,10))>=date(?,'-${TOP_DAYS} days')
      ORDER BY s.ai_fit_score DESC,s.posting_id LIMIT ?`).all(TOP_FIT,new Date(env.now).toISOString().slice(0,10),TOP_MOST)
      .map(r=>({id:Number(r.id),title:String(r.title||'').trim(),company:String(r.company||''),fit:Number(r.fit)}));
  }finally{db.close();}
}
/** @description The questions the résumé goal asks: write the untailored top matches, and what is new since the last save. @returns {object[]} */
function resumeQuestions(env,resume,missing){
  const out=[];
  if(missing.length)out.push({key:'resumes:tailor:'+digest(missing.map(j=>j.id)),kind:'yes-no',data:{ids:missing.map(j=>j.id)},
    text:'Write tailored résumés and cover letters for your '+count(missing.length,'top match','top matches')+' ('+missing.slice(0,3).map(j=>j.title+' at '+j.company).join('; ')
      +(missing.length>3?'; and more':'')+')? Career writes them one at a time in Generate again. Nothing is sent.'});
  const saved=Date.parse(resume.savedAt||''),noted=Date.parse(env.state.goals.resumes?.reviewedAt||'');
  if(Number.isFinite(saved)&&env.now-Math.max(saved,Number.isFinite(noted)?noted:0)>RESUME_STALE_MS)
    out.push({key:'resumes:news:'+store.localDate(env.now).slice(0,7),kind:'text',
      text:'Your main résumé last changed on '+day(resume.savedAt)+'. Is there anything new to add, such as a project, a certification or a result? Answer here, or say Nothing new.'});
  return out;
}
/** @description Résumés: the main résumé is current and every top match has a tailored résumé. @returns {Promise<object>} */
async function resumes(env){
  const resume=resumeOf(env.dir);
  if(!resume.roles)return {status:'problem',summary:'Career has no main résumé for you yet. Upload it on My résumé.',alertKey:'resumes:none'};
  const missing=untailored(env),questions=resumeQuestions(env,resume,missing);
  const facts={savedAt:resume.savedAt,roles:resume.roles,untailored:missing};
  const base='Your main résumé ('+count(resume.roles,'role')+') '+(resume.savedAt?'last changed on '+day(resume.savedAt)+'.':'has no earlier copy kept, so Career cannot say when it last changed.');
  if(!missing.length)return {status:questions.length?'attention':'ok',facts,questions,
    summary:base+' Every top match of the last '+TOP_DAYS+' days (AI fit '+TOP_FIT+' or more) has a tailored résumé.'};
  return {status:'attention',facts,questions,
    summary:base+' '+count(missing.length,'top match','top matches')+' of the last '+TOP_DAYS+' days '+(missing.length===1?'has':'have')+' no tailored résumé yet: '
      +missing.slice(0,3).map(j=>j.title+' at '+j.company+' (fit '+j.fit+')').join('; ')+(missing.length>3?'; and more':'')+'.'};
}

/** @description What the résumé goal does with an answer: yes writes the untailored matches; any text marks the résumé reviewed. @returns {Promise<string>} What it did. */
async function answerResumes(env,question,value){
  if(question.kind==='yes-no'){
    if(value!=='yes')return 'Kept: Career will not ask about these matches again.';
    const made=await env.deps.regenerate(env.sub,env.dir,question.data?.ids||[],'Your Goals answer: write tailored résumés for your top matches.');
    return 'Put '+count(made.added||0,'job')+' in Generate again'+(made.refused?.length?' ('+made.refused.length+' could not be: '+made.refused[0].why+')':'')+'.';
  }
  store.goal(env.state,'resumes').reviewedAt=new Date(env.now).toISOString();
  return 'Kept your answer with the résumé goal. It asks again in 60 days.';
}

module.exports={jobsIndexed,jobSources,indexer,resumes,answerResumes,when,count,publication,resumeOf,lastChange,day,untailored,startWords,MATCH_GRACE_MS,PULL_LATE_MS};
