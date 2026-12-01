/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.12 (the owner, 2026-11-29, about Lithic's "What did you get when you cracked the code?": "this question is one that is showing up on my rejected screen... i can't update answers if I dont have the context of the question"): the one test of whether an employer's question is a check that a person is applying, which Career never answers, drafts or keeps. It moved here from career-answers-kinds.js so every place Career decides it reads the same words: Answers to review (career-answers-kinds kindOf), the record's rules (career-apply-record-rules never), the approved packet's saved answers (career-apply-packet answers) and the route the kernel asks while a form is open (career-apply-settle, through kindOf); the drafting engine (engine/jobhunter/written_answers.py never) and the kernel's apply cards (apply_card_settle.rs human_check, so a check is never sent to that route) hold the same words. A check is: words that name a check that a person is human (captcha, a robot, are you human, the characters you see; the kernel's list); a sum of two numbers; or a challenge to find or crack a hidden code, a puzzle to solve or one "to continue", or a question asking such a challenge's result: a hidden or secret code, message, word, password, number or phrase; crack the code, unless the words go on as the idiom does ("cracked the code on growth"); solve the puzzle, the answer to the riddle; a puzzle, riddle or cipher with "to continue" or "to proceed". Pure, and it requires nothing, so any module can read it.
 */
'use strict';
/** @description Plain words: NFKC, accents folded, lower case, apostrophes dropped, other marks to spaces. @param {*} value @returns {string} */
const norm=value=>String(value??'').normalize('NFKD').replace(/[̀-ͯ]/g,'').normalize('NFKC').toLowerCase()
 .replace(/['’]/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
/** @description Whether norm()ed words hold a phrase as whole words. @param {string} words @param {string} phrase @returns {boolean} */
const has=(words,phrase)=>(' '+words+' ').includes(' '+phrase+' ');
/** Words that name a check that a person is human (the kernel's apply_card_settle.rs HUMAN, word for word). */
const HUMAN=['captcha','recaptcha','hcaptcha','not a robot','are you a robot','are you human','are you a human','verify you are human',
 'verify that you are human','prove you are human','confirm you are human','human verification','security check','type the characters',
 'enter the characters','characters you see','anti spam','spam check'];
/** A sum of two numbers: "What is 3 + 4?", "12 x 3", "seven plus two" is the kernel's too. */
const ARITHMETIC=/\b\d+\s*(\+|-|x|×|\*|\/|÷|plus|minus|times|multiplied by|divided by)\s*\d+\b/i;
/** What is hidden in a hidden-code challenge, and the words that hide it. */
const HIDDEN=new Set(['hidden','secret']),THINGS=new Set(['code','message','word','password','number','phrase']);
/** A challenge's own phrases: what a puzzle asks, and its result. */
const CHALLENGE=['encoded message','encrypted message','solve the puzzle','solve this puzzle','solved the puzzle','solved this puzzle','solving the puzzle',
 'solve the riddle','solve this riddle','solved the riddle','solved this riddle','answer to the puzzle','answer to this puzzle','answer to the riddle',
 'answer to this riddle','solution to the puzzle','solution to this puzzle','solution to the riddle','result of the puzzle'];
const CRACK=new Set(['crack','cracked','cracking','cracks']),THE=new Set(['the','this','our','that']);
/** The words after "cracked the code" that make it the idiom ("cracked the code on growth"), not a challenge. */
const IDIOM=new Set(['on','of','for','to','behind','at','with','which','around']),GO_ON=new Set(['continue','proceed']);
const PUZZLES=new Set(['puzzle','riddle','cipher']);

/** @description Whether words name a check that a person is human. @param {string} text @returns {boolean} */
const human=text=>{const words=norm(text);return HUMAN.some(phrase=>has(words,phrase));};
/** @description Whether words ask a sum of two numbers. @param {string} text @returns {boolean} */
const sum=text=>ARITHMETIC.test(String(text??''));
/**
 * @description Whether "crack the code" at word `at` is a challenge: crack, the, an optional hidden or secret, code, and then
 * nothing, or anything but the idiom's words ("to continue" and "to proceed" are the challenge's). @param {string[]} words
 * @param {number} at @returns {boolean}
 */
function cracks(words,at){
 if(!CRACK.has(words[at])||!THE.has(words[at+1]))return false;
 const code=HIDDEN.has(words[at+2])?at+3:at+2;if(words[code]!=='code')return false;
 const next=words[code+1];
 return !next||!IDIOM.has(next)||next==='to'&&GO_ON.has(words[code+2]);
}
/**
 * @description Whether words are a challenge to find or crack a hidden code, a puzzle to solve or one "to continue", or a
 * question asking such a challenge's result. Pure. @param {string} text @returns {boolean}
 */
function challenge(text){
 const plain=norm(text),words=plain.split(' ').filter(Boolean);
 if(CHALLENGE.some(phrase=>has(plain,phrase)))return true;
 if(words.some(word=>PUZZLES.has(word))&&(has(plain,'to continue')||has(plain,'to proceed')))return true;
 return words.some((word,at)=>HIDDEN.has(word)&&THINGS.has(words[at+1])||cracks(words,at));
}
/**
 * @description Whether a question is a check that a person is applying: a check that they are human, a sum, or a hidden-code
 * challenge. Nothing of Career's answers, drafts or keeps an answer to one. Pure. @param {string} text The question's words.
 * @returns {boolean}
 */
const isCheck=text=>sum(text)||human(text)||challenge(text);
module.exports={norm,human,sum,challenge,isCheck};
