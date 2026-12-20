# Scan to Print

0.10.23 hardens **Scan Catalog Summary & Exports** and keyboard/phone accessibility: strict query key allowlists and array-param rejection (`400`), fail-closed `401` caller checks, `printableOnly` filtering, deterministic sorting (`updated_desc`, `updated_asc`, `title_asc`, `triangles_desc`), explicit `HEAD /api/scan-to-print/summary` (bound to existing `scan.read` in `authorization.yaml`, `53/256` HTTP bindings), pure-DOM `#catalog-chips`, `#job-filter-source`, `#job-filter-sort`, `#job-filter-printable`, keyboard skip link to `#scan-workspace`, `:focus-visible` outlines, and `16px` mobile dialog inputs (`>= 44px` phone taps). Proven by `tests/job-export.test.js`, `tests/job-export-browser.test.mjs` (`1440×900` & `412×915` Chromium), and `tests/catalog-bindings.test.js`.

0.10.22 adds owner-scoped scan catalog summary (`GET /api/scan-to-print/summary`) and formula-safe
RFC-4180 CSV / credential-free JSON native attachment downloads
(`GET`/`HEAD /api/scan-to-print/exports/jobs?format=csv|json&state=&sourceKind=&q=`) bound under
existing `scan.read` in `authorization.yaml` (`Cache-Control: private, no-store`,
`X-Content-Type-Options: nosniff`, `Content-Disposition: attachment`), plus the pure-DOM Catalog
export sheet (`#catalog-sheet`, `#job-filter-q`, `#job-filter-state`, Export CSV / Export JSON with
`>= 44px` touch targets, zero object URLs) in `tools/scan-to-print.html` / `tools/scan-to-print-tools.js`. Proven by
`tests/job-export.test.js`, `tests/job-export-browser.test.mjs` (`1440×900` & `412×915` Chromium),
and `tests/catalog-bindings.test.js`.

0.10.21 completes **CAD-07** (`CAD-PLAN.md`, measurement confidence, coverage, scale error, and explicit unseen details): adds deterministic `buildMeasurementConfidence` (`src-routes/engine/grid/measurement-confidence.ts`) attached as `report.confidence` on every `ReconstructionReport` (`src-routes/engine/pipeline.ts`), reporting confidence level (`high | moderate | review-required`), canonical view coverage percentage, explicit unseen canonical views and unmeasured geometry notes (hidden faces, cavities/undercuts without depth input, assumed axes, mirrored halves, or capped point-cloud undersides), scale anchor provenance (`known | fiducial | derived | assumed`), worst view registration residual percentage, max axis mismatch in mm, and voxel quantization band (`±voxelMm`, explicitly marking `voxelSpacingIsNotAccuracy: true` and `manufacturingAccuracyClaimed: false`). Surfaces `#confidence-panel` in the `3 · Model` inspector (`tools/scan-to-print.html`, `tools/scan-to-print-tools.js`). Proven by `tests/cad07-measurement-confidence.test.js` and `tests/cad07-measurement-confidence-browser.test.mjs` (`1440×900` & `412×915` Chromium), alongside existing B1/B2 depth reprojection, B3 fiducial anchoring, and B10 worst-first residual suites (measured physical fixtures remain a separate hardware acceptance record).

0.10.20 completes **CAD-08** (`CAD-PLAN.md`, print preparation & geometry/profile binding): adds `src-routes/print-prep.ts` and owner-scoped `GET/PUT /api/scan-to-print/jobs/:jobId/print-prep` (bound to `scan.read` / `scan.edit` in `authorization.yaml`) supporting validated `PLA`, `PETG`, `ABS`, and `TPU` material/printer profiles, deterministic `sliceBindingTag` fingerprints over `geometryRevisionTag:profileHash`, G-code binding sidecar freshness checks (`gcode.binding.json` so stale G-code is never reused after a geometry or profile change), fail-closed `409 print_binding_stale` refusal on `POST /jobs/:jobId/print` with zero printer upload when `expectedSliceBinding`/`expectedRevision` is stale, and `#print-prep-panel` in `4 · Print` (`tools/scan-to-print.html`, `tools/scan-to-print-tools.js`). Proven by `tests/cad08-print-prep.test.js`, `tests/cad08-print-prep-browser.test.mjs` (`1440×900` & `412×915` Chromium), `tests/catalog-bindings.test.js`, and `tests/routes.core.test.js` (alongside B5 live printer progress read-back and B16 Option C engine slicing; physical printer runs remain a separate acceptance record).

