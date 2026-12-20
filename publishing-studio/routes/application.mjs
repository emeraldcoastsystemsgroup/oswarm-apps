import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {bindRequest,access,permissions} from './authorization.mjs';
import {PublishingStore} from './project-store.mjs';
import {PublishingError,id,key,integer,exact,fail,LIMITS,CONTRACT,FONTS,ANIMATION_PRESETS,digest,parseCatalogQuery,filterAndSortDocuments,summarizeDocuments,documentsToCsv,buildDocumentsJsonExport} from './model.mjs';
import {TEMPLATES} from './templates.mjs';
import {removeAssetBackground} from './cutout.mjs';
import {resizeDocument} from './resize.mjs';
import {applyBrandKit} from './brand-kit.mjs';
import {listComments,addComment,replyComment,resolveComment,deleteComment} from './comments-store.mjs';
import {listSocialChannels,listSocialPosts,createSocialPost,cancelSocialPost,runDueSocialPosts} from './social-store.mjs';
import {beginVideo,produceVideo,videoJob,cancelVideoJob,abandonVideoJob} from './video-store.mjs';

const require=createRequire(import.meta.url),{Router,json}=require('express'),multer=require('multer');
const parse=json({limit:600000,strict:true});
const upload=multer({storage:multer.memoryStorage(),limits:{files:1,fileSize:LIMITS.assetBytes,fields:2,fieldSize:1024,parts:3}}).single('file');
const middleware=(fn,req,res)=>new Promise((done,reject)=>fn(req,res,error=>error?reject(error):done()));
const base='/api/publishing-studio';
const ANIM_NULLABLE={type:['object','null'],additionalProperties:false,properties:{preset:{type:'string',enum:[...ANIMATION_PRESETS]},duration:{type:'number',minimum:0.1,maximum:10},delay:{type:'number',minimum:0,maximum:20}},required:['preset','duration','delay']};
const ANIM_OBJECT={type:'object',additionalProperties:false,properties:ANIM_NULLABLE.properties,required:ANIM_NULLABLE.required};
const PARA_SCHEMA={type:'object',additionalProperties:false,properties:{style:{type:'string',minLength:1,maxLength:64},runs:{type:'array',minItems:1,maxItems:256,items:{type:'object',additionalProperties:false,properties:{text:{type:'string',minLength:0,maxLength:65536},style:{type:'string',minLength:1,maxLength:64}},required:['text']}}},required:['style','runs']};
const MASTER_OBJ_ITEM={type:'object',additionalProperties:false,properties:{id:{type:'string',minLength:1,maxLength:64},kind:{type:'string',enum:['text','number','image','rect']},x:{type:'number',minimum:-72,maximum:1440},y:{type:'number',minimum:-72,maximum:1440},width:{type:'number',minimum:1,maximum:1440},height:{type:'number',minimum:1,maximum:1440},paragraph:PARA_SCHEMA,style:{type:'string',minLength:1,maxLength:64},assetId:{type:'string',minLength:1,maxLength:64},color:{type:'array',minItems:3,maxItems:3,items:{type:'number',minimum:0,maximum:255}}},required:['id','kind','x','y','width','height']};
const PAGE_OBJ_ITEM={...MASTER_OBJ_ITEM,properties:{...MASTER_OBJ_ITEM.properties,groupId:{type:'string',minLength:1,maxLength:64},animation:ANIM_OBJECT}};

