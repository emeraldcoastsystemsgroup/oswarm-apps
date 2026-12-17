'use strict';
/** Ends that are the person's own decision about this job, or the employer's site saying it is closed, in Career's own words (career-apply-batch-routes press and endWaited, career-apply-for-me-ends FINAL). */
const ENDED=[/^You (skipped|stopped|removed) (it|this job)\b/,/^Skipped while it waited for you\b/,
 /^The employer['’]s (site says this job|posting) is no longer open\b/,/^This employer posting is unavailable\b/,/^This job is no longer in Career\b/,/^This posting is no longer available\b/];

/**
 * @description The jobs whose last entry in the fill-in queue ended by the person's own decision or the employer closing the
 * posting, each with its words. @param {object[]} entries The queue's entries, oldest first. @returns {Map<number,string>}
 */
function ended(entries){
 const last=new Map();
 for(const entry of Array.isArray(entries)?entries:[])if(Number.isSafeInteger(entry?.postingId))last.set(entry.postingId,entry);
 const out=new Map();
 for(const [postingId,entry] of last){
  const said=typeof entry.reason==='string'?entry.reason.trim():'';
  if(entry.state==='skipped'&&ENDED.some(pattern=>pattern.test(said)))out.set(postingId,said);
 }
 return out;
}
/**
 * @description Leave the jobs outside the person's criteria out of what waits on them: out of every question's jobs and out of
 * the jobs a refresh may put back. Each is said once, with the job as the question listed it and why.
 * @param {Map<string,object[]>} jobs Jobs by question key (changed in place). @param {Map<number,object>|null} asks Each job's
 * questions (changed in place). @param {Map<number,string>} outside Why, by posting id. @returns {object[]} [{postingId, company, title, why}]
 */
function leaveOut(jobs,asks,outside){
 if(!outside?.size)return [];
 const said=new Map();
 for(const [key,list] of jobs){
  for(const job of list)if(outside.has(job.postingId)&&!said.has(job.postingId))said.set(job.postingId,{...job,why:outside.get(job.postingId)});
  jobs.set(key,list.filter(job=>!outside.has(job.postingId)));
 }
 for(const postingId of outside.keys())asks?.delete(postingId);
 return [...said.values()];
}
module.exports={ended,leaveOut,ENDED};
