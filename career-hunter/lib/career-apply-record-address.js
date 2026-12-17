'use strict';
/** A box that asks for the whole address: "What is your full street address? (Street, City, State, Zip)", "Home address", "Mailing address". norm()ed words. */
const FULL=/^(what is |please (enter|provide) |enter |provide )?(your )?(?:(?:full|complete|permanent) (?:(?:home|mailing|street|residential) )?|(?:home|mailing|residential) )(street )?address( street city state zip( code)?)?$|^(what is |please (enter|provide) )?(your )?(street )?address street city state zip( code)?$/;
/** Words that make it some other address. */
const OTHER=/\b(e ?mail|ip|web|url|billing|work|office|company|employer|previous|prior|line 2|second)\b/;
/**
 * @description The person's full street address for a box that asks for all of it: "line1[, line2], city, ST zip" from the record's
 * address facts. Null for a list, another address, or a record that lacks a part. @param {string} q norm()ed words.
 * @param {string[]} options @param {object} p The person view (its facts). @returns {object|null}
 */
function fullAddress(q,options,p){
 if(options.length||!FULL.test(q)||OTHER.test(q))return null;
 const f=p.facts||{},state=f['address.state_abbrev']||f['address.state'];
 if(!f['address.line1']||!f['address.city']||!state||!f['address.postal'])return null;
 const street=[f['address.line1'],f['address.line2']].filter(Boolean).join(', ');
 return {answer:`${street}, ${f['address.city']}, ${state} ${f['address.postal']}`,rule:'fact-full-address'};
}
module.exports={fullAddress};
