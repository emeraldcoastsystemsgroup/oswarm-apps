/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.14 (the application-quality plan of 2026-11-30, item 5, "check every answer before it is typed": on the owner's runs of 2026-11-29 and 30 Career's record answered ServiceNow's "Is your current employer a customer of ServiceNow?" with his employer, Fireworks' "Which office location(s) are you interested in?" with No, Honeycomb's "What is the source of your right to work ...?" and Benchling's "U.S. Work Authorization Status" with Yes, and each was listed under Answered automatically, which hid the question from him): whether an answer in words fits the shape its question asks for, as the kernel's own check reads it (oshal-kernel crates/oshald/src/node_work/apply_compare_shape.rs, the same words). A question a yes or a no answers ("Are you ...?", "Do you ...?", "Is your ...?", "[Compensation] Do you accept ...?", one that says Yes/No) takes words that open with a yes, a no, an "I ..." statement or a decline; a question that asks which, what, where, when, who, why or how, or a heading that names a value ("... Status", "Current company", "School"), never takes a bare yes or no. A question that also asks for details ("If yes, please explain"), one that asks to confirm a value ("Can you please confirm your working location? City and State"), an "or" between two answers ("a current or former employee") and a self-identification question are judged by neither. Pure; names no person.
 */
'use strict';

/** @description Plain words: NFKC, accents folded, lower case, apostrophes dropped, other marks to spaces. @param {*} value @returns {string} */
const norm=value=>String(value??'').normalize('NFKD').replace(/[̀-ͯ]/g,'').normalize('NFKC').toLowerCase()
 .replace(/['’]/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
/** @description Whether norm()ed words hold any of these phrases as whole words. @param {string} words @param {string[]} phrases @returns {boolean} */
const any=(words,phrases)=>phrases.some(phrase=>(' '+words+' ').includes(' '+norm(phrase)+' '));

/** The words a question starts with when a yes or a no answers it. */
const AUXILIARY=new Set(['am','are','is','was','were','do','does','did','have','has','had','will','would','can','could','shall','should','may','might','must']);
/** The words a question starts with when it asks for what a yes or a no never says ("What's" reads as whats here, as
 * the kernel reads it as what). */
const ASKING=new Set(['which','what','where','when','who','whom','whose','why','how','whats','wheres','whens','whos','whys','hows']);
/** What follows "or" when it joins two yes-or-no clauses ("now or in the future"), not two answers to choose between. */
const CLAUSE=new Set(['am','are','is','was','were','do','does','did','have','has','had','will','would','can','could','in','at','ever','been','currently','now','previously']);
/** Words that ask for more than a question's yes or no. */
const DETAIL=['if yes','if so','if no','if not','if applicable','if other','please explain','please describe','please list','please provide','please specify',
 'please share','please tell','explain','describe','elaborate','tell us','tell me','enter n a','type n a','write n a','enter na'];
/** Words of a question that asks to confirm a value, not to say yes or no. */
const CONFIRM=['confirm your','confirm the'];
/** A label that says itself that a yes or a no answers it. */
const SAYS_YES_NO=['yes no','yes or no','y n'];
/** The last word of a heading that names a value a bare yes or no never says. */
const VALUE_NOUNS=new Set(['status','type','source','location','locations','city','state','country','name','title','date','address','email','phone','url','website',
 'employer','company','school','university','degree','discipline','major','language','languages','level','salary','id']);
/** Self-identification words: such a question keeps its own rules (career-apply-record-rules.js selfId). */
const SELF_ID=['gender','sex','race','racial','ethnicity','ethnic','hispanic','latino','veteran','disability','disabled','sexual orientation','transgender','pronoun',
 'pronouns','lgbtq','lgbt','lgbtqia'];
/** Words that open an answer to a yes-or-no question. */
const YES_OR_NO=new Set(['yes','no','y','n','yeah','yep','nope','true','false','i','not','none','never','correct','agree','accept','confirm','confirmed','acknowledge',
 'acknowledged','absolutely','definitely','certainly','prefer','decline']);

/**
 * @description A question's words for its shape: a leading tag ("[Compensation]", "(Required)", "B.", "1)", "*") and a trailing
 * "required" or "optional" left out. @param {string} question @returns {string[]}
 */
function wordsOf(question){
 let text=String(question??'').trim();
 for(let before='';before!==text;){before=text;text=text.replace(/^(?:\[[^\]]{0,40}\]|\([^)]{0,40}\)|\*|[A-Za-z0-9]{1,2}[.)](?=\s))\s*/,'');}
 const words=norm(text).split(' ').filter(Boolean);
 while(words.length&&['required','optional'].includes(words.at(-1)))words.pop();
 return words;
}
/**
 * @description Whether a question asks for a yes or a no: it starts with "are", "do", "is", "have", "will" and the like (or says
 * Yes/No), asks for no detail and no value to confirm, and any "or" in it joins two such clauses. @param {string} question @returns {boolean}
 */
function asksYesNo(question){
 const words=wordsOf(question),all=norm(question);
 if(any(all,SAYS_YES_NO))return true;
 if(!AUXILIARY.has(words[0])||any(all,DETAIL)||any(all,CONFIRM))return false;
 const ors=words.map((word,at)=>word==='or'?at:-1).filter(at=>at>=0);
 return !ors.length||ors.some(at=>CLAUSE.has(words[at+1]));
}
/**
 * @description Whether a question asks for what a bare yes or no never says: it asks which, what, where, when, who, why or how, or it
 * is a heading of a few words that names a value ("U.S. Work Authorization Status"). @param {string} question @returns {boolean}
 */
function asksMore(question){
 const words=wordsOf(question),all=norm(question);
 if(!words.length||any(all,DETAIL))return false;
 const heading=!String(question).includes('?')&&words.length<=8&&VALUE_NOUNS.has(words.at(-1))&&!AUXILIARY.has(words[0]);
 return ASKING.has(words[0])||heading;
}
/**
 * @description Why an answer in words does not fit the shape its question asks for, or '' when it fits: a yes-or-no question takes
 * words that open with a yes, a no, an "I ..." statement or a decline; a question that asks for more never takes a bare yes or no.
 * A self-identification question is judged by neither. @param {string} question The question's words. @param {string} answer The
 * answer's words. @returns {string} The reason, or ''.
 */
function misfit(question,answer){
 const words=norm(answer),all=norm(question);
 if(!words||any(all,SELF_ID))return '';
 if(asksYesNo(question)&&!YES_OR_NO.has(words.split(' ')[0]))return 'a yes or no is asked';
 if(asksMore(question)&&['yes','no','y','n','true','false'].includes(words))return 'more than a yes or no is asked';
 return '';
}
module.exports={misfit,asksYesNo,asksMore,wordsOf};
