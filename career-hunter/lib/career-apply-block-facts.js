'use strict';

const MONTHS=['January','February','March','April','May','June','July','August','September','October','November','December'];
const US=new Set('AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC'.split(' '));
const text=value=>typeof value==='string'?value.replace(/\s+/g,' ').trim().slice(0,200):'';
/** A U.S. state's name by its code: iCIMS's State/Province lists name a state in full (Georgia, never GA). */
const STATES={AL:'Alabama',AK:'Alaska',AZ:'Arizona',AR:'Arkansas',CA:'California',CO:'Colorado',CT:'Connecticut',DE:'Delaware',FL:'Florida',GA:'Georgia',
 HI:'Hawaii',ID:'Idaho',IL:'Illinois',IN:'Indiana',IA:'Iowa',KS:'Kansas',KY:'Kentucky',LA:'Louisiana',ME:'Maine',MD:'Maryland',MA:'Massachusetts',
 MI:'Michigan',MN:'Minnesota',MS:'Mississippi',MO:'Missouri',MT:'Montana',NE:'Nebraska',NV:'Nevada',NH:'New Hampshire',NJ:'New Jersey',NM:'New Mexico',
 NY:'New York',NC:'North Carolina',ND:'North Dakota',OH:'Ohio',OK:'Oklahoma',OR:'Oregon',PA:'Pennsylvania',RI:'Rhode Island',SC:'South Carolina',
 SD:'South Dakota',TN:'Tennessee',TX:'Texas',UT:'Utah',VT:'Vermont',VA:'Virginia',WA:'Washington',WV:'West Virginia',WI:'Wisconsin',WY:'Wyoming',
 DC:'District of Columbia'};
/** A degree's code by its record words (BS Computer Science, B.A. History, MBA): the key of iCIMS's equivalents for it,
 * which list the words a Degree Type list may use (Bachelors, Bachelor's Degree); any other degree as recorded. */
const CODES=[[/^mba\b/i,'MBA'],[/^(?:b\.?\s?s|b\.?\s?sc|bsc)\b\.?/i,'BS'],[/^b\.?\s?a\b\.?/i,'BA'],[/^(?:m\.?\s?s|m\.?\s?sc|msc)\b\.?/i,'MS'],
 [/^m\.?\s?a\b\.?/i,'MA'],[/^ph\.?\s?d\b\.?/i,'PhD']];
const levelOf=degree=>{const said=text(degree);return (CODES.find(([words])=>words.test(said))||[])[1]||said;};
/** The field a degree's code names by itself (Master of Business Administration). */
const CODE_FIELDS={MBA:'Business Administration'};
/** A school's field of study: its own, else the words its degree gives after the code ("BS Computer Science" gives
 * Computer Science, "B.A. in History" History), else the field the code itself names (MBA); else none. */
const fieldOf=item=>{
 const own=text(item?.field);if(own)return own;
 const said=text(item?.degree),code=CODES.find(([words])=>words.test(said));if(!code)return '';
 const rest=said.replace(code[0],'').replace(/^[\s,.:;-]*(?:(?:degree\s+)?(?:in|of)\s+)?/i,'').trim();
 return rest||CODE_FIELDS[code[1]]||'';
};
/** How many blocks of each kind take facts by their place: a form's rules may name at most 200 fields in all. */
const WORK_BLOCKS=10,SCHOOL_BLOCKS=3;

/**
 * @description A role's place as its record words it ("Springfield, IL / Remote"): the city and state before any slash,
 * and the United States for a U.S. state's code. Pure. @param {*} location @returns {{city:string,state:string,country:string}|null}
 */
function placeOf(location){
 const [city,state]=text(location).split('/')[0].split(',').map(part=>part.trim()).filter(Boolean);
 if(!city||!state)return null;
 const code=state.toUpperCase(),us=US.has(code);
 return {city,state:us?STATES[code]:state,country:us?'United States':''};
}

/** @description A recorded month ("2026-08") as its name and year, or null for a year alone. Pure. @param {*} date @returns {{month:string,year:string}|null} */
function monthOf(date){
 const found=/^(\d{4})-(\d{2})$/.exec(text(date));
 const index=found?Number(found[2])-1:-1;
 return index>=0&&index<12?{month:MONTHS[index],year:found[1]}:null;
}

