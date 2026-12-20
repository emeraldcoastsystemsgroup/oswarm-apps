/**
 * -----------------------------------------------------------------------------
 * @module spotify-taste-export-browser.test
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const { createRequire } = require('node:module');

const PKG = path.resolve(__dirname, '..');
const { fakePool, loadRoutes, authed, call, track } = require('./spotify-routes-harness.cjs');
const exportLib = require('../routes/spotify-export.js');

/** Resolve toolchain packages from STORE_CI_TOOLCHAIN (either root or node_modules dir) or repo toolchain. */
function loadToolchain() {
  const candidates = [];
  if (process.env.STORE_CI_TOOLCHAIN) {
    const raw = path.resolve(process.env.STORE_CI_TOOLCHAIN);
    candidates.push(path.join(raw, 'node_modules'), raw);
  }
  candidates.push(path.join(PKG, '..', 'scripts', 'toolchain', 'node_modules'));
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'express')) && fs.existsSync(path.join(dir, 'playwright'))) {
      const req = createRequire(path.join(dir, 'index.js'));
      return { express: req('express'), playwright: req('playwright') };
    }
  }
  return null;
}

const SAMPLE_PLAYLISTS = [
  { id: 'pl-1', name: '=CMD Focus', owner: 'Listener', description: 'Ambient study beats', trackCount: 14, url: 'https://open.spotify.com/playlist/pl-1', imageUrl: null },
  { id: 'pl-2', name: 'Morning Jazz, Vol. 2', owner: '+Owner', description: 'Coffee jazz', trackCount: 22, url: 'https://open.spotify.com/playlist/pl-2', imageUrl: null },
  { id: 'pl-3', name: 'External Oddity', owner: 'Listener', description: 'Non-Spotify URL', trackCount: 3, url: 'https://evil.example/pl-3', imageUrl: null },
];

