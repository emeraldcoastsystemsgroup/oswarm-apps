'use strict';
const {norm}=require('./career-apply-record-facts');
/** A follow-up that names the choices it follows: "if you selected A, B or C, please specify ..." (norm()ed words). */
const FOLLOWS=/^if you (?:selected|chose|picked|answered|checked) (.+?) (?:please )?(?:specify|explain|provide|list|name|describe|tell us|enter|share)\b/;
/** Source choices a how-did-you-hear follow-up names: it is about where the person heard only when it names one of them. */
const SOURCES=/\b(referral|referred|recruiter|organization|fair|event|networking|agency|social media|job board|other)\b/;
/** The person's answer is the employer's own site (career-apply-record-rules.js OWN_SITE's words). */
const OWN_SITE=/\b(website|web site|careers? (page|site)|company site)\b/;
/**
 * @description A how-did-you-hear follow-up that does not apply to the person: "N/A" for a box when the choices it follows are
 * source choices and the person's standing answer (the employer's own site) is none of them. Else null, so other rules or the person
 * answer it. @param {string} q The question's norm()ed words. @param {string[]} options @param {object} p The person view.
 * @returns {object|null}
 */
function heardFollowUp(q,options,p){
 const found=q.match(FOLLOWS);if(!found||options.length)return null;
 const named=found[1],own=norm(p.standing?.heard);
 if(!own||!SOURCES.test(named)||!OWN_SITE.test(own)||OWN_SITE.test(named)||named.includes(own))return null;
 return {answer:'N/A',rule:'heard-followup-not-chosen'};
}
module.exports={heardFollowUp};
