import {createHash} from 'node:crypto';
export const LIMITS=Object.freeze({pages:8,frames:128,stories:16,textBytes:65536,styles:32,assets:32,assetBytes:4194304,modelBytes:524288,ownerBytes:33554432,ownerMetadataBytes:8388608,requestCount:256,requestBytes:2097152,requestResultBytes:262144,requestHours:24,revisions:100,jobs:16,chunkBytes:65536});
export const FONTS=Object.freeze(['Libertinus Serif','Liberation Sans','Liberation Mono']);
export const ANIMATION_PRESETS=Object.freeze(['fade-in','rise','pan-left','pan-right','pop','wipe']);
export class PublishingError extends Error{constructor(status,code,details){super(code);this.status=status;this.code=code;this.details=details;}}
export const fail=(status,code,details)=>{throw new PublishingError(status,code,details);};
export const digest=data=>createHash('sha256').update(data).digest('hex');
export function exact(v,required,optional=[]){if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!required.includes(k)&&!optional.includes(k))||required.some(k=>!Object.hasOwn(v,k)))fail(400,'publishing_model_invalid');return v;}
export function number(v,min,max){if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max)fail(400,'publishing_model_invalid');return v;}
export function integer(v,min,max){number(v,min,max);if(!Number.isSafeInteger(v))fail(400,'publishing_model_invalid');return v;}
export function id(v){if(typeof v!=='string'||! /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v))fail(400,'publishing_id_invalid');return v;}
export function key(v){if(typeof v!=='string'||! /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(v))fail(400,'publishing_model_invalid');return v;}
export function text(v,max=65536){if(typeof v!=='string'||Buffer.byteLength(v)>max||/[^\x09\x0a\x20-\x7e]/.test(v))fail(400,'publishing_text_profile_unsupported');return v;}
export function title(v){text(v,160);if(!v.trim())fail(400,'publishing_title_invalid');return v;}
function list(v,max){if(!Array.isArray(v)||v.length>max)fail(413,'publishing_capacity');return v;}
function rgb(v){if(!Array.isArray(v)||v.length!==3)fail(400,'publishing_model_invalid');v.forEach(n=>number(n,0,255));}
function animationSpec(v){exact(v,['preset','duration','delay']);if(!ANIMATION_PRESETS.includes(v.preset))fail(400,'publishing_model_invalid');number(v.duration,0.1,10);number(v.delay,0,20);}
function paragraphs(values,m){list(values,1024);if(!values.length)fail(400,'publishing_model_invalid');let size=0;for(const p of values){exact(p,['style','runs']);key(p.style);if(!Object.hasOwn(m.paragraphStyles,p.style))fail(400,'publishing_style_missing');list(p.runs,256);if(!p.runs.length)fail(400,'publishing_model_invalid');for(const r of p.runs){exact(r,['text'],['style']);size+=Buffer.byteLength(text(r.text));const style=Object.hasOwn(r,'style')?r.style:'default';key(style);if(!Object.hasOwn(m.characterStyles,style))fail(400,'publishing_style_missing');}}return size;}
function validateStylesAndAssets(m){
 for(const name of ['paragraphStyles','characterStyles']){const s=m[name];if(!s||typeof s!=='object'||Array.isArray(s)||Object.keys(s).length<1||Object.keys(s).length>32)fail(413,'publishing_capacity');Object.keys(s).forEach(key);}
 if(!Object.hasOwn(m.characterStyles,'default'))fail(400,'publishing_style_missing');
 for(const s of Object.values(m.characterStyles)){exact(s,['font','size','weight','style','color']);if(!FONTS.includes(s.font))fail(400,'publishing_font_missing',{requested:String(s.font).slice(0,160),available:[...FONTS],requiresExplicitSubstitution:true});number(s.size,6,96);if(![400,700].includes(s.weight)||!['normal','italic'].includes(s.style))fail(400,'publishing_font_variant_missing');rgb(s.color);}
 for(const s of Object.values(m.paragraphStyles)){exact(s,['leading','spaceAfter','indent','align']);number(s.leading,0,96);number(s.spaceAfter,0,96);number(s.indent,0,144);if(!['left','center','right'].includes(s.align))fail(400,'publishing_model_invalid');}
 const assets=new Map();let totalBytes=0;for(const a of m.assets){exact(a,['id','sha256','bytes','mime']);key(a.id);if(assets.has(a.id)||typeof a.sha256!=='string'||! /^[a-f0-9]{64}$/.test(a.sha256)||!['image/png','image/jpeg'].includes(a.mime))fail(400,'publishing_asset_invalid');integer(a.bytes,1,4194304);assets.set(a.id,a);totalBytes+=a.bytes;}if(totalBytes>33554432)fail(413,'publishing_asset_capacity');
 return assets;
}
function validateObjects(items,m,assets,allowMeta){
 list(items,128);const ids=new Set(),extra=allowMeta?['groupId','animation']:[];let totalText=0;
 for(const o of items){const common=['id','kind','x','y','width','height'];if(o?.kind==='text'){exact(o,[...common,'paragraph'],extra);totalText+=paragraphs([o.paragraph],m);}else if(o?.kind==='number'){exact(o,[...common,'style'],extra);key(o.style);if(!Object.hasOwn(m.characterStyles,o.style))fail(400,'publishing_style_missing');}else if(o?.kind==='image'){exact(o,[...common,'assetId'],extra);key(o.assetId);if(!assets.has(o.assetId))fail(404,'publishing_asset_missing');}else if(o?.kind==='rect'){exact(o,[...common,'color'],extra);rgb(o.color);}else fail(400,'publishing_model_invalid');key(o.id);if(ids.has(o.id))fail(400,'publishing_duplicate_id');ids.add(o.id);if(Object.hasOwn(o,'groupId'))key(o.groupId);if(Object.hasOwn(o,'animation'))animationSpec(o.animation);number(o.x,-72,1440);number(o.y,-72,1440);number(o.width,1,1440);number(o.height,1,1440);}
 return totalText;
}
export function validate(m){
 exact(m,['version','title','pageView','pages','masters','stories','paragraphStyles','characterStyles','assets']);if(m.version!==1||!['single','facing'].includes(m.pageView))fail(400,'publishing_model_invalid');title(m.title);if(Buffer.byteLength(JSON.stringify(m))>524288)fail(413,'publishing_capacity');list(m.pages,8);if(!m.pages.length)fail(400,'publishing_model_invalid');list(m.masters,8);list(m.stories,16);list(m.assets,32);
 const assets=validateStylesAndAssets(m),masters=new Map(),frames=new Map(),pages=new Set();let count=0,totalText=0;
 for(const master of m.masters){exact(master,['id','objects']);key(master.id);if(masters.has(master.id))fail(400,'publishing_duplicate_id');totalText+=validateObjects(master.objects,m,assets,false);masters.set(master.id,master);}
 for(const [index,p]of m.pages.entries()){exact(p,['id','width','height','bleed','margin','guides','masterId','objects','frames'],['duration']);key(p.id);if(pages.has(p.id))fail(400,'publishing_duplicate_id');pages.add(p.id);if(Object.hasOwn(p,'duration'))number(p.duration,0.5,30);number(p.width,72,1440);number(p.height,72,1440);number(p.bleed,0,36);number(p.margin,0,Math.min(p.width,p.height)/2);exact(p.guides,['x','y']);for(const [axis,max]of [['x',p.width],['y',p.height]])list(p.guides[axis],32).forEach(n=>number(n,0,max));if(p.masterId!==null){key(p.masterId);if(!masters.has(p.masterId))fail(400,'publishing_master_missing');}totalText+=validateObjects(p.objects,m,assets,true);const all=[...(masters.get(p.masterId)?.objects??[]),...p.objects];for(const o of all)if(o.x< -p.bleed||o.y< -p.bleed||o.x+o.width>p.width+p.bleed||o.y+o.height>p.height+p.bleed)fail(400,'publishing_object_outside_bleed');list(p.frames,128);count+=p.frames.length+all.length;for(const f of p.frames){exact(f,['id','storyId','nextFrame','x','y','width','height'],['groupId','animation']);key(f.id);key(f.storyId);if(f.nextFrame!==null)key(f.nextFrame);if(Object.hasOwn(f,'groupId'))key(f.groupId);if(Object.hasOwn(f,'animation'))animationSpec(f.animation);if(frames.has(f.id))fail(400,'publishing_duplicate_id');number(f.x,0,p.width);number(f.y,0,p.height);number(f.width,12,p.width);number(f.height,12,p.height);if(f.x+f.width>p.width||f.y+f.height>p.height)fail(400,'publishing_frame_outside_trim');frames.set(f.id,{index,frame:f});}}
 if(count>128)fail(413,'publishing_capacity');const used=new Set(),stories=new Set();for(const s of m.stories){exact(s,['id','firstFrame','paragraphs']);key(s.id);key(s.firstFrame);if(stories.has(s.id))fail(400,'publishing_duplicate_id');stories.add(s.id);totalText+=paragraphs(s.paragraphs,m);let current=s.firstFrame,previous;while(current!==null){if(used.has(current))fail(400,'publishing_link_cycle_or_branch');const next=frames.get(current);if(!next)fail(400,'publishing_frame_missing');const f=next.frame;if(f.storyId!==s.id)fail(400,'publishing_story_mismatch');if(previous){const prior=previous.frame;if(next.index<previous.index||(next.index===previous.index&&(f.y<prior.y||(f.y===prior.y&&f.x<=prior.x))))fail(400,'publishing_reading_order');if(f.width!==prior.width||f.height!==prior.height)fail(400,'publishing_linked_frame_size_unsupported');}used.add(current);previous=next;current=f.nextFrame;}}
 if(used.size!==frames.size)fail(400,'publishing_unlinked_frame');if(totalText>65536)fail(413,'publishing_capacity');return structuredClone(m);
}
function assignFields(target,values,nullableKeys=[]){for(const [k,v]of Object.entries(values)){if(v===null&&nullableKeys.includes(k))delete target[k];else target[k]=structuredClone(v);}}
function relinkStoriesInOrder(m){
 for(const s of m.stories){
  const list=[];
  m.pages.forEach((p,idx)=>p.frames.forEach(f=>{if(f.storyId===s.id)list.push({idx,f});}));
  list.sort((a,b)=>a.idx-b.idx||a.f.y-b.f.y||a.f.x-b.f.x);
  if(!list.length)continue;
  s.firstFrame=list[0].f.id;
  list.forEach((entry,k)=>{entry.f.nextFrame=list[k+1]?.f.id??null;});
 }
}
function pruneEmptyStories(m){
 const active=new Set(m.pages.flatMap(p=>p.frames.map(f=>f.storyId)));
 m.stories=m.stories.filter(s=>active.has(s.id));
 relinkStoriesInOrder(m);
}
function nextPageId(pages){
 const used=new Set(pages.map(p=>p.id));
 for(let n=pages.length+1;;n++)if(!used.has('page'+n))return 'page'+n;
}
function applyAddPage(m,o){
 exact(o,['op'],['page','index','width','height','bleed','margin','guides','masterId','duration','copyFromPage']);
 if(m.pages.length>=LIMITS.pages)fail(413,'publishing_capacity');
 const source=o.copyFromPage!==undefined?m.pages.find(p=>p.id===key(o.copyFromPage)):m.pages.at(-1);
 if(!source)fail(404,'publishing_page_missing');
 const pageId=o.page!==undefined?key(o.page):nextPageId(m.pages);
 const index=o.index!==undefined?integer(o.index,0,m.pages.length):m.pages.length;
 const created={id:pageId,width:o.width??source.width,height:o.height??source.height,bleed:o.bleed??source.bleed,margin:o.margin??source.margin,guides:structuredClone(o.guides??source.guides),masterId:Object.hasOwn(o,'masterId')?o.masterId:source.masterId,objects:[],frames:[]};
 const dur=Object.hasOwn(o,'duration')?o.duration:source.duration;
 if(dur!==undefined&&dur!==null)created.duration=dur;
 m.pages.splice(index,0,created);
 relinkStoriesInOrder(m);
}
function applyRemovePage(m,o){
 exact(o,['op','page']);
 const idx=m.pages.findIndex(p=>p.id===key(o.page));
 if(idx<0)fail(404,'publishing_page_missing');
 if(m.pages.length<=1)fail(400,'publishing_model_invalid');
 m.pages.splice(idx,1);
 pruneEmptyStories(m);
}
function applyAddObject(m,o){
 exact(o,['op','page','object'],['asset']);
 const p=m.pages.find(x=>x.id===key(o.page));
 if(!p)fail(404,'publishing_page_missing');
 if(o.asset!==undefined){
  exact(o.asset,['id','sha256','bytes','mime']);key(o.asset.id);
  const prior=m.assets.find(a=>a.id===o.asset.id);
  if(prior){if(prior.sha256!==o.asset.sha256||prior.bytes!==o.asset.bytes||prior.mime!==o.asset.mime)fail(409,'publishing_asset_changed');}
  else m.assets.push(structuredClone(o.asset));
 }
 p.objects.push(structuredClone(o.object));
}
function applyRemoveObject(m,o){
 exact(o,['op','page','object']);
 const p=m.pages.find(x=>x.id===key(o.page));
 if(!p)fail(404,'publishing_page_missing');
 const target=key(o.object);
 const objIdx=p.objects.findIndex(i=>i.id===target);
 if(objIdx>=0){p.objects.splice(objIdx,1);return;}
 const frameIdx=p.frames.findIndex(f=>f.id===target);
 if(frameIdx>=0){p.frames.splice(frameIdx,1);pruneEmptyStories(m);return;}
 fail(404,'publishing_object_missing');
}
export function apply(model,operations){list(operations,64);if(!operations.length)fail(400,'publishing_no_operations');let m=structuredClone(model);for(const o of operations){
 if(o?.op==='set-frame'){exact(o,['op','frame','values']);key(o.frame);exact(o.values,[],['x','y','width','height','groupId','animation']);const frame=m.pages.flatMap(p=>p.frames).find(f=>f.id===o.frame);if(!frame)fail(404,'publishing_frame_missing');assignFields(frame,o.values,['groupId','animation']);}
 else if(o?.op==='set-link'){exact(o,['op','frame','nextFrame']);key(o.frame);if(o.nextFrame!==null)key(o.nextFrame);const f=m.pages.flatMap(p=>p.frames).find(f=>f.id===o.frame);if(!f)fail(404,'publishing_frame_missing');f.nextFrame=o.nextFrame;}
 else if(o?.op==='replace-story'){exact(o,['op','story','paragraphs']);const s=m.stories.find(s=>s.id===key(o.story));if(!s)fail(404,'publishing_story_missing');s.paragraphs=structuredClone(o.paragraphs);}
 else if(o?.op==='set-character-style'||o?.op==='set-paragraph-style'){exact(o,['op','name','values']);key(o.name);const target=o.op==='set-character-style'?'characterStyles':'paragraphStyles';Object.defineProperty(m[target],o.name,{value:structuredClone(o.values),writable:true,enumerable:true,configurable:true});}
 else if(o?.op==='set-page'){exact(o,['op','page','values']);exact(o.values,[],['width','height','bleed','margin','guides','masterId','duration']);const p=m.pages.find(p=>p.id===key(o.page));if(!p)fail(404,'publishing_page_missing');assignFields(p,o.values,['duration']);}
 else if(o?.op==='set-object'){exact(o,['op','page','object','values']);exact(o.values,[],['x','y','width','height','color','assetId','paragraph','style','groupId','animation']);const item=m.pages.find(p=>p.id===key(o.page))?.objects.find(i=>i.id===key(o.object));if(!item)fail(404,'publishing_object_missing');assignFields(item,o.values,['groupId','animation']);}
 else if(o?.op==='set-master'){exact(o,['op','master','objects']);const master=m.masters.find(s=>s.id===key(o.master));if(!master)fail(404,'publishing_master_missing');master.objects=structuredClone(o.objects);}
 else if(o?.op==='set-view'){exact(o,['op','pageView']);m.pageView=o.pageView;}
 else if(o?.op==='replace-layout'){exact(o,['op','pages','masters','stories','assets']);for(const k of ['pages','masters','stories','assets'])m[k]=structuredClone(o[k]);}
 else if(o?.op==='replace-model'){exact(o,['op','model']);const restored=validate(structuredClone(o.model));if(restored.title!==m.title)fail(400,'publishing_document_identity_immutable');m=restored;}
 else if(o?.op==='move-page'){exact(o,['op','page','index']);const from=m.pages.findIndex(p=>p.id===key(o.page));if(from<0)fail(404,'publishing_page_missing');const to=integer(o.index,0,m.pages.length-1);if(from!==to){const [moved]=m.pages.splice(from,1);m.pages.splice(to,0,moved);relinkStoriesInOrder(m);}}
 else if(o?.op==='create-master'){exact(o,['op','master'],['objects']);key(o.master);if(m.masters.length>=LIMITS.pages)fail(413,'publishing_capacity');if(m.masters.some(x=>x.id===o.master))fail(400,'publishing_duplicate_id');const objects=o.objects===undefined?[]:structuredClone(o.objects);if(!Array.isArray(objects))fail(400,'publishing_model_invalid');m.masters.push({id:o.master,objects});}
 else if(o?.op==='replace-image'){exact(o,['op','page','object','asset']);exact(o.asset,['id','sha256','bytes','mime']);key(o.asset.id);const item=m.pages.find(p=>p.id===key(o.page))?.objects.find(i=>i.id===key(o.object));if(!item)fail(404,'publishing_object_missing');if(item.kind!=='image')fail(400,'publishing_model_invalid');const prior=m.assets.find(a=>a.id===o.asset.id);if(prior){if(prior.sha256!==o.asset.sha256||prior.bytes!==o.asset.bytes||prior.mime!==o.asset.mime)fail(409,'publishing_asset_changed');}else m.assets.push(structuredClone(o.asset));item.assetId=o.asset.id;}
 else if(o?.op==='add-page')applyAddPage(m,o);
 else if(o?.op==='remove-page')applyRemovePage(m,o);
 else if(o?.op==='add-object')applyAddObject(m,o);
 else if(o?.op==='remove-object')applyRemoveObject(m,o);
 else fail(400,'publishing_operation_unsupported');
 }return validate(m);}
