
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { CharacterImportError, normalizeInternalSheet } = require('../lib/character-import');
const {
  loadAdventureCatalog, resolveAdventure, resolveScene,
} = require('../lib/dnd-adventure-catalog');
const { claimedPcOnlyMove, stateWriteDecision } = require('../lib/multiplayer-guard');
const { createCampaignService } = require('../lib/dnd-campaign-service');
const { createDmService, parseDirectives } = require('../lib/dnd-dm-service');
const { createExplorationService } = require('../lib/dnd-exploration-service');
const { createMediaService } = require('../lib/dnd-media-service');
const { exportReplayDocument } = require('../lib/dnd-replay-export');
const {
  buildRosterJsonExport, filterSavedCharacters, parseRosterExportQuery, rosterToCsv,
} = require('../lib/dnd-roster-export');
const { isRollPayload, normalizeRollPayload } = require('../lib/dnd-roll-payload');
const { DND_GAME_ID, createDndRulesetPack } = require('../lib/dnd-ruleset-pack');
const { createStoryMotionService } = require('../lib/dnd-story-motion');
const { createTimelineService } = require('../lib/dnd-timeline-service');
const { TabletopRuntimeError, createTabletopRuntime } = require('../lib/tabletop-runtime');
const {
  activeTokenFor, buildSpatialBrief, campaignParty, importCharacterFile,
  inventoryWithLootWeapon, mergeLegacyInventory, primaryGridDirection, readBody,
  readJson, relativeGridPosition, resolveName, resolveSub, revConflict, sendJson,
  serveFile, sheetsRevFor, stableJson, tacticalStatus,
} = require('../lib/dnd-route-helpers');

const FALLBACK_ROOT = process.env.OSHAL_APP_PACKAGE_DIR || path.resolve(__dirname, '..');
const UI_SCRIPTS = [
  'spellcasting.js',
  'engine.js',
  // Pure lead math (nomination, DC, map spots) — the surface and the authoritative
  // server run this same module, so both agree on who a lead is for.
  'leads.js',
  'cutaway-beats.js',
  'table-runtime.js',
  'table-voice.js',
  'table-dice.js',
  'table-presentation.js',
  'table-turns.js',
  'table-combat-narration.js',
  'table-automation.js',
  'table-outcomes.js',
  'table-cutaway-beats.js',
  'table-story.js',
  'table-exploration.js',
  'table-character-sheet.js',
  'table-campaigns.js',
  'table-seats.js',
  'table-playback.js',
  'table-immersive.js',
  'table-dock.js',
  'table-screens.js',
];

/** @description Read immutable adventure and SRD data once for a route instance. */
function loadContent(root) {
  const dataDir = path.join(root, 'data');
  const party = (readJson(path.join(dataDir, 'party.json')) || {}).party || [];
  const roster = (readJson(path.join(dataDir, 'srd-roster.json')) || {}).roster || [];
  const heroes = party.concat(roster);
  const catalog = loadAdventureCatalog(dataDir, readJson);
  return {
    heroes,
    defaultParty: party.map((hero) => hero.id),
    bestiary: (readJson(path.join(dataDir, 'srd-monsters.json')) || {}).monsters || {},
    ...catalog,
    leveling: readJson(path.join(dataDir, 'srd-leveling.json')) || { thresholds: {}, level2: {} },
  };
}

/** @description Read all classic scripts used by CSP-safe inline table delivery. */
function loadUiSources(root) {
  const sources = new Map();
  for (const file of UI_SCRIPTS) {
    try { sources.set(file, fs.readFileSync(path.join(root, 'ui', file), 'utf8')); }
    catch (_error) { sources.set(file, ''); }
  }
  return sources;
}

/** @description Replace classic script tags with their same-source inline bodies. */
function inlineUiScripts(html, sources) {
  return UI_SCRIPTS.reduce((document, file) => {
    const tag = `<script src="/api/dnd/${file}"></script>`;
    const inline = `<script data-dnd-source="${file}">\n${sources.get(file) || ''}\n</script>`;
    return document.replace(tag, () => inline);
  }, html);
}

