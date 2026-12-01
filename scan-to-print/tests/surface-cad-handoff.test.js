/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Execute the packaged handoff and output retirement in a Node VM with explicit DOM, HTTP and navigation ports; delayed contours cannot create a CAD part for another job or retired output. No browser, server, CAD engine or real data is used.
 * 2 | maintainer@emeraldcoastsystemsgroup.com | A refused contour request shows the refusal in words with its HTTP status (the page's failureText), never the bare snake_case code.
 * 3 | maintainer@emeraldcoastsystemsgroup.com | Assert a direct receiving-model link and a single in-flight creation.
 * 4 | maintainer@emeraldcoastsystemsgroup.com | Exercise a delayed or uncertain CAD write and a timed-out contours read.
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const JOB = { job_id: '11111111-1111-4111-8111-111111111111', title: 'Synthetic box', updated_at: '2026-09-13T00:00:00Z' };
const MODEL_ID = '77222222-2222-4222-8222-222222222222';
const CONTOURS = { views: { front: [[-30, 0], [30, 0], [30, 30], [-30, 30]] }, sizeMm: { x: 60, y: 40, z: 30 } };

function deferred() { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
function response(status, body) { return { status, ok: status >= 200 && status < 300, text: async () => JSON.stringify(body), json: async () => body }; }
function node(tag) {
  return { tag, attributes: {}, hidden: true, textContent: '', children: [], setAttribute(key, value) { this.attributes[key] = value; }, removeAttribute() {}, addEventListener() {},
    appendChild(child) { this.children.push(child); }, replaceChildren(...children) { this.children = children; } };
}

function surface() {
  const source = fs.readFileSync(path.join(__dirname, '../tools/scan-to-print.js'), 'utf8');
  const seam = "document.addEventListener('DOMContentLoaded', boot);";
  assert.equal(source.split(seam).length, 2, 'one boot seam exposes unchanged production closures to isolated ports');
  const elements = new Map(), requests = [], navigations = [], timers = new Map();
  let timerId = 0, contourSignal;
  const get = id => { if (!elements.has(id)) elements.set(id, node()); return elements.get(id); };
  const control = { contour: async () => response(200, CONTOURS), cad: async () => response(201, { model: { model_id: MODEL_ID, title: JOB.title, revision: 1 } }) };
  const context = vm.createContext({ document: { getElementById: get, createElement: node },
    window: { location: { assign: url => navigations.push(url) } },
    AbortSignal: { timeout: ms => ({ timeout: ms }) },
    setTimeout: (callback, delay) => { const id = ++timerId; timers.set(id, { callback, delay }); return id; },
    clearTimeout: id => timers.delete(id),
    fetch: async (url, init = {}) => {
      requests.push({ url, method: init.method || 'GET', credentials: init.credentials, body: init.body && JSON.parse(init.body) });
      if (url === '/api/cad-studio/models') return control.cad();
      assert.match(url, /^\/api\/scan-to-print\/jobs\/[a-f0-9-]+\/artifacts\/contours$/);
      contourSignal = init.signal;
      return control.contour();
    } });
  vm.runInContext(source.replace(seam, 'globalThis.surface = { state, openInCadStudio, clearOutputs };'), context);
  Object.assign(context.surface.state, { job: { ...JOB }, outputEpoch: 1, outputsFresh: true });
  return { ...context.surface, control, requests, navigations, get, contourSignal: () => contourSignal,
    expire: delay => {
      const due = [...timers].find(([, value]) => value.delay === delay);
      assert.ok(due, 'expected a scheduled delay');
      timers.delete(due[0]);
      due[1].callback();
    } };
}

test('a current object sends its exact contours and source identity to the existing CAD route', async () => {
  const f = surface(); await f.openInCadStudio();
  assert.deepEqual(f.requests, [
    { url: `/api/scan-to-print/jobs/${JOB.job_id}/artifacts/contours`, method: 'GET', credentials: 'same-origin', body: undefined },
    { url: '/api/cad-studio/models', method: 'POST', credentials: 'same-origin', body: {
      title: JOB.title, base: { kind: 'contours', views: CONTOURS.views, size: CONTOURS.sizeMm },
      source: { kind: 'scan', jobId: JOB.job_id, title: JOB.title } } },
  ]);
  assert.deepEqual(f.navigations, []);
  const [link] = f.get('cad-handoff').children;
  assert.equal(link.tag, 'a');
  assert.equal(link.attributes.href, '/api/cad-studio/app?model=' + MODEL_ID);
  assert.equal(link.attributes.target, '_blank');
  await f.openInCadStudio();
  assert.equal(f.requests.length, 2, 'opening the saved part cannot create another model');
});

test('a second press while creating waits for the same part receipt', async () => {
  const f = surface(), held = deferred();
  f.control.contour = () => held.promise;
  const pending = f.openInCadStudio();
  await f.openInCadStudio();
  assert.equal(f.requests.length, 1);
  assert.equal(f.get('cad-handoff').children[0].disabled, true);
  held.resolve(response(200, CONTOURS));
  await pending;
  assert.equal(f.requests.length, 2);
});

for (const change of ['switch', 'edit', 'revision', 'delete']) {
  test(`a held contour response after ${change} never creates or navigates to a CAD part`, async () => {
    const f = surface(), held = deferred(); f.control.contour = () => held.promise;
    const pending = f.openInCadStudio(); assert.equal(f.requests.length, 1);
    if (change === 'switch') f.state.job = { ...JOB, job_id: '22222222-2222-4222-8222-222222222222', title: 'Other object' };
    if (change === 'edit') f.clearOutputs('Scale changed. Save and reconstruct.');
    if (change === 'revision') f.state.job.updated_at = '2026-09-13T00:01:00Z';
    if (change === 'delete') f.state.job = null;
    held.resolve(response(200, CONTOURS)); await pending;
    assert.equal(f.requests.length, 1, 'no CAD POST'); assert.deepEqual(f.navigations, []);
  });
}

test('retired output cannot start a contour request through a retained callback', async () => {
  const f = surface(); f.clearOutputs('Reconstruct this object.'); await f.openInCadStudio();
  assert.deepEqual(f.requests, []); assert.deepEqual(f.navigations, []);
});

test('a late contour failure cannot replace the current object status', async () => {
  const f = surface(), held = deferred(); f.control.contour = () => held.promise;
  const pending = f.openInCadStudio(); f.clearOutputs('Newer edit');
  f.get('toast').textContent = 'Current object feedback';
  held.reject(new Error('Old contour read failed')); await pending;
  assert.equal(f.get('toast').textContent, 'Current object feedback');
  assert.equal(f.requests.length, 1); assert.deepEqual(f.navigations, []);
});

for (const status of [401, 403, 404, 409]) {
  test(`contour HTTP ${status} never creates a CAD part`, async () => {
    const f = surface(); f.control.contour = async () => response(status, { error: 'synthetic_contour_refusal' });
    await f.openInCadStudio(); assert.equal(f.requests.length, 1); assert.deepEqual(f.navigations, []);
    assert.equal(f.get('toast').textContent, `The server refused this request: synthetic contour refusal (HTTP ${status}).`);
  });
}

for (const status of [401, 403, 404, 500]) {
  test(`CAD HTTP ${status} never navigates or retries the write`, async () => {
    const f = surface(); f.control.cad = async () => response(status, { error: 'synthetic_cad_failure' });
    await f.openInCadStudio(); assert.equal(f.requests.length, 2); assert.deepEqual(f.navigations, []);
    assert.match(f.get('toast').textContent, status === 500 ? /synthetic_cad_failure/ : /not installed.*not granted/);
  });
}

test('an edit while CAD creation completes retains the current page without retrying the write', async () => {
  const f = surface(), started = deferred(), held = deferred();
  f.control.cad = () => { started.resolve(); return held.promise; };
  const pending = f.openInCadStudio(); await started.promise;
  f.clearOutputs('New edit after request');
  held.resolve(response(201, { model: { model_id: MODEL_ID, title: JOB.title, revision: 1 } })); await pending;
  assert.equal(f.requests.length, 2); assert.deepEqual(f.navigations, []);
});


test('MEDIA-SCAN-CAD-SLOW-001 shows a safe check while the original CAD write is pending, then opens its exact model', async () => {
  const f = surface(), entered = deferred(), held = deferred();
  f.control.cad = () => { entered.resolve(); return held.promise; };
  const original = f.openInCadStudio();
  await entered.promise;
  f.expire(12000);
  const [status, checkLink] = f.get('cad-handoff').children[0].children;
  assert.match(status.textContent, /Still waiting/);
  assert.equal(checkLink.attributes.href, '/api/cad-studio/app');
  await f.openInCadStudio();
  assert.equal(f.requests.filter(r => r.method === 'POST').length, 1);
  held.resolve(response(201, { model: { model_id: MODEL_ID } }));
  await original;
  assert.equal(f.get('cad-handoff').children[0].attributes.href, '/api/cad-studio/app?model=' + MODEL_ID);
});

test('MEDIA-SCAN-CAD-UNKNOWN-001 keeps an unconfirmed CAD write from being submitted again', async () => {
  const f = surface();
  f.control.cad = async () => { throw new TypeError('Lost connection'); };
  await f.openInCadStudio();
  const [status, checkLink] = f.get('cad-handoff').children[0].children;
  assert.match(status.textContent, /could not confirm/);
  assert.equal(checkLink.attributes.href, '/api/cad-studio/app');
  await f.openInCadStudio();
  assert.equal(f.requests.filter(r => r.method === 'POST').length, 1);
});

test('a timed-out outline read submits nothing and restores the create action', async () => {
  const f = surface();
  f.control.contour = async () => { throw Object.assign(new Error('timed out'), { name: 'TimeoutError' }); };
  await f.openInCadStudio();
  assert.equal(f.contourSignal().timeout, 65000);
  assert.equal(f.requests.length, 1);
  assert.match(f.get('toast').textContent, /outlines took too long.*No CAD part was submitted/);
  assert.equal(f.get('cad-handoff').children[0].disabled, false);
});
