/** CHANGE LOG
 * 13 | maintainer@emeraldcoastsystemsgroup.com | Career 1.79.0, Answers to review: an answer approved there carries the other question ids its words take (also: another field kind, or the same question at another employer); the task's answers carry it under each of them, each id once, after every saved answer's own id, so a packet of a person with no such answer is the packet it was.
 * 6 | maintainer@emeraldcoastsystemsgroup.com | Lane APPLY-I: the task carries flags {input, window, submit}, How Career fills in a form from the person's Saved answers (career-apply-flags.js; like a person, in front, stop before Submit unless he chose otherwise), under the approval digest; the review says each in words (flagLines) and its last line says Career presses Submit once when he chose Submit after I approve. His standing veteran and disability answers are the facts selfid.veteran and selfid.disability (yes or no; a blank one is no fact, so the form's question is declined), and his citizenship the fact eligibility.citizenship.
 * 1 | maintainer@emeraldcoastsystemsgroup.com | 1.70.0 (Fill it in on my Chrome, design APPLY-ORBIT 5.3 and Appendix C): the approved input of an assisted application, browser-task version 2. It carries this job's Word and PDF résumé and the PDF cover letter, each checked by its kind (PK for Word, %PDF- for PDF) and digested; the facts from the person's record that may be typed (normalizeAutofillProfile and the standing answers); the roles in this job's résumé with their recorded dates and deliverables; education; the saved answers; and the employer site's rules (lib/apply-profiles). Today's approval accepted only PDFs (career-submission-native.js review). Nothing here is invented: every value is read from the person's own store, and a date the record holds only as a year stays a year.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | 1.70.0 (the owner's answer to design question 1): the task carries attest {terms, selfIdSignature} from the person's Attestations switches, false unless he switched one on, under the approval digest, so a switch changed after approval does not reach that run; the review says each in words.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | 1.70.0: the facts carry the state's abbreviation beside its full name (address.state_abbrev; the site's rules pick which a field takes) and posting.employer, the posting's employer, which the kernel's rules read for Previously worked for this employer. With normalizeAutofillProfile now reading application_contact, a record's street, city, state, postal code and country reach address.line1, address.city, address.state, address.postal and address.country.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | 1.71.0 (lane APPLY-G): an employer site Career has no rules for is no longer refused as site_unsupported. Which form is filled and in which rules comes from career-apply-sites.js formFor (the posting's own engine, the engine its company page embeds at that engine's own address, else the generic site); the approval screen names it, says where an embedded form really opens, and for a site filled in the careful general rules says what that means and that Career stops before any button that sends the application.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | 1.70.0: an installation may name exact hosts that use a site's form, in the package setting CAREER_APPLY_SITE_HOSTS ({"workday":["careers.example.com"]}): an employer whose own careers address fronts its Workday form. A malformed setting is refused, never half read; a host is matched exactly, never as a suffix.
 * 7 | maintainer@emeraldcoastsystemsgroup.com | 1.76.6: the facts carry his standing gender, Hispanic or Latino and race answers too (selfid.gender male or female, selfid.hispanic yes or no, selfid.race white, black, asian, american-indian, pacific-islander or two-or-more), the words the kernel's apply_selfid.rs takes; a blank one is no fact.
 * 8 | maintainer@emeraldcoastsystemsgroup.com | 1.76.12: the facts carry work.employer, his current employer from the résumé's roles (the role with no end, else the first), so a site's rules can fill a Current company box; the kernel refuses a rule that names a role directly (role.1.employer in 1.76.10 made it refuse every Lever packet).
 * 9 | maintainer@emeraldcoastsystemsgroup.com | 1.76.14 (the PointClickCare check run, 2026-11-26): Lever has no cover-letter upload, only an ADDITIONAL INFORMATION box that says "Add a cover letter or anything else you want to share", and it was left empty, so the application went without its letter. The packet now carries the generated letter's words as the answer to a site's letter box (COVER_BOXES; Lever's so far), whole or not at all (never cut to fit), unless he kept an answer for that box.
 * 10 | maintainer@emeraldcoastsystemsgroup.com | The smart build (design apply-smart-design-2026-11-26, 2.0): the task carries assist, What Career does by itself on an employer's site, from the person's five switches (career-apply-help.js), under the approval digest, so a switch changed after approval does not reach that run; with every switch off, and for a caller that gives no switches, the task carries no assist at all and is the task before the switches. Its mail codes part names the only senders a code may come from: the approved site's own domain, and the job site's sending domains when its rules name them (a `mail` list, kept out of the rules the kernel reads). The review says each switch in one sentence (assistLines, and assistLinesAny for a sheet of several jobs) and, in one line, what Career does and does not do with a sign-in and a code on this run (handsLine).
 * 11 | maintainer@emeraldcoastsystemsgroup.com | 1.77.5 (BAE Systems' BrassRing Acknowledgment page, whose signature line is Full Legal Name and Date): the Attestations words on the approval screen, on and off, say the signature switch also covers an application's signature line that asks for the name and the date, such as an acknowledgment, so they stay true now that BrassRing's rules name that line.
 * 12 | maintainer@emeraldcoastsystemsgroup.com | Career 1.78.0 (answers from the person's record before asking): the task's answers carry, after Saved answers and a site's letter box, the record's answers to questions the person's runs met (material.recordAnswers from career-apply-question-bank.js, each under its exact question id), under the approval digest; the review lists them as fromRecord with the rule that gave each. input() takes a shorter wait for one person's turn (waitMs, below the 30 minutes of a single run): Fill in several gives its runs five minutes, so a job waiting for something only the person can give pauses by itself and the queue goes on with no page open (the kernel's own bound; a package cannot cancel a person's ticket).
 * 14 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.0 (the owner, 2026-11-28: "please dont let old processes submit half-assed answers"): withAnswers() gives an approved task its answers as the person's Saved answers and record give them now, in the order build() puts them (Saved answers, then a site's letter box with the letter that was approved, then the record's answers), with everything else exactly as approved (documents, facts, roles, education, Attestations, How Career fills in a form, the site's rules, What Career does by itself), and its packet digest; a job approved before the person's latest change keeps its packet, and Fill in several approves it again with these answers before its first start when they differ.
 * 15 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.7: a site's rules carry no decline wordings (career-apply-sites.js), and withAnswers() leaves out the `decline` list an approval made before then carried, so a job approved into Fill in several before 1.80.7 is approved again without it before its first start (the kernel chose a site's decline option for every self-identification question the person had not answered). A task whose rules hold none is the task it was, with its digest. A standing self-identification answer of Prefer not to say is no fact, like a blank one.
 * 16 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.12 (Lithic's "What did you get when you cracked the code?"): a check that a person is applying is never answered from Saved answers, so the task's answers leave out a saved or kept answer to one (career-answers-check.js: a check that a person is human, or a challenge to find or crack a hidden code or a puzzle "to continue"), wherever it was kept from (a card's Keep). The form's question then waits for the person, as every check does.
 * 17 | maintainer@emeraldcoastsystemsgroup.com | Career 1.81.1: support optional resume-rtf document (application/rtf, {\rtf magic) for Autofill with Resume, carry recorded role location and tailored résumé bullets (falling back to careerDb deliverables) on packetRoles, and carry bounded languages (<=10, only when recorded) and skills (<=15 unique, from résumé skills falling back to careerDb) on task, withAnswers(), input() and review().
 * 18 | maintainer@emeraldcoastsystemsgroup.com | Career 1.81.2: include `missing` (`['name']`, `['email']`, or both) on the profile_incomplete refusal so step 3 · Send asks the person for only what their record lacks.
 * 19 | maintainer@emeraldcoastsystemsgroup.com | Career 1.81.3: expose resumeGeneratedAt and coverLetterDate on review() so the approval screen displays when the résumé was generated alongside today's cover-letter submission date without altering task schema.
 * 20 | maintainer@emeraldcoastsystemsgroup.com | Career 1.82.4: strip interior periods (`.`) in `safeName` (`Sr.` -> `Sr`, `Inc.` -> `Inc`) so Orbit `apply-upload` packet document filenames contain only the final `.docx`/`.pdf`/`.rtf` extension dot required by Oracle Taleo upload validators.
 * 21 | maintainer@emeraldcoastsystemsgroup.com | 1.82.9: the task carries follow, the engine whose own site the posting's Apply may lead to (career-apply-sites.js formFor, SuccessFactors), into the approved input under the approval's digest, and an attempt's input and a re-bound task keep it; a task with none is the task before it.
 * 22 | maintainer@emeraldcoastsystemsgroup.com | 1.82.12 (Coinbase's Greenhouse Education block, 2026-12-11: Discipline came to him though his record names BS Computer Science & Computer Engineering and an MBA): a school with no field takes the field its degree's own words name (`fieldOfDegree`): the words after the degree, and Business Administration for an MBA; nothing else is guessed.
 * 23 | maintainer@emeraldcoastsystemsgroup.com | 1.82.14 (Life360's Greenhouse run, 2026-12-11, typing Fast: every list answered "The prompt showed no choices within 5 seconds", while like-a-person runs filled Greenhouse lists that day): a Greenhouse job whose person chose Fast with the window in front is approved like a person; every other site keeps the person's choice.
 */
