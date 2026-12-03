/** Owned document saves, import review, exact originals and real native Office downloads.
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Owned document saves, import review, exact originals and real native Office downloads.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | 2.19.0, the oshal design standard (docs/ux/design-standard.md §4.4, §4.8, DS-30): replacing an unsaved draft and deleting a document ask in the page (design.mjs's confirm sheet), never with the browser's native confirm; the documents list is kept in state for Your documents; New takes its kind from the menu that asked for it; a blank draft nobody touched is replaced without a question and does not hold the page.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | 2.20.0 (RP-OFF-05): bind PDF (`.pdf`) and plain-text (`.txt`) export actions to the real multipage and text renderers.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | Give the browser the protected URL of the exact saved export.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | Download an imported original through its own protected attachment URL.
 */
import{blank,uid,validate,clone}from'./model.mjs';
import{state,identity,dirty,pristine,adopt,api,save,status,notify,flush}from'./state.mjs';
const $=id=>document.getElementById(id);let inspection=null,importFile=null,importIntent=null;
export const guard=work=>async event=>{event?.preventDefault();try{await work(event);}catch(error){status(error.message||'The action could not finish. Your draft is retained.',true);}};
export async function mayReplace(){if(state.busy)throw new Error('Wait for the current action to finish.');if(!dirty()||pristine())return true;if(!state.confirm)return false;return state.confirm({title:'Discard your changes?',message:'This document has unsaved changes. They are lost if you continue.',action:'Discard changes',danger:true});}
export async function refreshDocuments(){const result=await api('/documents');state.documents=result.documents;$('document-list').replaceChildren(...result.documents.map(document=>{const button=$('document-list').ownerDocument.createElement('button');button.textContent=document.title+' · '+document.kind.toUpperCase();button.dataset.documentId=document.id;button.onclick=guard(()=>openDocument(document.id));return button;}));notify();}
export async function openDocument(id,revision,{discard=true}={}){if(discard&&!await mayReplace())return;const origin=identity();state.busy=true;notify();try{const result=await api('/documents/'+id+(revision?'?revision='+revision:''));if(identity()!==origin)throw new Error('The open document changed while reading.');adopt(result.document);state.historyRows=result.history;paintHistory();const url=new URL(location.href);url.searchParams.set('document',id);url.searchParams.delete('kind');history.replaceState(null,'',url);}finally{state.busy=false;notify();}}
export function paintHistory(){$('saved-revisions').replaceChildren(...state.historyRows.map(row=>{const option=document.createElement('option');option.value=String(row.revision);option.textContent='Revision '+row.revision;return option;}));$('saved-revisions').value=String(state.revision);}
export async function newDocument(kind){if(!await mayReplace())return false;const model=blank(kind,kind==='pptx'?'Untitled presentation':kind==='docx'?'Untitled document':'Untitled workbook');adopt({model,id:null,revision:0,currentRevision:0});state.blankPrint=JSON.stringify(state.model);state.historyRows=[];paintHistory();const url=new URL(location.href);url.searchParams.delete('document');url.searchParams.set('kind',kind);history.replaceState(null,'',url);return true;}
function download(url,name){
 const link=document.createElement('a');
 link.href=url;
 link.download=name;
 link.hidden=true;
 document.body.append(link);
 link.click();
 link.remove();
}
function downloadOriginal(){
 if(!state.id||!state.original||!state.permissions.export)throw new Error('An imported original is unavailable to download.');
 const id=encodeURIComponent(state.id);
 download('/api/presentations/editor/documents/'+id+'/original?download=1',state.original.name);
 status('Download requested for the original import.');
}
export async function exportDocument(format=state.model.kind){
 await flush();
 if(!state.id||dirty())await save();
 const origin=identity(),revision=state.revision,id=state.id;
 const encodedFormat=encodeURIComponent(format);
 const suffix=format==='txt'?'&download=1':'';
 const url='/api/presentations/editor/documents/'+id+'/revisions/'+revision+'/content?format='+encodedFormat+suffix;
 const receipt=await api('/documents/'+id+'/export?revision='+revision+'&format='+encodedFormat);
 if(identity()!==origin||state.revision!==revision||dirty()){
  throw new Error('The document changed during export. Export again from its saved revision.');
 }
 if(receipt.status!=='ready'||receipt.id!==id||receipt.revision!==revision||receipt.downloadUrl!==url||
    !Number.isSafeInteger(receipt.bytes)||receipt.bytes<1){
  throw new Error('The download does not match this saved revision.');
 }
 const name=state.model.title.replace(/[^\p{L}\p{N} _-]/gu,'').slice(0,100)+'.'+(format==='json'?'office.json':format);
 download(receipt.downloadUrl,name);
 status('Download requested for '+format.toUpperCase()+' · saved revision '+revision);
}
export async function readFile(file,{initial=false}={}){if(state.busy&&!initial)throw new Error('Wait for the current action to finish.');if(file.size>10485760)throw new Error('Office imports accept up to 10 MiB.');if(/\.json$/i.test(file.name)){const model=validate(JSON.parse(await file.text()));if(!initial&&!await mayReplace())return;adopt({model,id:null,revision:0,currentRevision:0});status('Opened editable JSON. Save to keep a private document.');return;}state.busy=true;notify();try{const result=await api('/import/inspect',{method:'POST',body:file});inspection=result;importFile=file;importIntent=uid();$('import-summary').textContent=file.name+' · '+result.kind.toUpperCase()+' · original SHA256 '+result.sha256;$('import-findings').replaceChildren(...result.findings.map(finding=>{const item=document.createElement('li');item.textContent=finding.message;return item;}));$('conversion-choice').hidden=!result.requiresConversion;$('accept-conversion').checked=false;$('confirm-import').disabled=result.requiresConversion;$('import-review').showModal();}finally{state.busy=false;notify();}}
async function importAccepted(){if(!inspection||!importFile)return;if(inspection.requiresConversion&&!$('accept-conversion').checked)throw new Error('Accept the conversion findings first.');if(!await mayReplace())return;const bytes=new Uint8Array(await importFile.arrayBuffer());let binary='';for(let offset=0;offset<bytes.length;offset+=32768)binary+=String.fromCharCode(...bytes.subarray(offset,offset+32768));state.busy=true;notify();try{const result=await api('/import',{method:'POST',body:{data:btoa(binary),name:importFile.name,sha256:inspection.sha256,acceptConversion:$('accept-conversion').checked,requestKey:importIntent}});adopt(result.document);state.historyRows=[{revision:1}];paintHistory();$('import-review').close();inspection=null;importFile=null;await refreshDocuments();status('Imported editable copy. The exact original is retained separately.');}finally{state.busy=false;notify();}}
export async function imageSource(file){if(!['image/png','image/jpeg'].includes(file.type)||file.size>8388608)throw new Error('Choose a PNG or JPEG image up to 8 MiB.');const bitmap=await createImageBitmap(file);try{if(bitmap.width*bitmap.height>16000000)throw new Error('This image exceeds 16 million pixels.');const scale=Math.min(1,2048/bitmap.width,2048/bitmap.height),canvas=document.createElement('canvas');canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);const src=canvas.toDataURL('image/png');if(src.length>2800000)throw new Error('The normalized image exceeds 2 MiB. Use a smaller image.');return{src,width:canvas.width,height:canvas.height};}finally{bitmap.close();}}
export function bindFiles(){
$('save-document').onclick=guard(async()=>{await save();await refreshDocuments();await updateHistory();});$('save-copy').onclick=guard(async()=>{await save(true);await refreshDocuments();await updateHistory();});$('refresh-documents').onclick=guard(refreshDocuments);$('open-file').onclick=()=>$('office-file').click();$('office-file').onchange=guard(async()=>{const file=$('office-file').files[0];$('office-file').value='';if(file)await readFile(file);});$('export-document').onclick=guard(()=>exportDocument());$('export-pdf').onclick=guard(()=>exportDocument('pdf'));$('export-txt').onclick=guard(()=>exportDocument('txt'));$('export-json').onclick=guard(()=>exportDocument('json'));
 $('accept-conversion').onchange=()=>{$('confirm-import').disabled=inspection?.requiresConversion&&!$('accept-conversion').checked;};$('confirm-import').onclick=guard(importAccepted);$('cancel-import').onclick=()=>{$('import-review').close();inspection=null;importFile=null;};
 $('open-revision').onclick=guard(()=>openDocument(state.id,Number($('saved-revisions').value)));$('restore-revision').onclick=guard(async()=>{if(!state.id||!await mayReplace())return;const id=state.id,target=Number($('saved-revisions').value),head=(await api('/documents/'+id)).document;state.busy=true;notify();try{const result=await api('/documents/'+id+'/revisions',{method:'POST',body:{baseRevision:head.currentRevision,restoreRevision:target,requestKey:uid()}});adopt(result.document);await updateHistory();}finally{state.busy=false;notify();}});
 $('download-original').onclick=guard(downloadOriginal);$('delete-document').onclick=guard(async()=>{if(!state.id||!state.confirm||!await state.confirm({title:'Delete this document?',message:'This deletes "'+state.model.title+'", every saved revision and its retained original. This cannot be undone.',action:'Delete document',danger:true}))return;await api('/documents/'+state.id,{method:'DELETE',body:{baseRevision:state.currentRevision}});adopt({model:initial(state.model.kind),id:null,revision:0});state.historyRows=[];paintHistory();await refreshDocuments();});
 window.addEventListener('beforeunload',event=>{if(dirty()&&!pristine()){event.preventDefault();event.returnValue='';}});
}
export async function updateHistory(){if(!state.id)return;const result=await api('/documents/'+state.id);state.historyRows=result.history;paintHistory();}
