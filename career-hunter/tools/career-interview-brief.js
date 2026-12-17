(function(){
'use strict';
const ZONE=Intl.DateTimeFormat().resolvedOptions().timeZone;
function el(tag,text,parent,cls){const n=document.createElement(tag);if(text!=null&&text!=='')n.textContent=text;if(cls)n.className=cls;if(parent)parent.append(n);return n;}
function link(text,href,parent,cls){const a=el('a',text,parent,cls);a.href=href;if(/^https?:/.test(href)){a.target='_blank';a.rel='noopener';}return a;}
function fmt(iso,opts){const t=Date.parse(iso||'');return Number.isFinite(t)?new Intl.DateTimeFormat(undefined,{timeZone:ZONE,...opts}).format(new Date(t)):'';}
function longTime(iso){return fmt(iso,{weekday:'long',month:'long',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'});}
function safeHttp(url){try{const u=new URL(url);return u.protocol==='https:'||u.protocol==='http:'?u.href:null;}catch{return null;}}

/** The interviews list shown when no job is chosen. */
async function renderList(root){
  root.replaceChildren();
  el('h2','Your interviews',root);
  el('p','Jobs at Interviewing. Open one for its prep pack: what the interview is, your next step, your stories and a place to rehearse.',root,'hint');
  let jobs=[];
  try{const r=await fetch('/api/career-hunter/jobs?status=interview&limit=50');const d=await r.json();jobs=(d.jobs||[]).filter(j=>j.status==='interview');}catch{}
  if(!jobs.length){el('p','No job is at Interviewing yet. When an employer invites you, Career moves the job here from your mail.',root);return;}
  const ul=el('ul','',root,'iv-list');
  for(const j of jobs.sort((a,b)=>String(a.interview_at||'9').localeCompare(String(b.interview_at||'9')))){
    const li=el('li','',ul);
    link((j.title||'Job')+' · '+(j.company||''),'?postingId='+encodeURIComponent(j.id),li);
    el('span',j.interview_at?' · '+longTime(j.interview_at):' · no time recorded yet',li,'hint');
  }
}

/** One stated fact with the employer's words that prove it. */
function fact(parent,label,item){
  const row=el('div','',parent,'iv-fact');el('b',label+': ',row);el('span',item.text,row);
  el('div','From the employer’s mail or posting: “'+item.quote+'”',row,'hint');
}
/** Google Calendar's own create form for one block: the person saves it there or not. */
function calendarHref(title,startMs,minutes,details){
  const z=d=>new Date(d).toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'');
  return 'https://calendar.google.com/calendar/render?action=TEMPLATE&text='+encodeURIComponent(title)
    +'&dates='+z(startMs)+'/'+z(startMs+minutes*60000)+'&details='+encodeURIComponent(details);
}
/** Prep blocks before the interview: the evening before and an hour before; with no time yet, tomorrow morning. */
function prepBlocks(parent,job,meetingIso,page){
  const box=el('div','',parent,'iv-blocks');el('h3','Put prep time on your calendar',box);
  const at=Date.parse(meetingIso||''),now=Date.now(),blocks=[];
  if(Number.isFinite(at)&&at>now){
    const eve=new Date(at-86400000);eve.setHours(19,0,0,0);
    if(eve.getTime()>now)blocks.push(['Prep: '+job,eve.getTime(),45]);
    if(at-75*60000>now)blocks.push(['Rehearse: '+job,at-75*60000,30]);
  }else{const t=new Date(now+86400000);t.setHours(9,0,0,0);blocks.push(['Prep: '+job,t.getTime(),60]);}
  const ul=el('ul','',box);
  for(const [title,start,minutes]of blocks){
    const li=el('li','',ul);link(fmt(new Date(start).toISOString(),{weekday:'short',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})+' · '+minutes+' min ↗',calendarHref(title,start,minutes,'Prep pack: '+page),li);
  }
  el('p','Each link opens Google Calendar’s own form. Nothing is added until you press Save there.',box,'hint');
}
/** Next step with its link, deadline and Mark done. */
function nextStep(parent,step,helper,endpoint,reload){
  const box=el('div','',parent,'iv-step');el('h3','Your next step',box);
  el('p',step.action+(step.deadline?' — by '+step.deadline:''),box);
  if(step.link&&safeHttp(step.link))link('Open the employer’s link ↗',step.link,box,'btn go');
  el('div','The employer wrote: “'+step.quote+'”',box,'hint');
  const done=Boolean(helper?.stepDone),b=el('button',done?'Marked done — undo':'Mark done',box,'btn');b.type='button';
  b.onclick=async()=>{b.disabled=true;try{await fetch(endpoint+'/step',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({done:!done})});}finally{reload();}};
}
/** "This interview": the brief, next step, things to raise and prep blocks. */
function renderBrief(root,data,endpoint,reload){
  root.replaceChildren();const plan=data?.record?.plan,brief=plan?.interview;
  const name=[data.job.title,data.job.company].filter(Boolean).join(' at ');
  el('h2','This interview',root);
  const meet=brief?.meeting,when=meet?.start||data.application?.interviewAt;
  if(when)el('p','⏰ '+longTime(when)+(meet?.minutes?' · '+meet.minutes+' minutes':'')+(meet?.organizer?' · with '+meet.organizer:''),root,'iv-when');
  if(meet){el('div','From the calendar invitation “'+meet.summary+'”'+(meet.location&&!safeHttp(meet.location)?' · '+meet.location:''),root,'hint');
    const join=safeHttp(meet.location);if(join)link('Join the meeting ↗',join,el('div','',root),'btn go');}
  const labels={stage:'Stage',format:'Format',when:'When',length:'Length',with:'With',assesses:'What they assess'};
  for(const [key,label]of Object.entries(labels))if(brief?.facts?.[key])fact(root,label,brief.facts[key]);
  if(brief&&!Object.keys(brief.facts||{}).length&&!meet)el('p',brief.messages?'The employer’s mail does not say what this interview is. Ask when you reply.':'Career has no mail from this employer about the interview yet. Prepare from the posting below.',root,'hint');
  if(brief?.nextStep)nextStep(root,brief.nextStep,data.helper,endpoint,reload);
  if(plan?.raise?.length){const box=el('div','',root,'gap-callout');el('b','Raise this politely: ',box);const ul=el('ul','',box);for(const r of plan.raise)el('li',r,ul);}
  prepBlocks(root,name,when,location.href);
  if(data.helper?.reminders?.length)el('p','Reminders sent: '+data.helper.reminders.map(r=>r.kind+' '+fmt(r.at,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})).join(', '),root,'hint');
}
/** The employer's mail and the threads that wait on the person. */
function renderMail(root,mail){
  root.replaceChildren();if(!mail?.messages?.length){root.hidden=true;return;}root.hidden=false;
  el('h2','The employer’s mail',root);
  if(mail.error)el('p','Showing what Career read before: '+mail.error,root,'hint');
  for(const m of mail.messages.slice().reverse()){
    const d=el('details','',root,'iv-mail');const waiting=(mail.awaiting||[]).some(a=>a.messageId===m.messageId);
    el('summary',(m.draft?'Your draft in Gmail (not sent)':m.fromPerson?'You':m.from.replace(/\s*<[^>]+>/,''))+' · '+fmt(m.date,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})+' · '+m.subject+(waiting?' · waiting on your reply':''),d);
    el('p',m.text,d,'iv-mail-text');
    for(const l of m.links||[]){const u=safeHttp(l.url);if(u)link(u.length>70?u.slice(0,70)+'…':u,u,el('div','',d),'ref-link');}
  }
}
/** Reply drafts to copy into Gmail: nothing is sent from Career. */
/** The voice drafts are written in, as Career learned it from the person's own sent replies. */
function renderVoice(root,voice){
  const s=voice?.summary;if(!s)return;
  const box=el('details','',root,'iv-voice');el('summary','Written in your voice, learned from '+voice.messages+' of your sent replies',box);
  const ul=el('ul','',box);
  const rows=[['Tone',(s.tone||[]).join(', ')],['Length',s.length],['Greeting',s.greeting],['Sign-off',s.signOff],['Layout',s.structure],
    ['Rate',s.rate],['Availability',s.availability],['Work authorization',s.workAuthorization]];
  for(const [k,v]of rows)if(v){const li=el('li','',ul);el('b',k+': ',li);el('span',v,li);}
  if(voice.learnedAt)el('div','Learned '+fmt(voice.learnedAt,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})+'. Career reads your sent replies again once a day when you prepare.',box,'hint');
}
function renderReplies(root,plan,mailbox,mail,voice){
  root.replaceChildren();const drafts=plan?.replies||[],inGmail=(mail?.awaiting||[]).filter(a=>a.hasDraft);
  if(!drafts.length&&!inGmail.length&&!voice?.summary){root.hidden=true;return;}root.hidden=false;
  el('h2','Reply drafts',root);
  renderVoice(root,voice);
  if(!drafts.length&&!inGmail.length)el('p','No employer is waiting on a reply from you right now.',root,'hint');
  for(const a of inGmail){const p=el('p','',root,'gap-callout');el('b','Not sent yet: ',p);el('span','your reply to '+a.from.replace(/\s*<[^>]+>/,'')+' (\u201c'+a.subject+'\u201d) is a draft in Gmail. Finish it and press Send there. ',p);link('Open the thread \u2197','https://mail.google.com/mail/u/?authuser='+encodeURIComponent(mailbox||'')+'#all/'+encodeURIComponent(a.threadId),p);}
  if(!drafts.length)return;
  el('p','Written from your record. Fill each [bracket], read it through, then paste it into your reply in Gmail. Career sends nothing.',root,'hint');
  for(const r of drafts){
    const box=el('div','',root,'iv-reply');el('h3','To '+r.to+' · '+r.subject,box);
    for(const n of r.notes||[])el('p',n,box,'gap-callout');
    const ta=el('textarea','',box);ta.value=r.body;ta.rows=12;ta.setAttribute('aria-label','Reply draft to '+r.to);
    if(r.placeholders?.length)el('p','Fill in: '+r.placeholders.join(', '),box,'hint');
    const bar=el('div','',box,'toolbar'),copy=el('button','Copy reply',bar,'btn go');copy.type='button';
    copy.onclick=async()=>{try{await navigator.clipboard.writeText(ta.value);copy.textContent='Copied';}catch{ta.select();copy.textContent='Selected: press Ctrl+C';}};
    if(r.threadId)link('Open the thread in Gmail ↗','https://mail.google.com/mail/u/?authuser='+encodeURIComponent(mailbox||'')+'#all/'+encodeURIComponent(r.threadId),bar,'btn');
  }
}
/** A question's stories from the record, shown open with their numbers and where they are recorded. */
function renderStories(root,question,evidence){
  root.replaceChildren();const ids=question.evidenceIds||[],facts=(evidence||[]).filter(e=>ids.includes(e.id));
  if(!facts.length){el('p','No recorded example fits this one. Say honestly what you have not done and how you would learn it.',root,'hint');return;}
  if(question.numbers?.length){const p=el('p','',root);el('b','Your numbers on record: ',p);el('span',question.numbers.join(' · '),p);}
  for(const e of facts){
    const box=el('div','',root,'evidence');el('b',[e.role.title,e.role.org].filter(Boolean).join(' · '),box);
    el('div','From your record'+([e.role.start,e.role.end].some(Boolean)?' · '+[e.role.start,e.role.end||'present'].filter(Boolean).join(' – '):''),box,'hint');
    el('p',e.text,box);
  }
}
/** The rehearsal bar: hear the question, time the answer, speak it into the box, record and play back on this device. */
function rehearsal(root,getQuestion,answer){
  root.replaceChildren();const state={start:0,timer:null,seconds:null,rec:null,chunks:[]};
  const bar=el('div','',root,'toolbar iv-rehearse');
  const hear=el('button','▶ Hear the question',bar,'btn');hear.type='button';
  hear.onclick=()=>{if(!('speechSynthesis'in window))return;speechSynthesis.cancel();speechSynthesis.speak(new SpeechSynthesisUtterance(getQuestion()?.question||''));};
  const target=el('select','',bar);target.setAttribute('aria-label','Target length');
  for(const [v,t]of [[60,'1 min'],[120,'2 min'],[180,'3 min']]){const o=el('option',t,target);o.value=String(v);}target.value='120';
  const clock=el('span','0:00',bar,'iv-clock');
  const go=el('button','⏺ Start speaking',bar,'btn go');go.type='button';
  const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
  const note=el('p',SR?'Speaking fills the answer box through your browser’s speech service; you can edit it before feedback.':'This browser cannot turn speech into text: speak to the timer, then type the main points.',root,'hint');
  const play=el('audio','',root);play.controls=true;play.hidden=true;
  const tick=()=>{const s=Math.floor((Date.now()-state.start)/1000);clock.textContent=Math.floor(s/60)+':'+String(s%60).padStart(2,'0');clock.classList.toggle('over',s>Number(target.value));};
  go.onclick=()=>state.timer?stop():begin();
  function begin(){
    state.start=Date.now();state.timer=setInterval(tick,250);go.textContent='■ Stop';state.seconds=null;
    if(SR){state.sr=new SR();state.sr.continuous=true;state.sr.interimResults=false;const before=answer.value?answer.value+' ':'';let heard='';
      state.sr.onresult=e=>{for(let i=e.resultIndex;i<e.results.length;i++)if(e.results[i].isFinal)heard+=e.results[i][0].transcript+' ';answer.value=before+heard.trim();};
      try{state.sr.start();}catch{}}
    if(navigator.mediaDevices?.getUserMedia&&window.MediaRecorder)navigator.mediaDevices.getUserMedia({audio:true}).then(stream=>{
      state.chunks=[];state.rec=new MediaRecorder(stream);state.rec.ondataavailable=e=>state.chunks.push(e.data);
      state.rec.onstop=()=>{stream.getTracks().forEach(t=>t.stop());play.src=URL.createObjectURL(new Blob(state.chunks));play.hidden=false;};state.rec.start();}).catch(()=>{});
  }
  function stop(){clearInterval(state.timer);state.timer=null;state.seconds=Math.round((Date.now()-state.start)/1000);go.textContent='⏺ Start speaking';
    try{state.sr?.stop();}catch{}try{if(state.rec?.state==='recording')state.rec.stop();}catch{}
    note.textContent='You spoke for '+clock.textContent+' (target '+target.selectedOptions[0].textContent+'). Your recording stays on this device. Get feedback to have it judged.';}
  return {seconds:()=>state.timer?Math.round((Date.now()-state.start)/1000):state.seconds,reset(){if(state.timer)stop();state.seconds=null;clock.textContent='0:00';play.hidden=true;}};
}
window.CareerInterviewBrief={renderList,renderBrief,renderMail,renderReplies,renderStories,rehearsal};
})();