/**
 * @description Fingerprint the exact client code this route instance serves. Injected
 *   into the table document and echoed by /sync, so a browser holding a table loaded
 *   before a mid-session redeploy can detect the skew and ask its player to refresh —
 *   the 2026-07-27 session ran an entire chapter on stale JS with no way to know.
 * @param {Map<string,string>} sources - The inlined UI script bodies, in order.
 * @returns {string} A short stable content hash.
 */
function buildFingerprint(sources) {
  const hash = crypto.createHash('sha256');
  for (const [name, body] of sources) hash.update(name).update('|').update(body);
  return hash.digest('hex').slice(0, 12);
}

/**
 * @description The ids of the bundled art of one kind, exactly as serveArt sanitizes and resolves them.
 * @param {string} root - Package root.
 * @param {string} kind - 'tokens' or 'maps' (a directory under data/).
 * @param {string} extension - The file extension serveArt appends.
 * @returns {string[]} Sorted ids that serveArt would answer with an image.
 */
function bundledArtIds(root, kind, extension) {
  let names;
  try { names = fs.readdirSync(path.join(root, 'data', kind)); } catch (_error) { return []; }
  return names.filter((name) => name.endsWith(extension))
    .map((name) => name.slice(0, -extension.length))
    .filter((id) => id && /^[a-z0-9-]+$/i.test(id))
    .sort();
}

/** @description Compose the game-neutral tabletop runtime with the D&D 5e SRD ruleset pack. */
function buildTabletopRuntime(base, campaign, dm, media, timeline) {
  const runtime = createTabletopRuntime({
    defaultGameId: DND_GAME_ID,
    services: {
      campaign,
      media,
      rolls: { normalizeRollPayload, isRollPayload, rollShared: dm.rollShared },
      timeline: { ...timeline, exportReplay: exportReplayDocument },
    },
  });
  runtime.registerGame(createDndRulesetPack({ ...base, dm }));
  return runtime;
}

/** @description Assemble immutable content helpers and bounded backend services. */
function buildEnvironment(ctx) {
  const context = ctx || {};
  const root = context.appPackageDir || FALLBACK_ROOT;
  const content = loadContent(root);
  const heroBySlug = new Map(content.heroes.map((hero) => [hero.id, hero]));
  const adventureById = (id) => resolveAdventure(content, id);
  const sceneById = (id) => resolveScene(content, id);
  const hydratedSheet = (slug, sheet) => mergeLegacyInventory(sheet, heroBySlug.get(slug));
  const base = { ...content, pool: context.pool, adventureById, sceneById, hydratedSheet };
  const campaign = createCampaignService(base);
  const media = createMediaService({ pool: context.pool, campaign, logger: context.logger, ttsProviderId: 'google-cloud-tts' });
  // media rides into exploration so discovery art is generated server-side —
  // authoritative, deduped by eventKey, independent of which client acted.
  const exploration = createExplorationService({ ...base, campaign, media, logger: context.logger });
  // media rides into the DM the same way: ordinary conversation walks the acting
  // hero and earns first-meeting / stale-beat art as authoritative server truths.
  const storyMotion = createStoryMotionService({
    pool: context.pool, campaign, media, sceneById, logger: context.logger,
  });
  const dm = createDmService({
    ...base, root, campaign, storyMotion, orchestrator: context.orchestrator, logger: context.logger,
    dndRollD20: context.dndRollD20, dmDeadlineMs: context.dndDmDeadlineMs,
  });
  const timeline = createTimelineService({ ...base, campaign });
  const runtime = buildTabletopRuntime(base, campaign, dm, media, timeline);
  const uiSources = loadUiSources(root);
  return {
    ...base, context, root, campaign, exploration, uiSources, media, dm, timeline, runtime,
    // Content fingerprint of the served client code: reloading the package mints a
    // new value only when the code actually changed. /sync echoes it so a browser
    // that predates a mid-session deploy can tell its player to refresh.
    buildId: buildFingerprint(uiSources),
    contentBundle: {
      heroes: content.heroes, defaultParty: content.defaultParty,
      monsters: content.bestiary, adventure: content.adventure,
      adventures: content.adventures, leveling: content.leveling,
      // Which portraits and maps this package ships, so the table asks only for art that exists.
      art: { tokens: bundledArtIds(root, 'tokens', '.png'), maps: bundledArtIds(root, 'maps', '.jpg') },
    },
  };
}

