(function(){
'use strict';
const $=id=>document.getElementById(id),API='/api/career-hunter';
const STAGE={application:'at the application',assessment:'after the assessment',interview:'after an interview'};
const STATUS_LABEL={applied:'Applied',interview:'Interviewing',offer:'Offer',rejected:'Closed'};
const OUTCOME={acknowledged:'Confirmation',rejected:'Not moving forward',interview:'Interview',assessment:'Assessment',offer:'Offer','on-hold':'On hold',reply:'Reply'};
let data=null;
/** How an application was sent, in words: the source codes Career records. */
const SOURCE={'manual-mark':'You marked it applied','verified-submission':'Sent by Career, confirmed','worker-reported':'Sent from your computer',unknown:'Not recorded'};
function el(tag,text,parent,cls){const n=document.createElement(tag);if(text!=null&&text!=='')n.textContent=text;if(cls)n.className=cls;if(parent)parent.append(n);return n;}
function when(iso){const t=Date.parse(iso||'');return Number.isFinite(t)?new Date(t).toLocaleString(undefined,{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'}):'';}
async function call(path,body){
  const r=await fetch(API+path,{method:body?'POST':'GET',credentials:'same-origin',cache:'no-store',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined});
  const v=await r.json().catch(()=>({}));if(!r.ok)throw Error(v.error||'Career could not answer.');return v;
}
function funnel(m){
  const box=$('funnel');box.replaceChildren();
  for(const [key,label]of [['applied','Applied'],['confirmed','Confirmed by email'],['responded','Responded'],['interview','Interview'],['rejected','Not moving forward'],['offer','Offer']]){
    const s=el('div','',box,'stat');el('b',String(m[key]),s);el('span',label+(key==='applied'?'':' · '+m.rates[key]+'%'),s);
  }
  $('times').textContent=[m.minutesToConfirmation!=null?'Median time to confirmation: '+m.minutesToConfirmation+' min':'',m.daysToResponse!=null?'median time to a response: '+m.daysToResponse+' days':''].filter(Boolean).join(' · ');
}
function appOptions(select){
  el('option','File under an application…',select).value='';
  const rows=Object.entries(data.titles||{}).sort((a,b)=>a[1].localeCompare(b[1]));
  for(const [id,label]of rows){const o=el('option',label,select);o.value=id;}
}
function reviewItem(list,item){
  const li=el('li','',list),head=el('div','',li,'item-head');
  el('b',item.subject||(item.title+' · '+item.company),head);el('span',when(item.date),head,'muted');
  el('p',item.why+(item.outcome&&OUTCOME[item.outcome]?' · reads as: '+OUTCOME[item.outcome]:''),li,'why');
  const tools=el('div','',li,'tools');
  if(item.type==='unconfirmed'){const a=el('a','Open the application',tools,'btn');a.href=API+'/board-native?application='+item.postingId;return;}
  const select=el('select','',tools);select.setAttribute('aria-label','File this email under an application');appOptions(select);
  if(item.candidateIds?.length)for(const o of select.options)if(item.candidateIds.includes(Number(o.value)))o.textContent=o.textContent+' (suggested)';
  const file=el('button','File it',tools,'btn');file.type='button';
  file.onclick=()=>act(file,'/applications/review',{messageId:item.messageId,postingId:Number(select.value)},'Filed.',()=>!select.value&&'Choose an application first.');
  const none=el('button','Not about an application',tools,'btn');none.type='button';
  none.onclick=()=>act(none,'/applications/review',{messageId:item.messageId,dismiss:true},'Taken off your review list.');
}
function archivedItem(list,app){
  const li=el('li','',list),head=el('div','',li,'item-head');
  el('b',app.title+' · '+app.company,head);el('span','Closed '+when(app.closed.at),head,'muted');
  el('p',app.closed.reason+' '+(STAGE[app.closed.stage]||'')+(app.closed.subject?' · the email “'+app.closed.subject+'” of '+when(app.closed.emailAt):''),li,'why');
  const tools=el('div','',li,'tools');
  const undo=el('button','Undo',tools,'btn');undo.type='button';undo.setAttribute('aria-label','Undo closing '+app.title+' at '+app.company);
  undo.onclick=()=>act(undo,'/applications/'+app.id+'/undo-close',{},'Put back in Applications.');
}
function table(parent,title,rows){
  const wrap=el('div','',parent,'scroll');el('h3',title,wrap);const t=el('table','',wrap),h=el('tr','',el('thead','',t));
  for(const [c,n]of [[title.replace(/^By /,''),0],['Applied',1],['Confirmed',1],['Responded',1],['Interview',1]]){const th=el('th',c,h,n?'n':'');th.scope='col';}
  const b=el('tbody','',t);
  for(const r of rows.slice(0,12)){const tr=el('tr','',b);el('td',title==='By source'?SOURCE[r.name]||r.name:r.name,tr);el('td',String(r.applied),tr,'n');el('td',r.rates.confirmed+'%',tr,'n');el('td',r.rates.responded+'%',tr,'n');el('td',r.rates.interview+'%',tr,'n');}
}
function ledgerFilters(){
  return {
    q:($('ledgerQuery')?.value||'').trim(),
    status:($('ledgerStatus')?.value||'').trim().toLowerCase(),
    confirm:($('ledgerConfirm')?.value||'').trim().toLowerCase(),
  };
}
function syncExportLinks(f){
  const build=(fmt)=>{
    const p=new URLSearchParams({format:fmt});
    if(f.q)p.set('q',f.q);if(f.status)p.set('status',f.status);if(f.confirm)p.set('confirm',f.confirm);
    return API+'/applications/lifecycle/export?'+p.toString();
  };
  if($('exportCsvLink'))$('exportCsvLink').href=build('csv');
  if($('exportJsonLink'))$('exportJsonLink').href=build('json');
}
function filteredLedgerRows(f){
  const entries=Object.entries(data?.applications||{});
  const q=f.q.toLowerCase();
  return entries.map(([id,a])=>({id:Number(id),...a})).filter(a=>{
    if(f.status&&a.status!==f.status)return false;
    if(f.confirm&&a.confirmState!==f.confirm)return false;
    if(!q)return true;
    return [a.title,a.company,a.site,a.status,a.confirmState,a.outcome?.kind,a.outcome?.subject,a.confirmation?.subject,a.closed?.reason]
      .filter(Boolean).join(' ').toLowerCase().includes(q);
  }).sort((a,b)=>String(b.submittedAt||'').localeCompare(String(a.submittedAt||''))||b.id-a.id);
}
function confirmLabel(a){
  if(a.confirmState==='confirmed')return Number.isFinite(a.confirmation?.delayMin)?'Confirmed · '+a.confirmation.delayMin+' min':'Confirmed';
  return a.confirmState==='missing'?'No confirmation seen':'Waiting';
}
function renderLedger(){
  const body=$('ledgerBody');if(!body)return;
  const f=ledgerFilters();syncExportLinks(f);
  const allCount=Object.keys(data?.applications||{}).length;
  const rows=filteredLedgerRows(f);
  if($('ledgerSummary'))$('ledgerSummary').textContent=allCount?'Showing '+rows.length+' of '+allCount+' tracked applications.':'No tracked applications yet.';
  body.replaceChildren();
  if(!rows.length){
    const tr=el('tr','',body),td=el('td',allCount?'No applications match these filters.':'No tracked applications yet.',tr,'muted');
    td.colSpan=6;return;
  }
  for(const a of rows.slice(0,250)){
    const tr=el('tr','',body),roleCell=el('td','',tr);
    const link=el('a',a.title||'Application '+a.id,roleCell,'app-link');link.href=API+'/board-native?application='+a.id;
    if(a.company)el('div',a.company,roleCell,'muted');
    el('td','',tr).appendChild(el('span',STATUS_LABEL[a.status]||a.status||'',null,'badge'));
    el('td','',tr).appendChild(el('span',confirmLabel(a),null,a.confirmState==='missing'?'badge warn':'badge'));
    el('td',a.outcome?((OUTCOME[a.outcome.kind]||a.outcome.kind)+(a.outcome.stage&&STAGE[a.outcome.stage]?' '+STAGE[a.outcome.stage]:'')):'—',tr);
    el('td',when(a.submittedAt)||'—',tr);
    el('td',a.site||'—',tr);
  }
}
function render(){
  const m=data.metrics;
  if(!m){$('state').textContent='No applications yet.';renderLedger();return;}
  funnel(m);
  renderLedger();
  const review=$('review');review.replaceChildren();
  if(!data.review.length)el('li','Nothing to review.',review,'muted');for(const item of data.review.slice(0,100))reviewItem(review,item);
  const arch=$('archived');arch.replaceChildren();
  if(!data.archived.length)el('li','Nothing closed yet.',arch,'muted');for(const a of data.archived)archivedItem(arch,a);
  const rates=$('rates');rates.replaceChildren();table(rates,'By employer',m.byEmployer);table(rates,'By site',m.bySite);table(rates,'By source',m.bySource);
  const b=data.backfill;
  $('backfillState').textContent=!b?'Career has not read your earlier mail yet.':b.done?'Read to your first application: '+b.read+' emails, '+b.filed+' filed to an application, '+b.unmatched+' matching none (finished '+when(b.finishedAt)+').'
    :'Read so far: '+b.read+' emails, '+b.filed+' filed. Press again to go on.';
  $('backfill').textContent=b?.done?'Read my mailbox again':'Read my mailbox back to my first application';
}
async function act(button,path,body,done,check){
  const refusal=check&&check();if(refusal){$('error').textContent=refusal;return;}
  button.disabled=true;$('error').textContent='';
  try{await call(path,body);$('state').textContent=done;await load();}
  catch(e){$('error').textContent=e.message;button.disabled=false;}
}
async function load(){
  data=await call('/applications/lifecycle');
  data.titles=Object.fromEntries(Object.entries(data.applications||{}).map(([id,a])=>[id,(a.title||'Application '+id)+(a.company?' \u00b7 '+a.company:'')]));
  render();
}
$('backfill').onclick=async()=>{
  const b=$('backfill');b.disabled=true;$('error').textContent='';
  try{
    for(let i=0;i<200;i++){
      const step=await call('/applications/backfill',{});
      $('state').textContent='Reading your mailbox: '+step.read+' emails read, '+step.filed+' filed, '+step.unmatched+' matching no application…';
      if(step.done||step.error){if(step.error)$('error').textContent=step.error;else $('state').textContent='Done: '+step.read+' emails read, '+step.filed+' filed to an application, '+step.unmatched+' matching none.';break;}
    }
    await load();
  }catch(e){$('error').textContent=e.message;}
  finally{b.disabled=false;}
};
if($('ledgerQuery'))$('ledgerQuery').addEventListener('input',renderLedger);
if($('ledgerStatus'))$('ledgerStatus').addEventListener('change',renderLedger);
if($('ledgerConfirm'))$('ledgerConfirm').addEventListener('change',renderLedger);
if($('ledgerClear'))$('ledgerClear').onclick=()=>{
  if($('ledgerQuery'))$('ledgerQuery').value='';
  if($('ledgerStatus'))$('ledgerStatus').value='';
  if($('ledgerConfirm'))$('ledgerConfirm').value='';
  renderLedger();
};
load().catch(e=>{$('error').textContent=e.message;});
window.CareerApplicationsTracking={render,renderLedger};
})();
