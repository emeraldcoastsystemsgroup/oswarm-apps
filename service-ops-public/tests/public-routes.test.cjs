'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const Module = require('node:module');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const STORE = path.resolve(ROOT, '..');
const TOOLCHAIN = path.resolve(process.env.STORE_CI_TOOLCHAIN || path.join(STORE, 'scripts', 'toolchain'));
const expressHome = path.join(TOOLCHAIN, 'node_modules', 'express');

function loadRoutesWithStubExpress() {
  const orig = Module._load;
  Module._load = function stubExpress(request, parent, isMain) {
    if (request === 'express') {
      return {
        Router() {
          const stack = [];
          return { stack, get(p, fn) { stack.push({ method: 'GET', path: p, handler: fn }); } };
        },
      };
    }
    return orig.apply(this, arguments);
  };
  try {
    delete require.cache[require.resolve('../routes/public-routes')];
    return require('../routes/public-routes');
  } finally {
    Module._load = orig;
  }
}

function loadRoutesWithRealExpress() {
  const resolve = Module._resolveFilename;
  Module._resolveFilename = function resolveExpress(req, ...rest) {
    return resolve.call(this, req === 'express' ? expressHome : req, ...rest);
  };
  try {
    const file = path.join(ROOT, 'routes', 'public-routes.js');
    delete require.cache[file];
    return require(file);
  } finally {
    Module._resolveFilename = resolve;
  }
}

function httpRequest(port, method, urlPath) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: urlPath }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    req.end();
  });
}

function buildStubPool(token) {
  return {
    query: async (sql, params) => {
      if (params[0] !== token) return { rows: [] };
      if (sql.includes('svc_quotes')) {
        return { rows: [{ quote_number: 'Q-100', title: '<script>alert(1)</script>', business_name: 'Harborview Handyman', status: 'sent', options_json: JSON.stringify([{ label: 'Good', total_cents: 19000, deposit_cents: 4750, tax_cents: 0, items: [{ description: 'Slider rollers', line_total_cents: 19000 }] }]) }] };
      }
      if (sql.includes('svc_invoices')) {
        return { rows: [{ invoice_number: 'INV-202', business_name: 'Harborview Handyman', total_cents: 24500, balance_cents: 12000, tax_cents: 1500, status: 'open', due_date: '2026-12-30', lines_json: JSON.stringify([{ description: 'Door tune-up', total_cents: 23000 }]) }] };
      }
      return { rows: [{ business_name: 'Harborview Handyman', property_label: '402 Gulf Blvd', visit_date: '2026-12-19', status: 'completed', work_notes: 'All clean', checklist_state_json: JSON.stringify([{ item: 'Kitchen counters', done: true }]), photo_notes_json: JSON.stringify(['Front porch tidy']) }] };
    },
  };
}

test('service-ops-public: rejects malformed tokens and escapes HTML in quote titles', async () => {
  const { createPublicServiceRoutes } = loadRoutesWithStubExpress();
  const token = 'a'.repeat(64);
  const router = createPublicServiceRoutes({ pool: buildStubPool(token) });
  const handler = router.stack.find((r) => r.path === '/:token/quote').handler;

  const badRes = { statusCode: 200, body: '', status(c) { this.statusCode = c; return this; }, send(b) { this.body = b; return this; } };
  await handler({ params: { token: 'short-bad' }, query: {} }, badRes);
  assert.equal(badRes.statusCode, 404);

  const okRes = { statusCode: 200, body: '', type() { return this; }, status(c) { this.statusCode = c; return this; }, send(b) { this.body = b; return this; } };
  await handler({ params: { token }, query: {} }, okRes);
  assert.equal(okRes.statusCode, 200);
  assert.ok(!okRes.body.includes('<script>'), 'script tag must be escaped');
  assert.ok(okRes.body.includes('&lt;script&gt;'));
});

