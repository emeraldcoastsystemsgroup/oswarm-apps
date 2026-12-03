/** CHANGE LOG
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Bind the displayed CSV digest to both read-only receipt and final file; equal-length fill changes at either read boundary refuse before any attachment, without SQL or provider writes.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | 1.62.11: the execution CSV is the app's own GET attachment link. Its receipt and its file read the same bounded window in the page's 55-day chunks through the same account-bound read, for the signed-in caller only, answer with no-store, and make no file from a failed, foreign or inconsistent read.
 * 1 | maintainer@emeraldcoastsystemsgroup.com | The real native history route keeps verified caller authority, exact account/date input and failed reads; no historical write or real order path exists.
 */
'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const {standIns,loadShipped}=require('./support/native-landing-host');
async function history({caller='alice',query={},failure=false}={}) {
 const modules=standIns({universe:[]});
 modules['@/features/trading']={...modules['@/features/trading'],nativeSchwabReads:true};
 const calls=[],routes=new Map(),router={get:(p,f)=>routes.set(p,f),post(){},delete(){},patch(){},use(){}};
 const answer={transactions:[{transactionId:'execution-1',side:'sell',qty:8}],unsupported:[],accountId:'opaque-account'};
 loadShipped(modules,load=>load('trading-accounts-routes').registerTradingAccountRoutes(router,{intent:async(name,input)=>{calls.push({name,input});if(failure)throw Error('upstream failure');return answer;}}));
 const result={status:200,body:null,headers:{}},res={setHeader(k,v){result.headers[k]=v;},status(n){result.status=n;return res;},json(b){result.body=b;return res;}};
 await routes.get('/reconciliation/history')({oshalCallerSub:caller,query},res);
 return{...result,calls,answer};
}
const query={accountId:'opaque-account',connection:'owned-connection',from:'2026-10-01T00:00:00Z',to:'2026-10-14T00:00:00Z'};
test('the shipped history route forwards only exact read selectors, retaining genuine fills',async()=>{
 const r=await history({query:{...query,subject:'victim',url:'https://evil.invalid',apply:'true'}});
 assert.equal(r.status,200);assert.deepEqual(r.body,r.answer);assert.equal(r.headers['Cache-Control'],'no-store');
 assert.deepEqual(r.calls,[{name:'trading.transactions',input:query}]);
});
test('unauthenticated or malformed history requests never reach the native reader',async()=>{
 const a=await history({caller:null,query});assert.equal(a.status,401);assert.deepEqual(a.calls,[]);
 for(const bad of [{},{...query,accountId:['other']},{...query,connection:''}]) {
  const r=await history({query:bad});assert.equal(r.status,400);assert.deepEqual(r.calls,[]);
 }
});
test('a failed execution read stays a failure rather than a clean or empty reconciliation',async()=>{
 const r=await history({query,failure:true});assert.equal(r.status,502);assert.equal(r.body.error,'history_read_failed');assert.equal(r.body.transactions,undefined);
});

/** One synthetic year: two fills and one unsupported record in the newest chunk, one binding in every chunk. */
const DAY=86400000,END=Date.parse('2026-11-20T15:00:00.000Z'),START=END-365*DAY;
const FILLS=[
 {transactionId:'fill-b',orderId:'order,"B"',symbol:'EXMP',side:'sell',qty:1,price:12.5,fees:0.02,netAmount:12.48,tradeDate:'2026-11-18',activityAt:'2026-11-18T15:00:00.000Z'},
 {transactionId:'fill-a',orderId:'order-A',symbol:'EXMP',side:'buy',qty:2,price:11.25,fees:0.03,netAmount:-22.53,tradeDate:'2026-11-18',activityAt:'2026-11-18T14:00:00.000Z'},
];
const fileQuery={accountId:'opaque-account',connection:'owned-connection',from:new Date(START).toISOString(),to:new Date(END).toISOString(),digits:'9042'};
const CSV=['accountId,accountBinding,windowFrom,windowTo,unsupportedRecords,transactionId,orderId,symbol,side,qty,price,fees,netAmount,tradeDate,activityAt',
 '"opaque-account","binding-1","2025-11-20T15:00:00.000Z","2026-11-20T15:00:00.000Z","1","fill-a","order-A","EXMP","buy","2","11.25","0.03","-22.53","2026-11-18","2026-11-18T14:00:00.000Z"',
 '"opaque-account","binding-1","2025-11-20T15:00:00.000Z","2026-11-20T15:00:00.000Z","1","fill-b","order,""B""","EXMP","sell","1","12.5","0.02","12.48","2026-11-18","2026-11-18T15:00:00.000Z"'].join('\r\n');
