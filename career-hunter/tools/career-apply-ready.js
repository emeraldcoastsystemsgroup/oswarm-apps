/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.38 (the owner, 2026-12-04, on a job in Getting ready whose documents were prepared: "there is no path to submit them"; and: "i connected everything properly so there is a process problem"): what stands between a person and Fill it in on my Chrome, read in one place for the Send step and My jobs. His saved Job Apply computer named an entry his account no longer had (a computer that is set up again gets a new entry), so the action was not drawn and the page said No computer is connected while two were. standing() reads the kernel's answer (GET /api/apply-operator/workers, as CareerSubmit.workers() gives it): ready on the chosen computer; choose, with every connected computer that can fill in a form, when the saved choice is gone, not connected or not able, or when none was made and several can; none, with why in words. A kernel that answers the reason selected_apply_device_gone is taken at its word, and no reason, known or not, is ever read as no computer being connected. choose() saves the person's own pick with the kernel's PUT, the request Job Apply's Save device sends, and nothing else: Career never picks a computer for him. hold() reads Applications paused and lift() switches it off through Career's own POST /saved-answers with the revision just read. mount() is the panel above the jobs on My jobs.
 */
(()=>{'use strict';
 const WORKERS='/api/apply-operator/workers',FEATURE='browser-apply';
 /** The kernel's reason for a saved choice that names none of the person's present devices. */
 const GONE_REASON='selected_apply_device_gone';
 /** A saved choice that names none of the person's computers. */
 const GONE='The computer you chose for applying is no longer on your account. A computer that was set up again is listed as a new one.';
 /** No choice saved, the person has computers, and none of them is connected. */
 const OFFLINE='None of your computers is connected right now. Start Open Swarm Orbit on the computer you apply from, then press Check again.';
 /** No choice saved, and more than one computer could be used: the person says which. */
 const SEVERAL='More than one of your computers can fill in a form.';
 const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const idOf=worker=>String(worker?.id||worker?.clientId||'');
 const nameOf=worker=>String(worker?.hostname||'').trim()||'Your computer';
 /** @description Whether a computer can fill in a form now: an Orbit computer, connected with control on, whose Chrome add-on takes applications. @param {object} worker @returns {boolean} */
 const able=worker=>!!worker&&worker.kind==='orbit'&&worker.available===true&&Array.isArray(worker.features)&&worker.features.includes(FEATURE);
 /**
  * @description Why one of the person's computers cannot fill in a form now, as the kernel's row says it, or '' when it can.
  * @param {object} worker A row of GET /api/apply-operator/workers. @returns {string}
  */
 function reason(worker){
  const name=nameOf(worker);
  if(able(worker))return '';
  if(worker.kind!=='orbit')return `${name} cannot fill in a form in your own Chrome.`;
  if(worker.connected===false||(worker.connected!==true&&worker.available!==true))return `${name} is not connected right now.`;
  if(worker.canControl===false)return `${name} is connected, but Let Jarvis control this computer is off in Open Swarm Orbit there.`;
  if(Array.isArray(worker.tools)&&!worker.tools.includes('browser.control'))return `${name} is connected, but its Open Swarm Orbit is too old to fill in a form in Chrome.`;
  return `${name} is connected, but Chrome there is not linked to Open Swarm Orbit right now. Open Chrome on it with the Orbit Browser add-on turned on and up to date.`;
 }
 /** @description The computers the person can pick, each with the words of its button (the system is added when two share a name). @param {object[]} workers @returns {{id:string,name:string}[]} */
 function options(workers){
  const can=workers.filter(able),twice=name=>can.filter(worker=>nameOf(worker)===name).length>1;
  return can.map(worker=>({id:idOf(worker),name:nameOf(worker)+(twice(nameOf(worker))&&worker.platform?` (${worker.platform})`:'')}));
 }
 /**
  * @description Where Fill it in on my Chrome stands for this person. ready: it runs on `name`. choose: the person picks
  * one of `options` (a saved choice that is gone, not connected or not able; or none saved and several able). none: no
  * computer can, and `why` says it ('' for a person who has no computer at all and never chose one, as before).
  * unread: the kernel did not answer. `picked` says whether the person saved a choice (one that is gone counts). Career never picks: with a saved choice only that computer counts. Whatever
  * reason the kernel gives for a chosen computer that cannot be used, known to Career or not, the person gets the choice.
  * @param {object|null} availability CareerSubmit.workers().
  * @returns {{state:'ready'|'choose'|'none'|'unread',name:string,why:string,options:{id:string,name:string}[],picked:boolean}}
  */
 function standing(availability){
  if(!availability||availability.unread)return {state:'unread',name:'',why:'',options:[],picked:false};
  const all=Array.isArray(availability.workers)?availability.workers:[],can=options(all);
  const pick=(why,name='')=>({state:can.length?'choose':'none',name,why,options:can,picked:true});
  // A kernel that tells a choice that is gone from one that is not connected says so itself; an older one is read by the id.
  if(availability.reason===GONE_REASON)return pick(GONE);
  if(availability.selectionConfigured&&availability.selectedDeviceId){
   const chosen=all.find(worker=>idOf(worker)===String(availability.selectedDeviceId));
   if(able(chosen))return {state:'ready',name:nameOf(chosen),why:'',options:can,picked:true};
   // The kernel names a chosen device it still lists; one it names that is not among these computers is not an Orbit computer.
   const listed=chosen||(availability.selectedDeviceName?{kind:'other',hostname:availability.selectedDeviceName}:null);
   return pick(listed?reason(listed):GONE,listed?nameOf(listed):'');
  }
  if(can.length===1)return {state:'ready',name:can[0].name,why:'',options:can,picked:false};
  if(can.length>1)return {state:'choose',name:'',why:SEVERAL,options:can,picked:false};
  const orbits=all.filter(worker=>worker.kind==='orbit'),connected=orbits.find(worker=>worker.connected===true||worker.available===true);
  return {state:'none',name:'',why:connected?reason(connected):orbits.length?OFFLINE:'',options:[],picked:false};
 }
 /**
  * @description The words and buttons of a standing that is not ready: why, then one Use button for each computer the
  * person can pick (filled when it is the only one), or Check again when none can.
  * @param {object} found standing(). @param {{id:string,use:(option:object)=>string,again:string}} wire The id of the why
  *   line, and the attributes of a Use button and of Check again on the page that draws it. @returns {string} Markup.
  */
 function choice(found,wire){
  const one=found.options.length===1,buttons=found.options.map(option=>`<button type="button" class="btn${one?' primary':''}" ${wire.use(option)}>Use ${esc(option.name)}</button>`).join('');
  const lead=found.state==='choose'?`<p class="hint">${one?'Career can fill it in on the one that is connected now.':'Choose the one Career fills forms in on.'} Career keeps it as your Job Apply computer until you change it.</p>`:'';
  return `<p id="${wire.id}">${esc(found.why)}</p>${lead}<div class="actions">${buttons||`<button type="button" class="btn" ${wire.again}>Check again</button>`}</div>`;
 }
 /**
  * @description Save the computer the person picked as their Job Apply computer: the kernel's own PUT, which refuses a
  * computer that is not theirs or cannot apply, then the kernel's answer read again. Nothing else is written.
  * @param {string} deviceId The picked computer. @returns {Promise<object>} CareerSubmit.workers() after the save.
  */
 async function choose(deviceId){
  let response;
  try{response=await fetch(WORKERS,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({deviceId:String(deviceId)}),cache:'no-store'});}
  catch{throw Error('Connection interrupted. Your Job Apply computer was not changed.');}
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw Error((typeof data.detail==='string'&&data.detail)||(typeof data.error==='string'&&data.error)||'Career could not save that computer (HTTP '+response.status+'). Nothing was changed.');
  return window.CareerSubmit.workers();
 }
 const view=paused=>({on:paused?.on===true,since:paused?.on===true&&typeof paused.since==='string'?paused.since:null});
 /** @description Applications paused as Career's routes say it now. @returns {Promise<{on:boolean,since:string|null}>} */
 async function hold(){return view((await window.CareerSubmit.request('/apply-batch')).paused);}
 /**
  * @description Switch Applications paused off: the person's own press, sent as the Saved answers switch sends it, with the
  * revision read just before. It starts nothing. @returns {Promise<{on:boolean,since:string|null}>} The switch after it.
  */
 async function lift(){
  const saved=await window.CareerSubmit.request('/saved-answers');
  if(saved.paused?.on!==true)return view(saved.paused);
  return view((await window.CareerSubmit.request('/saved-answers',{revision:saved.revision,paused:{on:false}})).paused);
 }
 /** @description What a page says while Applications paused is on. @param {{since:string|null}} paused @returns {string} */
 function pausedWords(paused){
  const at=paused?.since?new Date(paused.since):null,day=at&&!Number.isNaN(at.getTime())?at.toLocaleDateString(undefined,{month:'short',day:'numeric'}):'';
  return `You paused all applications${day?' on '+day:''}. Career starts no application until you turn the pause off.`;
 }
 /** What a page says once the person lifted the pause. */
 const LIFTED='The pause is off. Career starts only what you approve.';
 /**
  * @description The panel above the jobs on My jobs: shown only while the person must pick a computer, or the one they
  * chose cannot fill in a form and Career can say why (a person who never chose one is told on the Send step, not here). Use saves the pick; Check again reads the kernel again.
  * @param {HTMLElement} host The panel. @param {{say:(text:string,error?:boolean)=>void,onChange:(found:object,availability:object|null)=>void}} deps
  * @returns {{refresh:()=>Promise<void>,standing:()=>object}}
  */
 function mount(host,deps){
  let found=standing(null),acting=false;
  const draw=()=>{
   const show=found.state==='choose'||(found.state==='none'&&!!found.why&&found.picked);host.hidden=!show;
   host.innerHTML=show?`<h2 id="applyReadyTitle">${found.state==='choose'?'Choose the computer Career applies from':'Career cannot fill in a form on your Chrome right now'}</h2>${choice(found,{id:'applyReadyWhy',use:option=>`data-ready-use="${esc(option.id)}" data-ready-name="${esc(option.name)}"`,again:'data-ready-again'})}`:'';
  };
  const take=availability=>{found=standing(availability);draw();deps.onChange(found,availability);};
  const refresh=async()=>take(await window.CareerSubmit.workers().catch(()=>({available:false,unread:true})));
  host.addEventListener('click',async event=>{
   const button=event.target.closest('button');if(!button||acting)return;
   if(!button.hasAttribute('data-ready-use')&&!button.hasAttribute('data-ready-again'))return;
   acting=true;host.querySelectorAll('button').forEach(one=>{one.disabled=true;});
   try{
    if(button.hasAttribute('data-ready-again')){await refresh();return;}
    const name=button.dataset.readyName;take(await choose(button.dataset.readyUse));
    deps.say(found.state==='ready'?`Career applies from ${name} now.`:'Your Job Apply computer was saved.');
   }catch(error){deps.say(error.message,true);draw();}
   finally{acting=false;}
  });
  void refresh();
  return {refresh,standing:()=>found};
 }
 window.CareerApplyReady={GONE,SEVERAL,OFFLINE,LIFTED,able,reason,standing,choice,choose,hold,lift,pausedWords,mount};
})();
