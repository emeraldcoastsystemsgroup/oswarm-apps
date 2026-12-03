/**
 * CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Carry browser fixture answers through a disposable loopback listener so native attachment transfers keep their real headers and bytes. Dispatch the shipped download routes over each test's own synthetic caller; close every listener with its browser context and await cleanup at suite end.
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import { after } from 'node:test';

const fixtures = new Set();
after(async () => { for (const fixture of fixtures) await fixture.finish(); });

/** Serve a test's existing route answers over owned loopback HTTP; every other browser origin is refused. */
export async function nativeHttpFixture(context, answer) {
  const errors = [];
  let origin, closing;
  const server = http.createServer(async (request, response) => {
    try {
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const body = Buffer.concat(chunks).toString('utf8');
      await answer({
        request: () => ({ url: () => origin + request.url, method: () => request.method,
          headers: () => request.headers, postData: () => body || null, postDataJSON: () => body ? JSON.parse(body) : null }),
        fulfill: ({ status = 200, contentType, headers = {}, body: bytes }) => {
          response.writeHead(status, { ...(contentType ? { 'content-type': contentType } : {}), ...headers });
          response.end(bytes);
        },
        abort: () => { response.writeHead(404); response.end(); },
      });
    } catch (error) {
      errors.push(error);
      if (!response.headersSent) response.writeHead(500);
      response.end('Fixture answer failed');
    }
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  origin = `http://127.0.0.1:${server.address().port}`;
  const close = () => (closing ||= new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }));
  fixtures.add({ finish: async () => { await close(); assert.deepEqual(errors, [], 'all native fixture answers completed'); } });
  context.once('close', close);
  await context.route('**/*', (route) => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  return { origin };
}

/** Answer only the actual compiled attachment routes, using the test's synthetic authenticated owner. */
export async function downloadAnswer(router, { method, url, body }, sub) {
  if (!url.pathname.startsWith('/api/career-hunter/downloads')) return null;
  const found = router.find(method, url.pathname.slice('/api/career-hunter'.length));
  if (!found) return null;
  const out = { status: 200, headers: {} };
  const response = {
    status(code) { out.status = code; return response; },
    setHeader(name, value) { out.headers[name.toLowerCase()] = String(value); return response; },
    json(value) { out.json = value; return response; },
    send(bytes) { out.raw = bytes; return response; },
  };
  await found.handler({ method, oidc: { user: { sub } }, params: found.params, body,
    query: Object.fromEntries(url.searchParams), headers: {} }, response);
  return out;
}
