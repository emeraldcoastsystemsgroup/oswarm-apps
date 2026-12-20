'use strict';const queue=require('./career-submission-queue'),native=require('./career-submission-native');
function refused(code,message,status,kept){const err=new queue.SubmissionError(code,message,status);if(kept)err.kept=true;return err;}
async function retire(dir,id,tickets,record){let saved=queue.read(dir).items[id];if(!saved)throw new queue.SubmissionError('submission_not_found','Submission not found.',404);
 let wrote=false;
 if(saved.nativeTicketId){const before=JSON.stringify(saved);await native.sync(dir,id,tickets,record);saved=queue.read(dir).items[id];wrote=JSON.stringify(saved)!==before;}
 if(saved.status!=='queued')throw refused('submission_outcome_review_required','Check the retained employer outcome before replacing this approval.',409,wrote);
 if(saved.nativeTicketId){const ticket=await tickets.getTicket(saved.nativeTicketId);if(!ticket)throw refused('submission_not_found','The original native ticket is unavailable.',404,wrote);
  if(!['cancelled','Cancelled'].includes(ticket.status))throw refused('native_cancel_required','Retire the original native ticket before renewing this approval.',409,wrote);
  const work=await tickets.getTicketWork(saved.nativeTicketId);if(!Array.isArray(work))throw refused('submission_unavailable','Native activity could not be verified.',503,wrote);
  if(work.length){queue.nativeUpdate(dir,id,{status:'unknown',reason:'Native work appeared before the approval was retired. Check the employer outcome; another submission is held.'});throw refused('submission_outcome_review_required','Native work exists. Check the employer outcome before another attempt.',409,true);}}
 return queue.publicItem(queue.cancel(dir,id));}
module.exports={retire};
