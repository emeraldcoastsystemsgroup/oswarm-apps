/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Prove actual CAD model, revision and WebGL selection survive late local HTTP responses without engine or live-data access.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | The generated form authors revolve, sweep and loft from the real contract: JSON path and sections, a plane select for the path and a boolean ruled reach the server as typed values.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Stop rebuild (BACKLOG B5): offered only while the SELECTED part has a rebuild in flight, it cancels that part (not another) and goes away when the rebuild settles.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | 0.4.0: Rebuild and Delete part are items of the Part menu, and Delete asks in an in-page sheet (Delete), not a native confirm.
 * 5 | maintainer@emeraldcoastsystemsgroup.com | Check immediate creation feedback and one request across both entry points.
 * 6 | maintainer@emeraldcoastsystemsgroup.com | CAD controls respond during a delayed readiness check and background detail reads stay serial.
 * 7 | maintainer@emeraldcoastsystemsgroup.com | Keep the CAD editor open when a saved artifact returns the gateway busy response.
 * 8 | maintainer@emeraldcoastsystemsgroup.com | Check that hidden engineering drawings do not compete with the selected part preview or export.
 * 9 | maintainer@emeraldcoastsystemsgroup.com | Recover an existing part after an editor module fetch fails.
 * 10 | maintainer@emeraldcoastsystemsgroup.com | Verify the browser fetches the exact protected attachment after retrying a busy saved revision.
 */
import { test, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startFixture, launchIsolatedBrowser, observeStlRendering, IDS, model } from './surface-lifecycle.core.fixture.mjs';
let owned, browser, context, page, f;
/** A part's commands are items of the Part menu (0.4.0): open it, then press the item. */
const partMenu = async (item) => { await page.locator('#part-menu').click(); await page.locator(item).click(); };
before(async () => { owned = await launchIsolatedBrowser({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }); browser = owned.browser; });
after(async () => {
  const receipt = await owned.close();
  if (process.env.CAD_BROWSER_CLEANUP_RECEIPT_DIR) fs.writeFileSync(path.join(process.env.CAD_BROWSER_CLEANUP_RECEIPT_DIR,
    `cad-lifecycle-cleanup-${receipt.pid}-${Date.now()}.json`), JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx' });
});
beforeEach(async () => {
  f = await startFixture(); context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await context.route('**/*', route => new URL(route.request().url()).origin === f.origin ? route.continue() : route.abort());
  page = await context.newPage(); await page.addInitScript(observeStlRendering);
  await page.addInitScript(() => {
    window.addEventListener('pointerdown', () => { window.cadFixtureLastPress = Date.now(); }, true);
    const original = window.setInterval;
    window.setInterval = (callback, delay, ...args) => {
      if (delay === 3000) { window.cadFixturePoll = callback; return original(() => {}, 3600000); }
      return original(callback, delay, ...args);
    };
    const read = Response.prototype.arrayBuffer; window.cadFixtureByteReads = [];
    Response.prototype.arrayBuffer = function () { window.cadFixtureByteReads.push(this.url); return read.call(this); };
  });
  await page.goto(f.origin + '/api/cad-studio/app'); await page.locator('.model-item').filter({ hasText: 'Beta part' }).waitFor();await page.locator('.ef-shell details').evaluateAll(nodes=>nodes.forEach(node=>{node.open=true;}));
});
afterEach(async () => { await context.close(); await f.close(); });

/** @description Hold a completed synthetic server response before the real browser receives it. */
async function hold(method, suffix, status) {
  let release, caught; const gate = new Promise(resolve => { release = resolve; }), ready = new Promise(resolve => { caught = resolve; });
  let used = false;
  await context.route(f.origin + '/api/cad-studio/**', async route => {
    const req = route.request();
    if (used || req.method() !== method || !suffix(new URL(req.url()))) { await route.fallback(); return; }
    used = true; const response = await route.fetch(); await response.body(); caught(); await gate; await route.fulfill(status ? { response, status, body: '{}' } : { response });
  });
  return { ready, release: async () => {
    const received = page.waitForResponse(res => res.request().method() === method && suffix(new URL(res.url()))); release();
    await (await received).finished(); await frames();
  } };
}
async function frames() { await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))); }
async function select(name) { await page.locator('.model-item').filter({ hasText: name }).click(); }
async function waitForPoll() {
  await page.waitForFunction(() => typeof window.cadFixturePoll === 'function' && Date.now() - window.cadFixtureLastPress >= 1550);
}
async function rendered(width, revision = 1) {
  await page.waitForFunction(({ width, revision }) => document.querySelector('#viewer-info').textContent.includes(`${width.toFixed(1)} × 40.0 × 30.0 mm · revision ${revision}`), { width, revision }, { timeout: 5000 });
  await frames();
  assert.ok(await page.evaluate(() => window.stlProof.frames.some(frame => frame.count === 36 && frame.colors > 20)), 'real triangle drawing and nonuniform pixels');
  const actual = await page.evaluate(() => window.stlProof.uploads.filter(a => a.length === 108)
    .map(a => Math.max(...a.filter((_, i) => i % 3 === 0)) - Math.min(...a.filter((_, i) => i % 3 === 0))).filter(n => n > 2).at(-1));
  assert.equal(actual, width, 'the real renderer buffer contains the current geometry');
}
const detailUrl = id => url => url.pathname === '/api/cad-studio/models/' + id;
const stlUrl = (id, revision = 1) => url => url.pathname.endsWith('/models/' + id + '/artifacts/stl') && url.searchParams.get('revision') === String(revision);