/** @description Serve the CSP-safe tabletop document with all local logic inline. */
async function serveTable(env, res) {
  try {
    const html = await fs.promises.readFile(path.join(env.root, 'ui', 'table.html'), 'utf8');
    res.statusCode = 200;
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.setHeader('cache-control', 'no-store');
    const stamped = html.replace('</title>',
      `</title>\n  <script data-dnd-build>window.__dndBuild=${JSON.stringify(env.buildId)};</script>`);
    res.end(inlineUiScripts(stamped, env.uiSources));
  } catch (_error) {
    sendJson(res, 404, { error: 'surface missing' });
  }
}

/** @description Serve one public tabletop surface, script, style, art, or content request. */
async function servePublic(env, method, pathname, res) {
  if (method === 'GET' && (pathname === '/' || pathname === '/table' || pathname.startsWith('/table/'))) {
    await serveTable(env, res); return true;
  }
  if (method === 'GET' && pathname === '/dnd.css') {
    serveFile(res, env.root, 'ui/dnd.css', 'text/css; charset=utf-8', true); return true;
  }
  if (method === 'GET' && UI_SCRIPTS.some((file) => pathname === `/${file}`)) {
    serveFile(res, env.root, `ui/${pathname.slice(1)}`, 'application/javascript; charset=utf-8', true); return true;
  }
  if (method === 'GET' && pathname.startsWith('/art/')) {
    serveArt(env, pathname, res); return true;
  }
  if (method === 'GET' && pathname === '/content') {
    sendJson(res, 200, env.contentBundle); return true;
  }
  return false;
}

/** @description Serve one sanitized bundled token or map image. */
function serveArt(env, pathname, res) {
  const parts = pathname.split('/').filter(Boolean);
  const id = (parts[2] || '').replace(/[^a-z0-9-]/gi, '');
  if (parts[1] === 'token' && id) return serveFile(res, env.root, `data/tokens/${id}.png`, 'image/png');
  if (parts[1] === 'map' && id) return serveFile(res, env.root, `data/maps/${id}.jpg`, 'image/jpeg');
  return sendJson(res, 404, { error: 'not found' });
}

/** @description Build request-local POST handlers that consume a parsed JSON body. */
function postHandlers(env, sub, displayName) {
  return {
    '/character/seat': (body) => env.campaign.seatImportedCharacter(sub, displayName, body),
    '/characters': (body) => env.campaign.saveCharacter(sub, body),
    '/campaign': (body) => env.campaign.createCampaign(sub, body),
    '/campaign/leave': (body) => env.campaign.leaveCampaign(sub, body),
    '/campaign/delete': (body) => env.campaign.deleteCampaign(sub, body),
    '/campaign/release-seat': (body) => env.campaign.releaseGuestSeat(sub, body),
    '/join': (body) => env.campaign.joinCampaign(sub, displayName, body),
    '/claim': (body) => env.campaign.claimHero(sub, displayName, body),
    '/roll': (body) => env.dm.rollShared(sub, body),
    '/state': (body) => env.campaign.saveState(sub, body),
    '/explore': (body) => env.exploration.act(sub, body),
    '/advance': (body) => env.timeline.advance(sub, body),
    '/snapshot': (body) => env.timeline.saveSnapshot(sub, body),
    '/restore': (body) => env.timeline.restoreSnapshot(sub, body),
    '/cutaway': (body) => env.media.generateCutaway(sub, body),
    '/tts': (body) => env.media.synthesizeNarration(body),
    '/chat': (body) => env.dm.dungeonMaster(sub, body),
    '/dm': (body) => env.dm.dungeonMaster(sub, body), // compatibility for saved/older clients
  };
}

