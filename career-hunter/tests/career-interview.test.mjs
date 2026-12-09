/** CHANGE LOG
 * 3 | maintainer@emeraldcoastsystemsgroup.com | 1.82.0: Add real-Chromium Playwright UI verification of Career Home interview celebration CTA and the 12-technology Interview Training & Reference Studio (`career-interview.html`).
 * 2 | maintainer@emeraldcoastsystemsgroup.com | 1.82.0: Verify 12-technology extraction, submitted-résumé gap/direct readiness bridging, and reference material links for flight-simulator defense engineering postings.
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Run the interview engine's real private-store and grounding contract in focused package CI.
 */
import {test} from 'node:test';import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';import {fileURLToPath} from 'node:url';
import {readFileSync} from 'node:fs';import {createRequire} from 'node:module';import {resolve} from 'node:path';
const deps=createRequire(process.env.STORE_CI_TOOLCHAIN?resolve(process.env.STORE_CI_TOOLCHAIN,'package.json'):new URL('../../scripts/toolchain/package.json',import.meta.url));
test('interview preparation keeps exact recorded evidence, private history and stale-plan/answer checks',()=>{
 const out=execFileSync(process.env.JOBHUNTER_PYTHON||'python3',[fileURLToPath(new URL('./career-interview-contract.py',import.meta.url))],{encoding:'utf8',timeout:30000});
 const result=JSON.parse(out.trim().split('\n').at(-1));assert.equal(result.checks,9);assert.deepEqual(result.failed,[]);
});
test('all interview UI, read and model actions have one matching permission and admitted API tool',()=>{
 const yaml=deps('js-yaml'),manifest=yaml.load(readFileSync(new URL('../oshal-app.yaml',import.meta.url),'utf8')),
  auth=yaml.load(readFileSync(new URL('../authorization.yaml',import.meta.url),'utf8'));
 for(const [name,endpoint,permission]of [['career_interview','GET /api/career-hunter/interview/{input.postingId}','career.read'],['career_interview_prepare','POST /api/career-hunter/interview/{input.postingId}/prepare','career.execute'],['career_interview_practice','POST /api/career-hunter/interview/{input.postingId}/practice','career.execute']]){
  const tool=manifest.tools.find(t=>t.name===name);assert.equal(tool.executor.apiEndpoint,endpoint);
  assert.deepEqual(auth.bindings.tools.filter(b=>b.id===name).map(b=>b.allOf),[[permission]]);
 }
 const routes=auth.bindings.http.filter(b=>b.id.startsWith('interview-'));
 assert.equal(routes.length,4);assert.deepEqual(routes.map(b=>b.allOf),[['app.open'],['career.read'],['career.execute'],['career.execute']]);
 assert.ok(manifest.routes.some(r=>r.module==='lib/career-interview-routes.js'&&r.auth==='oidc'));
 const persona=yaml.load(readFileSync(new URL('../personas/career-hunter.yaml',import.meta.url),'utf8'));
 for(const name of ['career_interview','career_interview_prepare','career_interview_practice','career_submission_review','career_submission_bind','career_submission_start','career_submissions','career_submission_sync'])assert.equal(persona.authorizations[name],'auto',name);
 for(const name of ['career_submission_approve','career_submission_answers'])assert.equal(persona.authorizations[name],'ask',name);
});
test('interview_tech extracts all 12 defense simulator technologies with submitted-résumé bridges and reference links',()=>{
 const py=`
import json, sys
sys.path.insert(0, 'career-hunter/engine')
from jobhunter import interview_tech
job = {
  'title': 'Software Engineer Senior - E3',
  'description': '''Basic Qualifications: Demonstrated Proficiency in C / C++ Programming. Experience with Hardware integration. Linux System Administration.
Desired Skills: Previous experience with Real-Time software development. Previous experience with Ada. Intermediate Network Troubleshooting skills. Operating System Experience: Windows Server / Desktop, Red Hat Enterprise Linux, VSphere / ESXi, Hyper-V, containerization. Scripting experience: Bash, Python, YAML. Development Environment: VSCode, git, CMake, CI/CD Pipelines. Experience with Hardware Interfaces such as RS-232, RS-422, ARINC-429, Mil-Std 1553, CANBUS.'''
}
submitted = {
  'headline': 'Senior Software Engineer | Real-Time Systems, Linux, CI/CD',
  'summary': 'Delivered Linux and CI/CD platforms.',
  'skills': ['Python, Java, YAML', 'GitLab, Jenkins, Git, CMake, VSCode', 'Linux System Administration, Red Hat Enterprise Linux', 'Docker, Kubernetes', 'Hardware Integration, RS-422, Mil-Std 1553, Real-Time Software Principles'],
  'claimsRemoved': ['C++']
}
techs = interview_tech.build_technologies(job, {'roles': [], 'skills': {}}, submitted)
print(json.dumps({'count': len(techs), 'keys': [t['key'] for t in techs], 'cppReadiness': next(t['readiness'] for t in techs if t['key']=='cpp'), 'linuxReadiness': next(t['readiness'] for t in techs if t['key']=='linux_rhel'), 'allHaveRefs': all(len(t['references']) >= 1 and t['references'][0]['url'].startswith('https://') for t in techs)}))
`;
 const out=execFileSync(process.env.JOBHUNTER_PYTHON||'python3',['-c',py],{cwd:fileURLToPath(new URL('../..',import.meta.url)),encoding:'utf8',timeout:15000});
 const parsed=JSON.parse(out.trim());
 assert.equal(parsed.count,12);
 assert.equal(parsed.cppReadiness,'gap');
 assert.equal(parsed.linuxReadiness,'direct');
 assert.equal(parsed.allHaveRefs,true);
});

