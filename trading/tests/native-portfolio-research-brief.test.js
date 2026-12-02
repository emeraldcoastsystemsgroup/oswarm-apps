/** CHANGE LOG
 * 2 | maintainer@emeraldcoastsystemsgroup.com | 1.62.7 review: accountClass is only a daily strategy's saved class (null otherwise); an older strategy carries its borrowing rule under its own names; the Congress summary keeps the evidence's caveat; the budget's last fallbacks are measured and end in ids and names or a refusal; an id given twice or not at all is refused; 120-character CJK names stay within the budget.
 * 1 | maintainer@emeraldcoastsystemsgroup.com | 1.62.7: the bot's strategy lookup fits what a bot can read. GET /portfolio/research answered 259,518 bytes on production and the kernel shows a bot at most 64 KB of one answer, so the concierge saw only "exceeded the observation bound". view=brief holds the answer to 48,000 bytes as the kernel wraps it, whatever is saved; view=strategy reads one strategy in full; the answer without a view is unchanged for the screens. Shipped routes over the store double with made-up owners.
 */
'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {PRESETS}=require('../routes/strategy/policies');
const {researchBrief,strategyDetail}=require('../routes/trading-portfolio-research-brief');
const {OWNER,binding,host,seed,todaysResearch}=require('./support/research-brief-fixture');

const BUDGET=48000;
const NO_RUN_BULK=['strategy','accountSnapshot','profileSnapshot','history','result'];
/** The bytes the kernel's observation measures: {"status":<code>,"body":<answer>} as compact JSON text. */
const observed=(status,body)=>Buffer.byteLength(JSON.stringify({status,body}));
const bytes=value=>Buffer.byteLength(JSON.stringify(value));

/** Every saved id and name is listed, or counted in `trimmed`; listed rows are the newest, in order. */
function assertEveryStrategyListedOrCounted(brief,full){
 assert.ok(brief.strategies.length<=full.strategies.length);
 brief.strategies.forEach((s,i)=>{assert.equal(s.id,full.strategies[i].id);assert.equal(s.name,full.strategies[i].name);});
 const counted=brief.trimmed?.strategies?.leftOut??0;
 assert.equal(brief.strategies.length+counted,full.strategies.length,'every saved strategy id is listed or counted');
}

/** The run rows carry the backtest numbers and never the embedded copies. */
function assertBriefRuns(brief,full){
 assert.ok(brief.runs.length<=20);assert.equal(brief.runsTotal,full.runs.length);
 brief.runs.forEach((r,i)=>{
  for(const key of NO_RUN_BULK)assert.equal(r[key],undefined,'a brief run carries no '+key);
  const source=full.runs[i];
  assert.deepEqual({id:r.id,strategyId:r.strategyId,strategyName:r.strategyName,accountId:r.accountId,connectionKey:r.connectionKey,createdAt:r.createdAt,status:r.status},
   {id:source.id,strategyId:source.strategyId,strategyName:source.strategy.name,accountId:source.accountId,connectionKey:source.connectionKey,createdAt:source.createdAt,status:source.status});
  for(const key of ['window','metrics','costs','maintenanceTriggered','validation'])assert.deepEqual(r[key],source[key],key);
 });
}

