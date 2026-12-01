/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.17 (the owner, 2026-11-30: "i dont think that there is any ai analysis of the question to answer ... there is often not enough information to answer"; the application-quality plan of that night, item 4; his rule, never broken: nothing is answered that he did not give, and AI may only read his data and cite it): AI question analysis from the person's whole record, with Career's code as the authority over every word the model says. For a question the record's rules and his own answers (by words or by meaning, career-answers-meaning.js) do not settle, Career's specialist (jobhunter/answer_analysis.py, the Career worker rail on the local model) reads his record as numbered lines (linesOf: R his record, S his kept answers that carry to every employer, E those he gave this employer) and the question with its form context, and says direct, inference or cannot with exact quotes. checked() holds each result to the code's checks before anything uses it: never a question on the never-list (NEVER, hard lists, not the model's judgement: a check, self-identification, pay, a consent, other people, an employer's own relationships, legal history, a preference other than where and how he works, a follow-up, a history box, a fact no record holds, and anything the record's rules refuse), the record unchanged since (its digest), every quote words of his record, the answer one of a list's options or fitting the box's shape (career-answers-shape.js), and evidence that bears on the question (its own words, or a few kinds of question whose answer the record holds in other words: where and how he works, education, eligibility, AI tools); a No from what the record does not hold only for employment at an organization (his roles are the whole list) and for a school, program or certification (his education and certifications are). A direct answer stands only when one of his own answers states it (a kept answer whose question is the same one, by Career's same matching, a standing answer, or his own years with a skill) with the same value; any other reading that passes is an inference. reader() gives the settle chain direct() (the answer, listed under Answered automatically with the words it came from, and typed by the form only from a cached result: the form's question to Career never waits on the model) and inference() (a one-press draft on Answers to review, typed only after he approves it, then kept in Saved answers and reused by meaning with its scope). wanted() and unasked() choose what a pass asks (at most six, none asked in the last ten minutes or three times), request() builds the engine's request and markAsked() keeps when each was asked (answer-analysis-asked.json, which only this module writes; the engine writes answer-analysis.json).
 */
'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const kinds=require('./career-answers-kinds'),check=require('./career-answers-check'),shape=require('./career-answers-shape');
const rules=require('./career-apply-record-rules'),written=require('./career-apply-written'),{employerKey}=require('./career-apply-for-me');

