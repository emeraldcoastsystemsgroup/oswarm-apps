/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ                 | AUTHOR                      | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 2 | maintainer@emeraldcoastsystemsgroup.com   | 1.62.7 review: accountClass is only the saved class of a daily (modelVersion 3) strategy and null otherwise; an older strategy carries the rule the package applies to it under its own names (borrowing, accountRule), so no computed label sits under a saved field's name. The Congress summary keeps the evidence's caveat (note). The budget's last fallbacks are measured: the brief ends in ids and names with a plain note, then a 413 refusal; one strategy too large for any form is refused.
 * 1 | maintainer@emeraldcoastsystemsgroup.com   | 1.62.7: the research read in the sizes a bot can read. The kernel shows a bot at most 64 KiB of one tool answer, and the full research read had grown to 259,518 bytes on production (embedded strategy copies and account snapshots in every run, Congress filing evidence in saved strategies), so the concierge saw only "exceeded the observation bound". view=brief keeps the presets, accounts and reviews whole, one row per saved strategy with every chosen setting, and the newest runs' numbers; view=strategy is one saved strategy in full with its runs. Both are held to 48,000 bytes as the kernel wraps them, cutting runs first, then strategy detail, and say what they left out. Plain JavaScript with src-routes/trading-portfolio-research-brief.d.ts. Read-only; outside the order-authority closure (only routes/trading-portfolio-routes.js loads it).
 *
 * @module trading-portfolio-research-brief
 */
'use strict';

const { PortfolioError } = require('./trading-portfolio-model');

/** The most a brief or one-strategy answer may weigh, measured as the kernel measures a tool answer. The kernel's bound is 64 KiB. */
const RESEARCH_BUDGET=48000;
/** At most this many backtest runs in the brief answer, newest first. */
const BRIEF_RUNS=20;
const DETAIL_TOOL='Read one strategy\'s full settings and its backtest runs with trading_strategy_detail and its id.';
const ACCOUNT_RULE='Over 100% gross exposure needs a confirmed taxable margin account to backtest or review; the package does not restrict otherwise.';
const EVIDENCE_NOTE='The Congress filing evidence saved with this strategy is too large for one answer: its candidate list and filings are left out and counted; its source, read time, selected symbols and caveat are kept.';

/** The parts a brief answer cuts, in the order it cuts them. */
const STAGES=['runs','detail','reviews','listed','accounts'];

/**
 * @description The research answer a request asks for: no view is the full read the screens use.
 * @param {object|undefined} query The request's query. @returns {{kind:'full'|'brief'|'strategy',id?:unknown}} The view.
 */
function researchView(query) {
 const view=query?.view;
 if(view===undefined)return {kind:'full'};
 if(view==='brief')return {kind:'brief'};
 if(view==='strategy')return {kind:'strategy',id:query?.id};
 throw new PortfolioError(400,'view_invalid','Use view=brief, or view=strategy with a saved strategy id.');
}

/**
 * @description Bytes of an answer as the kernel's observation measures it: {"status":200,"body":<answer>} as compact JSON.
 * @param {unknown} body The answer. @returns {number} UTF-8 bytes.
 */
function observedBytes(body) {
 return Buffer.byteLength(JSON.stringify({status:200,body}));
}

/**
 * @description One backtest run as a bot reads it: its numbers, without the embedded strategy, account and profile copies or the price history.
 * @param {object} run A saved run record. @returns {object} The run row.
 */
function briefRun(run) {
 const result=run.result;
 return {id:run.id,strategyId:run.strategyId,strategyName:run.strategy?.name,accountId:run.accountId,connectionKey:run.connectionKey,createdAt:run.createdAt,status:run.status,
  window:result?.window,metrics:result?.metrics,costs:result?.costs,maintenanceTriggered:result?.maintenanceTriggered,validation:result?.validation};
}

/**
 * @description A saved strategy as a bot reads it: who it is, its model, the preset it was recorded from, every saved setting, and the account rule the package applies.
 * accountClass is a daily (modelVersion 3) strategy's saved and enforced class, and null for any other; an older strategy carries borrowing and accountRule instead.
 * Left out: the configuration fingerprint (derived) and the Congress candidate list and filings (bulky and derived; trading_strategy_detail has them).
 * @param {object} strategy A saved strategy record. @param {object} presets The versioned presets. @returns {object} The strategy row.
 */
