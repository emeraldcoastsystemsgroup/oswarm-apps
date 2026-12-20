# Circuit Lab

0.9.15 hardens **Circuit Portfolio & Schematic Exports** and keyboard accessibility: strict query key allowlists and array-param rejection (`400`), deterministic portfolio sorting (`updated_desc`, `updated_asc`, `title_asc`, `parts_desc`, `runs_desc`) synced between `#clDesignSort` and attachment links, allowlisted owner-free JSON exports (`GET/HEAD /api/circuit-lab/designs/export.json` and `GET/HEAD /api/circuit-lab/designs/:designId/export.json` with `partsByType`/`wiresByKind` BOM counts), `Cache-Control: private, no-store` + `X-Content-Type-Options: nosniff`, global `[hidden]`, keyboard skip link to `#circuit-workspace`, and `:focus-visible` outlines. Proven by `tests/design-export.test.cjs` and `tests/design-export-browser.test.cjs` (`1440×900` & `412×915` Chromium).

0.9.14 adds owner-scoped **Circuit Portfolio Summary & Formula-Safe CSV Exports** (`src-routes/design-export.ts`, `GET/HEAD /api/circuit-lab/designs/summary`, `GET/HEAD /api/circuit-lab/designs/export.csv`, `GET/HEAD /api/circuit-lab/designs/:designId/parts/export.csv`, and the DOM-only design filter/export toolbar at `/api/circuit-lab/assets/circuit-lab-export.mjs`). Proven by `tests/design-export.test.cjs` and `tests/design-export-browser.test.cjs` (`1440×900` & `412×915` Chromium).

0.9.13 closes BACKLOG B13 (with `cad-studio` `0.5.19`): adds `catalog/bought-parts.json` (`kind: "bought"` mechanical hardware rows with `dimensionsMm`, `massG`, `approxUsd`, `source`, and HTTPS `sourceUrl`), serves it on `GET /api/circuit-lab/catalog/bought-parts`, and publishes `dataExports.bought-parts-catalog` (`consumers: [cad-studio]`) so CAD Studio can attach person-downloaded `ISO-10303-21` STEP files and produce combined printed+bought bills of materials while keeping automated McMaster-Carr API retrieval explicitly disabled (`automatedRetrieval.enabled: false`). Proven by `tests/bought-parts-catalog.test.js`, `cad-studio/tests/b13-bought-bom.test.js`, and `cad-studio/tests/b13-bought-bom-browser.test.cjs`.

0.9.12 closes BACKLOG B17 (with `embodied` `0.20.19` and `animatronics` `0.2.18`): shared motor and servo rows (`bl-2306-1800kv`, `bl-2807-1300kv`, `servo-bus-sts3215-12v`, `servo-micro-9g`, `servo-mg90s`, `servo-mg996r`, `servo-ds3218`, `servo-sts3215-7v4`) now resolve on the native kernel through `package.data.read` against each owner's declared `dataExports` (`embodied:parts-catalog`, `animatronics:servos-catalog`) without requiring sibling directories, keeping fail-closed withholding on refusal. Proven by `tests/shared-parts.test.js` and `tests/shared-parts-native-browser.test.mjs` (`1440×900` & `412×915` Chromium).

0.8.7 adds the family audience view beside the company one (ADR-164 D6): Jarvis (the Home shell) opens this package's first surface with `?audience=family`, and the shared kit paints the same account-scoped card in the family grammar; the reads and the model are unchanged. Proven by `tests/audience-view.test.cjs` (Test Lab case `audience-view`) and the store's `scripts/audience-views.browser.cjs` over `tests/audience-view.fixture.cjs`, which expects the same card under both audiences.

A local circuit **and mechanism** lab the swarm can **drive**. A circuit is parts and wires on a
schematic canvas; a real SPICE solver (ngspice) runs the transient every time it changes. DC
motors and gear trains are part of the **same solve**: a motor's shaft is a rotational node, gears
reflect their loads onto it, and the gears turn on the canvas at their solved speed. Every run keeps
its waveforms, its deck and a report of readings per part — currents, powers, LED brightness,
battery runtime, motor rpm / torque / efficiency / stall, every shaft's rpm — and its warnings
(an unconnected pin, a resistor over its rating, an LED above its maximum, a stalled motor, a gear
nothing drives).

