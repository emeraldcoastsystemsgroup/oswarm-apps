/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.79.0, Answers to review (the owner, 2026-11-27: "i would like to review them for now.. so when we have those there will need to have an approval page or on the review page or something .. make it nice"). The page (tools/career-answers-review.html): it reads GET /answers-to-review and draws it at once, then reads the person's waiting question cards from the kernel in their own session (GET /api/apply/cards, Career's only) and hands them to POST /answers-to-review/refresh, which learns them and asks Career's specialist for the drafts still missing; while a draft is being written it reads again every few seconds, never redrawing a card the person is typing in. A written question shows Career's draft read-only with the roles it drew on: Approve sends it as it is, Edit then Approve opens it for editing, Write my own empties the box (Use Career's draft brings it back), Skip sets it aside. A plain question and a check take the person's own answer (the employer's choices when it listed them). Approve (POST /answers-to-review/approve) is a change the page's door keeps while Career is busy; its answer says which jobs went back in Fill in several, which could not and why, and names the cards still waiting on the person's computer, which the page answers in their own session (POST /api/apply/cards/:id/answer, the card's own option for these words or the words, never Keep: Career kept it), then moves the fill-in queue on. Answered automatically has Change answer; Skipped has Review again. Shared with My jobs and the job page: read(), count() (the stage row's badge and Didn't go through's entry) and note(host, postingId), the job page's line when that job waits on a question.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Career 1.79.1: Answered automatically also lists what the person's record and Saved answers answered (how: record), with a line saying where it came from and, when the jobs' answers differ, each job's own. Change answer offers the employer's own choices when it listed them (Approve sends the choice exactly as the employer wrote it), else the box. The cards such a refresh says back are given in the person's own session as an approval's are.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Career 1.79.3 (Roger's Chainguard Greenhouse run, 2026-11-27: Greenhouse emailed a security code after Career's Submit): the person's waiting code cards (a card whose `ask.code` is true, raised by the kernel's run when it could not read the code from his mail) are shown under Codes a site sent you with the kernel's own words and a one-line box (the browser may fill it from a message); Enter code sends the code to that card's own route in the person's own session with keep false, says the kernel's own sentence, and keeps nothing. A code card is never handed to Career's refresh, so no code card is ever learned as a question or kept as an answer. The page reads the cards again every few seconds while it is open, so a card raised after it opened shows, never redrawing one the person is typing in.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.9: an answer from the record that says where it came from (why: a pay answer names the range the employer lists and how Career chose its figure) shows those words under the answer, and under each job's answer when the jobs' answers differ, before the line that says Change answer gives the person's own words; for a pay question (perJob) that line says the person's words go to these jobs only, as a pay answer does since 1.80.7.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.12 (the owner, 2026-11-29: "What did you get when you cracked the code?.. so i need more context.. i can't update answers if I dont have the context of the question"): under each question, What this question is about: what its answer box takes (Yes or No, one choice from a list with its choices, check boxes, a date, a number, a short line or several lines), and for each job (the first five) its company and title with links to the job posting and the application form, where the question sits on that employer's form (the form's page, the section above it, its group) with the field's own help words, and the posting's own words where the question appears in the posting (an encoded block it shows is said, never drawn). It is open on a computer and folds under the question on a phone (412 px), and an answer under Answered automatically keeps it folded until opened; a fold the person opened or closed stays so when the list is drawn again. A check that a person is applying says plainly that only they can do it, on the employer's page, with Open the application form and Skip; only while a job waits on its card on the computer does it keep a box, whose answer Career types into that form once and keeps nowhere.
 * 6 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.16 (the quality plan of 2026-11-30, item 3, "each question shown once"): a question asked by several jobs in other words is one card (Career groups them by meaning within their scope, lib/career-answers-groups.js). Under the question, Also asked as lists the other wordings with their employers and their own choices where they differ, and says the one answer goes to each in its employer's own choices; each job a wording other than the card's asked says its words in the jobs list and in What this question is about. Approve sends the other wordings (also) with the answer, and the card then says which took it and which did not and why.
 * 7 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.17 (the quality plan of 2026-11-30, item 4, AI question analysis): a plain question Career's reading of the person's record answers shows that reading as a one-press draft: the answer, the lines of his record it rests on and how it was read, with Approve (the reading's answer, exactly as shown, kept in Saved answers and reused like any answer of his), Write my own (his own answer instead) and Skip; nothing is typed before he approves it. While a refresh has a reading under way the page reads again for two minutes.
 * 8 | maintainer@emeraldcoastsystemsgroup.com | Career 1.81.0: renders every dropdown/choice option verbatim (radio list <=8, searchable filter >8, checkbox list for multi-select), preselects grounded proposals with a 1-line reason (never preselecting when ungrounded), shows general canonical question prominently with form wording note when different, sends {options:[...]} for multi-select kernel cards, and loads tools/career-answers-review.css.
 */
(()=>{'use strict';
 const API='/api/career-hunter',PAGE=API+'/answers-to-review-ui',FRESH_MS=3000,POLL_MS=4000,SLOW_MS=20000,FAST_FOR_MS=3*60*1000,ASK_EVERY_MS=60000,MAX=2000;
 const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const plural=(n,one,many)=>n+' '+(n===1?one:many);
 let reading=null,last=null;
 /**
  * @description The person's questions to review (GET /answers-to-review): one read at a time, shared for a few seconds.
  * @param {{fresh?:boolean}} [options] @returns {Promise<object>}
  */
 function read({fresh=false}={}){
  if(!fresh&&last&&Date.now()-last.at<FRESH_MS)return Promise.resolve(last.data);
  if(reading)return reading;
  reading=fetch(API+'/answers-to-review',{cache:'no-store'}).then(async response=>{
   const data=await response.json().catch(()=>({}));
   if(!response.ok)throw Error(data.error||'Career could not read the questions waiting for you (HTTP '+response.status+').');
   last={at:Date.now(),data};return data;
  }).finally(()=>{reading=null;});
  return reading;
 }
 /** @description How many questions wait for the person, for a badge; null when it could not be read. @returns {Promise<number|null>} */
 async function count(){try{const data=await read();return Number.isSafeInteger(data?.count)?data.count:null;}catch{return null;}}
 /** @description Every open question with the jobs it holds up. @param {object} data @returns {object[]} */
 const open=data=>[...(data?.written||[]),...(data?.plain||[])];
 /**
  * @description The job page's line when this job waits on a question only the person can answer, with Answers to review.
  * @param {Element} host @param {number} postingId @returns {Promise<void>}
  */
 async function note(host,postingId){
  let data;try{data=await read();}catch{return;}
  const mine=open(data).filter(question=>(question.jobs||[]).some(job=>Number(job.postingId)===Number(postingId)));
  if(!host||!mine.length){if(host)host.hidden=true;return;}
  host.innerHTML=`<div class="notice ar-job-note" role="note"><p><b>This job is waiting for your answer</b> to ${mine.length===1?'a question':mine.length+' questions'} only you can answer: “${esc(mine[0].text)}”.</p>`
   +`<p class="hint">Answer it once on Answers to review: Career keeps your answer and puts this job back in Fill in several.</p><a class="btn primary" href="${PAGE}">Answers to review</a></div>`;
  host.hidden=false;
 }
 /** @description The person's waiting question cards from the kernel, in their own session; only Career's. @returns {Promise<object[]>} */
 async function kernelCards(){
  try{const response=await fetch('/api/apply/cards',{cache:'no-store'});if(!response.ok)return [];
   const data=await response.json();return (Array.isArray(data.cards)?data.cards:[]).filter(card=>card&&card.app==='career-hunter').slice(0,50);}
  catch{return [];}
 }
 /**
  * @description Give one waiting card the person's approved answer in their own session: {options:[...]} for multi-select
  * cards, {option:idx} for single-select choice cards, else {answer} in its box. Keep is never ticked: Career already kept it.
  * @returns {Promise<boolean>} Whether it took it.
  */
 async function answerCard(card,value,values){
  const options=Array.isArray(card?.ask?.options)?card.ask.options:[],norm=text=>String(text).trim().toLowerCase();
  const findIdx=val=>{const at=options.findIndex(option=>option===val);return at>=0?at:options.findIndex(option=>norm(option)===norm(val));};
  let body;
  if(options.length&&(card?.ask?.multiple===true||Array.isArray(values))){
   const list=Array.isArray(values)?values:String(value||'').split(/\s*;\s*/).filter(Boolean);
   const indices=[...new Set(list.map(findIdx).filter(idx=>idx>=0))];
   if(!indices.length)return false;
   body={options:indices,keep:false};
  }else if(options.length){
   const near=findIdx(value);if(near<0)return false;
   body={option:near,keep:false};
  }else body={answer:value,keep:false};
  const response=await fetch('/api/apply/cards/'+encodeURIComponent(card.id)+'/answer',{method:'POST',headers:{'Content-Type':'application/json','X-OSHAL-Apply-Card':'1'},body:JSON.stringify(body),cache:'no-store'});
  return response.ok;
 }
 /** @description Whether a card asks for a code a site sent (the kernel's code card): never a question to learn or keep. */
 const isCode=card=>card?.ask?.code===true;
 window.CareerAnswersReview={PAGE,read,count,note,kernelCards,answerCard,isCode};

 const root=document.getElementById('answersReview');
 if(!root){
  const host=document.getElementById('answersReviewNote'),id=Number(new URLSearchParams(location.search).get('application'));
  if(host&&Number.isSafeInteger(id)&&id>0)void note(host,id);
  return;
 }
 if(!document.querySelector('link[href$="/career-answers-review.css"]')){
  const link=document.createElement('link');link.rel='stylesheet';link.href=API+'/static/career-answers-review.css';document.head.appendChild(link);
 }
 // ── The page ──────────────────────────────────────────────────────────────────────────────────────────────────────
 const $=id=>document.getElementById(id),modes=new Map(),typed=new Map(),done=new Map(),opened=new Map(),CODE_POLL_MS=6000;
 let data=null,cards=[],codes=[],pressing=false,timer=null,startedAt=Date.now(),askedAt=0;
 /** @description One code card: the kernel's own words, a one-line box and Enter code. */
 function codeMarkup(card){
  const id='ar-code-'+String(card.id).slice(-12),lead=card.ask.lead?`<p class="ar-tags"><span class="ar-kind" data-kind="code">${esc(card.ask.lead)}</span></p>`:'';
  return `<article class="ar-card" data-ar-code="${esc(card.id)}" aria-labelledby="${id}-q">${lead}<h3 class="ar-q" id="${id}-q">${esc(card.ask.question)}</h3>`
   +`<div class="ar-box"><label for="${id}">The code</label><input id="${id}" type="text" autocomplete="one-time-code" spellcheck="false" maxlength="32" data-ar-code-box></div>`
   +'<p class="ar-note">Career types it in for you once and keeps no code.</p><div class="ar-actions"><button type="button" class="ck-primary" data-ar-code-act>Enter code</button></div><p class="ar-said" role="status"></p></article>';
 }
 /** @description The code cards as they wait now; a card the person is typing in, or one just answered, stays as it is. */
 function drawCodes(){
  const host=$('codes'),keep=new Map([...host.querySelectorAll('[data-ar-code]')].map(element=>[element.dataset.arCode,element]));
  const busy=element=>Boolean(element)&&(element.hasAttribute('data-done')||element.contains(document.activeElement)||Boolean(element.querySelector('[data-ar-code-box]')?.value));
  const ids=[...new Set([...codes.map(card=>card.id),...[...keep.keys()].filter(id=>busy(keep.get(id)))])];
  host.replaceChildren(...ids.map(id=>{
   if(busy(keep.get(id)))return keep.get(id);
   const holder=document.createElement('div');holder.innerHTML=codeMarkup(codes.find(card=>card.id===id));return holder.firstElementChild;
  }));
  $('codeSection').hidden=!ids.length;
 }
 /** @description Give a code card the code typed in its box, in the person's own session, never kept. */
 async function sendCode(element){
  const box=element.querySelector('[data-ar-code-box]'),said=element.querySelector('.ar-said'),code=box.value.trim();
  if(!code){said.textContent='Type the code first.';box.focus();return;}
  const response=await fetch('/api/apply/cards/'+encodeURIComponent(element.dataset.arCode)+'/answer',{method:'POST',headers:{'Content-Type':'application/json','X-OSHAL-Apply-Card':'1'},body:JSON.stringify({answer:code,keep:false}),cache:'no-store'});
  const result=await response.json().catch(()=>({}));
  if(!response.ok){said.textContent=result.detail||result.error||'The code was not taken (HTTP '+response.status+').';said.setAttribute('data-bad','');return;}
  element.setAttribute('data-done','');box.value='';box.disabled=true;element.querySelector('[data-ar-code-act]')?.remove();
  said.removeAttribute('data-bad');said.textContent=result.result?.said||'Career enters it in the Chrome window it opened.';
 }
 /** @description The person's waiting cards: code cards to this page's own section, the questions to Career. */
 async function readCards(){const all=await kernelCards();codes=all.filter(isCode);drawCodes();return all.filter(card=>!isCode(card));}
 const say=(text,bad=false)=>{$('status').textContent=text;$('status').toggleAttribute('data-bad',bad);};
 const BUTTONS={approve:['Approve','ck-primary'],edit:['Edit then Approve','ck-btn'],own:['Write my own','ck-btn'],skip:['Skip','ck-tertiary'],
  'approve-edit':['Approve','ck-primary'],'approve-own':['Approve my answer','ck-primary'],'use-draft':['Use Career’s draft','ck-btn'],cancel:['Cancel','ck-tertiary'],
  'approve-plain':['Approve','ck-primary'],change:['Change answer','ck-btn'],'approve-change':['Approve','ck-primary'],reopen:['Review again','ck-btn']};
 const actions=names=>`<div class="ar-actions">${names.filter(Boolean).map(name=>`<button type="button" class="${BUTTONS[name][1]}" data-ar-act="${name}">${BUTTONS[name][0]}</button>`).join('')}</div>`;
 const fieldId=question=>'ar-'+question.key.slice(2,14);
 function jobsMarkup(question){
  return `<ul class="ar-jobs" aria-label="Jobs waiting on this question">${(question.jobs||[]).map(job=>`<li><a href="${esc(job.href)}" data-career-tool="career-submissions"><b>${esc(job.company||'Employer')}</b> <span>· ${esc(job.title||'Job')}</span>${job.live?' <span class="ar-live">On your computer now</span>':''}${job.asked?`<span class="ar-asked" data-ar-asked>Asked as “${esc(job.asked)}”</span>`:''}</a></li>`).join('')}</ul>`;
 }
 /**
  * @description The other wordings of a question Career grouped by meaning: each with its employers, how many jobs ask it and,
  * when they differ from the card's, its own choices; one answer here goes to each, in its employer's own choices.
  */
 function alsoMarkup(question){
  const also=question.also||[];if(!also.length)return '';
  const same=list=>JSON.stringify(list||[])===JSON.stringify(question.options||[]);
  const rows=also.map(one=>`<li data-ar-also="${esc(one.key)}"><span class="ar-also-q">“${esc(one.text)}”</span> <span class="ar-also-who">${esc((one.companies||[]).join(', '))}`
   +`${(one.jobs||[]).length?' · '+plural(one.jobs.length,'job','jobs'):''}</span>${(one.options||[]).length&&!same(one.options)?`<span class="ar-also-choices">Its choices: ${choiceWords(one.options)}</span>`:''}</li>`).join('');
  const at=question.scope==='employer'?' at '+esc((question.jobs||[])[0]?.company||'this employer'):'';
  return `<div class="ar-also" data-ar-also-list><p class="ar-also-head"><b>Also asked as</b> ${plural(also.length,'other wording','other wordings')}${at} of this one question. `
   +`Your one answer goes to each, in its employer’s own choices.</p><ul>${rows}</ul></div>`;
 }
 // ── What a question is about ─────────────────────────────────────────────────────────────────────────────────────
 const MOST_ABOUT=5,MOST_CHOICES=12;
 /** @description An employer's address as a link that opens on its own tab, or '' for anything but http and https. */
 const employerLink=(href,words,mark)=>/^https?:\/\//i.test(href||'')?`<a href="${esc(href)}" target="_blank" rel="noopener noreferrer" ${mark}>${words}</a>`:'';
 /** @description The choices of a list, at most twelve, then how many more. */
 function choiceWords(options){
  const shown=options.slice(0,MOST_CHOICES).map(option=>`<span class="ar-choice-word">${esc(option)}</span>`).join(' · ');
  return shown+(options.length>MOST_CHOICES?` · and ${options.length-MOST_CHOICES} more`:'');
 }
 /** @description What the answer box takes, in words: Yes or No, one choice of a list (with its choices), check boxes, a date, a number, a line or several. */
 function takesWords(takes){
  const list=takes?.options||[];
  if(!takes)return '';
  if(takes.kind==='yes-no')return list.every(option=>/^(yes|no)$/i.test(option))?'Yes or No':'Yes or No: '+choiceWords(list);
  if(takes.kind==='list')return list.length?`One choice from a list of ${list.length}: `+choiceWords(list):'One choice from the employer’s list. Its choices are on the employer’s form.';
  if(takes.kind==='boxes')return list.length?`Check boxes: tick any of ${list.length}: `+choiceWords(list):'Check boxes on the form.';
  return {date:'A date',number:'A number',text:'A short line of text',long:'Several lines of text'}[takes.kind]||'';
 }
 /** @description Where a question sits on one employer's form: its page, the section above it and its group, each said once, never the question or the job again. */
 function whereWords(question,job){
  const same=text=>[question.text,job.title,job.company].some(other=>String(other||'').trim().toLowerCase()===String(text).trim().toLowerCase());
  const parts=[...new Set([job.about?.page,job.about?.section,job.about?.group].filter(text=>text&&!same(text)))];
  return parts.map(esc).join(' › ');
 }
 /** @description The posting's own words where the question appears in it: its heading, its lines, and that it shows an encoded block. */
 function postingWords(words){
  if(!words)return '';
  const heading=words.heading?`<b>${esc(words.heading)}</b> `:'',lines=(words.lines||[]).map(esc).join(' ');
  return `<blockquote class="ar-posting" data-ar-posting-words>${heading}${lines}${words.encoded?' <em>The posting shows an encoded block here.</em>':''}</blockquote>`;
 }
 /** @description One job's context: company and title, its posting and form, where the question sits on its form, its help words and the posting's words. */
 function aboutJob(question,job){
  const links=[employerLink(job.posting,'Job posting','data-ar-posting'),employerLink(job.form,'Application form','data-ar-form')].filter(Boolean).join('');
  const where=whereWords(question,job),help=job.about?.help?`<p class="ar-help" data-ar-help>${esc(job.about.help)}</p>`:'';
  return `<div class="ar-about-job" data-ar-about-job="${esc(job.postingId)}"><p class="ar-about-head"><b>${esc(job.company||'Employer')}</b> · ${esc(job.title||'Job')}</p>`
   +(job.asked?`<p class="ar-where" data-ar-asked-as>Asked as: “${esc(job.asked)}”</p>`:'')
   +(links?`<p class="ar-links">${links}</p>`:'')+(where?`<p class="ar-where" data-ar-where>On the form: ${where}</p>`:'')+help
   +(job.words?`<p class="ar-said-in">In the posting:</p>`+postingWords(job.words):'')+'</div>';
 }
 /**
  * @description Whether the context opens by itself: for a question that waits for the person, on a computer, not on a
  * phone; an answer Career gave keeps it folded until opened; a fold the person opened or closed stays so.
  */
 const opens=(key,section)=>opened.has(key)?opened.get(key):section!=='automatic'&&!window.matchMedia('(max-width: 640px)').matches;
 /** @description What this question is about: what the answer box takes and each job's context, in a fold under the question. */
 function aboutMarkup(question,section){
  const jobs=(question.jobs||[]).slice(0,MOST_ABOUT),takes=takesWords(question.takes),more=(question.jobs||[]).length-jobs.length;
  if(!jobs.length&&!takes)return '';
  return `<details class="ar-about" data-ar-about${opens(question.key,section)?' open':''}><summary>What this question is about</summary>`
   +(takes?`<p class="ar-takes" data-ar-takes><b>The answer box takes:</b> ${takes}</p>`:'')+jobs.map(job=>aboutJob(question,job)).join('')
   +(more>0?`<p class="ar-note">And ${plural(more,'more job','more jobs')}: each one’s page is linked above.</p>`:'')+'</details>';
 }
 /** @description What a card is and how many jobs it is for: an answer Career gave from the record says so, never "Only you can answer". */
 function tags(question,section){
  const record=section==='automatic'&&question.answer?.how==='record',n=(question.jobs||[]).length;
  const kind=record?(question.answer.source==='saved'?'From your Saved answers':'From your record'):question.kind==='written'?'Written question':question.kind==='check'?'A check that you are a person':'Only you can answer';
  const count=!n?'':section==='automatic'?`<span>For ${plural(n,'job','jobs')}</span>`:`<span>${plural(n,'job waits','jobs wait')} on it</span>`;
  return `<p class="ar-tags"><span class="ar-kind" data-kind="${esc(record?'record':question.kind)}">${kind}</span>${count}</p>`;
 }
 const drawnFrom=roles=>roles?.length?`<p class="ar-from" data-ar-from>Drawn from: ${roles.map(role=>`<b>${esc([role.title,role.org].filter(Boolean).join(' at '))}</b>`).join('; ')}</p>`:'';
 function box(question,label,text,readonly,rows=5){
  const id=fieldId(question);
  return `<div class="ar-box"><label for="${id}">${label}</label><textarea id="${id}" data-ar-text rows="${rows}" maxlength="${MAX}"${readonly?' readonly':''}>${esc(text)}</textarea><p class="ar-count" data-ar-count aria-live="polite">${text.length.toLocaleString()} / 2,000</p></div>`;
 }
 function writtenBody(question){
  const mode=modes.get(question.key)||'view',draft=question.draft||{state:'pending'};
  if(mode==='view'&&draft.state==='pending')return `<div class="ar-wait" role="status" data-ar-pending>Career is drafting an answer from your record and the cover letter it wrote for this job…</div>`+actions(['own','skip']);
  if(mode==='view'&&draft.state==='failed')return `<p class="ar-why" data-ar-why>${esc(draft.why)}</p>`+actions(['own','skip']);
  if(mode==='own')return box(question,'Your answer',typed.has(question.key)?typed.get(question.key):'',false)+actions(['approve-own',draft.state==='ready'?'use-draft':'','cancel']);
  const text=mode==='edit'&&typed.has(question.key)?typed.get(question.key):draft.text||'';
  return box(question,mode==='edit'?'Edit Career’s draft':'Career’s draft',text,mode==='view')+drawnFrom(draft.roles)
   +'<p class="ar-note">Career wrote this from your record. Approve it only if every word of it is true.</p>'+(mode==='edit'?actions(['approve-edit','cancel']):actions(['approve','edit','own','skip']));
 }
 /** @description Whether a choice question allows selecting multiple options. */
 const isMulti=question=>question?.multiple===true||question?.takes?.kind==='boxes';
 /** @description One-line grounded proposal banner shown above choices when a proposal exists. */
 function proposalMarkup(proposal){
  if(!proposal||!proposal.value)return '';
  const reason=proposal.reason?` — <span class="ar-proposal-reason">${esc(proposal.reason)}</span>`:'';
  return `<p class="ar-proposal" data-ar-proposal><b>Proposed:</b> “${esc(proposal.value)}”${reason}</p>`;
 }
 /** @description Every option the form offers, verbatim: checkboxes for multi-select, radios for single-select, searchable filter above >8 options, preselecting a grounded proposal only. */
 function choices(question,chosen,proposal=null){
  const id=fieldId(question),options=question.options||[],multi=isMulti(question),type=multi?'checkbox':'radio';
  const selected=new Set(Array.isArray(chosen)?chosen:chosen?[chosen]:[]);
  const filter=options.length>8?`<div class="ar-filter-wrap"><input type="search" class="ar-filter" data-ar-filter placeholder="Filter ${options.length} options…" aria-label="Filter options"></div>`:'';
  const rows=options.map((option,idx)=>{
   const checked=selected.has(option),isProp=proposal&&proposal.option===idx;
   return `<label class="ar-choice" data-ar-choice-idx="${idx}"${isProp?' data-proposed="true"':''}><input type="${type}" name="${id}" value="${esc(option)}"${checked?' checked':''}><span>${esc(option)}</span></label>`;
  }).join('');
  return `<fieldset class="ar-choices" data-ar-multi="${multi?'true':'false'}"><legend>${multi?'Choose all that apply':'Your answer'}</legend>${proposalMarkup(proposal)}${filter}<div class="ar-choices-list">${rows}</div><p class="ar-filter-empty" data-ar-filter-empty hidden>No options match your filter.</p></fieldset>`;
 }
 /**
  * @description A check that a person is applying with no form waiting on it now: only the person can do it, on the
  * employer's page, so the card says so, links that page and offers Skip; it takes no answer here.
  */
 function checkBody(question){
  const job=(question.jobs||[]).find(one=>one.form||one.posting),open=job?employerLink(job.form||job.posting,'Open the application form','class="ck-primary" data-ar-open-form'):'';
  return '<p class="ar-note ar-check" data-ar-check>This checks that a person is applying, so only you can do it, on the employer’s page. Career never answers it, drafts it or keeps an answer to it.</p>'
   +`<div class="ar-actions">${open}<button type="button" class="${BUTTONS.skip[1]}" data-ar-act="skip">${BUTTONS.skip[0]}</button></div>`;
 }
 /**
  * @description Career's reading of the person's record for a plain question, as a one-press draft: its answer, the lines of
  * his record it rests on and how it was read. Approve sends the answer exactly as shown; Write my own opens his own answer.
  */
 function readingBody(question){
  const draft=question.draft,options=question.options||[];
  if(modes.get(question.key)==='own'){const chosen=typed.get(question.key)||'';return (options.length?choices(question,chosen):box(question,'Your answer',chosen,false,2))+actions(['approve-plain','cancel']);}
  const lines=(draft.evidence||[]).map(item=>`<li><q>${esc(item.text)}</q>${item.from&&item.from!==item.text?`<span class="ar-from-line">${esc(item.from)}</span>`:''}</li>`).join('');
  return `<div class="ar-reading" data-ar-reading><p class="ar-reading-head">Career’s reading of your record</p><p class="ar-answer" data-ar-reading-answer>${esc(draft.text)}</p>`
   +(lines?`<p class="ar-note">From your record:</p><ul class="ar-evidence" data-ar-evidence>${lines}</ul>`:'')
   +(draft.reasoning?`<p class="ar-reasoning" data-ar-reasoning>${esc(draft.reasoning)}</p>`:'')+'</div>'
   +'<p class="ar-note">Career read this from your record. It is typed only after you approve it; approved, it is kept in Saved answers and given to every form that asks this.</p>'
   +actions(['approve','own','skip']);
 }
 function plainBody(question){
  const options=question.options||[],proposal=question.proposal||null;
  if(question.kind==='check'&&!(question.jobs||[]).some(job=>job.live))return checkBody(question);
  if(question.kind==='plain'&&!options.length&&question.draft?.basis==='inference'&&question.draft.state==='ready'&&question.draft.text)return readingBody(question);
  const chosen=typed.has(question.key)?typed.get(question.key):(proposal&&proposal.value?proposal.value:'');
  const input=options.length?choices(question,chosen,proposal):box(question,'Your answer',typeof chosen==='string'?chosen:'',false,2);
  const words=question.kind==='check'?'This checks that a person is applying, so only you can do it. Find the answer on the employer’s page: Approve types yours into the form waiting on your computer now, and Career keeps no answer to it.'
   :'Career keeps your answer in Saved answers and gives it to every form that asks this.';
  return input+`<p class="ar-note">${words}</p>`+actions(['approve-plain','skip']);
 }
 const SOURCE={record:'Career answered this from your record. Change it and Career gives your words to every form that asks this.',
  saved:'Career answered this from your Saved answers. Change it and Career gives your words to every form that asks this.',
  // A pay answer is each job's own (1.80.7): changed, it goes to the jobs listed here only.
  recordJobs:'Career answered this from your record. Change it and Career gives your words to these jobs only.',
  savedJobs:'Career answered this from your Saved answers. Change it and Career gives your words to these jobs only.'};
 const jobName=(question,id)=>{const job=(question.jobs||[]).find(one=>Number(one.postingId)===Number(id));return job?`${job.company||'Employer'} · ${job.title||'Job'}`:'Job '+id;};
 /** @description An answer given without the person: each job's own when they differ; where it came from; Change answer (the employer's choices when it listed them). */
 function autoBody(question){
  const answer=question.answer||{},chosen=typed.has(question.key)?typed.get(question.key):answer.value;
  if(modes.get(question.key)==='change')return ((question.options||[]).length?choices(question,chosen):box(question,'Change the answer',chosen,false))+actions(['approve-change','cancel']);
  const each=Array.isArray(answer.each)&&answer.each.length>1;
  const said=why=>why?`<span class="ar-why-from" data-ar-why-from>${esc(why)}</span>`:'';
  const shown=each?`<ul class="ar-each" data-ar-used>${answer.each.map(one=>`<li><span>${esc(jobName(question,one.postingId))}</span> <b>${esc(one.value)}</b>${one.why?' '+said(one.why):''}</li>`).join('')}</ul>`
   :`<p class="ar-answer" data-ar-used>${esc(answer.value)}</p>`;
  // A rule that says where its answer came from (a pay answer: which employer's range) is shown in its own words.
  const own=answer.how==='record'&&!each&&answer.why?`<p class="ar-note" data-ar-why-from>${esc(answer.why)}</p>`:'';
  const note=question.perJob?(answer.source==='saved'?SOURCE.savedJobs:SOURCE.recordJobs):SOURCE[answer.source]||SOURCE.record;
  const from=answer.how==='record'?own+`<p class="ar-note" data-ar-source>${note}</p>`:drawnFrom(answer.roles);
  return shown+from+actions(['change']);
 }
 /** @description What the card of an approved answer says: what was kept, which jobs went back, which could not and why. */
 function doneBody(question,result){
  const name=id=>{const job=(question.jobs||[]).find(one=>Number(one.postingId)===Number(id));return job?`${job.company} · ${job.title}`:'Job '+id;};
  const lines=[result.kept===false?'Answered. Career keeps no answer to a check.':'Saved to your Saved answers.'];
  if(result.back.length)lines.push(`${plural(result.back.length,'job went','jobs went')} back in Fill in several: ${result.back.map(name).join('; ')}.`);
  if(result.cards)lines.push(`Career gave your answer to the ${result.cards===1?'form':result.cards+' forms'} waiting on your computer.`);
  // A grouped question: which other wordings took the answer, in their own choices, and which did not and why.
  const wording=key=>(question.also||[]).find(one=>one.key===key)?.text||'another wording';
  if(result.also?.length)lines.push(`Also answered: ${result.also.map(one=>`“${wording(one.key)}” (${one.value})`).join('; ')}.`);
  for(const one of result.missed||[])lines.push(`Not answered: “${wording(one.key)}” (${String(one.why||'').replace(/\.$/,'')}).`);
  for(const item of result.refused)lines.push(`Not put back: ${name(item.postingId)} (${String(item.why||'').replace(/\.$/,'')}).`);
  return `<div class="ar-done" role="status">${lines.map((line,index)=>`<p>${index?'':'<b>'}${esc(line)}${index?'':'</b>'}</p>`).join('')}</div>`;
 }
 function card(question,section){
  const body=done.has(question.key)?doneBody(question,done.get(question.key)):section==='automatic'?autoBody(question):question.kind==='written'?writtenBody(question):plainBody(question);
  const heading=question.canonical&&question.canonical!==question.text?question.canonical:question.text;
  const wording=question.canonical&&question.canonical!==question.text?`<p class="ar-form-wording" data-ar-form-wording>Form wording: “${esc(question.text)}”</p>`:'';
  return `<article class="ar-card" data-ar="${esc(question.key)}" data-ar-kind="${esc(question.kind)}" data-ar-section="${section}" aria-labelledby="${fieldId(question)}-q">`
   +tags(question,section)+`<h3 class="ar-q" id="${fieldId(question)}-q">${esc(heading)}</h3>`+wording+alsoMarkup(question)+jobsMarkup(question)+aboutMarkup(question,section)+body+'<p class="ar-said" role="status"></p></article>';
 }
 const find=key=>[...(data?.written||[]),...(data?.plain||[]),...(data?.automatic||[]),...(data?.skipped||[])].find(question=>question.key===key)||done.get(key)?.question;
 /** @description Whether a card holds something the person is doing (typing, editing) that a redraw would lose. */
 const busyCard=element=>!!element&&!done.has(element.dataset.ar)&&(element.contains(document.activeElement)||(modes.get(element.dataset.ar)||'view')!=='view');
 function section(listId,sectionId,items,kind){
  const host=$(listId),keep=new Map([...host.querySelectorAll('[data-ar]')].map(element=>[element.dataset.ar,element]));
  const shown=[...items,...[...done.values()].filter(item=>item.section===kind&&!items.some(one=>one.key===item.question.key)).map(item=>item.question)];
  host.replaceChildren(...shown.map(question=>{
   const kept=keep.get(question.key);if(busyCard(kept))return kept;
   const holder=document.createElement('div');holder.innerHTML=card(question,kind);return holder.firstElementChild;
  }));
  $(sectionId).hidden=!shown.length;
 }
 function modeLine(){
  const auto=data?.auto===true;
  $('arMode').innerHTML=auto?'<b>Career answers written questions without your review.</b> Each one is still listed below, for you to change. <a href="'+API+'/saved-answers-ui">Change this in Saved answers</a>'
   :'<b>Written questions wait for your review.</b> Career uses a draft only after you approve it. <a href="'+API+'/saved-answers-ui">Change this in Saved answers</a>';
  $('arMode').hidden=false;
 }
 function draw(){
  modeLine();
  const n=data?.count||0;$('arCount').textContent=String(n);$('arCount').hidden=!n;$('arCount').setAttribute('aria-label',plural(n,'question waits','questions wait')+' for you');
  section('written','writtenSection',data?.written||[],'written');section('plain','plainSection',data?.plain||[],'plain');section('automatic','autoSection',data?.automatic||[],'automatic');
  const skipped=data?.skipped||[];$('skippedSection').hidden=!skipped.length;$('skippedCount').textContent=skipped.length?'('+skipped.length+')':'';
  $('skipped').innerHTML=skipped.map(question=>`<div class="ar-skip-row" data-ar="${esc(question.key)}" data-ar-section="skipped"><p>${esc(question.text)}</p>${actions(['reopen'])}</div>`).join('');
  $('empty').hidden=!!(n||(data?.automatic||[]).length||done.size);
  const unread=(data?.unread||[]).length?'Career could not read some of your records just now, so a question may be missing. Try again in a moment.':'';
  say(unread||(n?`${plural(n,'question waits','questions wait')} for you, holding up ${plural(data.jobs||0,'job','jobs')}.`:''));
 }
 // A refresh that started a reading of the record: the page reads again until then (readUntil).
 let readUntil=0;
 const pending=()=>(data?.written||[]).some(question=>question.draft?.state==='pending')||Date.now()<readUntil;
 /** Read again while a draft is being written: often at first, then slowly; ask for drafts again now and then while Career was busy. */
 function later(){
  clearTimeout(timer);if(!pending())return;
  timer=setTimeout(async()=>{
   try{if(Date.now()-askedAt>ASK_EVERY_MS)await refresh();else{data=await read({fresh:true});draw();}}catch(error){console.warn('career: answers to review unread',error.message);}
   later();
  },Date.now()-startedAt<FAST_FOR_MS?POLL_MS:SLOW_MS);
 }
 /** Hand Career the waiting cards and learn what waits; a refusal while Career is busy leaves the list as read. */
 async function refresh(){
  askedAt=Date.now();cards=await readCards();
  const response=await fetch(API+'/answers-to-review/refresh',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({cards}),cache:'no-store',careerBatch:true});
  if(!response.ok)return;
  data=await response.json();last={at:Date.now(),data};draw();
  if(data.analysing)readUntil=Date.now()+2*60*1000;
  if(data.answerCards?.length)await giveCards(data.answerCards);
  // Jobs the record settled went back in Fill in several: move the queue on, as an approval here does.
  if(data.back?.length)void fetch(API+'/apply-batch/advance',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}',cache:'no-store',careerBatch:true}).catch(()=>{});
 }
 /** Answer the cards still waiting with the approved words, in the person's own session. @returns {Promise<number>} How many took it. */
 async function giveCards(list){
  let given=0;if(!list?.length)return 0;
  if(list.some(item=>!cards.some(one=>one.id===item.card)))cards=await readCards();
  for(const item of list){const found=cards.find(one=>one.id===item.card);try{if(found&&await answerCard(found,item.value,item.values))given+=1;}catch(error){console.warn('career: card not answered',error.message);}}
  return given;
 }
 /** Approve one answer; the door keeps the change while Career is busy and sends it by itself. */
 async function approve(element,key,value,how,values=null){
  const question=find(key);if(!question)return;
  element.setAttribute('data-busy','');element.querySelectorAll('button,textarea,input').forEach(control=>{control.disabled=true;});
  // A question Career grouped by meaning: the answer goes to its other wordings too.
  const also=(question.also||[]).map(one=>one.key);
  const response=await fetch(API+'/answers-to-review/approve',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key,value,...(Array.isArray(values)?{values}:{}),how,...(also.length?{also}:{})}),cache:'no-store'});
  const result=await response.json().catch(()=>({}));
  if(!response.ok)throw Error(result.error||'Your answer was not saved (HTTP '+response.status+').');
  const given=await giveCards(result.answerCards);
  if(result.back?.length)void fetch(API+'/apply-batch/advance',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}',cache:'no-store',careerBatch:true}).catch(()=>{});
  modes.delete(key);typed.delete(key);
  done.set(key,{question,section:element.dataset.arSection==='automatic'?'automatic':question.kind==='written'?'written':'plain',kept:result.kept,back:result.back||[],refused:result.refused||[],cards:given,
   also:result.also||[],missed:result.missed||[]});
  data=result;last={at:Date.now(),data};draw();
 }
 /** @description The words in a card's box, its chosen radio option, or its checked multi-select options. @returns {{value:string,values:string[]|null}} */
 function given(element){
  const boxes=[...element.querySelectorAll('input[type=checkbox]')];
  if(boxes.length){const picked=boxes.filter(box=>box.checked).map(box=>box.value);return {value:picked.join('; '),values:picked};}
  const chosen=element.querySelector('input[type=radio]:checked');if(chosen)return {value:chosen.value,values:null};
  const box=element.querySelector('[data-ar-text]');return {value:box?box.value.trim():'',values:null};
 }
 async function act(element,name){
  const key=element.dataset.ar,question=find(key);if(!question)return;
  const redraw=focus=>{const holder=document.createElement('div');holder.innerHTML=card(question,element.dataset.arSection);const fresh=holder.firstElementChild;element.replaceWith(fresh);
   if(focus){const box=fresh.querySelector('[data-ar-text]');if(box){box.focus();box.setSelectionRange(box.value.length,box.value.length);}}};
  if(['edit','own','change','use-draft','cancel'].includes(name)){
   if(name==='cancel'){modes.delete(key);typed.delete(key);}else if(name==='use-draft'){modes.set(key,'edit');typed.delete(key);}else{modes.set(key,name);typed.delete(key);}
   redraw(name!=='cancel');return;
  }
  if(name==='skip'||name==='reopen'){
   const response=await fetch(API+'/answers-to-review/'+(name==='skip'?'skip':'reopen'),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key}),cache:'no-store'});
   const result=await response.json().catch(()=>({}));if(!response.ok)throw Error(result.error||'That did not save (HTTP '+response.status+').');
   data=result;last={at:Date.now(),data};draw();say(name==='skip'?'Skipped. It waits under Skipped until you review it again.':'Back on your list.');return;
  }
  const picked=name==='approve'?{value:question.draft?.text||'',values:null}:given(element),value=picked.value,values=picked.values;
  if(!value){element.querySelector('.ar-said').textContent=question.options?.length?'Choose an answer first.':'Write your answer first.';element.querySelector('[data-ar-text]')?.focus();return;}
  if(value.length>MAX){element.querySelector('.ar-said').textContent='An answer is at most 2,000 characters.';return;}
  const how=name==='approve-own'?'own':name==='approve-plain'?(question.proposal&&value===question.proposal.value?'approved':'own'):name==='approve'?'approved':value===question.draft?.text?'approved':'edited';
  await approve(element,key,value,how,values);
 }
 // A fold the person opened or closed stays so when the list is drawn again.
 root.addEventListener('toggle',event=>{const fold=event.target;if(!fold?.matches?.('[data-ar-about]'))return;const key=fold.closest('[data-ar]')?.dataset.ar;if(key)opened.set(key,fold.open);},true);
 root.addEventListener('input',event=>{
  const element=event.target.closest('[data-ar]');if(!element)return;
  if(event.target.matches('[data-ar-filter]')){
   const q=event.target.value.trim().toLowerCase();let shown=0;
   element.querySelectorAll('label.ar-choice').forEach(label=>{const ok=!q||label.textContent.toLowerCase().includes(q);label.hidden=!ok;if(ok)shown+=1;});
   const empty=element.querySelector('[data-ar-filter-empty]');if(empty)empty.hidden=shown>0;
   return;
  }
  const key=element.dataset.ar;
  if(event.target.type==='checkbox'){
   typed.set(key,[...element.querySelectorAll('input[type=checkbox]:checked')].map(box=>box.value));
  }else typed.set(key,event.target.value);
  const counter=element.querySelector('[data-ar-count]');if(counter&&event.target.matches('[data-ar-text]'))counter.textContent=event.target.value.length.toLocaleString()+' / 2,000';
 });
 root.addEventListener('click',event=>{
  const entered=event.target.closest('button[data-ar-code-act]');
  if(entered){
   const element=entered.closest('[data-ar-code]');entered.disabled=true;
   void sendCode(element).catch(error=>{const said=element.querySelector('.ar-said');said.textContent=error.message;said.setAttribute('data-bad','');}).finally(()=>{entered.disabled=false;});
   return;
  }
  const button=event.target.closest('button[data-ar-act]');if(!button||pressing)return;
  const element=button.closest('[data-ar]');if(!element)return;
  pressing=true;
  act(element,button.dataset.arAct).catch(error=>{
   element.removeAttribute('data-busy');element.querySelectorAll('button,textarea,input').forEach(control=>{control.disabled=false;});
   const said=element.querySelector('.ar-said');if(said){said.textContent=error.message;said.setAttribute('data-bad','');}else say(error.message,true);
  }).finally(()=>{pressing=false;});
 });
 async function boot(){
  try{data=await read({fresh:true});draw();}catch(error){say(error.message,true);}
  try{await refresh();}catch(error){console.warn('career: answers to review not refreshed',error.message);}
  later();
  // A code card can be raised while the page is open: read the cards again now and then, while it is showing.
  setInterval(()=>{if(document.visibilityState==='visible')void readCards().catch(()=>{});},CODE_POLL_MS);
 }
 void boot();
})();
