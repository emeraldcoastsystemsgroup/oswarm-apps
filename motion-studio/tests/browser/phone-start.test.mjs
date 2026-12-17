import test from 'node:test';
import assert from 'node:assert/strict';
import {startApplicationFixture,chromium} from '../application-fixture.mjs';
const PHONE={viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2.5};
const overlaps=(a,b)=>Boolean(a&&b&&a.x<b.x+b.width&&b.x<a.x+a.width&&a.y<b.y+b.height&&b.y<a.y+a.height);

async function open(t){
 const f=await startApplicationFixture(),browser=await chromium.launch({headless:true});t.after(async()=>{await browser.close();await f.close();});
 const page=await (await browser.newContext(PHONE)).newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));t.after(()=>assert.deepEqual(errors,[]));page.setDefaultTimeout(30000);
 await page.goto(f.origin+'/api/motion-studio/app');await page.locator('.ef-shell').waitFor();await page.locator('#new button:enabled').waitFor({state:'attached'});
 await page.getByRole('button',{name:'Add layer',exact:true}).waitFor();return{f,page};
}
const drawn=page=>page.evaluate(()=>[...document.querySelectorAll('.ef-viewport :is(button,summary,select,input,a[href])')].filter(node=>{
 for(let up=node.parentElement;up;up=up.parentElement)if(up.tagName==='DETAILS'&&!up.open&&!(node.tagName==='SUMMARY'&&node.parentElement===up))return false;
 const box=node.getBoundingClientRect();return node.getClientRects().length&&box.width>1&&box.bottom>0&&box.top<innerHeight;}).map(node=>({text:node.textContent.trim()||node.id||node.name,disabled:Boolean(node.disabled)})));

test('the first screen: one app bar row, content within 74 px, Add layer as the one first action and no dead control',{timeout:180000},async t=>{
 const {page}=await open(t);
 const bar=await page.evaluate(()=>({shell:Math.round(document.querySelector('.ef-shell').getBoundingClientRect().top),viewport:Math.round(document.querySelector('.ef-viewport').getBoundingClientRect().top),
  items:[...document.querySelectorAll('.ef-header-slot header > :is(h1,span,button,select,summary)')].filter(node=>node.getClientRects().length&&node.textContent.trim()&&!node.classList.contains('motion-sr')).map(node=>{const box=node.getBoundingClientRect();return{text:node.textContent.trim(),top:Math.round(box.top),bottom:Math.round(box.bottom)};})}));
 assert.equal(bar.shell,0,'no empty band above the app bar');assert.ok(bar.viewport<=74,`content starts ${bar.viewport}px into the frame ${JSON.stringify(bar.items)}`);
 assert.equal(bar.items.some(item=>item.text==='Motion Studio'),false,'the Today row already names Motion Studio');
 assert.ok(Math.max(...bar.items.map(item=>item.top))<Math.min(...bar.items.map(item=>item.bottom)),'one row '+JSON.stringify(bar.items));
 const controls=await drawn(page);
 assert.deepEqual(controls.filter(control=>control.disabled),[],'no dead control before a composition exists');
 assert.deepEqual(controls.map(control=>control.text),['Add layer'],'one primary first action');
 assert.deepEqual(await page.locator('.motion-toolrow .motion-word').allTextContents(),['Layers','Add','Properties','Concierge','More']);
});

