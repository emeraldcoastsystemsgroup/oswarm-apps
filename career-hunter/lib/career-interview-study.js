'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {resolveContainedRegularFile}=require('../routes/career-resume-preview');
const helper=require('./career-interview-helper');

/** The official documentation list the engine links from (one file for both). */
const DOCS=JSON.parse(fs.readFileSync(path.join(__dirname,'../engine/jobhunter/official_docs.json'),'utf8')).docs;
const host=url=>{try{return new URL(url).hostname;}catch{return '';}};
/** Every official documentation site, and those whose pages Career may read itself (manifest egress lists each). */
const OFFICIAL=new Set(Object.values(DOCS).map(d=>host(d.url))),READABLE=new Set(Object.values(DOCS).filter(d=>d.read).map(d=>host(d.url)));
/** At most this many topics a run writes, topics the person adds, and pages read for one topic. */
const RUN_TOPICS=4,MAX_ADDED=12,PAGES=3,PAGE_CHARS=4000,CALL_MS=6000,MARKS_LIMIT=65536;
const STOP=new Set('the and for with from into your their this that what when how use using used work working basics advanced intro introduction overview fundamentals'.split(' '));
/** Words a topic is often looked up by that its name does not hold. */
const ALSO={scal:['limit','capacity','throughput','performance'],perform:['throughput','latency','limit'],secur:['auth','permission'],test:['testing','unit'],deploy:['deployment','production']};