const RESULTS='answer-analysis.json',ASKED='answer-analysis-asked.json',RECORD='career_db.json';
const MAX_BYTES=768*1024,MAX_RECORD=4*1024*1024,MAX_LINE=300,MAX_ANSWER=300,MAX_POSTING=1500,MOST_QUESTIONS=6,MOST_ASKED=400;
const MOST_ROLES=40,MOST_WORK=6,MOST_SAVED=120,MOST_OWN=20,MOST_LINES=380,MAX_REQUEST=110*1024,ASK_AGAIN_MS=10*60*1000,MAX_ASKS=3;
const KEY=/^a:[a-f0-9]{32}$/,DIGEST=/^[a-f0-9]{64}$/,LINE=/^[RSE]\d{1,3}$/;
/** The rule a direct answer of the analysis carries everywhere it goes (the form's answer, the packet, Answered automatically). */
const RULE='analysis-direct';
const norm=kinds.norm;
const one=(value,limit=MAX_LINE)=>typeof value==='string'||typeof value==='number'?String(value).replace(/[\u0000-\u001f\u007f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,limit):'';
const list=value=>Array.isArray(value)?value:[];

// ── The never-list: hard code lists, never the model's judgement ─────────────────────────────────────────────────────
/** The categories of question Career's model never reads, each over the question's plain words (jobhunter/answer_analysis.py holds the same). */
const NEVER=[
 ['self-identification',/\b(gender|sex|race|racial|ethnicity|ethnic|hispanic|latino|latina|latinx|veterans?|disability|disabilities|disabled|sexual orientation|transgender|pronouns?|lgbtq?i?a?)\b/],
 ['pay',/\b(salary|salaries|compensation|pay|wage|wages|hourly rate|day rate|rate expectations?|bonus|bonuses|equity|stock options?|ote|on target earnings|earnings|income|remuneration|stipend)\b/],
 ['consent',/\b(consent|consents|consenting|agree|agrees|agreed|agreement|acknowledge|acknowledges|acknowledged|acknowledgement|acknowledgment|authori[sz]e|permission|opt in|opt out|terms|privacy|signature|sign|signed|attest|attestation|certify|background checks?|background screening|drug (test|tests|testing|screen|screening)|recording|recorded|camera|on video|video interview)\b/],
 ['other people',/\b(relatives?|related to|family|families|spouses?|husband|wife|domestic partner|child|children|step ?child|step ?children|sons?|daughters?|parents?|guardians?|siblings?|brothers?|sisters?|in ?laws?|cousins?|aunts?|uncles?|nieces?|nephews?|grand ?parents?|grand ?children|household|friends?|acquaintances?|referred|referral|referrer|refer you|know anyone|know someone|anyone you know|someone you know|personal relationships?|close relationships?|government officials?|public officials?|senior leaders?|decision ?makers?|board members?)\b/],
 ['relationships of organizations',/\b(customers?|clients?|vendors?|suppliers?|resellers?|partners?) of\b|\bconflicts? of interest\b|\bfinancial interests?\b|\b(ownership|investment|invested) in\b|\bcompetitors?\b/],
 ['legal history',/\b(convicted|conviction|convictions|felony|felonies|misdemeanou?rs?|criminal|arrested|arrests?|pleaded|guilty|no contest|debarred|debarment|suspended|suspension|ineligible|excluded|exclusion|sanctioned|lawsuits?|litigation|sued|bankruptcy|disciplinary|terminated|fired|dismissed|investigation|investigated)\b/],
 ['a follow-up',/^(if (other|yes|no|so|not|applicable|you answered|you selected)|please (explain|specify|describe|elaborate|list|provide)|other please specify|explain|specify)\b/],
 ['a history box',/^(start|end) (date )?(month|year)$|^(start|end) date$|^(company|employer)( name)?$|^(job |position )?title$|^(school|university|college)( name)?$|^degree( type)?$|^discipline$|^(field of study|major)$|^gpa$|^graduation (date|month|year)$/],
];
/** A preference is only the person's to state, except where and how he works, which his Matching area and travel answer say. */
const PREFERENCE=/\b(prefer|preferred|preference|preferences|favou?rite|would you rather|most excited|most interested|which (team|teams|product|products|area|areas|language|languages|stack))\b/;
const PRESENCE=/\b(remote|hybrid|on ?site|in ?person|office|offices|location|locations|relocat\w*|travel\w*|commut\w*|work settings?|work arrangements?|time ?zones?|shifts?|schedule)\b/;
/** Facts no record holds (the record rules' own list and the drafting engine's): start dates, notice, time off, a non-compete. */
const NOT_RECORDED=/\b(start date|date available|available to start|availability date|when can you start|when could you start|earliest start|notice period|weeks notice|time off|vacation|pto|planned leave|non ?compete|non ?solicit|restrictive covenant|garden leave|date of birth|birth date|social security|ssn)\b/;
/** @description A question's plain words, with a leading list letter or number ("D. Within ...") left out. @param {string} text @returns {string} */
const plainWords=text=>norm(String(text??'').replace(/^\s*(?:\(?[a-h]\)|[a-h]\.|\(?\d{1,2}\)|\d{1,2}\.)\s+(?=\S)/i,''));
/**
 * @description Why Career's model never reads this question, or '' when it may: a check that a person is applying, a month
 * card, a written question (Career's essay drafts), any category of NEVER, a preference other than where and how he works, a
 * fact no record holds, a box of one block of a repeated section (scoped) and anything the record's rules refuse to answer for
 * this person (their none: a self-identification answer he left blank, a fact never answered by rule). Hard lists, not the
 * model's judgement. @param {{text:string,options?:string[],kind?:string,scoped?:boolean}} question @param {object} [person]
 * The person view, for the record's refusals. @returns {string} The category, or ''.
 */
function never(question,person){
 const text=one(question?.text,500),words=plainWords(text),kind=question?.kind||kinds.kindOf(text,question?.options);
 if(!words||check.isCheck(text)||kind==='check')return 'a check';
 if(kind==='month'||question?.scoped)return 'a history box';
 if(kind==='written')return 'a written question';
 for(const [name,pattern] of NEVER)if(pattern.test(words))return name;
 if(PREFERENCE.test(words)&&!PRESENCE.test(words))return 'a preference';
 if(NOT_RECORDED.test(words))return 'a fact no record holds';
 if(person&&rules.settle(text,question?.options||[],person)?.none)return 'the record’s rules leave it to you';
 return '';
}

// ── His record as numbered lines ────────────────────────────────────────────────────────────────────────────────────
/** The standing answers a line may carry, with their words; self-identification, consents, relatives and time off never do. */
const STANDING=[['workAuthorization','Authorized to work in the United States'],['sponsorship','Requires visa sponsorship now or in the future'],
 ['citizenship','Citizenship'],['heard','How he finds jobs'],['phoneType','Phone type'],['travel','Travel for work he accepts'],
 ['website','His website'],['github','His GitHub']];
/** @description The person's record file (career_db.json), or {} when it is missing or cannot be read. @param {string} dir @returns {object} */
function recordOf(dir){
 try{
  const file=path.join(dir,RECORD),stat=fs.lstatSync(file);
  if(!stat.isFile()||stat.isSymbolicLink()||stat.size>MAX_RECORD)return {};
  const value=JSON.parse(fs.readFileSync(file,'utf8'));return value&&typeof value==='object'&&!Array.isArray(value)?value:{};
 }catch{return {};}
}
/** @description A recorded date as a month count (year*12+month), or null; a year alone is its January, or its December at the end. */
function monthOf(value,end){
 const found=/^(\d{4})(?:-(\d{1,2}))?/.exec(one(value,20));if(!found)return null;
 const month=found[2]?Number(found[2]):end?12:1;return month>=1&&month<=12?Number(found[1])*12+month-1:null;
}
/** @description How long a role lasted, in words ("1 year 10 months"), counted from its recorded dates to today when it has no end; '' when a date is not recorded. */
function lengthOf(role,today){
 const from=monthOf(role?.start,false),to=role?.end?monthOf(role.end,true):monthOf(today,true);
 if(from===null||to===null||to<from)return '';
 const months=to-from+1,years=Math.floor(months/12),rest=months%12,say=(n,word)=>n?`${n} ${word}${n===1?'':'s'}`:'';
 return [say(years,'year'),say(rest,'month')].filter(Boolean).join(' ');
}
/** @description A role's span in words: "2016-04 to present (9 years 8 months)". @param {object} role @param {string} today @returns {string} */
const spanOf=(role,today)=>{const length=lengthOf(role,today);return `${one(role?.start,20)||'an unrecorded start'} to ${one(role?.end,20)||'present'}${length?' ('+length+')':''}`;};
/** @description The lines of the record's roles: each role with how long it lasted, its work (at most six) and its skills. @param {object} db @param {string} today @returns {string[]} */
function roleLines(db,today){
 const out=[];
 list(db.roles).filter(role=>role&&typeof role==='object').slice(0,MOST_ROLES).forEach((role,at)=>{
  const n=at+1,title=one(role.title,120),org=one(role.org||role.employer,120);if(!title&&!org)return;
  out.push(`Role ${n}: ${title||'(no title)'} at ${org||'(no employer)'}, ${spanOf(role,today)}${one(role.location,80)?', '+one(role.location,80):''}`);
  for(const item of list(role.deliverables).map(value=>one(value)).filter(Boolean).slice(0,MOST_WORK))out.push(`Role ${n} work: ${item}`);
  const skills=list(role.skills).map(value=>one(value,60)).filter(Boolean).join(', ');if(skills)out.push(`Role ${n} skills: ${skills}`.slice(0,MAX_LINE));
 });
 return out;
}
/** @description The record's skills, years, education, certifications, summary and notes, as lines. @param {object} db @param {object[]} education @returns {string[]} */
function factLines(db,education){
 const out=[],groups=Array.isArray(db.skills)?[['Skills',db.skills]]:Object.entries(db.skills&&typeof db.skills==='object'?db.skills:{}).map(([name,group])=>[`Skills (${one(name,60)})`,group?.items||group]);
 for(const [label,items] of groups){const words=list(items).map(value=>one(value?.name||value,60)).filter(Boolean).join(', ');if(words)out.push(`${label}: ${words}`.slice(0,MAX_LINE));}
 if(Number.isFinite(Number(db.career_years))&&db.career_years!==null&&db.career_years!=='')out.push(`Years of experience in total (his own figure): ${one(db.career_years,10)}`);
 for(const item of list(db.years_by_skill).slice(0,40))if(one(item?.skill,60)&&item?.years!==null&&item?.years!==''&&Number.isFinite(Number(item?.years)))out.push(`Years of experience with ${one(item.skill,60)} (his own figure): ${one(item.years,10)}`);
 education.forEach((school,at)=>out.push(`Education ${at+1}: ${[school.degree,school.field?'in '+school.field:''].filter(Boolean).join(' ')||'(no degree recorded)'}, ${school.school||'(no school recorded)'}, ${school.start||'an unrecorded start'} to ${school.end||'an unrecorded end'}`));
 for(const name of list(db.certifications).map(value=>one(value?.name||value,200)).filter(Boolean).slice(0,20))out.push(`Certification: ${name}`);
 if(one(db.headline,300))out.push(`Headline: ${one(db.headline)}`);
 if(one(db.summary,600))out.push(`Summary: ${one(db.summary)}`);
 const oss=db.oss_portfolio&&typeof db.oss_portfolio==='object'?db.oss_portfolio:null;
 if(oss&&one(oss.summary))out.push(`Open-source work: ${one(oss.summary)}`);
 if(oss&&list(oss.skills).length)out.push(`Open-source work skills: ${list(oss.skills).map(value=>one(value,60)).filter(Boolean).join(', ')}`.slice(0,MAX_LINE));
 for(const note of list(db.gaps_to_collect).map(value=>one(value?.note||value?.text||value)).filter(Boolean).slice(0,5))out.push(`Record note: ${note}`);
 return out;
}
/** @description Where he lives and will work, and his standing answers, as lines with what each says. @param {object} person @returns {object[]} [{text, kind, label?, value?}] */
function answerLines(person){
 const f=person?.facts||{},out=[],home=[f['address.city'],f['address.state'],f['address.country']].map(value=>one(value,80)).filter(Boolean).join(', ');
 if(home)out.push({text:`Home: ${home}`,kind:'home'});
 const area=person?.home;
 if(area&&one(area.near,120))out.push({text:`Where he will work (his Matching area): remote work ${area.includeRemote?'yes':'not chosen'}; an office or on-site location within ${Number(area.radiusMiles)||0} miles of ${one(area.near,120)}`,kind:'home'});
 for(const [key,label] of STANDING){const value=one(person?.standing?.[key],200);if(value)out.push({text:`Standing answer, ${label}: ${value}`,kind:'standing',label,value});}
 return out;
}
/** @description A kept answer's line: its question and his answer. @param {object} item @returns {object} {text, kind, question, value} */
const savedLine=(item,kind)=>({text:`He answered ${one(item.value,120)} to the question [${one(item.text,200)}]`.slice(0,MAX_LINE),kind,question:one(item.text,500),value:one(item.value,2000)});
/** @description Whether a kept answer may be a line: his own answer to a question that is not on the never-list and not his for one job only. */
const lineable=item=>item&&one(item.text)&&one(item.value)&&!written.perJob(item)&&!never({text:item.text,options:[]});
/**
 * @description The person's record as numbered lines for one job: R (his roles with their work and skills, skills, years,
 * education, certifications, summary, record notes, home, Matching area, standing answers), S (his kept answers that carry to
 * every employer) and E (those he kept at this job's employer), with the record's digest (R only: a newly kept answer does not
 * make every reading stale; each answer line is checked by its words). @param {object} person The person view
 * (career-apply-record-person.js). @param {object} db career_db.json. @param {object[]} saved The Saved answers this job may
 * carry (career-apply-written forJob). @returns {{record:object[],saved:object[],own:object[],digest:string,all:Map<string,object>}}
 */
function linesOf(person,db,saved){
 const packetEducation=list(person?.education).length?person.education:require('./career-apply-packet').education(db||{});
 const today=one(person?.today,10)||new Date().toISOString().slice(0,10),years=rules.careerYears({roles:list(person?.roles),today});
 const total=Number.isInteger(years)?[{text:`His roles together cover ${years} years (counted by Career from their dates, overlapping months once)`,kind:'total'}]:[];
 const record=[...roleLines(db||{},today).map(text=>({text,kind:/^Role \d+:/.test(text)?'role':'work'})),...total,
  ...factLines(db||{},packetEducation).map(text=>({text,kind:kindOfFact(text)})),...answerLines(person)].slice(0,MOST_LINES);
 const kept=list(saved).filter(lineable),general=kept.filter(item=>item.scope!=='employer').slice(-MOST_SAVED),own=kept.filter(item=>item.scope==='employer').slice(-MOST_OWN);
 const number=(items,prefix)=>items.map((item,at)=>({...item,id:prefix+(at+1),text:one(item.text)}));
 const out={record:number(record,'R'),saved:number(general.map(item=>savedLine(item,'saved')),'S'),own:number(own.map(item=>savedLine(item,'employer')),'E')};
 out.digest=crypto.createHash('sha256').update(JSON.stringify(out.record.map(line=>line.text))).digest('hex');
 out.all=new Map([...out.record,...out.saved,...out.own].map(line=>[line.id,line]));
 return out;
}
/** @description The kind of one fact line, by its words. @param {string} text @returns {string} */
function kindOfFact(text){
 if(/^Years of experience with /.test(text))return 'years';
 if(/^Years of experience in total/.test(text))return 'total';
 if(/^Education \d+:/.test(text))return 'education';
 if(/^Certification:/.test(text))return 'certification';
 return 'fact';
}

// ── The code's checks of one result ─────────────────────────────────────────────────────────────────────────────────
/** Words too common, or too general, to show that a line bears on a question. */
const COMMON=new Set(('a about above after all also am an and any are as at be been before being both but by can could current currently did do does done each either '
 +'ever for from had has have having he her his how i if in into is it its just me more most my no nor not now of on one only or other our out over own please '
 +'same should so some such than that the their them then there these they this those through to too under until up us very was we were what when where which '
 +'while who whom why will with would you your yours yes experience experiences years year work worked working job jobs role roles company employer '
 +'answer question following best describes today time position team always ever before use used using uses utilize utilized leverage leveraged '
 +'build built building create created make made get got take took like want need needs needed provide provided able available specifically '
 +'well good great new including include includes').split(' '));
/** A few kinds of question whose answer his record holds in other words. */
const CONCEPTS=[
 ['presence',/\b(remote|hybrid|on ?site|onsite|in ?person|office|offices|location|locations|relocat\w*|travel\w*|commut\w*|visit\w*|attend|settings?|arrangements?|headquarters|miles|interview)\b/],
 ['education',/\b(school|schools|universit\w*|college|colleges|degree|degrees|graduat\w*|bootcamp|certificat\w*|certified|discipline|major|study|studies|education)\b/],
 ['eligibility',/\b(authori[sz]\w*|eligib\w*|sponsor\w*|visa|visas|citizen\w*|immigration|immigrant|green card|h ?1 ?b|permanent resident|residency)\b/],
 ['ai',/\b(ai|llms?|gpt|chatgpt|claude|copilot|gemini|codex|agents?|agentic|machine learning|ml|genai|generative)\b/]];
const stem=word=>word.length>5&&word.endsWith('ing')?word.slice(0,-3):word.length>4&&word.endsWith('ed')?word.slice(0,-2):word.length>3&&word.endsWith('s')&&!word.endsWith('ss')?word.slice(0,-1):word;
/** @description A text's telling words, as stems. @param {string} text @returns {Set<string>} */
const telling=text=>new Set(norm(text).split(' ').filter(word=>word.length>1&&!COMMON.has(word)).map(stem));
/** @description The kinds of question a text speaks to (CONCEPTS). @param {string} text @returns {Set<string>} */
const conceptsOf=text=>new Set(CONCEPTS.filter(([,pattern])=>pattern.test(norm(text))).map(([name])=>name));
/** @description Whether lines bear on a question: they share a telling word with it, or one of CONCEPTS; a years question of one kind of work only by its roles, his own years or his summary's years, never the total of every role or a skills list. @returns {boolean} */
function bearsOn(question,lines){
 // How many years of one kind of work: only the roles, his own years or his own summary of his years bear on it, never the
 // total of every role or a skills list; how many years in all: his roles and years.
 if(YEARS_Q.test(norm(question))&&yearsTerms(question).length)
  return lines.some(line=>['role','work','years'].includes(line.kind)||/^(Summary|Headline):/.test(line.text)&&/\b\d+\+?\s*years\b/i.test(line.text));
 if(YEARS_Q.test(norm(question))&&lines.length&&lines.every(line=>['role','work','years','total'].includes(line.kind)))return true;
 const want=telling(question),have=telling(lines.map(line=>line.text).join(' . '));
 if([...want].some(word=>have.has(word)))return true;
 const topics=conceptsOf(question),found=conceptsOf(lines.map(line=>line.text).join(' . '));
 return [...topics].some(name=>found.has(name));
}
const EMPLOYED=/\b(employed|employee|employees|worked|work for|work at|contractor|contractors|intern|interned|former employee)\b/;
const COMPLETED=/\b(graduate|graduated|alumni|alumnus|alumna|completed|attended|certified|certification|program|programme|bootcamp)\b/;
/** @description Whether a No may rest on what the record does not hold: employment (his roles are the whole list) or a school, program or certification. */
function absenceAllowed(question,value,lines){
 if(!/^no\b/.test(norm(value)))return false;
 const words=plainWords(question);
 if(EMPLOYED.test(words))return lines.every(line=>line.kind==='role');
 return COMPLETED.test(words)&&lines.every(line=>['education','certification'].includes(line.kind));
}
/** @description Where a quote is in his record: the line it names, else any line holding its words. @returns {object|null} The line. */
function lineOf(quote,lines){
 // A line id the model copied into its quote ("R12 Role 1: ...") is no part of the quote.
 const words=String(quote?.text??'').replace(/^[RSE]\d{1,3}[:.]?\s+/,'').normalize('NFKC').replace(/[‘’]/g,"'").replace(/[“”]/g,'"').replace(/\s+/g,' ').trim().toLowerCase();
 if(!words)return null;
 const holds=line=>line.text.normalize('NFKC').replace(/[‘’]/g,"'").replace(/[“”]/g,'"').replace(/\s+/g,' ').toLowerCase().includes(words);
 const named=lines.all.get(String(quote?.line||''));
 // Short words ("Yes") count only on the line they name; anywhere else a quote of four characters or more is looked for.
 return named&&holds(named)?named:words.length>=4?[...lines.all.values()].find(holds)||null:null;
}
/** An answer no one gave: a decline, a default or a filler (the owner, 2026-11-28: no "prefer not to say", no N/A, no defaults), or the request's own words. */
const NO_ANSWER=/^(none|nothing|n ?a|na|not applicable|unknown|not known|not (stated|specified|available|provided|recorded|given)|no answer|prefer not\b.*|i prefer not\b.*|decline\b.*|i decline\b.*|tbd|to be determined)$|\b(he types|a box he|types the answer|the record does not)\b/;
/** The longest value a reading types in a box: a value, not prose (an essay is Career's essay drafts', which check every claim). */
const MAX_BOX=150;
/**
 * @description The answer as the form takes it: one of the listed options (its own words), or, in a box, one short value that
 * fits it (one sentence, at most 150 characters); never a decline or a filler. @returns {string|null}
 */
function valueFor(question,answer){
 const value=one(answer,MAX_ANSWER+1),options=list(question?.options).filter(option=>one(option));
 if(!value||value.length>MAX_ANSWER||NO_ANSWER.test(norm(value)))return null;
 if(options.length){const found=options.filter(option=>norm(option)===norm(value));return found.length===1?found[0]:null;}
 // One sentence: a stop followed by a capital is a second one, unless the stop ends an initial ("U.S. Citizen").
 if(value.length>MAX_BOX||/(?<!\b[A-Z])[.!?]\s+[A-Z]/.test(value))return null;
 return shape.misfit(question.text,value)?null:value;
}
/** @description Whether two answers say the same: the same words, or the same yes or no. */
function sameAnswer(a,b){
 const x=norm(a),y=norm(b);if(x&&x===y)return true;
 const polarity=words=>/^(yes|y|true)\b/.test(words)?'yes':/^(no|n|none|false)\b/.test(words)?'no':'';
 return !!polarity(x)&&polarity(x)===polarity(y);
}
/**
 * @description Whether one of his own answers states this answer outright: a kept answer to the same question (Career's same
 * matching, career-answers-meaning.js: the same words, or the code's checks of a question in other words) with the same
 * value; a standing answer whose words share the question's own words, with the same value; or his own years with the one
 * skill the question asks about, the same figure. @returns {boolean}
 */
function statesIt(question,value,line,employer){
 const meaning=require('./career-answers-meaning');
 if(line.kind==='saved'||line.kind==='employer'){
  const theirs=meaning.normalised(line.question,employer),mine=meaning.normalised(question.text,employer);
  const given=meaning.confirmed({text:question.text,options:list(question.options)},{text:line.question,value:line.value},employer);
  return (theirs===mine||meaning.shared(mine,theirs)>=0.6)&&!!given&&sameAnswer(given,value);
 }
 if(line.kind==='standing')return [...telling(line.label)].some(word=>telling(question.text).has(word))&&sameAnswer(line.value,value);
 if(line.kind!=='years')return false;
 const found=/^Years of experience with (.+) \(his own figure\): (.+)$/.exec(line.text);
 return !!found&&!!oneSkill(question.text)&&plainTerms(found[1])===oneSkill(question.text)&&figureFor(question,norm(found[2]))===value;
}
/**
 * @description Hold one result of the engine to the code's checks for this question and this record. Null when the question
 * is on the never-list, the record changed since (its digest), the basis is not direct or inference, the answer is not one of
 * a list's options or does not fit the box, any quote is not words of his record, the evidence does not bear on the question
 * (and is not a No from employment or education his record does not hold), or an inference says nothing of how it was read.
 * A direct answer stands only when one of his own answers states it (statesIt), whichever basis the model said; any other is an inference.
 * @param {object} result The engine's result. @param {object} question {text, options, kind}. @param {object} lines linesOf's.
 * @param {string} employer @param {object} [person] For the record's refusals. @returns {{basis:string,value:string,evidence:object[],reasoning:string}|null}
 */
function checked(result,question,lines,employer,person){
 if(!result||never(question,person)||result.digest!==lines.digest||!['direct','inference'].includes(result.basis))return null;
 const value=valueFor(question,result.answer),quotes=list(result.quotes).slice(0,16);if(!value||!quotes.length)return null;
 const found=quotes.map(quote=>lineOf(quote,lines));if(found.some(line=>!line))return null;
 if(!bearsOn(question.text,found)&&!absenceAllowed(question.text,value,found))return null;
 const evidence=quotes.map((quote,at)=>({line:found[at].id,text:one(String(quote.text||'').replace(/^[RSE]\d{1,3}[:.]?\s+/,'')),from:found[at].text})),reasoning=one(result.reasoning,700);
 // Direct is the code's finding, not the model's word: one of his own answers states this answer (statesIt), whatever basis it said.
 if(found.some(line=>statesIt(question,value,line,employer)))return {basis:'direct',value,evidence,reasoning};
 return reasoning.length>=10?{basis:'inference',value,evidence,reasoning}:null;
}

// ── Years questions, read by code from his roles ───────────────────────────────────────────────────────────────────
/** A question asking how many years of some experience. */
const YEARS_Q=/\b(how many|number of|total) years\b|\byears of\b.*\bexperience\b/;
/** Where a years question names what the experience is with: "years of X experience", "experience ... with Y", "years with Z". */
const SUBJECTS=[/\byears of (?!experience\b)(.+?) experience\b/i,/\bexperience\b(?:\s+[\w-]+){0,6}?\s+(?:with|in|on|using|doing|building|managing|leading|supporting)\s+(.+)$/i,
 /\byears (?:with|in|using|working with|working on) (.+)$/i];
/** Words at the end of a subject that say nothing of what it is (dropped from a subject of three words or more). */
const TRAILING=/\s+(products?|teams?|environments?|experience|focused|roles?|settings?|organi[sz]ations?|companies|domains?)$/;
/** Words that say how much experience, not what it is with (the record's rules answer total years). */
const GENERAL=new Set(['professional','relevant','total','overall','industry','related','hands','prior','previous','full','paid','direct','practical','combined']);
/** @description Plain words with "CI/CD" and "CI CD" one word, as roles and questions write it. @param {string} text @returns {string} */
const plainTerms=text=>norm(text).replace(/\bci cd\b/g,'cicd');
/** @description The terms of one subject, any of which counts: split at commas, slashes, brackets, and, or. @param {string} part @returns {string[]} */
function termsOf(part){
 return [...new Set(part.split(/[,/()]|\band\s*\/\s*or\b|\bor\b|\band\b|\bincluding\b|\bsuch as\b|\be\.?g\.?/i).map(piece=>{
  let term=plainTerms(piece.replace(/-/g,' ')).replace(/^(specifically|working|work|with|in|on|the|a|an)\s+/,'').trim();
  while(term.split(' ').length>2&&TRAILING.test(term))term=term.replace(TRAILING,'');
  return term;
 }).filter(term=>term.length>=2&&term.split(' ').some(word=>!COMMON.has(word)&&!GENERAL.has(word))))].slice(0,8);
}
/**
 * @description What a years question asks about, as groups of terms: a role counts when it names a term of every group ("years of
 * Support Engineering experience ... working with B2B SaaS products" is two groups), any term of a group ("AWS, Azure, GCP").
 * @param {string} text @returns {string[][]} None for a question that does not ask how many years.
 */
function yearsTerms(text){
 const raw=one(text,500).replace(/\?+\s*$/,'');if(!YEARS_Q.test(norm(raw)))return [];
 const groups=SUBJECTS.map(pattern=>pattern.exec(raw)?.[1]).filter(Boolean).map(termsOf).filter(group=>group.length);
 return groups.filter((group,at)=>groups.findIndex(other=>other.join('|')===group.join('|'))===at).slice(0,3);
}
/** @description The one skill a years question asks about, when it asks about exactly one ("years of Python experience"), else ''. @param {string} text @returns {string} */
function oneSkill(text){const groups=yearsTerms(text);return groups.length===1&&groups[0].length===1?groups[0][0]:'';}
/** @description His own figure for the one skill a years question asks about (a years line of exactly that skill), or null. */
function ownYears(question,lines){
 const skill=oneSkill(question.text);if(!skill)return null;
 for(const line of lines.record.filter(entry=>entry.kind==='years')){
  const found=/^Years of experience with (.+) \(his own figure\): (.+)$/.exec(line.text);
  if(found&&plainTerms(found[1])===skill)return {line,value:norm(found[2])};
 }
 return null;
}
/** @description A figure as the form takes it: the list's range that holds it ("3+ years"), else the figure in a box. @returns {string|null} */
function figureFor(question,years){
 const options=list(question.options),at=options.length?rules.within(options,Number(years)):null;
 return valueFor(question,at===null?String(years):options[at]);
}
/** @description The roles whose title, work or skills name a term of every group, as [role, its line]. */
function rolesNaming(db,groups,lines){
 const roleLine=new Map(lines.record.filter(line=>line.kind==='role').map(line=>[Number(/^Role (\d+):/.exec(line.text)?.[1]),line]));
 return list(db.roles).filter(role=>role&&typeof role==='object').slice(0,MOST_ROLES).map((role,at)=>[role,roleLine.get(at+1)]).filter(([role,line])=>{
  const words=' '+plainTerms([role.title,...list(role.deliverables),...list(role.skills)].map(value=>one(value,2000)).join(' . '))+' ';
  return line&&groups.every(group=>group.some(term=>words.includes(' '+term+' ')));
 });
}
/** @description Months the roles cover together, overlapping months once. @returns {number} */
function monthsOf(roles,today){
 const spans=roles.map(role=>[monthOf(role.start,false),role.end?monthOf(role.end,true):monthOf(today,true)]).filter(([a,b])=>a!==null&&b!==null&&a<=b).sort((x,y)=>x[0]-y[0]);
 let total=0,last=-1;
 for(const [a,b] of spans){const from=Math.max(a,last+1);if(b>=from)total+=b-from+1;last=Math.max(last,b);}
 return total;
}
/**
 * @description A years question read by code, never by the model: his own figure for a skill the question names is direct; else
 * the roles whose title, work or skills name what it asks about, their months together (overlaps once) in whole years, is an
 * inference with the roles as its evidence and the arithmetic as its reasoning. Null for any other question, or when nothing
 * in the record names it. @param {object} question @param {object} lines linesOf's. @param {object} db @param {string} today @returns {object|null}
 */
function yearsReading(question,lines,db,today){
 const groups=yearsTerms(question?.text);if(!groups.length)return null;
 const own=ownYears(question,lines),stated=own?figureFor(question,own.value):null;
 if(stated)return {basis:'direct',value:stated,evidence:[{line:own.line.id,text:own.line.text,from:own.line.text}],reasoning:'His own figure for this skill.'};
 // A list of ranges ("3+ years", "1–3 years") takes the one that holds the figure (career-apply-record-rules within).
 const named=rolesNaming(db,groups,lines),months=monthsOf(named.map(([role])=>role),today),years=Math.floor(months/12),value=figureFor(question,years);
 if(!named.length||months<12||!value)return null;
 const reasoning=`Roles naming ${groups.map(group=>group.join(' or ')).join(', and ')}: ${named.map(([,line])=>line.text.replace(/^(Role \d+):.*?, (\S+ to \S+)(?: \((.+?)\))?.*$/,'$1 ($2)')).join(', ')}; together ${years} years ${months%12} months, overlapping months once: ${value}.`;
 return {basis:'inference',value,evidence:named.map(([,line])=>({line:line.id,text:line.text,from:line.text})),reasoning:reasoning.slice(0,700)};
}

// ── The person's results, and what the settle chain reads ───────────────────────────────────────────────────────────
/**
 * @description The analysis key of one question at one employer: its words and the employer. Not its options: a reading kept
 * for the question is checked again against the options it has wherever it is used (valueFor). @returns {string} a:<32 hex>
 */
const keyOf=(text,employer)=>'a:'+crypto.createHash('sha256').update(JSON.stringify([norm(text),employerKey(employer||'')])).digest('hex').slice(0,32);
/** @description The person's kept answers (Saved answers), or none when they cannot be read. @param {string} dir @returns {object[]} */
function keptAnswers(dir){try{return require('./career-apply-answers').read(dir).answers;}catch{return [];}}
/** @description The kept answers that may be lines for one employer: none of one job only, an employer's own only there. @returns {object[]} */
const keptFor=(all,employer)=>written.forJob({answers:all,written:{auto:false}},null,employer||'');
/** @description One JSON file of the person's store, or null when missing or unreadable; never a link or an oversized file. */
function readJson(dir,name){
 try{const file=path.join(dir,name),stat=fs.lstatSync(file);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>MAX_BYTES)return null;return JSON.parse(fs.readFileSync(file,'utf8'));}
 catch{return null;}
}
/** @description The engine's results by key (answer-analysis.json, which only the engine writes). @param {string} dir @returns {Map<string,object>} */
function results(dir){
 const data=readJson(dir,RESULTS),out=new Map(),kept=data?.version===1&&data.results&&typeof data.results==='object'&&!Array.isArray(data.results)?data.results:{};
 for(const [key,item] of Object.entries(kept))if(KEY.test(key)&&item&&typeof item==='object'&&DIGEST.test(item.digest||''))out.set(key,item);
 return out;
}
/** @description Why a direct answer came from where it did, in words, for Answered automatically. @param {object} reading @returns {string} */
function whyOf(reading){
 const line=reading.evidence[0];
 return `Career read this in your record: “${one(line.text,200)}” (${one(line.from,200)})`.slice(0,400);
}
/**
 * @description What the settle chain reads of the analysis for one person: direct() and inference() over the engine's kept
 * results, each checked again here (checked) against his record as it is now. Reads the results and the record once.
 * @param {string} dir The person's own store. @returns {{direct:Function,inference:Function,lines:Function}}
 */
