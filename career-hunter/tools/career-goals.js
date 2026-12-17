(function(){
'use strict';
const $=id=>document.getElementById(id),API='/api/career-hunter';
const STATUS={ok:'Fine',attention:'Waiting on you',problem:'Problem',unknown:'Could not tell'};
const STATE={waiting:'Waiting for your approval',added:'Added to your calendar',declined:'You said not this one','on-calendar':'Already on your calendar'};
const JOBS={'career-application-updates':'Mail check','career-interview-helper':'Interview helper','career-nightly-matches':'Nightly matching (the indexer)',
  'career-answers-review':'Answers to review','career-ninety-day-archive':'90-day archive','career-recruiter-find':'Find recruiters','career-regenerate':'Generate again',
  'career-apply-queue':'Fill in several','career-goals-wake':'Goals agent','career-source-maintenance':'Source maintenance'};
let data=null;
function el(tag,text,parent,cls){const n=document.createElement(tag);if(text!=null&&text!=='')n.textContent=text;if(cls)n.className=cls;if(parent)parent.append(n);return n;}
function when(iso){const t=Date.parse(iso||'');return Number.isFinite(t)?new Date(t).toLocaleString(undefined,{weekday:'short',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):'never';}
function local(path){return typeof path==='string'&&path.startsWith('/')&&!path.startsWith('//');}
async function call(path,body){
  const r=await fetch(API+path,{method:body?'POST':'GET',credentials:'same-origin',cache:'no-store',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined});
  const v=await r.json().catch(()=>({}));if(!r.ok)throw Error(v.error||'Career could not answer.');return v;
}
async function act(button,path,body,done){
  $('error').textContent='';button.disabled=true;$('state').textContent='Working…';
  try{const v=await call(path,body);data=v;render();$('state').textContent=done(v);}
  catch(e){$('error').textContent=e.message;$('state').textContent='';}
  finally{button.disabled=false;}
}
function button(text,parent,cls,onclick){const b=el('button',text,parent,'btn'+(cls?' '+cls:''));b.type='button';b.onclick=()=>onclick(b);return b;}
function answerTools(tools,q){
  const send=(b,value)=>act(b,'/goals/answer',{key:q.key,answer:value},v=>v.did||'Answered.');
  if(q.kind==='yes-no'){button('Yes',tools,'go',b=>send(b,'yes'));button('No',tools,'',b=>send(b,'no'));return;}
  if(q.kind==='when'){
    const input=el('input','',tools);input.type='datetime-local';input.setAttribute('aria-label','Interview date and time');
    button('Save the time',tools,'go',b=>input.value?send(b,input.value.replace('T',' ')):($('error').textContent='Choose the date and time first.'));return;
  }
  if(q.kind==='text'){
    const box=el('textarea','',tools);box.setAttribute('aria-label','Your answer');box.maxLength=1000;
    button('Answer',tools,'go',b=>box.value.trim()?send(b,box.value):($('error').textContent='Write your answer first.'));return;
  }
  button('Done',tools,'',b=>send(b,'done'));
}
function questions(){
  const list=$('questions');list.replaceChildren();
  if(!data.questions.length){el('li','Nothing waits on you.',list,'muted');return;}
  for(const q of data.questions){
    const li=el('li','',list);el('p',q.text,li,'summary');
    el('p','Asked '+when(q.askedAt)+' by '+(data.goals.find(g=>g.id===q.goal)?.name||q.goal),li,'small muted');
    const tools=el('div','',li,'tools');
    if(local(q.link)){const a=el('a','Open',tools,'btn');a.href=q.link;if(q.link.startsWith('/cockpit/'))a.target='_top';}
    answerTools(tools,q);
  }
}
function cadenceTools(tools,g){
  const pick=el('select','',tools);pick.setAttribute('aria-label','Check every');
  for(const [value,label]of [['15','Every 15 minutes'],['30','Every 30 minutes'],['60','Every hour'],['240','Every 4 hours'],['daily','Once a day at']]){
    const o=el('option',label,pick);o.value=value;
  }
  const time=el('input','',tools);time.type='time';time.step=900;time.setAttribute('aria-label','Time of day');
  pick.value=g.cadence.daily?'daily':String(g.cadence.every);time.value=g.cadence.daily||'07:00';time.hidden=!g.cadence.daily;
  pick.onchange=()=>{time.hidden=pick.value!=='daily';};
  button('Save',tools,'',b=>act(b,'/goals/'+g.id+'/settings',{cadence:pick.value==='daily'?{daily:time.value}:{every:Number(pick.value)}},()=>g.name+' now wakes: '+pick.options[pick.selectedIndex].text+(pick.value==='daily'?' '+time.value:'')+'.'));
}
function goalCard(box,g){
  const card=el('article','',box,'goal'+(g.enabled?'':' off')),head=el('div','',card,'head'),r=g.lastResult;
  el('h3',g.name,head);el('span',g.enabled?(r?STATUS[r.status]||r.status:'Not checked yet'):'Off',head,'badge '+(g.enabled&&r?r.status:''));
  el('p','Checks: '+g.checks,card,'small');el('p','Does itself: '+g.acts,card,'small muted');
  el('p','Wakes: '+g.cadenceWords+' · last check '+when(g.lastCheckAt)+(g.due?' · due at the next wake':''),card,'small muted');
  if(r){el('p',r.summary,card,'summary');
    if(r.details?.length>1){const ul=el('ul','',card,'list');for(const d of r.details.slice(0,10))el('li',d,ul);}
    if(r.did?.length){el('p','What it did:',card,'small');const ul=el('ul','',card,'list');for(const d of r.did)el('li',d,ul);}}
  if(g.history.length>1){const d=el('details','',card);el('summary','Earlier checks',d);const ul=el('ul','',d,'list');
    for(const h of g.history.slice(1))el('li',when(h.at)+': '+(STATUS[h.status]||h.status)+'. '+h.summary+(h.did?.length?' Did: '+h.did.join(' '):''),ul);}
  const tools=el('div','',card,'tools');
  button('Run now',tools,'go',b=>act(b,'/goals/'+g.id+'/run',{},v=>g.name+': '+(v.ran?.[0]?.summary||'checked.')));
  button(g.enabled?'Turn off':'Turn on',tools,'',b=>act(b,'/goals/'+g.id+'/settings',{enabled:!g.enabled},()=>g.name+(g.enabled?' is off.':' is on.')));
  cadenceTools(el('div','',card,'tools'),g);
}
function calendar(){
  const list=$('calendar');list.replaceChildren();
  if(!data.calendar.length){el('li','No calendar blocks yet. They are proposed for interviews whose time is known.',list,'muted');return;}
  for(const c of data.calendar){
    const li=el('li','',list),head=el('div','',li,'head');el('b',c.title,head);el('span',STATE[c.state]||c.state,head,'badge');
    el('p',c.when+(c.onCalendar?' · on your calendar as '+c.onCalendar:''),li,'small muted');
    if(c.htmlLink&&/^https:\/\/(www\.)?google\.com\/calendar\//.test(c.htmlLink)){const a=el('a','Open in Google Calendar',li);a.href=c.htmlLink;a.target='_blank';a.rel='noopener';}
  }
}
function render(){
  $('wake').textContent='Last wake: '+when(data.lastWakeAt)+(data.emailedOn?' · last morning email '+data.emailedOn:'');
  questions();const box=$('goals');box.replaceChildren();for(const g of data.goals)goalCard(box,g);calendar();
  const done=$('answered');done.replaceChildren();$('answeredPanel').hidden=!data.answered.length;
  for(const q of data.answered){const li=el('li','',done);el('p',q.text,li,'small');el('p','You answered '+(q.answer==='done'?'Done':'“'+q.answer+'”')+' '+when(q.answeredAt)+(q.did?'. '+q.did:''),li,'small muted');}
  study();
}
async function study(){
  const interviews=data.goals.find(g=>g.id==='interviews')?.lastResult?.facts?.interviews||[];
  const sent=interviews.filter(i=>i.sent),list=$('study');list.replaceChildren();$('studyPanel').hidden=!sent.length;
  for(const i of sent){
    const li=el('li','',list);el('b',i.title+' at '+i.company,li);const p=el('p','Reading Little Monsters…',li,'small muted');
    try{const r=await fetch('/api/education/study-packages/progress?ref='+encodeURIComponent('interview:'+i.id),{credentials:'same-origin',cache:'no-store'});
      const v=r.ok?await r.json():null,t=v?.totals;
      p.textContent=t&&Number.isFinite(t.topics)?t.topicsStudied+' of '+t.topics+' topics studied'+(t.flashcards?.total?', '+t.flashcards.reviewed+' of '+t.flashcards.total+' flashcards reviewed':''):'Little Monsters did not say how far you are.';}
    catch{p.textContent='Little Monsters did not answer.';}
  }
}
async function jobs(){
  try{
    const r=await fetch('/api/swarm/apps/career-hunter/schedules',{credentials:'same-origin',cache:'no-store'});if(!r.ok)return;
    const rows=(await r.json())?.schedules||[],body=$('jobs');body.replaceChildren();
    for(const s of rows){const tr=el('tr','',body);el('td',JOBS[s.id]||s.id,tr);el('td',s.enabled?'On':'Off',tr);el('td',when(s.lastRunAt),tr);el('td',s.lastOutcome||'',tr);el('td',s.enabled?when(s.nextRunAt):'',tr);}
    $('jobsPanel').hidden=!rows.length;
  }catch{/* the installation's own table is optional here */}
}
async function load(){
  try{data=await call('/goals/state');render();}catch(e){$('error').textContent=e.message;}
  jobs();
}
$('runAll').onclick=()=>act($('runAll'),'/goals/run-all',{},v=>'Ran '+v.ran.length+' goal'+(v.ran.length===1?'':'s')+(v.left?.length?'; '+v.left.length+' left for the next wake (out of time)':'')+'.');
load();
})();