test('MEDIA-CAD-NEW-PART-FEEDBACK-001 shows progress and admits only one create request', async () => {
  const pending = await hold('POST', url => url.pathname === '/api/cad-studio/models');
  const start = page.locator('.ef-start');
  await start.getByRole('button', { name: 'New part' }).click();
  await pending.ready;
  await start.getByText('Creating part…', { exact: true }).waitFor();
  assert.equal(await start.getByRole('button', { name: 'New part' }).count(), 0);
  await page.locator('#part-menu').click();
  const menuCommand = page.locator('#new-model');
  assert.equal(await menuCommand.textContent(), 'Creating part…');
  assert.equal(await menuCommand.isDisabled(), true);
  await menuCommand.evaluate(node => node.click());
  await pending.release();
  await page.locator('#model-heading').filter({ hasText: 'Untitled part' }).waitFor();
  assert.equal(f.requests.filter(request => request.method === 'POST' && request.path === '/api/cad-studio/models').length, 1);
  assert.equal(await menuCommand.isEnabled(), true);
});

test('MEDIA-CAD-BOOT-READINESS-001 lets New part respond while readiness is pending', { timeout: 20000 }, async () => {
  const capabilities = await hold('GET', url => url.pathname === '/api/cad-studio/capabilities');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await capabilities.ready;
  try {
    await partMenu('#new-model');
    await page.locator('#model-heading').filter({ hasText: 'Untitled part' }).waitFor({ timeout: 3000 });
    assert.equal(f.requests.filter(r => r.method === 'POST' && r.path === '/api/cad-studio/models').length, 1);
  } finally {
    await capabilities.release();
  }
});

test('MEDIA-CAD-POLL-BACKPRESSURE-001 keeps a single background detail read in flight', { timeout: 20000 }, async () => {
  await select('Alpha part');
  await rendered(60);
  await waitForPoll();
  const held = await hold('GET', detailUrl(IDS[0]));
  await page.evaluate(() => { window.cadFixturePoll(); });
  await held.ready;
  const reads = () => f.requests.filter(r => r.method === 'GET' && r.path.endsWith('/models/' + IDS[0])).length;
  const whileHeld = reads();
  try {
    await page.evaluate(() => window.cadFixturePoll());
    assert.equal(reads(), whileHeld, 'the second tick does not submit another detail read');
  } finally {
    await held.release();
  }
  await page.evaluate(() => window.cadFixturePoll());
  assert.equal(reads(), whileHeld + 1, 'refresh resumes after the held read settles');
});