test('parsePublicFormatQuery and createPublicServiceRoutes fail closed on invalid inputs', () => {
  const mod = loadRoutesWithRealExpress();
  assert.deepEqual(mod.parsePublicFormatQuery(undefined), { format: 'html', download: false });
  assert.deepEqual(mod.parsePublicFormatQuery({ format: 'JSON', download: '1' }), { format: 'json', download: true });
  assert.equal(mod.parsePublicFormatQuery({ format: 'xml' }).error, 'invalid_format');
  assert.equal(mod.parsePublicFormatQuery({ format: ['json'] }).error, 'invalid_format');
  assert.equal(mod.parsePublicFormatQuery({ download: '2' }).error, 'invalid_download');
  assert.equal(mod.parsePublicFormatQuery({ download: ['1'] }).error, 'invalid_download');
  assert.throws(() => mod.createPublicServiceRoutes(null), /database pool/);
  assert.throws(() => mod.createPublicServiceRoutes({}), /database pool/);
});

function assertCommonSecurityHeaders(headers, expectCsp) {
  assert.equal(headers['cache-control'], 'private, no-store');
  assert.equal(headers['x-content-type-options'], 'nosniff');
  assert.equal(headers['referrer-policy'], 'no-referrer');
  assert.equal(headers['x-robots-tag'], 'noindex, nofollow');
  if (expectCsp) assert.match(headers['content-security-policy'] || '', /default-src 'none'/);
  else assert.equal(headers['content-security-policy'], undefined);
}

test('GET and HEAD on quote, invoice, and visit-report emit strict headers and native JSON attachments', async () => {
  const express = require(expressHome);
  const { createPublicServiceRoutes } = loadRoutesWithRealExpress();
  const token = 'b'.repeat(64);
  const app = express();
  app.use('/api/service-ops-public', createPublicServiceRoutes({ pool: buildStubPool(token) }));
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    const cases = [
      ['quote', 'service-ops-quote.json'],
      ['invoice', 'service-ops-invoice.json'],
      ['visit-report', 'service-ops-visit-report.json'],
    ];
    for (const [kind, filename] of cases) {
      for (const method of ['GET', 'HEAD']) {
        const htmlRes = await httpRequest(port, method, `/api/service-ops-public/${token}/${kind}`);
        assert.equal(htmlRes.status, 200);
        assertCommonSecurityHeaders(htmlRes.headers, true);
        if (method === 'GET') assert.ok(htmlRes.body.includes('href="?format=json&amp;download=1"'));

        const dlRes = await httpRequest(port, method, `/api/service-ops-public/${token}/${kind}?format=json&download=1`);
        assert.equal(dlRes.status, 200);
        assertCommonSecurityHeaders(dlRes.headers, false);
        assert.equal(dlRes.headers['content-disposition'], `attachment; filename="${filename}"`);
        if (method === 'GET') assert.equal(JSON.parse(dlRes.body).business_name, 'Harborview Handyman');
      }
    }
    const badFormat = await httpRequest(port, 'GET', `/api/service-ops-public/${token}/quote?format=xml`);
    assert.equal(badFormat.status, 400);
    assertCommonSecurityHeaders(badFormat.headers, false);

    const missing = await httpRequest(port, 'GET', `/api/service-ops-public/${'c'.repeat(64)}/invoice`);
    assert.equal(missing.status, 404);
    assertCommonSecurityHeaders(missing.headers, false);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('corrupt stored JSON fields degrade cleanly to empty lists without 500 errors', async () => {
  const express = require(expressHome);
  const { createPublicServiceRoutes } = loadRoutesWithRealExpress();
  const token = 'd'.repeat(64);
  const pool = {
    query: async () => ({
      rows: [{ quote_number: 'Q-9', title: 'Roof patch', business_name: 'Coastal Care', status: 'draft', options_json: '{bad-json' }],
    }),
  };
  const app = express();
  app.use('/api/service-ops-public', createPublicServiceRoutes({ pool }));
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const res = await httpRequest(server.address().port, 'GET', `/api/service-ops-public/${token}/quote?format=json`);
    assert.equal(res.status, 200);
    assert.deepEqual(JSON.parse(res.body).options, []);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
