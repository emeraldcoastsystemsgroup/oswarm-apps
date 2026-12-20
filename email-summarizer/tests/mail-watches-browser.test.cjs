'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const PKG = path.resolve(__dirname, '..');
const rawTc = process.env.STORE_CI_TOOLCHAIN || path.resolve(PKG, '../scripts/toolchain/node_modules');
const TOOLCHAIN = fs.existsSync(path.join(rawTc, 'node_modules', 'express')) ? path.join(rawTc, 'node_modules') : rawTc;
const express = require(path.join(TOOLCHAIN, 'express'));
const { chromium } = require(path.join(TOOLCHAIN, 'playwright'));

function loadCreateMailWatchRoutes() {
  const origLoad = Module._load;
  Module._load = function patched(req, ...rest) {
    if (req === 'express') return express;
    return origLoad.call(this, req, ...rest);
  };
  try {
    const modPath = path.join(PKG, 'routes/mail-watches.js');
    delete require.cache[require.resolve(modPath)];
    return require(modPath).createMailWatchRoutes;
  } finally { Module._load = origLoad; }
}

function makeWatchPool(storedMessages = []) {
  const db = { watches: [], hits: [], messages: storedMessages.slice() };
  const query = async (sql, p = []) => {
    const s = sql.replace(/\s+/g, ' ').trim();
    if (s.startsWith('SELECT') && s.includes('FROM oshal_email_watches WHERE user_sub = $1')) {
      return { rows: db.watches.filter((w) => w.user_sub === p[0]) };
    }
    if (s.startsWith('SELECT') && s.includes('FROM oshal_email_watches WHERE watch_key = $1 AND user_sub = $2')) {
      return { rows: db.watches.filter((w) => w.watch_key === p[0] && w.user_sub === p[1]) };
    }
    if (s.startsWith('INSERT INTO oshal_email_watches')) {
      const enabled = s.includes('TRUE, 0') ? true : Boolean(p[7]);
      const ts = s.includes('TRUE, 0') ? p[7] : p[8];
      db.watches.push({
        watch_key: p[0], user_sub: p[1], watch_id: p[2], label: p[3], account_hint: p[4],
        provider: p[5], query: p[6], enabled, last_checked_at: null, last_hit_at: null,
        last_hit_summary: '', hit_count: 0, created_at: ts, updated_at: ts,
      });
      return { rows: [] };
    }
    if (s.startsWith('UPDATE oshal_email_watches SET label =')) {
      const w = db.watches.find((x) => x.watch_key === p[0] && x.user_sub === p[1]);
      if (w) Object.assign(w, { label: p[2], account_hint: p[3], provider: p[4], query: p[5], enabled: p[6], updated_at: p[7] });
      return { rows: [] };
    }
    if (s.startsWith('UPDATE oshal_email_watches SET last_checked_at =')) {
      const w = db.watches.find((x) => x.watch_key === p[0] && x.user_sub === p[1]);
      if (w) Object.assign(w, { last_checked_at: p[2], last_hit_at: p[3], last_hit_summary: p[4], hit_count: p[5], updated_at: p[2] });
      return { rows: [] };
    }
    if (s.startsWith('DELETE FROM oshal_email_watch_hits')) {
      db.hits = db.hits.filter((h) => !(h.user_sub === p[0] && h.watch_id === p[1]));
      return { rows: [] };
    }
    if (s.startsWith('DELETE FROM oshal_email_watches')) {
      db.watches = db.watches.filter((w) => !(w.watch_key === p[0] && w.user_sub === p[1]));
      return { rows: [] };
    }
    if (s.startsWith('SELECT') && s.includes('FROM oshal_email_watch_hits WHERE user_sub = $1')) {
      return { rows: db.hits.filter((h) => h.user_sub === p[0]) };
    }
    if (s.startsWith('SELECT hit_key FROM oshal_email_watch_hits')) {
      return { rows: db.hits.filter((h) => h.hit_key === p[0] && h.user_sub === p[1]) };
    }
    if (s.startsWith('INSERT INTO oshal_email_watch_hits')) {
      db.hits.push({
        hit_key: p[0], user_sub: p[1], watch_id: p[2], message_id: p[3], category: p[4],
        sender: p[5], subject: p[6], snippet: p[7], received_at: p[8], detected_at: p[9],
      });
      return { rows: [] };
    }
    if (s.startsWith('SELECT message_id, sender, subject, snippet, received_at FROM oshal_email_messages')) {
      return { rows: db.messages.filter((m) => m.user_sub === p[0] && String(m.received_at) >= String(p[1])) };
    }
    throw new Error('Unhandled SQL in watch fixture: ' + s);
  };
  return { db, query };
}

