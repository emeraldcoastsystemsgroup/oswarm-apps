/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.78.0, "applications that improve themselves" part 3 (design career-self-improving-applications-2026-11-27): the answer an employer's question takes from the signed-in person's own record, before anyone asks them. Pure: settle(question, options, person) reads only the person view it is given (career-apply-record-person.js builds it from their own store: facts, roles, education, standing answers, saved answers, Attestations, Matching area, the job and the letter Career wrote for it) and names no person. It answers eligibility (work authorization, sponsorship, citizenship, 18 or older only when the record proves it, a clearance from a saved answer), self-identification (the standing answers, else the form's prefer-not option), location and work pattern (country, state, time zone where the state has one, relocation, office days and "within N miles" from the Matching area and the job's distance), career facts (name parts, current employer, years from the roles' dates, past employment at this employer, an area the record names, profile links, pay from a saved answer), consents (terms and acknowledgements only under the Attestations switch; marketing, text messages and recordings: no), "why us" from the job's letter and how they heard. It never answers a check that a person is human, a fact the record does not hold (start date, notice period, time off, non-compete) or anything it cannot settle: that card stays the person's. Options are matched as whole words, so "No" never matches inside "Now", and by meaning (yes, no, prefer not) for long-worded options.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | The job-source rule answers only a question about where the person found the job (how did you hear / learn / find out about, where did you find or see it, referral source). It matched any "hear about" or "learn about", so an essay such as "We'd love to hear about something you built and operated in production" would have been filled with "Company careers website" (seen on Resend's form in the owner's apply-all run, 2026-11-27).
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Career 1.79.1 (the owner's apply-all run, 2026-11-28: Answers to review listed questions his record answers): two standing answers, Relatives working at the employer (relatives: "Do you have any relatives currently working for X?", "Are you related to anyone employed by X?", only when the question means this employer) and Three or more consecutive days off planned (plannedOff: "Do you have more than 3 consecutive days scheduled off in the next 120 days?", "Any planned time off in the next 3 months?"; a run of days longer than the answer covers, the dates, or time off for a reason stay the person's); with no standing value time off is never answered by rule, as before, and start date, notice period and non-compete stay never. The wordings the run met: the country the person lives in ("What country are you based in?", "Please choose the country in which you are located."; "Country of Residence" as before), the passport country from citizenship, "Where are you currently located?" against a list of "City, ST" choices, a yes-or-no time-zone question by region or US zone ("Are you in an Americas time zone?"), an in-person interview (yes, asked before office days, which had answered it from the job's distance), "Hybrid schedule" and "In-office days" with the office-days answer (and "Please confirm you can work a hybrid schedule" is no longer read as terms), arbitration agreements under the Attestations switch, a consent in the question's own words ("By selecting 'Yes,' you acknowledge and consent to this verification") under it too, asked last, a province list for a person outside Canada (its Not applicable or Outside Canada choice), the zip or postal code and the e-mail. Where the person found the job is asked before profile links ("Where did you find this job posting? (LinkedIn, Indeed, etc.)" had been answered with their LinkedIn address). A consent whose words ask about a conviction, a felony, a criminal record or an arrest is never answered by rule ("By checking this box I certify that I have never been convicted of a felony" had been answered yes under the switch).
 * 4 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.3 (the owner's Answers to review, 2026-11-28: 101 open questions, most of them his record answers): the wordings it met. Work authorization as a heading ("U.S. WORK AUTHORIZATION", "U.S. Work Authorization Status"; a status list takes the citizen choice) and an employer's "support to maintain that authorization" as sponsorship. U.S. person statuses (a non-citizen national, a permanent resident or Green Card holder, asylum, refugee status) are a no for a person whose citizenship answer is the United States, and "Are you a U.S. person?" or an export-control list of protected individuals takes the citizen choice. A statement that the person is a citizen, resident or national of a sanctioned country ("Ordinarily a resident of Russia or Belarus and not willing to relocate ...") is a no unless their own country or citizenship is one of those named, asked before relocation. Their own government service ("a current government official ... in the last five years", "a current employee of the U.S. Federal Government", a bare "CONFLICT OF INTEREST" heading) is a no when no role of the record looks governmental; relatives of officials, financial interests and suspension or debarment stay the person's, and a relatives question that also asks about the person themselves is theirs too. Location: "City", "Which state or province do you currently live in?", "the zip code of your primary residence", "confirm your working location? City and State". Education from the record's highest degree ("School", "Degree", "Discipline", "End date month", "End date year", "What is your highest level of education?"); a start date stays never. A signature field takes the full name only under the signature switch; "Today's date" is today where the person lives (both zones of a split state must agree), in the form the question names, else month/day/year in the United States. Relocation assistance is a no, and relocation with no known distance a no for a person with a Matching area (it never means moving); office days use the miles to the posting's own place when the job is remote; travel follows the new standing answer Travel for work (a first week or another short visit fits any allowance but None; a percentage must fit it); keeping the camera on in a video interview is a yes. Past employment also reads "an existing employee", "a current Employee, Contractor, or Temporary Employee at", and every employer the question names; one the record mentions only as a client or account stays the person's. "Do you identify as a member of the LGBT2QIA+ community?" is self-identification, and a declined question with no options takes the words "I don't wish to answer". Consents: "Processing of Personal Data", "I have acknowledged" and a short policy, notice or agreement heading ("AI Policy for Interviewers"), under the Attestations switch. "Where have you learned about <X>?" is where they found the job.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.4 (the owner, 2026-11-28: "i dont have whatsapp and i do consent to being contacted. i do consent to receiving text messages, i do consent"): contact consents are the person's own standing answers, not a fixed no (contactConsent, asked before optionalConsent). A consent to text messages ("I agree to receive text messages", "consent to SMS", "text me about my application", "Mobile updates", "May we text you") follows Text messages about my applications; a talent community, future or other roles, the person's details kept for them, recruiters, job alerts, and the employer's newsletter or marketing mail follow Employers may contact me about other roles (marketing with them: on an application form it is the employer's recruiting mail and often shares the talent community's sentence); a consent naming both needs both. WhatsApp (whatsapp): with I don't use WhatsApp a WhatsApp consent or "Do you use WhatsApp?" is a no (the list's I don't have WhatsApp, None or Not applicable when it has one), a preferred messaging app's list its None or Not applicable, and a box for a WhatsApp number is never typed by rule (the kernel leaves an optional one empty and raises a required one to the person); with I use WhatsApp a WhatsApp consent follows the text-message answer and "Do you use WhatsApp?" is a yes; a consent that also names text messages follows the text-message answer alone. With no standing answer every question is answered exactly as before (no to the consents optionalConsent answered, the rest the person's). A recording keeps its own rule; a yes that would also agree to terms, a privacy policy or notice, data processing, a background check or arbitration needs the Attestations terms switch, and none is given to a consent about a criminal record, a question about the past, or a box for a number.
 * 6 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.7 (the owner, 2026-11-28: Career had answered "I prefer not to say" to his sexual orientation, transgender, pronoun and LGBTQ+ questions, which he never answered): Career never answers with something the person did not give. Self-identification takes only the person's standing answers: a blank one leaves the question to them ({none}, so no later rule answers it), and the form's prefer-not option is taken only when they chose Prefer not to say. Three new standing answers are read, Sexual orientation (Heterosexual/Straight, Gay or Lesbian, Bisexual, Another orientation), Transgender and Pronouns, each matched to the form's own wording ("Heterosexual or straight", "Straight/Heterosexual", "No, I am not transgender", "He/Him/His", Lever's pronoun check boxes and Use name only), and LGBTQ+ membership is a yes from either that says so and a no only when both say no. A "Gay or Lesbian" answer takes only a list's combined choice, "Another orientation" only a list that names no other orientation, a "not Hispanic or Latino" race only a person whose Hispanic or Latino answer is No, a transgender choice of a gender list only a person who said they are transgender, and the sex assigned at birth only a person who said they are not; "Are you transgender or non-binary?" is never a no, since a no to transgender says nothing of the rest. Needing an accommodation is no disability status, and a question about the person's work with a group ("Have you worked with veterans?", "Tell us about supporting LGBTQ+ colleagues") or one that only names an orientation, or asks pronouns as a yes or no, is never answered with their own identity (selfid-not-identity), while a standard form's own words ("Please tell us your gender identity", the OFCCP form's name) are no such question; an "Ethnicity" list of only Hispanic or Latino choices takes the Hispanic or Latino answer. The rest of the audit: how the person heard about the job is their standing answer or theirs to give (no "Company careers website" when they gave none, nor when the list does not hold their words); an "Other, please specify" box is no longer filled with N/A; an in-person interview and keeping the camera on are the person's to say; a location list's North America or Americas only for a person whose country is in them. From the owner's sent-answers audit of 2026-11-28 (the lead): a pay question is never answered by rule (pay-saved-answer had copied one saved figure into other questions' answers: never a figure the person did not give for that question); "why us" is no longer the job's letter (why-us-letter: a written answer in Career's words, sent unreviewed), so a written question goes to Answers to review; a marketing, text-message, talent-community or WhatsApp consent no standing answer settles, and every recording consent, is the person's (consent-optional-no had chosen No and "Opt out of recording" for them); "Do you have experience with X?" is a yes only when the record names everything the question names to its end, so "ERP systems (e.g. NetSuite, Sage Intacct ...) and finance workflows" is not a yes from SAP; "First and Last Name" takes the full name, never the last name alone; and a question about the person's experience is never read as the job's office days or relocation ("experience with ... office systems" had been a yes from the job's distance).
 * 7 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.9 (the owner, 2026-11-28: "usually when it asks it has a range listed. so what ever best practices are. research this"): a pay question takes the answer best practice gives from the range the job's employer lists (career-apply-salary.js answer(), over the view's job.pay): the figure three quarters of the way up the person's range (the middle of a national range the posting says depends on location), the range from it to the top in a box, the option that holds it in a list, Yes to whether the range works; with no range for them a box takes "Open to discussing based on the full compensation package" and a list its negotiable choice. A number with no range, a job whose posting was never read, current or past pay, the least or most they would take, a contract rate the posting does not list, and every other pay question of a job they gave their own pay answer for stay the person's, and a saved figure still answers only its own question (1.80.7). Rate expectations, a desired or expected rate and on-target earnings are pay questions too.
 * 8 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.12 (Lithic's "What did you get when you cracked the code?"): a check that a person is applying is what career-answers-check.js says, so the record never answers a challenge to find or crack a hidden code or a puzzle "to continue" either (never-bot-check); its words for a check that a person is human are that file's, the kernel's own list. Nothing else here changed.
 * 9 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.13 (Coinbase's Greenhouse form, 2026-11-29: its Employment block's "End date year" was answered education-end-year, his graduation year, though Coinbase's Education block asks no dates): an end date asked in the words an Employment block shares with an Education block ("End date month", "End month", "End date year", "End year") is education's only inside an Education block, through settleEducation(), which career-apply-record-history.js calls for that block's first box; alone it is answered by no rule. "Graduation year" and the other words only education uses are answered as before. settle()'s cleaning of a question's words is cleaned(), shared with settleEducation(); nothing else here changed.
 * 10 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.14 (the application-quality plan of 2026-11-30, item 5: the record answered Samsara's "[Compensation] Do you accept the listed salary range for this position?" with the posted range while its list showed no options, ServiceNow's "Is your current employer a customer of ServiceNow?" with the employer, Fireworks' "Which office location(s) are you interested in?" with No, Honeycomb's "What is the source of your right to work ...?" and Benchling's "U.S. Work Authorization Status" with Yes, each listed under Answered automatically, which hid it from the person): settle() takes a family's answer in words only when it fits the shape its question asks for (career-answers-shape.js misfit: a yes-or-no question a yes or a no, a question that asks which or what, or a heading that names a value, never a bare yes or no); one that does not is no answer, and the next family is asked, so a question no family answers in its own shape stays the person's. An answer that is one of the form's options is the form's own and is taken as before. The salary-range question with a leading tag ("[Compensation] Do you accept the listed salary range for this position?") is a yes or no to the pay rule (career-apply-salary.js asked), so it takes Yes from the range the employer lists while its list shows no options, as it did once the list showed Yes and No.
 * 11 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.15 (the quality plan of 2026-11-30, item 2: the person's own answers in other words). How they heard about the job, when their standing answer is the employer's own site ("Company website"), takes the form's own words for it (ownSiteOption): an option saying a website or careers page as before, else one naming a careers or jobs page or portal ("Careers", "Career portal", "Company careers"), else one naming the employer with careers, jobs or its site ("Form Energy Careers"), never a job board. Past or present employment at the asking employer also reads "Are you currently an employee or contractor at <X>?" and "Are you an employee of <X>?", and is answered from the person's roles only when <X> is the asking employer, however the form spells it ("Form Energy" for Formenergy, "Abnormal" for Abnormal Security) or "us"; a question naming only other employers is the person's. "What college/university did you attend?" takes the highest degree's school, and inside an Education block (settleEducation) its start year and month take that degree's start where the record holds them; alone they stay the person's.
 */
'use strict';
const salary=require('./career-apply-salary'),check=require('./career-answers-check'),shape=require('./career-answers-shape');

/** @description Lower-case words only (NFKC, accents folded), single spaces. @param {*} value @returns {string} */
const norm=value=>String(value??'').normalize('NFKD').replace(/[̀-ͯ]/g,'').normalize('NFKC').toLowerCase()
 .replace(/['’]/g,'').replace(/[^\p{L}\p{N}+$]+/gu,' ').trim();
/** @description Whether norm()ed words hold the phrase as whole words. @param {string} words @param {string} phrase @returns {boolean} */
const has=(words,phrase)=>(' '+words+' ').includes(' '+norm(phrase)+' ');
const any=(words,phrases)=>phrases.some(phrase=>has(words,phrase));
const DECLINE=['prefer not','decline','do not wish','dont wish','choose not','rather not','not to answer','not to disclose','not to say','not to self identify','not wish to','wish not to',
 'do not want to answer','dont want to answer','do not want to disclose','dont want to disclose','do not want to say'];
const NO_START=/^(no|none|never|not|nope|i am not|im not|i do not|i dont|i have not|i havent|i will not|i wont|i would not|i cannot|i cant|i decline)\b/;
const YES_START=/^(yes|yeah|i am|im|i do|i have|i will|i would|i can|i identify|i agree|i consent|i acknowledge|i understand|i certify|i accept|agree|accept|true|checked)\b/;

/**
 * @description The option a form lists for the person's words, by whole words: an option that is the words, then one that
 * begins with them, then (for words of four letters or more) one that holds them. "no" never matches inside "now".
 * @param {string[]} options The form's options. @param {...string} wants The person's words, best first. @returns {number|null} Its place.
 */
function pick(options,...wants){
 const listed=(options||[]).map(norm),words=wants.map(norm).filter(Boolean);
 for(const want of words){const at=listed.indexOf(want);if(at>=0)return at;}
 for(const want of words){const at=listed.findIndex(option=>option.startsWith(want+' '));if(at>=0)return at;}
 for(const want of words.filter(word=>word.length>3)){const at=listed.findIndex(option=>has(option,want));if(at>=0)return at;}
 return null;
}
/** @description What an option means for a yes-or-no question: decline, no, yes, or null. @param {string} option @returns {string|null} */
function polarity(option){
 const words=norm(option);
 if(any(words,DECLINE))return 'decline';
 if(NO_START.test(words))return 'no';
 if(YES_START.test(words))return !/^yes\b/.test(words)&&any(words,['not','dont','do not','never'])?'no':'yes';
 return any(words,['not','dont','never'])?'no':null;
}
/** @description The first option that means `want` (yes, no or decline). @returns {number|null} */
function meaning(options,want){const at=(options||[]).findIndex(option=>polarity(option)===want);return at>=0?at:null;}
/** @description A yes or no answer: the option that means it, else the word itself in a box. @returns {object|null} */
function yesNo(options,yes,rule){
 if(!options?.length)return {answer:yes?'Yes':'No',rule};
 const at=meaning(options,yes?'yes':'no');
 return at===null?null:{option:at,rule};
}
/** @description The person's words as an answer: the option that matches them, else the words in a box. @returns {object|null} */
function say(options,rule,...words){
 const shown=words.filter(word=>typeof word==='string'&&word.trim());if(!shown.length)return null;
 if(!options?.length)return {answer:shown[0].trim(),rule};
 const at=pick(options,...shown);return at===null?null:{option:at,rule};
}
/** The words a question with no options listed takes for a decline the person chose (Prefer not to say on Saved answers). */
const DECLINE_WORDS="I don't wish to answer";
/** @description Yes or no from a standing answer ("Yes", "No", true, false); null when it says neither. @returns {boolean|null} */
function truth(value){const words=norm(value);return /^(yes|true|y)\b/.test(words)?true:/^(no|false|n|none)\b/.test(words)?false:null;}
/** @description The span an option's numbers cover: "$150,000 - $175,000", "150k", "10+ years", "Less than 2". @returns {{low:number,high:number}|null} */
function span(option){
 const text=String(option??'').toLowerCase();
 const numbers=[...text.matchAll(/(\d[\d,]*(?:\.\d+)?)\s*(k\b)?/g)].map(([,n,k])=>Number(n.replace(/,/g,''))*(k?1000:1)).filter(Number.isFinite);
 if(!numbers.length)return null;
 const low=Math.min(...numbers),high=Math.max(...numbers);
 if(/\+|or more|and (above|up|over)|or (above|higher|greater)|more than|at least|over\b|above\b|greater than/.test(text))return {low,high:Infinity};
 if(/less than|under\b|below\b|up to|fewer than|or less|or fewer/.test(text))return {low:-Infinity,high};
 return {low,high};
}
/** @description The option whose span holds the amount. @param {string[]} options @param {number} amount @returns {number|null} */
function within(options,amount){
 if(!Number.isFinite(amount))return null;
 const at=(options||[]).findIndex(option=>{const s=span(option);return !!s&&s.low<=amount&&amount<=s.high;});
 return at>=0?at:null;
}

// ---- the shape of a yes-or-no question -------------------------------------------------------------------------
const YES_NO_ASKED=/^(do|does|did|are|is|was|were|have|has|had|will|would|can|could|should|any|anyone)\b/;
/** @description Whether a question takes a yes or a no: its options say both, or (a box) its words ask it. @returns {boolean} */
const yesNoAsked=(q,options)=>options.length?meaning(options,'yes')!==null&&meaning(options,'no')!==null:YES_NO_ASKED.test(q);
/** Words that ask for more than a yes or a no: names, dates, a list. */
const DETAILS=/\b(if (yes|so)|please (list|name|provide|identify|specify|explain|describe|state|give|share|include|enter|indicate)|names? of|their names?|list (them|the|their|any|all)|the dates?|which dates?|what dates?|dates? of|when (is|are|will|would)|names? and relationships?|their relationships?|relationship to you)\b/;
// ---- never by rule ---------------------------------------------------------------------------------------------
const NOT_RECORDED=['start date','date available','available to start','availability date','when can you start','when could you start','earliest start',
 'notice period','weeks notice','current notice','non compete','noncompete','non solicit','nonsolicit','restrictive covenant','garden leave'];
/** Planned time off: the person's standing answer when they gave one, else never by rule. */
const TIME_OFF=['time off','paid time off','vacation','vacations','pto','planned leave','planned absence','planned absences','leave of absence','days off','day off'];
const OFF_DAYS=/\b(days?|weeks?) (scheduled |planned |booked |taken )?off\b/;
/** A check that a person is human, or a fact no record holds: never answered by rule, so the card stays the person's. */
function never(q,options,p){
 if(/\b\d+\s*(\+|-|x|×|\*|\/|plus|minus|times)\s*\d+\b/.test(q)||check.human(p.question)||check.challenge(p.question))return {rule:'never-bot-check',none:true};
 if(any(q,NOT_RECORDED))return {rule:'never-not-in-record',none:true};
 if(any(q,TIME_OFF)||OFF_DAYS.test(q))return plannedOff(q,options,p)||{rule:'never-not-in-record',none:true};
 return null;
}
const COUNT={a:1,an:1,one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10};
const N='(\\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten)',KINDS_OF_DAY='(?:(?:consecutive|straight|business|working|calendar) )*',UNIT='(days?|weeks?)';
const LONGER=new RegExp(`\\b(?:more than|over|longer than|in excess of|exceeding) ${N} ${KINDS_OF_DAY}${UNIT}\\b`),AT_LEAST=new RegExp(`\\b(?:at least|a minimum of|minimum of) ${N} ${KINDS_OF_DAY}${UNIT}\\b`);
const OR_MORE=new RegExp(`\\b${N} ?(\\+ ?)?${KINDS_OF_DAY}${UNIT}( or (?:more|longer))?\\b`,'g'),CONSECUTIVE=new RegExp(`\\b${N} (?:consecutive|straight) ${UNIT}\\b`);
const OR_MORE_FIRST=new RegExp(`\\b${N} or (?:more|longer) ${KINDS_OF_DAY}${UNIT}\\b`);
/**
 * @description The fewest days in a row a time-off question counts: "more than 3 consecutive days" is 4, "a week or more"
 * 7, "3+ days" 3; null when it names no run of days ("any planned time off in the next 3 months"). "In the next 120 days"
 * is a window, never a run. @param {string} q norm()ed words. @returns {number|null}
 */
function leastDays(q){
 const days=(count,unit)=>(/^\d+$/.test(count)?Number(count):COUNT[count])*(/^week/.test(unit)?7:1);
 let m=LONGER.exec(q);if(m)return days(m[1],m[2])+1;
 if((m=AT_LEAST.exec(q))||(m=OR_MORE_FIRST.exec(q))||(m=CONSECUTIVE.exec(q)))return days(m[1],m[2]);
 for(const found of q.matchAll(OR_MORE))if(found[2]||found[4])return days(found[1],found[3]);
 return null;
}
/**
 * @description Planned time off from the standing answer "Three or more consecutive days off planned": no answers any
 * time-off question that counts three days or more (or no run at all, "any planned time off"); yes answers one that counts
 * three days or fewer. A longer run than the answer says, a question that wants the dates, or time off for a reason
 * (religious, medical, parental, an accommodation) stays the person's. @returns {object|null}
 */
function plannedOff(q,options,p){
 const yes=truth(p.standing?.plannedTimeOff);
 if(yes===null||!yesNoAsked(q,options)||/\b(religio|accommodat|observance|medical|maternity|paternity|parental|disabilit)/.test(q))return null;
 if(yes&&!options.length&&DETAILS.test(q))return null;
 const days=leastDays(q);if(days!==null&&(yes?days>3:days<3))return null;
 return yesNo(options,yes,'standing-time-off');
}
// ---- relatives working at the employer -------------------------------------------------------------------------
const KIN=/\b(relatives?|family members?|members? of your (immediate )?family|immediate family|family relationship|related to (any|anyone|anybody|someone|somebody|an|a|another|other|current|any current|a current))\b|\b(spouse|domestic partner)\b/;
/** @description Whether the question means this employer: its name (without Inc, LLC and the like), "this company", "our office", "a current employee". @returns {boolean} */
function employerNamed(q,p){
 const want=orgWords(p.job?.company);if(want.length&&want.every(word=>has(q,word)))return true;
 return /\b(this|the|our) (company|organization|organisation|employer|firm|business|corporation|agency|institution|hospital|university|school|bank|office|offices)\b|\b(with|for|at) us\b|\b(work|works|working|employed) here\b|\b(current|existing) (employees?|staff|team members?)\b/.test(q);
}
/**
 * @description "Do you have any relatives currently working for X?", "Are you related to anyone employed by X?": the
 * standing answer Relatives working at the employer, for every employer. Any other question about relatives (relatives
 * somewhere else, no standing answer, a box that wants their names while the answer is yes) stays the person's: no later
 * rule reads it as office days or as the person's own past employment. @returns {object}
 */
/** A question that asks about the person too, or about more than who works there: never the relatives-at-the-employer answer alone. */
const THEMSELVES=/\b(do|have|are|were) you or (a|an|any|your)\b|\byou or (a|an|any|your) (close )?(relative|family)|\bfinancial interests?\b|\b(personal|business) relationships?\b|\bgovernment officials?\b/;
function relatives(q,options,p){
 if(!KIN.test(q))return null;
 const yes=truth(p.standing?.relativesAtEmployer),theirs={rule:'never-relatives-the-persons',none:true};
 if(yes===null||THEMSELVES.test(q)||!employerNamed(q,p)||!yesNoAsked(q,options)||yes&&!options.length&&DETAILS.test(q))return theirs;
 return yesNo(options,yes,'standing-relatives')||theirs;
}
// ---- consents --------------------------------------------------------------------------------------------------
const OPTIONAL=['sms','text message','text messages','texting','whatsapp','marketing','newsletter','promotional','talent community','talent network','talent pool',
 'future opportunities','future job opportunities','job alerts','job alert','recruiting emails','career updates'];
const CONSENTING=['consent','agree','opt in','opt out','subscribe','receive','sign up','join','contact me','would you like','permission','allow'];
/** @description Whether the question asks consent to record an interview, a call or a session: no standing answer settles it. */
const recordingAsked=q=>any(q,['record','recording','recorded'])&&any(q,['interview','call','consent','session','conversation']);
/**
 * Marketing, text-message, talent-community and WhatsApp consents that no standing answer settles (contactConsent), and every
 * recording consent: the person's to give ({none}), never a no chosen for them.
 */
function optionalConsent(q){
 if(!recordingAsked(q)&&!(any(q,CONSENTING)&&any(q,OPTIONAL)))return null;
 return {rule:'consent-not-given',none:true};
}
// ---- contact consents: the person's own standing answers -------------------------------------------------------
/** Text messages: "I agree to receive text messages", "consent to SMS", "text me about my application", "mobile updates". */
const SMS=/\b(sms|mms|texting|texts|text (message|messages|messaging|alert|alerts|update|updates|notification|notifications|reminder|reminders|me|you)|mobile (update|updates|alert|alerts|notification|notifications|message|messages)|(send|receive|get) (you |me )?a text)\b/;
const WHATSAPP=/\bwhatsapp\b/;
/**
 * Contact beyond this application, the standing answer Employers may contact me about other roles: a talent community, future
 * and other roles, the person's details kept for them, recruiters' outreach, job alerts, and the employer's newsletter or
 * marketing mail, which on an application form is its recruiting mail and often shares a sentence with its talent community.
 */
const OTHER_ROLES=/\btalent (community|communities|network|networks|pool|pools|pipeline)\b|\b(future|other) (job |career )?(opportunities|opportunity|openings|roles|positions|vacancies|jobs)\b|\bnew (job )?(opportunities|openings|jobs)\b|\bjob (alert|alerts|opportunities|openings)\b|\brecruit(er|ers|ing|ment) (emails?|outreach|updates?|communications?|newsletters?)\b|\brecruiters? (to )?(contact|reach)\b|\bcareer (updates?|news|newsletters?|alerts?)\b|\bkeep (my|your) (information|details|data|profile|resume|cv|application)\b|\bmarketing (emails?|e mails?|communications?|messages?|texts?|updates?|materials?|information|mail|mailings?|calls?|newsletters?|consent|opt in|preferences?)\b|\bnewsletters?\b|\bpromotional (emails?|offers?|communications?|messages?|materials?|texts?)\b/;
/** A short opt-in label that asks nothing in words: "Mobile updates", "SMS opt-in", "Text alerts", "WhatsApp updates". */
const OPT_IN_LABEL=/^(sms|text|text message|mobile|whatsapp)( message| messaging)? (updates?|alerts?|notifications?|reminders?|opt in)$/;
/** Asking to reach the person, beyond the optional consents' own words: "May we text you", "OK to contact", "keep me informed". */
const ASKS_CONTACT=/\b(may|can|could|should) (we|our (recruiters?|team|recruiting team|talent team)|recruiters?) (contact|reach|email|message|text|call|keep|send)\b|\b(ok|okay) (to|if we) (text|contact|message|email|call)\b|\b(be|being) (contacted|considered|kept|notified)\b|\bkeep me (informed|updated|posted|in mind)\b|\b(want|wish|like) to (receive|hear|be contacted|join|subscribe)\b|\binterested in (being contacted|being considered|hearing|receiving|joining|future|other)\b|\bplease (keep|add|contact|send|text|email|notify)\b|\bauthori[sz]e\b|\bsign me up\b|\btext me\b/;
/** Agreeing to more than the contact: terms, a privacy policy or notice, data processing, a background check, arbitration. */
const ALSO_AGREES=/\bterms\b|\bprivacy (policy|notice|statement)\b|\bdata processing\b|\bprocessing of (my |your )?personal (data|information)\b|\bbackground (check|checks|screening)\b|\barbitrat(e|ion)\b/;
/** A question about what happened or one that asks for words ("Have you joined our talent community?", "Which of these ..."): no consent. */
const NOT_CONSENT=/^(did|have|has|had|were|was|how|when|where|why|what|which|who)\b/;
/** Other ways to reach the person, which a consent may name beside WhatsApp: a phone call, e-mail. */
const OTHER_WAYS=/\b(phone|call|calls|email|emails|e mail|e mails)\b/;
/** A box for a number ("Mobile number (we may text you)"): never given a consent's yes or no. */
const NUMBER_BOX=/\b(number|phone|cell|handle)\b/;
/** @description Whether the person uses WhatsApp, from the standing answer WhatsApp: true, false, or null when it is blank. */
function usesWhatsapp(p){const words=norm(p.standing?.whatsapp);return words==='i use whatsapp'?true:words==='i dont use whatsapp'?false:null;}
/** @description No for a person without WhatsApp: the list's own words for it (I don't have WhatsApp, None, Not applicable), else its no. */
function noWhatsapp(options,rule){
 if(!options.length)return {answer:'No',rule};
 const at=pick(options,'i dont use whatsapp','i do not use whatsapp','i dont have whatsapp','i do not have whatsapp','none','not applicable','n a');
 if(at!==null)return {option:at,rule};
 const no=meaning(options,'no');return no===null?null:{option:no,rule};
}
/**
 * @description What the standing answers say to each contact a consent names: text messages (Text messages about my
 * applications), WhatsApp as the only way named (a no for a person without it, else their text-message answer: its messages are
 * text messages; beside text messages, a phone call or e-mail it refuses nothing), and other roles, talent communities and
 * marketing (Employers may contact me about other roles). A no to any part is a no, a yes needs every part, and a part with no
 * answer leaves it null. @returns {{yes:boolean|null,noApp:boolean}|null} null when it names none.
 */
function consentTruth(q,p){
 const s=p.standing||{},parts=[];let noApp=false;
 if(SMS.test(q))parts.push(truth(s.smsConsent));
 else if(WHATSAPP.test(q)&&!OTHER_WAYS.test(q)){const uses=usesWhatsapp(p);noApp=uses===false;parts.push(uses===null?null:uses&&truth(s.smsConsent));}
 if(OTHER_ROLES.test(q))parts.push(truth(s.contactConsent));
 if(!parts.length)return null;
 return {yes:parts.includes(false)?false:parts.every(part=>part===true)?true:null,noApp};
}
/**
 * @description Text-message, WhatsApp, talent-community, other-roles and marketing consents from the person's standing
 * answers. A consent with no standing answer for it is optionalConsent's, a no as before; a recording keeps its own rule; a
 * yes that would also agree to terms, a privacy policy or a background check needs the Attestations terms switch, and is
 * never given to a consent about a criminal record; a box for a number is never given one. @returns {object|null}
 */
function contactConsent(q,options,p){
 if(recordingAsked(q)||NOT_CONSENT.test(q)||!(any(q,CONSENTING)||ASKS_CONTACT.test(q)||OPT_IN_LABEL.test(q)))return null;
 if(!options.length&&NUMBER_BOX.test(q)&&!TERMS.test(q)&&!OWN_CONSENT.test(q)&&!asksYesNo(q,options,p.question))return null;
 const said=consentTruth(q,p),rule='standing-contact-consent';
 if(!said||said.yes===null||said.yes&&(CRIMINAL.test(q)||ALSO_AGREES.test(q)&&p.attest?.terms!==true))return null;
 if(!said.yes&&said.noApp)return noWhatsapp(options,rule);
 if(!options.length)return {answer:said.yes?'Yes':'No',rule};
 return said.yes?(yesNo(options,true,rule)||say(options,rule,'opt in','i agree','i consent','yes','agree','accept')):(yesNo(options,false,rule)||say(options,rule,'opt out','decline','no'));
}
/** "Do you use WhatsApp?", "Do you have a WhatsApp number?", "Are you on WhatsApp?". */
const USES_APP=/\b(do|does|did) you (currently )?(use|have)( a| an)? whatsapp\b|\bare you (on|using|available on|reachable on|active on) whatsapp\b/;
/** A box for the person's WhatsApp number or name: "WhatsApp number", "What is your WhatsApp number?", a bare "WhatsApp". */
const APP_NUMBER=/\bwhatsapp (number|phone|phone number|mobile|mobile number|contact|id|handle|account)\b|^whatsapp( optional)?$/;
/** "Preferred messaging app", "Which messaging app do you prefer?". */
const MESSAGING_APP=/\b(preferred|which|what) (messaging|chat|messenger) (app|apps|application|applications|platform|platforms|service)\b/;
/**
 * @description WhatsApp from the standing answer WhatsApp, for what is no consent: "Do you use WhatsApp?" (its yes or no); a
 * preferred messaging app's list, for a person without it, its None or Not applicable; a box for a WhatsApp number never typed
 * by rule (an optional one stays empty, a required one is the person's). With no standing answer, as before. @returns {object|null}
 */
function whatsapp(q,options,p){
 const uses=usesWhatsapp(p);if(uses===null)return null;
 if(USES_APP.test(q)&&asksYesNo(q,options,p.question))return uses?yesNo(options,true,'standing-whatsapp'):noWhatsapp(options,'standing-whatsapp');
 if(APP_NUMBER.test(q)&&!options.length)return {rule:'never-whatsapp-number',none:true};
 if(uses||!MESSAGING_APP.test(q)||!options.length)return null;
 const at=pick(options,'none','not applicable','n a');return at===null?null:{option:at,rule:'standing-whatsapp'};
}
const TERMS=/^(by (checking|clicking|selecting|submitting|signing)|i (consent|agree|acknowledge|certify|understand|hereby|have read|confirm|attest|accept)|i have (acknowledged|read|reviewed|understood|agreed|accepted)|do you (consent|agree|acknowledge|accept)|please (confirm|acknowledge|allow|read)|acknowledg|allow us to|consent|terms|privacy)/;
/** A short heading that names what to acknowledge ("AI Policy for Interviewers", "Applicant Privacy Notice", "Code of Conduct Agreement"); a question it is not. */
const POLICY_HEADING=/\b(policy|policies|notice|agreement|acknowledgement|acknowledgment|attestation|declaration)\b/;
const QUESTION_START=/^(do|does|did|are|is|was|were|have|has|had|will|would|can|could|should|what|which|who|when|where|why|how|please (list|describe|explain|provide|enter|tell|share))\b/;
/** An agreement the person may be bound by (an employment agreement, a confidentiality agreement or NDA): theirs to say, never acknowledged. */
const BOUND_BY=/\b(employment|confidentiality|non ?disclosure|separation|severance|consulting) agreements?\b|\bnda\b/;
const policyHeading=q=>q.split(' ').length<=7&&POLICY_HEADING.test(q)&&!QUESTION_START.test(q)&&!BOUND_BY.test(q);
/** An arbitration agreement, policy or program to acknowledge ("Mutual Arbitration Agreement", "Please review and acknowledge the arbitration agreement"). */
const ARBITRATION=/\barbitrat(e|ion)\b.*\b(agreement|policy|program|programme|acknowledg|agree|consent|accept|sign|read|review|understand)|\b(agreement|agree|consent|acknowledg|accept|sign|read|review|understand|mutual)\b.*\barbitrat(e|ion)\b/;
/** A conviction, a felony, a criminal record or an arrest: what no consent rule ever answers for the person. */
const CRIMINAL=/\b(convict|convicted|conviction|convictions|felony|felonies|misdemeanou?rs?|criminal|arrest|arrested|arrests|pleaded guilty|plead guilty|no contest)\b/;
/** Terms, privacy, acknowledgements and arbitration agreements: yes only when the person switched Attestations' terms on. */
function terms(q,options,p){
 const asked=TERMS.test(q)||ARBITRATION.test(q)||policyHeading(q)||any(q,['privacy policy','privacy notice','terms and conditions','terms of use','data processing','candidate privacy','acknowledgement','acknowledgment'])
  // "Processing of Personal Data": a heading of a few words, never a question about personal data.
  ||q.split(' ').length<=5&&!QUESTION_START.test(q)&&any(q,['personal data','personal information']);
 // "Please confirm you can work a hybrid schedule" asks about office days: the job's criteria answer it below.
 if(!asked||officeDays(q))return null;
 return attested(q,options,p);
}
/** @description The Attestations answer to a consent: never for a criminal record, never without the switch, else yes. */
function attested(q,options,p){
 if(CRIMINAL.test(q))return {rule:'never-criminal-record',none:true};
 if(p.attest?.terms!==true)return {rule:'consent-needs-attestation',none:true};
 const rule='consent-attested';
 return options.length?(yesNo(options,true,rule)||say(options,rule,'i agree','i consent','i acknowledge','i understand','agree','yes','acknowledge','confirm','accept')):{answer:'Yes',rule};
}
/** A consent in the question's own words: "By selecting 'Yes,' you acknowledge and consent to this verification." */
const OWN_CONSENT=/\bby (checking|clicking|selecting|choosing|submitting|signing|ticking|answering|marking)\b.{0,80}?\b(you|i) (hereby )?(acknowledge|consent|agree|authorize|authorise|certify|accept|confirm|understand|attest)\b/;
/**
 * @description A consent in the question's own words, under the Attestations switch like the other terms; asked last, so a
 * question the record answers keeps that answer. Never when the words also ask about a conviction, a felony, a criminal
 * record or an arrest. @returns {object|null}
 */
function ownConsent(q,options,p){return OWN_CONSENT.test(q)?attested(q,options,p):null;}
// ---- eligibility and identity ----------------------------------------------------------------------------------
const COUNTRIES={'united states':['United States','United States of America','USA','US','U.S.','U.S.A.','America'],'united kingdom':['United Kingdom','UK','Great Britain','Britain','England'],
 canada:['Canada'],australia:['Australia'],india:['India'],germany:['Germany'],ireland:['Ireland'],mexico:['Mexico'],france:['France'],'new zealand':['New Zealand'],
 netherlands:['Netherlands'],spain:['Spain'],brazil:['Brazil'],japan:['Japan'],singapore:['Singapore'],israel:['Israel'],poland:['Poland']};
/** @description A country's names, the person's own words first. @param {string} country @returns {string[]} */
function countryNames(country){
 const key=norm(country);if(!key)return [];
 const found=Object.entries(COUNTRIES).find(([name,list])=>name===key||list.some(word=>norm(word)===key));
 return found?[country,...found[1]]:[country];
}
/** @description Whether the question names a country that is not the person's. @returns {boolean} */
function otherCountry(q,p){
 const mine=new Set(countryNames(p.country).map(norm));
 return Object.values(COUNTRIES).some(list=>list.some(word=>norm(word).length>2&&has(q,word)&&!mine.has(norm(word))))&&!countryNames(p.country).some(word=>norm(word).length>2&&has(q,word));
}
const AUTHORIZED=/(authori[sz]ed|eligible|eligibility|legal(ly)? (right|able|permitted|entitled)|right to work|permitted to work|entitled to work)/;
/** An employer's help to keep or get the right to work: "require <Employer>'s support to maintain that authorization", immigration support. */
const SUPPORT=/\b(require|requires|need|needs|requiring)\b.*\b(support|assistance|help)\b.*\b(maintain|obtain|keep|extend|renew|continue)\b.*\b(authori[sz]ation|visa|work permit|immigration status)\b|\b(require|need)\b.*\bimmigration (related )?(support|assistance)\b/;
/** Work authorization as a heading of a few words: "U.S. WORK AUTHORIZATION", "U.S. Work Authorization Status". */
const authorizationHeading=q=>q.split(' ').length<=6&&/\bauthori[sz]ation\b/.test(q)&&any(q,['work','employment']);
function authorization(q,options,p){
 const sponsor=any(q,['sponsor','sponsorship','sponsored'])||SUPPORT.test(q),authorized=AUTHORIZED.test(q)&&any(q,['work','employment','employed']);
 if(sponsor&&authorized)return null;
 if(sponsor){const yes=truth(p.standing?.sponsorship);return yes===null?null:yesNo(options,yes,'eligibility-sponsorship');}
 if(!(authorized||authorizationHeading(q))||otherCountry(q,p))return null;
 const yes=truth(p.standing?.workAuthorization);if(yes===null)return null;
 // "U.S. Work Authorization Status" may list statuses, not a yes and a no: a citizen takes the citizen's.
 return yesNo(options,yes,'eligibility-authorized')||(yes&&options.length&&usCitizen(p)?say(options,'eligibility-authorized-status',...CITIZEN_WORDS):null);
}
/** A U.S. citizen's own status, as status lists word it. */
const CITIZEN_WORDS=['U.S. Citizen','US Citizen','United States Citizen','A United States citizen or national','Citizen'];
/** @description Whether the person's citizenship answer names the United States (null when they gave none). @returns {boolean|null} */
function usCitizen(p){
 const words=norm(p.standing?.citizenship);if(!words)return null;
 if(/^(no|none|not)\b/.test(words))return false;
 return any(words,['united states','u s','us','usa','american'])&&!any(words,['not a','non citizen','noncitizen']);
}
function citizenship(q,options,p){
 if(/\b(u s|us|united states|american) citizen|citizen of the (u s|us|united states|usa)\b/.test(q)){const yes=usCitizen(p);return yes===null?null:yesNo(options,yes,'eligibility-citizen');}
 if(!has(q,'citizenship')&&!/country (of|where you hold) citizenship/.test(q))return null;
 const own=p.standing?.citizenship;if(!own)return null;
 return say(options,'eligibility-citizenship',own,...(usCitizen(p)?['U.S. Citizen','US Citizen','United States Citizen','Citizen']:[]));
}
/** @description The country the person's citizenship answer names, by its names; none when it names no country Career knows. @returns {string[]} */
function citizenCountry(p){
 if(usCitizen(p)===true)return countryNames('United States');
 const words=norm(p.standing?.citizenship);if(!words||/^(no|none|not)\b/.test(words))return [];
 const found=Object.values(COUNTRIES).find(list=>list.some(word=>norm(word).length>2&&has(words,word)));
 return found?countryNames(found[0]):[];
}
/** "Passport Country", "Country of passport", "Passport issuing country": the country of the person's citizenship. */
function passport(q,options,p){
 if(!has(q,'passport')||!/\b(country|issued|issuing|nationality)\b/.test(q)||q.split(' ').length>8)return null;
 const names=citizenCountry(p);return names.length?say(options,'eligibility-passport',...names):null;
}
/** @description Whether a question takes a yes or a no: its options say both, or its words ask one (a long question whose ask comes last too). */
const asksYesNo=(q,options,raw)=>yesNoAsked(q,options)||!options.length&&/\?\s*$/.test(raw||'')&&/\b(are|were|do|did|have|has|can|could|will|would) you\b/.test(q);
/** The U.S. person statuses besides citizenship (8 U.S.C. 1324b(a)(3)): none of them is a U.S. citizen's. */
const STATUSES=/\bnon ?citizen nationals?\b|\bpermanent residen(t|ts|ce|cy)\b|\bgreen card\b|\blawful(ly)? (admitted )?(for )?permanent\b|\basyl(um|ee|ees)\b|\brefugees?\b/;
const US_PERSON=/\b(u s|us|united states) persons?\b|\bprotected individuals?\b|\bexport controls?\b|\bexport controlled\b|\bitar\b/;
/**
 * @description U.S. person questions for a person whose citizenship answer is the United States: "Are you a U.S. person?" (yes,
 * or the citizen's choice of a status list), an export-control list of protected individuals (the citizen's choice), and a
 * status that is not citizenship ("U.S. permanent resident (Green Card holder)", "Individual granted asylum in the U.S.", a
 * non-citizen national): no. Anyone else's status is theirs to give. @returns {object|null}
 */
function usPerson(q,options,p){
 if(usCitizen(p)!==true)return null;
 const statusList=options.some(option=>/\bcitizens?\b/.test(norm(option)));
 if(US_PERSON.test(q)){
  if(statusList)return say(options,'eligibility-us-person',...CITIZEN_WORDS);
  return asksYesNo(q,options,p.question)?yesNo(options,true,'eligibility-us-person'):null;
 }
 // A status named in a statement (a list's choice) or in "Are you a ...?", never in another question that mentions it.
 if(!STATUSES.test(q)||/\b(u s|us|united states|american) citizens?\b/.test(q)||QUESTION_START.test(q)&&!/^(are|were) you\b/.test(q))return null;
 return yesNo(options,false,'eligibility-us-status');
}
// ---- the person's own government service -----------------------------------------------------------------------
const GOV_SELF=/\b(employee|employees|employed|official|officials|officer|staffer) (of|by|with|in) (?:\w+ ){0,7}?(government|governmental)\b|\bgovernment (official|officials|employee|employees|worker|workers)\b|\bpublic (office|official|officials)\b|\bcivil (service|servant)\b|\b(worked|work|served|serve) (for|in) (the |a |an |any )?(u s |us |united states |federal |state |local |municipal )*government\b/;
/** A sanction, the person's own financial interest or a relationship: what no record holds ("<Employer> or its financial interests" is the employer's). */
const NOT_SERVICE=/\b(suspended|suspension|debarred|debarment|ineligible for (the )?award|excluded from)\b|\bfinancial interests? (in|with)\b|\b(your|you have|you hold|do you have)\b.{0,40}\bfinancial interests?\b|\b(personal|business|close|family) relationships?\b/;
/** A role whose employer or title may be governmental: a reason to leave the question to the person. */
const GOV_ORG=/\b(government|governmental|federal|department of|dept of|army|navy|air force|marine corps|marines|coast guard|space force|national guard|military|dod|agency|bureau|administration|commission|county|city of|state of|municipal|municipality|public|school district|ministry|parliament|congress|congressional|senate|house of representatives|white house|nasa|nih|cdc|fbi|cia|nsa|dhs|usps|postal service|veterans affairs|court|courts|judiciary|sheriff|police|fire department|legislature|legislative|embassy|consulate|united nations|university|college)\b/;
/**
 * @description The person's own government service: "Are you a current government official or were you one in the last five
 * years ...?", "Are you a current employee of the U.S. Federal Government who ...?", "Have you been an employee of a state,
 * local, or municipal government?", and a bare "CONFLICT OF INTEREST" heading: no, when the record has roles and none of them
 * looks governmental. A role that may be, a relative's service, a sanction or a financial interest stays the person's.
 * @returns {object|null}
 */
function government(q,options,p){
 const heading=/^conflicts? of interests?$/.test(q);
 if(!heading&&(!GOV_SELF.test(q)||!asksYesNo(q,options,p.question))||NOT_SERVICE.test(q))return null;
 const roles=(p.roles||[]).filter(role=>norm(role.org)||norm(role.title));
 if(!roles.length||roles.some(role=>GOV_ORG.test(norm(role.org+' '+role.title))))return null;
 return yesNo(options,false,'government-none-in-record');
}
/** @description Whether the record proves the person is 18 or older: a role or school dated 18 or more years ago. @returns {boolean} */
function adult(p){
 const year=Number(String(p.today||new Date().toISOString()).slice(0,4)),dates=[...(p.roles||[]).map(role=>role.start),...(p.education||[]).flatMap(school=>[school.start,school.end])];
 return dates.map(value=>Number(String(value??'').slice(0,4))).some(found=>found>=1900&&found<=year-18);
}
function age(q,options,p){
 if(!(/\b(18|eighteen)\b/.test(q)&&any(q,['age','older','years','old']))&&!any(q,['legal age','of legal age','legal working age']))return null;
 return adult(p)?yesNo(options,true,'eligibility-age'):null;
}
const LEVELS=['ts sci','top secret','secret','confidential','public trust','q clearance','l clearance','dod secret','interim secret'];
function clearance(q,options,p){
 if(!has(q,'clearance'))return null;
 const saved=(p.saved||[]).find(item=>has(norm(item.text),'clearance')&&norm(item.value));if(!saved)return null;
 const words=norm(saved.value),level=LEVELS.find(item=>has(words,item)),active=!!level&&!any(words,['inactive','expired','lapsed','none','no','not']);
 if(any(q,['level','which','type of','what type','what kind','highest'])||options.some(option=>LEVELS.some(item=>has(norm(option),item))))
  return say(options,'eligibility-clearance-level',saved.value,...(level?[level]:[]));
 if(any(q,['currently','active','hold','held','have','possess','current']))return yesNo(options,active,'eligibility-clearance');
 return active?yesNo(options,true,'eligibility-clearance'):null;
}
// ---- self-identification: only the person's own standing answers -----------------------------------------------
/** The self-identification choice a person makes on Saved answers to decline a question; a blank answer is never read as it. */
const PREFER_NOT='Prefer not to say';
/** @description Whether a standing answer is the person's own choice to decline. @param {*} value @returns {boolean} */
const choseNot=value=>norm(value)===norm(PREFER_NOT);
/**
 * @description The person's own decline, for a question whose standing answer they set to Prefer not to say: the form's
 * prefer-not option, or the decline in words for a box (the words Greenhouse's lists, which name their options only once
 * opened, decline with). Never for a blank answer. @param {string[]} options @returns {object|null}
 */
function preferNot(options){
 if(!options.length)return {answer:DECLINE_WORDS,rule:'selfid-prefer-not'};
 const at=meaning(options,'decline');return at===null?null:{option:at,rule:'selfid-prefer-not'};
}
/** @description say() over only the options `allowed` keeps (by their norm()ed words), so an option that says more than the person did is never taken. */
function sayAmong(options,allowed,rule,...words){
 if(!options.length)return say(options,rule,...words);
 const kept=options.map((option,at)=>[option,at]).filter(([option])=>allowed(norm(option)));
 const at=kept.length?pick(kept.map(([option])=>option),...words.filter(word=>typeof word==='string'&&word.trim())):null;
 return at===null?null:{option:kept[at][1],rule};
}
/**
 * @description A yes-or-no standing answer (Yes, No or Prefer not to say): the option that means it, else the list's own words
 * for it, the person's chosen decline, or nothing for a blank answer. @param {{yes?:string[],no?:string[]}} [words] @returns {object|null}
 */
function standingYesNo(options,value,rule,words={}){
 if(choseNot(value))return preferNot(options);
 const yes=truth(value);if(yes===null)return null;
 return yesNo(options,yes,rule)||(options.length?say(options,rule,...((yes?words.yes:words.no)||[])):null);
}
const VETERAN_WORDS={no:['I am not a protected veteran','I am not a veteran','Not a protected veteran']};
const HISPANIC_WORDS={yes:['Hispanic or Latino','Yes, Hispanic or Latino','Hispanic/Latino'],no:['Not Hispanic or Latino','No, not Hispanic or Latino']};
/** Needing an accommodation is not the disability status: the person's to answer. */
const ACCOMMODATION=/\baccommodat(e|es|ion|ions|ing)\b/;
const RACES={white:['White','White (Not Hispanic or Latino)','Caucasian'],'black or african american':['Black or African American','Black','African American'],asian:['Asian'],
 'american indian or alaska native':['American Indian or Alaska Native','American Indian','Native American'],'native hawaiian or other pacific islander':['Native Hawaiian or Other Pacific Islander','Native Hawaiian','Pacific Islander'],
 'two or more races':['Two or More Races','Two or more','Multiracial']};
/** A choice that says only whether the person is Hispanic or Latino ("Hispanic or Latino", "Not Hispanic or Latino"), never a race. */
const HISPANIC_ONLY=/^((yes|no|not|non|no not|yes i am|no i am not|i am|i am not) )?(hispanic|latino|latina|latinx)( (or |and )?(hispanic|latino|latina|latinx))*$/;
/** A race that is also "not Hispanic or Latino" ("White (Not Hispanic or Latino)"): only for a person whose Hispanic or Latino answer is No. */
const NOT_HISPANIC=/\b(not|non) hispanic\b/;
/** @description Race (a combined list's Hispanic or Latino choice for a person who said yes to it), else the person's chosen decline, else nothing. */
function race(options,s){
 // "Ethnicity" whose choices are only Hispanic or Latino and not (never a race's): the Hispanic or Latino answer.
 const chosen=options.filter(option=>polarity(option)!=='decline');
 if(chosen.length&&chosen.every(option=>HISPANIC_ONLY.test(norm(option))))return standingYesNo(options,s.hispanicLatino,'selfid-hispanic',HISPANIC_WORDS);
 if(choseNot(s.race))return preferNot(options);
 if(truth(s.hispanicLatino)===true&&options.length){const found=say(options,'selfid-hispanic','Hispanic or Latino','Hispanic','Latino');if(found)return found;}
 const words=RACES[norm(s.race)],notHispanic=truth(s.hispanicLatino)===false;if(!words)return null;
 const fits=option=>notHispanic||!NOT_HISPANIC.test(option);
 return sayAmong(options,fits,'selfid-race',...words.filter(word=>fits(norm(word))));
}
/** The sex a person was assigned at birth: their gender answer only when they said they are not transgender. */
const AT_BIRTH=/\b(assigned at birth|at birth|birth sex|biological sex|legal sex)\b/;
function gender(q,options,s){
 if(choseNot(s.gender))return preferNot(options);
 const words={male:['Male','Man'],female:['Female','Woman']}[norm(s.gender)],trans=truth(s.transgender);
 if(!words||AT_BIRTH.test(q)&&trans!==false)return null;
 // "Transgender man" only for a person who said they are transgender.
 return sayAmong(options,option=>trans===true||!/\btrans(gender)?\b/.test(option),'selfid-gender',...words);
}
/** Identities a question may name beside transgender ("Are you transgender or non-binary?"): a no to transgender says nothing of them. */
const BESIDE_TRANS=/\b(non ?binary|genderqueer|gender (non ?conforming|nonconforming|diverse|expansive|fluid|queer)|two spirit|agender|intersex)\b/;
/** "Do you identify as transgender?", "Are you a person of transgender experience?", "I identify as transgender:". */
function transgender(q,options,s){
 if(!ownIdentity(q))return null;
 if(choseNot(s.transgender))return preferNot(options);
 const yes=truth(s.transgender);if(yes===null||!yes&&BESIDE_TRANS.test(q))return null;
 // "Do you identify as cisgender?" asks the opposite.
 const said=/\bcisgender\b/.test(q)&&!/\btransgender\b/.test(q)?!yes:yes;
 return yesNo(options,said,'selfid-transgender')||(options.length&&said===yes?say(options,'selfid-transgender',...(yes?['Transgender','I am transgender']:['Cisgender','I am not transgender','Not transgender'])):null);
}
const ORIENTATION=/\bsexual orientation\b|\bsexuality\b|\b(heterosexual|homosexual|bisexual|asexual|pansexual|gay|lesbian)\b/;
/** Orientations a list may name besides the four Saved answers offers: "Another orientation" may be one of them, so only the person can say. */
const MORE_ORIENTATIONS=/\b(asexual|pansexual|queer|questioning|demisexual|aromantic|two spirit)\b/;
/** Each Sexual orientation answer as lists word it, best first; the first is the words a box takes. Gay or Lesbian takes only a list's combined choice. */
const ORIENTATIONS={'heterosexual straight':['Heterosexual','Heterosexual or straight','Heterosexual/Straight','Straight/Heterosexual','Straight'],
 'gay or lesbian':['Gay or Lesbian','Gay/Lesbian','Lesbian or Gay','Gay and Lesbian','Lesbian/Gay'],bisexual:['Bisexual'],
 'another orientation':['Another sexual orientation','Another orientation','A sexual orientation not listed','Not listed','Something else','Other']};
/** An option that negates the words it holds ("Non-heterosexual"): never the person's answer. */
const NEGATES=/\b(non|not|never|other than)\b/;
/** "What sexual orientation do you most closely identify with?", "Sexual orientation": the person's own answer as the list words it. */
function orientation(q,options,s){
 // A question that only names an orientation ("Do you identify as gay?") asks more than the list Saved answers keeps.
 if(!/\b(sexual orientation|sexuality|orientation)\b/.test(q))return null;
 if(choseNot(s.sexualOrientation))return preferNot(options);
 const mine=norm(s.sexualOrientation),words=ORIENTATIONS[mine],another=mine==='another orientation';if(!words)return null;
 if(!options.length)return another?null:{answer:words[0],rule:'selfid-orientation'};
 if(another)return options.some(option=>MORE_ORIENTATIONS.test(norm(option)))?null:say(options,'selfid-orientation',...words);
 return sayAmong(options,option=>!NEGATES.test(option),'selfid-orientation',...words);
}
/** A pronoun set as a check box's own label (Lever: "He/him", "She/her", "They/them") and Lever's "Use name only". */
const PRONOUN_SET=/^(he|she|they|ze|xe|zie|ey|fae)( (him|his|her|hers|them|their|theirs|they|she|he|zir|zirs|hir|hirs|xem|xyr|em|eir|faer))+$/;
const NAME_ONLY=/^(use (my )?name only|name only|no pronouns)$/;
/** "What pronouns would you like our team to use when addressing you?", "Preferred Pronouns", and Lever's check boxes, one set each. */
function pronouns(q,options,s){
 const mine=norm(s.pronouns);if(!mine)return null;
 if(PRONOUN_SET.test(q)||NAME_ONLY.test(q)){
  // One check box of the list: ticked when it is the person's own set, left otherwise (and for Prefer not to say).
  if(options.length&&!yesNoAsked(q,options))return null;
  return yesNo(options,!choseNot(s.pronouns)&&(q===mine||q.startsWith(mine+' ')),'selfid-pronouns');
 }
 // "Preferred name and pronouns": the name is the person's to give; "Do you use gender-neutral pronouns ...?" is no pronouns question.
 if(has(q,'name')||yesNoAsked(q,options))return null;
 if(choseNot(s.pronouns))return preferNot(options);
 return options.length?sayAmong(options,option=>!NEGATES.test(option),'selfid-pronouns',s.pronouns):{answer:s.pronouns,rule:'selfid-pronouns'};
}
/** "Do you identify as a member of the LGBTQ+ community?": yes from either answer that says so, no only when both say no. */
function lgbtq(q,options,s){
 if(!ownIdentity(q))return null;
 const mine=norm(s.sexualOrientation),trans=truth(s.transgender);
 if(['gay or lesbian','bisexual'].includes(mine)||trans===true)return yesNo(options,true,'selfid-lgbtq');
 if(choseNot(s.sexualOrientation)||choseNot(s.transgender))return preferNot(options);
 return mine==='heterosexual straight'&&trans===false?yesNo(options,false,'selfid-lgbtq'):null;
}
/** Words that ask the person's own identity: "Do you identify as ...", "Are you a person of transgender experience?", "a member of". */
const OWN_IDENTITY=/\b(identify|identifies|identity|are you|i am|consider yourself|describe yourself|member of|part of|belong to|person of)\b/;
/** @description Whether a question asks the person's own identity, in those words or as a heading of three words or fewer ("Transgender"). */
const ownIdentity=q=>OWN_IDENTITY.test(q)||q.split(' ').length<=3;
/**
 * A question about the person's work with a group, never their own identity: "Have you worked with veterans?", "Tell us about
 * supporting LGBTQ+ colleagues". Never the words of a standard self-identification form ("Please tell us your gender identity",
 * "... Office of Federal Contract Compliance Programs ... Do you have a disability?").
 */
const ABOUT_WORK=/\b(experience (with|in|supporting|working|serving)|worked (with|on|in|alongside)|working (with|on|alongside)|work with|supported|supporting|advocacy|advocate for|initiatives?|organi[sz]ations? (that|which|for|serving)|resource groups?|nonprofits?|volunteer(ed|ing)?|clients|patients|customers|students|populations?|colleagues|coworkers)\b/;
/** @description Which self-identification question this is, by its words, the most specific first; null for none. @returns {string|null} */
function selfIdKind(q,options){
 // "LGBT2QIA+" is one word once folded: any word that begins lgbt.
 if(/(^| )lgbt|\bqueer community\b/.test(q))return 'lgbtq';
 if(/\b(transgender|cisgender)\b|\bidentify as trans\b/.test(q))return 'transgender';
 if(ORIENTATION.test(q)||has(q,'orientation')&&options.some(option=>ORIENTATION.test(norm(option))))return 'orientation';
 if(any(q,['pronoun','pronouns'])||PRONOUN_SET.test(q)||NAME_ONLY.test(q))return 'pronouns';
 if(any(q,['veteran','veterans']))return 'veteran';
 if(any(q,['disability','disabilities','disabled']))return 'disability';
 if(any(q,['race','races','racial'])||any(q,['ethnicity','ethnicities','ethnic'])&&!any(q,['hispanic','latino','latina','latinx']))return 'race';
 if(any(q,['hispanic','latino','latina','latinx','latine']))return 'hispanic';
 return has(q,'gender')||has(q,'sex')&&!has(q,'sexual')?'gender':null;
}
const SELF_ID={lgbtq,transgender,orientation,pronouns,gender,race:(q,options,s)=>race(options,s),
 veteran:(q,options,s)=>standingYesNo(options,s.veteranStatus,'selfid-veteran',VETERAN_WORDS),
 disability:(q,options,s)=>ACCOMMODATION.test(q)?null:standingYesNo(options,s.disabilityStatus,'selfid-disability'),
 hispanic:(q,options,s)=>standingYesNo(options,s.hispanicLatino,'selfid-hispanic',HISPANIC_WORDS)};
/**
 * @description Self-identification from the person's own standing answers only (Saved answers): the option that says their
 * answer, the form's prefer-not option only when they chose Prefer not to say, and nothing else. A question no standing answer
 * of theirs settles stays theirs ({none}), so no later rule answers it either. @returns {object|null}
 */
function selfId(q,options,p){
 const kind=selfIdKind(q,options);if(!kind)return null;
 // "Have you worked with veterans?" names a group, not the person: theirs, and no later rule answers it either.
 if(ABOUT_WORK.test(q))return {rule:'selfid-not-identity',none:true};
 return SELF_ID[kind](q,options,p.standing||{})||{rule:'selfid-not-given',none:true};
}
// ---- location and work pattern ---------------------------------------------------------------------------------
const ZONES={eastern:['CT','DE','DC','GA','ME','MD','MA','NH','NJ','NY','NC','OH','PA','RI','SC','VT','VA','WV'],central:['AL','AR','IL','IA','LA','MN','MS','MO','OK','WI'],
 mountain:['AZ','CO','MT','NM','UT','WY'],pacific:['CA','NV','WA'],hawaii:['HI'],alaska:['AK']};
const ZONE_WORDS={eastern:['Eastern Time (ET)','Eastern','EST','ET','US/Eastern','America/New_York'],central:['Central Time (CT)','Central','CST','CT','US/Central','America/Chicago'],
 mountain:['Mountain Time (MT)','Mountain','MST','MT','US/Mountain','America/Denver'],pacific:['Pacific Time (PT)','Pacific','PST','PT','US/Pacific','America/Los_Angeles'],
 hawaii:['Hawaii Time (HT)','Hawaii','HST','Pacific/Honolulu'],alaska:['Alaska Time (AKT)','Alaska','AKST','America/Anchorage']};
/** @description The person's time zone: a saved answer about it, else the one zone their US state lies in (none for a state split between two). */
function zoneOf(p){
 const saved=(p.saved||[]).find(item=>any(norm(item.text),['time zone','timezone'])&&norm(item.value));if(saved)return [saved.value];
 if(usCountry(p)===false)return [];
 const abbrev=String(p.stateAbbrev||'').toUpperCase(),zone=Object.keys(ZONES).find(name=>ZONES[name].includes(abbrev));
 return zone?ZONE_WORDS[zone]:[];
}
/** @description Whether the person lives in the United States (null when the record does not say). */
function usCountry(p){const words=norm(p.country);return words?countryNames('United States').some(name=>norm(name)===words):null;}
/** @description Whether the job is within the person's Matching area (null when either distance or radius is unknown). */
/**
 * @description Whether the job is within the person's Matching area: its distance, else (a remote posting has no trip to make)
 * the miles to the posting's own place, where its office is; null when either distance or radius is unknown.
 */
function nearJob(p){
 const radius=p.home?.radiusMiles,miles=Number.isFinite(p.job?.distanceMiles)?p.job.distanceMiles:p.job?.officeMiles;
 return Number.isFinite(miles)&&Number.isFinite(radius)?miles<=radius:null;
}
const OFFICE=/\boffice\b|on ?site|in ?person|hybrid|days (a|per) week|\bhq\b|headquarters|anchor day|commut/;
/** Office days named as such: "Hybrid schedule", "In-office days", "3 days a week in the office". */
const OFFICE_DAYS=/\bhybrid (work )?(schedule|model|arrangement|setup|policy)\b|\bin office (days?|schedule|requirement|attendance|presence)\b|\bdays? (in|at) (the |our |an )?office\b|\boffice days?\b|\b(on ?site|in person) (days?|schedule|requirement|attendance)\b/;
/** @description Whether the question is about the job's office days. @param {string} q norm()ed words. @returns {boolean} */
const officeDays=q=>OFFICE_DAYS.test(q)||OFFICE.test(q)&&/\bdays? (a|per|each) week\b/.test(q);
/** "Our interviews require you to be on video. Can you confirm that you can keep your camera on for the entire duration of the interview?": no record holds it, so it is the person's. */
function camera(q,options,p){
 if(!any(q,['interview','interviews'])||!/\b(camera|cameras|webcam|video)\b/.test(q)||any(q,['record','recording','recorded']))return null;
 return asksYesNo(q,options,p.question)||/\b(can|could|will|would|are) you\b/.test(q)?{rule:'never-interview-camera',none:true}:null;
}
/** The standing answer Travel for work as a share of the time: None is 0, "Up to 25%" is 25; null when it is blank. */
function allowance(p){
 const words=norm(p.standing?.travel);if(!words)return null;
 if(/^(none|no|no travel|0)\b/.test(words))return 0;
 const found=/(\d{1,3})/.exec(words);return found?Math.min(100,Number(found[1])):null;
}
/** A short, bounded visit: the first week, onboarding, an orientation, an occasional or yearly gathering. */
const SHORT_VISIT=/\bfirst (week|day|days|two days|few days)\b|\bonboarding\b|\borientation\b|\boccasional(ly)?\b|\b(once|twice) (a|per) (quarter|year)\b|\bquarterly\b|\bannual(ly)?\b|\boff ?sites?\b/;
/**
 * @description Travel under the person's standing answer Travel for work: a question that names a share of the time ("up to
 * 50% travel") is a yes when the allowance covers it and a no when it does not; a first week or another short visit ("join us
 * in person for their first week") is a yes for any allowance but None. Travel with neither, or no allowance set, is theirs.
 * @returns {object|null}
 */
function travel(q,options,p){
 if(!/\btravel(s|ed|ing|ling)?\b/.test(q)&&!/\bjoin us in person\b/.test(q))return null;
 const allowed=allowance(p);if(allowed===null)return null;
 // The share must be travel's own ("up to 50% travel", "travel up to 25%"), never "100% remote".
 const share=/(\d{1,3}) ?(?:%|percent)[^.?!]{0,20}\btravel|\btravel[^.?!]{0,30}?(\d{1,3}) ?(?:%|percent)/i.exec(p.question||''),wanted=share?Number(share[1]||share[2]):SHORT_VISIT.test(q)?1:null;
 if(wanted===null)return null;
 const yes=wanted<=allowed;
 return options.length?yesNo(options,yes,'travel-allowance'):{answer:yes?'Yes':'No',rule:'travel-allowance'};
}
/** "Are you available to attend an in-person interview if requested": no record holds it, so it is the person's. Asked before office days, which it is not. */
function interview(q,options){
 if(!any(q,['interview','interviews'])||!/\bin ?person\b|\bon ?site\b|\bface to face\b|\bin (the |our )?office\b/.test(q))return null;
 if(!any(q,['available','able','willing','attend','open','come in','can you','could you','would you'])||!yesNoAsked(q,options))return null;
 return {rule:'never-interview-availability',none:true};
}
/** Help with a move: "Do you require relocation assistance?", a relocation package. */
const MOVE_HELP=/\brelocation (assistance|support|package|packages|benefits?|expenses?|reimbursement|bonus|stipend|help)\b|\b(assistance|support|help) (with|for) (your |a )?relocation\b/;
/**
 * @description Relocation, office days and "within N miles", by the person's Matching area. A job within it is a yes to
 * relocating and to office days, one outside it a no. Relocation assistance is a no, and so is relocating for a job whose
 * distance is not known, for a person with a Matching area: Career's Matching rules never take a job that means moving.
 * @returns {object|null}
 */
function workPattern(q,options,p){
 // "Do you have experience with ... office systems?" asks about the person's work, never the job's office days.
 if(/\b(experience|familiar|familiarity|knowledge|proficient|proficiency)\b/.test(q))return null;
 const miles=/live within (\d+) ?miles|within (\d+) ?miles of/.exec(q);
 if(miles){const limit=Number(miles[1]||miles[2]),d=p.job?.distanceMiles;return Number.isFinite(d)?yesNo(options,d<=limit,'location-within-miles'):null;}
 // "Holder of public office", "the Office of Personnel Management": an office that is no place to work from.
 const place=q.replace(/\b(public|elected|political|government|governmental) office\b|\boffice (of|holder|holders)\b/g,' ');
 const relocate=/relocat|\b(move|moving) to\b/.test(q),office=OFFICE.test(place)&&(any(q,['willing','able','available','open','comfortable','agree','can you','are you','do you'])||officeDays(place));
 if(!relocate&&!office)return null;
 if(relocate&&MOVE_HELP.test(q))return p.home?yesNo(options,false,'location-relocation-assistance'):null;
 const near=nearJob(p);
 if(near===null)return relocate&&p.home?yesNo(options,false,'location-relocation'):null;
 return yesNo(options,near,relocate?'location-relocation':'location-office');
}
function stateRule(q,options,p){
 if(/reside in any of the following states|live in any of the following states|resident of any of the following states|located in any of the following states/.test(q)){
  if(!p.state)return null;
  const named=has(q,p.state)||(p.stateAbbrev&&new RegExp('(^|[\\s,(/])'+p.stateAbbrev.toUpperCase()+'([\\s,)./]|$)').test(p.question||''));
  return yesNo(options,named,'location-states-listed');
 }
 if(['state','state of residence','state province','state or province','what state do you live in','which state do you live in','what state do you reside in','state region'].includes(q))
  return say(options,'location-state',p.state,p.stateAbbrev);
 // "Which state or province do you currently live in?", "In which U.S. state do you reside?"
 if(/^(in )?(which|what) (u s |us |united states )?(state|province|state or province|state province|state or territory)( or (canadian )?(province|territory))? (do|did) you (currently )?(live|reside)( in)?$/.test(q))
  return say(options,'location-state',p.state,p.stateAbbrev);
 return null;
}
/**
 * "Province or Territory" with listed choices: the record's own state or province when the list holds it, else, for a
 * person whose record says they live outside Canada, the list's "Not applicable" or "Outside Canada". @returns {object|null}
 */
function province(q,options,p){
 if(!options.length||!/\bprovinces?\b/.test(q)||q.split(' ').length>8)return null;
 const listed=p.state?say(options,'location-province',p.state,p.stateAbbrev):null;if(listed)return listed;
 const home=norm(p.country);if(!home||countryNames('Canada').some(name=>norm(name)===home))return null;
 return say(options,'location-province-outside','outside canada','outside of canada','not applicable','n a','not in canada','i do not live in canada','i live outside canada');
}
const SANCTIONED=['cuba','iran','north korea','syria','crimea','donetsk','luhansk','zaporizhzhia','kherson','sudan','belarus','russia','venezuela'];
/** Words that make a sanctioned country's name a statement about where the person belongs or lives. */
const BELONGS=/\b(citizen|citizens|citizenship|resident|residents|residency|residence|reside|resides|residing|national|nationals|nationality|live|lives|living|located|ordinarily)\b/;
/**
 * @description A question or a list's statement that the person is a citizen, resident or national of a sanctioned country
 * ("Are you a citizen or resident of any of the following countries: Cuba, Iran ...?", "Ordinarily a resident of Russia or
 * Belarus and not willing to relocate for a role", "Individual granted citizenship in a country other than Cuba, Iran ..."):
 * no, unless the person's own country or citizenship is one of them (then theirs). Asked before relocation. @returns {object|null}
 */
function sanctioned(q,options,p){
 const listed=/(citizen|resident|national) of any of the following countries|following (sanctioned|embargoed) countries/.test(q);
 if(!listed&&!(SANCTIONED.some(name=>has(q,name))&&BELONGS.test(q)))return null;
 const mine=[p.country,p.standing?.citizenship].map(norm).filter(Boolean);
 if(!mine.length||SANCTIONED.some(name=>mine.some(own=>has(own,name))))return null;
 return options.length?(yesNo(options,false,'location-sanctioned')||say(options,'location-sanctioned','none of the above','none','i am not','no')):{answer:'No',rule:'location-sanctioned'};
}
/** The country the person lives in: "What country are you based in?", "Please choose the country in which you are located.", "Country of Residence". */
const RESIDENCE=/(which|what) country (do you (currently )?(live|reside|work)|are you (currently )?(based|located|living|residing|working|applying))|country (in which|where) you (are )?(currently )?(located|based|live|reside|residing|living)|country of (current )?(residence|location)|country you (live|reside|are located|are based) in|applying from which country|current country( of residence)?|^(your )?country( region)?$|^(choose|select) (the |your )?country$/;
function countryRule(q,options,p){
 if(RESIDENCE.test(q)&&!any(q,['code','dial','phone','calling','citizenship','citizen','passport','birth','born','nationality']))return say(options,'location-country',...countryNames(p.country));
 if(/time ?zones?/.test(q))return yesNoAsked(q,options)?inZone(q,options,p):say(options,'location-time-zone',...zoneOf(p));
 return null;
}
/** Where a yes-or-no time-zone question puts the person: the countries each region holds, then the US zones by name. */
const AREAS=[[/\b(americas|american)\b/,['united states','canada','mexico','brazil']],[/\bnorth americ(a|an)\b/,['united states','canada','mexico']],
 [/\b(latin|south) americ(a|an)\b/,['mexico','brazil']],[/\b(us|u s|usa|united states)( based)? time ?zones?\b/,['united states']],
 [/\b(europe|european|eu|cet|cest)\b/,['united kingdom','ireland','germany','france','netherlands','spain','poland']],
 [/\bemea\b/,['united kingdom','ireland','germany','france','netherlands','spain','poland','israel']],[/\b(uk|united kingdom|british|gmt|bst)\b/,['united kingdom']],
 [/\b(asia|asian)\b/,['india','japan','singapore']],[/\b(apac|asia pacific)\b/,['india','japan','singapore','australia','new zealand']]];
const US_ZONES=[['eastern',/\b(eastern|est|edt)\b/],['central',/\b(central|cst|cdt)\b/],['mountain',/\b(mountain|mst|mdt)\b/],['pacific',/\b(pacific|pst|pdt)\b/],['alaska',/\b(alaska|akst)\b/],['hawaii',/\b(hawaii|hst)\b/]];
/** @description The person's country as COUNTRIES names it; a record with no country but a US state is in the United States, as zoneOf reads it. */
function countryKey(p){
 const home=norm(p.country);
 if(home)return Object.entries(COUNTRIES).find(([name,list])=>name===home||list.some(word=>norm(word)===home))?.[0]||null;
 return Object.values(ZONES).some(states=>states.includes(String(p.stateAbbrev||'').toUpperCase()))?'united states':null;
}
/** @description The US zone the person is in, by name (a saved time-zone answer, else their state's one zone), or null. */
function myZone(p){const words=norm(zoneOf(p)[0]);return US_ZONES.find(([name,pattern])=>has(words,name)||pattern.test(words))?.[0]||null;}
/**
 * @description "Are you in an Americas time zone?": yes for a person whose record puts them in a country of that region (or
 * the US zone named), no when it puts them elsewhere; null when the record does not say, or when the question asks
 * whether they would work another zone's hours. @returns {object|null}
 */
function inZone(q,options,p){
 if(any(q,['able','willing','comfortable','available','flexible','overlap','hours','support']))return null;
 const words=q.replace(/\basia pacific\b/g,'apac'),zones=US_ZONES.filter(([,pattern])=>pattern.test(words)).map(([name])=>name);
 if(zones.length){const mine=myZone(p);return mine?yesNo(options,zones.includes(mine),'location-time-zone-yes-no'):null;}
 const areas=AREAS.filter(([pattern])=>pattern.test(words)),home=countryKey(p);if(!areas.length||!home)return null;
 const inside=areas.some(([,countries])=>countries.includes(home));
 // A "US time zone" or "UK time" is a zone, not a country: a person in Toronto keeps US Eastern time, so outside it only they can say.
 if(!inside&&areas.every(([,countries])=>countries.length===1))return null;
 return yesNo(options,inside,'location-time-zone-yes-no');
}
/** The city alone, asked by name: "City", "City of residence", "Current city". */
const CITY=new Set(['city','current city','home city','your city','city town','town city','town or city','city or town','residence city','city of residence']);
/** The place the person works from, asked as a city and its state: "Can you please confirm your working location? City and State". */
const CITY_STATE=/\bcity (and|or|,)? ?state\b|\bcity state\b/;
function whereFrom(q,options,p){
 if(CITY.has(q))return options.length?say(options,'location-city',p.city):p.city?{answer:p.city,rule:'location-city'}:null;
 if(/\b(working|work) location\b/.test(q)&&CITY_STATE.test(q)&&!options.length)return p.city&&p.state?{answer:`${p.city}, ${p.state}`,rule:'location-where'}:null;
 if(!/where (do|will|would) you (intend to |plan (on|to) )?(work|be working|be located)|from where do you|current location|where are you (currently )?(located|based)|plan on working from|working from|city of residence|what city/.test(q)
   &&!(options.length&&any(q,['located in','geograph','reside in','based in','region'])))return null;
 if(options.length)return say(options,'location-where',p.city&&p.state?`${p.city}, ${p.state}`:'',p.city&&p.stateAbbrev?`${p.city}, ${p.stateAbbrev}`:'',p.state,...countryNames(p.country),...regionsOf(p));
 const place=[p.city,p.state,p.country].filter(Boolean).join(', ');return place?{answer:place,rule:'location-where'}:null;
}
/** @description The regions a location list may name that hold the person's own country (North America, the Americas); none for a country elsewhere or unknown. */
function regionsOf(p){
 const home=countryKey(p);
 return ['united states','canada','mexico'].includes(home)?['north america','americas']:home==='brazil'?['americas','south america','latin america']:[];
}
// ---- education: the record's highest degree --------------------------------------------------------------------
/** A degree's level by its words: 5 a doctorate, 4 a master's, 3 a bachelor's, 2 an associate's, 1 a high school diploma. */
const DEGREE_LEVELS=[[5,/\b(ph ?d|dphil|doctor|doctorate|doctoral|ed ?d|dba|m ?d|j ?d|juris doctor)\b/],[4,/\b(master|masters|m ?b ?a|m ?s|m ?a|m ?sc|m ?eng|mph|mfa|m ?ed|mpa|mpp|llm)\b/],
 [3,/\b(bachelor|bachelors|b ?a|b ?s|b ?sc|b ?eng|bba|bfa|bsba)\b/],[2,/\b(associate|associates|a ?a|a ?s|aas)\b/],[1,/\b(high school|ged|secondary school)\b/]];
/** How lists word each level, best first. */
const LEVEL_WORDS={5:['Doctorate','Doctoral Degree','Doctorate Degree','PhD','Doctor'],4:["Master's Degree","Master's","Masters Degree","Masters",'Master'],
 3:["Bachelor's Degree","Bachelor's","Bachelors Degree","Bachelors",'Bachelor'],2:["Associate's Degree","Associate's","Associates Degree",'Associate Degree','Associates','Associate'],
 1:['High School Diploma','High School','GED']};
const MONTH_NAMES=['January','February','March','April','May','June','July','August','September','October','November','December'];
/** @description The record's highest degree (its level, then its latest end), with its level; null with no education. @returns {object|null} */
function highest(p){
 const level=school=>DEGREE_LEVELS.find(([,words])=>words.test(norm(school.degree)))?.[0]||0,year=school=>Number(String(school.end??'').slice(0,4))||0;
 const list=(p.education||[]).filter(school=>school&&(norm(school.school)||norm(school.degree))).map(school=>({...school,level:level(school)}));
 return list.sort((a,b)=>b.level-a.level||year(b)-year(a))[0]||null;
}
/** @description A degree's field: as recorded, else the words after "in" ("Bachelor of Science in Accounting"); '' when neither. */
const fieldOf=school=>String(school.field||'').trim()||(/\bin\s+([^,(]{2,80})$/i.exec(String(school.degree||''))?.[1]||'').trim();
const SCHOOL_Q=new Set(['school','school name','name of school','school university','university','college','institution','school or university','university or college',
 'college or university','name of institution','institution name','educational institution','university name','college name']);
const DEGREE_Q=new Set(['degree','degree type','type of degree','degree earned','degree obtained','degree name','degree received']);
const FIELD_Q=new Set(['discipline','field of study','major','area of study','concentration','major field of study','field of study major','major field','major discipline']);
const END_MONTH_Q=new Set(['end date month','end month','graduation month','month of graduation','graduation date month']);
const END_YEAR_Q=new Set(['end date year','end year','graduation year','year of graduation','graduation date year','year graduated']);
/**
 * An end date in the words an Employment block asks it with too (Greenhouse: "End date month", "End date year"): education's
 * only inside an Education block (settleEducation), never alone. Coinbase's form, 2026-11-29: its Employment block's "End
 * date year" took the graduation year, though its Education block asks no dates.
 */
const SHARED_END=new Set(['end date month','end month','end date year','end year']);
const HIGHEST_Q=/\bhighest (level of )?(education|degree|educational|schooling|qualification)\b|\b(education|educational) level\b|\blevel of education\b/;
/** Which school the person attended, asked as a question: "What college/university did you attend?". */
const ATTENDED_Q=/^(what|which) (college|university|school|institution|college or university|university or college|college university|university college)( did you| have you| do you)? (attend|attended|graduate from|graduated from|go to|study at)\b/;
/** A start date in an Education block's words (Greenhouse: "Start date month", "Start date year"): education's only inside that block. */
const START_MONTH_Q=new Set(['start date month','start month']),START_YEAR_Q=new Set(['start date year','start year']);
/**
 * @description Education from the record's highest degree (one entry asked: the highest): "School", "Degree", "Discipline",
 * "End date month" (only where the record holds the month), "End date year" and "What is your highest level of education?";
 * "What college/university did you attend?" too. A start date and an end date asked in words an Employment block shares are
 * education's only inside an Education block (educationEntry), each only where the record holds it. @returns {object|null}
 */
function education(q,options,p){
 const top=highest(p);if(!top||SHARED_END.has(q)&&p.educationEntry!==true)return null;
 if(HIGHEST_Q.test(q)){const words=LEVEL_WORDS[top.level]||[];return say(options,'education-highest',...words,top.degree||'');}
 if(SCHOOL_Q.has(q)||ATTENDED_Q.test(q))return say(options,'education-school',top.school||'');
 if(START_YEAR_Q.has(q)||START_MONTH_Q.has(q))return p.educationEntry===true?educationStart(q,options,top):null;
 if(DEGREE_Q.has(q))return say(options,'education-degree',top.degree||'',...(LEVEL_WORDS[top.level]||[]));
 if(FIELD_Q.has(q))return say(options,'education-field',fieldOf(top));
 const end=/^(\d{4})(?:-(\d{1,2}))?$/.exec(String(top.end??'').trim());
 if(END_YEAR_Q.has(q))return end?say(options,'education-end-year',end[1]):null;
 if(END_MONTH_Q.has(q))return end?.[2]?say(options,'education-end-month',MONTH_NAMES[Number(end[2])-1],String(Number(end[2])),end[2].padStart(2,'0')):null;
 return null;
}
/** @description The highest degree's start inside an Education block: its year, and its month only where the record holds one. */
function educationStart(q,options,top){
 const start=/^(\d{4})(?:-(\d{1,2}))?$/.exec(String(top.start??'').trim());if(!start)return null;
 if(START_YEAR_Q.has(q))return say(options,'education-start-year',start[1]);
 return start[2]?say(options,'education-start-month',MONTH_NAMES[Number(start[2])-1],String(Number(start[2])),start[2].padStart(2,'0')):null;
}
// ---- form mechanics: a signature line and today's date --------------------------------------------------------
const SIGNATURE=/\b(signature|signatures|e ?signature|esignature|sign here|please sign|sign your name|sign by typing)\b/;
const SIGNED_ON=/\b(date signed|signature date|date of signature|signed on)\b/;
const TODAY_Q=/^(todays date|today date|current date|date today|date of today)\b/;
const ZONE_IANA={eastern:'America/New_York',central:'America/Chicago',mountain:'America/Denver',pacific:'America/Los_Angeles',hawaii:'Pacific/Honolulu',alaska:'America/Anchorage'};
/** The zones of a US state split between two; the date there is known only when both say the same day. */
const SPLIT={FL:['eastern','central'],TN:['eastern','central'],KY:['eastern','central'],IN:['eastern','central'],MI:['eastern','central'],TX:['central','mountain'],
 KS:['central','mountain'],NE:['central','mountain'],ND:['central','mountain'],SD:['central','mountain'],ID:['mountain','pacific'],OR:['pacific','mountain']};
/** @description Today where the person lives (a saved time-zone answer, else their state's zones), as YYYY-MM-DD; null when unknown. */
function todayFor(p){
 const mine=myZone(p),zones=mine?[ZONE_IANA[mine]]:usCountry(p)===false?[]:(SPLIT[String(p.stateAbbrev||'').toUpperCase()]||[]).map(zone=>ZONE_IANA[zone]);
 if(!zones.length)return null;
 const at=Number.isFinite(p.now)?p.now:Number.isFinite(Date.parse(p.now))?Date.parse(p.now):Date.now();
 const days=new Set(zones.map(zone=>{const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'})
  .formatToParts(at).map(part=>[part.type,part.value]));return `${parts.year}-${parts.month}-${parts.day}`;}));
 return days.size===1?[...days][0]:null;
}
/** @description A date in the form the question names (mm/dd/yyyy, dd/mm/yyyy, yyyy-mm-dd, "Month day, year"), else month/day/year in the United States and year-month-day elsewhere. */
function dateWords(day,raw,p){
 const [y,m,d]=day.split('-'),text=String(raw||'').toLowerCase(),sep=(/(?:mm|dd|yyyy)\s*([/.-])/.exec(text)||[])[1]||'/';
 if(/dd\s*[/.-]\s*mm\s*[/.-]\s*yy/.test(text))return [d,m,y].join(sep);
 if(/yyyy\s*[/.-]\s*mm\s*[/.-]\s*dd/.test(text))return [y,m,d].join(sep);
 if(/mm\s*[/.-]\s*dd\s*[/.-]\s*yy/.test(text))return [m,d,y].join(sep);
 if(/month,? day,? year|month dd,? yyyy/.test(text))return `${MONTH_NAMES[Number(m)-1]} ${Number(d)}, ${y}`;
 return usCountry(p)===false?[y,m,d].join('-'):[m,d,y].join('/');
}
/**
 * @description A signature field ("Name (Signature Field):", "Signature") takes the person's full name only under the
 * Attestations signature switch, like the self-identification signature; "Today's date" is today where the person lives, in the
 * form's own form, and a signature's date ("Date signed") only under the switch. A question that only mentions a signature
 * ("Do you have signature authority?") is no signature field. @returns {object|null}
 */
function signature(q,options,p){
 if(options.length||QUESTION_START.test(q))return null;
 const signedOn=SIGNED_ON.test(q);
 if(SIGNATURE.test(q)&&!signedOn){
  if(p.attest?.selfIdSignature!==true)return {rule:'signature-needs-attestation',none:true};
  return p.facts?.['name.full']?{answer:p.facts['name.full'],rule:'signature-attested'}:null;
 }
 if(!signedOn&&!TODAY_Q.test(q))return null;
 if(signedOn&&p.attest?.selfIdSignature!==true)return {rule:'signature-needs-attestation',none:true};
 const day=todayFor(p);return day?{answer:dateWords(day,p.question,p),rule:'today-date'}:null;
}
// ---- career facts ----------------------------------------------------------------------------------------------
const SUFFIXES=['inc','incorporated','llc','l l c','ltd','limited','corp','corporation','co','company','plc','lp','llp','gmbh','group','holdings','the'];
const orgWords=name=>norm(name).split(' ').filter(word=>word&&!SUFFIXES.includes(word));
/** @description Whether two employer names are one (their words, endings such as Inc aside, one holding the other's). */
const sameOrg=(a,b)=>a.length>0&&b.length>0&&(a.every(word=>b.includes(word))||b.every(word=>a.includes(word)));
/**
 * @description The employers a question names besides the job's own: the list after its last "at", "by", "for", "with" or
 * "to" ("an existing employee at <Employer>, <Sister company>, or <Another>?"), each cut at the words that follow a name ("in any capacity").
 * @param {string} raw The question's words. @returns {string[][]} Each name's words.
 */
/** Words that are never an employer's name: who is asked, and how they worked. */
const NOT_A_NAME=new Set(['us','you','your','our','we','this','that','these','any','a','an','company','organization','organisation','employer','firm','business','employee',
 'employees','contractor','contractors','intern','interns','temporary','temp','worker','consultant','capacity','role','position','job','team','staff','member','other','its','subsidiaries','affiliates']);
function namedOrgs(raw){
 const tail=/^.*\b(?:at|by|for|with|to)\s+([^?]{2,120})\??\s*$/i.exec(String(raw||'').replace(/\([^)]*\)/g,' '));
 if(!tail)return [];
 return tail[1].split(/,|\bor\b|\band\b|\//i).map(part=>orgWords(part.replace(/\b(in any capacity|in the past|before|previously|currently|as an?|as|either|ever|e g|i e)\b.*$/i,''))
  .filter(word=>!NOT_A_NAME.has(word))).filter(words=>words.length&&words.length<=4);
}
/**
 * @description Whether the record shows a role at this employer, or at any employer the question names with it: yes for a
 * role there, null when one of them appears in the record only as a client, an account or in a role's work (the person may
 * have been contracted there), no otherwise; null when the employer or the work history is unknown.
 * @param {object} p The person view. @param {string} [raw] The question's words. @returns {boolean|null}
 */
function workedHere(p,raw){
 const want=[orgWords(p.job?.company),...namedOrgs(raw)].filter(words=>words.length),roles=(p.roles||[]).filter(role=>orgWords(role.org).length);
 if(!want.length||!roles.length)return null;
 if(roles.some(role=>want.some(words=>sameOrg(words,orgWords(role.org)))))return true;
 const record=' '+norm([p.recordText,p.orgsText].filter(Boolean).join(' . '))+' ';
 return want.some(words=>record.includes(' '+words.join(' ')+' '))?null:false;
}
/** @description Whole years the roles' dates cover, overlaps counted once; null with no dated role. @returns {number|null} */
function careerYears(p){
 const now=Date.parse(p.today||new Date().toISOString()),at=value=>{const m=/^(\d{4})(?:-(\d{1,2}))?/.exec(String(value??''));return m?Date.UTC(+m[1],(m[2]?+m[2]:1)-1,1):null;};
 const spans=(p.roles||[]).map(role=>[at(role.start),role.end?at(role.end):now]).filter(([a,b])=>a!==null&&b!==null&&a<=b).sort((x,y)=>x[0]-y[0]);
 if(!spans.length)return null;
 let total=0,[from,to]=spans[0];
 for(const [a,b] of spans.slice(1)){if(a<=to)to=Math.max(to,b);else{total+=to-from;[from,to]=[a,b];}}
 return Math.floor((total+to-from)/(365.25*24*3600e3));
}
const GENERIC=new Set(['systems','system','software','tools','tool','platforms','platform','technologies','technology','environment','environments','solutions','applications','application',
 'products','product','such','as','the','a','an','and','or','any','of','in','with','using','experience','years','year','working','work','hands','on','professional','relevant','your','you','do','have']);
const stem=word=>word.replace(/(ings|ing|ants|ant|ents|ent|ers|er|ed|s)$/,'').length>=4?word.replace(/(ings|ing|ants|ant|ents|ent|ers|er|ed|s)$/,''):word;
/** @description Whether every working word of an area the question names (twelve at most; a letter alone, as in "e.g.", is no word) appears in the record's roles and skills. @returns {boolean} */
function recordNames(p,area){
 const words=norm(area).split(' ').filter(word=>word.length>1&&!GENERIC.has(word)).map(stem);if(!words.length||words.length>12)return false;
 const record=new Set(norm(p.recordText).split(' ').map(stem));
 return words.every(word=>record.has(word));
}
function names(q,options,p){
 const f=p.facts||{},text=(value,rule)=>!options.length&&value?{answer:value,rule}:null;
 // "First and Last Name", "First & Last Name": the whole name, never its last part.
 if(/\bfirst (and )?last names?\b|\bfirst name and last name\b/.test(q))return text(f['name.full'],'fact-full-name');
 if(has(q,'first name')||has(q,'given name'))return text(f['name.first'],'fact-first-name');
 if(has(q,'last name')||has(q,'surname')||has(q,'family name'))return text(f['name.last'],'fact-last-name');
 if(has(q,'preferred name')||has(q,'nickname'))return {rule:'never-not-in-record',none:true};
 if(['name','your name','full name','legal name','full legal name'].includes(q)||has(q,'full name')||has(q,'legal name'))return text(f['name.full'],'fact-full-name');
 if(/^(current|present|most recent) (company|employer)|current employer|company you (currently )?work for|current or most recent (company|employer)|name of your current (company|employer)/.test(q))return text(f['work.employer'],'fact-current-employer');
 if(/current (job )?title|current position|most recent (job )?title/.test(q))return text(p.currentTitle,'fact-current-title');
 if(has(q,'linkedin'))return text(f['links.linkedin'],'profile-linkedin');
 if(has(q,'github'))return text(f['links.github'],'profile-github');
 if(any(q,['website','portfolio','personal site','personal url','blog','web site']))return any(q,['other','additional','second'])?null:text(f['links.website'],'profile-website');
 return null;
}
const POSTAL=/^((what is |enter |please enter )?(your )?(home |current )?(zip|zip code|zipcode|postal code|postcode|post code)|zip or postal code|postal or zip code|zip postal code|postal zip code|postal code zip|zip postal)$|^(what is )?(the )?(zip|zip code|postal code) (of|for) your (primary |home |current |permanent )?(residence|home|address)$/;
const EMAIL=/^((what is |enter |please enter )?(your )?(primary |personal |preferred |contact )?(e mail|email)( address)?|(confirm|re enter|reenter|verify|repeat) (your )?(e mail|email)( address)?)$/;
/** Contact facts a box asks by name: the zip or postal code of the record's address, and its e-mail. */
function contact(q,options,p){
 if(options.length)return null;
 const f=p.facts||{};
 if(POSTAL.test(q))return f['address.postal']?{answer:f['address.postal'],rule:'fact-postal-code'}:null;
 if(EMAIL.test(q))return f.email?{answer:f.email,rule:'fact-email'}:null;
 return null;
}
/** Past or present employment at the asking employer, in every wording a form uses. */
const EMPLOYED_HERE=/(ever|previously|currently|formerly|before|in the past) (worked|been employed|employed|work)\b.*\b(for|by|at|with)\b|former employee|have you (ever )?worked (for|at)|previous(ly)? employ|been an employee of|current or former employee|\b(current|existing|former|previous|past) (employee|employees|contractor|contractors|worker|workers|team member|staff member|intern|temporary employee|temp)\b.*\b(at|of|with|for|by)\b|\b(currently|presently) (an? )?(employee|employees|contractor|contractors|worker|intern|consultant|temp|temporary employee)\b.*\b(at|of|with|for|by)\b|^are you (an? )?(employee|contractor)s?( or (an? )?(employee|contractor)s?)? (at|of|with|for)\b/;
/**
 * @description Whether a past-employment question asks about the asking employer: it names it, however the form spells it
 * ("Form Energy" for Formenergy, "Abnormal" for Abnormal Security, its words or its words run together, a start of four
 * letters or more covering at least half of them), or it names no employer at all ("us", "this company"). A question naming
 * only other employers is not about this one. @param {object} p The person view. @param {string} raw @returns {boolean}
 */
function asksAboutEmployer(p,raw){
 const named=namedOrgs(raw),own=orgWords(p.job?.company);if(!named.length)return true;if(!own.length)return false;
 const ownJoined=own.join('');
 return named.some(words=>{const joined=words.join('');return sameOrg(words,own)||joined===ownJoined||joined.length>=4&&ownJoined.startsWith(joined)&&joined.length*2>=ownJoined.length;});
}
function experience(q,options,p){
 if(/how many years of (relevant |total |professional |work |industry |overall )*(work )?experience( do you have)?$/.test(q)){
  const years=careerYears(p);if(years===null)return null;
  if(!options.length)return {answer:String(years),rule:'fact-years'};
  const at=within(options,years);return at===null?null:{option:at,rule:'fact-years'};
 }
 // Government service is the government family's ("a current employee of the U.S. Federal Government"): never past employment here.
 if(EMPLOYED_HERE.test(q)&&!GOV_SELF.test(q)){
  // General once it asks about the asking employer: the person's roles answer it there; another employer's is the person's.
  if(!asksAboutEmployer(p,p.question))return null;
  const here=workedHere(p,p.question);return here===null?null:yesNo(options,here,'fact-worked-here');
 }
 // Everything the question names, to its end ("ERP systems (e.g. NetSuite, Sage Intacct) and finance workflows"): the record must name all of it.
 const area=/(?:experience (?:with|in|using|working with)|worked with|familiar(?:ity)? with|proficien(?:t|cy) (?:in|with)|knowledge of)\s+(.{2,})$/.exec(q);
 if(area&&!/\b\d+\b/.test(q)&&recordNames(p,area[1]))return yesNo(options,true,'fact-area-in-record');
 return null;
}
const PAY=['salary','compensation','pay expectation','pay expectations','expected pay','desired pay','pay range','base pay','expected salary','desired salary','hourly rate','wage expectation',
 'rate expectation','rate expectations','desired rate','expected rate','ote','on target earnings'];
/**
 * @description Pay: the answer best practice gives from the range the job's employer lists (career-apply-salary.js), else the
 * person's; never a figure copied from another question's answer (1.80.7). @returns {object|null}
 */
function pay(q,options,p){return any(q,PAY)?salary.answer(p.question,options,p,within):null;}
// ---- the job's own words ---------------------------------------------------------------------------------------
/** Only a question about where the person found the job: "We would love to hear about something you built" is an essay. */
const HEARD=/\bhow (did|do) you (first )?(hear|learn|find out) (about|of)\b|\bhow did you (find|discover|come across)\b|\bwhere did you (first )?(find|see|hear|come across|learn)\b|\bwhere have you (first )?(learned|heard|found|seen|come across) (about|of)\b|\breferral source\b|\bhow you (heard|learned|found) (about|of)\b|\bsource of (this )?application\b|^source$/;
/**
 * @description Where the person found the job: their standing answer How you heard about the job, as their words or the
 * option that says them. With none, or none of the options saying it, it is theirs ({none}, so the profile-link rule never
 * answers it with their LinkedIn address). @returns {object|null}
 */
function heard(q,options,p){
 if(!HEARD.test(q))return null;
 const own=p.standing?.heard,mine=norm(own),found=own&&say(options,'heard-standing',own);if(found)return found;
 // A person whose answer is the employer's own site ("Company careers website") takes the list's words for it ("Example Fleet blog or website").
 if(options.length&&OWN_SITE.test(mine)&&!BOARDS.test(mine)){const at=ownSiteOption(options,p.job?.company);if(at!==null)return {option:at,rule:'heard-standing'};}
 return {rule:'heard-not-given',none:true};
}
/** A list's words for the employer's own careers page beyond OWN_SITE: "Careers", "Career portal", "Company careers", "Applied directly". */
const OWN_CAREERS=/\b(careers?|jobs?) (page|site|portal|website)\b|^(company |our |the )?careers?$|\bcareer (portal|site|page|center|centre)\b|\b(company|corporate|our|employer|employers) (careers?|jobs?)( page| site)?\b|\bapplied directly\b|\bdirectly (on|through|via|from) (the |our )?(company|website|site|careers)\b/;
/**
 * @description The option a list gives for the employer's own site, for a person whose answer is that site: one saying a
 * website or careers page (OWN_SITE), else one naming a careers or jobs page or portal (OWN_CAREERS), else one naming the
 * employer, its words or its words run together, with careers, jobs or its site ("Form Energy Careers"); never a job board.
 * @param {string[]} options The form's options. @param {string} [company] The asking employer. @returns {number|null} Its place.
 */
function ownSiteOption(options,company){
 const listed=(options||[]).map(norm),own=orgWords(company).join('');
 const named=option=>own.length>=3&&option.replace(/ /g,'').includes(own)&&/\b(careers?|jobs?|site|website|page|portal)\b/.test(option);
 for(const test of [option=>OWN_SITE.test(option),option=>OWN_CAREERS.test(option),named]){
  const at=listed.findIndex(option=>test(option)&&!BOARDS.test(option));if(at>=0)return at;
 }
 return null;
}
/** The employer's own site, as an answer or a list says it: "Company careers website", "Example Fleet blog or website", "Careers page". */
const OWN_SITE=/\b(website|web site|careers? (page|site)|company site)\b/;
/** A job board or search, never the employer's own site. */
const BOARDS=/\b(job boards?|indeed|linkedin|glassdoor|ziprecruiter|monster|dice|handshake|wellfound|angellist|google|social media|search engine)\b/;

/**
 * The families, in order: what is never answered first, then the contact consents the person's standing answers settle, then
 * the optional consents none of them settles, so "I agree to receive texts" is the person's unless they gave an answer to text
 * messages (and WhatsApp after both, for what is no consent).
 * Relatives at the employer come before the work pattern and past employment ("relatives working in our office", "related
 * to anyone currently employed by"); where the person found the job before location and profile links ("Where did you find
 * this job posting? (LinkedIn, Indeed)" is not their LinkedIn address); the in-person interview before office days; a
 * consent in the question's own words last, so a question the record answers keeps that answer. A sanctioned country comes
 * before relocation ("Ordinarily a resident of Russia or Belarus and not willing to relocate"), the person's own government
 * service before past employment, U.S. citizenship before the other U.S. person statuses, the camera before the in-person
 * interview, and travel before office days ("join us in person for their first week in our office").
 */
const FAMILIES=[never,contactConsent,optionalConsent,whatsapp,relatives,sanctioned,government,authorization,citizenship,usPerson,passport,age,clearance,selfId,terms,heard,camera,interview,travel,
 workPattern,stateRule,province,countryRule,whereFrom,education,signature,names,contact,experience,pay,ownConsent];
/**
 * @description The answer the person's own record gives one question: {option, rule} (the option's place), {answer, rule}
 * (the words for a box, or for a list that names its options only once opened), {none:true, rule} for a question never
 * answered by rule, or null when no rule settles it. Either of the last two leaves the card for the person.
 * @param {string} question The question's exact words. @param {string[]} [options] The options the form lists.
 * @param {object} person The person view (career-apply-record-person.js). @returns {object|null}
 */
function settle(question,options,person){
 const {raw,q,opts}=cleaned(question,options);if(!q)return null;
 const p={...(person||{}),question:raw};
 for(const family of FAMILIES){const result=family(q,opts,p);if(result&&fitsShape(raw,opts,result))return result;}
 return null;
}
/**
 * @description Whether a family's result may stand: a refusal or one of the form's options always; words only when they fit the
 * shape the question asks for (career-answers-shape.js), so "Is your current employer a customer of X?" never takes the
 * employer's name and "U.S. Work Authorization Status" never a bare Yes. @param {string} raw The question's words.
 * @param {string[]} opts The form's options. @param {object} result The family's result. @returns {boolean}
 */
function fitsShape(raw,opts,result){
 return !!result.none||opts.length>0||typeof result.answer!=='string'||!shape.misfit(raw,result.answer);
}
/**
 * @description A question's words as the rules read them: "(Required)", trailing stars and colons, and a list's letter or
 * number ("B. Are you a current employee ...") are no part of it; the options that say something. @returns {{raw:string,q:string,opts:string[]}}
 */
function cleaned(question,options){
 const raw=String(question??'').replace(/^\s*\(required\)\s*/i,'').replace(/^\s*(?:\(?[a-h]\)|[a-h]\.|\(?\d{1,2}\)|\d{1,2}\.)\s+(?=\S)/i,'').replace(/[*\s:]+$/,'');
 return {raw,q:norm(raw),opts:(Array.isArray(options)?options:[]).filter(option=>typeof option==='string'&&option.trim())};
}
/**
 * @description The education family alone, for a box of the first block of an Education section (career-apply-record-history.js),
 * where an end date's words shared with Employment ("End date year") are education's. @param {string} question
 * @param {string[]} [options] @param {object} person The person view. @returns {object|null} As settle() gives.
 */
function settleEducation(question,options,person){
 const {raw,q,opts}=cleaned(question,options);if(!q)return null;
 return education(q,opts,{...(person||{}),question:raw,educationEntry:true});
}
/** @description Whether a settle() result is an answer (not a refusal). @param {object|null} result @returns {boolean} */
const answered=result=>!!result&&!result.none&&(Number.isInteger(result.option)||typeof result.answer==='string');
module.exports={settle,settleEducation,answered,pick,polarity,meaning,within,span,careerYears,adult,workedHere,recordNames,norm,highest,todayFor,ownSiteOption,orgWords,DECLINE_WORDS,PREFER_NOT,HEARD,YES_NO_ASKED};
