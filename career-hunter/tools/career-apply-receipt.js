(()=>{'use strict';
 const API='/api/career-hunter';
 const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const ENDED={submitted_by_you:'Submitted by you; the employer’s confirmation was seen',submitted_by_career:'Submitted by Career; the employer’s confirmation was seen',not_seen:'Ready at Review; Career did not see the employer’s confirmation',submit_not_seen:'Career pressed Submit; no employer confirmation was seen',paused:'Paused',stopped:'Stopped'};
 const FIELDS={title:'job title',employer:'employer',location:'location',start:'start',end:'end',current:'currently works here',description:'description',school:'school',degree:'degree',field:'field of study',language:'language',reading:'reading',speaking:'speaking',writing:'writing',fluent:'fluent'};
 const DOCUMENTS={'resume-docx':'this job’s Word résumé','resume-pdf':'this job’s PDF résumé','cover-pdf':'this job’s cover letter','resume-rtf':'this job’s RTF résumé'};
 const REASONS={'sign-in':'Sign in','code':'Enter the code','check':'Solve the check','question':'Answer a question','field':'Set a field','errors':'Fix what the site marked','off-site':'On another site','window':'Window paused','window-front':'Window not in front','ready':'Ready at Review'};
 /**
  * @description Where a value Career entered came from, in words: "your record: role 2 start", "saved answer", "your answer on the card", "chosen by the model".
  * @param {string} from The kernel's source mark. @returns {string} The words.
  */
 function source(from){
  const text=String(from||''),[kind,rest='']=text.split(/:(.*)/s);
  if(kind==='fact')return 'your record: '+rest.replace(/\./g,' ');
  if(kind==='role'||kind==='education'){const [n,field]=rest.split('.');return 'your record: '+(kind==='role'?'role ':'school ')+n+(field?' '+(FIELDS[field]||field):'');}
  if(kind==='answer')return 'saved answer';if(kind==='card')return 'your answer on the card';if(kind==='model')return 'chosen by the model'+(rest?': '+rest:'');
  if(kind==='replay')return 'remembered from start '+rest;
  if(kind==='decline')return 'the site’s decline wording';if(kind==='today')return 'today’s date';if(kind==='document')return DOCUMENTS[rest]||'a document you approved';
  return text||'not recorded';
 }
 const when=value=>{const at=Date.parse(value);return Number.isFinite(at)?new Date(at).toLocaleString():'';};
 /** @description Validate and strip query/fragment/userinfo from an http(s) URL for safe display/linking. Pure. */
 function safeHttpUrl(raw){
  if(typeof raw!=='string')return '';
  const bare=raw.trim().split(/[?#]/)[0].trim();if(!bare)return '';
  try{const u=new URL(bare);if(u.protocol!=='http:'&&u.protocol!=='https:')return '';return `${u.protocol}//${u.hostname.toLowerCase()}${u.port?':'+u.port:''}${u.pathname}`.slice(0,300);}
  catch{return '';}
 }
 /** @description Normalize bounded WaitSeen object for display. Pure. */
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
 function ensureReceiptStyles(){
  if(typeof document==='undefined'||!document.head||document.getElementById('applyReceiptStyle'))return;
  const s=document.createElement('style');s.id='applyReceiptStyle';
  s.textContent='.apply-receipt .receipt-attempt>summary,.receipt-seen>summary{display:flex;align-items:center;min-height:44px;cursor:pointer;font-weight:600}'
   +'.receipt-seen{margin:8px 0 4px;padding:10px 12px;border:1px solid var(--ds-edge,var(--line));border-radius:var(--ds-radius-m,10px);background:var(--ds-surface-2,var(--panel2,transparent));max-width:100%;box-sizing:border-box}'
   +'.receipt-seen-body{display:grid;gap:6px;margin-top:6px;min-width:0}'
   +'.receipt-seen .seen-url{display:inline-flex;align-items:center;min-height:44px;max-width:100%;overflow-wrap:anywhere;word-break:break-word;color:var(--ds-accent-ink,var(--accent));font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px}'
   +'.receipt-seen .seen-heading{margin:0;font-size:13.5px;overflow-wrap:anywhere}'
   +'.receipt-seen .seen-buttons{list-style:none;margin:2px 0 0;padding:0;display:flex;flex-wrap:wrap;gap:6px}'
   +'.receipt-seen .seen-buttons li{padding:4px 9px;border:1px solid var(--ds-edge,var(--line));border-radius:8px;background:var(--ds-surface,var(--panel));font-size:12.5px;line-height:1.35;max-width:100%;overflow-wrap:anywhere}'
   +'.receipt-seen .seen-buttons li[data-disabled="true"]{opacity:.72;border-style:dashed}';
  document.head.append(s);
 }
 function el(tag,attrs,...children){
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
 /** @description Pure zero-innerHTML DOM block showing a hand-back's stripped page address, heading, and buttons/links. */
 function seenNode(raw,{title='Page Career saw',open=true}={}){
  const seen=normalizeSeen(raw);if(!seen)return null;
  ensureReceiptStyles();
  const body=el('div',{className:'receipt-seen-body'});
  if(seen.url){
   body.append(el('a',{className:'seen-url',href:seen.url,target:'_blank',rel:'noopener noreferrer'},seen.url));
  }
  body.append(el('p',{className:seen.heading?'seen-heading':'hint seen-heading'},seen.heading?`Heading: ${seen.heading}`:'No page heading shown'));
  if(seen.buttons.length){
   const list=el('ul',{className:'seen-buttons','aria-label':'Buttons and links on the page'});
   for(const b of seen.buttons){
    list.append(el('li',{'data-disabled':b.enabled===false?'true':null},b.enabled===false?`${b.label} (disabled)`:b.label));
   }
   body.append(el('p',{className:'hint seen-heading'},'Buttons and links on the page:'),list);
  }
  return el('details',{className:'receipt-seen',open:open?true:false},el('summary',null,title),body);
 }
 function uploads(attempt){
  if(!attempt.uploads?.length)return '<p class="hint">No file was uploaded in this attempt.</p>';
  return `<ul class="receipt-uploads">${attempt.uploads.map(item=>`<li><b>${esc(item.name)}</b> · ${esc(DOCUMENTS[item.document]||item.document)} · ${esc(item.page||item.field)}${item.sha256?` · version ${esc(item.sha256.slice(0,10))}`:''}</li>`).join('')}</ul>`;
 }
 function changes(attempt){
  if(!attempt.changes?.length)return '<p class="hint">Career changed no field in this attempt.</p>';
  const pages=[...new Set(attempt.changes.map(item=>item.page||'The form'))];
  return pages.map(page=>`<h4>${esc(page)}</h4><ul class="receipt-changes">${attempt.changes.filter(item=>(item.page||'The form')===page).map(item=>`<li><b>${esc(item.label)}</b>${item.group?` <span class="hint">(${esc(item.group)})</span>`:''}: ${item.before?`“${esc(item.before)}” → `:''}“${esc(item.after)}” <span class="hint">· ${esc(source(item.from))}</span></li>`).join('')}</ul>`).join('');
 }
 /** @description How many values this attempt played back from what Career remembered of an earlier start, as one line. @param {object} attempt @returns {string} */
 function remembered(attempt){
  const count=(attempt.changes||[]).filter(item=>/^replay:/.test(String(item.from||''))).length;
  return count?`<p class="hint receipt-remembered">${count} ${count===1?'value':'values'} came from what Career remembered from an earlier start.</p>`:'';
 }
 function questions(attempt){
  if(!attempt.questions?.length)return '';
  return `<h4>Questions</h4><ul class="receipt-questions">${attempt.questions.map(item=>`<li>${esc(item.text)} <b>${esc(item.answer)}</b> <span class="hint">· ${esc(item.from)}</span></li>`).join('')}</ul>`;
 }
 function seenHtml(raw){
  const seen=normalizeSeen(raw);if(!seen)return '';
  const url=seen.url?`<a class="seen-url" href="${esc(seen.url)}" target="_blank" rel="noopener noreferrer">${esc(seen.url)}</a>`:'';
  const heading=`<p class="${seen.heading?'seen-heading':'hint seen-heading'}">${seen.heading?'Heading: '+esc(seen.heading):'No page heading shown'}</p>`;
  const buttons=seen.buttons.length?`<p class="hint seen-heading">Buttons and links on the page:</p><ul class="seen-buttons" aria-label="Buttons and links on the page">${seen.buttons.map(b=>`<li${b.enabled===false?' data-disabled="true"':''}>${esc(b.enabled===false?`${b.label} (disabled)`:b.label)}</li>`).join('')}</ul>`:'';
  return `<details class="receipt-seen" open><summary>Page Career saw</summary><div class="receipt-seen-body">${url}${heading}${buttons}</div></details>`;
 }
 function handBacks(attempt){
  if(!attempt.handBacks?.length)return '';
  return `<h4>Handed to you</h4><ul class="receipt-handbacks">${attempt.handBacks.map(item=>`<li>${esc(REASONS[item.reason]||item.reason)}: ${esc(item.text)} <span class="hint">${esc(when(item.at))}${item.endedAt?' to '+esc(when(item.endedAt)):''}</span>${seenHtml(item.seen)}</li>`).join('')}</ul>`;
 }
 function pictures(runId,attempt){
  if(!attempt.pictures?.length)return '';
  return `<h4>Pictures</h4><div class="receipt-pictures">${attempt.pictures.map((item,index)=>`<figure><img loading="lazy" style="max-width:100%" src="${API}/apply-runs/${encodeURIComponent(runId)}/picture/${attempt.n}/${index+1}" alt="${esc(item.page||'Employer form')} as Career left it"><figcaption>${esc(item.page||'Employer form')} · version ${esc(String(item.sha256||'').slice(0,10))}</figcaption></figure>`).join('')}</div>`;
 }
 /**
  * @description The receipt, every attempt in order (HTML string helper). @param {object} receipt GET /apply-runs/:id/receipt. @returns {string} Markup.
  */
 function render(receipt){
  const attempts=Array.isArray(receipt?.attempts)?receipt.attempts:[];
  if(!attempts.length)return '<p class="hint">Nothing is recorded for this application yet.</p>';
  return `<section class="apply-receipt" id="applyReceipt" aria-labelledby="applyReceiptTitle"><h3 id="applyReceiptTitle">What Career did on the employer’s form</h3>${attempts.map(attempt=>`<details class="receipt-attempt"${attempt===attempts.at(-1)?' open':''}><summary>${attempts.length>1?'Attempt '+esc(attempt.n)+' · ':''}${esc(ENDED[attempt.outcome]||attempt.outcome)}${attempt.endedAt?' · '+esc(when(attempt.endedAt)):''}</summary>${attempt.reason?`<p>${esc(attempt.reason)}</p>`:''}${remembered(attempt)}<h4>Files uploaded</h4>${uploads(attempt)}${changes(attempt)}${questions(attempt)}${handBacks(attempt)}${pictures(receipt.runId,attempt)}</details>`).join('')}</section>`;
 }
 /**
  * @description Build the full receipt as pure zero-innerHTML DOM nodes. @param {object} receipt @returns {Node}
  */
 function renderNode(receipt){
  ensureReceiptStyles();
  const attempts=Array.isArray(receipt?.attempts)?receipt.attempts:[];
  if(!attempts.length)return el('p',{className:'hint'},'Nothing is recorded for this application yet.');
  const section=el('section',{className:'apply-receipt',id:'applyReceipt','aria-labelledby':'applyReceiptTitle'},
   el('h3',{id:'applyReceiptTitle'},'What Career did on the employer’s form'));
  for(const attempt of attempts){
   const summaryText=`${attempts.length>1?'Attempt '+attempt.n+' · ':''}${ENDED[attempt.outcome]||attempt.outcome}${attempt.endedAt?' · '+when(attempt.endedAt):''}`;
   const details=el('details',{className:'receipt-attempt',open:attempt===attempts.at(-1)?true:false},el('summary',null,summaryText));
   if(attempt.reason)details.append(el('p',null,String(attempt.reason)));
   const replayCount=(attempt.changes||[]).filter(item=>/^replay:/.test(String(item.from||''))).length;
   if(replayCount)details.append(el('p',{className:'hint receipt-remembered'},`${replayCount} ${replayCount===1?'value':'values'} came from what Career remembered from an earlier start.`));
   details.append(el('h4',null,'Files uploaded'));
   if(!attempt.uploads?.length){
    details.append(el('p',{className:'hint'},'No file was uploaded in this attempt.'));
   }else{
    const ul=el('ul',{className:'receipt-uploads'});
    for(const item of attempt.uploads){
     const li=el('li',null,el('b',null,String(item.name||'')),` · ${DOCUMENTS[item.document]||item.document||''} · ${item.page||item.field||''}${item.sha256?' · version '+String(item.sha256).slice(0,10):''}`);
     ul.append(li);
    }
    details.append(ul);
   }
   if(!attempt.changes?.length){
    details.append(el('p',{className:'hint'},'Career changed no field in this attempt.'));
   }else{
    const pages=[...new Set(attempt.changes.map(item=>item.page||'The form'))];
    for(const page of pages){
     details.append(el('h4',null,String(page)));
     const ul=el('ul',{className:'receipt-changes'});
     for(const item of attempt.changes.filter(c=>(c.page||'The form')===page)){
      const li=el('li',null,el('b',null,String(item.label||'')));
      if(item.group)li.append(' ',el('span',{className:'hint'},`(${item.group})`));
      li.append(': ',item.before?`“${item.before}” → `:'',`“${item.after??''}” `,el('span',{className:'hint'},`· ${source(item.from)}`));
      ul.append(li);
     }
     details.append(ul);
    }
   }
   if(attempt.questions?.length){
    details.append(el('h4',null,'Questions'));
    const ul=el('ul',{className:'receipt-questions'});
    for(const item of attempt.questions){
     ul.append(el('li',null,`${item.text??''} `,el('b',null,String(item.answer??'')),' ',el('span',{className:'hint'},`· ${item.from??''}`)));
    }
    details.append(ul);
   }
   if(attempt.handBacks?.length){
    details.append(el('h4',null,'Handed to you'));
    const ul=el('ul',{className:'receipt-handbacks'});
    for(const item of attempt.handBacks){
     const timeText=`${when(item.at)}${item.endedAt?' to '+when(item.endedAt):''}`;
     const li=el('li',null,`${REASONS[item.reason]||item.reason||''}: ${item.text??''} `,el('span',{className:'hint'},timeText));
     const seenEl=seenNode(item.seen,{open:true});
     if(seenEl)li.append(seenEl);
     ul.append(li);
    }
    details.append(ul);
   }
   if(attempt.pictures?.length){
    details.append(el('h4',null,'Pictures'));
    const grid=el('div',{className:'receipt-pictures'});
    attempt.pictures.forEach((item,index)=>{
     const fig=el('figure',null,
      el('img',{loading:'lazy',style:'max-width:100%',src:`${API}/apply-runs/${encodeURIComponent(receipt.runId)}/picture/${attempt.n}/${index+1}`,alt:`${item.page||'Employer form'} as Career left it`}),
      el('figcaption',null,`${item.page||'Employer form'} · version ${String(item.sha256||'').slice(0,10)}`));
     grid.append(fig);
    });
    details.append(grid);
   }
   section.append(details);
  }
  return section;
 }
 /**
  * @description Read one run's receipt and draw it into `host` with zero innerHTML; a run with nothing recorded yet draws nothing.
  * @param {string} runId The run. @param {Element} host Where it goes. @returns {Promise<void>}
  */
 async function mount(runId,host){
  if(!host)return;
  try{
   const response=await fetch(API+'/apply-runs/'+encodeURIComponent(runId)+'/receipt',{cache:'no-store'});
   if(response.status===404){host.replaceChildren();return;}
   if(!response.ok)throw Error('HTTP '+response.status);
   host.replaceChildren(renderNode(await response.json()));
  }catch(error){
   console.error('career: the application receipt could not be read',error);
   host.replaceChildren(el('p',{className:'hint',role:'status'},'The record of what Career did could not be read just now.'));
  }
 }
 window.CareerApplyReceipt={render,renderNode,seenNode,normalizeSeen,safeHttpUrl,mount,source};
})();
