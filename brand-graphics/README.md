# brand-graphics — Brand Graphics

1.4.10 adds owner-scoped render summary, filtering, and native attachment export:
- `GET`/`HEAD /api/brand-graphics/render-summary` reports owner-scoped done/failed counts, aspect/style breakdowns, byte totals, and duration totals (`status`, `aspect`, `brandStyle`, `q` filters; `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`).
- `GET`/`HEAD /api/brand-graphics/render-export?format=csv|json` downloads formula-neutralized RFC-4180 CSV or credential-free JSON attachments (`Content-Disposition: attachment`) bound in `authorization.yaml` under existing `[app.open, legacy.read]` permissions with zero role widening.
- Recorded work on `tools/review.html` mounts a DOM-only filter/summary/export toolbar (`#renderExportBar`) with `>= 44px` phone controls, zero object URLs, and full `?audience=family` isolation. Proven by `tests/render-export.test.mjs` and `tests/render-export-browser.test.mjs` (`1440x900` & `412x915` Chromium; Test Lab case `render-export`).

1.4.9 closes `MEDIA-BRAND-MOTION-001`:
- Upgrades the local `ffmpeg` renderer (`src-routes/render-ffmpeg.ts` / `routes/render-ffmpeg.js`) with ease-out kinetic slide-up card entrances, a stepped scene-progress accent bar across storyboard cards (preserving held scene plateaus), and a two-beat opening + closing brand callout motion graphic for single-scene briefs (`scenes: []`).
- Verified via `tests/render-output-acceptance.mjs --execute` (`state: "pass"`, `firstSceneHeld: true`) and `tests/render-motion-browser.test.mjs` (`1440x900` & `412x915` Chromium render/preview/download workflow with decoded RGB frame verification).

1.4.3 delivers tool parity (`CREATE-TOOL-BRAND-04`, `-05`, `-06`, `-07`):
- Replaces the legacy `cli` executor on `brand_graphic` with a real `api` executor on `POST /api/brand-graphics/renders` (held for approval) and adds read-only `brand-graphics-job-status` (`GET /api/brand-graphics/renders`). When no local renderer or worker is available, `POST /renders` returns `503 worker_unavailable` and queues nothing.
- Sends and records every form field — `title`, `sourceLink`, `voiceover`, and `music` (`none`, `clean-pulse`, `warm-ambient`, `broadcast-sting`) — on screen and in `brand_graphic`.
- Renders motion clips in the signed-in person's own brand kit (`brandStyle: "my-brand"`) with strict per-owner isolation or the Open Swarm look (`brandStyle: "oshal"`).
- Adds length (`5–60s`), aspect (`16:9`, `9:16`, `1:1`), and format (`mp4`) controls with real `ffmpeg` rendering stored under `OSHAL_PACKAGE_DATA_DIR` (`lastingStorage: true`), an in-app `<video controls>` preview player, and an owner-scoped **Download MP4** link (`/api/brand-graphics/renders/:id/download`).

1.4.2 updates person-facing tool labels and the Brand Graphics persona to name the product Open Swarm and retires the legacy voiceover pronunciation note; technical identifiers keep their forms.

1.4.0 makes the seven reference functions work (they were greyed "Not available yet" controls):

