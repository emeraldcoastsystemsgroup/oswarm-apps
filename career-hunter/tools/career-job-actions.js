/** CHANGE LOG
 * 32 | maintainer@emeraldcoastsystemsgroup.com | 1.82.5: replace blocking `archiveInFlight` gate with a 60ms micro-batch timer (`flushArchiveMicroBatch`) so rapid Delete/Archive clicks land in `CareerPendingWrites` (`localStorage`) within 60ms without piling up in transient RAM, and add `batchStatus(updates)` + `dismissFast(ids)` + non-blocking `fast` outbox handoff on personal-row writes.
 * 31 | maintainer@emeraldcoastsystemsgroup.com | 1.82.0: support `options.documents` on `openApplication()` (`?documents=1`) so opening a completed/submitted application from Table view expands its read-only Submitted documents preview immediately.
 * 23 | maintainer@emeraldcoastsystemsgroup.com | 1.69.0: a link that names the Mobile screen (career-mobile) opens the Job Board on New matches (?view=matches), where its swipe deck is the phone layout now; it opened the board on Saved. Guard: tests/career-match-deck-page.test.mjs.
 * 21 | maintainer@emeraldcoastsystemsgroup.com | 1.68.6 (Roger, 2026-11-16, Torch Technologies on My jobs): detailsNeeded(job) is also false once the job has a description (the posting sheet read it from the employer's posting, or the person pasted one); a job with no description reads as before. A list row carries no description, so rows are unchanged. Guard: tests/career-job-details-sheet-browser.test.mjs.
 * 22 | maintainer@emeraldcoastsystemsgroup.com | 1.68.20: qualify member tool names (`career-hunter--<tool>`) inside the native experience shell when hosted under the intelligent-career group (iframe data-hosted-app, parent ?app=intelligent-career, or CareerFrame cache) even when parent.document has no legacy [data-view] ribbon nodes, and navigate directly inside #tool-frame when carrying query params so post-edit return to 2 · Review documents never lands on My jobs or fails silently.
 * 20 | maintainer@emeraldcoastsystemsgroup.com | 1.66.1 (Lane VER15, 2026-11-15): DETAILS_NEEDED, the words for a job Career could not read, ends with what to do after pasting: "… paste it in Prepare application, step 1 · Tailor, and generate your résumé and cover letter there." (lib/career-pasted-details.js NEEDED says the same). Guard: tests/career-paste-details-unmarked.test.mjs.
 * 19 | maintainer@emeraldcoastsystemsgroup.com | 1.66.0 (Roger, 2026-11-15: "make the user get the position details and paste them before generating the resume"): job_details_unavailable (and the route's job_details_needed) say what to do: open the job's posting, copy the job description and paste it in Prepare application, step 1 · Tailor. pasted_details_invalid says the pasted text was not used and the bounds. detailsNeeded(job) tells a page that Career could not read the job. Guard: tests/career-paste-details-phone.test.mjs.
 * 18 | maintainer@emeraldcoastsystemsgroup.com | 1.65.0 (Roger, production 2026-11-14: "The PDF renderer is unavailable. Please check Settings.."; the server had no Chrome to make the PDF, and Career's Settings page has nothing a person can set about it): the renderer_unavailable message says what is true and what the person can do: this server cannot make PDF documents right now, it is a fault on the server, tell whoever runs it and try again once it is fixed. It names no page. Words only; the reason code and every other message are unchanged. Guard: tests/career-preparation-notice.test.mjs.
 * 17 | maintainer@emeraldcoastsystemsgroup.com | 1.61.3 (Roger, 2026-11-14, in Intelligent Career: "The application did not open. Use Open application to try again."): Prepare application, Open application and the approvals link open inside an application group. Their old screens became stages of the Job Board on 2026-11-06, and navigate() looked for a group's member screen only under the old name (career-hunter--career-submissions), which no group lists any more, so it asked the shell for the bare career-board, the shell ignored a name the group never registered, and the 10 s wait ended in that message on every press. The member name of the Job Board is looked up too. Guard: tests/career-open-application-in-group.test.mjs, against the real intelligent-career toolbar.
 * 13 | maintainer@emeraldcoastsystemsgroup.com | Review of 1.55.0, item 2: employerUrl() answers a job's address only when it parses as an http: or https: address, and '' otherwise. A job is read from a source, so its address can be any text; a page that makes a link of it asks here first, so a script or data address is never something a person can press. The entry below was numbered 11 twice when two branches met and is 12 now. Guard: tests/career-apply-by-hand.test.mjs.
 * 12 | maintainer@emeraldcoastsystemsgroup.com | Judge's report 2026-11-11, change 9 (say each move out loud): a move that ends with opening another page is said on the page it opens. announce() keeps the one line for this tab for a few seconds and announced() hands it over once, so "Getting ready: Office Manager at Acme." is read on the application page the press opened.
 * 10 | maintainer@emeraldcoastsystemsgroup.com | Judge's report 2026-11-11, change 5: résumé carries its accents in the lines a person reads.
 * 9 | maintainer@emeraldcoastsystemsgroup.com | UX audit 2026-11-06: Prepare & submit, Application status, Approvals and Mobile left the menu as Job Board stages, so a link naming one of them opens the Job Board on that stage (Approvals through ?view=approve) instead of asking the shell for a screen it no longer has.
 * 8 | maintainer@emeraldcoastsystemsgroup.com | Turning a job on names no spending figure; its cap is set on the Jobs screen.
 * 6 | maintainer@emeraldcoastsystemsgroup.com | Resolve the registered member-qualified Career screen in an application group before sending stage or queue navigation.
 * 7 | maintainer@emeraldcoastsystemsgroup.com | Explain the submitted-packet regeneration refusal separately from an unsuccessful draft generation.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | Queue promotion without automatically generating documents; expose explicit generation as the next step.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | Distinguish unavailable scoring configuration from a model change during the request.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Explain employer-detail verification, supported size and storage refusals when preparation stops.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Explain when employer details are unavailable before document preparation.
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Share explicit owner-only save, star, score and document-queue actions between open search and the job board; never submit an application from these preparation actions.
 * 11 | maintainer@emeraldcoastsystemsgroup.com | Judge's report 2026-11-11, changes 4, 12, 13 and 14: one name for each page. Two messages name a page as it is now called: other experience (was Additional experience) and Settings (was Career Settings). Words only. Guard: tests/career-page-names.test.mjs.
 * 14 | maintainer@emeraldcoastsystemsgroup.com | Explain exact native writer-busy refusals without hiding saved acknowledgements, changing scoring or retrying a mutation.
 * 16 | maintainer@emeraldcoastsystemsgroup.com | Bound preparation writes and admitted-parent opens; uncertain writes require an explicit read before retry, without a navigation fallback.
 * 15 | maintainer@emeraldcoastsystemsgroup.com | Save acknowledges only its favorite write; fit checks and document preparation stay explicit existing actions.
 * 24 | maintainer@emeraldcoastsystemsgroup.com | Lane CAREER-CONCURRENT (Roger, 2026-11-25: "when im batch running resumes and trying to look for jobs i cant post them .. hit save... ect.."): batch.promote and batch.prepare are promote and prepare sent as batch work (careerBatch), for My jobs' bulk queue: tools/career-pending-writes.js makes a person's own Save, status and Generate wait while a résumé is written and save by themselves, and batch work keeps its own waiting instead. Prepare application's 15-second deadline for an unanswered promotion stops once the door says the promotion is waiting to save (careerWaiting), so a promotion pressed during a résumé lands instead of being cancelled. Guard: tests/career-concurrent-writes.test.mjs.
 * 25 | maintainer@emeraldcoastsystemsgroup.com | A résumé the packet writer refused because it did not match the person's record (reason resume_record_mismatch, the engine's role_truth check) says so and what to do: "The résumé Career wrote did not match your record, so Career did not save it. Use Regenerate to write it again."
 * 30 | maintainer@emeraldcoastsystemsgroup.com | 1.82.0: add `markGenerating`, `clearGenerating`, `activeGeneration(id, job)`, and `formatDuration(startedAt, nowMs)` so Saved rows and the application screen display live background generation state and elapsed duration seamlessly across tabs.
 * 29 | maintainer@emeraldcoastsystemsgroup.com | 1.82.0: add coalescing batch queue on `archive(ids, outcome)` so rapid delete clicks coalesce without dropping or stalling, add `regenerateOne(id)` for 1-click document regeneration preserving personal-project / Other experience choices (falling back to `/regenerate` queue if a generation is already running), forward `fetchInit` on `prepare()` for `careerWaiting` async handoff, and add `hasPendingGenerate(id)`.
 * 28 | maintainer@emeraldcoastsystemsgroup.com | 1.82.0: add `markApplied(id)` helper on `CareerJobActions` (and `batch.markApplied`) so Table, List, and Failed views can mark any job submitted in one click.
 * 27 | maintainer@emeraldcoastsystemsgroup.com | 1.81.5: add `pin(id, value)` helper on `CareerJobActions` to pin or unpin jobs to the top of lists across status changes via `POST /jobs/:id/status`.
 * 26 | maintainer@emeraldcoastsystemsgroup.com | Career 1.80.38 (see career-job-lists.js 36): openApplication takes options.fill, carried to the job's page as fill=1, for the Fill it in on my Chrome button of a row on My jobs. The page opens the approval of the exact packet only when nothing holds it, and starts nothing.
 */
