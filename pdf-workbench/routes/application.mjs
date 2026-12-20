import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {bindRequest,access,permissions} from './authorization.mjs';
import {PdfStore} from './project-store.mjs';
import {findFormFields} from './form-lookup.mjs';
import {engine} from './engine-client.mjs';
import {contentObjects} from '../tools/content-model.mjs';
import {
 searchDocumentPages,buildAnnotationsCsv,buildAnnotationsJson,
 annotationsCsvFilename,annotationsJsonFilename,summarizeDocumentAnnotations,
 normalizeAnnotationFilter,MAX_SEARCH_QUERY,
} from '../tools/search-and-report.mjs';
import {PdfError,id,integer,exact,fail,LIMITS,editingContract,digest,readablePages} from './model.mjs';

const require=createRequire(import.meta.url),{Router,json}=require('express'),multer=require('multer');
const parse=json({limit:12*1024*1024,strict:true});
const upload=multer({storage:multer.memoryStorage(),limits:{files:1,fileSize:LIMITS.bytes,fields:2,fieldSize:1024,parts:3}}).single('file');
const middleware=(fn,req,res)=>new Promise((done,reject)=>fn(req,res,error=>error?reject(error):done()));

async function readableObjects(store,document,{fullText=false}={}){
 const sources=await store.editingSources(document.id,document.revision),inspection=await store.inspectSaved(document.id,document.revision);
 return document.model.pages.flatMap((page,index)=>{
  const srcPage=page.blank?{cropBox:page.cropBox,objects:[],objectCount:0}:sources.find(s=>s.id===page.source)?.pages[page.index];
  return contentObjects(srcPage,document.model,page.id,inspection.pages[index]).map(({image,text,...object})=>({...object,...(text===undefined?{}:{text:fullText?text:Array.from(text).slice(0,512).join(''),textLength:text.length,textTruncated:Boolean(object.textTruncated)||!fullText&&text.length>512}),...(image?{hasImage:true}:{})}));
 });
}

function revision(value){if(value===undefined)return;if(typeof value!=='string'||! /^(?:[1-9][0-9]?|100)$/.test(value))fail(400,'pdf_invalid_revision');return Number(value);}
function closedRequest(req){if(Object.keys(req.query??{}).some(key=>/owner|tenant|issuer|subject/i.test(key))||req.headers?.['x-oshal-tenant-id']||req.headers?.['x-tenant-id'])fail(400,'pdf_personal_scope_only');}
function pathBody(req,param){const value={...req.body};if(value.id!==undefined){if(id(value.id)!==id(req.params[param]))fail(400,'pdf_path_body_mismatch');delete value.id;}return value;}

/** Ordinary native artifact chunks retain the original caller and producer's current source/grants. */
export async function artifactBytes(ctx,ref){
 if(typeof ref!=='string'||! /^art_[a-f0-9]{64}$/.test(ref))fail(400,'pdf_invalid_artifact');
 const meta=await ctx.intent('artifact.exchange',{op:'metadata',ref});if(meta.type!=='application/pdf'||!Number.isSafeInteger(meta.size)||meta.size<5||meta.size>LIMITS.bytes||typeof meta.sha256!=='string'||! /^[a-f0-9]{64}$/.test(meta.sha256))fail(400,'pdf_artifact_unsupported');
 const pieces=[];let offset=0;
 while(offset<meta.size){await access(ctx,'create');const chunk=await ctx.intent('artifact.exchange',{op:'chunk',ref,offset});const data=typeof chunk?.dataBase64==='string'?Buffer.from(chunk.dataBase64,'base64'):Buffer.alloc(0);if(chunk.ref!==ref||chunk.offset!==offset||chunk.size!==meta.size||!data.length||data.length>65536||data.toString('base64')!==chunk.dataBase64||offset+data.length>meta.size||chunk.done!==(offset+data.length===meta.size))fail(503,'pdf_artifact_invalid_chunk');pieces.push(data);offset+=data.length;}
 const data=Buffer.concat(pieces),latest=await ctx.intent('artifact.exchange',{op:'metadata',ref});if(latest.size!==meta.size||latest.sha256!==meta.sha256||latest.type!==meta.type||digest(data)!==meta.sha256)fail(409,'pdf_artifact_source_changed');await access(ctx,'create');return data;
}

