/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | 1.77.6 (the owner, 2026-11-27: "for any aplication that doesnt submit correctly have a new tab that listas the failed aplications and what went wrong"): Didn't go through, the tab of My jobs after Getting ready. It reads GET /didnt-go-through (the person's own list, newest first, one row per job) and draws each job: its title (a link to the job's own page), company, the employer's site, when it ended, What went wrong in Career's own words and What to do next with the button the pages already have for it. Go on is the job page's Go on (POST /apply-runs/:id/go-on), refused while Career's records say another job is being filled in on the person's computer (the list's onComputer, the fill-in queue's job among them), and then opens the job's page to follow it; Approve again is the fill-in queue's own approval sheet for that one job (CareerApplyBatch.confirm); Open the job opens its page. The stage row's count is this list's count.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Career 1.79.0, Answers to review: when questions only the person can answer hold up their jobs (tools/career-answers-review.js read), the list opens with Answers to review and its count, saying how many questions hold up how many jobs; a job that waits on one leads with Answer the question (a 44px link to that page) and says what to do in those words, its other buttons beside it. With none, the tab is as it was.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.0, Apply for me: a saved job Apply for me left out reads Not applied with its reason under What went wrong and its next step, with Open the job; a record of Apply for me that cannot be read is named like the others, and so is the record of the check of a job's documents against the person's record.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | Career 1.81.5: add persistent Pin to top ([data-dg-pin]) on Didn't go through rows, sorting pinned jobs first until unpinned, and add 1-click RTF, Autofill RTF, Word (.docx), and PDF download links right on failed job rows that have prepared documents.
 * 6 | maintainer@emeraldcoastsystemsgroup.com | Career 1.82.1: replace the global mixed `Answers to review` banner workflow on Failed with per-job `Answer N questions` buttons (`button[data-dg-review]`) that open strictly that single job's unique unanswered questions and `Save & submit again` in place via `CareerAnswersReview.openForJobs`.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | Career 1.82.0: add 1-click `Mark as submitted` (`data-dg-applied`) on Failed rows so manually submitted jobs create an Application record, archive their packet, and leave Failed immediately; restructure Failed cards with a clean top header + single-row toolbar (compact `📌` icon button inline with actions), full-width body with inline badge callouts, and `Autofill DOCX` downloads.
 * 8 | maintainer@emeraldcoastsystemsgroup.com | Career 1.82.5: filter Failed (`GET /didnt-go-through`) refreshes against `CareerPendingWrites.pendingOverlay()` (`deletedIds` / `appliedIds`) so queued personal-row deletions/submissions never reappear across refreshes or reloads, and release button `busyJobs` / `disabled` immediately upon `careerWaiting`.
 * 7 | maintainer@emeraldcoastsystemsgroup.com | Career 1.82.4: add instant hover/focus CAPTCHA warning tooltip (`CAPTCHA_RESTART_TIP`, `data-captcha-blocked="true"`, `data-captcha-tip`, amber warning badge/dot) on `Go on` / `Approve again` restart buttons when an attempt is blocked by CAPTCHA, and strip interior periods from `download` filename stems.
 */
(()=>{'use strict';
 const API='/api/career-hunter',BOARD=API+'/board-native',FRESH_MS=3000,REVIEW=API+'/answers-to-review-ui';
 const BUTTON={'go-on':'Go on','approve-again':'Approve again'};
 const CAPTCHA_RESTART_TIP='Blocked by CAPTCHA — stay available at your browser to solve the CAPTCHA within the 5-minute window so Career can pick back up and continue automatically.';
 const CAPTCHA_RE=/\bcaptcha\b|verify you are human|check that you are a person|solve the (?:site['’]s )?(?:captcha )?check|site['’]s check/i;
 const isCaptchaItem=item=>item?.captchaBlocked===true||CAPTCHA_RE.test(String(item?.what||''));
 const ICON={
  answer:'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M9.5 9a2.5 2.5 0 0 1 5 0c0 1.5-2.5 2-2.5 3.5"/><circle cx="12" cy="15.5" r=".7" fill="currentColor"/></svg>',
  'approve-again':'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><polyline points="21 3 21 9 15 9"/></svg>',
  'go-on':'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"/></svg>',
  job:'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/></svg>',
  req:'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>',
  submitted:'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>',
  archive:'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>',
 };
 const safeHttpUrl=raw=>{if(typeof raw!=='string'||!/\S/.test(raw))return '';try{const u=new URL(raw.trim());return u.protocol==='http:'||u.protocol==='https:'?u.href:'';}catch{return '';}};
 const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 let reading=null,last=null;
 /**
  * @description Read the person's list: one read at a time, and a read from the last few seconds is shared.
  * @param {{fresh?:boolean}} [options] fresh: read again now. @returns {Promise<{count:number,items:object[],unread:string[]}>}
  */
 function read({fresh=false}={}){
  if(!fresh&&last&&Date.now()-last.at<FRESH_MS)return Promise.resolve(last.data);
  if(reading)return reading;
  reading=fetch(API+'/didnt-go-through',{cache:'no-store'}).then(async response=>{
   const data=await response.json().catch(()=>({}));
   if(!response.ok)throw Error(data.error||'Career could not read this list (HTTP '+response.status+').');
   last={at:Date.now(),data};return data;
  }).finally(()=>{reading=null;});
  return reading;
 }
 /** @description How many jobs did not go through, for the stage row; null when it could not be read. @returns {Promise<number|null>} */
 async function count(){try{const data=await read();return Number.isSafeInteger(data?.count)?data.count:null;}catch{return null;}}
 /** @description The job's own page in Career. @param {number} id @returns {string} */
 const jobHref=id=>BOARD+'?view=queue&application='+encodeURIComponent(id);
 /** @description When an attempt ended, as a person reads it: "Nov 27, 3:42 PM". @param {string} iso @returns {string} */
 function when(iso){const at=new Date(iso);return Number.isNaN(at.getTime())?'':at.toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});}
 function ensurePinStyles(){
  if(document.getElementById('dgPinStyle'))return;
  const s=document.createElement('style');s.id='dgPinStyle';
  s.textContent='.job-row.dg-row{display:flex;flex-direction:column;align-items:stretch;gap:10px;padding:14px 18px;margin:0 0 10px;border:1px solid var(--ds-edge,var(--line));border-radius:14px;background:var(--ds-surface,var(--panel))}'
   +'.job-row.dg-row[data-pinned="true"]{border-color:color-mix(in srgb,var(--ds-accent,var(--accent)) 45%,var(--ds-edge,var(--line)))}'
   +'.job-row.dg-row[data-submitted="true"],.job-row.dg-row[data-archived="true"]{opacity:.45;background:color-mix(in srgb,var(--ds-surface-2,var(--panel2)) 55%,var(--ds-surface,var(--panel)));border-color:var(--ds-hairline,var(--line))}'
   +'.job-row.dg-row:is([data-submitted="true"],[data-archived="true"]) :is(.dg-title,.job-company,.dg-what,.dg-next){color:var(--ds-ink-2,var(--muted))}'
   +'.dg-top{display:flex;align-items:flex-start;justify-content:space-between;gap:16px}'
   +'.dg-title-block{flex:1 1 auto;min-width:0}'
   +'.dg-row .dg-title{display:inline-block;min-height:0;font-size:16px;font-weight:700;line-height:22px}'
   +'.dg-sub{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 10px;margin:3px 0 0}'
   +'.dg-sub .job-company{margin:0;font-size:14px;font-weight:600;line-height:20px;color:var(--ds-ink,var(--text))}'
   +'.dg-sub .meta{gap:4px 10px;font-size:12px;line-height:18px}'
   +'.dg-row .row-actions{display:flex;flex:0 0 auto;flex-wrap:nowrap;align-items:center;justify-content:flex-end;gap:8px;max-width:none}'
   +'.dg-row .row-actions .btn.dg-icon-btn{position:relative;display:inline-flex;align-items:center;justify-content:center;flex:0 0 44px;width:44px;min-width:44px;height:44px;min-height:44px;padding:0;border-radius:10px;white-space:nowrap}'
   +'.dg-row .row-actions .btn.dg-answer-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:44px;min-height:44px;padding:0 12px;border-radius:10px;font-weight:700;white-space:nowrap}'
   +'.dg-sr{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0}'
   +'.dg-row .pin-toggle,.dg-row .dg-archive-toggle{display:inline-flex;align-items:center;justify-content:center;flex:0 0 44px;width:44px;min-width:44px;height:44px;min-height:44px;padding:0;border-radius:10px;border:1px solid var(--ds-line-control,var(--line));background:var(--ds-surface-2,var(--panel));color:var(--ds-ink-2,var(--muted));font-size:16px;line-height:1;cursor:pointer}'
   +'.dg-row .pin-toggle:hover{border-color:var(--accent)}'
   +'.dg-row .dg-archive-toggle:hover{border-color:var(--ds-bad,var(--status-error));color:var(--ds-bad,var(--status-error))}'
   +'.dg-row .pin-toggle[aria-pressed="true"]{background:color-mix(in srgb,var(--ds-accent,var(--accent)) 16%,var(--ds-surface,var(--panel)));border-color:var(--ds-accent,var(--accent));color:var(--ds-accent,var(--accent))}'
   +'.dg-body{display:flex;flex-direction:column;gap:6px;min-width:0}'
   +'.dg-row .dg-what,.dg-row .dg-next{margin:0;font-size:14px;line-height:20px;max-width:none;overflow-wrap:break-word;color:var(--ds-ink,var(--text))}'
   +'.dg-row .dg-next{color:var(--ds-ink-2,var(--muted))}'
   +'.dg-row .dg-what b,.dg-row .dg-next b{display:inline-block;margin:0 6px 0 0;padding:1px 8px;border-radius:6px;font-size:12px;font-weight:700;line-height:18px;vertical-align:baseline}'
   +'.dg-row .dg-what b{background:color-mix(in srgb,var(--ds-bad,var(--status-error)) 14%,var(--ds-surface,var(--panel)));color:var(--ds-bad,var(--status-error))}'
   +'.dg-row .dg-next b{background:var(--ds-surface-2,var(--panel2));color:var(--ds-ink,var(--text))}'
   +'.dg-row .dg-what b.dg-captcha-badge{background:color-mix(in srgb,var(--ds-warn-ink,var(--status-warning,#d97706)) 16%,var(--ds-surface,var(--panel)));color:var(--ds-warn-ink,var(--status-warning,#d97706));border:1px solid color-mix(in srgb,var(--ds-warn-ink,var(--status-warning,#d97706)) 45%,transparent)}'
   +'.dg-row .row-actions .btn[data-captcha-blocked="true"]{border-color:var(--ds-warn-ink,var(--status-warning,#d97706));box-shadow:0 0 0 1px color-mix(in srgb,var(--ds-warn-ink,var(--status-warning,#d97706)) 35%,transparent)}'
   +'.dg-row .row-actions .btn[data-captcha-blocked="true"]::before{content:"";position:absolute;top:-3px;right:-3px;width:9px;height:9px;border-radius:999px;background:var(--ds-warn-ink,var(--status-warning,#d97706));border:1.5px solid var(--ds-surface,var(--panel,#0f172a))}'
   +'[data-captcha-tip]{position:relative}'
   +'[data-captcha-tip]:hover::after,[data-captcha-tip]:focus-visible::after{content:attr(data-captcha-tip);position:absolute;right:0;bottom:calc(100% + 8px);z-index:40;width:max-content;max-width:min(320px,80vw);padding:8px 11px;border-radius:10px;border:1px solid var(--ds-warn-ink,var(--status-warning,#d97706));background:var(--ds-surface,var(--panel,#0f172a));color:var(--ds-ink,var(--text,#f8fafc));font-size:12.5px;font-weight:600;line-height:17px;white-space:normal;text-align:left;box-shadow:0 10px 24px rgba(0,0,0,.32);pointer-events:none}'
   +'.dg-files{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;margin:2px 0 0;padding:8px 0 0;border-top:1px solid color-mix(in srgb,var(--ds-edge,var(--line)) 60%,transparent);font-size:12px;line-height:18px;color:var(--ds-ink-2,var(--muted))}'
   +'.dg-files a{display:inline-flex;align-items:center;min-height:28px;padding:2px 10px;border-radius:6px;border:1px solid var(--ds-line-control,var(--line));background:var(--ds-surface-2,var(--panel));color:var(--ds-ink,var(--text));text-decoration:none;font-size:12px;font-weight:600}'
   +'.dg-files a:hover{border-color:var(--accent)}'
   +'@media(max-width:960px){.dg-top{flex-direction:column;align-items:stretch;gap:10px}.dg-row .row-actions{flex-wrap:wrap;justify-content:flex-start}}'
   +'@media(pointer:coarse),(max-width:640px){.dg-row .dg-title{display:inline-flex;align-items:center;min-height:44px}.dg-files a{min-height:44px;padding:6px 12px}}';
  (document.head||document.documentElement).append(s);
 }
 function pinButtonMarkup(item){
  const id=Number(item.postingId),pinned=item.pinned===true,inactive=item.sessionSubmitted===true||item.sessionArchived===true,title=String(item.title||'Application').trim()||'Application';
  return `<button type="button" class="pin-toggle" data-dg-pin="${id}" aria-pressed="${pinned}"${inactive?' disabled':''} aria-label="${esc((pinned?'Unpin ':'Pin to top: ')+title)}" title="${pinned?'Pinned to top — click to unpin':'Pin to top of lists'}">📌</button>`;
 }
 function archiveButtonMarkup(item,name){
  const id=Number(item.postingId),arch=item.sessionArchived===true,sub=item.sessionSubmitted===true;
  return `<button type="button" class="dg-archive-toggle" data-dg-archive="${id}"${arch||sub?' disabled aria-disabled="true"':''} title="${arch?'Archived — résumé files removed':'Remove & archive — delete résumé files and move to History'}" aria-label="${esc((arch?'Archived: ':'Remove and archive: ')+name)}">${ICON.archive}</button>`;
 }
 /**
  * @description One job's row: title (to its page), company, site, when it ended, what went wrong, what to do next and its buttons.
  * The one filled button is the next thing to do: Go on, Approve again, or Open the job when that is the way.
  * A job that waits on a question only the person can answer leads with Answer the question instead.
  * @param {object} item An item of GET /didnt-go-through. @param {string[]} [asked] The questions this job waits on. @returns {string} Markup.
  */
 function fileStripMarkup(item){
  if(item.sessionArchived)return '';
  const id=Number(item.postingId),hasRes=Boolean(item.job?.has_resume),hasCov=Boolean(item.job?.has_cover);
  const regenChip=`<a href="${jobHref(id)}&amp;step=tailor" data-dg-tailor="${id}" data-career-tool="career-submissions" title="Open step 1 · Tailor to regenerate résumé &amp; cover letter">↻ Tailor / Regenerate</a>`;
  if(!hasRes&&!hasCov)return `<p class="dg-files" data-dg-files="${id}">${regenChip}</p>`;
  const safe=v=>String(v??'').replace(/\./g,'').replace(/[\u0000-\u001f\\/:*?"<>|]+/g,' ').replace(/\s+/g,' ').trim().slice(0,70);
  const base=[safe(item.company)||'Employer',safe(item.req)||('Job '+id),safe(item.title)||'Job'].join(' - ');
  const dl=(kind,fmt,label,doc)=>`<a href="${API}/resume?id=${id}&amp;kind=${kind}&amp;format=${fmt}" download="${esc(base+' - '+safe(doc)+'.'+fmt)}" data-dg-dl="${kind}:${fmt}">${label}</a>`;
  const resLinks=hasRes?`<b>Résumé:</b> ${dl('parse','docx','Autofill DOCX','Resume (for upload)')} ${dl('resume','docx','Word (.docx)','Resume')} ${dl('resume','rtf','RTF','Resume')} ${dl('resume','pdf','PDF','Resume')}`:'';
  const covLinks=hasCov?`${hasRes?' · ':''}<b>Cover:</b> ${dl('cover','rtf','RTF','Cover Letter')} ${dl('cover','docx','Word','Cover Letter')} ${dl('cover','pdf','PDF','Cover Letter')}`:'';
  return `<p class="dg-files" data-dg-files="${id}">${resLinks}${covLinks} · ${regenChip}</p>`;
 }
 function row(item,asked=[]){
  const id=Number(item.postingId),place=[item.site,item.host].filter(Boolean).join(' · '),at=when(item.endedAt),name=`${item.title||'this job'} at ${item.company||'this employer'}`,ask=asked.length>0,sub=item.sessionSubmitted===true,arch=item.sessionArchived===true,done=sub||arch;
  const reqUrl=window.CareerJobActions?.employerUrl?window.CareerJobActions.employerUrl(item.url):safeHttpUrl(item.url);
  const askLabel=asked.length===1?'Answer 1 question':`Answer ${asked.length} questions`;
  const answer=!done&&ask?`<button type="button" class="btn primary dg-answer-btn" data-dg-review="${id}" title="${esc(askLabel+' for this job & submit again')}" aria-label="${esc(askLabel)}">${ICON.answer}<span>${esc(askLabel)}</span></button>`:'';
  const cap=!done&&isCaptchaItem(item);
  const actTitle=cap?CAPTCHA_RESTART_TIP:(item.action==='go-on'?'Go on — resume on your Chrome':'Approve again — queue on your Chrome');
  const actAria=cap?`${BUTTON[item.action]} — ${CAPTCHA_RESTART_TIP}`:BUTTON[item.action];
  const capAttrs=cap?` data-captcha-blocked="true" data-captcha-tip="${esc(CAPTCHA_RESTART_TIP)}"`:'';
  const main=BUTTON[item.action]?`<button type="button" class="btn${ask||done?'':' primary'} dg-icon-btn" data-dg-act="${esc(item.action)}" data-dg-job="${id}"${done?' disabled aria-disabled="true"':''}${capAttrs} title="${esc(actTitle)}" aria-label="${esc(actAria)}">${ICON[item.action]}<span class="dg-sr">${BUTTON[item.action]}</span></button>`:'';
  const openJob=arch?`<button type="button" class="btn dg-icon-btn" data-dg-open-job="${id}" disabled aria-disabled="true" title="Archived — packet removed">${ICON.job}<span class="dg-sr">Open the job</span></button>`
   :`<a class="btn${!done&&item.action==='open'&&!ask?' primary':''} dg-icon-btn" href="${jobHref(id)}" data-dg-open-job="${id}" data-career-tool="career-submissions" title="Open job in Career" aria-label="Open the job: ${esc(name)}">${ICON.job}<span class="dg-sr">Open the job</span></a>`;
  const openReq=reqUrl?`<a class="btn dg-icon-btn" href="${esc(reqUrl)}" target="_blank" rel="noopener" data-dg-open-req="${id}" title="Open employer requisition in new tab" aria-label="Open requisition: ${esc(name)}">${ICON.req}<span class="dg-sr">Open req</span></a>`:'';
  const markSub=sub?`<button type="button" class="btn dg-icon-btn" data-dg-applied="${id}" disabled aria-disabled="true" title="Submitted — archived to Applications" aria-label="Submitted: ${esc(name)}">${ICON.submitted}<span class="dg-sr">Submitted</span></button>`
   :`<button type="button" class="btn dg-icon-btn" data-dg-applied="${id}"${arch?' disabled aria-disabled="true"':''} title="Mark as submitted" aria-label="Mark as submitted: ${esc(name)}">${ICON.submitted}<span class="dg-sr">Mark as submitted</span></button>`;
  const next=arch?'Archived and removed — résumé files deleted; record kept in History.':sub?'Marked as submitted and archived to Applications.':(ask?`Press ${askLabel} to answer “${asked[0]}”${asked.length>1?` and ${asked.length-1} more`:''} for this job and submit again.`:item.next);
  const capBadge=cap?'<b class="dg-captcha-badge">⚠ Blocked by CAPTCHA</b> ':'';
  return `<article class="job-row dg-row" data-job-id="dg-${id}" data-dg-row="${id}" data-dg-from="${esc(item.from)}"${cap?' data-captcha-blocked="true"':''}${item.pinned===true?' data-pinned="true"':''}${sub?' data-submitted="true"':''}${arch?' data-archived="true"':''}>`
   +`<div class="dg-top"><div class="dg-title-block"><a class="job-title dg-title" href="${jobHref(id)}" data-career-tool="career-submissions">${esc(item.title||'Application')}</a>`
   +`<div class="dg-sub"><p class="job-company muted">${esc(item.company)}</p><div class="meta">${place?`<span class="dg-site">${esc(place)}</span>`:''}${at?`<span>Ended <time datetime="${esc(item.endedAt)}">${esc(at)}</time></span>`:''}</div></div></div>`
   +`<div class="row-actions">${pinButtonMarkup(item)}${answer}${main}${openJob}${openReq}${markSub}${archiveButtonMarkup(item,name)}</div></div>`
   +`<div class="dg-body"><p class="dg-what"><b>What went wrong</b> ${capBadge}${esc(item.what)}</p>${next?`<p class="dg-next"><b>What to do next</b> ${esc(next)}</p>`:''}${fileStripMarkup(item)}</div></article>`;
 }
 /**
  * @description The entry to Answers to review, with its count, when questions only the person can answer hold up jobs.
  * @param {object|null} review GET /answers-to-review, or null. @returns {string} Markup, or ''.
  */
 function reviewEntry(){return '';}
 /** @description The questions only the person can answer, by the job waiting on each; none when that page is not loaded. @returns {Promise<object|null>} */
 async function questions(fresh){try{return window.CareerAnswersReview?await CareerAnswersReview.read({fresh}):null;}catch{return null;}}
 /** @description The questions one job waits on. @param {object|null} review @param {number} id @returns {string[]} */
 const askedOf=(review,id)=>[...(review?.written||[]),...(review?.plain||[])].filter(question=>(question.jobs||[]).some(job=>Number(job.postingId)===id)).map(question=>question.text);
 const EMPTY='<div class="ck-empty dg-empty"><h2>Nothing to fix</h2><p>When Career tries to apply to a job and it is not submitted, the job is listed here with what went wrong and what to do next.</p>'
  +`<a class="ck-primary" href="${BOARD}?view=queue" data-career-tool="career-submissions">Open Prepared</a></div>`;
 const SOURCES={runs:'your applications filled in on your Chrome',queue:'your fill-in queue',documents:'Generate again','apply-for-me':'Apply for me','documents-check':'the check of your documents'};
 /**
  * @description Draw the person's list into `host` and answer its buttons. @param {Element} host The list.
  * @param {{status:Element,say:Function,onCount?:Function}} options The page's request line, its status line, and who
  * hears the count after each read. @returns {{refresh:Function}}
  */
 function mount(host,options){
  const status=options.status,say=options.say||(()=>{});let items=[],pressing=false,review=null,lastData={unread:[]};
  const submittedInSession=new Map(),archivedInSession=new Map();
  const activeCount=()=>items.filter(one=>!one.sessionSubmitted&&!one.sessionArchived).length;
  const line=text=>{if(status)status.textContent=text;};
  function failed(error){
   if(!status)return;status.replaceChildren(document.createTextNode(error.message+' '));
   const again=document.createElement('button');again.type='button';again.className='btn';again.textContent='Try again';again.onclick=()=>void refresh(true);status.append(again);
  }
  function draw(data=lastData){
   lastData=data||lastData;
   ensurePinStyles();
   const unread=(lastData.unread||[]).map(name=>SOURCES[name]).filter(Boolean);
   const note=unread.length?`<p class="dg-unread" role="note">Career could not read ${esc(unread.join(' or '))} just now, so a job may be missing from this list. Try again in a moment.</p>`:'';
   host.innerHTML=note+reviewEntry(review)+(items.length?items.map(item=>row(item,askedOf(review,Number(item.postingId)))).join(''):EMPTY);
   const rem=activeCount();
   line(items.length?`${rem} shown · newest first`:'');
  }
  /** @description Read the list again and draw it, retaining any cards marked submitted during this session as grayed-out rows. @param {boolean} [fresh] @returns {Promise<void>} */
  async function refresh(fresh=false){
   if(!items.length)line('Reading what did not go through…');host.setAttribute('aria-busy','true');
   try{
    const [data,asked]=await Promise.all([read({fresh}),questions(fresh)]);
    review=asked;
    const ov=window.CareerPendingWrites?.pendingOverlay?.(),rawItems=Array.isArray(data.items)?data.items:[];
    const freshItems=rawItems.filter(one=>{const pid=Number(one.postingId);if(archivedInSession.has(pid)||submittedInSession.has(pid))return true;return !(ov?.deletedIds?.has(pid)||ov?.appliedIds?.has(pid));})
     .map(one=>{const p=ov?.patches?.get(Number(one.postingId));return p&&typeof p.pinned==='boolean'?{...one,pinned:p.pinned}:one;});
    const seen=new Set(freshItems.map(one=>Number(one.postingId)));
    const merged=freshItems.map(one=>archivedInSession.has(Number(one.postingId))?{...one,sessionArchived:true}:submittedInSession.has(Number(one.postingId))?{...one,sessionSubmitted:true}:one);
    for(const [sid,kept] of submittedInSession)if(!seen.has(sid))merged.splice(Math.min(kept.index,merged.length),0,{...kept.item,sessionSubmitted:true});
    for(const [aid,kept] of archivedInSession)if(!seen.has(aid))merged.splice(Math.min(kept.index,merged.length),0,{...kept.item,sessionArchived:true});
    items=merged;draw(data);options.onCount?.(activeCount());
   }
   catch(error){failed(error);}
   finally{host.setAttribute('aria-busy','false');}
  }
  /** One application on the computer at a time: Go on waits while another job is being filled in there, as the fill-in queue waits for a run started here. */
  async function goOn(item){
   const data=await read({fresh:true}),other=(data.onComputer||[]).find(one=>Number(one.postingId)!==Number(item.postingId));
   if(other){say(`Career is filling in ${other.company||'another job'} on your computer now. Press Go on again when it has ended.`);return;}
   say(`Going on with ${item.company||'this job'}…`);
   await CareerApplyAssist.goOn(item.runId);
   CareerJobActions.announce(`Going on: ${item.title||'this job'} at ${item.company||'this employer'}.`);CareerJobActions.openApplication(item.postingId,false);
  }
  /** Approve again: the fill-in queue's own approval sheet for this one job; it reads the job's packet as it is now. */
  async function approveAgain(item){
   const job={id:item.postingId,company:item.company,title:item.title,...item.job};
   const queue=await CareerApplyBatch.confirm([job],{say});
   if(queue)await refresh(true);
  }
  const busyJobs=new Set();let countRefreshTimer=null;
  function scheduleCountRefresh(){
   clearTimeout(countRefreshTimer);
   countRefreshTimer=setTimeout(()=>{window.CareerNavigation?.refreshCounts?.();window.CareerFrame?.refresh?.();},250);
  }
  host.addEventListener('click',event=>{
   const reviewBtn=event.target.closest?.('button[data-dg-review]');
   if(reviewBtn){
    const id=Number(reviewBtn.dataset.dgReview),item=items.find(one=>Number(one.postingId)===id);
    if(item&&window.CareerAnswersReview?.openForJobs){
     void window.CareerAnswersReview.openForJobs([item],{say,onSubmitted:async()=>{last=null;await refresh(true);scheduleCountRefresh();}});
    }else if(item)window.location.href=`${REVIEW}?postingId=${encodeURIComponent(id)}`;
    return;
   }
   const pinBtn=event.target.closest?.('button[data-dg-pin]');
   if(pinBtn){
    const id=Number(pinBtn.dataset.dgPin),item=items.find(one=>Number(one.postingId)===id);
    if(!item||pinBtn.disabled||!window.CareerJobActions?.pin)return;
    const next=!(item.pinned===true),prev=item.pinned===true;pinBtn.disabled=true;
    items=items.map(one=>Number(one.postingId)===id?{...one,pinned:next}:one);draw();
    CareerJobActions.pin(id,next,{fast:true,onError:error=>{items=items.map(one=>Number(one.postingId)===id?{...one,pinned:prev}:one);draw();say('Could not update pin: '+error.message);}})
     .then(res=>{say(next?`Pinned ${item.title||'this job'} to top.`:`Unpinned ${item.title||'this job'}.`);if(!res?.queued)return refresh(true);})
     .catch(error=>{items=items.map(one=>Number(one.postingId)===id?{...one,pinned:prev}:one);draw();say('Could not update pin: '+error.message);})
     .finally(()=>{if(pinBtn.isConnected)pinBtn.disabled=false;});
    return;
   }
   const archBtn=event.target.closest?.('button[data-dg-archive]');
   if(archBtn){
    const idx=items.findIndex(one=>Number(one.postingId)===Number(archBtn.dataset.dgArchive)),item=items[idx];
    const id=Number(item?.postingId);
    if(!item||item.sessionArchived||item.sessionSubmitted||archBtn.disabled||busyJobs.has(id))return;
    busyJobs.add(id);
    archivedInSession.set(id,{index:idx,item:{...item,sessionArchived:true}});
    items=items.map((one,i)=>i===idx?{...one,sessionArchived:true}:one);
    draw();options.onCount?.(activeCount());
    const rollbackArch=error=>{busyJobs.delete(id);archivedInSession.delete(id);items=items.map(one=>Number(one.postingId)===id?{...one,sessionArchived:false}:one);draw();options.onCount?.(activeCount());say('Could not archive job: '+error.message);};
    const doArch=window.CareerJobActions?.archive?(()=>window.CareerJobActions.archive([id],'failed',{fast:true,onError:rollbackArch})):(()=>fetch(`${API}/history/archive`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({postingIds:[id],outcome:'failed'})}).then(r=>{if(!r.ok)throw Error('HTTP '+r.status);}));
    doArch().then(()=>{last=null;say(`Archived ${item.title||'Application'} at ${item.company||'employer'} · résumé files deleted and record kept in History.`);scheduleCountRefresh();})
     .catch(rollbackArch)
     .finally(()=>{busyJobs.delete(id);});
    return;
   }
   const appliedBtn=event.target.closest?.('button[data-dg-applied]');
   if(appliedBtn){
    const idx=items.findIndex(one=>Number(one.postingId)===Number(appliedBtn.dataset.dgApplied)),item=items[idx];
    const id=Number(item?.postingId);
    if(!item||item.sessionSubmitted||appliedBtn.disabled||busyJobs.has(id))return;
    busyJobs.add(id);
    submittedInSession.set(id,{index:idx,item:{...item,sessionSubmitted:true}});
    items=items.map((one,i)=>i===idx?{...one,sessionSubmitted:true}:one);
    draw();options.onCount?.(activeCount());
    const rollbackApplied=error=>{busyJobs.delete(id);submittedInSession.delete(id);items=items.map(one=>Number(one.postingId)===id?{...one,sessionSubmitted:false}:one);draw();options.onCount?.(activeCount());say('Could not mark as submitted: '+error.message);};
    const mark=window.CareerJobActions?.markApplied?((pid)=>window.CareerJobActions.markApplied(pid,{fast:true,onError:rollbackApplied})):((pid)=>fetch(`${API}/jobs/${pid}/status`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({status:'applied'})}).then(r=>{if(!r.ok)throw Error('HTTP '+r.status);}));
    mark(id).then(()=>{last=null;say(`Marked as submitted: ${item.title||'Application'} at ${item.company||'employer'} · archived and moved to Applications.`);scheduleCountRefresh();})
     .catch(rollbackApplied)
     .finally(()=>{busyJobs.delete(id);});
    return;
   }
   const button=event.target.closest?.('button[data-dg-act]');if(!button||pressing)return;
   const item=items.find(one=>Number(one.postingId)===Number(button.dataset.dgJob));if(!item)return;
   pressing=true;button.disabled=true;button.setAttribute('aria-busy','true');
   (button.dataset.dgAct==='go-on'?goOn(item):approveAgain(item)).catch(error=>say(error.message))
    .finally(()=>{pressing=false;if(button.isConnected){button.disabled=false;button.removeAttribute('aria-busy');}});
  });
  void refresh();
  return {refresh:()=>refresh(true),items:()=>items};
 }
 window.CareerDidntGoThrough={CAPTCHA_RESTART_TIP,isCaptchaItem,read,count,row,mount,jobHref,reviewEntry};
})();
