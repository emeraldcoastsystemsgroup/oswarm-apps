/** CHANGE LOG
 * 5 | maintainer@emeraldcoastsystemsgroup.com | Model the exact native revision-bound owner decision projection at the successful human response, retaining lost-response and refusal controls.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | 1.80.34: a brief's Download is Career's own attachment route (GET /companies-admin/briefs/:id/download), answered here by the shipped handler with its own headers and bytes; the cockpit frame case is tests/career-cockpit-downloads.test.mjs.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | Require ticket-derived application human endpoints and reject any fallback to global kernel-only confirmation routes.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Confirm the same native decision through real browser HTTP and preserve truthful outcomes across refusal or unreadable acknowledgements on phone and desktop.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | The suggestions on the page are the ones the engine keeps: two found two nights before the newest report, which itself suggested nothing, are listed with the date they were found, and one still takes Accept.
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Drive source maintenance on the shipped Companies page in Chromium, through the shipped routes and library over the corpus the engine really writes: Needs you says what was tried, Archive and Keep trying are saved for the next pull exactly as the kernel takes them and the line says so, a brief is copied and downloaded whole, a suggestion takes the existing Accept, a removed employer appears on no card, employer text stays inert, and the cards fit a phone with 44px controls.
 */
import {test, before, beforeEach, after} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync,rmSync,mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import http from 'node:http';
import {buildCorpus, loadRoutes, HOSTILE} from '../helpers/career-maintenance-corpus.mjs';

const deps = createRequire(resolve(process.env.STORE_CI_TOOLCHAIN || 'scripts/toolchain', 'package.json'));
const {chromium} = deps('playwright');
const pageHtml = readFileSync(new URL('../../tools/career-companies.html', import.meta.url), 'utf8');

let corpus, routes, server, origin, browser, override = null;
let nativeMode = 'normal';
const traffic = [], nativeTickets = new Map(), confirmations = new Set();
const nativePort = {
  async listTickets() { return [...nativeTickets.values()]; },
  async getTicket(id) { return nativeTickets.get(id) || null; },
  async createTicket(input) { const id=randomUUID(); nativeTickets.set(id,{ticketId:id,ticketType:input.ticketType,
    workflow:'career-hunter:career-source-decision',status:'queued',revision:0,title:input.title,description:input.description}); return {ticketId:id}; },
  async startTicket(id,input) { assert.ok(input.limits.wall_ms > 0); nativeTickets.get(id).status='awaiting_approval'; nativeTickets.get(id).revision++; return {status:'awaiting_approval'}; }
};

function nativeRoute(req,res,url,body) {
  res.setHeader('content-type','application/json');
  if(url.pathname==='/confirmations' || /^\/tickets\/[^/]+\/(approve|cancel)$/.test(url.pathname)) {
    res.statusCode=403; res.end(JSON.stringify({error:'Global kernel authority is not granted.'})); return true;
  }
  const match=/^\/tickets\/([a-f0-9-]+)\/application\/(confirmation|decision)$/.exec(url.pathname);
  if(!match)return false;
  const ticket=nativeTickets.get(match[1]), token=req.headers['x-oshal-confirm'];
  if(match[2]==='confirmation') {
    if(req.method!=='POST' || ticket?.status!=='awaiting_approval') {
      res.statusCode=403; res.end(JSON.stringify({error:'Owned app gate refused.'})); return true;
    }
    const confirmation=randomUUID(); confirmations.add(confirmation);
    res.end(JSON.stringify({confirmation})); return true;
  }
  // A truncated typed acknowledgement avoids Chromium's transparent socket-reset replay.
  const allowed=req.method==='POST' && ['approve','cancel'].includes(body.outcome)
    && ticket?.status==='awaiting_approval' && confirmations.delete(token);
  res.statusCode=allowed?200:403;
  if (allowed && nativeMode === 'refuse') { res.statusCode=403; res.end(JSON.stringify({error:'Explicit fixture refusal.'})); return true; }
  if (allowed && nativeMode === 'lost-no-commit') { res.end('{'); return true; }
  if(allowed) {
    ticket.status=body.outcome==='approve'?'done':'cancelled'; ticket.revision++;
    ticket.applicationDecision={version:1,app:'career-hunter',ticketId:ticket.ticketId,ticketType:ticket.ticketType,workflow:ticket.workflow,
      revision:ticket.revision,status:ticket.status,outcome:body.outcome,ownerVerified:true};
  }
  if (allowed && nativeMode === 'lost-commit') { res.end('{'); return true; }
  res.end(JSON.stringify(allowed?{ticket:{...ticket,id:ticket.ticketId}}:{error:'Confirmation refused.'})); return true;
}