function reader(dir){
 const kept=results(dir),db=recordOf(dir),all=keptAnswers(dir),memo=new Map();
 const lines=person=>{const employer=person?.job?.company||'',at=employerKey(employer);if(!memo.has(at))memo.set(at,linesOf(person,db,keptFor(all,employer)));return memo.get(at);};
 const read=(question,person,basis)=>{
  if(!question?.text||never(question,person))return null;
  const employer=person?.job?.company||'',asked={text:question.text,options:list(question.options),kind:question.kind},mine=lines(person);
  // A years question is read by code from his roles; the model reads the rest.
  const years=yearsReading(asked,mine,db,one(person?.today,10)||new Date().toISOString().slice(0,10));
  const result=years?null:kept.get(keyOf(question.text,employer)),found=years||(result?checked(result,asked,mine,employer,person):null);
  return found&&found.basis===basis?found:null;
 };
 return {
  direct:(question,person)=>{const found=read(question,person,'direct');return found?{value:found.value.slice(0,2000),rule:RULE,source:'record',why:whyOf(found)}:null;},
  inference:(question,person)=>read(question,person,'inference'),
  lines,
 };
}

// ── What a pass asks, and the engine's request ─────────────────────────────────────────────────────────────────────
/** @description When each question was last sent for reading ({key: {at, request, attempts}}), from the module's own file. @param {string} dir @returns {object} */
function asked(dir){
 const data=readJson(dir,ASKED);return data?.version===1&&data.asked&&typeof data.asked==='object'&&!Array.isArray(data.asked)?data.asked:{};
}
/**
 * @description The questions a pass may send for reading: each once (by its key), none on the never-list, none whose reading
 * for the record as it is now is kept already (a direct, an inference or a cannot), none asked in the last ten minutes or
 * three times already, at most six. @param {object[]} wanted [{question, person, job, posting?}] @param {string} dir @param {number} [now]
 * @returns {object[]} The same items, with key and lines.
 */
