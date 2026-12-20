(()=>{'use strict';
 const API='/api/career-hunter',PAGE=API+'/answers-to-review-ui',FRESH_MS=3000,POLL_MS=4000,SLOW_MS=20000,FAST_FOR_MS=3*60*1000,ASK_EVERY_MS=60000,MAX=2000;
 const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const CAPTCHA_RESTART_TIP='Blocked by CAPTCHA — stay available at your browser to solve the CAPTCHA within the 5-minute window so Career can pick back up and continue automatically.';
 const CAPTCHA_RE=/\bcaptcha\b|verify you are human|check that you are a person|solve the (?:site['’]s )?(?:captcha )?check|site['’]s check/i;
 const isCaptchaEntry=cur=>cur?.captchaBlocked===true||CAPTCHA_RE.test(String(cur?.what||''));
 const plural=(n,one,many)=>n+' '+(n===1?one:many);
 const employerLink=(href,words,mark)=>/^https?:\/\//i.test(href||'')?`<a href="${esc(href)}" target="_blank" rel="noopener noreferrer" ${mark}>${words}</a>`:'';
 const isMulti=question=>question?.multiple===true||question?.takes?.kind==='boxes';
 let reading=null,last=null;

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
 async function count(){try{const data=await read();return Number.isSafeInteger(data?.count)?data.count:null;}catch{return null;}}
 const open=data=>[...(data?.written||[]),...(data?.plain||[])];
 const isCode=card=>card?.ask?.code===true;

 async function kernelCards(){
  try{const response=await fetch('/api/apply/cards',{cache:'no-store'});if(!response.ok)return [];
   const data=await response.json();return (Array.isArray(data.cards)?data.cards:[]).filter(card=>card&&card.app==='career-hunter').slice(0,50);}
  catch{return [];}
 }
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

 /** @description Extract strictly the open unanswered questions belonging to one `postingId`, with that job's exact wording and options. */
 function forJob(reviewData,postingId){
  const id=Number(postingId);if(!Number.isSafeInteger(id)||id<1)return [];
  return open(reviewData).flatMap(question=>{
   const job=(question.jobs||[]).find(one=>Number(one.postingId)===id&&!one.kept);
   if(!job)return [];
   const opts=Array.isArray(job.options)&&job.options.length?job.options:(question.options||[]);
   return [{key:question.key,kind:question.kind,text:job.asked||question.text,canonical:question.canonical||question.text,
    options:opts,multiple:isMulti(question),proposal:question.proposal||null,draft:question.draft||null,
    also:(question.also||[]).map(one=>one.key),takes:question.takes||null,jobs:question.jobs||[],keptFor:question.keptFor,job}];
  });
 }

 function ensureJobSheetStyles(){
  if(document.getElementById('arJobSheetStyle'))return;
  const s=document.createElement('style');s.id='arJobSheetStyle';
  s.textContent='dialog.ar-job-sheet{max-width:700px;width:calc(100vw - 24px);padding:0;border:1px solid var(--ds-edge,var(--line));border-radius:16px;background:var(--ds-surface,var(--panel,#fff));color:var(--ds-ink,var(--text))}'
   +'dialog.ar-job-sheet::backdrop{background:rgb(0 0 0 / .45)}'
   +'.ar-jq-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:16px 20px 12px;border-bottom:1px solid var(--ds-hairline,var(--line))}'
   +'.ar-jq-head h2{margin:0;font-size:19px;line-height:25px}.ar-jq-step{margin:0 0 4px;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;color:var(--ds-accent-ink,var(--accent))}'
   +'.ar-jq-body{display:flex;flex-direction:column;gap:14px;padding:16px 20px;max-height:min(68vh,620px);overflow-y:auto}'
   +'.ar-jq-what{margin:0;padding:10px 12px;border-radius:10px;border:1px solid color-mix(in srgb,var(--ds-bad,#dc2626) 40%,var(--ds-edge,var(--line)));background:color-mix(in srgb,var(--ds-bad,#dc2626) 9%,var(--ds-surface,var(--panel)));font-size:13.5px;line-height:19px}'
   +'.ar-jq-card{padding:14px 16px;border:1px solid var(--ds-edge,var(--line));border-radius:12px;background:var(--ds-surface-2,var(--panel2,var(--panel)))}'
   +'.ar-jq-q{margin:0 0 6px;font-size:16px;line-height:22px;font-weight:700}.ar-jq-meta{margin:0 0 10px;font-size:13px;line-height:18px;color:var(--ds-ink-2,var(--muted))}'
   +'.ar-jq-meta a{display:inline-flex;align-items:center;min-height:44px;font-weight:600;color:var(--ds-accent-ink,var(--accent))}'
   +'.ar-jq-card textarea,.ar-jq-filter,.ar-jq-code{display:block;width:100%;padding:10px 12px;border:1px solid var(--ds-line-control,var(--line));border-radius:10px;background:var(--ds-surface,var(--panel,#fff));color:var(--ds-ink,var(--text));font:inherit;font-size:14.5px;line-height:1.5}'
   +'.ar-jq-filter,.ar-jq-code{min-height:44px;margin:0 0 8px}'
   +'.ar-jq-choices{border:0;margin:0;padding:0;display:flex;flex-direction:column;gap:6px}'
   +'.ar-jq-choices legend{font-size:13px;font-weight:600;margin:0 0 6px;padding:0;color:var(--ds-ink-2,var(--muted))}'
   +'label.ar-jq-choice{display:flex;align-items:center;gap:10px;min-height:44px;padding:6px 12px;border:1px solid var(--ds-line-control,var(--line));border-radius:10px;background:var(--ds-surface,var(--panel,#fff));cursor:pointer;font-size:14px}'
   +'label.ar-jq-choice input{width:20px;height:20px;margin:0;flex:0 0 20px;accent-color:var(--ds-accent,var(--accent))}'
   +'.ar-jq-count{margin:4px 0 0;text-align:right;font-size:12px;color:var(--ds-ink-2,var(--muted))}'
   +'.ar-jq-err{margin:8px 0 0;font-size:13px;font-weight:600;color:var(--ds-bad,#dc2626)}.ar-jq-err:empty{display:none}'
   +'.ar-jq-foot{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:8px;padding:12px 20px 16px;border-top:1px solid var(--ds-hairline,var(--line))}'
   +'.ar-jq-foot button,.ar-jq-card button,.ar-jq-head button{min-height:44px}'
   +'.ar-jq-foot button[data-captcha-blocked="true"]{position:relative;box-shadow:0 0 0 2px var(--ds-warn-ink,var(--status-warning,#d97706))}'
   +'.ar-jq-foot [data-captcha-tip]{position:relative}'
   +'.ar-jq-foot [data-captcha-tip]:hover::after,.ar-jq-foot [data-captcha-tip]:focus-visible::after{content:attr(data-captcha-tip);position:absolute;right:0;bottom:calc(100% + 8px);z-index:40;width:max-content;max-width:min(320px,80vw);padding:8px 11px;border-radius:10px;border:1px solid var(--ds-warn-ink,var(--status-warning,#d97706));background:var(--ds-surface,var(--panel,#0f172a));color:var(--ds-ink,var(--text,#f8fafc));font-size:12.5px;font-weight:600;line-height:17px;white-space:normal;text-align:left;box-shadow:0 10px 24px rgba(0,0,0,.32);pointer-events:none}'
   +'@media(max-width:640px){dialog.ar-job-sheet{width:calc(100vw - 12px)}.ar-jq-head,.ar-jq-body,.ar-jq-foot{padding-left:14px;padding-right:14px}.ar-jq-foot>*{flex:1 1 100%;min-height:48px}}';
  (document.head||document.documentElement).append(s);
 }

 function whereLine(question,job){
  const same=t=>[question.text,job?.title,job?.company].some(o=>String(o||'').trim().toLowerCase()===String(t||'').trim().toLowerCase());
  const parts=[...new Set([job?.about?.page,job?.about?.section,job?.about?.group].filter(t=>t&&!same(t)))];
  return parts.map(esc).join(' › ');
 }
 function jqQuestionMarkup(q,savedVal){
  const fid='jq-'+q.key.slice(2,14),where=whereLine(q,q.job),help=q.job?.about?.help?esc(q.job.about.help):'';
  const formLink=q.job&&(q.job.form||q.job.posting)?employerLink(q.job.form||q.job.posting,'Open employer form','data-jq-open-form'):'';
  const meta=[where?`On form: ${where}`:'',help,formLink].filter(Boolean).join(' · ');
  if(q.kind==='check'&&!q.job?.live){
   return `<section class="ar-jq-card" data-jq-key="${esc(q.key)}" data-jq-kind="check" data-jq-check-only="true"><h3 class="ar-jq-q">${esc(q.text)}</h3>`
    +(meta?`<p class="ar-jq-meta">${meta}</p>`:'')+'<p class="ar-note">Human verification check — complete directly on the employer’s page.</p>'
    +`<div class="ar-actions">${formLink}<button type="button" class="ck-tertiary" data-jq-skip="${esc(q.key)}">Skip question</button></div><p class="ar-jq-err" data-jq-err role="status"></p></section>`;
  }
  let control='';
  if(q.options.length){
   const type=q.multiple?'checkbox':'radio',init=savedVal!==undefined?savedVal:(q.proposal?.value||'');
   const picked=new Set(Array.isArray(init)?init:init?[init]:[]);
   const prop=q.proposal?.value?`<p class="ar-note"><b>Suggested from record:</b> “${esc(q.proposal.value)}”${q.proposal.reason?' — '+esc(q.proposal.reason):''}</p>`:'';
   const filter=q.options.length>8?`<input type="search" class="ar-jq-filter" data-jq-filter placeholder="Filter ${q.options.length} choices…" aria-label="Filter choices">`:'';
   const opts=q.options.map(opt=>`<label class="ar-jq-choice"><input type="${type}" name="${fid}" value="${esc(opt)}"${picked.has(opt)?' checked':''}><span>${esc(opt)}</span></label>`).join('');
   control=`<fieldset class="ar-jq-choices" data-jq-multi="${q.multiple?'true':'false'}"><legend>${q.multiple?'Select all that apply':'Select one answer'}</legend>${prop}${filter}<div data-jq-list>${opts}</div></fieldset>`;
  }else{
   const readyText=q.draft?.state==='ready'&&q.draft?.text?q.draft.text:(q.proposal?.value||'');
   const text=typeof savedVal==='string'?savedVal:readyText;
   const waitNote=q.kind==='written'&&q.draft?.state==='pending'?'<p class="ar-note" data-jq-pending>Career is drafting a personal response from your record — edit or type below any time.</p>':'';
   const roles=q.draft?.roles?.length?`<p class="ar-note">Drawn from: ${q.draft.roles.map(r=>esc([r.title,r.org].filter(Boolean).join(' at '))).join('; ')}</p>`:'';
   control=`${waitNote}<label class="dg-sr" for="${fid}">${esc(q.text)}</label><textarea id="${fid}" data-jq-text rows="${q.kind==='written'?5:2}" maxlength="${MAX}" placeholder="Type your answer…">${esc(text)}</textarea><p class="ar-jq-count" data-jq-count>${text.length.toLocaleString()} / 2,000</p>${roles}`;
  }
  return `<section class="ar-jq-card" data-jq-key="${esc(q.key)}" data-jq-kind="${esc(q.kind)}"><h3 class="ar-jq-q">${esc(q.text)}</h3>`
   +(meta?`<p class="ar-jq-meta">${meta}</p>`:'')+control+`<div class="ar-actions"><button type="button" class="ck-tertiary" data-jq-skip="${esc(q.key)}">Skip question</button></div><p class="ar-jq-err" data-jq-err role="status"></p></section>`;
 }

 async function resubmitSingleJob(cur){
  if(cur.action==='go-on'&&cur.runId&&window.CareerApplyAssist?.goOn){
   const dg=window.CareerDidntGoThrough?await window.CareerDidntGoThrough.read({fresh:true}).catch(()=>null):null;
   const busy=(dg?.onComputer||[]).find(one=>Number(one.postingId)!==cur.postingId);
   if(!busy){await window.CareerApplyAssist.goOn(cur.runId);return 'Resumed application on your Chrome.';}
  }
  const revRes=await fetch(`${API}/apply-review/${encodeURIComponent(cur.postingId)}`,{cache:'no-store'});
  const rev=await revRes.json().catch(()=>({}));
  if(!revRes.ok||!rev.packetDigest)throw Error(rev.error||'Could not prepare packet for resubmission.');
  const batchRes=await fetch(`${API}/apply-batch`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jobs:[{postingId:cur.postingId,packetDigest:rev.packetDigest}],approved:true})});
  const batchOut=await batchRes.json().catch(()=>({}));
  if(!batchRes.ok)throw Error(batchOut.error||'Could not queue application for submission.');
  if((batchOut.refused||[]).length&&!(batchOut.added||batchOut.already))throw Error(batchOut.refused[0].why||'Could not queue this job.');
  await fetch(`${API}/apply-batch/advance`,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}',cache:'no-store',careerBatch:true}).catch(()=>{});
  return 'Queued to submit again with Chrome.';
 }

 /**
  * @description Open a focused per-job dialog showing strictly ONE job's unique unanswered questions at a time + `Save & submit again`.
  * @param {Array<object|number>} jobsInput Selected errored job objects or posting IDs.
  * @param {{say?:Function,onSubmitted?:Function}} [opts]
  */
 async function openForJobs(jobsInput,opts={}){
  const list=[],seen=new Set();
  for(const raw of (Array.isArray(jobsInput)?jobsInput:[jobsInput])){
   const obj=typeof raw==='object'&&raw?raw:{postingId:raw};
   const postingId=Number(obj.postingId??obj.id);
   if(!Number.isSafeInteger(postingId)||postingId<1||seen.has(postingId))continue;
   seen.add(postingId);
   const snt=Number(obj.sentAfterMs);
   list.push({postingId,company:String(obj.company||''),title:String(obj.title||''),what:String(obj.what||obj.failedReason||''),
    captchaBlocked:Boolean(obj.captchaBlocked||obj.failedCaptcha),runId:String(obj.runId||''),action:String(obj.action||''),sentAfterMs:Number.isFinite(snt)&&snt>0?Math.floor(snt):0,excludedIds:new Set()});
  }
  if(!list.length)return null;
  ensureJobSheetStyles();
  document.getElementById('careerJobQuestionsDialog')?.remove();
  const dlg=document.createElement('dialog');
  dlg.className='ck-sheet ar-job-sheet';dlg.id='careerJobQuestionsDialog';
  dlg.setAttribute('data-ds-sheet','');dlg.setAttribute('data-no-glass','');dlg.setAttribute('aria-labelledby','arJobSheetTitle');
  document.body.append(dlg);
  let idx=0,reviewData=null,liveCards=[],draftMap=new Map(),busy=false,pollTimer=null,emailTimer=null;
  const close=()=>{clearTimeout(pollTimer);clearTimeout(emailTimer);if(dlg.open)dlg.close();dlg.remove();};
  dlg.addEventListener('cancel',e=>{e.preventDefault();if(!busy)close();});

  async function loadFresh(){
   const [allCards,dg]=await Promise.all([kernelCards(),window.CareerDidntGoThrough?window.CareerDidntGoThrough.read({fresh:true}).catch(()=>null):Promise.resolve(null)]);
   liveCards=allCards;
   if(dg?.items){
    for(const entry of list){
     const hit=dg.items.find(it=>Number(it.postingId)===entry.postingId);
     if(hit){entry.company=entry.company||hit.company||'';entry.title=entry.title||hit.title||'';entry.what=entry.what||hit.what||'';entry.runId=entry.runId||hit.runId||'';entry.action=entry.action||hit.action||'';entry.captchaBlocked=Boolean(entry.captchaBlocked||hit.captchaBlocked);}
    }
   }
   const nonCode=allCards.filter(c=>!isCode(c));
   const ref=await fetch(API+'/answers-to-review/refresh',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({cards:nonCode}),cache:'no-store',careerBatch:true}).catch(()=>null);
   if(ref&&ref.ok){reviewData=await ref.json();last={at:Date.now(),data:reviewData};}
   else reviewData=await read({fresh:true});
  }

  function renderCurrent(){
   const cur=list[idx],qs=forJob(reviewData,cur.postingId),jobTyped=draftMap.get(cur.postingId)||new Map();
   const jobCodes=liveCards.filter(c=>isCode(c)&&((cur.runId&&c.run===cur.runId)||(cur.company&&String(c.ask?.question||'').toLowerCase().includes(cur.company.toLowerCase()))));
   const stepLine=list.length>1?`<p class="ar-jq-step" data-jq-step>Job ${idx+1} of ${list.length}</p>`:'';
   const heading=[cur.company,cur.title].filter(Boolean).join(' · ')||`Job ${cur.postingId}`;
   const whatHtml=cur.what?`<p class="ar-jq-what" data-jq-what><b>What went wrong:</b> ${esc(cur.what)}</p>`:'';
   const codeHtml=jobCodes.map(c=>`<section class="ar-jq-card" data-jq-code-card="${esc(c.id)}"><h3 class="ar-jq-q">${esc(c.ask?.question||'Security code')}</h3><input type="text" class="ar-jq-code" data-jq-code autocomplete="one-time-code" maxlength="32" placeholder="Enter one-time code from email"><p class="ar-jq-err" data-jq-err role="status"></p></section>`).join('');
   const emailHint=/\b(sign\s*in|log\s*in|verify|verification|magic\s*link|email|account|access\s*code)\b/i.test(cur.what||'');
   const emailBtn=emailHint||jobCodes.length>0||!qs.length?`<div class="ar-actions"><button type="button" class="ck-btn" data-jq-verify-email>Check email for login / verify link</button><button type="button" class="ck-tertiary" data-jq-wait-fresh>Wait for new code sent just now</button></div>`:'';
   const emptyHtml=!qs.length&&!jobCodes.length?`<p class="ar-note" data-jq-none>No unanswered questions are holding up <b>${esc(heading)}</b>. You can check for an inbox sign-in/verification link or press Submit again.</p>`:'';
   const actionable=qs.some(q=>!(q.kind==='check'&&!q.job?.live))||jobCodes.length>0;
   const nextBtn=list.length>1&&idx+1<list.length?`<button type="button" class="ck-btn" data-jq-next>Skip to next job (${idx+2}/${list.length})</button>`:'';
   const cap=isCaptchaEntry(cur),subLabel=actionable?'Save & submit again':'Submit again';
   const capAttrs=cap?` title="${esc(CAPTCHA_RESTART_TIP)}" data-captcha-blocked="true" data-captcha-tip="${esc(CAPTCHA_RESTART_TIP)}" aria-label="${esc(subLabel+' — '+CAPTCHA_RESTART_TIP)}"`:'';
   dlg.innerHTML=`<header class="ar-jq-head"><div>${stepLine}<h2 id="arJobSheetTitle">${esc(heading)}</h2></div><button type="button" class="ck-tertiary" data-jq-close aria-label="Close">✕</button></header>`
    +`<div class="ar-jq-body">${whatHtml}${codeHtml}${qs.map(q=>jqQuestionMarkup(q,jobTyped.get(q.key))).join('')}${emptyHtml}${emailBtn}<p class="ar-jq-err" id="arJqGlobalStatus" role="status"></p></div>`
    +`<footer class="ar-jq-foot"><button type="button" class="ck-tertiary" data-jq-close>Cancel</button>${nextBtn}<button type="button" class="ck-primary" data-jq-submit${capAttrs}>${subLabel}</button></footer>`;
   clearTimeout(pollTimer);
   if(qs.some(q=>q.kind==='written'&&q.draft?.state==='pending')){
    pollTimer=setTimeout(async()=>{
     if(!dlg.open||busy||dlg.contains(document.activeElement)&&document.activeElement?.matches?.('textarea,input'))return;
     try{reviewData=await read({fresh:true});if(dlg.open&&!busy)renderCurrent();}catch{}
    },3500);
   }
  }

  async function submitCurrent(){
   const cur=list[idx],qs=forJob(reviewData,cur.postingId),statusEl=dlg.querySelector('#arJqGlobalStatus');
   if(statusEl)statusEl.textContent='';
   const codeCards=[...dlg.querySelectorAll('[data-jq-code-card]')];
   for(const el of codeCards){
    const val=el.querySelector('[data-jq-code]')?.value.trim()||'';
    if(!val){el.querySelector('[data-jq-err]').textContent='Enter the security code first.';el.querySelector('[data-jq-code]')?.focus();return;}
   }
   const plan=[];
   for(const q of qs){
    if(q.kind==='check'&&!q.job?.live)continue;
    const cardEl=dlg.querySelector(`[data-jq-key="${CSS.escape(q.key)}"]`);if(!cardEl)continue;
    const errEl=cardEl.querySelector('[data-jq-err]');if(errEl)errEl.textContent='';
    let value='',values=null;
    if(q.options.length){
     if(q.multiple){values=[...cardEl.querySelectorAll('input[type=checkbox]:checked')].map(b=>b.value);value=values.join('; ');}
     else{value=cardEl.querySelector('input[type=radio]:checked')?.value||'';}
    }else{value=cardEl.querySelector('[data-jq-text]')?.value.trim()||'';}
    if(!value){if(errEl)errEl.textContent=q.options.length?'Choose an answer first.':'Write an answer first.';cardEl.querySelector('input,textarea')?.focus();return;}
    if(value.length>MAX){if(errEl)errEl.textContent='Answer must be 2,000 characters or less.';return;}
    const readyDraft=q.draft?.state==='ready'?q.draft.text:'';
    const how=readyDraft&&value===readyDraft?'approved':q.proposal&&value===q.proposal.value?'approved':readyDraft?'edited':'own';
    plan.push({q,value,values,how});
   }
   busy=true;dlg.querySelectorAll('button,input,textarea').forEach(c=>{c.disabled=true;});
   try{
    let liveGiven=0;const putBackIds=new Set();
    for(const el of codeCards){
     const val=el.querySelector('[data-jq-code]').value.trim();
     const r=await fetch('/api/apply/cards/'+encodeURIComponent(el.dataset.jqCodeCard)+'/answer',{method:'POST',headers:{'Content-Type':'application/json','X-OSHAL-Apply-Card':'1'},body:JSON.stringify({answer:val,keep:false}),cache:'no-store'});
     if(!r.ok)throw Error('Security code was not accepted (HTTP '+r.status+').');
     liveGiven+=1;
    }
    for(const step of plan){
     const qJobs=[...new Set((step.q.jobs||[]).map(j=>Number(j.postingId)).filter(Number.isSafeInteger))];
     const qEnds=Object.fromEntries((step.q.jobs||[]).filter(j=>!j.live&&j.ends).map(j=>[String(j.postingId),j.ends]));
     const body={key:step.q.key,value:step.value,how:step.how,...(Array.isArray(step.values)?{values:step.values}:{}),...(step.q.also.length?{also:step.q.also}:{}),
      ...(qJobs.length?{jobs:qJobs}:{}),...(Object.keys(qEnds).length?{ends:qEnds}:{}),...(step.q.keptFor?{keptFor:step.q.keptFor}:{})};
     const r=await fetch(API+'/answers-to-review/approve',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store'});
     const out=await r.json().catch(()=>({}));
     if(!r.ok)throw Error(out.error||'Could not save answer (HTTP '+r.status+').');
     reviewData=out;last={at:Date.now(),data:out};
     for(const pid of (out.back||[]))putBackIds.add(Number(pid));
     for(const ac of (out.answerCards||[])){
      const found=liveCards.find(c=>c.id===ac.card);
      if(found&&await answerCard(found,ac.value,ac.values))liveGiven+=1;
     }
    }
    let tailNote='Submitted answers and queued to submit again.';
    if(putBackIds.has(cur.postingId)){
     await fetch(API+'/apply-batch/advance',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}',cache:'no-store',careerBatch:true}).catch(()=>{});
    }else if(!liveGiven){
     tailNote=await resubmitSingleJob(cur);
    }else tailNote='Sent your answer directly to the open Chrome form.';
    last=null;
    const summary=`${[cur.company,cur.title].filter(Boolean).join(' · ')||('Job '+cur.postingId)}: ${tailNote}`;
    opts.say?.(summary);
    await opts.onSubmitted?.(cur.postingId,summary);
    window.CareerNavigation?.refreshCounts?.();
    if(idx+1<list.length){idx+=1;busy=false;await loadFresh();renderCurrent();}
    else close();
   }catch(err){
    busy=false;dlg.querySelectorAll('button,input,textarea').forEach(c=>{c.disabled=false;});
    if(statusEl)statusEl.textContent=err.message||String(err);
   }
  }

  dlg.addEventListener('input',e=>{
   const cur=list[idx];if(!cur)return;
   if(e.target.matches('[data-jq-filter]')){
    const q=e.target.value.trim().toLowerCase(),card=e.target.closest('[data-jq-key]');
    card?.querySelectorAll('label.ar-jq-choice').forEach(lbl=>{lbl.hidden=Boolean(q)&&!lbl.textContent.toLowerCase().includes(q);});
    return;
   }
   const card=e.target.closest('[data-jq-key]');if(!card)return;
   if(!draftMap.has(cur.postingId))draftMap.set(cur.postingId,new Map());
   const map=draftMap.get(cur.postingId),key=card.dataset.jqKey;
   if(e.target.type==='checkbox')map.set(key,[...card.querySelectorAll('input[type=checkbox]:checked')].map(b=>b.value));
   else map.set(key,e.target.value);
   const cnt=card.querySelector('[data-jq-count]');
   if(cnt&&e.target.matches('[data-jq-text]'))cnt.textContent=e.target.value.length.toLocaleString()+' / 2,000';
  });

  function checkVerifyEmail(freshOnly=false){
   clearTimeout(emailTimer);
   const cur=list[idx];if(!cur||!dlg.open)return;
   if(freshOnly)cur.sentAfterMs=Date.now();
   const s=dlg.querySelector('#arJqGlobalStatus'),btnEl=dlg.querySelector('[data-jq-verify-email]');
   if(btnEl)btnEl.disabled=true;
   const waitHint='Do NOT click Sign In or Resend again while waiting — corporate MFA mail (such as Taleo) can take 5–10 minutes and re-sending invalidates the code in flight.';
   if(s)s.textContent=cur.sentAfterMs?`Checking Gmail for a code/link sent since ${new Date(cur.sentAfterMs).toLocaleTimeString()}… ${waitHint}`:'Checking Gmail for a verification link or access code…';
   const checkStarted=Date.now();
   const payload={postingId:cur.postingId,...(cur.sentAfterMs>0?{sentAfterMs:cur.sentAfterMs}:{}),...(cur.excludedIds.size?{excludeMessageIds:[...cur.excludedIds].slice(0,32)}:{})};
   fetch(API+'/apply-verify-link',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),cache:'no-store'})
    .then(r=>r.json()).then(out=>{
     if(!dlg.open||list[idx]!==cur)return;
     if(out.status==='found'){
      if(out.openInBrowser&&out.url)window.open(out.url,'_blank','noopener');
      if(out.accessCode){const codeInp=dlg.querySelector('input[data-jq-code]');if(codeInp)codeInp.value=out.accessCode;}
      const notes=[];
      if(out.kind==='open_application')notes.push('Opened the employer’s sign-in / setup link from your email.');
      else if(out.kind==='verify')notes.push('Account verified from your Gmail inbox. Press Submit again.');
      if(out.tempUsername||out.tempCode)notes.push(`Temp user: ${out.tempUsername||'—'} · Temp code: ${out.tempCode||'—'}`);
      if(out.accessCode)notes.push(`Access code: ${out.accessCode}`);
      if(out.messageId)cur.lastFoundMsgId=out.messageId;
      cur.lastFoundAtMs=Number(out.atMs||out.at)||0;
      if(s)s.textContent=notes.join(' ')||'Found employer email credentials.';
     }else{
      if(!cur.sentAfterMs&&out.status==='none')cur.sentAfterMs=checkStarted;
      if(s)s.textContent=out.status==='none'?`No new verification email or access code yet. ${waitHint} (Auto-checking every 10s…)`:(out.why||out.error||'No verification or sign-in link found yet.');
      if(out.status==='none')emailTimer=setTimeout(()=>{if(dlg.open&&!busy&&list[idx]===cur)checkVerifyEmail(false);},10000);
     }
    }).catch(err=>{if(s)s.textContent=err.message;}).finally(()=>{if(btnEl?.isConnected)btnEl.disabled=false;});
  }

  dlg.addEventListener('click',e=>{
   if(e.target.closest('[data-jq-close]')){if(!busy)close();return;}
   if(e.target.closest('[data-jq-next]')){if(!busy&&idx+1<list.length){clearTimeout(emailTimer);idx+=1;renderCurrent();}return;}
   if(e.target.closest('[data-jq-submit]')){if(!busy)void submitCurrent();return;}
   const skipBtn=e.target.closest('[data-jq-skip]');
   if(skipBtn&&!busy){
    busy=true;skipBtn.disabled=true;
    fetch(API+'/answers-to-review/skip',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key:skipBtn.dataset.jqSkip}),cache:'no-store'})
     .then(r=>r.json().then(d=>{if(!r.ok)throw Error(d.error||'HTTP '+r.status);reviewData=d;last={at:Date.now(),data:d};renderCurrent();}))
     .catch(err=>{const s=dlg.querySelector('#arJqGlobalStatus');if(s)s.textContent=err.message;})
     .finally(()=>{busy=false;});
    return;
   }
   if(e.target.closest('[data-jq-wait-fresh]')){
    if(!busy){
     const cur=list[idx];
     if(cur?.lastFoundMsgId)cur.excludedIds.add(cur.lastFoundMsgId);
     const codeInp=dlg.querySelector('input[data-jq-code]');if(codeInp)codeInp.value='';
     checkVerifyEmail(true);
    }
    return;
   }
   const emailBtn=e.target.closest('[data-jq-verify-email]');
   if(emailBtn&&!busy){checkVerifyEmail(false);}
  });

  dlg.innerHTML='<header class="ar-jq-head"><h2 id="arJobSheetTitle">Loading job questions…</h2><button type="button" class="ck-tertiary" data-jq-close aria-label="Close">✕</button></header><div class="ar-jq-body"><p class="ar-note" role="status">Reading this job’s unanswered questions…</p></div>';
  dlg.showModal();
  try{await loadFresh();if(dlg.open)renderCurrent();}
  catch(err){if(dlg.open)dlg.querySelector('.ar-jq-body').innerHTML=`<p class="ar-jq-err" role="alert">${esc(err.message||err)}</p>`;}
  return dlg;
 }

 async function note(host,postingId){
  let data;try{data=await read();}catch{return;}
  const mine=forJob(data,postingId);
  if(!host||!mine.length){if(host)host.hidden=true;return;}
  const label=mine.length===1?'Answer 1 question & submit again':`Answer ${mine.length} questions & submit again`;
  host.innerHTML=`<div class="notice ar-job-note" role="note"><p><b>This job is waiting for your answer</b> to ${mine.length===1?'a question':mine.length+' questions'} only you can answer: “${esc(mine[0].text)}”.</p>`
   +`<p class="hint">Answer ${mine.length===1?'it':'them'} right here for this job and Career queues it to submit again.</p>`
   +`<div class="actions"><button type="button" class="btn primary" data-ar-job-sheet="${Number(postingId)}">${esc(label)}</button><a class="btn" href="${PAGE}?postingId=${encodeURIComponent(postingId)}">Answers to review</a></div></div>`;
  host.hidden=false;
  host.querySelector('[data-ar-job-sheet]')?.addEventListener('click',()=>{void openForJobs([Number(postingId)],{onSubmitted:()=>note(host,postingId)});});
 }

 window.CareerAnswersReview={PAGE,read,count,note,kernelCards,answerCard,isCode,forJob,openForJobs};

 const root=document.getElementById('answersReview');
 if(!root){
  const host=document.getElementById('answersReviewNote'),id=Number(new URLSearchParams(location.search).get('application'));
  if(host&&Number.isSafeInteger(id)&&id>0)void note(host,id);
  return;
 }
 if(!document.querySelector('link[href$="/career-answers-review.css"]')){
  const link=document.createElement('link');link.rel='stylesheet';link.href=API+'/static/career-answers-review.css';document.head.appendChild(link);
 }
 // ── The standalone page (supports ?postingId=<id> single-job scoping) ───────────────────────────────────────────
 const $=id=>document.getElementById(id),modes=new Map(),typed=new Map(),done=new Map(),opened=new Map(),checkTyped=new Map(),CODE_POLL_MS=6000;
 const filterJobId=Number(new URLSearchParams(location.search).get('postingId'))||0;
 let data=null,cards=[],codes=[],pressing=false,timer=null,startedAt=Date.now(),askedAt=0;
 const matchJob=q=>!filterJobId||(q.jobs||[]).some(j=>Number(j.postingId)===filterJobId);

 function codeMarkup(card){
  const id='ar-code-'+String(card.id).slice(-12),lead=card.ask.lead?`<p class="ar-tags"><span class="ar-kind" data-kind="code">${esc(card.ask.lead)}</span></p>`:'';
  return `<article class="ar-card" data-ar-code="${esc(card.id)}" aria-labelledby="${id}-q">${lead}<h3 class="ar-q" id="${id}-q">${esc(card.ask.question)}</h3>`
   +`<div class="ar-box"><label for="${id}">The code</label><input id="${id}" type="text" autocomplete="one-time-code" spellcheck="false" maxlength="32" data-ar-code-box></div>`
   +'<p class="ar-note">Career types it in for you once and keeps no code. Corporate MFA mail can take 5–10 minutes — wait for the email in flight rather than clicking Sign In or Resend again.</p><div class="ar-actions"><button type="button" class="ck-primary" data-ar-code-act>Enter code</button></div><p class="ar-said" role="status"></p></article>';
 }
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
 async function sendCode(element){
  const box=element.querySelector('[data-ar-code-box]'),said=element.querySelector('.ar-said'),code=box.value.trim();
  if(!code){said.textContent='Type the code first.';box.focus();return;}
  const response=await fetch('/api/apply/cards/'+encodeURIComponent(element.dataset.arCode)+'/answer',{method:'POST',headers:{'Content-Type':'application/json','X-OSHAL-Apply-Card':'1'},body:JSON.stringify({answer:code,keep:false}),cache:'no-store'});
  const result=await response.json().catch(()=>({}));
  if(!response.ok){said.textContent=result.detail||result.error||'The code was not taken (HTTP '+response.status+').';said.setAttribute('data-bad','');return;}
  element.setAttribute('data-done','');box.value='';box.disabled=true;element.querySelector('[data-ar-code-act]')?.remove();
  said.removeAttribute('data-bad');said.textContent=result.result?.said||'Career enters it in the Chrome window it opened.';
 }
 async function readCards(){const all=await kernelCards();codes=all.filter(isCode);drawCodes();return all.filter(card=>!isCode(card));}
 const say=(text,bad=false)=>{$('status').textContent=text;$('status').toggleAttribute('data-bad',bad);};
 const BUTTONS={approve:['Approve','ck-primary'],edit:['Edit then Approve','ck-btn'],own:['Write my own','ck-btn'],skip:['Skip','ck-tertiary'],
  'approve-edit':['Approve','ck-primary'],'approve-own':['Approve my answer','ck-primary'],'use-draft':['Use Career’s draft','ck-btn'],cancel:['Cancel','ck-tertiary'],
  'approve-plain':['Approve','ck-primary'],change:['Change answer','ck-btn'],'approve-change':['Approve','ck-primary'],reopen:['Review again','ck-btn'],
  'keep-check':['Keep for this job only','ck-btn']};
 const actions=names=>`<div class="ar-actions">${names.filter(Boolean).map(name=>`<button type="button" class="${BUTTONS[name][1]}" data-ar-act="${name}">${BUTTONS[name][0]}</button>`).join('')}</div>`;
 const fieldId=question=>'ar-'+question.key.slice(2,14);
 function jobsMarkup(question){
  const list=filterJobId?(question.jobs||[]).filter(j=>Number(j.postingId)===filterJobId):(question.jobs||[]);
  return `<ul class="ar-jobs" aria-label="Jobs waiting on this question">${list.map(job=>`<li><a href="${esc(job.href)}" data-career-tool="career-submissions"><b>${esc(job.company||'Employer')}</b> <span>· ${esc(job.title||'Job')}</span>${job.live?' <span class="ar-live">On your computer now</span>':''}${job.asked?`<span class="ar-asked" data-ar-asked>Asked as “${esc(job.asked)}”</span>`:''}</a></li>`).join('')}</ul>`;
 }
 const MOST_ABOUT=5,MOST_CHOICES=12;
 function choiceWords(options){
  const shown=options.slice(0,MOST_CHOICES).map(option=>`<span class="ar-choice-word">${esc(option)}</span>`).join(' · ');
  return shown+(options.length>MOST_CHOICES?` · and ${options.length-MOST_CHOICES} more`:'');
 }
 function alsoMarkup(question){
  const also=question.also||[];if(!also.length||filterJobId)return '';
  const same=list=>JSON.stringify(list||[])===JSON.stringify(question.options||[]);
  const rows=also.map(one=>`<li data-ar-also="${esc(one.key)}"><span class="ar-also-q">“${esc(one.text)}”</span> <span class="ar-also-who">${esc((one.companies||[]).join(', '))}`
   +`${(one.jobs||[]).length?' · '+plural(one.jobs.length,'job','jobs'):''}</span>${(one.options||[]).length&&!same(one.options)?`<span class="ar-also-choices">Its choices: ${choiceWords(one.options)}</span>`:''}</li>`).join('');
  const at=question.scope==='employer'?' at '+esc((question.jobs||[])[0]?.company||'this employer'):'';
  return `<div class="ar-also" data-ar-also-list><p class="ar-also-head"><b>Also asked as</b> ${plural(also.length,'other wording','other wordings')}${at} of this one question. `
   +`Your one answer goes to each, in its employer’s own choices.</p><ul>${rows}</ul></div>`;
 }
 function takesWords(takes){
  const list=takes?.options||[];
  if(!takes)return '';
  if(takes.kind==='yes-no')return list.every(option=>/^(yes|no)$/i.test(option))?'Yes or No':'Yes or No: '+choiceWords(list);
  if(takes.kind==='list')return list.length?`One choice from a list of ${list.length}: `+choiceWords(list):'One choice from the employer’s list. Its choices are on the employer’s form.';
  if(takes.kind==='boxes')return list.length?`Check boxes: tick any of ${list.length}: `+choiceWords(list):'Check boxes on the form.';
  return {date:'A date',number:'A number',text:'A short line of text',long:'Several lines of text'}[takes.kind]||'';
 }
 function postingWords(words){
  if(!words)return '';
  const heading=words.heading?`<b>${esc(words.heading)}</b> `:'',lines=(words.lines||[]).map(esc).join(' ');
  return `<blockquote class="ar-posting" data-ar-posting-words>${heading}${lines}${words.encoded?' <em>The posting shows an encoded block here.</em>':''}</blockquote>`;
 }
 function aboutJob(question,job){
  const links=[employerLink(job.posting,'Job posting','data-ar-posting'),employerLink(job.form,'Application form','data-ar-form')].filter(Boolean).join('');
  const where=whereLine(question,job),help=job.about?.help?`<p class="ar-help" data-ar-help>${esc(job.about.help)}</p>`:'';
  return `<div class="ar-about-job" data-ar-about-job="${esc(job.postingId)}"><p class="ar-about-head"><b>${esc(job.company||'Employer')}</b> · ${esc(job.title||'Job')}</p>`
   +(job.asked?`<p class="ar-where" data-ar-asked-as>Asked as: “${esc(job.asked)}”</p>`:'')
   +(links?`<p class="ar-links">${links}</p>`:'')+(where?`<p class="ar-where" data-ar-where>On the form: ${where}</p>`:'')+help
   +(job.words?`<p class="ar-said-in">In the posting:</p>`+postingWords(job.words):'')+'</div>';
 }
 const opens=(key,section)=>opened.has(key)?opened.get(key):section!=='automatic'&&!window.matchMedia('(max-width: 640px)').matches;
 function aboutMarkup(question,section){
  const src=filterJobId?(question.jobs||[]).filter(j=>Number(j.postingId)===filterJobId):(question.jobs||[]);
  const jobs=src.slice(0,MOST_ABOUT),takes=takesWords(question.takes),more=src.length-jobs.length;
  if(!jobs.length&&!takes)return '';
  return `<details class="ar-about" data-ar-about${opens(question.key,section)?' open':''}><summary>What this question is about</summary>`
   +(takes?`<p class="ar-takes" data-ar-takes><b>The answer box takes:</b> ${takes}</p>`:'')+jobs.map(job=>aboutJob(question,job)).join('')
   +(more>0?`<p class="ar-note">And ${plural(more,'more job','more jobs')}: each one’s page is linked above.</p>`:'')+'</details>';
 }
 function tags(question,section){
  const record=section==='automatic'&&question.answer?.how==='record',n=(question.jobs||[]).filter(job=>!job.kept).length,kept=(question.jobs||[]).length-n;
  const kind=record?(question.answer.source==='saved'?'From your Saved answers':'From your record'):question.kind==='written'?'Written question':question.kind==='check'?'A check that you are a person':'Only you can answer';
  const count=section==='automatic'?(n?`<span>For ${plural(n,'job','jobs')}</span>`:''):(n?`<span>${plural(n,'job waits','jobs wait')} on it</span>`:'')
   +(kept?`<span data-ar-kept-count>Your answer kept for ${plural(kept,'job','jobs')}</span>`:'');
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
 function proposalMarkup(proposal){
  if(!proposal||!proposal.value)return '';
  const reason=proposal.reason?` — <span class="ar-proposal-reason">${esc(proposal.reason)}</span>`:'';
  return `<p class="ar-proposal" data-ar-proposal><b>Proposed:</b> “${esc(proposal.value)}”${reason}</p>`;
 }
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
 const CHECK_WORDS='This checks that a person is applying, so only you can answer it. Career never answers it, drafts it or guesses it. Find the answer on the employer’s page and write it here for that job: Career keeps it for that job only, gives it to that job’s next approval to type when its form asks this check again, and never adds it to your Saved answers or gives it to another job.';
 function checkBody(question){
  const job=(question.jobs||[]).find(one=>one.form||one.posting),openLink=job?employerLink(job.form||job.posting,'Open the application form','class="ck-primary" data-ar-open-form'):'';
  return `<p class="ar-note ar-check" data-ar-check>${CHECK_WORDS}</p>`+checkRows(question)
   +`<div class="ar-actions">${openLink}<button type="button" class="${BUTTONS.skip[1]}" data-ar-act="skip">${BUTTONS.skip[0]}</button></div>`;
 }
 function checkRows(question){
  const jobs=(question.jobs||[]).filter(job=>!job.live&&job.checks?.length);if(!jobs.length)return '';
  return `<ul class="ar-check-jobs" aria-label="Your answer for each job">${jobs.map(job=>checkRow(question,job)).join('')}</ul>`;
 }
 function checkRow(question,job){
  const id=fieldId(question)+'-'+Number(job.postingId),now=checkTyped.get(question.key+'#'+job.postingId)??'',options=question.options||[];
  const label=job.kept?'Change your answer for this job':'Your answer for this job';
  const asked=job.checks[0].text,kept=job.kept?`<p class="ar-kept" data-ar-kept>Your answer to “${esc(job.kept.question)}”, kept for this job only: <b>${esc(job.kept.value)}</b></p>`:'';
  const input=options.length?`<fieldset class="ar-choices"><legend>${label}</legend>${options.map(option=>`<label class="ar-choice"><input type="radio" name="${id}" value="${esc(option)}" data-ar-check-box${now===option?' checked':''}><span>${esc(option)}</span></label>`).join('')}</fieldset>`
   :`<label for="${id}">${label}</label><input id="${id}" type="text" maxlength="${MAX}" autocomplete="off" spellcheck="false" data-ar-check-box value="${esc(now)}">`;
  return `<li class="ar-check-job" data-ar-check-job="${Number(job.postingId)}" data-ar-check-words="${esc(asked)}"><p class="ar-check-who"><b>${esc(job.company||'Employer')}</b> · ${esc(job.title||'Job')}</p>`
   +(asked!==question.text?`<p class="ar-check-asked" data-ar-check-asked>Its form asked: “${esc(asked)}”</p>`:'')+kept
   +`<div class="ar-check-entry">${input}<button type="button" class="${BUTTONS['keep-check'][1]}" data-ar-act="keep-check">${BUTTONS['keep-check'][0]}</button></div><p class="ar-check-said" data-ar-check-said role="status"></p></li>`;
 }
 function readingBody(question){
  const draft=question.draft,options=question.options||[];
  if(modes.get(question.key)==='own'){const chosen=typed.get(question.key)||'';return (options.length?choices(question,chosen):box(question,'Your answer',chosen,false,2))+actions(['approve-plain','cancel']);}
  const lines=(draft.evidence||[]).map(item=>`<li><q>${esc(item.text)}</q>${item.from&&item.from!==item.text?`<span class="ar-from-line">${esc(item.from)}</span>`:''}</li>`).join('');
  return `<div class="ar-reading" data-ar-reading><p class="ar-reading-head">Career’s reading of your record</p><p class="ar-answer" data-ar-reading-answer>${esc(draft.text)}</p>`
   +(lines?`<p class="ar-note">From your record:</p><ul class="ar-evidence" data-ar-evidence>${lines}</ul>`:'')
   +(draft.reasoning?`<p class="ar-reasoning" data-ar-reasoning>${esc(draft.reasoning)}</p>`:'')+'</div>'
   +'<p class="ar-note">Career read this from your record. It is typed only after you approve it; approved, it is kept in Saved answers for the forms named under Kept for.</p>'
   +actions(['approve','own','skip']);
 }
 function plainBody(question){
  const options=question.options||[],proposal=question.proposal||null;
  if(question.kind==='check'&&!(question.jobs||[]).some(job=>job.live))return checkBody(question);
  if(question.kind==='plain'&&!options.length&&question.draft?.basis==='inference'&&question.draft.state==='ready'&&question.draft.text)return readingBody(question);
  const chosen=typed.has(question.key)?typed.get(question.key):(proposal&&proposal.value?proposal.value:'');
  const input=options.length?choices(question,chosen,proposal):box(question,'Your answer',typeof chosen==='string'?chosen:'',false,2);
  const words=question.kind==='check'?'This checks that a person is applying, so only you can do it. Find the answer on the employer’s page: Approve types yours into the form waiting on your computer now, and Career keeps no answer to it.'
   :question.perJob?'Career keeps your answer for the jobs listed here only, and gives it to no other form.'
   :'Career keeps your answer in Saved answers for the forms named under Kept for.';
  return input+`<p class="ar-note">${words}</p>`+(question.kind==='check'?checkRows(question):'')+actions(['approve-plain','skip']);
 }
 const SOURCE={record:'Career answered this from your record. Change it and Career gives your words to every form that asks this.',
  saved:'Career answered this from your Saved answers. Change it and Career gives your words to every form that asks this.',
  recordJobs:'Career answered this from your record. Change it and Career gives your words to these jobs only.',
  savedJobs:'Career answered this from your Saved answers. Change it and Career gives your words to these jobs only.'};
 const jobName=(question,id)=>{const job=(question.jobs||[]).find(one=>Number(one.postingId)===Number(id));return job?`${job.company||'Employer'} · ${job.title||'Job'}`:'Job '+id;};
 const ENDS={submit:'Career fills it in and presses Submit',stop:'Career fills it in and stops before Submit',held:'Held for your approval on its own card; it does not go back by itself',
  stopped:'You stopped it, so it waits for you to approve it again; it does not go back by itself'};
 function endsMarkup(question){
  const jobs=(question.jobs||[]).filter(job=>!job.live&&ENDS[job.ends]);if(!jobs.length||question.kind==='check')return '';
  return `<ul class="ar-ends" data-ar-ends aria-label="If it goes back in Fill in several">${jobs.map(job=>`<li data-ar-end="${esc(job.ends)}" data-ar-end-job="${esc(job.postingId)}"><b>${esc(job.name||job.company+' · '+job.title)}</b>: ${esc(ENDS[job.ends])}.</li>`).join('')}</ul>`;
 }
 function keptForMarkup(question){
  return question.keptFor&&question.kind!=='check'?`<p class="ar-kept-for" data-ar-kept-for-line><b>Kept for:</b> ${esc(question.keptFor)}</p>`:'';
 }
 function drawHeld(){
  const held=(data?.held||[]).filter(job=>!filterJobId||Number(job.postingId)===filterJobId);
  const sec=$('heldSection'),list=$('held');if(!sec||!list)return;
  sec.hidden=!held.length;
  list.innerHTML=held.map(job=>`<li data-ar-held="${esc(job.postingId)}"><a href="${esc(job.href)}" data-career-tool="career-submissions">${esc(job.name)}</a>`
   +`${job.question?`<p>You answered “${esc(job.question)}”.</p>`:''}<p>${esc(job.happens)}</p></li>`).join('');
 }
 function autoBody(question){
  const answer=question.answer||{},chosen=typed.has(question.key)?typed.get(question.key):answer.value;
  if(modes.get(question.key)==='change')return ((question.options||[]).length?choices(question,chosen):box(question,'Change the answer',chosen,false))+actions(['approve-change','cancel']);
  const each=Array.isArray(answer.each)&&answer.each.length>1;
  const said=why=>why?`<span class="ar-why-from" data-ar-why-from>${esc(why)}</span>`:'';
  const shown=each?`<ul class="ar-each" data-ar-used>${answer.each.map(one=>`<li><span>${esc(jobName(question,one.postingId))}</span> <b>${esc(one.value)}</b>${one.why?' '+said(one.why):''}</li>`).join('')}</ul>`
   :`<p class="ar-answer" data-ar-used>${esc(answer.value)}</p>`;
  const own=answer.how==='record'&&!each&&answer.why?`<p class="ar-note" data-ar-why-from>${esc(answer.why)}</p>`:'';
  const noteTxt=question.perJob?(answer.source==='saved'?SOURCE.savedJobs:SOURCE.recordJobs):SOURCE[answer.source]||SOURCE.record;
  const from=answer.how==='record'?own+`<p class="ar-note" data-ar-source>${noteTxt}</p>`:drawnFrom(answer.roles);
  return shown+from+actions(['change']);
 }
 function doneBody(question,result){
  const name=id=>{const job=(question.jobs||[]).find(one=>Number(one.postingId)===Number(id));return job?`${job.company} · ${job.title}`:'Job '+id;};
  const lines=[result.kept===false?'Answered. Career keeps no answer to a check.':'Saved to your Saved answers.'];
  if(result.back.length)lines.push(`${plural(result.back.length,'job went','jobs went')} back in Fill in several: ${result.back.map(name).join('; ')}.`);
  if(result.cards)lines.push(`Career gave your answer to the ${result.cards===1?'form':result.cards+' forms'} waiting on your computer.`);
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
  return `<article class="ar-card" data-ar="${esc(question.key)}" data-ar-kind="${esc(question.kind)}" data-ar-section="${section}"${question.keptFor?` data-ar-kept-for="${esc(question.keptFor)}"`:''} aria-labelledby="${fieldId(question)}-q">`
   +tags(question,section)+`<h3 class="ar-q" id="${fieldId(question)}-q">${esc(heading)}</h3>`+wording+alsoMarkup(question)+jobsMarkup(question)+aboutMarkup(question,section)
   +(done.has(question.key)?'':endsMarkup(question)+keptForMarkup(question))+body+'<p class="ar-said" role="status"></p></article>';
 }
 const find=key=>[...(data?.written||[]),...(data?.plain||[]),...(data?.automatic||[]),...(data?.skipped||[])].find(question=>question.key===key)||done.get(key)?.question;
 const busyCard=element=>!!element&&!done.has(element.dataset.ar)&&(element.hasAttribute('data-busy')||typed.has(element.dataset.ar)||element.contains(document.activeElement)||(modes.get(element.dataset.ar)||'view')!=='view');
 function renderSection(listId,sectionId,items,kind){
  const host=$(listId),keep=new Map([...host.querySelectorAll('[data-ar]')].map(element=>[element.dataset.ar,element]));
  const filtered=items.filter(matchJob);
  const shown=[...filtered,...[...done.values()].filter(item=>item.section===kind&&matchJob(item.question)&&!filtered.some(one=>one.key===item.question.key)).map(item=>item.question)];
  host.replaceChildren(...shown.map(question=>{
   const kept=keep.get(question.key);if(busyCard(kept))return kept;
   const holder=document.createElement('div');holder.innerHTML=card(question,kind);return holder.firstElementChild;
  }));
  $(sectionId).hidden=!shown.length;
  return shown.length;
 }
 function modeLine(){
  const auto=data?.auto===true;
  const scoped=filterJobId?` <a href="${PAGE}">Show all applications</a>`:'';
  $('arMode').innerHTML=(auto?'<b>Career answers written questions without your review.</b> Each one is still listed below, for you to change. <a href="'+API+'/saved-answers-ui">Change this in Saved answers</a>'
   :'<b>Written questions wait for your review.</b> Career uses a draft only after you approve it. <a href="'+API+'/saved-answers-ui">Change this in Saved answers</a>')+scoped;
  $('arMode').hidden=false;
 }
 function draw(){
  modeLine();drawHeld();
  const wCount=renderSection('written','writtenSection',data?.written||[],'written');
  const pCount=renderSection('plain','plainSection',data?.plain||[],'plain');
  const aCount=renderSection('automatic','autoSection',data?.automatic||[],'automatic');
  const n=filterJobId?(wCount+pCount):(data?.count||0);
  $('arCount').textContent=String(n);$('arCount').hidden=!n;$('arCount').setAttribute('aria-label',plural(n,'question waits','questions wait')+' for you');
  const skipped=(data?.skipped||[]).filter(matchJob);$('skippedSection').hidden=!skipped.length;$('skippedCount').textContent=skipped.length?'('+skipped.length+')':'';
  $('skipped').innerHTML=skipped.map(question=>`<div class="ar-skip-row" data-ar="${esc(question.key)}" data-ar-section="skipped"><p>${esc(question.text)}</p>${actions(['reopen'])}</div>`).join('');
  const outside=(data?.outside||[]).filter(job=>!filterJobId||Number(job.postingId)===filterJobId);$('outsideSection').hidden=!outside.length;$('outsideCount').textContent=outside.length?'('+outside.length+')':'';
  $('outside').innerHTML=outside.map(job=>`<div class="ar-skip-row" data-ar-outside="${esc(job.postingId)}"><p><a href="${esc(job.href)}">${esc(job.company)}: ${esc(job.title)}</a><br>${esc(job.why)}</p></div>`).join('');
  $('empty').hidden=!!(n||aCount||(data?.held||[]).length||done.size);
  const unread=(data?.unread||[]).length?'Career could not read some of your records just now, so a question may be missing. Try again in a moment.'
   +((data.unread||[]).includes('check-answers')?' It could not read the answers you kept for one job’s check, so none of them is typed until they can be read again.':''):'';
  const jobsHeld=filterJobId?1:(data?.jobs||0);
  say(unread||(n?`${plural(n,'question waits','questions wait')} for you, holding up ${plural(jobsHeld,'job','jobs')}.`:''));
 }
 let readUntil=0;
 const pending=()=>(data?.written||[]).some(question=>question.draft?.state==='pending')||Date.now()<readUntil;
 function later(){
  clearTimeout(timer);if(!pending())return;
  timer=setTimeout(async()=>{
   try{if(Date.now()-askedAt>ASK_EVERY_MS)await refresh();else{data=await read({fresh:true});draw();}}catch(error){console.warn('career: answers to review unread',error.message);}
   later();
  },Date.now()-startedAt<FAST_FOR_MS?POLL_MS:SLOW_MS);
 }
 async function refresh(){
  askedAt=Date.now();cards=await readCards();
  const response=await fetch(API+'/answers-to-review/refresh',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({cards}),cache:'no-store',careerBatch:true});
  if(!response.ok)return;
  data=await response.json();last={at:Date.now(),data};draw();
  if(data.analysing)readUntil=Date.now()+2*60*1000;
  if(data.answerCards?.length)await giveCards(data.answerCards);
  if(data.back?.length)void fetch(API+'/apply-batch/advance',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}',cache:'no-store',careerBatch:true}).catch(()=>{});
 }
 async function giveCards(list){
  let given=0;if(!list?.length)return 0;
  if(list.some(item=>!cards.some(one=>one.id===item.card)))cards=await readCards();
  for(const item of list){const found=cards.find(one=>one.id===item.card);try{if(found&&await answerCard(found,item.value,item.values))given+=1;}catch(error){console.warn('career: card not answered',error.message);}}
  return given;
 }
 async function approve(element,key,value,how,values=null){
  const question=find(key);if(!question)return;
  element.setAttribute('data-busy','');element.querySelectorAll('button,textarea,input').forEach(control=>{control.disabled=true;});
  const also=(question.also||[]).map(one=>one.key),jobs=[...new Set((question.jobs||[]).map(job=>Number(job.postingId)).filter(Number.isSafeInteger))];
  const ends=Object.fromEntries([...element.querySelectorAll('[data-ar-end-job]')].map(line=>[String(line.dataset.arEndJob),line.dataset.arEnd]));
  const keptFor=element.dataset.arKeptFor;
  const response=await fetch(API+'/answers-to-review/approve',{method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({key,value,...(Array.isArray(values)?{values}:{}),how,...(also.length?{also}:{}),...(jobs.length?{jobs}:{}),ends,...(keptFor?{keptFor}:{})}),cache:'no-store'});
  const result=await response.json().catch(()=>({}));
  if(!response.ok&&['consequence_changed','kept_for_mismatch'].includes(result.code))return askAgain(element,key,result.error);
  if(!response.ok)throw Error(result.error||'Your answer was not saved (HTTP '+response.status+').');
  const given=await giveCards(result.answerCards);
  if(result.back?.length)void fetch(API+'/apply-batch/advance',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}',cache:'no-store',careerBatch:true}).catch(()=>{});
  modes.delete(key);typed.delete(key);
  done.set(key,{question,section:element.dataset.arSection==='automatic'?'automatic':question.kind==='written'?'written':'plain',kept:result.kept,back:result.back||[],refused:result.refused||[],cards:given,
   also:result.also||[],missed:result.missed||[]});
  data=result;last={at:Date.now(),data};draw();
 }
 async function askAgain(element,key,words){
  data=await read({fresh:true});last={at:Date.now(),data};
  const question=find(key);if(!question){draw();say(words,true);return;}
  const holder=document.createElement('div');holder.innerHTML=card(question,element.dataset.arSection);const fresh=holder.firstElementChild;element.replaceWith(fresh);
  const said=fresh.querySelector('.ar-said');if(said){said.textContent=words;said.setAttribute('data-bad','');}
 }
 function given(element){
  const boxes=[...element.querySelectorAll('input[type=checkbox]:not([data-ar-check-box])')];
  if(boxes.length){const picked=boxes.filter(box=>box.checked).map(box=>box.value);return {value:picked.join('; '),values:picked};}
  const chosen=element.querySelector('input[type=radio]:checked:not([data-ar-check-box])');if(chosen)return {value:chosen.value,values:null};
  const boxEl=element.querySelector('[data-ar-text]');return {value:boxEl?boxEl.value.trim():'',values:null};
 }
 async function keepCheck(element,question,button){
  const row=button.closest('[data-ar-check-job]');if(!row)return;
  const said=row.querySelector('[data-ar-check-said]'),postingId=Number(row.dataset.arCheckJob),boxEl=row.querySelector('[data-ar-check-box]');
  const chosen=row.querySelector('input[type=radio]:checked'),value=chosen?chosen.value:(boxEl?.value||'').trim();
  said.removeAttribute('data-bad');
  if(!value){said.textContent=(question.options||[]).length?'Choose your answer first.':'Write your answer first.';boxEl?.focus();return;}
  if(value.length>MAX){said.textContent='An answer is at most 2,000 characters.';return;}
  row.querySelectorAll('button,input').forEach(control=>{control.disabled=true;});
  try{
   const job=(question.jobs||[]).find(one=>Number(one.postingId)===postingId),name=job?.name||`${String(job?.company||'').replace(/\s+/g,' ').trim()||'Employer'} · ${String(job?.title||'').replace(/\s+/g,' ').trim()||'Job'}`;
   const response=await fetch(API+'/answers-to-review/check-answer',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({postingId,job:name,question:row.dataset.arCheckWords,answer:value}),cache:'no-store'});
   const result=await response.json().catch(()=>({}));
   if(!response.ok){said.textContent=result.error||'Your answer was not kept (HTTP '+response.status+').';said.setAttribute('data-bad','');return;}
   checkTyped.delete(question.key+'#'+postingId);if(element.contains(document.activeElement))document.activeElement.blur();
   data=await read({fresh:true});draw();say(result.words||'Kept for this job only.');
  }finally{row.querySelectorAll('button,input').forEach(control=>{control.disabled=false;});}
 }
 async function act(element,name,button){
  const key=element.dataset.ar,question=find(key);if(!question)return;
  if(name==='keep-check')return keepCheck(element,question,button);
  const redraw=focus=>{const holder=document.createElement('div');holder.innerHTML=card(question,element.dataset.arSection);const fresh=holder.firstElementChild;element.replaceWith(fresh);
   if(focus){const boxEl=fresh.querySelector('[data-ar-text]');if(boxEl){boxEl.focus();boxEl.setSelectionRange(boxEl.value.length,boxEl.value.length);}}};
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
 root.addEventListener('toggle',event=>{const fold=event.target;if(!fold?.matches?.('[data-ar-about]'))return;const key=fold.closest('[data-ar]')?.dataset.ar;if(key)opened.set(key,fold.open);},true);
 root.addEventListener('input',event=>{
  const element=event.target.closest('[data-ar]');if(!element)return;
  if(event.target.matches('[data-ar-filter]')){
   const q=event.target.value.trim().toLowerCase();let shown=0;
   element.querySelectorAll('label.ar-choice').forEach(label=>{const ok=!q||label.textContent.toLowerCase().includes(q);label.hidden=!ok;if(ok)shown+=1;});
   const empty=element.querySelector('[data-ar-filter-empty]');if(empty)empty.hidden=shown>0;
   return;
  }
  const key=element.dataset.ar,row=event.target.closest('[data-ar-check-job]');
  if(row&&event.target.matches('[data-ar-check-box]')){checkTyped.set(key+'#'+row.dataset.arCheckJob,event.target.value);return;}
  if(event.target.type==='checkbox'){
   typed.set(key,[...element.querySelectorAll('input[type=checkbox]:checked:not([data-ar-check-box])')].map(boxEl=>boxEl.value));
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
  act(element,button.dataset.arAct,button).catch(error=>{
   element.removeAttribute('data-busy');element.querySelectorAll('button,textarea,input').forEach(control=>{control.disabled=false;});
   const said=element.querySelector('.ar-said');if(said){said.textContent=error.message;said.setAttribute('data-bad','');}else say(error.message,true);
  }).finally(()=>{pressing=false;});
 });
 async function boot(){
  root.setAttribute('aria-busy','true');
  try{data=await read({fresh:true});draw();}catch(error){say(error.message,true);}
  try{await refresh();}catch(error){console.warn('career: answers to review not refreshed',error.message);}
  root.setAttribute('aria-busy','false');
  later();
  setInterval(()=>{if(document.visibilityState==='visible')void readCards().catch(()=>{});},CODE_POLL_MS);
 }
 void boot();
})();
