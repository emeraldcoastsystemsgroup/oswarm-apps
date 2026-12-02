/** CHANGE LOG
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Review of 1.62.8 (S1295): every case runs twice, against the shipped routes/trading-portfolio-routes.js and against the routes compiled from src-routes/trading-portfolio-routes.ts (the shipped file is kept by hand, and no other test ran the source's assignment branch); a version 2 strategy saved above 100% is refused the same way as version 1, as a new assignment and as a kept one.
 * 1 | maintainer@emeraldcoastsystemsgroup.com | 1.62.8: assigning a version 1 or 2 strategy above 100% gross exposure to an account that is not a confirmed taxable margin account is refused with the backtest's own rule and words; the same strategy on a confirmed taxable margin account, a cash-funded strategy on a cash or retirement account, removing an assignment and every daily-model rule are unchanged; a save that would keep a refused pairing is refused in words that say why and what to do, and the saved pairing is never changed silently. Shipped routes over the store double with a made-up owner; no broker call or order.
 */
'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {application}=require('./support/native-portfolio-host');
const {PRESETS}=require('../routes/strategy/policies');

const binding={accountId:'a',connectionKey:'owned-login'};
const BORROW='Borrowing scenarios require a confirmed taxable margin account.';
const levered={modelVersion:1,kind:'allocation',assets:[{symbol:'ABC',weightPct:100}],lookbackSessions:20,rebalanceSessions:20,topN:1,grossExposurePct:150,transactionCostBps:10,marginAprPct:8,maintenancePct:30,fractionalShares:false};
const cashFunded={...levered,grossExposurePct:100,marginAprPct:null,maintenancePct:null};
const monthly={modelVersion:2,kind:'monthly-trend',assets:[{symbol:'ABC',weightPct:100}],lookbackSessions:63,rebalanceSessions:20,topN:1,grossExposurePct:100,transactionCostBps:10,marginAprPct:null,maintenancePct:null,fractionalShares:false};
const daily=kind=>{const {name:_n,...config}=PRESETS[kind];return config;};

const BUILDS=[['shipped routes/*.js',false],['routes compiled from src-routes/*.ts',true]];

/** A version 2 monthly strategy above 100% gross exposure, as a record already saved (validateMonthlyRotation refuses saving one now). */
function savedMonthlyAbove100(h,id){
 h.records.set('owner-a|'+id,{record_id:id,user_sub:'owner-a',kind:'strategy',created_at:new Date().toISOString(),payload:JSON.stringify({name:'Older monthly 150',config:{...monthly,grossExposurePct:150},parentId:null,researchOnly:true})});
 return id;
}

