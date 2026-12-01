/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.15 (the owner, 2026-11-30 about 02:30 UTC: "lets stop the resume submitting and focus on improving the quality of the application"; the quality plan of that night, item 1: Apply for me was off and Fill in several had ended, yet Answers to review's five-minute refresh put Samsara's job back three times and started it on his Chrome, and the stop held only once two schedules were suspended by hand): one Applications paused switch that every way a job reaches the computer obeys. It is the person's own, kept in apply_profile.json beside the other Saved answers as applications_paused {on, since}, off unless they switched it on. While it is on no job is approved into Fill in several or started, by anyone or anything: the person's own approval (one job, Fill in several, the older submission queue) and Go on are refused with WORDS, Apply for me's step does nothing, Fill in several's tick and advance start nothing, and Answers to review's put-backs (an answer approved or given back, a job the record settles) put nothing back. Saved answers that cannot be read count as paused, so a store Career cannot read never starts a job. Pure but for that read.
 */
'use strict';
const queue=require('./career-submission-queue');
let logger=null;
/** @description The package's logger, read when first needed: Saved answers load this module outside the kernel's runtime too. */
const log=()=>logger??=require('@/shared/logger').createChildLogger({module:'career-apply-paused'});
const FIELD='applications_paused',CODE='applications_paused';
/** What every refusal and every page says while the switch is on. */
const WORDS='Applications are paused. Career approves no job into Fill in several, starts none and puts none back until you turn Applications paused off on Saved answers.';

/**
 * @description The switch as apply_profile.json keeps it: off unless it was switched on, with the moment it was.
 * @param {object} raw The parsed apply_profile.json. @returns {{on:boolean,since:string|null}}
 */
function read(raw){
 const kept=raw&&typeof raw[FIELD]==='object'&&!Array.isArray(raw[FIELD])?raw[FIELD]:{};
 const on=kept.on===true;
 return {on,since:on&&typeof kept.since==='string'&&Number.isFinite(Date.parse(kept.since))?kept.since:null};
}
/**
 * @description The switch as it is kept after a change from Saved answers: on or off, and since when it has been on.
 * @param {{on:boolean,since:string|null}} current read() now. @param {{on:boolean}} values @param {number} [now]
 * @returns {{on:boolean,since:string|null}}
 */
function change(current,values,now=Date.now()){
 if(!values||typeof values!=='object'||Array.isArray(values)||Object.keys(values).join()!=='on'||typeof values.on!=='boolean')
  throw new queue.SubmissionError('answers_invalid','Switch Applications paused on or off.',400);
 if(!values.on)return {on:false,since:null};
 return {on:true,since:current.on&&current.since?current.since:new Date(now).toISOString()};
}
/**
 * @description What the pages show of the switch now: on or off, since when, and WORDS while it is on. Saved answers that
 * cannot be read count as paused (logged), so no job starts from a store Career cannot read. Saved answers are required at
 * call time: they read this module. @param {string} dir The person's own store. @returns {{on:boolean,since:string|null,words:string}}
 */
function view(dir){
 let kept;
 try{kept=require('./career-apply-answers').read(dir).paused;}
 catch(error){log().error({err:error},'saved answers unreadable; applications count as paused');kept={on:true,since:null};}
 return {on:kept.on===true,since:kept.since||null,words:kept.on===true?WORDS:''};
}
/** @description Whether applications are paused for the person now (view). @param {string} dir @returns {boolean} */
const on=dir=>view(dir).on;
/** @description Refuse with WORDS while applications are paused. @param {string} dir @returns {void} */
function assertOff(dir){if(on(dir))throw new queue.SubmissionError(CODE,WORDS,409);}
module.exports={FIELD,CODE,WORDS,read,change,on,assertOff,view};