/**
 * @description Facts for a form's one work-history block and one education block, from their own record: the person's current
 * role (the one with no end, else the first), the person's latest degree (the latest end year), the person's standing answers for whether
 * an employer may be contacted and for a day the record lacks, and the person's address's type when the person has an address. Nothing
 * is invented: a value the record does not hold is left out, and the day is given only when the person said the 1st.
 * @param {{roles:object[],education:object[],standing:object,hasAddress:boolean,year:number}} source @returns {Record<string,string>}
 */
function blockFacts({roles=[],education=[],standing={},hasAddress=false,year=new Date().getUTCFullYear()}={}){
 const out={},set=(key,value)=>{const said=text(value);if(said)out[key]=said;};
 const current=roles.find(role=>!role.end)||roles[0];
 if(current){
  set('work.title',current.title);
  const place=placeOf(current.location);
  if(place){set('work.city',place.city);set('work.state',place.state);set('work.country',place.country);}
  const start=monthOf(current.start);
  if(start){set('work.start.month',start.month);set('work.start.year',start.year);if(standing.missingDay==='First of the month')set('work.start.day','1');}
 }
 if(standing.mayContactEmployer==='Yes'||standing.mayContactEmployer==='No')set('work.may_contact',standing.mayContactEmployer);
 const latest=[...education].filter(item=>text(item?.school)).sort((a,b)=>Number(b.end||0)-Number(a.end||0))[0];
 if(latest){
  set('school.name',latest.school);set('school.degree',levelOf(latest.degree));set('school.field',fieldOf(latest));
  if(Number(latest.end)&&Number(latest.end)<=year)set('school.graduated','Yes');
 }
 roles.slice(0,WORK_BLOCKS).forEach((role,at)=>roleBlock(set,`work.${at+1}.`,role,standing));
 education.filter(item=>text(item?.school)).slice(0,SCHOOL_BLOCKS).forEach((item,at)=>schoolBlock(set,`school.${at+1}.`,item,year));
 if(hasAddress)set('address.type','Home');
 return out;
}

/**
 * @description A role's employer and place when the record writes the place after the employer's name ("Acme
 * Electric, Springfield, IL") and keeps no place of its own; else both as recorded. Pure.
 * @param {{employer?:string,location?:string}} role @returns {{employer:string,location:string}}
 */
function employerAndPlace(role){
 const employer=text(role.employer),location=text(role.location);
 const found=location?null:/^(.+?),\s*([^,]+),\s*([A-Za-z]{2})$/.exec(employer);
 return found&&US.has(found[3].toUpperCase())?{employer:found[1].trim(),location:`${found[2].trim()}, ${found[3]}`}:{employer,location};
}

/** One role's block facts under `key` (work.N.): employer, title, place, start and, when it ended, end. */
function roleBlock(set,key,role,standing){
 const own=employerAndPlace(role);
 set(`${key}employer`,own.employer);set(`${key}title`,role.title);
 const place=placeOf(own.location);
 if(place){set(`${key}city`,place.city);set(`${key}state`,place.state);set(`${key}country`,place.country);}
 const day=standing.missingDay==='First of the month';
 for(const [end,date] of [['start',role.start],['end',role.end]]){
  const when=monthOf(date);
  if(when){set(`${key}${end}.month`,when.month);set(`${key}${end}.year`,when.year);if(day)set(`${key}${end}.day`,'1');}
 }
 if(standing.mayContactEmployer==='Yes'||standing.mayContactEmployer==='No')set(`${key}may_contact`,standing.mayContactEmployer);
}

/** One school's block facts under `key` (school.N.): its name, degree, field, and whether the person graduated by `year`. */
function schoolBlock(set,key,item,year){
 set(`${key}name`,item.school);set(`${key}degree`,levelOf(item.degree));set(`${key}field`,fieldOf(item));
 if(Number(item.end)&&Number(item.end)<=year)set(`${key}graduated`,'Yes');
}

module.exports={blockFacts,placeOf,monthOf,levelOf,fieldOf,employerAndPlace,STATES,WORK_BLOCKS,SCHOOL_BLOCKS};
