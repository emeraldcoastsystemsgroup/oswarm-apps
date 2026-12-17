'use strict';
const {norm}=require('./career-apply-record-facts');

/** The words a state, province or territory is called by ("region" alone may mean a part of the world, so it only goes beside them). */
const REGION=/\b(state|province|provinces|territory|territories)\b/;
/** Words a short region label may hold besides the region's own ("Province/State", "U.S. State of residence", "Select your home state"). */
const LABEL_WORDS=new Set(['state','province','territory','region','or','and','of','in','the','your','current','home','residence','residential','primary',
 'u','s','us','canadian','select','choose','enter','please']);
/** Words that make it a question about where the person lives. */
const RESIDES=/\b(live|lives|living|reside|resides|residing|residence|located|based)\b/;
/** Words that make it some other place or another question: a list to check against, a move, work, a licence, a birth, a job's own place, a whole address. */
const OTHER=/\b(following|any of|other than|outside|willing|relocat\w*|work|working|license|licensed|licence|tax|taxes|birth|born|issued|school|position|role|job|office|company|employer|plan|planning|prior|previous|past|years|how long|city|town|county|zip|postal|country|address|street|phone)\b/;
/** A question that wants a yes or a no ("Do you live in California?", "Are you located in a state where ..."). */
const YES_NO=/^(do|does|did|are|is|was|were|have|has|had|will|would|can|could|should)\b/;
/** "State" said as a verb ("Please state your reason"). */
const VERB_STATE=/^(please )?state (your|the|why|how|whether|if|what|which|any|all|a|an)\b/;
/** Canada's provinces and territories, by name and postal abbreviation, as norm() reads them. */
const CANADA=['alberta','british columbia','manitoba','new brunswick','newfoundland and labrador','newfoundland','labrador','nova scotia','ontario',
 'prince edward island','quebec','saskatchewan','northwest territories','nunavut','yukon','ab','bc','mb','nb','nl','ns','on','pe','qc','sk','nt','nu','yt'];
const CANADA_SET=new Set(CANADA);
/** A list's own placeholder or decline, which says nothing of the places it lists. */
const PLACEHOLDER=/^(select|select one|choose|choose one|please select|none|other|n a|not applicable|prefer not to say|i prefer not to answer|decline to answer)$/;

/**
 * @description Whether these words ask the region the person lives in, and which kind: 'state' when they name a state (a state or a province answers it: "Province/State", "Which U.S. State or Canadian Province do you reside in?"),
 * 'province' when they name only a province or territory (Canada's words), else null.
 * @param {string} q norm()ed words of the question. @returns {'state'|'province'|null}
 */
function asked(q){
 if(!q||!REGION.test(q)||VERB_STATE.test(q))return null;
 const words=q.split(' ');
 const label=words.length<=6&&words.every(word=>LABEL_WORDS.has(word));
 if(!label&&(!RESIDES.test(q)||OTHER.test(q)||YES_NO.test(q)))return null;
 return /\bstate\b/.test(q)?'state':'province';
}
/** @description Whether a listed choice names one of Canada's provinces or territories. @param {string} option @returns {boolean} */
function canadianPlace(option){
 const words=norm(option);
 return CANADA_SET.has(words)||CANADA.some(name=>name.length>2&&(' '+words+' ').includes(' '+name+' '));
}
/**
 * @description Whether a list offers only Canada's provinces and territories (at least three, beside its placeholder or
 * decline). @param {string[]} options @returns {boolean}
 */
function canadian(options){
 const places=(options||[]).map(norm).filter(words=>words&&!PLACEHOLDER.test(words));
 return places.length>=3&&places.every(canadianPlace);
}
/** @description Whether a job's place is Canada alone ("Remote - Canada", "Toronto, Ontario"), never one that also names the United States. @param {object|null} job The person view's job. @returns {boolean} */
function canadaOnly(job){
 const words=norm(job?.location);
 if(!words||/\b(united states|usa|us|u s|america|americas|north america|worldwide|global|anywhere)\b/.test(words))return false;
 return /\b(canada|canadian)\b/.test(words)||CANADA.some(name=>name.length>2&&(' '+words+' ').includes(' '+name+' '));
}
module.exports={asked,canadian,canadaOnly};
