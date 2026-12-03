/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Keep native render receipts visible and verify downloaded bytes before committing human files.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Offer a same-revision retry after a confirmed lost queued worker.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Serialize automatic render checks and preserve a newer or cancelled receipt.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | Explain an expired render and how to create a new one from its saved composition.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | Recover the current saved composition’s render from its original owner’s durable receipts.
 */
import {Sha256,sha256Bytes} from './sha256-stream.mjs';
const base='/api/motion-studio',uuid=v=>typeof v==='string'&&/^[0-9a-f-]{36}$/.test(v),digest=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
async function api(path, body, signal) {
 const write = body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {};
 const response = await fetch(base + path, { credentials: 'same-origin', redirect: 'error', cache: 'no-store', signal, ...write });
 const value = await response.json();
 if (response.ok) return value;
 let message = value.detail || value.error || 'Render request refused.';
 switch (value.error) {
  case 'motion_render_busy': message = 'The render is updating. Retrying shortly.'; break;
  case 'motion_render_expired': message = 'This render has expired. Open the saved composition and start a new render.'; break;
  case 'motion_render_not_found': message = 'This render link is unavailable. Open the saved composition and start a new render.'; break;
 }
 const error = new Error(message);
 error.code = value.error;
 error.status = response.status;
 throw error;
}

function receipt(v){if(!v||!uuid(v.id)||!uuid(v.project)||!Number.isSafeInteger(v.revision)||!digest(v.documentSha256)||!['queued','rendering','ready','cancelled','failed'].includes(v.state)||!['mp4','png-sequence'].includes(v.format)||v.state==='ready'&&(!digest(v.sha256)||!Number.isSafeInteger(v.bytes)||v.bytes<1||v.bytes>276824064))throw new Error('The studio returned an invalid render receipt.');return v;}
export function renderStatus(render) {
 const frames = render.completedFrames + ' of ' + render.frames + ' frames';
 if (render.state === 'ready') return 'Render complete. Verified output is ready to download.';
 if (render.state === 'cancelled') return 'Render cancelled. Saved source is unchanged.';
 if (render.state !== 'failed') return 'Render ' + render.state + ' · ' + frames;
 if (render.error === 'motion_export_timeout' || render.error === 'motion_render_interrupted') {
  const recovery = render.maxSide <= 320
   ? 'Choose a shorter work area or retry in a moment.'
   : 'Choose a smaller output size or a shorter work area and retry.';
  return 'Rendering stopped after ' + frames + '. ' + recovery;
 }
 if (render.error === 'motion_render_continuation_lost') return 'The render worker stopped before drawing a frame. Retry the same saved revision.';
 if (render.error === 'motion_render_busy') return 'Render storage is busy. Retry the same saved revision shortly.';
 return 'Render failed after ' + frames + ' (' + render.error + '). Your saved revision is unchanged.';
}

export class RenderClient{
 constructor(changed=()=>{}){this.changed=changed;this.record=null;this.intent=null;this.pendingId=null;}
 async start(input){const signature=JSON.stringify(input);if(!this.intent||this.intent.signature!==signature)this.intent={signature,input:{...input,requestKey:crypto.randomUUID()}};const value=await api('/render-jobs',this.intent.input);this.record=receipt(value.render);if(['failed','cancelled'].includes(this.record.state))this.intent=null;this.changed(this.record);return this.record;}
 #lookup = null;
 get restoring() { return this.#lookup !== null; }
 async restore({ project, revision, compId }, isCurrent) {
  if (this.record || this.intent || this.pendingId) return;
  this.#lookup?.abort();
  const lookup = new AbortController();
  this.#lookup = lookup;
  try {
   const signal = AbortSignal.any([lookup.signal, AbortSignal.timeout(10_000)]);
   const { jobs } = await api('/render-jobs', undefined, signal);
   if (this.#lookup !== lookup || !isCurrent() || this.record || this.intent || this.pendingId) return;
   if (!Array.isArray(jobs)) throw new Error('The studio returned an invalid render list.');
   const job = jobs.find(item => item.project === project && item.revision === revision && item.compId === compId);
   if (!job) return;
   this.record = receipt(job);
   this.changed(this.record);
  } catch (error) {
   if (this.#lookup === lookup && isCurrent()) throw error;
  } finally {
   if (this.#lookup === lookup) this.#lookup = null;
  }
 }
 #pollPending = false;
 async poll() {
  if (this.#pollPending) return;
  this.#pollPending = true;
  try { return await this.status(); }
  finally { this.#pollPending = false; }
 }
 async status(id = this.pendingId ?? this.record?.id) {
  if (!uuid(id)) throw new Error('Choose a render first.');
  const previous = this.record;
  try {
   const next = receipt((await api('/render-jobs/' + id)).render);
   if (next.id !== id) throw new Error('The studio returned another render receipt.');
   if (this.record === previous) {
    this.record = next;
    this.pendingId = null;
    if (['failed', 'cancelled'].includes(next.state)) this.intent = null;
    this.changed(next);
   }
   return next;
  } catch (error) {
   if (this.record === previous) {
    this.pendingId = error.status === 503 && error.code === 'motion_render_busy' ? id : null;
   }
   throw error;
  }
 }
 async cancel(){if(!this.record)return;this.record=receipt((await api('/render-jobs/'+this.record.id+'/cancel',{id:this.record.id})).render);if(['failed','cancelled'].includes(this.record.state))this.intent=null;this.changed(this.record);return this.record;}
 async download({writable}={}){const source=await this.status();if(source.state!=='ready')throw new Error('The render has not finished.');const hash=new Sha256(),parts=[];let offset=0;try{while(offset<source.bytes){const{chunk}=await api('/render-jobs/'+source.id+'/artifact-chunks/'+offset);if(!chunk||chunk.offset!==offset||chunk.totalBytes!==source.bytes||!Number.isSafeInteger(chunk.bytes)||chunk.bytes<1||chunk.bytes>65536||!digest(chunk.sha256)||typeof chunk.dataBase64!=='string')throw new Error('Render chunk metadata changed.');const bytes=Uint8Array.from(atob(chunk.dataBase64),c=>c.charCodeAt(0));if(bytes.length!==chunk.bytes||btoa(atob(chunk.dataBase64))!==chunk.dataBase64||await sha256Bytes(bytes)!==chunk.sha256)throw new Error('Render chunk integrity failed.');if(chunk.complete!==(offset+bytes.length===source.bytes)||chunk.nextOffset!==(chunk.complete?null:offset+bytes.length))throw new Error('Render offsets changed.');hash.update(bytes);if(writable)await writable.write(bytes);else parts.push(bytes);offset+=bytes.length;this.changed({...source,downloadedBytes:offset});}if(hash.digest()!==source.sha256)throw new Error('The complete render digest changed.');const latest=await this.status(source.id);if(latest.state!=='ready'||latest.sha256!==source.sha256||latest.bytes!==source.bytes||latest.documentSha256!==source.documentSha256)throw new Error('Render authority or source changed.');if(writable){await writable.close();return null;}return new Blob(parts,{type:source.format==='mp4'?'video/mp4':'application/x-tar'});}catch(error){if(writable)await writable.abort().catch(()=>{});throw error;}}
}
