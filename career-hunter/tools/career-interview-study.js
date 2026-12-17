(function(){
'use strict';
const ACTION={app:'little-monsters',id:'study-package-import'};
/** The types Little Monsters may accept a study package as, the specific one first. */
const TYPES=['application/vnd.oshal.study-package+json','application/json'];
function el(tag,text,parent,cls){const n=document.createElement(tag);if(text!=null&&text!=='')n.textContent=text;if(cls)n.className=cls;if(parent)parent.append(n);return n;}
function button(text,parent,cls){const b=el('button',text,parent,cls||'btn');b.type='button';return b;}
function safeHttps(url){try{const u=new URL(url);return u.protocol==='https:'?u.href:null;}catch{return null;}}
function localPath(url){return typeof url==='string'&&/^\/(?:api|cockpit)\/[A-Za-z0-9/_.?=&%-]{0,400}$/.test(url)&&!url.includes('..')?url:null;}
async function json(url,init){const r=await fetch(url,{credentials:'same-origin',cache:'no-store',...init});const body=await r.json().catch(()=>({}));if(!r.ok)throw Object.assign(Error(body.error||body.message||('HTTP '+r.status)),{status:r.status});return body;}

/** @description Little Monsters' study-package-import action and the type it takes, or null when it is not offered. */
async function findAction(){
  for(const type of TYPES){
    try{const list=(await json('/api/artifacts/actions?type='+encodeURIComponent(type))).actions||[];
      const action=list.find(a=>a.app===ACTION.app&&a.id===ACTION.id&&a.mode==='post'&&/^\/api\//.test(a.endpoint||''));
      if(action)return {action,type};}catch{/* the next type */}
  }
  return null;
}
/** @description Sends the package: the kernel takes it from Career's own route, then Little Monsters redeems the handle. @returns {Promise<object>} Little Monsters' answer. */
async function send(endpoint,found){
  const id=endpoint.split('/').pop();
  const minted=await json('/api/artifacts/handles',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({source:endpoint+'/study-package',type:found.type,name:'interview-study-'+id+'.json'})});
  if(!/^art_[A-Za-z0-9_-]+$/.test(minted.ref||''))throw Error('The kernel did not take the study package.');
  return json(found.action.endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ref:minted.ref})});
}
/** Where Little Monsters answers the progress of the class a package made, by the package's own reference. */
function lmProgressUrl(endpoint){return '/api/education/study-packages/progress?ref='+encodeURIComponent('interview:'+endpoint.split('/').pop());}
/** @description Little Monsters' progress on the class: topics studied of all, with flashcards, quizzes and drills. @returns {Promise<string|null>} */
async function progress(url){
  if(!localPath(url))return null;
  try{
    const p=await json(url),t=p.totals;
    if(t&&Number.isFinite(t.topics)){
      const parts=[t.topicsStudied+' of '+t.topics+' topics studied'];
      if(t.flashcards?.total)parts.push(t.flashcards.reviewed+' of '+t.flashcards.total+' flashcards reviewed');
      if(t.quizzes?.taken)parts.push(t.quizzes.taken+' quiz'+(t.quizzes.taken===1?'':'zes')+' taken'+(Number.isFinite(t.quizzes.averageBestScore)?', best average '+t.quizzes.averageBestScore+'%':''));
      if(t.drills?.total)parts.push(t.drills.done+' of '+t.drills.total+' drills done');
      return parts.join(' · ');
    }
    const topics=Array.isArray(p.topics)?p.topics:null;
    if(topics)return topics.filter(x=>x.done===true||x.progress?.studied===true).length+' of '+topics.length+' topics studied';
  }catch{/* no class yet, or Little Monsters does not say */}
  return null;
}
function topicRow(list,topic,endpoint,reload,status){
  const li=el('li','',list,'iv-topic');
  const head=el('div','',li,'pill-row');el('b',topic.name,head);
  el('span',topic.source==='added'?'You added':'From the posting',head,'badge'+(topic.source==='added'?'':' core'));
  if(topic.readiness)el('span',topic.readiness==='direct'?'On your résumé':topic.readiness==='transferable'?'Transferable':'Gap',head,'badge '+topic.readiness);
  const w=topic.written;
  if(w){
    el('div',[w.flashcards+' flashcards',w.quiz+' quiz questions',w.drills?w.drills+' drills':''].filter(Boolean).join(' · ')
      +(w.research?.read?' · from '+w.research.read+' official page'+(w.research.read===1?'':'s')+' read':''),li,'hint');
    if(w.summary)el('p',w.summary,li);
    const refs=el('div','',li,'ref-links');
    for(const s of w.sources||[]){const href=safeHttps(s.url);if(href){const a=el('a',(s.title||href)+' ↗',refs,'ref-link');a.href=href;a.target='_blank';a.rel='noopener';}}
  }else el('div','Not written yet.',li,'hint');
  const bar=el('div','',li,'toolbar');
  const write=button(w?'Write again':'Write this topic',bar);write.disabled=status.busy;
  write.onclick=()=>status.start({keys:[topic.key]});
  if(topic.source==='added'){const rm=button('Remove',bar);rm.onclick=async()=>{rm.disabled=true;try{await json(endpoint+'/study/remove',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key:topic.key})});}catch(e){status.error(e.message);}reload();};}
}
/**
 * @description Draws the Study plan into root.
 * @param {HTMLElement} root @param {object} data The prep pack read. @param {string} endpoint /api/career-hunter/interview/<id>
 * @param {Function} reload Reads the prep pack again. @param {Function} started Called with a requestId the page waits on.
 */