| Control | What it does | Limit |
|---|---|---|
| Templates (beside the build kinds) | Six prefilled briefs with storyboards; a choice opens as a new unsaved brief. | Nothing renders until Render. |
| Brand kit (under the brief) | Writes the person's Create brand kit (colors, fonts, voice, logo) into the brief the render reads. Without a saved kit it opens Create's Brand Kit; without Create it is not shown. | The render reads words: colors and mood steer it; a logo is a direction, not a placed image. |
| Comment (app row; ⋯ More on a phone) | Threads on the brief or a scene, replies, Resolve and Reopen, saved with the source (typed operations `add-comment`, `reply-comment`, `resolve-comment`, `remove-comment`, `replace-comments`). | Each comment change is one source revision (100 per source). Sources are personal, so comments are the owner's notes. |
| Download (app row, Recorded work rows) | Downloads a finished build's MP4 from Vids. | Shown only while Vids holds the file; on an installation where Vids keeps no exports the page says so. |
| Resize for other formats (⋯ More) | 16:9 renders here; 9:16 and 1:1 hand the brief to Video Studio with the format named first. | Choose the same Aspect in Video Studio. |
| Schedule or post (⋯ More) | Hands the brief to Switchboard Compose (offer `prepare-post`), which posts now or on its calendar after an explicit confirmation. | The rendered video is not attached by Switchboard. |
| Edit on canvas (a scene's ⋯) | Opens that scene on AI Office's canvas (offer `prepare-document`). | |

1.2.3 returns a fresh server-generated `requestKey` on every editing-contract read. Copy it unchanged for one new edit and retain the exact key and body for an uncertain retry. Edit tool schemas enforce the existing backend UUID rules before proposing an action. Contract responses remain private and uncached; saved models and authorization stay unchanged. Installed acceptance for this release is pending.


1.1.2 adds the family audience view (ADR-164 D6): the Home shell (Jarvis) opens this package's first surface, `GET /api/brand-graphics/review`, with `?audience=family`; the shared kit paints a card from the package's own home-summary (read-only, owner-scoped) with the cockpit escape and an in-frame link to the full page, refusals said and never filled in; without the audience the page runs unchanged. Proven by `tests/audience-view.test.cjs` (Test Lab case `audience-view`) and the store's `scripts/audience-views.browser.cjs` over `tests/audience-view.fixture.cjs`.

On-brand Open Swarm motion graphics: a specialist bot turns a short brief ("intro for
daily trade recap") into the validated electric brand intro look by driving
Google Vids (Veo + Voiceover + Music) on the operator's signed-in remote Chrome,
and returns the project URL.

Carved out of the OSHAL core repo 2026-07-17 (ADR-085 Wave 1 — the first Wave-1
carve, and the first packaged **CLI tool**: `brand_graphic`'s script ships in
`tools/` and is invoked via the manifest's `{packageDir}` token).

## Contents

| Piece | File |
|---|---|
| Manifest | `oshal-app.yaml` |
| Bot persona | `personas/brand-graphics.yaml` (agentId `b0110000-…-000000000001`) |
| CLI tool | `tools/oshal-brand.js` — enqueues a `kind: 'brand'` job to `/api/vids/jobs` |
| Review page | `routes/review.js` serves `tools/review.html` at `GET /api/brand-graphics/review` (the cockpit tile) |
| Home summary | `routes/home-summary.js` at `/api/brand-graphics/home-summary` |
| Readiness smoke | `routes/package-smoke.js` at `/api/brand-graphics/_smoke` (service auth) |

No migrations, no schedules, no theme CSS. The cockpit tile opens this package's own review page.

## Dependencies

- **vids** (`dependencies.apps: [vids]`) — the `/api/vids` API + the
  `@oshal/vids-operator` worker do the actual rendering. vids is framework-resident
  today; the resolver satisfies the dependency from core until vids itself carves.

## Install

```bash
node scripts/oshal-app.js install brand-graphics
```

Ships `status: inactive` (parity with how it lived in core). Toggle it active once
a Vids worker is registered and signed in: the operator's
`PATCH /api/swarm/apps/brand-graphics/toggle` with `{"active": true}`, a choice that survives
reloads and restarts. The brand look + Veo filter-safe rules
are documented with the vids-operator package (`BRAND-THEME.md` in the framework).

The package has no authorization catalog, so a person needs `@app-admin` on `brand-graphics`
(granted on `/access`). Without it the tile is locked, the review page answers 403, and a turn
with the brand specialist is refused with `authorization_app_admin_required`.

Since Create 1.9.6, Brand Graphics is also one of Create's studios: the Studios rail, a Home card,
the **Brand intro clip** quick start and **Create → Video**. Each opens this package's review page.
On one installation (2026-10-06) the package was turned on, and the brand specialist answered
the operator's chat on the fleet default (`antigravity-cli`).

<!-- oshal-rating:start -->
## Models and requirements

Generated from this package's `rating:` block by `node scripts/ai-usage-ledger.mjs --write`; do not edit by hand.
The rules behind each field are in the store root `AI-USAGE-LEDGER.md` and core ADR-170.

Container memory, MiB low / high: **32 / 128 (declared)**.

| Feature | Unit | Tier | Generation | Degrade | Tokens per unit | Models verified |
|---|---|---|---|---|---|---|
| brand-graphic | brand motion graphic | T2 | hosted | disable | not yet measured | none recorded |
<!-- oshal-rating:end -->

## Editable source workspace

The shared editor keeps navigation, the open source, selectable objects, Properties and the AI partner in the same layout. Changes use this package’s owned operations and current permissions. A saved source is separate from generated or published output.

Save source and Saved source projects persist the brief, build mode, source link and ordered storyboard scenes with stable IDs. Select a scene to change its title, text and duration; add, duplicate, delete and reorder scenes, with local undo/redo. Server revisions are immutable and compare-and-swap; Reload saved resolves an explicit choice between a browser draft and newer saved source.

Routes /source-projects, /source-projects/contract and /source-projects/:id/edits serve both UI and declared source tools. Source operations preserve the legacy @app-admin requirement, freshly recheck the original principal, and never render or publish. The AI pane uses the brand-graphics bot and native held approval cards. Connected document/episode workflows receive a separate bounded text draft; scene objects remain in this source. Rendering uses the actual Vids worker, including scene text/timing when the complete brief fits its 2,000-character contract.
