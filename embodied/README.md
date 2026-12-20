# Embodied Swarm

0.20.23 hardens saved-task summary and attachment export routes with a strict query key allowlist,
deterministic sorting (`updated_desc`, `updated_asc`, `title_asc`, `steps_desc`), and explicit
`HEAD` handlers with `Content-Length` on `/api/embodied/tasks/summary`,
`/api/embodied/tasks/export.csv`, and `/api/embodied/tasks/export.json`, adds pure-DOM `#task-sort`
and `#task-history-chips` breakdown plus keyboard a11y polish (`.em-skip-link` to `#view-console`,
`:focus-visible`, global `[hidden]`), and derives boot/mutation task-history refreshes from
`GET /tasks` so partial harnesses emit zero `404` console noise. Proven by
`tests/embodied-task-export.test.js` and `tests/embodied-task-export-browser.test.cjs` (Chromium
`1440x900` & `412x915`) alongside all ten shipped Embodied Playwright suites.

0.20.22 adds owner-scoped saved-task summary, allowlisted filtering (`status`, `q`), formula-safe
RFC 4180 CSV export, and owner-free JSON export routes (`GET /api/embodied/tasks/summary`,
`GET /api/embodied/tasks/export.csv`, `GET /api/embodied/tasks/export.json` with `HEAD` support,
fail-closed `401`/`400`, `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`, and
`Content-Disposition: attachment`), wired to a zero-`innerHTML` `#task-history-tools` filter and
native download toolbar in the Task panel (`>= 44px` phone touch targets, zero `URL.createObjectURL`,
preserving audience-view isolation). Proven by `tests/embodied-task-export.test.js` and
`tests/embodied-task-export-browser.test.cjs` (Chromium `1440x900` & `412x915`).

0.20.21 closes BACKLOG B25 completely: converts the five remaining pytest-dependent Python engine
suites (`test_worker.py`, `test_hover_leg.py`, `test_node.py`, `test_px4_node.py`, `test_arm.py`)
to zero-dependency standard-library runners and adds `engine/tests/run_all.py` so every Python
engine suite runs directly inside the shipped `oshal-embodied-engine` image without `pytest` and
without touching `ENGINE_RUNTIME_FILES` (preserving the committed certified gait `buildHash`).
Measured live in `oshal-embodied-engine:local`: **15/15 suites passed (113 passed, 0 failed)**,
including `test_shipped_policies.py` (3/3). Guarded by `tests/engine-python-runner.test.js`.

0.20.20 completes BACKLOG B11 (semantic labels from pictures): `engine/sense/picture-png.ts`
encodes simulated camera pictures into standard `image/png` (`mimeType`, `imageBase64`,
`imageDataUrl`, and optional `?format=png` binary) on `GET /picture` alongside believed-world-only
`visibleEntities` pixel projections; adds the read-only `embodied-picture` concierge tool and
explicit `guess`/`source`/`confidence` provenance on `POST /world/label` and `WorldModel`
(`labelGuess`, `labelSource`, `labelConfidence`); teaches `embodied-operator` to inspect simulated
PNG pictures and always mark its semantic labels as guesses; and renders explicit `guess` badges
with one-click `Confirm` buttons (`>= 44px` on phone) on the surface. Proven by
`tests/engine-semantic-labels.test.js`, `tests/engine-bot-tools-contract.test.js`, and
`tests/semantic-labels-browser.test.mjs` (Chromium `1440x900` & `412x915`).

0.20.19 completes BACKLOG B8 (wider door swing up to 90° via coordinated two-stage base
repositioning in `engine/plan/wide-door.ts`, `POST /tasks/draft` `openAngleDeg`, `#door-angle`
selector on the surface), exports `dataExports.parts-catalog` in `oshal-app.yaml` so Circuit Lab
resolves embodied's owned parts via native `package.data.read` (Circuit Lab B17), and adds
owner-scoped `DELETE /physics/plant/reports/:projectId` to clean up cached certificates and engine
plant reports when Design Studio deletes a product (Design Studio B18). Proven by
`tests/engine-wide-door.test.js`, `tests/engine-plant-physics.test.js`, `tests/engine-manifest.test.js`,
and `tests/wide-door-browser.test.mjs` (Chromium `1440x900` & `412x915`).

0.20.18 completes BACKLOG B5 (real perception lane): `engine/sense/external-scan.ts` validates
external world-frame sweeps (`{origin, hits[], misses[]}`), calibrated pinhole depth images
(`{camera, width, height, depthM[]}`), and ASCII `.ply` point clouds (Spaces format) on `POST /scan`,
integrating them through `VoxelMap.integrateSweep` and `WorldModel.refresh` (`WorldSim.ingestExternalSweep`),
with `#ply-seed-btn` on the surface to seed the map from a `.ply` capture. Proven by
`tests/engine-external-scan.test.js` and `tests/external-scan-browser.test.mjs` (Chromium
`1440x900` & `412x915`).

0.20.17 completes BACKLOG B9 (discover the door): `engine/world/discover-doors.ts` infers vertical
hinged door panels with handle-sized protrusions and their estimated hinge line purely from
`VoxelMap` (`WorldModel.doors`, stable `door-N` ids, labelable via `POST /world/label`),
`planFetchFromAppliance` accepts discovered door ids (`door-1`) and discovered destination surfaces,
and `tools/embodied.html` / `embodied.js` surface `#doors` and the `#door` task selector. Proven by
`tests/engine-discover-door.test.js` and `tests/discover-door-browser.test.mjs` (Chromium
`1440x900` & `412x915`).

0.20.16 completes BACKLOG B2 (grasp geometry): `engine/arm/grasp-geometry.ts` checks the `85 mm`
gripper stroke against discovered object extents and the tool approach axis (`top-down` vs
`level`, refusing `oblique`, `upward`, backward, or over-stroke grasps with explicit reasons)
inside `WorldSim.grasp()`, `planClearSurface`, `planFetchObject`, and `planTidyFloor`. Believed-world
grasp readiness surfaces on `snapshot().unit.graspCheck` and the `#unit` HUD, proven by
`tests/engine-grasp-geometry.test.js` and `tests/grasp-geometry-browser.test.mjs` (Chromium
`1440x900` & `412x915`).

0.20.1 makes the engine self-contained. The certified spider gait ships inside the engine image (`engine/policies/`: the policy, its certificate, its report and the exported weights); `container/start-engine.sh` puts them beside the reports at every start, so a fresh install or an engine restart reads certified with nothing placed by hand. Reports, trained policies and certificates now live on a named volume (`EMBODIED_REPORT_DIR=/var/lib/embodied/reports`), so a training run survives the container. No engine runtime file changed: the build hash and the certificates stay as they were. `engine/tests/test_shipped_policies.py` goes red if a runtime file moves without re-certifying. After updating, run `engine/install-engine.sh`.