test('GET /api/email-watches/ui.js serves asset and GET /hits.csv enforces auth, read-only SELECT, watchId filter, and formula neutralization', async (t) => {
  const nowIso = new Date().toISOString();
  const pool = makeWatchPool();
  pool.db.hits.push(
    { hit_key: 'u1|totalconnect|m1', user_sub: 'u1', watch_id: 'totalconnect', message_id: 'm1', category: 'alarm', sender: 'alerts@alarmnet.com', subject: '=SUM(A1:A2) Intrusion', snippet: 'Zone 1', received_at: nowIso, detected_at: nowIso },
    { hit_key: 'u1|billing|m2', user_sub: 'u1', watch_id: 'billing', message_id: 'm2', category: 'activity', sender: 'billing@vendor.example', subject: 'Invoice #99', snippet: '@cmd', received_at: nowIso, detected_at: nowIso },
  );
  let writeCalled = false;
  const readOnlyPool = {
    query: (sql, params) => {
      if (!/^\s*SELECT\b/i.test(sql)) writeCalled = true;
      return pool.query(sql, params);
    },
  };
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const sub = req.headers['x-test-user'];
    if (sub) req.oidc = { isAuthenticated: () => true, user: { sub } };
    next();
  });
  app.use('/api/email-watches', loadCreateMailWatchRoutes()({ pool: readOnlyPool, appPackageDir: PKG }));
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  t.after(() => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }));
  const base = 'http://127.0.0.1:' + server.address().port;

  const uiRes = await fetch(`${base}/api/email-watches/ui.js`);
  assert.equal(uiRes.status, 200);
  assert.match(uiRes.headers.get('content-type') || '', /javascript/);
  assert.match(await uiRes.text(), /watchesSheet/);

  const unauth = await fetch(`${base}/api/email-watches/hits.csv`);
  assert.equal(unauth.status, 401);

  const csvRes = await fetch(`${base}/api/email-watches/hits.csv`, { headers: { 'x-test-user': 'u1' } });
  assert.equal(csvRes.status, 200);
  assert.equal(writeCalled, false, 'GET /hits.csv must execute zero SQL writes');
  assert.match(csvRes.headers.get('content-disposition') || '', /attachment; filename="mailbox-watch-alerts\.csv"/);
  const csv = await csvRes.text();
  assert.match(csv, /'=SUM\(A1:A2\) Intrusion/, 'leading = neutralized');
  assert.match(csv, /'@cmd/, 'leading @ neutralized');

  const filtered = await fetch(`${base}/api/email-watches/hits.csv?watchId=totalconnect`, { headers: { 'x-test-user': 'u1' } });
  const filteredCsv = await filtered.text();
  assert.match(filteredCsv, /totalconnect/);
  assert.doesNotMatch(filteredCsv, /billing@vendor\.example/);
});

