# oswarm-apps — native application catalog

Installable **app packages** for [oswarm](https://github.com/emeraldcoastsystemsgroup/oswarm).
This repo is the *store*: each app folder (every top-level folder other than `audits/` and
`scripts/`) is one self-contained app package that a swarm installs from git and hot-loads —
**nothing is compiled into the swarm's core image**.

The server is distributed separately as a published image. This catalog
contains application packages; using it does not require the kernel's source code.
Install packages into an existing workspace through its App Loader.

[![A 34-second tour: a household's day, study games, a job search, a machine part gaining a hole in CAD Studio, and an Arduino circuit being solved.](https://raw.githubusercontent.com/emeraldcoastsystemsgroup/oswarm/main/docs/assets/tour.webp)](https://oswarm.ai/watch/launch-in-30-seconds/)

The tour shows five of these applications running, with sample data.
More films: [oswarm.ai/watch](https://oswarm.ai/watch/).

| | |
| --- | --- |
| [![Home: a week's schedule, the shopping list and recent work for a sample household.](https://raw.githubusercontent.com/emeraldcoastsystemsgroup/oswarm/main/docs/assets/screens/home.webp)](home-experience/) **[Home](home-experience/)** keeps the day, the lists and recent work together. | [![Little Monsters: three study games behind a warm-up question.](https://raw.githubusercontent.com/emeraldcoastsystemsgroup/oswarm/main/docs/assets/screens/little-monsters.webp)](little-monsters/) **[Little Monsters](little-monsters/)** has lessons, flashcards, games and a tutor. |
| [![Intelligent Career: new job matches and the state of every application.](https://raw.githubusercontent.com/emeraldcoastsystemsgroup/oswarm/main/docs/assets/screens/career.webp)](career-hunter/) **[Intelligent Career](career-hunter/)** scores openings against your own profile. | [![Intelligent Operations: the health of a server, its cluster and its databases, with two alerts.](https://raw.githubusercontent.com/emeraldcoastsystemsgroup/oswarm/main/docs/assets/screens/operations.webp)](intelligent-operations/) **[Intelligent Operations](intelligent-operations/)** follows an alert down to its cause. |
| [![CAD Studio: a mounting plate with five holes, its feature tree and its revisions.](https://raw.githubusercontent.com/emeraldcoastsystemsgroup/oswarm/main/docs/assets/screens/cad-studio.webp)](cad-studio/) **[CAD Studio](cad-studio/)** rebuilds solid geometry (Open CASCADE) with each feature. | [![Circuit Lab: the current through an LED over time, and the solver's readings.](https://raw.githubusercontent.com/emeraldcoastsystemsgroup/oswarm/main/docs/assets/screens/circuit-lab.webp)](circuit-lab/) **[Circuit Lab](circuit-lab/)** compiles the sketch and solves the circuit with ngspice. |

**Public native catalog.** Browse or clone the packages without a GitHub account.
Each snapshot is read and checked before it is published here by hand. No GitHub
Actions runner is used.

Packages are maintained in a private development repository and published as
sanitized snapshots to `oswarm-apps`, with separate snapshot history. Fixes and
documentation must be reconciled into the maintained source before the next
export so they survive publication. Read the
[Git and catalog strategy](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/git-and-catalog-strategy.md)
for source, public snapshot and installer-release roles.
The earlier catalog repository, `oshal-apps`, was withdrawn on December 17, 2026; installers from
before that date need the current release.

## Start here

| You want to… | Read |
| --- | --- |
| Install the server and reach a first working app | [Getting started](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/getting-started.md) |
| Choose an application and understand installation/access | [Using the catalog](GETTING-STARTED.md) |
| Browse applications by purpose | [Product guide](PRODUCT-GUIDE.md) and [public product pages](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/README.md), then [apps below](#apps) |
| Build your own package | [Native authoring guide](NATIVE-APPLICATIONS.md) and [public authoring entry point](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/authoring.md) |
| Diagnose a problem | [Troubleshooting](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/troubleshooting.md) and [reporting guide](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/support.md) |

Your server's reviewed catalog commit can differ from this repository's main branch.
Check package requirements and loader readiness against the server you actually run.

## Build an extension

Start with **[NATIVE-APPLICATIONS.md](NATIVE-APPLICATIONS.md)** for current native
runtime contracts, public tests and the disposable install/reload workflow.
[BUILDING-EXTENSIONS.md](BUILDING-EXTENSIONS.md) preserves historical source-runtime
instructions and the engine-container reference under explicit labels.

See the [Home product guide](https://github.com/emeraldcoastsystemsgroup/oswarm/blob/main/docs/applications/catalog/home.md) for its first workflow, requirements and version boundary.

To propose a change, see [CONTRIBUTING.md](CONTRIBUTING.md).

## Apps

<!-- apps-table:begin (generated - run `node scripts/gen-readme-apps-table.mjs`; do not edit by hand) -->

All **94 packages**, shelved by ADR-097 suite. Versions and status come from
[`marketplace.json`](marketplace.json), which mirrors each package's `oshal-app.yaml`.

### AI Productivity

| App | Folder | Version | Status | What it is |
|---|---|---|---|---|
| **Business Advocate** | [`advocate/`](advocate/) | 1.1.2 | pending | Keep your Swarm grinding on a real goal without drifting or spending money without you. |
| **Business** | [`business-experience/`](business-experience/) | 1.0.8 | ready | Your schedule, projects, documents and explicitly connected business applications. |
| **Calling Assistant** | [`calling-assistant/`](calling-assistant/) | 0.1.18 | ready | Configurable phone tasks with a reusable tool, operator bot, workflow, audio tests and call reports. |
| **Capability Ideation** | [`capability-ideation/`](capability-ideation/) | 1.0.4 | ready | Turn a business process brief into a proposal with inputs, steps, connections to verify, and a measure of success. |
| **Intelligent Communication** | [`email-summarizer/`](email-summarizer/) | 1.9.2 | ready | Your inbox, calendar, social channels and day in one surface. |
| **Fantasy Football** | [`fantasy-football/`](fantasy-football/) | 0.5.2 | ready | Manage the fantasy football team you actually have. |
| **Feeds** | [`feeds/`](feeds/) | 1.3.2 | ready | Your connected message feeds in one place — live stream, activity trends, hot channels, and trending topics over your own Slack messages. |
| **Identity Hub** | [`identity/`](identity/) | 1.2.14 | ready | Every account you've connected, in one place — click to jump straight into Gmail, LinkedIn, your smart-home app, and more, reconnect a login that's expired, or connect a new one. |
| **Intelligent Sports** | [`intelligent-sports/`](intelligent-sports/) | 1.0.7 | ready | One front door for sport. |
| **Local Growth Engine** | [`local-growth/`](local-growth/) | 1.0.2 | pending | Everything a local service business needs to get real phone calls and traction without manual busywork: Google Business Profile location creation and verification tracking, local Twilio number provisioning and live website publishing, targeted Google LSA, Google Search and Meta local ad blueprints gated by owner budget approvals, local 1099 crew recruiting ads, NAP citations, B2B property-manager outreach, printable flyers and channel ROAS. |
| **Marketing Engine** | [`marketing-engine/`](marketing-engine/) | 0.6.18 | ready | Takes a built Open Swarm product to traffic, users, and revenue: campaign board with stage-gated intake, per-channel consent (explicit opt-in, default OFF), UTM-tagged links, a deterministic metrics scorecard, experiment registry, budget proposals a human approves, and weekly review tickets worked by inline concierge bots only after human approval. |
| **Marketing** | [`marketing-suite/`](marketing-suite/) | 1.1.7 | ready | One front door for taking a product to market. |
| **Orbit** | [`orbit-experience/`](orbit-experience/) | 1.1.9 | ready | Explore your admitted applications, relationships and recent work in the Orbit map. |
| **Payments** | [`payments/`](payments/) | 1.1.9 | ready | Take payments through your own Stripe, Square or PayPal account. |
| **Phone & Device Control** | [`phone-control/`](phone-control/) | 1.21.1 | pending | Unified live-image console for computers (pointer in touch or mouse mode, keyboard, special keys, monitors, file transfer, clipboard, lock on end), RDP host setup with a port check, Android phones and Fire TV / Android TV over Wi-Fi, and iPhone AirPlay screen mirroring (UxPlay) with calibrated Bluetooth pointer & keyboard (OSHAL-KB), dedicated Phone/TV and Connection Concierge, screenshots, session recordings, quality presets, chat and whiteboard overlays. |
| **AI Office** | [`presentations/`](presentations/) | 2.20.29 | ready | Edit PowerPoint slides, Word documents and Excel workbooks in place, with selectable content, typed properties, revision history, real Office exports and a pinned Concierge. |
| **Shopping** | [`purchasing/`](purchasing/) | 1.6.4 | ready | Keeps your grocery and shopping list and makes the grocery order from it. |
| **Social** | [`social/`](social/) | 1.7.13 | ready | Listens to your feeds, surfaces trends, and drafts posts and replies from your input — then publishes to multiple platforms at once (LinkedIn + Facebook + X). |
| **Storage** | [`storage/`](storage/) | 1.4.8 | ready | Your storage hub: choose where Open Swarm saves generated code vs files (GitHub / Dropbox / Open Swarm local), upload files to your connected cloud storage (Dropbox, Google Drive, OneDrive, GitHub, or Open Swarm local), and browse your files. |
| **Studio** | [`studio-experience/`](studio-experience/) | 1.1.10 | ready | Applications, recent work and conversations in your established Studio workspace. |
| **Switchboard** | [`switchboard/`](switchboard/) | 0.7.11 | ready | Every line, one board. |
| **System** | [`system/`](system/) | 1.0.4 | ready | One desk for account infrastructure: Identity Hub, Storage, and Cloud accounts — each already its own app, gathered here so you don't have to hunt the full catalog. |

### AI Knowledge

| App | Folder | Version | Status | What it is |
|---|---|---|---|---|
| **Career Coaching** | [`career-coaching/`](career-coaching/) | 0.2.0 | pending | Share a summary of your job search with your career coach for a few days, and stop sharing whenever you like. |
| **Intelligent Career** | [`career-hunter/`](career-hunter/) | 1.91.6 | ready | Search employers' public job feeds, score selected recent openings against your private career profile, and save jobs to your board. |
| **Classroom** | [`classroom-experience/`](classroom-experience/) | 1.0.8 | ready | Classwork, class schedules and personal learning through existing school roles and roster rules. |
| **Intelligent Career** | [`intelligent-career/`](intelligent-career/) | 1.1.17 | ready | One front door for your job search: the board, search, resume and strengthen tools, your profile picture, and your LinkedIn and Facebook presence — with a setup page that shows what is connected and what still needs you. |
| **Job Apply** | [`job-apply/`](job-apply/) | 1.3.0 | ready | Choose which connected device Career and Jarvis use when applying to jobs. |
| **Ambient Recall** | [`person-model/`](person-model/) | 1.2.11 | pending | Ask what someone said across your own ambient transcripts, maintain your continuously learned personal profile (identity, address, contact details, preferences, and household facts), and build Eavesdrop Business Cards for people in your conversations — exact counts, verbatim quoted receipts with assistant-voice playback, open asks and commitments beside their source quotes, per-person consent controls, and weekly topic trends. |
| **Print Ingest** | [`print-ingest/`](print-ingest/) | 0.5.7 | ready | An inbound virtual printer for the swarm: a document printed to the Open Swarm virtual printer, or sent to its inbox, is filed into the swarm's knowledge, never printed on paper. |
| **World Intelligence** | [`world/`](world/) | 1.5.2 | ready | Shared world intelligence — multi-source news feeds classified into a bias-aware sentiment graph read through Open Swarm's own observed outlet ratings (each source's lean and reliability against the other sources, with the counts and dates behind it), entity co-mention graph, and historical series. |

### AI Finance

| App | Folder | Version | Status | What it is |
|---|---|---|---|---|
| **Business Ledger** | [`business-ledger/`](business-ledger/) | 1.4.1 | pending | Double-entry books for your business. |
| **Daily Trade Recap** | [`daily-trade-recap/`](daily-trade-recap/) | 1.3.14 | ready | Review saved trade-recap work and receive owner-qualified recorded-report updates in Jarvis. |
| **Finance** | [`finance/`](finance/) | 1.9.5 | ready | Your household money in one place. |
| **Finance** | [`finance-experience/`](finance-experience/) | 1.1.1 | ready | Opens Finance as one application, with your money, trades, markets and world events and the work running on them. |
| **Futures Research** | [`futures-research/`](futures-research/) | 1.2.2 | ready | Walk-forward CME and Micro futures study reviews, proposal review queue, and forward-call grading with explicit adoption in Intelligent Trades and zero order execution. |
| **Intelligent Trades** | [`trading/`](trading/) | 1.63.1 | ready | Your stock portfolio and trading desk. |
| **Kalshi Prediction Markets** | [`kalshi/`](kalshi/) | 1.10.9 | ready | Browse Kalshi's open event contracts with a verdict on every one, and ask the quant why a bet is bad or good. |
| **Payroll** | [`payroll/`](payroll/) | 2.4.36 | ready | Run payroll for your team, ADP-style, then pay, file and RECONCILE from the same place. |
| **Service Ops** | [`service-ops/`](service-ops/) | 1.0.2 | pending | Run local service businesses from lead to paid on one screen. |
| **Service Ops Public Links** | [`service-ops-public/`](service-ops-public/) | 1.0.1 | pending | Customer-facing read views for Service Ops quotes, invoices and cleaning visit photo reports over unguessable 256-bit links, without requiring a customer login. |
| **Sports Edge** | [`sports-edge/`](sports-edge/) | 0.12.11 | ready | Follow a team and really know its next game. |
| **Venture Plan** | [`venture-plan/`](venture-plan/) | 1.6.1 | ready | Turn an idea into the venture document set a real decision needs — bill of materials, landed cost, channel margin, profit, cash and working capital, schedule, org, funding ask. |

### AI Creative

| App | Folder | Version | Status | What it is |
|---|---|---|---|---|
| **Animatronics** | [`animatronics/`](animatronics/) | 0.2.20 | ready | The motion layer for a Halloween prop or any servo animatronic. |
| **Audio Studio** | [`audio/`](audio/) | 1.3.1 | pending | Multitrack audio workstation, stem isolation, DSP effects, dynamic mixing, and mastering with Jarvis and concierge voice assistant. |
| **Brand Graphics** | [`brand-graphics/`](brand-graphics/) | 1.4.10 | ready | Edit and save brand briefs with an AI partner, render motion clips in your brand kit or the Open Swarm look, preview and download MP4s, and hand source into document and video editing. |
| **Camera Ops** | [`camera/`](camera/) | 1.3.1 | ready | Remote camera control — connect to a GoPro (and other Wi-Fi/USB cameras) and drive it: start/stop recording, take photos, switch modes, change settings, and run a low-latency preview. |
| **Create** | [`create/`](create/) | 1.20.36 | ready | Generate a picture from a sentence, or draw one in editable layers. |
| **Creative Studio** | [`creative-studio/`](creative-studio/) | 1.5.8 | ready | Edit and save story briefs and selectable storyboard scenes, with revision history, an AI partner and real editing handoffs. |
| **Dungeon Master** | [`dnd/`](dnd/) | 0.23.0 | ready | Play D&D with an AI Dungeon Master on a cinematic shared board: claimed heroes and visible AI companions follow an explicit move, action, target, dice, result, and advance loop with natural narration, saved characters, multiplayer join codes, playback, and rewind. |
| **Game Show** | [`game-show/`](game-show/) | 0.14.1 | ready | AI game night that plays like the real TV show. |
| **Games** | [`games/`](games/) | 1.1.5 | ready | A focused cockpit toolbar with direct launchers for the AI Dungeon Master and Game Show. |
| **LoRA Studio** | [`lora/`](lora/) | 1.10.18 | ready | Owned character identity and dataset captions with in-place editing, worker-confirmed synchronization and guarded training. |
| **Motion Studio** | [`motion-studio/`](motion-studio/) | 0.4.25 | ready | Edit saved motion compositions with selectable layers, video and audio clips, motion blur, native properties, inline captions, keyframes, masks and photos. |
| **PDF Workbench** | [`pdf-workbench/`](pdf-workbench/) | 0.4.12 | pending | Select and edit actual PDF text, images and shapes in a shared document workspace. |
| **Portrait Studio** | [`portrait-studio/`](portrait-studio/) | 1.18.2 | ready | Turn your own photo of a person or a pet into a portrait worth framing: a professional headshot, a character portrait with the face in a themed costume and scene, or one group scene with every face from a single photo. |
| **Publishing Studio** | [`publishing-studio/`](publishing-studio/) | 0.5.22 | pending | Original-owned bounded English print and animated layouts, starter templates, linked stories, styles, masters, subject cutouts, comments, social scheduling and native Typst PDF/PNG/MP4 output. |
| **Pumpkin** | [`pumpkin/`](pumpkin/) | 1.4.8 | ready | Animated talking jack-o'-lantern Halloween prop - project a glowing procedural pumpkin face into an inflatable, with a lip-syncing mouth. |
| **Scene Studio** | [`scene-studio/`](scene-studio/) | 0.5.1 | ready | Edit Blender objects, materials and keyframes, and Godot scene-node transforms, within saved native projects. |
| **Video Studio** | [`video/`](video/) | 1.14.23 | ready | Edit video clips, captions, audio and transforms on a saved timeline; export real video and bring generated clips into the editor. |
| **Vids Studio** | [`vids/`](vids/) | 1.6.15 | ready | Saved editable video briefs with native AI source operations, recorded clip preview and handoff to the Video editor. |

### AI Home & Lifestyle

| App | Folder | Version | Status | What it is |
|---|---|---|---|---|
| **Calendar Preparation** | [`calendar/`](calendar/) | 1.7.1 | ready | Add, change and cancel meetings on your Google Calendar or in this app once you approve each one, single or repeating; see your upcoming Google Calendar events live, prepare reviewed gift, meal, travel and meeting plans, and receive an opt-in cited brief before a meeting. |
| **Commons** | [`commons-experience/`](commons-experience/) | 1.1.9 | ready | Your applications, shared rooms and conversations, with existing household and team boundaries. |
| **Drone Ops** | [`drone/`](drone/) | 1.4.8 | ready | Drone fleet automation control — arm, take off, fly waypoint missions, and coordinate multi-drone fleet plans inside a hard geofence with deterministic separation checks. |
| **Eats** | [`eats/`](eats/) | 1.5.13 | ready | AI food-delivery concierge: the real restaurants near your delivery address from Google Places, your tastes and allergies remembered, and a one-tap hand-off into Uber Eats at your address with the restaurant you chose. |
| **Smart Home** | [`home/`](home/) | 1.9.8 | ready | Control your smart home by chat. |
| **Home** | [`home-experience/`](home-experience/) | 1.0.9 | ready | Your schedule, shopping list, household updates and explicitly connected applications in the established Home layout. |
| **Jarvis** | [`jarvis-experience/`](jarvis-experience/) | 1.1.8 | ready | Your assistant briefing, conversations, agenda and admitted applications. |
| **Life** | [`life/`](life/) | 1.1.2 | ready | One desk for everything lifestyle: movies & TV, music, food delivery, rides, shopping, travel, payments, and the weekly AI Bake-Off — each already its own app, gathered here so you don't have to hunt the full catalog for them. |
| **Little Monsters** | [`little-monsters/`](little-monsters/) | 1.10.5 | ready | SAT and ACT Study Lab with a shared question bank, private answer and timing history, progress dashboard, saved topic training, monster-taught lesson videos and a Jarvis study coach, plus class lectures, flashcards and tutoring, and study classes made from a study package (notes, flashcards, graded quizzes, code drills, downloads and study blocks), including adult interview prep. |
| **Movies & TV** | [`movies/`](movies/) | 1.1.15 | ready | AI movies & TV concierge — search films and shows, see where they're streaming, watch trailers, get recommendations, build a watchlist, and find showtimes. |
| **Get a Ride** | [`rides/`](rides/) | 1.6.1 | ready | AI Uber Rides concierge on a real map — set pickup and destination by pin or address, see the measured distance, compare ride types with labelled fare estimates, and hand off a ready deep link you confirm and pay in your own Uber app. |
| **Spaces** | [`spaces/`](spaces/) | 0.11.1 | ready | Turn a real space into an explorable 3D scene. |
| **Spotify** | [`spotify/`](spotify/) | 1.2.1 | ready | AI music concierge — search your Spotify, see what's playing and your playlists, get recommendations from your taste, and build playlists on your account. |
| **Travel** | [`travel/`](travel/) | 1.3.13 | ready | AI travel concierge (ADR-059) — search flights through Duffel, see an honest price read from the swarm's shared price history, watch routes for a fare drop, and book via a deep-link handoff. |
| **Home Workspace** | [`workspace/`](workspace/) | 1.0.4 | ready | One home ribbon for Smart Home, Switchboard, Social, Intelligent Career, Storage and Video Studio. |
| **Kid Lens** | [`youtube-kids/`](youtube-kids/) | 1.4.6 | ready | Upload your YouTube Takeout watch history for each child in your household (up to 8 profiles) and get a parent-friendly brief on what each kid is into — top interests, what the unfamiliar channels actually are, gift ideas, and conversation openers. |

### AI Engineering

| App | Folder | Version | Status | What it is |
|---|---|---|---|---|
| **Aero Lab** | [`aero-lab/`](aero-lab/) | 1.4.13 | ready | Persistent-flight design lab — shape a solar-endurance aircraft with real sliders (span, area, aspect ratio, battery, cells, buoyancy fraction, site, season), run it through the validated aerosim engine (wing polar, 24 h energy limit cycle, admissibility screen), read the verdict with real plots (SOC trace, polar, drag buildup, margins), and download the build package (STL / DXF / BOM). |
| **AI Bake-Off** | [`bake-off/`](bake-off/) | 1.1.12 | ready | Race one job across every AI lane you already have — each bot x harness x provider pairing — grade every output on the shared quality judge against your own rubric, and get one recommendation: the cheapest lane that still clears your quality bar, and what switching saves per month. |
| **CAD Studio** | [`cad-studio/`](cad-studio/) | 0.5.24 | ready | Build parametric CAD parts with selectable base and feature properties, native geometry rebuilds and STEP exports. |
| **Capability Ideator** | [`capability-ideator/`](capability-ideator/) | 1.1.14 | ready | Discover sourced tools and integration opportunities for business processes, grounded in installed applications and explicit connection requirements. |
| **Circuit Lab** | [`circuit-lab/`](circuit-lab/) | 0.9.15 | ready | A local circuit and mechanism lab the swarm can drive. |
| **Cloud** | [`cloud/`](cloud/) | 1.3.4 | ready | Inspect and operate your Google Cloud by chat. |
| **Bot Forge** | [`codex-packer/`](codex-packer/) | 1.3.4 | ready | Describe a task you want automated and the Forge interviews you (the task, its input, what it produces, how you know it worked, the trigger, what it may change and what it must not keep), then drafts a single-purpose application and lets you Inject it live into your personal scope after reviewing a clear Permission Preview — with zero git commit or manual App Loader step required. |
| **Design Studio** | [`design-studio/`](design-studio/) | 0.4.24 | ready | The design-to-build process as one application, for anything. |
| **Developer Workspace Index** | [`dev-workspace-index/`](dev-workspace-index/) | 0.2.10 | ready | Build a bounded, dev-console-only index of the local Open Swarm documentation and ask Jarvis for cited developer references. |
| **Drone Relay** | [`drone-relay/`](drone-relay/) | 0.5.11 | ready | Design a chain of mini drones that relays commands and telemetry drone to drone so one can work beyond the base link: size the hop from a link budget on ESP-NOW, Wi-Fi Direct, Wi-Fi mesh, BLE, LoRa or Wi-Fi HaLow, place the relay slots and spares, fail a relay in a simulated scenario and read how long the tip was out of reach and when the chain closed the gap and was restored — with the on-board and controller rules a companion firmware carries, and the signed, source-routed envelope shown hop by hop. |
| **Embodied Swarm** | [`embodied/`](embodied/) | 0.20.23 | ready | Drones are the eyes, a detached rolling six-axis arm is the hands, the swarm plans and you hold command — and the machine knows only what its sensors have seen. |
| **Engineering shelf** | [`engineering-shelf/`](engineering-shelf/) | 1.0.3 | ready | One role for the engineering applications. |
| **Hello Open Swarm** | [`hello-oshal/`](hello-oshal/) | 1.2.10 | ready | The minimal working example — two route modules (one application route plus the /_smoke readiness route) and one ribbon tile. |
| **Intelligent Operations** | [`intelligent-operations/`](intelligent-operations/) | 1.9.26 | ready | Watch monitored installations and recorded server health: last-heard times, firing alerts, and healthy, degraded or unknown assets. |
| **Intelligent Processing** | [`intelligent-processing/`](intelligent-processing/) | 1.1.5 | ready | A queue for self-monitoring alerts that need a root cause: file the alert as a ticket and it runs Intelligent Operations' RCA pipeline (investigate, review, revise), proposing a fix for an operator to run. |
| **Ocean Lab** | [`ocean-lab/`](ocean-lab/) | 1.4.4 | ready | Ambient-energy design lab — model a machine that moves on tidal and current flow or on the soil thermal gradient, size its rotor with real blade-element momentum theory, and export printable geometry. |
| **Sat Ops** | [`sat-ops/`](sat-ops/) | 1.3.3 | ready | Satellite fleet plane — a 3D orbit console with fleet attitude telemetry (MEKF health, wheel momentum, ADCS mode), ground tracks and pass windows from SGP4, pairwise conjunction screening, and an approval-gated command console (point / detumble / desat / safe). |
| **Scan to Print** | [`scan-to-print/`](scan-to-print/) | 0.10.23 | ready | Scans and 3D-prints objects. |

<!-- apps-table:end -->

## What a package contains

- `oshal-app.yaml` — the manifest (bots, toolbar/UI, routes, migrations, workflow, theme,
  `settings`, `dependencies`, `provides`/`uses`). All paths package-relative.
- `personas/` — the app's bots' personas (bundled).
- `routes/` — compiled-JS Express routes, mounted in-process at activation (ADR-085 P1).
- `migrations/` — the app's own schema, applied on install.
- `ui/` — surfaces + shared CSS. `theme` selects an existing cockpit skin.
- `tools/` — the app's bundled tools.

## Catalog

[`marketplace.json`](marketplace.json) is the catalog index — the list the swarm's App
Registry reads to browse/install (each entry is a git-subdir `source`).

## Installing

On the native `oshal-kernel` (`oshald`), development slots load packages directly from a checkout
configured by `OSHAL_APPLICATIONS_DIR` (and the kernel exposes operator package lifecycle routes
under `POST /packages/preview`, `POST /packages/install`, `POST /packages/{package}/reload`, and
`DELETE /packages/{package}`).

For sealed production bundles, deliver merged packages from a pushed `origin/main` commit using
`ops/deliver_bundle.py` in `oshal-kernel`:

```bash
# Plan what would be delivered from a pushed origin/main commit
python3 -B ops/deliver_bundle.py --repo <oswarm-apps checkout> \
  --root "$XDG_STATE_HOME/oshal-native/green-bundles/applications" --all --dry-run

# Deliver one or more merged packages (add --install for a package not yet in the bundle)
python3 -B ops/deliver_bundle.py --repo <oswarm-apps checkout> \
  --root "$XDG_STATE_HOME/oshal-native/green-bundles/applications" <app-folder>
```

`ops/deliver_bundle.py` verifies the package matches freshly fetched `origin/main` at a strictly
higher version than production, unpacks the pinned commit with `git archive`, seals files read-only
(`0444`/`0555`), calls `POST /packages/<name>/reload`, verifies the loaded version, and rolls back
automatically on failure.

## Licence

The applications in this store are open source under the Apache License 2.0, in [LICENSE](LICENSE).

They need the Open Swarm kernel to run. The kernel is not in this repository; it is under its own
licence, which comes with its distribution ([oswarm](https://github.com/emeraldcoastsystemsgroup/oswarm)).

Third-party components inside a package keep their own licences. Their licence files are kept
beside them, for example in a package's `vendor/` folder.


