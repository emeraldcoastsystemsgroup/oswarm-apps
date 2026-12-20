# Spotify — OSHAL app package

1.1.3 adds the company audience view beside the family one (ADR-164 D6): Studio, Orbit and Commons (the Business shells) open this package's first surface with `?audience=company`, and the shared kit paints the same account-scoped card in the company grammar; the reads and the model are unchanged. Proven by `tests/audience-view.test.cjs` (Test Lab case `audience-view`) and the store's `scripts/audience-views.browser.cjs` over `tests/audience-view.fixture.cjs`, which expects the same card under both audiences.

AI music concierge, carved out of OSHAL core 2026-07-18 (ADR-085 Wave 2 carve #2 — the
first packaged `service-or-oidc` route mount).

Search the listener's Spotify, see what's playing and their playlists, get
recommendations from their taste, and build playlists on their own account (the
build-playlist tool is approval-gated). Playback is a deep-link handoff into the
listener's own Spotify app — no password or payment ever touches OSHAL.

## Shape

- `oshal-app.yaml` — manifest: one `service-or-oidc` route mount (`/api/spotify` — bots
  call it with the service secret + trusted sub, humans via OIDC), five route-backed
  framework tools (music-search, now-playing, list-playlists, build-playlist
  approval-gated, spotify-accounts), `guestTier: blocked` request,
  `connectors: [spotify]`, ticketType `spotify` + concierge workflow. **No bots** — see
  below.
- `src-routes/spotify-routes.ts` — the surface + API (compiled to `routes/` by
  `oshal-app build`). Serves the surface from this package's `tools/` via
  `ctx.appPackageDir`; lazy-creates the four `spotify_*` tables with owner RLS at the
  chokepoint; resolves service callers through `getTrustedServiceUserSub`.
- `spotify-client` is NOT vendored — it stays in the framework (`@/app/routes/spotify-client`)
  because the platform spotify connector runtime imports it (shared-slice rule); the packaged
  routes resolve it from the running dist like the concierge helpers.
- `tools/spotify-app.html` — the Music surface.
- `migrations/046-spotify-platform.sql` — idempotent belt-and-braces for the same four
  tables (safe on DBs where the old core migration already ran). 047 (bot seed) stays
  core with the bot.
- `tests/spotify-envelope.spec.ts` — the spotify-owned pure-logic specs (envelope parse,
  track normalization), moved from core at the carve.

## The bot stays in the framework (ADR-093 interim)

`spotify-concierge` (`b00a0000-0000-0000-0000-000000000001`) is a REAL bot-node: its own
compose container (`spotify-bot`), blocks in both framework registries, worker +
foundation personas, and the `spotifyToolKit.js` / `scripts/oshal-spotify.js` tool chain.
That quadruple is the operator-applied first-party fragment and does not ship in this
package. `workflow.workerBot: spotify-concierge` resolves against the framework's static
registry; the packaged `/chat` route reaches the same bot through `ctx.orchestrator`.

## The Music Concierge is the one chat window (1.1.9)

The Music Concierge box under the tracks and playlists holds the kernel's one chat window
(`spotify-concierge`, `/shared/ui/js/jarvis-chat-frame.js`), the same window every concierge is: its
model menu, New conversation, Recent conversations, Files, Tap to talk and Keep trying. Before each
turn it is told what the screen shows (`context.screen_state`): what is playing, the tracks shown with
their URIs, the tracks picked for a playlist and its name, and the playlists. The page draws no chat of
its own and no longer calls `POST /api/spotify/chat`, which stays for its callers.

What that route did for the page is the concierge's tools: `music-search`, `now-playing`,
`list-playlists`, `build-playlist` (an approval card; an approved playlist reloads Your playlists) and
`spotify-accounts`, plus three new ones: `top-tracks`, `read-music-taste` (`GET /notes`: the listener's
remembered notes and the profile's favorite genres and artists) and `remember-music-taste`
(`POST /notes`: keeps a taste the listener states, grounded in their own words, once). A plan-music
draft goes into the window's message box. A track's + (pick for a playlist) now sits above its
artwork, which took every press before. Needs a kernel with `/shared/ui/js/jarvis-chat-frame.js`
(00c62f98 or later). Guards: `tests/spotify-one-chat-window.test.cjs` (Chromium at 1440x900 and
412x915 over the compiled routes and a kernel platform export) and `tests/spotify-tools.test.cjs`.

Spotify 1.1.1 loads the shared theme bootstrap (`/shared/ui/css/surface-themes.css` + `/shared/ui/js/surface-theme.js`) in `tools/spotify-app.html` and derives its palette from the framework tokens with the previous colors as fallbacks, so the surface follows the operator's chosen cockpit or experience skin whether embedded or opened standalone. No route, data or permission change.

## Taste profile editor & read-only library exports (1.2.0)

- **Live playlist filter & native CSV export:** Filter **Your playlists** in real time (`#plFilter`) and download the visible playlists as a formula-safe RFC 4180 attachment via `GET /api/spotify/export/playlists.csv` (optional `?q=` filter; non-`open.spotify.com` links are omitted).
- **Your music taste editor & JSON export:** Inspect saved favorite genres, favorite artists, and remembered concierge notes right on the Music surface (`GET /api/spotify/notes`), edit genres/artists inline (`POST /api/spotify/profile`), and download a strictly allowlisted, credential-free library snapshot via `GET /api/spotify/export/library.json`.
- **Guard:** `tests/spotify-taste-export-browser.test.cjs` (unit, compiled-route, and headless Chromium at `1440x900` and `412x915`).

## Owner-scoped library summary, Top Tracks CSV & filtered Taste CSV (1.2.1)

- **Taste search & offline Taste Notes CSV:** Filter saved genres, favorite artists, and remembered concierge notes live (`#tasteFilter`, `#tasteSummary`) and export matching rows as formula-safe RFC 4180 CSV via `GET`/`HEAD /api/spotify/export/notes.csv` (works even while Spotify is disconnected).
- **Filtered Top Tracks CSV & owner-scoped summary:** Export ranked top tracks via `GET`/`HEAD /api/spotify/export/top-tracks.csv` (optional `?q=` and `?explicit=all|clean|explicit`, allowlisted `open.spotify.com` links only) and read owner-scoped library/taste counts via `GET`/`HEAD /api/spotify/export/summary`.
- **Hardened read-only headers:** All summary and attachment export routes emit `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`, explicit `Content-Length`, `HEAD` support, and reject all six caller identity override headers (`x-user-id`, `x-user-sub`, `x-tenant-id`, `x-forwarded-user`, `x-remote-user`, `x-auth-user`).
- **Guard:** `tests/spotify-summary-exports-browser.test.cjs` (unit, compiled-route `GET`/`HEAD`, and headless Chromium at `1440x900` and `412x915`).

<!-- oshal-rating:start -->
## Models and requirements

Generated from this package's `rating:` block by `node scripts/ai-usage-ledger.mjs --write`; do not edit by hand.
The rules behind each field are in the store root `AI-USAGE-LEDGER.md` and core ADR-170.

Container memory, MiB low / high: **64 / 256 (declared)**.

| Feature | Unit | Tier | Generation | Degrade | Tokens per unit | Models verified |
|---|---|---|---|---|---|---|
| music-concierge-chat | concierge chat turn | T2 | none | disable | not yet measured | none recorded |
| spotify-ticket | music request ticket | T4 | none | disable | not yet measured | none recorded |
<!-- oshal-rating:end -->