/** @description Handle character import endpoints whose request shape is special. */
async function dispatchCharacterImport(env, req, res, parsed) {
  if (parsed.pathname === '/character/import-file') {
    sendJson(res, 200, { ok: true, sheet: await importCharacterFile(req, parsed) }); return true;
  }
  if (parsed.pathname !== '/character/import') return false;
  const body = await readBody(req);
  if (!body.character || typeof body.character !== 'object' || Array.isArray(body.character)) {
    throw new CharacterImportError('INVALID_INPUT', 'Character details are required.');
  }
  sendJson(res, 200, { ok: true, sheet: normalizeInternalSheet(body.character) });
  return true;
}

/** @description Handle UUID-addressed saved-character mutations. */
async function dispatchSavedCharacter(env, sub, req, res, pathname) {
  const match = pathname.match(/^\/characters\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i);
  if (!match) return false;
  const id = match[1].toLowerCase();
  if (req.method === 'PATCH') {
    sendJson(res, 200, await env.campaign.updateSavedCharacter(sub, id, await readBody(req))); return true;
  }
  if (req.method === 'DELETE') {
    sendJson(res, 200, await env.campaign.deleteSavedCharacter(sub, id)); return true;
  }
  return false;
}

/** @description Dispatch JSON-body POST endpoints to their domain service. */
async function dispatchPost(env, sub, req, res, parsed) {
  if (await dispatchCharacterImport(env, req, res, parsed)) return true;
  const handler = postHandlers(env, sub, resolveName(req))[parsed.pathname];
  if (handler) {
    sendJson(res, 200, await handler(await readBody(req))); return true;
  }
  if (parsed.pathname === '/archive') {
    const body = await readBody(req);
    if (!(await env.campaign.access(sub, body.campaignId))) {
      sendJson(res, 403, { error: 'No seat at this table.' }); return true;
    }
    const entry = await env.campaign.archive(
      sub, body.campaignId, String(body.kind || 'narration'),
      String(body.content || ''), body.payload, body.timelineId,
    );
    sendJson(res, 200, entry ? { ok: true, entry }
      : { ok: false, code: 'STALE_TIMELINE', error: 'The table rewound before this story beat arrived.' });
    return true;
  }
  return false;
}

/** @description Return the cheap polling response from URL cursor parameters. */
async function getSync(env, sub, parsed) {
  return env.campaign.sync(
    sub, parsed.searchParams.get('campaignId'), Number(parsed.searchParams.get('rev') || 0),
    Number(parsed.searchParams.get('seq') || 0), parsed.searchParams.get('sheetsRev')
  );
}

/** @description Read one authorized campaign's chronological story archive. */
async function getArchive(env, sub, campaignId) {
  if (!(await env.campaign.access(sub, campaignId))) return { status: 403, value: { error: 'No seat at this table.' } };
  const result = await env.pool.query(
    'SELECT seq, kind, content, payload, created_at FROM dnd_archive WHERE campaign_id=$1 ORDER BY seq ASC',
    [campaignId]
  );
  return { status: 200, value: { archive: result.rows } };
}

/** @description Serve one authorized generated cutaway file. */
async function getCutaway(env, sub, pathname, res) {
  const parts = pathname.split('/').filter(Boolean);
  const campaignId = parts[1], file = path.basename(parts[2] || '');
  if (!campaignId || !file.endsWith('.png')) { sendJson(res, 400, { error: 'bad path' }); return; }
  if (!(await env.campaign.access(sub, campaignId))) { sendJson(res, 403, { error: 'No seat at this table.' }); return; }
  serveFile(res, env.media.cutawayDir(campaignId), file, 'image/png');
}

