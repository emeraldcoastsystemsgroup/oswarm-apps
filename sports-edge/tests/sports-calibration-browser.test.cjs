'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');

const PKG = path.resolve(__dirname, '..');
const TOOLS = path.join(PKG, 'tools');
const TOOLCHAIN = process.env.STORE_CI_TOOLCHAIN || path.join(PKG, '..', 'scripts', 'toolchain', 'node_modules');
const express = require(path.join(TOOLCHAIN, 'express'));
const { chromium } = require(path.join(TOOLCHAIN, 'playwright'));
const { MIN_GRADED, scorecardFromRows } = require('../routes/sports-ledger.js');
const { calibrationDiagnostics, ledgerRowsToCsv, parseLedgerFilters, scorecardToCsv } = require('../routes/sports-ledger-export.js');

const SEED_GRADED = [
  ...Array.from({ length: MIN_GRADED }, () => ({ strategy: 'ensemble', league: 'nfl', market: 'moneyline', modelProb: 0.68, marketProb: 0.62, won: true, brier: 0.1024, marketBrier: 0.1444, clv: 0.018, pnlUnits: 0.55 })),
  ...Array.from({ length: 10 }, () => ({ strategy: 'ensemble', league: 'nfl', market: 'spread', modelProb: 0.54, marketProb: 0.50, won: false, brier: 0.2916, marketBrier: 0.25, clv: -0.005, pnlUnits: -1.0 })),
];

const SEED_LEDGER = [
  { created_at: '2026-12-10T12:00:00Z', game_date: '2026-12-14', league: 'nfl', away_team: 'SF', home_team: 'SEA', strategy: 'ensemble', market: 'moneyline', side: 'home', selection: '=SEA ML', model_prob: 0.68, market_prob: 0.62, edge: 0.06, price_at_pick: -160, stake_fraction: 0, settled: true, won: true, brier: 0.1024, market_brier: 0.1444, clv: 0.018, pnl_units: 0.55 },
  { created_at: '2026-12-11T12:00:00Z', game_date: '2026-12-15', league: 'nba', away_team: 'BOS', home_team: 'LAL', strategy: 'ensemble', market: 'spread', side: 'home', selection: 'LAL -2.5', model_prob: 0.55, market_prob: 0.50, edge: 0.05, price_at_pick: -110, stake_fraction: 0, settled: false, won: null, brier: null, market_brier: null, clv: null, pnl_units: null },
];

function applyFilters(rows, filters) {
  return rows.filter((r) => (!filters.league || r.league === filters.league)
    && (!filters.market || r.market === filters.market)
    && (filters.status === 'all' || (filters.status === 'settled' ? r.settled : !r.settled)));
}

async function serve() {
  const app = express();
  const ledgerCalls = [];
  app.get('/api/sports-edge/', (_req, res) => res.sendFile('sports-edge.html', { root: TOOLS }));
  app.get('/api/sports-edge/concierge.js', (_req, res) => res.type('js').sendFile('concierge.js', { root: TOOLS }));
  app.get('/api/sports-edge/concierge.css', (_req, res) => res.type('css').sendFile('concierge.css', { root: TOOLS }));
  app.get('/api/sports-edge/follow', (_req, res) => res.json({ teams: [] }));
  app.get('/api/sports-edge/status', (_req, res) => res.json({ ok: true, season: { nfl: 2026, nba: 2027 } }));
  app.get('/api/sports-edge/teams', (_req, res) => res.json({ teams: [] }));
  app.get('/api/sports-edge/games', (_req, res) => res.json({ games: [] }));
  app.get('/api/sports-edge/scorecard', (req, res) => {
    const lg = req.query.league ? String(req.query.league) : undefined;
    const scoped = lg ? SEED_GRADED.filter((r) => r.league === lg) : SEED_GRADED;
    res.json({ ...scorecardFromRows(SEED_GRADED, lg), calibration: calibrationDiagnostics(scoped) });
  });
  app.get('/api/sports-edge/scorecard.csv', (req, res) => {
    const lg = req.query.league ? String(req.query.league) : undefined;
    res.setHeader('content-disposition', 'attachment; filename="sports-edge-scorecard.csv"');
    res.setHeader('x-content-type-options', 'nosniff');
    res.type('text/csv; charset=utf-8').send(scorecardToCsv(scorecardFromRows(SEED_GRADED, lg)));
  });
  app.get('/api/sports-edge/ledger', (req, res) => {
    const parsed = parseLedgerFilters(req.query);
    if (!parsed.ok) return res.status(400).json({ error: parsed.error });
    ledgerCalls.push(parsed.filters);
    return res.json({ rows: applyFilters(SEED_LEDGER, parsed.filters), filters: parsed.filters });
  });
  app.get('/api/sports-edge/ledger.csv', (req, res) => {
    const parsed = parseLedgerFilters(req.query);
    if (!parsed.ok) return res.status(400).json({ error: parsed.error });
    res.setHeader('content-disposition', 'attachment; filename="sports-edge-ledger.csv"');
    res.setHeader('x-content-type-options', 'nosniff');
    return res.type('text/csv; charset=utf-8').send(ledgerRowsToCsv(applyFilters(SEED_LEDGER, parsed.filters)));
  });
  app.get('/api/v1/agent/schedules', (_req, res) => res.json({ schedules: [] }));
  app.get('/shared/ui/js/jarvis-chat-frame.js', (_req, res) => res.type('js').send('export function mountJarvisChat(el){ el.dataset.mounted = "1"; }'));
  app.get('/shared/ui/js/surface-bridge-client.js', (_req, res) => res.type('js').send('export function createSurfaceBridgeClient(){ return { attach(){}, emitContext(){} }; }'));
  app.get(/^\/shared\/.*\.js$/, (_req, res) => res.type('js').send(''));
  app.get(/^\/shared\/.*\.css$/, (_req, res) => res.type('css').send(''));
  app.use('/api', (_req, res) => res.json({}));
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  return { server, ledgerCalls, base: `http://127.0.0.1:${server.address().port}` };
}

