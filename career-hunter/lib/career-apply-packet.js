'use strict';
const eligibilityFacts=require('./career-apply-eligibility-facts');
const queue=require('./career-submission-queue'),roles=require('./career-resume-roles'),sites=require('./career-apply-sites'),flagsOf=require('./career-apply-flags'),helpOf=require('./career-apply-help');
const {blockFacts}=require('./career-apply-block-facts');
const answerIds=require('./career-apply-answers'),check=require('./career-answers-check'),postingOf=require('./career-apply-posting');

const MIME={docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',pdf:'application/pdf',rtf:'application/rtf'};
const MAGIC={docx:Buffer.from([0x50,0x4b,0x03,0x04]),pdf:Buffer.from('%PDF-'),rtf:Buffer.from('{\\rtf')};
const MAX_DOCUMENT=2*1024*1024,MAX_INPUT=1024*1024,MAX_TEXT=512,MAX_ANSWER=2000;
/** The bounds ADR-221 gives one run (design 2.6), fixed in every approval. */
const BOUNDS=Object.freeze({advancing:16,entries:20,edits:400,activeMs:1800000,waitMs:1800000});
/** Fact slots and where each is read: normalizeAutofillProfile's keys, then the standing answers. */
const FACT_SLOTS=[['name.first','firstName'],['name.middle','middleName'],['name.last','lastName'],['name.full','fullName'],
 ['email','email'],['phone','phone'],['address.line1','addressLine1'],['address.line2','addressLine2'],['address.city','city'],
 ['address.state','state'],['address.state_abbrev','stateAbbrev'],['address.postal','postalCode'],['address.country','country'],['links.linkedin','linkedin'],
 ['links.website','website'],['links.github','github'],['eligibility.authorized','workAuthorization'],['eligibility.sponsorship','sponsorship']];
const STANDING_SLOTS=[['source.heard','heard'],['phone.type','phoneType'],['eligibility.citizenship','citizenship']];
/** The person's standing self-identification answers, as the kernel takes them (apply_selfid.rs); a blank one, and Prefer not to say, is no fact (the kernel takes only its own answers). */
const SELFID_SLOTS=[['selfid.veteran','veteranStatus'],['selfid.disability','disabilityStatus'],['selfid.hispanic','hispanicLatino'],['selfid.gender','gender'],['selfid.race','race']];
const SELFID_VALUES={yes:'yes',no:'no',male:'male',female:'female',white:'white','black or african american':'black',asian:'asian',
 'american indian or alaska native':'american-indian','native hawaiian or other pacific islander':'pacific-islander','two or more races':'two-or-more'};
/** The posting's employer, which the kernel reads for Previously worked for this employer (its fact posting.employer). */
const POSTING_SLOT='posting.employer';
/** The person's current employer, from the résumé's roles: the fact a form's Current company takes. */
const WORK_SLOT='work.employer';
/** A site's text boxes that take the cover letter because its form has no cover-letter upload: [the box's label, its kind in the read]. */
const COVER_BOXES={lever:[['ADDITIONAL INFORMATION','textarea']]};
/**
 * @description The generated cover letter as words for a text box: greeting, paragraphs, closing and the person's name, a blank
 * line between. Empty when there is no letter or it is longer than a saved answer may be: a letter is never cut.
 * @param {object|null} cover application.json's generated.cover. @param {string} name The person's full name. @returns {string}
 */
function coverText(cover,name){
 const line=value=>String(value??'').replace(/\s+/g,' ').trim();
 const paragraphs=(Array.isArray(cover?.paragraphs)?cover.paragraphs:[]).map(line).filter(Boolean);if(!paragraphs.length)return '';
 const words=[line(cover.greeting)||'Dear Hiring Manager,',...paragraphs,(line(cover.closing)||'Sincerely,')+'\n'+line(name)].join('\n\n');
 return words.length<=MAX_ANSWER?words:'';
}
/**
 * @description The saved answers a run may use, with the cover letter's words for this site's letter boxes (an answer
 * the person kept for that box wins). @param {object} material @param {string} siteId @param {string} name @returns {object[]}
 */
function answersFor(material,siteId,name){
 const kept=answers(material.answers),letter=coverText(material.cover,name);
 for(const item of ownChecks(material.checks))if(!kept.some(saved=>saved.id===item.id))kept.push(item);
 for(const [label,type] of letter?COVER_BOXES[siteId]||[]:[]){const id=answerIds.questionId(label,type);if(!kept.some(item=>item.id===id))kept.push({id,text:label,value:letter});}
 // Answers from the person's record (career-apply-question-bank.js), for questions their runs met that nothing above answers.
 for(const item of answers(material.recordAnswers))if(!kept.some(saved=>saved.id===item.id))kept.push(item);
 return bounded(kept);
}
/** The most bytes of answers one packet carries: the kernel takes 1 MiB of input in all, its documents included. */
const ANSWER_BYTES=256*1024;
/**
 * @description A packet's answers: the first 500, the kernel's own limit, and no more than ANSWER_BYTES of them, in the
 * order given (saved answers first, then the cover letter's boxes and the record's). @param {object[]} list @returns {object[]}
 */
function bounded(list){
 const out=[];let size=0;
 for(const item of list.slice(0,500)){size+=JSON.stringify(item).length;if(size>ANSWER_BYTES)break;out.push(item);}
 return out;
}
/**
 * @description The answers of this packet that came from the person's record, as the approval screen lists them: the
 * question, the answer and the rule. @param {object[]} task The task's answers. @param {object[]} [record] material.recordAnswers.
 * @returns {object[]} [{id, text, value, rule}]
 */
function recordLines(task,record){
 const rules=new Map((Array.isArray(record)?record:[]).map(item=>[item.id,item.rule]));
 return task.filter(item=>rules.has(item.id)&&(record.find(one=>one.id===item.id)?.value||'').trim()===item.value).map(item=>({...item,rule:String(rules.get(item.id)||'')}));
}
/** Whether a self-identification value is one its slot takes: yes or no, male or female, or a race. */
const selfidFits=(slot,value)=>slot==='selfid.gender'?['male','female'].includes(value):slot==='selfid.race'?!['yes','no','male','female'].includes(value):['yes','no'].includes(value);
const fail=(code,message,status=409)=>{throw new queue.SubmissionError(code,message,status);};
const text=value=>typeof value==='string'||typeof value==='number'?String(value).replace(/[\u0000-\u001f\u007f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,MAX_TEXT):'';

/** @description A file name part without characters a file system or strict ATS upload validator refuses (no interior periods). @param {*} value @returns {string} */
const safeName=value=>String(value??'').replace(/\./g,'').replace(/[\u0000-\u001f\\/:*?"<>|]+/g,' ').replace(/\s+/g,' ').trim().slice(0,80);
/**
 * @description The name a document carries in the employer's form: <Company> - <Title> - Job <id> - <Document>.<ext>, the
 * name the Send step's downloads already have. @param {object} posting @param {string} label @param {string} ext @returns {string}
 */
function documentName(posting,label,ext){return [safeName(posting.company)||'Employer',safeName(posting.title)||'Job','Job '+posting.id,label].join(' - ')+'.'+ext;}
/**
 * @description One packet document, refused unless its bytes are the kind its name says.
 * @param {string} id resume-docx, resume-pdf, cover-pdf or resume-rtf. @param {object} posting @param {Buffer} bytes @returns {object} The document.
 */
function document(id,posting,bytes){
 const kind=id.endsWith('docx')?'docx':id.endsWith('rtf')?'rtf':'pdf',label=id.startsWith('cover')?'Cover Letter':'Resume';
 if(!Buffer.isBuffer(bytes)||bytes.length>MAX_DOCUMENT||!bytes.subarray(0,MAGIC[kind].length).equals(MAGIC[kind]))
  fail('packet_unavailable',kind==='docx'?'This job’s Word résumé is unavailable. Generate the documents again.'
   :kind==='rtf'?'This job’s RTF résumé is unavailable. Generate the documents again.'
   :'Generate and review both the résumé and cover letter first.');
 return {id,name:documentName(posting,label,kind),type:MIME[kind],sha256:queue.digest(bytes),bytes};
}
/**
 * @description The facts that may be typed, by slot: only values the record holds, never a derived guess.
 * @param {object} profile normalizeAutofillProfile output. @param {object} standing {heard, phoneType}. @returns {Record<string,string>}
 */
function facts(profile,standing){
 const out={};
 for(const [slot,key] of FACT_SLOTS){const value=text(profile?.[key]);if(value)out[slot]=value;}
 if(!out['name.full']&&out['name.first']&&out['name.last'])out['name.full']=[out['name.first'],out['name.middle'],out['name.last']].filter(Boolean).join(' ');
 for(const [slot,key] of STANDING_SLOTS){const value=text(standing?.[key]);if(value)out[slot]=value;}
 for(const [slot,key] of SELFID_SLOTS){const value=SELFID_VALUES[text(standing?.[key]).toLowerCase()];if(value&&selfidFits(slot,value))out[slot]=value;}
 return out;
}
/**
 * @description A recorded date as the record holds it: YYYY-MM when it names a month, YYYY when it names only a year,
 * null when it names neither. A year is never given a month here; the run asks for it.
 * @param {*} value A role's or school's start or end. @returns {string|null}
 */
function recordedDate(value){
 const source=text(value);if(!source)return null;
 if(/^(19|20)\d{2}$/.test(source))return source;
 const found=roles.month(source,false),years=source.match(/\b(19|20)\d{2}\b/g)||[];
 const named=/\b(\d{4})[-/.](\d{1,2})\b|\b(\d{1,2})[-/.](\d{4})\b|\b[a-z]{3,9}\.?,?\s+\d{4}\b/i.test(source);
 if(found&&named)return found[0]+'-'+String(found[1]).padStart(2,'0');
 return years.length===1?years[0]:null;
}
/** @description Role bullets or recorded deliverables, word for word, bounded. @param {*} list @returns {string[]} */
const bulletList=list=>(Array.isArray(list)?list:[]).map(item=>String(item??'').trim()).filter(Boolean).slice(0,20).map(item=>item.slice(0,MAX_ANSWER));
/** @description Start and end read from a résumé's own span ("Apr 2019 to Present"), for an entry no recorded role matches. @param {*} span @returns {{start:string|null,end:string|null,current:boolean}} */
function spanDates(span){
 const parts=text(span).split(/\s+(?:to|-|–|—)\s+/i),current=/\b(present|current|now)\b/i.test(parts[1]||'');
 return {start:recordedDate(parts[0]),end:current?null:recordedDate(parts[1]),current};
}
/**
 * @description The roles in this job's résumé, each with its title and employer as the résumé has them, its dates and
 * location as the record has them (falling back to the entry's location only when unanchored), and its tailored résumé
 * bullets (falling back to the recorded role's deliverables when empty); plus, kept out of the packet, which recorded
 * role each one is. @param {object} resume The job's generated résumé. @param {object} careerDb The person's record.
 * @returns {{roles:object[],links:(object|null)[]}}
 */
/** @description Of several recorded roles at one employer, the one whose title is the résumé role's own, or null. */
function titled(matches,recorded,item){
 const want=text(item?.title).toLowerCase(),found=want?matches.filter(m=>text(recorded[m.index]?.title).toLowerCase()===want):[];
 return found.length===1?found[0]:null;
}
/** @description The place every one of several recorded roles at one employer shares ("Springfield, IL"), or ''. */
function sharedPlace(matches,recorded){
 const places=[...new Set(matches.map(m=>text(recorded[m.index]?.location)))];
 return matches.length>1&&places.length===1?places[0]:'';
}
function packetRoles(resume,careerDb){
 const plan=roles.plan(careerDb||{}),recorded=Array.isArray(careerDb?.roles)?careerDb.roles:[],list=[],links=[];
 const items=(Array.isArray(resume?.experience)?resume.experience:[]).filter(item=>item&&typeof item==='object'&&!Array.isArray(item)).slice(0,30);
 for(const item of items){
  const matches=roles.rolesOf(item,plan),entry=matches.length===1?matches[0]:titled(matches,recorded,item),role=entry?recorded[entry.index]:null;
  const title=text(item.title)||text(role?.title),employer=text(item.org||item.employer)||text(role?.org);
  if(!title&&!employer)continue;
  const own=role?{start:recordedDate(role.start),end:roles.isCurrent(role)?null:recordedDate(role.end)}:spanDates(item.span);
  const location=role?text(role.location):sharedPlace(matches,recorded)||text(item.location);
  const bullets=bulletList(item.bullets),deliverables=bullets.length?bullets:bulletList(role?.deliverables);
  list.push({title,employer,...(location?{location}:{}),start:own.start,end:own.end,deliverables});
  links.push(role?{roleIndex:entry.index,title:text(role.title),org:text(role.org),start:role.start==null?'':String(role.start),end:role.end==null?'':String(role.end)}:null);
 }
 return {roles:list,links};
}
const DEGREE=/^(master of business administration|(?:bachelor|master|doctor|associate) of (?:applied science|fine arts|science|arts|engineering|education|laws|philosophy)|(?:bachelor|master|associate)'?s(?: degree)?|mba|ph\.?\s?d\.?|b\.?\s?sc\.?|m\.?\s?sc\.?|b\.?\s?eng\.?|m\.?\s?eng\.?|b\.?\s?s\.?|b\.?\s?a\.?|m\.?\s?s\.?|m\.?\s?a\.?|bba|j\.?\s?d\.?)(?=[\s,]|$)/i;
const SCHOOL=/universit|college|institut|school|academy|polytechnic/i;
/**
 * @description The field a degree's own words name when the record keeps no field: the words after its degree
 * ("BS Computer Science & Mathematics" is Computer Science & Mathematics), and Business Administration
 * for an MBA, which is what the degree is. Nothing else is guessed. @param {string} degree @returns {string|null}
 */
function fieldOfDegree(degree){
 const found=String(degree||'').match(DEGREE);if(!found)return null;
 const rest=degree.slice(found[0].length).replace(/^[\s,]*(?:(?:in|of)\s+)?/i,'').trim();
 if(rest)return rest;
 return /^(mba|master of business administration)$/i.test(found[0])?'Business Administration':null;
}
/** @description One education entry as the record writes it, an object or one statement such as "BS, Computer Science | State University | 2009 - 2013". @param {*} entry @returns {object|null} */
function school(entry){
 if(entry&&typeof entry==='object'&&!Array.isArray(entry)){
  const item={school:text(entry.school||entry.institution),degree:text(entry.degree),field:text(entry.field||entry.major)||fieldOfDegree(text(entry.degree)),
   start:recordedDate(entry.start??entry.from),end:recordedDate(entry.end??entry.to??entry.year)};
  return item.school||item.degree?item:null;
 }
 const statement=text(entry);if(!statement)return null;
 const years=statement.match(/\b(19|20)\d{2}\b/g)||[],parts=statement.split(/\s+\|\s+|\s+[—–]\s+|,\s+/).map(text).filter(part=>part&&!/^\D{0,3}(19|20)\d{2}/.test(part));
 const degreePart=parts.find(part=>DEGREE.test(part))||'',found=degreePart.match(DEGREE),rest=found?degreePart.slice(found[0].length).replace(/^\s*(?:in|of)\s+/i,'').trim():'';
 const after=parts[parts.indexOf(degreePart)+1],field=rest||(after&&!SCHOOL.test(after)&&!DEGREE.test(after)?after:'');
 const item={school:parts.find(part=>SCHOOL.test(part)&&part!==degreePart)||'',degree:found?found[0]:'',field:field||(found?fieldOfDegree(found[0]):null),
  start:years.length>1?years[0]:null,end:years.length?years[years.length-1]:null};
 return item.school||item.degree?item:null;
}
/** @description The record's education, at most ten schools. @param {object} careerDb @returns {object[]} */
const education=careerDb=>(Array.isArray(careerDb?.education)?careerDb.education:[]).map(school).filter(Boolean).slice(0,10);
/** @description Normalize one recorded language entry without inventing missing proficiency fields. */
function languageEntry(entry){
 if(typeof entry==='string'){const language=text(entry);return language?{language}:null;}
 if(!entry||typeof entry!=='object'||Array.isArray(entry))return null;
 const language=text(entry.language||entry.name);if(!language)return null;
 const out={language},prof=text(entry.proficiency||entry.level);
 if(typeof entry.fluent==='boolean')out.fluent=entry.fluent;
 const reading=text(entry.reading??entry.read)||prof,speaking=text(entry.speaking??entry.speak)||prof,writing=text(entry.writing??entry.write)||prof;
 if(reading)out.reading=reading;if(speaking)out.speaking=speaking;if(writing)out.writing=writing;
 return out;
}
/** @description Recorded languages from careerDb.languages or profile.languages, deduplicated and bounded to 10; empty when none recorded. */
function languagesOf(careerDb,profile){
 const raw=Array.isArray(careerDb?.languages)&&careerDb.languages.length?careerDb.languages
  :Array.isArray(profile?.languages)?profile.languages:[];
 const out=[],seen=new Set();
 for(const entry of raw){
  const item=languageEntry(entry);if(!item)continue;
  const key=item.language.toLowerCase();if(seen.has(key)||out.length>=10)continue;
  seen.add(key);out.push(item);
 }
 return out;
}
/** @description Flatten flat lists, "Group: a, b, c" lines, or {group:{items}} maps into individual skill tokens. */
function extractSkillTokens(source){
 const raw=Array.isArray(source)?source:source&&typeof source==='object'
  ?Object.values(source).flatMap(group=>Array.isArray(group?.items)?group.items:Array.isArray(group)?group:[]):[];
 const tokens=[];
 for(const item of raw){
  const line=text(item);if(!line)continue;
  const colon=line.indexOf(':');
  const body=colon>0&&colon<=52&&line.slice(colon+1).trim()?line.slice(colon+1):line;
  for(const part of body.split(/[,;]+/)){const skill=text(part).slice(0,80);if(skill)tokens.push(skill);}
 }
 return tokens;
}
/** @description Up to 15 unique skills from the prepared résumé's skills, falling back to careerDb.skills. */
function skillsOf(resume,careerDb){
 const fromResume=extractSkillTokens(resume?.skills),source=fromResume.length?fromResume:extractSkillTokens(careerDb?.skills);
 const out=[],seen=new Set();
 for(const skill of source){
  const key=skill.toLowerCase();if(seen.has(key)||out.length>=15)continue;
  seen.add(key);out.push(skill);
 }
 return out;
}
const QUESTION=/^question:[a-f0-9]{64}$/;
/**
 * @description The saved answers the run may use, by Career's question id: each under its own id, then under every other
 * id it also answers (an answer from Answers to review: another field kind, or the same question at another employer),
 * each id once (the kernel refuses an id twice) and the first answer for an id kept. An answer to a check that a person is
 * applying is never one (career-answers-check.js). @param {object[]} saved @returns {object[]}
 */
function answers(saved){
 const valid=(Array.isArray(saved)?saved:[]).filter(item=>QUESTION.test(item?.id||'')&&text(item.text)&&typeof item.value==='string'&&item.value.trim()
  &&!check.isCheck(item.text));
 const out=[],seen=new Set(),add=(id,item)=>{if(seen.has(id)||out.length>=500)return;seen.add(id);out.push({id,text:text(item.text),value:item.value.trim().slice(0,MAX_ANSWER)});};
 for(const item of valid)add(item.id,item);
 for(const item of valid)for(const id of Array.isArray(item.also)?item.also:[])if(QUESTION.test(id))add(id,item);
 return out;
}
/**
 * @description The person's own answers to checks on this one job's form (career-answers-own-check.js forJob), by question id,
 * never a Saved answer and never carried to another posting. @param {object[]} [kept] @returns {object[]}
 */
function ownChecks(kept){
 const out=[],seen=new Set();
 for(const item of Array.isArray(kept)?kept:[]){
  if(!QUESTION.test(item?.id||'')||seen.has(item.id)||!text(item.text)||!check.isCheck(item.text)||typeof item.value!=='string'||!item.value.trim())continue;
  seen.add(item.id);out.push({id:item.id,text:text(item.text),value:item.value.trim().slice(0,MAX_ANSWER)});
 }
 return out.slice(0,50);
}

/**
 * @description Everything one approval covers, from material the server read from the person's own store. The form is
 * the posting's own engine, the engine its company page embeds, or the generic site (career-apply-sites formFor). Refused
 * when the address is not a public HTTPS posting, a document is missing or of the wrong kind, or
 * the record has no name and email. @param {object} material {posting, profile, standing, careerDb, resume, resumeDocx,
 * resumePdf, coverPdf, cover, answers, attest, flags, help}. @returns {{site:object,task:object,links:object[],packetDigest:string}}
 */
/** How-you-heard answers that mean the employer's own careers site. */
const OWN_SITE=/^(the )?(company|employer)('s)? (careers? )?(web ?site|site|page)$|^company careers?( page| site)?$/i;
/**
 * @description The site's rules with the employer's own wordings for "Company website" among its equivalents, when the person's
 * standing how-you-heard answer means the employer's own site: an iCIMS list may say "Example Employer Website",
 * which no site-wide wording can name. Other answers, and a posting with no employer, keep the rules as they are.
 * @param {object} rules @param {string} heard The person's standing answer. @param {string} employer The posting's employer.
 * @returns {object} The rules this packet carries.
 */
/** No further detail of how the person heard, when that was the employer's own site: iCIMS's Please specify then offers only this. */
const NO_DETAIL='No additional source details needed';
const NO_DETAIL_WORDS=[NO_DETAIL,'No additional source details needed. Thank you.','No additional details needed','No additional details needed. Thank you.'];
/**
 * @description The detail of how the person heard of the job when it was the employer's own site: none, in the words a site's
 * Please specify list offers for it. @param {string} heard @param {string} employer
 * @returns {{fact:string,equivalents:string[]}|null} The fact and its equivalents, or null for any other source.
 */
function ownSiteDetail(heard,employer){
 if(!heard||!employer||!OWN_SITE.test(String(heard).trim()))return null;
 return {fact:NO_DETAIL,equivalents:NO_DETAIL_WORDS.slice()};
}
function withOwnSite(rules,heard,employer){
 if(!heard||!employer||!OWN_SITE.test(heard.trim()))return rules;
 const own=['Website','Web Site','Careers Website','Career Site','Careers Site','Careers Page','Careers'].map(word=>`${employer} ${word}`.slice(0,MAX_TEXT));
 const equivalents={...(rules.equivalents||{})},have=Array.isArray(equivalents[heard])?equivalents[heard]:[];
 equivalents[heard]=[...have,...own.filter(word=>!have.includes(word))].slice(0,40);
 const detail=ownSiteDetail(heard,employer);if(detail)equivalents[detail.fact]=detail.equivalents;
 return {...rules,equivalents};
}
/** The kernel admits at most this many facts in one approval (apply_input_check.rs). */
const MAX_FACTS=200;
/**
 * @description Keeps a packet's facts within the kernel's limit: the facts of the last numbered block (work.N., then
 * school.N.) leave first, so a form's first blocks keep theirs. @param {Record<string,string>} known Changed in place.
 */
function withinFacts(known){
 const numbered=key=>{const found=/^(work|school)\.(\d+)\./.exec(key);return found?[found[1]==='work'?0:1,Number(found[2])]:null;};
 while(Object.keys(known).length>MAX_FACTS){
  const keys=Object.keys(known).map(key=>[key,numbered(key)]).filter(([,at])=>at);
  if(!keys.length)return;
  const [kind,last]=keys.reduce((top,[,at])=>at[1]>top[1]||(at[1]===top[1]&&at[0]>top[0])?at:top,[0,0]);
  for(const [key,at] of keys)if(at[0]===kind&&at[1]===last)delete known[key];
 }
}
function build(material){
 const {posting}=material,{url,site,follow}=sites.formFor({...posting,url:queue.jobUrl(posting?.url)});
 const {mail,...rules}=sites.siteRules(site.id),documents=[document('resume-docx',posting,material.resumeDocx),document('resume-pdf',posting,material.resumePdf)];
 if(material.coverPdf)documents.push(document('cover-pdf',posting,material.coverPdf));
 if(material.resumeRtf!==undefined&&material.resumeRtf!==null)documents.push(document('resume-rtf',posting,material.resumeRtf));
 const known=facts(material.profile,material.standing),employer=text(posting.company);if(employer)known[POSTING_SLOT]=employer;
 const missing=[...((known['name.first']||known['name.full'])?[]:['name']),...(known.email?[]:['email'])];
 if(missing.length)throw Object.assign(new queue.SubmissionError('profile_incomplete','Add your name and email to your record before Career fills in a form.',409),{missing});
 const {roles:list,links}=packetRoles(material.resume,material.careerDb);
 // The employer the person works for now (the role with no end, else the latest on this résumé), for a form's Current company.
 const current=list.find(role=>!role.end)||list[0];if(text(current?.employer))known[WORK_SLOT]=text(current.employer);
 // One work-history block and one education block, from the person's record and standing answers (iCIMS's candidate profile).
 const schools=education(material.careerDb);
 const detail=ownSiteDetail(known['source.heard'],employer);if(detail&&!('source.detail' in known))known['source.detail']=detail.fact;
 for(const [key,value] of Object.entries(blockFacts({roles:list,education:schools,standing:material.standing||{},hasAddress:!!known['address.line1']})))if(!(key in known))known[key]=value;
 // The person's phone's country and Public Trust eligibility, from their own record (an account page asks them; career-apply-eligibility-facts.js).
 const dialled=eligibilityFacts.phoneCountry(known.phone,known['address.country']);if(dialled&&!('phone.country' in known))known['phone.country']=dialled;
 const trust=eligibilityFacts.publicTrust(material.careerDb?.profile,known['eligibility.citizenship']);if(trust&&!('eligibility.public_trust' in known))known['eligibility.public_trust']=trust;
 withinFacts(known);
 const attest={terms:material.attest?.terms===true,selfIdSignature:material.attest?.selfIdSignature===true};
 // Greenhouse's newer forms (job-boards.greenhouse.io) show a list's choices only to a person's own keys: typed in
 // fast, every list there answered "showed no choices". With the window in front, Greenhouse is
 // filled like a person; every other site keeps the person's choice.
 const chosen=flagsOf.read({[flagsOf.FIELD]:material.flags});
 const flags=site.id==='greenhouse'&&chosen.input==='fast'&&chosen.window==='foreground'?{...chosen,input:'person-like'}:chosen;
 // The person's switches reach the run only here; a caller that gives none, or every switch off, sends no assist at all.
 const assist=material.help?helpOf.assist(helpOf.read({[helpOf.FIELD]:material.help}),{flags,origin:new URL(url).origin,mail}):null;
 const languages=languagesOf(material.careerDb,material.profile),skills=skillsOf(material.resume,material.careerDb);
 const task={postingId:posting.id,url,documents,facts:known,roles:list,education:schools,
  ...(languages.length?{languages}:{}),...(skills.length?{skills}:{}),
  answers:answersFor(material,site.id,known['name.full']||''),attest,flags,rules:withOwnSite(rules,known['source.heard'],employer),...(assist?{assist}:{}),...(follow?{follow}:{})};
 // The posting's own words ride only with the reasoning profile (ADR-231 phase 2), for the kernel's planner to read.
 const words=postingOf.postingFor(posting,assist);if(words)task.posting=words;
 const binding={...task,documents:documents.map(({id,name,type,sha256})=>({id,name,type,sha256}))};
 return {site,task,links,packetDigest:queue.jsonDigest(binding)};
}
/**
 * @description An approved task with the answers the person's Saved answers and record give its questions now, put in the
 * order build() puts them: Saved answers, a site's letter box (the letter as approved, unless the person keeps their own answer for
 * that box), then the record's answers. Everything else is the task as approved: its documents, facts, roles, education,
 * Attestations, How Career fills in a form, the site's rules (less any decline wordings an older approval carried) and
 * What Career does by itself. The same answers give the same packet digest as the approval. @param {object} task An approved input's task (documents with base64 or bytes).
 * @param {{answers:object[],recordAnswers:object[]}} material Saved answers' list and the record's answers now.
 * @returns {{task:object,packetDigest:string}}
 */
function withAnswers(task,material){
 const kept=answers(material.answers),letters=new Set((COVER_BOXES[task.rules?.id]||[]).map(([label,type])=>answerIds.questionId(label,type)));
 for(const item of ownChecks(material.checks))if(!kept.some(saved=>saved.id===item.id))kept.push(item);
 for(const item of task.answers||[])if(letters.has(item.id)&&!kept.some(saved=>saved.id===item.id))kept.push(item);
 for(const item of answers(material.recordAnswers))if(!kept.some(saved=>saved.id===item.id))kept.push(item);
 const documents=task.documents.map(({id,name,type,sha256,base64,bytes})=>({id,name,type,sha256,bytes:Buffer.isBuffer(bytes)?bytes:Buffer.from(String(base64||''),'base64')}));
 // The site's decline wordings an approval made before 1.80.7 carried never reach a run: the kernel chose one for every
 // self-identification question the person had not answered.
 const rules=task.rules&&'decline' in task.rules?Object.fromEntries(Object.entries(task.rules).filter(([key])=>key!=='decline')):task.rules;
 const next={postingId:task.postingId,url:task.url,documents,facts:task.facts,roles:task.roles,education:task.education,
  ...(Array.isArray(task.languages)&&task.languages.length?{languages:task.languages}:{}),
  ...(Array.isArray(task.skills)&&task.skills.length?{skills:task.skills}:{}),
  answers:bounded(kept),attest:task.attest,flags:task.flags,rules,...(task.assist?{assist:task.assist}:{}),
  ...(task.follow?{follow:task.follow}:{}),...(task.posting?{posting:task.posting}:{})};
 return {task:next,packetDigest:queue.jsonDigest({...next,documents:documents.map(({id,name,type,sha256})=>({id,name,type,sha256}))})};
}
const SLOT_LABELS={'name.first':'First name','name.middle':'Middle name','name.last':'Last name','name.full':'Full name','email':'Email','phone':'Phone',
 'phone.type':'Phone type','phone.country':'Phone country','eligibility.public_trust':'Eligible for Public Trust','address.line1':'Address','address.line2':'Address line 2','address.city':'City','address.state':'State','address.state_abbrev':'State abbreviation','address.postal':'Postal code',
 'address.country':'Country','links.linkedin':'LinkedIn','links.website':'Website','links.github':'GitHub','eligibility.authorized':'Authorized to work',
 'eligibility.sponsorship':'Needs sponsorship','source.heard':'How you heard about the job','source.detail':'How you heard, in detail','posting.employer':'This employer',
 'address.type':'Address type','work.employer':'Current employer','work.title':'Current role title','work.city':'Current role city',
 'work.state':'Current role state','work.country':'Current role country','work.start.month':'Current role start month',
 'work.start.day':'Current role start day','work.start.year':'Current role start year','work.may_contact':'May your employer be contacted',
 'school.name':'Latest school','school.degree':'Latest degree','school.field':'Latest field of study','school.graduated':'Graduated'};
/**
 * @description The Attestations switches as the approval screen says them. @param {{terms:boolean,selfIdSignature:boolean}} attest
 * @returns {string[]} One sentence each.
 */
const attestLines=attest=>[attest.terms?'Career ticks the employer’s terms box for you, in your name.':'You tick the employer’s terms box yourself. Career hands it back to you there.',
 attest.selfIdSignature?'Career signs the self-identification form, and an application’s signature line that asks for your name and the date (such as an acknowledgment), with your name and today’s date, in your name.'
  :'You sign the self-identification form, and an application’s signature line that asks for your name and the date (such as an acknowledgment), yourself. Career hands them back to you there.'];
/** @description Where the run stops, as the approval screen says it. @param {{id:string}} site @returns {string} */
const stopLine=site=>site.id==='generic'?'Career stops before any button that sends the application. You press it.':'Career stops at the employer’s Review page. You press Submit.';
/**
 * @description What the approval screen says about how this form is filled: where an embedded form really opens, and
 * what the careful general rules of a site Career has no rules for are. @param {object} site @param {string} host @returns {string[]}
 */
function modeLines(site,host){
 const lines=site.embeddedOn?[`${site.embeddedOn} shows the ${site.name} form; Career opens that form at ${host}.`]:[];
 if(site.id==='generic')lines.push('Career has no rules for this site, so it types your record only into fields whose words say exactly what they are, asks you everything else, and moves pages only with Next or Continue.');
 return lines;
}
/**
 * @description What the approval screen says Career does and does not do with a sign-in and a code on this run, in one
 * line. @param {object|null} assist The task's assist, or null when it has none. @returns {string}
 */
function handsLine(assist){
 const signIn=assist?.signIn?'When the site asks you to sign in, Chrome fills the login it saved and Career presses Sign in; with no saved login, Career waits for you in that window.'
  :'When the site asks you to sign in, Career waits for you in that window.';
 const code=assist?.mailCodes?'A verification code the site emails you is the only code Career types.':'Career types no code.';
 return `Career never sees or types a password. ${code} ${signIn} A question nothing you recorded answers comes to you as a card.`;
}
/**
 * @description What the approval screen says Career does by itself: one sentence for each switch for this job
 * (assistLines) and for a sheet that approves several jobs at once (assistLinesAny); none for a caller with no switches.
 * @param {object} task The built task. @param {object} [kept] The person's switches. @returns {{assistLines:string[],assistLinesAny:string[]}}
 */
function assistWords(task,kept){
 if(!kept)return {assistLines:[],assistLinesAny:[]};
 const help=helpOf.read({[helpOf.FIELD]:kept}),assist=task.assist||null;
 return {assistLines:helpOf.lines(assist,task.flags,help),assistLinesAny:helpOf.lines(assist,task.flags,help,true)};
}
/** @description A slot's place on the approval screen, in SLOT_LABELS' order (Phone type under Phone). @param {string} slot @returns {number} */
const shown=slot=>{const at=Object.keys(SLOT_LABELS).indexOf(slot);return at<0?999:at;};
/**
 * @description What the approval screen shows: the exact documents with their versions, the facts that may be typed,
 * the résumé's roles with dates, education, the saved answers, the site and the stop at Review. No document bytes.
 * @param {object} material As build takes. @returns {object} The review.
 */
function review(material){
 const built=build(material),{task,site}=built;
 return {postingId:task.postingId,title:material.posting.title,company:material.posting.company,url:task.url,host:new URL(task.url).hostname,
  site,uploads:task.rules.document,documents:task.documents.map(({id,name,type,sha256,bytes})=>({id,name,type,sha256,byteLength:bytes.length})),
  facts:Object.entries(task.facts).sort(([a],[b])=>shown(a)-shown(b)).map(([slot,value])=>({slot,label:SLOT_LABELS[slot]||slot,value})),roles:task.roles,education:task.education,
  ...(task.languages?{languages:task.languages}:{}),...(task.skills?{skills:task.skills}:{}),
  answers:task.answers,fromRecord:recordLines(task.answers,material.recordAnswers),attest:task.attest,attestLines:attestLines(task.attest),flags:task.flags,flagLines:flagsOf.lines(task.flags),stop:flagsOf.stopLine(task.flags,stopLine(site)),mode:modeLines(site,new URL(task.url).hostname),
  assist:task.assist||null,...assistWords(task,material.help),handsLine:handsLine(task.assist||null),
  ...(material.resumeGeneratedAt?{resumeGeneratedAt:material.resumeGeneratedAt}:{}),
  ...(material.coverLetterDate?{coverLetterDate:material.coverLetterDate}:{}),
  packetDigest:built.packetDigest};
}
/**
 * @description The approved input of one attempt, Appendix C: its own attempt number and request digest over the same
 * approved task. Refused past 1 MiB. @param {{id:string,attempt:number,expiresAt:number,task:object}} run @returns {object}
 */
function input(run){
 const value=bound(run,true);
 // The posting's words are help, not the person's data: an input they would take past 1 MB goes without them.
 if(Buffer.byteLength(JSON.stringify(value))<=MAX_INPUT||!run.task.posting)return checked(value);
 return checked(bound(run,false));
}
/** @description An input past MAX_INPUT is refused. @param {object} value @returns {object} */
function checked(value){
 if(Buffer.byteLength(JSON.stringify(value))>MAX_INPUT)fail('packet_too_large','These documents are too large to send to your computer (1 MB in all).');
 return value;
}
/**
 * @description One attempt's input with its request digest, with or without the posting's words.
 * @param {{id:string,attempt:number,expiresAt:number,task:object,waitMs?:number}} run @param {boolean} withPosting @returns {object}
 */
function bound({id,attempt,expiresAt,task,waitMs},withPosting){
 const documents=task.documents.map(({id:doc,name,type,sha256,bytes})=>({id:doc,name,type,sha256,base64:bytes.toString('base64')}));
 const wait=Number.isSafeInteger(waitMs)&&waitMs>0&&waitMs<BOUNDS.waitMs?{waitMs}:{};
 const value={version:2,intentId:id,attempt,origin:new URL(task.url).origin,expiresAt,mode:'assist',bounds:{...BOUNDS,...wait},
  task:{submissionId:id,postingId:task.postingId,url:task.url,documents,facts:task.facts,roles:task.roles,education:task.education,
   ...(Array.isArray(task.languages)&&task.languages.length?{languages:task.languages}:{}),
   ...(Array.isArray(task.skills)&&task.skills.length?{skills:task.skills}:{}),
   answers:task.answers,attest:task.attest,flags:task.flags,rules:task.rules,
   ...(task.assist?{assist:task.assist}:{}),...(task.follow?{follow:task.follow}:{}),
   ...(withPosting&&task.posting?{posting:task.posting}:{})}};
 return {...value,requestDigest:queue.jsonDigest(value)};
}
module.exports={withinFacts,ownSiteDetail,BOUNDS,MIME,siteFor:sites.siteFor,siteRules:sites.siteRules,documentName,facts,recordedDate,packetRoles,education,languagesOf,skillsOf,answers,build,review,input,handsLine,withAnswers};
