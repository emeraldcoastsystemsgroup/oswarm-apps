/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | 1.70.0 (design APPLY-ORBIT 5.4): Saved answers, kept in the person's own apply_profile.json. Work authorisation and sponsorship are written under the keys normalizeAutofillProfile already reads (work_authorization, requires_sponsorship), how the person heard about a job and their phone type beside them (how_heard, phone_type), and every answer to an employer's question in an `answers` list keyed by Career's existing question id (question:<sha256 of the question's normalised words and type>, career-submission-browser.js). A page write names the revision it read, so two tabs never overwrite each other; an answer kept on an application card (the kernel card route's `kept`, which lists only answers the person ticked Keep on) is upserted by its question id. Every other key of the file is kept as it was.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | 1.70.0 (the owner's answer to design question 1, "its configuration"): Attestations, two switches kept as `attest: {terms, self_id_signature}` and both off unless he switched one on: tick the employer's terms box for him, and sign the self-identification form with his name and today's date. Every save keeps the file as it was (apply-profile-backups/<revision>.json) and Undo puts it back, only while nothing changed after that save. They are kept here beside the other Saved answers, not in the main résumé: a main-résumé edit changes career_db.json, which every prepared job's documents are judged against (career-application-draft.js source), so a switch there would mark every prepared résumé to be generated again.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Lane APPLY-I: two standing answers beside work authorisation and sponsorship, veteran status and disability status (Yes, No or blank, kept as veteran_status and disability_status; a blank one means Career declines that question on the form), and citizenship (free text, kept as citizenship, for a form that asks it apart from work authorisation). How Career fills in a form (career-apply-flags.js), three settings kept as apply_flags and read with the rest; setFlags changes them with the revision the page read and keeps Undo, as the Attestations do.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | 1.76.6 (Roger, 2026-11-25: "just set this information ... add my preferences to my profile"): three more standing self-identification answers, gender (Male, Female), Hispanic or Latino (Yes, No) and race (the EEO-1 categories), kept as gender, hispanic_latino and race, each closed to its choices and blank meaning Career declines the question on the form, as veteran and disability already were.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | The smart build (design apply-smart-design-2026-11-26, 2.0): What Career does by itself on an employer's site, five switches kept as apply_help beside the Attestations and read with the rest (career-apply-help.js; all on unless he switched one off). setHelp changes them with the revision the page read and keeps Undo, as the Attestations do.
 * 6 | maintainer@emeraldcoastsystemsgroup.com | Career banks card answers itself now (career-apply-sync.js), from runs that may end in any order, so a kept answer replaces the one saved for its question only when it was given later: an answer older than the saved one changes nothing, and a newer one replaces it with the earlier file kept for Undo, as every save does.
 * 7 | maintainer@emeraldcoastsystemsgroup.com | Career 1.79.0, Answers to review: an answer approved there is kept here by its question (saveReviewed): the exact words, the question id the run looks up, the other ids the same words take (also: another field kind, or the same question at another employer) and the folded key of its words, from review or answered automatically, replacing a saved answer under any of those ids, with Undo. One switch beside the Attestations, kept as written_answers.auto and off unless he switched it on (setWritten): Answer written questions without my review.
 * 8 | maintainer@emeraldcoastsystemsgroup.com | Career 1.79.1 (the owner, 2026-11-28: "there should be a screen for me to fill this information out"): two more standing answers, Relatives working at the employer and Three or more consecutive days off planned (Yes, No or blank, kept as relatives_at_employer and planned_time_off), each closed to its choices; career-apply-record-rules.js answers the relatives and time-off questions of every employer from them, and a blank one leaves those questions to him. A refusal names the answer it refuses. They are not packet facts (standingFacts is unchanged), so no packet of a person who never set them changes.
 * 9 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.0, Apply for me: the person's Apply for me setting (career-apply-for-me.js: on, the most applications to one employer, which account sites are ready, when it was switched on) is kept here as apply_for_me beside the other Saved answers and read with the rest; setApplyForMe changes it with the revision the page read and keeps Undo, as the other switches do. It is not a packet fact, so no packet changes when it does.
 * 10 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.3: one more standing answer, Travel for work (None, Up to 10%, Up to 25%, Up to 50%, Up to 75%, Up to 100%, or blank; kept as travel_for_work), closed to its choices; career-apply-record-rules.js answers an employer's travel questions from it (a share of the time it covers, a first week or another short visit for any choice but None), and a blank one leaves them to the person. Not a packet fact.
 * 11 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.4 (the owner, 2026-11-28: "i dont have whatsapp and i do consent to being contacted. i do consent to receiving text messages"): three more standing answers, each closed to its choices: Text messages about my applications (Yes, No; kept as sms_consent), Employers may contact me about other roles (Yes, No; contact_consent: talent communities, future and other roles, recruiters, job alerts and the employer's newsletter or marketing mail) and WhatsApp (I use WhatsApp, I don't use WhatsApp; whatsapp). career-apply-record-rules.js answers those consents and WhatsApp questions from them; a blank one answers them as before (no to the text-message, talent-community and marketing consents it already answered). Not packet facts (standingFacts is unchanged).
 * 12 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.7 (the owner, 2026-11-28: Career answered "I prefer not to say" to his sexual orientation and transgender questions, which he never answered): a blank self-identification answer no longer means Career declines the question; it means Career asks the person. Three more standing self-identification answers, each closed to its choices: Sexual orientation (Heterosexual/Straight, Gay or Lesbian, Bisexual, Another orientation, Prefer not to say; kept as sexual_orientation), Transgender (No, Yes, Prefer not to say; transgender) and Pronouns (He/him, She/her, They/them, Prefer not to say; pronouns). Veteran, disability, gender, Hispanic or Latino and race also take Prefer not to say, the person's own choice to decline. None of them is a packet fact (the kernel takes only its own selfid answers, and Prefer not to say is none of them), so standingFacts is unchanged.
 * 13 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.7 (the sent-answers audit, 2026-11-28: an essay kept on one application was sent again on another without the owner's review): an answer approved on Answers to review keeps the jobs it was approved for (`jobs`, posting ids, at most fifty), and the jobs of the answer it replaces while the words are the same; career-apply-written.js sends a written or pay answer only to them. read() gives them back with the rest. A written or pay answer kept on an application card keeps the job it was given for (keep(): the run's job, from career-apply-sync keepCards), so it is sent again only on that job; the same answer kept again for another job is not a new approval of it.
 * 14 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.7 (the lead, 2026-11-28: the owner gave his website and GitHub address in his own words, and Saved answers had no place for them): two open-text standing answers, Website and GitHub, kept as website and github at the top of apply_profile.json, where normalizeAutofillProfile already reads a person's links, so they reach the packet as links.website and links.github (the facts a site's rules and the record rules' profile-link answers read) ahead of the résumé record's. A blank one is no fact, and the question is the person's.
 * 15 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.15 (the quality plan of 2026-11-30, items 1 and 2): Applications paused (career-apply-paused.js), the one switch every way a job reaches the computer obeys, is kept here as applications_paused beside the other Saved answers and read with the rest (paused); setPaused changes it with the revision the page read and keeps Undo, as the other switches do. A kept answer to a question about the employer itself also keeps the employers it was given at (employers: Career's employer keys, at most twenty), from a card (keep: the run's company) or from Answers to review (saveReviewed: the companies of the jobs it was approved for), and read() says how far each one carries (scope, career-answers-meaning.js scopeOf: general, this employer only, or this job only), so an answer to one employer's own question is never given at another. attachJobs gives an answer approved on Answers to review before Career kept an approval's jobs the jobs it went back to Fill in several with (Answers to review's put-back count), with Undo.
 */
'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const queue=require('./career-submission-queue'),flagsOf=require('./career-apply-flags'),helpOf=require('./career-apply-help'),forMe=require('./career-apply-for-me'),paused=require('./career-apply-paused');
const FILE='apply_profile.json',MAX_BYTES=512*1024,MAX_ANSWERS=200,MAX_VALUE=2000,MAX_TEXT=500;
const STANDING=[['workAuthorization','work_authorization'],['sponsorship','requires_sponsorship'],['heard','how_heard'],['phoneType','phone_type'],
 ['veteranStatus','veteran_status'],['disabilityStatus','disability_status'],['citizenship','citizenship'],
 ['gender','gender'],['hispanicLatino','hispanic_latino'],['race','race'],
 ['relativesAtEmployer','relatives_at_employer'],['plannedTimeOff','planned_time_off'],['travel','travel_for_work'],
 ['smsConsent','sms_consent'],['contactConsent','contact_consent'],['whatsapp','whatsapp'],
 ['sexualOrientation','sexual_orientation'],['transgender','transgender'],['pronouns','pronouns'],
 // Profile links in the person's own words, kept where normalizeAutofillProfile reads them (the packet's links.website and links.github).
 ['website','website'],['github','github']];
/** The self-identification choice a person makes to decline a question; a blank answer is never read as it. */
const PREFER_NOT='Prefer not to say';
/** Standing answers closed to their choices: self-identification (a blank one leaves the question to the person, and Prefer
 * not to say is their own choice to decline it), relatives at the employer, planned time off and travel for work (a blank one
 * leaves the question to the person), and the contact consents and WhatsApp (a blank one leaves Career's answers as they were). */
const CLOSED={veteranStatus:['Yes','No',PREFER_NOT],disabilityStatus:['Yes','No',PREFER_NOT],hispanicLatino:['Yes','No',PREFER_NOT],gender:['Male','Female',PREFER_NOT],
 race:['White','Black or African American','Asian','American Indian or Alaska Native','Native Hawaiian or Other Pacific Islander','Two or more races',PREFER_NOT],
 sexualOrientation:['Heterosexual/Straight','Gay or Lesbian','Bisexual','Another orientation',PREFER_NOT],transgender:['No','Yes',PREFER_NOT],
 pronouns:['He/him','She/her','They/them',PREFER_NOT],
 relativesAtEmployer:['Yes','No'],plannedTimeOff:['Yes','No'],travel:['None','Up to 10%','Up to 25%','Up to 50%','Up to 75%','Up to 100%'],
 smsConsent:['Yes','No'],contactConsent:['Yes','No'],whatsapp:['I use WhatsApp',"I don't use WhatsApp"]};
/** What a refusal calls each closed answer. */
const CLOSED_NAMES={veteranStatus:'Veteran status',disabilityStatus:'Disability status',hispanicLatino:'Hispanic or Latino',gender:'Gender',race:'Race',
 sexualOrientation:'Sexual orientation',transgender:'Transgender',pronouns:'Pronouns',
 relativesAtEmployer:'Relatives working at the employer',plannedTimeOff:'Three or more consecutive days off planned',travel:'Travel for work',
 smsConsent:'Text messages about my applications',contactConsent:'Employers may contact me about other roles',whatsapp:'WhatsApp'};
const ID=/^question:[a-f0-9]{64}$/,HASH=/^[a-f0-9]{64}$/,KEY=/^k:[a-f0-9]{32}$/,BACKUPS='apply-profile-backups',KEEP_BACKUPS=10,MAX_ALSO=8,MAX_JOBS=50,MAX_EMPLOYERS=20;
/** Where a kept answer came from: a card's Keep, this page, Answers to review, or a draft used without review. */
const SOURCES=new Set(['card','review','automatic']);
const ATTEST=[['terms','terms'],['selfIdSignature','self_id_signature']];
const fail=(code,message,status=409)=>{throw new queue.SubmissionError(code,message,status);};
const clean=(value,limit)=>typeof value==='string'?value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g,' ').trim().slice(0,limit):'';