The solver runs in the package's **own container** (`engine/`, the cad-studio / aero-lab shape);
the api verifies the container's engine build hash before the first request, so a stale container
answers with the install command instead of a wrong number.

## Use it

Open `/cockpit/?app=circuit-lab`.

1. **Start** — *New circuit*, or pick an example: a switched LED, an RC charge, a motor with a
   3:1 gearbox, a PWM motor drive, or the spider-18 power system (18 bus servos on a 3S pack with the
   Raspberry Pi behind its buck; ADR-202).
2. **Build** — drag a part from the palette onto the canvas (or click it), drag it into place,
   click one pin then another to wire them (electrical to electrical; shaft to shaft couples two parts; teeth to
   teeth meshes two gears). Select a part to edit its properties in the right rail — a motor,
   servo or stepper can take its nameplate from the catalog; `R` rotates,
   `Delete` removes, `Ctrl+Z` / `Ctrl+Y` undo and redo, `Ctrl+C` / `Ctrl+V` copy and paste, the
   wheel zooms and shift-drag pans. Drag on empty canvas to select several parts and move,
   delete or turn them together (`R` turns the group about its centre); drag a wire's middle
   segment to re-route it, or double-click a wire to give it a bend, drag the bend, double-click it
   away — as many bends as the wire needs; click a wire to plot its
   net. Every edit is saved and, with *run after every edit* ticked,
   solved. Every run is kept; *restore* on any run puts its circuit back.
   *Breadboard* shows the same circuit on a full-size breadboard, laid out for you: drag parts to
   other holes, click a part and press `R` to stand it upright, click hole to hole for a jumper,
   Delete a jumper — the schematic's wires follow, and both always imply the same nets (gears and
   loads stay on the schematic). The board is drawn to scale: a jumper is a straight wire at its
   real length (click it for the mm; the total is under the board), and a part whose own legs
   share a strip is named as shorted.
3. **Run** — set the window (stop, step, start from rest) and press *Run*. The *solver* row
   takes ngspice's reltol, gmin and integration method (trap or gear) for a circuit that needs
   them; left empty, the lab's defaults run with one automatic relaxed retry. The timeline plays the
   run: gears and rotors turn, LEDs glow with their current, a switch flips at its time. Tick
   signals to plot them; the cursor follows the timeline.
4. **Read** — the readings table is the solver's numbers per part, the warnings say what is wrong,
   *values on canvas* writes every net's voltage and every part's current on the schematic at the
   timeline's time, and the downloads give the waveforms (JSON), the deck (`.cir`) and the report.
   A selected gear has *Open in CAD Studio*: its involute outline becomes a printable part.
5. **Or talk** — "add a 470 ohm resistor in series with the LED", "why is the motor stalling",
   "what gear ratio gets the load to 500 rpm". The engineer in the chat rail calls the same
   route-backed tools; the canvas refreshes as it works.

## The contract (the same words the bot reads)