function briefStrategy(strategy,presets) {
 const config=strategy.config&&typeof strategy.config==='object'?strategy.config:null,daily=config?.modelVersion===3,evidence=strategy.universeEvidence;
 return {id:strategy.id,name:strategy.name,createdAt:strategy.createdAt,parentId:strategy.parentId??null,model:config?.kind,modelVersion:config?.modelVersion,
  accountClass:daily?config.accountClass??null:null,...(config&&!daily?{borrowing:Number(config.grossExposurePct)>100,accountRule:ACCOUNT_RULE}:{}),
  preset:daily&&Object.hasOwn(presets,String(config.kind))?config.kind:null,config,
  universe:evidence&&typeof evidence==='object'?{source:evidence.source,readAt:evidence.readAt,selectedSymbols:evidence.selectedSymbols,historicalCongressStrategyValidated:evidence.historicalCongressStrategyValidated,note:evidence.note}:undefined};
}

/**
 * @description The largest count from 0 to max whose answer fits, or -1 when none does. The candidate it returns always fits.
 * @param {number} max Most. @param {(n:number)=>boolean} fits Whether that count's answer is within the budget. @returns {number} The count.
 */
function largest(max,fits) {
 if(!fits(0))return -1;
 let low=0,high=max;
 while(low<high){const mid=Math.ceil((low+high)/2);if(fits(mid))low=mid;else high=mid-1;}
 return low;
}

/**
 * @description Cut each part in its order until the answer fits: the first part as little as needed, the parts before it to nothing.
 * Every answer it returns was measured; when even every part cut to nothing is over, the fallback answers.
 * @param {object} all Every count uncut. @param {(c:object)=>object} answer The answer for those counts. @param {number} budget Most bytes.
 * @param {()=>object} fallback The measured last answer. @returns {object} An answer within the budget.
 */
function fitted(all,answer,budget,fallback) {
 let counts={...all};
 const whole=answer(counts);
 if(observedBytes(whole)<=budget)return whole;
 for(const stage of STAGES){
  const n=largest(all[stage],k=>observedBytes(answer({...counts,[stage]:k}))<=budget);
  if(n>=0)return answer({...counts,[stage]:n});
  counts={...counts,[stage]:0};
 }
 return fallback();
}

/** The refusal when no form of an answer fits: the package's usual error shape, a few dozen bytes. */
function tooLarge() {
 return new PortfolioError(413,'answer_too_large','This research answer is too large for one answer, even cut to its smallest form.');
}

/**
 * @description What the brief left out, in counts and words, or undefined when it left nothing out.
 * @param {object} c Kept. @param {object} all Every count. @param {number} runsTotal Saved runs. @returns {object|undefined} The trimmed statement.
 */
function trimmedStatement(c,all,runsTotal) {
 if(STAGES.every(stage=>c[stage]===all[stage]))return undefined;
 const detail=Math.min(c.detail,c.listed),strategies=all.listed;
 const words=[`Held to the size a bot can read: ${c.runs} of ${runsTotal} backtest runs (newest first)`+(detail<strategies?` and the full settings of ${detail} of ${strategies} saved strategies (newest first); the others are listed by id and name.`:`; every saved strategy is listed with its settings.`)];
 if(c.listed<strategies)words.push(`The ${strategies-c.listed} oldest strategies are counted, not listed.`);
 if(c.reviews<all.reviews)words.push(`${all.reviews-c.reviews} older research reviews are left out.`);
 if(c.accounts<all.accounts)words.push(`${all.accounts-c.accounts} accounts are left out.`);
 words.push(DETAIL_TOOL);
 return {runs:{kept:c.runs,leftOut:runsTotal-c.runs},strategyDetail:{kept:detail,leftOut:strategies-detail},
  ...(c.listed<strategies?{strategies:{listed:c.listed,leftOut:strategies-c.listed}}:{}),
  ...(c.reviews<all.reviews?{reviews:{kept:c.reviews,leftOut:all.reviews-c.reviews}}:{}),
  ...(c.accounts<all.accounts?{accounts:{kept:c.accounts,leftOut:all.accounts-c.accounts}}:{}),note:words.join(' ')};
}

/**
 * @description The last brief answer, past anything realistic: as many saved strategies' ids and names as fit, with a plain note, or a refusal. Measured.
 * @param {object[]} strategies Saved strategies, newest first. @param {number} runsTotal Saved runs. @param {number} budget Most bytes. @returns {object} The answer.
 */
