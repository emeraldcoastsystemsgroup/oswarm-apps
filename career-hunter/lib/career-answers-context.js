/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.12 (the owner, 2026-11-29: "What did you get when you cracked the code?.. so i need more context.. this question is one that is showing up on my rejected screen... i can't update answers if I dont have the context of the question"): what Answers to review shows of a question's context, pure. links(): a job's posting (its row's address) and its application form (the address its run was approved for), each only an http or https address, the form only when it is another address. about(): the words around the question on the employer's form, as the kernel's card (ask.about) and the run's receipt (about, beside its page) carry them: the form's page, the section heading above the question, its group (a fieldset's legend) and the field's own help or description words, each one line. blocks() and passage(): the posting's own words where the question appears in the posting. The posting's text (HTML or plain) is read as blocks, each a heading (h1 to h6, or a short block wholly in bold) or not; an encoded block (one run with no spaces of 40 characters or more holding most of it, as Lithic's base64) is marked and never shown. The block that holds most of the question's own words (two at least, three in five) is its passage: with the heading above it, or, when it is a heading, the words of its section after it (at most three blocks, up to an encoded block or the next heading). takes(): what the answer box takes: Yes or No, a list with its options, check boxes, a date, a number, a short line or several lines, from the options the cards listed and the field kinds the question ids name; nothing when nothing says.
 */