const OPERATION_SCHEMAS={
 'set-frame':{type:'object',additionalProperties:false,properties:{op:{type:'string',const:'set-frame'},frame:{type:'string',minLength:1,maxLength:64},values:{type:'object',additionalProperties:false,properties:{x:{type:'number',minimum:0,maximum:1440},y:{type:'number',minimum:0,maximum:1440},width:{type:'number',minimum:12,maximum:1440},height:{type:'number',minimum:12,maximum:1440},groupId:{type:['string','null'],maxLength:64},animation:ANIM_NULLABLE},required:[]}},required:['op','frame','values']},
 'set-link':{type:'object',additionalProperties:false,properties:{op:{type:'string',const:'set-link'},frame:{type:'string',minLength:1,maxLength:64},nextFrame:{type:['string','null'],maxLength:64}},required:['op','frame','nextFrame']},
 'replace-story':{type:'object',additionalProperties:false,properties:{op:{type:'string',const:'replace-story'},story:{type:'string',minLength:1,maxLength:64},paragraphs:{type:'array',minItems:1,maxItems:1024,items:PARA_SCHEMA}},required:['op','story','paragraphs']},
 'set-character-style':{type:'object',additionalProperties:false,properties:{op:{type:'string',const:'set-character-style'},name:{type:'string',minLength:1,maxLength:64},values:{type:'object',additionalProperties:false,properties:{font:{type:'string',enum:[...FONTS]},size:{type:'number',minimum:6,maximum:96},weight:{type:'integer',enum:[400,700]},style:{type:'string',enum:['normal','italic']},color:{type:'array',minItems:3,maxItems:3,items:{type:'number',minimum:0,maximum:255}}},required:['font','size','weight','style','color']}},required:['op','name','values']},
 'set-paragraph-style':{type:'object',additionalProperties:false,properties:{op:{type:'string',const:'set-paragraph-style'},name:{type:'string',minLength:1,maxLength:64},values:{type:'object',additionalProperties:false,properties:{leading:{type:'number',minimum:0,maximum:96},spaceAfter:{type:'number',minimum:0,maximum:96},indent:{type:'number',minimum:0,maximum:144},align:{type:'string',enum:['left','center','right']}},required:['leading','spaceAfter','indent','align']}},required:['op','name','values']},
 'set-page':{type:'object',additionalProperties:false,properties:{op:{type:'string',const:'set-page'},page:{type:'string',minLength:1,maxLength:64},values:{type:'object',additionalProperties:false,properties:{width:{type:'number',minimum:72,maximum:1440},height:{type:'number',minimum:72,maximum:1440},bleed:{type:'number',minimum:0,maximum:36},margin:{type:'number',minimum:0,maximum:720},duration:{type:['number','null'],minimum:0.5,maximum:30},guides:{type:'object',additionalProperties:false,properties:{x:{type:'array',minItems:0,maxItems:32,items:{type:'number',minimum:0,maximum:1440}},y:{type:'array',minItems:0,maxItems:32,items:{type:'number',minimum:0,maximum:1440}}},required:['x','y']},masterId:{type:['string','null'],maxLength:64}},required:[]}},required:['op','page','values']},
 'set-object':{type:'object',additionalProperties:false,properties:{op:{type:'string',const:'set-object'},page:{type:'string',minLength:1,maxLength:64},object:{type:'string',minLength:1,maxLength:64},values:{type:'object',additionalProperties:false,properties:{x:{type:'number',minimum:-72,maximum:1440},y:{type:'number',minimum:-72,maximum:1440},width:{type:'number',minimum:1,maximum:1440},height:{type:'number',minimum:1,maximum:1440},color:{type:'array',minItems:3,maxItems:3,items:{type:'number',minimum:0,maximum:255}},assetId:{type:'string',minLength:1,maxLength:64},paragraph:PARA_SCHEMA,style:{type:'string',minLength:1,maxLength:64},groupId:{type:['string','null'],maxLength:64},animation:ANIM_NULLABLE},required:[]}},required:['op','page','object','values']},
 'set-master':{type:'object',additionalProperties:false,properties:{op:{type:'string',const:'set-master'},master:{type:'string',minLength:1,maxLength:64},objects:{type:'array',minItems:0,maxItems:128,items:MASTER_OBJ_ITEM}},required:['op','master','objects']},
 'set-view':{type:'object',additionalProperties:false,properties:{op:{type:'string',const:'set-view'},pageView:{type:'string',enum:['single','facing']}},required:['op','pageView']},
 'replace-layout':{type:'object',additionalProperties:false,properties:{op:{type:'string',const:'replace-layout'},pages:{type:'array',minItems:1,maxItems:8,items:{type:'object',additionalProperties:false,properties:{id:{type:'string',minLength:1,maxLength:64},width:{type:'number',minimum:72,maximum:1440},height:{type:'number',minimum:72,maximum:1440},bleed:{type:'number',minimum:0,maximum:36},margin:{type:'number',minimum:0,maximum:720},duration:{type:'number',minimum:0.5,maximum:30},guides:{type:'object',additionalProperties:false,properties:{x:{type:'array',minItems:0,maxItems:32,items:{type:'number',minimum:0,maximum:1440}},y:{type:'array',minItems:0,maxItems:32,items:{type:'number',minimum:0,maximum:1440}}},required:['x','y']},masterId:{type:['string','null'],maxLength:64},objects:{type:'array',minItems:0,maxItems:128,items:PAGE_OBJ_ITEM},frames:{type:'array',minItems:0,maxItems:128,items:{type:'object',additionalProperties:false,properties:{id:{type:'string',minLength:1,maxLength:64},storyId:{type:'string',minLength:1,maxLength:64},nextFrame:{type:['string','null'],maxLength:64},x:{type:'number',minimum:0,maximum:1440},y:{type:'number',minimum:0,maximum:1440},width:{type:'number',minimum:12,maximum:1440},height:{type:'number',minimum:12,maximum:1440},groupId:{type:'string',minLength:1,maxLength:64},animation:ANIM_OBJECT},required:['id','storyId','nextFrame','x','y','width','height']}}},required:['id','width','height','bleed','margin','guides','masterId','objects','frames']}},masters:{type:'array',minItems:0,maxItems:8,items:{type:'object',additionalProperties:false,properties:{id:{type:'string',minLength:1,maxLength:64},objects:{type:'array',minItems:0,maxItems:128,items:MASTER_OBJ_ITEM}},required:['id','objects']}},stories:{type:'array',minItems:0,maxItems:16,items:{type:'object',additionalProperties:false,properties:{id:{type:'string',minLength:1,maxLength:64},firstFrame:{type:'string',minLength:1,maxLength:64},paragraphs:{type:'array',minItems:1,maxItems:1024,items:PARA_SCHEMA}},required:['id','firstFrame','paragraphs']}},assets:{type:'array',minItems:0,maxItems:32,items:{type:'object',additionalProperties:false,properties:{id:{type:'string',minLength:1,maxLength:64},sha256:{type:'string',minLength:64,maxLength:64},bytes:{type:'integer',minimum:1,maximum:4194304},mime:{type:'string',enum:['image/png','image/jpeg']}},required:['id','sha256','bytes','mime']}}},required:['op','pages','masters','stories','assets']},
};
const modelProperties={version:{type:'integer',const:1},title:{type:'string',minLength:1,maxLength:160},pageView:{type:'string',enum:['single','facing']},...Object.fromEntries(['pages','masters','stories','assets'].map(k=>[k,OPERATION_SCHEMAS['replace-layout'].properties[k]]))};
for(const [k,operation]of [['characterStyles','set-character-style'],['paragraphStyles','set-paragraph-style']])modelProperties[k]={type:'object',additionalProperties:true,description:'1 to 32 named styles using the exact '+operation+' values schema; full native validation applies.'};
OPERATION_SCHEMAS['replace-model']={type:'object',additionalProperties:false,properties:{op:{type:'string',const:'replace-model'},model:{type:'object',additionalProperties:false,properties:modelProperties,required:Object.keys(modelProperties)}},required:['op','model']};
OPERATION_SCHEMAS['move-page']={type:'object',additionalProperties:false,properties:{op:{type:'string',const:'move-page'},page:{type:'string',minLength:1,maxLength:64},index:{type:'integer',minimum:0,maximum:7}},required:['op','page','index']};
OPERATION_SCHEMAS['create-master']={type:'object',additionalProperties:false,properties:{op:{type:'string',const:'create-master'},master:{type:'string',minLength:1,maxLength:64},objects:{type:'array',minItems:0,maxItems:128,items:MASTER_OBJ_ITEM}},required:['op','master']};
OPERATION_SCHEMAS['replace-image']={type:'object',additionalProperties:false,properties:{op:{type:'string',const:'replace-image'},page:{type:'string',minLength:1,maxLength:64},object:{type:'string',minLength:1,maxLength:64},asset:{type:'object',additionalProperties:false,properties:{id:{type:'string',minLength:1,maxLength:64},sha256:{type:'string',minLength:64,maxLength:64},bytes:{type:'integer',minimum:1,maximum:4194304},mime:{type:'string',enum:['image/png','image/jpeg']}},required:['id','sha256','bytes','mime']}},required:['op','page','object','asset']};
OPERATION_SCHEMAS['add-page']={type:'object',additionalProperties:false,properties:{op:{type:'string',const:'add-page'},page:{type:'string',minLength:1,maxLength:64},index:{type:'integer',minimum:0,maximum:7},copyFromPage:{type:'string',minLength:1,maxLength:64},width:{type:'number',minimum:72,maximum:1440},height:{type:'number',minimum:72,maximum:1440},bleed:{type:'number',minimum:0,maximum:36},margin:{type:'number',minimum:0,maximum:720},duration:{type:['number','null'],minimum:0.5,maximum:30},guides:{type:'object',additionalProperties:false,properties:{x:{type:'array',minItems:0,maxItems:32,items:{type:'number',minimum:0,maximum:1440}},y:{type:'array',minItems:0,maxItems:32,items:{type:'number',minimum:0,maximum:1440}}},required:['x','y']},masterId:{type:['string','null'],maxLength:64}},required:['op']};
OPERATION_SCHEMAS['remove-page']={type:'object',additionalProperties:false,properties:{op:{type:'string',const:'remove-page'},page:{type:'string',minLength:1,maxLength:64}},required:['op','page']};
OPERATION_SCHEMAS['add-object']={type:'object',additionalProperties:false,properties:{op:{type:'string',const:'add-object'},page:{type:'string',minLength:1,maxLength:64},object:PAGE_OBJ_ITEM,asset:{type:'object',additionalProperties:false,properties:{id:{type:'string',minLength:1,maxLength:64},sha256:{type:'string',minLength:64,maxLength:64},bytes:{type:'integer',minimum:1,maximum:4194304},mime:{type:'string',enum:['image/png','image/jpeg']}},required:['id','sha256','bytes','mime']}},required:['op','page','object']};
OPERATION_SCHEMAS['remove-object']={type:'object',additionalProperties:false,properties:{op:{type:'string',const:'remove-object'},page:{type:'string',minLength:1,maxLength:64},object:{type:'string',minLength:1,maxLength:64}},required:['op','page','object']};

