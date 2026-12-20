# Creative Studio (creative-studio) — OSHAL app package

1.5.8 adds an owner-scoped Saved source projects summary & storyboard export slice: `GET /api/creative-studio/source-projects/summary` (backed by read-only concierge tool `creative-studio-source-summary`) and native `GET`/`HEAD` attachment downloads for `/source-projects/export.json` (credential-free UTF-8 JSON), `/source-projects/export.csv` (formula-safe RFC-4180 CSV), and `/source-projects/export.md` (plain Markdown storyboard digest), all with strict allowlisted query validation (`aspectRatio`, `q`, `limit`), `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`, exact `Content-Length`, and explicit `authorization.yaml` bindings (`31/256`). The review workspace adds a keyboard `.skip-link` to `#briefPanel` plus a pure-DOM Saved source projects toolbar (`#sourceLibraryToolbar`) with live summary counts, clickable aspect-ratio filter chips, live search + Clear/Escape reset, and native export links (`>= 44px` phone touch targets, zero `innerHTML`, zero `URL.createObjectURL`). Proven by `tests/source-export.test.mjs` and `tests/source-export-browser.test.mjs` (`1440x900` & `412x915`, Test Lab cases `source-export` and `source-export-browser`).

1.5.7 closes tool-parity item `CREATE-TOOL-CREATIVE-STUDIO-07` (**A finished story can be edited**): adds **Edit in Video Studio** on recorded stories (`POST /api/creative-studio/stories/jobs/:id/video-package`, `GET /api/creative-studio/stories/jobs/:id/video-package/clip.mp4`, and concierge tool `creative_prepare_video_edit`) rendering a clean 30 fps H.264/AAC MP4 within Video Studio's clip bounds and creating a validated Video Studio project (`POST /api/video/editor/media`, `POST /api/video/editor/projects`) with each story scene as a separate timeline clip segment (`s1..sN`) and captions as editable text cues (`c1..cN`) whenever captions are enabled. Proven against Video Studio's live `validateTimeline()` validator, FFmpeg/`ffprobe`, PostgreSQL 16 forced RLS, and Chromium (`1440x900` & `412x915`) by `tests/story-video-handoff.test.mjs` (Test Lab case `story-video-handoff`).

1.5.6 closes tool-parity items `CREATE-TOOL-CREATIVE-STUDIO-06` and `CREATE-TOOL-CREATIVE-STUDIO-08`: adds **Review scenes before rendering** staging (`reviewBeforeRender: true` on `POST /stories/produce` and `POST /stories/next`, `#reviewStoryDraftBtn`, per-card **Review scenes**, `#storyReviewPanel` scene title/narration/duration editing with **Save scene edits**, and explicit **Approve & start render** via `POST /api/creative-studio/stories/jobs/:id/approve` and concierge tool `creative_approve_story`) plus **Voice, Captions, Background music, and Language** choices across the story form (`#customStoryVoice`, `#customStoryCaptions`, `#customStoryMusic`, `#customStoryLanguage`), concierge tools, editable `source-model.mjs` (`productionOptions` + `set-production-options`), worker dispatch, and FFmpeg storyboard MP4 builds (caption overlay, synthesized AAC music track, localized labels, and ISO 639-2 metadata). Proven by `tests/review-and-options.test.mjs` (Test Lab case `review-and-options`).

1.5.2 delivers story production tool parity (`CREATE-TOOL-CREATIVE-STUDIO-01`..`-05`): replaces legacy CLI story tools with real route-backed `/api/creative-studio/stories/*` API tools (`creative-studio-library`, `creative_list`, `creative_produce_next`, `creative_produce`), adds **Make the next story**, a browsable **Story library** with `"Made"` / `"Not made yet"` badges and Choose/Produce actions, and a **Custom story** form (title, script, scene count `1..12`, shape `16:9`/`9:16`/`1:1`) on `/api/creative-studio/review`, and aligns every persona in `personas/` strictly to declared route-backed API tools.

