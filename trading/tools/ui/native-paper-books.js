/* CHANGE LOG
 * 8 | maintainer@emeraldcoastsystemsgroup.com | 1.62.11: Download report saves through the app's own GET attachment link once its receipt matches the shown report (inside the cockpit frame the Blob download saved nothing and said nothing); the page says the download was requested, or in words why it was not.
 * 7 | maintainer@emeraldcoastsystemsgroup.com | 1.53.5: allow assigning or clearing a saved portfolio strategy directly on each local paper account card and surface the active strategy name alongside simulated posture.
 * 6 | maintainer@emeraldcoastsystemsgroup.com | 1.51.1: the film panel's status line survives the redraw that replaced it after every pass, so the countdown and the final or refusal message reach the person; only one film loop runs at a time and its buttons read disabled meanwhile.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | 1.51.0: Film today's report / Film again repeat the pass until every account is filmed (one account per call), and the copy no longer names a studio engine: the films are made inside Trading.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | Report films: the OSHAL report tab lists and plays the per-account videos the studio engine renders, films on demand (Film today's report / Film again), sends the presenter clip to the studio once, and activates the daily report-video schedule beside the daily report.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Show every connected account’s real executions, recent history and coverage exceptions separately from simulated fills.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Pair reusable private presenter footage with the current report; keep archived audio muted and narration local.
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Local paper accounts and the private OSHAL report, including archive-before-reset and browser narration. No real-money controls.
 * 8 | maintainer@emeraldcoastsystemsgroup.com | Replace person-facing OSHAL product references with Open Swarm / plain app names (BRAND-4).
 */