function unasked(wanted,dir,now=Date.now()){
 const before=asked(dir),kept=results(dir),seen=new Set(),out=[],db=recordOf(dir),all=keptAnswers(dir);
 for(const item of list(wanted)){
  if(out.length>=MOST_QUESTIONS)break;
  const employer=item?.person?.job?.company||'',key=keyOf(item?.question?.text,employer);
  if(!item?.question?.text||seen.has(key)||never(item.question,item.person))continue;seen.add(key);
  const lines=linesOf(item.person,db,keptFor(all,employer)),done=kept.get(key),ask=before[key],today=one(item.person?.today,10)||new Date().toISOString().slice(0,10);
  // A years question Career's code reads from his roles needs no model call.
  if(yearsReading({text:item.question.text,options:list(item.question.options)},lines,db,today))continue;
  if(done&&done.digest===lines.digest)continue;
  if(ask&&ask.digest===lines.digest&&((ask.attempts||0)>=MAX_ASKS||now-Date.parse(ask.at)<ASK_AGAIN_MS))continue;
  out.push({...item,key,lines,employer});
 }
 return out;
}
/** @description The words of a posting near the question, else its start: at most 1,500 characters. @returns {string} */
function postingFor(text,posting){
 const context=require('./career-answers-context'),found=context.passage(text,context.blocks(posting||''));
 const words=found?[found.heading,...list(found.lines)].filter(Boolean).join(' '):context.blocks(posting||'').filter(block=>!block.encoded).map(block=>block.text).join(' ');
 return one(words,MAX_POSTING);
}
/**
 * @description The engine's request for the questions unasked() chose (CH_ANSWER_ANALYSIS): the record and kept answers of the
 * first one (every question of a run is read against the same record, his answers to its own employer apart), each question
 * with its options, where it sits on the form, its employer and job, the posting's words and his answers to that employer.
 * Kept within 110 KB by leaving out his oldest kept answers first. @param {object[]} items unasked()'s, each with job {title,
 * about} and posting text. @param {string} id The request's id. @returns {object|null}
 */
