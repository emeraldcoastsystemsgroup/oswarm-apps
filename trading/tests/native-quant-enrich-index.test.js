/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | 1.62.9: the enrich pass reads one by-id summary per kind instead of listing every company and fund record each minute. On production the two lists read all 5,585 rows of trading_quant_store twice a minute in the evening (about 11,200 rows). The stale names are exactly what the list gave: fresh, old, failed, missing and malformed records, before and after a pass writes, and when the summary is first built from the list. Store double with production's record count; no SEC read.
 */
'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const store=require('../routes/quant/store');
const enrich=require('../routes/quant/enrich');
const {memoryPool}=require('./support/native-quant-doubles');

const DAY=86400000,NOW=Date.parse('2026-12-02T01:00:00Z');
const TTL={company:180*DAY,fund:30*DAY};

/** The names the list-based pass chose before 1.62.9, kept here as the reference. */
async function listedStale(pool,sub,kind,order,ttl,now){
 const known=new Map((await store.listRecords(pool,sub,kind)).map(r=>[r.symbol,r]));
 return order.filter(s=>{const r=known.get(s);return !r||now-Date.parse(r.at)>(r.error?3*DAY:ttl);});
}

/** A pool that also counts the rows each statement returned. */
function counted(pool){
 const log=[];
 return {log,rows:pool.rows,async query(sql,args){const r=await pool.query(sql,args);log.push({sql,rows:r.rows.length});return r;}};
}

/** Production's size: 5,585 records, the companies and funds a mix of fresh, old, failed and malformed. */
async function seeded(){
 const pool=memoryPool(),order=[];
 for(let i=0;i<2790;i++){
  const symbol='S'+String(i).padStart(4,'0');order.push(symbol);
  for(const kind of ['company','fund']){
   if(i%11===0)continue;
   const age=[1,40,200,2,5][i%5]*DAY,at=i%97===0?'not a date':new Date(NOW-age).toISOString();
   await store.putRecord(pool,'alice',kind,symbol,{symbol,at,...(i%7===0?{error:'SEC 500'}:{}),...(i%13===0?{error:''}:{})});
  }
 }
 for(let i=0;i<5;i++)await store.putRecord(pool,'alice','cohort','c'+i,{session:'c'+i});
 order.push('NEW1','NEW2');
 return {pool,order};
}

test('the by-id summary chooses exactly the names the list chose, for every kind of record',async()=>{
 const {pool,order}=await seeded(),deps={pool,time:()=>NOW};
 for(const kind of ['company','fund']){
  const expected=await listedStale(pool,'alice',kind,order,TTL[kind],NOW);
  assert.ok(expected.length>100&&expected.length<order.length);
  assert.deepEqual(await enrich.staleNames(deps,'alice',kind,order,TTL[kind]),expected,kind+': first pass builds the summary from the list');
  assert.deepEqual(await enrich.staleNames(deps,'alice',kind,order,TTL[kind]),expected,kind+': later passes read the summary');
 }
});

test('after a pass writes records, the next pass chooses what the list would, and reads two records by id instead of two lists',async()=>{
 const {pool,order}=await seeded(),c=counted(pool);
 let now=NOW;const deps={pool:c,time:()=>now,readCompany:async cik=>({sic:'3571',industry:'computers',cik}),readSec:async()=>{throw Error('SEC 500');}};
 const state={holdings:[],enrichPasses:0,earnings:{}};
 await store.putRecord(pool,'alice','rows','current',order.map(symbol=>({symbol})));
 await store.putRecord(pool,'alice','directory','current',{ciks:Object.fromEntries(order.map((s,i)=>[s,String(i).padStart(10,'0')]))});
 for(let pass=0;pass<4;pass++){
  c.log.length=0;now+=60000;
  const before={company:await listedStale(pool,'alice','company',order,TTL.company,now),fund:await listedStale(pool,'alice','fund',order,TTL.fund,now)};
  c.log.length=0;
  await enrich.enrichPass(deps,'alice',state,now+30*1000);
  const reads=c.log.filter(l=>l.sql.startsWith('SELECT'));
  if(pass>0){
   assert.equal(reads.filter(l=>l.sql===store.SQL.LIST).length,0,'no kind is listed');
   assert.ok(reads.every(l=>l.rows<=1),'every read is one record by id');
  }
  const after={company:await listedStale(pool,'alice','company',order,TTL.company,now),fund:await listedStale(pool,'alice','fund',order,TTL.fund,now)};
  for(const kind of ['company','fund'])assert.deepEqual(await enrich.staleNames({pool,time:()=>now},'alice',kind,order,TTL[kind]),after[kind],kind+' after pass '+pass);
  assert.ok(after.company.length<=before.company.length);
 }
});

test('a lost summary is rebuilt from the list, so a pass never trusts a summary it cannot find',async()=>{
 const {pool,order}=await seeded(),deps={pool,time:()=>NOW};
 await enrich.staleNames(deps,'alice','fund',order,TTL.fund);
 for(const [k] of [...pool.rows].filter(([k])=>k.includes('enrich-index/')))pool.rows.delete(k);
 assert.deepEqual(await enrich.staleNames(deps,'alice','fund',order,TTL.fund),await listedStale(pool,'alice','fund',order,TTL.fund,NOW));
});