async function readModelPart(req,store){
 const d=(await store.get(id(req.params.document),revision(req.query.revision))).document,part=req.params.part,offset=integer(Number(req.params.offset),0,4095),query=req.query.query;
 if(part.startsWith('form-fields:'))return findFormFields(d,{query:part.slice(12),offset:String(offset)});
 if(part==='form-fields'&&query!==undefined)return findFormFields(d,{query,offset:String(offset)});
 if(query!==undefined&&(typeof query!=='string'||!query.length||query.length>128||!['objects','object-text','image-assets'].includes(part)))fail(400,'pdf_invalid_field_lookup_part');
 let rows;
 if(part==='objects'||part==='object-text'){
  rows=await readableObjects(store,d,{fullText:part==='object-text'});if(query!==undefined)rows=rows.filter(object=>object.page+'/'+object.id===query);
  if(part==='object-text'){
   if(!query||rows.length!==1||typeof rows[0].text!=='string')fail(404,'pdf_content_object_unavailable');
   const text=rows[0].text;if(offset>text.length||offset>0&&/[\uDC00-\uDFFF]/.test(text[offset])&&/[\uD800-\uDBFF]/.test(text[offset-1]))fail(400,'pdf_invalid_text_offset');
   let end=Math.min(text.length,offset+1024);if(end<text.length&&/[\uD800-\uDBFF]/.test(text[end-1]))end--;
   return{document:d.id,revision:d.revision,part,page:rows[0].page,object:rows[0].id,offset,total:text.length,value:text.slice(offset,end),truncated:Boolean(rows[0].textTruncated),nextOffset:end<text.length?end:null};
  }
 }else if(part==='image-assets'){rows=(await store.imageList()).assets;if(query!==undefined)rows=rows.filter(asset=>asset.id===query||asset.title.toLocaleLowerCase().includes(query.toLocaleLowerCase()));}
 else rows=part==='pages'?readablePages(d):part==='annotations'?d.model.annotations:part==='fields'?Object.entries(d.model.fields).map(([name,value])=>({name,value})):part==='form-fields'?d.inspection.fields:null;
 if(!rows||offset>=rows.length)fail(404,'pdf_model_part_unavailable');
 return{document:d.id,revision:d.revision,part,offset,total:rows.length,value:rows[offset],nextOffset:offset+1<rows.length?offset+1:null};
}

