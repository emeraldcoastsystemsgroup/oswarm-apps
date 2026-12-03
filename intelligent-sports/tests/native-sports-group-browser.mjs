/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Open both Intelligent Sports member screens and exercise the grant boundaries.
 */
import assert from 'node:assert/strict';
import {lstat, readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';

const [journal, toolchain] = process.argv.slice(2);
const info = await lstat(journal);
assert.ok(info.isFile() && (info.mode & 0o077) === 0);
const {origin, full, memberOnly, denied} = JSON.parse(await readFile(journal,'utf8'));
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
assert.ok(!['38788','38798'].includes(new URL(origin).port));
const {chromium} = createRequire(toolchain)('playwright');
const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome-stable'});
const entry = '/cockpit/?app=intelligent-sports';
const definitions = {fantasy: {path:'/api/fantasy-football/', label:'Fantasy Football'},
  odds: {path:'/api/sports-edge/', label:'Sports Edge'}};

async function login(token,width) {
  const context = await browser.newContext({viewport:{width,height:844}});
  context.setDefaultTimeout(8000);
  await context.route('**/*', route => {
    const req=route.request(), target=new URL(req.url());
    return target.origin === origin && (['GET','HEAD'].includes(req.method()) || (req.method()==='POST' && target.pathname==='/api/cockpit/recents'))
      ? route.continue() : route.abort();
  });
  assert.equal((await context.request.post(origin+'/sessions',{data:{token},maxRedirects:0})).status(),201);
  return context;
}

function control(page, member) {
  return page.locator('#ribbonContainer').getByText(member.label,{exact:true});
}

async function expose(page) {
  const open = page.getByRole('button',{name:'Open menu',exact:true});
  if (await open.isVisible() && !await page.locator('.ribbon-nav.mobile-open').count()) await open.click();
}

async function checkFrame(page, key) {
  const member = definitions[key];
  const frame = page.frameLocator(`iframe[src^="${member.path}"]`);
  const title = await frame.locator('title').textContent();
  assert.match(title, new RegExp(member.label,'i'));
  if (key === 'fantasy') await frame.getByText('League setup',{exact:true}).first().waitFor({state:'attached'}).catch(async error => {
    console.error('Fantasy frame:', (await frame.locator('body').innerText().catch(()=> '')).slice(0,400));
    throw error;
  });
  if (key === 'odds') await frame.getByRole('heading',{name:'Sports Edge',exact:true}).waitFor();
  return {title,path:member.path};
}

async function openFull(width) {
  const ctx = await login(full,width);
  const page = await ctx.newPage();
  assert.equal((await page.goto(origin+entry,{waitUntil:'domcontentloaded'})).status(),200);
  const first=await checkFrame(page,'fantasy');
  await expose(page);
  const documents=[];
  page.on('response', response => {
    if (response.request().resourceType()==='document') documents.push([new URL(response.url()).pathname,response.status()]);
  });
  try {
    await control(page,definitions.odds).click();
  } catch (error) {
    console.error('Group nav:', (await page.locator('#ribbonContainer').innerText()).slice(0,1200));
    throw error;
  }
  const second=await checkFrame(page,'odds').catch(error=>{
    console.error('Group frame requests:', JSON.stringify(documents), page.frames().map(f=>f.url()));
    throw error;
  });
  assert.ok(documents.some(([pathname,status]) => pathname.startsWith(definitions.odds.path) && status===200), JSON.stringify(documents));
  await ctx.close();
  return {first,second};
}

async function verifyGroupRequired(token, memberOnly) {
  const ctx = await login(token,390);
  const page = await ctx.newPage();
  assert.equal((await page.goto(origin+entry,{waitUntil:'domcontentloaded'})).status(),200);
  const admissions = await page.evaluate(async () => {
    const response = await fetch('/api/swarm/apps', {credentials:'same-origin', headers: {Accept:'application/json'}});
    const rows = (await response.json()).apps || [];
    return {status: response.status, group: rows.find(row => row.name === 'intelligent-sports')?.planAdmission,
      member: rows.find(row => row.name === 'sports-edge')?.planAdmission};
  });
  assert.equal(admissions.status,200);
  assert.notEqual(admissions.group,'granted');
  assert.equal(admissions.member === 'granted',memberOnly);
  await page.locator('#ribbonContainer').waitFor({state:'attached'});
  assert.equal(await page.locator('#ribbonContainer [data-view="tool-fantasy-football--fantasy-football"]').count(),0);
  assert.equal(await page.locator('#ribbonContainer [data-view="tool-sports-edge--sports-edge-home"]').count(),0);
  if (memberOnly) {
    assert.equal((await page.goto(origin+'/cockpit/?app=sports-edge',{waitUntil:'domcontentloaded'})).status(),200);
    await checkFrame(page,'odds');
  }
  await ctx.close();
  return {noBorrowedShelfWithoutGroup: true, standaloneSportsEdgeOpened: memberOnly};
}

try {
  const phone=await openFull(390);
  const desktop=await openFull(1440);
  const limited={memberOnly:await verifyGroupRequired(memberOnly,true),denied:await verifyGroupRequired(denied,false)};
  console.log(JSON.stringify({phone,desktop,limited}));
} finally {
  await browser.close();
}
