'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const ROOT = path.resolve(__dirname, '..', '..');
const GAMES_DIR = path.resolve(__dirname, '..');
const GamesHub = require('../ui/games-hub.js');

function loadYamlLib() {
  const candidates = [
    process.env.STORE_CI_TOOLCHAIN,
    path.join(ROOT, 'scripts', 'toolchain'),
    ROOT,
  ].filter(Boolean);
  for (const dir of candidates) {
    try {
      return createRequire(path.join(dir, 'package.json'))('js-yaml');
    } catch { /* try next */ }
  }
  return require('js-yaml');
}

const yaml = loadYamlLib();

function readManifest(appSlug) {
  const raw = fs.readFileSync(path.join(ROOT, appSlug, 'oshal-app.yaml'), 'utf8');
  return yaml.load(raw);
}

test('games/oshal-app.yaml declares Games Hub defaultView alongside D&D and Game Show', () => {
  const manifest = readManifest('games');
  assert.equal(manifest.version, '1.1.5');
  assert.equal(manifest.chatBot, 'dungeon-master');
  assert.equal(manifest.ribbon.defaultView, 'games-hub');

  const statics = manifest.ui.static;
  assert.deepEqual(
    statics.map((s) => s.toolName),
    ['games-hub', 'games-dnd', 'games-game-show'],
  );
  assert.equal(statics[0].iframeUrl, '/apps/games/ui/index.html');
  assert.ok(fs.existsSync(path.join(GAMES_DIR, 'ui', 'index.html')));
  assert.ok(fs.existsSync(path.join(GAMES_DIR, 'ui', 'games-hub.js')));
});

test('every Games Hub mode URL matches a declared optional dnd or game-show surface', () => {
  const dnd = readManifest('dnd');
  const gameShow = readManifest('game-show');
  const knownUrls = new Set([
    ...dnd.ui.static.map((s) => s.iframeUrl),
    ...gameShow.ui.static.map((s) => s.iframeUrl),
  ]);

  for (const game of GamesHub.GAMES) {
    assert.ok(knownUrls.has(game.probeUrl), `probeUrl ${game.probeUrl} must exist in ${game.app}`);
    for (const mode of game.modes) {
      assert.ok(knownUrls.has(mode.url), `mode url ${mode.url} must exist in ${game.app}`);
    }
  }
});

test('GamesHub.filterGames filters accurately by category and search query', () => {
  assert.equal(GamesHub.filterGames('all', '').length, 2);

  const rpg = GamesHub.filterGames('rpg', '');
  assert.deepEqual(rpg.map((g) => g.app), ['dnd']);

  const phone = GamesHub.filterGames('phone', '');
  assert.deepEqual(phone.map((g) => g.app), ['game-show']);
  assert.deepEqual(phone[0].modes.map((m) => m.id), ['game-show-clicker']);

  const tv = GamesHub.filterGames('tv', '');
  assert.deepEqual(tv.map((g) => g.app), ['dnd', 'game-show']);
  assert.deepEqual(tv[0].modes.map((m) => m.id), ['dnd-tv']);
  assert.deepEqual(tv[1].modes.map((m) => m.id), ['game-show-tv']);

  const host = GamesHub.filterGames('all', 'host');
  assert.deepEqual(host.map((g) => g.app), ['game-show']);
  assert.deepEqual(host[0].modes.map((m) => m.id), ['game-show-host']);

  assert.deepEqual(GamesHub.filterGames('all', 'nonexistent-title'), []);
});

test('GamesHub.readinessState classifies HTTP probe statuses cleanly', () => {
  assert.deepEqual(GamesHub.readinessState(200), { state: 'ready', label: 'Installed', tone: 'ok' });
  assert.deepEqual(GamesHub.readinessState(304), { state: 'ready', label: 'Installed', tone: 'ok' });
  assert.deepEqual(GamesHub.readinessState(401), { state: 'auth', label: 'Sign in required', tone: 'warn' });
  assert.deepEqual(GamesHub.readinessState(403), { state: 'auth', label: 'Sign in required', tone: 'warn' });
  assert.deepEqual(GamesHub.readinessState(404), { state: 'missing', label: 'Not installed yet', tone: 'muted' });
  assert.deepEqual(GamesHub.readinessState(503), { state: 'unknown', label: 'Status unavailable', tone: 'muted' });
  assert.deepEqual(GamesHub.readinessState(0), { state: 'unknown', label: 'Status unavailable', tone: 'muted' });
});