test('career-interview.html and career-home.html render matched Lockheed Martin email, 12-technology training studio, and interactive mastery filters in Chromium',async()=>{
 const {chromium}=deps('playwright');
 const interviewHtml=readFileSync(new URL('../tools/career-interview.html',import.meta.url),'utf8');
 const homeHtml=readFileSync(new URL('../tools/career-home.html',import.meta.url),'utf8');
 const py=`
import json, sys
sys.path.insert(0, 'career-hunter/engine')
from jobhunter import interview_tech
job = {
  'title': 'Software Engineer Senior - E3',
  'company': 'Lockheed Martin',
  'location': 'Hurlburt Field, FL',
  'description': 'Basic Qualifications: C / C++ Programming, Hardware integration, Linux System Administration. Desired Skills: Real-Time software development, Ada, Network Troubleshooting, Windows Server, Red Hat Enterprise Linux, VSphere / ESXi, Hyper-V, containerization, Bash, Python, YAML, VSCode, git, CMake, CI/CD Pipelines, RS-232, RS-422, ARINC-429, Mil-Std 1553, CANBUS.'
}
submitted = {
  'headline': 'Senior Software Engineer | Real-Time Systems, Linux, CI/CD',
  'summary': 'Delivered Linux and CI/CD platforms.',
  'skills': ['Python, Java, YAML', 'GitLab, Jenkins, Git, CMake, VSCode', 'Linux System Administration, Red Hat Enterprise Linux', 'Docker, Kubernetes', 'Hardware Integration, RS-422, Mil-Std 1553, Real-Time Software Principles'],
  'claimsRemoved': ['C++'],
  'submittedAt': '2026-11-28T10:33:05.067Z',
  'submissionProof': 'Verified on employer portal',
  'emailUpdates': [{'status': 'interview', 'subject': 'Lockheed Martin Next Stage Invitation', 'from': 'LM Talent Acquisition Team <system@successfactors.com>', 'at': '2026-12-07T16:34:36.000Z'}]
}
print(json.dumps({'technologies': interview_tech.build_technologies(job, {'roles': [], 'skills': {}}, submitted), 'submitted': submitted}))
`;
 const gen=JSON.parse(execFileSync(process.env.JOBHUNTER_PYTHON||'python3',['-c',py],{cwd:fileURLToPath(new URL('../..',import.meta.url)),encoding:'utf8'}));
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage();
  const pageErrors=[];
  page.on('pageerror',err=>pageErrors.push(String(err)));
  await page.route('http://career.local/**',async route=>{
   const u=new URL(route.request().url());
   if(u.pathname.startsWith('/api/career-hunter/static/')){
    const fname=u.pathname.slice('/api/career-hunter/static/'.length);
    try{
     const body=readFileSync(new URL('../tools/'+fname,import.meta.url),'utf8');
     return route.fulfill({contentType:fname.endsWith('.css')?'text/css':'application/javascript',body});
    }catch(_){}
   }
   if(u.pathname.endsWith('.css'))return route.fulfill({contentType:'text/css',body:''});
   if(u.pathname.endsWith('.js'))return route.fulfill({contentType:'application/javascript',body:''});
   if(u.pathname==='/api/career-hunter/home')return route.fulfill({contentType:'text/html',body:homeHtml});
   if(u.pathname==='/api/career-hunter/jobs'&&u.searchParams.get('status')==='tracked'){
    return route.fulfill({contentType:'application/json',body:JSON.stringify({
     total:1,
     jobs:[{posting_id:'2853520',company:'Lockheed Martin',title:'Software Engineer Senior - E3',status:'interview',applied_at:'2026-11-28T10:33:05.067Z',interview_at:'2026-12-07T16:34:36.000Z'}]
    })});
   }
   if(u.pathname==='/api/career-hunter/interview')return route.fulfill({contentType:'text/html',body:interviewHtml});
   if(u.pathname==='/api/career-hunter/interview/2853520'){
    return route.fulfill({contentType:'application/json',body:JSON.stringify({
     postingId:2853520,stale:false,processing:false,
     job:{postingId:2853520,company:'Lockheed Martin',title:'Software Engineer Senior - E3',location:'Hurlburt Field, FL',atsJobId:'996476201617',status:'interview'},
     application:{...gen.submitted,hasSubmittedResume:true,submittedDocsUrl:'/api/career-hunter/board-native?application=2853520&docs=1',resumePreviewUrl:'/api/career-hunter/resume?id=2853520&kind=resume&submitted=1'},
     record:{
      version:1,postingId:2853520,
      plan:{
       planId:'1e9b8e3decb3449a8b7bf80b67103a42',generatedAt:'2026-12-08T05:15:00Z',
       company:'Lockheed Martin',title:'Software Engineer Senior - E3',
       summary:'C-130J and CV-22 Aircrew Training Devices simulator engineering.',
       focus:['Deterministic real-time loops','1553B & ARINC-429 bus I/O','RHEL & C/C++ memory safety'],
       technologies:gen.technologies,
       questions:[{id:'q1',category:'technical',question:'Walk through debugging a 60 Hz frame overrun on a RHEL flight simulator host.',why:'Probes deterministic real-time troubleshooting.',talkingPoints:['Check CPU isolation and IRQ affinity','Inspect lock contention on bus I/O thread'],evidence:[{label:'Linux System Administration'}],askInterviewer:[]}],
       questionsForThem:['How are C-130J and CV-22 simulator host refreshes staged across classified enclaves?']
      },
      practice:{}
     }
    })});
   }
   return route.fulfill({contentType:'application/json',body:'{}'});
  });
  await page.goto('http://career.local/api/career-hunter/home');
  await page.locator('#celebrationBanner').waitFor({state:'visible'});
  assert.match(await page.locator('#celebrationBanner').textContent(),/Lockheed Martin/);
  await page.locator('#celebrationBanner').getByRole('link',{name:/Train & prepare for interview/i}).click();
  await page.locator('#matchedApplicationCard').waitFor({state:'visible'});
  assert.match(await page.locator('#matchedApplicationCard').textContent(),/Interview \/ next-stage invite/);
  assert.match(await page.locator('#matchedApplicationCard').textContent(),/LM Talent Acquisition Team/);
  assert.match(await page.locator('#matchedApplicationCard').textContent(),/C\+\+/);
  assert.equal(await page.locator('#techGrid .tech-card').count(),12);
  assert.ok((await page.locator('#techGrid a[target="_blank"]').count())>=12);
  await page.locator('#techGrid .tech-card').first().getByRole('button',{name:'Ready'}).click();
  assert.match(await page.locator('#techProgressLabel').textContent(),/1 \/ 12 ready/);
  await page.locator('#techFilters button[data-filter="gap"]').click();
  const gapCount=await page.locator('#techGrid .tech-card').count();
  assert.ok(gapCount>=2&&gapCount<12,'gap filter narrows to gap study cards');
  await page.locator('#techFilters button[data-filter="all"]').click();
  assert.equal(await page.locator('#techGrid .tech-card').count(),12);
  assert.deepEqual(pageErrors,[]);
 }finally{
  await browser.close();
 }
});