/**
 * @description Career's id for an employer question: the digest of its words (NFKC, lower case, spaces collapsed) and its
 * field type, the id career-submission-browser.js has always given one. A kernel card names a question by this id.
 * @param {string} words The question's exact words. @param {string} type Its field type. @returns {string} question:<sha256>
 */
function questionId(words,type){return 'question:'+queue.jsonDigest({text:String(words??'').trim().slice(0,MAX_TEXT).normalize('NFKC').toLowerCase().replace(/\s+/g,' '),type});}
function load(dir){
 const file=path.join(dir,FILE);let stat;
 try{stat=fs.lstatSync(file);}catch(error){if(error.code==='ENOENT')return {raw:{},text:''};throw error;}
 if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1||stat.size>MAX_BYTES)fail('answers_unavailable','Your saved answers cannot be read.',503);
 const text=fs.readFileSync(file,'utf8'),raw=JSON.parse(text);
 if(!raw||typeof raw!=='object'||Array.isArray(raw))fail('answers_unavailable','Your saved answers cannot be read.',503);
 return {raw,text};
}
const revisionOf=text=>crypto.createHash('sha256').update(text).digest('hex');
/** @description The other question ids a kept answer also answers, at most eight, never its own. @param {object} item @returns {string[]} */
const alsoOf=item=>[...new Set((Array.isArray(item?.also)?item.also:[]).filter(id=>ID.test(id)&&id!==item.id))].slice(0,MAX_ALSO);
/** @description The jobs an answer was approved for on Answers to review (posting ids), at most fifty, the latest kept. @param {*} list @returns {number[]} */
const jobsOf=list=>[...new Set((Array.isArray(list)?list:[]).filter(Number.isSafeInteger))].slice(-MAX_JOBS);
/**
 * @description The person's Saved answers: the standing ones and every kept answer, with the file's revision.
 * @param {string} dir The person's own store. @returns {{revision:string,standing:object,answers:object[],attest:object,flags:object,help:object,written:object,applyForMe:object,undo:string|null}}
 */
