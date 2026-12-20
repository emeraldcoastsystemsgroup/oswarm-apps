# CAD Studio

0.5.24 hardens **CAD Model Portfolio & Parametric Tree Exports** and keyboard accessibility: strict query key allowlists and array-param rejection (`400`), deterministic portfolio sorting (`updated_desc`, `updated_asc`, `title_asc`, `features_desc`, `revisions_desc`, `volume_desc`) synced between `#cadModelSort` and attachment links, allowlisted owner-free JSON exports (`GET/HEAD /api/cad-studio/models/export.json` and `GET/HEAD /api/cad-studio/models/:modelId/export.json` with `featuresByType` breakdown), `Cache-Control: private, no-store` + `X-Content-Type-Options: nosniff`, global `[hidden]`, keyboard skip link to `#cad-workspace`, and `:focus-visible` outlines. Proven by `tests/model-export.test.cjs` and `tests/model-export-browser.test.cjs` (`1440×900` & `412×915` Chromium).

0.5.23 adds owner-scoped **Model Portfolio Summary & Formula-Safe CSV Exports** (`src-routes/model-export.ts`, `GET/HEAD /api/cad-studio/models/summary`, `GET/HEAD /api/cad-studio/models/export.csv`, `GET/HEAD /api/cad-studio/models/:modelId/features/export.csv`, and the DOM-only parts filter/export toolbar at `/api/cad-studio/assets/cad-export-ui.mjs`). Proven by `tests/model-export.test.cjs` and `tests/model-export-browser.test.cjs` (`1440×900` & `412×915` Chromium).

0.5.22 completes **CAD-10** (`scan-to-print/CAD-PLAN.md`, review, analysis & release): adds `src-routes/review-analysis.ts` (`GET /api/cad-studio/models/:id/review`, `POST /models/:id/review/compare`, `POST /models/:id/review/analyze`, `POST /models/:id/review/release`) and the DOM-only **Review & analysis** sheet (`Part ▾ → Review & analysis…`, `tools/cad-review-ui.js`). Supports multi-candidate mass/volume/extents comparison, scan-reference axis-extent deviation reporting (`surfacePointCloudRmsMeasured: false`), a validated prismatic Euler-Bernoulli / axial structural screening adapter (`euler-bernoulli-screen-v1`, `fullFeaClaimed: false`) recording materials (`PLA`, `PETG`, `ABS`, `PA12`, `6061-T6`, `304 SS`), loads, boundary conditions, safety factors, and SHA-256 solver evidence digests (refusing unknown adapters with `400 unsupported_analysis_adapter`), confirm-gated explicit revision release (`428` without confirm, `409` when screening fails), and declared ADR-139 artifact compatibility with Aero Lab, Ocean Lab, and Embodied Swarm (`directRuntimeImport: false`). Proven by `tests/cad10-review-analysis.test.js` and `tests/cad10-review-analysis-browser.test.cjs` (`1440×900` & `412×915` Chromium).

0.5.21 completes **CAD-09** (`scan-to-print/CAD-PLAN.md`, assemblies & dimensioned drawings): adds `src-routes/assemblies-drawings.ts` (`GET/PUT /api/cad-studio/models/:id/assembly`, `GET /api/cad-studio/models/:id/assembly/drawing.svg`, `POST /api/cad-studio/models/:id/assembly/release`) and the zero-`innerHTML` **Assembly & drawing** sheet (`Part ▾ → Assembly & drawing…`, `tools/cad-assembly-ui.js`). Supports revision-pinned part instances (`1..32`), `coincident-face`, `concentric-axis`, and `clearance-gap` mate constraints with pairwise interference detection, unified revision-pinned assembly BOM, third-angle dimensioned & toleranced SVG drawings (`ISO 2768-f/m/c` or custom linear tolerances, title block, BOM, and constraint verification table), and confirm-gated released assembly export (`428` without confirm, `409` on unsatisfied constraints or interference). Proven by `tests/cad09-assemblies-drawings.test.js` and `tests/cad09-assemblies-drawings-browser.test.cjs` (`1440×900` & `412×915` Chromium).

