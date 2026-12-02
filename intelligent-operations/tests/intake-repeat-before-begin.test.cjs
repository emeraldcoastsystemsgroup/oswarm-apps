// CHANGE LOG: 2 | maintainer@emeraldcoastsystemsgroup.com | 1.9.18: a delivery's repeated alerts record their attempts in one statement (admitMany): measured on a throwaway kernel at production's row counts, each attempt insert loaded the whole deliveries table for its composite foreign key, so a 27-alert repeat still held the process for 30 s and four of six concurrent deliveries were refused "still busy". New alerts in the same delivery are admitted one by one as before; results keep their order.
// CHANGE LOG: 1 | maintainer@emeraldcoastsystemsgroup.com | 1.9.18: a delivery that already exists (an Alertmanager repeat, a same-occurrence repeat or a conflicting reuse of its id) is looked up by id before any transaction and records only its attempt, one autocommit INSERT; only a new delivery opens a transaction. On the native kernel every statement inside BEGIN loads the whole table it names (operations_deliveries 2,008 rows on production), so each repeat in a re-sent group held the one Operations process for its whole-table transaction and later deliveries were refused "still busy". Every attempt is still retained. Real disposable PostgreSQL under the forced owner policies.
'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {fixture,loadExperience}=require('./fixtures/intake.cjs');
const {admit,admitMany}=require('../routes/intake.js');
const {sourceDefinition}=loadExperience(),{example}=require('../ui/source-contract.js');
const source=sourceDefinition({name:'Local',source:example().source,environment:'local-lab'});
const LOOKUP='SELECT payload_hash, record FROM operations_deliveries WHERE id=$1 AND user_sub=$2';

/** The pool admit is given, recording whether each statement ran on its own (autocommit) or inside a client's transaction. */
function recorded(pool){
 const calls=[];
 return {calls,pool:{
  query:(q,v)=>{calls.push({via:'autocommit',q});return pool.query(q,v);},
  connect:async()=>{const c=await pool.connect();return {query:(q,v)=>{calls.push({via:'transaction',q});return c.query(q,v);},release:()=>c.release()};},
 }};
}
async function counts(f){return Object.fromEntries(await Promise.all(['deliveries','delivery_attempts','processing'].map(async n=>[n,(await f.inspect.query('SELECT count(*)::int AS n FROM operations_'+n)).rows[0].n])));}

test('a repeat, a same-occurrence repeat and a conflicting reuse are looked up by id first and record only their attempt, with no transaction',async()=>{
 const f=await fixture();try{
  const first=await admit(f.caller('alice'),'alice',source,example());assert.equal(first.status,201);
  const moved=structuredClone(example());moved.data.summary='Disk 91% full';
  const changed=structuredClone(example());changed.data.severity='critical';
  for(const [label,event,options,status,outcome] of [['repeat',example(),{},200,'retry'],['same occurrence',moved,{sameOccurrence:true},200,'retry'],['conflict',changed,{},409,'conflict']]){
   const r=recorded(f.caller('alice')),reply=await admit(r.pool,'alice',source,event,options);
   assert.equal(reply.status,status,label);assert.equal(reply.attempt.outcome,outcome,label);assert.deepEqual(reply.record,first.record,label+': the original delivery is unchanged');
   assert.equal(reply.retry,outcome==='retry',label);
   assert.deepEqual(r.calls.map(c=>c.via),['autocommit','autocommit'],label+': no transaction');
   assert.equal(r.calls[0].q,LOOKUP,label+': looked up by id, id written first');
   assert.match(r.calls[1].q,/^INSERT INTO operations_delivery_attempts /,label);
   if(outcome==='conflict')assert.deepEqual(reply.attempt.raw,changed);
  }
  assert.deepEqual(await counts(f),{deliveries:1,delivery_attempts:4,processing:1},'every attempt is retained');
 }finally{await f.close();}
});

test('a new delivery is looked up by id first and then admitted in one transaction with its processing item and attempt',async()=>{
 const f=await fixture();try{
  const r=recorded(f.caller('alice')),reply=await admit(r.pool,'alice',source,example());
  assert.equal(reply.status,201);
  assert.deepEqual(r.calls[0],{via:'autocommit',q:LOOKUP});
  assert.deepEqual(r.calls.slice(1).map(c=>c.via),r.calls.slice(1).map(()=>'transaction'));
  assert.deepEqual(r.calls.slice(1).map(c=>c.q.split(' (')[0].split(' WHERE')[0]),['BEGIN','SELECT payload_hash, record FROM operations_deliveries','INSERT INTO operations_deliveries','INSERT INTO operations_processing','INSERT INTO operations_delivery_attempts','COMMIT']);
  assert.match(r.calls[2].q,/WHERE id=\$1 AND user_sub=\$2 FOR UPDATE$/);
  assert.deepEqual(await counts(f),{deliveries:1,delivery_attempts:1,processing:1});
  const other=await admit(f.caller('bob'),'bob',source,example());assert.equal(other.status,201,'another owner\'s lookup never finds alice\'s delivery');
 }finally{await f.close();}
});

test('a delivery\'s repeated alerts record every attempt in one statement; new ones in it are admitted one by one; results keep their order',async()=>{
 const f=await fixture();try{
  const event=i=>({...example(),id:'event-'+i});
  for(let i=0;i<5;i++)assert.equal((await admit(f.caller('alice'),'alice',source,event(i))).status,201);
  const changed=structuredClone(event(2));changed.data.severity='critical';
  const raws=[event(0),event(1),changed,event(3),event(7),event(4),event(7),'not an alert'];
  const r=recorded(f.caller('alice')),replies=await admitMany(r.pool,'alice',source,raws,{});
  assert.deepEqual(replies.map(x=>x.reply?.status??x.error.status),[200,200,409,200,201,200,200,400],'in the order given: repeats, a conflict, a new one, its own repeat, a refused one');
  assert.deepEqual(replies.map(x=>x.reply?.retry??null),[true,true,false,true,false,true,true,null]);
  const attempts=r.calls.filter(c=>/^INSERT INTO operations_delivery_attempts /.test(c.q));
  assert.equal(attempts.filter(c=>c.via==='autocommit').length,1,'the five attempts of deliveries that exist go in one statement');
  assert.equal(r.calls.filter(c=>c.q==='BEGIN').length,2,'only the two new-looking alerts open a transaction (the second finds the first under lock)');
  assert.deepEqual(await counts(f),{deliveries:6,delivery_attempts:12,processing:6},'every attempt is retained');
  assert.deepEqual(replies[2].reply.attempt.raw,changed);
 }finally{await f.close();}
});
