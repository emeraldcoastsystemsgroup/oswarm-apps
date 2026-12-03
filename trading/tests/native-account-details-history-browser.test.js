/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 3 | maintainer@emeraldcoastsystemsgroup.com | 1.62.11: from the account details page inside the cockpit frame (the shell's sandbox), Manage strategy, Holdings & execution history, View execution history and Download execution CSV save the history through the app's own GET attachment link, by click and by Enter at 1440 and 412 px: the file holds both synthetic fills, all 15 columns, the quoted order identifier, the binding, the window and the unsupported count, and reads exactly the windows the page showed. A read that fails while the file is prepared saves nothing and the page says so.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | Attribute attempted SQL to each request: CSV receipt, attachment and
 * blocked reads make no mutation attempt; account-value inserts from Manage strategy's GET portfolio remain refused and explicitly counted.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | Bind the displayed CSV digest to receipt and attachment; equal-length changes before either later read refuse in the real sandboxed page, without a saved changed file or mutation attempt.
 * 6 | maintainer@emeraldcoastsystemsgroup.com | Observe final drift refusal through the page's owned error frame and visible status, while requiring every actual native download to keep its reviewed bytes; do not depend on Chromium exposing a response event for attachment navigation.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | The details page's daily bars wear the page's buy and sell colours (they drew black outside the overview).
 * 1 | maintainer@emeraldcoastsystemsgroup.com | The account details page (1.58.0) in Chromium at 1440 and 412 pixels draws an account's recorded value history and its daily change bars from GET /paper/values, compares it with SPY on matching dates, and asks the server for no save. Before 1.58.0 it read GET /portfolio/account-details, which saves today's value before it reads; on the native kernel a GET is admitted as a reader, the save is refused, and the page said "Account history could not be read" (kernel test crates/oshald/tests/trading_today_read.rs, second case). The fixture host refuses that save the same way. Expectations come from the invented fixture rows alone, not from the page's own modules. No broker, no kernel, no real account.
 */
'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),{createHash}=require('node:crypto');
const {overviewHost}=require('./support/overview-host');
const F=require('./support/overview-fixtures');
const PKG=path.resolve(__dirname,'..');
const TOOLCHAIN=path.resolve(process.env.STORE_CI_TOOLCHAIN||(process.env.OSHAL_FRAMEWORK?path.join(process.env.OSHAL_FRAMEWORK,'node_modules'):path.resolve(PKG,'../scripts/toolchain/node_modules')));
const {chromium}=require(path.join(TOOLCHAIN,'playwright'));
const DETAILS='?view=accounts&sub=details&account='+encodeURIComponent(F.ACCOUNT.accountId)+'&connection='+encodeURIComponent(F.ACCOUNT.connectionKey);
const pct=v=>(v>0?'+':'')+v.toFixed(2)+'%';

/** @description The margin account's recorded market days on or after a day, from the fixture rows (its Saturday record is not a market day). */
function recordedSince(start){
 const days=new Map(F.valueRows().filter(r=>r[0]===F.ACCOUNT&&r[1]!==F.SATURDAY).map(r=>[r[1],r[3]]));
 days.set('2026-11-11',31216.58);days.set('2026-11-12',31204.18);   // the two records today-fixtures' seedConnected saves
 return [...days.entries()].filter(([day])=>day>=start).sort(([a],[b])=>a.localeCompare(b));
}

/** @description The value change against SPY on the first and last recorded days, from the fixture's own closes. */
function versusSpy(rows){
 const closes=new Map(F.benchmarkBars('SPY').bars.map(b=>[new Date(b.t*1000).toISOString().slice(0,10),b.c])),first=rows[0],last=rows.at(-1);
 return 'Account value change '+pct((last[1]/first[1]-1)*100)+' versus SPY '+pct((closes.get(last[0])/closes.get(first[0])-1)*100);
}

/** @description Open a page at a width on the fixture clock, recording page errors and every request that is not a read. */
async function open(browser,h,width,query){
 const context=await browser.newContext({viewport:{width,height:915},locale:'en-US',timezoneId:'America/New_York'}),page=await context.newPage(),errors=[],writes=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(!['GET','HEAD'].includes(r.method()))writes.push(r.method()+' '+new URL(r.url()).pathname);});
 page.setDefaultTimeout(30000);await page.clock.setFixedTime(F.NOW);await page.goto(h.base+query);
 return {page,errors,writes,close:()=>context.close()};
}