0.19.8 retires the Spider Design Studio tile (ADR-203 D5): `tools/spider-studio.*`, `createSpiderStudioRoutes` and its mount `/api/embodied/spider-studio` are gone, with the two Test Lab cases that drove them. The spider is one product of the `design-studio` package, whose Product screen reads this package's routes through the person's session (`/build/hexapod`, `/physics/status`, `/physics/reports`, `/physics/hexapod/mjcf`, the check and the gate); every one of those routes, the plant, the node and `scripts/hexapod-prints.mjs` are unchanged, and no file the engine hashes (`RUNTIME_FILES`) moved, so the committed certificates stay valid.

0.18.1 hardens the node rail after a security review of 0.18.0. The api never sends `SWARM_SERVICE_SECRET` to a node any more: each node's fleet record mints a random **command key**, returned only in that node's own heartbeat reply, and commands carry it as `x-node-command-key` (redirects refused). A node may declare a command endpoint only on an allowed host (`EMBODIED_NODE_ENDPOINT_HOSTS`, default the engine's compose aliases `embodied-engine,embodied-px4`); add a real drone's host there before it joins. `GET /api/embodied/nodes` lists only the caller's own nodes. One owner holds at most 8 fleet records, and a full fleet evicts only a node silent for 10 minutes. The engine container no longer receives the swarm secret, and `install-engine.sh` carries the device credential over from the running container, so the credential file can be deleted after the first install.

0.18.0 puts the node rail on device credentials (core ADR-175, BACKLOG B20). The `/api/embodied/nodes` mount is `auth: node`: a node heartbeats with a credential minted for its own node id by `POST /api/join/enroll` while its owner is signed in, the owner is whoever enrolled it, and a heartbeat for any other node id is refused (`403 node_binding_mismatch`). The service secret plus an owner header is no longer accepted there; the secret still guards the commands the api sends to the node. Needs a core with ADR-175 (oshal #1080). Enroll and install: save the minted token to a file only you can read, then run `install-engine.sh` with `EMBODIED_NODE_TOKEN_FILE=<file>` (and `EMBODIED_PX4_NODE_TOKEN_FILE` for the PX4 node, enrolled as `embodied-px4`).

0.17.3 adds the company audience view beside the family one (ADR-164 D6): Studio, Orbit and Commons (the Business shells) open this package's first surface with `?audience=company`, and the shared kit paints the same account-scoped card in the company grammar; the reads and the model are unchanged. Proven by `tests/audience-view.test.cjs` (Test Lab case `audience-view`) and the store's `scripts/audience-views.browser.cjs` over `tests/audience-view.fixture.cjs`, which expects the same card under both audiences.

Drones are the eyes, a detached rolling six-axis arm is the hands, the swarm plans, you hold
command — and **the machine knows only what its sensors have seen.** This package is the
simulation environment for that machine. Everything in it is simulated and every view says so. It
exists so the controls and the integrations are built and proven before a motor turns
(ADR-151,
hardware design).

## The loop

1. **Explore.** The room starts entirely unknown. The base LiDAR sweeps, the drone scans from its
   pad, climbs, and flies frontier to frontier — only through space it has already seen free —
   scanning as it goes. Every ray carves free space into a 3-D occupancy map and marks what it hit;
   a 2.5-D height map rides on top so a 2 cm plate survives 5 cm voxels. **Drone first** sends the
   drone blind with the rover parked: its upward ranger clears the column it climbs through.
   The drone's pose is an *estimate*: it drifts in flight by a deterministic odometry model, and
   every sweep is registered against the map already built (point-to-plane, against the exact
   hit points the map kept) before it is integrated. A 10 cm error comes back under a millimetre;
   a registration that will not converge is "lost"; landing on the pad re-anchors it. A lost drone
   now **recovers on its own**: it climbs, runs a global search around its belief (every pose on a
   5 cm / 2° grid within 60 cm and 20°, scored by the wall returns that land in mapped voxels, spread
   evenly by direction; accepted only when the best pose stands clearly above the rest and refines to
   a converged, observable fit), failing that flies back along its registered trail to the pad, where
   the fix re-anchors it, and failing that too lands where it is and declares itself grounded. A
   registration also says when it could not measure a shift along one direction (one wall seen
   head-on) and leaves dead reckoning standing there. The 3-D view draws the believed pose, and the true one as a ghost when they
   differ (sim only). **Drone sensors** (header, applied on Reset world) chooses what the drone
   carries: the 3-D LiDAR we would buy, or the 2-D ring plus downward depth camera of the drone
   we print. The printed set flies in its own scan plane, holds altitude on a nadir ranger,
   registers in the plane against walls at any height, and explores by where its camera will learn
   the most; on this kitchen it sees 93 % of the column tops in 12 goals and finds every dish. Every
   flight guard keeps the fit's real hull (from the parts model) plus 5 cm from mapped voxels, the same
   hull the physics plant collides with.
   **Room** (header, applied on Reset world) picks the hidden scene the machine starts in: the
   kitchen, or a studio with a desk, a two-shelf unit and a bench — every scene is plain data and
   the discovery reads only the map, never the scene.
   **Truth model** (header, applied on Reset world) chooses what moves the drone's TRUE pose:
   the kinematic odometry drift model, or the **physics plant** — the package's MuJoCo engine
   container flies the printed drone's parts model (the MJCF is generated from it) toward the
   setpoint the autopilot ramps, under a seeded gust, with real contacts; its rays from the true
   pose are the sensor frames. The belief dead-reckons the commanded motion, holds a phase until
   the plant reports it has settled, and is corrected by the same registration; every guard, the
   map and the planners are unchanged. A drone-first exploration runs to done on MuJoCo. A **policy**
   trained in the engine container (hover, then one leg; PPO against the plant's own controller) may
   fly the plant only after its recorded flight has passed *this* world's guards — the certification
   gate — and then only through the same plan rails and confirm as everything else. The engine
   container is also a **node on the swarm rail** (ADR-099): it heartbeats into the package's
   `/api/embodied/nodes` mount with its own device credential (ADR-175: enrolled once per node, bound to
   that node id and its owner), and a world can run on it (the `rail node` truth model) — the plant then flies over the
   node's own command channel, every step an authenticated envelope, through the unchanged guards.
   A node belongs to one person (ADR-114): the owner is the account that enrolled its credential, and
   only that owner's worlds see it. A **PX4 flight stack** (the official SITL image, SIH physics) joins as that `drone`
   node — `install-engine.sh --with-px4` — flown over MAVLink in OFFBOARD, its own estimate the truth,
   the scene cast from that pose for rays and contacts, `clone` refused so the rehearsal runs on the
   kinematic twin (B6; a drone-first exploration ran to done on it in the sandbox). On a box whose
   app gate requires a person's identity for every package call (ADR-149 enforce) the api refuses a
   node's heartbeats today — a core decision recorded in BACKLOG B20; the dialled bridge still works.
2. **Discover.** From the map alone: a *surface* is a patch of columns at one height with clearance
   above it (the floor, counters, the sink basin, a shelf); an *object* is a bump standing on a
   surface, small enough to lift, its class guessed from its size only. Ids (`surf-N`, `obj-N`)
   stay stable across scans; you or the concierge can label them.
3. **Draft.** A clear-surface plan is drafted against discovered ids: standoffs are searched in the
   discovered grid, grasps are at mapped centroids, slots are free area on the discovered surface.
   The plan is rehearsed on a clone of the world before you see Execute.
4. **Execute.** You confirm; every kinetic step is re-validated live against the map. Unknown space
   blocks the base, the drone and the arm (except the machine's own bubble); a mapped voxel blocks
   the arm except the thing it is grasping or setting down; the tip budget must carry the load.
5. **Verify and re-draft.** The wrist camera looks before and after each grasp; the drone re-scans
   both surfaces at the end, and the plan fails if the map disagrees with its intent — for example
   an object the first survey missed. You draft again against the new map.

**The hands, designed the same way.** The arm is a parts model too (ADR-152 D1): a desk-class six-axis
arm on 12 V serial-bus servos, 0.415 m of reach and 0.15 kg of payload, sized by searching for each
joint's worst pose within its limits and giving it the simplest drive that holds it — one servo, two in
parallel, or a printed belt stage. `GET /build/arm` is the design, `design.md` is the document, each
part opens in CAD Studio, and `GET /physics/arm/mjcf` is the MuJoCo model generated from the same
numbers. **The design is checked against physics, not asserted:** `POST /physics/arm/check` has the
engine container hold the payload in each worst pose and run the taught pick-and-place, then reports
what it measured beside what the design expected (ADR-152 D5 task 3; a learned policy that must beat
that baseline is BACKLOG B21).

The machine's world is also the only thing the surface draws: a 3-D orbit view of the mapped
voxels, the discovered surfaces and objects, the rover with its arm model and the drone, plus the
simulated depth pictures from the drone and wrist cameras. The hidden scene is never shown.

Everything is **deterministic**: no model, no seed. Same room, same scans, same map, same plan. The
one inline concierge (`embodied-operator`) reads the discovered world, labels what is obvious,
proposes approval-gated drafted plans (`embodied-propose-draft`, surfaced with their rehearsal
verdict for explicit human confirmation), and explains rehearsals and refusals; it never moves a node.

Kept from earlier: **fetch from the fridge**, where the fridge door is a *taught fixture* (hinge,
handle, 60 N seal — the hardware design's tipping case). Its drives run on the discovered map and
the machine scans into the opening before reaching, but the door itself is declared, not discovered.

## Use it

Open the cockpit tile **Embodied Swarm** (`/cockpit/?app=embodied`).

- **Explore the room** (header button) drafts and executes the exploration after a confirm; tick
  **drone first (rover parked)** to send the drone alone.
- **Discovered world — 3-D**: drag to orbit, wheel to zoom. Mapped voxels by height, discovered
  surfaces (green) and objects (amber, with their guessed class), the rover and arm (blue/amber),
  the drone (purple), the last LiDAR sweep (white dots).
- **Pictures**: what the drone and wrist cameras see right now, rendered from the same rays the map
  integrates, watermarked SIMULATED.
- **Discovered surfaces & objects**: ids, heights, areas, guesses; type a label to name one.
- **Task**: *Explore*, *Close look (wall-adjacent surface)* (`survey-surface` — low, close
  wrist-camera sweep from two laterally separated standoffs over any surface within 15 cm of a
  mapped wall before drafting against it), *Clear a discovered surface* (from/to are discovered
  ids; automatically prepends the two-standoff close look when the source surface is near a wall
  and not yet inspected), *Fetch a discovered object* (one discovered object to a discovered
  surface, leaving siblings in place), *Tidy floor onto a surface* (gathers discovered floor
  objects at low lift height back onto an
  elevated surface), or *Fetch from the fridge*. **Draft plan**, read the rehearsal verdict,
  **Execute** (confirm), **Abort**.
- **Manual control**: **Take command** first; scan with the base LiDAR, the wrist camera or the drone
  LiDAR; jog the base, lift, arm and gripper; **Recover** runs one global-search sweep for a drone that
  reports itself lost; every button goes through the same guards a plan does.
- **Command log**: every command by every actor with its outcome and refusal reason.
- **Physics engine** (header status): whether the engine container is reachable, with the install
  command when it is not. The kinematic truth model needs nothing; the physics one needs
  `engine/install-engine.sh` run once on the box (it builds the image locally and self-tests it).
  Beside it, the **rail**: which nodes have heartbeat in; every online node is a truth-model option,
  `rail node <id>`, applied on Reset world, and the node panel says which node flies the plant.
- **Policies**: the training reports the container wrote (both scores, the three-facet verdict),
  **Certify** replays a report's recorded flight through this world's fence and map guards — explore
  first, or it is refused as unknown space — and a certified policy appears in the controller
  selector next to the truth model; Reset world on physics with it, and the plant is flown by the
  policy through the same rails.
- **Build the drone**: the parts model behind the sim for either fit — layout, momentum-theory
  sizing at the summed mass budget, every printed part with its CAD Studio program, the bought
  parts. **Open in CAD Studio** turns a part into a real CAD model (STEP, STL, drawings) in the
  CAD Studio package; **design as markdown** is what the hardware design document pastes in.

## Family audience view (0.17.2)

The Jarvis Home shell opens the surface as `/api/embodied/app?audience=family` (ADR-164 D6). The shared kit
(`/shared/ui/js/app-view.js`, loaded right after the theme bootstrap) paints the signed-in account's own saved robot
jobs in plain words: how many jobs were planned, finished, and stopped or called off, and how many commands were
refused in the last seven days, whatever refused them (all four from `GET /home-summary`); a title naming the newest job's
state; and the latest jobs as tiles saying what each was (map the room, clear a surface, fetch from the fridge), how
far it got (a step only from an ended run: `current_step` is saved when a run ends), whether its dry run (the saved
rehearsal) passed, and when. On open it makes exactly two reads, `GET /tasks` and `GET /home-summary`, owner-scoped
SELECTs under the caller's session. It never reads the world (`/state`, `/world`, `/world/voxels`, `/picture` and
`/camera` create the owner's simulation, and all but `/world/voxels` advance it), the physics engine
(`/physics/status`, `/physics/reports`), the designs, the scenes or the command log, and it never plans, runs,
aborts, stops or resets anything. The one action and the escape open Embodied Swarm in the cockpit. Signed out,
refused, a count the summary could not check, a failed read, an unreadable answer and an unreachable server are each
named. Any other request runs the full page unchanged: the whole surface script is one function whose one call is
gated on the kit's decision.

```bash
node --test embodied/tests/audience-view.test.cjs
OSHAL_FRAMEWORK=<core checkout> node scripts/audience-views.browser.cjs embodied
```

The first runs from the store root with no browser: the static kit contract, the view's behaviour over the package's
real `GET /tasks` mount and `GET /home-summary` route (express and the framework aliases stubbed, a stub pool), and
the gate on the surface script. The second drives `tests/audience-view.fixture.cjs` over the real page and the real
kit in headless Chromium. The first is registered as the `audience-view` case of the Lab catalog.

## Package layout

| Path | What |
|---|---|
| `src-routes/engine/sense/` | ray/box casting, LiDAR sweeps, depth pictures |
| `src-routes/engine/world/` | voxel map + height map, discovery, the tracked world model, frontier exploration, the hidden scenes (`scene.ts` the shape and the kitchen, `scenes.ts` the registry, the studio and the validator), the 2-D grid |
| `src-routes/engine/{math,arm,base,drone,nodes,plan,control,sim}/` | kinematics, base and stability, drone, capability manifests, planners, executor, command authority, the simulation core |
| `src-routes/engine/design/` | the drone designer: propulsion sizing, airframe parts as CAD Studio programs, the parts model, the design tables |
| `src-routes/engine/design/parts-catalog.{json,ts}` | **the bought parts this package owns, as data (ADR-152 D1)**: one committed row per real part — the two drone motors and the arm's 12 V STS3215 — with identity, mass, price, a source line and the propulsion (KV) or joint-drive block. `DRONE_FITS[...].motor` and `STS3215_12V` are built from these rows by id; Circuit Lab reads the compiled copy (`routes/engine/design/parts-catalog.json`) as data instead of restating the part |
| `src-routes/engine/design/{servos,arm-parts,arm-design,arm-markdown}.ts` | the arm we print: the servo class and its drive rules, the parts as CAD Studio programs, the sizing (worst-pose search, drives, budgets, the arm spec) and the design document |
| `src-routes/engine/design/{hexapod-spec,hexapod-parts,hexapod-parts-body,hexapod-design,hexapod-markdown}.ts`, `src-routes/engine/physics/hexapod-mjcf.ts`, `src-routes/engine/node/hexapod-node.ts`, `engine/{embodied_hexapod,hexapod_gaits,hexapod_bus,hexapod_gait,hexapod_spec}.py`, `engine/container/embodied_hexapod_node.py`, `engine/tasks/{hexapod_walk,hexapod_certify}.py`, `engine/hexapod_policy.py` | **the spider we print (ADR-202)**: the contract every lane builds from, the design and its parts, the MJCF and the plant, the controller node that runs in the container and on the Pi, the training task. The Spider Design Studio screen retired in 0.19.8 (ADR-203 D5): the spider is one product of the `design-studio` package, whose posters read `/build/hexapod`, `/physics/status`, `/physics/reports`, `/physics/hexapod/mjcf` and the gate through the person's session |
| `src-routes/engine/medium/` | **the medium as a parameter (ADR-160 D7)**: `medium-properties.json` is ONE committed data row per medium — the values, with the foreign constant each came from — and `medium.ts` is the record, the three implementations (vacuum, air, seawater), the force-model declaration and the named refusals |
| `src-routes/engine/physics/hull-mjcf.ts` | the autonomous explorer's hull as ONE SOLID from the study's published envelope and all-up mass, dropped into a chosen medium: the analytic free fall, the MJCF the plant loads, and the flotation question refused by name |
| `src-routes/engine/physics/` | the physics lane's TypeScript half: MJCF from the parts model, the `PhysicsPlant` / `DroneNode` seam, the synchronous bridge client (a worker thread owns the socket, or POSTs command envelopes to a node on the rail) |
| `src-routes/engine/node/` | the node rail's api half: the fleet (nodes minted by heartbeat, liveness by staleness) and `RailDroneNode`, the sim's drone when a node on the rail flies it |
| `src-routes/embodied-node-routes.ts` | the `/api/embodied/nodes` mount (`auth: service`): heartbeat ingest and the machine listing |
| `engine/` | the physics engine container: `embodied_worker.py` (MuJoCo plant, cascaded controller, gust, ray sensors), `embodied_arm.py` (the printed arm's plant: inverse kinematics, the hold test, the taught pick-and-place), `tasks/reach_grasp.py` (task 3's baseline and environment), `embodied_plant.py` + `tasks/plant_reach.py` (ADR-203 D9: the plant generated from a design-studio spec for any machine, the reach task from the brief, the PD baseline, PPO residuals, the gate reusing `hexapod_certify.py`'s functions; both runtime files in the build hash), `container/` (the JSON-lines bridge, the node-rail front `embodied_engine_node.py`, the PX4 node `embodied_px4_node.py`, Dockerfile, compose), `crosscheck/` (B28: the PX4 cross-check harness, its divergence, the declared F450 and `run-leg.sh`), `tasks/` (the hover-and-leg Gymnasium task, PPO training and the PID baseline evaluation), `tests/` (stdlib self-running `run_all.py` + 15 suites + the generated MJCF fixtures, zero pytest), `install-engine.sh` |
| `routes/` | compiled JS the loader mounts |
| `tools/embodied.html`, `tools/embodied.js` | the cockpit surface (3-D view, pictures, world, tasks, manual control) |
| `migrations/001-embodied.sql` | two owner-RLS tables: `embodied_task`, `embodied_command_log` |
| `personas/embodied-operator.yaml` | the inline concierge |
| `tests/engine-*.test.js`, `tests/helpers.js` | dependency-free plain-node suites against the compiled engine |
| `tests/routes.core.test.js` | the routes over loopback HTTP (needs a framework checkout) |
| `tests/surface.core.spec.mjs`, `tests/surface.core.fixture.mjs`, `tests/routes.harness.js` | the tile in headless Chromium over the real routes on loopback (needs a framework checkout) |
| `tests/engine-physics.test.js`, `tests/fake-plant.js` | the physics lane without a container: MJCF = fixture, the plant seam on a plant double |
| `tests/engine-parts-catalog.test.js` | the owned bought-part rows: the fits and the arm servo expose exactly their row, every figure the design documents print is pinned at its value from before the rows moved out of code, a copy of the compiled engine with an edited row moves the mass budget, the price and the joint sizing (a read, not a copy), a missing or malformed row fails the load by name, and the compiled JSON equals the source rows |
| `tests/engine-medium.test.js` | ADR-160 S1's guard: the real generators driven with each of the three media, the hull against the published study, the fall against h − g t²/2, each refusal raised by its own name, and an inventory of every medium-property literal left in package code |
| `engine/tests/test_hull_fall.py` | the same hull on the REAL MuJoCo plant: it falls at g and lands. Run on the box in `oshal-embodied-engine` (MuJoCo 3.3.5) — **3 cases, 3 passed**. It asserts a *discrete* trajectory: the fall is checked on `qvel`, which is `-g*t` exactly, while the bounds on `cvel` (one step stale, `g*dt`) and on height against `h - g t²/2` (leading it by `g*dt*t/2`) are derived from `model.opt.timestep` rather than chosen. The file drives its own three cases under `__main__`, because the engine image ships no pytest |
| `tests/engine-physics.live.test.js` | the simulation on the real MuJoCo plant behind a running engine bridge (`EMBODIED_ENGINE_ADDR`) |
| `tests/engine-node.test.js`, `tests/fake-node.js`, `tests/fake-node-worker.js` | the node rail without a container: the fleet, and a node double on loopback (a worker thread speaking exactly the Python front's rail) flown by the sim |
| `engine/tests/test_px4_node.py` | the PX4 node without a flight stack: the room frame from the vehicle at rest, the phase machine (takeoff arms and engages OFFBOARD, hover settles, LAND settles on the ground, a pose inside a solid is a contact, one vehicle only) against a link double, and the link itself over a real local UDP seam — one socket on a fixed port, the target system learned from the heartbeat, the setpoint on the wire commanding position and yaw; the real stack is proven by the sandbox recipe in the core runbook |
| `engine/crosscheck/px4_crosscheck.py`, `engine/crosscheck/divergence.py`, `engine/crosscheck/f450-sih.params.json`, `engine/crosscheck/run-leg.sh` | **the PX4 cross-check (B28)**: one fixed, versioned manoeuvre (takeoff to 2 m, 5 m north, a 90° yaw, a 10 s hover, LAND) flown in OFFBOARD through a PX4 stack and recorded on the vehicle's clock — `--backend sih` is the node's own vehicle (PX4's SIH physics), `--backend external` is PX4 `none_iris` in lockstep with an outside simulator on TCP 4560 (compose profile `px4-external`). The vehicle is one declared file: its SIH values go in by PARAM_SET where SIH flies, its allocator geometry on both, every value confirmed by the PARAM_VALUE echo, the controller read back so two runs by different controllers are refused. The divergence aligns each commanded phase from its own command, resamples both runs onto one clock and reports per-axis RMS/max position and yaw error and per-leg rise, overshoot and settling against declared tolerances — a metric past its tolerance is a FINDING about one of the two models, never a verdict on which. `run-leg.sh` flies one leg on a private docker network and removes everything after |
| `engine/tests/test_px4_crosscheck.py`, `tests/engine-crosscheck.test.js` | the cross-check without a flight stack: a PX4 double in simulated time drives the real harness end to end — the vehicle file follows from its declared inputs, the file maps to PARAM_SET per backend, a non-SITL airframe and an unconfirmed parameter stop the run before anything is armed, segments are timed on the vehicle's clock (a lockstep simulator at half speed flies the same trajectory), alignment removes a boot-time offset, a command sent a tick late is not a model difference, a known 0.5 m offset is measured exactly and goes red, step metrics match a closed form, every refusal is named, the CLI exits by verdict. Standard library only with its own runner (the engine image ships no pytest); the node wrapper runs it in the `engine-*` glob under the first python that starts and is red if a declared case did not run |
| `tests/engine-arm.test.js`, `engine/tests/test_arm.py` | the printed arm: the gravity torque a hand can check, the worst pose staying above the bench, every joint's drive, the parts against CAD Studio's contract, the model against its fixture — and in Python the plant itself: inverse kinematics that refuses a pose through the bench, a servo carrying what the design said, the taught pick-and-place placing the block, and the check's four verdicts |
| `tests/engine-node.live.test.js` | the real plant as a node: the Python bridge started as a node (`EMBODIED_PYTHON`) heartbeats into the real routes and the sim explores on it |
| `tests/audience-view.test.cjs`, `tests/audience-view.fixture.cjs` | the family audience view (ADR-164 D6): its contract, its behaviour over the real `GET /tasks` and `GET /home-summary` routes and the surface script's gate; and the fixture the store's headless-Chromium harness drives |
| `tests/test-lab.yaml` | the AI Test Lab catalog |
| `docs/ARCHITECTURE.md` | the contract — frames, sensing, mapping, discovery, primitives, guards, plan steps, what is not modelled |
| `BACKLOG.md` | deferred work with done-when criteria |

## Build and test

```bash
node /path/to/oshal/node_modules/typescript/bin/tsc -p embodied/src-routes/tsconfig.json && find embodied/routes -name '*.js.map' -delete
cd embodied && node --test "tests/engine-*.test.js"
OSHAL_CORE_DIR=/path/to/oshal node --test tests/routes.core.test.js
OSHAL_CORE_DIR=/path/to/oshal node --test tests/surface.core.spec.mjs
# the physics engine: its own tests, the bridge on loopback, the live suite against it
python -m venv .venv && .venv/Scripts/pip install -r engine/requirements.txt -c engine/requirements-lock.txt --extra-index-url https://download.pytorch.org/whl/cpu
# run all 15 Python engine suites inside the shipped engine image (zero pytest):
docker run --rm -v "$PWD/engine:/work:ro" oshal-embodied-engine:local python /work/tests/run_all.py
# ADR-160 S1 on the REAL plant: the hull falls at g. NO pytest -- the engine image ships none, so the file
# drives its own three cases and exits non-zero on any failure. This is the run that proved it (3 passed,
# MuJoCo 3.3.5); stream the file and its fixture in, because docker cp cannot write to that container's tmpfs.
docker exec oshal-embodied-engine sh -c 'mkdir -p /tmp/s1/fixtures'
docker exec -i oshal-embodied-engine sh -c 'cat > /tmp/s1/fixtures/explorer-hull-air.xml' < engine/tests/fixtures/explorer-hull-air.xml
docker exec -i oshal-embodied-engine sh -c 'cat > /tmp/s1/test_hull_fall.py' < engine/tests/test_hull_fall.py
docker exec oshal-embodied-engine python /tmp/s1/test_hull_fall.py
.venv/Scripts/python engine/tests/test_hull_fall.py                # the same three cases in the venv above; mujoco is its only import
python engine/tests/test_px4_crosscheck.py                         # B28, the PX4 cross-check without a flight stack: 14 cases, standard library only, its own runner
bash engine/crosscheck/run-leg.sh sih ./reports/crosscheck         # the SIH leg standalone: private network, the PX4 SITL image, torn down after; writes sih-trajectory.json
python engine/crosscheck/divergence.py a.json b.json --out d.json  # two legs -> the divergence (exit 0 agree, 1 diverge, 2 refused); --self-check one.json
.venv/Scripts/python engine/container/embodied_engine_bridge.py --host 127.0.0.1 --port 7413 &
EMBODIED_ENGINE_ADDR=127.0.0.1:7413 node --test tests/engine-physics.live.test.js
EMBODIED_PYTHON=.venv/Scripts/python OSHAL_CORE_DIR=/path/to/oshal node --test tests/engine-node.live.test.js   # the plant as a node on the rail
EMBODIED_RESIDUAL_SCALE=0.1 .venv/Scripts/python engine/tasks/train_hover.py --residual --timesteps 400000 --seed 0 --out ./reports   # a training experiment with a tighter residual bound
# the rail on the box's own api image, beside the stack: the sandbox recipe is in the core runbook docs/runbooks/embodied-tile.md
.venv/Scripts/python engine/tasks/train_hover.py --timesteps 80000 --seed 0 --out ./reports   # PPO vs the PID baseline → reports/hover-leg-seed0.json
# ADR-202, the spider-18: the plant on MuJoCo (self-running, no pytest), the generator and routes, the node seam
.venv/Scripts/python engine/tests/test_hexapod.py                   # 11 cases: stands, walks, walks inverted, recovers from a roll, hops, jumps on the spring
node --test tests/engine-hexapod-physics.test.js tests/engine-hexapod-node.test.js
.venv/Scripts/python engine/tests/test_hexapod_node.py && .venv/Scripts/python engine/tests/test_hexapod_bus.py
.venv/Scripts/python engine/tests/test_hexapod_certify.py          # B30: the certification gate on the real engine (trains a throwaway policy, ~30 s)
.venv/Scripts/python engine/tests/test_hexapod_policy.py           # B30: the Pi runtime - the certified policy exports within 1e-5 of torch and the node-side player equals the plant-side controller step for step
# ADR-203 D9, the plant from a design (any machine): the builder, the reach task and its gate on the real engine (self-running, no pytest), the routes with a fake bridge
.venv/Scripts/python engine/tests/test_plant.py                     # 8 cases: masses, joint types, actuator limits from the rows through the ratio, a mesh part, the IMU and the state, inverse kinematics exact on one joint and the gravity sag, cycles and loose parts refused by name, the bridge dispatch
.venv/Scripts/python engine/tests/test_plant_reach.py               # 8 cases: the task from the brief's numbers, the observation, the PD baseline lifting 2 kg to 300 mm inside 5 s on the lift fixture, the aggregate and verdict, the reports, the gate and its refusals, the policy door, a training job
node --test tests/engine-plant-physics.test.js                     # the plant routes with a fake bridge in the engine's real reply shapes, the drive catalog, the runtime-file list parity
.venv/Scripts/python engine/tasks/plant_reach.py --spec engine/tests/fixtures/lift-1-spec.json --task engine/tests/fixtures/lift-1-task.json --project lift-1 --timesteps 60000 --seed 0 --out ./reports   # the lift's reach policy; --timesteps 0 scores the PD baseline alone
.venv/Scripts/python engine/tasks/hexapod_walk.py --task walk --timesteps 300000 --seed 0 --out ./reports   # or --task inverted | --task jump --jump legs-hop|latched-spring; --baseline-only scores the gait alone
.venv/Scripts/python engine/tasks/hexapod_walk.py --task walk --recipe shape --envs 8 --timesteps 1000000 --seed 0 --out ./reports   # B30: six stride scales, a swing and a step-rate scale on the CPG, eight parallel environments
EMBODIED_HEXAPOD_REWARD=cot EMBODIED_HEXAPOD_W_TORQUE=1.0 EMBODIED_HEXAPOD_TORQUE_LIMIT_NM=1.47 EMBODIED_HEXAPOD_ROLL_FRACTION=0.5 .venv/Scripts/python engine/tasks/hexapod_walk.py --task walk --recipe shape --envs 4 --timesteps 1000000 --seed 1 --out ./reports   # the recipe that produced the first certified gait (docs/training/2026-10-30-spider-18-certified)
python engine/container/embodied_hexapod_node.py --selftest        # the controller node on its fake body; --backend plant|serial|fake
node scripts/hexapod-prints.mjs ./prints                           # the print set: 13 STL files through CAD Studio's engine image, PRINT-SHEET.md, bom.csv, manifest.json (7 s)
# The trained brain on the Pi (B30): copy engine/{hexapod_spec,hexapod_gait,hexapod_bus,hexapod_gaits,hexapod_policy}.py and
# engine/container/{embodied_engine_node,embodied_hexapod_backends,embodied_hexapod_node}.py beside each other, apt install python3-numpy,
# the certified policy's weights file ships in the engine (engine/policies/hexapod-walk-ppo-shape-seed1.weights.json,
# exported through the gate's door by hexapod_policy.export_policy) in EMBODIED_HEXAPOD_POLICY_DIR (default engine/policies), then
# load {controller: "policy:hexapod-walk-ppo-shape-seed1.zip"} and walk: the node makes the targets from the policy through the
# mirror rule it decides, on the serial body as on the fake one. The plant body keeps the plant-side controller (same policy, same targets).
# on the box: build and start the engine container beside the stack, self-tested
docker exec oshal-local-api sh /app/workspace-shared/deployed-apps/embodied/engine/install-engine.sh
```

## Routes (`/api/embodied`, OIDC)

| Method and path | What |
|---|---|
| `GET /app`, `GET /assets/embodied.js` | the surface |
| `GET /capabilities` | both nodes' validated capability manifests, tasks, sensors, limits |
| `GET /state` | the caller's machine snapshot + discovered world + control state (advances the world by wall-clock, ≤ 2 s per read) |
| `GET /world` | the discovered world: map statistics, surfaces, objects |
| `GET /world/voxels` | occupied voxel indices for the 3-D view |
| `GET /picture?sensor=drone\|rover\|wrist` | a simulated depth picture (RGB base64) from that camera, not integrated |
| `POST /scan {sensor}` | a manual sensor sweep while holding command; integrates into the map |
| `POST /world/label {id, label}` | name a discovered surface or object |
| `GET /camera` | the drone's detection frame (the scripted survey model) |
| `GET /build/drone?fit=recon-mini\|recon-3d` | the drone design: layout, sizing, printed parts with CAD programs, bought parts, mass budget, print rules (generated) |
| `GET /build/drone/parts/:id?fit=` | one part, with the exact body to `POST /api/cad-studio/models` |
| `GET /build/drone/design.md?fit=` | the design as markdown |
| `POST /world/reset {scenario?, sensorSet?, backend?, arm?, seed?}` | a fresh, unknown world in the named hidden scene (`kitchen` default, `studio`, or one of this owner's imported `scan:<scanId>` scenes; 400 `unknown_scenario` listing what this owner may choose; all of them in `/capabilities.scenarios`) with the chosen drone sensor set, `recon-3d` (default) or `recon-mini`, on the chosen truth model, `kinematic` (default) or `physics` with a gust seed (409 while a task executes; 400 for an unknown set or backend; 503 `physics_unavailable` with the install command when the engine container is down, stale or unreachable). `arm` chooses the ARM's truth model the same way (B22): `kinematic` (default) or `physics`, which stands the printed desk-6 arm up as a MuJoCo plant AT THE CARRIAGE POSE with the scene's own solids around it and gives the world the printed arm's kinematics, so the belief and the physics are the same machine — 422 `arm_mount_refused` when the base would stand outside the room or inside a solid, 400 `unknown_arm_backend`, and **501 `arm_node_unavailable`** for `arm:'node'`: an arm on the swarm rail is blocked by the core ADR-149 identity gate (see BACKLOG B20/B22), not by anything this package can change. |
| `POST /world/scenes/import-artifact {ref}` | **fly a scanned room** — the ADR-139 `accepts` destination for `application/vnd.oshal.embodied-scene+json`: redeems the handle through the kernel relay **as the caller**, holds the `{scene, stats, scanId, title}` envelope to the engine's bounds (span 1.5–20 m, ceiling 1.6–5 m, ≤ 400 m³, 1–2000 solids) and to `validateScene`, then registers it for this owner as scenario `scan:<scanId>` (201). Every refusal names the rule it broke — 415 `unsupported_type`, 400/422 `scene_refused` with `rule` and the issues — and registers nothing.
| `GET /physics/status` | the engine bridge's hello (engine, version, build hash) against the package's engine tree hash, the install command, the backends, the nodes on the rail (online, stale build, latest telemetry, last events) and whether the rail is configured |
| `POST /world/reset {backend: 'node', node: '<id>'}` | a physics world on a node that joined the rail — the plant (`embodied-plant`) or a vehicle (`embodied-px4`, kind `drone`: its own flight stack is the controller, `px4`) — (404 `unknown_node`; 503 `node_offline` after 15 s of silence; 503 `node_unavailable` with the reason when the node refuses the secret or its build is not this package's engine tree) |
| `POST /api/embodied/nodes/heartbeat` | **the rail** (its own mount, `auth: node`, core ADR-175: only a device credential enrolled for this node id, never a browser or the swarm secret; the owner is whoever enrolled the credential, and only that person's worlds see or fly the node) — a node joins or refreshes: id (must equal the credential's node id, else 403 `node_binding_mismatch`), kind (`plant` accepts `load`; `drone` is one body), the endpoint the api dials back (an allowed host only), protocol, engine, version, build hash, sessions, telemetry, events since the ack; answers the ack cursor and the node's command key (400 on a malformed body, a disallowed endpoint host, a node of someone else, or a full fleet) |
| `GET /api/embodied/nodes` | the fleet, for machines |
| `GET /physics/media` | **the medium as a parameter (ADR-160 D7)**: the three medium records this package implements (gravity vector, density, dynamic viscosity — kinematic is derived, never stored twice — speed of sound and temperature where the medium can answer and `null` where it cannot, its field, its free surface or none, the band it answers over and the provenance of every value), both force models with the properties they require and the media their authors declare them valid in, and the three named refusals |
| `GET /physics/hull?medium=&dropHeightM=` | **drop the explorer hull** as one solid built from the design study's published 300 mm envelope and 24.7 kg all-up mass: the medium that answered, the analytic free fall the plant reproduces, the MJCF it loads, what is not modelled, and the flotation question refused by name in the same answer. In **air** it falls at g. In **seawater** it is 422 `model_not_valid_in_medium: rigid-body-plant, seawater` — a refusal, never a plausible float, because nothing here models a free surface. Outside the medium's own band, 422 `medium_outside_validity`; a medium this package does not implement is 400 `unknown_medium` and is never substituted. The answer is `oshal.run-result/1`: it carries the run's medium id and the **engine fingerprints** (ADR-160 D5) — the installed package version, the compiled engine tree's build hash, which plant answered and the MuJoCo tree the scene targets — and the tile refuses to draw a run that arrives without them. A package that cannot read its own manifest version answers 503 `run_unfingerprinted` rather than an unlabelled run |
| `GET /physics/hull/mjcf?medium=&dropHeightM=` | the same scene as MuJoCo XML, with the chosen medium's gravity in its `<option>` and neither density nor viscosity — this plant makes no fluid claim |
| `GET /physics/mjcf?fit=` | the MuJoCo model generated from the parts model for a fit (what the container loads) |
| `GET /build/arm`, `GET /build/arm/design.md`, `GET /build/arm/parts/:partId` | the printed arm: its design (joints, drives, parts, budgets, the arm spec the sim flies), its document, and one part as a CAD Studio program (400 `unknown_fit`, 404 `unknown_part`) |
| `GET /physics/arm/mjcf?fit=` | the MuJoCo model of the arm, generated from the same design |
| `GET /build/hexapod?fit=spider-18`, `GET /build/hexapod/design.md`, `GET /build/hexapod/parts/:partId`, `GET /build/hexapod/bom.csv` | **the spider we print (ADR-202)**: the design from the contract (`hexapod-spec.ts`) - the mass budget against the 1900 g target (computed 2019 g: it misses, and says so), the worst stance load per joint type against the servo row's continuous torque, thirteen printed parts as CAD Studio programs (built watertight on the real OCCT engine), the bought parts with prices, both jump options as unmeasured, `design.md`, the BOM as CSV; one part with the exact body to `POST /api/cad-studio/models` |
| `GET /physics/hexapod/mjcf?fit=&jump=legs-hop\|latched-spring` | the MuJoCo model of the spider from the design's computed masses |
| `POST /physics/hexapod/check {fit?, jump?, seeds? 1-5}` | the container runs the baselines on that model - stands, walks, walks inverted through the mirror rule, recovers from a roll, hops or jumps - and answers what it measured beside the contract; the report lands in `/physics/reports` as `hexapod-check-<jump>-seed0.json`; 503 `physics_unavailable` with the install hint when the engine is down |
| `POST /physics/hexapod/certify {file}` | the spider's certification gate (B30): the container replays the report's policy and the CPG on the evaluation seeds through the fall limit and the servo's torque limits (the design's continuous torque for the RMS, the stall for the peak), re-measures the verdict and rolls a walk policy over; the certificate is written beside the policy, bound to its sha256 and the engine build, and remembered for this owner (404 unknown report or policy, 422 nothing to certify) |
| `hexapod.load {controller: 'policy:<file>'}` (the plant protocol, from the node's `load`) | the plant plays a certified policy — refused `policy_not_certified` by name without a passing, matching certificate; `hexapod.step {command}` then returns the policy's targets beside the state |
| `GET /build/catalog` | **the owned drive rows as a plant is built from them (ADR-203 D9)**: every servo row's stall torque, no-load speed and the continuous rating the joint sizing holds it to (`servos.ts` CONTINUOUS_FRACTION of the rated stall, the bench fraction the row's source cites), every motor row's KV with a note that it cannot drive a joint; mass, price and the source line beside each |
| `POST /physics/plant/load {project, spec}` | **a plant generated from a design, for any machine (ADR-203 D9)**: the engine builds a MuJoCo model from a design-studio plant spec — each part a body at its joint's frame carrying the kernel's mass (a box of its extents, or its STL as a mesh), the base as ground, hinge / slide / fixed joints as declared, position servos limited to the row's stall torque × the stated gear ratio with the row's torque-speed line as damping, the payload on its part, joint / IMU / payload sensors; the medium's gravity is filled from the air row here. One plant per owner and product. The reply is the load reply with every number the model was built from (400 `bad_spec` naming the field, `unknown_part`; 422 `cycle`, `no_payload`) |
| `GET /physics/plant/state?project=` | the owner's plant now (the state dict and the load reply), or 404 `plant_not_built` |
| `POST /physics/plant/train {project, spec, task, timesteps?, seed?, seeds?}` | the reach task from the brief's numbers (`task: {deltaM | posM, timeS, loadKg?}`): with `timesteps` 0 (the default) the PD baseline on the inverse-kinematics targets is scored now on the evaluation seeds and the report `plant-<project>-reach-seed<S>.json` answered; with steps a PPO run of residuals on those targets starts in the engine as a job (`{started, job}`; 409 `busy` while that file trains) and writes the report with the policy when it finishes. `GET /physics/plant/train` lists the jobs (state, steps done, elapsed) and the default length |
| `POST /physics/plant/certify {file, spec?, seeds?}` | the gate for a generated plant: the report's policy and the PD baseline replayed on the evaluation seeds through each drive's continuous rating (the RMS motor torque over an episode) and stall (the peak), and the brief's time (reached and held within it); the certificate `<policy>.certificate.json` is written beside the policy bound to its sha256, the engine build and the spec's digest, and remembered for this owner (404 `report_not_found` / `policy_not_found`, 422 `no_policy`, `spec_mismatch` when the spec given is another plant's, `mesh_missing` when the report's spec carries mesh digests and no bytes were given) |
| `plant.load {spec, controller: 'policy:<file>'}` / `plant.step {command: {payloadTargetM}}` (the bridge protocol) | the plant plays a certified reach policy — refused `policy_not_certified` without a passing certificate for this engine build AND this spec's digest; the targets are the inverse-kinematics baseline for the command plus the policy's residual |
| `POST /physics/arm/check {fit?, seeds?}` | the container holds the payload in each joint's worst pose and runs the taught pick-and-place; the answer is what it measured beside what the design expected, with four verdicts (400 `bad_seeds` outside 1–5; 503 `physics_unavailable` with the install hint) |
| `GET /physics/reports` | the training reports the container's tasks wrote (PPO vs the PID baseline, the three-facet verdict), the policy files beside them, and this owner's certification verdict per report |
| `POST /physics/certify {file, which?}` | replay a report's recorded flight (`policy` default, or `baseline`) through this owner's fence and map guards; a passing policy is remembered for this owner (404 unknown report, 422 no path) |
| `POST /world/reset {..., controller: 'policy:<file>'}` | a physics world flown by a certified policy instead of the plant's controller (409 `policy_not_certified` otherwise; 400 on the kinematic backend) |
| `POST /tasks/draft` `{task:'explore', maxScans, droneFirst?}` · `{task:'clear-surface', from, to}` (discovered ids) · `{task:'fetch-from-appliance', appliance, object, to}` | plan + rehearsal → a task row (201; 422 when the planner refuses) |
| `GET /tasks`, `GET /tasks/:id` | the caller's tasks |
| `POST /tasks/:id/execute` `{confirm: true}` | fresh rehearsal on the live world, then run (428 without confirm; 409 when refused) |
| `POST /tasks/:id/abort` | stop the run |
| `POST /control/take`, `/release`, `/estop`, `/reset` | command authority |
| `POST /control/command` `{nodeId, command, params}` | a manual command while holding command (409 with the reason when refused; always logged) |
| `GET /log` | the caller's command log |

## What is real and what is not

Real: the sensing geometry, the map, the discovery, the drone's and rover's pose estimation and
scan-to-map registration (including wheel slip / heading bias odometry, lost-rover drive refusal,
and manual wide relocalisation),
the kinematics, the stability budget, the guards, the plan shape, the command log, the rails, and —
on the physics truth model — rigid-body flight of the parts model's mass and estimated inertia,
a cascaded position and attitude controller, a seeded gust, contacts with the room; and — on the physics ARM — force-limited position servos whose measured angles (not their commands) are what every guard reads, the torque each servo exerts, and the arm's contacts with the room's solids. Not real: any
hardware; the sensors are exact (no noise); on the kinematic truth model the drone's and rover's
drifts are fixed deterministic biases per metre rather than measured IMU/encoder logs and nothing
has inertia;
the inertia is an estimate from where the parts sit (weigh and swing-test at assembly); the motor
curves are momentum theory until aero-lab's propeller work lands; the room is a hidden box scene the
rays bounce off; and on the physics arm the room has no free bodies — a grasped object still follows the tool in the simulation, so the physics carries the joints, not the object's own contact dynamics (BACKLOG B22). The world is in memory per signed-in
owner and resets on restart; tasks and the log persist. Read BACKLOG.md for what the
first real node needs.

<!-- oshal-rating:start -->
## Models and requirements

Generated from this package's `rating:` block by `node scripts/ai-usage-ledger.mjs --write`; do not edit by hand.
The rules behind each field are in the store root `AI-USAGE-LEDGER.md` and core ADR-170.

Container memory, MiB low / high: **544 / 2176 (declared)**.

| Feature | Unit | Tier | Generation | Degrade | Tokens per unit | Models verified |
|---|---|---|---|---|---|---|
| embodied-concierge-chat | concierge chat turn | T3 | none | disable | not yet measured | none recorded |
<!-- oshal-rating:end -->