test('GamesHub.parseHubQuery and buildHubSearchParams enforce allowlist and canonicalize filters', () => {
  assert.deepEqual(GamesHub.parseHubQuery('?category=TV&q=  clicker  '), {
    category: 'tv',
    q: 'clicker',
    rejectedKeys: [],
  });
  const unsafe = GamesHub.parseHubQuery('?category=unknown&ownerSub=other&redirect=https://evil.example&q=host');
  assert.equal(unsafe.category, 'all');
  assert.equal(unsafe.q, 'host');
  assert.deepEqual(unsafe.rejectedKeys, ['ownerSub', 'redirect']);

  const clamped = GamesHub.parseHubQuery(`?q=${'a'.repeat(160)}`);
  assert.equal(clamped.q.length, 120);

  assert.equal(GamesHub.buildHubSearchParams('all', ''), '');
  assert.equal(GamesHub.buildHubSearchParams('tv', ''), '?category=tv');
  assert.equal(GamesHub.buildHubSearchParams('phone', 'clicker'), '?category=phone&q=clicker');
  assert.equal(GamesHub.buildHubSearchParams('invalid', '  dnd '), '?q=dnd');
});

test('GamesHub.summarizeHub, catalogToCsv, and buildCatalogJson stay deterministic and formula/owner safe', () => {
  const pre = GamesHub.summarizeHub(GamesHub.GAMES, {});
  assert.deepEqual(pre, {
    totalGames: 2,
    shownGames: 2,
    totalModes: 6,
    shownModes: 6,
    probedCount: 0,
    installedCount: 0,
    missingCount: 0,
    authRequiredCount: 0,
  });

  const availability = {
    dnd: GamesHub.readinessState(200),
    'game-show': GamesHub.readinessState(404),
  };
  const tvGames = GamesHub.filterGames('tv', '');
  const post = GamesHub.summarizeHub(tvGames, availability);
  assert.deepEqual(post, {
    totalGames: 2,
    shownGames: 2,
    totalModes: 6,
    shownModes: 2,
    probedCount: 2,
    installedCount: 1,
    missingCount: 1,
    authRequiredCount: 0,
  });

  assert.equal(GamesHub.csvCell('=SUM(A1)'), "'=SUM(A1)");
  assert.equal(GamesHub.csvCell('  +CMD(1)'), "'  +CMD(1)");
  assert.equal(GamesHub.csvCell('D&D, "Table"'), '"D&D, ""Table"""');

  const csv = GamesHub.catalogToCsv(tvGames, availability);
  assert.match(csv, /^App,Title,Mode ID,Mode Label,Launch URL,Categories,Install Status\r\n/);
  assert.match(csv, /dnd,D&D,dnd-tv,TV Mode,\/api\/dnd\/table\?mode=tv,rpg\|tv,ready/);
  assert.match(csv, /game-show,Game Show,game-show-tv,Big Screen,\/api\/game-show\/stage\?view=tv,party\|tv\|phone,missing/);

  const snapshot = GamesHub.buildCatalogJson(tvGames, availability, { category: 'tv', q: '' }, '2026-12-19T12:00:00.000Z');
  assert.equal(snapshot.schema, 'oshal.games.hub.catalog.v1');
  assert.deepEqual(snapshot.filter, { category: 'tv', q: null });
  assert.equal(snapshot.summary.shownModes, 2);
  assert.equal(snapshot.games[0].installStatus, 'ready');
  assert.equal(snapshot.games[1].installStatus, 'missing');
  assert.equal(JSON.stringify(snapshot).includes('ownerSub'), false);
});

test('games/ui/index.html uses DOM APIs cleanly with zero innerHTML and zero object URLs', () => {
  const html = fs.readFileSync(path.join(GAMES_DIR, 'ui', 'index.html'), 'utf8');
  assert.doesNotMatch(html, /\binnerHTML\b/);
  assert.doesNotMatch(html, /\bcreateObjectURL\b/);
  assert.match(html, /\[hidden\]\s*\{\s*display:\s*none\s*!important;/);
  assert.match(html, /id="categoryChips"/);
  assert.match(html, /id="gamesSearch"/);
  assert.match(html, /id="checkGamesBtn"/);
  assert.match(html, /id="copyCatalogBtn"/);
  assert.match(html, /id="clearFiltersBtn"/);
  assert.match(html, /id="hubSummaryChips"/);
});
