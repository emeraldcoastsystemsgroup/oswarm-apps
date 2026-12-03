/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Exercise the signed-in Movies watchlist through failed responses and exact Native persistence.
 */
import assert from 'node:assert/strict';
import { lstat, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const [journal, toolchain] = process.argv.slice(2);
assert.equal((await lstat(journal)).mode & 0o077, 0);
const { origin, actors } = JSON.parse(await readFile(journal, 'utf8'));
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
assert.ok(!['38788', '38798'].includes(new URL(origin).port));
const { chromium } = createRequire(toolchain)('playwright');
const base = '/api/movies';
const watchlist = base + '/watchlist';
const title = 'Watchlist Review Fixture';
const sample = { key: 'movie:1000000001', id: 1000000001, mediaType: 'movie', title, year: '2025',
  overview: 'One local synthetic title', posterUrl: null, backdropUrl: null, tmdbUrl: '' };
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome-stable' });

async function open(name) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  context.setDefaultTimeout(8500);
  const failed = new Set();
  const fixture = { connected: true };
  await context.route('**/*', route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    if (request.method() === 'GET') {
      if (url.pathname === base + '/config' && fixture.connected) return route.fulfill({ json: { connected: true } });
      if (url.pathname === base + '/trending') return route.fulfill({ json: { items: [sample] } });
      if (url.pathname === base + '/title' && fixture.connected) return route.fulfill({ json: { title: sample, where: {} } });
      return route.continue();
    }
    const method = request.method();
    const save = method === 'POST' && url.pathname === watchlist;
    const remove = method === 'DELETE' && url.pathname.startsWith(watchlist + '/');
    if (name !== 'owner' || !(save || remove)) return route.abort();
    if (failed.has(method)) return route.continue();
    failed.add(method);
    return route.fulfill({ status: 503, json: { error: 'watchlist_write_unavailable' } });
  });
  const login = await context.request.post(origin + '/sessions', { data: { token: actors[name] }, maxRedirects: 0 });
  assert.equal(login.status(), 201);
  const page = await context.newPage();
  await page.goto(origin + '/cockpit/?app=movies&screen=movies-concierge', { waitUntil: 'domcontentloaded' });
  const view = page.frameLocator('iframe[src^="/api/movies/app"]');
  await view.getByRole('heading', { name: title, exact: true }).waitFor();
  return { page, view, fixture };
}

async function action(actor, locator, method, http) {
  const [response] = await Promise.all([
    actor.page.waitForResponse(r => new URL(r.url()).pathname.startsWith(watchlist) && r.request().method() === method),
    locator.click(),
  ]);
  assert.equal(response.status(), http);
  return response.json();
}

async function read({view}) {
  return view.locator('body').evaluate(async (_body, path) => {
    const response = await fetch(path, { cache: 'no-store' });
    if (!response.ok) throw new Error('Watchlist read failed: HTTP ' + response.status);
    return (await response.json()).items;
  }, watchlist);
}

async function showList({view}) {
  await view.getByRole('button', { name: 'Watchlist', exact: true }).click();
  await view.getByRole('heading', { name: 'Watchlist', exact: true }).waitFor();
}

async function addAndReopen(owner) {
  const add = owner.view.locator('#hero').getByRole('button', { name: '+ Watchlist', exact: true });
  await action(owner, add, 'POST', 503);
  await owner.view.locator('#toast.show').waitFor();
  const refusedSaveText = await owner.view.locator('#toast').innerText();
  assert.equal(refusedSaveText, 'Could not add this title to your watchlist. Try again.');
  assert.deepEqual(await read(owner), []);
  const saved = await action(owner, add, 'POST', 200);
  assert.deepEqual(saved.items.map(item => item.title), [title]);
  await owner.page.reload({ waitUntil: 'domcontentloaded' });
  await showList(owner);
  await owner.view.locator('#watchlist').getByText(new RegExp(title)).waitFor();
  assert.deepEqual((await read(owner)).map(item => item.title), [title]);
  return refusedSaveText;
}

async function offline(owner) {
  owner.fixture.connected = false;
  const [configuration] = await Promise.all([
    owner.page.waitForResponse(r => new URL(r.url()).pathname === base + '/config'),
    owner.page.reload({ waitUntil: 'domcontentloaded' }),
  ]);
  assert.equal((await configuration.json()).connected, false);
  assert.deepEqual((await read(owner)).map(item => item.title), [title]);
  await showList(owner);
  const saved = owner.view.locator('#watchlist').getByText(new RegExp(title));
  await saved.waitFor();
  await saved.click();
  const detail = owner.view.getByRole('dialog', { name: 'Title', exact: true });
  await detail.getByText('Connect TMDB to see title details.', { exact: true }).waitFor();
  await detail.getByRole('button', {name:'Close',exact:true}).click();
  return true;
}

async function removeAndReopen(owner) {
  const remove = owner.view.getByRole('button', { name: 'Remove ' + title + ' from watchlist', exact: true });
  await action(owner, remove, 'DELETE', 503);
  await remove.waitFor();
  const failure = owner.view.locator('#toast').getByText('Could not remove this title from your watchlist. Try again.', { exact: true });
  await failure.waitFor();
  const refusedRemoveText = await failure.innerText();
  assert.deepEqual((await read(owner)).map(item => item.title), [title]);
  const removed = await action(owner, remove, 'DELETE', 200);
  assert.deepEqual(removed.items, []);
  await owner.page.reload({ waitUntil: 'domcontentloaded' });
  await showList(owner);
  await owner.view.getByText(/Nothing saved yet/).waitFor();
  assert.deepEqual(await read(owner), []);
  return refusedRemoveText;
}

async function workflow(owner, other) {
  const refusedSaveText = await addAndReopen(owner);
  await showList(other);
  await other.view.getByText(/Nothing saved yet/).waitFor();
  assert.deepEqual(await read(other), []);
  const offlineListVisible = await offline(owner);
  const refusedRemoveText = await removeAndReopen(owner);
  return { catalogSource: 'synthetic browser title', storageSource: 'Native scoped package routes',
    refusedSaveText, refusedRemoveText, offlineListVisible, removedWithoutCatalogConnection: true, savedAndReopened: true, otherPersonEmpty: true,
    retryRemovedAfterReload: true };
}

try {
  const [owner, other] = await Promise.all([open('owner'), open('other')]);
  try {
    console.log(JSON.stringify(await workflow(owner, other)));
  } catch (error) {
    for (const actor of [owner, other]) {
      const caption = await actor.view.locator('body').innerText({ timeout: 1000 }).catch(() => '');
      console.error(JSON.stringify({ caption: caption.slice(-1300) }));
    }
    throw error;
  }
} finally {
  await browser.close();
}
