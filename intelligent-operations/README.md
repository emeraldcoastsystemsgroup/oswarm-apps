# Intelligent Operations

1.9.26 hardens the owner-scoped investigations read and export routes (`GET/HEAD /api/intelligent-operations/investigations/summary`, `/export.csv`, `/export.json`, and new `/export.md`, explicitly bound under existing `app.open` at `194 <= 256` HTTP bindings) with strict `403 caller_override_refused` across all caller-identity override headers, strict allowlisted query pollution rejection (`400`), leading-whitespace/NUL/NBSP/ZWSP/BOM CSV formula neutralization, credential scrubbing, exact `GET`/`HEAD` `Content-Length` parity, plus pure-DOM RCA library polish (`experience/investigations-export.js` Markdown link, Clear filters toolbar/empty-state focus recovery, `Escape` closing the RCA detail sheet with focus restore, `.skip-link`, `>= 44px` controls, and `prefers-reduced-motion`). Proven by `tests/investigations-export.test.cjs` and `tests/investigations-export-browser.test.cjs` (`1440×900` & `412×915` Chromium).

1.9.25 adds owner-scoped **Investigations Summary & Formula-Safe CSV/JSON Exports** (`src-routes/investigations-export.ts`, `GET/HEAD /api/intelligent-operations/investigations/summary`, `GET/HEAD /api/intelligent-operations/investigations/export.csv`, `GET/HEAD /api/intelligent-operations/investigations/export.json`, and the DOM-only RCA library export bar at `/api/intelligent-operations/assets/investigations-export.js`, explicitly bound under existing `app.open` within the `<= 256` HTTP binding cap). Proven by `tests/investigations-export.test.cjs` and `tests/investigations-export-browser.test.cjs` (`1440×900` & `412×915` Chromium).

**The design, page by page:** [operations-design.pdf](design/operations-design.pdf) (21 pages) and the same drawing as an editable
Visio file, [operations-design.vsdx](design/operations-design.vsdx). It shows the design as of October 2026; pages and notes for
what is proposed or unfinished say so.

Operations runs as an Open Swarm experience slice. The first Kubernetes deployment uses native sign-in and roles, saved source mappings, durable alert records, historical pod/container topology and current-user connection status. See the deployment and acceptance guide.
It uses the existing root-cause-analysis pipeline. Open **Tickets** in Intelligent Operations,
choose **Create Ticket**, and select the **Intelligent Operations** queue. The filed ticket runs
three phases:

1. **investigate** (`ops-rca-specialist`): classifies the incident (A remediation, B info-request,
   C escalate), states one root cause, the impact, and operator-run remediation or evidence
   collection steps.
2. **review** (`ops-incident-reviewer`): `approved`, `needs_revision` or `escalate`, with numbered
   findings.
3. **revise** (`ops-rca-specialist`): fixes the reviewer's findings.

Nothing is applied automatically. Remediation commands are proposals for an operator to run.

The concierge panel, Jarvis and the embedded chat windows on Console, Cloud & SSH commands and Pod
console talk to `ops-concierge`, the front desk (1.9.0 / 1.9.5, the Create concierge pattern, mounted
in `/shared/ui/js/jarvis-chat-frame.js`). It answers from the person's own Operations records through
this package's tools (reads, and removing a source only after the person approves it) and never writes
an RCA report; the three incident phases above and the specialist packet analyses on Console, Cloud &
SSH commands and Pod console (1.9.5, caller-owned `ops-specialist` tickets carrying untrimmed
`evidence/packet.json` up to 64 KiB in per-user workspaces) run on `ops-rca-specialist`.

## On the native kernel

- The platform's reviewer loop (`reviewerBot: queue-bot`, `maxRevisions: 2`) is written out as the
  explicit phases above; one revision round runs.
- The bots reason over the ticket and its attachments only. The platform's runbook corpus
  (`infra-runbooks`), the graph tier and shell access are not available to a native bot, so paste
  the evidence you have into the ticket.
- The Operations experience opens at `/api/ui/experiences/intelligent-operations/open`. Native `reader` and `operator` grants control access; records are scoped to the signed-in person.
- **RCA library** opens from the Operations menu at
  `/cockpit/?app=intelligent-operations&screen=operations-library`. It lists the caller's authorized
  Operations and Processing tickets, including queued incidents. Choose **Open original ticket** to
  return to its ticket details. Similar titles remain separate. A finished workflow is not proof of recovery.