0.10.19 completes **CAD-01** (`CAD-PLAN.md`): ADR-139 `GET /api/scan-to-print/artifacts` and `oshal-app.yaml` `artifacts.provides` now expose current owner-authorized `STL`, `SVG`, `OBJ`, and JSON `report` (`application/json`) outputs with a deterministic 16-hex `revisionTag`, explicit `mm` units, nominal vs actual mesh measurement provenance (`nominalMm`, `actualMeshMm`, `dimensionSources`, `requiresReview`, `manufacturingAccuracyClaimed: false`), and `?rev=<tag>` source URLs. `GET /jobs/:jobId/artifacts/:key` enforces fail-closed handoff guards (`409 artifact_revision_changed` on stale `?rev=`, `410 artifact_handoff_expired` on past `?expiresAt=`, `400 invalid_expiry` on malformed expiry, `404` for foreign owners, and `401` when unauthenticated) and stamps `X-Oshal-Units`, `X-Oshal-Revision`, and `X-Oshal-Manufacturing-Accuracy-Claimed` headers. The Export sheet renders `#handoff-provenance` directly from `GET /artifacts` (`tools/scan-to-print.html`, `tools/scan-to-print-tools.js`). Proven by `tests/cad01-artifact-provenance.test.js`, `tests/cad01-artifact-provenance-browser.test.mjs` (`1440×900` & `412×915` Chromium), `tests/quick-wins-b1-b4-b9-b11-b13.test.js`, and `tests/catalog-bindings.test.js`.

0.10.18 completes the `scan-to-print` side of Design Studio BACKLOG B7: `print-to-3d-printer` (`src-routes/print-tools.ts`, `oshal-app.yaml`) now accepts a posted model (`modelBase64` + `modelName`, `.stl`/`.gcode.3mf`/`.gcode`) or a caller-owned ADR-139 artifact reference (`artifactRef`, such as a Design Studio print-set STL from `GET /api/design-studio/artifacts`) alongside `jobId`, routing through the shared `printPostedModel` service path (`src-routes/service-routes.ts`) under the same ask-by-default grant, owner `autoStart` re-read at start time, raw-G-code never-auto-start rule, and `requested_by: 'service'` submission recording — with zero change to `authorization.yaml`. Proven by `tests/print-tool-posted-model.test.js`, `tests/print-tools-reentry.test.js`, `tests/catalog-bindings.test.js`, and cross-package Chromium E2E `design-studio/tests/send-printer-b7-browser.test.mjs`.

0.10.17 completes BACKLOG B10 end-to-end across reconciliation and the surface UI: `buildReconciliation` (`src-routes/engine/grid/reconciliation.ts`) sorts per-view joint registration residuals worst-first with explicit `status: 'ok' | 'skewed'`, exposes `worstView` and plain-English `loopNote` (distinguishing aligned sets, 3-view single-loop equal misfit sharing, and 4+-view multi-loop outlier localization), and `tools/scan-to-print.js` / `tools/scan-to-print.html` render `#residuals-table` and `#residuals-note` directly inside `#reconciliation-panel` beside the review acknowledgement gate. Proven by `tests/engine-registration.test.js` and `tests/registration-residuals-browser.test.mjs` (`1440×900` & `412×915` Chromium).

0.10.16 completes BACKLOG B2 end-to-end over HTTP and the surface UI: `POST /jobs/:id/depth` now accepts `projection=perspective` alongside default `orthographic` for 16-bit PNG and float32 phone/ToF range images (with pinhole intrinsics `fx`/`fy`, `depthKind` `z|range`, world camera position, and explicit 3×3 `poseRotation` or canonical `view` + Euler tilt angles), re-projects via `reprojectToCanonicalView`, returns `reprojection` accounting beside the refined report, advertises `depth.projections` / `depth.depthKinds` / `depth.reprojection` on `/capabilities`, and exposes the perspective controls and re-projection stats in `#depth-panel`. Proven by `tests/engine-depth-perspective-upload.test.js`, `tests/depth.core.test.js`, and `tests/depth-perspective-browser.test.mjs` (`1440×900` & `412×915` Chromium).

0.10.6 adds generic STL-to-G-code slicing (`slice_gcode`) to the package's own OrcaSlicer engine (`engine/slicer_worker.py`, BACKLOG B16 Option C): without installing any host slicer package or changing `authorization.yaml`, HTTP printer hosts (OctoPrint, Klipper/Moonraker, PrusaLink) slice STL models into validated Marlin or Klipper `.gcode` over `engine.exchange` when `SCAN_TO_PRINT_SLICER_CMD` is unset, `/capabilities` and `/printers` report `slicerConfigured: true` with `slicerBackend: 'engine' | 'command' | 'none'`, and explicit `SCAN_TO_PRINT_SLICER_CMD` remains fully backward compatible. Rebuild the engine container (`engine/install-engine.sh`) to activate `slice_gcode` in the running engine. Proven by `engine/tests/test_slicer_gcode.py`, `tests/engine-gcode-slicer.test.js`, and `tests/routes.core.test.js`.

0.10.5 closes BACKLOG B6: `tests/routes.core.test.js` (8 loopback HTTP route integration cases) now runs automatically in the `scan-to-print` store-CI / pre-push gate via the pinned store toolchain (`express`, `multer`, `sharp`), and its registration + fail-closed red propagation are pinned in `scripts/security/run-framework-coupled-tests.test.mjs`.

0.8.0 adds the shared document workspace with editable axis measurements and reconstruction settings. Saving dimensions uses the existing owned operation and retires obsolete outputs; real drawing, mesh and report views remain open for review.

