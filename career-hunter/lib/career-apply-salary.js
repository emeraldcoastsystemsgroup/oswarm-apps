/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.9 (the owner, 2026-11-28, asked what figure Career should give: "usually when it asks it has a range listed. so what ever best practices are. research this"; the research is oshal-handover/lanes/career-salary-answers-research-2026-11-28.md): a pay question answered the way best practice says, from the pay range the employer lists and from nothing else. listed() reads a posting's ranges once, from its own words (a description's HTML read as plain lines, each range with the words that introduce it, its unit, its currency, base pay or on-target earnings, a contract rate) or, when its words hold none, from the job row's fields where the employer's listing filled them (never Career's estimates, and never a summary of several zones); answer() picks the range that is the person's (the one naming their city, else their state as a whole, else all other U.S. locations, else a national range; zones named only by number, other places only, or two different ranges for them mean no range is theirs) and answers as the field needs: a list the option that holds the figure, a box that takes only numbers the figure, any other box the range from the figure to the top, a yes-or-no about the range Yes. The figure is three quarters of the way up the range, never above its top; for a national range the posting says depends on location it is the middle, since a smaller Florida metro sits in a lower zone. With no range for the person, a box takes "Open to discussing based on the full compensation package", a list its negotiable choice when it has one, and a number is the person's. Current or past pay, the least or most pay the person would take, a contract rate the posting does not list, and a figure in another unit than the posting's or total pay where it lists only base pay (in a number or a list) are the person's; so is every other pay question of a job they gave their own pay answer for. Each answer says which range it came from (why), for Answers to review. Pure.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.14 (the application-quality plan of 2026-11-30, item 5: on 15 of the owner's Samsara runs "[Compensation] Do you accept the listed salary range for this position?" was answered with the posted range while its Greenhouse list showed no options, and the list refused it): a leading bracketed tag ("[Compensation] ") is no part of what a question asks, so a yes-or-no about the listed range is read as one (asked fits) and takes Yes when the person's range is listed, with or without the list's options. Nothing else here changed.
 */
'use strict';

/** @description Plain words: lower case, accents folded, marks to spaces. @param {*} value @returns {string} */
const words=value=>String(value??'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/['’]/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const has=(text,phrase)=>!!phrase&&(' '+text+' ').includes(' '+phrase+' ');
/** What a box with no range for the person takes (Penn Career Services, reposting WayUp, 2026-11-03). */
const NO_RANGE_WORDS='Open to discussing based on the full compensation package';
const MAX_TEXT=200000,MAX_LABEL=200;

// ---- a posting's words as plain lines --------------------------------------------------------------------------
const NAMED={amp:'&',nbsp:' ',lt:'<',gt:'>',quot:'"',apos:"'",ndash:'–',mdash:'—',minus:'-',rsquo:'’',lsquo:'‘',rdquo:'”',ldquo:'“',bull:'•',middot:'·'};
const BLOCK=/<\s*\/?\s*(br|p|div|li|ul|ol|h[1-6]|tr|td|th|table|hr|section|article|blockquote)\b[^>]*>/gi;
/** @description One HTML entity's character; an unknown one, or a number past Unicode, stays as written. */
function entity(all,code){
 if(code[0]!=='#')return NAMED[code.toLowerCase()]??all;
 const point=code[1].toLowerCase()==='x'?parseInt(code.slice(2),16):Number(code.slice(1));
 return Number.isInteger(point)&&point>0&&point<=0x10ffff?String.fromCodePoint(point):all;
}
/**
 * @description A posting's words as plain lines: its tags gone (a block's edge a new line), its entities read, and a range
 * laid out over three lines ("$199,000 / — / $210,000 USD", as Greenhouse boards print one) joined into one.
 * @param {*} value The posting's description. @returns {string}
 */
function plainText(value){
 const text=String(value??'').slice(0,MAX_TEXT).replace(BLOCK,'\n').replace(/<[^>]*>/g,' ').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,entity);
 return text.replace(/\r/g,'').replace(/[ \t\u00a0\u2009\u202f]+/g,' ').replace(/ *\n[ \n]*/g,'\n')
  .replace(/(\d[kK]?)\s*\n\s*([-–—]|to)\s*\n\s*(?=\$|\d)/g,'$1 $2 ').replace(/(\d[kK]?)\s*\n\s*([-–—])\s*/g,'$1 $2 ').replace(/([-–—])\s*\n\s*(?=\$)/g,'$1 ');
}