test('late part detail cannot replace a newer selected part or its artifact links', async () => {
  const held = await hold('GET', detailUrl(IDS[0])); await select('Alpha part'); await held.ready;
  await select('Beta part'); await rendered(100); await held.release();
  assert.equal(await page.locator('#model-heading').innerText(), 'Beta part'); await rendered(100);
  assert.ok((await page.locator('#downloads a').first().getAttribute('href')).includes(IDS[1]));
});
test('late STL bytes cannot replace the newer selected part geometry', async () => {
  const held = await hold('GET', stlUrl(IDS[0])); await select('Alpha part'); await held.ready;
  await select('Beta part'); await rendered(100); await held.release(); await rendered(100);
  assert.equal(await page.locator('#model-heading').innerText(), 'Beta part');
});
test('late prior-revision STL cannot replace a completed current rebuild', async () => {
  const held = await hold('GET', stlUrl(IDS[0])); await select('Alpha part'); await held.ready;
  await partMenu('#rebuild-model'); await rendered(80, 2); await held.release(); await rendered(80, 2);
  assert.match(await page.locator('#model-state').innerText(), /revision 2/);
});
test('late rebuild response cannot select its old part or discard another part feature draft', async () => {
  await select('Alpha part'); await rendered(60);
  const held = await hold('POST', url => url.pathname.endsWith('/' + IDS[0] + '/rebuild'));
  await partMenu('#rebuild-model'); await held.ready; await select('Beta part'); await rendered(100);
  await page.locator('#feature-label').fill('Unsaved Beta feature'); await page.locator('[data-param="height"]').fill('17');
  await held.release(); assert.equal(await page.locator('#model-heading').innerText(), 'Beta part'); await rendered(100);
  assert.equal(await page.locator('#feature-label').inputValue(), 'Unsaved Beta feature'); assert.equal(await page.locator('[data-param="height"]').inputValue(), '17');
});
test('deleting a part clears preview and a late STL cannot restore it', async () => {
  const held = await hold('GET', stlUrl(IDS[0])); await select('Alpha part'); await held.ready;
  await partMenu('#delete-model'); await page.locator('#ask-yes').click(); await page.locator('.ef-start').getByRole('button', { name: 'New part' }).waitFor({ timeout: 5000 });
  const draws = await page.evaluate(() => window.stlProof.frames.length); await held.release();
  assert.equal(await page.locator('#model-panel').isVisible(), false); assert.equal(await page.locator('#viewer-info').innerText(), '');
  assert.equal(await page.evaluate(() => window.stlProof.frames.length), draws); assert.equal(f.models.has(IDS[0]), false);
  assert.equal(f.requests.filter(r => r.method === 'DELETE').length, 1);
});
test('late delete completion cannot clear another selected part', async () => {
  await select('Alpha part'); await rendered(60); const held = await hold('DELETE', detailUrl(IDS[0]));
  await partMenu('#delete-model'); await page.locator('#ask-yes').click(); await held.ready;
  await select('Beta part'); await rendered(100); await held.release();
  assert.equal(await page.locator('#model-panel').isVisible(), true); assert.equal(await page.locator('#model-heading').innerText(), 'Beta part'); await rendered(100);
});
test('late poll cannot select its old part', async () => {
  await select('Alpha part'); await rendered(60); f.models.set(IDS[0], model(IDS[0], 70, 2));
  const held = await hold('GET', detailUrl(IDS[0])); await waitForPoll(); await page.evaluate(() => { window.cadFixturePoll(); }); await held.ready;
  await select('Beta part'); await rendered(100); await held.release();
  assert.equal(await page.locator('#model-heading').innerText(), 'Beta part'); await rendered(100);
});
test('late poll cannot roll a newer rebuild back to an older revision or reset draft fields', async () => {
  await select('Alpha part'); await rendered(60); f.models.set(IDS[0], model(IDS[0], 70, 2));
  const held = await hold('GET', detailUrl(IDS[0])); await waitForPoll(); await page.evaluate(() => { window.cadFixturePoll(); }); await held.ready;
  await partMenu('#rebuild-model'); await rendered(80, 3);
  await page.locator('#feature-label').fill('Current unsaved draft'); await page.locator('[data-param="height"]').fill('23');
  await held.release(); await rendered(80, 3); assert.match(await page.locator('#model-state').innerText(), /revision 3/);
  assert.equal(await page.locator('#feature-label').inputValue(), 'Current unsaved draft'); assert.equal(await page.locator('[data-param="height"]').inputValue(), '23');
});
test('late revision-list refresh cannot attach old-part restore controls to another part', async () => {
  await select('Alpha part'); await rendered(60); const held = await hold('GET', detailUrl(IDS[0]));
  await partMenu('#rebuild-model'); await held.ready; await rendered(80, 2);
  await select('Beta part'); await rendered(100); await held.release();
  assert.equal(await page.locator('#revisions li').count(), 1); assert.equal(await page.locator('#revisions button').count(), 0);
  assert.equal(await page.locator('#model-heading').innerText(), 'Beta part');
});
test('late preview failure cannot overwrite another part successful preview status', async () => {
  const held = await hold('GET', stlUrl(IDS[0]), 503); await select('Alpha part'); await held.ready;
  await select('Beta part'); await rendered(100); await held.release(); await rendered(100);
});
test('STL body completing after headers cannot replace another selected part', async () => {
  const held = f.holdStlBody(IDS[0]), response = page.waitForResponse(res => stlUrl(IDS[0])(new URL(res.url())));
  await select('Alpha part'); await held.ready; const pending = await response;
  await page.waitForFunction(id => window.cadFixtureByteReads.some(url => url.includes(id)), IDS[0]);
  await select('Beta part'); await rendered(100); held.release(); await pending.finished(); await frames(); await rendered(100);
});
test('current background refresh updates real geometry while preserving unsaved feature input', async () => {
  await select('Alpha part'); await rendered(60);
  await page.locator('#feature-label').fill('Keep this unsaved feature'); await page.locator('[data-param="height"]').fill('29');
  f.models.set(IDS[0], model(IDS[0], 70, 2)); await waitForPoll(); await page.evaluate(() => window.cadFixturePoll()); await rendered(70, 2);
  assert.equal(await page.locator('#feature-label').inputValue(), 'Keep this unsaved feature'); assert.equal(await page.locator('[data-param="height"]').inputValue(), '29');
  assert.equal(f.requests.filter(r => r.method !== 'GET').length, 0, 'a read-only poll never submits the unsaved form');
});
test('new feature input entered during a held submit remains after the submitted feature builds', async () => {
  await select('Alpha part'); await rendered(60);
  await page.locator('#feature-label').fill('Submitted feature'); await page.locator('[data-param="height"]').fill('7');
  const held = await hold('POST', url => url.pathname.endsWith('/' + IDS[0] + '/features'));
  await page.locator('#feature-submit').click(); await held.ready;
  assert.equal(await page.locator('#feature-submit').isDisabled(), true);
  await page.locator('#feature-label').fill('Next unsaved feature'); await page.locator('[data-param="height"]').fill('19');
  await held.release(); await rendered(60, 2);
  assert.equal(await page.locator('#feature-label').inputValue(), 'Next unsaved feature'); assert.equal(await page.locator('[data-param="height"]').inputValue(), '19');
  assert.equal(await page.locator('#feature-submit').isDisabled(), false);
  assert.deepEqual(f.requests.filter(r => r.method === 'POST').map(r => r.body), [{ type: 'boss', params: { height: 7 }, label: 'Submitted feature' }]);
  assert.match(await page.locator('#feature-list').innerText(), /Submitted feature/);
});
test('the generated form authors revolve, sweep and loft with typed JSON, plane and boolean parameters', async () => {
  await select('Alpha part'); await rendered(60);
  const submit = async (type, fill) => {
    await page.locator('#feature-type').selectOption(type); await fill();
    const held = await hold('POST', url => url.pathname.endsWith('/' + IDS[0] + '/features'));
    await page.locator('#feature-submit').click(); await held.ready; await held.release();
  };
  assert.equal(await page.locator('[data-param="pathPlane"]').count(), 0, 'boss is selected first');
  await submit('sweep', async () => {
    assert.equal(await page.locator('[data-param="path"]').getAttribute('data-json'), '1');
    assert.deepEqual(await page.locator('[data-param="pathPlane"] option').allTextContents(), ['(default)', 'XY', 'XZ', 'YZ']);
    await page.locator('[data-param="points"]').fill('[[-5,-5],[5,-5],[5,5],[-5,5]]');
    await page.locator('[data-param="path"]').fill('[[0,0],[0,40],[30,40]]'); await page.locator('[data-param="pathPlane"]').selectOption('XZ');
  });
  await submit('loft', async () => {
    assert.deepEqual(await page.locator('[data-param="ruled"] option').allTextContents(), ['(default)', 'true', 'false']);
    await page.locator('[data-param="sections"]').fill('[{"points":[[-10,-10],[10,-10],[10,10],[-10,10]],"offset":20},{"points":[[-5,-5],[5,-5],[5,5],[-5,5]],"offset":50}]');
    await page.locator('[data-param="ruled"]').selectOption('false');
  });
  await submit('revolve', async () => {
    await page.locator('[data-param="points"]').fill('[[0,0],[5,0],[5,30],[0,30]]'); await page.locator('[data-param="degrees"]').fill('90');
    await page.locator('[data-param="axis"]').selectOption('z');
  });
  assert.deepEqual(f.requests.filter(r => r.method === 'POST').map(r => r.body), [
    { type: 'sweep', params: { points: [[-5, -5], [5, -5], [5, 5], [-5, 5]], path: [[0, 0], [0, 40], [30, 40]], pathPlane: 'XZ' } },
    { type: 'loft', params: { sections: [{ points: [[-10, -10], [10, -10], [10, 10], [-10, 10]], offset: 20 }, { points: [[-5, -5], [5, -5], [5, 5], [-5, 5]], offset: 50 }], ruled: false } },
    { type: 'revolve', params: { points: [[0, 0], [5, 0], [5, 30], [0, 30]], axis: 'z', degrees: 90 } },
  ]);
});
test('Stop is offered only while the selected part rebuilds and cancels that part', async () => {
  await select('Alpha part'); await rendered(60);
  assert.equal(await page.locator('#cancel-rebuild').isVisible(), false, 'nothing is rebuilding');
  const held = await hold('POST', url => url.pathname.endsWith('/' + IDS[0] + '/rebuild'));
  await partMenu('#rebuild-model'); await held.ready;
  await page.locator('#cancel-rebuild').waitFor({ state: 'visible' });
  await select('Beta part'); await rendered(100);
  assert.equal(await page.locator('#cancel-rebuild').isVisible(), false, 'Beta is not rebuilding');
  await select('Alpha part'); await page.locator('#cancel-rebuild').waitFor({ state: 'visible' });
  // hold() forwards the rebuild to the fixture and holds only its reply, so the fixture already
  // moved on; the toast must quote whatever revision the server's cancel reply names.
  const kept = f.models.get(IDS[0]).revision;
  await page.locator('#cancel-rebuild').click();
  await page.waitForFunction(r => document.querySelector('#toast').textContent === `Rebuild stopped — the part stays at revision ${r}.`, kept);
  assert.deepEqual(f.requests.filter(r => r.path.endsWith('/cancel')).map(r => [r.method, r.path]), [['POST', '/api/cad-studio/models/' + IDS[0] + '/cancel']]);
  await held.release();
  await page.locator('#cancel-rebuild').waitFor({ state: 'hidden' });
});
test('unchanged feature input completes normally and resets after its successful build', async () => {
  await select('Alpha part'); await rendered(60);
  await page.locator('#feature-label').fill('Completed feature'); await page.locator('[data-param="height"]').fill('11');
  const held = await hold('POST', url => url.pathname.endsWith('/' + IDS[0] + '/features'));
  await page.locator('#feature-submit').click(); await held.ready; await held.release(); await rendered(60, 2);
  assert.equal(await page.locator('#feature-label').inputValue(), ''); assert.equal(await page.locator('[data-param="height"]').inputValue(), '');
  assert.equal(await page.locator('#feature-submit').isDisabled(), false); assert.match(await page.locator('#feature-list').innerText(), /Completed feature/);
  assert.equal(f.requests.filter(r => r.method === 'POST').length, 1);
});