test('spotify-export unit: formula neutralization, URL allowlist, filter validation, and credential-free JSON', () => {
  assert.equal(exportLib.csvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(exportLib.csvCell('+1+2'), "'+1+2");
  assert.equal(exportLib.csvCell('Jazz, Blues'), '"Jazz, Blues"');
  assert.equal(exportLib.safeSpotifyUrl('https://open.spotify.com/playlist/1'), 'https://open.spotify.com/playlist/1');
  assert.equal(exportLib.safeSpotifyUrl('javascript:alert(1)'), '');
  assert.equal(exportLib.safeSpotifyUrl('https://evil.example/p'), '');

  assert.deepEqual(exportLib.parseSpotifyExportFilter({ q: 'jazz' }, true), { ok: true, q: 'jazz' });
  assert.equal(exportLib.parseSpotifyExportFilter({ userSub: 'other' }, true).ok, false);
  assert.equal(exportLib.parseSpotifyExportFilter({ q: 'a'.repeat(121) }, true).ok, false);
  assert.equal(exportLib.parseSpotifyExportFilter({ q: 'jazz' }, false).ok, false);

  const filtered = exportLib.filterPlaylists(SAMPLE_PLAYLISTS, 'jazz');
  assert.deepEqual(filtered.map((p) => p.id), ['pl-2']);

  const csv = exportLib.playlistsToCsv(SAMPLE_PLAYLISTS);
  const lines = csv.trimEnd().split('\r\n');
  assert.equal(lines[0], 'Playlist,Owner,Tracks,Spotify URL');
  assert.equal(lines[1], "'=CMD Focus,Listener,14,https://open.spotify.com/playlist/pl-1");
  assert.equal(lines[2], '"Morning Jazz, Vol. 2",\'+Owner,22,https://open.spotify.com/playlist/pl-2');
  assert.equal(lines[3], 'External Oddity,Listener,3,');

  const json = exportLib.buildTasteLibraryExport({
    connected: true,
    me: { displayName: 'Listener', product: 'premium', country: 'US' },
    profile: { user_sub: 'secret-sub', display_name: 'Listener', favorite_genres: ['Jazz', 'jazz', 'Ambient'], favorite_artists: ['Khruangbin'], onboarded: true },
    rememberedNotes: ['Likes instrumental focus mixes'],
    playlists: SAMPLE_PLAYLISTS,
    topTracks: [track('t1', 'August 10', 'Khruangbin')],
    exportedAt: '2026-12-19T12:00:00.000Z',
  });
  assert.equal(json.connected, true);
  assert.deepEqual(json.profile.favoriteGenres, ['Jazz', 'Ambient']);
  assert.deepEqual(json.summary, { playlistCount: 3, totalTracks: 39, topTrackCount: 1, noteCount: 1, genreCount: 2, artistCount: 1 });
  assert.equal(JSON.stringify(json).includes('secret-sub'), false);
  assert.equal(json.playlists[2].url, null);
});

test('compiled Spotify routes enforce auth, override-header rejection, filter validation, and attachment exports', async () => {
  const pool = fakePool({
    profiles: {
      'listener-a': { user_sub: 'listener-a', display_name: 'Listener A', favorite_genres: ['Ambient'], favorite_artists: ['Tycho'], notes: 'Night coding', onboarded: true },
    },
  });
  const { handlers } = loadRoutes({
    pool,
    playlists: SAMPLE_PLAYLISTS,
    top: [track('t1', 'Awake', 'Tycho')],
    notes: [
      { sub: 'listener-a', note: 'Prefers warm analog synth while coding' },
      { sub: 'listener-b', note: 'Private note for another listener' },
    ],
  });

  const anonCsv = await call(handlers, 'get', '/export/playlists.csv', { query: {}, headers: {}, oidc: { isAuthenticated: () => false } });
  assert.equal(anonCsv.statusCode, 401);

  const overrideCsv = await call(handlers, 'get', '/export/playlists.csv', authed('listener-a', { headers: { 'x-user-sub': 'listener-b' } }));
  assert.equal(overrideCsv.statusCode, 400);
  assert.equal(overrideCsv.body.error, 'identity_override_rejected');

  const badFilter = await call(handlers, 'get', '/export/playlists.csv', authed('listener-a', { query: { tenantId: 'other' }, headers: {} }));
  assert.equal(badFilter.statusCode, 400);
  assert.equal(badFilter.body.error, 'invalid_spotify_filter');

  const okCsv = await call(handlers, 'get', '/export/playlists.csv', authed('listener-a', { query: { q: 'focus' }, headers: {} }));
  assert.equal(okCsv.statusCode, 200);
  assert.equal(okCsv.headers['content-type'], 'text/csv; charset=utf-8');
  assert.equal(okCsv.headers['content-disposition'], 'attachment; filename="spotify-playlists.csv"');
  assert.equal(okCsv.headers['x-content-type-options'], 'nosniff');
  assert.equal(okCsv.headers['cache-control'], 'private, no-store');
  assert.equal(Number(okCsv.headers['content-length']), Buffer.byteLength(okCsv.body, 'utf8'));
  assert.match(okCsv.body, /'=CMD Focus,Listener,14,https:\/\/open\.spotify\.com\/playlist\/pl-1/);
  assert.doesNotMatch(okCsv.body, /Morning Jazz/);

  const okJson = await call(handlers, 'get', '/export/library.json', authed('listener-a', { query: {}, headers: {} }));
  assert.equal(okJson.statusCode, 200);
  assert.equal(okJson.headers['content-disposition'], 'attachment; filename="spotify-taste-library.json"');
  assert.equal(okJson.headers['x-content-type-options'], 'nosniff');
  const parsed = JSON.parse(okJson.body);
  assert.equal(parsed.connected, true);
  assert.deepEqual(parsed.rememberedNotes, ['Prefers warm analog synth while coding']);
  assert.equal(okJson.body.includes('listener-a'), false);
  assert.equal(okJson.body.includes('Private note for another listener'), false);

  const disconnected = loadRoutes({ pool, connected: false, notes: [{ sub: 'listener-a', note: 'Saved offline note' }] });
  const offCsv = await call(disconnected.handlers, 'get', '/export/playlists.csv', authed('listener-a', { query: {}, headers: {} }));
  assert.equal(offCsv.statusCode, 409);
  assert.equal(offCsv.body.error, 'not_connected');

  const offJson = await call(disconnected.handlers, 'get', '/export/library.json', authed('listener-a', { query: {}, headers: {} }));
  assert.equal(offJson.statusCode, 200);
  const offParsed = JSON.parse(offJson.body);
  assert.equal(offParsed.connected, false);
  assert.deepEqual(offParsed.profile.favoriteGenres, ['Ambient']);
  assert.deepEqual(offParsed.rememberedNotes, ['Saved offline note']);
});

/** Start an in-process Express server mounting the real compiled Spotify router. */
async function startSpotifyServer(express) {
  const pool = fakePool({
    profiles: {
      'listener-ui': { user_sub: 'listener-ui', display_name: 'Listener UI', favorite_genres: ['Ambient', 'Jazz'], favorite_artists: ['Tycho'], onboarded: true },
    },
  });
  const { router } = loadRoutes({
    express,
    pool,
    playlists: SAMPLE_PLAYLISTS,
    top: [track('t1', 'Awake', 'Tycho'), track('t2', 'August 10', 'Khruangbin')],
    notes: [{ sub: 'listener-ui', note: 'No vocals during deep work' }],
  });
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.oidc = { isAuthenticated: () => true, user: { sub: 'listener-ui' } };
    next();
  });
  app.get('/shared/ui/css/surface-themes.css', (_req, res) => res.type('text/css').send(''));
  app.get('/shared/ui/css/surface-glass.css', (_req, res) => res.type('text/css').send(''));
  app.get('/shared/ui/css/app-view.css', (_req, res) => res.type('text/css').send(''));
  app.get('/shared/ui/js/surface-theme.js', (_req, res) => res.type('application/javascript').send(''));
  app.get('/shared/ui/js/app-view.js', (_req, res) => res.type('application/javascript').send('window.AppView={boot(){},active(){return null;}};'));
  app.get('/cockpit/js/app-handoff.js', (_req, res) => res.type('application/javascript').send('export function receiveHandoff(){}'));
  app.get('/cockpit/js/app-workflows.js', (_req, res) => res.type('application/javascript').send('export async function mountConnectedActions(){}'));
  app.get('/shared/ui/js/jarvis-chat-frame.js', (_req, res) => res.type('application/javascript').send('export function mountJarvisChat(host){host.textContent="Concierge ready";return {focus(){}};}'));
  app.use('/api/spotify', router);
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, baseUrl: `http://127.0.0.1:${server.address().port}` };
}

