/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Offer a connected brief through the real same-origin shell helper while Office permissions are still loading.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | Delay the receiver module at the frame-load boundary with the production HTML asset version stamp.
 */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {fixture} from './fixture.mjs';

const {chromium} = createRequire(import.meta.url)('playwright');
const title = 'Lighthouse night shift';
const notes = 'The last ferry returns under a blue lantern.';
const shell = `<!doctype html><button type="button">Offer the brief</button><output></output>
<script type="module">
import {stageHandoff, deliverHandoff} from '/cockpit/js/app-handoff.js';
document.querySelector('button').onclick = () => {
 const frame = document.createElement('iframe');
 frame.title = 'Receiving Office editor';
 frame.src = '/api/presentations/editor/app';
 const offer = {state:'available', sourceApp:'creative-studio', targetApp:'presentations',
   targetAction:'prepare-brief', contextType:'research-brief', version:1, surface:'presentations-studio',
   fields:['title','notes','sourceUrl']};
 if (!stageHandoff(offer, {title:${JSON.stringify(title)}, notes:${JSON.stringify(notes)}})) throw Error('Fixture offer did not stage');
 deliverHandoff(frame, offer.surface);
 frame.addEventListener('load', () => { document.querySelector('output').textContent = 'Receiving frame loaded'; }, {once:true});
 document.body.append(frame);
};
</script>`;

test('a cold receiver takes the connected brief on iframe load and saves an editable Word draft', async t => {
 const app = await fixture({http:true, extend:server=>server.get('/fixture-office-handoff', (_req,res)=>res.type('html').send(shell))});
 t.after(()=>app.close());
 const original = (await app.context('alice').store.create({kind:'docx', title:'Existing fixture document', requestKey:randomUUID()})).document;
 const browser = await chromium.launch({headless:true});
 t.after(()=>browser.close());
 const page = await browser.newPage({viewport:{width:1440,height:900}});
 await page.goto(app.origin+'/fixture-office-handoff');
 await page.route('**/api/presentations/editor/app', async route => {
  const response = await route.fetch();
  const html = (await response.text()).replace(
   'src="/cockpit/js/app-handoff.js"', 'src="/cockpit/js/app-handoff.js?v=fixture-platform"',
  );
  await route.fulfill({response, body:html});
 });
 let moduleRequested = false;
 await page.route(/\/cockpit\/js\/app-handoff\.js$/, async route => {
  moduleRequested = true;
  await new Promise(resolve=>setTimeout(resolve, 750));
  await route.continue();
 });
 let release;
 const permissions = new Promise(resolve=>{release=resolve;});
 t.after(()=>release());
 await page.route('**/api/presentations/editor/permissions', async route => {
  await permissions;
  await route.continue();
 });
 try {
  const reading = page.waitForRequest('**/api/presentations/editor/permissions',{timeout:8000});
  await page.getByRole('button',{name:'Offer the brief'}).click();
  await page.getByText('Receiving frame loaded',{exact:true}).waitFor({timeout:8000});
  await reading;
  assert.equal(moduleRequested, true, 'the uncached receiver module was requested');
 } finally {
  release();
 }
 const office = page.frameLocator('iframe[title="Receiving Office editor"]');
 await office.locator('#document-canvas').waitFor({state:'visible',timeout:8000});
 await office.getByText(notes,{exact:true}).waitFor({timeout:4000});
 assert.equal(await office.locator('#office-home').isVisible(),false);
 assert.equal((await app.context('alice').store.list()).documents.length,1,'receipt is an unsaved draft');
 await office.getByRole('button',{name:'Save',exact:true}).click();
 await office.locator('#save-state').filter({hasText:'Saved · revision 1'}).waitFor({timeout:8000});
 const documents = (await app.context('alice').store.list()).documents;
 const saved = documents.find(document=>document.title===title);
 assert.ok(saved && saved.id!==original.id);
 const result = (await app.context('alice').store.read(saved.id)).document;
 assert.ok(result.model.pages[0].blocks.some(block=>block.runs?.map(run=>run.text).join('')===notes));
});