test('Add layer then Text saves the blank composition with live playback, and a pane sheet stays clear of the bottom bar',{timeout:180000},async t=>{
 const {page}=await open(t);
 await page.getByRole('button',{name:'Add layer',exact:true}).tap();await page.getByRole('menuitem',{name:'Text',exact:true}).tap();
 await page.locator('#revision').filter({hasText:'revision 2'}).waitFor({timeout:90000});
 assert.equal(await page.locator('.motion-start').isVisible(),false,'the first action leaves once there is a layer');
 const play=page.locator('#play');await play.scrollIntoViewIfNeeded();assert.equal(await play.isDisabled(),false,'Play is live on the open composition');
 await page.locator('.motion-toolrow').getByRole('button',{name:'Properties',exact:true}).tap();await page.locator('dialog[open] .ef-inspector').waitFor({state:'visible'});
 const boxes=await page.evaluate(()=>({sheet:document.querySelector('dialog[open]').getBoundingClientRect().toJSON(),panes:document.querySelector('.motion-toolrow').getBoundingClientRect().toJSON(),bar:document.querySelector('.ef-header-slot').getBoundingClientRect().toJSON()}));
 assert.equal(overlaps(boxes.sheet,boxes.panes),false,'the sheet stays above the pane bar '+JSON.stringify(boxes));assert.equal(overlaps(boxes.sheet,boxes.bar),false,'and below the app bar');
});

/** Each Concierge composer control: its box, whether it lies inside the panel and whether a tap at its centre lands on it. */
const composer=page=>page.evaluate(()=>{const panel=document.querySelector('.ef-assistant').getBoundingClientRect();return[...document.querySelectorAll('.ef-assistant-controls button')].map(node=>{const box=node.getBoundingClientRect(),x=box.left+box.width/2,y=box.top+box.height/2,hit=document.elementFromPoint(x,y);
 return{label:node.getAttribute('aria-label')||node.textContent.trim(),width:Math.round(box.width),inside:box.left>=panel.left-1&&box.right<=panel.right+1&&box.right<=innerWidth,hit:hit===node||node.contains(hit),background:getComputedStyle(node).backgroundColor};});});

test('the Concierge sheet on a phone: Send and Read latest reply aloud are on screen and under the finger',{timeout:180000},async t=>{
 const {page}=await open(t);
 await page.locator('.motion-toolrow').getByRole('button',{name:'Concierge',exact:true}).tap();await page.locator('dialog[open] .ef-assistant').waitFor({state:'visible'});
 const controls=await composer(page);
 const labels=controls.map(control=>control.label);assert.deepEqual(labels,['Attach a reference document','Read latest reply aloud',...(labels.includes('Dictate a message')?['Dictate a message']:[]),'Send']);
 for(const control of controls){assert.equal(control.inside,true,control.label+' is inside the sheet '+JSON.stringify(controls));assert.equal(control.hit,true,control.label+' is under the finger '+JSON.stringify(controls));}
 for(const control of controls.filter(control=>control.label!=='Send')){assert.ok(control.width<=56,control.label+' is an icon button, not a full-width bar '+JSON.stringify(controls));assert.equal(control.background,'rgba(0, 0, 0, 0)',control.label+' wears the shared composer look, not Motion\'s filled field');}
 if(process.env.MOTION_PHONE_SHOT)await page.screenshot({path:process.env.MOTION_PHONE_SHOT});
 await page.locator('.ef-assistant textarea').tap();await page.keyboard.type('Make the title bigger');
 assert.equal(await page.locator('.ef-assistant-send').isEnabled(),true,'Send is live once there is a message');
});

test('the Concierge column at 1440x900: the composer controls sit in one row inside it',{timeout:180000},async t=>{
 const f=await startApplicationFixture(),browser=await chromium.launch({headless:true});t.after(async()=>{await browser.close();await f.close();});
 const page=await browser.newPage({viewport:{width:1440,height:900}});await page.goto(f.origin+'/api/motion-studio/app');await page.locator('.ef-shell').waitFor();
 const concierge=page.locator('.ef-concierge');if(!await concierge.isVisible())await page.locator('.motion-toolrow').getByRole('button',{name:'Concierge',exact:true}).click();await concierge.waitFor({state:'visible'});
 const controls=await composer(page);
 for(const control of controls){assert.equal(control.inside,true,control.label+' is inside the column '+JSON.stringify(controls));assert.equal(control.hit,true,control.label+' can be clicked '+JSON.stringify(controls));}
 for(const control of controls.filter(control=>control.label!=='Send'))assert.ok(control.width<=56,control.label+' is an icon button '+JSON.stringify(controls));
});
