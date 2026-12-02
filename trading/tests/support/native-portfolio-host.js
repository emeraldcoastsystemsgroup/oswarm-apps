/** CHANGE LOG
 * 6 | maintainer@emeraldcoastsystemsgroup.com | application({source:true}) serves the routes compiled from src-routes/trading-portfolio-routes.ts (transpiled with the store toolchain's TypeScript, its relative imports resolved beside the shipped routes) instead of the shipped JavaScript, so a suite can run the same requests against both: the shipped file is kept by hand and nothing else runs the source's branches.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | Model exact-payload compare-and-swap for synthetic allocation cycle transitions.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | 1.58.0: answer GET /paper/values' statement (every saved value of the owner from a day on) instead of reading its two arguments as a connection and an account.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Model the separate exact-owner account observation table and latest-timestamp upsert.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Provide explicit timestamped synthetic quotes and broker facts for planning tests; model insert-once approval behavior.
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Owner-aware synthetic SQL and Schwab transport for actual shipped portfolio routes. Never production account data or orders.
 */
'use strict';
const path=require('node:path'),{standIns,loadShipped}=require('./native-landing-host');
const PKG=path.resolve(__dirname,'../..');
const {SQL:VALUES_SQL}=require('../../routes/today/values');
const TOOLCHAIN=path.resolve(process.env.STORE_CI_TOOLCHAIN || (process.env.OSHAL_FRAMEWORK ? path.join(process.env.OSHAL_FRAMEWORK,'node_modules') : path.resolve(PKG,'../scripts/toolchain/node_modules')));
const express=require(path.join(TOOLCHAIN,'express'));
/**
 * @description The portfolio routes module compiled from its TypeScript source, as a sibling of the shipped file so its relative imports resolve to the shipped routes. Call inside loadShipped so '@/' imports get their stand-ins.
 * @returns {object} The module's exports (registerTradingPortfolioRoutes, ...).
 */
function routesFromSource(){
 const fs=require('node:fs'),Module=require('node:module'),ts=require(path.join(TOOLCHAIN,'typescript'));
 const compiled=ts.transpileModule(fs.readFileSync(path.join(PKG,'src-routes/trading-portfolio-routes.ts'),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS},reportDiagnostics:true});
 if(compiled.diagnostics.length)throw Error('src-routes/trading-portfolio-routes.ts does not transpile');
 const filename=path.join(PKG,'routes/trading-portfolio-routes.from-source.js'),m=new Module(filename,module);
 m.filename=filename;m.paths=Module._nodeModulePaths(path.dirname(filename));m._compile(compiled.outputText,filename);
 return m.exports;
}
/**
 * @description The shipped portfolio routes (or, with source:true, the ones compiled from their TypeScript source) over the owner-aware SQL double and synthetic Schwab transport.
 * @param {{source?:boolean}} [options] Serve the routes compiled from src-routes instead of the shipped file.
 * @returns {object} The app, its context, the synthetic accounts, call log, store rows and clock controls.
 */
function application({source=false}={}){
 const records=new Map(),values=new Map(),calls=[],quoteOverrides=new Map();
 const accounts=[{accountId:'a',connectionKey:'owned-login',kind:'live',broker:'schwab',accountMasked:'…1234',accountType:'margin',equity:10000,cash:1000,buyingPower:20000,dayChange:-100,positions:[{symbol:'ABC',qty:90,marketValue:9000,unmanaged:true}]}];
 const pool={query:async(sql,args)=>{
  calls.push({sql,args});
  if(sql.includes('trading_account_values')){
   if(sql===VALUES_SQL.VALUES_ALL)return{rows:[...values.values()].filter(r=>r.user_sub===args[0]&&r.observed_day>=args[1])};
   if(sql.startsWith('INSERT')){const [user_sub,connection_key,account_id,observed_day,observed_at,equity,cash]=args,key=[user_sub,connection_key,account_id,observed_day].join('|'),old=values.get(key);if(!old||Date.parse(observed_at)>Date.parse(old.observed_at))values.set(key,{user_sub,connection_key,account_id,observed_day,observed_at,equity,cash});return{rows:[]};}
   return{rows:[...values.values()].filter(r=>r.user_sub===args[0]&&r.connection_key===args[1]&&r.account_id===args[2]).sort((a,b)=>b.observed_day.localeCompare(a.observed_day)).slice(0,4000)};
  }
  if(sql.includes('oshal_trading_watchlist'))return{rows:[{symbol:'SPY'}]};
  if(sql.startsWith('SELECT'))return{rows:[...records.values()].filter(r=>r.user_sub===args[0]&&r.kind===args[1]&&(!args[2]||r.record_id===args[2])).sort((a,b)=>b.created_at.localeCompare(a.created_at)).slice(0,501)};
  if(sql.startsWith('INSERT')){const [record_id,user_sub,kind,payload,created_at]=args;if(sql.includes('DO NOTHING')&&records.has(user_sub+'|'+record_id))return{rows:[]};records.set(user_sub+'|'+record_id,{record_id,user_sub,kind,payload,created_at});return{rows:[]};}
  if(sql.startsWith('UPDATE oshal_trading_portfolio_records SET payload=$1')){const [payload,owner,kind,id,expected]=args,row=records.get(owner+'|'+id);if(!row||row.kind!==kind||row.payload!==expected)return{rows:[]};records.set(owner+'|'+id,{...row,payload});return{rows:[{record_id:id}]};}
  if(sql.startsWith('DELETE')){records.delete(args[0]+'|'+args[2]);return{rows:[]};}throw Error('Unimplemented fixture SQL');
 }};
 const modules=standIns({express});modules['@/features/trading'].nativeSchwabReads=true;
 const {sessionDates}=require('../../routes/trading-portfolio-calendar');
 const dates=sessionDates('2025-01-02','2026-10-23');let badHistory=false,sourceFailure=false,now='2026-10-25T06:00:00Z';
 const ctx={pool,intent:async(name,input)=>{
  calls.push({intent:name,input});
  if(name==='trading.config')return{native:true,orderTickets:false};
  if(name==='trading.accounts')return{accounts,errors:sourceFailure?[{message:'Synthetic second login unavailable'}]:[],readAt:new Date().toISOString()};
  if(name==='trading.quotes')return{source:'schwab',quotes:input.symbols.map(symbol=>({symbol,tradePrice:100,tradeAt:'2026-10-23T19:59:00Z',source:'schwab',delayed:false,...quoteOverrides.get(symbol)}))};
  if(name==='trading.bars')return {symbol:input.symbol,source:'schwab',bars:dates.filter((_,i)=>!badHistory||i!==370).map((date,i)=>({t:Date.parse(date+'T05:00:00Z')/1000,c:input.symbol==='SPY'?100:100+i/10}))};
  throw Error('Unexpected intent '+name);
 }};
 const app=express();app.use(express.json({limit:'2mb'}));app.use((req,_res,next)=>{req.oshalCallerSub=req.headers['x-fixture-owner']||'owner-a';next();});
 const router=express.Router();loadShipped(modules,load=>(source?routesFromSource():load('trading-portfolio-routes')).registerTradingPortfolioRoutes(router,ctx,{now:()=>new Date(now)}));app.use('/api/trading',router);
 return{app,ctx,accounts,calls,records,values,setQuote:(symbol,extra)=>{quoteOverrides.set(symbol,extra);},setNow:value=>{now=value;},setSourceFailure:value=>{sourceFailure=value;},setBadHistory:value=>{badHistory=value;}};
}
module.exports={application};
