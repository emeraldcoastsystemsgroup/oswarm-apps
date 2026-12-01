/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.13 (Coinbase's Greenhouse form, 2026-11-29 and 30: its Employment block's Company name, Title, Start date month and End date month each waited on a card for the owner, and its End date year took his graduation year from the education rule, though Coinbase's Education block asks no dates): the boxes of one block of a section that repeats one block per entry (Greenhouse's Employment and Education), answered from the person's own record by the block's place, which the kernel's card now says (its entry: the section's words, the block's place, how many blocks the page shows and the labels of the block's boxes). An Employment block takes the role in the same place, most recent first as the résumé orders roles (a current role first, then the latest end, then the latest start, the record's order on a tie), or oldest first when the section's words say so: the company and title exactly as recorded; the start and end month and year only where the record holds them, so a year alone leaves its month to the person and no month is ever worked out; Current role ticked for a role with no end and left for one that ended; a current role's end date the person's; the location only where the role records one. A block past the record's roles, and any box the record does not fill, is the person's. An Education block's first block takes the record's highest degree (career-apply-record-rules settleEducation, the only place an end date's shared words are education's); a later one is the person's. A block that is neither is no business of this file. Pure; names no person.
 */
'use strict';
const rules=require('./career-apply-record-rules');
const {norm}=rules;
const MAX_WORDS=300,MAX_PLACE=50,MAX_LABELS=12;
const ENTRY_KEYS=['section','at','of','labels'];
const MONTHS=['January','February','March','April','May','June','July','August','September','October','November','December'];
/** @description One line of words, control characters and runs of spaces folded. @param {*} value @returns {string} */
const line=value=>typeof value==='string'?value.replace(/[\u0000-\u001f\u007f]+/g,' ').replace(/\s+/g,' ').trim():'';

/**
 * @description The kernel's entry of a card in its closed shape, or null: the section's words (a string of at most 300
 * characters), the block's place and how many blocks the page shows (whole numbers, 1 to 50, the place within them) and the
 * labels of the block's boxes (at most 12, each at most 300 characters). Anything else, or out of those bounds, is no entry.
 * @param {*} value The card's entry. @returns {{section:string,at:number,of:number,labels:string[]}|null}
 */
function entryOf(value){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!ENTRY_KEYS.includes(key)))return null;
 const {at,of}=value,labels=value.labels===undefined?[]:value.labels;
 if(typeof value.section!=='string'||value.section.length>MAX_WORDS||!Number.isSafeInteger(at)||!Number.isSafeInteger(of)||at<1||of<at||of>MAX_PLACE)return null;
 if(!Array.isArray(labels)||labels.length>MAX_LABELS||!labels.every(label=>typeof label==='string'&&label.length<=MAX_WORDS))return null;
 return {section:line(value.section),at,of,labels:labels.map(line).filter(Boolean)};
}

// ---- which box of an Employment block -------------------------------------------------------------------------------
/** The boxes of an Employment block by their folded words, as forms label them. */
const BOXES=[
 ['employer',/^((current|previous|most recent|former) )?(company|employer|organi[sz]ation|business|firm)( name)?$|^name of (the )?(company|employer|organi[sz]ation)$|^(company|employer) or organi[sz]ation$/],
 ['title',/^((job|position|role|your) )?title$|^(position|role|job role|position held|job position|designation|title or position|position or title)$/],
 ['startMonth',/^(start|from|starting|begin|beginning)( date)? month$|^month (started|from)$/],
 ['startYear',/^(start|from|starting|begin|beginning)( date)? year$|^year (started|from)$/],
 ['endMonth',/^(end|to|ending|until|finish)( date)? month$|^month (ended|to|left)$/],
 ['endYear',/^(end|to|ending|until|finish)( date)? year$|^year (ended|to|left)$/],
 ['current',/^(current (role|position|job|employer|company)|i currently work here|currently work here|i currently work in this role|i am currently working (here|in this role)|currently working here|currently employed( here)?|i still work here|still employed( here)?|this is my current (role|job|position))$/],
 ['location',/^((job|work|company|office) )?location$|^city$|^(city|location) of (employment|the job|work)$/],
];
/** @description Which box of an Employment block these words label, or null. @param {string} text @returns {string|null} */
function boxOf(text){const words=norm(text);return BOXES.find(([,pattern])=>pattern.test(words))?.[0]||null;}

