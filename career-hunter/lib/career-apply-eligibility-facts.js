'use strict';
/** The countries whose numbers are North American (+1) that a residence names here. */
const NANP=new Set(['united states','united states of america','usa','us','u.s.','canada']);
const words=value=>typeof value==='string'?value.replace(/\s+/g,' ').trim():'';
/**
 * @description The country of the person's phone: the country the person lives in, when that is the United States or Canada and the
 * number is a North American one (ten digits, or eleven starting with 1, an optional +). Else none.
 * @param {string} phone @param {string} country The person's residence's country. @returns {string}
 */
function phoneCountry(phone,country){
 const digits=words(phone).replace(/[^\d+]/g,''),plain=digits.replace(/^\+/,'');
 const nanp=/^\d{10}$/.test(plain)&&!digits.startsWith('+')||/^1\d{10}$/.test(plain);
 return nanp&&NANP.has(words(country).toLowerCase())?words(country):'';
}
/** A clearance the record holds, by its level's words. */
const LEVEL=/\b(top secret|ts\/?sci|secret|q clearance|l clearance|public trust)\b/i;
const NOT_HELD=/\b(inactive|expired|lapsed|none|no longer|former|previous|previously|eligible)\b/i;
/**
 * @description Whether the person may obtain a Public Trust suitability determination, as the person's record shows it: Yes when the person's
 * citizenship is U.S. and the person's record holds an active clearance (Public Trust or any higher level). Else none: a
 * citizen with no clearance, or a lapsed one, is a question for the person.
 * @param {object} profile The record's profile (citizenship, clearance). @param {string} citizenship The person's standing answer.
 * @returns {string}
 */
function publicTrust(profile,citizenship){
 const citizen=[words(profile?.citizenship),words(citizenship)].some(said=>/\bu\.?\s?s\.?\b|united states/i.test(said)&&/citizen/i.test(said));
 const held=words(profile?.clearance);
 return citizen&&LEVEL.test(held)&&/\bactive\b/i.test(held)&&!NOT_HELD.test(held)?'Yes':'';
}
module.exports={phoneCountry,publicTrust};