const PAPER_START_UNIVERSE=['SPY','QQQ','IWM','EFA','DBC','GLD','IEF','BIL','XLE','XLV','XLF','MSFT'];
let LOCAL_REPORT=null,LOCAL_REPORT_SLIDE=0,LOCAL_PAPER_RESET=null;
function localPaperArchived(b){return b.archived===true||b.archived==='t';}
function localPaperFields(){return '<div style="display:flex;gap:12px;flex-wrap:wrap;margin:16px 0"><label>Account label <input id="lpLabel" value="Local paper account" maxlength="100"></label><label>Starting cash $ <input id="lpCash" type="number" min="1000" max="10000000" value="100000"></label><label>Strategy posture <select id="lpPosture"><option>balanced</option><option>conservative</option><option>active</option><option>aggressive</option></select></label><label style="flex:1;min-width:220px">Universe <input id="lpUniverse" style="width:100%" value="'+PAPER_START_UNIVERSE.join(', ')+'"></label></div>';}
function localPaperBody(){return {label:$('lpLabel').value,startingCash:Number($('lpCash').value),posture:$('lpPosture').value,universe:$('lpUniverse').value.split(/[,\s]+/).filter(Boolean),requestId:crypto.randomUUID()};}
function localPaperSummary(account){if(!account)return 'Not started';return money(account.equity)+' equity · '+money(account.cash)+' cash · '+((account.equity/account.startingCash-1)*100).toFixed(2)+'% since start';}
async function localPaperSchedule(name){const row=await paperScheduleRow({app:'intelligent-trades',name});if(!row)throw Error('This host does not list '+name+'.');if(!paperScheduleActive(row))await paperKernel('/api/v1/agent/schedules/'+encodeURIComponent(row.id)+'/activate',{method:'POST',body:JSON.stringify({...PAPER_ACTIVATION,configuration:{...PAPER_ACTIVATION.configuration,timeoutMs:120000}})});return row;}
function localPaperStrategyControls(b,strategies,hasResearch){
 if(localPaperArchived(b))return '';
 const clear=b.strategy?' <button class="btn ghost" data-lp="strategy-clear" data-ref="'+esc(b.book_ref)+'">Use autopilot rules</button>':'';
 if(!strategies.length)return clear?'<div style="margin-top:10px">'+clear+'</div>':hasResearch?'<div class="sub" style="margin-top:8px">Save a strategy in Strategy research to run it on this paper account.</div>':'';
 const options='<option value="">Choose a saved strategy</option>'+strategies.map(s=>'<option value="'+esc(s.id)+'"'+(b.strategy?.strategyId===s.id?' selected':'')+'>'+esc(s.name)+'</option>').join('');
 return '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:end;margin-top:10px"><label>Saved strategy <select data-lp-strategy="'+esc(b.book_ref)+'">'+options+'</select></label><button class="btn primary" data-lp="strategy-assign" data-ref="'+esc(b.book_ref)+'">Run strategy</button>'+clear+'</div>';
}
function localPaperBookCard(b,strategies,hasResearch){
 const mode=b.strategy?'Strategy: '+esc(b.strategy.strategyName)+(b.strategy.lastDecisionAsOf?' · targets '+esc(String(b.strategy.lastDecisionAsOf).slice(0,10)):' · rebalances during regular US session'):esc(b.config?.posture||'');
 const state=localPaperArchived(b)?'Archived · history retained':b.config?.armed?'Simulation armed':'Stopped';
 const actions='<button class="btn" data-lp="open" data-ref="'+esc(b.book_ref)+'">Positions & history</button> '+(localPaperArchived(b)?'<button class="btn" data-lp="restore" data-ref="'+esc(b.book_ref)+'">Restore account</button>':'<button class="btn" data-lp="'+(b.config?.armed?'disarm':'arm')+'" data-ref="'+esc(b.book_ref)+'">'+(b.config?.armed?'Stop':'Start')+'</button> <button class="btn ghost" data-lp="archive" data-ref="'+esc(b.book_ref)+'">Archive</button>');
 return '<div class="panel" data-lp-book="'+esc(b.book_ref)+'"><div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap"><div><h3>'+esc(b.label)+'</h3><div>'+esc(localPaperSummary(b.account))+'</div><div class="sub">'+state+(mode?' · '+mode:'')+'</div></div><div>'+actions+'</div></div>'+localPaperStrategyControls(b,strategies,hasResearch)+'</div>';
}
async function renderLocalPaperAccounts(){
 const host=$('tabbody'),gen=host?.getAttribute('data-gen');if(!host)return;
 LOCAL_PAPER_RESET=null;host.innerHTML='<div class="panel">'+spinner('Reading local paper accounts…')+'</div>';
 try{
  const [current,named,research]=await Promise.all([api('/paper'),api('/paper/books'),api('/portfolio/research').catch(()=>null)]);if($('tabbody')!==host||host.getAttribute('data-gen')!==gen)return;
  const strategies=Array.isArray(research?.strategies)?research.strategies:[];
  host.innerHTML='<div class="panel"><h2>Local paper accounts</h2><p>Positions, cash and simulated fills stay in Open Swarm. No Alpaca trading account is required. The existing multi-timeframe engine runs each armed book independently with its own risk posture and ledger.</p><p class="sub">Quotes and candles use the platform archive when fresh, with a read-only Schwab fallback. Simulations trade during the regular US session. A maximum of 24 symbols receives fallback candle reads per pass; unscanned or stale names are shown as exceptions.</p><div class="sub">The shared paper schedule must also be active. Each simulated fill retains its observed price and decision.</div><button class="btn" data-lp="schedule">Activate / refresh paper schedule</button> <span id="lpSchedule"></span></div><div class="panel"><h3>Paper reference</h3><p>'+esc(localPaperSummary(current.account))+'</p><p class="sub">Last tick: '+esc(current.ticks?.[0]?.created_at||'none')+' · '+(current.config?.armed?'armed':'stopped')+'</p><button class="btn" data-lp="reference">Open reference account</button></div><div class="panel"><h3>Start a new simulation</h3>'+localPaperFields()+'<button class="btn primary" data-lp="create">Create local paper account</button> <button class="btn" data-lp="reset-review">Archive reference & restart with this cash</button><p class="sub">Restart preserves the entire old reference ledger as an archived local account. It starts a new performance history at today’s date and does not fabricate earlier fills.</p><div id="lpMsg" role="status"></div><div id="lpResetReview"></div></div><div id="lpDetail"></div>'+named.accounts.map(b=>localPaperBookCard(b,strategies,!!research)).join('');
  host.onclick=async e=>{const b=e.target.closest('[data-lp]');if(!b||!host.contains(b))return;b.disabled=true;const action=b.dataset.lp,ref=b.dataset.ref,msg=$('lpMsg');try{
   if(action==='schedule'){await localPaperSchedule('paper-autopilot');await renderLocalPaperAccounts();return;}
   if(action==='reference'){openAccount('paper','paper');return;}
   if(action==='open'){const d=await api('/paper/books/'+encodeURIComponent(ref));if($('tabbody')!==host)return;const detail=$('lpDetail');detail.innerHTML='<div class="panel"><h3>'+esc(d.book.label)+' · simulated</h3><p>'+esc(localPaperSummary(d.account))+'</p><div style="overflow:auto"><table><thead><tr><th>Symbol</th><th>Quantity</th><th>Average cost</th><th>Last mark</th><th>As of</th></tr></thead><tbody>'+d.positions.map(p=>'<tr><td>'+esc(p.symbol)+'</td><td>'+esc(p.qty)+'</td><td>'+money(p.avgCost)+'</td><td>'+money(p.lastPrice)+'</td><td>'+esc(p.lastPriceAt||'unavailable')+'</td></tr>').join('')+'</tbody></table></div><h4>Recent simulated fills</h4>'+d.orders.slice(0,50).map(o=>'<p>'+esc(o.created_at)+' · '+esc(o.side)+' '+esc(o.qty)+' '+esc(o.symbol)+' at '+money(o.fill_price)+' · '+esc(o.reason)+'</p>').join('')+(d.orders.length?'':'<p>No fills recorded.</p>')+'</div>';detail.scrollIntoView({block:'start',behavior:'smooth'});return;}
   if(action==='reset-review'){const body=localPaperBody();LOCAL_PAPER_RESET={host,body};$('lpResetReview').innerHTML='<div class="panel"><h3>Review paper restart</h3><p>Archive the complete current reference ledger and restart with <strong>'+money(body.startingCash)+'</strong> simulated cash, '+esc(body.posture)+' posture and universe '+esc(body.universe.join(', '))+'.</p><p>Old positions, fills and performance remain in the archived account. No broker account changes.</p><button class="btn primary" data-lp="reset">Confirm paper restart</button> <button class="btn" data-lp="reset-cancel">Cancel paper restart</button></div>';return;}
   if(action==='reset-cancel'){LOCAL_PAPER_RESET=null;$('lpResetReview').innerHTML='';return;}
   if(action==='strategy-assign'){const sel=[...host.querySelectorAll('[data-lp-strategy]')].find(el=>el.dataset.lpStrategy===ref),strategyId=sel?.value||'';if(!strategyId)throw Error('Choose a saved strategy to run on this paper account.');await api('/paper/books/'+encodeURIComponent(ref)+'/strategy',jbody('POST',{strategyId}));await localPaperSchedule('paper-autopilot');}
   else if(action==='strategy-clear')await api('/paper/books/'+encodeURIComponent(ref)+'/strategy',jbody('POST',{}));
   else if(action==='create'||action==='reset'){
    if(action==='reset'&&LOCAL_PAPER_RESET?.host!==host)throw Error('Review this paper restart first.');
    const body=action==='reset'?LOCAL_PAPER_RESET.body:localPaperBody();
    await api(action==='reset'?'/paper/reset':'/paper/books',jbody('POST',body));await localPaperSchedule('paper-autopilot');
   }else await api('/paper/books/'+encodeURIComponent(ref)+'/'+action,jbody('POST',{}));
   await renderLocalPaperAccounts();
  }catch(err){if(msg)msg.textContent=err.message;}finally{b.disabled=false;}};
  try{const schedule=await paperScheduleRow({app:'intelligent-trades',name:'paper-autopilot'});if($('tabbody')===host)$('lpSchedule').textContent=paperScheduleActive(schedule)?'Schedule active · '+(schedule.nextRunAt||schedule.nextRun||'every five minutes'):'Schedule is not active for this source.';}catch{}
 }catch(e){if($('tabbody')===host)host.innerHTML='<div class="panel err">'+esc(e.message)+'</div>';}
}
function reportPresenterInput(){const raw=$('orPresenterVideoLink').value.trim();if(!raw)return null;const url=new URL(raw,location.origin);if(url.origin!==location.origin)throw Error('Use a private Open Swarm Video Studio clip link.');return url.pathname;}
function reportPresenterHtml(report){const url=report.presenterVideoUrl;if(!url||!/^\/api\/video\/editor\/media\/[a-f0-9-]{36}$/.test(url))return '';return '<figure style="margin:18px 0;max-width:480px"><video id="orPresenterVideo" src="'+esc(url)+'" muted loop playsinline preload="metadata" aria-label="Archival presenter visual" style="width:100%;border-radius:14px"></video><figcaption class="sub">Reusable presenter footage · current narration and results are separate.</figcaption></figure>';}
function reportActivityHtml(activity,simulated){
 if(!activity)return '<p class="sub">This saved report predates trade recaps. Refresh it to include account executions.</p>';
 if(activity.status==='unavailable')return '<h4>'+esc(simulated?'Simulated trading activity unavailable':'Real trading activity unavailable')+'</h4>'+activity.exceptions.map(x=>'<p class="err">'+esc(x)+'</p>').join('');
 const t=activity.today,fillTable=fills=>'<div style="overflow:auto"><table><thead><tr><th>Time</th><th>Instrument</th><th>Side</th><th>Quantity</th><th>Execution price</th><th>Order</th><th>Status</th></tr></thead><tbody>'+fills.map(f=>'<tr><td>'+esc(f.at)+'</td><td>'+esc(f.symbol)+'</td><td>'+esc(f.side)+'</td><td>'+esc(f.quantity)+'</td><td>'+money(f.price)+'</td><td>'+esc(f.orderId)+'</td><td>'+esc(simulated?'simulated':f.partial?'partial fill · '+f.status:f.status)+'</td></tr>').join('')+'</tbody></table></div>';
 return '<h4>'+esc(simulated?'Simulated trades today':'All real-account trades today')+'</h4><p>'+esc(t.fills)+' executions across '+esc(t.orders)+' orders · buys '+money(t.buyGross)+' · sells '+money(t.sellGross)+' before fees.</p>'+(t.unvaluedFills?'<p class="err">'+esc(t.unvaluedFills)+' execution(s) have no verified cash value and are excluded from gross totals.</p>':'')+(activity.todayFills.length?fillTable(activity.todayFills):'<p>No verified executions dated '+esc(activity.sessionDate)+' were returned.</p>')+(simulated?'<p>Simulated realized result today: '+money(t.realizedPl)+'</p>':'<p class="sub">Includes trades placed outside Open Swarm. Realized profit and fees are unavailable from this order read.</p><p class="sub">'+esc(activity.coverage)+' Read '+esc(activity.readAt||'time unavailable')+'.</p><p class="sub">'+esc(activity.valuation)+'</p><details><summary>Recent broker executions · showing '+Math.min(100,activity.recentFills.length)+' of '+activity.recentFills.length+' returned fills</summary>'+fillTable(activity.recentFills.slice(0,100))+'<p class="sub">Download report retains all returned executions and order states.</p></details>')+activity.exceptions.map(x=>'<p class="err">'+esc(x)+'</p>').join('');
}
function reportTable(report){
 const research=r=>{if(!r.research)return '<p class="sub">No matching completed backtest was found.</p>';const w=r.research.window||{},m=r.research.metrics||{},percent=v=>v==null?'Unavailable':Number(v).toFixed(2)+'%',metric=(name,value)=>'<div class="kpi"><div class="l">'+esc(name)+'</div><div class="n">'+esc(value)+'</div></div>';return '<h4>Historical strategy study</h4><p class="sub">'+esc(w.firstSession||w.startDate||'Unknown start')+' to '+esc(w.lastSession||w.endDate||'Unknown end')+' · '+esc(w.sessions??'Unknown')+' sessions</p><div class="kpis">'+metric('Price return',percent(m.totalReturnPct))+metric('SPY benchmark',percent(m.benchmarkReturnPct))+metric('Maximum drawdown',percent(m.maxDrawdownPct))+metric('Modeled trading costs',r.research.costs?.tradingUsd==null?'Unavailable':money(r.research.costs.tradingUsd))+'</div>';};
 return '<div class="panel"><div style="display:flex;justify-content:space-between;flex-wrap:wrap"><div><h2>'+esc(report.title)+'</h2><div class="sub">'+esc(report.presenter)+' · '+esc(report.sessionDate)+' · private report · as of '+esc(report.generatedAt)+'</div></div><div><button class="btn primary" data-or="play">Play briefing</button> <button class="btn" data-or="stop">Stop voice</button> <button class="btn" data-or="export">Download report</button></div></div><p>'+report.headlines.map(esc).join('<br>')+'</p>'+reportPresenterHtml(report)+'<div id="orSlide" class="panel" style="min-height:140px;background:var(--surface-2,rgba(90,90,150,.08))"></div><button class="btn" data-or="previous">← Previous</button> <button class="btn" data-or="next">Next →</button></div>'+report.live.map(r=>'<div class="panel"><h3>'+esc(r.label)+' · real account snapshot</h3><p>'+money(r.equity)+' equity · '+money(r.cash)+' cash</p><p>'+esc(r.strategyName||'No assigned strategy')+'</p><p>Strategy authority: <b>'+esc(r.authority)+'</b> · Watcher exits: <b>'+esc(r.protectionAuthority)+'</b></p><p class="sub">Last watcher check '+esc(r.lastWatcherAt||'not recorded')+'</p>'+reportActivityHtml(r.activity,false)+research(r)+'</div>').join('')+report.paper.map(r=>'<div class="panel"><h3>'+esc(r.label)+' · '+(r.archived?'archived paper':'paper simulation')+'</h3><p>'+money(r.equity)+' equity · '+r.returnPct+'% since '+esc(r.startedAt.slice(0,10))+' · '+money(r.realizedPl)+' realized</p><p>Drawdown from recorded high: '+r.drawdownPct+'% · '+(r.halted?'Entries halted by drawdown rule':r.armed?'Armed':'Stopped')+'</p><p class="sub">Last tick '+esc(r.lastTickAt||'none')+' · source '+esc(r.priceSource)+' · unavailable '+esc(r.missing.join(', ')||'none recorded')+'</p>'+reportActivityHtml(r.activity,true)+'</div>').join('')+'<div class="panel"><h3>Evidence and limitations</h3>'+report.errors.concat(report.limitations).map(x=>'<p>'+esc(x)+'</p>').join('')+'<details><summary>Presenter script</summary><div style="white-space:pre-wrap">'+esc(report.narration)+'</div></details></div>';
}
function reportPaintSlide(){const host=$('orSlide');if(!host||!LOCAL_REPORT)return;const slide=LOCAL_REPORT.storyboard[LOCAL_REPORT_SLIDE];host.innerHTML='<div class="sub">'+esc(LOCAL_REPORT.presenter)+' · '+(LOCAL_REPORT_SLIDE+1)+' / '+LOCAL_REPORT.storyboard.length+'</div><h2>'+esc(slide.title)+'</h2><p style="white-space:pre-wrap;font-size:1.15rem;line-height:1.7">'+esc(slide.text)+'</p>';}
let REPORT_FILMING=false,REPORT_FILM_STATUS='';
function reportFilmSay(text){REPORT_FILM_STATUS=text;if($('orVideoMsg'))$('orVideoMsg').textContent=text;}
function reportVideosHtml(data){
 const rows=data.videos||[],sessions=[...new Set(rows.map(v=>v.session))].slice(0,3);
 const chip=v=>v.status==='ready'?'':v.status==='failed'?'<p class="err">Could not film: '+esc(v.detail||'unknown reason')+'</p>':'<p class="sub">Filming…</p>';
 const session=s=>'<h4>'+esc(s)+'</h4><div style="display:flex;gap:16px;flex-wrap:wrap">'+rows.filter(v=>v.session===s).map(v=>'<figure style="margin:0;max-width:420px"><figcaption><b>'+esc(v.account)+'</b>'+(v.seconds?' · '+Math.round(v.seconds)+'s':'')+'</figcaption>'+(v.url?'<video controls preload="metadata" src="'+esc(v.url)+'" style="width:100%;border-radius:12px"></video>':chip(v))+'</figure>').join('')+'</div>';
 const clip=data.presenter&&data.presenter.present?'<p class="sub">Your presenter clip is in place and plays silently in each film.</p>':'<p class="sub">No presenter clip yet; films render as slides with narration. <button class="btn" data-or="sendclip">Use my presenter clip</button></p>';
 return '<div class="panel"><h3>Report films</h3><p>One video per connected account, filmed from each day\'s saved report inside Trading on your Open Swarm installation. Narrated by the installation\'s own voice; nothing is uploaded.</p>'+clip+'<button class="btn primary" data-or="film"'+(REPORT_FILMING?' disabled':'')+'>Film today\'s report</button> <button class="btn" data-or="refilm"'+(REPORT_FILMING?' disabled':'')+'>Film again</button> <button class="btn" data-or="refreshvideos">Refresh films</button><div id="orVideoMsg" role="status"></div><div id="orVideoList">'+(sessions.length?sessions.map(session).join(''):'<p class="sub">No films yet. The report-video job films each close once you turn it on (Activate daily films), or press Film today\'s report.</p>')+'</div></div>';
}
async function renderReportVideos(host,poll){
 const box=$('orVideos');if(!box||!host.contains(box))return;
 try{const data=await api('/paper/reports/videos');if($('tabbody')!==host)return;box.innerHTML=reportVideosHtml(data);if($('orVideoMsg'))$('orVideoMsg').textContent=REPORT_FILM_STATUS;
  if(poll&&(data.videos||[]).some(v=>v.status==='rendering'))setTimeout(()=>renderReportVideos(host,poll-1),10000);
 }catch(e){box.innerHTML='<div class="panel err">'+esc(e.message)+'</div>';}
}
function reportFilmProgress(out){
 const videos=out.videos||[],left=videos.filter(v=>v.status!=='ready'&&v.status!=='failed').length,failed=videos.filter(v=>v.status==='failed').length;
 if(out.waiting)return out.message;
 if(!out.done)return 'Filming… '+left+' account'+(left===1?'':'s')+' to go.';
 return failed?failed+' of '+videos.length+' could not be filmed; the reason is on each one below.':'Films for '+out.session+' are ready below.';
}
async function filmReport(host,force){
 if(REPORT_FILMING)return;REPORT_FILMING=true;
 try{
  reportFilmSay('Filming the first account…');await renderReportVideos(host,0);
  for(let pass=0;pass<12;pass++){
   const out=await api('/paper/reports/videos/tick',jbody('POST',force&&pass===0?{force:true}:{}));
   if($('tabbody')!==host)return;
   REPORT_FILM_STATUS=reportFilmProgress(out);
   if(out.waiting||out.done){REPORT_FILMING=false;await renderReportVideos(host,0);return;}
   await renderReportVideos(host,0);
  }
  reportFilmSay('Still filming; the daily job finishes the rest.');
 }catch(err){reportFilmSay(err.message);}finally{if(REPORT_FILMING){REPORT_FILMING=false;await renderReportVideos(host,0);}}
}
async function reportSendClip(){
 const url=LOCAL_REPORT&&LOCAL_REPORT.presenterVideoUrl;if(!url)throw Error('Save a Video Studio clip link on the report first (Presenter visual above), then refresh the report.');
 const blob=await (await fetch(url)).blob();if(blob.size>4*1024*1024)throw Error('The clip is over 4 MiB; export a shorter presenter clip.');
 const bytes=new Uint8Array(await blob.arrayBuffer());let binary='';for(let i=0;i<bytes.length;i+=32768)binary+=String.fromCharCode.apply(null,bytes.subarray(i,i+32768));
 await api('/paper/reports/videos/presenter',jbody('POST',{dataBase64:btoa(binary)}));
}
/** Save the shown report through the app's own GET attachment link once its receipt matches: a page inside the cockpit frame saves no Blob download. */
async function reportDownload(host,button){
 const said=$('orMsg'),report=LOCAL_REPORT;
 try{
  if(!report||!report.reportId)throw Error('there is no saved report to download yet. Refresh report now first.');
  const id=encodeURIComponent(report.reportId),url='/api/trading/paper/reports/'+id+'/download';
  button.disabled=true;said.textContent='Preparing the report file…';
  const receipt=await api('/paper/reports/'+id+'/export');
  if($('tabbody')!==host)return;
  if(LOCAL_REPORT!==report)throw Error('the report changed while its file was prepared. Download it again.');
  if(receipt.status!=='ready'||receipt.reportId!==report.reportId||receipt.downloadUrl!==url||!Number.isSafeInteger(receipt.bytes)||receipt.bytes<1)throw Error('the file does not match this saved report. Refresh the report and try again.');
  const link=document.createElement('a');link.href=receipt.downloadUrl;link.download=receipt.name;link.hidden=true;document.body.append(link);link.click();link.remove();
  said.textContent='Download requested for the report of '+report.sessionDate+' · '+receipt.name+'.';
 }catch(err){if($('tabbody')!==host)return;const words=String(err&&err.message||'the file could not be prepared.');said.textContent='Report not downloaded: '+words.charAt(0).toUpperCase()+words.slice(1);}
}
async function renderOshalReport(){
 REPORT_FILM_STATUS='';
 const host=$('tabbody'),gen=host?.getAttribute('data-gen');if(!host)return;host.innerHTML='<div class="panel">'+spinner('Reading saved Open Swarm reports…')+'</div>';
 try{
  const result=await api('/paper/reports');if($('tabbody')!==host||host.getAttribute('data-gen')!==gen)return;
  LOCAL_REPORT=result.reports[0]||null;LOCAL_REPORT_SLIDE=0;
  host.innerHTML='<div class="panel"><h2>Your Open Swarm report</h2><p>A private briefing of real trades across every connected account, account snapshots, separate local paper results and completed strategy research. No satellite click-and-transfer workflow is needed for this presentation.</p><label>Presenter name <input id="orPresenter" maxlength="80" value="'+esc(LOCAL_REPORT?.presenter||'Open Swarm market desk')+'"></label><details><summary>Presenter visual</summary><label>Private clip link <input id="orPresenterVideoLink" style="width:100%" value="'+esc(LOCAL_REPORT?.presenterVideoUrl||'')+'" placeholder="Paste a private Video Studio clip link"></label><p class="sub">Imported presenter footage stays in your Video Studio library and is played silently with the current report.</p></details> <button class="btn primary" data-or="generate">Refresh report now</button> <button class="btn" data-or="schedule">Activate daily report</button> <button class="btn" data-or="filmschedule">Activate daily films</button><p class="sub">Daily report: 5:05 p.m. Central, weekdays. Daily films: from 5:20 p.m. Central, one video per connected account, made inside Trading. Narration uses the installation\'s own voice. Presenter footage is archival and plays silently alongside the current briefing.</p><div id="orMsg" role="status"></div></div><div id="orVideos"></div><div id="orContent">'+(LOCAL_REPORT?reportTable(LOCAL_REPORT):'<div class="panel">No native report has been recorded. Refresh report now to create the first.</div>')+'</div>';
  reportPaintSlide();renderReportVideos(host,6);host.onclick=async e=>{const b=e.target.closest('[data-or]');if(!b||!host.contains(b))return;const action=b.dataset.or;try{
   if(action==='generate'){b.disabled=true;await api('/paper/presenter',jbody('POST',{presenterName:$('orPresenter').value,presenterVideoUrl:reportPresenterInput()}));const r=await api('/paper/reports',jbody('POST',{}));if($('tabbody')!==host)return;LOCAL_REPORT=r.report;LOCAL_REPORT_SLIDE=0;$('orContent').innerHTML=reportTable(LOCAL_REPORT);reportPaintSlide();}
   if(action==='schedule'){await localPaperSchedule('oshal-daily-report');$('orMsg').textContent='Daily report schedule is active for you.';}
   if(action==='filmschedule'){await localPaperSchedule('report-video');$('orMsg').textContent='Daily films schedule is active for you: one video per account, from 5:20 p.m. Central.';}
   if(action==='film'||action==='refilm')await filmReport(host,action==='refilm');
   if(action==='refreshvideos'){renderReportVideos(host,0);}
   if(action==='sendclip'){b.disabled=true;await reportSendClip();REPORT_FILM_STATUS='Presenter clip is in place; the next film includes it.';renderReportVideos(host,0);}
   if(action==='next'||action==='previous'){LOCAL_REPORT_SLIDE=(LOCAL_REPORT_SLIDE+(action==='next'?1:-1)+LOCAL_REPORT.storyboard.length)%LOCAL_REPORT.storyboard.length;reportPaintSlide();}
   if(action==='stop'){if(window.speechSynthesis)window.speechSynthesis.cancel();$('orPresenterVideo')?.pause();}
   if(action==='play'){const visual=$('orPresenterVideo');if(visual){visual.muted=true;visual.play().catch(()=>{});}if(!window.speechSynthesis)throw Error('This browser has no narration voice. The script is available below.');const voice=speechSynthesis.getVoices().find(v=>v.localService&&/^en\b/i.test(v.lang))||speechSynthesis.getVoices().find(v=>v.localService);if(!voice)throw Error('No local narration voice is available yet. Use the presenter script below; remote voices are not used for account data.');speechSynthesis.cancel();const utterance=new SpeechSynthesisUtterance(LOCAL_REPORT.narration);utterance.voice=voice;utterance.rate=.95;speechSynthesis.speak(utterance);}
   if(action==='export')await reportDownload(host,b);
  }catch(err){if($('orMsg'))$('orMsg').textContent=err.message;}finally{b.disabled=false;}};
 }catch(e){if($('tabbody')===host)host.innerHTML='<div class="panel err">'+esc(e.message)+'</div>';}
}