1.3.4 returns a fresh server-generated `requestKey` on every editing-contract read. Copy it unchanged for one new edit and retain the exact key and body for an uncertain retry. Edit tool schemas enforce the existing backend UUID rules before proposing an action. Contract responses remain private and uncached; saved models and authorization stay unchanged. Installed acceptance for this release is pending.


1.3.3 keeps source editing independent of Vids. The existing `creative-story`
workflow now belongs to this package's distinct `creative-producer` coordinator,
using the existing admin-only production permission and tool approval modes.
The `story-editor` concierge and its source grants are unchanged. Vids remains
optional; rendering still requires its own authorization and an available worker.

1.2.3 adds the company audience view beside the family one (ADR-164 D6): Studio, Orbit and Commons (the Business shells) open this package's first surface with `?audience=company`, and the shared kit paints the same account-scoped card in the company grammar; the reads and the model are unchanged. Proven by `tests/audience-view.test.cjs` (Test Lab case `audience-view`) and the store's `scripts/audience-views.browser.cjs` over `tests/audience-view.fixture.cjs`, which expects the same card under both audiences.

The creative bot that just cycles: it produces short, kid-safe videos from a
rotating public-domain library (Aesop fables, classic fairytales, famous
sayings/idioms), animating each ~100-word story across ~10 continuous Google Vids
scenes via the EXTEND button (ADR-080), downloading the finished MP4, and saving
it to the content folder + the operator's Google Drive. The **vids-operator** worker
continues to own the content library and rendering. Creative Studio's own
**creative-producer** coordinates `creative-story` tickets (manual or
scheduled through `workflow:creative-story`). The existing production tools
dispatch `content.next` or `content.produce` to the registered remote Vids worker.

Carved out of OSHAL core 2026-07-19 (ADR-085 Wave 3, "skill with a surface" —
this app never had a route of its own):

- **In this package:** the app manifest (ticketType `creative-story` + the graph
  workflow), the three `creative_*` CLI tools, the Creative Studio ribbon tile
  (the review and editable brief at `/api/creative-studio/review`), the source-editing
  concierge and the distinct production-coordinator persona.
