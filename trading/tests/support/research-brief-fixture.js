/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Synthetic saved strategies and backtest runs shaped like real ones for the research read: strategies saved through the shipped POST /portfolio/strategies (daily models and Congress baskets with their filing evidence), runs from the shipped POST /portfolio/backtest, cloned into the same store double with their embedded strategy copy and account and profile snapshots. Made-up owners and symbols only; no broker, order or real record.
 */
'use strict';
const {application}=require('./native-portfolio-host');
const {PRESETS}=require('../../routes/strategy/policies');

const OWNER='owner-a';
const binding={accountId:'a',connectionKey:'owned-login'};
const SYMBOLS=Array.from({length:40},(_,i)=>'SY'+String.fromCharCode(65+Math.floor(i/26))+String.fromCharCode(65+i%26));
const pad=n=>String(n).padStart(2,'0');

/**
 * @description Made-up House and Senate purchase disclosures inside the host clock's 90-day window.
 * @param {number} count How many filings.
 * @returns {object[]} Disclosure rows shaped like the World archive's.
 */
function congressTrades(count){
 return Array.from({length:count},(_,i)=>({tradeId:'syn-'+i,ticker:SYMBOLS[i%SYMBOLS.length],representative:'Synthetic Filer '+(i%23),chamber:i%2?'Senate':'House',direction:'buy',
  transactionDate:'2026-09-'+pad(1+i%28),disclosureDate:'2026-10-'+pad(1+i%20),transactionType:'Purchase',amount:'$1,001 - $15,000',
  assetDescription:'Synthetic Holding '+i+' Common Stock',ptrLink:'https://disclosures-clerk.house.gov/public_disc/ptr-pdfs/2026/synthetic-'+i+'.pdf',source:'quiver-congress'}));
}

/**
 * @description A save body for the i-th synthetic strategy: a Congress basket, a 20-name daily stock model, the retirement preset or the margin preset.
 * @param {number} i Index. @param {string} name Strategy name.
 * @returns {object} POST /portfolio/strategies body.
 */
function strategyBody(i,name){
 const kind=i%4;
 if(kind===0){const picked=SYMBOLS.slice((i*3)%30,(i*3)%30+10).sort();
  return {name,congressSelection:picked,config:{modelVersion:2,kind:'monthly-trend',assets:picked.map(symbol=>({symbol,weightPct:10})),lookbackSessions:63,rebalanceSessions:20,topN:10,grossExposurePct:100,transactionCostBps:10,marginAprPct:null,maintenancePct:null,fractionalShares:true}};}
 if(kind===1){const {name:_preset,...config}=PRESETS['quant-stock-daily'];return {name,config:{...config,assets:SYMBOLS.slice(i%20,i%20+20).map(symbol=>({symbol,weightPct:5}))}};}
 const {name:_preset,...config}=PRESETS[kind===2?'retirement-defensive-daily':'quant-margin-daily'];
 return {name,config:{...config,grossExposurePct:config.grossExposurePct-(i%5)}};
}

/** A record as the store double holds it (saveRecord's row). */
function row(id,kind,payload,createdAt){return {record_id:id,user_sub:OWNER,kind,payload:JSON.stringify(payload),created_at:createdAt};}

/**
 * @description Start the shipped portfolio routes over the store double, with the Congress archive answering made-up filings.
 * @param {import('node:test').TestContext} t Test context (closes the server).
 * @param {{filings?:number}} [opts] How many Congress filings the archive answers.
 * @returns {Promise<object>} The host, a request helper and the store double.
 */