0.7.3: **access code** on a Bambu printer in the Printers panel replaces its stored code in place. A code sealed by an earlier platform cannot be read on the native kernel, and the print route now says so instead of a bare failure. Adding a new Bambu printer still needs the network from the package, so on the native kernel it is backlog B22.

0.7.2 makes Bambu slicing and upload work on the native kernel, where a package has no network. The slicer engine is reached through the kernel's `engine.exchange` (pin it in `OSHAL_PACKAGE_ENGINES`), and the upload runs in the engine container (`engine/bambu_upload.py`), checked against the pinned certificate before the access code is sent. It waits on the printer: the broker that starts a print and reads live status is out of reach from a native package, so start it from the printer's screen. One exchange is limited to 55 s and 12 MB. Run `engine/install-engine.sh` after updating.

0.7.0 lets agents use the print service's tools, and makes this app's operator bot a printer bot. The five agent tools run in-process as package tools under the
person the agent acts for, so Jarvis, the operator bot or any bot assigned them can list printers
and jobs, read a printer's live state and send a printable job (ask by default) on a box running
core application authorization in enforce mode, where the earlier route-backed tools were refused.
That needs an ADR-149 catalog (`authorization.yaml`, one `maker` role carrying the whole app); its
first install is a reviewed catalog migration, after which each person needs the `maker` role
(docs/PRINTERS.md §6). The duplicate 0.5 tools `scan-to-print-jobs` and
`scan-to-print-printers` are retired in favour of `print-service-jobs` and `print-service-printers`.
Proven by `tests/catalog-bindings.test.js`, `tests/tools.core.test.js` and `tests/kernel.core.test.js`
(Test Lab cases `catalog-bindings`, `print-tools`, `kernel-authorization`).

0.6.1 stops offering TLS 1.3 to a Bambu Lab printer. A P2S on firmware 01.02.00.00 was reported
never to answer a TLS 1.3 hello on its broker port (:8883; ha-bambulab #2072), so every connection
to the printer now offers TLS 1.2 at most. This is not yet tried against a printer on 01.02.00.00 or
later; the owner's P2S on 01.01.02.00 identifies and serves status capped at 1.2. It also makes printers
manageable with no object open: the list, the registration form and the slicer engine note are in
a **Printers** panel at the top of the list of objects (they used to sit inside the print step,
which stays hidden until an object is reconstructed), and the Bambu help names the P2S path:
Settings → Settings → LAN Only. Proven by `tests/printing-bambu.test.js` (a fake printer that never
answers a TLS 1.3 hello, as that broker was reported to) and `tests/surface-printers.test.js` (Test
Lab cases `printing-bambu`, `surface-printers`).

0.6.0 makes printing a **swarm print service** and adds **Bambu Lab printers on the home network**
(the way agents call the RAG
service). Agents, persona scripts and apps print a scan job or a posted model through
`/api/scan-to-print/service` (a `service-or-oidc` mount; every query runs as the user the caller acts
for, never operator). A Bambu Lab printer is added from its address and LAN access code alone — its
serial and model are read from its own TLS certificate, which is then pinned — and a model is sliced
for that printer by the package's OrcaSlicer engine container (`engine/`, BUILDING-EXTENSIONS §7),
uploaded over FTPS and started over MQTT. The service starts a machine only on a printer whose owner
turned auto-start on (it ships off; OIDC-only, with confirmation; re-read at start time); agents call
it through the `print-to-3d-printer` tool, which ships as ask. A Bambu printer also refuses while it
requires vendor-signed commands (Developer Mode off), is busy or holds another material, and the reply
says which. Under core application authorization in enforce mode a bare service-secret call is
refused by core (it needs a verified identity — BACKLOG.md). Setup, the trust model and the full call
list: docs/PRINTERS.md §1, §5 and §6. Proven by `tests/printing-bambu.test.js`
(a fake printer on real loopback TLS), `tests/printing-slicer.test.js` and `tests/service.core.test.js`
(Test Lab cases `printing-bambu`, `printing-slicer`, `print-service-http`).

0.5.3 adds the family audience view beside the company one (ADR-164 D6): Jarvis (the Home shell) opens this package's first surface with `?audience=family`, and the shared kit paints the same account-scoped card in the family grammar; the reads and the model are unchanged. Proven by `tests/audience-view.test.cjs` (Test Lab case `audience-view`) and the store's `scripts/audience-views.browser.cjs` over `tests/audience-view.fixture.cjs`, which expects the same card under both audiences.

Scan exports STL/OBJ meshes, dimensioned SVG and world-millimetre contours with
measurement provenance. **Create CAD part** sends current contours to
[CAD Studio](../cad-studio/README.md). **Open saved CAD part** opens the result
for feature editing and STEP export. Scan's own meshes contain no CAD feature tree. SOLIDWORKS integration
and further engineering workflows remain in the delivery plan.

## Company audience view (0.5.2)

The Business shells open the surface as `/api/scan-to-print/app?audience=company` (ADR-164 D6). The shared kit
(`/shared/ui/js/app-view.js`, loaded right after the theme bootstrap) paints the signed-in account's own objects in
the company grammar: four stats (objects, printable models, failed reconstructions, and uploads sent to a printer in
the last seven days from `GET /home-summary`), a title that names the account's state, a table of the eight most
recently changed objects (state, source, extents, printable verdict, last change), a needs-attention list (failed
reconstructions with their reason, meshes that are not printable in the terms the report's validation block records,
print-check warnings) and the registered printers by label and kind with the slicer note. Extents and the printable
verdict show only while an object reads reconstructed, as on the full page: changing its inputs retires the report.
On open it makes exactly three reads, `GET /jobs`, `GET /printers` and `GET /home-summary`, owner-scoped SELECTs
under the caller's session. It never reconstructs, slices, reads a model file or a photo, asks for view suggestions,
contacts a printer or creates an object; the ADR-139 `?artifact` intake belongs to the full page. The one action
opens the full page in the frame and the escape opens Scan to Print in the cockpit. Signed out, refused, a failed
read, an unreadable answer, an unreachable server, a seven-day count or a printers list that could not be read, and a
list at the route's 200-object cap are each named. Any other request runs the full page unchanged: the surface
script's one start path (the boot, which also runs the `?artifact` intake) is gated on the kit's decision.

```bash
node --test scan-to-print/tests/audience-view.test.cjs
OSHAL_FRAMEWORK=<core checkout> node scripts/audience-views.browser.cjs scan-to-print
```

The first runs from the store root with no browser: the static kit contract, the view's behaviour over the
package's real `GET /jobs` and `GET /printers` (the whole mounted router, with express, multer, sharp and the
framework aliases stubbed and a stub pool) and `GET /home-summary` routes, and the gate of the surface script. The
second drives `tests/audience-view.fixture.cjs` over the real page and the real kit in headless Chromium. The first
is registered as the `audience-view` case of the Lab catalog (`tests/test-lab.yaml`).

