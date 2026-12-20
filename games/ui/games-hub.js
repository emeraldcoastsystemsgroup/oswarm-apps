'use strict';

const GAMES_HUB_CATEGORIES = [
  { id: 'all', label: 'All games' },
  { id: 'rpg', label: 'Tabletop RPG' },
  { id: 'party', label: 'Game Night' },
  { id: 'tv', label: 'Big Screen / TV' },
  { id: 'phone', label: 'Phone Clicker' },
];

const GAMES_HUB_CATALOG = [
  {
    app: 'dnd',
    title: 'D&D',
    tagline: 'AI Dungeon Master campaigns, characters, initiative, and maps.',
    probeUrl: '/api/dnd/table',
    categories: ['rpg', 'tv'],
    modes: [
      { id: 'dnd-table', label: 'Open The Table', url: '/api/dnd/table', primary: true, tags: ['rpg'] },
      { id: 'dnd-tv', label: 'TV Mode', url: '/api/dnd/table?mode=tv', primary: false, tags: ['rpg', 'tv'] },
    ],
  },
  {
    app: 'game-show',
    title: 'Game Show',
    tagline: 'Multiplayer trivia and party rounds for TVs, hosts, and phones.',
    probeUrl: '/api/game-show/stage',
    categories: ['party', 'tv', 'phone'],
    modes: [
      { id: 'game-show-stage', label: 'Play Stage', url: '/api/game-show/stage', primary: true, tags: ['party'] },
      { id: 'game-show-tv', label: 'Big Screen', url: '/api/game-show/stage?view=tv', primary: false, tags: ['party', 'tv'] },
      { id: 'game-show-clicker', label: 'Phone Clicker', url: '/api/game-show/stage?view=clicker', primary: false, tags: ['party', 'phone'] },
      { id: 'game-show-host', label: 'Host Desk', url: '/api/game-show/stage?view=host', primary: false, tags: ['party'] },
    ],
  },
];

/** Filter games and highlight matching modes by category and search keyword. */
function filterGames(category, query) {
  const cat = String(category || 'all').trim().toLowerCase();
  const needle = String(query || '').trim().toLowerCase();
  return GAMES_HUB_CATALOG.filter((game) => {
    if (cat && cat !== 'all' && !game.categories.includes(cat)) return false;
    if (!needle) return true;
    const hay = [game.app, game.title, game.tagline]
      .concat(game.modes.map((m) => `${m.label} ${m.id}`))
      .join(' ')
      .toLowerCase();
    return hay.includes(needle);
  }).map((game) => {
    const matchingModes = game.modes.filter((mode) => {
      if (cat && cat !== 'all' && !mode.tags.includes(cat)) return false;
      if (!needle) return true;
      return `${mode.label} ${mode.id}`.toLowerCase().includes(needle);
    });
    return { ...game, modes: matchingModes.length ? matchingModes : game.modes };
  });
}

/** Interpret one HTTP status probe for an optional game surface. */
function readinessState(status) {
  if (status === 200 || status === 204 || status === 302 || status === 304) {
    return { state: 'ready', label: 'Installed', tone: 'ok' };
  }
  if (status === 401 || status === 403) {
    return { state: 'auth', label: 'Sign in required', tone: 'warn' };
  }
  if (status === 404) {
    return { state: 'missing', label: 'Not installed yet', tone: 'muted' };
  }
  return { state: 'unknown', label: 'Status unavailable', tone: 'muted' };
}

const VALID_CATEGORIES = new Set(GAMES_HUB_CATEGORIES.map((c) => c.id));
const ALLOWED_QUERY_KEYS = new Set(['category', 'q']);
const FORMULA_LEAD = /^[\s]*[=+\-@\t\r]/;
const MAX_QUERY_LEN = 120;

