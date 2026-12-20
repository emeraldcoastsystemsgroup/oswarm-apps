(()=>{'use strict';
 const API='/api/career-hunter',MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
 /** The states that are still moving, so the page reads them again. */
 const POLLING=new Set(['queued','running','waiting','ready']);
 /** The states that keep a job's Send step on the run instead of the ways to send. */
 const SHOWN=new Set(['approved','queued','running','waiting','ready','paused','failed','not_seen']);
 const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const CAPTCHA_RESTART_TIP='Blocked by CAPTCHA — stay available at your browser to solve the CAPTCHA within the 5-minute window so Career can pick back up and continue automatically.';
 const CAPTCHA_LIVE_NOTICE='Paused for CAPTCHA (5-minute timeout) — solve the CAPTCHA in the Chrome window and Career will pick right back up and continue automatically.';
 const CAPTCHA_RE=/\bcaptcha\b|verify you are human|check that you are a person|solve the (?:site['’]s )?(?:captcha )?check|site['’]s check/i;
 function isCaptchaRun(run,line=''){
  const live=run?.live||{};
  if(live.reason?.kind==='check'||(run?.handBacks||[]).at(-1)?.kind==='check')return true;
  return [line,run?.reason,live.reason?.text,live.line].some(v=>CAPTCHA_RE.test(String(v||'')));
 }
 function ensureCaptchaStyles(){
  if(typeof document==='undefined'||!document.head||document.getElementById('assistCaptchaStyle'))return;
  const s=document.createElement('style');s.id='assistCaptchaStyle';
  s.textContent='.assist-captcha-notice{border-color:color-mix(in srgb,var(--ds-warn-ink,var(--status-warning,#d97706)) 50%,var(--ds-edge,var(--line)));background:color-mix(in srgb,var(--ds-warn-ink,var(--status-warning,#d97706)) 12%,var(--ds-surface,var(--panel)));font-weight:600}'
   +'.assist-run .actions .btn[data-captcha-blocked="true"]{position:relative;border-color:var(--ds-warn-ink,var(--status-warning,#d97706));box-shadow:0 0 0 1.5px color-mix(in srgb,var(--ds-warn-ink,var(--status-warning,#d97706)) 42%,transparent)}'
   +'.assist-run [data-captcha-tip]{position:relative}'
   +'.assist-run [data-captcha-tip]:hover::after,.assist-run [data-captcha-tip]:focus-visible::after{content:attr(data-captcha-tip);position:absolute;left:0;bottom:calc(100% + 8px);z-index:40;width:max-content;max-width:min(340px,84vw);padding:8px 11px;border-radius:10px;border:1px solid var(--ds-warn-ink,var(--status-warning,#d97706));background:var(--ds-surface,var(--panel,#0f172a));color:var(--ds-ink,var(--text,#f8fafc));font-size:12.5px;font-weight:600;line-height:17px;white-space:normal;text-align:left;box-shadow:0 10px 24px rgba(0,0,0,.32);pointer-events:none}';
  document.head.append(s);
 }
 function ensureSeenStyles(){
  if(typeof document==='undefined'||!document.head||document.getElementById('assistSeenStyle'))return;
  const s=document.createElement('style');s.id='assistSeenStyle';
  s.textContent='.assist-seen{margin:12px 0;padding:10px 12px;border:1px solid var(--ds-edge,var(--line,#d6dce5));border-radius:var(--ds-radius-m,10px);background:var(--ds-surface-2,var(--panel2,transparent));max-width:100%;box-sizing:border-box}'
   +'.assist-seen>summary{display:flex;align-items:center;min-height:44px;cursor:pointer;font-weight:600}'
   +'.assist-seen-body{display:grid;gap:6px;margin-top:6px;min-width:0}'
   +'.assist-seen .seen-url{display:inline-flex;align-items:center;min-height:44px;max-width:100%;overflow-wrap:anywhere;word-break:break-word;color:var(--ds-accent-ink,var(--accent));font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px}'
   +'.assist-seen .seen-heading{margin:0;font-size:13.5px;overflow-wrap:anywhere}'
   +'.assist-seen .seen-buttons{list-style:none;margin:2px 0 0;padding:0;display:flex;flex-wrap:wrap;gap:6px}'
   +'.assist-seen .seen-buttons li{padding:4px 9px;border:1px solid var(--ds-edge,var(--line,#d6dce5));border-radius:8px;background:var(--ds-surface,var(--panel));font-size:12.5px;line-height:1.35;max-width:100%;overflow-wrap:anywhere}'
   +'.assist-seen .seen-buttons li[data-disabled="true"]{opacity:.72;border-style:dashed}';
  document.head.append(s);
 }
 /** @description Strip query, fragment, and userinfo from an http(s) page address, bounded to 300 chars. Pure. */
 function safeHttpUrl(raw){
  if(typeof raw!=='string')return '';
  const bare=raw.trim().split(/[?#]/)[0].trim();if(!bare)return '';
  try{const u=new URL(bare);if(u.protocol!=='http:'&&u.protocol!=='https:')return '';return `${u.protocol}//${u.hostname.toLowerCase()}${u.port?':'+u.port:''}${u.pathname}`.slice(0,300);}
  catch{return '';}
 }
 /** @description Normalize bounded WaitSeen object ({url, heading, buttons}) for safe display. Pure. */
 function normalizeSeen(raw){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
  const url=safeHttpUrl(raw.url),heading=typeof raw.heading==='string'?raw.heading.replace(/\s+/g,' ').trim().slice(0,200):'';
  const buttons=(Array.isArray(raw.buttons)?raw.buttons:[]).filter(b=>b&&typeof b==='object'&&!Array.isArray(b)).slice(0,50).map(b=>{
   const label=typeof b.label==='string'?b.label.replace(/\s+/g,' ').trim().slice(0,120):'';
   const auto=typeof b.auto==='string'?b.auto.replace(/\s+/g,' ').trim().slice(0,120):'';
   if(!label&&!auto)return null;
   return {label:label||auto,enabled:typeof b.enabled==='boolean'?b.enabled:null};
  }).filter(Boolean);
  return url||heading||buttons.length?{url,heading,buttons}:null;
 }
 function latestSeen(list,newestFirst=true){
  if(!Array.isArray(list))return null;
  let best=null,bestTime=-Infinity;
  for(let i=0;i<list.length;i+=1){
   const item=list[i],s=normalizeSeen(item?.seen);if(!s)continue;
   const t=Date.parse(item?.at||'');
   if(Number.isFinite(t)){if(!best||t>bestTime||(t===bestTime&&!newestFirst)){best=s;bestTime=t;}}
   else if(!best||(!Number.isFinite(bestTime)&&!newestFirst)){best=s;}
  }
  return best;
 }
 /** @description Latest valid WaitSeen context carried on a run (live reason, live handBacks, or persisted lastSeen). Pure. */
 function seenOf(run){
  if(!run||typeof run!=='object')return null;
  return normalizeSeen(run.live?.reason?.seen)||latestSeen(run.live?.handBacks,true)||normalizeSeen(run.lastSeen)||latestSeen(run.handBacks,false)||null;
 }
 /** @description Stable signature of a run's visible WaitSeen context so live polls only repaint when it changes. Pure. */
 function seenKey(run){const s=seenOf(run);return s?JSON.stringify(s):'';}
 function seenEl(tag,attrs,...children){
  const node=document.createElement(tag);
  if(attrs)for(const [k,v] of Object.entries(attrs)){
   if(v===null||v===undefined||v===false)continue;
   if(v===true)node.setAttribute(k,'');
   else if(k==='className')node.className=v;
   else node.setAttribute(k,String(v));
  }
  for(const child of children){
   if(child===null||child===undefined||child===false)continue;
   node.append(typeof child==='string'?document.createTextNode(child):child);
  }
  return node;
 }
 /** @description Mount pure zero-innerHTML WaitSeen page context into #assistSeenHost (clears host when absent). */
 function mountSeen(run,host){
  if(!host)return;
  const seen=seenOf(run);
  if(!seen){host.replaceChildren();return;}
  ensureSeenStyles();
  const body=seenEl('div',{className:'assist-seen-body'});
  if(seen.url){
   body.append(seenEl('a',{className:'seen-url',href:seen.url,target:'_blank',rel:'noopener noreferrer'},seen.url));
  }
  body.append(seenEl('p',{className:seen.heading?'seen-heading':'hint seen-heading'},seen.heading?`Heading: ${seen.heading}`:'No page heading shown'));
  if(seen.buttons.length){
   const ul=seenEl('ul',{className:'seen-buttons','aria-label':'Buttons and links on the page'});
   for(const b of seen.buttons){
    ul.append(seenEl('li',{'data-disabled':b.enabled===false?'true':null},b.enabled===false?`${b.label} (disabled)`:b.label));
   }
   body.append(seenEl('p',{className:'hint seen-heading'},'Buttons and links on the page:'),ul);
  }
  const details=seenEl('details',{className:'assist-seen',id:'assistSeen',open:true},seenEl('summary',null,'Page Career saw'),body);
  host.replaceChildren(details);
 }
 const btn=(text,action,primary=false,extra='')=>`<button type="button" class="btn${primary?' primary':''}" data-action="${action}"${extra}>${text}</button>`;
 const PLATFORMS={windows:'Windows',win32:'Windows',linux:'Linux',darwin:'Mac',macos:'Mac',mac:'Mac'};
 /** @description Formatted computer label including platform when known (delegates to CareerApplyReady.labelOf when loaded). @param {object} worker @returns {string} */
 function deviceLabel(worker){
  if(window.CareerApplyReady?.labelOf)return window.CareerApplyReady.labelOf(worker);
  const host=String(worker?.hostname||'').trim(),sys=PLATFORMS[String(worker?.platform||'').trim().toLowerCase()]||'';
  if(!host)return sys?`Your ${sys} computer`:'Your computer';
  return sys?`${host}, your ${sys} computer`:host;
 }
 /**
  * @description Whether Fill it in on my Chrome can run, and on which computer: the person's chosen Job Apply device when they
  * chose one, else their only connected Orbit computer, and only when it reports browser-apply.
  * @param {object|null} availability CareerSubmit.workers(). @returns {{ready:boolean,name:string}}
  */
 function device(availability){
  const orbits=(availability?.workers||[]).filter(w=>w.kind==='orbit'),can=w=>!!w&&w.available===true&&Array.isArray(w.features)&&w.features.includes('browser-apply');
  if(availability?.reason==='selected_apply_device_gone')return {ready:false,name:''};
  if(availability?.selectionConfigured){const chosen=orbits.find(w=>String(w.id||w.clientId)===String(availability.selectedDeviceId));return can(chosen)?{ready:true,name:deviceLabel(chosen)}:{ready:false,name:''};}
  const offered=orbits.filter(can);return offered.length===1?{ready:true,name:deviceLabel(offered[0])}:{ready:false,name:''};
 }
 /**
  * @description The first way to send. On the person's Job Apply computer it is the button; while Applications paused is on
  * the button is off and the card says so with Turn the pause off. When the saved computer is gone, not connected or not
  * able, or none was chosen among several, the card says which and offers each connected computer that can (Use …), or
  * Check again when none can (tools/career-apply-ready.js). '' for a person with no computer connected and none chosen.
  * @param {object|null} availability CareerSubmit.workers(). @param {{on:boolean,since:string|null}|null} [paused] Applications paused.
  * @param {{state:string,at?:string}|null} [closed] The note of Career's own read on a job it moved to Removed
  *   (lib/career-posting-check.js): the card then says the posting is no longer open and offers nothing to press.
  * @param {boolean} [changing] Change computer was pressed: the card lists the person's connected computers under the
  *   line that names the one Career applies from (tools/career-apply-ready.js line).
  * @returns {string} Markup, or ''.
  */
 const STOPS='and stops at Review. You press Submit.',SUBMITS='then checks the Review page and presses Submit once, after you approve. You can stop it before then.';
 function contactForm(ask){
  const want=key=>ask.missing.includes(key),both=want('name')&&want('email'),what=both?'your name and email':want('name')?'your name':'your email';
  const field=(key,label,type)=>want(key)?`<label for="assist-${key}">${label}<input id="assist-${key}" name="${key}" type="${type}" autocomplete="${key}" inputmode="${key==='email'?'email':'text'}" maxlength="${key==='name'?120:254}" value="${esc(ask.values?.[key]||'')}"></label>`:'';
  const why=ask.change?'<p id="assistContactWhy">The name and email on your record, which Career writes on employer forms and your documents.</p>'
   :`<p id="assistContactWhy"><b>Career needs ${what} before it fills in a form.</b> ${both?'They are':'It is'} not on your record. Career saves ${both?'them':'it'} to your record and updates this job’s documents before you approve.</p>`;
  return `<form class="assist-contact" id="assistContactForm" data-assist-contact novalidate>${why}${field('name','Your full name','text')}${field('email','Your email','email')}${ask.error?`<p class="notice error" id="assistContactError" role="alert">${esc(ask.error)}</p>`:''}<div class="actions"><button type="submit" class="btn primary">${ask.change?'Save':'Save and continue'}</button>${ask.change?btn('Cancel','assist-contact-cancel'):''}</div></form>`;
 }
 function offer(availability,paused,closed,changing,ask){
  const chosen=device(availability),ready=window.CareerApplyReady,card=inner=>`<section class="send-assist" id="sendAssist" aria-labelledby="sendAssistTitle"><h3 id="sendAssistTitle">Submit with Chrome</h3>${inner}</section>`;
  if(closed?.state==='closed')return card(`<p id="assistClosed">${esc(closedWords(closed))}</p>`);
  if(!chosen.ready){
   const found=ready?ready.standing(availability):null;
   if(!found||found.state==='unread'||(found.state==='none'&&!found.why))return '';
   return card(ready.choice(found,{id:'assistDevice',use:option=>`data-action="assist-use" data-device="${esc(option.id)}" data-name="${esc(option.name)}"`,again:'data-action="assist-again"'}));
  }
  const held=paused?.on===true&&ready?`<div class="notice" id="assistPaused" role="status"><p><b>Applications are paused.</b> ${esc(ready.pausedWords(paused))}</p>${btn('Turn the pause off','assist-unpause',true)}</div>`:'';
  const from=(ready?.line?ready.line(ready.standing(availability),availability,{id:'assistFrom',change:'data-action="assist-change"',use:option=>`data-action="assist-use" data-device="${esc(option.id)}" data-name="${esc(option.name)}"`,keep:'data-action="assist-keep"'},changing===true):'')
   ||`<p class="hint" id="assistFrom">Career applies from <b>${esc(chosen.name)}</b></p>`;
  const does=paused?.submit==='submit-after-approval'?SUBMITS:STOPS,lead=`${held}<p id="assistDoes">Career opens the employer’s form in your Chrome, uploads this job’s résumé, fixes what the site read wrong, ${does}</p>${from}`;
  if(ask)return card(lead+contactForm(ask));
  return card(`${lead}<div class="actions">${held?'<button type="button" class="btn" data-action="assist" disabled>Submit with Chrome</button>':btn('Submit with Chrome','assist',true)}</div>`);
 }
 /**
  * @description What a page says of a job Career moved to Removed because the employer's site answered that its posting
  * is gone, with the day Career read it. @param {{at?:string}} closed The job's postingCheck note. @returns {string}
  */
 function closedWords(closed){
  const at=new Date(closed?.at||''),day=Number.isNaN(at.getTime())?'':' on '+at.toLocaleDateString(undefined,{month:'short',day:'numeric'});
  return `The employer’s posting is no longer open: its site answered that the job is gone when Career read it${day}. Career moved this job to Removed and opens nothing for it.`;
 }
 /**
  * @description The line under a run whose approval could not read the employer's posting: Career says so, and that it
  * did not check the job is still open. @param {{run:string,said:string}|null} note What the approval answered, for which run.
  * @param {object|null} run The run shown. @returns {string} Markup, or ''.
  */
 function unread(note,run){
  const said=note&&run&&note.run===run.id&&note.said?note.said:(typeof run?.postingNote==='string'&&run.postingNote?run.postingNote:'');
  return said?`<p class="hint" id="assistPosting" role="status">${esc(said)}</p>`:'';
 }
 /** @description A recorded date as words: 2019-04 is Apr 2019, a year stays a year. @param {string|null} value @returns {string} */
 function date(value){const found=/^(\d{4})(?:-(\d{2}))?$/.exec(String(value||''));return found?(found[2]?MONTHS[Number(found[2])-1]+' '+found[1]:found[1]):'';}
 function span(item){
  const start=date(item.start),end=item.end===null&&item.start?'Present':date(item.end),yearOnly=/^\d{4}$/.test(item.start||'')||/^\d{4}$/.test(item.end||'');
  return [start&&end?start+' to '+end:start||end||'No dates recorded',yearOnly?'Career asks you for the months':''].filter(Boolean).join(' · ');
 }
 const DOCUMENT={'resume-docx':'Résumé for upload forms (Word)','resume-pdf':'Résumé (PDF)','cover-pdf':'Cover letter (PDF)','resume-rtf':'Résumé for autofill (RTF)'};
 function lists(packet){
  const roles=packet.roles.map(item=>`<li><b>${esc(item.title)}</b> · ${esc(item.employer)} · ${esc(span(item))}</li>`).join('');
  const schools=packet.education.map(item=>`<li>${esc([item.degree,item.field].filter(Boolean).join(', '))}${item.school?' · '+esc(item.school):''}${item.end?' · '+esc(item.start?item.start+' to '+item.end:item.end):''}</li>`).join('');
  const answers=packet.answers.length?`<ul class="assist-answers">${packet.answers.map(item=>`<li>${esc(item.text)} <b>${esc(item.value)}</b></li>`).join('')}</ul>`
   :'<p class="hint">None yet. A question nothing you recorded answers comes to you as a card.</p>';
  return `<h3>Your jobs on this résumé</h3><ul class="assist-roles">${roles||'<li>None</li>'}</ul><h3>Education</h3><ul class="assist-schools">${schools||'<li>None recorded</li>'}</ul><h3>Saved answers Career may use</h3>${answers}<p><a href="${API}/saved-answers-ui" data-career-tool="career-settings">Saved answers</a></p>`;
 }
 function packetDatesLine(packet){
  const rg=packet?.resumeGeneratedAt?new Date(packet.resumeGeneratedAt):null;
  const resLabel=rg&&!Number.isNaN(rg.getTime())?'Résumé generated '+rg.toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'}):'';
  const covLabel=packet?.coverLetterDate?'Cover letter dated '+packet.coverLetterDate:'';
  return [resLabel,covLabel].filter(Boolean).join(' · ');
 }
 /**
  * @description The approval screen of one exact packet. @param {object} packet GET /apply-review/:postingId. @param {object|null} availability
  * @returns {string} Markup.
  */
 function review(packet,availability,renewed=false){
  const chosen=device(availability),word=packet.uploads==='docx'?'the résumé for upload forms (Word)':'the PDF résumé',dates=packetDatesLine(packet);
  const files=packet.documents.map(doc=>`${esc(DOCUMENT[doc.id]||doc.name)} · version ${esc(doc.sha256.slice(0,10))}`).join('<br>');
  const facts=packet.facts.map(fact=>`<dt>${esc(fact.label)}</dt><dd>${esc(fact.value)}</dd>`).join('');
  return `<h2>Approve Career filling in this form</h2><p class="muted">Career opens ${esc(packet.host)} in a Chrome window of its own${chosen.ready?' on <b>'+esc(chosen.name)+'</b>':''}, uploads ${word}, and fixes and fills the form only with what you approve here.</p><dl class="facts"><dt>Employer</dt><dd>${esc(packet.company)}</dd><dt>Position</dt><dd>${esc(packet.title)}</dd><dt>Site</dt><dd>${esc(packet.site.name)} · <a href="${esc(packet.url)}" target="_blank" rel="noopener">${esc(packet.host)}</a>${(packet.mode||[]).map(line=>`<br><span class="hint" data-assist-mode>${esc(line)}</span>`).join('')}</dd><dt>Files</dt><dd>${files}<br><span class="hint">Career uploads ${word}.</span>${dates?`<br><span class="hint" id="assistPacketDates">${esc(dates)}</span>`:''}</dd><dt>Your computer</dt><dd>${chosen.ready?esc(chosen.name)+' (ready)':'Not connected'}</dd></dl><h3>What Career may type</h3><dl class="facts" id="assistFacts">${facts}</dl><p class="actions">${btn('Change name or email','assist-contact')}</p>${lists(packet)}<h3>What Career does in your name</h3><ul id="assistAttest">${(packet.attestLines||[]).map(line=>`<li>${esc(line)}</li>`).join('')}</ul><p class="hint">Change these under Saved answers, Attestations.</p><h3>How Career fills it in</h3><ul id="assistFlags">${(packet.flagLines||[]).map(line=>`<li>${esc(line)}</li>`).join('')}</ul><p class="hint">Change these under Saved answers, How Career fills in a form.</p>${(packet.assistLines||[]).length?`<h3>What Career does by itself on this site</h3><ul id="assistHelp">${packet.assistLines.map(line=>`<li>${esc(line)}</li>`).join('')}</ul><p class="hint">Change these under Saved answers, What Career does by itself on an employer’s site.</p>`:''}<div class="notice" id="assistStop"><b>${esc(packet.stop)}</b><p id="assistHands">${esc(packet.handsLine||'Career types no password and no code. When the site asks you to sign in, Career waits for you in that window. A question nothing you recorded answers comes to you as a card.')}</p></div>${renewed?`<p class="notice" id="assistNew" role="status" tabindex="-1">${NEW}</p>`:''}<footer class="footer">${btn('← Other ways to send','send')}${chosen.ready?btn('Approve and start','assist-approve',true):btn('Check again','assist')}</footer>`;
 }
 /** What the approval says once Career wrote the job's documents again after the check refused them. */
 const NEW='The documents are new. Press Approve and start.';
 /** @description How long ago, in words. @param {string} since ISO time. @returns {string} */
 function ago(since){const minutes=Math.floor(Math.max(0,Date.now()-Date.parse(since))/60000);return minutes<1?'less than a minute ago':minutes===1?'1 minute ago':minutes+' minutes ago';}
 /**
  * @description Where Generate again stands with one job, in words: in line, being written, or what holds the queue.
  * @param {object|null} queue GET /regenerate. @param {object|null} entry The job's entry. @param {boolean} busy Career's writer holds the person's store now.
  * @param {string} since When the check put the job in line. @returns {string}
  */
 function rewriteNote(queue,entry,busy,since){
  const where=busy||entry?.state==='running'?'Career is writing them now.':queue?.reason||entry?.note||'In line for Generate again.';
  return `${where} It began ${ago(since)}.`;
 }
 /**
  * @description The approval while Career writes the job's documents again, because the check found they did not match the
  * person's record: the server's own sentence (it names the job), where Generate again stands, and, when it could not
  * write them, why and what to do. @param {{words:string,note:string,failed:string}} state @returns {string} Markup.
  */
 function rewriting(state){
  const failed=!!state.failed;
  return `<section class="assist-run" id="assistRewrite" role="status" aria-live="polite"><h2 id="assistRewriteTitle">${failed?'Career could not write the documents again':'Career is writing the documents again'}</h2><p id="assistRewriteLine">${esc(failed?state.failed:state.words)}</p>${!failed&&state.note?`<p class="hint" id="assistRewriteNote">${esc(state.note)}</p>`:''}<div class="actions">${failed?btn('Go to 1 · Tailor','tailor',true):''}${btn('← Other ways to send','send')}</div></section>`;
 }
 /**
  * @description One waiting question card, answered here: its exact words, the page's options or a text
  * box, Keep this answer for next time, Answer, and I'll answer it on the page. @param {object} view @returns {string} Markup.
  */
 function cardView(view){
  const ask=view.ask||{},options=Array.isArray(ask.options)?ask.options:[],id=esc(view.id);
  const input=options.length?`<fieldset class="assist-options"><legend>${esc(ask.question)}</legend>${options.map((option,index)=>`<label class="choice"><input type="radio" name="assist-option-${id}" value="${index}"><span>${esc(option)}</span></label>`).join('')}</fieldset>`
   :`<label>${esc(ask.question)}<textarea data-card-answer rows="2" maxlength="4000"></textarea></label>`;
  return `<div class="notice assist-card" data-card="${id}" role="group" aria-label="Needs your answer"><p><b>Needs your answer</b></p><p class="assist-question">${esc(view.cardText||ask.question)}</p>${input}<label class="choice"><input type="checkbox" data-card-keep><span>${esc(ask.keep||'Keep this answer for next time')}</span></label><div class="actions"><button type="button" class="btn primary" data-action="assist-answer" data-card="${id}">Answer</button><button type="button" class="btn" data-action="assist-on-page" data-card="${id}">${esc(ask.onPage||'I’ll answer it on the page')}</button></div></div>`;
 }
 /** @description Who approved the run, when it was not the person's own press: their Apply for me setting. @param {object} run @returns {string} Markup, or ''. */
 function approvedBy(run){
  if(run.approvedBy!=='apply-for-me')return '';
  const when=new Date(run.approvedAt),said=Number.isNaN(when.getTime())?'':' on '+when.toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
  return `<p class="hint" id="assistBy">Approved by Apply for me${esc(said)}${run.approvedAgain==='answers'?', and approved again with your answers as they are now before it started':run.approvedAgain==='stop'?', and approved again to stop before Submit before it started':''}.</p>`;
 }
 const HEADING={approved:'Not started yet',queued:'Opening the form',running:'Career is filling in the form',ready:'Ready for you to submit',
  submitted:'Submitted by you',not_seen:'Not seen yet',paused:'Paused',failed:'Your computer stopped',stopped:'Stopped'};
 /**
  * @description One run's state on the job page, one line each, with the next thing the person can do.
  * @param {object} run GET /apply-runs (publicRun). @param {object[]} [cards] Its waiting question cards. @returns {string} Markup.
  */
 function state(run,cards=[]){
  ensureCaptchaStyles();
  const live=run.live||{},byCareer=run.status==='submitted'&&run.submittedBy==='career';
  const heading=run.status==='waiting'?live.line||'Waiting for you':byCareer?'Submitted by Career after your approval':HEADING[run.status]||run.status;
  // An approval that never started and that the person did not make themselves: Go on refuses it, so offer Review and approve or Stop.
  const notYours=run.status==='approved'&&!run.expired&&!run.attemptsStarted&&run.approvedBy!=='you';
  const line=run.status==='ready'?live.ready||'Ready: check it and press Submit in the Chrome window.':run.status==='running'||run.status==='queued'?live.line
   :notYours?(!run.approvedBy?'This approval was made before Career recorded who approved it. Review it and approve it again to start it here, or stop it.'
    :run.inFillInSeveral===false?'Career approved this job on its own, and it is no longer in line in Fill in several, so nothing starts it. To fill it in, review it and approve it yourself, or stop it.'
    :'Career approved this job on its own, so it starts in Fill in several in its turn. To start it here, review it and approve it yourself, or stop it.')
   :run.status==='approved'?'Career has not started on your computer yet. Press Go on to start it.':run.status==='waiting'?live.reason?.text:run.status==='submitted'?'The employer’s confirmation was seen.'
   :run.status==='not_seen'?(run.pressedByCareer?run.reason:'Mark it applied when you have.'):run.reason;
  const captcha=isCaptchaRun(run,line);
  const captchaWaiting=run.status==='waiting'&&captcha?`<p class="notice assist-captcha-notice" id="assistCaptchaNotice" data-captcha-waiting="true" role="status">${esc(CAPTCHA_LIVE_NOTICE)}</p>`:'';
  const pages=live.pages?.length?`<ul class="assist-pages">${live.pages.map(page=>`<li>${esc(page)}</li>`).join('')}</ul>`:'';
  const moving=['approved','queued','running','waiting','ready'].includes(run.status),again=['paused','failed'].includes(run.status)&&!run.expired;
  const remembered=again?'<p class="hint" id="assistRemembered">Career remembers what it already entered and your answers, so it fills in again from where it was without asking you again.</p>':'';
  const goExtra=label=>captcha?` data-captcha-blocked="true" title="${esc(CAPTCHA_RESTART_TIP)}" data-captcha-tip="${esc(CAPTCHA_RESTART_TIP)}" aria-label="${esc(label+' — '+CAPTCHA_RESTART_TIP)}"`:'';
  const actions=[notYours?btn('Review and approve','assist',true):'',moving||again?btn('Stop','assist-stop'):'',notYours?'':run.status==='approved'&&!run.expired?btn('Go on','assist-go-on',true,goExtra('Go on')):again?btn('Go on — fill in again from where it was','assist-go-on',true,goExtra('Go on — fill in again from where it was')):'',run.status==='not_seen'?btn('Mark as submitted','applied',true):'',run.status==='not_seen'&&run.pressedByCareer?btn('It was not sent','assist-not-sent'):'',
   ['paused','stopped','failed','not_seen'].includes(run.status)||run.expired?btn('← Other ways to send','assist-other'):''].join('');
  const picture=run.status==='submitted'&&run.confirmationFile?`<figure><img style="max-width:100%" src="${API}/apply-runs/${encodeURIComponent(run.id)}/confirmation" alt="The employer’s confirmation"><figcaption>The employer’s confirmation, kept by Career.</figcaption></figure>`:'';
  return `<section class="assist-run" id="assistRun" aria-live="polite"><h2 id="assistState">${esc(heading)}</h2>${line?`<p id="assistLine">${esc(line)}</p>`:''}${captchaWaiting}<div id="assistSeenHost"></div>${approvedBy(run)}${remembered}${pages}${cards.map(cardView).join('')}${picture}<div class="actions">${actions}</div><div id="applyReceiptHost"></div></section>`;
 }
 async function request(path,body){return window.CareerSubmit.request(path,body);}
 /** @description The job's latest run, or null. @param {number} postingId @returns {Promise<object|null>} */
 async function latest(postingId){return ((await request('/apply-runs?postingId='+encodeURIComponent(postingId))).runs||[])[0]||null;}
 /**
  * @description Approve this exact packet, bind its ticket and start it; each write is safe to repeat. An error after the
  * approval was recorded says so (error.approved), so the page tells the person only then that the approval is kept.
  * @returns {Promise<object>} The run; with postingNote, Career's words when it could not read the employer's posting
  *   before this approval (the approval's own answer, lib/career-posting-check.js).
  */
 async function approve(postingId,packetDigest){
  const approved=await request('/apply-runs',{postingId,packetDigest,approved:true}),note=typeof approved.posting?.said==='string'?approved.posting.said:'';
  try{await request('/apply-runs/'+approved.run.id+'/bind',{});const run=(await request('/apply-runs/'+approved.run.id+'/start',{})).run;return note?{...run,postingNote:note}:run;}
  catch(error){error.approved=true;throw error;}
 }
 const sync=id=>request('/apply-runs/'+encodeURIComponent(id)+'/sync',{}).then(answer=>answer.run);
 const goOn=id=>request('/apply-runs/'+encodeURIComponent(id)+'/go-on',{}).then(answer=>answer.run);
 const notSent=id=>request('/apply-runs/'+encodeURIComponent(id)+'/not-sent',{}).then(answer=>answer.run);
 /** @description This run's waiting cards and kept answers from the kernel's card route, in the person's own session. @param {string} runId @returns {Promise<{cards:object[],kept:object[]}>} */
 async function cards(runId){
  const response=await fetch('/api/apply/cards?run='+encodeURIComponent(runId),{cache:'no-store'});if(!response.ok)throw Error('Question cards unavailable (HTTP '+response.status+').');
  const data=await response.json();return {cards:(Array.isArray(data.cards)?data.cards:[]).filter(card=>card.run===runId),kept:(Array.isArray(data.kept)?data.kept:[]).filter(item=>item.run===runId).slice(0,100)};
 }
 /** @description Hand Career what the person kept, so it writes Saved answers and months. @returns {Promise<object>} The run. */
 const keep=(runId,kept)=>request('/apply-runs/'+encodeURIComponent(runId)+'/kept',{kept}).then(answer=>answer.run);
 async function press(id,path,body){
  const response=await fetch('/api/apply/cards/'+encodeURIComponent(id)+path,{method:'POST',headers:{'Content-Type':'application/json','X-OSHAL-Apply-Card':'1'},body:JSON.stringify(body),cache:'no-store'});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw Error(response.status===404?'This question was already answered or has closed.':data.error||'Your answer was not taken (HTTP '+response.status+').');
  return data;
 }
 /**
  * @description Send the answer given on one card: the chosen option's place, or the typed words, and Keep.
  * @param {Element} box The card's element. @returns {Promise<string>} What the kernel said.
  */
 async function answer(box){
  const id=box.dataset.card,chosen=box.querySelector('input[type=radio]:checked'),typed=box.querySelector('[data-card-answer]'),keep=!!box.querySelector('[data-card-keep]')?.checked;
  if(box.querySelector('input[type=radio]')&&!chosen)throw Error('Choose an answer first.');
  if(typed&&!typed.value.trim()){typed.focus();throw Error('Type your answer first.');}
  const said=await press(id,'/answer',chosen?{option:Number(chosen.value),keep}:{answer:typed.value.trim(),keep});return said?.result?.said||'Answered.';
 }
 /** @description I'll answer it on the page. @param {string} id The card. @returns {Promise<string>} What the kernel said. */
 const onPage=id=>press(id,'/on-page',{}).then(said=>said?.result?.said||'Answer it on the page in the Chrome window Career opened.');
 /** The states in which a run holds its job: approved, on the computer, or paused. */
 const HOLDING=new Set(['approved','queued','running','waiting','ready','paused']);
 /** The states in which a run's ticket may carry work the kernel can still cancel. */
 const CANCELLABLE=new Set(['approved','queued','running','waiting','ready','paused','failed']);
 const PRESS='submit-after-approval';
 const STOP_SAID={stopped:'Stopped. Nothing was submitted.',sent:'Stopped. Career had already pressed Submit for this job, so check the employer’s site.',
  pressRisk:'Stopped. It was set to press Submit and had started on your computer, so check the employer’s site to see whether it was sent.',
  notCancelled:'Career could not stop it on your computer, and it may still be filling in the form there. Press Stop again, or close the Chrome window Career opened.',
  notYet:'Career asked your computer to stop it, and it has not stopped yet. Press Stop again in a moment, or close the Chrome window Career opened.',
  busyCancelled:'Your computer was told to stop it. Career is busy just now, so it records the stop when it next reads this job. If the form is still filling in, press Stop again.',
  busyNothing:'Career is busy just now and could not record your Stop, and it knows of nothing of this job on your computer to stop. Press Stop again in a moment.',
  lost:'Career told your computer to stop it. It had started this job there in a step it could not record, so check the employer’s site to see whether it was sent.',
  stopping:'Stopping…'};
 async function cancelTicket(ticketId){
  try{
   const confirmation=await fetch('/confirmations',{method:'POST'}),token=await confirmation.json().catch(()=>({}));
   if(!confirmation.ok||!token.confirmation)return false;
   return (await fetch('/tickets/'+encodeURIComponent(ticketId)+'/cancel',{method:'POST',headers:{'x-oshal-confirm':token.confirmation}})).ok;
  }catch{return false;}
 }
 async function jobRuns(run){
  const postingId=Number(run.postingId);if(!Number.isSafeInteger(postingId))return [run];
  try{return (await request('/apply-runs?postingId='+encodeURIComponent(postingId))).runs||[run];}catch{return [run];}
 }
 async function cancelAll(list,done){
  let confirmed=true;
  for(const one of list){
   const ticket=one?.ticketId||one?.nativeTicketId;if(!ticket)continue;
   if(!done.has(ticket))done.set(ticket,await cancelTicket(ticket));
   if(!done.get(ticket))confirmed=false;
  }
  return confirmed;
 }
 /** @description Stop the job this run belongs to: cancel bound tickets in the kernel first, then record via POST /apply-runs/:id/end. */
 async function stop(run){
  const done=new Map(),bound=[run,...await jobRuns(run)].filter(one=>one?.nativeTicketId&&CANCELLABLE.has(one.status));
  let confirmed=await cancelAll(bound,done),answer;
  try{answer=await request('/apply-runs/'+encodeURIComponent(run.id)+'/end',{});}
  catch(error){if(error.status===404||error.status===400)throw error;return {run,stopped:false,recorded:false,said:!confirmed?STOP_SAID.notCancelled:done.size?STOP_SAID.busyCancelled:STOP_SAID.busyNothing};}
  if(!await cancelAll(answer.cancel||[],done))confirmed=false;
  return readBack(answer,confirmed);
 }
 async function readBack(answer,confirmed){
  const after=[];
  for(const one of (answer.cancel||[]).filter(one=>one.runId))after.push(await sync(one.runId).catch(()=>null));
  const still=after.filter(one=>!one||HOLDING.has(one.status)),pressed=answer.sent||after.some(one=>one&&(one.status==='submitted'||one.pressedByCareer));
  const risk=answer.pressRisk||after.some(one=>one&&one.submit===PRESS&&one.attemptsStarted>0),lostOne=answer.lost||after.some(one=>one?.lostWork);
  const drawn=still.find(Boolean)||after.find(Boolean)||answer.run,stopped=confirmed&&!still.length;
  return {run:drawn,stopped,recorded:true,said:!confirmed?STOP_SAID.notCancelled:still.length?STOP_SAID.notYet:pressed?STOP_SAID.sent:lostOne?STOP_SAID.lost:risk?STOP_SAID.pressRisk:STOP_SAID.stopped};
 }
 const stopping=new Map();
 const stopKey=run=>String(run.postingId??run.id);
 function stopOnce(run){
  const key=stopKey(run);if(stopping.has(key))return stopping.get(key);
  const pending=stop(run).finally(()=>stopping.delete(key));stopping.set(key,pending);return pending;
 }
 const isStopping=run=>stopping.has(stopKey(run));
 /** @description Give one card an answer the person's record settled ({option} or {answer}), in the person's own session. @returns {Promise<object>} */
 const answerCard=(id,body)=>press(id,'/answer',{...body,keep:false});
 const verifyLink=body=>request('/apply-verify-link',body||{});
 const cancelTickets=list=>cancelAll((list||[]).map(ticketId=>({ticketId})),new Map());
 window.CareerApplyAssist={POLLING,SHOWN,HOLDING,STOP_SAID,NEW,CAPTCHA_RESTART_TIP,CAPTCHA_LIVE_NOTICE,isCaptchaRun,seenOf,seenKey,mountSeen,device,offer,closedWords,unread,review,rewriting,rewriteNote,state,latest,approve,sync,goOn,notSent,stop,stopOnce,isStopping,cancelTickets,cards,keep,answer,answerCard,onPage,verifyLink};
})();
