'use strict';
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { test } = require('node:test');
const { createHelloRoutes } = require('../routes/hello.js');

async function fixture(context, run) {
  const handler = createHelloRoutes(context);
  const server = createServer((req, res) => handler(req, res, () => {
    res.statusCode = 404; res.end('unhandled');
  }));
  await new Promise((done, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', done); });
  try { await run(`http://127.0.0.1:${server.address().port}`); }
  finally { server.closeAllConnections(); await new Promise(done => server.close(done)); }
}

test('ping returns the installed package identity and real context availability', async () => {
  for (const [context, expected] of [[undefined, false], [{ fixture: true }, true]]) {
    await fixture(context, async base => {
      const response = await fetch(base + '/ping?fixture=1');
      assert.equal(response.status, 200);
      assert.match(response.headers.get('content-type'), /application\/json/);
      const payload = await response.json();
      assert.equal(payload.ok, true);
      assert.equal(payload.app, 'hello-oshal');
      assert.equal(payload.contextAvailable, expected);
      assert.equal(payload.message, 'Hello from an installed Open Swarm app package!');
      assert.equal(payload.greeting, 'Hello from Blue');
      assert.ok(Number.isFinite(Date.parse(payload.at)), 'response contains an actual timestamp');
    });
  }
});

test('the app surface serves its real readiness flow and unrelated routes fall through', async () => {
  await fixture(undefined, async base => {
    const response = await fetch(base + '/app?fixture=1');
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /text\/html/);
    const html = await response.text();
    assert.match(html, /<title>Hello Open Swarm<\/title>/);
    assert.match(html, /fetch\('\/api\/hello-oshal\/ping'\)/);
    assert.match(html, /role="status"/);
    const missing = await fetch(base + '/unrelated');
    assert.equal(missing.status, 404);
    assert.equal(await missing.text(), 'unhandled');
  });
});

test('ping, app, and status.json enforce security headers, HEAD, ?download=1 attachment, and fail-closed 400/405', async () => {
  await fixture({ fixture: true }, async base => {
    const headPing = await fetch(base + '/ping', { method: 'HEAD' });
    assert.equal(headPing.status, 200);
    assert.equal(headPing.headers.get('cache-control'), 'private, no-store');
    assert.equal(headPing.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(await headPing.text(), '');

    const inlineStatus = await fetch(base + '/status.json');
    assert.equal(inlineStatus.status, 200);
    assert.equal(inlineStatus.headers.get('cache-control'), 'private, no-store');
    assert.equal(inlineStatus.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(inlineStatus.headers.get('content-disposition'), null);
    const snap = await inlineStatus.json();
    assert.equal(snap.schemaVersion, 1);
    assert.equal(snap.app, 'hello-oshal');
    assert.equal(snap.ok, true);
    assert.equal(snap.contextAvailable, true);
    assert.deepEqual(snap.routes, ['/app', '/ping', '/status.json']);

    const dlHead = await fetch(base + '/status.json?download=1', { method: 'HEAD' });
    assert.equal(dlHead.status, 200);
    assert.equal(dlHead.headers.get('content-disposition'), 'attachment; filename="hello-oshal-status.json"');
    assert.equal(dlHead.headers.get('cache-control'), 'private, no-store');
    assert.equal(dlHead.headers.get('x-content-type-options'), 'nosniff');

    const dlGet = await fetch(base + '/status.json?download=1');
    assert.equal(dlGet.status, 200);
    assert.equal(dlGet.headers.get('content-disposition'), 'attachment; filename="hello-oshal-status.json"');
    const dlBody = await dlGet.json();
    assert.equal(dlBody.app, 'hello-oshal');

    const badFlag = await fetch(base + '/status.json?download=yes');
    assert.equal(badFlag.status, 400);
    assert.equal((await badFlag.json()).error, 'invalid_download_flag');

    const dupFlag = await fetch(base + '/status.json?download=1&download=0');
    assert.equal(dupFlag.status, 400);

    const postPing = await fetch(base + '/ping', { method: 'POST' });
    assert.equal(postPing.status, 405);
    assert.equal(postPing.headers.get('allow'), 'GET, HEAD');

    const postStatus = await fetch(base + '/status.json', { method: 'POST' });
    assert.equal(postStatus.status, 405);
  });
});
