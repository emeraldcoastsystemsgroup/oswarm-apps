'use strict';
const runs=require('./career-apply-runs');
const STOP='stop-before-submit',PRESS='submit-after-approval',HELD='held',STOPPED='stopped';
/** What a job held for its own card says, wherever Career names it. */
const HELD_WORDS='Waiting for your approval. This job waits for your approval on its own card: your last approval of it said Career presses Submit, so Career does not put it back or go on with it by itself. Approve it on its card or its page.';
/** What a job the person stopped says, wherever Career would approve, start or go on with it by itself. */
const STOPPED_WORDS='You stopped this job, so Career does not approve, start or go on with it until you approve it again yourself, on its card or its page.';
const newestFirst=(a,b)=>String(b.createdAt).localeCompare(String(a.createdAt));
/**
 * @description How one of a job's own approvals ended its form: the run's kept choice, else its first frozen input's, else
 * stop before Submit when neither can be read. @param {string} dir @param {object} run @param {{error:Function}} log @returns {string}
 */
function endOf(dir,run,log){
 if(run.submit)return run.submit;
 try{return runs.snapshot(dir,run.id,1)?.task?.flags?.submit||STOP;}
 catch(error){log.error({err:error,runId:run.id},'the person’s last approval of this job cannot be read; it stops before Submit');return STOP;}
}
/** @description Every run of a job, its archive included, or null when they cannot all be read (logged). state: apply-runs.json already read. */
function allOf(dir,postingId,log,state=null){
 try{return runs.listed(dir,postingId,log,{strict:true,state});}
 catch(error){log.error({err:error,postingId},'this job’s approvals cannot all be read; it stops before Submit');return null;}
}
/**
 * @description How the person's own last approval of this job ended its form ('' when they never approved it themselves).
 * @param {string} dir @param {number} postingId @param {{error:Function}} log @returns {string}
 */
function lastOwn(dir,postingId,log){
 const all=allOf(dir,postingId,log);if(!all)return STOP;
 const own=all.filter(run=>run.approvedBy==='you').sort(newestFirst)[0];
 return own?endOf(dir,own,log):'';
}
/** @description Whether an approval of this job must stop before Submit because the person's own last one did. */
const keptStop=(dir,postingId,log)=>lastOwn(dir,postingId,log)===STOP;
/**
 * @description The hold for the person's own card on a job's newest run (heldFor: when, and the question whose answer held
 * it). It lasts until the person's own approval: a newer run of theirs, or their approval of the very packet held, which
 * clears it (career-apply-runs approve). @param {object[]} all The job's runs. @returns {object|null} {at, question, runId}
 */
function heldOf(all){
 const newest=[...all].sort(newestFirst)[0],hold=newest?.heldFor;
 if(!hold||typeof hold.at!=='string')return null;
 return {at:hold.at,question:typeof hold.question==='string'?hold.question:'',runId:newest.id};
}
/** @description The person's Stop on a job's newest run (stoppedByYou), until their own next approval makes a newer run. @param {object[]} all @returns {object|null} {at, runId} */
function stoppedOf(all){
 const newest=[...all].sort(newestFirst)[0],stop=newest?.stoppedByYou;
 return stop&&typeof stop.at==='string'?{at:stop.at,runId:newest.id}:null;
}
/**
 * @description What holds a job against everything but the person's own approval now: their Stop (code stopped_by_you) or a
 * wait for their own card (waits_for_your_card), in the words each says; null when nothing does. A record that cannot be read
 * holds it. @param {string} dir @param {number} postingId @param {{error:Function}} log @returns {{code:string,words:string}|null}
 */
function hold(dir,postingId,log){
 const all=allOf(dir,postingId,log);
 if(!all)return {code:'runs_unreadable',words:'Career cannot read this job’s applications just now, so it does not go on. Try again in a moment.'};
 if(stoppedOf(all))return {code:'stopped_by_you',words:STOPPED_WORDS};
 if(heldOf(all))return {code:'waits_for_your_card',words:HELD_WORDS};
 return null;
}
/** @description Whether a job waits for the person's own card now (heldOf); false when its runs cannot be read. */
function held(dir,postingId,log){const all=allOf(dir,postingId,log);return all?heldOf(all):null;}
/**
 * @description The one rule for how an approval Career makes by itself ends, for one job (see the change log, entry 3).
 * @param {string} dir @param {number} postingId @param {object} setting How Career fills in a form as saved ({submit}).
 * @param {{error:Function}} log @param {{state?:object}} [read] apply-runs.json as the caller already read it, for many jobs.
 * @returns {{end:string,why:string}} end: PRESS, STOP, HELD or STOPPED; why: stopped, held, setting, yours, put-back, first or unreadable.
 */
function careerEnd(dir,postingId,setting,log,{state=null}={}){
 const all=allOf(dir,postingId,log,state);if(!all)return {end:STOP,why:'unreadable'};
 if(stoppedOf(all))return {end:STOPPED,why:'stopped'};
 if(heldOf(all))return {end:HELD,why:'held'};
 if(setting?.submit!==PRESS)return {end:STOP,why:'setting'};
 const own=all.filter(run=>run.approvedBy==='you').sort(newestFirst)[0];
 if(own)return {end:endOf(dir,own,log)===PRESS?PRESS:STOP,why:'yours'};
 // Never sent to its form before (no attempt of any of its runs started): Apply for me's first approval, as the setting says.
 return all.some(run=>(run.attempts||[]).some(attempt=>attempt.workId))?{end:STOP,why:'put-back'}:{end:PRESS,why:'first'};
}
/**
 * @description The last word before a start or Go on of a run whose task presses Submit: only when the person's own last
 * approval of the job said Submit (this run is theirs and their newest, or Career's approval under that approval), or Apply
 * for me's first approval of a job never sent to its form, as How Career fills in a form says now (careerEnd 'first').
 * @param {string} dir @param {object} run @param {object} setting How Career fills in a form as saved. @param {{error:Function}} log
 * @returns {boolean}
 */
function mayPress(dir,run,setting,log){
 if(run.approvedBy==='you')return lastOwn(dir,run.postingId,log)===PRESS&&newestOwn(dir,run,log);
 const {end,why}=careerEnd(dir,run.postingId,setting,log);
 return end===PRESS&&(why==='yours'||why==='first'&&run.approvedBy==='apply-for-me');
}
/** @description Whether this run is the person's own newest approval of its job (a newer one of theirs decides instead). */
function newestOwn(dir,run,log){
 const all=allOf(dir,run.postingId,log);if(!all)return false;
 return all.filter(one=>one.approvedBy==='you').sort(newestFirst)[0]?.id===run.id;
}
module.exports={STOP,PRESS,HELD,STOPPED,HELD_WORDS,STOPPED_WORDS,lastOwn,keptStop,heldOf,stoppedOf,held,hold,careerEnd,mayPress};