0.5.20 completes **CAD-04** (`scan-to-print/CAD-PLAN.md`, scan-assisted reference modeling): adds `src-routes/scan-reference.ts` (`POST /api/cad-studio/models/from-scan-reference` and `POST /api/cad-studio/models/:id/scan-reference/resize`) and the zero-`innerHTML` **Reference scan** sheet (`Part ▾ → Reference scan…`, `tools/cad-scan-ref-ui.js`). Imports CAD-01 artifacts from Scan to Print (`GET /api/scan-to-print/artifacts`) with `mm` unit enforcement, orientation/alignment controls, automatic nominal-vs-actual dimension conflict detection, and a fail-closed `409 scan_conflict_review_required` gate until reviewed; creates an editable parametric part alongside preserved immutable scan provenance (`nominalMm`, `actualMeshMm`, `revisionTag`, `manufacturingAccuracyClaimed: false`); and supports explicit structured axis resizing (e.g. `80 × 40 × 30 mm`) with independent STL/STEP bounding-box verification within `0.05 mm` tolerance. Proven by `tests/cad04-scan-reference.test.js` and `tests/cad04-scan-reference-browser.test.cjs` (`1440×900` & `412×915` Chromium).

0.5.19 closes Circuit Lab **BACKLOG B13** (with `circuit-lab` `0.9.13`): reads `circuit-lab:bought-parts-catalog` natively via `package.data.read` (`intent.run`, with fail-closed sibling fallback outside the native sandbox), adds owner-scoped Bill of Materials routes (`GET /bought-catalog`, `GET /models/:id/bom`, `POST/DELETE /models/:id/bom/bought`, `POST/GET /models/:id/bom/bought/:partId/step` in `src-routes/bought-bom.ts`), validates person-downloaded `ISO-10303-21` STEP attachments, and renders a unified printed+bought **Bill of materials** sheet (`Part ▾ → Bill of materials…`, `tools/cad-bom-ui.js`) while explicitly keeping automated McMaster-Carr API retrieval off. Proven by `tests/b13-bought-bom.test.js` and `tests/b13-bought-bom-browser.test.cjs` (`1440×900` & `412×915` Chromium).

0.2.4 makes the engine build on arm64 as well as x86_64: CadQuery 2.5.2 needed cadquery-ocp 7.7.x, which publishes no linux/aarch64 wheel, so the engine container could not be built on an arm64 box (a DGX Spark). The pins move to CadQuery 2.8.0 on cadquery-ocp 7.9.3.1.1 (OCCT 7.9), which publish both. The worker suite (`engine/tests/test_cad_worker.py`, 28 cases) passes on the new kernel, and the STEP header pin already matched any translator version. CadQuery 2.8 also brings VTK and trame, so the image is about 2.1 GB. The engine build hash changes: re-run `engine/install-engine.sh` after updating.

0.2.3 adds the family audience view beside the company one (ADR-164 D6): Jarvis (the Home shell) opens this package's first surface with `?audience=family`, and the shared kit paints the same account-scoped card in the family grammar; the reads and the model are unchanged. Proven by `tests/audience-view.test.cjs` (Test Lab case `audience-view`) and the store's `scripts/audience-views.browser.cjs` over `tests/audience-view.fixture.cjs`, which expects the same card under both audiences.

A real CAD kernel — Open CASCADE Technology (OCCT) through CadQuery — that the swarm can **drive**.
A part is a **base** plus an **ordered feature list**; every change replays the list on the kernel
and re-exports **STEP** (real CAD geometry), **STL** (for printing), four **hidden-line drawing
views** and a **report** (extents, volume, mass at a density, validity). The person edits in the
studio, the right-rail concierge edits by talking, and any MCP client edits through the same
route-backed tools — one model, one history, iterated.

The kernel runs in the package's **own container** (`engine/`, the aero-lab shape); the api verifies
the container's engine build hash before the first request, so a stale container answers with the
install command instead of a wrong model.

## Use it

Version 0.1.1 uses the core's shared STL preview. Upgrade core first so
`/shared/ui/js/stl-viewer.js` exposes `OSHALStlViewer.apiVersion === 1`, then
install this package. A missing or incompatible shared viewer produces an
explicit update error. The small package adapter preserves the existing studio
interface; the kernel and model history remain package-owned. This preview-only
update does not change the engine build hash or require an engine rebuild.

From the core checkout, `npm run test:shared-stl-viewer` tests both CAD and Scan
pages with real Chromium/WebGL and synthetic HTTP responses. It proves shader
compilation, drawing and viewer lifecycle, separately from the kernel tests below.

Open `/cockpit/?app=cad-studio`.