/** Supported publication format sizes in points. */
export const PAGE_SIZES=Object.freeze({letter:{width:612,height:792,margin:54},a4:{width:595.3,height:841.9,margin:54},a5:{width:419.5,height:595.3,margin:36},square:{width:540,height:540,margin:36},portrait:{width:540,height:675,margin:36},widescreen:{width:960,height:540,margin:36}});
export function initial(name,count=4,size){integer(count,1,8);title(name);if(size!==undefined)return blank(name,count,size);return validate({version:1,title:name,pageView:'facing',characterStyles:{default:{font:'Libertinus Serif',size:12,weight:400,style:'normal',color:[0,0,0]},header:{font:'Libertinus Serif',size:14,weight:700,style:'normal',color:[20,45,110]}},paragraphStyles:{body:{leading:3,spaceAfter:6,indent:0,align:'left'}},assets:[],masters:[{id:'master',objects:[{id:'header',kind:'text',x:36,y:24,width:360,height:30,paragraph:{style:'body',runs:[{text:name,style:'header'}]}},{id:'number',kind:'number',x:210,y:570,width:40,height:24,style:'default'}]}],pages:Array.from({length:count},(_,i)=>({id:'page'+(i+1),width:432,height:612,bleed:9,margin:36,guides:{x:[36,396],y:[72,540]},masterId:'master',objects:[],frames:[{id:'frame'+(i+1),storyId:'story',nextFrame:i===count-1?null:'frame'+(i+2),x:36,y:72,width:360,height:468}]})),stories:[{id:'story',firstFrame:'frame1',paragraphs:[{style:'body',runs:[{text:'Write your brochure here. Text flows through linked frames using the same native fonts and layout for preview and PDF.'}]}]}]});}
export const CONTRACT=Object.freeze({version:1,profile:'bounded-english-publishing',coordinates:'Points from trim top-left; bleed objects may extend only to declared bleed.',limits:LIMITS,renderer:'Typst0.15.1 native shaping/metrics/flow. Exact final PDF supplies previews.',fonts:{available:[...FONTS],weights:[400,700],styles:['normal','italic'],fallback:false,substitution:'Explicit set-character-style edit'},linkedStories:{uniformFrameSize:true,cycles:false,backwardReadingOrder:false},operations:['set-frame','set-link','replace-story','set-character-style','set-paragraph-style','set-page','set-object','set-master','set-view','replace-layout','replace-model','move-page','create-master','replace-image','add-page','remove-page','add-object','remove-object'],formats:['native-layout','embedded-font RGB PDF','PNG-preview','H.264 MP4 video'],unsupported:['PDF/X','CMYK','ICC/color-fidelity','spot-color','IDML','complex scripts','tables','footnotes','font packaging'],completion:'Saving appends immutable model history with baseRevision CAS. Render is a separate held job;202 is incomplete. Ready identifies complete pinned outputs. Download requires separate export permission.'});
function blank(name,count,size){
 const page=PAGE_SIZES[size];if(!page)fail(400,'publishing_page_size_unsupported');const {width,height,margin}=page;
 return validate({version:1,title:name,pageView:'single',characterStyles:{default:{font:'Libertinus Serif',size:12,weight:400,style:'normal',color:[0,0,0]}},paragraphStyles:{body:{leading:3,spaceAfter:6,indent:0,align:'left'}},assets:[],masters:[],
  pages:Array.from({length:count},(_,i)=>({id:'page'+(i+1),width,height,bleed:9,margin,guides:{x:[margin,width-margin],y:[margin,height-margin]},masterId:null,objects:[],frames:[]})),stories:[]});
}
export const CATALOG_SORTS=Object.freeze(['updated_desc','updated_asc','title_asc','revisions_desc']);
const CATALOG_KEYS=new Set(['q','sort','minRevisions']);
const CSV_FORMULA=/^[\s\u0000-\u001f]*[=+\-@\t\r]/;
function singleStr(raw,code){if(raw===undefined||raw===null)return '';if(typeof raw!=='string')fail(400,code);return raw;}
export function parseCatalogQuery(input){
 const src=input&&typeof input==='object'?input:{};
 for(const k of Object.keys(src))if(!CATALOG_KEYS.has(k))fail(400,'publishing_catalog_query_invalid');
 const q=singleStr(src.q,'publishing_catalog_query_invalid').trim();
 if(q.length>120)fail(400,'publishing_catalog_query_invalid');
 const sort=(singleStr(src.sort,'publishing_catalog_sort_invalid').trim().toLowerCase()||'updated_desc');
 if(!CATALOG_SORTS.includes(sort))fail(400,'publishing_catalog_sort_invalid');
 const rawMin=singleStr(src.minRevisions,'publishing_catalog_query_invalid').trim();
 let minRevisions=null;
 if(rawMin){if(!/^[1-9][0-9]?$|^100$/.test(rawMin))fail(400,'publishing_catalog_query_invalid');minRevisions=Number(rawMin);}
 return {q,sort,minRevisions};
}
export function filterAndSortDocuments(docs,filter){
 const needle=(filter.q||'').toLowerCase();
 const list=(Array.isArray(docs)?docs:[]).map(d=>({id:String(d.id||''),title:String(d.title||''),revision:Math.max(1,Number(d.revision)||1),updatedAt:d.updatedAt?String(d.updatedAt):''})).filter(d=>{
  if(filter.minRevisions!==null&&d.revision<filter.minRevisions)return false;
  if(!needle)return true;
  return `${d.title} ${d.id}`.toLowerCase().includes(needle);
 });
 const byUpdated=(a,b)=>b.updatedAt.localeCompare(a.updatedAt)||a.title.localeCompare(b.title)||a.id.localeCompare(b.id);
 if(filter.sort==='updated_asc')return list.sort((a,b)=>a.updatedAt.localeCompare(b.updatedAt)||a.title.localeCompare(b.title)||a.id.localeCompare(b.id));
 if(filter.sort==='title_asc')return list.sort((a,b)=>a.title.localeCompare(b.title,undefined,{sensitivity:'base'})||byUpdated(a,b));
 if(filter.sort==='revisions_desc')return list.sort((a,b)=>(b.revision-a.revision)||byUpdated(a,b));
 return list.sort(byUpdated);
}
export function summarizeDocuments(allDocs,filteredDocs){
 const all=Array.isArray(allDocs)?allDocs:[],shown=Array.isArray(filteredDocs)?filteredDocs:[];
 let totalRevisions=0,multiRevisionCount=0,latestUpdatedAt=null;
 for(const d of shown){
  const rev=Math.max(1,Number(d.revision)||1);
  totalRevisions+=rev;
  if(rev>1)multiRevisionCount+=1;
  if(d.updatedAt&&(!latestUpdatedAt||String(d.updatedAt)>latestUpdatedAt))latestUpdatedAt=String(d.updatedAt);
 }
 return {total:all.length,matched:shown.length,totalRevisions,multiRevisionCount,latestUpdatedAt};
}
export function csvCell(value){
 if(typeof value==='number')return Number.isFinite(value)?String(value):'';
 let textVal=value===null||value===undefined?'':String(value);
 if(CSV_FORMULA.test(textVal))textVal=`'${textVal}`;
 return /[",\r\n]/.test(textVal)?`"${textVal.replace(/"/g,'""')}"`:textVal;
}
export function documentsToCsv(docs){
 const lines=['id,title,revision,updated_at'];
 for(const d of Array.isArray(docs)?docs:[])lines.push([d.id,d.title,d.revision,d.updatedAt].map(csvCell).join(','));
 return `${lines.join('\r\n')}\r\n`;
}
export function buildDocumentsJsonExport(allDocs,filteredDocs,filter,exportedAt=new Date().toISOString()){
 return {schemaVersion:1,app:'publishing-studio',exportedAt,filter,summary:summarizeDocuments(allDocs,filteredDocs),documents:filteredDocs};
}