for (const vp of [
  { name: '1440x900', width: 1440, height: 900, hasTouch: false },
  { name: '412x915', width: 412, height: 915, hasTouch: true },
]) {
  test(`${vp.name}: Spotify playlist filter, taste editor, and native attachment exports work cleanly`, async (t) => {
    const tc = loadToolchain();
    if (!tc) {
      t.skip('Playwright/Express toolchain not installed in this environment');
      return;
    }
    const { server, baseUrl } = await startSpotifyServer(tc.express);
    const browser = await tc.playwright.chromium.launch({ headless: true });
    t.after(async () => {
      await browser.close().catch(() => {});
      server.closeAllConnections?.();
      await new Promise((r) => server.close(r));
    });

    const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, hasTouch: vp.hasTouch });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`); });

    await page.goto(`${baseUrl}/api/spotify/app`, { waitUntil: 'networkidle' });
    await page.waitForSelector('#playlists .pl');
    await page.waitForSelector('#tasteView .taste-chip');

    // Initial state: taste form hidden truly computes display: none, all 3 playlists visible.
    const formDisplayHidden = await page.$eval('#tasteForm', (el) => ({ hidden: el.hidden, display: getComputedStyle(el).display }));
    assert.deepEqual(formDisplayHidden, { hidden: true, display: 'none' });
    assert.equal(await page.locator('#playlists .pl').count(), 3);
    assert.match(await page.locator('#tasteView').innerText(), /Ambient/);
    assert.match(await page.locator('#tasteView').innerText(), /No vocals during deep work/);

    // Filter playlists and verify CSV link updates to filtered native endpoint.
    await page.fill('#plFilter', 'jazz');
    assert.equal(await page.locator('#playlists .pl').count(), 1);
    const csvHref = await page.getAttribute('#spotifyExportCsv', 'href');
    assert.equal(csvHref, '/api/spotify/export/playlists.csv?q=jazz');

    const csvResp = await context.request.get(`${baseUrl}${csvHref}`);
    assert.equal(csvResp.status(), 200);
    assert.equal(csvResp.headers()['content-disposition'], 'attachment; filename="spotify-playlists.csv"');
    const csvBody = await csvResp.text();
    assert.match(csvBody, /Morning Jazz, Vol\. 2/);
    assert.doesNotMatch(csvBody, /CMD Focus/);

    // Edit & save taste profile, then verify updated UI + native JSON export.
    await page.click('#tasteEditBtn');
    assert.equal(await page.$eval('#tasteForm', (el) => el.hidden), false);
    await page.fill('#tasteGenres', 'Synthwave, Lo-fi');
    await page.fill('#tasteArtists', 'Daft Punk, Khruangbin');
    await page.click('#tasteSaveBtn');
    await page.waitForFunction(() => document.getElementById('tasteForm').hidden === true);
    const tasteText = await page.locator('#tasteView').innerText();
    assert.match(tasteText, /Synthwave/);
    assert.match(tasteText, /Daft Punk/);

    const jsonHref = await page.getAttribute('#spotifyExportJson', 'href');
    assert.equal(jsonHref, '/api/spotify/export/library.json');
    const jsonResp = await context.request.get(`${baseUrl}${jsonHref}`);
    assert.equal(jsonResp.status(), 200);
    assert.equal(jsonResp.headers()['content-disposition'], 'attachment; filename="spotify-taste-library.json"');
    const exported = JSON.parse(await jsonResp.text());
    assert.deepEqual(exported.profile.favoriteGenres, ['Synthwave', 'Lo-fi']);
    assert.deepEqual(exported.profile.favoriteArtists, ['Daft Punk', 'Khruangbin']);

    // Layout & touch target checks (>= 44px height, zero horizontal overflow).
    const metrics = await page.evaluate(() => {
      const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
      const ids = ['#plFilter', '#spotifyExportCsv', '#spotifyExportJson', '#tasteEditBtn'];
      const boxes = ids.map((sel) => {
        const rect = document.querySelector(sel).getBoundingClientRect();
        return { sel, width: Math.round(rect.width), height: Math.round(rect.height) };
      });
      return { overflow, boxes };
    });
    assert.ok(metrics.overflow <= 1, `${vp.name}: unexpected horizontal overflow ${metrics.overflow}px`);
    for (const box of metrics.boxes) {
      assert.ok(box.height >= 44, `${vp.name}: ${box.sel} height ${box.height}px < 44px`);
      assert.ok(box.width >= 44, `${vp.name}: ${box.sel} width ${box.width}px < 44px`);
    }
    assert.deepEqual(errors, [], `${vp.name}: unexpected browser errors: ${errors.join('; ')}`);
  });
}
