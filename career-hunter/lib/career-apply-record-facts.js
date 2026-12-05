/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.81.0: extracted career-fact derivation helpers from career-apply-record-rules.js and added record-backed resolution for prior/current employment at any named employer (with role dates in why, preserving client-ambiguity and government-service guards) and years of experience overall or in a named field/skill (reading years_by_skill first, then merged non-overlapping role spans matching title/deliverables/skills, never inventing when absent).
 */
'use strict';

/** @description Lower-case words only (NFKC, accents folded), single spaces. @param {*} value @returns {string} */
const norm=value=>String(value??'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').normalize('NFKC').toLowerCase()
 .replace(/['’]/g,'').replace(/[^\p{L}\p{N}+$]+/gu,' ').trim();
const has=(words,phrase)=>(' '+words+' ').includes(' '+norm(phrase)+' ');
const SUFFIXES=['inc','incorporated','llc','l l c','ltd','limited','corp','corporation','co','company','plc','lp','llp','gmbh','group','holdings','the'];
const orgWords=name=>norm(name).split(' ').filter(word=>word&&!SUFFIXES.includes(word));
/** @description Whether two employer names match (legal suffixes aside, one holding the other's words). */
const sameOrg=(a,b)=>a.length>0&&b.length>0&&(a.every(word=>b.includes(word))||b.every(word=>a.includes(word)));
/** Words that are never an employer's name. */
const NOT_A_NAME=new Set(['us','you','your','our','we','this','that','these','any','a','an','company','organization','organisation','employer','firm','business','employee',
 'employees','contractor','contractors','intern','interns','temporary','temp','worker','consultant','capacity','role','position','job','team','staff','member','other','its','subsidiaries','affiliates','before','previously','currently','formerly','ever','past']);
const GENERIC=new Set(['systems','system','software','tools','tool','platforms','platform','technologies','technology','environment','environments','solutions','applications','application',
 'products','product','such','as','the','a','an','and','or','any','of','in','with','using','experience','years','year','working','work','hands','on','professional','relevant','your','you','do','have']);
const stem=word=>{const s=word.replace(/(ings|ing|ants|ant|ents|ent|ers|er|ed|s)$/,'');return s.length>=4?s:word;};

/** @description Employer names listed after the last preposition in an employment question. @param {string} raw @returns {string[][]} */
function namedOrgs(raw){
 const cleaned=String(raw||'').replace(/\([^)]*\)/g,' ').replace(/\?.*$/,'').replace(/\s+/g,' ').trim();
 const tail=/^.*\b(?:at|by|for|with|to|of)\s+([^?]{2,140})\s*$/i.exec(cleaned);
 if(!tail)return [];
 return tail[1].split(/,|\bor\b|\band\b|\//i)
  .map(part=>orgWords(part.replace(/\b(in any capacity|in the past|before|previously|currently|if yes|if so|please provide|provide dates|as an?|as|either|ever|e g|i e)\b.*$/i,''))
   .filter(word=>!NOT_A_NAME.has(word)))
  .filter(words=>words.length&&words.length<=4);
}
/** @description Readable date span for a role ("2019-03 to 2022-06" or "2019-03 to present"). @param {object} role @returns {string} */
function roleSpan(role){
 const start=String(role?.start||'').trim(),end=String(role?.end||'').trim();
 if(!start&&!end)return '';
 return `${start||'?'} to ${end||'present'}`;
}
/**
 * @description Check whether the person's roles include any employer named in the question (or the asking employer when
 * none is named). Preserves the client-ambiguity guard (returns null when mentioned only as a client/account in recordText/orgsText).
 * @param {object} p Person view. @param {string} [raw] Exact question text. @returns {{worked:boolean,role:object|null,span:string}|null}
 */
function employmentMatch(p,raw){
 const named=namedOrgs(raw),own=orgWords(p?.job?.company);
 const want=(named.length?named:[own]).filter(words=>words.length);
 const roles=(p?.roles||[]).filter(role=>orgWords(role?.org).length);
 if(!want.length||!roles.length)return null;
 const matched=roles.find(role=>want.some(words=>sameOrg(words,orgWords(role.org))));
 if(matched)return {worked:true,role:matched,span:roleSpan(matched)};
 const record=' '+norm([p.recordText,p.orgsText].filter(Boolean).join(' . '))+' ';
 if(want.some(words=>record.includes(' '+words.join(' ')+' ')))return null;
 return {worked:false,role:null,span:''};
}
/** @description Boolean wrapper around employmentMatch() for backward compatibility. @param {object} p @param {string} [raw] @returns {boolean|null} */
function workedHere(p,raw){const found=employmentMatch(p,raw);return found?found.worked:null;}
/** @description Past or present employment at any named employer (or asking employer), never government service. */
function employmentAnswer(q,options,p,yesNo){
 const found=employmentMatch(p,p.question);if(!found)return null;
 if(found.worked){
  const why=found.span?`From your work history: employed at ${found.role.org} (${found.span})`:`From your work history: employed at ${found.role.org}`;
  if(!options.length&&/\b(when|dates?|from|until|if yes)\b/.test(q))return {answer:found.span?`Yes (${found.span})`:'Yes',rule:'fact-worked-here',why};
  const res=yesNo(options,true,'fact-worked-here');return res?{...res,why}:null;
 }
 const res=yesNo(options,false,'fact-worked-here');return res?{...res,why:'Not in your work history'}:null;
}

/** @description Parse YYYY or YYYY-MM into UTC ms, or null. @param {*} value @returns {number|null} */
function parseDateMs(value){
 const m=/^(\d{4})(?:-(\d{1,2}))?/.exec(String(value??'').trim());
 return m?Date.UTC(+m[1],(m[2]?+m[2]:1)-1,1):null;
}
/** @description Earliest/latest year labels and merged non-overlapping whole years covered by roles. @returns {{years:number,earliest:string,latest:string}|null} */
function spansSummary(roles,today){
 const now=Date.parse(today||new Date().toISOString());
 const dated=(roles||[]).map(role=>({role,from:parseDateMs(role?.start),to:role?.end?parseDateMs(role.end):now}))
  .filter(item=>item.from!==null&&item.to!==null&&item.from<=item.to).sort((a,b)=>a.from-b.from);
 if(!dated.length)return null;
 let total=0,from=dated[0].from,to=dated[0].to;
 const open=dated.some(item=>!item.role?.end);
 for(const item of dated.slice(1)){if(item.from<=to)to=Math.max(to,item.to);else{total+=to-from;from=item.from;to=item.to;}}
 const years=Math.floor((total+to-from)/(365.25*24*3600e3));
 const earliest=String(dated[0].role.start).slice(0,4);
 const latest=open?'present':String(dated.reduce((a,b)=>b.to>a.to?b:a).role.end).slice(0,4);
 return {years,earliest,latest};
}
/** @description Whole years all roles' dates cover, overlaps counted once; null with no dated role. @returns {number|null} */
function careerYears(p){return spansSummary(p?.roles,p?.today)?.years??null;}

/** Words that mean total/general experience rather than a specific field. */
const OVERALL_WORDS=new Set(['relevant','total','overall','professional','work','industry','full','fulltime','paid','prior','previous','hands','on','related','direct','practical','combined','in','of','your','do','you','have','worked','working']);
const YEARS_ASK=/\b(how many|number of|total) years\b|^years of\b|\byears of (?:[\p{L}\p{N}+#./-]+\s+){0,6}experience\b/u;
const YES_NO_START=/^(do|does|did|are|is|was|were|have|has|had|will|would|can|could)\b/;
const FIELD_PATTERNS=[
 /\byears of (?!experience\b)([^?,.;]+?)\s+experience\b/i,
 /\bexperience\b(?:\s+do you have)?(?:\s+(?:specifically|directly))?\s+(?:in|with|using|working in|working with|working on|building|managing|leading)\s+([^?,.;]+)/i,
 /\byears\s+(?:have you worked|working|worked|do you have)\s+(?:in|with|on|using)\s+([^?,.;]+)/i,
 /\byears\s+(?:in|with|using)\s+([^?,.;]+)/i,
];
const FIELD_TAIL=/\b(do you have|have you worked|in total|overall|to date|so far|currently|at [a-z0-9 &.-]+|for this role.*)\s*$/i;
/** @description Extract whether a question asks for years of experience, and which field (empty when overall). @returns {{asked:boolean,field:string,overall:boolean}} */
function extractYearsField(raw){
 const stripped=String(raw||'').replace(/^(?:at|for|with)\s+[^,]{2,50},\s*/i,'').replace(/\?+\s*$/,'').trim(),q=norm(stripped);
 if(!YEARS_ASK.test(q)||(YES_NO_START.test(q)&&/\b\d+\b/.test(q)))return {asked:false,field:'',overall:false};
 if(/\b(age|old|older|18|21)\b/.test(q))return {asked:false,field:'',overall:false};
 for(const pat of FIELD_PATTERNS){
  const m=pat.exec(stripped);if(!m)continue;
  const cleaned=m[1].replace(FIELD_TAIL,'').replace(/\s+/g,' ').trim(),words=norm(cleaned).split(' ').filter(Boolean);
  if(words.length&&words.some(word=>!OVERALL_WORDS.has(word)))return {asked:true,field:cleaned,overall:false};
 }
 if(/\b(experience|worked|working|career)\b/.test(q))return {asked:true,field:'',overall:true};
 return {asked:false,field:'',overall:false};
}
/** @description Format a years figure for either a text/number box or a range dropdown. */
function formatYears(options,years,rule,why,within){
 if(!options.length)return {answer:String(years),rule,why};
 const at=within(options,years);return at===null?null:{option:at,rule,why};
}
const FIELD_STOP=new Set(['the','a','an','of','in','with','on','for','to','and','or','as','such','experience','years','year','role','roles','work','working','professional','relevant','hands','products','teams','environments']);
/** @description Whether a role's title, deliverables or skills match a named field/skill phrase without inventing. @returns {boolean} */
function roleMatchesField(role,field){
 const hayText=[role?.title,...(Array.isArray(role?.deliverables)?role.deliverables:[]),...(Array.isArray(role?.skills)?role.skills:[])].filter(Boolean).join(' . ');
 const hayNorm=' '+norm(hayText)+' ',hayStems=new Set(norm(hayText).split(' ').filter(Boolean).map(stem));
 const clauses=field.split(/\band\b/i).map(c=>c.trim()).filter(Boolean);
 if(!clauses.length)return false;
 return clauses.every(clause=>clause.split(/,|\/|\bor\b|\(|\)/i).map(p=>norm(p)).filter(Boolean).some(part=>{
  if(hayNorm.includes(' '+part+' '))return true;
  const sig=part.split(' ').filter(w=>w.length>1&&!FIELD_STOP.has(w)).map(stem);
  return sig.length>0&&sig.every(w=>hayStems.has(w));
 }));
}
/** @description Match a single named skill against p.yearsBySkill (exact normalized match; never guesses across combined fields). */
function matchYearsBySkill(p,field){
 const list=Array.isArray(p?.yearsBySkill)?p.yearsBySkill:[];if(!list.length)return null;
 if(/\band\b|,/.test(field))return null;
 const want=norm(field);if(!want)return null;
 return list.find(item=>item&&norm(item.skill)===want&&Number.isFinite(Number(item.years)))||null;
}
/**
 * @description Answer a years-of-experience question (overall or in a named field/skill) from years_by_skill and p.roles.
 * Returns null (never invents) when the named field does not appear in years_by_skill or any role.
 */
function yearsAnswer(q,options,p,{within,meaning}){
 if(options.length&&meaning(options,'yes')!==null&&meaning(options,'no')!==null)return null;
 const {asked,field,overall}=extractYearsField(p.question||q);if(!asked)return null;
 if(overall){
  const span=spansSummary(p.roles,p.today);
  const years=span?span.years:Number.isFinite(Number(p.careerYears))?Number(p.careerYears):null;
  if(years===null)return null;
  const why=span?`Computed from your work history: ${years} years total (${span.earliest}–${span.latest})`:`From your record: ${years} years total`;
  return formatYears(options,years,'fact-years',why,within);
 }
 const bySkill=matchYearsBySkill(p,field);
 if(bySkill){
  const years=Number(bySkill.years),why=`From your record (years_by_skill): ${years} years in ${bySkill.skill}`;
  return formatYears(options,years,'fact-years-skill',why,within);
 }
 const matched=(p.roles||[]).filter(role=>roleMatchesField(role,field));
 const span=spansSummary(matched,p.today);if(!span)return null;
 const why=`Computed from your work history: ${span.years} years across ${field.toLowerCase()} roles (${span.earliest}–${span.latest})`;
 return formatYears(options,span.years,'fact-years-field',why,within);
}
/** @description Whether every working word of an area appears in the record's roles and skills. @returns {boolean} */
function recordNames(p,area){
 const words=norm(area).split(' ').filter(word=>word.length>1&&!GENERIC.has(word)).map(stem);if(!words.length||words.length>12)return false;
 const record=new Set(norm(p.recordText).split(' ').map(stem));
 return words.every(word=>record.has(word));
}

module.exports={norm,has,orgWords,sameOrg,namedOrgs,roleSpan,employmentMatch,workedHere,employmentAnswer,
 spansSummary,careerYears,extractYearsField,roleMatchesField,yearsAnswer,recordNames,stem,GENERIC,SUFFIXES,NOT_A_NAME};
