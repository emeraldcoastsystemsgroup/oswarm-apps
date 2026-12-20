'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const test = require('node:test');

const PKG = path.resolve(__dirname, '..');
const TOOLCHAIN = process.env.STORE_CI_TOOLCHAIN || path.resolve(PKG, '../scripts/toolchain/node_modules');
const { chromium } = require(path.join(TOOLCHAIN, 'playwright'));
const { passesToCsv, passesToIcs } = require(path.join(PKG, 'routes/pass-export.js'));

const SAMPLE_TLE = '1 25544U 98067A   26353.50000000  .00016717  00000-0  10270-3 0  9000\n2 25544  51.6416 247.4627 0006703 130.5360 325.0288 15.72125391563537';
const SAMPLE_PRED = {
  satnum: 25544,
  satName: 'ISS',
  startUtc: '2026-12-19T12:00:00.000Z',
  startUtcMs: Date.parse('2026-12-19T12:00:00Z'),
  passes: [
    {
      riseUtcMs: Date.parse('2026-12-19T14:10:00Z'),
      riseUtc: '2026-12-19T14:10:00.000Z',
      culminationUtcMs: Date.parse('2026-12-19T14:15:30Z'),
      culminationUtc: '2026-12-19T14:15:30.000Z',
      setUtcMs: Date.parse('2026-12-19T14:21:00Z'),
      setUtc: '2026-12-19T14:21:00.000Z',
      durationS: 660,
      maxElevationDeg: 58.4,
      riseAzimuthDeg: 215.2,
      setAzimuthDeg: 42.8,
    },
  ],
};

function readBody(req) {
  return new Promise((resolve) => {
    let buf = '';
    req.on('data', (c) => { buf += c; });
    req.on('end', () => resolve(buf));
  });
}

function createFixtureServer(html) {
  let allowDownloads = true;
  let lastPassBody = null;
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const p = url.pathname;
    const m = req.method || 'GET';
    if (p === '/cockpit') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><body style="margin:0"><iframe title="Sat Ops" src="/api/sat/app" style="width:100vw;height:100vh;border:0;display:block" sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-downloads"></iframe></body>');
      return;
    }
    if (p === '/api/sat/app') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(html); return; }
    if (p === '/api/sat/fleet') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"fleet":[]}'); return; }
    if (p === '/api/sat/catalog') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ catalog: [{ satId: 'ISS', satnum: 25544, name: 'ISS', tleRaw: SAMPLE_TLE }] })); return; }
    if (p === '/api/sat/track') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ points: [{ utcMs: Date.now() - 1000, eciKm: { x: 6800, y: 0, z: 0 }, latDeg: 0, lonDeg: 0, altKm: 420 }, { utcMs: Date.now() + 60000, eciKm: { x: 6790, y: 120, z: 50 }, latDeg: 1, lonDeg: 2, altKm: 420 }] }));
      return;
    }
    if (p === '/api/sat/passes' && m === 'POST') {
      lastPassBody = JSON.parse((await readBody(req)) || '{}');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(SAMPLE_PRED));
      return;
    }
    if ((p === '/api/sat/passes/export.csv' || p === '/api/sat/passes/export.ics') && (m === 'GET' || m === 'HEAD')) {
      if (!allowDownloads) { res.writeHead(403, { 'Content-Type': 'application/json' }); res.end(m === 'HEAD' ? '' : '{"error":"forbidden"}'); return; }
      const kind = p.endsWith('.ics') ? 'ics' : 'csv';
      const q = Object.fromEntries(url.searchParams);
      const station = { latDeg: Number(q.latDeg), lonDeg: Number(q.lonDeg), altKm: Number(q.altKm) };
      const body = kind === 'csv'
        ? passesToCsv(SAMPLE_PRED, { satId: q.satId, station, elevationMaskDeg: Number(q.elevationMaskDeg) })
        : passesToIcs(SAMPLE_PRED, { satId: q.satId, station });
      res.writeHead(200, {
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Type': kind === 'csv' ? 'text/csv; charset=utf-8' : 'text/calendar; charset=utf-8',
        'Content-Disposition': `attachment; filename="sat-passes-${q.satId || 'ISS'}.${kind}"`,
        'X-Sat-Ops-Passes': String(SAMPLE_PRED.passes.length),
      });
      res.end(m === 'HEAD' ? '' : body);
      return;
    }
    if (p === '/cockpit/js/app-workflows.js' || p === '/shared/ui/js/jarvis-chat-frame.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript' });
      res.end('export async function mountConnectedActions(){} export function mountJarvisChat(){return{setHelp(){},setPrompts(){}};}');
      return;
    }
    if (p.endsWith('.js')) { res.writeHead(200, { 'Content-Type': 'application/javascript' }); res.end(''); return; }
    if (p.endsWith('.css')) { res.writeHead(200, { 'Content-Type': 'text/css' }); res.end(''); return; }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{}');
  });
  return { server, setAllowed(v) { allowDownloads = v; }, getLastPassBody() { return lastPassBody; } };
}