test('the brief research read fits what a bot can read and keeps the presets, accounts and every strategy',async t=>{
 const h=await host(t),{strategies}=await seed(h,{strategies:12,runs:20});
 const full=await h.req('/research'),brief=await h.call('/research?view=brief');
 const sizes=Object.fromEntries(Object.entries(strategies[0]).map(([k,v])=>[k,bytes(v)]));
 t.diagnostic(`full ${bytes(full)} bytes (strategies ${bytes(full.strategies)}, runs ${bytes(full.runs)}); brief observed ${observed(brief.status,brief.body)} bytes; Congress strategy keys ${JSON.stringify(sizes)}`);
 assert.ok(bytes(full)>200000,'the fixture is as large as the production answer');
 assert.equal(brief.status,200);
 assert.ok(observed(200,brief.body)<=BUDGET,'brief answer within the budget: '+observed(200,brief.body));
 assert.deepEqual(brief.body.strategyPresets,PRESETS);
 assert.deepEqual(brief.body.accounts,full.accounts);assert.deepEqual(brief.body.reviews,full.reviews);
 assert.equal(brief.body.liveExecutionAvailable,false);
 assertEveryStrategyListedOrCounted(brief.body,full);
 assert.equal(brief.body.strategies.length,12,'twelve strategies are all listed');
 assertBriefRuns(brief.body,full);
 const detailed=brief.body.strategies.filter(s=>s.config);
 assert.ok(detailed.length>=1);
 for(const s of detailed){
  const saved=full.strategies.find(x=>x.id===s.id);
  assert.deepEqual(s.config,saved.config,'every setting the person chose');
  assert.equal(s.model,saved.config.kind);assert.equal(s.modelVersion,saved.config.modelVersion);assert.equal(s.createdAt,saved.createdAt);assert.equal(s.parentId,saved.parentId);
  assert.equal(s.universeEvidence,undefined,'the filing evidence stays in the detail lookup');
  if(saved.universeEvidence){const e=saved.universeEvidence;assert.deepEqual(s.universe,{source:e.source,readAt:e.readAt,selectedSymbols:e.selectedSymbols,historicalCongressStrategyValidated:false,note:e.note},'the basket keeps its caveat');assert.ok(e.source&&e.note);}
 }
 const retirement=detailed.find(s=>s.preset==='retirement-defensive-daily');
 assert.ok(retirement,'the retirement preset strategy is described');assert.equal(retirement.accountClass,'retirement-cash');
 const monthly=detailed.find(s=>s.model==='monthly-trend');
 assert.equal(monthly.accountClass,null,'an older model has no saved account class');assert.equal(monthly.borrowing,false);assert.match(monthly.accountRule,/^Over 100% gross exposure needs a confirmed taxable margin account/);
 assert.ok(!JSON.stringify(brief.body).includes('"any"'),'no computed class');
 if(brief.body.trimmed){assert.match(brief.body.trimmed.note,/trading_strategy_detail/);assert.equal(brief.body.trimmed.runs.kept,brief.body.runs.length);}
});

test('growth: 300 saved strategies and 100 runs stay within the budget and every id is listed or counted',async t=>{
 const h=await host(t);await seed(h,{strategies:300,runs:100});
 const full=await h.req('/research'),brief=await h.call('/research?view=brief');
 t.diagnostic(`full ${bytes(full)} bytes; brief observed ${observed(brief.status,brief.body)} bytes; trimmed ${JSON.stringify({...brief.body.trimmed,note:undefined})}`);
 assert.equal(brief.status,200);assert.ok(observed(200,brief.body)<=BUDGET,'within the budget: '+observed(200,brief.body));
 const trimmed=brief.body.trimmed;
 assert.ok(trimmed,'the answer says it was trimmed');
 assert.equal(trimmed.runs.kept,brief.body.runs.length);assert.equal(trimmed.runs.kept+trimmed.runs.leftOut,100);
 assert.equal(trimmed.strategyDetail.kept+trimmed.strategyDetail.leftOut,300);
 assert.equal(brief.body.strategies.filter(s=>s.config).length,trimmed.strategyDetail.kept);
 assert.match(trimmed.note,/trading_strategy_detail/);
 assertEveryStrategyListedOrCounted(brief.body,full);
 assert.equal(brief.body.strategies.length,300,'300 ids and names still fit');
 assert.deepEqual(brief.body.strategyPresets,PRESETS);assert.deepEqual(brief.body.accounts,full.accounts);
 assertBriefRuns(brief.body,full);
});