export const editingContract=()=>({...CONTRACT,requestKey:randomUUID(),requestKeyRule:"Copy requestKey unchanged from the just-read editing contract response for this new edit; never invent it. Read a fresh contract for each new intent; retry an uncertain result with the identical key and body.",operationSchemas:OPERATION_SCHEMAS,agentTransport:{endpoint:'/documents/:document/edits',field:'operationsJson',encoding:'JSON array of canonical operations; never code. Raw null retains model semantics.',maxInputBytes:16384,contractFirst:true,requestKey:'Fresh UUIDv4, exactly 36 characters including hyphens; never a label or counter.',approval:'Invoke publishing-apply-edits to hold a real native card; prose or ordinary JSON is not a proposal.',example:[{op:'replace-story',story:'story',paragraphs:[{style:'body',runs:[{style:'default',text:'Replacement text'}]}]}]}});
function selectedRevision(value){if(value===undefined)return;if(typeof value!=='string'||!/^(?:[1-9][0-9]?|100)$/.test(value))fail(400,'publishing_revision_invalid');return Number(value);}
function query(req,allowed=[]){if(Object.keys(req.query??{}).some(k=>!allowed.includes(k))||['x-oshal-tenant-id','x-tenant-id','x-oshal-owner','x-oshal-principal-id'].some(k=>req.headers?.[k]))fail(400,'publishing_personal_scope_only');}
function pathBody(req,param){const value={...req.body};if(value.id!==undefined){if(id(value.id)!==id(req.params[param]))fail(400,'publishing_path_body_mismatch');delete value.id;}return value;}
function assetPathBody(req){const value={...(req.body??{})};if(value.asset!==undefined){if(key(value.asset)!==key(req.params.asset))fail(400,'publishing_path_body_mismatch');delete value.asset;}return value;}
function contentSelection(input){const kind=input.format??'layout';if(!['layout','pdf','preview','mp4'].includes(kind))fail(400,'publishing_format_unsupported');let page;if(kind==='preview'){if(!/^[1-8]$/.test(String(input.page??'')))fail(400,'publishing_page_invalid');page=Number(input.page);}else if(input.page!==undefined)fail(400,'publishing_page_invalid');return{kind,page};}
function contentUrl(document,revision,kind,page,download=false){
 return `${base}/documents/${document}/revisions/${revision}/content?format=${kind}${page?`&page=${page}`:''}${download?'&download=1':''}`;
}