'use strict';
const check=require('./career-answers-check');
const MAX_TEXT=64000,MAX_LINE=300,MAX_HELP=500,MAX_URL=2000,MAX_OPTIONS=100,MAX_BLOCKS=2000,MAX_SECTION=3,MAX_SECTION_CHARS=700;
/** @description One line of words, control characters and runs of spaces made one space, at most `limit` characters. */
const words=(value,limit=MAX_LINE)=>typeof value==='string'?value.replace(/[\u0000-\u001f\u007f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,limit):'';
/** @description An http or https address with no name or password in it, at most 2,000 characters, or ''. @param {*} value @returns {string} */
function link(value){
 const text=words(value,MAX_URL+1);if(!text||text.length>MAX_URL)return '';
 try{const url=new URL(text);return ['https:','http:'].includes(url.protocol)&&!url.username&&!url.password?url.href:'';}
 catch{return '';/* not an address: no link */}
}
/** @description A job's posting and application form addresses: {posting, form}, the form only when it is another address. @param {object} job @returns {object} */
function links(job){
 const posting=link(job?.postingUrl),form=link(job?.formUrl);
 return {...(posting?{posting}:{}),...(form&&form!==posting?{form}:{})};
}
/**
 * @description The words around a question on the employer's form as the kernel says them (page, section, group, help),
 * each one line; null when it says none. @param {*} value @returns {object|null}
 */
function about(value){
 if(!value||typeof value!=='object'||Array.isArray(value))return null;
 const out={};
 for(const name of ['page','section','group'])if(words(value[name]))out[name]=words(value[name]);
 if(words(value.help,MAX_HELP))out.help=words(value.help,MAX_HELP);
 return Object.keys(out).length?out:null;
}
/** @description A card's or a receipt's listed options, each one line, at most 100. @param {*} value @returns {string[]} */
const options=value=>(Array.isArray(value)?value:[]).map(option=>words(option)).filter(Boolean).slice(0,MAX_OPTIONS);

const NAMED={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ',ndash:'–',mdash:'—',lsquo:'‘',rsquo:'’',ldquo:'“',rdquo:'”',hellip:'…',bull:'•',middot:'·'};
/** @description HTML's character references in words: numbers and the common names; an unknown name stays as it is. */
function decode(text){
 return text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi,(all,name)=>{
  if(name[0]!=='#')return NAMED[name.toLowerCase()]??all;
  const code=name[1].toLowerCase()==='x'?parseInt(name.slice(2),16):parseInt(name.slice(1),10);
  return code>0&&code<0x110000&&!(code>=0xd800&&code<=0xdfff)?String.fromCodePoint(code):' ';
 });
}
/** @description Whether a block is an encoded one: one run with no spaces of 40 characters or more holding most of it. */
const encoded=text=>{const longest=Math.max(0,...text.split(' ').map(part=>part.length));return longest>=40&&longest>=text.length*0.5;};
const BLOCK_TAG=/^(p|div|li|ul|ol|h[1-6]|br|hr|tr|td|th|table|section|article|blockquote|pre|header|footer|dt|dd|dl)$/,TAG=/<(\/?)([a-z][a-z0-9]*)\b[^>]*>/gi;
/** @description An HTML posting as blocks: each block-level element's words, a heading (h1 to h6, or wholly bold and short) marked. */
function htmlBlocks(source){
 const out=[];let text='',bold=0,plain=0,inHeading=false,strong=0,at=0;
 const flush=()=>{
  const line=decode(text).replace(/\s+/g,' ').trim();
  if(line&&out.length<MAX_BLOCKS)out.push({text:line,heading:inHeading||bold>0&&plain===0&&line.length<=120,encoded:encoded(line)});
  text='';bold=0;plain=0;
 };
 const add=part=>{text+=part;const n=part.replace(/\s+/g,'').length;if(strong>0)bold+=n;else plain+=n;};
 for(const tag of source.matchAll(TAG)){
  add(source.slice(at,tag.index));at=tag.index+tag[0].length;
  const name=tag[2].toLowerCase(),closing=tag[1]==='/';
  if(name==='strong'||name==='b')strong=Math.max(0,strong+(closing?-1:1));
  else if(BLOCK_TAG.test(name)){flush();if(/^h[1-6]$/.test(name))inHeading=!closing;}
 }
 add(source.slice(at));flush();
 return out;
}
/** @description A plain posting as blocks: one a line, a short line that ends no sentence a heading. */
function plainBlocks(source){
 return source.split(/\r?\n/).map(line=>line.replace(/\s+/g,' ').trim()).filter(Boolean).slice(0,MAX_BLOCKS)
  .map(line=>({text:line,heading:line.length<=80&&!/[.?!,;]$/.test(line)&&line.split(' ').length<=10,encoded:encoded(line)}));
}
/**
 * @description A posting's text as blocks ({text, heading, encoded}), HTML or plain, its first 64,000 characters. Pure.
 * @param {*} description @returns {object[]}
 */
function blocks(description){
 if(typeof description!=='string'||!description.trim())return [];
 const source=description.slice(0,MAX_TEXT).replace(/<!--[\s\S]*?-->/g,' ').replace(/<(script|style)\b[\s\S]*?<\/\1>/gi,' ');
 return /<\/?[a-z][a-z0-9]*\b[^>]*>/i.test(source)?htmlBlocks(source):plainBlocks(source);
}
/** Words too common to place a question in a posting. */
const STOP=new Set(('a about an and are as at be been briefly but by can could describe did do does example explain for from get give got had has have how i if in into is it its me my no not provide share tell '
 +'of on or our please so than that the their them there these they this to us was we were what when where which who why will with would you your yours').split(' '));
/** @description A word's plain stem: -ing, -ed and a plural s dropped. */
const stem=word=>word.length>5&&word.endsWith('ing')?word.slice(0,-3):word.length>4&&word.endsWith('ed')?word.slice(0,-2)
 :word.length>3&&word.endsWith('s')&&!word.endsWith('ss')?word.slice(0,-1):word;
/** @description The question's or block's own words, as stems. @param {string} text @returns {Set<string>} */
const own=text=>new Set(check.norm(text).split(' ').filter(word=>word.length>1&&!STOP.has(word)).map(stem));
/** @description The words of the section a heading at `at` begins: up to an encoded block or the next heading, at most three blocks. */
function sectionAfter(list,at){
 const lines=[];let chars=0,hidden=false;
 for(const block of list.slice(at+1)){
  if(block.heading||lines.length>=MAX_SECTION)break;
  if(block.encoded){hidden=true;break;}
  lines.push(block.text.slice(0,MAX_SECTION_CHARS-chars));chars+=block.text.length;
  if(chars>=MAX_SECTION_CHARS)break;
 }
 return {heading:list[at].text.slice(0,MAX_LINE),lines,...(hidden?{encoded:true}:{})};
}
/**
 * @description The posting's own words where a question appears in it: the block that holds most of the question's own
 * words (two at least, and three in five of them), with the heading above it, or, when that block is a heading, the words
 * of its section. Null when no block does. Pure. @param {string} question The question's words.
 * @param {object[]} list The posting's blocks (blocks()). @returns {{heading:string,lines:string[],encoded?:boolean}|null}
 */
function passage(question,list){
 const want=own(question);if(want.size<2||!Array.isArray(list)||!list.length)return null;
 let best=-1,most=0;
 list.forEach((block,at)=>{
  if(block.encoded)return;
  const have=own(block.text),hits=[...want].filter(word=>have.has(word)).length;
  if(hits>=2&&hits>=want.size*0.6&&hits>most){best=at;most=hits;}
 });
 if(best<0)return null;
 if(list[best].heading)return sectionAfter(list,best);
 const above=list.slice(Math.max(0,best-3),best).reverse().find(block=>block.heading);
 return {heading:above?above.text.slice(0,MAX_LINE):'',lines:[list[best].text.slice(0,MAX_SECTION_CHARS)]};
}
const LIST_FIELDS=new Set(['select','listbox','prompt','radio']);
const NUMBER=/\b(numbers? only|numeric|digits only|number of|how many|in years|whole number)\b/,DATE=/\b(date|mm dd yyyy|dd mm yyyy|mm yyyy)\b/;
/** @description Whether a list's options are a yes and a no (a third may decline). @param {string[]} list @returns {boolean} */
function yesNo(list){
 const plain=list.map(check.norm),yes=o=>/^yes\b/.test(o),no=o=>/^no\b/.test(o);
 return list.length>=2&&list.length<=3&&plain.some(yes)&&plain.some(no)&&plain.every(o=>yes(o)||no(o)||/^(prefer not|decline|i prefer not)\b/.test(o));
}
/**
 * @description What a question's answer box takes: yes-no, list or boxes with the options the cards listed (a list whose
 * options Career's records do not hold has none), date, number, text (a short line) or long (several lines); null when nothing says. Pure.
 * @param {{text:string,options:string[]}} question @param {object[]} jobs The jobs waiting on it, each with the field kind its
 * question id names (field) and whether its card took several choices (multiple). @returns {object|null}
 */
function takes(question,jobs){
 const list=options(question?.options),fields=(jobs||[]).map(job=>job.field).filter(Boolean),plain=check.norm(question?.text);
 const boxes=(jobs||[]).some(job=>job.multiple)||fields.includes('checkbox'),field=fields[0]||'';
 if(list.length)return yesNo(list)?{kind:'yes-no',options:list}:{kind:boxes?'boxes':'list',options:list};
 if(LIST_FIELDS.has(field))return {kind:'list',options:[]};
 if(field==='checkbox')return {kind:'boxes',options:[]};
 if(field==='date'||field!=='textarea'&&DATE.test(plain))return {kind:'date'};
 if(field!=='textarea'&&NUMBER.test(plain))return {kind:'number'};
 return field==='textarea'?{kind:'long'}:field==='text'?{kind:'text'}:null;
}
module.exports={words,link,links,about,options,blocks,passage,takes,yesNo};