/** @description The employers a kept answer was given at (Career's employer keys), at most twenty, the latest kept. @param {*} list @returns {string[]} */
const employersOf=list=>[...new Set((Array.isArray(list)?list:[]).filter(key=>typeof key==='string'&&key.trim()).map(key=>clean(key,120)))].slice(-MAX_EMPLOYERS);
/** @description One kept answer as read() gives it, with how far it carries (career-answers-meaning.js scopeOf, required at call time: it reads this module). */
function answerOf(item){
 const out={id:item.id,text:clean(item.text,MAX_TEXT),type:clean(item.type,40),value:clean(item.value,MAX_VALUE),source:SOURCES.has(item.source)?item.source:'settings',savedAt:clean(item.savedAt,40),
  ...(KEY.test(item.key||'')?{key:item.key}:{}),...(alsoOf(item).length?{also:alsoOf(item)}:{}),...(jobsOf(item.jobs).length?{jobs:jobsOf(item.jobs)}:{}),
  ...(employersOf(item.employers).length?{employers:employersOf(item.employers)}:{})};
 return {...out,scope:require('./career-answers-meaning').scopeOf(out)};
}
function read(dir){
 const {raw,text}=load(dir),standing={},revision=revisionOf(text),last=lastSave(dir),flags=flagsOf.read(raw);
 for(const [key,field] of STANDING){const value=raw[field];standing[key]=typeof value==='boolean'?(value?'Yes':'No'):clean(value,MAX_VALUE);}
 const answers=(Array.isArray(raw.answers)?raw.answers:[]).filter(item=>ID.test(item?.id||'')&&clean(item.text,MAX_TEXT)&&clean(item.value,MAX_VALUE)).map(answerOf);
 const attest=Object.fromEntries(ATTEST.map(([key,field])=>[key,raw.attest?.[field]===true]));
 return {revision,standing,answers,attest,flags,help:helpOf.read(raw),written:{auto:raw.written_answers?.auto===true},applyForMe:forMe.read(raw),paused:paused.read(raw),undo:last?.after===revision?last.before:null};
}
function writeAtomic(file,bytes){
 const temp=file+'.'+crypto.randomUUID()+'.tmp';
 try{fs.writeFileSync(temp,bytes,{mode:0o600,flag:'wx'});fs.renameSync(temp,file);}
 finally{try{fs.unlinkSync(temp);}catch(error){if(error.code!=='ENOENT')throw error;}}
}
/** @description What the last save changed: {before, after} revisions, or null. */
function lastSave(dir){
 let last;try{last=JSON.parse(fs.readFileSync(path.join(dir,BACKUPS,'last.json'),'utf8'));}catch(error){if(error.code==='ENOENT')return null;throw error;}
 return HASH.test(last?.before||'')&&HASH.test(last?.after||'')?last:null;
}
/** @description Keep the file as it was before a save, at most ten, and say what the save changed. */
function keepBackup(dir,before,after){
 const folder=path.join(dir,BACKUPS);fs.mkdirSync(folder,{recursive:true,mode:0o700});
 writeAtomic(path.join(folder,revisionOf(before)+'.json'),before);
 writeAtomic(path.join(folder,'last.json'),JSON.stringify({before:revisionOf(before),after:revisionOf(after)}));
 const kept=fs.readdirSync(folder).filter(name=>/^[a-f0-9]{64}\.json$/.test(name)).map(name=>[name,fs.statSync(path.join(folder,name)).mtimeMs]).sort((a,b)=>b[1]-a[1]);
 for(const [name] of kept.slice(KEEP_BACKUPS))fs.unlinkSync(path.join(folder,name));
}
function save(dir,raw){
 const file=path.join(dir,FILE),bytes=JSON.stringify(raw,null,2)+'\n',before=load(dir).text;
 if(Buffer.byteLength(bytes)>MAX_BYTES)fail('answers_full','Saved answers are full. Remove some before keeping more.');
 keepBackup(dir,before,bytes);writeAtomic(file,bytes);
 return read(dir);
}
function current(dir,revision){
 const loaded=load(dir);
 if(typeof revision!=='string'||revision!==revisionOf(loaded.text))fail('answers_changed','Your saved answers changed in another window. Read them again.');
 return loaded.raw;
}
/**
 * @description Set the standing answers from the Saved answers page. An empty value removes that answer.
 * @param {string} dir @param {string} revision The revision the page read. @param {object} values {workAuthorization, sponsorship, heard, phoneType}
 * @returns {object} The saved answers now.
 */
