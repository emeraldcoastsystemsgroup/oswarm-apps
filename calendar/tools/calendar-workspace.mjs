import { changeBody, openEventView, saveChange } from './calendar-event-view.mjs';
const READ_TIMEOUT_MS = 30000;
const CHANGE_TIMEOUT_MS = 45000;
export const dateKey=d=>`${d.getFullYear().toString().padStart(4,'0')}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
export function monthWindow(date){const first=new Date(date.getFullYear(),date.getMonth(),1),last=new Date(date.getFullYear(),date.getMonth()+1,0);return {from:dateKey(first),to:dateKey(last)};}
export function localInstant(value){const m=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);if(!m)throw Error('Enter a local date and time.');const n=m.slice(1).map(Number),d=new Date(0);d.setFullYear(n[0],n[1]-1,n[2]);d.setHours(n[3],n[4],0,0);if(dateKey(d)!==value.slice(0,10)||d.getHours()!==n[3]||d.getMinutes()!==n[4])throw Error('That local time does not exist in your time zone.');return d.toISOString();}
export function findDayOverlaps(events){
 const timed=(events||[]).filter(e=>!e.allDay&&e.start&&e.end).map(e=>({title:String(e.title||'(untitled)'),startMs:Date.parse(e.start),endMs:Date.parse(e.end)})).filter(e=>Number.isFinite(e.startMs)&&Number.isFinite(e.endMs)&&e.endMs>e.startMs).sort((a,b)=>a.startMs-b.startMs||a.endMs-b.endMs);
 const out=[];
 for(let i=0;i<timed.length;i++){for(let j=i+1;j<timed.length;j++){if(timed[j].startMs>=timed[i].endMs)break;const mins=Math.max(1,Math.round((Math.min(timed[i].endMs,timed[j].endMs)-Math.max(timed[i].startMs,timed[j].startMs))/60000));out.push({a:timed[i].title,b:timed[j].title,minutes:mins});}}
 return out;
}
function element(tag,text,cls){const e=document.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e;}

/** One queue for the whole page: a layer's history entry is pushed only once every Back a closing layer asked for has landed. */
let settling=Promise.resolve();
/**
 * @description A layer the browser's Back closes (DS-39): opening it adds one history entry; Back closes it; closing it
 *   another way takes the entry back off. Entries are pushed only after every pending Back of this page has landed, so a
 *   Back still in flight from the layer that just closed can never take the next layer's entry (and leave the page).
 * @param {{isOpen:Function,close:Function}} layer - Whether the layer is open, and how to close it without touching history.
 * @returns {{opened:Function,closed:Function}} opened() after it opens; closed() after it closes, resolving once the entry is gone.
 */
export function backCloses(layer){
 let state='none',ticket=0;
 window.addEventListener('popstate',()=>{if(state!=='pushed')return;state='none';if(layer.isOpen())layer.close();});
 return{opened(){if(state!=='none')return;state='pushing';const mine=++ticket;settling.then(()=>{if(state!=='pushing'||mine!==ticket)return;if(!layer.isOpen()){state='none';return;}try{history.pushState({calendarLayer:true},'');state='pushed';}catch(_){state='none';}});},
  closed(){if(state==='pushing'){state='none';return settling;}if(state!=='pushed')return settling;state='none';
   const gone=new Promise(resolve=>{let timer=0;const done=()=>{clearTimeout(timer);window.removeEventListener('popstate',done);resolve();};window.addEventListener('popstate',done);timer=setTimeout(done,600);try{history.back();}catch(_){done();}});
   settling=settling.then(()=>gone);return gone;}};
}

/**
 * @description An in-page confirmation (DS-30: never window.confirm): a modal dialog that names what will happen and offers
 *   Cancel and the action. Escape, Cancel, a tap on the backdrop and the browser's Back all answer no.
 * @param {Document} doc - The page.
 * @param {{title:string,text?:string,action:string,destructive?:boolean,dismiss?:string}} ask - The question, one sentence, the action's word, and the word that answers no.
 * @returns {Promise<boolean>} true only when the person pressed the action.
 */
export function confirmInPage(doc,{title,text,action,destructive=false,dismiss='Cancel'}){
 return chooseInPage(doc,{title,text,dismiss,choices:[{label:action,value:true,primary:!destructive,destructive}]}).then(v=>v===true);
}

/**
 * @description An in-page question with several answers (a repeating meeting: this one or all of them; a meeting with guests:
 *   tell them or not), the way the leading calendar products ask. Escape, the dismiss button, a tap on the backdrop and Back
 *   answer null.
 * @param {Document} doc - The page.
 * @param {{title:string,text?:string,dismiss?:string,choices:Array<{label:string,value:*,primary?:boolean,destructive?:boolean}>}} ask - The question and its answers.
 * @returns {Promise<*>} The chosen answer's value, or null.
 */
export function chooseInPage(doc,{title,text,choices,dismiss='Back'}){
 const dialog=element('dialog',null,'calendar-confirm'),heading=element('h2',title),body=text?element('p',text):null,row=element('div',null,'calendar-confirm-actions');
 dialog.setAttribute('data-no-glass','');dialog.setAttribute('data-ds-sheet','');
 const cancel=element('button',dismiss,'calendar-tertiary');cancel.type='button';dialog.setAttribute('aria-labelledby',(heading.id='calendar-confirm-'+Math.random().toString(36).slice(2)));
 const buttons=choices.map(c=>{const b=element('button',c.label,c.destructive?'calendar-destructive':c.primary?'calendar-primary':'');b.type='button';return b;});
 row.append(cancel,...buttons);dialog.append(heading,...(body?[body]:[]),row);doc.body.append(dialog);
 return new Promise(resolve=>{
  let answered=false;const history=backCloses({isOpen:()=>dialog.open,close:()=>finish(null,true)});
  function finish(value,fromBack){if(answered)return;answered=true;if(dialog.open)dialog.close();const gone=fromBack?Promise.resolve():history.closed();dialog.remove();gone.then(()=>resolve(value));}
  cancel.onclick=()=>finish(null);buttons.forEach((b,i)=>{b.onclick=()=>finish(choices[i].value);});
  dialog.addEventListener('cancel',e=>{e.preventDefault();finish(null);});dialog.addEventListener('click',e=>{if(e.target===dialog)finish(null);});
  dialog.showModal();history.opened();cancel.focus({preventScroll:true});
 });
}

/**
 * @description The More menu of the calendar row: a button that opens a top-layer, opaque menu (popover), anchored under
 *   it and kept on screen. A choice, an outside tap, Escape and Back close it.
 * @param {Document} doc - The page.
 * @param {Array<{label:string,run?:Function,href?:string,meta?:Function}>} items - The menu rows, in order.
 * @returns {{button:HTMLButtonElement,menu:HTMLElement,refresh:Function}} The trigger to place in the row, the menu, and a refresh of the rows' meta lines.
 */
function moreMenu(doc,items){
 const button=element('button','⋯','calendar-more');button.type='button';button.setAttribute('aria-label','More');button.setAttribute('aria-haspopup','menu');button.setAttribute('aria-expanded','false');
 const menu=element('div',null,'calendar-menu');menu.id='calendar-more-menu';menu.setAttribute('role','menu');menu.setAttribute('popover','auto');menu.setAttribute('data-no-glass','');button.setAttribute('aria-controls',menu.id);
 const metas=[];
 for(const item of items){
  const row=item.href?element('a',null,'calendar-menu-item'):element('button',null,'calendar-menu-item');row.setAttribute('role','menuitem');
  if(item.id)row.id=item.id;
  row.append(element('span',item.label,'calendar-menu-label'));
  if(item.meta){const meta=element('span','','calendar-menu-meta');row.append(meta);metas.push(()=>{meta.textContent=item.meta()||'';meta.hidden=!meta.textContent;});}
  if(item.href){
   const applyHref=()=>{row.href=typeof item.href==='function'?item.href():item.href;};
   applyHref();if(typeof item.href==='function')metas.push(applyHref);
   if(item.download)row.setAttribute('download',item.download);else{row.target='_blank';row.rel='noopener';}
   row.addEventListener('click',()=>menu.hidePopover());
  }
  else{row.type='button';row.addEventListener('click',()=>{menu.hidePopover();settled.then(item.run);});}
  menu.append(row);
 }
 const history=backCloses({isOpen:()=>menu.matches(':popover-open'),close:()=>menu.hidePopover()});let settled=Promise.resolve();
 function place(){const r=button.getBoundingClientRect(),w=menu.offsetWidth,h=menu.offsetHeight;let left=Math.min(r.right-w,innerWidth-w-8);left=Math.max(8,left);let top=r.bottom+4;if(top+h>innerHeight-8)top=Math.max(8,r.top-h-4);menu.style.left=left+'px';menu.style.top=top+'px';}
 // The history entry is added in the press itself, so a Back right after the menu appears closes it instead of leaving.
 button.addEventListener('click',()=>{for(const m of metas)m();menu.togglePopover();if(menu.matches(':popover-open'))history.opened();});
 // beforetoggle runs inside hidePopover(), so a chosen row waits for its history entry to go before it opens a layer of its own.
 menu.addEventListener('beforetoggle',e=>{if(e.newState==='closed')settled=history.closed();});
 menu.addEventListener('toggle',e=>{const open=e.newState==='open';button.setAttribute('aria-expanded',String(open));if(open){place();history.opened();menu.querySelector('.calendar-menu-item')?.focus({preventScroll:true});}});
 doc.body.append(menu);
 return{button,menu,refresh(){for(const m of metas)m();}};
}

/**
 * @description Mount the personal calendar into a host element.
 * @param {HTMLElement} host - Where the calendar draws (the page's #personalCalendar section).
 * @param {{menu?:Array<{label:string,run?:Function,href?:string}>}} [options] - Extra More-menu rows the page adds after the calendar's own.
 * @returns {{refresh:Function,destroy:Function}} Re-read the month, or take the calendar down.
 */
export function createCalendarWorkspace(host,options={}){
 const zone=Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC';let month=new Date(),selected=dateKey(month),data=null,generation=0,controller=null,dead=false;
 host.classList.add('calendar-workspace');
 const toolbar=element('div',null,'calendar-toolbar'),heading=element('h2'),previous=element('button','‹','calendar-icon'),today=element('button','Today'),next=element('button','›','calendar-icon');
 previous.setAttribute('aria-label','Previous month');next.setAttribute('aria-label','Next month');for(const b of [previous,today,next])b.type='button';
 const status=element('p',null,'calendar-status');status.setAttribute('role','status');const coverage={text:'',google:''},body=element('div',null,'calendar-body'),grid=element('div',null,'calendar-grid'),agenda=element('section',null,'calendar-agenda');
 grid.setAttribute('aria-label','Month calendar');body.setAttribute('data-ds-work','');body.append(grid,agenda);
 // The status line, and Undo beside it after a change or a cancellation that can be put back.
 const undo=element('button','Undo','calendar-tertiary calendar-undo'),notice=element('div',null,'calendar-notice');undo.type='button';undo.hidden=true;notice.append(status,undo);
 const say=(text,back,undone)=>{status.textContent=text;undo.hidden=!back;undo.onclick=back?async()=>{undo.disabled=true;try{await back();await refresh();say(undone||'Undone.');changed();}catch(e){say(e.message);}finally{undo.disabled=false;}}:null;};
 // The add form: the same fields and rules as before, in a sheet (phone) or dialog (desktop) the one primary opens.
 const sheet=element('dialog',null,'calendar-sheet'),sheetHead=element('div',null,'calendar-sheet-head'),sheetTitle=element('h2','New event'),done=element('button','Cancel','calendar-tertiary'),form=element('form');
 sheet.setAttribute('data-no-glass','');sheet.setAttribute('data-ds-sheet','');
 sheet.setAttribute('aria-labelledby',(sheetTitle.id='calendar-new-title'));done.type='button';sheetHead.append(sheetTitle,done);sheet.append(element('span',null,'calendar-handle'),sheetHead,form);
 const inputs={};for(const [name,label,type,max] of [['title','Title','text',120],['allDay','All day','checkbox'],['start','Start','datetime-local'],['end','End (exclusive for all-day events)','datetime-local'],['location','Location','text',200],['notes','Notes','text',2000]]){const l=element('label',label,'calendar-field'+(type==='checkbox'?' calendar-check':'')),input=element('input');input.name=name;input.type=type;if(max)input.maxLength=max;if(['title','start'].includes(name))input.required=true;l.append(input);form.append(l);inputs[name]=input;}
 const save=element('button','Save event','calendar-primary');save.type='submit';const formStatus=element('p',null,'calendar-form-status');formStatus.setAttribute('role','alert');
 form.append(element('p',`Times use ${zone}. Events stay in Open Swarm; they are not written to Google.`,'calendar-meta'),formStatus,save);
 const add=element('button','+ New event','calendar-new calendar-primary');add.type='button';add.setAttribute('data-ds-primary','');
 const sheetHistory=backCloses({isOpen:()=>sheet.open,close:()=>closeSheet(true)});
 function openSheet(){if(sheet.open)return;formStatus.textContent='';if(!inputs.start.value&&!inputs.allDay.checked)inputs.start.value=selected+'T09:00';sheet.showModal();add.hidden=true;reportInset?.();sheetHistory.opened();inputs.title.focus({preventScroll:true});}
 function openSheetWith(prefill){if(sheet.open)return;leaveEdit();form.reset();inputs.allDay.checked=false;inputs.start.type=inputs.end.type='datetime-local';inputs.start.value=prefill?.startLocal||'';inputs.end.value=prefill?.endLocal||'';openSheet();}
 function closeSheet(fromBack=false){if(save.disabled)return;if(sheet.open)sheet.close();leaveEdit();add.hidden=false;reportInset?.();if(!fromBack)sheetHistory.closed();}
 add.onclick=openSheet;done.onclick=()=>closeSheet();sheet.addEventListener('cancel',e=>{e.preventDefault();closeSheet();});sheet.addEventListener('click',e=>{if(e.target===sheet)closeSheet();});
 const request=async(path,options={})=>{
  const abort=new AbortController(),cancel=()=>abort.abort();let timedOut=false;
  if(options.signal?.aborted)abort.abort();else options.signal?.addEventListener('abort',cancel,{once:true});
  const isRead=!options.method||options.method==='GET';
  const timer=setTimeout(()=>{timedOut=true;abort.abort();},isRead?READ_TIMEOUT_MS:CHANGE_TIMEOUT_MS);
  try{const r=await fetch('/api/calendar'+path,{credentials:'same-origin',cache:'no-store',...options,signal:abort.signal});const j=await r.json().catch(e=>{if(abort.signal.aborted)throw e;return {};});if(!r.ok)throw Error(j.error||`Calendar request refused (HTTP ${r.status}).`);return j;}
  catch(e){if(timedOut)throw Error('Calendar request timed out. Reload to check current saved data before retrying a change.');throw e;}
  finally{clearTimeout(timer);options.signal?.removeEventListener('abort',cancel);}
 };
 const changed=()=>host.dispatchEvent(new CustomEvent('calendar:changed',{bubbles:true}));
 async function syncGoogle(){
  const yes=await confirmInPage(document,{title:'Sync Google events?',text:'Your calendar reads Google Calendar each time it opens. Sync saves a copy of your primary Google calendar for the next 30 days, up to 250 events, with only their titles, times and links: meeting briefs read it, and the calendar shows it when Google does not answer. Who is coming and what an event says stay in Google.',action:'Sync'});
  if(!yes)return;say('Syncing your primary calendar…');
  try{const j=await request('/sync',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({confirm:true})});await refresh();say(`${j.count??0} events saved from Google.`);changed();}catch(e){say(e.message);}
 }
 const exportIcsHref=()=>'/api/calendar/events/export.ics?'+new URLSearchParams({...monthWindow(month),tz:zone});
 const exportCsvHref=()=>'/api/calendar/events/export.csv?'+new URLSearchParams({...monthWindow(month),tz:zone});
 const exportJsonHref=()=>'/api/calendar/events/export.json?'+new URLSearchParams({...monthWindow(month),tz:zone});
 const exportMdHref=()=>'/api/calendar/events/export.md?'+new URLSearchParams({...monthWindow(month),tz:zone});
 const menu=moreMenu(document,[
  {id:'calFindFreeSlots',label:'Find open time',run:async()=>{const {openFreeSlotsDialog}=await import('./calendar-free-slots.mjs');openFreeSlotsDialog(document,{zone,element,layer:backCloses,request:(...a)=>request(...a),selected,onSchedule:openSheetWith});}},
  {id:'calMonthSummary',label:'Month summary & export',run:async()=>{const {openSummaryDialog}=await import('./calendar-summary-dialog.mjs');openSummaryDialog(document,{zone,element,layer:backCloses,request:(...a)=>request(...a),window:monthWindow(month),onSelectDay:day=>{selected=day;draw();}});}},
  {label:'Sync Google events',run:syncGoogle,meta:()=>coverage.text},
  {id:'calExportIcs',label:'Export month (.ics)',href:exportIcsHref,download:'calendar.ics',meta:()=>`${monthWindow(month).from} to ${monthWindow(month).to}`},
  {id:'calExportCsv',label:'Export month (.csv)',href:exportCsvHref,download:'calendar.csv',meta:()=>`${monthWindow(month).from} to ${monthWindow(month).to}`},
  {id:'calExportJson',label:'Export month (.json)',href:exportJsonHref,download:'calendar.json',meta:()=>`${monthWindow(month).from} to ${monthWindow(month).to}`},
  {id:'calExportMd',label:'Export month (.md)',href:exportMdHref,download:'calendar.md',meta:()=>`${monthWindow(month).from} to ${monthWindow(month).to}`},
  {label:'Manage Google connection',href:'/utilities',meta:()=>coverage.google},
  ...(options.menu||[]),
 ]);
 toolbar.append(previous,today,next,heading,menu.button);
 // The event view's helpers: the same requests, asks and status line as the rest of the page.
 const viewCtx={zone,element,clockOf:ev=>clockOf(ev),request:(...a)=>request(...a),choose:ask=>chooseInPage(document,ask),confirm:ask=>confirmInPage(document,ask),layer:backCloses,
  edit:(ev,meeting)=>openEdit(ev,meeting),run:async work=>{try{return await work();}catch(e){say(e.message);return null;}},done:async(text,back,undone)=>{await refresh();say(text,back,undone);changed();}};
 host.replaceChildren(toolbar,notice,body,add,sheet);
 function dayEvents(day){return (data?.events||[]).filter(e=>e.firstDay<=day&&e.lastDay>=day);}
 function clockOf(ev){const at=v=>new Date(v).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short',timeZone:zone});return (ev.allDay?'All day':at(ev.start))+(ev.end?' → '+(ev.allDay?ev.end:at(ev.end)):'');}
 // Edit: the New event form, filled in from the event (and, for Google, the meeting as just read), saving only what changed.
 let editing=null;const pad=n=>String(n).padStart(2,'0');
 const fieldOf=(value,allDay)=>{if(!value)return '';if(allDay)return String(value).slice(0,10);const d=new Date(value);return `${dateKey(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;};
 function formNow(){const allDay=inputs.allDay.checked;return{title:inputs.title.value.trim(),allDay,start:allDay?inputs.start.value:localInstant(inputs.start.value),end:inputs.end.value?(allDay?inputs.end.value:localInstant(inputs.end.value)):undefined,location:inputs.location.value.trim(),notes:inputs.notes.value.trim()};}
 function openEdit(ev,meeting){
  if(sheet.open)return;const source=meeting||ev,allDay=Boolean(source.allDay);editing={ev,meeting};sheetTitle.textContent='Edit event';save.textContent='Save changes';formStatus.textContent='';
  inputs.allDay.checked=allDay;for(const key of ['start','end'])inputs[key].type=allDay?'date':'datetime-local';
  inputs.title.value=source.title||'';inputs.start.value=fieldOf(source.start,allDay);inputs.end.value=fieldOf(source.end,allDay);inputs.location.value=source.location||'';inputs.notes.value=source.notes||'';
  editing.was=formNow();sheet.showModal();add.hidden=true;reportInset?.();sheetHistory.opened();inputs.title.focus({preventScroll:true});
 }
 function leaveEdit(){if(!editing)return;editing=null;form.reset();inputs.start.type=inputs.end.type='datetime-local';sheetTitle.textContent='New event';save.textContent='Save event';}
 function drawAgenda(){const when=new Date(selected+'T12:00:00'),title=element('h3',when.toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric'}));title.setAttribute('aria-label',when.toLocaleDateString(undefined,{dateStyle:'full'}));agenda.replaceChildren(title);const events=dayEvents(selected);const overlaps=findDayOverlaps(events);if(overlaps.length){const summary=overlaps.map(o=>`${o.a} overlaps ${o.b} (${o.minutes} min)`).join('; ');const banner=element('p',`${overlaps.length} scheduling ${overlaps.length===1?'conflict':'conflicts'}: ${summary}`,'calendar-conflict-banner');banner.setAttribute('role','note');agenda.append(banner);}if(!events.length)agenda.append(element('p',data?'No events.':'Not read yet.','calendar-empty'));for(const ev of events){const row=element('article',null,'calendar-event '+ev.source),text=element('button',null,'calendar-event-text calendar-event-open'),title=element('strong',ev.title);text.type='button';text.setAttribute('aria-label','Open '+ev.title);text.onclick=()=>openEventView(document,ev,viewCtx);text.append(title,element('span',`${ev.source==='oshal'?'Open Swarm':ev.calendar?`Google · ${ev.calendar}`:'Google'} · ${clockOf(ev)}`,'calendar-event-line'));if(ev.location)text.append(element('span',ev.location,'calendar-event-line'));if(ev.notes)text.append(element('span',ev.notes,'calendar-event-line'));row.append(text);if(ev.source!=='oshal'){try{const url=new URL(ev.url);if(url.protocol==='https:'&&url.hostname==='calendar.google.com'&&!url.username&&!url.password){const a=element('a','Open in Google Calendar');a.href=url.href;a.target='_blank';a.rel='noopener';row.append(a);}}catch(_){}}agenda.append(row);}}
 function draw(){heading.textContent=month.toLocaleDateString(undefined,{month:'long',year:'numeric'});grid.replaceChildren();for(const name of ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'])grid.append(element('div',name,'calendar-weekday'));const w=monthWindow(month),first=new Date(w.from+'T12:00:00');for(let i=0;i<first.getDay();i++)grid.append(element('div',null,'calendar-blank'));for(let i=1;i<=Number(w.to.slice(-2));i++){const day=w.from.slice(0,8)+String(i).padStart(2,'0'),button=element('button',null,'calendar-day');button.type='button';button.dataset.day=day;const events=dayEvents(day);button.setAttribute('aria-label',day+(events.length?`, ${events.length} ${events.length===1?'event':'events'}`:''));button.setAttribute('aria-pressed',String(day===selected));if(day===dateKey(new Date()))button.setAttribute('aria-current','date');button.append(element('span',String(i),'calendar-day-number'));const chips=element('span',null,'calendar-chips'),dots=element('span',null,'calendar-dots');for(const ev of events.slice(0,3)){chips.append(element('span',ev.title,'calendar-chip '+ev.source));dots.append(element('span',null,'calendar-dot '+ev.source));}if(events.length>3)chips.append(element('span',`+${events.length-3} more`,'calendar-chip'));if(events.length)button.append(chips,dots);button.onclick=()=>{selected=day;draw();};grid.append(button);}drawAgenda();}
 async function refresh(){const ticket=++generation;controller?.abort();controller=new AbortController();data=null;host.dataset.state='loading';host.setAttribute('aria-busy','true');draw();say('');try{const w=monthWindow(month),j=await request('/events/agenda?'+new URLSearchParams({...w,tz:zone}),{signal:controller.signal});if(dead||ticket!==generation)return;data=j;host.dataset.state='ready';host.removeAttribute('aria-busy');say(j.partial?j.warnings.join(' '):'');coverage.text=j.snapshot.state==='missing'?'No copy saved yet':`Copy saved ${new Date(j.snapshot.syncedAt).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'})}`;coverage.google=j.google?.note||'';menu.refresh();draw();}catch(e){if(ticket===generation&&!dead&&e.name!=='AbortError'){host.dataset.state='error';host.removeAttribute('aria-busy');say(e.message);agenda.replaceChildren(element('p','Calendar could not be read. No empty calendar is assumed.','calendar-empty'));}}}
 function move(delta){month=new Date(month.getFullYear(),month.getMonth()+delta,1);selected=dateKey(month);refresh();}previous.onclick=()=>move(-1);next.onclick=()=>move(1);today.onclick=()=>{month=new Date();selected=dateKey(month);refresh();};
 inputs.allDay.onchange=()=>{for(const key of ['start','end']){inputs[key].value='';inputs[key].type=inputs.allDay.checked?'date':'datetime-local';}};
 form.onsubmit=async e=>{
  e.preventDefault();save.disabled=true;done.disabled=true;for(const input of Object.values(inputs))input.disabled=true;formStatus.textContent='';
  const label=save.textContent;
  save.textContent=editing?'Saving changes…':'Saving event…';
  function finishSave(){
   save.textContent=label;
   save.disabled=false;done.disabled=false;
   for(const input of Object.values(inputs))input.disabled=false;
  }
  if(editing){const {ev,meeting,was}=editing;let finished=false;
   try{const body=changeBody(ev,meeting,was,formNow(),zone);finished=body?await saveChange(viewCtx,ev,meeting,body):true;}catch(error){formStatus.textContent=error.message;}
   finally{finishSave();}
   if(finished)closeSheet();return;}
  const navigation=generation;let saved=false;
  try{const allDay=inputs.allDay.checked,start=allDay?inputs.start.value:localInstant(inputs.start.value),end=inputs.end.value?(allDay?inputs.end.value:localInstant(inputs.end.value)):undefined;
   await request('/events',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({confirm:true,title:inputs.title.value,start,end,allDay,timeZone:allDay?undefined:zone,location:inputs.location.value,notes:inputs.notes.value})});
   saved=true;form.reset();inputs.start.type=inputs.end.type='datetime-local';
   if(generation===navigation){selected=allDay?start:dateKey(new Date(start));month=new Date(selected+'T12:00:00');}
  }catch(error){formStatus.textContent=error.message;}
  finally{finishSave();}
  if(saved){closeSheet();await refresh();say('Event saved in Open Swarm.');changed();}
 };
 // The shell's assistant button rests above --oshal-app-bottom-inset (the contract the shared editor and Create Home use), so
 // the page reports New event's top edge and the button sits above it instead of on it; cleared when the page goes away.
 const outer=(()=>{try{return window.parent!==window&&window.frameElement?{html:window.parent.document.documentElement,frame:window.frameElement}:null;}catch(_){return null;}})();
 function reportInset(){if(!outer)return;try{const box=add.getBoundingClientRect();if(add.hidden||!box.height){outer.html.style.removeProperty('--oshal-app-bottom-inset');return;}outer.html.style.setProperty('--oshal-app-bottom-inset',Math.max(0,Math.round(window.parent.innerHeight-(outer.frame.getBoundingClientRect().top+box.top)+8))+'px');}catch(_){/* the Today page went away */}}
 const clearInset=()=>{try{outer?.html.style.removeProperty('--oshal-app-bottom-inset');}catch(_){/* gone */}};
 reportInset();window.addEventListener('resize',reportInset);window.addEventListener('pagehide',clearInset);
 refresh();return{refresh,destroy(){dead=true;generation++;controller?.abort();menu.menu.remove();clearInset();host.replaceChildren();}};
}