## Depth upload, view suggestions, print checks (0.5.0)

- **Range images** (BACKLOG B1, B8): `POST /jobs/:id/depth` takes a 16-bit PNG or float32 range
  image plus the header that places it (view, mm per pixel, centre pixel, plane, depth scale). It
  refines the job's current photo hull, so a cavity no outline can see is carved out. The report's
  lane reads `depth`, and `viewsUsed` lists both kinds of view. The route is API-only for now.
- **Perspective range images** (B2): `reprojectToCanonicalView` turns a phone's pinhole range
  image into the orthographic map the carver reads (engine only).
- **Joint registration** (B10): one least-squares fit over every view. Each view reports its
  residual, and the worst is warned about first.
- **Symmetry** (B11, engine only): opt-in mirror completion. The report and the drawing say how
  much was copied rather than seen.
- **Suggest views from the video** (B12): the surface proposes the square-on frame per unassigned
  view, and you confirm each one. A view the clip never showed gets no proposal.
- **Orientation cube** (B9): a paper cube with one marker per face (`faceMarkerSvg`) stands beside
  the object. A photo upload reads the visible face and assigns the view itself; no marker, an
  unknown one, two, or a view already taken leave it to you.
- **Print checks** (B13): every report carries `printChecks`, the thinnest wall and the steepest
  overhang against the limits a nozzle and a layer height imply (defaults 0.4 mm / 0.2 mm, two
  perimeters). A failing check is written on the drawing.

Evidence for each is in BACKLOG.md under its item.

## Shared preview and CAD handoff (0.3.1)

Upgrade the core before installing Scan 0.3.1 or CAD Studio 0.1.1. Both pages load
the core `/shared/ui/js/stl-viewer.js` (`OSHALStlViewer.apiVersion === 1`) before
their small compatibility adapters. An older core produces an explicit viewer
update error. Geometry generation stays in each application's existing engine.
The core's `npm run test:shared-stl-viewer` exercises both actual pages in Chromium
with real WebGL and synthetic HTTP responses; it does not run the CAD kernel.

The 0.3.1 integration retains upload identity and output freshness protections
alongside the 0.3.0 contours artifact. Editing inputs, switching jobs or receiving
a newer output revision while contours load retires the pending CAD handoff.
Late creation responses cannot navigate away from the newly selected job.
`surface-cad-handoff.test.js` covers these races with the actual page source and
DOM/HTTP doubles; the existing HTTP regression also refuses stale contours.

## Output freshness (0.2.1) and upload identity (0.2.2)

Native acceptance exposed a multipart callback losing the verified database
identity after photo parsing. The fresh owner lookup correctly refused that
identity-less request with `404 job_not_found`. Version 0.2.2 preserves the
original asynchronous context across upload callbacks, following the established
Create upload pattern. It does not bypass ownership checks or reconstruct a
privileged identity. Photo, video and point-cloud upload callbacks use the same
context-preserving wrapper; a dedicated real-framework identity regression covers
the boundary that the earlier database double did not exercise.

Changing measurements, reconstruction settings, the drawing title, photos or
view assignments retires the previous report and outputs. Reconstruct again
before exporting or printing. A failed rebuild cannot leave an older model
marked ready. Unchanged settings and rejected invalid patches preserve a current
result. Current nonprintable meshes remain available for inspection; slicing,
G-code download and printer submission require a current model that passed the
existing mesh checks. Those checks do not certify a manufacturing process.