const CSV_SHA256=createHash('sha256').update(CSV).digest('hex');
fileQuery.sha256=CSV_SHA256;
const inWindow=input=>FILLS.filter(f=>f.activityAt>=input.from&&f.activityAt<input.to);
const verified=input=>({accountId:'opaque-account',accountBinding:'binding-1',transactions:inWindow(input),unsupported:inWindow(input).length?[{reason:'Synthetic non-equity record'}]:[]});

/** @description Call the receipt or the file route of the shipped accounts routes with an answer per chunk. */
async function historyFile(path,{caller='alice',query=fileQuery,answer=verified}={}){
 const modules=standIns({universe:[]});
 modules['@/features/trading']={...modules['@/features/trading'],nativeSchwabReads:true};
 const calls=[],sql=[],routes=new Map(),router={get:(p,f)=>routes.set(p,f),post(){},delete(){},patch(){},use(){}};
 loadShipped(modules,load=>load('trading-accounts-routes').registerTradingAccountRoutes(router,{pool:{query:async(text)=>{sql.push(String(text));throw Error('history must not query or mutate SQL');}},intent:async(name,input)=>{calls.push({name,input});return answer(input,calls.length);}}));
 assert.equal(typeof routes.get(path),'function',path+' is a GET route');
 const result={status:200,body:undefined,sent:undefined,headers:{}},res={setHeader(k,v){result.headers[k]=v;},status(n){result.status=n;return res;},json(b){result.body=b;return res;},send(b){result.sent=b;return res;}};
 await routes.get(path)({oshalCallerSub:caller,query},res);
 return {...result,calls,sql};
}

test('the execution CSV link reads the bounded window in the page\'s chunks for the signed-in caller\'s account and answers the file with no-store',async()=>{
 const r=await historyFile('/reconciliation/history/download',{query:{...fileQuery,subject:'victim',url:'https://evil.invalid'}});
 assert.equal(r.status,200);assert.equal(r.body,undefined);
 assert.equal(r.headers['Cache-Control'],'no-store');assert.equal(r.headers['Content-Type'],'application/octet-stream');
 assert.equal(r.headers['Content-Disposition'],'attachment; filename="schwab-executions-9042.csv"');
 assert.ok(Buffer.isBuffer(r.sent));assert.equal(r.sent.toString('utf8'),CSV);
 assert.equal(r.calls.length,7,'one year in 55-day chunks, as the page reads it');
 let from=START;
 for(const call of r.calls){
  assert.equal(call.name,'trading.transactions');
  assert.deepEqual(Object.keys(call.input),['accountId','connection','from','to'],'no caller identity or other field is sent; the kernel binds the read to the signed-in person');
  assert.deepEqual(call.input,{accountId:'opaque-account',connection:'owned-connection',from:new Date(from).toISOString(),to:new Date(Math.min(from+55*DAY,END)).toISOString()});
  from+=55*DAY;
 }
});

test('the receipt names the same file, its size and the exact link, with no-store',async()=>{
 const r=await historyFile('/reconciliation/history/export');
 assert.equal(r.status,200);assert.equal(r.sent,undefined);assert.equal(r.headers['Cache-Control'],'no-store');
 assert.deepEqual(r.body,{status:'ready',accountId:'opaque-account',accountBinding:'binding-1',rows:2,unsupportedRecords:1,bytes:Buffer.byteLength(CSV),sha256:CSV_SHA256,name:'schwab-executions-9042.csv',
  downloadUrl:'/api/trading/reconciliation/history/download?'+new URLSearchParams(fileQuery)});
 assert.equal(r.calls.length,7);
});

test('an unauthenticated request or one without an exact bounded window never reaches the reader',async()=>{
 for(const path of ['/reconciliation/history/export','/reconciliation/history/download']){
  const a=await historyFile(path,{caller:null});assert.equal(a.status,401);assert.deepEqual(a.calls,[]);assert.equal(a.sent,undefined);assert.equal(a.headers['Cache-Control'],'no-store');
  const day=fileQuery.from.slice(0,10);
  for(const bad of [{},{...fileQuery,accountId:''},{...fileQuery,connection:['other']},{...fileQuery,from:day},{...fileQuery,to:fileQuery.from},
   {...fileQuery,from:new Date(END-367*DAY).toISOString()},{...fileQuery,from:'not a date'},{...fileQuery,digits:'90-42'},{...fileQuery,digits:'1234567890123'},{...fileQuery,sha256:undefined},{...fileQuery,sha256:'g'.repeat(64)},{...fileQuery,sha256:['a'.repeat(64)]}]){
   const r=await historyFile(path,{query:bad});
   assert.equal(r.status,400,JSON.stringify(bad));assert.equal(r.body.error,'history_file_input_required');assert.deepEqual(r.calls,[]);assert.equal(r.sent,undefined);assert.equal(r.headers['Cache-Control'],'no-store');
  }
 }
 const unnamed=await historyFile('/reconciliation/history/download',{query:{...fileQuery,digits:''}});
 assert.equal(unnamed.status,200);assert.equal(unnamed.headers['Content-Disposition'],'attachment; filename="schwab-executions-.csv"','the page\'s own name when the account shows no digits');
});