'use strict';
const queue=require('./career-submission-queue'),roles=require('./career-resume-roles'),sites=require('./career-apply-sites'),flagsOf=require('./career-apply-flags'),helpOf=require('./career-apply-help');
const answerIds=require('./career-apply-answers'),check=require('./career-answers-check');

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
/** His standing self-identification answers, as the kernel takes them (apply_selfid.rs); a blank one, and Prefer not to say, is no fact (the kernel takes only its own answers). */
const SELFID_SLOTS=[['selfid.veteran','veteranStatus'],['selfid.disability','disabilityStatus'],['selfid.hispanic','hispanicLatino'],['selfid.gender','gender'],['selfid.race','race']];
const SELFID_VALUES={yes:'yes',no:'no',male:'male',female:'female',white:'white','black or african american':'black',asian:'asian',
 'american indian or alaska native':'american-indian','native hawaiian or other pacific islander':'pacific-islander','two or more races':'two-or-more'};
/** The posting's employer, which the kernel reads for Previously worked for this employer (its fact posting.employer). */
const POSTING_SLOT='posting.employer';
/** His current employer, from the résumé's roles: the fact a form's Current company takes. */
const WORK_SLOT='work.employer';
/** A site's text boxes that take the cover letter because its form has no cover-letter upload: [the box's label, its kind in the read]. */
const COVER_BOXES={lever:[['ADDITIONAL INFORMATION','textarea']]};
/**
 * @description The generated cover letter as words for a text box: greeting, paragraphs, closing and his name, a blank
 * line between. Empty when there is no letter or it is longer than a saved answer may be: a letter is never cut.
 * @param {object|null} cover application.json's generated.cover. @param {string} name His full name. @returns {string}
 */