async function runViewport(viewport, mobile) {
  const { server, ledgerCalls, base } = await serve();
  const browser = await chromium.launch({ headless: true });
  const errors = [];
  try {
    const context = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile });
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${base}/api/sports-edge/`, { waitUntil: 'domcontentloaded' });
    const recTab = page.locator('button[data-tab="record"]');
    if (mobile) await recTab.tap(); else await recTab.click();
    await page.locator('#calibrationDiagnostics table').first().waitFor({ state: 'visible', timeout: 15000 });

    const diagText = await page.locator('#calibrationDiagnostics').textContent();
    assert.match(diagText, /Brier skill vs market:/);
    assert.match(diagText, /CLV beat rate: 75\.0% \(n=40\)/);
    assert.match(diagText, /moneyline/);
    assert.match(diagText, /spread/);
    assert.match(diagText, /60-80%/);

    await page.selectOption('#ledgerLeague', 'nfl');
    await page.selectOption('#ledgerMarket', 'moneyline');
    await page.selectOption('#ledgerStatus', 'settled');
    await page.waitForFunction(() => (document.getElementById('ledger')?.textContent || '').includes('=SEA ML'), undefined, { timeout: 10000 });
    assert.ok(ledgerCalls.some((f) => f.league === 'nfl' && f.market === 'moneyline' && f.status === 'settled'));

    const scHref = await page.locator('#scorecardCsvLink').getAttribute('href');
    const scRes = await fetch(`${base}${scHref}`);
    assert.equal(scRes.status, 200);
    assert.match(await scRes.text(), /all,ensemble,PROVEN,true,40,30,10/);

    const ledHref = await page.locator('#ledgerCsvLink').getAttribute('href');
    assert.match(ledHref, /league=nfl/);
    assert.match(ledHref, /market=moneyline/);
    const ledRes = await fetch(`${base}${ledHref}`);
    assert.equal(ledRes.status, 200);
    const ledCsv = await ledRes.text();
    assert.match(ledCsv, /'=SEA ML/);
    assert.doesNotMatch(ledCsv, /LAL -2\.5/);

    if (mobile) {
      const heights = await page.locator('#scorecardCsvLink, #ledgerControls select, #ledgerCsvLink').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
      for (const h of heights) assert.ok(h >= 44, `phone Record control >= 44px (${h})`);
    }
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 1, `zero horizontal overflow (delta=${overflow})`);
    assert.deepEqual(errors, [], `zero page errors: ${errors.join('; ')}`);
  } finally {
    await browser.close();
    await new Promise((r) => server.close(r));
  }
}

test('desktop 1440x900: Record tab renders calibration diagnostics, filters ledger, and exports formula-safe CSVs', () => runViewport({ width: 1440, height: 900 }, false));
test('phone 412x915: Record calibration, ledger filter controls and CSV links meet >= 44px with zero overflow', () => runViewport({ width: 412, height: 915 }, true));