export async function artifactBytes(ctx,ref){
 if(typeof ref!=='string'||!/^art_[a-f0-9]{64}$/.test(ref))fail(400,'publishing_artifact_invalid');
 const original=await access(ctx,'asset.import');const meta=await ctx.intent('artifact.exchange',{op:'metadata',ref});
 if(!['image/png','image/jpeg'].includes(meta?.type)||!Number.isSafeInteger(meta.size)||meta.size<1||meta.size>LIMITS.assetBytes||typeof meta.sha256!=='string'||!/^[a-f0-9]{64}$/.test(meta.sha256))fail(400,'publishing_artifact_unsupported');
 const pieces=[];let offset=0;
 while(offset<meta.size){await access(ctx,'asset.import',original);const chunk=await ctx.intent('artifact.exchange',{op:'chunk',ref,offset});const data=typeof chunk?.dataBase64==='string'?Buffer.from(chunk.dataBase64,'base64'):Buffer.alloc(0);if(chunk?.ref!==ref||chunk.offset!==offset||chunk.size!==meta.size||!data.length||data.length>LIMITS.chunkBytes||data.toString('base64')!==chunk.dataBase64||offset+data.length>meta.size||chunk.done!==(offset+data.length===meta.size))fail(503,'publishing_artifact_chunk_invalid');pieces.push(data);offset+=data.length;}
 const data=Buffer.concat(pieces),latest=await ctx.intent('artifact.exchange',{op:'metadata',ref});if(latest?.size!==meta.size||latest.sha256!==meta.sha256||latest.type!==meta.type||digest(data)!==meta.sha256)fail(409,'publishing_artifact_source_changed');await access(ctx,'asset.import',original);return{data,mime:meta.type};
}