function mountExtensionRoutes(router,run){
 router.get('/preferences',run('view',(_req,store)=>store.getPreferences()));
 router.put('/preferences',run('view',(req,store)=>store.savePreferences(req.body),true));
 router.get('/signatures',run('read',(_req,store)=>store.listSignatures()));
 router.post('/signatures',run('change',(req,store)=>store.saveSignature(req.body),true));
 router.get('/signatures/:signature/content',run('read',async(req,store)=>{const s=await store.signatureContent(id(req.params.signature));return{send:res=>res.type(s.type).send(s.data)};}));
 router.post('/signatures/:signature/place',run('change',(req,store)=>store.placeSignatureAsset(id(req.params.signature),req.body),true));
 router.delete('/signatures/:signature',run('delete',(req,store)=>store.removeSignature(id(req.params.signature))));
 router.post('/documents/from-photos',run('create',(req,store)=>store.createFromPhotos(req.body),true));
 router.get('/documents/:document/pages/:page/words',run('read',(req,store)=>store.pageWords(id(req.params.document),id(req.params.page),revision(req.query.revision))));
 router.post('/documents/:document/compress',run('change',(req,store)=>store.compressDocument(id(req.params.document),pathBody(req,'document')),true));
 router.post('/documents/:document/convert',run('export',async(req,store)=>{
  const body=pathBody(req,'document');exact(body,['format','revision']);
  const rev=body.revision===undefined?undefined:integer(body.revision,1,100),docId=id(req.params.document);
  const out=await store.convertDocument(docId,{format:body.format,revision:rev});
  return{format:out.format,type:out.type,bytes:out.bytes,sha256:out.sha256,filename:out.filename,approximateLayout:true,downloadUrl:`/api/pdf-workbench/documents/${docId}/export/${out.format}`+(rev?`?revision=${rev}`:'')};
 },true));
 router.post('/documents/:document/export',run('export',async(req,store)=>{
  const body=pathBody(req,'document');exact(body,['revision']);
  const rev=body.revision===undefined?undefined:integer(body.revision,1,100),docId=id(req.params.document);
  const saved=await store.content(docId,rev,'export');
  const base=saved.title.replace(/[^a-zA-Z0-9._-]+/g,'-').replace(/^-+|-+$/g,'').slice(0,80)||'document';
  const filename=base.toLowerCase().endsWith('.pdf')?base:`${base}.pdf`;
  return{ok:true,documentId:docId,revision:saved.revision,sha256:digest(saved.data),bytes:saved.data.length,filename,downloadUrl:`/api/pdf-workbench/documents/${docId}/revisions/${saved.revision}/content`};
 },true));
 router.get('/documents/:document/navigate',run('read',async(req,store)=>{
  const docId=id(req.params.document),rev=revision(req.query.revision),rawPage=req.query.page;
  if(typeof rawPage!=='string'||!/^[1-9][0-9]*$/.test(rawPage))fail(400,'pdf_invalid_page_selection');
  const pageNum=integer(Number(rawPage),1,LIMITS.pages);
  const d=(await store.get(docId,rev)).document,totalPages=d.model.pages.length;
  if(pageNum>totalPages)fail(400,'pdf_invalid_page_selection');
  const pageObj=d.model.pages[pageNum-1];
  return{ok:true,documentId:d.id,revision:d.revision,page:pageNum,pageId:pageObj.id,totalPages,openUrl:`/api/pdf-workbench/app?document=${d.id}&page=${pageNum}`,surfaceOp:{op:'custom',name:'pdf:go-to-page',data:{documentId:d.id,page:pageNum,pageId:pageObj.id}}};
 }));
 router.get('/documents/:document/export/:format',run('export',async(req,store)=>{
  const out=await store.convertDocument(id(req.params.document),{format:req.params.format,revision:revision(req.query.revision)});
  return{send:res=>{res.setHeader('Content-Disposition',`attachment; filename="${out.filename}"`);res.type(out.type).send(out.data);}};
 }));
}

function parseAnnotationFilterQuery(query){
 try{return normalizeAnnotationFilter({kind:query?.kind,q:query?.q});}
 catch{fail(400,'pdf_invalid_annotation_filter');}
}