function coverText(cover,name){
 const line=value=>String(value??'').replace(/\s+/g,' ').trim();
 const paragraphs=(Array.isArray(cover?.paragraphs)?cover.paragraphs:[]).map(line).filter(Boolean);if(!paragraphs.length)return '';
 const words=[line(cover.greeting)||'Dear Hiring Manager,',...paragraphs,(line(cover.closing)||'Sincerely,')+'\n'+line(name)].join('\n\n');
 return words.length<=MAX_ANSWER?words:'';
}
/**
 * @description The saved answers a run may use, with the cover letter's words for this site's letter boxes (an answer
 * he kept for that box wins). @param {object} material @param {string} siteId @param {string} name @returns {object[]}
 */
function answersFor(material,siteId,name){
 const kept=answers(material.answers),letter=coverText(material.cover,name);
 for(const [label,type] of letter?COVER_BOXES[siteId]||[]:[]){const id=answerIds.questionId(label,type);if(!kept.some(item=>item.id===id))kept.push({id,text:label,value:letter});}
 // Answers from the person's record (career-apply-question-bank.js), for questions their runs met that nothing above answers.
 for(const item of answers(material.recordAnswers))if(!kept.some(saved=>saved.id===item.id))kept.push(item);
 return kept.slice(0,200);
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
function packetRoles(resume,careerDb){
 const plan=roles.plan(careerDb||{}),recorded=Array.isArray(careerDb?.roles)?careerDb.roles:[],list=[],links=[];
 const items=(Array.isArray(resume?.experience)?resume.experience:[]).filter(item=>item&&typeof item==='object'&&!Array.isArray(item)).slice(0,30);
 for(const item of items){
  const matches=roles.rolesOf(item,plan),entry=matches.length===1?matches[0]:null,role=entry?recorded[entry.index]:null;
  const title=text(item.title)||text(role?.title),employer=text(item.org||item.employer)||text(role?.org);
  if(!title&&!employer)continue;
  const own=role?{start:recordedDate(role.start),end:roles.isCurrent(role)?null:recordedDate(role.end)}:spanDates(item.span);
  const location=role?text(role.location):text(item.location);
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
 * ("BS Computer Science & Computer Engineering" is Computer Science & Computer Engineering), and Business Administration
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
  &&!check.human(item.text)&&!check.challenge(item.text));
 const out=[],seen=new Set(),add=(id,item)=>{if(seen.has(id)||out.length>=200)return;seen.add(id);out.push({id,text:text(item.text),value:item.value.trim().slice(0,MAX_ANSWER)});};
 for(const item of valid)add(item.id,item);
 for(const item of valid)for(const id of Array.isArray(item.also)?item.also:[])if(QUESTION.test(id))add(id,item);
 return out;
}

/**
 * @description Everything one approval covers, from material the server read from the person's own store. The form is
 * the posting's own engine, the engine its company page embeds, or the generic site (career-apply-sites formFor). Refused
 * when the address is not a public HTTPS posting, a document is missing or of the wrong kind, or
 * the record has no name and email. @param {object} material {posting, profile, standing, careerDb, resume, resumeDocx,
 * resumePdf, coverPdf, cover, answers, attest, flags, help}. @returns {{site:object,task:object,links:object[],packetDigest:string}}
 */
function build(material){
 const {posting}=material,{url,site,follow}=sites.formFor({...posting,url:queue.jobUrl(posting?.url)});
 const {mail,...rules}=sites.siteRules(site.id),documents=[document('resume-docx',posting,material.resumeDocx),document('resume-pdf',posting,material.resumePdf)];
 if(material.coverPdf)documents.push(document('cover-pdf',posting,material.coverPdf));
 if(material.resumeRtf!==undefined&&material.resumeRtf!==null)documents.push(document('resume-rtf',posting,material.resumeRtf));
 const known=facts(material.profile,material.standing),employer=text(posting.company);if(employer)known[POSTING_SLOT]=employer;
 const missing=[...((known['name.first']||known['name.full'])?[]:['name']),...(known.email?[]:['email'])];
 if(missing.length)throw Object.assign(new queue.SubmissionError('profile_incomplete','Add your name and email to your record before Career fills in a form.',409),{missing});
 const {roles:list,links}=packetRoles(material.resume,material.careerDb);
 // The employer he works for now (the role with no end, else the latest on this résumé), for a form's Current company.
 const current=list.find(role=>!role.end)||list[0];if(text(current?.employer))known[WORK_SLOT]=text(current.employer);
 const attest={terms:material.attest?.terms===true,selfIdSignature:material.attest?.selfIdSignature===true};
 // Greenhouse's newer forms (job-boards.greenhouse.io) show a list's choices only to a person's own keys: typed in
 // fast, every list there answered "showed no choices" (Life360, 2026-12-11). With the window in front, Greenhouse is
 // filled like a person; every other site keeps the person's choice.
 const chosen=flagsOf.read({[flagsOf.FIELD]:material.flags});
 const flags=site.id==='greenhouse'&&chosen.input==='fast'&&chosen.window==='foreground'?{...chosen,input:'person-like'}:chosen;
 // His switches reach the run only here; a caller that gives none, or every switch off, sends no assist at all.
 const assist=material.help?helpOf.assist(helpOf.read({[helpOf.FIELD]:material.help}),{flags,origin:new URL(url).origin,mail}):null;
 const languages=languagesOf(material.careerDb,material.profile),skills=skillsOf(material.resume,material.careerDb);
 const task={postingId:posting.id,url,documents,facts:known,roles:list,education:education(material.careerDb),
  ...(languages.length?{languages}:{}),...(skills.length?{skills}:{}),
  answers:answersFor(material,site.id,known['name.full']||''),attest,flags,rules,...(assist?{assist}:{}),...(follow?{follow}:{})};
 const binding={...task,documents:documents.map(({id,name,type,sha256})=>({id,name,type,sha256}))};
 return {site,task,links,packetDigest:queue.jsonDigest(binding)};
}
/**
 * @description An approved task with the answers the person's Saved answers and record give its questions now, put in the
 * order build() puts them: Saved answers, a site's letter box (the letter as approved, unless he keeps his own answer for
 * that box), then the record's answers. Everything else is the task as approved: its documents, facts, roles, education,
 * Attestations, How Career fills in a form, the site's rules (less any decline wordings an older approval carried) and
 * What Career does by itself. The same answers give the same packet digest as the approval. @param {object} task An approved input's task (documents with base64 or bytes).
 * @param {{answers:object[],recordAnswers:object[]}} material Saved answers' list and the record's answers now.
 * @returns {{task:object,packetDigest:string}}
 */
function withAnswers(task,material){
 const kept=answers(material.answers),letters=new Set((COVER_BOXES[task.rules?.id]||[]).map(([label,type])=>answerIds.questionId(label,type)));
 for(const item of task.answers||[])if(letters.has(item.id)&&!kept.some(saved=>saved.id===item.id))kept.push(item);
 for(const item of answers(material.recordAnswers))if(!kept.some(saved=>saved.id===item.id))kept.push(item);
 const documents=task.documents.map(({id,name,type,sha256,base64,bytes})=>({id,name,type,sha256,bytes:Buffer.isBuffer(bytes)?bytes:Buffer.from(String(base64||''),'base64')}));
 // The site's decline wordings an approval made before 1.80.7 carried never reach a run: the kernel chose one for every
 // self-identification question the person had not answered.
 const rules=task.rules&&'decline' in task.rules?Object.fromEntries(Object.entries(task.rules).filter(([key])=>key!=='decline')):task.rules;
 const next={postingId:task.postingId,url:task.url,documents,facts:task.facts,roles:task.roles,education:task.education,
  ...(Array.isArray(task.languages)&&task.languages.length?{languages:task.languages}:{}),
  ...(Array.isArray(task.skills)&&task.skills.length?{skills:task.skills}:{}),
  answers:kept.slice(0,200),attest:task.attest,flags:task.flags,rules,...(task.assist?{assist:task.assist}:{}),
  ...(task.follow?{follow:task.follow}:{})};
 return {task:next,packetDigest:queue.jsonDigest({...next,documents:documents.map(({id,name,type,sha256})=>({id,name,type,sha256}))})};
}
const SLOT_LABELS={'name.first':'First name','name.middle':'Middle name','name.last':'Last name','name.full':'Full name','email':'Email','phone':'Phone',
 'phone.type':'Phone type','address.line1':'Address','address.line2':'Address line 2','address.city':'City','address.state':'State','address.state_abbrev':'State abbreviation','address.postal':'Postal code',
 'address.country':'Country','links.linkedin':'LinkedIn','links.website':'Website','links.github':'GitHub','eligibility.authorized':'Authorized to work',
 'eligibility.sponsorship':'Needs sponsorship','source.heard':'How you heard about the job','posting.employer':'This employer'};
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
function input({id,attempt,expiresAt,task,waitMs}){
 const documents=task.documents.map(({id:doc,name,type,sha256,bytes})=>({id:doc,name,type,sha256,base64:bytes.toString('base64')}));
 const wait=Number.isSafeInteger(waitMs)&&waitMs>0&&waitMs<BOUNDS.waitMs?{waitMs}:{};
 const bound={version:2,intentId:id,attempt,origin:new URL(task.url).origin,expiresAt,mode:'assist',bounds:{...BOUNDS,...wait},
  task:{submissionId:id,postingId:task.postingId,url:task.url,documents,facts:task.facts,roles:task.roles,education:task.education,
   ...(Array.isArray(task.languages)&&task.languages.length?{languages:task.languages}:{}),
   ...(Array.isArray(task.skills)&&task.skills.length?{skills:task.skills}:{}),
   answers:task.answers,attest:task.attest,flags:task.flags,rules:task.rules,
   ...(task.assist?{assist:task.assist}:{}),...(task.follow?{follow:task.follow}:{})}};
 const value={...bound,requestDigest:queue.jsonDigest(bound)};
 if(Buffer.byteLength(JSON.stringify(value))>MAX_INPUT)fail('packet_too_large','These documents are too large to send to your computer (1 MB in all).');
 return value;
}
module.exports={BOUNDS,MIME,siteFor:sites.siteFor,siteRules:sites.siteRules,documentName,facts,recordedDate,packetRoles,education,languagesOf,skillsOf,answers,build,review,input,handsLine,withAnswers};