function setStanding(dir,revision,values){
 if(!values||typeof values!=='object'||Array.isArray(values)||Object.keys(values).some(key=>!STANDING.some(([name])=>name===key)))
  fail('answers_invalid','Give only the standing answers this page shows.',400);
 const raw=current(dir,revision);
 for(const [key,field] of STANDING){
  if(!(key in values))continue;
  if(typeof values[key]!=='string')fail('answers_invalid','Each answer is text.',400);
  const value=clean(values[key],MAX_VALUE);
  if(CLOSED[key]&&value&&!CLOSED[key].includes(value))fail('answers_invalid',`${CLOSED_NAMES[key]} takes only the choices the page lists, or blank.`,400);
  if(value)raw[field]=value;else delete raw[field];
 }
 return save(dir,raw);
}
/**
 * @description Remove one kept answer from the Saved answers page. @param {string} dir @param {string} revision
 * @param {string} id The question id. @returns {object} The saved answers now.
 */
function remove(dir,revision,id){
 if(!ID.test(id||''))fail('answers_invalid','Choose one saved answer.',400);
 const raw=current(dir,revision),before=Array.isArray(raw.answers)?raw.answers:[];
 if(!before.some(item=>item?.id===id))fail('answer_not_found','That answer is not saved.',404);
 raw.answers=before.filter(item=>item?.id!==id);return save(dir,raw);
}
/**
 * @description Keep answers the person gave on application cards with Keep this answer for next time, as the kernel's
 * card route lists them (GET /api/apply/cards `kept`: id, questionId, question, value, answeredAt), with the job each was
 * given for (postingId, Career's own: a written or pay answer is sent again only to it) and its employer (employer, the run's
 * company: an answer to that employer's own question is given only there, career-answers-meaning.js). Upserted by questionId,
 * so the same kept answer listed again changes nothing, and an answer given before the one saved for its question never
 * replaces it. An entry with a slot fills the record, not this list.
 * @param {string} dir @param {object[]} kept The kept entries. @returns {number} How many answers were added or changed.
 */