function mountSearchAndReportRoutes(router,run){
 router.get('/documents/:document/search',run('read',async(req,store,ctx)=>{
  const docId=id(req.params.document),rev=revision(req.query.revision),rawQ=typeof req.query.q==='string'?req.query.q.trim():'';
  if(!rawQ||rawQ.length>MAX_SEARCH_QUERY)fail(400,'pdf_invalid_search_query');
  const caseSensitive=req.query.caseSensitive==='1'||req.query.caseSensitive==='true';
  const wholeWord=req.query.wholeWord==='1'||req.query.wholeWord==='true';
  const saved=await store.content(docId,rev,'read');
  const extracted=await engine(ctx,{op:'text',data:saved.data.toString('base64')});
  const found=searchDocumentPages(extracted.pages,rawQ,{caseSensitive,wholeWord,maxMatches:50});
  const matches=found.matches.map(m=>({...m,pageId:saved.model.pages[m.pageIndex]?.id??null,openUrl:`/api/pdf-workbench/app?document=${docId}&page=${m.page}`}));
  return{ok:true,documentId:docId,revision:saved.revision,query:found.query,caseSensitive,wholeWord,totalMatches:found.totalMatches,matchedPages:found.matchedPages,truncated:found.truncated,matches};
 }));
 router.get('/documents/:document/annotations/summary',run('read',async(req,store)=>{
  const filter=parseAnnotationFilterQuery(req.query);
  const doc=(await store.get(id(req.params.document),revision(req.query.revision))).document;
  return{ok:true,...summarizeDocumentAnnotations(doc,filter)};
 }));
 const serveAnnotationsFile=(format,headOnly)=>run('export',async(req,store)=>{
  const filter=parseAnnotationFilterQuery(req.query);
  const doc=(await store.get(id(req.params.document),revision(req.query.revision))).document;
  const isJson=format==='json';
  const body=isJson?buildAnnotationsJson(doc,filter):buildAnnotationsCsv(doc,filter);
  const filename=isJson?annotationsJsonFilename(doc.title):annotationsCsvFilename(doc.title);
  const contentType=isJson?'application/json; charset=utf-8':'text/csv; charset=utf-8';
  const byteLen=Buffer.byteLength(body,'utf8');
  return{send:res=>{
   res.setHeader('Content-Type',contentType);
   res.setHeader('Content-Disposition',`attachment; filename="${filename}"`);
   res.setHeader('Content-Length',String(byteLen));
   if(headOnly){res.status(200).end();return;}
   res.status(200).send(body);
  }};
 });
 router.get('/documents/:document/annotations.csv',serveAnnotationsFile('csv',false));
 router.get('/documents/:document/annotations.json',serveAnnotationsFile('json',false));
 if(typeof router.head==='function'){
  router.head('/documents/:document/annotations.csv',serveAnnotationsFile('csv',true));
  router.head('/documents/:document/annotations.json',serveAnnotationsFile('json',true));
 }
}

