/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.0, Apply for me (the owner, 2026-11-28: "use the oswarm app for jobs, no workarounds"): which country a job's title and place name, for any person. The outside apply-all driver left out a role whose title or location named a place outside the United States (its `abroad`: London, Toronto, EMEA, Bengaluru ...) unless the words also named the United States; this does the same for the person's own country. A job is in the person's country when its words name that country or, for a person in the United States, a state or a "City, ST" the offline US places data holds ("Dublin, OH", "Paris, TX", "Melbourne, FL" are not abroad); it is abroad when they name another country, a city of one, or a region the person's country is not in (EMEA, APAC, LATAM, ANZ, Europe), and for a person outside the United States a US state or US place. A city that shares its name with a large US city (Cambridge, Birmingham, Rome, Athens, Vienna) is not listed, so a job is never left out on that word alone. Pure: no store is read.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Career 1.82.7 (the owner's Apply for me run, 2026-12-11 07:22Z: it approved "Solution Architect (m/f/d) SAP Public Cloud" at Syntax, located "Weinheim / Remote", a German posting; Weinheim is no city the country list names, so the words named no place abroad and Career filled the form in): a title or place that carries the gender marker German-language law has employers add to a posting ("(m/f/d)", "(m/w/d)", "(w/m/d)", "(f/m/d)", "(m/w/x)" and their orders) places the job in Germany, Austria or Switzerland, unless the words also name the person's own country, a region holding it, or a US place, and never for a person who lives in one of those three.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Career 1.82.8 (the owner's Apply for me run, 2026-12-11 10:41Z: it approved Atos's "Presales DevOps Architect", located "Remote Home, GB", a UK job; SAP SuccessFactors job sites give a place as "City, ST, US, 32548" or "City, GB", and GB is no name the list holds): a part of the location that is exactly another country's two-letter code, in capitals ("GB", "IE", "FR"), places the job in that country. Codes that are also a US state's or territory's abbreviation (CA, IN, DE, IL, ID, AR, CO and the rest) are never read as a country.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | Career 1.82.16: Syntax's "Košice, Košice - okolie, SK / Remote" (Slovakia) was approved on 2026-12-11; Slovakia and the other European countries the list lacked (Hungary, Slovenia, Croatia, Serbia, Bulgaria, Greece, the Baltics, Luxembourg, Iceland) are now known by name, city and code (HU, SI, HR, RS, BG, GR, LT, LV, EE, LU, IS); SK is never read as a code, being Saskatchewan's too, and codes that are a US state's abbreviation stay out.
 */
'use strict';
const {norm}=require('./career-apply-record-rules');
const {resolveCareerLocation}=require('../routes/career-geo');

/** The countries a job's words name: key, the name a sentence uses, the country's own names, and its cities and regions. */
const COUNTRIES=[
 ['united states','the United States','United States|United States of America|USA|U S A|U S',''],
 ['canada','Canada','Canada|Canadian','Toronto|Vancouver|Montreal|Ottawa|Calgary|Edmonton|Winnipeg|Quebec|Ontario|British Columbia|Alberta|Manitoba|Saskatchewan|Nova Scotia|Mississauga|Markham|Burnaby'],
 ['united kingdom','the United Kingdom','United Kingdom|UK|U K|Great Britain|Britain|England|Scotland|Wales|Northern Ireland|British','London|Edinburgh|Glasgow|Belfast|Leeds|Cardiff|Sheffield|Liverpool|Newcastle upon Tyne'],
 ['ireland','Ireland','Ireland|Republic of Ireland','Dublin|Cork|Galway|Limerick'],
 ['australia','Australia','Australia|Australian','Sydney|Melbourne|Brisbane|Perth|Adelaide|Canberra'],
 ['new zealand','New Zealand','New Zealand|NZ','Auckland|Wellington|Christchurch'],
 ['india','India','India','Bangalore|Bengaluru|Hyderabad|Pune|Mumbai|Chennai|Delhi|New Delhi|Gurgaon|Gurugram|Noida|Kolkata|Ahmedabad|Kochi'],
 ['germany','Germany','Germany|Deutschland','Berlin|Munich|Munchen|Hamburg|Frankfurt|Cologne|Koln|Stuttgart|Dusseldorf'],
 ['france','France','France','Paris|Lyon|Marseille|Toulouse|Nantes'],
 ['netherlands','the Netherlands','Netherlands|The Netherlands','Amsterdam|Rotterdam|The Hague|Utrecht|Eindhoven'],
 ['spain','Spain','Spain|Espana','Madrid|Barcelona|Seville|Malaga'],
 ['portugal','Portugal','Portugal','Lisbon|Lisboa|Porto'],
 ['italy','Italy','Italy|Italia','Milano|Turin|Torino|Bologna'],
 ['switzerland','Switzerland','Switzerland|Suisse|Schweiz','Zurich|Geneva|Basel|Lausanne'],
 ['belgium','Belgium','Belgium','Brussels|Antwerp|Ghent'],
 ['poland','Poland','Poland|Polska','Warsaw|Krakow|Wroclaw|Gdansk|Poznan'],
 ['slovakia','Slovakia','Slovakia|Slovak Republic|Slovensko','Bratislava|Kosice|Košice|Zilina|Žilina|Presov|Prešov'],
 ['hungary','Hungary','Hungary|Magyarország','Budapest|Debrecen|Szeged'],
 ['slovenia','Slovenia','Slovenia','Ljubljana|Maribor'],
 ['croatia','Croatia','Croatia|Hrvatska','Zagreb|Split|Rijeka'],
 ['serbia','Serbia','Serbia','Belgrade|Novi Sad|Nis'],
 ['bulgaria','Bulgaria','Bulgaria','Sofia|Plovdiv|Varna'],
 ['greece','Greece','Greece','Athens|Thessaloniki'],
 ['lithuania','Lithuania','Lithuania','Vilnius|Kaunas'],
 ['latvia','Latvia','Latvia','Riga'],
 ['estonia','Estonia','Estonia','Tallinn|Tartu'],
 ['luxembourg','Luxembourg','Luxembourg',''],
 ['iceland','Iceland','Iceland','Reykjavik'],
 ['sweden','Sweden','Sweden','Stockholm|Gothenburg|Malmo'],
 ['denmark','Denmark','Denmark','Copenhagen|Aarhus'],
 ['norway','Norway','Norway','Oslo|Bergen'],
 ['finland','Finland','Finland','Helsinki|Espoo'],
 ['austria','Austria','Austria','Graz|Salzburg'],
 ['czechia','Czechia','Czechia|Czech Republic','Prague|Brno'],
 ['romania','Romania','Romania','Bucharest|Cluj Napoca'],
 ['ukraine','Ukraine','Ukraine','Kyiv|Kiev|Lviv|Kharkiv'],
 ['israel','Israel','Israel','Tel Aviv|Jerusalem|Haifa|Herzliya'],
 ['united arab emirates','the United Arab Emirates','United Arab Emirates|UAE','Dubai|Abu Dhabi'],
 ['japan','Japan','Japan','Tokyo|Osaka|Kyoto|Yokohama'],
 ['south korea','South Korea','South Korea|Korea','Seoul|Busan'],
 ['china','China','China|PRC','Beijing|Shanghai|Shenzhen|Guangzhou|Hangzhou'],
 ['hong kong','Hong Kong','Hong Kong',''],
 ['taiwan','Taiwan','Taiwan','Taipei|Hsinchu'],
 ['singapore','Singapore','Singapore',''],
 ['philippines','the Philippines','Philippines','Manila|Cebu|Makati'],
 ['malaysia','Malaysia','Malaysia','Kuala Lumpur|Penang'],
 ['vietnam','Vietnam','Vietnam|Viet Nam','Hanoi|Ho Chi Minh City'],
 ['indonesia','Indonesia','Indonesia','Jakarta'],
 ['mexico','Mexico','Mexico','Mexico City|Guadalajara|Monterrey|Ciudad de Mexico'],
 ['brazil','Brazil','Brazil|Brasil','Sao Paulo|Rio de Janeiro|Belo Horizonte|Florianopolis'],
 ['argentina','Argentina','Argentina','Buenos Aires|Cordoba Argentina'],
 ['colombia','Colombia','Colombia','Bogota|Medellin'],
 ['chile','Chile','Chile','Santiago de Chile'],
 ['costa rica','Costa Rica','Costa Rica',''],
 ['south africa','South Africa','South Africa','Cape Town|Johannesburg'],
 ['nigeria','Nigeria','Nigeria','Lagos'],
 ['egypt','Egypt','Egypt','Cairo'],
 ['turkey','Turkey','Turkey|Turkiye','Istanbul|Ankara'],
].map(([key,name,names,places])=>({key,name,names:names.split('|'),places:places?places.split('|'):[]}));
/** Regions a job may name, with the countries each holds ('*' is every country: worldwide). */
const REGIONS=[
 ['EMEA',['united kingdom','ireland','germany','france','netherlands','spain','portugal','italy','switzerland','belgium','poland','sweden','denmark','norway','finland','austria','czechia','romania','ukraine','israel','united arab emirates','south africa','nigeria','egypt','turkey']],
 ['Europe',['united kingdom','ireland','germany','france','netherlands','spain','portugal','italy','switzerland','belgium','poland','sweden','denmark','norway','finland','austria','czechia','romania','ukraine']],
 ['European Union',['ireland','germany','france','netherlands','spain','portugal','italy','belgium','poland','sweden','denmark','finland','austria','czechia','romania']],
 ['Nordics',['sweden','denmark','norway','finland']],['DACH',['germany','austria','switzerland']],['Benelux',['netherlands','belgium']],
 ['APAC',['australia','new zealand','india','japan','south korea','china','hong kong','taiwan','singapore','philippines','malaysia','vietnam','indonesia']],
 ['Asia Pacific',['australia','new zealand','india','japan','south korea','china','hong kong','taiwan','singapore','philippines','malaysia','vietnam','indonesia']],
 ['Asia',['india','japan','south korea','china','hong kong','taiwan','singapore','philippines','malaysia','vietnam','indonesia']],
 ['ANZ',['australia','new zealand']],['Middle East',['israel','united arab emirates','egypt','turkey']],['Africa',['south africa','nigeria','egypt']],
 ['LATAM',['mexico','brazil','argentina','colombia','chile','costa rica']],['Latin America',['mexico','brazil','argentina','colombia','chile','costa rica']],
 ['South America',['brazil','argentina','colombia','chile']],['Central America',['costa rica']],
 ['North America',['united states','canada','mexico']],['Americas',['united states','canada','mexico','brazil','argentina','colombia','chile','costa rica']],
 ['Worldwide',['*']],['Global',['*']],['Anywhere',['*']],
];
const STATES=['Alabama','Alaska','Arizona','Arkansas','California','Colorado','Connecticut','Delaware','District of Columbia','Florida','Georgia','Hawaii','Idaho','Illinois',
 'Indiana','Iowa','Kansas','Kentucky','Louisiana','Maine','Maryland','Massachusetts','Michigan','Minnesota','Mississippi','Missouri','Montana','Nebraska','Nevada','New Hampshire',
 'New Jersey','New Mexico','New York','North Carolina','North Dakota','Ohio','Oklahoma','Oregon','Pennsylvania','Rhode Island','South Carolina','South Dakota','Tennessee','Texas',
 'Utah','Vermont','Virginia','Washington','West Virginia','Wisconsin','Wyoming','Puerto Rico'];
const US_CAPITALS=/(^|[^A-Za-z])(US|USA|U\.S\.A?\.?)(?![A-Za-z])/;
/** @description Whether norm()ed words hold the phrase as whole words. @param {string} words @param {string} phrase @returns {boolean} */
const has=(words,phrase)=>{const want=norm(phrase);return !!want&&(' '+words+' ').includes(' '+want+' ');};

/** The two-letter codes of the US states, the District and Puerto Rico. */
const CODES=new Set('AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY PR'.split(' '));
/**
 * @description The country a person's record or Matching area puts them in: its key (as COUNTRIES names it, or the
 * country's own words for one not listed) and the name a sentence uses; null when nothing says. A record with no country
 * but a US state, or a Matching area (resolved from the offline US places data), is in the United States.
 * @param {{country?:string,stateAbbrev?:string,home?:object|null}} person @returns {{key:string,name:string}|null}
 */
function countryOf({country,stateAbbrev,home}={}){
 const words=norm(country),us=COUNTRIES[0];
 if(words){const found=COUNTRIES.find(item=>item.key===words||item.names.some(name=>norm(name)===words));return found?{key:found.key,name:found.name}:{key:words,name:String(country).trim()};}
 return CODES.has(String(stateAbbrev||'').toUpperCase())||home?{key:us.key,name:us.name}:null;
}
/** @description Whether the place text holds a "City, ST" (or "City, State") the offline US places data knows. @param {string} text @returns {string|null} The place. */
function usPlace(text){
 // " or " between places is lower case: "Portland, OR 97201" is one place.
 for(const place of String(text||'').split(/[;|\n]|\s\/\s|\s+or\s+/)){
  const parts=place.split(',').map(part=>part.replace(/\(.*?\)/g,'').trim()).filter(Boolean);
  for(let at=0;at+1<parts.length;at+=1){
   const city=parts[at].replace(/^(remote|hybrid|on ?site)\s*[-–:]\s*/i,''),state=parts[at+1].split(/\s+/).slice(0,2).join(' ');
   if(!city||!state)continue;
   for(const near of [`${city}, ${state}`,`${city}, ${state.split(' ')[0]}`]){try{resolveCareerLocation({near});return near;}catch{/* not a US place */}}
  }
 }
 return null;
}
/** @description What in the words places the job in the United States, or null. @param {string} raw @param {string} words @param {string} location @returns {string|null} */
function inUnitedStates(raw,words,location){
 if(US_CAPITALS.test(raw)||['united states','united states of america','usa','u s a','u s'].some(name=>has(words,name)))return 'the United States';
 const state=STATES.find(name=>has(words,name));if(state)return state;
 return usPlace(location);
}
/** Two-letter country codes a location may give as its own part ("Remote Home, GB"), for the countries above. Codes that
 * are also a US state's or territory's abbreviation (CA, IN, DE, IL, ID, AR, CO, PA, GA, MA, ...) are left out. */
const COUNTRY_CODES=Object.freeze({GB:'united kingdom',UK:'united kingdom',IE:'ireland',AU:'australia',NZ:'new zealand',FR:'france',
 NL:'netherlands',ES:'spain',PT:'portugal',IT:'italy',CH:'switzerland',BE:'belgium',PL:'poland',SE:'sweden',DK:'denmark',
 NO:'norway',FI:'finland',AT:'austria',CZ:'czechia',RO:'romania',UA:'ukraine',AE:'united arab emirates',JP:'japan',
 KR:'south korea',CN:'china',HK:'hong kong',TW:'taiwan',SG:'singapore',PH:'philippines',MY:'malaysia',VN:'vietnam',
 MX:'mexico',BR:'brazil',CL:'chile',CR:'costa rica',ZA:'south africa',NG:'nigeria',EG:'egypt',TR:'turkey',HU:'hungary',SI:'slovenia',HR:'croatia',RS:'serbia',BG:'bulgaria',GR:'greece',LT:'lithuania',LV:'latvia',EE:'estonia',LU:'luxembourg',IS:'iceland',DK:'denmark'});
/** @description The first country a location names by its two-letter code as one of its comma or slash parts. @param {string} location @param {string} home The person's country key. @returns {object|null} */
function codedAbroad(location,home){
 for(const part of String(location||'').split(/[,/|]/).map(one=>one.trim())){
  const key=!CODES.has(part)&&COUNTRY_CODES[part];
  if(key&&key!==home)return COUNTRIES.find(country=>country.key===key)||null;
 }
 return null;
}
/** German-language law has employers mark a posting open to every gender: (m/f/d), (m/w/d), (w/m/d), (f/m/d), (m/w/x) and
 * their other orders. The marker belongs to postings in Germany, Austria and Switzerland, whatever town they name. */
const DACH_MARKER=/\(\s*[mwfdx]\s*\/\s*[mwfdx]\s*\/\s*[mwfdx]\s*\)/i;
const DACH=['germany','austria','switzerland'];
/** @description The first other country, or city of one, the words name. @returns {{place:string,country:object}|null} */
function namedAbroad(words,home){
 for(const country of COUNTRIES){
  if(country.key===home||country.key==='united states')continue;
  const place=[...country.places,...country.names].find(name=>has(words,name));
  if(place)return {place,country};
 }
 return null;
}
/**
 * @description Whether a job is in another country than the person's, from its title and place words, as the outside
 * driver's `abroad` judged it for one person in the United States. Null when the words name the person's own country (or
 * a region that holds it), when they name no other place, or when the person's country is not known.
 * @param {{title?:string,location?:string}} job @param {{key:string,name:string}|null} home countryOf()'s answer.
 * @returns {{place:string,country:string}|null} The place the words name, and the country or region it is in.
 */
function abroad(job,home){
 if(!home)return null;
 const location=String(job?.location||''),raw=[job?.title,location].filter(Boolean).join(' | '),words=norm(raw);if(!words)return null;
 const own=COUNTRIES.find(country=>country.key===home.key)||{names:[home.name],places:[]};
 const regions=REGIONS.filter(([name])=>has(words,name));
 if(regions.some(([,keys])=>keys.includes('*')||keys.includes(home.key)))return null;
 const usWords=inUnitedStates(raw,words,location);
 if(home.key==='united states'?usWords:[...own.names,...own.places].some(name=>has(words,name)))return null;
 // A US place named exactly ("Paris, TX") is the United States for a person outside it, before any city's name.
 if(home.key!=='united states'&&usWords)return {place:usWords,country:'the United States'};
 const named=namedAbroad(words,home.key);if(named)return {place:named.place,country:named.country.name};
 const coded=codedAbroad(location,home.key);if(coded)return {place:coded.name,country:coded.name};
 const marker=DACH_MARKER.test(raw);
 if(marker&&!DACH.includes(home.key))return {place:'Germany, Austria or Switzerland',country:'Germany, Austria or Switzerland'};
 if(regions.length)return {place:regions[0][0],country:regions[0][0]};
 return null;
}
module.exports={COUNTRIES,REGIONS,countryOf,abroad,usPlace};