test('an older strategy carries the borrowing rule the package applies, never a computed account class',async t=>{
 const h=await host(t);await seed(h,{strategies:4,runs:0});
 const old=(extra,id)=>h.records.set('owner-a|'+id,{record_id:id,user_sub:'owner-a',kind:'strategy',created_at:new Date(Date.now()+60000).toISOString(),payload:JSON.stringify({name:id,parentId:null,researchOnly:true,...extra})});
 old({config:{modelVersion:2,kind:'monthly-trend',assets:[{symbol:'SYAA',weightPct:100}],grossExposurePct:150}},'older-150');
 old({config:{modelVersion:2,kind:'monthly-trend',assets:[{symbol:'SYAA',weightPct:100}],grossExposurePct:80}},'older-80');
 old({},'no-config');
 const v1=(await h.req('/strategies',{name:'Levered v1',config:{modelVersion:1,kind:'allocation',assets:[{symbol:'SYAA',weightPct:100}],lookbackSessions:20,rebalanceSessions:20,topN:1,grossExposurePct:150,transactionCostBps:10,marginAprPct:8,maintenancePct:30,fractionalShares:false}})).strategy;
 const rows=new Map((await h.req('/research?view=brief')).strategies.map(r=>[r.id,r]));
 for(const [id,borrowing] of [['older-150',true],['older-80',false],[v1.id,true]]){
  const r=rows.get(id);assert.equal(r.accountClass,null,id);assert.equal(r.borrowing,borrowing,id);
  assert.equal(r.accountRule,'Over 100% gross exposure needs a confirmed taxable margin account to backtest or review; the package does not restrict otherwise.',id);
 }
 const bare=rows.get('no-config');assert.equal(bare.accountClass,null);assert.equal(bare.borrowing,undefined);assert.equal(bare.config,null);
 const daily=[...rows.values()].find(r=>r.preset==='quant-margin-daily');assert.equal(daily.accountClass,'taxable-margin');assert.equal(daily.borrowing,undefined);
});

test('300 strategies named with 120 CJK characters (360 bytes each) stay within the budget',async t=>{
 const h=await host(t);await seed(h,{strategies:300,runs:20,nameOf:i=>[...String(i).padStart(3,'0')].map(d=>'\u3007\u4e00\u4e8c\u4e09\u56db\u4e94\u516d\u4e03\u516b\u4e5d'[d]).join('')+'\u6226\u7565'.repeat(59).slice(0,117)});
 const full=await h.req('/research'),brief=await h.call('/research?view=brief');
 assert.ok(full.strategies.every(x=>x.name.length===120&&Buffer.byteLength(x.name)===360));assert.equal(new Set(full.strategies.map(x=>x.name)).size,300);
 assert.equal(brief.status,200);assert.ok(observed(200,brief.body)<=BUDGET,'within the budget: '+observed(200,brief.body));
 assertEveryStrategyListedOrCounted(brief.body,full);assert.deepEqual(brief.body.strategyPresets,PRESETS);
});

test('the budget\'s last fallbacks are measured: ids and names with a note, then a refusal; one strategy too large is refused',()=>{
 const strategies=Array.from({length:30},(_,i)=>({id:'s'+i,name:'Strategy '+i,createdAt:'2026-10-0'+(1+i%9)+'T00:00:00.000Z',config:{modelVersion:3,kind:'quant-margin-daily',accountClass:'taxable-margin',grossExposurePct:75}}));
 const full={strategyPresets:PRESETS,strategies,runs:[],reviews:[],accounts:[{accountId:'a',connectionKey:'k',label:'A',strategyId:null}],liveExecutionAvailable:false};
 const small=researchBrief(full,[],1500);
 assert.ok(observed(200,small)<=1500,'measured: '+observed(200,small));
 assert.equal(small.strategyPresets,undefined,'the presets alone are over this budget');
 assert.ok(small.strategies.length>0&&small.strategies.every(s=>Object.keys(s).join()==='id,name'));
 assert.equal(small.strategies.length+small.trimmed.strategies.leftOut,30);assert.match(small.trimmed.note,/trading_strategy_detail/);
 assert.throws(()=>researchBrief(full,[],40),e=>e.status===413&&e.code==='answer_too_large');
 assert.ok(observed(200,strategyDetail(strategies[0],[],PRESETS,400))<=400);
 assert.throws(()=>strategyDetail(strategies[0],[],PRESETS,100),e=>e.status===413&&e.code==='answer_too_large');
});

test('growth to the store limit: 500 strategies with 120-character names still fit, ids listed or counted',async t=>{
 const h=await host(t);await seed(h,{strategies:500,runs:100,nameOf:i=>('Synthetic strategy '+i+' ').padEnd(120,'x')});
 const full=await h.req('/research'),brief=await h.call('/research?view=brief');
 assert.equal(brief.status,200);assert.ok(observed(200,brief.body)<=BUDGET,'within the budget: '+observed(200,brief.body));
 assertEveryStrategyListedOrCounted(brief.body,full);
 assert.ok(brief.body.trimmed.strategies.leftOut>0,'the oldest rows are counted, not listed');
 assert.deepEqual(brief.body.strategyPresets,PRESETS);assert.deepEqual(brief.body.accounts,full.accounts);
});