export function createPdfRoutes(packageCtx,fixtureRuns){
 if(!packageCtx?.authorization?.registerResource)throw new Error('pdf_native_authorization_required');
 packageCtx.authorization.registerResource('documents',{authorize:({actor,operation,grant})=>actor.isActive&&!!actor.issuer&&!!actor.sub&&grant.scope==='own'&&!grant.fields&&!operation.tenantId});
 const router=Router(),root=packageCtx.appPackageDir??resolve(import.meta.dirname,'..');
 const run=(permission,work,body=false)=>async(req,res)=>{let ctx;try{closedRequest(req);ctx=bindRequest(packageCtx);await access(ctx,permission);if(body)await middleware(body==='upload'?upload:parse,req,res);const result=await work(req,new PdfStore(ctx),ctx);await access(ctx,permission);res.setHeader('Cache-Control','private, no-store');res.setHeader('X-Content-Type-Options','nosniff');if(result?.send)await result.send(res);else{const{httpStatus,...value}=result;if(httpStatus)res.status(httpStatus);res.json(value);}}catch(error){if(ctx)try{await access(ctx,permission);}catch(denial){error=denial;}if(res.headersSent)return;const busy=['55P03','40P01','40001'].includes(error.code);res.status(busy?503:error.status??503).json({error:busy?'pdf_storage_busy':error instanceof PdfError?error.code:error.code?.startsWith('LIMIT_')?'pdf_upload_limit':'pdf_service_unavailable',...(busy?{retryAfterMs:100}:{})});}};
 router.get('/app',run('view',async()=>({send:res=>res.type('html').sendFile(resolve(root,'tools/workbench.html'))})));
 for(const file of ['workbench.mjs','workbench.css','editor.mjs','editor-tools.mjs','editor-sheets.mjs','content-model.mjs','page-organize.mjs','search-and-report.mjs'])router.get('/ui/'+file,run('view',async()=>({send:res=>res.type(file.endsWith('.css')?'text/css':'text/javascript').sendFile(resolve(root,'tools',file))})));
 mountExtensionRoutes(router,run);
 mountSearchAndReportRoutes(router,run);
 router.post('/documents/:document/draft-preview',run('change',(req,store)=>store.draftPreview(id(req.params.document),req.body),true));
 router.get('/permissions',run('view',async(_req,_store,ctx)=>({permissions:await permissions(ctx)})));
 router.get('/documents/:document/editing-sources',run('read',async(req,store)=>{const document=id(req.params.document),version=revision(req.query.revision);return{sources:await store.editingSources(document,version),inspection:await store.inspectSaved(document,version)};}));
 router.get('/image-assets',run('read',(_req,store)=>store.imageList()));
 router.post('/image-assets',run('change',async(req,store)=>{if(!req.file)fail(400,'pdf_image_asset_required');exact(req.body,['title','requestKey']);return store.uploadImage({...req.body,data:req.file.buffer});},'upload'));
 router.delete('/image-assets/:asset',run('delete',(req,store)=>store.removeImage(id(req.params.asset))));
 router.get('/editing-contract',run('view',async()=>editingContract()));
 router.get('/home-summary',run('read',async(_req,store)=>{const data=await store.list();return{metrics:[{label:'Owned PDFs',value:data.documents.length}],items:data.documents.slice(0,5).map(d=>({title:d.title,url:'/api/pdf-workbench/app?document='+d.id})),notes:['Source files remain immutable; edits are saved as new PDF revisions.']};}));
 router.get('/sources',run('read',async(req,store)=>{const result=await store.sourceList();return req.query.receipt==='1'?{sources:result.sources.map(({id,title,bytes,sha256,pages,fields})=>({id,title,bytes,sha256,pages:pages.length,fields:fields.length}))}:result;}));
 router.post('/sources/upload',run('create',async(req,store)=>{if(!req.file?.buffer)fail(400,'pdf_file_required');exact(req.body,['title','requestKey']);return store.upload({title:req.body.title??req.file.originalname,data:req.file.buffer,requestKey:req.body.requestKey});},'upload'));
 router.post('/sources/import-artifact',run('create',async(req,store,ctx)=>{exact(req.body,['ref','title','requestKey']);return store.upload({title:req.body.title,data:await artifactBytes(ctx,req.body.ref),requestKey:req.body.requestKey});},true));
 router.delete('/sources/:source',run('delete',(req,store)=>store.removeSource(id(req.params.source))));
 router.get('/documents',run('read',(_req,store)=>store.list()));
 router.post('/documents',run('create',(req,store)=>store.create(req.body),true));
 router.get('/documents/:document',run('read',async(req,store)=>{const result=await store.get(id(req.params.document),revision(req.query.revision));if(req.query.receipt!=='1')return result;const d=result.document;return{document:{id:d.id,title:d.title,revision:d.revision,currentRevision:d.currentRevision,sha256:d.inspection.sha256,bytes:d.inspection.bytes,pages:readablePages(d),annotations:d.model.annotations.length,fieldValues:Object.keys(d.model.fields).length,formFields:d.inspection.fields.length},history:result.history};}));
 router.get('/documents/:document/model/:part/:offset',run('read',readModelPart));
 router.get('/documents/:document/text',run('read',async(req,store,ctx)=>{const saved=await store.content(id(req.params.document),revision(req.query.revision),'read');return engine(ctx,{op:'text',data:saved.data.toString('base64')});}));
 router.get('/documents/:document/text/:page/:offset',run('read',async(req,store,ctx)=>{const saved=await store.content(id(req.params.document),revision(req.query.revision),'read'),page=integer(Number(req.params.page),0,31),offset=integer(Number(req.params.offset),0,1048576),result=await engine(ctx,{op:'text',data:saved.data.toString('base64')});const found=result.pages[page];if(!found||offset>found.text.length)fail(404,'pdf_text_unavailable');const text=found.text.slice(offset,offset+4096);return{page,offset,text,truncated:found.truncated,totalCodeUnits:found.text.length,nextOffset:offset+text.length<found.text.length?offset+text.length:null};}));
 router.get('/documents/:document/forms/find',run('read',async(req,store)=>findFormFields((await store.get(id(req.params.document),revision(req.query.revision))).document,{query:req.query.query,offset:req.query.offset})));
 router.get('/documents/:document/forms',run('read',async(req,store)=>({fields:(await store.get(id(req.params.document),revision(req.query.revision))).document.inspection.fields})));
 router.get('/documents/:document/pages/:page/preview',run('read',async(req,store)=>{const saved=await store.content(id(req.params.document),revision(req.query.revision),'read'),page=saved.model.pages.findIndex(p=>p.id===id(req.params.page));if(page<0)fail(404,'pdf_page_unavailable');const preview=await store.render('read',{op:'preview',data:saved.data.toString('base64'),page,side:1200});const data=Buffer.from(preview.data??'','base64');if(preview.type!=='image/png'||preview.bytes!==data.length||digest(data)!==preview.sha256||data.length>LIMITS.bytes||data.subarray(0,8).toString('hex')!=='89504e470d0a1a0a')fail(503,'pdf_preview_invalid');return{send:res=>res.type('image/png').send(data)};}));
 const start=kind=>run(kind==='ocr'?'ocr':'change',async(req,store)=>{
  const result=await store.begin(id(req.params.document),pathBody(req,'document'),kind);
  if(result.created&&!result.replayed){let runs;try{runs=fixtureRuns??require('@/shared/package-runs');await runs.keepRunAlive(result.job.id,300,'engine');}catch{await store.abandon(result.job.id,kind).catch(()=>{});fail(503,'pdf_continuation_unavailable');}
   setImmediate(()=>{void runs.run(result.job.id,async()=>new PdfStore(bindRequest(packageCtx)).produce(result.job.id)).then(()=>runs.runFinished(result.job.id,0),()=>runs.runFinished(result.job.id,1)).catch(()=>{});});
  }return{...result,httpStatus:202};
 },true);
 router.post('/documents/:document/revisions',start('revision'));
 router.post('/documents/:document/ocr',start('ocr'));
 router.get('/jobs/:job',run('job.read',async(req,store)=>{const job=await store.job(id(req.params.job));if(job.kind==='ocr'&&job.result)job.result={...job.result,pages:job.result.pages.map(({id,page,language,quality,confidence,text,words})=>({id,page,language,quality,confidence,textCodeUnits:text.length,words:words.length}))};return{job};}));
 router.get('/jobs/:job/ocr/:page/:offset',run('ocr',async(req,store)=>{const job=await store.job(id(req.params.job),'ocr');if(job.kind!=='ocr'||job.state!=='ready')fail(404,'pdf_ocr_unavailable');const page=integer(Number(req.params.page),0,9),offset=integer(Number(req.params.offset),0,1048576),found=job.result.pages[page];if(!found||offset>found.text.length)fail(404,'pdf_ocr_unavailable');const text=found.text.slice(offset,offset+4096);return{job:job.id,page:found.page,pageId:found.id,language:found.language,quality:found.quality,confidence:found.confidence,offset,text,totalCodeUnits:found.text.length,nextOffset:offset+text.length<found.text.length?offset+text.length:null,originalUnchanged:true};}));
 router.post('/jobs/:job/cancel',run('job.manage',async(req,store)=>{exact(pathBody(req,'job'),[]);return{job:await store.cancel(id(req.params.job))};},true));
 router.get('/documents/:document/revisions/:revision/content',run('export',async(req,store)=>{const saved=await store.content(id(req.params.document),integer(Number(req.params.revision),1,100));return{send:res=>{res.setHeader('Content-Disposition','attachment; filename="document.pdf"');res.type('application/pdf').send(saved.data);}};}));
 router.delete('/documents/:document',run('delete',(req,store)=>store.remove(id(req.params.document))));
 return router;
}
