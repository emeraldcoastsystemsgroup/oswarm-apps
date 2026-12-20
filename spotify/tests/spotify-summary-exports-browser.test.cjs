/**
 * -----------------------------------------------------------------------------
 * @module spotify-summary-exports-browser.test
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
  { id: 'pl-1', name: 'Deep Work', owner: 'Listener', description: 'Ambient study beats', trackCount: 12, url: 'https://open.spotify.com/playlist/pl-1', imageUrl: null },
  { id: 'pl-2', name: 'Late Jazz', owner: 'Listener', description: 'Instrumental jazz', trackCount: 18, url: 'https://open.spotify.com/playlist/pl-2', imageUrl: null },
];

const SAMPLE_TOP_TRACKS = [
  { ...track('t1', '=CMD Awake', 'Tycho'), album: 'Awake, LP', explicit: false },
  { ...track('t2', '+Midnight Run', 'Khruangbin'), album: 'Con Todo El Mundo', explicit: true },
  { ...track('t3', 'External Track', 'Synth Duo'), album: 'Demo', explicit: false, url: 'https://evil.example/track/3' },
];

test('spotify-export 1.2.1 unit: full override headers, top-tracks filter/CSV, taste-notes CSV, library summary', () => {
  for (const header of ['x-user-id', 'x-user-sub', 'x-tenant-id', 'x-forwarded-user', 'x-remote-user', 'x-auth-user']) {
    const err = exportLib.rejectClientOverrideHeaders({ headers: { [header]: 'spoofed' } }, null);
    assert.ok(err, `expected ${header} to be rejected`);
    assert.equal(err.error, 'identity_override_rejected');
  }
  assert.equal(exportLib.rejectClientOverrideHeaders({ headers: { 'x-forwarded-user': 'trusted' } }, 'service-sub'), null);

  assert.deepEqual(exportLib.parseTopTracksFilter({ q: 'tycho', explicit: 'CLEAN' }), { ok: true, q: 'tycho', explicit: 'clean' });
  assert.equal(exportLib.parseTopTracksFilter({ explicit: 'invalid' }).ok, false);
  assert.equal(exportLib.parseTopTracksFilter({ userSub: 'other' }).ok, false);
  assert.equal(exportLib.parseTopTracksFilter({ q: 'a'.repeat(121) }).ok, false);

  const cleanOnly = exportLib.filterTopTracks(SAMPLE_TOP_TRACKS, { explicit: 'clean' });
  assert.deepEqual(cleanOnly.map((t) => t.id), ['t1', 't3']);
  const explicitOnly = exportLib.filterTopTracks(SAMPLE_TOP_TRACKS, { explicit: 'explicit' });
  assert.deepEqual(explicitOnly.map((t) => t.id), ['t2']);

  const topCsv = exportLib.topTracksToCsv(SAMPLE_TOP_TRACKS);
  const topLines = topCsv.trimEnd().split('\r\n');
  assert.equal(topLines[0], 'Rank,Track,Artist,Album,Explicit,Spotify URL');
  assert.equal(topLines[1], `1,'=CMD Awake,Tycho,"Awake, LP",no,https://open.spotify.com/track/t1`);
  assert.equal(topLines[2], `2,'+Midnight Run,Khruangbin,Con Todo El Mundo,yes,https://open.spotify.com/track/t2`);
  assert.equal(topLines[3], '3,External Track,Synth Duo,Demo,no,');

  const notesCsv = exportLib.tasteNotesToCsv({
    profile: { favorite_genres: ['=Synth', 'Jazz'], favorite_artists: ['+Tycho'], notes: 'Evening focus' },
    rememberedNotes: ['-No heavy vocals during coding'],
  });
  const noteLines = notesCsv.trimEnd().split('\r\n');
  assert.equal(noteLines[0], 'Kind,Value');
  assert.equal(noteLines[1], "genre,'=Synth");
  assert.equal(noteLines[2], 'genre,Jazz');
  assert.equal(noteLines[3], "artist,'+Tycho");
  assert.equal(noteLines[4], 'profile_note,Evening focus');
  assert.equal(noteLines[5], "concierge_note,'-No heavy vocals during coding");

  const filteredNotesCsv = exportLib.tasteNotesToCsv({
    profile: { favorite_genres: ['=Synth', 'Jazz'], favorite_artists: ['+Tycho'] },
    rememberedNotes: ['No vocals during deep work'],
    q: 'jazz',
  });
  assert.match(filteredNotesCsv, /genre,Jazz/);
  assert.doesNotMatch(filteredNotesCsv, /Tycho/);

  const summary = exportLib.buildLibrarySummary({
    connected: true,
    me: { displayName: 'Listener A', product: 'premium', country: 'US' },
    profile: { user_sub: 'secret-listener-sub', favorite_genres: ['Jazz', 'Ambient'], favorite_artists: ['Tycho'], notes: 'Quiet evenings', onboarded: true },
    rememberedNotes: ['No vocals during deep work'],
    playlists: SAMPLE_PLAYLISTS,
    topTracks: SAMPLE_TOP_TRACKS,
    generatedAt: '2026-12-19T12:00:00.000Z',
  });
  assert.equal(summary.schema, 'spotify-library-summary.v1');
  assert.deepEqual(summary.summary, {
    playlistCount: 2,
    totalPlaylistTracks: 30,
    topTrackCount: 3,
    explicitTopTrackCount: 1,
    cleanTopTrackCount: 2,
    genreCount: 2,
    artistCount: 1,
    noteCount: 1,
  });
  assert.equal(summary.taste.hasProfileNote, true);
  assert.equal(JSON.stringify(summary).includes('secret-listener-sub'), false);
});

test('compiled Spotify 1.2.1 routes enforce auth, override headers, GET/HEAD headers, disconnected modes, and isolation', async () => {
  const pool = fakePool({
    profiles: {
      'listener-a': { user_sub: 'listener-a', display_name: 'Listener A', favorite_genres: ['=Synth', 'Jazz'], favorite_artists: ['Tycho'], notes: 'Night focus', onboarded: true },
      'listener-b': { user_sub: 'listener-b', display_name: 'Listener B', favorite_genres: ['Secret Genre'], favorite_artists: ['Secret Artist'], notes: 'Private', onboarded: true },
    },
  });
  const { handlers } = loadRoutes({
    pool,
    playlists: SAMPLE_PLAYLISTS,
    top: SAMPLE_TOP_TRACKS,
    notes: [
      { sub: 'listener-a', note: 'No vocals during deep work' },
      { sub: 'listener-b', note: 'Private other listener note' },
    ],
  });

  for (const route of ['/export/summary', '/export/top-tracks.csv', '/export/notes.csv']) {
    const anonRes = await call(handlers, 'get', route, { query: {}, headers: {}, oidc: { isAuthenticated: () => false } });
    assert.equal(anonRes.statusCode, 401, `${route} must require auth`);

    for (const badHeader of ['x-forwarded-user', 'x-remote-user', 'x-auth-user']) {
      const spoof = await call(handlers, 'get', route, authed('listener-a', { headers: { [badHeader]: 'listener-b' } }));
      assert.equal(spoof.statusCode, 400, `${route} must reject ${badHeader}`);
      assert.equal(spoof.body.error, 'identity_override_rejected');
    }

    const badParam = await call(handlers, 'get', route, authed('listener-a', { query: { tenantId: 'other' }, headers: {} }));
    assert.equal(badParam.statusCode, 400);
    assert.equal(badParam.body.error, 'invalid_spotify_filter');
  }

  const summaryGet = await call(handlers, 'get', '/export/summary', authed('listener-a', { query: {}, headers: {} }));
  assert.equal(summaryGet.statusCode, 200);
  assert.equal(summaryGet.headers['cache-control'], 'private, no-store');
  assert.equal(summaryGet.headers['x-content-type-options'], 'nosniff');
  assert.equal(Number(summaryGet.headers['content-length']), Buffer.byteLength(summaryGet.body, 'utf8'));
  const summaryParsed = JSON.parse(summaryGet.body);
  assert.equal(summaryParsed.schema, 'spotify-library-summary.v1');
  assert.equal(summaryParsed.summary.explicitTopTrackCount, 1);
  assert.equal(summaryParsed.summary.cleanTopTrackCount, 2);
  assert.equal(summaryGet.body.includes('Secret Genre'), false);
  assert.equal(summaryGet.body.includes('listener-a'), false);

  const summaryHead = await call(handlers, 'head', '/export/summary', authed('listener-a', { query: {}, headers: {} }));
  assert.equal(summaryHead.statusCode, 200);
  assert.equal(summaryHead.headers['cache-control'], 'private, no-store');
  assert.equal(summaryHead.body, undefined);
  assert.ok(Number(summaryHead.headers['content-length']) > 0);

  const topCsv = await call(handlers, 'get', '/export/top-tracks.csv', authed('listener-a', { query: { explicit: 'clean' }, headers: {} }));
  assert.equal(topCsv.statusCode, 200);
  assert.equal(topCsv.headers['content-type'], 'text/csv; charset=utf-8');
  assert.equal(topCsv.headers['content-disposition'], 'attachment; filename="spotify-top-tracks.csv"');
  assert.equal(topCsv.headers['cache-control'], 'private, no-store');
  assert.equal(topCsv.headers['x-content-type-options'], 'nosniff');
  assert.equal(Number(topCsv.headers['content-length']), Buffer.byteLength(topCsv.body, 'utf8'));
  assert.match(topCsv.body, /'=CMD Awake,Tycho/);
  assert.doesNotMatch(topCsv.body, /Midnight Run/);

  const topCsvHead = await call(handlers, 'head', '/export/top-tracks.csv', authed('listener-a', { query: { explicit: 'clean' }, headers: {} }));
  assert.equal(topCsvHead.statusCode, 200);
  assert.equal(topCsvHead.headers['content-length'], topCsv.headers['content-length']);
  assert.equal(topCsvHead.body, undefined);

  const notesCsv = await call(handlers, 'get', '/export/notes.csv', authed('listener-a', { query: { q: 'deep work' }, headers: {} }));
  assert.equal(notesCsv.statusCode, 200);
  assert.equal(notesCsv.headers['content-disposition'], 'attachment; filename="spotify-taste-notes.csv"');
  assert.equal(notesCsv.headers['cache-control'], 'private, no-store');
  assert.equal(Number(notesCsv.headers['content-length']), Buffer.byteLength(notesCsv.body, 'utf8'));
  assert.match(notesCsv.body, /concierge_note,No vocals during deep work/);
  assert.doesNotMatch(notesCsv.body, /Private other listener note/);
  assert.doesNotMatch(notesCsv.body, /Secret Genre/);

  // Disconnected behavior: top-tracks CSV -> 409 not_connected; summary & notes CSV -> 200 with owner profile/notes.
  const disconnected = loadRoutes({
    pool,
    connected: false,
    notes: [
      { sub: 'listener-a', note: 'Saved offline note' },
      { sub: 'listener-b', note: 'Private other listener note' },
    ],
  });
  const offTop = await call(disconnected.handlers, 'get', '/export/top-tracks.csv', authed('listener-a', { query: {}, headers: {} }));
  assert.equal(offTop.statusCode, 409);
  assert.equal(offTop.body.error, 'not_connected');

  const offSummary = await call(disconnected.handlers, 'get', '/export/summary', authed('listener-a', { query: {}, headers: {} }));
  assert.equal(offSummary.statusCode, 200);
  const offSummaryParsed = JSON.parse(offSummary.body);
  assert.equal(offSummaryParsed.connected, false);
  assert.equal(offSummaryParsed.summary.noteCount, 1);

  const offNotes = await call(disconnected.handlers, 'get', '/export/notes.csv', authed('listener-a', { query: {}, headers: {} }));
  assert.equal(offNotes.statusCode, 200);
  assert.match(offNotes.body, /concierge_note,Saved offline note/);
  assert.doesNotMatch(offNotes.body, /Private other listener note/);
});

/** Start an in-process Express server mounting the real compiled Spotify router. */
async function startSpotifyServer(express) {
  const pool = fakePool({
    profiles: {
      'listener-ui': { user_sub: 'listener-ui', display_name: 'Listener UI', favorite_genres: ['=Synth', 'Ambient', 'Jazz'], favorite_artists: ['Tycho', 'Khruangbin'], onboarded: true },
    },
  });
  const { router } = loadRoutes({
    express,
    pool,
    playlists: SAMPLE_PLAYLISTS,
    top: SAMPLE_TOP_TRACKS,
    notes: [
      { sub: 'listener-ui', note: 'No vocals during deep work' },
      { sub: 'listener-ui', note: 'Prefers vinyl-warm jazz on Sundays' },
    ],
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
  test(`${vp.name}: Spotify taste filter, Top Tracks CSV, Taste Notes CSV, and summary work cleanly`, async (t) => {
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
    await page.waitForSelector('#tasteView .taste-chip');

    assert.match(await page.locator('#tasteSummary').innerText(), /3 genres · 2 artists · 2 remembered notes/);

    // Filter saved music taste -> narrows UI groups & syncs native Taste CSV attachment link.
    await page.fill('#tasteFilter', 'jazz');
    assert.match(await page.locator('#tasteSummary').innerText(), /Showing 2 of 7 saved taste entries matching “jazz”/);
    const notesHref = await page.getAttribute('#spotifyExportNotesCsv', 'href');
    assert.equal(notesHref, '/api/spotify/export/notes.csv?q=jazz');

    const notesResp = await context.request.get(`${baseUrl}${notesHref}`);
    assert.equal(notesResp.status(), 200);
    assert.equal(notesResp.headers()['content-disposition'], 'attachment; filename="spotify-taste-notes.csv"');
    assert.equal(notesResp.headers()['cache-control'], 'private, no-store');
    assert.equal(notesResp.headers()['x-content-type-options'], 'nosniff');
    const notesText = await notesResp.text();
    assert.equal(Number(notesResp.headers()['content-length']), Buffer.byteLength(notesText, 'utf8'));
    assert.match(notesText, /genre,Jazz/);
    assert.match(notesText, /Prefers vinyl-warm jazz on Sundays/);
    assert.doesNotMatch(notesText, /Tycho/);

    const notesHead = await context.request.head(`${baseUrl}${notesHref}`);
    assert.equal(notesHead.status(), 200);
    assert.equal(notesHead.headers()['content-length'], notesResp.headers()['content-length']);
    assert.equal(await notesHead.text(), '');

    // Verify native Top Tracks CSV link and summary endpoint.
    const topHref = await page.getAttribute('#spotifyExportTopCsv', 'href');
    assert.equal(topHref, '/api/spotify/export/top-tracks.csv');
    const topResp = await context.request.get(`${baseUrl}${topHref}`);
    assert.equal(topResp.status(), 200);
    assert.equal(topResp.headers()['content-disposition'], 'attachment; filename="spotify-top-tracks.csv"');
    assert.equal(topResp.headers()['cache-control'], 'private, no-store');
    const topText = await topResp.text();
    assert.match(topText, /1,'=CMD Awake,Tycho/);
    assert.match(topText, /2,'\+Midnight Run,Khruangbin/);

    const summaryResp = await context.request.get(`${baseUrl}/api/spotify/export/summary`);
    assert.equal(summaryResp.status(), 200);
    assert.equal(summaryResp.headers()['cache-control'], 'private, no-store');
    const summaryData = JSON.parse(await summaryResp.text());
    assert.equal(summaryData.schema, 'spotify-library-summary.v1');
    assert.equal(summaryData.summary.topTrackCount, 3);

    // Clear filter restores all entries.
    await page.fill('#tasteFilter', '');
    assert.match(await page.locator('#tasteSummary').innerText(), /3 genres · 2 artists · 2 remembered notes/);

    const metrics = await page.evaluate(() => {
      const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
      const sels = ['#plFilter', '#spotifyExportCsv', '#spotifyExportTopCsv', '#spotifyExportJson', '#tasteFilter', '#spotifyExportNotesCsv', '#tasteEditBtn'];
      const boxes = sels.map((sel) => {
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