/** Escape one CSV cell per RFC 4180 and neutralize leading-whitespace or direct formula triggers. */
function csvCell(value) {
  let text = value === null || value === undefined ? '' : String(value);
  if (FORMULA_LEAD.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

/** Parse Games Hub URL query parameters against an explicit allowlist, ignoring unknown keys. */
function parseHubQuery(search) {
  const params = new URLSearchParams(String(search || '').replace(/^\?/, ''));
  const rejectedKeys = [];
  for (const key of params.keys()) {
    if (!ALLOWED_QUERY_KEYS.has(key) && !rejectedKeys.includes(key)) rejectedKeys.push(key);
  }
  const rawCat = String(params.get('category') || 'all').trim().toLowerCase();
  const category = VALID_CATEGORIES.has(rawCat) ? rawCat : 'all';
  const rawQ = String(params.get('q') || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  const q = rawQ.slice(0, MAX_QUERY_LEN);
  return { category, q, rejectedKeys };
}

/** Build a minimal canonical query string for bookmarking active Games Hub filters. */
function buildHubSearchParams(category, query) {
  const params = new URLSearchParams();
  const cat = String(category || 'all').trim().toLowerCase();
  if (cat && cat !== 'all' && VALID_CATEGORIES.has(cat)) params.set('category', cat);
  const q = String(query || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, MAX_QUERY_LEN);
  if (q) params.set('q', q);
  const text = params.toString();
  return text ? `?${text}` : '';
}

/** Summarize visible games, launch modes, and on-demand probe counts for the Games Hub header. */
function summarizeHub(filteredGames, availability) {
  const list = Array.isArray(filteredGames) ? filteredGames : [];
  const probes = availability && typeof availability === 'object' ? availability : {};
  const totalModes = GAMES_HUB_CATALOG.reduce((sum, g) => sum + g.modes.length, 0);
  const shownModes = list.reduce((sum, g) => sum + (Array.isArray(g.modes) ? g.modes.length : 0), 0);
  let probedCount = 0;
  let installedCount = 0;
  let missingCount = 0;
  let authRequiredCount = 0;
  for (const game of GAMES_HUB_CATALOG) {
    const p = probes[game.app];
    if (!p) continue;
    probedCount += 1;
    if (p.state === 'ready') installedCount += 1;
    else if (p.state === 'missing') missingCount += 1;
    else if (p.state === 'auth') authRequiredCount += 1;
  }
  return {
    totalGames: GAMES_HUB_CATALOG.length,
    shownGames: list.length,
    totalModes,
    shownModes,
    probedCount,
    installedCount,
    missingCount,
    authRequiredCount,
  };
}

/** Format visible games and launch modes as formula-safe RFC 4180 CSV with zero owner fields. */
function catalogToCsv(games, availability) {
  const probes = availability && typeof availability === 'object' ? availability : {};
  const lines = ['App,Title,Mode ID,Mode Label,Launch URL,Categories,Install Status'];
  for (const game of Array.isArray(games) ? games : []) {
    const status = probes[game.app]?.state || 'unchecked';
    const cats = Array.isArray(game.categories) ? game.categories.join('|') : '';
    for (const mode of Array.isArray(game.modes) ? game.modes : []) {
      lines.push([
        csvCell(game.app || ''),
        csvCell(game.title || ''),
        csvCell(mode.id || ''),
        csvCell(mode.label || ''),
        csvCell(mode.url || ''),
        csvCell(cats),
        csvCell(status),
      ].join(','));
    }
  }
  return `${lines.join('\r\n')}\r\n`;
}

/** Build a credential-free JSON catalog snapshot of visible games, modes, and probe readiness. */
function buildCatalogJson(games, availability, filter, generatedAt) {
  const list = Array.isArray(games) ? games : [];
  const probes = availability && typeof availability === 'object' ? availability : {};
  const summary = summarizeHub(list, probes);
  return {
    schema: 'oshal.games.hub.catalog.v1',
    generatedAt: generatedAt || new Date().toISOString(),
    filter: {
      category: filter?.category && VALID_CATEGORIES.has(filter.category) ? filter.category : 'all',
      q: String(filter?.q || '').trim().slice(0, MAX_QUERY_LEN) || null,
    },
    summary,
    games: list.map((game) => ({
      app: game.app,
      title: game.title,
      tagline: game.tagline,
      probeUrl: game.probeUrl,
      installStatus: probes[game.app]?.state || 'unchecked',
      categories: [...game.categories],
      modes: game.modes.map((m) => ({
        id: m.id,
        label: m.label,
        url: m.url,
        primary: Boolean(m.primary),
        tags: [...m.tags],
      })),
    })),
  };
}

const GamesHub = {
  CATEGORIES: GAMES_HUB_CATEGORIES,
  GAMES: GAMES_HUB_CATALOG,
  filterGames,
  readinessState,
  csvCell,
  parseHubQuery,
  buildHubSearchParams,
  summarizeHub,
  catalogToCsv,
  buildCatalogJson,
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = GamesHub;
}
if (typeof globalThis !== 'undefined') {
  globalThis.GamesHub = GamesHub;
}