// ---- which section ---------------------------------------------------------------------------------------------------
const EMPLOYMENT=/\b(employment|employments|work history|work experience|working experience|professional experience|experience|experiences|job history|career history|positions held|previous roles|past roles)\b/;
const EDUCATION=/\b(education|educational|schools?|schooling|academic|academics|degrees?|universit(y|ies)|colleges?)\b/;
const SCHOOL_BOX=/^(school|school name|university|college|institution|name of (school|institution)|degree|degree type|discipline|major|field of study)$/;
/**
 * @description Whether an entry is a block of an Employment or an Education section: the section's words when they name
 * one of the two, else its boxes (a company and a title are Employment's, a school or a degree Education's); null for neither.
 * @param {{section:string,labels:string[]}} entry @returns {'employment'|'education'|null}
 */
function sectionOf(entry){
 const words=norm(entry.section),work=EMPLOYMENT.test(words),school=EDUCATION.test(words);
 if(work!==school)return work?'employment':'education';
 const boxes=new Set(entry.labels.map(boxOf));
 if(boxes.has('employer')&&boxes.has('title'))return 'employment';
 return entry.labels.some(label=>SCHOOL_BOX.test(norm(label)))?'education':null;
}
/** A section's words that list its blocks oldest first ("starting with your earliest", "oldest first", "in chronological order"), never "reverse chronological". */
const OLDEST_FIRST=/\b(oldest|earliest) (job |position |role |employer |one )?first\b|\bstart(ing)? (with|from) (your |the )?(oldest|earliest|first)\b|(?<!reverse )\bchronological order\b/;

// ---- the record's roles, most recent first ---------------------------------------------------------------------------
/** @description A year and, when given, a month, within bounds; null otherwise. */
const dated=(year,month)=>year>=1900&&year<=2100&&(month===null||month>=1&&month<=12)?{year,month}:null;
/** @description The month a recorded word names (its name or its first three letters), or 0. @param {string} word @returns {number} */
const monthNamed=word=>MONTHS.findIndex(name=>name.toLowerCase()===word.toLowerCase()||name.slice(0,3).toLowerCase()===word.toLowerCase())+1;
/**
 * @description A recorded date's year and its month only where the record names one: 2019-04, 2019-04-15, 04/2019, Apr 2019,
 * April 2019 (month and year), 2019 (a year alone, month null); null for anything else. Nothing is worked out.
 * @param {*} value A role's start or end as recorded. @returns {{year:number,month:number|null}|null}
 */
function dateOf(value){
 const text=String(value??'').trim();let found;
 if((found=/^(\d{4})(?:-(\d{1,2})(?:-\d{1,2})?)?$/.exec(text)))return dated(Number(found[1]),found[2]?Number(found[2]):null);
 if((found=/^(\d{1,2})\/(\d{4})$/.exec(text)))return dated(Number(found[2]),Number(found[1]));
 if((found=/^([A-Za-z]{3,9})\.?,? (\d{4})$/.exec(text))){const month=monthNamed(found[1]);return month?dated(Number(found[2]),month):null;}
 return null;
}
/** The words an end takes for a role held now, as the résumé reads them (role_plan.py _CURRENT_WORDS). */
const NOW=/^(present|current|currently|now|today|ongoing)\b/i;
/** @description Whether a role is held now: no end recorded, or one that says it is. @param {object} role @returns {boolean} */
const heldNow=role=>{const end=String(role?.end??'').trim();return !end||NOW.test(end);};
/** @description A role's order key, as the résumé ranks it (role_plan.py _rank): held now first, then its end, then its start. */
function rank(role){
 const now=heldNow(role),end=dateOf(role.end),start=dateOf(role.start);
 return [now?1:0,now?9999:end?end.year:0,now?12:end?end.month??12:0,start?start.year:0,start?start.month??1:0];
}
const later=(a,b)=>{for(let i=0;i<a.length;i+=1)if(a[i]!==b[i])return b[i]-a[i];return 0;};
/**
 * @description The record's roles with a title or a company, most recent first as the résumé orders them, the record's order
 * on a tie; oldest first when asked. @param {object[]} roles The person view's roles. @param {boolean} [oldestFirst]
 * @returns {object[]}
 */