function keep(dir,kept){
 const valid=(Array.isArray(kept)?kept:[]).filter(item=>ID.test(item?.questionId||'')&&!item.slot&&clean(item.question,MAX_TEXT)&&clean(item.value,MAX_VALUE));
 if(!valid.length)return 0;
 const {raw}=load(dir),list=Array.isArray(raw.answers)?raw.answers.filter(item=>ID.test(item?.id||'')):[];let changed=0;
 for(const item of valid)changed+=keepOne(list,item);
 if(!changed)return 0;
 if(list.length>MAX_ANSWERS)fail('answers_full','Saved answers are full. Remove some before keeping more.');
 raw.answers=list;save(dir,raw);return changed;
}
/** @description How far an answer carries (career-answers-meaning.js scopeOf, required at call time: it reads this module). @param {object} item @returns {string} */
const scopeOf=item=>require('./career-answers-meaning').scopeOf(item);
/** @description The employer key of a company's name ('' for none; career-apply-for-me employerKey). @param {*} company @returns {string} */
const employerOf=company=>typeof company==='string'&&company.trim()?forMe.employerKey(company):'';
/**
 * @description Keep one card's answer in the list (keep): the same answer again adds only its job and employer, an older one
 * changes nothing, other words replace the answer for this job and employer alone. @returns {number} 1 when it changed, else 0.
 */