/** The portfolio routes (shipped, or compiled from source) over the store double; requests answer {status, body}. */
async function host(t,source){
 const fixture=application({source});const server=await new Promise(resolve=>{const s=fixture.app.listen(0,'127.0.0.1',()=>resolve(s));});t.after(()=>new Promise(resolve=>server.close(resolve)));
 const call=async(path,body)=>{const r=await fetch('http://127.0.0.1:'+server.address().port+'/api/trading/portfolio'+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json','x-fixture-owner':'owner-a'},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,body:await r.json()};};
 const save=async(name,config)=>{const r=await call('/strategies',{name,config});assert.ok(r.body.strategy?.id,JSON.stringify(r.body));return r.body.strategy.id;};
 const assign=(registration,strategyId,extra={})=>call('/profiles',{...binding,label:'Synthetic account',registration,...(strategyId===undefined?{}:{strategyId}),...extra});
 const saved=()=>{const row=[...fixture.records.values()].find(r=>r.kind==='profile');return row?JSON.parse(row.payload):null;};
 return {...fixture,call,save,assign,saved};
}

for(const [build,source] of BUILDS){
test('a borrowing strategy is refused on a retirement or cash account with the backtest\'s rule and words, and assigned on a confirmed taxable margin account ('+build+')',async t=>{
 const h=await host(t,source),id=await h.save('Levered research',levered);
 await h.assign('ira',null);
 const backtest=await h.call('/backtest',{...binding,strategyId:id,startDate:'2026-01-02',endDate:'2026-10-23'});
 assert.deepEqual(backtest.body,{error:'retirement_or_cash_leverage_refused',message:BORROW},'the backtest\'s rule');
 for(const [registration,accountType] of [['ira','margin'],['401k','cash'],['taxable','cash'],['unknown','margin']]){
  h.accounts[0].accountType=accountType;
  const r=await h.assign(registration,id);
  assert.equal(r.status,422,registration+' '+accountType);assert.deepEqual(r.body,{error:'retirement_or_cash_leverage_refused',message:BORROW});
  assert.equal(h.saved().strategyId,null,'nothing saved');
 }
 const older=savedMonthlyAbove100(h,'older-monthly-150');
 for(const [registration,accountType] of [['ira','cash'],['taxable','cash']]){
  h.accounts[0].accountType=accountType;
  const r=await h.assign(registration,older);assert.equal(r.status,422,'version 2 '+registration+' '+accountType);assert.deepEqual(r.body,{error:'retirement_or_cash_leverage_refused',message:BORROW});
 }
 h.accounts[0].accountType='margin';
 const ok=await h.assign('taxable',id);assert.equal(ok.status,200,JSON.stringify(ok.body));assert.equal(ok.body.profile.strategyId,id);assert.equal(ok.body.strategyAppliedToBroker,false);
 const olderOk=await h.assign('taxable',older);assert.equal(olderOk.status,200,JSON.stringify(olderOk.body));assert.equal(olderOk.body.profile.strategyId,older);
 h.accounts[0].accountType='cash';
 const kept=await h.assign('taxable',older);assert.equal(kept.status,409,'a kept version 2 pairing');assert.equal(kept.body.error,'assigned_strategy_borrowing_refused');
});

test('cash-funded strategies are still assigned to cash and retirement accounts, removal works, and daily models keep their own rule ('+build+')',async t=>{
 const h=await host(t,source);h.accounts[0].accountType='cash';
 for(const config of [cashFunded,monthly,{...cashFunded,grossExposurePct:80}]){
  const id=await h.save('Cash-funded '+config.grossExposurePct,config),r=await h.assign('ira',id);
  assert.equal(r.status,200,JSON.stringify(r.body));assert.equal(r.body.profile.strategyId,id);
 }
 const removed=await h.assign('ira',null);assert.equal(removed.status,200);assert.equal(removed.body.profile.strategyId,null);
 const marginModel=await h.save('Daily margin',daily('quant-margin-daily'));
 const refused=await h.assign('ira',marginModel);assert.equal(refused.status,422);assert.equal(refused.body.error,'daily_strategy_invalid');assert.equal(refused.body.message,'This Quant strategy is only for confirmed taxable margin accounts.');
 const retirement=await h.save('Daily retirement',daily('retirement-defensive-daily'));
 const kept=await h.assign('ira',retirement);assert.equal(kept.status,200,JSON.stringify(kept.body));assert.equal(kept.body.profile.strategyId,retirement);
 h.accounts[0].accountType='margin';
 const onMargin=await h.assign('taxable',marginModel);assert.equal(onMargin.status,200,JSON.stringify(onMargin.body));
});

test('an existing borrowing assignment is never changed silently: a save that keeps it on a non-margin account is refused with why and what to do ('+build+')',async t=>{
 const h=await host(t,source),id=await h.save('Levered research',levered);
 assert.equal((await h.assign('taxable',id)).status,200);
 const before=h.saved();
 const words=/This account's assigned strategy borrows \(over 100% gross exposure\), and borrowing scenarios require a confirmed taxable margin account\. Choose a strategy at or under 100% for this account or remove its strategy, or confirm the account as taxable on a margin account, then save again\./;
 for(const [registration,strategyId,accountType] of [['ira',id,'margin'],['ira',undefined,'margin'],['taxable',id,'cash'],['taxable',undefined,'cash']]){
  h.accounts[0].accountType=accountType;
  const r=await h.assign(registration,strategyId,{label:'Renamed'});
  assert.equal(r.status,409,registration+' '+accountType);assert.equal(r.body.error,'assigned_strategy_borrowing_refused');assert.match(r.body.message,words);
  assert.deepEqual(h.saved(),before,'the saved pairing is unchanged');
 }
 h.accounts[0].accountType='margin';
 assert.equal((await h.assign('taxable',undefined,{label:'Renamed'})).status,200,'still allowed where it is valid');
 h.accounts[0].accountType='cash';
 const removed=await h.assign('ira',null);assert.equal(removed.status,200);assert.equal(removed.body.profile.strategyId,null);
});
}