function ordered(roles,oldestFirst=false){
 const kept=(Array.isArray(roles)?roles:[]).filter(role=>role&&(line(role.title)||line(role.org))).map((role,place)=>({role,place,key:rank(role)}));
 kept.sort((a,b)=>later(a.key,b.key)||a.place-b.place);
 const out=kept.map(item=>item.role);return oldestFirst?out.reverse():out;
}

// ---- the answer a box takes ------------------------------------------------------------------------------------------
/** @description The words for a box, or the option of a list that says them (career-apply-record-rules pick); null when none does. */
function words(options,rule,...wanted){
 const shown=wanted.filter(word=>typeof word==='string'&&word.trim());if(!shown.length)return null;
 if(!options.length)return {value:shown[0].trim(),rule,source:'record'};
 const at=rules.pick(options,...shown);return at===null?null:{value:options[at],rule,source:'record'};
}
/** @description A month as a list words it (its name, its first three letters, its number, its number with a zero), or its name in a box. */
const monthWords=(options,rule,month)=>words(options,rule,MONTHS[month-1],MONTHS[month-1].slice(0,3),String(month),String(month).padStart(2,'0'));
/** The answer that leaves a box to the person: no rule after this one answers it. */
const theirs=rule=>({none:true,rule});
/** @description Yes or No for a check box (its words) or a list (the option that means it). */
function yesNo(options,yes,rule){
 if(!options.length)return {value:yes?'Yes':'No',rule,source:'record'};
 const at=options.findIndex(option=>rules.polarity(option)===(yes?'yes':'no'));
 return at<0?null:{value:options[at],rule,source:'record'};
}
/** @description A date box of a role: its month or year where the record holds it; a held role's end is the person's. */
function dateBox(box,role,options){
 const end=box.startsWith('end');if(end&&heldNow(role))return theirs('history-held-now');
 const date=dateOf(end?role.end:role.start),rule='history-'+(end?'end':'start')+'-'+(box.endsWith('Month')?'month':'year');
 if(!date)return null;
 if(box.endsWith('Year'))return words(options,rule,String(date.year));
 return date.month?monthWords(options,rule,date.month):null;
}
/** @description One box of an Employment block from the role in its place, or null when the record does not fill it. */
function roleBox(box,role,options){
 if(box==='employer')return words(options,'history-employer',line(role.org));
 if(box==='title')return words(options,'history-title',line(role.title));
 if(box==='current')return yesNo(options,heldNow(role),'history-current');
 if(box==='location')return words(options,'history-location',line(role.location));
 return dateBox(box,role,options);
}
/** @description A box of an Employment block: the role in the block's place answers it, or it is the person's. */
function employment(question,options,entry,person){
 const role=ordered(person?.roles,OLDEST_FIRST.test(norm(entry.section)))[entry.at-1];
 if(!role)return theirs('history-no-role');
 const box=boxOf(question);if(!box)return theirs('history-not-a-role-box');
 return roleBox(box,role,options)||theirs('history-not-recorded');
}
/** @description A box of an Education block: the first block takes the record's highest degree; a later one is the person's. */
function education(question,options,entry,person){
 if(entry.at!==1)return theirs('history-later-school');
 const found=rules.settleEducation(question,options,person);
 if(!rules.answered(found))return theirs('history-not-recorded');
 const value=Number.isInteger(found.option)?options[found.option]:found.answer;
 return typeof value==='string'&&value.trim()?{value:value.trim(),rule:found.rule,source:'record'}:theirs('history-not-recorded');
}
/**
 * @description The answer the person's record gives one box of one block of a repeated section, by the block's place:
 * {value, rule, source:'record'} (an option's exact words, or the words for a box), {none:true, rule} for a box of an
 * Employment or Education block the record does not fill (the person's, and no other rule answers it), or null for a block
 * that is neither (the box is answered as any other question).
 * @param {{question:string,options?:string[],entry:object}} card The card's words, options and entry (entryOf).
 * @param {object} person The person view (career-apply-record-person.js). @returns {object|null}
 */
function settle({question,options,entry},person){
 const shown=(Array.isArray(options)?options:[]).filter(option=>typeof option==='string'&&option.trim());
 const kind=entry?sectionOf(entry):null;
 if(kind==='employment')return employment(question,shown,entry,person);
 if(kind==='education')return education(question,shown,entry,person);
 return null;
}
module.exports={settle,entryOf,sectionOf,boxOf,ordered,dateOf,heldNow};