function namesOnly(strategies,runsTotal,budget) {
 const answer=k=>({strategies:strategies.slice(0,k).map(s=>({id:s.id,name:s.name})),runsTotal,liveExecutionAvailable:false,
  trimmed:{strategies:{listed:k,leftOut:strategies.length-k},note:`Too large for what a bot can read even without the presets, accounts, reviews and runs: ${k} of ${strategies.length} saved strategies are listed by id and name. ${DETAIL_TOOL}`}});
 const k=largest(strategies.length,n=>observedBytes(answer(n))<=budget);
 if(k<0)throw tooLarge();
 return answer(k);
}

/**
 * @description The bot-sized research answer from the full one: presets, accounts and reviews whole, every saved strategy, the newest runs' numbers, within the budget.
 * @param {object} full The full research answer. @param {object[]} runs Every saved run record, newest first. @param {number} [budget] Most bytes.
 * @returns {object} The brief answer.
 */
function researchBrief(full,runs,budget=RESEARCH_BUDGET) {
 const strategies=full.strategies,rows=strategies.map(s=>briefStrategy(s,full.strategyPresets)),runRows=runs.slice(0,BRIEF_RUNS).map(briefRun);
 const all={runs:runRows.length,detail:strategies.length,reviews:full.reviews.length,listed:strategies.length,accounts:full.accounts.length};
 return fitted(all,c=>{
  const trimmed=trimmedStatement(c,all,runs.length);
  return {strategyPresets:full.strategyPresets,strategies:rows.slice(0,c.listed).map((row,i)=>i<c.detail?row:{id:row.id,name:row.name}),
   runs:runRows.slice(0,c.runs),runsTotal:runs.length,reviews:full.reviews.slice(0,c.reviews),accounts:full.accounts.slice(0,c.accounts),
   liveExecutionAvailable:false,...(trimmed?{trimmed}:{})};
 },budget,()=>namesOnly(strategies,runs.length,budget));
}

/**
 * @description A saved strategy without its Congress candidate list and filings, which are counted instead.
 * @param {object} strategy A saved strategy record. @returns {object} The strategy with its evidence summarized.
 */
function withoutFilings(strategy) {
 const {candidates,selectedFilings,...kept}=strategy.universeEvidence;
 return {...strategy,universeEvidence:{...kept,leftOut:{candidates:Array.isArray(candidates)?candidates.length:0,selectedFilings:Array.isArray(selectedFilings)?selectedFilings.length:0}}};
}

/**
 * @description One saved strategy in full with its backtest runs (the brief run row, newest first), within the budget: filing evidence is summarized first when the strategy alone is over, then the oldest runs are cut and counted.
 * Refused (413) when even the settings-only row does not fit; every answer it returns was measured.
 * @param {object} strategy The owner's saved strategy (getRecord). @param {object[]} runs The owner's saved runs, newest first. @param {object} presets The versioned presets.
 * @param {number} [budget] Most bytes. @returns {object} The one-strategy answer.
 */
function strategyDetail(strategy,runs,presets,budget=RESEARCH_BUDGET) {
 const own=runs.filter(run=>run.strategyId===strategy.id).map(briefRun),notes=[];
 const answer=(s,k)=>{
  const words=k<own.length?[...notes,`${k} of ${own.length} backtest runs are shown, newest first.`]:notes;
  return {strategy:s,runs:own.slice(0,k),runsTotal:own.length,liveExecutionAvailable:false,
   ...(words.length?{trimmed:{runs:{kept:k,leftOut:own.length-k},note:words.join(' ')}}:{})};
 };
 let shown=strategy;
 if(observedBytes(answer(shown,0))>budget&&shown.universeEvidence&&typeof shown.universeEvidence==='object'){shown=withoutFilings(shown);notes.push(EVIDENCE_NOTE);}
 if(observedBytes(answer(shown,0))>budget){shown=briefStrategy(strategy,presets);notes.push('This strategy is shown as its settings only.');}
 const k=largest(own.length,n=>observedBytes(answer(shown,n))<=budget);
 if(k<0)throw tooLarge();
 return answer(shown,k);
}

module.exports = { RESEARCH_BUDGET, BRIEF_RUNS, researchView, observedBytes, briefRun, briefStrategy, researchBrief, strategyDetail };