before(async () => {
  corpus = buildCorpus();
  process.env.OSHAL_EGRESS = 'kernel';
  routes = loadRoutes(corpus,{ticketService:nativePort}).registered;
  server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://fixture');
    let raw=''; for await (const chunk of req) raw+=chunk;
    const body=raw?JSON.parse(raw):{};
    traffic.push({method:req.method,path:url.pathname,confirmation:req.headers['x-oshal-confirm'],outcome:body.outcome});
    if(nativeRoute(req,res,url,body))return;
    const route = url.pathname.replace('/api/career-hunter', '');
    const brief = /^\/companies-admin\/briefs\/([^/]+)\/download$/.exec(route);
    const handlers = url.pathname.startsWith('/api/career-hunter/') && routes.get(brief ? '/companies-admin/briefs/:id/download' : route);
    if (handlers) {
      const reply = {statusCode: 200, setHeader: (k, v) => res.setHeader(k, v), status(code) { reply.statusCode = code; return reply; },
        json(value) {
          const answer = override && route === '/companies-admin/list' ? {...value, ...override} : value;
          res.statusCode = reply.statusCode; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(answer));
        },
        send(value) { res.statusCode = reply.statusCode; res.end(value); }};
      const request = {sub: 'fixture-admin', body, query: Object.fromEntries(url.searchParams), path: route, accepts: () => 'json',
        params: brief ? {id: decodeURIComponent(brief[1])} : {}};
      handlers[0](request, reply, () => handlers[1](request, reply));
      return;
    }
    if (req.url.startsWith('/shared/') || req.url.startsWith('/api/')) { res.statusCode = 204; res.end(); return; }
    res.setHeader('content-type', 'text/html');
    res.end(pageHtml);
  });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch();
});

beforeEach(() => {
  // Every browser case has a fresh private owner generation and explicit native-port fixture.
  nativeMode='normal'; traffic.length=0; nativeTickets.clear(); confirmations.clear(); override=null;
  rmSync(corpus.owner,{recursive:true,force:true}); mkdirSync(corpus.owner);
});

after(async () => {
  await browser?.close();
  server?.closeAllConnections();
  await new Promise(done => (server ? server.close(done) : done()));
  corpus?.close();
});