/** @description Export one authorized campaign replay as sanitized Markdown, HTML, or JSON. */
async function getReplayExport(env, sub, res, parsed) {
  const campaignId = parsed.searchParams.get('campaignId');
  const rawFormat = parsed.searchParams.get('format');
  const format = rawFormat === null || rawFormat === '' ? 'md' : String(rawFormat).trim().toLowerCase();
  if (!['md', 'html', 'json'].includes(format)) {
    sendJson(res, 400, { ok: false, code: 'INVALID_FORMAT', error: 'Export format must be md, html, or json.' });
    return;
  }
  const feed = await env.timeline.playback(sub, campaignId);
  if (!feed.ok) {
    sendJson(res, feed.code === 'NO_ACCESS' ? 403 : feed.code === 'CAMPAIGN_REQUIRED' ? 400 : 404, feed);
    return;
  }
  const sheets = await env.campaign.sheetsOf(campaignId);
  const adventure = env.adventureById(feed.campaign && feed.campaign.adventure_id);
  const doc = exportReplayDocument(feed, format, { adventure, sheets });
  const download = parsed.searchParams.get('download') === '1';
  res.statusCode = 200;
  res.setHeader('content-type', download ? 'application/octet-stream' : doc.contentType);
  res.setHeader('content-disposition', `attachment; filename="${doc.filename}"`);
  res.setHeader('cache-control', 'private, no-store');
  res.setHeader('x-content-type-options', 'nosniff');
  res.end(download ? Buffer.from(doc.body, 'utf8') : doc.body);
}

/** @description Export the caller's saved character roster as formula-safe CSV or allowlisted JSON. */
async function getCharacterRosterExport(env, sub, res, parsed, format) {
  const query = parseRosterExportQuery(parsed.searchParams);
  if (!query.ok) { sendJson(res, 400, query); return; }
  const listed = await env.campaign.listSavedCharacters(sub);
  const filtered = filterSavedCharacters((listed && listed.characters) || [], query);
  const isCsv = format === 'csv';
  const body = isCsv ? rosterToCsv(filtered) : JSON.stringify(buildRosterJsonExport(filtered, query), null, 2);
  res.statusCode = 200;
  res.setHeader('content-type', isCsv ? 'text/csv; charset=utf-8' : 'application/json; charset=utf-8');
  res.setHeader('content-disposition', `attachment; filename="dnd-characters.${isCsv ? 'csv' : 'json'}"`);
  res.setHeader('cache-control', 'private, no-store');
  res.setHeader('x-content-type-options', 'nosniff');
  res.end(body);
}

/** @description Dispatch authenticated read endpoints. */
async function dispatchGet(env, sub, res, parsed) {
  const pathname = parsed.pathname, campaignId = parsed.searchParams.get('campaignId');
  const handlers = {
    '/campaigns': () => env.campaign.listCampaigns(sub),
    '/state': async () => {
      const result = await env.campaign.loadState(sub, campaignId);
      if (result && result.campaign && result.campaign.campaign_id) {
        result.cutawayBudget = await env.media.budgetSummary(result.campaign.campaign_id);
      }
      return result;
    },
    '/sync': async () => {
      const result = await getSync(env, sub, parsed);
      // Piggyback the served-code fingerprint so a stale tab can announce itself.
      if (result && result.ok) result.build = env.buildId;
      return result;
    },
    '/characters': () => env.campaign.listSavedCharacters(sub),
    '/snapshots': () => env.timeline.listSnapshots(sub, campaignId),
    '/runtime': () => ({ ok: true, runtime: env.runtime.describeRuntime(parsed.searchParams.get('gameId') || undefined) }),
  };
  if (handlers[pathname]) { sendJson(res, 200, await handlers[pathname]()); return true; }
  if (pathname === '/cutaway-budget') {
    const result = await env.media.readCutawayBudget(sub, campaignId, parsed.searchParams.get('cap'));
    sendJson(res, result.ok ? 200 : result.code === 'NO_ACCESS' ? 403 : 400, result); return true;
  }
  if (pathname === '/playback') {
    const result = await env.timeline.playback(sub, campaignId);
    sendJson(res, result.code === 'NO_ACCESS' ? 403 : result.code === 'CAMPAIGN_REQUIRED' ? 400 : 200, result); return true;
  }
  if (pathname === '/replay-export') { await getReplayExport(env, sub, res, parsed); return true; }
  if (pathname === '/characters/export.csv') { await getCharacterRosterExport(env, sub, res, parsed, 'csv'); return true; }
  if (pathname === '/characters/export.json') { await getCharacterRosterExport(env, sub, res, parsed, 'json'); return true; }
  if (pathname === '/archive') {
    const result = await getArchive(env, sub, campaignId);
    sendJson(res, result.status, result.value); return true;
  }
  if (pathname.startsWith('/cutaway/')) { await getCutaway(env, sub, pathname, res); return true; }
  return false;
}