The page clears old output controls when measurements/settings are edited and
shows a reconstruction prompt. Late preview/rebuild responses cannot restore
old geometry or overwrite newer unsaved measurements. The WebGL viewer's shader
and first-frame scheduling are corrected and exercised with rendered pixels.
The server rechecks persisted state independently
and refuses stale requests with `409 output_stale`. Conflicting operations on
the same object return `409 job_busy`, allowing the person to retry after the
current operation. Coordination covers the current single-API process; it is
not a distributed lock for multiple concurrent API writers.

The manifest now declares `testing.catalog` and `uses: [test-catalog]`, so
installation registers all fourteen cases. Nine dependency-free Node recipes
can run in the installed Lab. The existing HTTP recipe and the new
`output-freshness`, `upload-identity` and `surface-freshness` recipes retain explicit framework or
browser prerequisites. Readiness is the existing metadata-only smoke. Catalog
registration does not claim a suite has executed.

For local regression, set `OSHAL_CORE_DIR` to the framework checkout and run
`node --test tests/routes.core.test.js tests/freshness.core.test.js tests/identity.core.test.js`, then
`node --test tests/surface-freshness.core.spec.mjs` with the framework's installed
Playwright/Chromium. These use synthetic photos, temporary files, a loopback
server, a database double and printer/process doubles; they do not send a print
or substitute for real PostgreSQL/hardware acceptance. Existing dependency-free
engine/camera checks remain required.

Source verification for the 0.2.1 correction passed **78 checks**: 49 retained
engine/camera checks, 22 HTTP checks (15 new, seven retained) and seven new
Chromium checks. Strict TypeScript and canonical compilation agree on all 31
generated route modules; scoped function/file limits and package/catalog
validation pass. Installed execution and native acceptance are recorded
separately after activation.

The corrective 0.2.2 run adds five real request-identity upload cases: **83
distinct checks** in total (49 engine/camera, 27 HTTP and seven Chromium).
The photo case reproduced the native `404` before the callback correction and
passes afterward; the earlier 502 remains separate operational evidence.

Photograph an object from its six sides (or film it, or import a LiDAR point cloud), enter one
ruler measurement, and get:

1. an **engineering drawing** — third-angle, six views, overall dimensions, title block (SVG, A3, mm);
2. a **watertight 3D model** — STL and OBJ — you can rotate in the browser;
3. a **print job** on your own OctoPrint, Klipper/Moonraker, PrusaLink or Bambu Lab printer, behind
   an explicit confirmation in the app — or sent by an agent or app through the print service, which
   starts it only on a printer whose owner turned auto-start on.

The geometry is **deterministic**: same photos, same ruler number, same bytes. There is no model
in the geometry path. The one inline concierge (`scan-to-print-operator`) briefs jobs and drafts
capture guidance; it never computes geometry and never sends a print.

**Why it exists beyond printing:** every input lane ends in one occupancy grid, and the same grid
accepts depth-map and point-cloud input. The LiDAR lane is built and tested with a simulated
sensor and a real `.ply` parser — read docs/ARCHITECTURE.md before
extending it.

## Use it

Open `/cockpit/?app=scan-to-print`.

1. **New object** → name it.
2. **Capture** — on a phone, tap **Use camera**: a live viewfinder with a chip per view and a
   framing line for each (top = FRONT edge at the bottom of the screen, right = FRONT edge on the
   left, …). Tap **Capture** per view, or **Record six views** for a 3-second countdown per view —
   rotate the object when it says so; skip or stop any time. Each frame is bounded to 1280 px,
   uploaded as a photo and assigned its view; the engine never learns it came from a camera.
   **Take a photo** opens the phone's camera app instead (the fallback when the browser will not
   hand this page a live camera). Or add photos from files — plain, contrasting background, camera
   square to each face, the object in the same orientation every time — and assign each a view
   (front, back, left, right, top, bottom). With the orientation cube standing beside the object
   (clear of it and smaller than it), each photo names its own view on upload. Minimum for a solid:
   front, top, right. Or add a video:
   **Suggest views from the video** proposes the square-on frame for each view still unassigned
   (click **assign** to accept one, or **Assign all suggested**), or assign frames by hand. Or
   import a `.ply` point cloud (iPhone/iPad Pro LiDAR via
   Scaniverse/Polycam: metres, Y-up) — that lane skips steps 2–3's photo logic entirely.
   Tick **seal base** when the object stood on a table and its underside was never scanned: the
   lowest scanned layer is capped so the interior can fill. It caps that one layer and nothing
   else — a gap anywhere else still leaks and is still reported — and the report then carries
   `sealedBase` with a warning that the base face is an assumption, not a measurement.

   The live camera needs a secure context (HTTPS, or localhost) and camera permission. Inside the
   cockpit the surface runs in a same-origin iframe, which inherits the page's camera permission.
