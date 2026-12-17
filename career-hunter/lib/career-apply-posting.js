'use strict';
const context=require('./career-answers-context');

/** The most characters of the posting's words a packet carries: the kernel admits no more (apply_input_check.rs). */
const MAX_POSTING=24000;
/** Control characters the kernel refuses in the posting's words: all but a tab and a line break. */
const CONTROL=/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g;

/**
 * @description The posting's words as plain lines, at most MAX_POSTING characters, cut at a whole line. Pure.
 * @param {*} description The posting's text, HTML or plain. @returns {string} The words, or '' when it has none.
 */
function postingText(description){
 const lines=context.blocks(description).map(block=>block.text.replace(CONTROL,' ').replace(/ +/g,' ').trim()).filter(Boolean);
 let out='';
 for(const line of lines){
  const next=out?out+'\n'+line:line;
  if(next.length>MAX_POSTING){if(!out)out=Array.from(line).slice(0,MAX_POSTING).join('');break;}
  out=next;
 }
 return out;
}
/**
 * @description The packet's task.posting: the posting's words, only when the run's answering profile is reasoning and the
 * posting has some; else null, and the task carries none. @param {object} posting The job's row (its description).
 * @param {object|null} assist The task's assist. @returns {{text:string}|null}
 */
function postingFor(posting,assist){
 if(assist?.answering!=='reasoning')return null;
 const text=postingText(posting?.description);
 return text?{text}:null;
}
module.exports={MAX_POSTING,postingText,postingFor};