async function host(t,{filings=45}={}){
 const fixture=application(),intent=fixture.ctx.intent,trades=congressTrades(filings);
 fixture.ctx.intent=async(name,input)=>name==='feeds.congress_trades'?{source:'world_congress_trades',trades:trades.filter(r=>r.chamber===input.chamber).slice(0,200)}:intent(name,input);
 const server=await new Promise(resolve=>{const s=fixture.app.listen(0,'127.0.0.1',()=>resolve(s));});
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const call=async(path,body,owner=OWNER)=>{
  const response=await fetch('http://127.0.0.1:'+server.address().port+'/api/trading/portfolio'+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json','x-fixture-owner':owner},...(body?{body:JSON.stringify(body)}:{})});
  return {status:response.status,body:await response.json()};
 };
 const req=async(path,body,owner)=>(await call(path,body,owner)).body;
 return {...fixture,call,req};
}

/**
 * @description Save strategies through the shipped route, run two real backtests, and clone runs (embedded strategy copy, snapshots, result) up to the count.
 * @param {object} h Host from host(). @param {{strategies:number,runs:number,saved?:number,nameOf?:(i:number)=>string}} counts How many of each; `saved` go through the route, the rest are clones.
 * @returns {Promise<{strategies:object[],templates:object}>} The saved strategies (newest last) and the real run templates.
 */
async function seed(h,{strategies,runs,saved=Math.min(strategies,12),nameOf=i=>'Synthetic strategy '+i}){
 await h.req('/profiles',{...binding,label:'Synthetic taxable',registration:'taxable'});
 const made=[];
 for(let i=0;i<saved;i++){const r=await h.req('/strategies',strategyBody(i,nameOf(i)));if(!r.strategy)throw Error('fixture save refused: '+r.error);made.push(r.strategy);}
 const base=Date.parse(made.at(-1).createdAt);
 for(let i=saved;i<strategies;i++){
  const {id:_id,createdAt:_at,...data}=made[i%saved],id='strategy-clone-'+i,createdAt=new Date(base+i*1000).toISOString();
  h.records.set(OWNER+'|'+id,row(id,'strategy',{...data,name:nameOf(i)},createdAt));made.push({...data,name:nameOf(i),id,createdAt});
 }
 const templates={};
 for(const s of [made[0],made[3]]){const r=await h.req('/backtest',{...binding,strategyId:s.id,startDate:'2026-02-02',endDate:'2026-10-23'});if(r.run?.status!=='completed')throw Error('fixture backtest '+r.run?.status);templates[s.config.modelVersion]=JSON.parse(h.records.get(OWNER+'|'+r.run.id).payload);h.records.delete(OWNER+'|'+r.run.id);}
 const runBase=base+strategies*1000;
 for(let j=0;j<runs;j++){
  const s=made[j%made.length],template=templates[s.config.modelVersion===2?2:3],id='run-clone-'+j;
  h.records.set(OWNER+'|'+id,row(id,'run',{...template,strategyId:s.id,strategy:s},new Date(runBase+j*1000).toISOString()));
 }
 return {strategies:made,templates};
}

/**
 * @description Today's research read (origin/main before 1.62.7) computed from the store double's rows, for the unchanged-answer guard.
 * @param {Map<string,object>} records Store double rows. @param {string} owner Owner. @param {Date} at Route clock.
 * @returns {object} The full answer the screens read.
 */
function todaysResearch(records,owner,at){
 const list=kind=>[...records.values()].filter(r=>r.user_sub===owner&&r.kind===kind).sort((a,b)=>b.created_at.localeCompare(a.created_at)).slice(0,501).map(r=>({...JSON.parse(String(r.payload)),id:String(r.record_id),createdAt:new Date(r.created_at).toISOString()}));
 const [strategies,runs,records2,profiles]=[list('strategy'),list('run'),list('review'),list('profile')];
 const approvals=new Map(records2.filter(r=>r.status==='research-approved'&&r.reviewId).map(r=>[r.reviewId,r]));
 const reviews=records2.filter(r=>!r.reviewId).map(r=>{const a=approvals.get(r.id);return a?{...r,status:'research-approved',approvedAt:a.approvedAt,approvalId:a.id}:{...r,status:at.getTime()>=Date.parse(r.expiresAt)?'expired':r.status};});
 const accounts=profiles.map(p=>({accountId:p.accountId,connectionKey:p.connectionKey,label:p.label,strategyId:p.strategyId??null}));
 return {strategyPresets:PRESETS,strategies,runs:runs.slice(0,100).map(({history,result,...r})=>({...r,metrics:result?.metrics,window:result?.window,costs:result?.costs,maintenanceTriggered:result?.maintenanceTriggered,validation:result?.validation})),reviews,accounts,liveExecutionAvailable:false};
}

module.exports={OWNER,binding,host,seed,todaysResearch,strategyBody};
