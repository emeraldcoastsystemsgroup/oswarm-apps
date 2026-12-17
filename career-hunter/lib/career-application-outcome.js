'use strict';
const updates=require('./career-email-updates');

/** A test or exercise the person is asked to take. */
const ASSESSMENT=/\b(?:online assessment|(?:technical|coding|skills?|hiring|pre-?employment) (?:assessment|test|exercise|challenge)|coding (?:challenge|exercise)|take[- ]home (?:assignment|exercise|test|project)|hackerrank|codility|codesignal|testgorilla|hirevue assessment|complete (?:the|an|this|your) assessment)\b/;
/** A search paused rather than decided. */
const ON_HOLD=/\b(?:(?:position|role|requisition|opening|search|hiring|req) (?:has been |is |was |have been )?(?:put |placed |currently )?on hold|(?:paused|pausing|pause) (?:the |our |this )?(?:hiring|search|recruit\w*|requisition)|hiring freeze)\b/;
/** A rejection that follows an interview or a conversation. */
const AFTER_INTERVIEW=/\b(?:after|following|thank you for|thanks for|appreciate) (?:your|our|the|you) (?:recent |final |technical |phone |video )?(?:interview|interviews|conversation|conversations|call|meeting|time (?:speaking|meeting|interviewing)|interviewing)\b|\b(?:met|spoke|interviewed) with (?:our|the) (?:team|panel|hiring manager)\b/;
/** A rejection that follows an assessment. */
const AFTER_ASSESSMENT=/\b(?:reviewed|after|following) (?:your|the) (?:assessment|test|exercise|challenge|results)\b/;
/** "Not move forward with a round 1 interview": the decision came before that round, at the application. */
const BEFORE_ROUND=/\b(?:not|won ?t|unable to)\b.{0,60}\b(?:a|the|an)? ?(?:round ?(\d)|(first|1st|initial) round|first) ?(?:round )?interview/;

/** @description The text of a message as the check reads it: its subject and its body without quoted history. @returns {{subject:string,body:string}} */
function textOf(message,ownOnly){
  const headers=message?.payload?.headers||[],subject=String(headers.find(h=>String(h.name).toLowerCase()==='subject')?.value||'');
  return {subject,body:updates.content(message?.payload,ownOnly)};
}
/** @description Whether a sentence of the message states a decision against the person (not a condition, not about others). @returns {boolean} */
function statesDecision(subject,body){return updates.stated(subject,body).some(said=>updates.DECISION.test(said));}
/**
 * @description The stage a rejection came at.
 * @param {string} text Normalised subject and body. @param {string|null} priorStatus The application's status before the message.
 * @returns {'application'|'assessment'|'interview'}
 */
function rejectionStage(text,priorStatus){
  if(BEFORE_ROUND.test(text))return 'application';
  if(AFTER_INTERVIEW.test(text)||priorStatus==='interview')return 'interview';
  if(AFTER_ASSESSMENT.test(text))return 'assessment';
  return 'application';
}
/**
 * @description What one message says about an application, and how sure that reading is.
 * @param {object} message A Gmail message read in full. @param {object} event The mail check's event for it (kind, postingId).
 * @param {string|null} priorStatus The application's status before this message.
 * @returns {{outcome:string,stage:string|null,confidence:'high'|'low',why:string}}
 */
function describe(message,event,priorStatus=null){
  const reply=/^(?:re|fw|fwd):/i.test(String(event?.subject||'').trim()),{subject,body}=textOf(message,reply);
  const text=updates.normal(updates.plain(subject)+' '+updates.plain(body));
  const kind=event?.kind||null;
  if(kind==='offer')return {outcome:'offer',stage:null,confidence:'high',why:'offer'};
  if(kind==='rejected'){
    const sure=statesDecision(reply?'':subject,body);
    return {outcome:'rejected',stage:rejectionStage(text,priorStatus),confidence:sure?'high':'low',why:sure?'a sentence states the decision':'only loose rejection words'};
  }
  if(kind==='interview'||kind==='acknowledged'||kind==='reply'||!kind){
    if(ASSESSMENT.test(text)&&kind!=='acknowledged')return {outcome:'assessment',stage:null,confidence:'high',why:'asks for a test or exercise'};
    if(ON_HOLD.test(text))return {outcome:'on-hold',stage:null,confidence:'high',why:'the search is on hold'};
  }
  if(kind==='interview')return {outcome:'interview',stage:null,confidence:'high',why:'an invitation or scheduling'};
  if(kind==='acknowledged')return {outcome:'acknowledged',stage:null,confidence:'high',why:'confirms the application arrived'};
  if(kind==='reply')return {outcome:'reply',stage:null,confidence:'high',why:'a reply in the application’s thread'};
  return {outcome:'unknown',stage:null,confidence:'low',why:'no reading'};
}
module.exports={describe,rejectionStage,statesDecision,ASSESSMENT,ON_HOLD,AFTER_INTERVIEW,BEFORE_ROUND};
