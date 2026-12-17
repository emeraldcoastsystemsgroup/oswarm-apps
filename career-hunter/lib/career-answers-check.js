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
 * @description Whether a question is a check that a person, not a program, is applying: words that name such a check, or a
 * sum of two numbers. Every answering profile stops on one. Pure. @param {string} text @returns {boolean}
 */
const botCheck=text=>sum(text)||human(text);
/** @description Whether a question is a puzzle the posting sets (a hidden code, crack the code, a riddle). Pure. @param {string} text @returns {boolean} */
const puzzle=text=>challenge(text);
/**
 * @description Whether a question is a check that stops the run for the person: in the strict profile (and when no profile
 * is named) a bot check or a posting puzzle, as before; in the reasoning profile a bot check only (ADR-231 decision 7).
 * Pure. @param {string} text The question's words. @param {string} [answering] 'strict' or 'reasoning'. @returns {boolean}
 */
const isCheck=(text,answering)=>botCheck(text)||(answering!=='reasoning'&&puzzle(text));
module.exports={norm,human,sum,challenge,botCheck,puzzle,isCheck};