/** @description Wait for the recorded history's chart, or fail with what the page said instead. */
async function history(page){
 await page.getByRole('img',{name:'Recorded account value',exact:true}).waitFor().catch(async err=>{throw new Error(err.message+'\nthe history said: '+(await page.locator('[data-details-charts]').innerText().catch(()=>'(no history section)')).slice(0,400));});
}

test('the account details page draws the recorded history from GET /paper/values, compares it with SPY, and asks for no save',async t=>{
 const h=await overviewHost(t,F.seedPortfolio),browser=await chromium.launch();t.after(()=>browser.close());
 const month=recordedSince('2026-10-12'),week=recordedSince('2026-11-05');
 for(const width of [1440,412]){
  h.state.requests.length=0;h.state.sql.length=0;
  const {page,errors,writes,close}=await open(browser,h,width,DETAILS);
  await page.getByText('Account details · Schwab',{exact:true}).waitFor();await history(page);
  const charts=page.locator('[data-details-charts]');
  assert.doesNotMatch(await charts.innerText(),/could not be read/,'the history is read, not refused');
  assert.equal(await charts.locator('.details-chart-value').innerText(),'$31,204.18','the newest recorded value');
  assert.equal(await charts.locator('[data-details-value-chart] .pf-hit').count(),month.length,'one day per recorded market day in the month');
  assert.equal(await page.locator('.details-observations tbody tr').count(),month.length,'the recorded values table lists the same days');
  assert.equal(await charts.locator('[data-details-change-chart] path[data-pf-sign]').count(),month.length-1,'a daily change bar for each recorded day but the first: the history starts inside the month');
  const fills=await charts.locator('[data-details-change-chart] path[data-pf-sign]').evaluateAll(list=>list.map(el=>[el.getAttribute('data-pf-sign'),getComputedStyle(el).fill]));
  for(const [sign,fill] of fills.filter(([sign])=>sign!=='flat'))assert.equal(fill,sign==='up'?'rgb(47, 191, 143)':'rgb(236, 118, 114)','a '+sign+' bar wears the page\'s '+(sign==='up'?'buy':'sell')+' colour');
  assert.ok(fills.some(([sign])=>sign==='up')&&fills.some(([sign])=>sign==='down'));
  await charts.getByRole('img',{name:versusSpy(month),exact:true}).waitFor();
  assert.match(await charts.locator('[data-details-compare-result]').innerText(),new RegExp('Matching dates: '+month[0][0]+' – '+month.at(-1)[0]));
  await page.locator('[data-details-period]').selectOption('1W');
  await page.waitForFunction(n=>document.querySelectorAll('[data-details-value-chart] .pf-hit').length===n,week.length);
  assert.equal(await charts.locator('[data-details-change-chart] path[data-pf-sign]').count(),week.length,'in a week the first bar counts from the market day before it');
  await charts.getByRole('img',{name:versusSpy(week),exact:true}).waitFor();
  assert.ok(h.calls().includes('GET /api/trading/paper/values'),'the history comes from the recorded values');
  assert.equal(h.calls().some(line=>line.includes('/portfolio/account-details')),false,'no read that saves before it reads');
  assert.deepEqual(h.state.sql.filter(text=>/^\s*(INSERT|UPDATE|DELETE)\b/i.test(text)),[],'reading the page asks for no save');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no sideways scroll at '+width);
  assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);await close();
 }
});

test('a card on the overview opens the same page with the history drawn',async t=>{
 const h=await overviewHost(t,F.seedPortfolio),browser=await chromium.launch();t.after(()=>browser.close());
 const {page,errors,writes,close}=await open(browser,h,412,'');
 await page.locator('[data-pf-account="'+F.keyOf(F.ACCOUNT)+'"] .pf-card-link').click();
 await page.getByText('Account details · Schwab',{exact:true}).waitFor();await history(page);
 assert.equal(await page.locator('[data-details-value-chart] .pf-hit').count(),recordedSince('2026-10-12').length);
 assert.deepEqual(h.state.sql.filter(text=>/^\s*(INSERT|UPDATE|DELETE)\b/i.test(text)),[]);assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);await close();
});

