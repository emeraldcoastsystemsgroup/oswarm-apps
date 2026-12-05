/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.38 (the owner, 2026-12-04, on a job in Getting ready whose documents were prepared: "there is no path to submit them"; and: "i connected everything properly so there is a process problem"): what stands between a person and Fill it in on my Chrome, read in one place for the Send step and My jobs. His saved Job Apply computer named an entry his account no longer had (a computer that is set up again gets a new entry), so the action was not drawn and the page said No computer is connected while two were. standing() reads the kernel's answer (GET /api/apply-operator/workers, as CareerSubmit.workers() gives it): ready on the chosen computer; choose, with every connected computer that can fill in a form, when the saved choice is gone, not connected or not able, or when none was made and several can; none, with why in words. A kernel that answers the reason selected_apply_device_gone is taken at its word, and no reason, known or not, is ever read as no computer being connected. choose() saves the person's own pick with the kernel's PUT, the request Job Apply's Save device sends, and nothing else: Career never picks a computer for him. hold() reads Applications paused and lift() switches it off through Career's own POST /saved-answers with the revision just read. mount() is the panel above the jobs on My jobs.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.40 (the owner's design, 2026-12-04: the page says which computer Career applies from, and he can change it there): line() is the line Career applies from <computer name> with Change computer, for a computer that is ready. Pressed, it lists the person's connected computers and no others: the one in use, one Use button for each other that can fill in a form, and why for each connected one that cannot; Keep <name> closes the list. Use saves with choose(), the kernel's own PUT /api/apply-operator/workers that Job Apply's Save device sends, and nothing else. standing() also names the ready computer's id. mount() draws the line on the page that asks for it (My jobs' Getting ready) and reads the kernel again when Change computer is pressed.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Career 1.81.0: platformLabel() and labelOf() format each computer with its known platform as "<hostname>, your <Platform> computer" (Windows, Linux, Mac) and fall back to "<hostname>" (or "Your computer") when platform is absent or unknown, across standing(), options(), reason(), line(), and mount().
 * 4 | maintainer@emeraldcoastsystemsgroup.com | Career 1.81.2: read Submitted choice and record contact from GET /saved-answers in hold()/lift(), and add saveContact(values, postingId) posting to POST /apply-contact so missing or edited name/email updates career_db.json via engine edit and queues regeneration.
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
 /** Change computer, when no other connected computer of the person's can fill in a form. */
 const NO_OTHER='No other computer of yours that can fill in a form is connected right now. Start Open Swarm Orbit on the one you want, then press Change computer again.';
 const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const idOf=worker=>String(worker?.id||worker?.clientId||'');
 const PLATFORMS={windows:'Windows',win32:'Windows',linux:'Linux',darwin:'Mac',macos:'Mac',mac:'Mac'};
 /** @description Plain system name for a kernel worker platform, or '' when absent or unknown. @param {string|null|undefined} platform @returns {string} */
 function platformLabel(platform){return PLATFORMS[String(platform||'').trim().toLowerCase()]||'';}
 /** @description How Career names one of the person's computers: "<hostname>, your <Platform> computer" when known, else "<hostname>" (or "Your computer"). @param {object} worker @returns {string} */
 function labelOf(worker){
  const host=String(worker?.hostname||'').trim(),sys=platformLabel(worker?.platform);
  if(!host)return sys?`Your ${sys} computer`:'Your computer';
  return sys?`${host}, your ${sys} computer`:host;
 }
 /** @description Whether a computer can fill in a form now: an Orbit computer, connected with control on, whose Chrome add-on takes applications. @param {object} worker @returns {boolean} */
 const able=worker=>!!worker&&worker.kind==='orbit'&&worker.available===true&&Array.isArray(worker.features)&&worker.features.includes(FEATURE);
 /**
  * @description Why one of the person's computers cannot fill in a form now, as the kernel's row says it, or '' when it can.
  * @param {object} worker A row of GET /api/apply-operator/workers. @returns {string}
  */
 function reason(worker){
  const name=labelOf(worker);
  if(able(worker))return '';
  if(worker.kind!=='orbit')return `${name} cannot fill in a form in your own Chrome.`;
  if(worker.connected===false||(worker.connected!==true&&worker.available!==true))return `${name} is not connected right now.`;
  if(worker.canControl===false)return `${name} is connected, but Let Jarvis control this computer is off in Open Swarm Orbit there.`;
  if(Array.isArray(worker.tools)&&!worker.tools.includes('browser.control'))return `${name} is connected, but its Open Swarm Orbit is too old to fill in a form in Chrome.`;
  return `${name} is connected, but Chrome there is not linked to Open Swarm Orbit right now. Open Chrome on it with the Orbit Browser add-on turned on and up to date.`;
 }
 /** @description The computers the person can pick, each with the words of its button. @param {object[]} workers @returns {{id:string,name:string}[]} */
 function options(workers){
  return workers.filter(able).map(worker=>({id:idOf(worker),name:labelOf(worker)}));
 }
 /**
  * @description Where Fill it in on my Chrome stands for this person. ready: it runs on `name`. choose: the person picks
  * one of `options` (a saved choice that is gone, not connected or not able; or none saved and several able). none: no
  * computer can, and `why` says it ('' for a person who has no computer at all and never chose one, as before).
  * unread: the kernel did not answer. `picked` says whether the person saved a choice (one that is gone counts). Career never picks: with a saved choice only that computer counts. Whatever
  * reason the kernel gives for a chosen computer that cannot be used, known to Career or not, the person gets the choice.
  * @param {object|null} availability CareerSubmit.workers().
  * @returns {{state:'ready'|'choose'|'none'|'unread',id?:string,name:string,why:string,options:{id:string,name:string}[],picked:boolean}} id: the ready computer.
  */
 function standing(availability){
  if(!availability||availability.unread)return {state:'unread',name:'',why:'',options:[],picked:false};
  const all=Array.isArray(availability.workers)?availability.workers:[],can=options(all);
  const pick=(why,name='')=>({state:can.length?'choose':'none',name,why,options:can,picked:true});
  // A kernel that tells a choice that is gone from one that is not connected says so itself; an older one is read by the id.
  if(availability.reason===GONE_REASON)return pick(GONE);
  if(availability.selectionConfigured&&availability.selectedDeviceId){
   const chosen=all.find(worker=>idOf(worker)===String(availability.selectedDeviceId));
   if(able(chosen))return {state:'ready',id:idOf(chosen),name:labelOf(chosen),why:'',options:can,picked:true};
   // The kernel names a chosen device it still lists; one it names that is not among these computers is not an Orbit computer.
   const listed=chosen||(availability.selectedDeviceName?{kind:'other',hostname:availability.selectedDeviceName}:null);
   return pick(listed?reason(listed):GONE,listed?labelOf(listed):'');
  }
  if(can.length===1)return {state:'ready',id:can[0].id,name:can[0].name,why:'',options:can,picked:false};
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
  * @description The line that names the computer Career applies from, with Change computer. While `changing`, the
  * person's connected computers stand under it instead of the button: the one in use, one Use button for each other
  * that can fill in a form, and why for each connected one that cannot; a computer that is not connected is not
  * listed. Keep closes the list. Nothing here saves: Use is the page's own press (choose()). '' unless one is ready.
  * @param {object} found standing(). @param {object|null} availability CareerSubmit.workers().
  * @param {{id:string,change:string,use:(option:object)=>string,keep:string}} wire The id of the line, and the
  *   attributes of Change computer, of a Use button and of Keep on the page that draws it. @param {boolean} changing
  * @returns {string} Markup.
  */
 function line(found,availability,wire,changing){
  if(found.state!=='ready')return '';
  const head=`<p class="hint" id="${wire.id}">Career applies from <b>${esc(found.name)}</b></p>`;
  if(!changing)return `${head}<div class="actions"><button type="button" class="btn quiet" ${wire.change}>Change computer</button></div>`;
  const all=Array.isArray(availability?.workers)?availability.workers:[],others=found.options.filter(option=>option.id!==found.id);
  const cannot=all.filter(worker=>worker.kind==='orbit'&&worker.connected===true&&!able(worker)).map(reason);
  const rows=[`<li><b>${esc(found.name)}</b>: Career applies from this one now.</li>`,...others.map(option=>`<li><button type="button" class="btn" ${wire.use(option)}>Use ${esc(option.name)}</button></li>`),...cannot.map(why=>`<li>${esc(why)}</li>`)].join('');
  const none=others.length?'':`<p class="hint">${NO_OTHER}</p>`;
  return `${head}<div class="ready-change" id="${wire.id}List" role="group" aria-label="Your connected computers"><p>Your connected computers</p><ul>${rows}</ul>${none}<div class="actions"><button type="button" class="btn quiet" ${wire.keep}>Keep ${esc(found.name)}</button></div></div>`;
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
 /**
  * @description What step 3 · Send reads of the person's Saved answers and record contact: Applications paused (on, since),
  * the Submit choice (submit), and stored name/email (contact).
  * @param {object} saved GET or POST /saved-answers. @returns {{on:boolean,since:string|null,submit:string,contact:{name:string,email:string}}}
  */
 const view=saved=>({on:saved?.paused?.on===true,since:saved?.paused?.on===true&&typeof saved.paused.since==='string'?saved.paused.since:null,
  submit:saved?.flags?.submit==='submit-after-approval'?'submit-after-approval':'stop-before-submit',
  contact:{name:typeof saved?.contact?.name==='string'?saved.contact.name:'',email:typeof saved?.contact?.email==='string'?saved.contact.email:''}});
 /** @description Saved answers and contact state as Career's routes say now. @returns {Promise<object>} */
 async function hold(){return view(await window.CareerSubmit.request('/saved-answers'));}
 /**
  * @description Save name/email onto career_db.json via POST /apply-contact and queue document regeneration for `postingId` when changed.
  * @param {{name?:string,email?:string}} values @param {number} [postingId] @returns {Promise<object>}
  */
 async function saveContact(values,postingId){
  const body={...(Number.isSafeInteger(Number(postingId))&&Number(postingId)>0?{postingId:Number(postingId)}:{}),...(values||{})};
  const res=await window.CareerSubmit.request('/apply-contact',body);
  return {...res,hold:res?.hold?view(res.hold):null};
 }
 /**
  * @description Switch Applications paused off: the person's own press, sent as the Saved answers switch sends it, with the
  * revision read just before. It starts nothing. @returns {Promise<{on:boolean,since:string|null}>} The switch after it.
  */
 async function lift(){
  const saved=await window.CareerSubmit.request('/saved-answers');
  if(saved.paused?.on!==true)return view(saved);
  return view(await window.CareerSubmit.request('/saved-answers',{revision:saved.revision,paused:{on:false}}));
 }
 /** @description What a page says while Applications paused is on. @param {{since:string|null}} paused @returns {string} */
 function pausedWords(paused){
  const at=paused?.since?new Date(paused.since):null,day=at&&!Number.isNaN(at.getTime())?at.toLocaleDateString(undefined,{month:'short',day:'numeric'}):'';
  return `You paused all applications${day?' on '+day:''}. Career starts no application until you turn the pause off.`;
 }
 /** What a page says once the person lifted the pause. */
 const LIFTED='The pause is off. Career starts only what you approve.';
 /**
  * @description The panel above the jobs on My jobs: shown while the person must pick a computer, or the one they
  * chose cannot fill in a form and Career can say why (a person who never chose one is told on the Send step, not here);
  * and, where the page asks for it (`line`, on Getting ready), while a computer is ready: the line that names it, with
  * Change computer. Use saves the pick; Check again and Change computer read the kernel again.
  * @param {HTMLElement} host The panel. @param {{say:(text:string,error?:boolean)=>void,onChange:(found:object,availability:object|null)=>void,line?:boolean}} deps
  * @returns {{refresh:()=>Promise<void>,standing:()=>object}}
  */
 function mount(host,deps){
  let found=standing(null),latest=null,acting=false,changing=false;
  const use=option=>`data-ready-use="${esc(option.id)}" data-ready-name="${esc(option.name)}"`;
  const draw=()=>{
   const pick=found.state==='choose'||(found.state==='none'&&!!found.why&&found.picked),named=deps.line===true&&found.state==='ready';host.hidden=!(pick||named);
   host.innerHTML=pick?`<h2 id="applyReadyTitle">${found.state==='choose'?'Choose the computer Career applies from':'Career cannot fill in a form on your Chrome right now'}</h2>${choice(found,{id:'applyReadyWhy',use,again:'data-ready-again'})}`
    :named?line(found,latest,{id:'applyReadyFrom',change:'data-ready-change',use,keep:'data-ready-keep'},changing):'';
   // The panel is named by its heading while it has one, and by its own words while it is only the line.
   if(named&&!pick){host.removeAttribute('aria-labelledby');host.setAttribute('aria-label','The computer Career applies from');}
   else{host.removeAttribute('aria-label');host.setAttribute('aria-labelledby','applyReadyTitle');}
  };
  const take=availability=>{latest=availability;found=standing(availability);if(found.state!=='ready')changing=false;draw();deps.onChange(found,availability);};
  const refresh=async()=>take(await window.CareerSubmit.workers().catch(()=>({available:false,unread:true})));
  host.addEventListener('click',async event=>{
   const button=event.target.closest('button');if(!button||acting)return;
   if(!['data-ready-use','data-ready-again','data-ready-change','data-ready-keep'].some(name=>button.hasAttribute(name)))return;
   if(button.hasAttribute('data-ready-keep')){changing=false;draw();return;}
   acting=true;host.querySelectorAll('button').forEach(one=>{one.disabled=true;});
   try{
    if(button.hasAttribute('data-ready-again')){await refresh();return;}
    // Change computer lists the computers as the kernel has them now, not as they were when the page opened.
    if(button.hasAttribute('data-ready-change')){changing=true;await refresh();return;}
    const name=button.dataset.readyName;changing=false;take(await choose(button.dataset.readyUse));
    deps.say(found.state==='ready'?`Career applies from ${found.name||name} now.`:'Your Job Apply computer was saved.');
   }catch(error){deps.say(error.message,true);draw();}
   finally{acting=false;}
  });
  void refresh();
  return {refresh,standing:()=>found};
 }
 window.CareerApplyReady={GONE,SEVERAL,OFFLINE,LIFTED,NO_OTHER,platformLabel,labelOf,able,reason,standing,choice,line,choose,hold,lift,saveContact,pausedWords,mount};
})();