1. **New part or Start from template** — start from a plain box, pick a **Practical part template**
   (`Part ▾ → Start from template…`: **Mounting plate**, **L-Bracket**, **Spacer / Bushing**, or
   **Enclosure box**, each with geometric wall/diameter/spacing constraint checks that compile into
   editable bounded features), open a Scan to Print job's outlines, or send an STL here from
   anywhere in the swarm (ADR-139 "Open in CAD Studio").
2. **Add features** in the right rail — the form is generated from the contract the server
   enforces: hole, boss, box-add, box-cut (pocket / slot), sketch-extrude, revolve, sweep and loft
   (each add or cut), fillet, chamfer, shell, cut-plane, scale, mirror, rotate, translate, ISO metric
   `thread` (external boss or internal hole by nominal diameter and pitch), and embossed/debossed
   `text` (rendered with the bundled SIL OFL 1.1 `engine/fonts/LiberationSans-Regular.ttf` font;
   licence in `engine/fonts/LICENSE.txt`). Every add / edit / disable / move /
   remove **rebuilds the part** and produces a new **revision**. A feature the kernel refuses (a
   fillet radius larger than the edge allows) is shown **skipped with the kernel's reason** — the
   part stays buildable; fix the number. A feature that takes longer than the per-feature budget
   (60 s unless the part's settings say otherwise) is refused the same way; **Stop rebuild**
   halts a rebuild that is running and the part stays at its last good revision.
3. **Or talk** — "put a 6 mm hole 10 mm from the left edge and round the vertical edges 2 mm".
   The designer calls the same tools; the studio refreshes as it works.
4. **Read the report** — extents, volume, mass at the density you set, faces / edges / validity,
   centre of mass — from the kernel, not an estimate.
5. **Download** STEP, STL, the four views (front, top, right, isometric), the report. **Restore**
   any revision to undo.

Printing stays in Scan to Print behind its explicit confirmation: download the STL and send it
from there.

## The frame and the contract (the same words the bot reads)

Millimetres, right-handed, **Z up**; the footprint is centred on X = Y = 0, the part rests on
Z = 0, the front faces −Y. "10 mm from the left edge" of a 60 mm wide part is X = −20. The full
contract — every feature's parameters, units, ranges, the edge / face selectors, the rules — is
published by `GET /api/cad-studio/capabilities` and asserted against the engine by spec. See
docs/ARCHITECTURE.md.

Determinism: same base + same list → same STEP and STL bytes (the STEP header's clock and
per-session counter are pinned).

## The engine container

The oshal api image is Alpine and cannot host the OCCT wheels, so the kernel runs in a container
built **locally from upstream** (`python:3.11-slim-bookworm` + the PyPI pins in
`engine/requirements.txt` / `requirements-lock.txt`; nothing third-party is committed and the
image is never published). After installing or updating cad-studio, run once from the host — the
studio's engine-down banner prints this exact command:

```sh
docker exec <api-container> sh /app/workspace-shared/deployed-apps/cad-studio/engine/install-engine.sh
```

It builds `oshal-cad-studio-engine:local`, starts it on the stack network (its own compose project
`oshal-cad-studio-engine`, alias `cad-studio-engine`, no host port, read-only root, all
capabilities dropped, 3 GB memory cap) and runs a real-kernel self-test. Transport: the api holds
one persistent TCP connection to the bridge (`cad-studio-engine:7412`, override with
`CAD_STUDIO_ENGINE_ADDR`); one connection owns one worker process, requests are serialised, a
timeout kills the worker by closing the socket, and the first line is a hello with the engine
build hash the api checks against this package's `engine/` tree.

Licences PyPI publishes for the pins: CadQuery Apache-2.0, cadquery-ocp Apache-2.0 (the OCCT kernel it
bundles is LGPL-2.1), casadi LGPL-3.0, numpy BSD, ezdxf MIT, nlopt MIT, VTK BSD, trame Apache-2.0, numba
BSD, llvmlite BSD-2-Clause / Apache-2.0 with the LLVM exception, matplotlib PSF, pillow MIT-CMU, aiohttp
Apache-2.0 / MIT, the rest MIT / BSD / Apache-2.0.

## Layout

```
oshal-app.yaml            manifest — one mount, one bot, nine route-backed tools, one ribbon tile
src-routes/               TypeScript sources
  cad-studio-routes.ts    the mounted factory: surface, assets, /capabilities, one engine client
  model-routes.ts         models, features, rebuild, restore, artifacts, mesh base upload
  rebuild-service.ts      one rebuild: engine round-trip → exports → revision (per-model lock)
  feature-contract.ts     the contract (mirrors engine/cad_worker.py) — validation + description
  engine-client.ts        persistent TCP client to the bridge (hello / build hash / timeouts)
  engine-build-hash.ts    the build hash, computed exactly as the bridge computes it
  model-store.ts          every SQL statement, owner-scoped
  data-dir.ts             artifact layout <root>/<sha(sub)>/<modelId>/<revision>/
  home-summary.ts         ADR-145 Home tile (import-free)
  package-smoke.ts        canonical CORE-05 readiness probe
routes/                   compiled CommonJS (committed; the manifest points here)
engine/                   the kernel worker (cad_worker.py), its real-kernel tests, and the
                          container (Dockerfile, compose, TCP bridge, installer)
tools/                    the surface (cad-studio.html + .js) and the WebGL STL viewer (-gl.js)
personas/                 the designer concierge (package copy for the registrar)
migrations/               001 — models, revisions + owner RLS
docs/                     ARCHITECTURE.md (the contract)
tests/                    contract-features, engine-client (dependency-free), routes.core (framework-coupled)
```

## Configuration (all optional)

| Variable | Meaning |
|---|---|
| `CAD_STUDIO_ENGINE_ADDR` | Bridge address. Default `cad-studio-engine:7412`. |
| `CAD_STUDIO_DATA_DIR` | Artifact root. Default `<shared workspace root>/cad-studio`. |
| `OSHAL_API_CONTAINER` | Names the api container in the printed install command (falls back to the hostname). |
| `CAD_ENGINE_MEM_LIMIT` | Engine container memory cap for the installer. Default `3g`. |

## Test

The manifest activates six Test Lab cases, including metadata readiness. The
contract suite requires Python 3 for its cross-language build-hash comparison;
the engine-client suite needs only Node. The HTTP suite requires a framework
checkout and uses temporary files and a fake engine bridge. The real-kernel
Python suite declares an external runner and its engine-container prerequisite;
registration does not make that runner available or claim the suite has run.
The browser lifecycle suite also needs the framework checkout and Chromium. It
loads the actual editor and shared STL renderer with synthetic HTTP responses;
it proves current part/revision selection and retention of newer feature input,
separately from kernel or manufacturing acceptance.

```bash
cd c:/Projects/oswarm-apps/cad-studio
node --test "tests/*-*.test.js"                                         # Node + Python 3; no npm/framework install, runs in store-ci
OSHAL_CORE_DIR=/path/to/oshal node --test tests/routes.core.test.js  # framework-coupled (express/multer) + fake bridge
OSHAL_CORE_DIR=/path/to/oshal node --test tests/surface-lifecycle.core.spec.mjs  # actual page/WebGL + synthetic HTTP
docker run --rm -v "$PWD/engine:/engine:ro" oshal-cad-studio-engine:local sh -c 'cd /engine && python -m unittest discover -s tests'  # real kernel
```

Load-bearing specs:

- `contract-features.test.js` — the contract names exactly the engine's bases, features and
  selectors; a typo'd parameter is refused naming the field; the Node build hash equals the
  bridge's Python build hash.
- `engine-client.test.js` — the transport against a fake bridge: stale build hash → the install
  command, timeout kills and reconnects, a dropped bridge fails the queue.
- `routes.core.test.js` — the HTTP surface end to end with the real engine client and a fake
  bridge: revisions per edit, refusals with reasons, owner scoping, artifacts by revision, 503
  naming the install command when the bridge is gone.
- `surface-lifecycle.core.spec.mjs` — held detail, STL headers/body, rebuild,
  polling, revision-list and deletion responses cannot replace another part or
  retired revision; late feature submission retains newer manual form input.
- `engine/tests/test_cad_worker.py` — the real kernel: every base and feature to analytic
  volumes, refused features skipped with reasons, STEP byte-stable, mesh sewing round-trip.

<!-- oshal-rating:start -->
## Models and requirements

Generated from this package's `rating:` block by `node scripts/ai-usage-ledger.mjs --write`; do not edit by hand.
The rules behind each field are in the store root `AI-USAGE-LEDGER.md` and core ADR-170.

Container memory, MiB low / high: **800 / 3200 (declared)**.

| Feature | Unit | Tier | Generation | Degrade | Tokens per unit | Models verified |
|---|---|---|---|---|---|---|
| cad-designer-chat | designer chat turn | T4 | none | disable | not yet measured | none recorded |
<!-- oshal-rating:end -->
