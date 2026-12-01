/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.16 (the quality plan of 2026-11-30, item 7: "every build above is judged by these numbers, not by 'fixed'"). How your applications went, a panel on My jobs (Saved and Didn't go through), read from GET /apply-quality (lib/career-apply-quality.js): for today and for the last seven days, in words, the share of attempts submitted, the questions sent to the person per job, the wrong answers the shape checks caught before they were typed, the Chrome hours per submission and the top reasons runs stopped; Day by day lists each of the seven days on one line. The panel is one fold whose summary says the week's submissions: open on a computer, folded on a phone (412 px), and a fold the person opened or closed stays so on this browser. A read that fails leaves the panel hidden; it never holds up the page.
 */
(()=>{'use strict';
 const API='/api/career-hunter',KEEP='career.applyQuality.open';
 const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const plural=(n,one,many)=>n+' '+(n===1?one:many);
 const hours=ms=>(Number(ms)||0)/3600000;
 /** @description A share in words: "4%", or "0%" of nothing. */
 const share=(n,of)=>of?Math.round(100*n/of)+'%':'0%';
 /** @description One calendar day (YYYY-MM-DD) as a person reads it: "Sun, Nov 29". */
 function dayName(day){
  const [y,m,d]=String(day).split('-').map(Number);
  return new Date(Date.UTC(y,m-1,d)).toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric',timeZone:'UTC'});
 }
 /** @description Chrome time in words: per submission when something was submitted, else the hours with nothing to show. */
 function chromeWords(span){
  const h=hours(span.chromeMs);
  return span.submitted?`${(h/span.submitted).toFixed(1)} hours a submission (${h.toFixed(1)} hours for ${plural(span.submitted,'submission','submissions')})`
   :`${h.toFixed(1)} hours, with nothing submitted`;
 }
 /**
  * @description The panel's sentences for one span of days: submitted of attempts, questions sent per job, wrong answers caught,
  * Chrome time and the top reasons runs stopped. @param {object} span One day's or the week's figures. @returns {string[]}
  */
 function lines(span){
  if(!span?.attempts)return ['No application was started.'];
  const out=[`Submitted: ${span.submitted} of ${plural(span.attempts,'attempt','attempts')} (${share(span.submitted,span.attempts)}).`,
   `Questions sent to you: ${(span.questions/Math.max(1,span.jobs)).toFixed(1)} a job (${plural(span.questions,'question','questions')} for ${plural(span.jobs,'job','jobs')}).`,
   `Wrong answers the shape checks caught before they were typed: ${span.caught}.`,`Chrome time: ${chromeWords(span)}.`];
  if(span.reasons?.length)out.push(`Why runs stopped: ${span.reasons.map(reason=>`${reason.label} (${reason.count})`).join('; ')}.`);
  return out;
 }
 /** @description One day on one line, for Day by day. @param {object} day @returns {string} */
 function dayLine(day){
  if(!day.attempts)return 'Nothing started.';
  return `${day.submitted} of ${plural(day.attempts,'attempt','attempts')} submitted · ${(day.questions/Math.max(1,day.jobs)).toFixed(1)} questions a job · `
   +`${day.caught} caught · Chrome ${chromeWords(day)}.`;
 }
 /** @description Whether the fold opens: the person's own choice on this browser, else open on a computer and folded on a phone. */
 function opens(){
  try{const kept=localStorage.getItem(KEEP);if(kept==='1'||kept==='0')return kept==='1';}catch{/* the person's choice cannot be read here: the default */}
  return !window.matchMedia('(max-width: 640px)').matches;
 }
 /** @description The panel's markup for what GET /apply-quality answered. @param {object} data @returns {string} */
 function markup(data){
  const week=data.week||{},today=(data.days||[])[0]||{attempts:0},summary=week.attempts?`${week.submitted} of ${plural(week.attempts,'attempt','attempts')} submitted in the last 7 days`:'Nothing started in the last 7 days';
  const column=(title,span,mark)=>`<section class="aq-col" data-aq="${mark}"><h3>${esc(title)}</h3><ul>${lines(span).map(line=>`<li>${esc(line)}</li>`).join('')}</ul></section>`;
  const days=(data.days||[]).map(day=>`<li data-aq-day="${esc(day.day)}"><b>${esc(dayName(day.day))}</b> ${esc(dayLine(day))}</li>`).join('');
  const unread=(data.unread||[]).length?' Some of them could not be read just now, so a number may be low.':'';
  return `<details class="aq"${opens()?' open':''} data-aq-fold><summary><span class="aq-title">How your applications went</span> <span class="aq-sum" data-aq-summary>${esc(summary)}</span></summary>`
   +`<div class="aq-cols">${column('Today, '+dayName(today.day||data.today),today,'today')}${column('Last 7 days',week,'week')}</div>`
   +`<details class="aq-days"><summary>Day by day</summary><ul>${days}</ul></details>`
   +`<p class="aq-note">Counted from your own Career records: your application runs, their receipts and Answers to review.${unread}</p></details>`;
 }
 /**
  * @description Mount the panel in its host on My jobs: read the figures, draw them, and keep the person's fold. A read that
  * fails leaves the host hidden. @param {HTMLElement} host @returns {Promise<void>}
  */
 async function mount(host){
  if(!host)return;
  let data;
  try{const response=await fetch(API+'/apply-quality',{cache:'no-store'});if(!response.ok)return;data=await response.json();}
  catch(error){console.warn('career: application quality unread',error.message);return;}
  host.innerHTML=markup(data);host.hidden=false;
  host.querySelector('[data-aq-fold]')?.addEventListener('toggle',event=>{try{localStorage.setItem(KEEP,event.target.open?'1':'0');}catch{/* kept for this view only */}});
 }
 window.CareerApplyQuality={mount,lines,dayLine,markup};
})();
