/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Verify the selected Kid Lens upload target stays fixed during a profile switch.
 */
import assert from 'node:assert/strict';
import {lstat, readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';

const [journal, toolchain] = process.argv.slice(2);
const file = await lstat(journal);
assert.ok(file.isFile() && (file.mode & 0o077) === 0);
const {origin, token} = JSON.parse(await readFile(journal, 'utf8'));
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
const port = Number(new URL(origin).port);
assert.ok(port >= 32768 && ![38788, 38798].includes(port), 'Use a disposable Native listener');
const ready = await fetch(origin + '/readyz', {redirect: 'error'});
assert.ok(ready.ok);
assert.equal((await ready.json()).schedulerEnabled, false);
const {chromium} = createRequire(toolchain)('playwright');
const base = '/api/youtube-kids';
const watchHistory = [
  {title: 'Watched Paper Airplane Lesson', subtitles: [{name: 'Example Craft Studio'}], time: '2026-11-05T12:00:00Z'},
  {title: 'Watched Folding Paper Wings', subtitles: [{name: 'Example Craft Studio'}], time: '2026-11-06T12:00:00Z'},
];
const releaseRead = Promise.withResolvers();
const readStarted = Promise.withResolvers();

function waitForResponse(page, route, method) {
  const pending = page.waitForResponse(reply => new URL(reply.url()).pathname === base + route
    && reply.request().method() === method);
  pending.catch(() => {});
  return pending;
}

async function addChild(page, app, name) {
  await app.locator('#childPickerBtn').click();
  const menu = app.getByRole('dialog', {name: 'Child profiles'});
  await menu.getByRole('textbox', {name: "Child's first name"}).fill(name);
  const pending = waitForResponse(page, '/children', 'POST');
  await menu.getByRole('button', {name: 'Add', exact: true}).click();
  const response = await pending;
  const body = await response.json();
  assert.ok(response.ok(), JSON.stringify({status: response.status(), body}));
  await app.locator('#childPickerLabel').getByText(name, {exact: true}).waitFor();
  return body.child.childId;
}

async function selectChild(app, child, name) {
  await app.locator('#childPickerBtn').click();
  await app.locator('[data-child-id="' + child + '"] .child-select').click();
  await app.locator('#childPickerLabel').getByText(name, {exact: true}).waitFor();
}

async function exercise(page, app) {
  await page.goto(origin + '/cockpit/?app=youtube-kids', {waitUntil: 'domcontentloaded'});
  await app.locator('#file').waitFor({state: 'attached'});
  const first = await addChild(page, app, 'Aster');
  const second = await addChild(page, app, 'Birch');
  await selectChild(app, first, 'Aster');
  const chooser = page.waitForEvent('filechooser');
  chooser.catch(() => {});
  await app.locator('#drop').click();
  const selection = await chooser;
  await selection.setFiles({
    name: 'watch-history.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(watchHistory)),
  });
  let readTimeout;
  try {
    await Promise.race([readStarted.promise, new Promise((_, reject) => {
      readTimeout = setTimeout(() => reject(new Error('The selected test file was never read.')), 7000);
    })]);
    await selectChild(app, second, 'Birch');
    const upload = waitForResponse(page, '/upload-takeout', 'POST');
    releaseRead.resolve();
    const response = await upload;
    const body = await response.json();
    assert.equal(response.status(), 200, JSON.stringify({path: new URL(response.url()).pathname, body}));
    assert.equal(body.totalWatched, 2);
    const uploadChild = new URL(response.url()).searchParams.get('childId');
    assert.equal(uploadChild, first);
    assert.equal(body.childId, first);
    await app.getByRole('status').filter({hasText: 'Watch history saved for Aster.'}).waitFor();
    assert.equal(await app.locator('#childPickerLabel').innerText(), 'Birch');
    return {uploadChild, uploadEntries: body.totalWatched,
      originalChild: first, selectedBeforeCompleted: second,
      labelAtCompletion: await app.locator('#childPickerLabel').innerText()};
  } finally {
    clearTimeout(readTimeout);
    releaseRead.resolve();
  }
}

const browser = await chromium.launch({executablePath: process.env.OSHAL_KID_LENS_ACCEPTANCE_CHROME});
try {
  const context = await browser.newContext({viewport: {width: 1280, height: 900}});
  context.setDefaultTimeout(13000);
  await context.route('**/*', route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    if (request.method() === 'GET') return route.continue();
    if (request.method() === 'POST' && [base + '/children', base + '/upload-takeout'].includes(url.pathname)) {
      return route.continue();
    }
    return route.abort();
  });
  const actor = await context.request.get(origin + '/api/cli-tokens/whoami', {headers: {authorization: 'Bearer ' + token}});
  const who = await actor.json();
  assert.equal(who.operator, false);
  assert.match(who.sub, /^qa-kid-lens-parent-[0-9a-f]{32}$/);
  const session = await context.request.post(origin + '/sessions', {data: {token}, maxRedirects: 0});
  assert.equal(session.status(), 201);
  const page = await context.newPage();
  await page.exposeBinding('holdSyntheticWatchHistoryRead', async () => {
    readStarted.resolve();
    await releaseRead.promise;
  });
  await page.addInitScript(() => {
    const original = File.prototype.text;
    File.prototype.text = async function () {
      if (this.name === 'watch-history.json') await window.holdSyntheticWatchHistoryRead();
      return original.call(this);
    };
  });
  const app = page.frameLocator('iframe[src^="/api/youtube-kids"]');
  try {
    console.log(JSON.stringify(await exercise(page, app)));
  } catch (error) {
    for (const frame of page.frames()) {
      console.error(JSON.stringify({path: new URL(frame.url()).pathname,
        body: (await frame.locator('body').innerText({timeout: 1500}).catch(() => '')).slice(0, 1400)}));
    }
    throw error;
  }
} finally {
  releaseRead.resolve();
  await browser.close();
}