test('MEDIA-CAD-STEP-BUSY-001 keeps the selected part in place and permits a retry', async () => {
  await select('Alpha part');
  await page.getByRole('heading', { name: 'Alpha part', exact: true }).waitFor();
  const link = page.locator('#downloads').getByRole('link', { name: 'STEP', exact: true });
  const step = new URL(await link.getAttribute('href'), f.origin);
  assert.equal(step.searchParams.get('revision'), '1');
  assert.ok(step.pathname.includes(IDS[0]));
  let attempts = 0;
  const calls = [];
  await context.route(url => url.pathname === step.pathname, async route => {
    if (route.request().method() === 'GET' && new URL(route.request().url()).searchParams.get('download') === '1') {
      await route.continue();
      return;
    }
    attempts++;
    calls.push({ method: route.request().method(), url: route.request().url() });
    if (attempts === 1) {
      await route.fulfill({ status: 503, contentType: 'text/html', body: '<p>The application is busy.</p>' });
      return;
    }
    await route.fulfill({ status: 200, contentType: 'application/octet-stream',
      body: route.request().method() === 'HEAD' ? '' : 'synthetic exact revision fixture' });
  });
  await link.click();
  await page.locator('#toast').filter({ hasText: 'CAD Studio is busy. Try the download again.' }).waitFor({ timeout: 5000 });
  assert.equal(new URL(page.url()).pathname, '/api/cad-studio/app');
  assert.equal(await page.getByRole('heading', { name: 'Alpha part', exact: true }).isVisible(), true);
  const download = page.waitForEvent('download', { timeout: 5000 });
  await link.click();
  const file = await download;
  step.searchParams.set('download','1');
  assert.equal(file.url(), step.href, 'MEDIA-CAD-COCKPIT-ATTACHMENTS-002 uses the protected attachment');
  assert.equal(file.suggestedFilename(), 'Alpha_part.step');
  const bytes = [];
  for await (const chunk of await file.createReadStream()) bytes.push(chunk);
  assert.equal(Buffer.concat(bytes).toString('utf8'), 'synthetic artifact');
  assert.deepEqual(calls.map(call => call.method), ['HEAD', 'HEAD']);
  assert.ok(calls.every(call => call.url === step.href));
  assert.equal(f.requests.filter(call => call.method === 'GET' && call.path === step.pathname).length, 1);
});