- **Stays in the OSHAL kernel:** the SHARED **vids-operator remote-client desktop
  worker** (`packages/oshal-vids-operator` → `npx oshal-vids worker`) with its
  registry entries in BOTH `swarm-bot-registry` blocks (all four vids-family apps
  reference it), `scripts/oshal-vids.js` (the CLI the `creative_*` tools shell
  to), and the ADR-080 Extend-story content library + production engine (it lives
  in the desktop worker package's `content.*` tools).
- **Owned by the optional `vids` app:** the `/api/vids` dispatch
  surface + the `vids_jobs` ledger (migration 059) this app's tile reads.

## Surfaces

| Tile | URL | What |
|---|---|---|
| Creative Studio / Create Stories | `/api/creative-studio/review` | Recorded work and an editable next brief, with connected draft actions and a link to Vids Studio |

## Install

```bash
node scripts/oshal-app.js install creative-studio
```

The package owns its review, Home summary and readiness routes; it adds no migrations.
Source editing does not require the optional Vids integration. Production requires
the `vids` app, the caller's destination authorization and a running Vids worker
on a machine with a screen:

```bash
npx @oshal/vids-operator chrome   # debug Chrome on a dedicated profile
npx oshal-vids worker             # register with the swarm + poll for jobs
```

## Cycle it

Create a Redis-backed schedule whose `taskType` is `workflow:creative-story`
(e.g. cron `0 */6 * * *`) — every fire creates an auto-started `creative-story`
ticket that produces the next unproduced story in the rotation.

## Stories appearance and verification

Version **1.2.1** makes the existing Stories review page follow the shared portal
palette, including live changes, standalone tabs and Create's optional Application
colors. Its recorded-work controls and unsent brief stay in the same document.
The page's business script, routes and production workflow are unchanged.

Run from the public application checkout with a core checkout containing installed
Express, Playwright and Chromium dependencies. `OSHAL_CORE_ROOT` can name that core
checkout; otherwise the fixture looks for sibling `oshal`. The optional Create
skin check also needs sibling `create/ui/create.css` from this store.

```bash
node --test creative-studio/tests/browser/creative-theme-proof.mjs
```

Seven actual-page Chromium tests cover all twelve palettes, text contrast, retained
drafts, real shared handoff code, cross-tab changes and mobile/laptop layouts.
Only synthetic records and ephemeral local HTTP are used; all external requests
and business mutations are rejected. This is source/browser proof, not installed
provider or production acceptance. The [Lab catalog](tests/test-lab.yaml) registers
the browser suite with its explicit prerequisites and retains the existing safe
readiness smoke. Unavailable browser prerequisites remain pending.

## Family audience view (1.2.2)

The Home shell opens the review page as `/api/creative-studio/review?audience=family`
(ADR-164 D6). The shared kit (`/shared/ui/js/app-view.js`, loaded right after the theme
bootstrap) paints the signed-in account's own story videos in plain words: how many are waiting
or being made (one count: the route counts queued and running stories together, so the view
never calls a queued story "being made"), finished in the last five days and not finished (all
time), when the newest one last changed, a title that names the account's state, and the newest
three stories as tiles with where each one stands ("Waiting its turn", "Being made now", "Finished", "Did not finish").
On open it makes exactly one read, `GET /home-summary`, under the caller's session: no
connected-actions plan, no handoff listener, no write, and it never starts or produces a story.
The one action and the escape open Creative Studio in the cockpit. Signed out, refused, a count
the route could not check, every source failed and an unreachable server are each named. Any
other request runs the full page unchanged; its module script is gated on the kit's decision,
so nothing but the view's own read runs behind a view.

```bash
node --test creative-studio/tests/audience-view.test.cjs
OSHAL_FRAMEWORK=<core checkout> node scripts/audience-views.browser.cjs creative-studio
```

The first runs from the store root with no browser: the static kit contract and the view's
behaviour over the package's real home-summary route (only `express` stubbed, a stub pool). The
second drives `tests/audience-view.fixture.cjs` over the real page and the real kit in headless
Chromium. The first is registered as the `audience-view` case of the Lab catalog.

<!-- oshal-rating:start -->
## Models and requirements

Generated from this package's `rating:` block by `node scripts/ai-usage-ledger.mjs --write`; do not edit by hand.
The rules behind each field are in the store root `AI-USAGE-LEDGER.md` and core ADR-170.

Container memory, MiB low / high: **32 / 128 (declared)**.

| Feature | Unit | Tier | Generation | Degrade | Tokens per unit | Models verified |
|---|---|---|---|---|---|---|
| story-video | story video | T2 | hosted | disable | not yet measured | none recorded |
<!-- oshal-rating:end -->

## Editable source workspace

The shared editor keeps navigation, the open source, selectable objects, Properties and the AI partner in the same layout. Changes use this package’s owned operations and current permissions. A saved source is separate from generated or published output.

Save source and Saved source projects persist the brief, source link and ordered storyboard scenes with stable IDs. Select a scene to edit its title, text and duration; add, duplicate, remove or reorder scenes and undo/redo local changes. Saved revisions are immutable, with compare-and-swap conflict handling.

The package owns a distinct story-editor bot and source contract/read/edit tools. The AI pane saves actual source and uses native approval cards; concurrent local changes stay in the browser. Routes /source-projects, /source-projects/contract and /source-projects/:id/edits retain legacy @app-admin admission and recheck the same original principal. The Vids generation worker remains the declared separate dependency. Connected episode/document actions open a separate text draft within the 2,000-character receiving contract; they do not claim to transfer the original scene objects.