test('desktop 1440x900 & phone 412x915: Inbox Watches sheet stays hidden when disconnected, performs zero startup fetches, manages TotalConnect & custom watches, runs check, exports CSV, and keeps >=44px phone controls', async (t) => {
  const nowIso = new Date().toISOString();
  const stored = [
    { user_sub: 'w-1440', message_id: 'tc-1', sender: 'TotalConnect <alerts@alarmnet.com>', subject: 'Zone 1 Fire Alarm <img src=x onerror=window.__xss=1>', snippet: 'Hallway smoke sensor tripped', received_at: nowIso },
    { user_sub: 'w-412', message_id: 'tc-2', sender: 'TotalConnect <alerts@alarmnet.com>', subject: 'Zone 2 Fire Alarm <img src=x onerror=window.__xss=1>', snippet: 'Basement smoke sensor tripped', received_at: nowIso },
  ];
  const pool = makeWatchPool(stored);
  const watchRequests = [];
  let connected = false;

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const sub = req.headers['x-test-user'] || 'w-1440';
    req.oidc = { isAuthenticated: () => true, user: { sub } };
    if (req.path.startsWith('/api/email-watches') && req.path !== '/api/email-watches/ui.js') {
      watchRequests.push(`${req.method} ${req.path}`);
    }
    next();
  });
  app.get('/shared/ui/css/surface-themes.css', (_q, r) => r.type('css').send(''));
  app.get('/shared/ui/js/surface-theme.js', (_q, r) => r.type('js').send(''));
  app.get('/shared/ui/css/surface-glass.css', (_q, r) => r.type('css').send(''));
  app.get('/api/artifacts/send-to.js', (_q, r) => r.type('js').send(''));
  app.get('/api/email/inbox', (_q, r) => r.type('html').send(fs.readFileSync(path.join(PKG, 'tools/email-inbox.html'), 'utf8')));
  app.get('/api/email/email-store.js', (_q, r) => r.type('js').send(fs.readFileSync(path.join(PKG, 'tools/email-store.js'), 'utf8')));
  app.get('/api/email/messages', (_q, r) => {
    if (!connected) return r.json({ connected: false, provider: null, error: 'no_mail_connection', message: 'Connect Gmail' });
    return r.json({ provider: 'google', source: 'live', next: null, messages: [{ id: 'm-inbox', from: 'Ops <ops@example.test>', subject: 'Daily check', snippet: 'All clear', date: nowIso, unread: false }] });
  });
  app.get('/api/email/sync/status', (_q, r) => r.json({ store: null, fresh: false }));
  app.get('/api/v1/agent/schedules', (_q, r) => r.json({ schedules: [] }));
  app.use('/api/email-watches', loadCreateMailWatchRoutes()({ pool, appPackageDir: PKG }));

  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  t.after(() => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());

  // 1. Disconnected: #watchesBtn hidden & zero /api/email-watches fetches
  {
    const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, extraHTTPHeaders: { 'x-test-user': 'w-disc' } });
    const p = await ctx.newPage();
    await p.goto(`${base}/api/email/inbox`, { waitUntil: 'networkidle' });
    assert.equal(await p.locator('#watchesBtn').isVisible(), false, 'disconnected: #watchesBtn withheld');
    assert.equal(watchRequests.length, 0, 'disconnected: zero /api/email-watches requests');
    await ctx.close();
  }

  // 2. Connected desktop & phone full workflow
  connected = true;
  for (const [width, height, mobile] of [[1440, 900, false], [412, 915, true]]) {
    watchRequests.length = 0;
    const user = `w-${width}`;
    const ctx = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, extraHTTPHeaders: { 'x-test-user': user } });
    const p = await ctx.newPage();
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(`${base}/api/email/inbox`, { waitUntil: 'networkidle' });
    await p.locator('#watchesBtn').waitFor({ state: 'visible', timeout: 10000 });
    assert.equal(watchRequests.length, 0, 'connected startup performs zero /api/email-watches requests until clicked');

    await p.click('#watchesBtn');
    await p.locator('#watchesSheet').waitFor({ state: 'visible', timeout: 10000 });
    await p.locator('#watchesPreset_totalconnect').click();
    await p.waitForFunction(() => (document.getElementById('watchesList')?.textContent || '').includes('TotalConnect Security Monitor'), undefined, { timeout: 10000 });

    await p.fill('#watchLabel', 'Vendor Invoices');
    await p.fill('#watchQuery', 'from:billing.example OR subject:invoice');
    await p.click('#watchSaveBtn');
    await p.waitForFunction(() => (document.getElementById('watchesList')?.textContent || '').includes('Vendor Invoices'), undefined, { timeout: 10000 });

    await p.click('#watchesCheckNow');
    await p.waitForFunction(() => (document.getElementById('watchesHits')?.textContent || '').includes('Fire Alarm'), undefined, { timeout: 10000 });
    assert.equal(await p.evaluate(() => Boolean(window.__xss)), false, 'XSS probe rendered safely via textContent');
    assert.match(await p.locator('#watchesHits').textContent(), /alarm/i);

    const csvHref = await p.locator('#watchesExportCsv').getAttribute('href');
    assert.equal(csvHref, '/api/email-watches/hits.csv');
    const csvRes = await fetch(`${base}${csvHref}`, { headers: { 'x-test-user': user } });
    assert.equal(csvRes.status, 200);
    assert.match(await csvRes.text(), /alarmnet\.com/);

    // Pause & resume TotalConnect
    await p.locator('[data-watch-toggle="totalconnect"]').click();
    await p.waitForFunction(() => (document.getElementById('watchesStatus')?.textContent || '').includes('Paused TotalConnect'), undefined, { timeout: 10000 });
    await p.locator('[data-watch-toggle="totalconnect"]').click();
    await p.waitForFunction(() => (document.getElementById('watchesStatus')?.textContent || '').includes('Resumed TotalConnect'), undefined, { timeout: 10000 });

    // Two-step delete custom watch
    const delBtn = p.locator('[data-watch-delete="vendor-invoices"]');
    await delBtn.click();
    assert.equal((await delBtn.textContent()).trim(), 'Confirm delete');
    await delBtn.click();
    await p.waitForFunction(() => !(document.getElementById('watchesList')?.textContent || '').includes('Vendor Invoices'), undefined, { timeout: 10000 });

    if (mobile) {
      for (const sel of ['#watchesClose', '#watchesCheckNow', '#watchesExportCsv', '#watchLabel', '#watchQuery', '#watchSaveBtn', '[data-watch-toggle="totalconnect"]']) {
        const box = await p.locator(sel).first().boundingBox();
        assert.ok(box && box.height >= 44, `${sel} phone height >= 44px (got ${box?.height})`);
      }
      const overflow = await p.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
      assert.equal(overflow, false, 'zero horizontal overflow at 412x915');
    }

    await p.click('#watchesClose');
    assert.equal(await p.locator('#watchesSheet').isVisible(), false, 'Done closes watches dialog');
    assert.deepEqual(errors, [], `zero page errors at ${width}x${height}`);
    await ctx.close();
  }
});