/** @description A topic's key, the rule the engine's cards keep. @param {string} name @returns {string} */
function slug(name){return String(name||'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,60).replace(/-+$/,'');}
/** @description A word's stem, crudely: "scaling" and "scale" both "scal". */
function stem(word){return word.replace(/(?:ations?|ings?|ed|es|e|s)$/,'')||word;}
/** @description The distinctive stems of some words. @returns {string[]} */
function stems(text){return [...new Set((String(text||'').toLowerCase().match(/[a-z][a-z0-9+#]{2,}/g)||[]).filter(w=>!STOP.has(w)).map(stem))];}
/** @description The official documentation key a topic's name points to: the longest key whose every word the name holds. @returns {string} */
function docsFor(name){
  const words=new Set((String(name).toLowerCase().match(/[a-z0-9+#]+/g)||[]).flatMap(w=>[w,w.replace(/script$/,'')]));
  const alias={'c++':'cpp','c#':'csharp','golang':'go','js':'javascript','postgres':'sql','postgresql':'sql'};
  for(const [w,k]of Object.entries(alias))if(words.has(w))words.add(k);
  return Object.keys(DOCS).filter(key=>key.split('-').every(part=>words.has(part))).sort((a,b)=>b.length-a.length)[0]||'';
}
/** @description A store file of this interview, contained in the person's store. @returns {string} */
function file(dir,id,suffix){return path.join(dir,'interviews',id+suffix);}
/** @description A JSON file of the person's store, or null. @returns {object|null} */
function readJson(dir,lexical,limit){
  if(!fs.existsSync(lexical))return null;
  const real=resolveContainedRegularFile(lexical,dir);
  if(!real||fs.statSync(real).size>limit)return null;
  try{return JSON.parse(fs.readFileSync(real,'utf8'));}catch{return null;}
}
/** @description What the person added, and the class Little Monsters made from the package. @returns {{version:1,added:Array,sent:object|null}} */
function readMarks(dir,id){
  const value=readJson(dir,file(dir,id,'-study-marks.json'),MARKS_LIMIT);
  return value?.version===1&&Array.isArray(value.added)?{version:1,added:value.added,sent:value.sent&&typeof value.sent==='object'?value.sent:null}:{version:1,added:[],sent:null};
}
/** @description Keeps the marks atomically, private to the person. @returns {void} */
function writeMarks(dir,id,marks){
  const folder=path.join(dir,'interviews');fs.mkdirSync(folder,{recursive:true,mode:0o700});
  const temp=path.join(folder,'.'+id+'-study-marks.'+crypto.randomUUID()+'.tmp');
  try{fs.writeFileSync(temp,JSON.stringify(marks),{mode:0o600,flag:'wx'});fs.renameSync(temp,file(dir,id,'-study-marks.json'));}
  finally{try{fs.unlinkSync(temp);}catch(e){if(e.code!=='ENOENT')throw e;}}
}
/** @description The notes the engine kept, or none. @returns {{topics:object,operation:object|null}} */
function readNotes(dir,id){
  const value=readJson(dir,file(dir,id,'-study.json'),1048576);
  return value?.version===1&&value.postingId===id&&value.topics&&typeof value.topics==='object'?value:{topics:{},operation:null};
}
/** @description The topics of one prep pack: the posting's technologies, then the ones the person added. @returns {Array<object>} */
function topics(record,marks){
  const out=new Map();
  for(const t of record?.plan?.technologies||[]){
    const key=slug(t.name);if(!key||out.has(key))continue;
    out.set(key,{key,name:String(t.name).slice(0,80),source:'posting',quote:String(t.primer||'').replace(/^The posting asks: "|"$/g,''),
      keyConcepts:(t.keyConcepts||[]).slice(0,5),readiness:t.readiness||'',docs:DOCS[t.docs]?t.docs:docsFor(t.name)});
  }
  for(const a of marks.added){if(!out.has(a.key))out.set(a.key,{key:a.key,name:a.name,source:'added',quote:'',keyConcepts:[],readiness:'',docs:docsFor(a.name)});}
  return [...out.values()];
}
/** @description The Study plan as the page shows it. @returns {object} */
function view(dir,id,record){
  const marks=readMarks(dir,id),notes=readNotes(dir,id),list=topics(record,marks);
  const shown=list.map(t=>{const n=notes.topics[t.key];return {...t,written:n?{at:n.meta?.builtAt||null,summary:n.meta?.summary||'',
    flashcards:n.flashcards?.length||0,quiz:n.quiz?.length||0,drills:n.drills?.length||0,sources:n.sources||[],research:n.meta?.research||null}:null};});
  return {topics:shown,operation:notes.operation||null,sent:marks.sent,
    counts:{total:shown.length,written:shown.filter(t=>t.written).length}};
}
/** @description A topic name the person may add: letters, digits and the marks technology names use. @returns {string|null} */
function topicName(value){
  const name=typeof value==='string'?value.replace(/\s+/g,' ').trim():'';
  return name.length>=2&&name.length<=60&&/^[\p{L}\p{N} +#./&()'-]+$/u.test(name)&&slug(name)?name:null;
}
/** @description Adds a topic the person typed; refused past MAX_ADDED. @returns {object|string} The topic, or why not. */
function addTopic(dir,id,record,value){
  const name=topicName(value);if(!name)return 'Name a topic in at most 60 letters, for example ABAP or Kubernetes.';
  const marks=readMarks(dir,id),key=slug(name);
  if(topics(record,marks).some(t=>t.key===key))return {key,name,existing:true};
  if(marks.added.length>=MAX_ADDED)return 'This prep pack has '+MAX_ADDED+' topics you added. Remove one first.';
  marks.added.push({key,name,at:new Date().toISOString()});writeMarks(dir,id,marks);return {key,name};
}
/** @description Removes a topic the person added. @returns {object|string} The plan, or why not. */
function removeTopic(dir,id,record,key){
  const marks=readMarks(dir,id);
  if(!marks.added.some(a=>a.key===key))return 'Only a topic you added can be removed.';
  marks.added=marks.added.filter(a=>a.key!==key);writeMarks(dir,id,marks);return view(dir,id,record);
}
/** @description Keeps the class Little Monsters made from this package: its address on this site and when it was sent. @returns {object|string} */
function markSent(dir,id,record,{classUrl,classId,progressUrl}){
  const local=v=>typeof v==='string'&&/^\/(?:api|cockpit)\/[A-Za-z0-9/_.?=&%-]{0,400}$/.test(v)&&!v.includes('..')?v:null;
  if(classUrl!==undefined&&classUrl!==null&&!local(classUrl))return 'The class address must be a page on this site.';
  const marks=readMarks(dir,id);
  marks.sent={at:new Date().toISOString(),classUrl:local(classUrl),classId:typeof classId==='string'?classId.slice(0,120):null,
    progressUrl:local(progressUrl)};
  writeMarks(dir,id,marks);return view(dir,id,record);
}
/** @description A page's own words: scripts, styles and page furniture left out, tags removed, entities decoded. @returns {string} */
function pageText(html){
  return String(html||'').replace(/<(script|style|noscript|svg|nav|header|footer|aside)\b[\s\S]*?<\/\1>/gi,' ')
    .replace(/<\/(?:p|div|li|h[1-6]|pre|tr|section)>/gi,'\n').replace(/<[^>]+>/g,' ')
    .replace(/&nbsp;/g,' ').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#0*39;|&apos;/g,"'").replace(/&amp;/g,'&')
    .replace(/&#?[a-z0-9]{2,8};/gi,' ').replace(/[ \t]+/g,' ').replace(/\s*\n\s*/g,'\n').trim();
}
/** @description One GET of an official page through Career's egress, inside the deadline. @returns {Promise<string>} The body, or ''. */
async function get(fetcher,url,deadline){
  const left=Math.min(CALL_MS,Math.floor(deadline-performance.now()));
  if(left<500||!READABLE.has(host(url))||!url.startsWith('https://'))return '';
  try{
    const r=await fetcher(url,{method:'GET',timeoutMs:left,signal:AbortSignal.timeout(left),headers:{accept:'text/html,application/xml'}});
    return r?.ok?String(await r.text()).slice(0,3000000):'';
  }catch{return '';}
}
/** @description Pages on the same official site a start page links to or its sitemap names, each with its words. @returns {Array<{url:string,words:string}>} */
function candidates(html,sitemap,start){
  const base=new URL(start),out=new Map();
  for(const m of String(html).matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]{0,300}?)<\/a>/gi)){
    try{const u=new URL(m[1],base);if(u.hostname===base.hostname&&u.protocol==='https:')out.set(u.origin+u.pathname,(out.get(u.origin+u.pathname)||'')+' '+pageText(m[2]));}catch{/* not a link */}
  }
  for(const m of String(sitemap).matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)){
    try{const u=new URL(m[1]);if(u.hostname===base.hostname&&!/\.xml(?:\.gz)?$/.test(u.pathname)&&!out.has(u.origin+u.pathname))out.set(u.origin+u.pathname,'');}catch{/* not a link */}
    if(out.size>20000)break;
  }
  return [...out].map(([url,words])=>({url,words:url.replace(/[/_.-]+/g,' ')+' '+words}));
}
/** @description The pages that share the most of the topic's own words, beyond the words its documentation is named by. @returns {string[]} */
function bestPages(list,topic,doc,start){
  const common=new Set(stems(doc.title+' '+topic.docs.replace(/-/g,' ')+' documentation docs reference guide'));
  const own=stems(topic.name+' '+(topic.keyConcepts||[]).join(' ')).filter(s=>!common.has(s));
  const wanted=new Set(own.flatMap(s=>[s,...(ALSO[s]||[]).map(stem)]));
  if(!wanted.size)return [];
  const prefix=new URL(start).pathname.replace(/\/[^/]*$/,'/');
  return list.filter(c=>c.url!==start).map(c=>{const have=new Set(stems(c.words));
    return {url:c.url,score:[...wanted].filter(w=>have.has(w)).length+(new URL(c.url).pathname.startsWith(prefix)?0.5:0)};})
    .filter(c=>c.score>=1).sort((a,b)=>b.score-a.score||a.url.length-b.url.length).slice(0,PAGES-1).map(c=>c.url);
}
/** @description Reads official documentation for one topic. @returns {Promise<{method:string,query:string,sources:Array<{title:string,url:string,text:string}>}>} */
async function research(topic,{web,fetcher,deadline}){
  const doc=DOCS[topic.docs]||null,site=doc?host(doc.url):'';
  if(typeof web?.search==='function'){
    const query=topic.name+(site?' site:'+site:' official documentation');
    try{
      const answer=await web.search(query,8),hits=(Array.isArray(answer?.results)?answer.results:[]).filter(r=>OFFICIAL.has(host(r?.url))&&String(r.url).startsWith('https://')).slice(0,PAGES);
      const sources=[];
      for(const hit of hits){
        let text=String(hit.snippet||hit.description||'');
        if(typeof web.read==='function'&&performance.now()<deadline-3000){try{text=String((await web.read({url:hit.url,maxChars:PAGE_CHARS}))?.content||text);}catch{/* the snippet stays */}}
        sources.push({title:String(hit.title||'').slice(0,200),url:String(hit.url),text:text.slice(0,PAGE_CHARS)});
      }
      return {method:'web-search',query,sources};
    }catch{/* the official site below */}
  }
  if(!doc||!READABLE.has(site))return {method:'model',query:'',sources:[]};
  const start=doc.url,html=await get(fetcher,start,deadline),sources=[];
  if(html)sources.push({title:doc.title,url:start,text:pageText(html).slice(0,PAGE_CHARS)});
  const sitemap=await get(fetcher,'https://'+site+'/sitemap.xml',deadline);
  for(const url of bestPages(candidates(html,/<urlset/i.test(sitemap)?sitemap:'',start),topic,doc,start)){
    const page=await get(fetcher,url,deadline);
    const title=(page.match(/<title[^>]*>([^<]{1,200})<\/title>/i)||[])[1];
    if(page)sources.push({title:pageText(title||'')||url,url,text:pageText(page).slice(0,PAGE_CHARS)});
  }
  return {method:'official-docs',query:site,sources:sources.filter(s=>s.text.length>200)};
}
/**
 * @description Reads official documentation for the topics that need notes and starts one engine run to write them.
 * @param {object} ctx The package context (pool, web). @param {string} sub The person. @param {string} dir Their store.
 * @param {number} id The job. @param {object} record The interview record (its guide's technologies).
 * @param {{keys?:string[],requestId?:string,fetcher?:Function,deadline:number,sent?:string}} options keys names the topics; none means
 * every topic with no note yet, at most RUN_TOPICS.
 * @returns {Promise<{started:object,requestId:string,keys:string[]}|null>} null when no topic needs a note.
 */
async function start(ctx,sub,dir,id,record,{keys,requestId=crypto.randomUUID(),fetcher=fetch,deadline,sent=''}){
  const plan=view(dir,id,record),wanted=keys?.length?plan.topics.filter(t=>keys.includes(t.key)):plan.topics.filter(t=>!t.written);
  const chosen=wanted.slice(0,RUN_TOPICS);
  if(!chosen.length)return null;
  const payload=[];
  for(const topic of chosen){
    const {written:_written,...plain}=topic;
    payload.push({...plain,research:await research(topic,{web:ctx?.web,fetcher,deadline}).catch(()=>({method:'model',query:'',sources:[]}))});
  }
  let text=JSON.stringify({topics:payload});
  while(text.length>60000)for(const t of payload){const s=t.research.sources.pop();if(s){text=JSON.stringify({topics:payload});break;}}
  // Required here: the dispatcher reaches kernel modules only the package host resolves.
  const {runCareerCliAsync}=require('../routes/career-engine-dispatch');
  const started=await runCareerCliAsync(ctx.pool,sub,['interview-study'],{CH_JOB:String(id),CH_REQUEST_ID:requestId,CH_STUDY:text,
    CH_START_GATE:helper.startGate(requestId),CH_SENT_MAIL:sent});
  if(started?.started)helper.openStartGate(dir,requestId);
  return {started,requestId,keys:chosen.map(t=>t.key)};
}
module.exports={slug,stems,docsFor,topics,view,readMarks,readNotes,addTopic,removeTopic,markSent,topicName,pageText,candidates,bestPages,research,start,DOCS,READABLE,OFFICIAL};
