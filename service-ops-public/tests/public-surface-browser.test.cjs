'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const Module = require('node:module');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const STORE = path.resolve(ROOT, '..');
const TOOLCHAIN = path.resolve(process.env.STORE_CI_TOOLCHAIN || path.join(STORE, 'scripts', 'toolchain'));
const expressHome = path.join(TOOLCHAIN, 'node_modules', 'express');
const express = require(expressHome);
const { chromium } = require(path.join(TOOLCHAIN, 'node_modules', 'playwright'));

const TOKEN = 'f'.repeat(64);

function loadCompiledPublicRoutes() {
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

function buildStubPool() {
  return {
    query: async (sql, params) => {
      if (params[0] !== TOKEN) return { rows: [] };
      if (sql.includes('svc_quotes')) {
        return { rows: [{ quote_number: 'Q-310', title: '<img src=x onerror="window.__xss=1">Window seal', business_name: 'Gulfside Service', status: 'sent', options_json: JSON.stringify([{ label: 'Standard', total_cents: 18500, deposit_cents: 4500, tax_cents: 1200, items: [{ description: 'Perimeter silicone seal', line_total_cents: 18500 }] }]) }] };
      }
      if (sql.includes('svc_invoices')) {
        return { rows: [{ invoice_number: 'INV-412', business_name: 'Gulfside Service', total_cents: 29900, balance_cents: 9900, tax_cents: 2100, status: 'open', due_date: '2026-12-31', lines_json: JSON.stringify([{ description: '<script>window.__xss=2</script>Deck wash', total_cents: 27800 }]) }] };
      }
      return { rows: [{ business_name: 'Gulfside Service', property_label: '108 Beachside Way', visit_date: '2026-12-19', status: 'completed', work_notes: '<script>window.__xss=3</script>Completed spotless turnover', checklist_state_json: JSON.stringify([{ item: 'Bathrooms sanitized', done: true }, { item: 'Linens staged', done: false }]), photo_notes_json: JSON.stringify(['Entryway photo logged']) }] };
    },
  };
}

let server;
let browser;
let baseUrl;

before(async () => {
  const { createPublicServiceRoutes } = loadCompiledPublicRoutes();
  const app = express();
  app.use('/api/service-ops-public', createPublicServiceRoutes({ pool: buildStubPool() }));
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ headless: true });
});

after(async () => {
  if (browser) await browser.close();
  if (server) await new Promise((resolve) => server.close(resolve));
});

async function auditPublicPage(kind, width, height) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });

  try {
    const res = await page.goto(`${baseUrl}/api/service-ops-public/${TOKEN}/${kind}`, { waitUntil: 'load' });
    assert.equal(res.status(), 200);
    const m = await page.evaluate(() => {
      const btn = document.getElementById('download-json');
      const rect = btn ? btn.getBoundingClientRect() : { height: 0, width: 0 };
      return {
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        scripts: document.querySelectorAll('script').length,
        xss: Boolean(window.__xss),
        downloadHref: btn ? btn.getAttribute('href') : null,
        downloadH: Math.round(rect.height),
        text: document.body.textContent || '',
      };
    });
    assert.equal(m.scripts, 0, `${kind} HTML must contain zero script elements`);
    assert.equal(m.xss, false, `${kind} must escape untrusted markup`);
    assert.equal(m.downloadHref, '?format=json&download=1');
    assert.ok(m.downloadH >= 44, `${kind} #download-json height ${m.downloadH}px < 44px`);
    assert.ok(m.overflow <= 0, `${kind} overflow ${m.overflow}px at ${width}x${height}`);
    assert.ok(m.text.includes('Gulfside Service'));
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
}

test('service-ops-public quote, invoice, and visit-report render cleanly at 1440x900 desktop', async () => {
  for (const kind of ['quote', 'invoice', 'visit-report']) {
    await auditPublicPage(kind, 1440, 900);
  }
});

test('service-ops-public quote, invoice, and visit-report pass phone tap & overflow checks at 412x915', async () => {
  for (const kind of ['quote', 'invoice', 'visit-report']) {
    await auditPublicPage(kind, 412, 915);
  }
});