3. **Scale** — enter at least one measured extent in millimetres (width X, depth Y, height Z).
4. **Reconstruct** — choose resolution (voxels along the largest extent) and smoothing, click.
   Read the report: extents with their provenance (known / derived / assumed), volume, facets,
   the printable verdict, the print checks (thinnest wall, steepest overhang), warnings and the
   method's limitations. Download STL / OBJ / SVG / report.
   **Create CAD part** sends the front, top and right outlines in world millimetres.
   Select **Open saved CAD part** to edit the new part in CAD Studio and export STEP.
5. **Print** — register your printer under **Printers** (label, kind, base URL, API key), choose G-code (needs a
   configured slicer) or STL (OctoPrint slices), tick *start printing* if you want, confirm.
   Setup: docs/PRINTERS.md.

## What it cannot see (honest limits)

- The photo lane produces the **visual hull**: cavities, undercuts and holes not aligned with a
  view are filled solid. The depth/LiDAR lane is what recovers them.
- Photos are assumed orthographic (square to the face, far enough back). Skewed proportions are
  reported per view as a residual against the joint fit, not corrected. With three views in one
  loop no fit can tell which photo is skewed, so all three carry the misfit.
- A symmetry assertion copies material nobody saw. It is opt-in, and the report and the drawing
  give the copied volume.
- Print checks are advice, not a slicer. The overhang reading is within 1° shallow and 6° steep on
  voxelised slopes, so a slope near the limit is a borderline call.
- An extent no supplied view shows is assumed equal to the measured one and flagged everywhere.
- A point cloud with no underside only closes when you assert the bed plane (**seal base**). The
  capped face is then an assumption; the report says so and the drawing notes carry it.

## Layout

```
oshal-app.yaml            manifest — one mount, one bot, three read-only tools, one ribbon tile
src-routes/               TypeScript sources
  scan-to-print-routes.ts the mounted factory: surface, assets, /capabilities, composes the two below
  job-routes.ts           jobs, photos/video/point-cloud ingest, views, scale, reconstruct, artifacts
  print-routes.ts         printers (owner-key encrypted keys), status, confirmed print submission
  job-store.ts            every SQL statement, each owner-scoped
  data-dir.ts             job-file layout (never inside the package dir; UUID-validated paths)
  image-ingest.ts         sharp decode / mask PNGs; ffmpeg frame sampling (configured, argv only)
  home-summary.ts         ADR-145 Home tile (import-free)
  package-smoke.ts        canonical CORE-05 readiness probe
  engine/                 the deterministic pipeline — zero framework imports
    raster/               RGBA raster + mask types, silhouette extraction (Otsu, morphology, fill)
    grid/                 the six views, the occupancy grid, silhouette / depth carvers, point cloud
    mesh/                 surface nets
    drawing/              exact contour tracing, the third-angle SVG sheet
    print/                printer adapters (OctoPrint / Moonraker / PrusaLink), slicer command
    geometry/             vendored ocean-lab primitives: vectors, metrics, validation, STL, OBJ
    pipeline.ts           lanes → finishFromGrid → report → artifacts
routes/                   compiled CommonJS (committed; the manifest points here)
tools/                    the surface (scan-to-print.html + .js), the WebGL STL viewer (-gl.js), the phone camera module (-camera.js)
personas/                 the concierge persona (package copy for the registrar)
migrations/               001 — jobs, images, printers, submissions + owner RLS
docs/                     ARCHITECTURE.md (the contract), PRINTERS.md (runbook)
tests/                    engine-*.test.js (dependency-free), routes.core.test.js (framework-coupled)
```

## Configuration (all optional)

| Variable | Meaning |
|---|---|
| `SCAN_TO_PRINT_DATA_DIR` | Job-file root. Default: `<shared workspace root>/scan-to-print`. |
| `SCAN_TO_PRINT_SLICER_CMD` | Slicer command with `{input}` and `{output}` placeholders. Unset = no slicing; G-code uploads answer 409 with the reason. |
| `SCAN_TO_PRINT_SLICER_TIMEOUT_MS` | Slicer timeout. Default 300000. |
| `SCAN_TO_PRINT_FFMPEG_BIN` | Frame-sampling program. Default `ffmpeg`. |
| `SCAN_TO_PRINT_FRAME_FPS` / `SCAN_TO_PRINT_MAX_FRAMES` | Video sampling rate and cap. Default 1 fps, 24 frames. |
| `SCAN_TO_PRINT_ENGINE_ADDR` | Where the slicer engine container listens. Default `scan-to-print-engine:7414` (its stack-network alias). |

Printers are per person, entered in the app; the API key is stored as owner-key ciphertext via
the `memory` kernel skill (`@/features/personal-data`), never plaintext.

## Build

```bash
cd c:/Projects/oswarm-apps/scan-to-print
node /path/to/oshal/node_modules/typescript/bin/tsc -p src-routes/tsconfig.json && find routes -name '*.js.map' -delete
```