test('MEDIA-CAD-COCKPIT-ATTACHMENTS-002 gives OBJ and MTL the same saved revision stem', async () => {
  await select('Alpha part');
  await page.getByRole('heading', { name: 'Alpha part', exact: true }).waitFor();
  await context.route(url => /\/artifacts\/(obj|mtl)$/.test(url.pathname), async route => {
    await route.fulfill({ status: 200, contentType: 'application/octet-stream' });
  });
  for (const label of ['OBJ', 'MTL']) {
    await page.locator('#export-model').click();
    await page.getByRole('radio', { name: new RegExp(`^${label} `) }).click();
    const event = page.waitForEvent('download', { timeout: 5000 });
    await page.locator('#export-go').click();
    const file = await event;
    assert.equal(file.suggestedFilename(), `Alpha_part-r1.${label.toLowerCase()}`);
  }
});

test('MEDIA-CAD-DRAWINGS-DEMAND-001 defers closed engineering views and reuses the selected revision', async () => {
  const part = f.models.get(IDS[0]), keys = ['front', 'top', 'right', 'iso'];
  for (const key of keys) part.artifacts['svg-' + key] = '/api/cad-studio/models/' + IDS[0] + '/artifacts/svg-' + key + '?revision=1';
  await context.route(url => /\/artifacts\/svg-/.test(url.pathname), async route => {
    const response = await route.fetch();
    await route.fulfill({ response, contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="3"><rect width="4" height="3"/></svg>' });
  });
  const views = page.locator('details:has(> #views)');
  const summary = views.locator('summary');
  await views.evaluate(node => { node.open = false; });
  assert.equal(await views.evaluate(node => node.open), false);
  const requests = () => f.requests.filter(r => r.method === 'GET' && /\/artifacts\/svg-/.test(r.path));
  await select('Alpha part');
  await rendered(60);
  assert.equal(requests().length, 0, 'the closed disclosure causes no drawing requests');
  const responses = keys.map(key => page.waitForResponse(res => new URL(res.url()).pathname.endsWith('/artifacts/svg-' + key)));
  await summary.click();
  await Promise.all(responses);
  assert.equal(await page.locator('#views img').count(), keys.length);
  await page.waitForFunction(() => [...document.querySelectorAll('#views img')].every(image => image.naturalWidth > 0));
  assert.equal(requests().length, keys.length);
  assert.ok(requests().every(r => r.path.includes(IDS[0])));
  await summary.click();
  await summary.click();
  await frames();
  assert.equal(requests().length, keys.length, 'opening the same saved views keeps the existing images');
});

for (const refusals of [1, 2]) {
  test(`MEDIA-CAD-EDITOR-BOOT-001 opens the original part after ${refusals} failed editor asset reads`, async () => {
    let reads = 0;
    const opening = await context.newPage();
    await opening.route(url => url.pathname.endsWith('/editor-foundation-adapter.mjs'), route => {
      return ++reads <= refusals ? route.fulfill({ status: 502, body: 'Temporary gateway failure' }) : route.fallback();
    });
    await opening.goto(f.origin + '/api/cad-studio/app?model=' + IDS[0]);
    if (refusals === 2) {
      const retry = opening.getByRole('button', { name: 'Retry opening CAD Studio', exact: true });
      await retry.waitFor({ timeout: 4000 });
      assert.equal(await opening.getByRole('status').filter({ hasText: 'The CAD editor could not load' }).count(), 1);
      await retry.click();
    }
    await opening.locator('#model-heading').filter({ hasText: 'Alpha part' }).waitFor({ timeout: 5000 });
    assert.equal(reads, refusals + 1);
    assert.deepEqual(f.requests.filter(request => request.method !== 'GET'), []);
    assert.ok(f.requests.some(request => request.path.endsWith('/models/' + IDS[0])));
  });
}
