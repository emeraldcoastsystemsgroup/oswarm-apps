/* CHANGE LOG: 7 | maintainer@emeraldcoastsystemsgroup.com | Keep a person's unsaved picker selection across a Systems refresh that momentarily reloads the cluster graph, clearing remembered choices on save, panel clear, or explicit panel refresh. */
/* CHANGE LOG: 6 | maintainer@emeraldcoastsystemsgroup.com | Populate Kubernetes account, namespace, recorded cluster and source from the saved discovery setting on load and picker refresh; leave the source picker unselected with a choose-a-source prompt when the saved source is gone; refuse saving enabled discovery in the browser while account, namespace, cluster or source is empty while allowing disabling it cleanly. */
/* CHANGE LOG: 5 | maintainer@emeraldcoastsystemsgroup.com | A live scan records each pod's container names, so a response plan can name its container from inventory. */
/* CHANGE LOG: 4 | maintainer@emeraldcoastsystemsgroup.com | Keep this cluster current: turn scheduled discovery on or off for the selected account, namespace, recorded cluster and source, and show when it last read and what it saved or why it was refused. */
/* CHANGE LOG: 3 | maintainer@emeraldcoastsystemsgroup.com | Show read times in the viewer's local time instead of the kernel's nanosecond timestamp. */
/* CHANGE LOG: 2 | maintainer@emeraldcoastsystemsgroup.com | Refresh the recorded-cluster and source pickers whenever the graph or records reload, so a panel opened before the graph arrived is not left without clusters; saving needs a read, a cluster and a source. */
/* CHANGE LOG: 1 | maintainer@emeraldcoastsystemsgroup.com | Live cluster explorer: read the cluster's nodes and an allowed namespace's pods and deployments through the person's own Kubernetes connection (kernel list reads, a fresh confirmation each), show capacity, pressure, readiness and placement, and optionally save the reads as an inventory scan of a recorded cluster so Systems reflects the live state. Nothing is executed; refusals clear the panel. */
(function(root){'use strict';
const when=v=>{const d=new Date(v);return Number.isNaN(d.getTime())?String(v):d.toLocaleString();};
const text=(tag,value,cls)=>{const e=document.createElement(tag);e.textContent=value;if(cls)e.className=cls;return e;};
function table(headers,rows){const t=text('table','','live-table'),head=text('tr');for(const h of headers)head.append(text('th',h));t.append(head);for(const r of rows){const tr=text('tr');for(const v of r)tr.append(text('td',v==null||v===''?'—':String(v)));t.append(tr);}return t;}
/** @description Turn live reads into a bounded inventory scan in its own live collection (so it never retires the collector's services and routes): nodes, deployments and pods keyed by UID, pods placed on nodes by recorded name, trimmed to the 64 KiB scan budget and marked partial when anything was cut. */
function scan(scope,namespace,nodes,pods,deployments,observedAt,truncated=false){
 const asset=(kind,v,health,properties)=>({provider:'kubernetes',scope,kind,nativeId:v.uid,name:v.name,health,properties:Object.fromEntries(Object.entries(properties).filter(([,x])=>x!==null&&x!==undefined))});
 const health=ready=>ready==='True'?'healthy':ready==='False'?'degraded':'unknown',rows=[];
 for(const n of nodes)rows.push({a:asset('node',n,n.pressure?.length||n.ready==='False'?'degraded':health(n.ready),{allocatableCpu:n.allocatable?.cpu,allocatableMemory:n.allocatable?.memory,allocatablePods:n.allocatable?.pods,capacityCpu:n.capacity?.cpu,capacityMemory:n.capacity?.memory,capacityPods:n.capacity?.pods,pressure:(n.pressure||[]).join(',')||null,roles:(n.roles||[]).join(',')||null,kubeletVersion:n.kubelet,osImage:n.os,containerRuntime:n.runtime,architecture:n.architecture,internalIp:n.internalIp,providerId:n.providerId,unschedulable:n.unschedulable===true})});
 for(const d of deployments)rows.push({a:asset('workload',d,d.available_condition==='True'?'healthy':d.available_condition==='False'?'degraded':'unknown',{namespace,kubernetesKind:'Deployment',replicas:d.replicas,readyReplicas:d.ready,availableReplicas:d.available})});
 const byName=new Map(nodes.map(n=>[n.name,n]));
 for(const p of pods){const n=byName.get(p.node);rows.push({a:asset('pod',p,health(p.ready),{namespace,phase:p.phase,readyStatus:p.ready,nodeName:p.node,restarts:p.restarts,ownerKind:p.owner,ownerName:p.ownerName,containers:Array.isArray(p.containers)?p.containers.map(c=>c&&c.name).filter(n=>typeof n==='string').slice(0,16).join(',')||null:null}),e:n?{from:{provider:'kubernetes',scope,kind:'pod',nativeId:p.uid},to:{provider:'kubernetes',scope,kind:'node',nativeId:n.uid},type:'RUNS_ON',evidence:'live pod spec.nodeName resolved to a live node UID'}:null});}
 const out={scanId:'live-'+String(observedAt).replace(/[^0-9]/g,'').slice(0,17)+'-'+namespace,collectionId:'live:'+scope+'/'+namespace,observedAt,complete:true,failures:[],assets:[],relationships:[]};
 let size=JSON.stringify(out).length+512,cut=false;
 for(const r of rows){const add=JSON.stringify(r.a).length+(r.e?JSON.stringify(r.e).length:0)+2;if(out.assets.length>=256||size+add>60000){cut=true;break;}out.assets.push(r.a);if(r.e)out.relationships.push(r.e);size+=add;}
 if(cut)out.failures.push({kind:'scan-budget',reason:'The live read had more objects than one 64 KiB scan holds; '+out.assets.length+' of '+rows.length+' were saved.'});
 if(truncated)out.failures.push({kind:'list-limit',reason:'A live list returned its first 500 items only.'});
 out.complete=!out.failures.length;return out;
}
function fillSelect(el,items,desired,placeholder,isDirty){
 const old=el.value||(isDirty?el.dataset.chosen||'':'');el.replaceChildren();
 const hasDesired=Boolean(desired&&items.some(i=>i.value===desired));
 const needBlank=Boolean(placeholder&&!isDirty&&desired&&!hasDesired);
 if(needBlank){const blank=text('option',placeholder);blank.value='';el.append(blank);}
 for(const item of items){const o=text('option',item.label);o.value=item.value;el.append(o);}
 if(isDirty&&[...el.options].some(o=>o.value===old))el.value=old;
 else if(hasDesired)el.value=desired;
 else if(needBlank)el.value='';
 else if([...el.options].some(o=>o.value===old))el.value=old;
}
function isMissingSource(d,list){
 if(!d)return false;
 if(d.sourceId)return !list.some(s=>s.id===d.sourceId);
 return d.enabled===true;
}
function discoveryStatus(d,missingSource){
 const r=d.lastResult,last=!r?'It has not read yet.':r.state==='saved'?'Last read '+when(r.observedAt||r.attemptAt)+': saved '+r.assets+' assets'+(r.complete?'.':' (partial).'):'Last attempt '+when(r.attemptAt)+' was '+r.state+': '+r.error;
 const base=d.enabled?'On: '+d.namespace+' in '+String(d.scope).slice(0,8)+' through account '+d.account+', every '+d.intervalMinutes+' minutes. '+last:'Off. '+(r?last:'');
 return missingSource?base+' The saved source is no longer available; choose a source in Systems and save.':base;
}
function discoveryValidationError(enabled,fields){
 if(!enabled)return '';
 const missing=[];
 if(!fields.account)missing.push('Kubernetes account');
 if(!fields.namespace)missing.push('Namespace');
 if(!fields.scope)missing.push('Recorded cluster');
 if(!fields.sourceId)missing.push('Source for the scan');
 return missing.length?'Before saving scheduled discovery, fill in: '+missing.join(', ')+'.':'';
}
function renderReadResults(out,namespace,nodes,pods,deployments){
 out.replaceChildren(text('h3','Nodes · '+nodes.items.length),table(['Node','Ready','Pressure','Roles','CPU alloc','Memory alloc','Pods alloc','Kubelet'],nodes.items.map(n=>[n.name,n.ready,(n.pressure||[]).join(', ')||'none',(n.roles||[]).join(', '),n.allocatable?.cpu,n.allocatable?.memory,n.allocatable?.pods,n.kubelet])));
 if(namespace){
  out.append(text('h3','Deployments in '+namespace+' · '+deployments.items.length),table(['Deployment','Ready / desired','Available'],deployments.items.map(d=>[d.name,(d.ready??0)+' / '+(d.replicas??0),d.available_condition])),text('h3','Pods in '+namespace+' · '+pods.items.length),table(['Pod','Ready','Phase','Node','Restarts','Owner'],pods.items.map(p=>[p.name,p.ready,p.phase,p.node,p.restarts,p.owner])));
 }
 for(const r of [nodes,pods,deployments])if(r.truncated)out.append(text('p','Only the first 500 items were returned; the cluster has more.','warning'));
}
function applyIntervalOption(select,minutes){
 if(!minutes)return;
 const val=String(minutes);
 if(![...select.options].some(o=>o.value===val)){const o=text('option',val+' minutes');o.value=val;select.append(o);}
 select.value=val;
}
function createDiscoveryControls($,state,{request,systems,sources,clearDirty}){
 const syncAccountPicker=()=>{const desired=state.discovery?.account||null,placeholder=state.discovery?.revision?'Choose a Kubernetes account…':'';fillSelect($('live-account'),state.accounts,desired,placeholder,state.dirty.has('account'));};
 const syncStatus=()=>{if(state.discovery)$('live-discovery-status').textContent=discoveryStatus(state.discovery,isMissingSource(state.discovery,sources()));};
 function pickers(){
  const sysList=systems().map(s=>({value:s.scope,label:s.name+' · '+s.scope.slice(0,8)})),srcList=sources();
  fillSelect($('live-scope'),sysList,state.discovery?.scope||null,'Choose a recorded cluster…',state.dirty.has('scope'));
  fillSelect($('live-source'),srcList.map(s=>({value:s.id,label:s.name+' · '+s.environment})),state.discovery?.sourceId||(state.discovery?.enabled?'__missing__':null),'Choose a source…',state.dirty.has('sourceId'));
  $('live-save').disabled=!state.last?.namespace||!$('live-scope').value||!$('live-source').value;
  syncStatus();
 }
 function applyDiscovery(){
  if(!state.discovery)return;
  $('live-discovery-on').checked=state.discovery.enabled===true;
  applyIntervalOption($('live-discovery-interval'),state.discovery.intervalMinutes);
  if(!state.dirty.has('namespace')&&typeof state.discovery.namespace==='string'&&state.discovery.namespace)$('live-namespace').value=state.discovery.namespace;
  if(state.accounts.length)syncAccountPicker();
  pickers();
 }
 async function loadDiscovery(){try{state.discovery=await request('/topology/discovery');applyDiscovery();}catch(error){$('live-discovery-status').textContent=error.message;}}
 async function saveDiscovery(){
  const enabled=$('live-discovery-on').checked,fields={account:$('live-account').value,namespace:$('live-namespace').value.trim(),scope:$('live-scope').value,sourceId:$('live-source').value};
  const problem=discoveryValidationError(enabled,fields);
  if(problem){$('live-discovery-status').textContent=problem;return;}
  const button=$('live-discovery-save');button.disabled=true;
  try{
   const body={enabled,account:fields.account||state.discovery?.account||'primary',namespace:fields.namespace||null,scope:fields.scope||null,sourceId:fields.sourceId||null,intervalMinutes:Number($('live-discovery-interval').value),expectedRevision:state.discovery?.revision||0};
   state.discovery=await request('/topology/discovery',body);clearDirty();applyDiscovery();
   $('live-discovery-status').textContent='Saved. '+discoveryStatus(state.discovery,isMissingSource(state.discovery,sources()));
  }catch(error){$('live-discovery-status').textContent=error.message;await loadDiscovery();}finally{button.disabled=false;}
 }
 return {syncAccountPicker,pickers,loadDiscovery,saveDiscovery};
}
function mount({request,onRefused,systems,sources,onSaved}){
 const $=id=>document.getElementById(id),panel=$('live-cluster');if(!panel)return {load(){},clear(){}};
 const state={generation:0,last:null,discovery:null,accounts:[],dirty:new Set()};
 const clearDirty=()=>{state.dirty.clear();for(const id of ['live-account','live-scope','live-source'])delete $(id)?.dataset.chosen;};
 const disc=createDiscoveryControls($,state,{request,systems,sources,clearDirty});
 function clear(){state.generation++;state.last=null;state.discovery=null;state.accounts=[];clearDirty();$('live-results').replaceChildren();$('live-status').textContent='Read the live cluster through your own Kubernetes connection.';$('live-save').disabled=true;}
 async function native(path,body,confirm){const r=await fetch(path,{method:body===undefined?'GET':'POST',credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json',...(body===undefined?{}:{'Content-Type':'application/json'}),...(confirm?{'x-oshal-confirm':confirm}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});const v=await r.json().catch(()=>({}));if(!r.ok){if([401,403].includes(r.status)){clear();onRefused();}throw Error(v.detail||'Kubernetes read refused (HTTP '+r.status+').');}return v;}
 async function read(operation,body){const proof=await native('/confirmations',{});return native('/connectors/kubernetes/actions/'+operation+'?account='+encodeURIComponent($('live-account').value),body,proof.confirmation);}
 async function load(){const run=++state.generation;try{const standing=await native('/connectors');if(run!==state.generation)return;
  state.accounts=(standing.connections||[]).filter(c=>c.connector==='kubernetes'&&!c.shared&&['connected','expiring'].includes(c.status)).map(c=>({value:c.account,label:c.account+' · '+c.status}));
  disc.syncAccountPicker();disc.pickers();
  $('live-status').textContent=state.accounts.length?'Your Kubernetes connection is selected. Reads are live, bounded to 500 items and contain no secrets or environment values.':'Connect your own scoped Kubernetes account in Connections first.';}catch(error){if(run===state.generation)$('live-status').textContent=error.message;}}
 async function runLiveRead(){const run=state.generation,namespace=$('live-namespace').value.trim();$('live-read').disabled=true;$('live-status').textContent='Reading the live cluster…';
  try{const nodes=await read('kubernetes-list-nodes',{});const pods=namespace?await read('kubernetes-list-pods',{namespace}):{items:[]};const deployments=namespace?await read('kubernetes-list-deployments',{namespace}):{items:[]};if(run!==state.generation)return;
   state.last={namespace,nodes:nodes.items,pods:pods.items,deployments:deployments.items,observedAt:nodes.observedAt,truncated:[nodes,pods,deployments].some(r=>r.truncated)};
   renderReadResults($('live-results'),namespace,nodes,pods,deployments);$('live-status').textContent='Live read at '+when(nodes.observedAt)+'.';disc.pickers();}
  catch(error){if(run===state.generation)$('live-status').textContent=error.message;}finally{$('live-read').disabled=false;}}
 async function saveLiveScan(){if(!state.last)return;const run=state.generation;$('live-save').disabled=true;try{const body=scan($('live-scope').value,state.last.namespace,state.last.nodes,state.last.pods,state.last.deployments,state.last.observedAt,state.last.truncated);const saved=await request('/topology/scans',{sourceId:$('live-source').value,scan:body});if(run!==state.generation)return;$('live-status').textContent='Saved as '+(body.complete?'a complete':'a partial')+' live inventory scan ('+body.assets.length+' assets'+(saved.retry?', already recorded':'')+'). Systems now shows the live state at '+when(state.last.observedAt)+'.'+(body.complete?'':' '+body.failures.map(f=>f.reason).join(' '));onSaved?.();}catch(error){if(run===state.generation){$('live-status').textContent=error.message;$('live-save').disabled=false;}}}
 for(const [id,key,evt] of [['live-account','account','change'],['live-namespace','namespace','input'],['live-scope','scope','change'],['live-source','sourceId','change']]){
  $(id)?.addEventListener(evt,()=>{state.dirty.add(key);if(key!=='namespace')$(id).dataset.chosen=$(id).value;if(key==='scope'||key==='sourceId')$('live-save').disabled=!state.last?.namespace||!$('live-scope').value||!$('live-source').value;});
 }
 $('live-read').addEventListener('click',runLiveRead);$('live-save').addEventListener('click',saveLiveScan);
 $('live-discovery-save').addEventListener('click',disc.saveDiscovery);$('live-refresh').addEventListener('click',()=>{clearDirty();load();disc.loadDiscovery();});
 clear();disc.loadDiscovery();return {load,clear,pickers:disc.pickers,loadDiscovery:disc.loadDiscovery};
}
const api={mount,scan};if(typeof module==='object'&&module.exports)module.exports=api;else root.OperationsLiveCluster=api;
})(typeof window==='object'?window:globalThis);