// ---- the ranges a posting's words list -------------------------------------------------------------------------
const NUM='(\\d{1,3}(?:,\\d{3})+(?:\\.\\d{1,2})?|\\d+(?:\\.\\d{1,2})?)';
const UNITS='hours?|hrs?|hourly|years?|yrs?|yearly|annum|annually|annual|months?|mos?|monthly';
/** "$150,000 - $200,000", "$150K–$200K", "$31/hr to $37/hr", "between $90,000 and $110,000", one followed by a comma; a malformed amount ("$204,00") is none. */
const RANGE_SOURCE='\\$\\s?'+NUM+'(\\s?k(?![a-z]))?\\s*(?:usd\\s*)?(?:(?:/|per|an?)\\s*(?:'+UNITS+')\\b\\.?\\s*)?(-|–|—|to|through|and)\\s*(?:usd\\s*)?\\$?\\s?'
 +NUM+'(\\s?k(?![a-z]))?(?!\\d|,\\d|\\.\\d)';
const RANGE=new RegExp(RANGE_SOURCE,'gi'),ANY_RANGE=new RegExp(RANGE_SOURCE,'i');
const AFTER=new RegExp('^\\s*(?:(usd|cad|aud|eur|gbp|nzd|sgd|inr|mxn|chf)\\b)?\\s*\\.?\\s*(?:(?:/|per|an?|each)\\s*)?('+UNITS+')?\\b','i');
const PERIOD={hour:/^(hours?|hrs?|hourly)$/i,month:/^(months?|mos?|monthly)$/i,year:/^(years?|yrs?|yearly|annum|annually|annual)$/i};
const PAY_WORDS=/\b(salary|salaries|pay|compensation|wages?|rate|earnings|ote|base)\b/i;
const NOT_PAY=/\b(stipends?|bonus(es)?|equity|allowances?|reimburs\w*|relocation|sign[- ]?on|signing|401\(?k|benefits?|budget|learning|wellness|home office|referral|tuition|per diem|grants?|funding|raised|revenue|valuation|series [a-f])\b/i;
const OTE=/\b(ote|on[- ]target|target earnings|total target (cash|compensation)|commission)\b/i;
const CONTRACT=/\b(c2c|corp[- ]to[- ]corp|1099|contract(or)? rate|contract (role|position|basis)|w-?2 contract)\b/i;
/** The plausible amounts for a unit: a pay range outside them is no pay range ("$10 - $20 million", "$1 - $5"). */
const PLAUSIBLE={year:[15000,3000000],hour:[7,1500],month:[1000,250000]};
/** @description An amount's value: commas gone, thousands for "k". @returns {number} */
const amount=(number,k)=>Number(String(number).replace(/,/g,''))*(k?1000:1);
/** Where the words that introduce a range start: after a sentence's end or an inline bullet (a semicolon divides places, not sentences). */
const SEGMENT=/(?<![A-Z.])[.!?]\s+(?=[A-Z])|\s[•·▪●]\s?/;
/**
 * @description The words before a range that introduce it: its own line's last sentence or bullet before it, else (a range on
 * its own line, "WA\n$191,000 — $201,500 USD") the line above. Nothing before `from` (the end of the range before it and its own
 * words) is read. @param {string} text @param {number} at Where the range starts. @param {number} from @returns {string}
 */
function labelBefore(text,at,from){
 const lines=text.slice(Math.max(from,at-600),at).split('\n'),own=(lines.pop()||'').split(SEGMENT).pop().replace(/^[\s*•·▪●\-–—]+/,'');
 if(/[a-z]{2}/i.test(own))return own.trim().slice(-MAX_LABEL);
 const above=lines.reverse().find(line=>line.trim());
 return above&&!/\$\s?\d/.test(above)?above.split(SEGMENT).pop().replace(/^[\s*•·▪●\-–—]+/,'').trim().slice(-MAX_LABEL):'';
}
/** Words that may follow a range before what it is for: its unit, its currency, a comma or an opening bracket. */
const LEAD=/^\s*(?:,\s*)?(?:(?:usd|annually|annual|yearly|per year|a year|per annum|\/\s*(?:yr|year|annum))\b\.?\s*)*(?:[(\-–—]\s*)?/i;
const PREP=/^(in|for|within|across|at|based in|located in|outside)\b/i;
/**
 * @description Where a range is for when its words follow it ("$179,000 to $220,000 in Denver & most major metro locations, and
 * $210,000 to $260,000 for San Francisco"): the phrase after it to the end of its sentence, a semicolon, the next amount or the
 * next "and". @returns {{label:string,length:number}} The phrase, and how far it reaches past the range.
 */
function placeAfter(text,end){
 const rest=text.slice(end,end+200).split('\n')[0],lead=LEAD.exec(rest)[0];
 let phrase=rest.slice(lead.length);
 if(!PREP.test(phrase))return {label:'',length:0};
 const stop=phrase.search(/;|\$|(?<![A-Z])\.(?:\s|$)|,\s*(?:and|or|but|while|plus)\b|\s(?:and|or)\s+\$/i);
 phrase=stop>=0?phrase.slice(0,stop):phrase;
 return {label:phrase.trim().slice(0,MAX_LABEL),length:lead.length+phrase.length};
}
/** @description The unit a range is paid in: the words after it, else its label's, else (no unit said) a year when it is plainly annual. */
function periodOf(unit,label,max){
 const said=Object.keys(PERIOD).find(key=>unit&&PERIOD[key].test(unit));if(said)return said;
 if(/\b(hourly|per hour|an hour)\b/i.test(label))return 'hour';
 if(/\b(monthly|per month)\b/i.test(label))return 'month';
 if(/\b(annual|annually|yearly|per year|salary|salaries)\b/i.test(label)||max>=20000)return 'year';
 return null;
}
/**
 * @description One match of RANGE as a range, or null when it is no pay range: "and" without "between", a shared "k" only
 * one end carries ("$150-200K"), a foreign currency marker, no pay word near it, a stipend or bonus, or amounts no pay has.
 * A range that follows a pay range closely (a list of zones under one heading) is a pay range too.
 * @param {string} text @param {object} match @param {number} from Where its words may start (the end of the range before it).
 * @param {boolean} listed Whether a pay range ends just before it. @returns {object|null} {min, max, currency, period, label, kind, contract, reach}
 */
function rangeAt(text,match,from,listed){
 const [all,low,lowK,sep,high,highK]=match,at=match.index,end=at+all.length;
 if(/^and$/i.test(sep)&&!/\bbetween\s*$/i.test(text.slice(Math.max(0,at-12),at)))return null;
 if(!!lowK!==!!highK&&(!lowK&&amount(low)<1000||!highK&&amount(high)<1000))return null;
 const before=text.slice(Math.max(0,at-3),at),after=AFTER.exec(text.slice(end,end+40))||[],own=placeAfter(text,end);
 const currency=/US$/.test(before)||!/[A-Z]$/.test(before)?(after[1]||'usd').toUpperCase():'OTHER';
 const label=[labelBefore(text,at,from),own.label].filter(Boolean).join(' '),near=label+' '+text.slice(end,end+60),min=amount(low,lowK),max=amount(high,highK);
 if(!listed&&!PAY_WORDS.test(label+' '+text.slice(Math.max(0,at-400),at))||NOT_PAY.test(near)&&!PAY_WORDS.test(label))return null;
 const period=periodOf(after[2],label,max),bounds=PLAUSIBLE[period];
 if(!bounds||!(min>=bounds[0]&&min<=max&&max<=bounds[1]))return null;
 return {min,max,currency,period,label,kind:OTE.test(label)?'ote':'base',contract:CONTRACT.test(near),reach:end+own.length};
}
/** @description Every pay range in some words, each once; each one's words start after the one before it. @param {string} text Plain lines. @returns {object[]} */
function rangesIn(text){
 const out=[],plain=String(text||'');let from=0,lastPay=-Infinity;
 for(const match of plain.matchAll(RANGE)){
  const found=rangeAt(plain,match,from,match.index-lastPay<400);from=found?found.reach:match.index+match[0].length;
  if(!found)continue;
  lastPay=found.reach;delete found.reach;
  if(!out.some(one=>one.min===found.min&&one.max===found.max&&one.period===found.period&&words(one.label)===words(found.label)))out.push(found);
 }
 return out;
}
/** @description The unit a row's field names: hour, month or year; none for a unit Career does not answer in. */
const fieldPeriod=(value,raw,max)=>!value?periodOf('',raw,max):Object.keys(PERIOD).find(key=>PERIOD[key].test(String(value)))||null;
/**
 * @description The range the job row's fields hold when the employer's listing filled them (salary_source listed): never
 * Career's estimates (ai_estimated, heuristic), an open end, or a summary that spans several zones ("• Multiple Ranges").
 * @param {object} row The job row (salaryMin, salaryMax, salaryCurrency, salaryPeriod, salaryRaw, salarySource). @returns {object|null}
 */
function fromFields(row){
 const min=Number(row.salaryMin),max=Number(row.salaryMax),raw=String(row.salaryRaw||'');
 if(row.salarySource!=='listed'||!(min>0&&max>=min)||/multiple ranges/i.test(raw))return null;
 const currency=String(row.salaryCurrency||(/^\s*\$/.test(raw)?'USD':'')).toUpperCase(),period=fieldPeriod(row.salaryPeriod,raw,max),bounds=PLAUSIBLE[period];
 if(!currency||!bounds||min<bounds[0]||max>bounds[1])return null;
 return {min,max,currency,period,label:'',kind:OTE.test(raw)?'ote':'base',contract:CONTRACT.test(raw)};
}
/** Words that say a posting's pay depends on where the person works. */
const VARIES=/\b(vary|varies|varied|differ|differs|depend|depends|dependent|determined|based)\b[^.]{0,60}?\b(location|locations|geograph\w*|regions?|zones?|markets?|where (you|they|the candidate|the employee) (live|lives|reside|resides|work|works))\b|\blocation[- ]based\b|\bgeographic(al)? (pay|compensation|zones?|tiers?|differentials?|markets?)\b|\bcost of (labor|living)\b|\bcompensation (regions|zones|tiers)\b|\bpay zones?\b/i;
/**
 * @description The pay a posting lists, read once for the person view: its words' ranges, else its row's listed range, and
 * whether it says pay depends on location. @param {object} row The job row with its description. @returns {{ranges:object[],varies:boolean}|null}
 */
function listed(row){
 if(!row||typeof row!=='object')return null;
 const text=plainText(row.description),ranges=rangesIn(text),field=ranges.length?null:fromFields(row);
 return {ranges:field?[field]:ranges,varies:VARIES.test(text)};
}

// ---- which range is the person's -------------------------------------------------------------------------------
const STATES={AL:'alabama',AK:'alaska',AZ:'arizona',AR:'arkansas',CA:'california',CO:'colorado',CT:'connecticut',DE:'delaware',DC:'district of columbia',FL:'florida',
 GA:'georgia',HI:'hawaii',ID:'idaho',IL:'illinois',IN:'indiana',IA:'iowa',KS:'kansas',KY:'kentucky',LA:'louisiana',ME:'maine',MD:'maryland',MA:'massachusetts',MI:'michigan',
 MN:'minnesota',MS:'mississippi',MO:'missouri',MT:'montana',NE:'nebraska',NV:'nevada',NH:'new hampshire',NJ:'new jersey',NM:'new mexico',NY:'new york',NC:'north carolina',
 ND:'north dakota',OH:'ohio',OK:'oklahoma',OR:'oregon',PA:'pennsylvania',RI:'rhode island',SC:'south carolina',SD:'south dakota',TN:'tennessee',TX:'texas',UT:'utah',
 VT:'vermont',VA:'virginia',WA:'washington',WV:'west virginia',WI:'wisconsin',WY:'wyoming',PR:'puerto rico'};
const CODES=Object.keys(STATES).join('|'),NAMES=new Set(Object.values(STATES));
const TITLED=Object.values(STATES).map(name=>name.replace(/\b[a-z]/g,c=>c.toUpperCase()).replace(/ Of /g,' of ')).join('|');
/** "Lake Mary, FL", "Orlando, Florida", "Sunnyvale CA;": a city in a state ("Georgia, Florida" is two states, "Job ID 2026" none). */
const CITY_STATE=new RegExp('\\b([A-Z][a-z][\\w.\'’-]*(?:\\s+[A-Z][a-z][\\w.\'’-]*){0,3})(?:,\\s*(?:'+CODES+'|'+TITLED+')(?![A-Za-z])|\\s+(?:'+CODES+')(?=\\s*(?:[;,)\\].|/]|$)))','g');
/** @description Some words with each city in a state left out ("Lake Mary, FL" goes; a state's own name stays). */
const withoutCities=raw=>raw.replace(CITY_STATE,(all,city)=>NAMES.has(words(city))?all:' ');
const CODE='(?:'+CODES+')';
/** A list of state codes ("CA, WA, NY", "AL / AK"), and one said as a state ("(CA Only)", "- FL", "WA" alone, "in TX"); never "Job ID 2026". */
const CODE_LIST=new RegExp('(?<![A-Za-z])'+CODE+'(?:\\s*(?:,|/|&|\\band\\b|\\bor\\b)\\s*'+CODE+')+(?![A-Za-z])','g'),ONE_CODE=new RegExp(CODE,'g');
const CODE_ALONE=new RegExp('(?:^|[(\\-–—|:/]\\s*|\\bin\\s+)('+CODE+')(?=\\s*(?:only|residents?|based|candidates|applicants|hires|employees)\\b|\\s*[)\\]:;|/,.]|\\s*$)','g');
/** @description The state codes some words name as states (words that begin with a capital lowered first, so "Only" reads as only). @returns {Set<string>} */
function codesIn(raw){
 const text=raw.replace(/\b[A-Z][a-z]+\b/g,word=>word.toLowerCase()),found=new Set();
 for(const list of text.matchAll(CODE_LIST))for(const code of list[0].match(ONE_CODE))found.add(code);
 for(const one of text.matchAll(CODE_ALONE))found.add(one[1]);
 return found;
}
/** Words that make a state's name one region of it ("South Florida", "Central Florida"). */
const REGION=/\b(north|south|east|west|central|northern|southern|eastern|western|northwest|northeast|southwest|southeast|coastal|greater|upstate|downstate)\s+$/;
/** All other U.S. locations, said outright: it holds every place the other ranges do not name. */
const REST=/\b(all|any) other\b|\bother (u s |us |united states )?(work )?(locations?|states?|areas?|cities|markets?|regions?|metros?|geograph\w*|zones?|parts)\b|\brest of (the )?(u s|us|usa|united states|country|nation)\b|\bnot listed\b|\boutside (of )?(the )?(above|these|those|listed)\b|\belsewhere\b|\beverywhere else\b/;
const NATIONAL=/\b(national|nationwide|nationally)\b|\bregardless of (location|where)\b|\banywhere in the (u s|us|usa|united states)\b|\ball (u s |us )?locations\b/;
const FOREIGN=/\b(canada|canadian|mexico|uk|united kingdom|ireland|europe|european|emea|apac|india|germany|france|netherlands|spain|poland|brazil|japan|singapore|australia|israel|latam|latin america|international|global|worldwide)\b/;
const METROS=/\b(bay area|silicon valley|san francisco|sf|new york|nyc|seattle|los angeles|boston|chicago|austin|denver|san jose|san diego|sacramento|portland|atlanta|miami|dallas|houston|philadelphia|phoenix|menlo park|palo alto|mountain view|sunnyvale|tri state|washington d ?c|dmv|metro|metropolitan)\b/;
/** A zone named by number or letter only ("Zone 2", "Tier B"): a place the posting does not name. A level or grade is no place. */
const ZONE=/\b(zones?|tiers?|geo ?zones?|regions?|territory|territories|market [a-z0-9])\b/;
const WEAK=/\b(remote|united states|u s|usa|us|domestic)\b/;
/** A capitalized place after "in", "within", "based in" ("In Lehi, the range is"); the U.S. or a word of the job is none. */
const PLACE_AFTER=/\b(?:in|within|based in|located in|for candidates in)\s+(?:the\s+)?([A-Z][a-z]{2,})/;
const NOT_PLACE=new Set(['this','the','our','your','zone','tier','band','level','grade','remote','all','other','base','salary','addition','accordance','line','order','general',
 'united','america','american','north','south','engineering','sales','product','design','marketing','support','operations','finance','office','hub','usd','dollars']);
/** @description Whether some words name the person's state as a whole (a list of states, "Florida"), never only a city in it. */
function namesState(raw,place){
 const rest=withoutCities(raw),code=String(place.stateAbbrev||'').toUpperCase(),name=words(place.state||STATES[code]||'');
 if(code&&codesIn(rest).has(code))return true;
 const plain=' '+words(rest)+' ',at=name?plain.indexOf(' '+name+' '):-1;
 return at>=0&&!REGION.test(plain.slice(0,at+1));
}
/** @description Whether some words name another place: a city in a state, a state, a metro, or a capitalized place after "in". */
function namesPlace(raw,text){
 const rest=withoutCities(raw);
 if(rest!==raw||codesIn(rest).size||METROS.test(text)||[...NAMES].some(name=>has(text,name)))return true;
 const after=PLACE_AFTER.exec(raw);return !!after&&!NOT_PLACE.has(after[1].toLowerCase());
}
/**
 * @description Whom a range's words cover, for one place: city (it names the person's city), state (their state as a
 * whole), rest (all other U.S. locations), national (the whole U.S.), other (other places only, or another country), zone
 * (a zone named only by number), none (no place at all). @param {string} label @param {object} place {city, state, stateAbbrev}
 * @returns {string}
 */
function covers(label,place){
 const raw=String(label||''),text=words(raw);
 if(!text)return 'none';
 if(place.city&&has(text,words(place.city)))return 'city';
 if(namesState(raw,place))return 'state';
 if(REST.test(text))return 'rest';
 if(NATIONAL.test(text))return 'national';
 if(FOREIGN.test(text)||namesPlace(raw,text))return 'other';
 if(ZONE.test(text))return 'zone';
 return WEAK.test(text)?'national':'none';
}
/** @description The person's place for a job: theirs for a remote job (pay follows where they work), else the job's own. */
function placeOf(p){
 const own={city:p.city||'',state:p.state||'',stateAbbrev:p.stateAbbrev||''},job=p.job?.place,code=String(job?.stateAbbrev||'').toUpperCase();
 return p.job?.workplaceType==='remote'||!STATES[code]?own:{city:job.city||'',state:STATES[code],stateAbbrev:code};
}
/** @description Distinct ranges (the same amounts and unit once). @param {object[]} list @returns {object[]} */
const distinct=list=>list.filter((one,i)=>list.findIndex(other=>other.min===one.min&&other.max===one.max&&other.period===one.period)===i);
/**
 * @description The range that is the person's: the one naming their city, else their state, else all other U.S.
 * locations, else the whole U.S., else the one range with no place (beside ranges for other places, only one its words call
 * pay); none when two different ranges tie, or zones named only by number leave theirs unsaid. @param {object[]} ranges @param {object} place @returns {object|null} With how it covers them (cover).
 */
function theirs(ranges,place){
 const scored=ranges.map(range=>({...range,cover:covers(range.label,place)}));
 for(const level of ['city','state','rest','national']){
  const found=distinct(scored.filter(one=>one.cover===level));
  if(found.length)return found.length===1?found[0]:null;
 }
 if(scored.some(one=>one.cover==='zone'))return null;
 // Beside ranges for other places, a range with no place is the general one only when its words say it is pay ("Sales Territory:" is no such range).
 const others=scored.some(one=>one.cover==='other'),plain=distinct(scored.filter(one=>one.cover==='none'&&(!others||PAY_WORDS.test(one.label))));
 return plain.length===1?plain[0]:null;
}

// ---- what the question asks ------------------------------------------------------------------------------------
const HISTORY=/\b(current|currently|present|previous|prior|past|last|most recent|existing)\s+(\w+\s+){0,2}?(salary|salaries|compensation|pay|wages?|earnings|base|rate|package|ctc)\b|\b(salary|pay|compensation|wage|earnings) history\b|\bhow much (do|did) you (make|earn)\b/;
const EARNED=/\b(salary|salaries|compensation|pay|wages?|earnings|earned|earn|made)\b.{0,40}\b(last|previous|past|prior|current) (year|role|job|position|employer|company)\b|\b(last|previous|past|prior|current) (year|role|job|position|employer|company)s?\b.{0,40}\b(salary|salaries|compensation|pay|wages?|earnings|earned)\b/;
/** Pay history a question says not to give ("please do not include your current salary"): no question about it. */
const NEGATED=/\b(do not|dont|not|never|without|excluding|exclude|nor)\b(\s+\w+){0,6}?\s+((current|previous|prior|past|present|most recent)\s+(\w+\s+){0,2}?(salary|salaries|compensation|pay|wages?|earnings)|(salary|pay|compensation|wage|earnings) history)\b/g;
const MINIMUM=/\b(minimum|min|lowest|least|bottom|floor)\b/,MAXIMUM=/\b(maximum|max|highest)\b/;
const NUMBER_ONLY=/\b(numbers?|numerals?|digits?) only\b|\bonly (numbers|numerals|digits)\b|\bnumeric(al)?\b|\bwhole (numbers?|dollars?)\b|\bno (commas?|symbols?|letters|text|decimals?|dollar signs?)\b|\bwithout (commas?|symbols?|dollar signs?|the dollar sign|letters)\b|\binteger\b|\benter (a|the|your) (number|amount|figure)\b/;
const NUMBER_EXAMPLE=/\b(?:e\.?\s?g\.?|ex\.?|for example|example)[:,]?\s*\$?\d{4,}(?![\d,])/i;
const TOTAL=/\btotal (compensation|comp|cash|target compensation|target cash|rewards|package|pay)\b|\bote\b|\bon target (earnings|compensation)\b|\ball in\b/;
const NOT_TOTAL=/\b(not|excluding|exclude|without)\b.{0,30}\btotal\b/;
const FITS=/\b(align|aligns|aligned|in line|within|comfortable|acceptable|accept|work for you|works for you|meets?|fits?|agree|agreeable|okay|ok|match|matches|consistent|good with|fine with|amenable)\b/;
/** A question about pay past the range ("above this range", "less than 150000"), never where the range is printed ("listed above"). */
const BEYOND=/\b(less than|lower than|more than|higher than|exceeds?|exceeding|outside (of )?(the|this|our|that) range)\b|\b(above|below|over|under|beyond) (the|this|our|that|its) (range|amount|figure|maximum|minimum|top|bottom|max|min)\b|\b(above|below|over|under) \d/;
const ASKS_YES_NO=/^(do|does|did|are|is|was|were|have|has|will|would|can|could|should)\b/;
const UNIT_ASKED=[['hour',/\b(hourly|per hour|an hour|hour rate|per hr|rate per hour)\b/],['month',/\b(monthly|per month|a month)\b/],['year',/\b(annual|annually|annualized|yearly|per year|a year|per annum)\b/]];
/** @description Whether a question takes a yes or a no: its options say both, or its words ask one. */
const yesNoAsked=(q,options)=>options.length?options.some(option=>/^yes\b/i.test(option.trim()))&&options.some(option=>/^no\b/i.test(option.trim())):ASKS_YES_NO.test(q);
/**
 * @description What a pay question asks, from its words: the person's own pay history, a bound only they set (the least or
 * most they would take), a number only, total pay, a unit, a contract rate, U.S. dollars named, all of their pay, and
 * whether it asks if a range works for them (fits). @param {string} raw The question's words. @param {string[]} options @returns {object}
 */
function asked(raw,options){
 const q=words(raw),asks=q.replace(NEGATED,' ');
 // A leading tag ("[Compensation] Do you accept ...") is the form's heading for the question, never its first word.
 const bare=words(String(raw??'').replace(/^\s*\[[^\]]{1,40}\]\s*/,''));
 return {history:HISTORY.test(asks)||EARNED.test(asks),bound:MINIMUM.test(q)!==MAXIMUM.test(q),number:NUMBER_ONLY.test(q)||NUMBER_EXAMPLE.test(raw),
  total:TOTAL.test(q)&&!NOT_TOTAL.test(q),contract:CONTRACT.test(raw),usd:/\b(usd|us dollars|currency)\b/.test(q),compensation:/\b(compensation|comp|pay|package)\b/.test(q),
  unit:(UNIT_ASKED.find(([,pattern])=>pattern.test(q))||[])[0]||null,fits:yesNoAsked(bare,options)&&FITS.test(q)&&(has(q,'range')||ANY_RANGE.test(raw))&&!BEYOND.test(q)};
}

// ---- the answer ----------------------------------------------------------------------------------------------
const SAY={year:'a year',hour:'an hour',month:'a month'};
/** @description A figure as a form takes it: "$188,000", "$56", "$37.25". @param {number} value @returns {string} */
const money=value=>'$'+value.toLocaleString('en-US',Number.isInteger(value)?{}:{minimumFractionDigits:2,maximumFractionDigits:2});
const STEP={year:1000,month:100,hour:1};
/**
 * @description A point of a range, rounded as people say pay (to $1,000 a year, $100 a month, $1 an hour) and kept inside it.
 * @param {{min:number,max:number,period:string}} range @param {number} share How far up, 0 to 1 (1 is its top, as listed). @returns {number}
 */
function pointIn(range,share){
 if(share>=1)return range.max;
 const step=STEP[range.period]||1,value=Math.round((range.min+(range.max-range.min)*share)/step)*step;
 return Math.min(range.max,Math.max(range.min,value));
}
/**
 * @description The figure and the top of what Career asks within the person's range: three quarters of the way up to its
 * top, or, for a national range the posting says depends on location, its middle to three quarters (never above the top).
 * @returns {{figure:number,top:number,national:boolean}}
 */
function points(range,varies){
 const national=varies&&(range.cover==='national'||range.cover==='none');
 const figure=pointIn(range,national?0.5:0.75),top=Math.max(figure,pointIn(range,national?0.75:1));
 return {figure,top,national};
}
/** @description The range as words: "$150,000 - $200,000 a year". */
const spanWords=range=>(range.min===range.max?money(range.min):money(range.min)+' - '+money(range.max))+' '+SAY[range.period];
/** @description Where a range is for, as the page says it: ' for "<its words>"' when it names the person's place, else nothing. */
const forWhere=range=>['city','state','rest','national'].includes(range.cover)&&range.label?' for "'+range.label.replace(/[:\s(]+$/,'').slice(-80)+'"':'';
/** @description Why Career gave this figure, for Answers to review. */
function whyFigure(company,range,at,own){
 const from=`From the range ${company} lists${own?' on its form':''}${forWhere(range)}: ${spanWords(range)}.`;
 return at.national?from+' It says pay depends on location, so Career asks at its middle, never above its top.'
  :from+' Best practice is to ask in its upper part and never above its top, so Career asks three quarters of the way up.';
}
/** @description The words a box takes: the figure to the top, its unit unless it is a year the question did not ask otherwise, base salary when the question asks about all pay. */
function boxWords(at,range,ask){
 const figures=at.figure===at.top?money(at.figure):money(at.figure)+' - '+money(at.top);
 const unit=range.period!=='year'||ask.unit&&ask.unit!==range.period?' '+SAY[range.period]:'',usd=ask.usd?' USD':'';
 if(ask.total&&range.kind!=='ote')return figures+usd+unit+' base salary; open to discussing the rest of the package';
 return figures+usd+unit+(ask.compensation&&range.kind!=='ote'?' base salary':'');
}
const never=rule=>({rule,none:true});
/**
 * @description The answer from the person's range, as the field needs: a list the option that holds the figure, a box that
 * takes only numbers the figure, any other box the figure to the top. A figure in another unit than the question's, or
 * total pay where it lists only base pay, never goes in a number or a list; a contract rate it does not list, nowhere.
 * @returns {object} {option|answer, rule, why} or a refusal.
 */
function fromRange(range,options,ask,p,{varies,own,within}){
 if(ask.contract&&!range.contract)return never('never-pay-contract');
 const at=points(range,varies),why=whyFigure(p.job?.company||'The employer',range,at,own),rule='pay-posted-range';
 const exact=(!ask.unit||ask.unit===range.period)&&(!ask.total||range.kind==='ote');
 if(options.length){const option=exact?within(options,at.figure):null;return option===null?never('never-pay-figure'):{option,rule,why};}
 if(ask.number)return exact?{answer:String(at.figure),rule,why}:never('never-pay-figure');
 return {answer:boxWords(at,range,ask),rule,why};
}
const NEGOTIABLE=/^(negotiable|open|open to (discussion|discuss|discussing|negotiation)|flexible|prefer to discuss|to be discussed|tbd|lets discuss|discuss( later)?|willing to discuss)\b/;
/** @description With no range for the person: a box takes the words best practice gives, a list its negotiable choice; a number is theirs. */
function noRange(options,ask,company,anyListed){
 const why=`${company} lists ${anyListed?'no pay range that applies to you':'no pay range'}, so Career answers in words, as best practice says, and gives no figure.`;
 if(options.length){const at=options.findIndex(option=>NEGOTIABLE.test(words(option)));return at>=0?{option:at,rule:'pay-no-range-words',why}:never('never-pay-figure');}
 return ask.number?never('never-pay-figure'):{answer:NO_RANGE_WORDS,rule:'pay-no-range-words',why};
}
/** @description Yes to "Does this range align with your expectations?" when there is a range: Career's answers stay inside it. */
function fits(range,options,p){
 if(!range)return never('never-pay-figure');
 const why=`${p.job?.company||'The employer'} lists ${spanWords(range)}, and Career's answers stay inside it, so it says Yes.`;
 if(!options.length)return {answer:'Yes',rule:'pay-posted-range-fits',why};
 const at=options.findIndex(option=>/^yes\b/i.test(option.trim()));
 return at>=0?{option:at,rule:'pay-posted-range-fits',why}:never('never-pay-figure');
}
/** @description The ranges a question is answered from: the form's own words first, else the posting's; U.S. dollars, base pay unless it asks total pay. */
function candidates(raw,ask,pay){
 const usd=list=>list.filter(range=>range.currency==='USD'),own=usd(rangesIn(plainText(raw))),pool=own.length?own:usd(pay.ranges);
 const ote=pool.filter(range=>range.kind==='ote');
 return {own:own.length>0,list:ask.total&&ote.length?ote:pool.filter(range=>range.kind==='base')};
}
/**
 * @description The answer best practice gives a pay question for one job, from the range its employer lists (see the
 * change log). A job whose posting was never read (no job.pay in the view) is the person's to answer, as is any pay question
 * of a job they gave their own pay answer for (the view's ownPay): theirs answers its own question first, as Saved answers always do.
 * @param {string} raw The question's words. @param {string[]} options The form's options. @param {object} p The person
 * view (career-apply-record-person.js), job.pay from listed(). @param {Function} within career-apply-record-rules within():
 * the option whose span holds an amount. @returns {object} An answer {option|answer, rule, why} or a refusal {rule, none}.
 */
function answer(raw,options,p,within){
 const text=String(raw||''),ask=asked(text,options);
 if(ask.history)return never('never-pay-history');
 if(ask.bound)return never('never-pay-bound');
 if(!p.job?.pay)return never('never-pay-figure');
 if(p.ownPay===true)return never('pay-own-figure');
 const found=candidates(text,ask,p.job.pay),range=theirs(found.list,placeOf(p));
 if(ask.fits)return fits(range,options,p);
 if(!range)return noRange(options,ask,p.job.company||'The employer',p.job.pay.ranges.length>0);
 return fromRange(range,options,ask,p,{varies:!found.own&&p.job.pay.varies,own:found.own,within});
}
module.exports={answer,listed,plainText,rangesIn,covers,theirs,asked,pointIn,NO_RANGE_WORDS};