function render(root,data,endpoint,reload,started){
  const plan=data?.study;root.replaceChildren();
  if(!plan){root.hidden=true;return;}root.hidden=false;
  el('h2','Study plan',root);
  el('p','Topics from the posting and your own. Career reads each from official documentation and writes notes, flashcards, a quiz and, for code, drills. You study them as a class in Little Monsters, with study blocks before the interview on My Day.',root,'hint');
  const busy=Boolean(data.processing),line=el('p','',root,'hint'),err=el('p','',root);err.setAttribute('role','alert');err.style.color='var(--status-error,#e67d7d)';
  const status={busy,error:m=>{err.textContent=m;},async start(body){
    err.textContent='';line.textContent='Reading official documentation and starting the writing…';
    try{const r=await json(endpoint+'/study',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
      line.textContent=r.started?'Writing study material in the background. This takes a few minutes a topic; you can leave the page.':'Every topic is written.';
      if(r.started)started(r.requestId);else reload();
    }catch(e){line.textContent='';err.textContent=e.message;}
  }};
  const c=plan.counts||{};line.textContent=c.total?c.written+' of '+c.total+' topics written.':'No topics yet: add one below.';
  const op=plan.operation;
  if(op?.failed?.length)for(const f of op.failed){const t=plan.topics.find(x=>x.key===f.key);el('p',(t?t.name:f.key)+': '+f.reason,root,'gap-callout');}
  const list=el('ul','',root,'iv-list iv-topics');for(const t of plan.topics)topicRow(list,t,endpoint,reload,status);
  const add=el('form','',root,'toolbar');
  const label=el('label','Add a topic',add);label.htmlFor='ivStudyAdd';
  const input=el('input','',add);input.id='ivStudyAdd';input.maxLength=60;input.placeholder='For example ABAP, JavaScript, Kubernetes';input.autocomplete='off';
  const addBtn=el('button','Add topic',add,'btn');addBtn.type='submit';addBtn.disabled=busy;
  add.onsubmit=e=>{e.preventDefault();const name=input.value.trim();if(name)status.start({add:name});};
  const bar=el('div','',root,'toolbar');
  const all=button('Write the missing topics',bar);all.disabled=busy||!plan.topics.some(t=>!t.written);all.onclick=()=>status.start({});
  const lm=button('Study in Little Monsters',bar,'btn go');lm.disabled=busy||!c.written;
  const sent=plan.sent,out=el('div','',root);
  if(sent?.classUrl){const p=el('p','',out);el('span','Your class: ',p);const a=el('a','Open it in Little Monsters ↗',p);a.href=sent.classUrl;a.target=sent.classUrl.startsWith('/cockpit/')?'_top':'_blank';a.rel='noopener';
    el('span',' · sent '+new Date(sent.at).toLocaleString(),p,'hint');}
  else if(sent)el('p','Sent to Little Monsters '+new Date(sent.at).toLocaleString()+'.',out,'hint');
  if(sent)progress(sent.progressUrl||lmProgressUrl(endpoint)).then(text=>{if(!text)return;el('p','Little Monsters: '+text+'.',out);
    const label=document.getElementById('techProgressLabel');if(label&&!/Little Monsters/.test(label.textContent))label.textContent+=' · Little Monsters: '+text;});
  lm.onclick=async()=>{
    lm.disabled=true;err.textContent='';line.textContent='Looking for Little Monsters…';
    try{
      const found=await findAction();
      if(!found){line.textContent='';err.textContent='Little Monsters isn’t installed or is too old to take a study package.';return;}
      line.textContent='Sending your study package to Little Monsters…';
      const answer=await send(endpoint,found);
      const classUrl=localPath(answer.classUrl||answer.url||answer.link),progressUrl=localPath(answer.progressUrl)||lmProgressUrl(endpoint);
      await json(endpoint+'/study/sent',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({classUrl,classId:typeof answer.classId==='string'?answer.classId:typeof answer.classId==='number'?String(answer.classId):null,progressUrl})});
      line.textContent=answer.message||'Your class is ready in Little Monsters.';reload();
    }catch(e){line.textContent='';err.textContent='Little Monsters did not take the package: '+e.message;}
    finally{lm.disabled=false;}
  };
}
window.CareerInterviewStudy={render,findAction,progress};
})();
