(function(root){
  'use strict';
  async function post(url,body){
    const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    const result=await response.json();
    if(!response.ok||result.ok===false) throw new Error(result.error||('HTTP '+response.status));
    return result;
  }
  function requestId(){return typeof crypto!=='undefined'&&crypto.randomUUID?crypto.randomUUID():Date.now()+'-'+Math.random().toString(36).slice(2);}
  async function favorite(id,value){return post('/api/career-hunter/jobs/'+id+'/status',{favorite:value});}
  async function prepare(id,documents,options){return post('/api/career-hunter/jobs/'+id+'/generate',
    {documents,requestId:requestId(),...(options||{})});}
  async function save(id){
    await favorite(id,true);
    try{return {...await prepare(id,false),saved:true};}
    catch(error){return {saved:true,error:error.message};}
  }
  async function promote(id,options){
    return post('/api/career-hunter/jobs/'+id+'/status',{status:'promoted',favorite:true});
  }
  /* UX audit: these screens became stages of the Job Board; their links open the board on that stage. */
  const MERGED_INTO_BOARD={'career-submissions':'career-board','career-application-status':'career-board','career-approvals':'career-board','career-mobile':'career-board'};
  function navigate(tool,href){
    if(root.parent===root){root.location.href=href;return;}
    if(tool==='career-approvals')href='/api/career-hunter/board-native?view=approve';
    let target=MERGED_INTO_BOARD[tool]||tool;
    try{
      // Groups qualify borrowed surfaces; a standalone Career workspace keeps
      // the short name. Use the admitted rail instead of guessing its front door.
      const member='career-hunter--'+tool;
      if([...root.parent.document.querySelectorAll('[data-view]')].some(node=>node.getAttribute('data-view')==='tool-'+member))target=member;
    }catch(_){/* A different-origin host can still support the short-name contract. */}
    const query=new URL(href,root.location.href).searchParams;query.delete('v');
    root.parent.postMessage({type:'app-navigate',tool:target,...(query.size?{query:query.toString()}:{})},root.location.origin);
  }
  function poll(id,idempotency,update){
    let attempts=0,stopped=false,timer;
    const tick=async()=>{
      if(stopped)return;
      try{
        const response=await fetch('/api/career-hunter/jobs/'+id);
        if(!response.ok)throw new Error('HTTP '+response.status);
        const {job}=await response.json();
        if(job?.board?.requestId===idempotency&&job.board.completedAt){stopped=true;update(job);return;}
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
  function message(reason){
    if(reason==='already_submitted')return 'This job is recorded as submitted. Its submission documents are read-only.';
    if(reason==='preparation_failed')return 'Document generation failed. Use Regenerate to try again.';
    if(['experience_selection_invalid','experience_selection_changed','experience_unavailable'].includes(reason))return 'Your other experience changed or could not be loaded. Reopen preparation and select its current entries.';
    if(reason==='model_identity_unavailable')return 'The scoring configuration could not be verified. Retry when the Career service is available.';
    if(reason==='model_identity_mismatch')return 'The scoring model changed during this request. Please retry to use the current configuration.';
    return ({profile_too_large_for_scoring:'The saved career profile is too large for one scoring request. Preparation stopped without changing your profile.',job_details_unavailable:'Employer details could not be loaded. Open the posting and retry when it is available.',job_context_too_large:'The employer description is too large to prepare in one request. Open the original posting to review it.',job_context_unavailable:'Saved employer details could not be verified. Open the original posting and retry.',job_context_limit_reached:'Saved job detail storage is full. Older details expire automatically; please try again later.',resume_required:'Upload your résumé to prepare this application.',posting_not_found:'This posting is no longer available.',score_unavailable:'Scoring is unavailable. Please retry.',already_submitted:'This application is already submitted.',renderer_unavailable:'The PDF renderer is unavailable. Please check Settings.'})[reason]||'Could not prepare the documents. Please retry.';}
  function openApplication(id,tracked=false,step){const query=new URLSearchParams({view:tracked?'status':'queue',application:String(id)});if(step)query.set('step',step);navigate(tracked?'career-application-status':'career-submissions','/api/career-hunter/board-native?'+query);}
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
  root.CareerJobActions={favorite,prepare,save,promote,navigate,openApplication,poll,monitor,message,announce,announced,employerUrl};
})(typeof window==='undefined'?globalThis:window);