test('a failed, foreign or inconsistent read makes no file and says so',async()=>{
 const cases={
  'a failed chunk':(input,n)=>{if(n===3)throw Error('upstream failure');return verified(input);},
  'another account':input=>({...verified(input),accountId:'other-account'}),
  'no binding':input=>({...verified(input),accountBinding:''}),
  'a binding that changes':(input,n)=>({...verified(input),accountBinding:n===4?'binding-2':'binding-1'}),
  'transactions that are not a list':input=>({...verified(input),transactions:null}),
  'unsupported records that are not a list':input=>({...verified(input),unsupported:{}}),
  'conflicting copies of a fill':(input,n)=>({...verified(input),transactions:n<3?[{...FILLS[0],qty:n}]:inWindow(input)}),
 };
 for(const [label,answer] of Object.entries(cases))for(const path of ['/reconciliation/history/export','/reconciliation/history/download']){
  const r=await historyFile(path,{answer});
  assert.equal(r.status,502,label);assert.equal(r.body.error,'history_file_failed',label);assert.match(r.body.message,/no file was made/i,label);
  assert.equal(r.sent,undefined,label+': no bytes');assert.equal(r.headers['Content-Disposition'],undefined,label+': no attachment');assert.equal(r.headers['Cache-Control'],'no-store');
 }
});


const changedCsv=CSV.replace('"11.25"','"12.25"');
const changedAnswer=input=>({...verified(input),transactions:inWindow(input).map(row=>row.transactionId==='fill-a'?{...row,price:12.25}:row)});

test('equal-length history drift from the reviewed page refuses both receipt and direct attachment',async()=>{
 assert.equal(Buffer.byteLength(changedCsv),Buffer.byteLength(CSV),'size and row count cannot prove content');
 for(const path of ['/reconciliation/history/export','/reconciliation/history/download']){
  const r=await historyFile(path,{answer:changedAnswer});
  assert.equal(r.status,409,'equal-length drift must not certify or download different fills');
  assert.equal(r.body.error,'history_file_changed');assert.match(r.body.message,/view.*history again/i);
  assert.equal(r.sent,undefined);assert.equal(r.headers['Content-Disposition'],undefined);assert.equal(r.headers['Cache-Control'],'no-store');
  assert.deepEqual(r.sql,[]);assert.ok(r.calls.every(c=>c.name==='trading.transactions'));
 }
});

test('equal-length history drift after a ready receipt refuses the final attachment',async()=>{
 const receipt=await historyFile('/reconciliation/history/export');assert.equal(receipt.status,200);
 const url=new URL(receipt.body.downloadUrl,'http://fixture.test');
 const r=await historyFile(url.pathname.replace('/api/trading',''),{query:Object.fromEntries(url.searchParams),answer:changedAnswer});
 assert.equal(r.status,409,'receipt content cannot change before final download');
 assert.equal(r.body.error,'history_file_changed');assert.equal(r.sent,undefined);assert.equal(r.headers['Content-Disposition'],undefined);assert.deepEqual(r.sql,[]);
});

test('a newly reviewed changed CSV binds its own digest to the receipt and final bytes',async()=>{
 const sha256=createHash('sha256').update(changedCsv).digest('hex'),query={...fileQuery,sha256};
 const receipt=await historyFile('/reconciliation/history/export',{query,answer:changedAnswer});
 assert.equal(receipt.status,200);assert.equal(receipt.body.sha256,sha256);
 const url=new URL(receipt.body.downloadUrl,'http://fixture.test');assert.equal(url.searchParams.get('sha256'),sha256);
 const r=await historyFile('/reconciliation/history/download',{query:Object.fromEntries(url.searchParams),answer:changedAnswer});
 assert.equal(r.status,200);assert.equal(r.sent.toString('utf8'),changedCsv);assert.equal(createHash('sha256').update(r.sent).digest('hex'),sha256);assert.deepEqual(r.sql,[]);
});