`@/` aliases are left intact in the output on purpose — the oshal loader resolves them at runtime
(BUILDING-EXTENSIONS §5). Source maps are emitted so the compiled modules carry the same
`//# sourceMappingURL` trailer the framework's canonical compiler produces (the store's security
contract compares the readiness-smoke module byte for byte); the `.js.map` files themselves are
never committed. The engine under `routes/engine/` has no `@/` import at all; the geometry spec
asserts it.

## Test

```bash
cd c:/Projects/oswarm-apps/scan-to-print
node --test "tests/*-*.test.js"                                         # engine-* + surface-*: dependency-free, runs in store-ci
node --test tests/audience-view.test.cjs                                # the company audience view: dependency-free
OSHAL_CORE_DIR=/path/to/oshal node --test tests/service.core.test.js  # the print service + Bambu printers over the real routes
OSHAL_CORE_DIR=/path/to/oshal node --test tests/routes.core.test.js tests/depth.core.test.js tests/frames.core.test.js tests/markers.core.test.js  # framework-coupled (express/multer/sharp)
```

Load-bearing specs:

- `engine-contours.test.js` — the CAD bridge: a box's three outlines come back as exact
  rectangles in world millimetres, a cylinder's top outline is a circle within the simplification
  tolerance, and the point budget is honoured.
- `surface-camera.test.js` — the phone-capture module under plain node: view order and front-edge
  guidance, frame bounding, the countdown sequence on a fake clock (tick / capture / skip / stop /
  a failing capture halts), the stream wrapper on a fake `mediaDevices` (rear camera first, flip,
  stop releases tracks, bounded JPEG, no frame rejects).
- `engine-reconstruction.test.js` — every view frame is right-handed; a three-view box registers
  to its exact extents; volumes within 1 %; the carved solid re-projects to the silhouettes that
  carved it; two runs are byte-identical.
- `engine-depth-lidar.test.js` — a simulated top-view depth map carves a cup's cavity **to the
  voxel**; no-return pixels never carve; ASCII/binary PLY; a lattice box fills to exactly
  72 000 mm³; a missing face is reported as a leak; a capture with no underside seals to the bed
  plane and fills to exactly 72 000 mm³, while a side through-hole and a missing lid still leak
  with the seal on, and an empty grid is refused.
- `engine-print.test.js` — the three hosts' upload shapes with a fake network; the key rides a
  header; URL refusals; slicer argv without a shell.
- `printing-bambu.test.js` — the Bambu Lab LAN client against a fake printer on real loopback TLS
  (certificates minted per run with openssl): identity from the certificate, a refused code, an
  impostor serial, FTPS with the session reuse the printer requires, no storage, and no start while
  the printer demands vendor-signed commands or is busy.
- `printing-slicer.test.js` — the engine build hash equals the bridge's (python3), and a stale or
  stopped engine is refused with the install command before any slice is requested.
- `service.core.test.js` — the print service over the real routes: registration, the owner's
  auto-start (confirmation, OIDC-only), service identity narrowing, job and model printing, printer
  choice, engine refusals.
- `routes.core.test.js` — the whole flow over HTTP, the 401 / 404 / 409 / 428 gates, ciphertext-only
  printer keys, STL never auto-started, point cloud through the same tail, the base seal recorded
  in the report and an unreadable `sealBase` refused 422.
- `engine-print-checks`, `engine-symmetry`, `engine-depth-reproject`, `engine-registration`,
  `engine-frame-suggest`, `engine-depth-upload`, `engine-face-marker`, `surface-suggest`
  (dependency-free) and `depth.core`, `frames.core`, `markers.core` (framework-coupled): the
  0.5.0 items. Each item's BACKLOG entry names the cases and the measured numbers.

## Install

```bash
cd c:/Projects/oshal
node scripts/oshal-app.js install scan-to-print
```

Then open `/cockpit/?app=scan-to-print`. The migration creates four owner-RLS tables on first
load (002 adds the Bambu, auto-start and service-submission columns). For Bambu Lab printers also
install the slicer engine on the box (idempotent; the app shows this exact command when it is missing
or out of date):

```bash
docker exec <api-container> sh /app/workspace-shared/deployed-apps/scan-to-print/engine/install-engine.sh
```

## Continuing this work

docs/CONTINUATION.md is the handover: status as of 0.3.0, the release
lineage, what is proven and by which test, the module map, the build / test / gate / deploy
recipe, the contracts that must not change, the known limits, and the backlog in a suggested
order. BACKLOG.md holds every open item (B1–B16) with done-when criteria.

<!-- oshal-rating:start -->
## Models and requirements

Generated from this package's `rating:` block by `node scripts/ai-usage-ledger.mjs --write`; do not edit by hand.
The rules behind each field are in the store root `AI-USAGE-LEDGER.md` and core ADR-170.

Container memory, MiB low / high: **64 / 3200 (declared)**.

No model in the loop (T0): every feature of this application is deterministic code.
<!-- oshal-rating:end -->

## Editable source workspace

The shared editor keeps navigation, the open source, selectable objects, Properties and the AI partner in the same layout. Changes use this package’s owned operations and current permissions. A saved source is separate from generated or published output.

