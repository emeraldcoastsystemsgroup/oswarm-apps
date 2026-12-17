'use strict';
const store=require('./career-goals-store');
const {when,count}=require('./career-goals-checks');

/** The topic the kernel routes a person's Career alerts by (the interview helper's too). */
const TOPIC='app-attention';
const GMAIL='https://gmail.googleapis.com/gmail/v1/users/me';
/** The Goals screen inside the cockpit, where every link of a message leads. */
const GOALS_SCREEN='/cockpit/?app=intelligent-career&screen=career-hunter--career-goals';
/** Kinds of question that need the person's own words: these go to the phone when first asked. */
const NEEDS_WORDS=new Set(['when','yes-no','text']);

/** @description An address at the person's public origin when Career knows it, else the path. @returns {string} */
function at(origin,where){return (String(origin||'').startsWith('https://')?origin:'')+where;}

/** @description The phone message for this wake's new problems and new questions, or null when there is none. @returns {string|null} */
function phoneText(problems,fresh,origin){
  const asks=fresh.filter(q=>NEEDS_WORDS.has(q.kind)||q.urgent);
  if(!problems.length&&!asks.length)return null;
  const lines=[...problems.map(p=>'⚠ '+p.name+': '+p.summary),...asks.map(q=>'? '+q.text)];
  return ('Career goals: '+lines.join('\n')).slice(0,1400)+'\nOpen Goals: '+at(origin,GOALS_SCREEN);
}
/** @description Sends the phone message; a refused send is logged by the caller and tried with the next problem. @returns {Promise<boolean>} */
async function phone(deps,text){
  if(!text||typeof deps.notify!=='function')return false;
  try{await deps.notify(TOPIC,text);return true;}catch{return false;}
}

/** @description The Career card's items on Home: one line for the goals, then each goal that needs the person (at most three). @returns {object[]} */
function homeItems(state,catalog){
  const results=catalog.map(g=>({g,r:state.goals[g.id]?.lastResult})).filter(x=>x.r);
  if(!results.length)return [];
  const open=store.openQuestions(state),needs=results.filter(x=>['problem','attention'].includes(x.r.status));
  const head=open.length||needs.some(x=>x.r.status==='problem')
    ?{text:'Career goals: '+(open.length?count(open.length,'question')+' for you':'')+(open.length&&needs.length?', ':'')+(needs.length?needs.length+' of '+results.length+' goals need you':''),tone:'warn'}
    :{text:'Career goals: all '+results.length+' fine, last checked '+when(state.lastWakeAt),tone:'neutral',highlight:true};
  const rows=needs.sort((a,b)=>Number(b.r.status==='problem')-Number(a.r.status==='problem')).slice(0,3)
    .map(x=>({text:(x.g.name+': '+x.r.summary).slice(0,240),tone:x.r.status==='problem'?'warn':'neutral'}));
  return [head,...rows].map(item=>({...item,fix:'career-goals'}));
}

/** @description Jarvis's report of one wake: each goal whose state changed, that did something or asked something new. @returns {object[]} */
function report(changes,origin){
  return changes.slice(0,30).map(c=>({title:c.name,status:c.status,text:String(c.summary).slice(0,600),did:(c.did||[]).slice(0,4),
    asked:(c.fresh||[]).map(q=>q.text).slice(0,3),link:at(origin,GOALS_SCREEN)}));
}