function keepOne(list,item){
 const value=clean(item.value,MAX_VALUE),at=clean(item.answeredAt,40)||new Date().toISOString(),found=list.find(entry=>entry.id===item.questionId);
 // A written or pay answer keeps the job its card was answered for, the one it is sent to again (career-apply-written.js,
 // required here at call time: it reads career-answers-kinds, which reads this module). Any other answer is kept as it always was.
 const job=Number.isSafeInteger(item.postingId)&&require('./career-apply-written').perJob({id:item.questionId,text:item.question})?[item.postingId]:[];
 // An answer to a question about the employer itself keeps the employer it was given at; any other answer is every employer's.
 const employer=employerOf(item.employer),place=employer&&scopeOf({id:item.questionId,text:item.question,value})==='employer'?[employer]:[];
 if(found&&found.value===value){
  const newJob=job.length&&!jobsOf(found.jobs).includes(job[0]),newPlace=place.length&&!employersOf(found.employers).includes(employer);
  if(!newJob&&!newPlace)return 0;
  if(newJob)found.jobs=jobsOf([...jobsOf(found.jobs),...job]);
  if(newPlace)found.employers=employersOf([...employersOf(found.employers),...place]);
  return 1;
 }
 if(found&&Date.parse(found.savedAt)>Date.parse(at))return 0;
 const entry={id:item.questionId,text:clean(item.question,MAX_TEXT),type:found?.type||'',value,source:'card',savedAt:at,...(job.length?{jobs:job}:{}),...(place.length?{employers:place}:{})};
 // Other words are approved for this job and this employer alone.
 if(found){Object.assign(found,entry);if(!job.length)delete found.jobs;if(!place.length)delete found.employers;}else list.push(entry);
 return 1;
}
/**
 * @description Set the Attestations switches from the Saved answers page; a switch not named stays as it is.
 * @param {string} dir @param {string} revision The revision the page read. @param {{terms?:boolean,selfIdSignature?:boolean}} values
 * @returns {object} The saved answers now.
 */
