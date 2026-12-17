'use strict';

/** The press lists a profile may name: the kernel's five and ADR-230's step continues. */
const PRESS_KEYS=Object.freeze(['open','continue','back','add-entry','delete-entry','stepContinue']);
/** Words that send an application: refused in every press list but stepContinue (ADR-221 decision 8 as ADR-230 amends it). */
const SUBMIT=/submit|send (?:my )?application|complete application|finish/i;
/** The recorded values a confirm box may confirm, and the record lists a numbered block may hold. */
const CONFIRM_VALUES=Object.freeze(['address']),BLOCK_HOLDS=Object.freeze(['roles','education']);
/** Sizes: a press word as the kernel bounds one (80), a label or a selector (200), a list (20), confirm and block entries (10). */
const MAX_WORD=80,MAX_LABEL=200,MAX_LIST=20,MAX_ENTRIES=10;

/** @description A plain text of 1 to `max` characters with no control character. @param {unknown} value @param {number} max @returns {boolean} */
const plain=(value,max)=>typeof value==='string'&&value.trim().length>0&&value.length<=max&&!/[\u0000-\u001f\u007f]/.test(value);
/**
 * @description A list of plain texts within its sizes. @param {unknown} list @param {number} min The fewest entries.
 * @param {number} max The most entries. @param {number} size The longest entry. @returns {boolean}
 */
const words=(list,min,max,size)=>Array.isArray(list)&&list.length>=min&&list.length<=max&&list.every(item=>plain(item,size));
/** @description Whether an object has exactly these keys. @param {unknown} value @param {string[]} keys @returns {boolean} */
function exactly(value,keys){
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 return Object.keys(value).sort().join()===[...keys].sort().join();
}
/**
 * @description A profile's press lists: only the kernel's five and stepContinue, each at most 20 words of 80 characters,
 * a submit word only in stepContinue, and stepContinue (when named) never empty. @param {unknown} press @returns {boolean}
 */
function validPress(press){
 if(!press||typeof press!=='object'||Array.isArray(press)||Object.keys(press).some(key=>!PRESS_KEYS.includes(key)))return false;
 return Object.entries(press).every(([key,list])=>key==='stepContinue'
  ?words(list,1,MAX_LIST,MAX_WORD)
  :words(list,0,MAX_LIST,MAX_WORD)&&!list.some(item=>SUBMIT.test(item)));
}
/**
 * @description A steps bar: the selector that finds it, the selector of one step in it, and the words that mark a step
 * current, done and still to do. @param {unknown} bar @returns {boolean}
 */
function validStepsBar(bar){
 return exactly(bar,['selector','item','current','done','todo'])&&plain(bar.selector,MAX_LABEL)&&plain(bar.item,MAX_LABEL)
  &&words(bar.current,1,MAX_LIST,MAX_WORD)&&words(bar.done,0,MAX_LIST,MAX_WORD)&&words(bar.todo,1,MAX_LIST,MAX_WORD);
}
/** @description The sign-in part: the words of the provider buttons the run may press. @param {unknown} signin @returns {boolean} */
const validSignin=signin=>exactly(signin,['connect'])&&words(signin.connect,1,MAX_ENTRIES,MAX_WORD);
/** @description Confirm boxes: each its words and the recorded value it confirms. @param {unknown} list @returns {boolean} */
const validConfirm=list=>Array.isArray(list)&&list.length>=1&&list.length<=MAX_ENTRIES
 &&list.every(box=>exactly(box,['words','value'])&&words(box.words,1,MAX_ENTRIES,MAX_LABEL)&&CONFIRM_VALUES.includes(box.value));
/** @description Numbered blocks: each its words, the record list it holds and its delete button's words. @param {unknown} list @returns {boolean} */
const validBlocks=list=>Array.isArray(list)&&list.length>=1&&list.length<=MAX_ENTRIES
 &&list.every(block=>exactly(block,['words','holds','delete'])&&plain(block.words,MAX_LABEL)&&BLOCK_HOLDS.includes(block.holds)&&plain(block.delete,MAX_LABEL));
/** The most entries of each pagedSubmit list, and an address marker's bounds (the kernel's apply_input_check.rs paged_submit_ok). */
const MAX_PAGED=8,MARKER=/^[^\s\u0000-\u001f\u007f]{3,100}$/;
/**
 * @description A packet page's Submit (ADR-230 decision 8): markers of the page's own address and the button's exact words,
 * which may hold a submit word (the engine presses it only as the approval's Submit). @param {unknown} part @returns {boolean}
 */
const validPagedSubmit=part=>exactly(part,['url','words'])&&Array.isArray(part.url)&&part.url.length>=1&&part.url.length<=MAX_PAGED
 &&part.url.every(marker=>typeof marker==='string'&&MARKER.test(marker))&&words(part.words,1,MAX_PAGED,MAX_WORD);
/** The optional parts ADR-230 adds to a profile, each with its check. */
const PARTS=Object.freeze({stepsBar:validStepsBar,signin:validSignin,confirm:validConfirm,blocks:validBlocks,pagedSubmit:validPagedSubmit});
/**
 * @description Whether a profile's press lists and ADR-230 parts keep their closed shape: each part absent or exactly
 * its shape, and step continues only beside a steps bar (the engine presses one only while that bar shows a step still
 * to do after the current one). @param {object} rules A profile without `mail`. @returns {boolean}
 */
function validParts(rules){
 if(!validPress(rules.press))return false;
 if(Object.entries(PARTS).some(([key,check])=>rules[key]!==undefined&&!check(rules[key])))return false;
 return rules.press.stepContinue===undefined||rules.stepsBar!==undefined;
}
module.exports={PARTS,PRESS_KEYS,SUBMIT,validParts,validPress};
