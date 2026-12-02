/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | 1.62.9: a paper tick keeps its owner's (and book's) newest 100 tick rows and removes older ones in its own transaction. On production trading_paper_ticks held 3,492 rows and trading_paper_book_ticks 4,171, and the native kernel loads the whole table for every statement inside writeTick's transaction and for every TICKS_RECENT read, each paper tick and each named book. Every reader takes the newest 20, so what any tick decides is unchanged: the newest 20 are the same rows with and without the pruning, and the daily anchor they carry is kept. In-memory paper SQL double; no broker.
 */
'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const store=require('../routes/paper/store');
const {bindStatement}=require('../routes/paper/books');
const {createSqlDouble}=require('./support/paper-doubles');

const OWNER='synthetic-paper-owner',OTHER='synthetic-other-owner',START=Date.parse('2026-11-02T14:30:00Z');
const anchor={session:'2026-11-02',decisionAsOf:'2026-10-30',riskState:{stops:{ABC:{session:'2026-10-30'}}}};

/** One valuation tick through the real writeTick, five minutes after the last. */
async function tick(sql,sub,i){
 const account=await store.loadAccount(sql.pool,sub),at=new Date(START+i*300000).toISOString();
 const plan={fills:[],cash:account.cash,equity:account.equity,highWater:account.highWater,positions:[],summary:{strategyId:'s',daily:anchor,n:i}};
 return store.writeTick(sql.pool,sub,{window:at,trigger:'schedule',runId:'r'+i,at,sessionDate:at.slice(0,10),plan,account,ids:[],previousSymbols:[]});
}
async function armed(sql,sub){await store.arm(sql.pool,sub,{posture:'balanced',startingCash:1000,maxShares:10,maxNotional:1000,maxOrdersPerTick:5,maxQuoteAgeMinutes:10,universe:['ABC']},'2026-11-01T16:00:00Z');}

test('a tick keeps its owner\'s newest 100 tick rows; every reader still sees the same newest 20, with their daily anchor',async()=>{
 const sql=createSqlDouble();await armed(sql,OWNER);await armed(sql,OTHER);
 for(let i=0;i<5;i++)assert.equal((await tick(sql,OTHER,i)).written,true);
 const windows=[];
 for(let i=0;i<130;i++){assert.equal((await tick(sql,OWNER,i)).written,true);windows.push(new Date(START+i*300000).toISOString());
  const recent=await store.listTicks(sql.pool,OWNER);
  assert.deepEqual(recent.map(t=>t.tick_window),windows.slice(-20).reverse(),'the newest 20, as before, after tick '+i);
  assert.ok(recent.every(t=>JSON.stringify(t.summary.daily)===JSON.stringify(anchor)));
 }
 const mine=sql.db.ticks.filter(r=>r.user_sub===OWNER).map(r=>r.tick_window).sort();
 assert.deepEqual(mine,windows.slice(-100),'only the newest 100 are kept');
 assert.equal(sql.db.ticks.filter(r=>r.user_sub===OTHER).length,5,'another owner\'s rows are untouched');
 assert.equal((await tick(sql,OWNER,129)).written,false,'a window already ticked is still refused');
});

test('the book statements keep the newest 100 of that one book',()=>{
 const keep=bindStatement(store.SQL.TICKS_KEEP),prune=bindStatement(store.SQL.TICKS_PRUNE);
 assert.equal(keep,'SELECT tick_window FROM trading_paper_book_ticks WHERE user_sub = $1 AND book_ref = $2 ORDER BY tick_window DESC LIMIT 100');
 assert.equal(prune,'DELETE FROM trading_paper_book_ticks WHERE user_sub = $1 AND book_ref = $3 AND tick_window < $2');
});