async function scheduleBackgroundJob(fixtureRuns,packageCtx,jobId,abandonFn,produceFn,{resumePdf=false}={}){
 let runs;
 try{runs=fixtureRuns??require('@/shared/package-runs');}catch{runs=null;}
 try{
  if(!runs)throw new Error('No continuation port');
  // Leave enough time to close the stage and settle after the render's deadline.
  await runs.keepRunAlive(jobId,345,'engine');
 }catch(error){
  if(resumePdf&&error?.message?.includes('background run limit reached or run id already kept')){
   // A competing request may still be reserving this job. Never abandon its receipt.
   const active=await Promise.resolve().then(()=>runs.status()).catch(()=>null);
   if(active?.runs?.some(run=>run.runId===jobId))return;
  }else{
   await abandonFn(jobId).catch(()=>{});
  }
  fail(503,'publishing_continuation_unavailable');
 }
 setImmediate(()=>{void runs.run(jobId,async()=>produceFn(new PublishingStore(bindRequest(packageCtx)),jobId)).then(()=>runs.runFinished(jobId,0),()=>runs.runFinished(jobId,1)).catch(()=>{});});
}

export function createPublishingRoutes(packageCtx,fixtureRuns){
 if(!packageCtx?.authorization?.registerResource)throw new Error('publishing_native_authorization_required');
 for(const resource of ['documents','assets'])packageCtx.authorization.registerResource(resource,{authorize:({actor,operation,grant})=>actor.isActive&&!!actor.issuer&&!!actor.sub&&!!actor.principalId&&Array.isArray(actor.tenantIds)&&actor.tenantIds.length===1&&grant.scope==='own'&&!grant.fields&&!operation.tenantId});
 const router=Router(),root=packageCtx.appPackageDir??resolve(import.meta.dirname,'..');
 const run=(permission,work,{body=false,queries=[]}={})=>async(req,res)=>{let ctx;try{query(req,queries);ctx=bindRequest(packageCtx);await access(ctx,permission);if(body)await middleware(body==='upload'?upload:parse,req,res);const result=await work(req,new PublishingStore(ctx),ctx);await access(ctx,permission);res.setHeader('Cache-Control','private, no-store');res.setHeader('X-Content-Type-Options','nosniff');if(result?.send)await result.send(res);else{const{httpStatus,...value}=result;if(httpStatus)res.status(httpStatus);res.json(value);}}catch(error){if(ctx)try{await access(ctx,permission);}catch(denial){error=denial;}if(res.headersSent)return;res.setHeader('Cache-Control','private, no-store');res.setHeader('X-Content-Type-Options','nosniff');const busy=['55P03','40P01','40001'].includes(error.code),limited=error.code?.startsWith('LIMIT_');res.status(busy?503:limited?413:error.status??503).json({error:busy?'publishing_storage_busy':error instanceof PublishingError?error.code:limited?'publishing_upload_limit':'publishing_service_unavailable',...(error instanceof PublishingError&&error.details?{details:error.details}:{}),...(busy?{retryAfterMs:100}:{})});}};
 router.get('/app',run('view',async(req)=>{if(req.query.document!==undefined)id(req.query.document);return{send:res=>res.type('html').sendFile(resolve(root,'tools/workbench.html'))};},{queries:['document','v','audience']}));
 for(const file of ['workbench.mjs','workbench.css','editor-foundation-adapter.mjs','publishing-shell.mjs','publishing-features.mjs','publishing-timeline.mjs','publishing-parity.mjs','story-runs.mjs','story-flow.mjs','publishing-inline.mjs'])router.get('/ui/'+file,run('view',async(req)=>{if(req.query.v!==undefined&&(typeof req.query.v!=='string'||!/^[A-Za-z0-9._-]{1,128}$/.test(req.query.v)))fail(400,'publishing_asset_version_invalid');return{send:res=>res.type(file.endsWith('.css')?'text/css':'text/javascript').sendFile(resolve(root,'tools',file))};},{queries:['v']}));
 router.get('/permissions',run('view',async(_req,_store,ctx)=>({permissions:await permissions(ctx),createProbe:Boolean(packageCtx.publicLinks||packageCtx.createProbe)})));
 router.get('/editing-contract',run('view',async()=>editingContract()));
 router.get('/templates',run('view',async()=>({templates:TEMPLATES})));
 router.get('/home-summary',run('read',async(_req,store)=>{const data=await store.list();return{metrics:[{label:'Owned publications',value:data.documents.length}],items:data.documents.slice(0,5).map(d=>({title:d.title,url:base+'/app?document='+d.id})),notes:['English, eight-page bounded publishing. Saved layouts and originals remain immutable; render separately.']};}));
 router.get('/assets',run('asset.read',(_req,store)=>store.assetList()));
 router.post('/assets/upload',run('asset.import',async(req,store)=>{if(!req.file?.buffer)fail(400,'publishing_file_required');exact(req.body,['title','requestKey']);return{...await store.upload({title:req.body.title,data:req.file.buffer,mime:req.file.mimetype,requestKey:req.body.requestKey}),httpStatus:201};},{body:'upload'}));
 router.post('/assets/import-artifact',run('asset.import',async(req,store,ctx)=>{exact(req.body,['ref','title','requestKey']);const source=await artifactBytes(ctx,req.body.ref);return{...await store.upload({title:req.body.title,requestKey:req.body.requestKey,...source}),httpStatus:201};},{body:true}));
 router.post('/assets/:asset/remove-background',run('asset.import',async(req,store,ctx)=>({...await removeAssetBackground(store,ctx,key(req.params.asset),assetPathBody(req)),httpStatus:201}),{body:true}));
 router.get('/assets/:asset/content',run('asset.read',async(req,store)=>{const saved=await store.assetContent(key(req.params.asset));return{send:res=>res.type(saved.mime).send(saved.data)};}));
 router.delete('/assets/:asset',run('asset.delete',(req,store)=>{exact(assetPathBody(req),[]);return store.assetRemove(key(req.params.asset));},{body:true}));
 router.get('/documents',run('read',(_req,store)=>store.list()));
 const sendCatalog=(kind,forceHead)=>run(kind==='summary'?'read':'export',async(req,store)=>{
  const filter=parseCatalogQuery(req.query);
  const all=(await store.list()).documents;
  const filtered=filterAndSortDocuments(all,filter);
  const isHead=forceHead||String(req.method||'GET').toUpperCase()==='HEAD';
  const mime=kind==='csv'?'text/csv; charset=utf-8':'application/json; charset=utf-8';
  const body=kind==='summary'?JSON.stringify({app:'publishing-studio',filter,summary:summarizeDocuments(all,filtered),documents:filtered})
   :kind==='csv'?documentsToCsv(filtered):`${JSON.stringify(buildDocumentsJsonExport(all,filtered,filter),null,2)}\n`;
  return {send:res=>{
   if(kind!=='summary')res.setHeader('Content-Disposition',`attachment; filename="publishing-documents.${kind}"`);
   res.setHeader('Content-Type',mime);
   res.setHeader('Content-Length',String(Buffer.byteLength(body,'utf8')));
   if(isHead){res.status(200).end();return;}
   res.status(200).send(body);
  }};
 },{queries:['q','sort','minRevisions']});
 const bindCatalog=(route,kind)=>{router.get(route,sendCatalog(kind,false));if(typeof router.head==='function')router.head(route,sendCatalog(kind,true));};
 bindCatalog('/catalog/summary','summary');
 bindCatalog('/catalog/export.csv','csv');
 bindCatalog('/catalog/export.json','json');
 router.post('/documents',run('create',(req,store)=>{exact(req.body,['title','pageCount','requestKey'],['size','templateId']);return store.create(req.body);},{body:true}));
 router.post('/documents/:document/resize',run('create',async(req,store,ctx)=>{await access(ctx,'read');return{...await resizeDocument(store,id(req.params.document),pathBody(req,'document')),httpStatus:201};},{body:true}));
 router.post('/documents/:document/apply-brand-kit',run('change',(req,store)=>applyBrandKit(store,id(req.params.document),pathBody(req,'document')),{body:true}));
 router.get('/documents/:document',run('read',async(req,store)=>{const result=await store.get(id(req.params.document),selectedRevision(req.query.revision));if(req.query.receipt!=='1')return result;const d=result.document;return{document:{id:d.id,title:d.title,revision:d.revision,currentRevision:d.currentRevision,sha256:d.sha256,pages:d.model.pages.length,stories:d.model.stories.length,assets:d.model.assets.length},history:result.history};},{queries:['revision','receipt']}));
 router.get('/documents/:document/model/:part/:offset',run('read',async(req,store)=>{const d=(await store.get(id(req.params.document),selectedRevision(req.query.revision))).document,part=req.params.part,offset=integer(Number(req.params.offset),0,524288);if(part==='complete'){const encoded=JSON.stringify(d.model);if(offset>encoded.length)fail(404,'publishing_model_part_unavailable');const text=encoded.slice(offset,offset+2048);return{document:d.id,revision:d.revision,modelSha256:d.sha256,part,encoding:'json-text-utf16',offset,text,totalCodeUnits:encoded.length,textSha256:digest(Buffer.from(encoded)),nextOffset:offset+text.length<encoded.length?offset+text.length:null};}const rows=['pages','masters','stories','assets'].includes(part)?d.model[part]:['paragraphStyles','characterStyles'].includes(part)?Object.entries(d.model[part]).map(([name,values])=>({name,values})):null;if(!rows||offset>=rows.length)fail(404,'publishing_model_part_unavailable');if(Buffer.byteLength(JSON.stringify(rows[offset]))>16384)fail(413,'publishing_model_part_requires_chunks',{part:'complete',offset:0});return{document:d.id,revision:d.revision,sha256:d.sha256,part,offset,total:rows.length,value:rows[offset],nextOffset:offset+1<rows.length?offset+1:null};},{queries:['revision']}));
 router.post('/documents/:document/revisions',run('change',(req,store)=>{const body=pathBody(req,'document');exact(body,['baseRevision','requestKey'],['operations','restoreRevision']);if(Object.hasOwn(body,'operations')===Object.hasOwn(body,'restoreRevision'))fail(400,'publishing_revision_input_invalid');return store.save(id(req.params.document),body);},{body:true}));
 router.post('/documents/:document/edits',run('change',(req,store)=>{const body=pathBody(req,'document');exact(body,['baseRevision','requestKey','operationsJson']);if(typeof body.operationsJson!=='string'||Buffer.byteLength(JSON.stringify(req.body))>16384)fail(413,'publishing_tool_input_limit');let operations;try{operations=JSON.parse(body.operationsJson);}catch{fail(400,'publishing_operations_json_invalid');}if(!Array.isArray(operations))fail(400,'publishing_operations_json_invalid');return store.save(id(req.params.document),{baseRevision:body.baseRevision,requestKey:body.requestKey,operations});},{body:true}));
 router.get('/documents/:document/comments',run('read',(req,store)=>listComments(store,id(req.params.document))));
 router.post('/documents/:document/comments',run('change',async(req,store)=>({...await addComment(store,id(req.params.document),pathBody(req,'document')),httpStatus:201}),{body:true}));
 router.post('/documents/:document/comments/:comment/replies',run('change',async(req,store)=>({...await replyComment(store,id(req.params.document),id(req.params.comment),req.body),httpStatus:201}),{body:true}));
 router.patch('/documents/:document/comments/:comment',run('change',(req,store)=>resolveComment(store,id(req.params.document),id(req.params.comment),req.body),{body:true}));
 router.delete('/documents/:document/comments/:comment',run('change',(req,store)=>{exact(req.body??{},[]);return deleteComment(store,id(req.params.document),id(req.params.comment));},{body:true}));
 router.get('/social/channels',run('read',(_req,_store,ctx)=>listSocialChannels(ctx)));
 router.post('/social/run-due',run('export',(req,store,ctx)=>{exact(req.body??{},[]);return runDueSocialPosts(store,ctx);},{body:true}));
 router.get('/documents/:document/social-posts',run('read',(req,store)=>listSocialPosts(store,id(req.params.document))));
 router.post('/documents/:document/social-posts',run('export',async(req,store,ctx)=>({...await createSocialPost(store,ctx,id(req.params.document),pathBody(req,'document')),httpStatus:201}),{body:true}));
 router.delete('/documents/:document/social-posts/:post',run('export',(req,store)=>{exact(req.body??{},[]);return cancelSocialPost(store,id(req.params.document),id(req.params.post));},{body:true}));
 router.post('/documents/:document/render',run('render',async(req,store)=>{const body=pathBody(req,'document');exact(body,['revision','requestKey']);const result=await store.begin(id(req.params.document),body);if(result.job.state==='queued')await scheduleBackgroundJob(fixtureRuns,packageCtx,result.job.id,j=>store.abandon(j),(s,j)=>s.produce(j),{resumePdf:true});return{...result,httpStatus:202};},{body:true}));
 router.post('/documents/:document/render-video',run('render',async(req,store)=>{const body=pathBody(req,'document');exact(body,['revision','requestKey']);const result=await beginVideo(store,id(req.params.document),body);if(result.created&&!result.replayed)await scheduleBackgroundJob(fixtureRuns,packageCtx,result.job.id,j=>abandonVideoJob(store,j),(s,j)=>produceVideo(s,j));return{...result,httpStatus:202};},{body:true}));
 router.get('/jobs/:job',run('job.read',async(req,store)=>({job:await store.job(id(req.params.job))})));
 router.post('/jobs/:job/cancel',run('job.manage',async(req,store)=>{exact(pathBody(req,'job'),[]);return{job:await store.cancel(id(req.params.job))};},{body:true}));
 router.get('/video-jobs/:job',run('job.read',async(req,store)=>({job:await videoJob(store,id(req.params.job))})));
 router.post('/video-jobs/:job/cancel',run('job.manage',async(req,store)=>{exact(pathBody(req,'job'),[]);return{job:await cancelVideoJob(store,id(req.params.job))};},{body:true}));
 router.get('/documents/:document/revisions/:revision/preview/:page',run('read',async(req,store)=>{const saved=await store.content(id(req.params.document),integer(Number(req.params.revision),1,100),'preview',integer(Number(req.params.page),1,8),'read');return{send:res=>res.type(saved.mime).send(saved.data)};}));
 router.get('/documents/:document/revisions/:revision/content',run('export',async(req,store)=>{
  const {kind,page}=contentSelection(req.query);
  const download=req.query.download;
  if(download!==undefined&&download!=='1')fail(400,'publishing_download_invalid');
  const document=id(req.params.document),revision=integer(Number(req.params.revision),1,100);
  const saved=await store.content(document,revision,kind,page,'export');
  const extension={layout:'json',pdf:'pdf',mp4:'mp4',preview:'png'}[kind];
  const stem=kind==='pdf'||download?String(saved.title||'publication').replace(/[^A-Za-z0-9_-]/g,'_'):'publication';
  const filename=download&&page?`${stem}-page-${page}`:stem;
  return{send:res=>{
   res.setHeader('Content-Disposition',`attachment; filename="${filename}.${extension}"`);
   res.type(download?'application/octet-stream':saved.mime).send(saved.data);
  }};
 },{queries:['format','page','download']}));
 router.post('/documents/:document/export',run('export',async(req,store)=>{
  const body=pathBody(req,'document');exact(body,['revision','format'],['page','download']);
  if(body.download!==undefined&&body.download!==true)fail(400,'publishing_download_invalid');
  const {kind,page}=contentSelection(body),revision=integer(body.revision,1,100),document=id(req.params.document);
  const saved=await store.content(document,revision,kind,page,'export');
  return {document,revision,format:kind,page:page??null,bytes:saved.bytes??saved.data.length,
   sha256:saved.sha256??digest(saved.data),contentUrl:contentUrl(document,revision,kind,page,body.download),
   requiresCurrentExport:true};
 },{body:true}));
 router.delete('/documents/:document',run('delete',(req,store)=>{exact(pathBody(req,'document'),[]);return store.remove(id(req.params.document));},{body:true}));
 return router;
}