Thirty-one part types — ground, junction, battery, signal source, resistor, potentiometer,
capacitor, inductor, diode, zener, LED, lamp, switch, NPN, N-MOSFET, op-amp, voltage regulator,
relay, 555 timer, H-bridge driver, sequenced pin, step/dir driver, an Arduino Uno with its sketch,
DC motor, hobby servo, stepper motor, gear, load, torsion spring, pulley (with belts),
crank-slider — with their pins, units, defaults and ranges published by
`GET /api/circuit-lab/capabilities` and asserted equal between the Node routes and the Python
worker by spec. Motors are identified from nameplate numbers (nominal volts, stall amps, no-load
rpm and amps); a servo decodes its pulse width and runs a position loop on a geared motor; a
stepper turns one step per pulse on its driver and reports its load angle and lost steps; a load
can carry a constant torque (a lifted weight); a torsion spring, a belt between two pulleys (it
slips at its grip) and a crank-slider make the mechanics non-rigid in the same solve; an Arduino
Uno's sketch is compiled and run in avr8js and its output pins drive the circuit. `catalog/drivers.json` holds ready nameplates with
a source line per number — and where another package already owns a real part, the row READS it
instead of describing it again (all five animatronics servo rows — SG90, MG90S, MG996R, DS3218 and the 7.4 V STS3215 — are animatronics', identity, mass, price and all, with this lab
adding only the operating point it solves at and the reflected rotor inertia; the two brushless drone
motors are embodied's, identity, mass, price and KV, and this lab adds its electrical model and
operating point; the 12 V STS3215 bus servo is embodied's too, read from its jointDrive block, and this
lab adds the 12 V electrical block it solves with; and a `stepper` `sharedPart` reader reads stepper identity and core datasheet specs from any owner while keeping this lab's modelling defaults local). Without the owning package its rows are withheld naming the owner, and the rest
of the catalog is unaffected. The full
contract, the models and the gear-train reflection are in
docs/ARCHITECTURE.md.

## The engine container

The oshal api image is Alpine; the solver runs in a Debian container built locally from the
official Python image plus Debian's `ngspice`, `gcc-avr`, `avr-libc`, `arduino-core-avr` and
`nodejs` packages and the pinned `avr8js` tarball (about 250 MB downloaded on the first build).
When the page says the engine is not answering, run the command it prints — from the host of any
box running the stack:

```sh
docker exec <api-container> sh /app/workspace-shared/deployed-apps/circuit-lab/engine/install-engine.sh
```

It builds the image, starts `oshal-circuit-lab-engine` on the stack network under its own compose
project, and self-tests it: ngspice solves an LED circuit and a motor with a 3:1 gear train to
known numbers. Re-run it whenever the page reports the engine is out of date.

## Tests

| suite | what it proves | runs |
|---|---|---|
| `tests/contract-parts.test.js` | the contract (defaults, ranges, wiring rules, caps, a wire's bend points, the solver knobs), Node ≡ Python library, Node ≡ Python build hash | plain node + python — store-ci |
| `tests/canvas-geometry.test.js` | the schematic geometry: a wire's corners and path, a bend placed without moving the wire, the bend cap, removing bends, a group turned rigidly about its centre, a turn off the canvas refused | plain node — store-ci |
| `tests/engine-client.test.js` | the transport against a fake bridge on loopback (hello, serialisation, refusals, timeouts, busy, drop) | plain node — store-ci |
| `tests/routes.core.test.js` | the routes over loopback HTTP with the real engine client and a fake bridge (gate, create, edits as runs, 422 with the field, owner scoping, artifacts, Home, delete, 503 with the install command) | `OSHAL_CORE_DIR=<core checkout> node --test tests/routes.core.test.js` |
| `engine/tests/test_circuit_worker.py` | the worker on the real ngspice: LED, RC, a switch mid-run, a geared motor, a stalled motor, PWM through a MOSFET, the eight 0.2.0 parts, a servo to its angle at its rated speed, a stepper one step per pulse holding a weight at the textbook load angle and slipping above pull-out, a motor lifting a weight, the mechanism solver's refusals, the protocol; the solver knobs written into the deck and never retried over, a cross-coupled H-bridge + Zener feedback latch refused at explicit defaults, auto-retried at implicit defaults, and solved directly with gear / reltol 0.01 / gmin 1e-9 | `python -m unittest discover -s tests` inside the engine image |
| `tests/surface-editing.core.spec.mjs` | the actual page in headless Chromium over the compiled routes: an example opens, a part dragged from the palette lands where dropped and is solved, pin-to-pin wiring, delete, undo / redo, values on the canvas, restore, the inspector, a marquee group move, a wire re-route, click-a-wire-to-plot, bends placed / dragged / removed, a group turn and its refusal, a part turned on the breadboard with its short named and a jumper's length in mm, the solver knobs | `OSHAL_CORE_DIR=<core checkout> node --test tests/surface-editing.core.spec.mjs` |
| `tests/gear-profile.test.js` | the involute outline and the body handed to CAD Studio, validated against CAD Studio's own contract | plain node — store-ci |
| `tests/driver-catalog.test.js` | every catalog row validates against the contract, and the rows that load are the ones the environment implies — a shared row whose owner package is not installed is withheld naming the owner; embodied's motors and all five animatronics servo rows are read from their owners' rows and agree with their compiled loaders (read-only cross-package) | plain node — store-ci |
| `tests/board-model.test.js` | the breadboard model: footprints (turned ones too), refusals, the automatic layout implies the schematic's nets on every example and the wires rebuilt from a board imply them again, moves / jumpers / reconciliation, shorted parts, jumper spans on the BB830 geometry | plain node — store-ci |
| `tests/surface-bridge.test.js` | the assistant rail: the manifest's surface ops and delegate mode, the page's context op and `circuit_action` vocabulary under the contract's caps, the digest cap on a 200-part circuit | plain node — store-ci |
| `tests/shared-parts.test.js` | a row that names another package as a part's owner READS it: against the real tree all five animatronics servos equal animatronics' own rows (read back through animatronics' loader), against a fixture packages root the answer moves with the owner's numbers (animatronics servos, embodied motors and the stepper reader across flat and nested blocks), an absent or unanswerable owner withholds those rows naming the owner, restating an owned field or leaving the owner's voltage window is refused with the field named, and unknown types stay refused at load. It also copies this package ALONE into an empty directory and runs its own catalog suite there, because a single-package install is how store packages install and must not read as a red package | plain node — store-ci |

| `tests/hexapod-power.test.js` | the spider-18 power example validates and lays out, the STS3215 shared row resolves and is withheld by name, and on the real engine the stance, the stall and the 5 V rail solve inside stated bounds (ADR-202; `docs/evaluations/2026-10-30-hexapod-power.md`) | plain node, the real engine when present |
| `tests/example-evaluations.test.js` | published starter-example evaluation readings (`GET /examples` and `GET /examples/:id/evaluation`) match `docs/evaluations/2026-10-30-hexapod-power.md` with explicit example-solve provenance (`isUserSolve: false`) and 404 honestly for unevaluated or unknown examples | plain node — store-ci |

All twelve are registered in `tests/test-lab.yaml` with their real prerequisites. The 0.6.0 verification
state — which suites have run where, and how to finish the real-solver run and the install — is in
docs/continuing-0.6.0.md.

## The assistant

The lab rides the cockpit's surface-bridge. The page publishes what it is showing — the open
circuit's parts, wires, last readings, warnings and selection, as a capped digest — on every open,
save, run, selection and view change, so the floating assistant answers about the screen the
person is on ("why is the LED dim?" gets the solved current, not a guess). Jarvis edits through
one custom op, `circuit_action` (add / update / remove a part, connect / disconnect, run, restore,
open an example, select, switch view), which lands through the same routes the canvas uses — one
save per action, one solve at the end, and a toast saying what changed. The concierge runs in
delegate mode: a circuit question in the chat is answered by `circuit-lab-engineer` inline through
its tools rather than by a link to the tile.

## Limits, honestly

Lumped circuits and lumped mechanics. A sketch drives the circuit but cannot read it back yet
(`digitalRead` / `analogRead` see the AVR's defaults), no general 2-D linkage layer beyond the
crank-slider, no heat. A brushless motor is
solved as its DC equivalent behind an ESC (the catalog says which of its numbers are typical
rather than measured). A deck the solver refuses at the defaults is retried once with relaxed
tolerances and the report says so; a person who sets the solver's knobs gets exactly those. Each gap is a BACKLOG item with done-when criteria; the external
tools on the operator's list each have a dated evaluation under
docs/evaluations/.

<!-- oshal-rating:start -->
## Models and requirements

Generated from this package's `rating:` block by `node scripts/ai-usage-ledger.mjs --write`; do not edit by hand.
The rules behind each field are in the store root `AI-USAGE-LEDGER.md` and core ADR-170.

Container memory, MiB low / high: **288 / 1152 (declared)**.

| Feature | Unit | Tier | Generation | Degrade | Tokens per unit | Models verified |
|---|---|---|---|---|---|---|
| circuit-engineer-chat | engineer chat turn | T4 | none | disable | not yet measured | none recorded |
<!-- oshal-rating:end -->
