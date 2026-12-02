/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Resolve a stored application reply from the shipped Today and board pages at desktop and phone widths.
 */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DESKTOP, PHONE, openScreen, playwright } from './helpers/ux-page.mjs';
import { loadCompiledModules } from './helpers/career-route-harness.mjs';

const mail = createRequire(import.meta.url)('../lib/career-email-updates');
const API = '/api/career-hunter';
const messageId = 'synthetic-thread-reply';
const applied = '2026-11-29T09:00:00Z';
const employer = 'North Ridge Fixture Company';
const entries = [['home','home'],['board','board-native']].map(([id,path])=>({
  id:'tool-career-'+id, label:id, toolUi:{iframeUrl:API+'/'+path,visibilityToolName:'career-'+id},
}));

let browser;
const owners=new Map();
before(async()=>{ browser=await playwright().chromium.launch({headless:true}); });
after(async()=>{ await browser?.close(); });

function person() {
  const dir=mkdtempSync(join(tmpdir(),'career-mail-review-')), db=new DatabaseSync(':memory:');
  db.exec(`ATTACH DATABASE ':memory:' AS corpus;
    CREATE TABLE corpus.companies(id INTEGER PRIMARY KEY,name TEXT);
    CREATE TABLE corpus.postings_corpus(id INTEGER PRIMARY KEY,company_id INTEGER,title TEXT);
    CREATE TABLE user_signals(posting_id INTEGER PRIMARY KEY,status TEXT,applied_at TEXT);
    INSERT INTO corpus.postings_corpus VALUES (51,1,'Data Engineering Lead'),(52,1,'Platform Reliability Lead');`);
  db.prepare('INSERT INTO corpus.companies VALUES (1,?)').run(employer);
  db.prepare("INSERT INTO user_signals VALUES (51,'applied',?),(52,'applied',?)").run(applied,applied);
  mail.write(dir,{version:1,seen:[messageId],status:'connected',events:[{
    messageId,threadId:'thread-1',subject:'A conversation about your application',date:'2026-12-01T09:00:00Z',
    kind:'interview',postingId:null,candidateIds:[51,52],needsReview:true,
  }]});
  const status=id=>db.prepare('SELECT status FROM user_signals WHERE posting_id=?').get(id).status;
  const owner={dir,db,status,close(){owners.delete(dir);db.close();rmSync(dir,{recursive:true});}};
  owners.set(dir,owner);
  return owner;
}

function fixture(owner) {
  const {modules}=loadCompiledModules({board:'routes/career-board-routes.js'},{
    './career-user-store':{
      callerSub:request=>request.userSub, careerTenant:()=> 'fixture',
      userPaths:sub=>({userDir:owners.get(sub).dir}),
      openUserDb:sub=>({prepare:owners.get(sub).db.prepare.bind(owners.get(sub).db),close(){}}),
    },
    './career-engine-runner':{nativeRunInProgress:async()=>false},
    './career-engine-dispatch':{},
  });
  const handlers=new Map();
  const register=method=>(path,handler)=>handlers.set(method+' '+API+path,handler);
  modules.board.registerCareerBoardRoutes({get:register('GET'),post:register('POST'),delete(){}},{});
  const run=(method,path,body)=>{
    const response={status:200};
    handlers.get(method+' '+path)({userSub:owner.dir,body},{
      status(code){response.status=code;return this;},
      json(data){response.json=data;},
    });
    return response;
  };
  return ({ method,url,body:input })=>{
    const p=url.pathname;
    if(p===API+'/jobs/updates/resolve'&&method==='POST')return run(method,p,input);
    if(p==='/api/ui/profile')return {json:{profile:{ribbon:{items:entries}}}};
    if(p==='/api/v1/agent/schedules')return {json:{schedules:[{id:'demo',app:'career-hunter',name:'career-application-updates',status:'active'}]}};
    if(p.startsWith('/api/v1/agent/schedules/demo/'))return {json:{ok:true}};
    if(p===API+'/jobs/updates')return run(method,p,input);
    if(p===API+'/resume/state')return {json:{hasResume:true,roles:1}};
    if(p===API+'/jobs/stats')return {json:{tracked:2,applied:2,matches:0,byStatus:[]}};
    if(p===API+'/jobs')return {json:{jobs:[],exhausted:true}};
    return {json:{}};
  };
}

const pages=[['Today','career-home.html','/home',''],['board','career-board.html','/board-native','?view=status']];
for(const [label,file,path,query] of pages){
  for(const [device,size] of [['phone',PHONE],['desktop',DESKTOP]]){
    test(`${label} allows one held reply choice on ${device}`,{timeout:12000},async()=>{
      const owner=person();
      let screen;
      try{
        screen=await openScreen(browser,file,fixture(owner),size,query,API+path);
        const {page,calls}=screen;
        page.setDefaultTimeout(4000);
        const group=page.getByRole('group',{name:'Which application is this reply about?'});
        await group.getByText('A conversation about your application',{exact:true}).waitFor();
        const candidate=group.getByRole('button',{name:/Platform Reliability Lead at North Ridge/});
        assert.equal(await group.getByRole('button').count(),2);
        assert.equal(owner.status(51),'applied');
        assert.equal(owner.status(52),'applied');
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth));
        await candidate.click();
        await page.getByRole('status').getByText('Reply filed.',{exact:true}).waitFor();
        assert.equal(await group.count(),0);
        assert.equal(owner.status(51),'applied');
        assert.equal(owner.status(52),'interview');
        const writes=calls.filter(call=>call.method==='POST'&&call.path===API+'/jobs/updates/resolve');
        assert.deepEqual(writes.map(call=>call.body),[{messageId,postingId:52}]);
        await Promise.all([
          page.waitForResponse(response=>new URL(response.url()).pathname===API+'/jobs/updates'),
          page.reload(),
        ]);
        assert.equal(await group.count(),0);
      }finally{ await screen?.context.close();owner.close(); }
    });
  }
}
