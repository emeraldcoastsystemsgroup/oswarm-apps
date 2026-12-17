(function(){
'use strict';
const view=new URLSearchParams(location.search).get('view');
if(!['status','interviewing','offer','closed'].includes(view))return;
const STAGE={application:'at the application',assessment:'after the assessment',interview:'after an interview'};
const OUTCOME={rejected:'Not moving forward',interview:'Interview requested',assessment:'Assessment to take',offer:'Offer','on-hold':'On hold',reply:'Recruiter replied'};
let data=null;
function when(iso,opts){const t=Date.parse(iso||'');return Number.isFinite(t)?new Date(t).toLocaleString(undefined,opts||{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):'';}
/** @description The line one application's emails prove. @returns {{text:string,cls:string}|null} */
function lineOf(app,company){
  const parts=[];let cls='';
  if(app.confirmState==='confirmed')parts.push('Confirmed by '+(company||'the employer')+'’s email at '+when(app.confirmation.at)+', '+(app.confirmation.delayMin>0?app.confirmation.delayMin+' min after submitting':'within a minute of submitting'));
  else if(app.confirmState==='missing'){parts.push('No confirmation email seen');cls='warn';}
  else parts.push('Waiting for '+(company||'the employer')+'’s confirmation email');
  if(app.outcome){const o=app.outcome;parts.push((OUTCOME[o.kind]||o.kind)+(o.kind==='rejected'&&STAGE[o.stage]?' '+STAGE[o.stage]:'')+' · '+when(o.at,{month:'short',day:'numeric'}));}
  return {text:parts.join(' · '),cls};
}
function decorate(){
  if(!data)return;
  for(const row of document.querySelectorAll('#list article.job-row[data-job-id]')){
    const app=data.applications[row.dataset.jobId];if(!app||row.querySelector('[data-lifecycle-line]'))continue;
    const company=row.querySelector('.job-company')?.childNodes[0]?.textContent?.trim()||'';
    const line=lineOf(app,company);if(!line)continue;
    const p=document.createElement('p');p.className='status lifecycle-line'+(line.cls?' '+line.cls:'');p.dataset.lifecycleLine='';p.textContent=line.text;
    (row.querySelector('.summary')||row).append(p);
  }
}
function strip(){
  const m=data.metrics;if(!m)return;
  const box=document.createElement('p');box.className='muted lifecycle-strip';box.id='lifecycleStrip';
  const review=data.review.length,archived=data.archived.length;
  box.append(document.createTextNode(m.confirmed+' of '+m.applied+' applications confirmed by email'+(review?' · '+review+' to review':'')+(archived?' · '+archived+' closed and archived':'')+' · '));
  const a=document.createElement('a');a.href='/api/career-hunter/applications-tracking';a.textContent='Application tracking';a.dataset.careerTool='career-applications-tracking';box.append(a);
  const head=document.querySelector('main header');(head||document.body).after(box);
}
const style=document.createElement('style');style.textContent='.lifecycle-line{font-size:13px;margin:4px 0 0}.lifecycle-line.warn{color:var(--status-warning,#b45309);font-weight:600}.lifecycle-strip{margin:4px 0 10px;font-size:13.5px}';
document.head.append(style);
fetch('/api/career-hunter/applications/lifecycle',{credentials:'same-origin',cache:'no-store'}).then(r=>r.ok?r.json():null).then(value=>{
  if(!value||!value.applications)return;data=value;strip();decorate();
  const list=document.getElementById('list');if(list)new MutationObserver(decorate).observe(list,{childList:true,subtree:true});
}).catch(()=>{});
window.CareerApplicationLines={lineOf};
})();