The shared workspace exposes actual axis measurements and reconstruction settings. Typed edits update the existing scale controls; saving dimensions retires obsolete reconstruction outputs. Real drawing/mesh/report/download views stay in the document viewport. Existing native reconstruction and CAD contour handoffs remain the domain operations. Reconstructed pixels or a mesh are not advertised as recovered source CAD features.

## Saved calibration and AI editing — 0.8.0

The common editor saves measured axes and reconstruction quality on the actual
owned job. Focused valid fields save before the existing Scan operator reads;
its native tools read that saved calibration and apply approved edits using an
expected source SHA. Human editing works without a provider. A provider refusal
stays visible and does not claim an AI adjustment.

`GET /jobs/:jobId/calibration` returns the actual calibration and source SHA.
`PATCH` accepts `expectedSourceSha`, complete `knownDimensions`, and complete
`settings` (`resolution`, `smoothIterations`). The hash covers title, source kind,
sorted measured axes and effective settings. Updates validate the closed profile,
lock the original job, compare the hash and recheck current `scan.read`/`scan.edit`
permissions before commit. They retire persisted output freshness and fixed
artifacts, and never reconstruct, slice or print. Native writes join the kernel’s admitted request-wide SQL/file transaction, so saved source and artifact retirement commit together; a missing trusted transaction refuses the write. Unchanged calibration keeps its
current geometry. Reconstruct explicitly before using a changed photo/video
source. Optional depth refinement must be uploaded again for that capture lane.

Point-cloud ruler dimensions and silhouette resolution do not control its import
units, so the editor does not offer those properties and the API rejects them.
Smoothing is saved for the next original point-cloud reimport; the import's voxel
size, unit scale and orientation remain its own explicit controls. This is not
saved point-cloud mesh or source-file editing. CAD handoff uses only genuinely
current reconstructed contours.

`scan-read-calibration` is read-only; `scan-update-calibration` is a real native
route-backed API tool that uses the existing native held approval card. Its bounded string inputs carry complete
calibration JSON and the current SHA, routed through the same original-owned HTTP transaction and closed validation as human edits. Stale source requires another read and
approval. The UI retains invalid/failed/concurrent drafts and refuses old refreshes
after switching objects. No local storage acts as the document store.

Only new job creation binds shared-PostgreSQL original-person provenance
(issuer, subject, principal and one active tenant). There is no legacy self-claim
endpoint. Ambiguous legacy source remains readable in the existing evidence
domain and refuses source edits. An explicitly authoritative native physical
namespace can admit its own legacy source. Existing migration001/002 bytes are
unchanged; additive normal003 and native003 provide the new binding table.

Source receipts: `tests/calibration-source.test.mjs` uses real forced-RLS SQL,
real image ingestion and the bundled reconstruction engine; it also executes an
upgrade over preexisting unbound rows. `tests/calibration-browser.test.mjs` uses
those same routes and actual kernel shared assets. Actor/grant selection and
provider edit choice are named fixture seams. Installed native approval and live
provider acceptance are separate proofs. The older SQL-dispatching lifecycle
fixtures remain synthetic and are not SQL/authority evidence.

Reproduce with the private disposable fixture environment (PostgreSQL on loopback
35689 only), `STORE_CI_TOOLCHAIN`, `OSHAL_PLATFORM_ROOT` and a native Sharp dependency
root in `SCAN_RASTER_DEPS` or `OSHAL_CORE_ROOT`, then run:

```sh
node --test --test-concurrency=1 tests/calibration-source.test.mjs tests/calibration-browser.test.mjs
```

The review factory is `startCalibrationFixture()` plus
`seedCalibrationFixture(fixture)` from `tests/calibration.fixture.mjs`. It seeds
through actual HTTP image/measurement/reconstruction operations and exposes
`origin`, `app` and `close`. Its own provider endpoint returns503, and printer and
external-process ports refuse execution. Closing it drops only its isolated test
schema/role/files; it does not modify installation or production documents.

## Measurement reconciliation — 0.10.15

Every reconstruction report and engineering drawing now distinguishes requested
ruler dimensions and nominal registration extents from the actual exported STL/OBJ
mesh bounds (`report.reconciliation`, `CAD-07` / `BACKLOG B3`):

- When views and ruler dimensions conflict (for example, `60 × 40 × 30 mm` views
  scaled with `80 × 40 × 30 mm` ruler entries yielding a `~70 × 40 × 30 mm` mesh),
  `reconciliation.requiresReview` is `true`, `manufacturingAccuracyClaimed` is
  always `false`, conflicting-view warnings are retained, and the A3 SVG drawing
  renders a top-of-sheet review banner plus explicit `mesh (req ...)` dimension labels.
- The surface shows a responsive **Requested vs actual exported mesh (mm)** table
  (`#reconciliation-panel`) and pauses **Send to printer** until the mismatch is
  explicitly acknowledged via `#reconciliation-ack`.
- Guarded by `tests/engine-reconciliation.test.js`, `tests/routes.core.test.js`,
  and `tests/reconciliation-browser.test.mjs` (`1440×900` desktop and `412×915`
  phone in headless Chromium). No route, migration, or `authorization.yaml` change.