function setAttest(dir,revision,values){
 if(!values||typeof values!=='object'||Array.isArray(values)||!Object.keys(values).length||Object.entries(values).some(([key,value])=>!ATTEST.some(([name])=>name===key)||typeof value!=='boolean'))
  fail('answers_invalid','Switch only the two attestations this page shows, on or off.',400);
 const raw=current(dir,revision),attest={...(raw.attest&&typeof raw.attest==='object'&&!Array.isArray(raw.attest)?raw.attest:{})};
 for(const [key,field] of ATTEST)attest[field]=key in values?values[key]:attest[field]===true;
 raw.attest=attest;return save(dir,raw);
}
/**
 * @description Set Answer written questions without my review (written_answers.auto) from the Saved answers page.
 * @param {string} dir @param {string} revision The revision the page read. @param {{auto:boolean}} values @returns {object} The saved answers now.
 */
function setWritten(dir,revision,values){
 if(!values||typeof values!=='object'||Array.isArray(values)||Object.keys(values).join()!=='auto'||typeof values.auto!=='boolean')
  fail('answers_invalid','Switch Answer written questions without my review on or off.',400);
 const raw=current(dir,revision);raw.written_answers={auto:values.auto};return save(dir,raw);
}
/**
 * @description Keep an answer approved on Answers to review (or used without review) as the saved answer to its question:
 * under the question id the run looks up and every other id the same question takes, replacing a saved answer under any
 * of them, with the earlier file kept for Undo. It also keeps the jobs it was approved for (a written or pay answer is sent
 * only to them, career-apply-written.js) and their employers (an answer to one employer's own question is given only there,
 * career-answers-meaning.js): these, and the earlier ones while the words are the same.
 * @param {string} dir @param {{ids:string[],text:string,value:string,key:string,source?:string,jobs?:number[],employers?:string[]}} entry
 * employers: the companies of those jobs.
 * @returns {object} The saved answers now.
 */
function saveReviewed(dir,{ids,text,value,key,source='review',jobs=[],employers=[]}){
 const wanted=[...new Set((Array.isArray(ids)?ids:[]).filter(id=>ID.test(id)))],words=clean(text,MAX_TEXT),answer=clean(value,MAX_VALUE);
 if(!wanted.length||!words||!answer||!KEY.test(key||'')||!['review','automatic'].includes(source))fail('answers_invalid','Give the question, its answer and its ids.',400);
 const {raw}=load(dir),list=(Array.isArray(raw.answers)?raw.answers:[]).filter(item=>ID.test(item?.id||''));
 const kept=list.filter(item=>!wanted.includes(item.id)&&item.key!==key),earlier=list.filter(item=>(wanted.includes(item.id)||item.key===key)&&clean(item.value,MAX_VALUE)===answer);
 const approved=jobsOf([...earlier.flatMap(item=>jobsOf(item.jobs)),...jobsOf(jobs)]);
 const own=scopeOf({id:wanted[0],text:words,value:answer})==='employer';
 const places=own?employersOf([...earlier.flatMap(item=>employersOf(item.employers)),...(Array.isArray(employers)?employers:[]).map(employerOf).filter(Boolean)]):[];
 kept.push({id:wanted[0],text:words,type:'',value:answer,source,key,also:wanted.slice(1,1+MAX_ALSO),...(approved.length?{jobs:approved}:{}),...(places.length?{employers:places}:{}),savedAt:new Date().toISOString()});
 if(kept.length>MAX_ANSWERS)fail('answers_full','Saved answers are full. Remove some before keeping more.');
 raw.answers=kept;return save(dir,raw);
}
/**
 * @description Give an answer the person approved on Answers to review the jobs it went to: for one approved before Career
 * kept an approval's jobs (Career 1.80.7), which names none and so went to no job since, Answers to review's record of the jobs
 * it went back to Fill in several with (its put-back count). Only an answer from review that names no job takes them, with
 * Undo. @param {string} dir @param {string} key The question's key. @param {number[]} jobs @returns {boolean} Whether it changed.
 */