- The older incident workspace Source preview checks the draft JSON alert profile and explicit adapter field mappings entirely
  in the browser. Mapping errors block the preview; source and event ID remain envelope fields. It sends and saves
  nothing, does not authenticate a source, and does not resolve an asset or ingest an event.
- The experience saves immutable source/mapping revisions, original and normalized alerts with validation reasons, and timestamped Kubernetes captures. Exact payload retries reuse their record.
- **Remove a source.** Systems shows **Remove this source** on each monitored installation card, except a desk's own source: the first press says what goes and what stays, and the second press, below that note, removes it. `POST /api/intelligent-operations/sources/remove` with `{sourceId}` or `{name}` and `confirm: true` marks the caller's own source discarded, so Sources, Systems, the desks, the processing tick and the attention and systems summaries drop it (including topology scans recorded under the removed source), disables scheduled discovery if bound to the removed source, and refuses alerts sent to it with 410 Gone. Removing it from its Systems card also revokes, with the person's session, every producer token of Operations whose route names it; a revoke that fails is said in Monitor an installation with **Revoke again**. Nothing it recorded is deleted; a source registered in Sources comes back with its history when the same definition is saved there again. Jarvis does the same with `ops-remove-source`, held for the person's approval.
- **Smaller topology history (1.9.14).** Each monitored installation still writes a scan every 10 minutes (or at once on a change), for the 15-minute freshness Topology and correlation use. A scan that only repeats the last one (same health and containers) is kept two hours; a scan that records a change (`installation-change-` in its scan id) two days; the newest is always kept. Scans written before 1.9.14 are pruned as repeats, so Topology at a time more than two hours back shows an installation's state from its last recorded change.
- **A tick that fits its minute (1.9.13).** The kernel's 60 s for the per-minute tick count from when it fired, including any wait for the package's one slot, and the request says neither. The tick stops starting steps 20 s after it starts and paces its items: an alert evaluation starts only if this person's longest recent one would still end by 20 s, an evidence capture by 30 s (the first of each may start up to 12 s and 20 s whatever its estimate, so a backlog always moves), at most ten of each a tick; the rest waits durable for the next tick. Fast items still go ten a tick: the time decides. A worker evaluation reads its decision once and a source's binding and policy once a pass; a capture's write transaction no longer loads `operations_deliveries` or `operations_topology_scans`, which a pass reads once before any capture. On the native kernel each statement reads a whole table, and on production one item had taken 10–30 s.
- **One investigation per incident (1.9.13).** With automatic investigation on, captured evidence of an alert whose type, environment, resource id and service label (where it has one; a second container failing on one host stays its own incident) match an investigation started inside the person's window starts no ticket: its investigation is recorded as `deduped` with `dedupeOf` (the ticket it repeats), its evidence card in Data pipeline says so and links that ticket, and **Start AI investigation** still opens one by hand. The window is the worker setting `investigationDedupeSeconds` (`POST /api/intelligent-operations/pipeline/processing-config`; 0 to 86400 seconds, 0 turns it off, unset means one hour); a save that does not name it keeps the saved value.
- **Cheap heartbeat (1.9.12, 1.9.15).** A report adds to its 15-minute bucket among the open buckets kept in the installation's own row (`openBuckets` in its `installation:<source>` record); they close into the day table once an hour, at a moment of the hour set by the installation's source id (`nextCloseAt`), in one write per day, merged with anything already recorded for a slot (1.9.12 closed one on each new slot, so every installation wrote its day row in the same minute). Systems' charts merge the open bucket, and Disconnect closes it into the kept history. A report with no readings (a desk's) reads no telemetry stream; readings go in one INSERT per bank and skip the duplicate reads (they are stamped with the moment they are taken); the installation scan, still every 10 minutes or on a change, skips its duplicate reads and prunes scans past two days at most hourly. An unchanged desk report is three statements on the config table (1.9.11: eight, two of them on the day table). The native kernel loads a whole table for each statement, so on production every report had cost seconds and Operations' per-minute tick was refused behind them.
- **Lighter processing tick (1.9.9).** An installation's day history (fourteen days of 15-minute buckets per monitored installation) lives in its own table, `operations_installation_days` (migrations 032/033), not in `operations_processing_config`. The native kernel reads a whole table for most statements, and those rows were 2.0 MB of the config table's 2.1 MB on production, so every small settings read (ingest mappings, installation state, the phone mark, the worker settings) paid for them. After each report has committed, up to ten of a person's old day rows move (1.9.10; 1.9.9 moved them all inside the report's own transaction, which ran past the deadline on production), days past fourteen are dropped, today's old row is carried by the report itself and a day kept in both tables is merged bucket by bucket; a chart reads a day not moved yet from the old table. Each processing tick also logs one info line, `operations_tick_steps`, with every step's milliseconds in order (through the bridge's shared logger since 1.9.11). Guards: `tests/installations.test.cjs`, `tests/processing-tick-steps.test.cjs`.
- **Single-row phone navigation strips (1.9.8, NAV-02).** On phone viewports (`<= 900px` in `experience/` and `<= 760px` in `ui/index.html`), the primary Operations `<nav>`, topbar links, Data pipeline `.operator-tabs`, Systems and Swarm hand-off `.seg-tabs`, Git explorer `.git-tabs`, Overview `.ticket-filters`, Replay `.replay-choices` and Console `.console-chips` render as single-row horizontal scrollable strips (`flex-wrap: nowrap; overflow-x: auto; overscroll-behavior-x: contain; scrollbar-width: none`) with `>= 44px` nowrap touch targets, `<= 60px` primary nav height, horizontal active-item reveal, and zero document horizontal overflow at `412x915` and `360x800`, while preserving the `1440x900` desktop sidebar layout. Guard: `tests/operations-nav-phone.test.cjs` (Test Lab `operations-nav-phone`).
- **Response plan manifest and unified diff view (1.9.7, R21).** Each response plan card in **Incident work** (`experience/response.js`) offers a collapsible **Manifest & diff** review panel powered by deterministic `buildManifest`, `bundleDigest`, bounded `unifiedDiff` and `comparePlans` (`ui/response-manifest.js` / `ui/response-artifacts.js`). It displays the bundle SHA-256, per-file SHA-256 digests (prefix + copyable full digest), exact byte sizes, byte ranges (`start..end`), server-verified provenance badge, authenticated download links, and an explicit non-authorization notice. When a ticket has multiple plans, operators can compare any two plans using authenticated artifact `GET` reads and review `unchanged` / `modified` / `added` / `removed` status pills and unified diff hunks rendered strictly via `textContent`; viewing files or diffs never authorizes execution, stale out-of-order reads are dropped, and `401`/`403` refusals clear the panel. Guard: `tests/response-manifest.test.cjs`.
- **Node-level alert identity and temporal correlation (1.9.6, R14).** `kubernetes-node` is a first-class resource kind across `contracts/operations-alert-v1.schema.json`, `ui/source-contract.js`, Alertmanager ingest mapping (`/ingest/mapping`), OTLP telemetry stream configuration (`/telemetry/configure`), pinned evidence inventory facts, temporal graph correlation (`/topology/correlate` and the scheduled tick), isolated sandbox replay, and the Systems/Topology explorer. Firing `kubernetes-node` alerts resolve to discovered `kubernetes`/`node` assets by cluster scope and Node UID and correlate with affected pods and containers through observed `RUNS_ON` edges (`status: 'complete'`, without merging unrelated pods on healthy nodes). Guard: `tests/node-alerts.test.cjs`.
- **Systems infrastructure stack tree (1.8.2).** Each monitored installation card on the **Systems** tab renders a collapsible **`+` / `−`** hierarchical stack tree (`Server (host)` -> `VM or Kubernetes cluster` -> `node` -> `workloads / applications: pods, containers, services, databases`) with bottom-up child-to-parent alert and health roll-up, per-level readings, last-heard times, operational actions (`Runbook`, `Restart / Incident`, `Rules`) and one-click desk jumps (`Platform Ops`, `App Ops`, `Console`). Personal satellite devices (`oshal-node-desktop`, phones, TVs) belong in **Your devices** and are excluded from **Systems**. **Triage** (`#overview`), the four monitoring desks, layout and navigation remain unchanged.
- **Device trust and headless enrolment (1.8.1).** Monitoring sources, readings, desks and history remain in their existing owner's scope; package routes never modify `oshal.current_sub`. On Systems, **Monitor an installation** adds headless device self-registration (`--register`, Windows `install-windows.ps1`, macOS `install-macos.sh`), configuration packs (`--config-pack alertmanager|prometheus|otel`), a pending-device approval queue showing each device's Ed25519 public key fingerprint and editable source IP/CIDR allow-list (`POST /api/v1/producer-tokens/{id}/approve`), and per-installation allowed-address controls (`POST /api/v1/producer-tokens/{id}/addresses`).
- **Monitor an installation** (oshal-kernel ADR-216). The manifest's `producers.enroll` lets a server start an enrolment into Operations; the person approves its code on the kernel's `/enroll` page with **Monitor this installation**. The kernel then runs `POST /api/intelligent-operations/installations/enroll` (`{name, client}`, records.write) as that person: it creates the source `urn:operations:source:<name>` (environment `<name>`), or reuses the person's source of that name with its history, saves the Alertmanager mapping (host, label `instance`, scope `<name>`), publishes the starting policy unless one is bound (one rule per alert type, critical captured and warning recorded, the lists that were in the kernel's `wire_producer.py`; a desk's own source gets its desk's default), and adds the source to processing without turning on a schedule the person switched off. It answers the one route the server's producer token will name: `/ingest/alertmanager/<source id>`, or `/ingest/otlp/<source id>` for an OpenTelemetry Collector (`client.agent` `otel`). A removed source is never reused. A processing list at its 32 sources and a detection engine that cannot publish are refused before anything is written. Systems shows the one-line installs for this installation's address, **Download an enrolment file** (the kernel's confirmed offline enrolment, saved as `oswarm-enrollment.json`), the servers approved but not yet reporting, and on each card when and with what its server was enrolled and when its producer token expires.
- **OpenTelemetry** (ADR-216 decision 6). `POST /api/intelligent-operations/ingest/otlp/<source id>` (records.write) takes an OpenTelemetry Collector's OTLP/HTTP JSON (`encoding: json`) through the kernel's producer door, which decompresses it, bounds it to 256 KiB and passes `x-oshal-producer-path` (`/v1/metrics`, `/v1/logs` or `/v1/traces`) when the collector used the door's paths; none means metrics. It reads `system.filesystem.utilization` at `/` (else `system.filesystem.usage`), `system.memory.utilization` (else `system.memory.usage`), `system.cpu.utilization` (busy is 100 minus idle, averaged over the CPUs), `system.cpu.load_average.5m`, `httpcheck.status` (up is a 2xx) and `httpcheck.duration` onto the heartbeat's keys `disk_used`, `memory_used`, `cpu_used`, `cpus`, `load5`, `site_up` and `site_seconds`, and records one heartbeat per delivery through the same path as `InstallationHeartbeat`, so the card, the charts, the telemetry banks and `InstallationSilent` work unchanged; checks a collector cannot read (Postgres, containers, backups) say "Not reported by its collector" and do not count against its health. The collector has no rule engine, so Operations evaluates `SiteDown`, `SiteSlow`, `DiskFull`, `DiskHigh`, `MemoryLow` and `LoadHigh` per host with the Prometheus rules' names and windows (5, 10, 10, 30, 10 and 15 minutes) and thresholds (`platform-ops.default.json`'s disk, site and load figures; memory under 5% of the total, at least 0.1 GiB, as the installer renders it), admits firing and resolved events through intake and the source's policy, and repeats a firing alert every 4 hours. Logs and traces answer `200 {}` and are ignored; a removed source answers 410, which ends the token at the door. Each card shows the token's last delivery and status, **Rotate token** (the kernel's `POST /api/v1/producer-tokens/{id}/rotate`; the server picks it up within 5 minutes) and **Disconnect** (two presses: it revokes the producer tokens naming the source, then stops watching it with `{stopWatching: true, disconnect: true}`, keeping its chart history and readings, so no `InstallationSilent` follows).
- **Open Swarm systems (1.9.17).** The kernel's fleet check (oshal-kernel `ops/monitoring/fleet_check.py`, SYS-7 and MON-1) enrols each Open Swarm system as its own source and delivers that system's `InstallationHeartbeat` every 5 minutes. Besides disk, memory and backup, the heartbeat may carry `ready` and `readiness`, `version` and `production_version`, `behind_commits`, `ahead_commits`, `behind_days` and `releases_behind`, `store_digest` (or `store_label`), `store_packages`, `store_drift` and `store_differ`, `refused_jobs` and `scheduler_on`, `no_answer` (a JSON object of check id to the reason it could not be read) and `heartbeat_seconds`. `src-routes/system-checks.ts` bounds them and adds four checks to the card, **Ready**, **Version**, **Store snapshot** and **Scheduled jobs**, only when a heartbeat carries them, so a droplet's card is unchanged. A check named in `no_answer` is a problem with its reason, never a blank. A check named in `no_route` (a JSON object of check id to what it needs) has no read-only route: it shows as "Not monitored: no read-only route (…)", unknown, kept on the card. A row with `heartbeat_seconds` is late after one and a half of its intervals and silent (`InstallationSilent`) after three, never sooner than 3 and 10 minutes. A newly enrolled source's starting policy captures `SystemNotReady` and records `FleetAnswerMissing`, `SystemBehindProduction`, `ScheduledJobsRefused` and (from 1.9.19) `FleetTestAlert`: a test of the alert path is recorded, and starts no investigation; `BackupMissing` was already captured.
- **Alert deliveries are no longer refused behind the tick (1.9.18).** Operations runs in one process, one call at a time. An alert the package already holds (every alert of a re-sent Alertmanager group) is now looked up by its id and only its attempt is recorded, all of a delivery's attempts in one statement, with no transaction; only a new alert opens one. The processing tick runs every two minutes instead of every minute, so the process is free for deliveries between ticks. Every attempt is still kept.
- Automated source intake, continuous discovery and automatic external ticket synchronization remain planned. Infrastructure execution exists only as the response stage (ADR0037): the accepted answer's generated `remediate.sh`/`verify.sh`/`rollback.md`/`verify.md` are extracted byte-exact, approved as exact artifacts for one observed pod, run once through the person's own confirmed Kubernetes connection, and verified against a resolved signal before the ticket is updated. Captured topology is historical, with explicit readiness and unknown states.
- It replaces Issue RCA and Incident Remediation, which the platform unified into it (the header of
  the platform's `swarm-apps/intelligent-operations.yaml`). SAP Incident is not part of it, and it
  is not yet ported, so it stays turned off. Its manifest (`swarm-apps-incident/sap-incident.yaml`)
  and its `sap-rca-specialist` persona are in the archived core trunk at commit `41da137`, not in
  the current platform tree or either store. That persona grounds every claim in the `sap-runbooks`
  corpus, which an operator populated from SAP documentation; it is not one of the knowledge
  collections this installation searches. It also searched that corpus and the web from a shell.
  Until it is ported, file SAP incidents here.
  Intelligent Processing builds its alert queue on this application's bots.

## Event to action delivery

The project plan defines milestones, dependencies,
test scenarios and acceptance. Implementation status
records actual progress separately from the design proposal and Visio drawing.
The [local Kubernetes lab](lab/README.md) provides disposable services, monitoring and bounded noise scenarios.
The [alert profile](contracts/README.md) describes the local source preview and its limits.
The separate interactive UX prototype explores the full proposed journey
with synthetic data, including data decisions, topology, user-bound tool connections, external ticket
synchronization, scoped access, partial packets and invalidated approvals.
The ADR log records accepted architecture choices and open gates.

Run the foundation contracts from the store root:

```bash
node --test intelligent-operations/tests/package-contract.test.cjs intelligent-operations/tests/source-contract.test.cjs intelligent-operations/tests/surface-browser.test.cjs
```

The browser contract requires Chromium and the pinned store toolchain. It serves the shipped
assets with explicit loopback ticket fixtures; it does not certify installed kernel authorization
or provider access. All foundation suites are registered in Test Lab and the store CI command.

<!-- oshal-rating:start -->
## Models and requirements

Generated from this package's `rating:` block by `node scripts/ai-usage-ledger.mjs --write`; do not edit by hand.
The rules behind each field are in the store root `AI-USAGE-LEDGER.md` and core ADR-170.

Container memory, MiB low / high: **192 / 768 (declared)**.

| Feature | Unit | Tier | Generation | Degrade | Tokens per unit | Models verified |
|---|---|---|---|---|---|---|
| incident-rca | incident ticket | T3 | none | disable | not yet measured | none recorded |
| specialist-analysis | specialist analysis ticket | T2 | none | disable | not yet measured | none recorded |
<!-- oshal-rating:end -->

New manual imports commit a delivery, attempt and pending processing item atomically. The source
URI and event ID identify a delivery; changed content under that identity is a visible conflict.
Data & decisions exposes attempts and preserves historical imports separately. Background
collection, symptom suppression and automatic action are not enabled by this intake increment.

Run the complete package contracts with `node --test intelligent-operations/tests/*.test.cjs`.
The SQL cases require `OSHAL_TEST_POSTGRES` pointing to a disposable PostgreSQL instance on
`127.0.0.1:35689` and the pinned `scripts/toolchain` dependencies/Chromium. They create isolated
fixture databases and roles; production database endpoints are refused.

## The four desks

Since 1.5.0 Intelligent Operations has four monitoring desks over its one pipeline: **App Ops**, **Sec Ops**, **Platform Ops** and
**Dev Ops**, four tabs after Overview. A desk is a saved source, one percolation policy, one
notification topic and one authorization composite; the intake, the detection engine, correlation,
runbooks and the rail are shared.

| Desk | Source | Topic | Role | Critical rules (capture) | Warning rules (record) |
|---|---|---|---|---|---|
| App Ops | `spark/app-ops` | `app-attention` | `ops-app` | PackageScheduleRefused, PackageScheduleMissed, PackageCostDurabilityFailed, PackageInstallFailed | PackageErrorBurst, PackageEgressSpike, PackageVersionDrift, PackageScheduleSkipped |
| Sec Ops | `spark/sec-ops` | `security-attention` | `ops-security` | SignInFailureBurst, RootTransferred, AdminTierGranted, ProducerTokenIssued, DoorSeatsExhausted, UncommittedCodeInProduction, PlainHttpListenerPresent | KernelRefusalStorm, RefusalCodeNew, TokenRevoked, LocationStepUp |
| Platform Ops | `spark/platform-ops` | `platform-attention` | `ops-platform` | SiteDown, KernelMetricsUnreachable, ContainerMissing, ContainerRestarting, ContainerOutOfMemory, DiskFull, MemoryLow, PostgresDown, MonitoringBlind, PrometheusCannotStore, InstallationSilent, SlotDown, TunnelDown | SiteSlow, DiskHigh, LoadHigh, RebootRequired, SecurityUpdatesPending, ContainerFactsStale, GpuThermal, EngineLinkStale |
| Dev Ops | `spark/dev-ops` | `release-attention` | `ops-release` | ReleaseRolledBack, ReleaseLabelMismatch, ReleaseVerifyFailed | ReleasePromoted, TrialBehindDev, DirtyTreeOnHost, PublishGateRed |

**Configured on activation.** The defaults ship in `deploy/policy.<desk>.default.json` (one rule per alert
type, `capture: true` on the critical column, a sliding 900-second window). The processing schedule
`operations-process-recorded-alerts` runs as the person it started for; on its tick it creates each desk's
source (`urn:operations:source:spark/<desk>`, environment `spark/<desk>`), maps it for Alertmanager
(`host`, label `instance`, scope `spark/<desk>`), publishes the default policy through the detection engine
and adds the source to the processing list, turning evidence capture, correlation and investigations on when
this is the person's first configuration. A desk already present is left as the person edited it; with the
engine down the desk stays pending, the phone hears "desk activation could not finish" once per failing
streak, and the next tick with the engine back finishes it. The source `read` of a fresh person's first
tick is therefore four engine publishes and nothing else: no message, no ticket, no connector
(`tests/first-use-processing.test.cjs`).

**Configurable in the tab.** Rules shows the bound policy with On and Capture per rule, adds a rule by alert
type, restores the defaults; saving publishes a new generation revision-checked against the binding and needs
the desk's `desk.<x>.write` permission. A query refined in Data pipeline survives a toggle here.

**Topics.** The four topics are registered for the person the first time a desk tab opens, through the
kernel's own `POST /api/notify/prefs` with `channel: none` (the sandbox cannot write a person's notification
preferences; the browser does it with the person's session). The kernel lists a topic with no channel as
`channel: none, enabled: false` until the person picks a channel on Notifications (`/cockpit/tools/notify.html`),
which the Settings panel links. When the tick tells the phone about a symptom from a desk's source, it sends
the same news to that desk's topic with the desk's name leading the message; `operations-attention` keeps
everything, as the umbrella the `ops-attention` tool reads.

**Composites.** `authorization.yaml` declares `desk.app`, `desk.security`, `desk.platform`, `desk.release`
(read, viewer) and `desk.<x>.write` (write, editor); roles `ops-app`, `ops-security`, `ops-platform`,
`ops-release` each grant `app.open` and the desk's two permissions; `operator` holds all. `GET /desks/<desk>`
and its Jarvis tool bind to `desk.<x>`, `POST /desks/<desk>/policy` to `desk.<x>.write`. A person holding only
`ops-security` opens the page, reads Sec Ops and saves its rules, and is refused on every other desk
(`tests/desks-authorization.test.cjs`).

**Screens.** Each tab has Firing now (symptoms newest first, a critical one opening its investigation ticket),
Sources (the desk's source with its standing, last heard, report count and the heartbeat's checks), Rules,
Runbooks (the owner's runbooks for the desk's alert types) and Settings (topic and channel, source id and URI,
ingest route, the producer tokens the kernel lists for that route, last delivery, and the host threshold file
`~/.local/state/oshal-native/monitoring/<desk>.json` shown as its path with the last snapshot a heartbeat
carried in its `thresholds` annotation, or that none was reported: the package reads no host file). Jarvis
tools `ops-app-desk`, `ops-security-desk`, `ops-platform-desk`, `ops-release-desk` read the same route.

**Not in this package.** The probes and consumers that post to the desks (spec sections 6.1 to 6.4: the
App Ops, Sec Ops and Dev Ops consumers, the Platform Ops stack on the server, the promotion script) and the
kernel's sign-in audit record (section 7) are kernel-side work; a desk with no producer shows its empty
state and raises nothing.

## Graph and processing inspection

Open `/cockpit/?app=intelligent-operations` for the YAML-defined Operations toolbar.
Graph explorer searches recorded source-owned nodes and opens their directed neighbors.
Data pipeline shows the latest returned evaluation cohort passing stored rules and noise
reduction, with event drill-downs and persisted correlation groups. The combined action
correlates admitted/escalated survivors; degraded graph evidence is explicitly labeled.
These are bounded manual evaluations, not continuous ingestion or automated healing.
See ADR0013.

Background evaluation is opt-in per saved source revision with a published policy.
The personal minute schedule starts on first use by a person who holds Operations
write permission, under that person’s own authority. Use Data pipeline → Background
processing to enable evaluation and save the source selection. A paused or removed
native schedule stays stopped across later reads and releases; resume it explicitly
in Jobs when wanted. No administrator credential or another owner’s authority is copied. Disabling processing fences in-flight decision commits;
failed work receives bounded retries and an explicit recovery action.

Starting this job activates the four monitoring desks for the person (see "The four desks") and
otherwise enables no source evaluation, discovery, evidence capture, correlation or investigation by
itself. With nothing delivered, the ticks produce no work or messages. An
independently configured installation watch remains separate from the evaluation
checkbox: its pending notices can still be delivered while evaluation is disabled.
Pause or remove the native job in Jobs to stop all future ticks. A later application
read or release respects that stop. The first-use job uses the native default limits
(1 microdollar per run, 1,000 per day, 60-second timeout), not another owner's limits.
See
ADR0014. Source tests and local native scheduled-run/pause/resume acceptance pass.

The daily operator guide explains Operations attention, the Systems tree, pipeline tabs, source mappings and bounded-data labels.