async function open(viewport = {width: 1280, height: 900}) {
  const context = await browser.newContext({viewport, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write']});
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(origin + '/companies-admin?view=health');
  await page.waitForSelector('#rows tr', {state: 'attached'});
  return {page, context, errors};
}

const saved = target => corpus.outbox().filter(entry => entry.target === target).map(entry => entry.companyId);
const brief = () => corpus.db.prepare("SELECT brief FROM corpus.source_repair_briefs WHERE state='open'").get().brief;

test('the three cards sit above the nightly review and say what happened, with employer text inert', async () => {
  const {page, context, errors} = await open();
  const order = await page.evaluate(() => ['needsYou', 'forDeveloper', 'newSources', 'sourceReview'].map(id => document.getElementById(id).getBoundingClientRect().top));
  assert.deepEqual([...order].sort((a, b) => a - b), order, 'Needs you, For a developer, New sources found, then the review');
  assert.ok(order[0] > 0 && await page.isVisible('#sourceReview'));
  const needs = await page.innerText('#needsYou');
  assert.match(needs, /Career could not connect 2 sources\. Archive closes the employer's open jobs and stops reading it, the same as Remove, and Put back undoes it\. Keep trying leaves it listed and does not ask again for 60 days\./);
  assert.ok(needs.includes(HOSTILE), 'the name is shown as it is written');
  assert.match(needs, /Tried greenhouse:hostileboard and https:\/\/hostileboard\.example\/careers\. The nightly review checked 3 times in a row without connecting it, last on [\d/.-]+: nothing was found\./);
  assert.match(needs, /The pull has not read it 5 times in a row\. An empty response does not prove every job closed\. Jobs were last read on [\d/.-]+\. 2 open jobs are still stored\./);
  assert.equal(await page.locator('#needsYou li').count(), 2);
  assert.match(await page.innerText('#forDeveloper'), /pinpoint reader\s+This connector has no complete-feed proof yet\. 3 employers, 15 open jobs stored\./);
  const found = await page.innerText('#newSources');
  assert.match(found, /Last night Career looked for a job site for 1 employer that has none\. 2 wait for a later night\./);
  assert.match(found, /Connected \(1\)\s+Fresh Co: now reading pinpoint:careers\.freshco\.example, 3 jobs\./);
  assert.match(found, /Suggested, not connected \(2\)/, 'kept from two nights ago: last night\'s report suggested nothing');
  assert.match(found, /Other Co: greenhouse:zzholdings, 3 jobs\. Found on [\d/.-]+\. Not connected because the board's name does not look like this employer\./);
  assert.match(found, /Sub Co: pinpoint:careers\.partial0\.example, 4 jobs\. Found on [\d/.-]+\. Partial 0 Co already uses this board\./);
  assert.equal(await page.locator('#newSources button.accept').count(), 1, 'a board another employer holds cannot be accepted');
  for (const card of ['#needsYou', '#forDeveloper', '#newSources']) assert.doesNotMatch(await page.innerText(card), /Gone Co/, card);
  assert.equal(await page.evaluate(() => window.__injected), undefined);
  assert.equal(await page.locator('#needsYou img, #needsYou script').count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

for (const [label, button, nativeAction, outcome] of [['Keep trying','keep','cancel','keep'],['Archive','archive','approve','archive']]) {
  test(label+' confirms the SAME native ticket before its conditional next-pull handoff '+(button==='keep'?'at412':'at1280'), async () => {
    const {page,context}=await open(button==='keep'?{width:412,height:915}:undefined);
    const line=button==='keep'?page.locator('#needsYou li',{hasText:'Quiet Board Co'}):page.locator('#needsYou li').first();
    const before=traffic.length;
    await line.locator('button.'+button).click();
    await page.waitForFunction(()=>/Queued for the next nightly pull/.test(document.querySelector('#needsYou').textContent)
      || [...document.querySelectorAll('#needsYou li .msg')].some(item=>!item.hidden && item.textContent));
    assert.match(await page.innerText('#needsYou'),/Queued for the next nightly pull/,'actual choice reaches conditional queue');
    const events=traffic.slice(before), confirmAt=events.findIndex(event=>/\/application\/confirmation$/.test(event.path));
    assert.ok(confirmAt>=0,'actual button obtains an explicit app-owned native human confirmation');
    const move=events.find(event=>/\/application\/decision$/.test(event.path));
    assert.ok(move?.confirmation,'native choice carries one-use confirmation'); assert.equal(move.outcome,nativeAction);
    assert.equal(events.some(event=>event.path==='/confirmations'||/\/(approve|cancel)$/.test(event.path)),false,'no global kernel authority fallback');
    const syncs=events.filter(event=>event.path==='/api/career-hunter/companies-admin/decision-sync');
    assert.equal(syncs.length,2,'prepare/read same ticket, then reconcile actual native outcome');
    assert.equal(events.some(event=>/companies-admin\/(keep|remove)$/.test(event.path)),false,'no generic source-change bypass');
    const handed=corpus.outbox().filter(entry=>entry.target.endsWith(':'+outcome)); assert.equal(handed.length,1);
    assert.match(handed[0].target,/^decision:/);
    assert.equal(await page.evaluate(()=>window.__injected),undefined);
    await page.reload(); await page.waitForSelector('#needsYou li');
    const again=button==='keep'?page.locator('#needsYou li',{hasText:'Quiet Board Co'}):page.locator('#needsYou li').first();
    assert.match(await again.innerText(),/Queued for the next nightly pull/);
    assert.equal(await again.locator('button.archive,button.keep').count(),0);
    await context.close();
  });
}

test('a brief is copied whole and downloaded whole under its reader and reason', async () => {
  const {page, context} = await open();
  const line = page.locator('#forDeveloper li').first();
  await line.locator('button.copy-brief').click();
  await page.waitForFunction(() => document.querySelector('#forDeveloper li .msg').textContent === 'Copied.');
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), brief());
  const [download] = await Promise.all([page.waitForEvent('download'), line.locator('a.download').click()]);
  assert.equal(download.suggestedFilename(), 'brief-pinpoint-completion_unverified.md');
  assert.equal(readFileSync(await download.path(), 'utf8'), brief());
  await page.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error('refused')); document.execCommand = () => false; });
  await line.locator('button.copy-brief').click();
  await page.waitForFunction(() => document.querySelector('#forDeveloper li .msg').textContent === 'Could not copy here. Use Download.');
  await context.close();
});

test('a suggestion takes the existing Accept: the board is saved for the next pull', async () => {
  const {page, context} = await open();
  const line = page.locator('#newSources li', {hasText: 'Other Co'});
  await line.locator('button.accept').click();
  await page.waitForFunction(() => /Saved\. Waiting for the next pull\./.test(document.querySelector('#newSources').textContent));
  assert.deepEqual(saved('greenhouse:zzholdings'), [corpus.id('Other Co')]);
  assert.equal(await line.locator('button.accept').count(), 0);
  await context.close();
});

test('on a phone the cards stay inside the screen and every control is at least 44px high', async () => {
  override = {sourceChanges: [],sourceDecisions: []}; // As before anything was pressed, so every control is on the page.
  try {
    const {page, context} = await open({width: 412, height: 915});
    await page.waitForSelector('#forDeveloper li');
    const widths = await page.evaluate(() => [document.documentElement.scrollWidth, ...['needsYou', 'forDeveloper', 'newSources'].map(id => document.getElementById(id).getBoundingClientRect().right)]);
    assert.ok(widths.every(width => width <= 412), `nothing runs off the screen: ${widths}`);
    const controls = await page.locator('#needsYou button:visible, #forDeveloper button:visible, #forDeveloper a.download:visible, #newSources button:visible').all();
    assert.deepEqual((await Promise.all(controls.map(control => control.innerText()))).sort(),
      ['Accept greenhouse:zzholdings', 'Archive', 'Archive', 'Copy brief', 'Download', 'Keep trying', 'Keep trying']);
    for (const control of controls) { const box=await control.boundingBox(); assert.ok(box.height >= 44 && box.width >= 44,await control.innerText()); }
    await context.close();
  } finally { override = null; }
});

test('a refusal is said on the line, and with no maintenance yet or an unreadable one the companies still load', async () => {
  const fresh = corpus.id('Fresh Co');
  override = {sourceMaintenance: {report: null, briefs: [], actionCount: 1, keepTryingDays: 60,
    actions: [{id: 99, companyId: fresh, company: 'Fresh Co', openedAt: '2026-11-10T09:00:00+00:00', evidence: {board: 'pinpoint:x', reviews: [], openJobs: 3}}]}};
  try {
    let {page, context} = await open();
    const line = page.locator('#needsYou li').first();
    await line.locator('button.keep').click();
    await page.waitForFunction(() => /source decision changed/i.test(document.querySelector('#needsYou li .msg').textContent));
    assert.match(await line.locator('.msg').innerText(), /source decision changed/i);
    assert.equal(await line.locator('button.keep').isEnabled(), true);
    assert.deepEqual(saved('keep:employer').filter(id => id === fresh), []);
    await context.close();
    override = {sourceMaintenance: null};
    ({page, context} = await open());
    assert.deepEqual(await Promise.all(['#needsYou', '#forDeveloper', '#newSources'].map(card => page.isVisible(card))), [false, false, false]);
    assert.ok(await page.locator('#rows tr').count() > 0);
    await context.close();
    override = {sourceMaintenance: {unreadable: true}};
    ({page, context} = await open());
    assert.match(await page.innerText('#needsYou'), /Source maintenance could not be read\./);
    assert.ok(await page.locator('#rows tr').count() > 0);
    await context.close();
    override = {sourceChangeMode: 'now', sourceChanges: []};
    ({page, context} = await open());
    await page.waitForSelector('#needsYou li');
    assert.equal(await page.locator('#needsYou button').count(), 0, 'no Archive or Keep trying where no nightly pull applies them');
    await context.close();
  } finally { override = null; }
});

for (const mode of ['refuse','lost-no-commit','lost-commit']) {
  test('native '+mode+' never retries a human choice or fabricates a source outcome',async()=>{
    nativeMode=mode;
    const {page,context}=await open({width:412,height:915}), line=page.locator('#needsYou li').first();
    await line.locator('button.archive').click();
    if(mode==='lost-commit') {
      await page.waitForFunction(()=>/Queued for the next nightly pull/.test(document.querySelector('#needsYou').textContent));
      assert.equal(corpus.outbox().length,1,'actual recorded Done is reconciled after a lost HTTP response');
    } else {
      await line.locator('.msg').waitFor({state:'visible'});
      assert.equal(corpus.outbox().length,0); assert.equal(await line.locator('.saved').count(),0);
      assert.equal(await line.locator('button.archive').isEnabled(),true);
    }
    assert.equal(traffic.filter(event=>/\/tickets\/.+\/application\/decision$/.test(event.path)).length,1,'no automatic second native choice');
    await context.close();
  });
}