test('Download execution CSV inside the cockpit frame saves the history through the app\'s own GET link, by click and by Enter, and says so in words when it cannot',async t=>{
 const {checkShellSandbox,savedFile}=require('./support/cockpit-frame');checkShellSandbox();
 const DAY=86400000,end=F.NOW.getTime(),from=new Date(end-365*DAY).toISOString(),to=new Date(end).toISOString(),when=new Date(end-2*DAY).toISOString(),BINDING='fixture-only-account-binding';
 const fills=[
  {transactionId:'fixture-fill-a',orderId:'fixture,"A"',symbol:'EXMP',side:'buy',qty:2,price:11.25,fees:0.03,netAmount:-22.53,tradeDate:when.slice(0,10),activityAt:when},
  {transactionId:'fixture-fill-b',orderId:'fixture-B',symbol:'EXMP',side:'sell',qty:1,price:12.5,fees:0.02,netAmount:12.48,tradeDate:when.slice(0,10),activityAt:when}];
 // The account-bound read, answered for the fixture account only: both fills and one record that is not an equity fill fall in the newest window.
 const transactions=input=>{
  assert.deepEqual([input.accountId,input.connection],[F.ACCOUNT.accountId,F.ACCOUNT.connectionKey]);
  const rows=when>=input.from&&when<input.to?fills:[];
  return {accountId:F.ACCOUNT.accountId,accountBinding:BINDING,transactions:rows,unsupported:rows.length?[{reason:'Synthetic non-equity record'}]:[]};
 };
 const quote=v=>'"'+String(v).replace(/"/g,'""')+'"';
 const expected=['accountId,accountBinding,windowFrom,windowTo,unsupportedRecords,transactionId,orderId,symbol,side,qty,price,fees,netAmount,tradeDate,activityAt',
  ...fills.map(f=>[F.ACCOUNT.accountId,BINDING,from,to,1,f.transactionId,f.orderId,f.symbol,f.side,f.qty,f.price,f.fees,f.netAmount,f.tradeDate,f.activityAt].map(quote).join(','))].join('\r\n');
 const h=await overviewHost(t,F.seedPortfolio,{transactions}),browser=await chromium.launch();t.after(()=>browser.close());
 for(const [width,how] of [[1440,'click'],[412,'Enter']]){
  h.state.historyReads.length=0;h.state.requests.length=0;h.state.sql.length=0;h.state.sqlRequests.length=0;
  const context=await browser.newContext({viewport:{width,height:915},locale:'en-US',timezoneId:'America/New_York'}),page=await context.newPage(),errors=[],writes=[],downloads=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(!['GET','HEAD'].includes(r.method()))writes.push(r.method()+' '+new URL(r.url()).pathname);});page.on('download',d=>downloads.push(d));
  page.setDefaultTimeout(30000);await page.clock.setFixedTime(F.NOW);await page.goto(h.cockpit+DETAILS);
  const frame=page.frameLocator('iframe[title="Trading"]');
  await frame.getByText('Account details · Schwab',{exact:true}).waitFor();
  await frame.getByRole('button',{name:'Manage strategy →',exact:true}).click();
  await frame.getByText('Holdings & execution history',{exact:true}).click();
  await frame.getByRole('button',{name:'View execution history',exact:true}).click();
  const button=frame.getByRole('button',{name:'Download execution CSV',exact:true}),said=frame.locator('#nativeHistoryDownload');await button.waitFor();
  assert.equal(h.state.historyReads.length,7,'the page read one year in 55-day chunks');
  const saving=page.waitForEvent('download',{timeout:15000});
  if(how==='Enter'){await button.focus();await page.keyboard.press('Enter');}else await button.click();
  const saved=await savedFile(await saving);
  assert.equal(saved.url.pathname,'/api/trading/reconciliation/history/download','the app\'s own GET attachment link, not a blob in the frame ('+how+' at '+width+')');
  assert.deepEqual(Object.fromEntries(saved.url.searchParams),{accountId:F.ACCOUNT.accountId,connection:F.ACCOUNT.connectionKey,from,to,digits:'0001',sha256:createHash('sha256').update(expected).digest('hex')});
  assert.equal(saved.name,'schwab-executions-0001.csv');
  assert.equal(saved.bytes.toString('utf8'),expected,'both rows, all 15 columns, the quoted order identifier, the binding, the window and the unsupported count');
  await said.filter({hasText:'Download requested for 2 equity executions · schwab-executions-0001.csv.'}).waitFor();
  assert.equal(h.state.historyReads.length,21,'the receipt and the file each read the same seven windows');
  assert.deepEqual(h.state.historyReads.slice(14),h.state.historyReads.slice(0,7),'the file reads exactly the windows the page showed');
  // A history read that fails while the file is prepared saves nothing, and the page says so instead of reporting a save.
  h.state.transactions=()=>{throw new Error('fixture: the history read is down');};
  await button.click();
  await said.filter({hasText:/^Execution CSV not downloaded: /}).waitFor();
  await page.waitForTimeout(1500);assert.equal(downloads.length,1,'nothing was saved from a failed read');
  h.state.transactions=transactions;
  const changed=expected.replace('"11.25"','"12.25"');
  assert.equal(Buffer.byteLength(changed),Buffer.byteLength(expected),'equal-length fills still require the displayed digest');
  const drift=input=>{const answer=transactions(input);return {...answer,transactions:answer.transactions.map(row=>row.transactionId==='fixture-fill-a'?{...row,price:12.25}:row)};};
  h.state.transactions=drift;
  await button.click();
  await said.filter({hasText:/^Execution CSV not downloaded: .*View the execution history again/}).waitFor();
  assert.equal(downloads.length,1,'changed bytes do not produce a ready receipt');
  let reads=0;
  h.state.transactions=input=>(++reads>7?drift(input):transactions(input));
  await button.click();
  await said.filter({hasText:/^Execution CSV not downloaded: Execution history changed since it was reviewed/}).waitFor();
  assert.equal(reads,14,'the receipt and final request each actually read the seven windows');
  const errorFrame=frame.locator('iframe[data-history-download]');
  assert.equal(await errorFrame.count(),1,'only one owned delivery observer is retained');
  const refused=JSON.parse(await errorFrame.contentFrame().locator('body').textContent());
  assert.equal(refused.error,'history_file_changed','the actual final GET refused the equal-length change');
  assert.equal(await frame.getByRole('button',{name:'Download execution CSV',exact:true}).count(),1,'the History page was not replaced by the refusal');
  for(const download of downloads.slice(1))assert.ok(await download.failure(),'no changed file is saved');
  h.state.transactions=transactions;
  assert.equal(h.calls().filter(line=>line.startsWith('GET /api/trading/reconciliation/history/download')).length,2,'one successful and one drift-refused attachment request');
  const attempts=h.state.sqlRequests.filter(({sql})=>/^\s*(INSERT|UPDATE|DELETE)\b/i.test(sql));
  const csvPath=/^\/api\/trading\/reconciliation\/history\/(export|download)$/;
  assert.deepEqual(attempts.filter(({request})=>request&&csvPath.test(request.path)),[],
   'the successful and blocked CSV receipts and the attachment attempt no mutation');
  const portfolio=h.state.requests.flatMap((line,id)=>line==='GET /api/trading/portfolio'?[id]:[]);
  assert.ok(portfolio.length>0,'Manage strategy initializes the real portfolio route');
  assert.equal(attempts.length,portfolio.length*F.brokerAccounts().length,
   'only the three refused account-value saves per portfolio initialization are accounted for');
  for(const id of portfolio)assert.equal(attempts.filter(({request})=>request?.id===id).length,F.brokerAccounts().length,
   'each portfolio request accounts for its own three synthetic account-value attempts');
  for(const {sql,request,refused} of attempts){
   assert.equal(request?.method,'GET');assert.equal(request?.path,'/api/trading/portfolio');
   assert.match(sql,/^INSERT INTO trading_account_values\b/);assert.equal(refused,true,'no attempted metric save succeeds');
  }
  assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);await context.close();
 }
});