test('the research read without a view is unchanged for the same records (the screens read it)',async t=>{
 const h=await host(t);await seed(h,{strategies:12,runs:20});
 const run=[...h.records.values()].find(r=>r.kind==='run'&&JSON.parse(r.payload).strategy.config.modelVersion===3);
 const pending=(await h.req('/reviews',{runId:run.record_id})).review;assert.ok(pending,'a review is prepared');
 const second=(await h.req('/reviews',{runId:run.record_id})).review;
 assert.equal((await h.req('/reviews/'+second.id+'/approve',{confirm:true,fingerprint:second.fingerprint})).approval.status,'research-approved');
 const full=await h.call('/research');
 assert.equal(full.status,200);
 assert.equal(JSON.stringify(full.body),JSON.stringify(todaysResearch(h.records,OWNER,new Date('2026-10-25T06:00:00Z'))),'byte for byte');
 assert.equal(full.body.reviews.length,2);
});

test('view=strategy reads one saved strategy in full with its runs; an unknown or another owner\'s id is not found',async t=>{
 const h=await host(t);await seed(h,{strategies:12,runs:20});
 const full=await h.req('/research');
 for(const saved of full.strategies.slice(0,4)){
  const detail=await h.call('/research?view=strategy&id='+encodeURIComponent(saved.id));
  assert.equal(detail.status,200);assert.ok(observed(200,detail.body)<=BUDGET,'within the budget');
  assert.deepEqual(detail.body.strategy,saved,'the strategy as saved, every setting');
  const own=full.runs.filter(r=>r.strategyId===saved.id);
  assert.equal(detail.body.runsTotal,own.length);assert.deepEqual(detail.body.runs.map(r=>r.id),own.map(r=>r.id));
  for(const r of detail.body.runs){for(const key of NO_RUN_BULK)assert.equal(r[key],undefined);assert.deepEqual(r.metrics,own.find(x=>x.id===r.id).metrics);}
  assert.equal(detail.body.liveExecutionAvailable,false);
 }
 const notFound={error:'record_not_found',message:'This saved record was not found for your account.'};
 const unknown=await h.call('/research?view=strategy&id=no-such-strategy');assert.equal(unknown.status,404);assert.deepEqual(unknown.body,notFound);
 const foreign=await h.call('/research?view=strategy&id='+encodeURIComponent(full.strategies[0].id),undefined,'owner-b');assert.equal(foreign.status,404);assert.deepEqual(foreign.body,notFound);
 for(const query of ['','&id=a&id=b']){const r=await h.call('/research?view=strategy'+query);assert.equal(r.status,400,query);assert.equal(r.body.error,'record_required',query);}
 const bad=await h.call('/research?view=everything');assert.equal(bad.status,400);assert.equal(bad.body.error,'view_invalid');
});

test('view=strategy holds one strategy with very large filing evidence to the budget and says what it left out',async t=>{
 const h=await host(t,{filings:400});await h.req('/profiles',{...binding,label:'Synthetic taxable',registration:'taxable'});
 const picked=['SYAA','SYAB','SYAC'],saved=(await h.req('/strategies',{name:'Large basket',congressSelection:picked,config:{modelVersion:2,kind:'monthly-trend',assets:picked.map(symbol=>({symbol,weightPct:100/3})),lookbackSessions:63,rebalanceSessions:20,topN:3,grossExposurePct:100,transactionCostBps:10,marginAprPct:null,maintenancePct:null,fractionalShares:true}})).strategy;
 assert.ok(bytes(saved)>BUDGET,'the saved record alone is over the budget: '+bytes(saved));
 const detail=await h.call('/research?view=strategy&id='+encodeURIComponent(saved.id));
 assert.equal(detail.status,200);assert.ok(observed(200,detail.body)<=BUDGET,'within the budget: '+observed(200,detail.body));
 assert.deepEqual(detail.body.strategy.config,saved.config);assert.equal(detail.body.strategy.name,saved.name);
 assert.deepEqual(detail.body.strategy.universeEvidence.selectedSymbols,picked);
 assert.equal(detail.body.strategy.universeEvidence.candidates,undefined);
 assert.match(detail.body.trimmed.note,/filing/);
});