/** @description The framework logger, for a context that carries none (the native kernel's). */
function frameworkLogger() {
  try {
    return require('@/shared/logger').createChildLogger({ module: 'dnd-routes' });
  } catch (_error) {
    return null;
  }
}

/** @description Log an unexpected route failure through AppContext's logger, or the framework logger when it supplies none. */
function logRouteError(env, error) {
  const supplied = env.context && env.context.logger;
  const logger = supplied && typeof supplied.error === 'function' ? supplied : frameworkLogger();
  if (logger && typeof logger.error === 'function') {
    logger.error({ err: error, code: error && error.code }, 'D&D route request failed');
  }
}

/** @description Serialize known input errors without leaking implementation details. */
function sendRouteError(env, res, error) {
  if (error instanceof CharacterImportError) {
    sendJson(res, error.statusCode || 400, { ok: false, code: error.code, field: error.field, error: error.message });
    return;
  }
  if (error instanceof TabletopRuntimeError) {
    const status = error.code === 'GAME_NOT_FOUND' ? 404 : 400;
    sendJson(res, status, { ok: false, code: error.code, error: error.message });
    return;
  }
  logRouteError(env, error);
  sendJson(res, 500, { error: 'server error' });
}

/** @description Dispatch an authenticated request through the bounded route tables. */
async function dispatchAuthenticated(env, sub, req, res, parsed) {
  if (await dispatchSavedCharacter(env, sub, req, res, parsed.pathname)) return true;
  if (req.method === 'POST') return dispatchPost(env, sub, req, res, parsed);
  if (req.method === 'GET') return dispatchGet(env, sub, res, parsed);
  return false;
}

/**
 * @description Factory for the D&D app's Express-compatible route handler.
 * @param {object} ctx - Swarm AppContext with pool, orchestrator, and package path.
 * @returns {Function} Request handler mounted at /api/dnd.
 */
function createDndRoutes(ctx) {
  const env = buildEnvironment(ctx);
  createDndRoutes._parseDirectives = parseDirectives;
  return async function dndRouter(req, res, next) {
    const parsed = new URL(req.url, 'http://dnd.local');
    const method = req.method || 'GET';
    if (await servePublic(env, method, parsed.pathname, res)) return;
    const sub = resolveSub(req);
    if (!sub) return sendJson(res, 401, { error: 'not signed in' });
    if (!env.pool) return sendJson(res, 503, { error: 'database unavailable' });
    try {
      if (await dispatchAuthenticated(env, sub, req, res, parsed)) return;
    } catch (error) {
      sendRouteError(env, res, error); return;
    }
    return next();
  };
}

createDndRoutes._parseDirectives = parseDirectives;
exports.createDndRoutes = createDndRoutes;

/**
 * @description Pure multiplayer and tactical helpers exposed for offline contract tests.
 * @returns {object} Deterministic guard and formatting functions with no route side effects.
 */
exports._test = {
  stableJson, sheetsRevFor, activeTokenFor, claimedPcOnlyMove, stateWriteDecision,
  revConflict, inventoryWithLootWeapon, mergeLegacyInventory, campaignParty,
  tacticalStatus, primaryGridDirection, relativeGridPosition, buildSpatialBrief,
};
