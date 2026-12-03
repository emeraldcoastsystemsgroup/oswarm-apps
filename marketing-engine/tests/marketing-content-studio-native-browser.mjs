/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Drive the Marketing Content Studio tile, draft and reopened output in signed-in Native.
 */
import assert from 'node:assert/strict';
import { lstat, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const [journal, toolchain] = process.argv.slice(2);
assert.equal((await lstat(journal)).mode & 0o077, 0);
const { origin, actors, candidate, campaign, answer } = JSON.parse(await readFile(journal, 'utf8'));
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
assert.ok(!['38788', '38798'].includes(new URL(origin).port));
const { chromium } = createRequire(toolchain)('playwright');
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome-stable' });
const base = '/api/marketing';
const brief = 'Write a single LinkedIn draft asking for feedback on a synthetic desk label.';
const studio = origin + '/cockpit/?app=marketing-engine&screen=marketing-content-studio';

async function open(name) {
  const context = await browser.newContext({viewport:{width:390,height:844}});
  context.setDefaultTimeout(10000);
  await context.route('**/*', route => {
    const request=route.request();
    const url=new URL(request.url());
    if(url.origin!==origin) return route.abort();
    if(request.method()==='GET' || (name==='owner' && request.method()==='POST' && [base+'/drafts',base+'/campaigns'].includes(url.pathname))) return route.continue();
    return route.abort();
  });
  const login=await context.request.post(origin+'/sessions',{data:{token:actors[name]},maxRedirects:0});
  assert.equal(login.status(),201);
  const page=await context.newPage();
  return {page,view:page.frameLocator('iframe[src^="'+base+'"]')};
}

async function baseline(owner) {
  const {page,view}=owner;
  await page.goto(studio,{waitUntil:'domcontentloaded'});
  await view.getByRole('tab',{name:/Board/}).waitFor();
  assert.equal(await view.getByRole('heading',{name:'Content Studio',exact:true}).count(),0);
  const missing=await page.goto(origin+'/api/content/studio',{waitUntil:'domcontentloaded'});
  assert.equal(missing.status(),404);
  const body=await page.locator('body').innerText();
  assert.match(body,/not available|not installed|not found|missing/i);
  return { studioHttp:missing.status(), shellFellBackToBoard:true, body:body.trim() };
}

async function openStudio(actor) {
  await actor.page.goto(studio,{waitUntil:'domcontentloaded'});
  await actor.view.getByRole('heading',{name:'Content Studio',exact:true}).waitFor();
}

async function content(actor) {
  const res=await actor.view.locator('body').evaluate(async (_body,url)=>{
    const response=await fetch(url,{cache:'no-store'});
    return {status:response.status,body:await response.json()};
  },base+'/content');
  assert.equal(res.status,200);
  return res.body.items;
}

async function createCampaign(owner) {
  const {page, view} = owner;
  await view.getByRole('button',{name:'New campaign',exact:true}).click();
  await view.locator('#ncProduct').fill('Prototype desk labels');
  await view.locator('#ncName').fill(campaign);
  await view.locator('#ncBrief').fill(brief);
  const [reply] = await Promise.all([
    page.waitForResponse(r=>new URL(r.url()).pathname===base+'/campaigns' && r.request().method()==='POST'),
    view.locator('#ncCreate').click(),
  ]);
  const payload = await reply.json();
  assert.equal(reply.status(),201,JSON.stringify(payload));
  assert.equal(payload.campaign.name,campaign);
  assert.equal(payload.campaign.status,'draft');
  return payload.campaign.campaign_id;
}

async function draft(owner) {
  const {page,view}=owner;
  const panel=view.getByRole('tabpanel',{name:'Content Studio',exact:true});
  const chooser=panel.getByLabel('Campaign',{exact:true});
  await chooser.selectOption({label:campaign});
  const go=panel.getByRole('button',{name:'Draft content',exact:true});
  await go.click();
  await view.locator('#dfChannel').selectOption('linkedin');
  await view.locator('#dfBrief').fill(brief);
  const [reply]=await Promise.all([
    page.waitForResponse(r=>new URL(r.url()).pathname===base+'/drafts' && r.request().method()==='POST',{timeout:20000}),
    view.locator('#dfGo').click(),
  ]);
  const payload=await reply.json();
  assert.equal(reply.status(),201,JSON.stringify(payload));
  assert.equal(payload.item.body,answer);
  assert.equal(payload.item.status,'draft');
  assert.equal(payload.item.channel,'linkedin');
  await view.locator('#studioContent').getByText(answer,{exact:true}).waitFor();
  return payload.item;
}

async function run() {
  const owner=await open('owner');
  if(!candidate) return baseline(owner);
  await openStudio(owner);
  assert.deepEqual(await content(owner),[]);
  const campaignId=await createCampaign(owner);
  const item=await draft(owner);
  assert.equal(item.campaign_id,campaignId);
  await owner.page.reload({waitUntil:'domcontentloaded'});
  await owner.view.locator('#studioContent').getByText(answer,{exact:true}).waitFor();
  const current=await content(owner);
  assert.equal(current.length,1);
  assert.equal(current[0].item_id,item.item_id);
  assert.equal(current[0].body,answer);
  assert.equal(current[0].status,'draft');
  await owner.view.getByRole('button',{name:'Review on Board',exact:true}).click();
  await owner.view.locator('#pane-board').getByText(answer,{exact:true}).waitFor();
  const other=await open('other');
  await openStudio(other);
  await other.view.getByText(/No campaigns yet/).waitFor();
  assert.deepEqual(await content(other),[]);
  return {campaignHttp:201,draftHttp:201,exactDraftReopened:true,boardReviewOpened:true,channel:'linkedin',state:'draft',otherPersonEmpty:true};
}

try {
  console.log(JSON.stringify(await run()));
} finally {
  await browser.close();
}
