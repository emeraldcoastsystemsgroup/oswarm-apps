/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | 1.62.10 (review S1302, small items): the same strategy ticks with the tick pruning of 1.62.9 and with it switched off give the same result on every tick, a daily decision with its fills included, and leave the same account, holdings, orders and newest ticks; and a window older than every kept tick row is refused instead of claimed again. Real runStrategyTick and writeTick over the paper SQL double; made-up market; no broker.
 */
'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const store=require('../routes/paper/store');
const {runStrategyTick}=require('../routes/paper/strategy');
const {normalizePortfolioStrategy}=require('../routes/trading-portfolio-sim');
const {sessionDates}=require('../routes/trading-portfolio-calendar');
const {portfolioStrategySymbols}=require('../routes/trading-portfolio-rotation');
const {fingerprint}=require('../routes/trading-portfolio-store');
const {createSqlDouble}=require('./support/paper-doubles');

const OWNER='synthetic-paper-owner';
const daily=normalizePortfolioStrategy({modelVersion:3,kind:'quant-margin-daily'});
const CONFIG={posture:'balanced',startingCash:1000,maxShares:100,maxNotional:1000,maxOrdersPerTick:5,maxQuoteAgeMinutes:10,universe:['ABC']};

/** Daily closes for the strategy's own symbols through 2026-11-13, rising at different rates. */
function history(){
 const days=sessionDates('2025-01-02','2026-11-13');
 return Object.fromEntries([...daily.assets.map(a=>a.symbol),'SPY','BIL','ABC'].map((s,j)=>[s,days.map((date,i)=>({date,close:50+j*3+i*(0.02+j*0.01)}))]));
}

/** A paper book running the daily strategy; `prune` false switches the 1.62.9 pruning off for the comparison. */
async function book(prune){
 const sql=createSqlDouble(),clock={now:null},series=history(),records=[];
 const pass=(text,values,run)=>!prune&&text===store.SQL.TICKS_PRUNE?{rows:[],rowCount:0}:run(text,values);
 const pool={query:(t,v)=>pass(t,v,(a,b)=>sql.pool.query(a,b)),connect:async()=>{const c=await sql.pool.connect();return {query:(t,v)=>pass(t,v,(a,b)=>c.query(a,b)),release:()=>c.release&&c.release()};}};
 await store.arm(pool,OWNER,CONFIG,'2026-11-11T16:00:00Z');
 Object.assign(sql.db.account[0],{cash:2000,equity:2000,high_water:2000,realized_pl:0});
 const anchor={session:'2026-11-11',strategyFingerprint:fingerprint(daily),riskState:{asOf:'2026-11-10',stops:{}},settledCash:2000,unsettledCash:0,costs:0,decisionAsOf:'2026-11-10'};
 sql.db.ticks.push({user_sub:OWNER,tick_window:'2026-11-11T20:55:00.000Z',order_count:0,summary:JSON.stringify({strategyId:'synthetic-strategy',daily:anchor}),created_at:'2026-11-11T20:55:00Z'});
 let assignment={bookRef:'synthetic-book',strategyId:'synthetic-strategy',strategyName:'Synthetic strategy',config:daily,symbols:portfolioStrategySymbols(daily),lastDecisionAsOf:'2026-11-10',lastCheckedSession:'2026-11-11',lastAttemptAt:null,lastResult:'rebalanced'};
 const intent=async(name,input)=>{
  if(name==='trading.config')return {configured:true};
  if(name==='trading.quotes')return {quotes:input.symbols.map(symbol=>({symbol,tradePrice:100+symbol.charCodeAt(0)%7,tradeAt:clock.now.toISOString()}))};
  if(name==='trading.bars')return {source:'schwab',symbol:input.symbol,bars:(series[input.symbol]||[]).map(r=>({t:Date.parse(r.date+'T00:00:00Z')/1000,c:r.close}))};
  throw Error('Unexpected intent '+name);
 };
 const root={pool:{query:async(_t,values)=>{records.push(JSON.parse(values[3]));return {rows:[],rowCount:1};}}};
 const tick=async at=>{
  clock.now=at;let n=0;
  const out=await runStrategyTick({pool,intent,newId:()=>'id-'+at.getTime()+'-'+(n++)},root,OWNER,assignment,{now:at,trigger:'schedule',runId:'replay'});
  if(records.length){const {id:_i,createdAt:_c,...saved}=records.at(-1);assignment={...assignment,...saved};records.length=0;}
  return out;
 };
 return {sql,pool,tick};
}

test('the same strategy ticks with and without the pruning decide the same on every tick and leave the same book',async()=>{
 const on=await book(true),off=await book(false);
 const results=[];let prunedBeforeLastDecision=false;
 // Every five minutes of three sessions; the third session's decision comes after the pruning has started.
 for(const session of ['2026-11-12','2026-11-13','2026-11-16']){
  for(let i=0;i<77;i++){
   const at=new Date(Date.parse(session+'T14:35:00Z')+i*300000);
   if(session==='2026-11-16'&&i===0)prunedBeforeLastDecision=on.sql.db.ticks.length===100&&off.sql.db.ticks.length>100;
   const a=await on.tick(at),b=await off.tick(at);
   assert.deepEqual(a,b,'tick at '+at.toISOString());results.push(a);
  }
 }
 const decided=results.filter(r=>Array.isArray(r.orders)&&!r.valuationOnly);
 assert.equal(decided.length,3,'one daily decision a session: '+JSON.stringify(decided.map(r=>r.decisionAsOf)));
 assert.ok(prunedBeforeLastDecision,'the third decision came after the pruning had started');
 const tally=results.reduce((m,r)=>{const k=r.skipped||(r.error?r.error+': '+String(r.message).slice(0,80):r.valuationOnly?'valued':r.orders?'decided':'other');m[k]=(m[k]||0)+1;return m;},{});
 assert.ok(results.filter(r=>r.ok).length>200,'the ticks ran: '+JSON.stringify(tally));
 assert.ok(on.sql.db.ticks.length===100&&off.sql.db.ticks.length>200,'only one of the two pruned');
 for(const table of ['account','positions','orders','decisions','equity'])assert.deepEqual(on.sql.db[table],off.sql.db[table],table);
 assert.deepEqual(await store.listTicks(on.pool,OWNER),await store.listTicks(off.pool,OWNER),'the newest 20 ticks');
});

test('a window older than every kept tick row is refused, not claimed again, and nothing is written',async()=>{
 const sql=createSqlDouble();await store.arm(sql.pool,OWNER,CONFIG,'2026-11-01T16:00:00Z');
 const start=Date.parse('2026-11-02T14:30:00Z');
 const write=async ms=>{const account=await store.loadAccount(sql.pool,OWNER),at=new Date(ms).toISOString();
  return store.writeTick(sql.pool,OWNER,{window:at,trigger:'schedule',runId:'r',at,sessionDate:at.slice(0,10),plan:{fills:[],cash:account.cash,equity:account.equity,highWater:account.highWater,positions:[],summary:{n:ms}},account,ids:[],previousSymbols:[]});};
 for(let i=0;i<120;i++)assert.equal((await write(start+i*300000)).written,true);
 const before=JSON.stringify(sql.db);
 assert.deepEqual(await write(start+3*300000),{written:false,reason:'window_too_old'},'a pruned window');
 assert.deepEqual(await write(start+19*300000),{written:false,reason:'window_too_old'},'the newest pruned window');
 assert.equal(JSON.stringify(sql.db),before,'nothing written');
 assert.deepEqual(await write(start+20*300000),{written:false,reason:'already_ticked'},'the oldest kept window is still refused as ticked');
});