function attachJobs(dir,key,jobs){
 const given=jobsOf(jobs);if(!KEY.test(key||'')||!given.length)return false;
 const {raw}=load(dir),list=Array.isArray(raw.answers)?raw.answers:[];
 const found=list.find(item=>item?.key===key&&item.source==='review'&&!jobsOf(item.jobs).length);if(!found)return false;
 found.jobs=given;save(dir,raw);return true;
}
/**
 * @description Set Applications paused (career-apply-paused.js) from the Saved answers page. @param {string} dir
 * @param {string} revision The revision the page read. @param {{on:boolean}} values @returns {object} The saved answers now.
 */
function setPaused(dir,revision,values){
 const raw=current(dir,revision);
 raw[paused.FIELD]=paused.change(paused.read(raw),values);return save(dir,raw);
}
/**
 * @description Undo: put the Saved answers back as they were before the last save, only while nothing changed after it.
 * @param {string} dir @param {string} revision The revision the page read. @param {string} restore The revision to put back.
 * @returns {object} The saved answers now.
 */
function undo(dir,revision,restore){
 current(dir,revision);const last=lastSave(dir);
 if(!HASH.test(restore||'')||last?.after!==revision||last.before!==restore)fail('undo_unavailable','There is nothing to undo: your saved answers changed after that save.');
 const folder=path.join(dir,BACKUPS),text=fs.readFileSync(path.join(folder,restore+'.json'),'utf8');
 if(revisionOf(text)!==restore)fail('undo_unavailable','The earlier answers could not be read back.',503);
 if(text)writeAtomic(path.join(dir,FILE),text);else fs.rmSync(path.join(dir,FILE),{force:true});
 fs.rmSync(path.join(folder,'last.json'),{force:true});
 return read(dir);
}
/**
 * @description Set How Career fills in a form (career-apply-flags.js) from the Saved answers page; a setting not named
 * stays as it is. @param {string} dir @param {string} revision The revision the page read. @param {object} values Some of {input, window, submit}.
 * @returns {object} The saved answers now.
 */
function setFlags(dir,revision,values){
 const raw=current(dir,revision);
 raw[flagsOf.FIELD]=flagsOf.change(flagsOf.read(raw),values);return save(dir,raw);
}
/**
 * @description Set What Career does by itself on an employer's site (career-apply-help.js) from the Saved answers page;
 * a switch not named stays as it is. @param {string} dir @param {string} revision The revision the page read.
 * @param {object} values Some of {siteMemory, screen, signIn, createAccount, mailCodes}, each true or false.
 * @returns {object} The saved answers now.
 */
function setHelp(dir,revision,values){
 const raw=current(dir,revision);
 raw[helpOf.FIELD]=helpOf.change(helpOf.read(raw),values);return save(dir,raw);
}
/**
 * @description Set Apply for me (career-apply-for-me.js) from the Saved answers page; a part not named stays as it is, and
 * switching it on starts a new run. @param {string} dir @param {string} revision The revision the page read.
 * @param {object} values Some of {on, perEmployer, ready:{workday, brassring}}. @returns {object} The saved answers now.
 */
function setApplyForMe(dir,revision,values){
 const raw=current(dir,revision);
 raw[forMe.FIELD]=forMe.change(forMe.read(raw),values);return save(dir,raw);
}
/**
 * @description The standing answers a packet may carry as facts. @param {object} saved read() output.
 * @returns {{heard:string,phoneType:string,veteranStatus:string,disabilityStatus:string,citizenship:string,gender:string,hispanicLatino:string,race:string}}
 */
const standingFacts=saved=>({heard:saved.standing.heard,phoneType:saved.standing.phoneType,veteranStatus:saved.standing.veteranStatus,
 disabilityStatus:saved.standing.disabilityStatus,citizenship:saved.standing.citizenship,gender:saved.standing.gender,
 hispanicLatino:saved.standing.hispanicLatino,race:saved.standing.race});
module.exports={FILE,questionId,read,setStanding,setAttest,setFlags,setHelp,setWritten,setApplyForMe,setPaused,saveReviewed,attachJobs,undo,remove,keep,standingFacts,employerOf};
