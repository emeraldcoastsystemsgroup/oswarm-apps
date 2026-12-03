/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Open Finance through its experience and verify every optional member from the phone menu.
 */
import assert from 'node:assert/strict';
import { lstat, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const [journal, toolchain] = process.argv.slice(2);
assert.equal((await lstat(journal)).mode & 0o077, 0);
const { origin, actors, candidate } = JSON.parse(await readFile(journal, 'utf8'));
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
assert.ok(!['38788', '38798'].includes(new URL(origin).port));
const { chromium } = createRequire(toolchain)('playwright');
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome-stable' });
const openExperience = '/api/ui/experiences/finance-experience/open';
const optional = {
  'finance-trading': {name:'Trades', path:'/api/trading/', title:/Intelligent Trades/},
  'finance-world': {name:'World', path:'/api/world/app', title:/World/},
  'finance-kalshi': {name:'Markets', path:'/api/kalshi/', title:/Kalshi/},
};
const section = page => page.locator('#fxFrame');

async function login(label, width = 390) {
  const context = await browser.newContext({ viewport: {width, height: 844} });
  context.setDefaultTimeout(7500);
  await context.route('**/*', route => {
    const request = route.request();
    return new URL(request.url()).origin === origin && ['GET', 'HEAD'].includes(request.method())
      ? route.continue() : route.abort();
  });
  assert.equal((await context.request.post(origin + '/sessions', {data: {token: actors[label]}, maxRedirects: 0})).status(), 201);
  const page = await context.newPage();
  page.setDefaultTimeout(7500);
  return page;
}

async function enter(page) {
  const opened = await page.goto(origin + openExperience, {waitUntil:'domcontentloaded'});
  assert.equal(opened.status(), 200);
  await page.waitForURL(url => url.pathname === '/api/finance/app', {waitUntil:'domcontentloaded'});
  await page.locator('#fxHome').getByRole('heading', {name:'Bank accounts and trading', exact:true}).waitFor();
  await page.locator('#fxBottom [data-section=finance-accounts]').waitFor({state:'attached'});
}

async function openSection(page, id, path, title) {
  const pending = page.waitForResponse(reply => reply.request().resourceType() === 'document'
    && new URL(reply.url()).pathname === path);
  pending.catch(() => {});
  const nav = page.locator('#fxBottom');
  const button = nav.locator('[data-section="' + id + '"]');
  if (!await button.isVisible()) await nav.getByText('More', {exact:true}).click();
  await button.click();
  const response = await pending;
  assert.equal(response.status(), 200, path);
  const frame = page.frameLocator('#fxFrame[data-section="' + id + '"]');
  await frame.locator('body').waitFor();
  const name = await frame.locator('title').textContent();
  assert.match(name, title);
  return {path, title: name, http: response.status()};
}

async function verifyFull() {
  const page = await login('full');
  await enter(page);
  const summary = {};
  for (const [id, def] of Object.entries(optional)) {
    summary[id] = await openSection(page, id, def.path, def.title);
  }
  const spending = await openSection(page, 'finance-spending', '/api/finance/p/spending', /Spending/);
  await page.reload({waitUntil:'domcontentloaded'});
  await section(page).and(page.locator('[data-section=finance-spending]')).waitFor();
  assert.equal(new URL(page.url()).hash, '#/finance-spending');
  return {summary, spending, reopened: true};
}

async function observeKeyboard(width) {
  const page = await login('full', width);
  await enter(page);
  const nav = page.locator(width <= 720 ? '#fxBottom' : '#fxNav');
  const more = nav.locator('summary');
  await more.focus();
  await page.keyboard.press('Enter');
  assert.equal(await nav.locator('details').getAttribute('open'), '');
  const world = nav.locator('[data-section=finance-world]');
  await world.focus();
  await page.keyboard.press('Escape');
  const escaped = await nav.locator('details').getAttribute('open') === null;
  if (candidate) {
    assert.equal(escaped, true);
    assert.equal(await more.evaluate(node => node === document.activeElement), true);
  }
  if (escaped) await page.keyboard.press('Enter');
  await world.focus();
  await page.keyboard.press('Enter');
  await section(page).and(page.locator('[data-section=finance-world]')).waitFor();
  const focus = await page.evaluate(() => ({
    element: document.activeElement.tagName,
    name: document.activeElement.getAttribute('data-section'),
    text: document.activeElement.tagName === 'SUMMARY' ? document.activeElement.textContent : null,
  }));
  if (candidate) {
    assert.equal(focus.element, 'SUMMARY');
    const spending = nav.locator('[data-section=finance-spending]');
    await spending.focus();
    await page.keyboard.press('Enter');
    await section(page).and(page.locator('[data-section=finance-spending]')).waitFor();
    assert.equal(await spending.evaluate(node => node === document.activeElement), true);
  }
  return {width, escapeClosesMenu:escaped, focusAfterOpening:focus};
}

async function statuses(page) {
  return page.evaluate(async paths => {
    const result = {};
    for (const path of paths) {
      const response = await fetch(path, {credentials:'same-origin', redirect:'manual', signal:AbortSignal.timeout(5000)});
      result[path] = response.status;
    }
    return result;
  }, Object.values(optional).map(def => def.path));
}

async function verifySubset(label, allowed) {
  const page = await login(label);
  await enter(page);
  const nav = page.locator('#fxBottom');
  for (const id of Object.keys(optional)) {
    assert.equal(await nav.locator('[data-section="' + id + '"]').count(), allowed.includes(id) ? 1 : 0);
  }
  const direct = await statuses(page);
  for (const [id, def] of Object.entries(optional)) {
    assert.equal(direct[def.path], allowed.includes(id) ? 200 : 403);
  }
  if (allowed.length) {
    const id = allowed[0], def = optional[id];
    await openSection(page, id, def.path, def.title);
  }
  return direct;
}

try {
  const full = await verifyFull();
  const limited = await verifySubset('limited', []);
  const world = await verifySubset('world', ['finance-world']);
  const denied = await login('denied');
  const refused = await denied.goto(origin + '/api/finance-experience/app');
  assert.equal(refused.status(), 403);
  const keyboard = [await observeKeyboard(390), await observeKeyboard(1440)];
  console.log(JSON.stringify({viewport:'390x844', full, limited, world, keyboard,
    ungrantedHttp:refused.status(), applicationWrites:0}));
} catch (error) {
  console.error(error);
  throw error;
} finally {
  await browser.close();
}