async function runViewport(viewport, mobile) {
  const html = fs.readFileSync(path.join(PKG, 'tools/sat-ops.html'), 'utf8');
  const fixture = createFixtureServer(html);
  await new Promise((resolve) => fixture.server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${fixture.server.address().port}`;
  const browser = await chromium.launch({ headless: true });
  const errors = [];
  try {
    const ctx = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile, acceptDownloads: true });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${origin}/cockpit`, { waitUntil: 'load' });
    const frame = page.frameLocator('iframe');
    await frame.locator('#passSat option').first().waitFor({ state: 'attached', timeout: 10000 });
    assert.equal(await frame.locator('#passExportActions').isVisible(), false, '#passExportActions starts hidden');

    await frame.locator('#gsMask').fill('15');
    await frame.locator('#gsHorizon').fill('48');
    await frame.locator('#passRun').click();
    await frame.locator('#passExportActions:not([hidden])').waitFor({ timeout: 5000 });
    assert.equal(fixture.getLastPassBody().horizonHours, 48);
    assert.equal(fixture.getLastPassBody().elevationMaskDeg, 15);

    fixture.setAllowed(false);
    await frame.locator('#passExportCsv').click();
    await frame.locator('#passExportStatus', { hasText: /Export failed: HTTP 403/ }).waitFor({ timeout: 5000 });

    fixture.setAllowed(true);
    const [csvDl] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), frame.locator('#passExportCsv').click()]);
    assert.equal(csvDl.suggestedFilename(), 'sat-passes-ISS.csv');
    const csvText = fs.readFileSync(await csvDl.path(), 'utf8');
    assert.match(csvText, /pass_no,sat_id,satnum/);
    assert.match(csvText, /15\.0/);
    await frame.locator('#passExportStatus', { hasText: 'Download requested for CSV contact schedule (1 pass).' }).waitFor({ timeout: 5000 });

    const [icsDl] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), frame.locator('#passExportIcs').click()]);
    assert.equal(icsDl.suggestedFilename(), 'sat-passes-ISS.ics');
    const icsText = fs.readFileSync(await icsDl.path(), 'utf8');
    assert.match(icsText, /BEGIN:VCALENDAR/);
    assert.match(icsText, /DTSTART:20261219T141000Z/);
    await frame.locator('#passExportStatus', { hasText: 'Download requested for ICS contact schedule (1 pass).' }).waitFor({ timeout: 5000 });

    if (mobile) {
      for (const sel of ['#passRun', '#passExportCsv', '#passExportIcs', '#gsMask', '#gsHorizon']) {
        const box = await frame.locator(sel).boundingBox();
        assert.ok(box && Math.round(box.height) >= 44, `phone ${sel} height >= 44px (${box && box.height})`);
      }
    }
    const overflow = await frame.locator('body').evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 1, `zero horizontal overflow (delta=${overflow})`);
    assert.deepEqual(errors, [], `zero pageerrors: ${errors.join('; ')}`);
  } finally {
    await browser.close();
    await new Promise((resolve) => { fixture.server.closeAllConnections(); fixture.server.close(resolve); });
  }
}

test('desktop 1440x900: Sat Ops downloads CSV + .ics contact schedules natively inside sandboxed cockpit iframe', () => runViewport({ width: 1440, height: 900 }, false));
test('phone 412x915: Sat Ops pass schedule controls and native cockpit downloads meet >= 44px with zero overflow', () => runViewport({ width: 412, height: 915 }, true));
