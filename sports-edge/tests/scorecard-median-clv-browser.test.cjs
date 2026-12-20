'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const PKG = path.resolve(__dirname, '..');
const TOOLS = path.join(PKG, 'tools');
const TOOLCHAIN = process.env.STORE_CI_TOOLCHAIN || path.join(PKG, '..', 'scripts', 'toolchain', 'node_modules');
const express = require(path.join(TOOLCHAIN, 'express'));
const { chromium } = require(path.join(TOOLCHAIN, 'playwright'));
const { MIN_GRADED, scorecardFromRows } = require('../routes/sports-ledger.js');

const SEED_ROWS = [
  ...Array.from({ length: MIN_GRADED + 2 }, () => ({ strategy: 'ensemble', league: 'nfl', won: true, brier: 0.16, marketBrier: 0.21, clv: 0.015, pnlUnits: 0.45 })),
  ...Array.from({ length: MIN_GRADED }, () => ({ strategy: 'no-close-shadow', league: 'nfl', won: true, brier: 0.17, marketBrier: 0.21, clv: null, pnlUnits: 0.2 })),
  ...Array.from({ length: 12 }, () => ({ strategy: 'ensemble', league: 'nba', won: false, brier: 0.24, marketBrier: 0.20, clv: -0.011, pnlUnits: -0.4 })),
];

async function serve() {
  const app = express();
  const calls = [];
  app.get('/api/sports-edge/', (_req, res) => res.sendFile('sports-edge.html', { root: TOOLS }));
  app.get('/api/sports-edge/concierge.js', (_req, res) => res.type('js').sendFile('concierge.js', { root: TOOLS }));
  app.get('/api/sports-edge/concierge.css', (_req, res) => res.type('css').sendFile('concierge.css', { root: TOOLS }));
  app.get('/api/sports-edge/follow', (_req, res) => res.json({ teams: [] }));
  app.get('/api/sports-edge/status', (_req, res) => res.json({ ok: true, seasons: { nfl: 2026, ncaaf: 2026, nba: 2027 } }));
  app.get('/api/sports-edge/teams', (_req, res) => res.json({ teams: [] }));
  app.get('/api/sports-edge/games', (_req, res) => res.json({ games: [] }));
  app.get('/api/sports-edge/scorecard', (req, res) => {
    const lg = req.query.league ? String(req.query.league) : undefined;
    calls.push(lg || 'all');
    res.json(scorecardFromRows(SEED_ROWS, lg));
  });
  app.get('/api/sports-edge/ledger', (_req, res) => res.json({ rows: [] }));
  app.get('/api/v1/agent/schedules', (_req, res) => res.json({ schedules: [] }));
  app.get('/shared/ui/js/jarvis-chat-frame.js', (_req, res) => res.type('js').send('export function mountJarvisChat(el){ el.dataset.mounted = "1"; }'));
  app.get('/shared/ui/js/surface-bridge-client.js', (_req, res) => res.type('js').send('export function createSurfaceBridgeClient(){ return { attach(){}, emitContext(){} }; }'));
  app.get(/^\/shared\/.*\.js$/, (_req, res) => res.type('js').send(''));
  app.get(/^\/shared\/.*\.css$/, (_req, res) => res.type('css').send(''));
  app.use('/api', (_req, res) => res.json({}));
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  return { server, calls, base: `http://127.0.0.1:${server.address().port}` };
}

async function runViewport(viewport, mobile) {
  const { server, calls, base } = await serve();
  const browser = await chromium.launch({ headless: true });
  const errors = [];
  try {
    const context = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile });
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${base}/api/sports-edge/`, { waitUntil: 'domcontentloaded' });
    const recTab = page.locator('button[data-tab="record"]');
    if (mobile) await recTab.tap(); else await recTab.click();
    await page.locator('#scorecard table').waitFor({ state: 'visible', timeout: 15000 });
    const allText = await page.locator('#scorecard').textContent();
    assert.match(allText, /Median CLV \(n\)/);
    assert.match(allText, /— \(n=0\)/, 'missing CLV shows — (n=0), never 0.00');
    const summaryText = await page.locator('#scorecardLeaguesSummary').textContent();
    assert.match(summaryText, /NFL 62.*median CLV \+1\.50 pts \(n=32\).*PROVEN/);
    assert.match(summaryText, /NBA 12.*median CLV -1\.10 pts \(n=12\).*UNPROVEN/);

    const nflChip = page.locator('#scorecardLeagues [data-sc-league="nfl"]');
    if (mobile) await nflChip.tap(); else await nflChip.click();
    await page.locator('#scorecard', { hasText: '+1.50 (n=32)' }).waitFor();
    assert.ok(calls.includes('nfl'), 'NFL filter calls GET /scorecard?league=nfl');

    if (mobile) {
      const chipHeights = await page.locator('#scorecardLeagues .chip').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
      for (const h of chipHeights) assert.ok(h >= 44, `phone scorecard league chip >= 44px (${h})`);
    }
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 1, `zero horizontal overflow (delta=${overflow})`);
    assert.deepEqual(errors, [], `zero page errors: ${errors.join('; ')}`);
  } finally {
    await browser.close();
    await new Promise((r) => server.close(r));
  }
}

test('desktop 1440x900: Record tab renders Median CLV (n), per-league summary, and league filter chips', () => runViewport({ width: 1440, height: 900 }, false));
test('phone 412x915: Record tab meets >= 44px league chips with scrollable scorecard table and zero overflow', () => runViewport({ width: 412, height: 915 }, true));