function request(items,id){
 if(!items.length)return null;
 const first=items[0].lines,same=items.filter(item=>item.lines.digest===first.digest);
 const ask={request:id,digest:first.digest,record:first.record.map(({id,text})=>({id,text})),saved:first.saved.map(({id,text})=>({id,text})),
  questions:same.map(item=>({key:item.key,text:one(item.question.text,500),options:list(item.question.options).map(option=>one(option)).filter(Boolean).slice(0,100),
   employer:one(item.employer),title:one(item.job?.title),form:item.job?.about||{},posting:postingFor(item.question.text,item.posting),own:item.lines.own.map(({id,text})=>({id,text}))}))};
 while(Buffer.byteLength(JSON.stringify(ask))>MAX_REQUEST&&ask.saved.length)ask.saved.shift();
 return Buffer.byteLength(JSON.stringify(ask))>MAX_REQUEST?null:ask;
}
/** @description Keep that these questions were sent for reading (one more try each), at most 400. @param {string} dir @param {object[]} items unasked()'s. @param {string} id The request's id. */
function markAsked(dir,items,id,now=Date.now()){
 const before=asked(dir);
 for(const item of items)before[item.key]={at:new Date(now).toISOString(),request:id,digest:item.lines.digest,attempts:(before[item.key]?.digest===item.lines.digest?before[item.key].attempts||0:0)+1};
 const newest=Object.entries(before).filter(([key])=>KEY.test(key)).sort((a,b)=>String(a[1].at).localeCompare(String(b[1].at))).slice(-MOST_ASKED);
 const file=path.join(dir,ASKED),temp=file+'.'+crypto.randomUUID()+'.tmp';
 try{fs.writeFileSync(temp,JSON.stringify({version:1,asked:Object.fromEntries(newest)})+'\n',{mode:0o600,flag:'wx'});fs.renameSync(temp,file);}
 finally{try{fs.unlinkSync(temp);}catch(error){if(error.code!=='ENOENT')throw error;}}
}
module.exports={RESULTS,ASKED,RULE,NEVER,never,linesOf,recordOf,checked,keyOf,results,reader,unasked,request,markAsked,statesIt,bearsOn,valueFor,yearsTerms,yearsReading};