/** @description The morning briefing's words: what waits on the person, then every goal's last check. @returns {{subject:string,text:string}} */
function briefingText(state,catalog,origin,calendar,now){
  const open=store.openQuestions(state),lines=[];
  lines.push('Good morning. Here is what Career’s goals found, '+when(new Date(now).toISOString())+'.','');
  if(open.length||calendar.length){
    lines.push('WAITING ON YOU');
    for(const q of open)lines.push('- '+q.text+(q.link?' '+at(origin,q.link):''));
    for(const c of calendar)lines.push('- Approve or decline a calendar block: '+c.summary+'. '+at(origin,'/cockpit/?screen=approvals'));
    lines.push('');
  }
  lines.push('YOUR GOALS');
  for(const g of catalog.filter(g=>g.id!=='morning-briefing')){
    const r=state.goals[g.id]?.lastResult;if(!r)continue;
    lines.push('- '+g.name+' ('+r.status+', checked '+when(r.at)+'): '+r.summary);
    for(const d of r.did||[])lines.push('    Did: '+d);
  }
  lines.push('','Goals: '+at(origin,GOALS_SCREEN),'Career sent this from your own Gmail to you only. Turn it off on Goals, Morning briefing.');
  const subject='Career morning briefing: '+(open.length||calendar.length?count(open.length+calendar.length,'thing')+' waiting on you':'all goals fine');
  return {subject,text:lines.join('\n')};
}
/** @description A header value in RFC 2047 words when it is not plain ASCII. @returns {string} */
function header(value){const clean=String(value).replace(/[\r\n]+/g,' ');return /^[\x20-\x7e]*$/.test(clean)?clean:'=?UTF-8?B?'+Buffer.from(clean,'utf8').toString('base64')+'?=';}
/** @description The raw message: to the person's own address only, plain text in UTF-8. @returns {string} */
function rawMessage(to,subject,text){
  const body=Buffer.from(text,'utf8').toString('base64').replace(/.{76}/g,'$&\r\n');
  return ['To: '+header(to),'Subject: '+header(subject),'MIME-Version: 1.0','Content-Type: text/plain; charset="UTF-8"','Content-Transfer-Encoding: base64','',body].join('\r\n');
}
/** @description What a refused Gmail call says to the person. @returns {string} */
function mailRefusal(status){
  return [401,403].includes(status)?'Gmail did not let Career send your briefing. Connect Gmail in Connections with permission to send, and Career sends the next one.'
    :'Gmail did not take the briefing (HTTP '+status+'). Career tries again tomorrow.';
}
/**
 * @description Sends one email from the person's own Gmail to their own address, read from that mailbox's profile, so it
 * can reach no one else. @param {Function} fetcher The kernel's egress fetch. @returns {Promise<{to:string,id:string}>}
 */
async function sendToSelf(fetcher,subject,text){
  const profile=await fetcher(GMAIL+'/profile',{method:'GET',signal:AbortSignal.timeout(10000)});
  if(!profile.ok)throw Object.assign(Error(mailRefusal(profile.status)),{status:profile.status});
  const to=String((await profile.json())?.emailAddress||'');
  if(!/^[^\s@<>,;]+@[^\s@<>,;]+$/.test(to))throw Error('Gmail did not say which address is yours, so nothing was sent.');
  const sent=await fetcher(GMAIL+'/messages/send',{method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(15000),
    body:JSON.stringify({raw:Buffer.from(rawMessage(to,subject,text),'utf8').toString('base64url')})});
  if(!sent.ok)throw Object.assign(Error(mailRefusal(sent.status)),{status:sent.status});
  return {to,id:String((await sent.json().catch(()=>({})))?.id||'')};
}
/** @description Morning briefing: emails the person what every goal found, to their own address only. @returns {Promise<object>} */
async function briefing(env){
  const {subject,text}=briefingText(env.state,env.catalog,env.origin,env.deps.calendarWaiting(env.dir),env.now);
  try{
    const sent=await env.deps.sendMail(subject,text);
    env.state.emailedOn=store.localDate(env.now);
    return {status:'ok',facts:{to:sent.to,subject},did:['Emailed your briefing to '+sent.to+' ("'+subject+'").'],summary:'Sent your morning briefing to '+sent.to+' '+when(new Date(env.now).toISOString())+'.'};
  }catch(error){
    const words=String(error?.message||'The briefing could not be sent.').slice(0,300);
    return {status:'problem',summary:words,alertKey:'briefing:'+store.localDate(env.now),
      questions:[401,403].includes(error?.status)?[{key:'briefing:gmail-send',kind:'open',link:'/cockpit/?screen=connections',text:words}]:[]};
  }
}

module.exports={TOPIC,GOALS_SCREEN,at,phoneText,phone,homeItems,report,briefingText,rawMessage,header,sendToSelf,briefing};