(function(root){
  'use strict';
  async function post(url,body,options){
    const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),...(options||{})});
    const result=await response.json();
    if(!response.ok||result.ok===false){
      const busy=response.status===409&&result.error==='career_run_in_progress';
      const error=Error(busy?'Career is working on your account. Try saving again when it finishes.':result.error||('HTTP '+response.status));
      error.status=response.status;error.code=busy?result.error:result.code;error.careerRunInProgress=busy;throw error;
    }
    return result;
  }
  function postOptimistic(url,body,options){
    const opts=options||{},{fast,onError,careerWaiting,...rest}=opts;
    if(!fast)return post(url,body,{careerCoalesce:true,...rest,...(careerWaiting?{careerWaiting}:{})});
    return new Promise((resolve,reject)=>{
      let settled=false;
      const onQueued=()=>{
        if(typeof careerWaiting==='function'){try{careerWaiting();}catch(_){}}
        if(settled)return;
        settled=true;resolve({ok:true,queued:true});
      };
      post(url,body,{...rest,careerCoalesce:true,careerFireAndForget:true,careerWaiting:onQueued})
        .then(res=>{if(!settled){settled=true;resolve(res);}})
        .catch(err=>{
          if(!settled){settled=true;reject(err);}
          else if(typeof onError==='function'){try{onError(err);}catch(_){}}
        });
    });
  }
  function requestId(){return typeof crypto!=='undefined'&&crypto.randomUUID?crypto.randomUUID():Date.now()+'-'+Math.random().toString(36).slice(2);}
  async function favorite(id,value,options){return postOptimistic('/api/career-hunter/jobs/'+id+'/status',{favorite:value},options);}
  async function pin(id,value=true,options){return postOptimistic('/api/career-hunter/jobs/'+id+'/status',{pinned:Boolean(value)},options);}
  async function markApplied(id,options){return postOptimistic('/api/career-hunter/jobs/'+id+'/status',{status:'applied'},options);}
  async function batchStatus(updates,options){
    const list=(Array.isArray(updates)?updates:[]).filter(u=>u&&Number.isSafeInteger(Number(u.id??u.postingId))&&Number(u.id??u.postingId)>0);
    if(!list.length)return {ok:true,updated:0,results:[]};
    return postOptimistic('/api/career-hunter/jobs/status-batch',{updates:list},options);
  }
  function dismissFast(ids,options={}){
    const list=(Array.isArray(ids)?ids:[ids]).map(Number).filter(n=>Number.isSafeInteger(n)&&n>0);
    if(!list.length)return Promise.resolve({ok:true,updated:0});
    if(list.length===1&&!options?.forceBatch){
      return postOptimistic('/api/career-hunter/jobs/'+list[0]+'/status',{status:'dismissed',favorite:false},{...options,fast:true});
    }
    return batchStatus(list.map(id=>({id,status:'dismissed',favorite:false})),{...options,fast:true});
  }
  let archiveTimer=null,archiveWaiters=[];
  function flushArchiveMicroBatch(){
    if(!archiveWaiters.length)return;
    const batch=archiveWaiters;archiveWaiters=[];
    const byOutcome=new Map();
    for(const item of batch){
      const key=item.outcome||'';
      if(!byOutcome.has(key))byOutcome.set(key,{ids:new Set(),waiters:[]});
      const bucket=byOutcome.get(key);
      for(const id of item.ids)bucket.ids.add(id);
      bucket.waiters.push(item);
    }
    for(const [outcome,bucket] of byOutcome){
      const allFast=bucket.waiters.every(w=>w.fast===true);
      let notified=false;
      const onQueued=()=>{
        if(notified)return;notified=true;
        for(const w of bucket.waiters){
          if(typeof w.careerWaiting==='function'){try{w.careerWaiting();}catch(_){}}
          if(w.fast&&!w.settled){w.settled=true;w.resolve({ok:true,queued:true});}
        }
      };
      post('/api/career-hunter/history/archive',{postingIds:[...bucket.ids],...(outcome?{outcome}:{})},{careerCoalesce:true,...(allFast?{careerFireAndForget:true}:{}),careerWaiting:onQueued})
        .then(res=>{for(const w of bucket.waiters)if(!w.settled){w.settled=true;w.resolve(res);}})
        .catch(err=>{
          for(const w of bucket.waiters){
            if(!w.settled){w.settled=true;w.reject(err);}
            else if(typeof w.onError==='function'){try{w.onError(err);}catch(_){}}
          }
        });
    }
  }
  function archive(ids,outcome='',options={}){
    const postingIds=(Array.isArray(ids)?ids:[ids]).map(Number).filter(n=>Number.isSafeInteger(n)&&n>0);
    if(!postingIds.length)return Promise.resolve({ok:true,archived:0});
    return new Promise((resolve,reject)=>{
      archiveWaiters.push({ids:postingIds,outcome:outcome||'',fast:options?.fast===true,careerWaiting:options?.careerWaiting,onError:options?.onError,settled:false,resolve,reject});
      if(archiveTimer===null){
        flushArchiveMicroBatch();
        archiveTimer=setTimeout(()=>{archiveTimer=null;flushArchiveMicroBatch();},60);
      }
    });
  }
  const ACTIVE_GEN_PREFIX='career-active-gen:v1:',ACTIVE_GEN_TTL=30*60*1000;
  function markGenerating(id,info={}){
    try{
      const st=root.localStorage;if(!st)return;
      const key=ACTIVE_GEN_PREFIX+Number(id),prev=JSON.parse(st.getItem(key)||'null');
      const prevAt=prev&&Date.now()-Date.parse(prev.startedAt||'')<ACTIVE_GEN_TTL?prev.startedAt:null;
      st.setItem(key,JSON.stringify({startedAt:info.startedAt||prevAt||new Date().toISOString(),state:info.state||'generating',requestId:info.requestId||prev?.requestId||null}));
    }catch(_){}
  }
  function clearGenerating(id){try{root.localStorage?.removeItem(ACTIVE_GEN_PREFIX+Number(id));}catch(_){}}
  function pendingGenerateEntry(id){
    try{
      const st=root.localStorage;if(!st)return null;
      const target='/api/career-hunter/jobs/'+Number(id)+'/generate',now=Date.now();
      for(let i=0;i<st.length;i+=1){
        const k=st.key(i);if(!k||!k.startsWith('career-pending-write:v1:'))continue;
        const entry=JSON.parse(st.getItem(k)||'null');
        if(entry&&entry.url===target&&now-Number(entry.at||0)<ACTIVE_GEN_TTL)return entry;
      }
    }catch(_){}
    return null;
  }
  function hasPendingGenerate(id){return Boolean(pendingGenerateEntry(id));}
  function activeGeneration(id,job){
    const num=Number(id??job?.id);if(!Number.isSafeInteger(num)||num<=0)return null;
    const srv=job?.generation_status;
    if(srv?.active)return srv;
    const board=job?.board||{},draft=board.generationDraft||{};
    if(draft.state==='requested'&&!(board.requestId===draft.requestId&&board.completedAt)){
      return {active:true,state:draft.documents===false?'scoring':'generating',startedAt:draft.requestedAt||board.updatedAt||null,requestId:draft.requestId||null};
    }
    const pending=pendingGenerateEntry(num);
    if(pending)return {active:true,state:'queued',startedAt:new Date(Number(pending.at)||Date.now()).toISOString()};
    try{
      const raw=JSON.parse(root.localStorage?.getItem(ACTIVE_GEN_PREFIX+num)||'null');
      if(raw&&raw.startedAt){
        const age=Date.now()-Date.parse(raw.startedAt);
        if(!(age>=0&&age<ACTIVE_GEN_TTL)||(board.phase==='failed'&&board.completedAt&&Date.parse(board.completedAt)>=Date.parse(raw.startedAt))||(board.phase==='ready'&&board.completedAt&&Date.parse(board.completedAt)>=Date.parse(raw.startedAt))){
          clearGenerating(num);return null;
        }
        return {active:true,state:raw.state||'generating',startedAt:raw.startedAt,requestId:raw.requestId||null};
      }
    }catch(_){}
    return null;
  }
  function formatDuration(startedAt,nowMs=Date.now()){
    const ms=typeof startedAt==='number'?startedAt:Date.parse(String(startedAt||''));
    if(!Number.isFinite(ms))return '';
    const sec=Math.max(0,Math.floor((nowMs-ms)/1000)),m=Math.floor(sec/60),s=sec%60;
    return m>0?`${m}m ${String(s).padStart(2,'0')}s`:`${s}s`;
  }
  async function regenerateOne(id){
    const reqId=requestId(),startedAt=new Date().toISOString();
    markGenerating(id,{startedAt,state:'generating',requestId:reqId});
    try{
      const out=await post('/api/career-hunter/jobs/'+id+'/generate',{documents:true,useSavedTailoring:true,requestId:reqId});
      markGenerating(id,{startedAt,state:out?.status==='queued'?'queued':'generating',requestId:out?.requestId||reqId});
      return out;
    }catch(error){
      if(!error.careerRunInProgress){clearGenerating(id);throw error;}
      const queued=await post('/api/career-hunter/regenerate',{jobs:[Number(id)],confirmed:true});
      markGenerating(id,{startedAt,state:'queued',requestId:reqId});
      try{
        const sRes=await fetch('/api/v1/agent/schedules',{cache:'no-store'});
        if(sRes.ok){
          const sched=((await sRes.json()).schedules||[]).find(s=>s.app==='career-hunter'&&s.name==='career-regenerate');
          if(sched?.id&&sched.status!=='active')await fetch('/api/v1/agent/schedules/'+encodeURIComponent(sched.id)+'/activate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({class:'person',configuration:{timeoutMs:60000}})});
        }
      }catch(_){/* schedule optional */}
      if(typeof root.dispatchEvent==='function'&&typeof CustomEvent==='function'){
        root.dispatchEvent(new CustomEvent('career-regenerate',{detail:{queue:queued.queue}}));
      }
      return {ok:true,status:'queued',queue:queued.queue};
    }
  }
  async function prepare(id,documents,options,fetchInit){
    const reqId=requestId(),startedAt=new Date().toISOString();
    if(documents!==false)markGenerating(id,{startedAt,state:'generating',requestId:reqId});
    try{
      const out=await post('/api/career-hunter/jobs/'+id+'/generate',{documents,requestId:reqId,...(options||{})},fetchInit);
      if(documents!==false)markGenerating(id,{startedAt,state:out?.status==='queued'?'queued':'generating',requestId:out?.requestId||reqId});
      return out;
    }catch(err){if(documents!==false&&!err?.careerRunInProgress)clearGenerating(id);throw err;}
  }
  async function save(id,options){
    await favorite(id,true,options);
    return {saved:true};
  }
  async function promote(id,extra){
    const controller=typeof AbortController==='function'?new AbortController():null;let timer;
    const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>{
      reject(Error('Could not confirm preparation. Check its saved state before trying again.'));controller?.abort();
    },15000);});
    // A promotion Career refused unrun because a résumé is being written waits to save (career-pending-writes.js): no deadline then.
    const waiting=()=>clearTimeout(timer);
    try{return await Promise.race([post('/api/career-hunter/jobs/'+id+'/status',{status:'promoted',favorite:true},{...(controller?{signal:controller.signal}:{}),careerWaiting:waiting,...(extra||{})}),deadline]);}
    finally{clearTimeout(timer);}
  }
  /** One explicit reconciliation read; a missing or refused record never permits another write. */
  async function preparation(id){
    const response=await fetch('/api/career-hunter/jobs/'+id,{cache:'no-store',signal:AbortSignal.timeout(8000)});
    if(!response.ok)throw Error('Could not check preparation (HTTP '+response.status+').');
    const {job}=await response.json();
    if(!job||Number(job.id)!==id||typeof job.status!=='string')throw Error('Could not check preparation: no saved job was returned.');
    return job;
  }
  /* UX audit 2026-11-06: these screens became stages of the Job Board; their links open the board on that stage. */
  const MERGED_INTO_BOARD={'career-submissions':'career-board','career-application-status':'career-board','career-approvals':'career-board','career-mobile':'career-board'};
  function hostedInGroup(){
    try{
      const hosted=root.frameElement?.getAttribute?.('data-hosted-app')||'';
      if(hosted)return hosted==='intelligent-career';
    }catch(_){}
    try{
      const params=new URLSearchParams(root.parent?.location?.search||'');
      const app=params.get('app')||params.get('profile')||'';
      if(app)return app==='intelligent-career';
    }catch(_){}
    try{
      const cached=JSON.parse(root.sessionStorage?.getItem?.('career-frame:v3')||'null');
      if(cached&&cached.app)return cached.app==='intelligent-career';
    }catch(_){}
    return false;
  }
  function navigate(tool,href,options){
    if(root.parent===root){root.location.href=href;return;}
    if(tool==='career-approvals')href='/api/career-hunter/board-native?view=approve';
    if(tool==='career-mobile')href='/api/career-hunter/board-native?view=matches';
    const query=new URL(href,root.location.href).searchParams;query.delete('v');
    try{
      if(root.frameElement?.id==='tool-frame'&&query.size&&String(href).startsWith('/api/career-hunter/')){
        root.location.href=href;return;
      }
    }catch(_){}
    let target=MERGED_INTO_BOARD[tool]||tool;
    let resolvedViaViews=false;
    try{
      // Groups qualify borrowed surfaces; a standalone Career workspace keeps
      // the short name. Use the admitted rail instead of guessing its front door.
      // A link that names a merged screen is looked up under the Job Board's member name too:
      // the group registers the screen it opens on, never the name the link used to carry.
      const views=new Set([...root.parent.document.querySelectorAll('[data-view]')].map(node=>node.getAttribute('data-view')));
      if(views.size){
        resolvedViaViews=true;
        const member=[tool,target].map(name=>'career-hunter--'+name).find(name=>views.has('tool-'+name));
        if(member)target=member;
      }
    }catch(_){/* A different-origin host can still support the short-name contract. */}
    if(!resolvedViaViews&&!target.startsWith('career-hunter--')&&hostedInGroup())target='career-hunter--'+target;
    const send=()=>root.parent.postMessage({type:'app-navigate',tool:target,...(query.size?{query:query.toString()}:{})},root.location.origin);
    if(!options?.wait){send();return;}
    // The shell admits the request itself. Only leaving this document proves that it opened.
    return new Promise((resolve,reject)=>{
      const leave=()=>{clearTimeout(timer);resolve();};
      const timer=setTimeout(()=>{root.removeEventListener('pagehide',leave);reject(Error('The application did not open. Use Open application to try again.'));},10000);
      root.addEventListener('pagehide',leave,{once:true});send();
    });
  }
  function poll(id,idempotency,update){
    let attempts=0,stopped=false,timer;
    const tick=async()=>{
      if(stopped)return;
      try{
        const response=await fetch('/api/career-hunter/jobs/'+id);
        if(!response.ok)throw new Error('HTTP '+response.status);
        const {job}=await response.json();
        if(job?.board?.requestId===idempotency&&job.board.completedAt){stopped=true;clearGenerating(id);update(job);return;}
      }catch(_){/* A read hiccup cannot turn queued work into a completed job. */}
      if(++attempts>=120){stopped=true;update(null);return;}
      timer=setTimeout(tick,3000);
    };
    timer=setTimeout(tick,1000);
    return ()=>{stopped=true;clearTimeout(timer);};
  }
  async function monitor(check){
    const response=await fetch('/api/v1/agent/schedules');
    if(!response.ok)throw Error('Could not read your monitoring schedule (HTTP '+response.status+').');
    const data=await response.json(),schedule=(data.schedules||[]).find(s=>s.app==='career-hunter'&&s.name==='career-application-updates');
    if(!schedule?.id)throw Error(schedule?.reason||'Application email schedule unavailable.');
    let active=schedule.status==='active';
    if(!active||check){await post('/api/v1/agent/schedules/'+schedule.id+'/activate',{class:'person',configuration:{timeoutMs:60000}});active=true;}
    if(check)await post('/api/v1/agent/schedules/'+schedule.id+'/trigger',{});
    const read=await fetch('/api/career-hunter/jobs/updates');
    if(!read.ok)throw Error('Could not read application email status (HTTP '+read.status+').');
    const mail=await read.json();
    return {active,mail};
  }
  /** The words for a job Career could not read; lib/career-pasted-details.js NEEDED says the same. */
  const DETAILS_NEEDED='Career could not read this job’s details, so it cannot check your fit or write a résumé for it yet. Open the job’s posting, copy the job description, paste it in Prepare application, step 1 · Tailor, and generate your résumé and cover letter there.';
  /** @description Whether the nightly pass marked this job as one Career could not read, it has no AI fit and still no description. @param {object} job @returns {boolean} */
  function detailsNeeded(job){return job?.fit_assessment?.kind==='needs-details'&&job.ai_fit_score==null&&!/\S/.test(String(job.description??''));}
  function message(reason){
    if(reason==='already_submitted')return 'This job is recorded as submitted. Its submission documents are read-only.';
    if(reason==='preparation_failed')return 'Document generation failed. Use Regenerate to try again.';
    if(reason==='resume_record_mismatch')return 'The résumé Career wrote did not match your record, so Career did not save it. Use Regenerate to write it again.';
    if(['experience_selection_invalid','experience_selection_changed','experience_unavailable'].includes(reason))return 'Your other experience changed or could not be loaded. Reopen preparation and select its current entries.';
    if(reason==='model_identity_unavailable')return 'The scoring configuration could not be verified. Retry when the Career service is available.';
    if(reason==='model_identity_mismatch')return 'The scoring model changed during this request. Please retry to use the current configuration.';
    return ({profile_too_large_for_scoring:'The saved career profile is too large for one scoring request. Preparation stopped without changing your profile.',job_details_unavailable:DETAILS_NEEDED,job_details_needed:DETAILS_NEEDED,pasted_details_invalid:'The pasted job description was not used. Paste between 200 and 20,000 characters of the job description.',job_context_too_large:'The employer description is too large to prepare in one request. Open the original posting to review it.',job_context_unavailable:'Saved employer details could not be verified. Open the original posting and retry.',job_context_limit_reached:'Saved job detail storage is full. Older details expire automatically; please try again later.',resume_required:'Upload your résumé to prepare this application.',posting_not_found:'This posting is no longer available.',score_unavailable:'Scoring is unavailable. Please retry.',already_submitted:'This application is already submitted.',renderer_unavailable:'This server cannot make PDF documents right now. It is a fault on the server, not something you can change: tell whoever runs it, and try again once it is fixed.'})[reason]||'Could not prepare the documents. Please retry.';}
  function openApplication(id,tracked=false,step,options){const query=new URLSearchParams({view:tracked?'status':'queue',application:String(id)});if(step)query.set('step',step);if(options?.fill)query.set('fill','1');if(options?.documents)query.set('documents','1');return navigate(tracked?'career-application-status':'career-submissions','/api/career-hunter/board-native?'+query,options);}
  const ANNOUNCE_KEY='career-move-line',ANNOUNCE_MS=20000;
  /** Keep one line about a job that just moved for the page this press is about to open. */
  function announce(text){try{if(text)root.sessionStorage.setItem(ANNOUNCE_KEY,JSON.stringify({text:String(text),at:Date.now()}));}catch(_){/* the move happened; only its line is lost */}}
  /** Hand over the kept line once, and only while it is still about the press that opened this page. */
  function announced(){
    try{
      const kept=JSON.parse(root.sessionStorage.getItem(ANNOUNCE_KEY)||'null');root.sessionStorage.removeItem(ANNOUNCE_KEY);
      return kept&&typeof kept.text==='string'&&Date.now()-Number(kept.at)<ANNOUNCE_MS?kept.text:'';
    }catch(_){return '';}
  }
  /**
   * @description A job's address as a link a person may follow: only an address that parses as http: or https:.
   * The parser decides, not the look of the first letters, so a scheme hidden behind spaces, tabs or capitals is still refused.
   * @param {*} value - The address the job carries (job.url), as its source gave it.
   * @returns {string} The parsed address, or '' when there is none or it is not a web address.
   */
  function employerUrl(value){
    if(typeof value!=='string'||!value.trim())return '';
    try{const url=new URL(value.trim());return url.protocol==='http:'||url.protocol==='https:'?url.href:'';}
    catch(_){return '';/* not an address at all */}
  }
  /** Promote and prepare as batch work: the queue that sends them waits on its own while Career is busy (career-bulk-queue.js). */
  const batch={promote:(id)=>promote(id,{careerBatch:true}),
    pin:(id,value=true)=>post('/api/career-hunter/jobs/'+id+'/status',{pinned:Boolean(value)},{careerBatch:true}),
    markApplied:(id)=>post('/api/career-hunter/jobs/'+id+'/status',{status:'applied'},{careerBatch:true}),
    batchStatus:(updates)=>post('/api/career-hunter/jobs/status-batch',{updates},{careerBatch:true}),
    archive:(ids,outcome='')=>post('/api/career-hunter/history/archive',{postingIds:(Array.isArray(ids)?ids:[ids]).map(Number),...(outcome?{outcome}:{})},{careerBatch:true}),
    prepare:(id,documents,options)=>post('/api/career-hunter/jobs/'+id+'/generate',{documents,requestId:requestId(),...(options||{})},{careerBatch:true})};
  root.CareerJobActions={favorite,pin,markApplied,batchStatus,dismissFast,archive,regenerateOne,prepare,markGenerating,clearGenerating,activeGeneration,formatDuration,hasPendingGenerate,save,promote,preparation,navigate,openApplication,poll,monitor,message,announce,announced,employerUrl,detailsNeeded,DETAILS_NEEDED,batch};
})(typeof window==='undefined'?globalThis:window);
